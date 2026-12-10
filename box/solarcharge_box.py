#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Cockpit · SolarCharge na box Enigma2 (OpenPLi / OpenATV, Python 3)

Faz na box de casa, 24 horas por dia, o que a app SolarCharge faz no telemóvel: lê o inversor Growatt pela rede de casa
(Modbus TCP) e ajusta a corrente de carga do Tesla (Tessie) ao excedente solar. O estado (excedente, amperes, ligado ou
desligado) fica visível no Cockpit pelo relay da Cloudflare (o mesmo «cockpit-relay» do serviço do YouTube).

Usa só a biblioteca padrão do Python. Configuração em /etc/solarcharge.conf (ver box/solarcharge.conf.exemplo).
Comandos:  python3 solarcharge_box.py            corre o serviço
           python3 solarcharge_box.py teste      lê o inversor e o carro uma vez (não envia comandos)
"""
import base64, collections, hashlib, json, math, os, re, socket, ssl, struct, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import urllib.error, urllib.parse, urllib.request

VERSION = "1.6"
CONF = os.environ.get("SOLARCHARGE_CONF", "/etc/solarcharge.conf")
ALPH = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
TESSIE = "https://api.tessie.com"

# ------------------------------------------------------------------ registo
LOG = collections.deque(maxlen=400)
_logfile = [None, None]          # [pasta, ficheiro aberto do dia]
_printed = [0]
def slog(s):
    line = time.strftime("%H:%M:%S") + " " + s
    LOG.append(line)
    if _printed[0] < 200:           # a saída da consola fica na memória da box: só o arranque; o resto vai para o disco e para o Cockpit
        _printed[0] += 1
        try: print(line, flush=True)
        except Exception: pass
    d = _logfile[0]
    if d:
        try:
            day = time.strftime("%Y%m%d")
            if _logfile[1] != day:
                _logfile[1] = day
                for f in os.listdir(d):
                    m = re.match(r"^solarcharge-(\d{8})\.log$", f)
                    if m and m.group(1) < time.strftime("%Y%m%d", time.localtime(time.time() - 14 * 86400)):
                        try: os.remove(os.path.join(d, f))
                        except Exception: pass
            with open(os.path.join(d, "solarcharge-%s.log" % day), "a", encoding="utf-8") as fh:
                fh.write(time.strftime("%d/%m %H:%M:%S") + " " + s + "\n")
        except Exception:
            pass

# ------------------------------------------------------------------ configuração
class Conf:
    def __init__(self, path):
        self.path, self.d, self.mt = path, {}, 0
        self.load()

    def load(self):
        d = {}
        try:
            with open(self.path, encoding="utf-8") as f:
                for l in f:
                    l = l.strip()
                    if not l or l.startswith("#") or "=" not in l: continue
                    k, v = l.split("=", 1); d[k.strip()] = v.strip()
            self.mt = os.stat(self.path).st_mtime
        except FileNotFoundError:
            pass
        self.d = d

    def changed(self):
        try: return os.stat(self.path).st_mtime != self.mt
        except Exception: return False

    def s(self, k, dflt=""): return self.d.get(k, dflt)
    def x(self, k, dflt):
        try: return float(self.d.get(k, "").replace(",", "."))
        except ValueError: return dflt
    def i(self, k, dflt): return int(round(self.x(k, dflt)))
    def b(self, k, dflt):
        v = self.d.get(k)
        return dflt if v is None or v == "" else v.strip().lower() in ("1", "s", "sim", "true", "on", "ativo")

def hm(txt, dflt):
    m = re.match(r"^\s*(\d{1,2}):(\d{2})\s*-\s*(\d{1,2}):(\d{2})\s*$", txt or "")
    if not m: return dflt
    return int(m.group(1)) * 60 + int(m.group(2)), int(m.group(3)) * 60 + int(m.group(4))

def in_range(m, a, b): return (a <= m < b) if a <= b else (m >= a or m < b)
def fmt_hm(m): return "%02d:%02d" % (m // 60 % 24, m % 60)

# chaves do relay: iguais às do Cockpit (index.html) — mesmo segredo do serviço do YouTube, outro identificador
def keys(sec):
    h = hashlib.sha256(("cockpit-sc|" + sec).encode()).digest()
    tok = "".join("%02x" % b for b in h[8:20])
    hb = hashlib.sha256(("cockpit-sc-box|" + sec).encode()).digest()
    return "".join(ALPH[b % 32] for b in hb[:6]), tok

def relay_base(proxy):
    m = re.match(r"^https://[^./]+\.([^./]+)\.workers\.dev/*$", proxy.strip(), re.I)
    return ("https://cockpit-relay." + m.group(1) + ".workers.dev") if m else None

# ------------------------------------------------------------------ HTTP
CTX = ssl.create_default_context()
OPENER = urllib.request.build_opener(urllib.request.HTTPSHandler(context=CTX))

class TessieAuth(Exception): pass

class Tessie:
    """Tessie: estado (da cache ou do carro) e comandos. O token nunca vai para o registo."""
    def __init__(self, token, vin, base=TESSIE, volts=230, phases=1):
        self.token, self.vin, self.base, self.volts, self.phases = token, vin, base.rstrip("/"), volts, phases

    def _req(self, path, method="GET", timeout=20):
        req = urllib.request.Request(self.base + path, method=method, data=b"" if method == "POST" else None,
                                     headers={"Authorization": "Bearer " + self.token, "User-Agent": "solarcharge-box/" + VERSION})
        try:
            r = OPENER.open(req, timeout=timeout); code, body = r.status, r.read()
        except urllib.error.HTTPError as e:
            code, body = e.code, e.read()
        if code in (401, 403): raise TessieAuth("HTTP %d" % code)
        return code, body

    def state(self, fresh=False):
        code, body = self._req("/%s/state?use_cache=%s" % (self.vin, "false" if fresh else "true"), timeout=65 if fresh else 20)
        if code // 100 != 2: raise IOError("Tessie state HTTP %d" % code)
        cs = (json.loads(body.decode("utf-8", "replace")) or {}).get("charge_state")
        if not cs: raise IOError("resposta sem charge_state")
        st = cs.get("charging_state") or "—"
        amps = float(cs.get("charger_actual_current") or 0)
        volt = float(cs.get("charger_voltage") or 0)
        if volt <= 100: volt = float(self.volts)
        kw = 0.0 if st != "Charging" else (amps * volt * self.phases / 1000.0 if amps > 0 else float(cs.get("charger_power") or 0))
        return {"state": st, "kw": kw, "battery": int(cs.get("battery_level", -1)), "req": int(cs.get("charge_current_request", -1)),
                "act": int(cs.get("charger_actual_current", -1))}

    def command(self, cmd):
        sep = "&" if "?" in cmd else "?"
        code, body = self._req("/%s/command/%s%sretry_duration=40&wait_for_completion=true" % (self.vin, cmd, sep), "POST", 75)
        if code // 100 != 2: raise IOError("Tessie %s: HTTP %d" % (cmd, code))
        try:
            if not json.loads(body.decode("utf-8", "replace")).get("result", True): slog("Tessie: comando %s recusado: %s" % (cmd, body[:120]))
        except Exception: pass

    def vehicles(self):
        code, body = self._req("/vehicles?only_active=true")
        return [(v.get("vin"), (v.get("last_state") or {}).get("display_name", "")) for v in json.loads(body.decode()).get("results", [])]

# ------------------------------------------------------------------ inversor (Modbus TCP)
class Reading:
    def __init__(self, pv, imp, exp, load, raw_load=None):
        self.pv, self.imp, self.exp, self.load, self.raw_load = pv, imp, exp, load, raw_load

    @property
    def grid(self):
        """Troca com a rede em W: positivo = a importar, negativo = a exportar (None se o inversor não a dá)."""
        return None if self.imp is None or self.exp is None else self.imp - self.exp

class Inverter:
    def __init__(self, c):
        self.c = c

    @staticmethod
    def _regs(sock, tid, unit, fn, addr, qty):
        sock.sendall(struct.pack(">HHHBBHH", tid, 0, 6, unit, fn, addr, qty))
        head = b""
        while len(head) < 9:
            d = sock.recv(9 - len(head))
            if not d: raise IOError("o inversor fechou a ligação")
            head += d
        if head[7] & 0x80: raise IOError("exceção Modbus %d" % head[8])
        n, data = head[8], b""
        while len(data) < n:
            d = sock.recv(n - len(data))
            if not d: raise IOError("resposta curta")
            data += d
        return struct.unpack(">%dH" % (n // 2), data)

    @staticmethod
    def _w(hi, lo, scale):
        """32 bits (palavra alta primeiro) × escala; 0xFFF0-0xFFFF na palavra baixa com a alta a 0 é a falha de registo (6553 W)."""
        if hi == 0 and lo >= 0xFFF0: return None
        w = ((hi << 16) | lo) * scale
        return None if w > 60000 else w   # uma casa não passa dos 60 kW: valor acima é leitura falsa

    def read(self):
        c = self.c
        host, port, unit, fn = c.s("inversor"), c.i("inversor_porta", 502), c.i("inversor_unidade", 1), c.i("inversor_funcao", 4)
        if not host: raise IOError("falta inversor= na configuração")
        sc = c.x("inversor_escala", 0.1)
        r_pv, r_imp, r_exp, r_load = c.i("reg_pv", 1), c.i("reg_import", 3041), c.i("reg_export", 3043), c.i("reg_casa", 3045)
        s = socket.create_connection((host, port), timeout=3)
        try:
            s.settimeout(3)
            p = self._regs(s, 1, unit, fn, r_pv, 2)
            pv = self._w(p[0], p[1], sc)
            if pv is None: raise IOError("PV com valor inválido (falha de registo)")
            imp = exp = load = None
            try:
                if r_imp and r_exp and r_exp == r_imp + 2 and r_load == r_exp + 2:      # 3041-3046 de uma só vez
                    g = self._regs(s, 2, unit, fn, r_imp, 6)
                    imp, exp, load = self._w(g[0], g[1], sc), self._w(g[2], g[3], sc), self._w(g[4], g[5], sc)
                else:
                    g = self._regs(s, 2, unit, fn, r_load, 2); load = self._w(g[0], g[1], sc)
                    if r_imp and r_exp:
                        g = self._regs(s, 3, unit, fn, r_imp, 2); imp = self._w(g[0], g[1], sc)
                        g = self._regs(s, 4, unit, fn, r_exp, 2); exp = self._w(g[0], g[1], sc)
            except Exception:
                pass                                   # uma leitura do consumo falhada não deita fora um PV bom
        finally:
            try: s.close()
            except Exception: pass
        raw = load
        # balanço: a casa consome o que o sol produz mais o que vem da rede menos o que vai para a rede
        if imp is not None and exp is not None:
            bal = pv + imp - exp
            if load is None or abs(load - bal) > 100 + 0.15 * max(bal, 0):
                if load is not None: slog("Local: consumo %d W incoerente com PV+rede (%d W); a usar o balanço" % (load, bal))
                load = max(bal, 0.0)
        if load is not None and load < 1.0 and pv > 300:
            slog("Local: consumo de 0 W com o sol a produzir ignorado")
            load = None
        return Reading(pv, imp, exp, load, raw)

# ------------------------------------------------------------------ o controlador
class Solar:
    """A lógica da SolarCharge. `io` fornece o tempo, o inversor e o carro (na simulação é um modelo)."""
    FALLBACK_BASE_W = 400

    def __init__(self, c, io, statedir):
        self.c, self.io, self.dir = c, io, statedir
        self.msg, self.code = "A iniciar…", "inicio"
        self.charging = False; self.owned = False; self.state_ok = False; self.sess = None
        self.last_amps = -1; self.amps = 0
        self.above_since = 0.0; self.below_since = 0.0; self.last_amp_change = 0.0
        self.last_start = 0.0; self.last_stop = 0.0; self.start_tries = 0
        self.dither = 0.0
        self.car_state = "—"; self.car_kw = 0.0; self.battery = -1; self.car_req = -1; self.car_act = -1
        self.car_log = collections.deque(maxlen=24)
        self.base = -1.0; self.base_samples = collections.deque(maxlen=3); self.last_base_at = 0.0
        self.inv = None; self.inv_at = 0.0; self.last_pv = None; self.last_pv_at = 0.0; self.jump_seen = False
        self.pv = 0.0; self.load = None; self.grid = None; self.surplus = 0.0; self.tgt = 0
        self.auth_bad = False; self.last_auth_log = 0.0; self.tessie_fails = 0; self.inv_fails = 0
        self.margin_w = 100.0; self.grid_hist = collections.deque(maxlen=80); self.last_tune = 0.0
        self.day = time.strftime("%Y%m%d"); self.today = self._zero_day(); self.last_tick = 0.0
        self.last_msg_logged = ""
        self.load_state()

    # -------- estado em disco (só quando há mudanças)
    def _zero_day(self): return {"pv": 0.0, "car": 0.0, "car_solar": 0.0, "imp": 0.0, "exp": 0.0}

    def _statefile(self): return os.path.join(self.dir, "estado.json") if self.dir else None

    def load_state(self):
        f = self._statefile()
        try:
            with open(f, encoding="utf-8") as fh: s = json.load(fh)
            if time.time() - s.get("owned_at", 0) < 12 * 3600 and s.get("owned"): self.owned = True; slog("Sessão iniciada pela box recuperada após reinício")
            self.margin_w = float(s.get("margin_w", self.margin_w))
            if s.get("day") == self.day: self.today.update(s.get("today", {}))
            for k in self.today:   # totais impossíveis num dia (leituras falsas de versões antigas) voltam a zero
                if not 0 <= self.today[k] < 1000: self.today[k] = 0.0
        except Exception:
            pass

    def save_state(self):
        f = self._statefile()
        if not f: return
        try:
            tmp = f + ".tmp"
            with open(tmp, "w", encoding="utf-8") as fh:
                json.dump({"owned": self.owned, "owned_at": time.time(), "margin_w": round(self.margin_w), "day": self.day, "today": self.today}, fh)
            os.replace(tmp, f)
        except Exception:
            pass

    def set_owned(self, v):
        if v != self.owned: self.owned = v; self.save_state()

    # -------- parâmetros (relidos em cada ciclo: editar o ficheiro basta)
    def params(self):
        c = self.c
        p = {}
        p["volts"] = c.i("volts", 230) * c.i("fases", 1)
        p["min_a"] = c.i("amps_min", 5); p["max_a"] = c.i("amps_max", 32)
        p["win"] = hm(c.s("janela", "09:00-18:00"), (540, 1080))
        p["target"] = max(10, min(100, c.i("alvo_pct", 100)))
        p["manage"] = c.b("gerir_manual", True)
        p["start_delay"] = c.x("atraso_arranque", 90); p["stop_delay"] = c.x("atraso_paragem", 300)
        p["pe"], p["pi"] = c.x("tarifa_export", 0.05), c.x("tarifa_import", 0.21)
        m = c.s("margem", "0").strip().lower()
        p["auto"] = m == "auto"
        p["fixed_margin"] = 0.0 if p["auto"] else max(-3000.0, min(3000.0, c.x("margem", 0.0)))
        p["live"] = c.b("controlo", False)          # False = só observa: calcula e regista, não envia comandos
        p["opt"] = c.b("otimizar_exportacao", True)
        # modo escolhido na app: solar (predefinido), minpv (mínimo + solar), off (desligado); "fast" (rápido) é só da app
        p["modo"] = c.s("modo", "solar").strip().lower() or "solar"
        return p

    def margin(self, p): return self.margin_w if p["auto"] else p["fixed_margin"]

    # -------- comandos
    def cmd(self, p, text):
        if not p["live"]:
            slog("[observação] enviaria: %s" % text); return
        self.io.command(text)

    # -------- utilidades
    def idle(self):
        self.start_tries = 0; self.last_amps = -1; self.amps = 0; self.above_since = 0.0; self.below_since = 0.0
        if not self.charging: self.set_owned(False)

    def say(self, code, text):
        self.code, self.msg = code, text

    def start_blocked(self, t): return self.start_tries >= 6 and t - self.last_start < 600

    # -------- leitura do inversor (com as defesas da app)
    def read_inverter(self, t):
        try:
            r = self.io.inverter()
        except Exception as e:
            self.inv_fails += 1
            if self.inv_fails <= 3 or self.inv_fails % 20 == 0:
                slog("Local: leitura falhou (%s: %s)" % (type(e).__name__, e))
            return
        prev = self.last_pv
        drop = prev is not None and prev > 400 and r.pv < prev * 0.05
        if prev is not None and t - self.last_pv_at < 180 and (r.pv > prev * 1.8 + 1000 or drop) and not self.jump_seen:
            self.jump_seen = True
            slog("Local: leitura de %d W ignorada (salto desde %d W); a aguardar confirmação" % (r.pv, prev))
            return
        self.jump_seen = False; self.last_pv, self.last_pv_at = r.pv, t
        self.inv, self.inv_at, self.inv_fails = r, t, 0
        g = r.grid
        slog("Local: PV %d W · consumo %s · rede %s" % (r.pv, "%d W" % r.load if r.load is not None else "—", "%+d W" % g if g is not None else "—"))

    # -------- base da casa (consumo sem o carro)
    def update_base(self, t, load):
        near = [kw for (tt, kw) in self.car_log if self.inv_at - 90 <= tt <= self.inv_at + 60]
        steady = not near or (max(near) - min(near)) < 0.4
        settling = self.last_amp_change > 0 and t - self.last_amp_change < 75
        car_at = (sum(near) / len(near)) if near else self.car_kw
        # a Tessie por vezes ainda diz 0 kW enquanto o carro já carrega: nesse caso usa os amperes reais (× 230 V, monofásico)
        est_w = self.car_act * 230.0 if (self.car_state == "Charging" and self.car_act > 0) else 0.0
        if est_w > 0 and car_at * 1000 < 0.8 * est_w:
            car_at = est_w / 1000.0
        stale_car = load < car_at * 1000 - 300
        if stale_car:
            slog("Amostra da base ignorada: consumo total %d W < carro %d W (leitura do carro desatualizada)" % (load, car_at * 1000)); return
        if (steady and not settling) or self.base < 0 or t - self.last_base_at > 20 * 60:
            sample = max(load - car_at * 1000, 0.0)
            if self.base_samples and t - self.last_base_at > 120: self.base_samples.clear()
            self.base_samples.append(sample)
            med = sorted(self.base_samples)[1] if len(self.base_samples) == 3 else sample
            self.base = med if self.base < 0 else 0.5 * self.base + 0.5 * med
            self.last_base_at = t
            slog("Consumo da casa sem o carro: amostra %d W%s (total %d W − carro %d W) → base %d W" % (
                sample, " (mediana %d W)" % med if med != sample else "", load, car_at * 1000, self.base))
        else:
            slog("Amostra de consumo ignorada: a corrente do carro estava a mudar; base mantida em %d W" % self.base)

    # -------- margem automática (opcional, margem=auto): importar custa 0,21 e exportar rende 0,05; se a energia do carro
    # não tiver valor próprio, o ótimo é importar só em p_exp/(p_exp+p_imp) do tempo (~19 %). A margem sobe ou desce 10 W
    # (entre 0 e 300 W) até lá chegar. Por omissão a margem é fixa (margem=0): o objetivo é exportar o mínimo.
    def tune_margin(self, t, p):
        if not p["auto"] or t - self.last_tune < 300: return
        xs = [g for (tt, g) in self.grid_hist if t - tt < 1200]
        if len(xs) < 20: return
        self.last_tune = t
        q = p["pe"] / (p["pe"] + p["pi"]) if p["pe"] + p["pi"] > 0 else 0.2
        frac = sum(1 for g in xs if g > 60) / len(xs)
        old = self.margin_w
        if frac > q + 0.08: self.margin_w = min(300.0, self.margin_w + 10)
        elif frac < q - 0.08: self.margin_w = max(0.0, self.margin_w - 10)
        if self.margin_w != old:
            slog("Margem automática: importou em %d%% das leituras (objetivo %d%%) → margem %d W" % (frac * 100, q * 100, self.margin_w))
            self.save_state()

    # -------- contadores do dia
    def tick(self, t, wall):
        day = time.strftime("%Y%m%d", time.localtime(wall))
        if day != self.day: self.day = day; self.today = self._zero_day(); self.save_state()
        if self.last_tick > 0 and self.inv and t - self.inv_at < 300:
            dt = min((t - self.last_tick) / 3600.0, 0.2)
            r = self.inv; base = max(self.base, 0.0)
            solar_share = min(self.car_kw, max(self.pv / 1000.0 - base / 1000.0, 0.0))
            self.today["pv"] += self.pv / 1000.0 * dt; self.today["car"] += self.car_kw * dt; self.today["car_solar"] += solar_share * dt
            g = r.grid
            if g is not None and abs(g) <= 60000:
                self.today["imp"] += max(g, 0) / 1000.0 * dt; self.today["exp"] += max(-g, 0) / 1000.0 * dt
        dt_h = min((t - self.last_tick) / 3600.0, 0.2) if self.last_tick > 0 else 0.0   # medido ANTES de atualizar last_tick
        self.last_tick = t
        self.track_session(t, wall, dt_h)

    # -------- sessões de carga (uma entrada por cada vez que o carro carrega)
    def track_session(self, t, wall, dt):
        ch = self.car_state == "Charging"
        if ch and self.sess is None:
            self.sess = {"t0": int(wall), "b0": self.battery, "k": 0.0, "s": 0.0, "g": 0.0, "amps_max": 0, "modo": "box"}
            slog("Sessão de carga iniciada (bateria %d%%)" % self.battery)
        if self.sess is None: return
        sx = self.sess
        if ch:
            sx.pop("parou_em", None)
            # o kW da Tessie atrasa-se (lê 0 a carregar): então valem os amperes × 230 V
            kw = self.car_kw; est = max(self.car_act, 0) * 230 / 1000.0
            if est > 0 and kw < 0.8 * est: kw = est
            sol_kw = min(kw, max(self.pv / 1000.0 - max(self.base, 0.0) / 1000.0, 0.0))
            sx["k"] += kw * dt; sx["s"] += sol_kw * dt; sx["g"] += max(kw - sol_kw, 0.0) * dt
            sx["amps_max"] = max(sx["amps_max"], int(max(self.car_act, 0)))
            sx["t1"] = int(wall); sx["b1"] = self.battery
        else:
            # só fecha quando o carro está parado há 5 minutos: pausas curtas (ou leituras falhadas) não partem a sessão
            sx.setdefault("parou_em", wall)
            if wall - sx["parou_em"] >= 300: self.close_session(sx)
        SESS_NOW[0] = None if self.sess is None else self.session_out(self.sess, True)

    def session_out(self, sx, on=False):
        pi = self.c.x("tarifa_import", 0.21)
        # mesmo formato que a app usa no Histórico (t0/t1 em ms; k, s, g, e, c; b0, b1, m), para se importar tal como está
        t1 = int(sx.get("t1", sx["t0"]))
        out = {"t0": int(sx["t0"]) * 1000, "t1": t1 * 1000,
               "k": round(sx["k"], 2), "s": round(sx["s"], 2), "g": round(sx["g"], 2),
               "e": round(sx["s"] * pi, 2), "c": round(sx["g"] * pi, 2), "b0": sx["b0"] if sx["b0"] is not None else -1,
               "b1": sx.get("b1") if sx.get("b1") is not None else -1, "m": "box", "amps_max": sx["amps_max"],
               "inicio": time.strftime("%Y-%m-%d %H:%M", time.localtime(sx["t0"])), "fim": time.strftime("%Y-%m-%d %H:%M", time.localtime(t1))}
        if on: out["on"] = True
        return out

    def close_session(self, sx):
        out = self.session_out(sx)
        self.sess = None
        SESS_NOW[0] = None
        if out["k"] < 0.05:
            slog("Sessão sem energia (%s–%s): não registada" % (out["inicio"][11:], out["fim"][11:])); return
        slog("Sessão terminada: %.2f kWh (solar %.2f · rede %.2f)" % (out["k"], out["s"], out["g"]))
        f = SESS_FILE[0]
        if not f: return
        try:
            arr = json.load(open(f, encoding="utf-8")) if os.path.exists(f) else []
            arr.append(out); arr = arr[-1000:]
            tmp = f + ".tmp"
            with open(tmp, "w", encoding="utf-8") as fh: json.dump(arr, fh, ensure_ascii=False)
            os.replace(tmp, f)
            SESS_JSON[0] = json.dumps(arr, ensure_ascii=False)
        except Exception as e: slog("Sessões: não gravou (%s)" % e)

    # -------- um ciclo
    def step(self):
        io, p = self.io, self.params()
        t, wall = io.now(), io.wall()
        lt = time.localtime(wall); min_now = lt.tm_hour * 60 + lt.tm_min
        self.state_ok = False; self.surplus = 0.0; self.tgt = 0
        try:
            st = io.car_state(fresh=1 <= self.start_tries <= 5)
            self.car_state, self.car_kw, self.battery, self.car_req, self.car_act = st["state"], st["kw"], st["battery"], st["req"], st["act"]
            self.state_ok = True; self.tessie_fails = 0; self.auth_bad = False
            slog("Tessie: %s · %.1f kW · bateria %d%% · %d A" % (self.car_state, self.car_kw, self.battery, max(self.car_act, 0)))
        except TessieAuth as e:
            self.auth_bad = True
            if t - self.last_auth_log > 600: self.last_auth_log = t; slog("Tessie: token recusado (%s). Gera um novo em tessie.com › Settings › API." % e)
        except Exception as e:
            self.tessie_fails += 1; slog("Tessie: falha ao ler o estado: %s" % e)
        if self.state_ok:
            self.car_log.append((t, self.car_kw))
            self.charging = self.car_state == "Charging"
            if self.charging: self.start_tries = 0
            elif self.car_state != "Starting": self.set_owned(False)

        self.read_inverter(t)
        fresh_inv = self.inv is not None and t - self.inv_at <= 600
        if self.inv: self.pv = self.inv.pv
        self.load = self.inv.load if fresh_inv else None
        self.grid = self.inv.grid if fresh_inv else None
        if self.load is not None and self.inv_at == t: self.update_base(t, self.load)
        load_known = self.load is not None and self.base >= 0
        self.tick(t, wall)
        if (self.charging and self.state_ok and fresh_inv and self.inv_at == t and self.last_amp_change > 0 and t - self.last_amp_change >= 75
                and self.last_pv_ok(t)):
            g = self.grid if self.grid is not None else (self.load - self.pv if self.load is not None else None)
            if g is not None: self.grid_hist.append((t, g))
        self.tune_margin(t, p)

        min_a, max_a, volts = p["min_a"], p["max_a"], p["volts"]
        a, b = p["win"]
        # 0) token recusado: nada a fazer além de avisar
        if self.auth_bad:
            self.idle_nocmd(); self.say("token", "Token da Tessie recusado"); return
        # 0b) modo escolhido na app
        if p["modo"] in ("off", "fast"):
            if self.charging and self.owned and t - self.last_stop > 120:   # só para o que a box iniciou
                self.cmd(p, "stop_charging"); self.last_stop = t; self.charging = False
            self.idle()
            self.say("desligado" if p["modo"] == "off" else "manual", "Modo %s: a box não carrega nesta opção" % ("desligado" if p["modo"] == "off" else "rápido (só na app)"))
            return
        # 1) sem cabo
        if self.state_ok and self.car_state == "Disconnected":
            self.idle(); self.say("desligado", "Tesla não está ligado à tomada"); return
        # 2) objetivo atingido
        if self.state_ok and p["target"] < 100 and self.battery >= p["target"]:
            if self.charging and (self.owned or p["manage"]): self.cmd(p, "stop_charging"); self.charging = False
            self.idle(); self.say("objetivo", "Objetivo de %d%% atingido" % p["target"]); return
        # 2b) carga completa (limite do próprio carro)
        if self.state_ok and (self.car_state == "Complete" or (self.battery >= 100 and not self.charging)):
            self.idle(); self.say("completo", "Carga completa no carro"); return
        # 3) carga manual deixada em paz
        if self.charging and not self.owned and not p["manage"]:
            self.idle(); self.say("manual", "Carga manual (a box não mexe)"); return
        # 4) lógica solar
        if not fresh_inv:
            self.say("sem_dados", "Sem leituras do inversor")
            if self.charging and (self.owned or p["manage"]) and t - self.last_stop > 120:
                self.cmd(p, "stop_charging"); self.last_stop = t; self.charging = False
                slog("Sem dados do inversor há mais de 10 min: carga parada")
            return
        if not in_range(min_now, a, b):
            # fora do horário a box só para o que ela própria iniciou; uma carga iniciada por ti (ex.: horas de vazio) continua
            if self.owned and self.charging:
                if t - self.last_stop > 120:
                    self.cmd(p, "stop_charging"); self.last_stop = t
                self.charging = False
            if self.charging and not self.owned:
                self.idle(); self.say("manual", "Fora do horário: carga iniciada por ti, a box não mexe"); return
            self.idle(); self.say("fora_janela", "Fora do horário (%s–%s)" % (fmt_hm(a), fmt_hm(b))); return

        if p["modo"] == "minpv":
            # mínimo + solar: dentro do horário carrega sempre, pelo menos ao mínimo (a diferença vem da rede), e sobe com o sol
            real_base = max(100.0, min(self.base, 15000.0)) if load_known else None
            base = real_base if real_base is not None else self.FALLBACK_BASE_W
            tgt = min_a if not fresh_inv or self.pv <= 0 else int(max(min_a, min(max_a, math.floor((self.pv - base - self.margin(p)) / volts))))
            self.tgt = tgt
            if not self.charging:
                if self.car_state == "Starting" and t - self.last_start < 90: self.say("a_esperar", "A aguardar o carro"); return
                if self.start_tries >= 6 and t - self.last_start < 600: self.say("sem_arranque", "Arranque falhou: nova tentativa em 10 min"); return
                self.cmd(p, "set_charging_amps?amps=%d" % tgt); self.cmd(p, "start_charging")
                self.charging = True; self.set_owned(True); self.start_tries += 1; self.last_start = t
                self.last_amps = tgt; self.last_amp_change = t
                slog("Mínimo + solar: a iniciar a %d A" % tgt); self.say("a_iniciar", "A iniciar a %d A (mínimo + solar)" % tgt); return
            if tgt != self.last_amps and (tgt < self.last_amps or t - self.last_amp_change > 60):
                self.cmd(p, "set_charging_amps?amps=%d" % tgt); self.last_amps = tgt; self.last_amp_change = t
            self.amps = self.last_amps
            self.say("a_carregar", "Mínimo + solar: a carregar a %d A" % self.last_amps)
            return

        real_base = max(100.0, min(self.base, 15000.0)) if load_known else None
        base = real_base if real_base is not None else self.FALLBACK_BASE_W
        marg = self.margin(p)
        self.surplus = self.pv - base - marg
        seen = self.car_act if self.car_act > 0 else self.car_req
        if self.charging and self.last_amps > 0 and seen > 0 and seen != self.last_amps and t - self.last_amp_change > 60:
            slog("O carro está a %d A mas a box julgava %d A; a realinhar" % (seen, self.last_amps)); self.last_amps = seen
        exact = self.surplus / volts
        tgt = min(int(math.floor(exact)), max_a)
        if p["opt"] and self.charging and min_a <= tgt < max_a:
            self.dither += min(max(exact - tgt, 0.0), 1.0)
            if self.dither >= 1.0: tgt += 1; self.dither -= 1.0
            self.dither = min(max(self.dither, 0.0), 1.5)
        else: self.dither = 0.0
        if p["opt"] and self.charging and tgt < min_a and exact >= min_a - 0.5: tgt = min_a
        if p["opt"] and self.charging and self.last_amps > min_a and tgt == self.last_amps - 1 and exact >= self.last_amps - 0.15: tgt = self.last_amps
        if p["opt"] and not self.charging and self.above_since != 0 and tgt < min_a and exact >= min_a - 0.5: tgt = min_a
        self.tgt = tgt
        slog("Solar %d W − base %d W (%s)%s = excedente %d W → alvo %d A (mín. %d A)" % (
            self.pv, base, "real" if real_base is not None else "estimado", " − margem %d W" % marg if marg else "", self.surplus, tgt, min_a))

        if tgt >= min_a:
            self.below_since = 0.0
            just = False
            if self.above_since == 0: self.above_since = t
            if not self.charging:
                if self.car_state == "Starting" and t - self.last_start < 90:
                    self.amps = self.last_amps; self.say("a_iniciar", "A iniciar a carga a %d A" % max(self.last_amps, 0)); return
                wait = p["start_delay"] - (t - self.above_since)
                if wait > 0: self.amps = 0; self.say("confirmar", "Excedente suficiente: a confirmar (%d s)" % wait); return
                if self.start_blocked(t):
                    self.amps = 0; self.say("sem_arranque", "O carro não confirmou o arranque após %d comandos" % self.start_tries); return
                self.cmd(p, "set_charging_amps?amps=%d" % tgt); self.last_amps = tgt; self.last_amp_change = t
                self.cmd(p, "start_charging"); self.charging = True; self.set_owned(True); self.start_tries += 1; self.last_start = t; just = True
            elif tgt != self.last_amps:
                gap_ok = (not p["opt"]) or t - self.last_amp_change > 45
                if gap_ok and (tgt < self.last_amps or t - self.last_amp_change > (25 if p["opt"] else 60)):
                    self.cmd(p, "set_charging_amps?amps=%d" % tgt); self.last_amps = tgt; self.last_amp_change = t
            self.amps = self.last_amps
            if just and self.start_tries >= 3:
                slog("O carro não confirmou o arranque após %d comandos" % self.start_tries)
            self.say("a_carregar", ("A iniciar a carga a %d A" if just else "A carregar a %d A com energia solar") % self.amps)
        else:
            self.above_since = 0.0
            if not self.charging:
                self.idle(); self.say("sem_excedente", "Excedente solar insuficiente (%d W)" % max(self.surplus, 0)); return
            if self.below_since == 0: self.below_since = t
            wait = p["stop_delay"] - (t - self.below_since)
            if wait > 0:
                if self.last_amps != min_a: self.cmd(p, "set_charging_amps?amps=%d" % min_a); self.last_amps = min_a; self.last_amp_change = t
                self.amps = self.last_amps; self.say("a_esperar", "Excedente baixo: a %d A, paragem em %d s" % (self.last_amps, wait))
            else:
                self.cmd(p, "stop_charging"); self.charging = False; self.last_stop = t
                self.idle(); self.say("parou", "Parou: sem excedente solar")

    def last_pv_ok(self, t):
        return self.last_pv is not None and abs(self.pv - self.last_pv) <= 0.15 * max(self.last_pv, 1) + 100

    def idle_nocmd(self): self.amps = 0

    # -------- estado para o Cockpit (e para a app)
    def status(self, now_wall, p=None):
        p = p or self.params()
        a, b = p["win"]
        r = self.inv
        return {"ok": True, "app": "solarcharge-box", "v": VERSION, "ts": int(now_wall),
                "ativo": bool(p["live"]), "estado": self.msg, "codigo": self.code,
                "carro": {"estado": self.car_state, "kw": round(self.car_kw, 2), "bateria": self.battery, "amps": self.car_act if self.car_act >= 0 else None,
                          "ligado": self.car_state not in ("Disconnected", "—")},
                "amps": self.amps, "alvo_a": self.tgt, "excedente_w": int(self.surplus), "margem_w": int(self.margin(p)),
                "margem_auto": bool(p["auto"]), "pv_w": int(self.pv), "casa_w": int(self.load) if self.load is not None else None,
                "base_w": int(self.base) if self.base >= 0 else None, "rede_w": int(self.grid) if self.grid is not None else None,
                "inversor_s": int(self.io.now() - self.inv_at) if self.inv else None,
                "janela": "%s-%s" % (fmt_hm(a), fmt_hm(b)), "amps_min": p["min_a"], "amps_max": p["max_a"],
                "hoje": dict({k: round(v, 2) for k, v in self.today.items()}, rede_eur=round(self.today["imp"] * p["pi"] - self.today["exp"] * p["pe"], 2))}

# ------------------------------------------------------------------ ligações reais
class RealIO:
    def __init__(self, c):
        self.c = c
        self.inv = Inverter(c)
        self.tessie = Tessie(c.s("tessie_token"), c.s("vin"), c.s("tessie_url", TESSIE) or TESSIE, c.i("volts", 230), c.i("fases", 1))
    def now(self): return time.monotonic()
    def wall(self): return time.time()
    def car_state(self, fresh=False): return self.tessie.state(fresh)
    def inverter(self): return self.inv.read()
    def command(self, text):
        t0 = time.time(); self.tessie.command(text)
        slog("Tessie: comando %s · %d ms" % (text, (time.time() - t0) * 1000))

# ------------------------------------------------------------------ WebSocket e respostas (iguais às do serviço do YouTube)
class Resp:
    def __init__(self, ws, rid): self.ws, self.rid = ws, rid
    def _f(self, t, d=b""): self.ws.send_bin(struct.pack(">IB", self.rid, t) + d)
    def head(self, code, h): self._f(1, json.dumps({"s": code, "h": h}).encode())
    def data(self, d):
        for i in range(0, len(d), 65536): self._f(2, d[i:i + 65536])
    def end(self): self._f(3)
    def error(self, why): self._f(4, str(why).encode()[:500])
    def full(self, code, ctype, body):
        if isinstance(body, str): body = body.encode()
        self.head(code, {"content-type": ctype, "content-length": str(len(body)), "cache-control": "no-store"}); self.data(body); self.end()

class WS:
    def __init__(self, url):
        self.url = url; self.sock = None; self.lock = threading.Lock(); self.alive = False; self.pending = b""

    def connect(self):
        u = urllib.parse.urlsplit(self.url)
        host = u.hostname; port = u.port or (443 if u.scheme == "wss" else 80)
        raw = socket.create_connection((host, port), timeout=20)
        s = CTX.wrap_socket(raw, server_hostname=host) if u.scheme == "wss" else raw
        key = base64.b64encode(os.urandom(16)).decode()
        path = u.path + ("?" + u.query if u.query else "")
        s.sendall(("GET %s HTTP/1.1\r\nHost: %s\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                   "Sec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\nUser-Agent: solarcharge-box/%s\r\n\r\n" % (path, host, key, VERSION)).encode())
        buf = b""
        while b"\r\n\r\n" not in buf:
            d = s.recv(4096)
            if not d: raise IOError("relay fechou a ligação")
            buf += d
        head, rest = buf.split(b"\r\n\r\n", 1)
        first = head.split(b"\r\n")[0].decode("latin-1")
        if " 101 " not in first + " ":
            raise IOError("%s %s" % (first, rest.decode("utf-8", "replace")[:200]))
        s.settimeout(None)
        self.sock = s; self.pending = rest; self.alive = True

    def _send(self, op, payload):
        n = len(payload)
        hdr = bytes([0x80 | op])
        if n < 126: hdr += bytes([0x80 | n])
        elif n < 65536: hdr += bytes([0x80 | 126]) + struct.pack(">H", n)
        else: hdr += bytes([0x80 | 127]) + struct.pack(">Q", n)
        mask = os.urandom(4)
        if n:
            mk = (mask * (n // 4 + 1))[:n]
            payload = (int.from_bytes(payload, "big") ^ int.from_bytes(mk, "big")).to_bytes(n, "big")
        with self.lock:
            self.sock.sendall(hdr + mask + payload)

    def send_bin(self, b): self._send(0x2, b)
    def send_text(self, t): self._send(0x1, t.encode())

    def _read(self, n):
        out = b""
        if self.pending: out, self.pending = self.pending[:n], self.pending[n:]
        while len(out) < n:
            d = self.sock.recv(max(65536, n - len(out)))
            if not d: raise IOError("ligação fechada")
            need = n - len(out)
            out += d[:need]
            if len(d) > need: self.pending = d[need:] + self.pending
        return out

    def recv(self):
        data = b""; op0 = None
        while True:
            b0, b1 = self._read(2)
            fin, op = b0 & 0x80, b0 & 0x0F
            n = b1 & 0x7F
            if n == 126: n = struct.unpack(">H", self._read(2))[0]
            elif n == 127: n = struct.unpack(">Q", self._read(8))[0]
            mk = self._read(4) if b1 & 0x80 else None
            d = self._read(n) if n else b""
            if mk: d = bytes(c ^ mk[i % 4] for i, c in enumerate(d))
            if op >= 8: return op, d
            if op != 0: op0 = op
            data += d
            if fin: return op0, data

    def close(self):
        self.alive = False
        try: self.sock.close()
        except Exception: pass

SESS_FILE = [None]; SESS_JSON = ["[]"]
SESS_NOW = [None]
STATUS = {"json": json.dumps({"ok": False, "app": "solarcharge-box", "estado": "a iniciar"})}

def serve(ws, q, tok, resp=None):
    resp = resp or Resp(ws, int(q.get("id", 0)))
    try:
        path = q.get("p", "/")
        u = urllib.parse.urlsplit(path); qs = dict(urllib.parse.parse_qsl(u.query))
        parts = u.path.split("/")
        if len(parts) < 4 or parts[1] != "t" or parts[2] != tok:
            resp.full(403, "text/plain", "Token errado."); return
        route = parts[3]
        if route == "sc": resp.full(200, "application/json; charset=utf-8", STATUS["json"]); return
        if route == "scctl":                                  # liga/desliga o controlo (app): scctl?v=1 ou v=0
            v = qs.get("v", "")
            if v not in ("0", "1"): resp.full(400, "text/plain", "v=0 ou v=1"); return
            try: txt = open(CONF, encoding="utf-8").read()
            except FileNotFoundError: txt = ""
            if re.search(r"(?m)^controlo\s*=", txt): txt = re.sub(r"(?m)^controlo\s*=.*$", "controlo=" + v, txt)
            else: txt += ("" if txt.endswith("\n") or not txt else "\n") + "controlo=" + v + "\n"
            with open(CONF, "w", encoding="utf-8") as f: f.write(txt)
            try:
                j = json.loads(STATUS["json"]); j["ativo"] = (v == "1"); STATUS["json"] = json.dumps(j, ensure_ascii=False)
            except Exception: pass
            slog("Controlo %s pela app" % ("ATIVADO" if v == "1" else "desativado (só observação)"))
            resp.full(200, "application/json; charset=utf-8", json.dumps({"ok": True, "ativo": v == "1"})); return
        if route == "scset":                                  # definições vindas da app: scset?k=v&...  (só chaves conhecidas)
            ok = {"janela", "alvo_pct", "margem", "amps_min", "amps_max", "atraso_arranque", "atraso_paragem",
                  "otimizar_exportacao", "gerir_manual", "intervalo", "intervalo_noite", "modo"}
            new_vals = {k: v.strip() for k, v in qs.items() if k in ok and re.fullmatch(r"[0-9A-Za-z:.,\-]{1,20}", v.strip() or "x") and (k != "modo" or v.strip() in ("solar", "minpv", "off", "fast"))}
            if not new_vals: resp.full(400, "text/plain", "sem chaves válidas"); return
            if "janela" in new_vals and not re.fullmatch(r"\d{2}:\d{2}-\d{2}:\d{2}", new_vals["janela"]): resp.full(400, "text/plain", "janela inválida"); return
            try: txt = open(CONF, encoding="utf-8").read()
            except FileNotFoundError: txt = ""
            for k, v in new_vals.items():
                if re.search(r"(?m)^%s\s*=" % k, txt): txt = re.sub(r"(?m)^%s\s*=.*$" % k, "%s=%s" % (k, v), txt)
                else: txt = txt.rstrip("\n") + ("\n" if txt.strip() else "") + "%s=%s\n" % (k, v)
            with open(CONF, "w", encoding="utf-8") as f: f.write(txt)
            slog("Definições atualizadas pela app: " + ", ".join("%s=%s" % kv for kv in sorted(new_vals.items())))
            resp.full(200, "application/json; charset=utf-8", json.dumps({"ok": True, "aplicadas": sorted(new_vals)})); return
        if route == "scsess":                                 # sessões de carga registadas pela box (para o Histórico da app)
            body = SESS_JSON[0]
            if SESS_NOW[0] is not None:   # a sessão em curso vai no fim, marcada "on": a app mostra-a como «a decorrer»
                try: body = json.dumps(json.loads(body) + [SESS_NOW[0]], ensure_ascii=False)
                except Exception: pass
            resp.full(200, "application/json; charset=utf-8", body); return
        if route == "sclog": resp.full(200, "application/json; charset=utf-8", json.dumps(list(LOG), ensure_ascii=False)); return
        resp.full(404, "text/plain", "nao encontrado")
    except Exception as e:
        try: resp.error(e)
        except Exception: pass


class LanResp:
    """Responde a um pedido HTTP da rede local com a mesma API que o relay (serve() não muda)."""
    def __init__(self, h): self.h = h
    def full(self, code, ctype, body):
        if isinstance(body, str): body = body.encode()
        self.h.send_response(code); self.h.send_header("Content-Type", ctype)
        self.h.send_header("Content-Length", str(len(body))); self.h.send_header("Cache-Control", "no-store")
        self.h.send_header("Access-Control-Allow-Origin", "*"); self.h.end_headers(); self.h.wfile.write(body)
    def error(self, why): self.full(500, "text/plain; charset=utf-8", str(why))

LAN_TOK = [""]
LAN_INFO = {}

class LanHandler(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        u = urllib.parse.urlsplit(self.path); qs = dict(urllib.parse.parse_qsl(u.query))
        tok = qs.pop("tok", "")
        if u.path.strip("/") == "scinfo":
            # sem token: só a versão e uma impressão curta da chave em uso, para a app comparar com a sua
            return LanResp(self).full(200, "application/json", json.dumps(dict(LAN_INFO, ok=True, app="solarcharge-box", v=VERSION)))
        if not LAN_TOK[0] or tok != LAN_TOK[0]:
            return LanResp(self).full(403, "text/plain", "Token errado.")
        q = urllib.parse.urlencode(qs)
        serve(None, {"id": 0, "p": "/t/%s%s%s" % (tok, u.path, "?" + q if q else "")}, tok, resp=LanResp(self))

def kill_old_copies():
    """Termina cópias antigas deste serviço (e o ciclo sh delas) que ficaram a correr e a ocupar a porta."""
    me = {os.getpid(), os.getppid()}
    for d in os.listdir("/proc"):
        if not d.isdigit() or int(d) in me: continue
        try:
            with open("/proc/%s/cmdline" % d, "rb") as f: cmd = f.read()
            if b"solarcharge_box.py" in cmd and b"teste" not in cmd and b"detetar" not in cmd:
                os.kill(int(d), 15); slog("Cópia antiga do serviço terminada (pid %s)" % d)
        except Exception: pass

def lan_start(c):
    port = c.i("lan_porta", 8098)
    if port == 8099: port = 8098   # a 8099 é do serviço Cockpit YouTube na mesma box
    if port <= 0: return
    proxy = c.s("proxy").rstrip("/")
    sec = c.s("chave").strip() or proxy
    if not sec: slog("LAN: sem chave/proxy: servidor local não arrancou"); return
    LAN_TOK[0] = keys(sec)[1]
    LAN_INFO.update(fonte="chave" if c.s("chave").strip() else "proxy", n=len(sec),
                    fp=hashlib.sha256(("cockpit-sc-fp|" + sec).encode()).hexdigest()[:6], desde=int(time.time()))
    try:
        srv = ThreadingHTTPServer(("0.0.0.0", port), LanHandler)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        slog("Rede local: a box responde em http://<ip-da-box>:%d (sem cloud)" % port)
    except Exception as e: slog("LAN: não arrancou na porta %d (%s)" % (port, e))

def relay_loop(c):
    if not c.b("relay_ativo", True):
        slog("Relay cloud desligado (relay_ativo=0): a app liga-se à box pela rede local"); return
    proxy = c.s("proxy").rstrip("/")
    sec = c.s("chave").strip() or proxy
    rb = c.s("relay").rstrip("/") or relay_base(proxy)
    if not sec or not rb:
        slog("Relay desligado: sem proxy= na configuração (o Cockpit não vê o estado, mas a box controla na mesma)"); return
    bid, tok = keys(sec)
    url = rb.replace("https://", "wss://", 1) + "/ws/" + bid + "?tok=" + tok
    slog("Relay %s · id %s" % (rb.replace("https://", ""), bid))
    wait = 2
    while True:
        ws = WS(url)
        try:
            ws.connect(); wait = 2
            slog("ligado ao relay")
            def keep():
                while ws.alive:
                    time.sleep(20)
                    try: ws.send_text("k")
                    except Exception: break
            threading.Thread(target=keep, daemon=True).start()
            while True:
                op, d = ws.recv()
                if op == 0x9: ws._send(0xA, d); continue
                if op == 0x8: raise IOError("relay fechou")
                if op == 0x1:
                    try: q = json.loads(d.decode("utf-8"))
                    except Exception: continue
                    threading.Thread(target=serve, args=(ws, q, tok), daemon=True).start()
        except Exception as e:
            slog("relay em baixo: %s · nova tentativa em %d s" % (e, wait))
        finally:
            ws.close()
        time.sleep(wait); wait = min(wait * 2, 60)

# ------------------------------------------------------------------ principal
def pick_dir(c):
    for d in [c.s("pasta")] + ["/media/hdd/solarcharge", "/media/usb/solarcharge"]:
        if not d: continue
        try:
            os.makedirs(d, exist_ok=True)
            if os.access(d, os.W_OK): return d
        except Exception:
            pass
    return None

def set_tz(c):
    z = c.s("fuso", "Europe/Lisbon")
    if z.lower() == "auto": return
    # Portugal continental: WET/WEST (mesma regra de verão da UE); se a box tiver a base de fusos usa-se o nome
    os.environ["TZ"] = z if os.path.exists("/usr/share/zoneinfo/" + z) else ("WET0WEST,M3.5.0/1,M10.5.0/2" if z == "Europe/Lisbon" else z)
    try: time.tzset()
    except Exception: pass

def run():
    c = Conf(CONF)
    set_tz(c)
    d = pick_dir(c)
    _logfile[0] = d
    if not c.s("tessie_token") or not c.s("vin"):
        slog("Configuração em falta: edita %s (tessie_token=… e vin=…)" % CONF); sys.exit(2)
    io = RealIO(c)
    sol = Solar(c, io, d)
    if d:
        SESS_FILE[0] = os.path.join(d, "sessoes.json")
        try: SESS_JSON[0] = open(SESS_FILE[0], encoding="utf-8").read() if os.path.exists(SESS_FILE[0]) else "[]"
        except Exception: SESS_JSON[0] = "[]"
    p = sol.params()
    slog("SolarCharge na box v%s · %s · hora %s · janela %s-%s · %d–%d A · margem %s · pasta %s" % (
        VERSION, "CONTROLO ATIVO" if p["live"] else "só observação (controlo=0)", time.strftime("%H:%M"), fmt_hm(p["win"][0]), fmt_hm(p["win"][1]),
        p["min_a"], p["max_a"], "automática (começa em %d W)" % sol.margin_w if p["auto"] else "%d W" % p["fixed_margin"], d or "(sem disco: só memória)"))
    if sys.platform.startswith("linux") and os.path.isdir("/proc"):
        kill_old_copies(); time.sleep(1)
    lan_start(c)
    threading.Thread(target=relay_loop, args=(c,), daemon=True).start()
    n = 0
    while True:
        t0 = time.monotonic()
        if c.changed():
            c.load(); slog("Configuração relida")
        try:
            sol.step()
        except Exception as e:
            slog("Ciclo falhou: %s: %s" % (type(e).__name__, e))
            sol.say("erro", "Erro: %s" % e)
        p = sol.params()
        if sol.msg != sol.last_msg_logged: sol.last_msg_logged = sol.msg; slog("Decisão: %s" % sol.msg)
        try: STATUS["json"] = json.dumps(sol.status(time.time(), p), ensure_ascii=False)
        except Exception as e: slog("estado: %s" % e)
        try:
            with open("/tmp/solarcharge-estado.json", "w") as fh: fh.write(STATUS["json"])
        except Exception: pass
        n += 1
        if n % 20 == 0: sol.save_state()
        lt = time.localtime(); mn = lt.tm_hour * 60 + lt.tm_min
        a, b = p["win"]
        busy = in_range(mn, (a - 15) % 1440, (b + 15) % 1440) or sol.charging or sol.owned
        step = c.i("intervalo", 30) if busy else c.i("intervalo_noite", 300)
        time.sleep(max(5.0, max(step, 15) - (time.monotonic() - t0)))

def teste():
    c = Conf(CONF); set_tz(c); io = RealIO(c)
    print("Inversor:", end=" ")
    try:
        r = io.inverter(); print("PV %d W · consumo %s · rede %s" % (r.pv, r.load, r.grid))
    except Exception as e: print("FALHOU: %s: %s" % (type(e).__name__, e))
    print("Carro:", end=" ")
    try: print(io.car_state())
    except TessieAuth: print("FALHOU: token da Tessie recusado")
    except Exception as e: print("FALHOU: %s: %s" % (type(e).__name__, e))
    p = Solar(c, io, None).params()
    print("Hora da box: %s · janela %s-%s · %s" % (time.strftime("%d/%m/%Y %H:%M"), fmt_hm(p["win"][0]), fmt_hm(p["win"][1]), "controlo ATIVO" if p["live"] else "só observação"))

def detetar():
    """Procura o inversor na rede local: testa a porta Modbus (502) em todos os endereços da sub-rede e tenta ler o PV."""
    c = Conf(CONF)
    try:
        u = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); u.connect(("192.168.1.1", 9)); me = u.getsockname()[0]; u.close()
    except Exception: me = c.s("inversor") or "192.168.1.2"
    base = os.environ.get("SC_REDE") or ".".join(me.split(".")[:3])
    porta, unit, fn = c.i("inversor_porta", 502), c.i("inversor_unidade", 1), c.i("inversor_funcao", 4)
    print("A procurar na rede %s.0/24 (porta %d)... demora ~20 s" % (base, porta))
    achados, lock = [], threading.Lock()
    def sonda(ip):
        try: s = socket.create_connection((ip, porta), timeout=1.2)
        except Exception: return
        info = "porta aberta"
        try:
            s.settimeout(2)
            for un in (unit, 1, 0, 255):
                for f in (fn, 3, 4):
                    try:
                        p = Inverter._regs(s, 1, un, f, 1, 2)
                        w = Inverter._w(p[0], p[1], c.x("inversor_escala", 0.1))
                        info = "Modbus OK (unidade %d, função %d) · PV %s W" % (un, f, "?" if w is None else int(w))
                        raise StopIteration
                    except StopIteration: raise
                    except Exception:
                        try: s.close(); s = socket.create_connection((ip, porta), timeout=1.2); s.settimeout(2)
                        except Exception: raise StopIteration
        except StopIteration: pass
        finally:
            try: s.close()
            except Exception: pass
        with lock: achados.append((ip, info))
    th = []
    for i in range(1, 255):
        t = threading.Thread(target=sonda, args=("%s.%d" % (base, i),)); t.daemon = True; t.start(); th.append(t)
        if len(th) % 60 == 0: time.sleep(0.4)
    for t in th: t.join(8)
    achados.sort(key=lambda a: tuple(int(x) for x in a[0].split(".")))
    if not achados:
        print("Nenhum aparelho com a porta %d aberta. O dongle do inversor provavelmente não tem Modbus TCP (ou está desligado)." % porta); return
    for ip, info in achados: print("  %s  %s" % (ip, info))
    bons = [a for a in achados if a[1].startswith("Modbus OK")]
    if len(bons) == 1:
        print("\nInversor encontrado: %s" % bons[0][0])
        if len(sys.argv) > 2 and sys.argv[2] == "gravar":
            txt = open(CONF).read() if os.path.exists(CONF) else ""
            if re.search(r"(?m)^inversor\s*=", txt): txt = re.sub(r"(?m)^inversor\s*=.*$", "inversor=" + bons[0][0], txt)
            else: txt += "\ninversor=" + bons[0][0] + "\n"
            open(CONF, "w").write(txt); print("Gravado em %s. Faz: /etc/init.d/solarcharge restart" % CONF)
        else: print("Para gravar na configuração: /etc/init.d/solarcharge detetar gravar")

if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "teste": teste()
    elif len(sys.argv) > 1 and sys.argv[1] == "detetar": detetar()
    else: run()
