#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Cockpit · YouTube na box Enigma2 (OpenPLi / OpenATV, Python 3)

Faz na box de casa o que a app Cockpit Cast faz no telemóvel: liga-se ao relay da tua Cloudflare
(Worker «cockpit-relay»), recebe os pedidos do Cockpit no Tesla, vai buscar o vídeo ao YouTube pela
internet de casa e devolve-o como HLS (vídeo e som em pedaços fMP4).

Usa só a biblioteca padrão do Python. Configuração em /etc/cockpit-yt.conf:
    proxy=https://cockpit-proxy.<conta>.workers.dev
    chave=<a mesma chave do Cockpit; vazio = usa o endereço do proxy>
"""
import html as _html
import base64, collections, hashlib, hmac, json, math, os, random, re, socket, ssl, struct, sys, threading, time
import urllib.error, urllib.parse, urllib.request
try: import gzip
except ImportError: gzip = None   # imagem sem python3-compression: o mapa fica só em memória

VERSION = "1.64"
CONF = os.environ.get("COCKPIT_YT_CONF", "/etc/cockpit-yt.conf")
ALPH = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
MAXH = 480

UA_IOS = "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)"
UA_VR = "com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip"
UA_SAFARI = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15,gzip(gfe)"
UA_VISION = "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15"
CLIENT_NAMES = {0: "IOS", 1: "ANDROID_VR", 4: "VISIONOS"}

# ------------------------------------------------------------------ registo
LOG = collections.deque(maxlen=400)
T_ARRANQUE = time.time()
LOG_MAX = 1500000   # o registo vive em /tmp (memória RAM): acima de ~1,5 MB é cortado para não encher a RAM da box
def ylog(s):
    line = time.strftime("%H:%M:%S") + " " + s
    LOG.append(line)
    try:
        print(line, flush=True)
        if os.fstat(1).st_size > LOG_MAX:
            os.ftruncate(1, 0)   # o ficheiro foi aberto com >> (O_APPEND): continua a escrever do início
            print(time.strftime("%H:%M:%S") + " (registo cortado para poupar memória; últimas linhas:)\n" + "\n".join(list(LOG)[-40:]), flush=True)
    except Exception: pass

# ------------------------------------------------------------------ configuração e chaves (iguais às do Cockpit)
def read_conf():
    c = {}
    try:
        with open(CONF, encoding="utf-8") as f:
            for l in f:
                l = l.strip()
                if not l or l.startswith("#") or "=" not in l: continue
                k, v = l.split("=", 1); c[k.strip()] = v.strip()
    except FileNotFoundError: pass
    return c

def keys(sec):
    h = hashlib.sha256(("cockpit-yt|" + sec).encode()).digest()
    tok = "".join("%02x" % b for b in h[8:20])
    hb = hashlib.sha256(("cockpit-yt-box|" + sec).encode()).digest()
    bid = "".join(ALPH[b % 32] for b in hb[:6])
    return bid, tok

def set_conf_value(key, value):
    """Atualiza (ou acrescenta) uma linha key=valor em /etc/cockpit-yt.conf, mantendo as restantes."""
    lines = []; found = False
    try:
        with open(CONF, encoding="utf-8") as f:
            for l in f:
                ls = l.rstrip("\n")
                if not found and ls.split("=", 1)[0].strip() == key and not ls.strip().startswith("#"):
                    lines.append("%s=%s" % (key, value)); found = True
                else:
                    lines.append(ls)
    except FileNotFoundError:
        pass
    if not found: lines.append("%s=%s" % (key, value))
    with open(CONF, "w", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    try: os.chmod(CONF, 0o600)
    except Exception: pass

def relay_base(proxy):
    m = re.match(r"^https://[^./]+\.([^./]+)\.workers\.dev/*$", proxy.strip(), re.I)
    return ("https://cockpit-relay." + m.group(1) + ".workers.dev") if m else None

# ------------------------------------------------------------------ HTTP
CTX = ssl.create_default_context()
try:
    import certifi  # noqa
    CTX.load_verify_locations(certifi.where())
except Exception:
    pass

class NoRedirect(urllib.request.HTTPRedirectHandler):
    pass
OPENER = urllib.request.build_opener(urllib.request.HTTPSHandler(context=CTX))

def http(url, headers=None, data=None, method=None, timeout=20):
    """Devolve (código, cabeçalhos, resposta aberta) — a resposta tem de ser lida/fechada por quem chama."""
    req = urllib.request.Request(url, data=data, headers=headers or {}, method=method)
    try:
        r = OPENER.open(req, timeout=timeout)
        return r.status, r.headers, r
    except urllib.error.HTTPError as e:
        return e.code, e.headers, e

# ------------------------------------------------------------------ v1.60: dados de um restaurante ou hotel sem contas nem chaves:
# OpenStreetMap (telefone, site, categoria do hotel) e os dados que o próprio site publica para os motores de busca (schema.org: avaliação, preço, horário)
SIT = {"c": None, "lk": threading.Lock()}
def _sit_f(): return os.path.join(mapa_dir() or LUG_DIR, "sitios.json")
def _nm(s):
    import unicodedata
    return re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFKD", str(s or "")).encode("ascii", "ignore").decode().lower())

def _publico(u):
    """só endereços públicos da internet: nunca a rede de casa"""
    import ipaddress
    q = urllib.parse.urlsplit(u)
    if q.scheme not in ("http", "https") or not q.hostname or q.port not in (None, 80, 443): return False
    try: ips = {i[4][0] for i in socket.getaddrinfo(q.hostname, q.port or 443, type=socket.SOCK_STREAM)}
    except Exception: return False
    return bool(ips) and all(ipaddress.ip_address(i.split("%")[0]).is_global for i in ips)

class _SoPublico(urllib.request.HTTPRedirectHandler):
    max_redirections = 4
    def redirect_request(self, req, fp, code, msg, hd, nu):
        if not _publico(nu): raise IOError("endereço não permitido")
        return super().redirect_request(req, fp, code, msg, hd, nu)
SIT_AB = urllib.request.build_opener(urllib.request.ProxyHandler({}), urllib.request.HTTPSHandler(context=CTX), _SoPublico)

def _preco_nivel(p, hotel):
    """«€€», «$$» ou «15-25 €» -> 1 a 4"""
    p = str(p or "").strip()
    m = re.fullmatch(r"\s*([€$£])\1{0,3}\s*", p)
    if m: return len(p.strip())
    v = [float(x.replace(",", ".")) for x in re.findall(r"\d+(?:[.,]\d{1,2})?", p)]
    v = [x for x in v if 1 <= x <= 2000]
    if not v or hotel: return None
    x = sum(v[:2]) / len(v[:2]); return 1 if x < 13 else 2 if x < 28 else 3 if x < 50 else 4

def _schema(t, hotel):
    """dados schema.org de uma página: {rt, nr, pr, precoTxt, tel, horario}"""
    o = {}
    def num(x):
        try: return float(str(x).replace(",", "."))
        except Exception: return None
    def ve(d, f=0):
        if f > 6: return
        if isinstance(d, list):
            for x in d[:60]: ve(x, f + 1)
            return
        if not isinstance(d, dict): return
        T = d.get("@type"); T = " ".join(map(str, T)) if isinstance(T, list) else str(T or "")
        if re.search(r"Restaurant|Hotel|Lodging|FoodEstablishment|LocalBusiness|Cafe|Bakery|BarOrPub|Hostel|Motel|BedAndBreakfast|Resort", T):
            a = d.get("aggregateRating"); a = a[0] if isinstance(a, list) and a else a
            if isinstance(a, dict) and "rt" not in o:
                v, mx = num(a.get("ratingValue")), num(a.get("bestRating")) or None; n = num(a.get("ratingCount") or a.get("reviewCount"))
                if v and v > 0:
                    mx = mx or (5 if v <= 5 else 10 if v <= 10 else 100)
                    if v <= mx: o["rt"] = round(v / mx * 5, 1); o["nr"] = int(n) if n else 0
            if d.get("priceRange") and "precoTxt" not in o:
                o["precoTxt"] = str(d["priceRange"])[:24]; n = _preco_nivel(d["priceRange"], hotel)
                if n: o["pr"] = n
            if d.get("telephone") and "tel" not in o: o["tel"] = str(d["telephone"])[:24]
            h = d.get("openingHours")
            if h and "horario" not in o: o["horario"] = ("; ".join(map(str, h)) if isinstance(h, list) else str(h))[:120]
        for k in ("@graph", "mainEntity", "department", "itemReviewed", "about", "publisher"):
            if k in d: ve(d[k], f + 1)
    for m in re.findall(r"<script[^>]+application/ld\+json[^>]*>(.*?)</script>", t, re.S | re.I)[:12]:
        try: ve(json.loads(m.strip(), strict=False))
        except Exception: continue
    return o

def _sit_osm(nome, lat, lon):
    k = _nm(nome); Q = '[out:json][timeout:12];nwr(around:90,%.6f,%.6f)["name"];out tags 60;' % (lat, lon)
    for u in OVP[:3]:
        try:
            rq = urllib.request.Request(u, data=urllib.parse.urlencode({"data": Q}).encode(), headers={"User-Agent": "cockpit-box/" + VERSION})
            with urllib.request.urlopen(rq, timeout=9, context=CTX) as r: L = json.loads(r.read(400000)).get("elements") or []
            for ex in (True, False):
                for e in L:
                    t = e.get("tags") or {}; n = _nm(t.get("name"))
                    if (t.get("amenity") or t.get("tourism") or t.get("shop")) and (n == k if ex else len(n) > 4 and len(k) > 4 and (n in k or k in n)): return t
            return {}
        except Exception: continue
    return None

def sitio_livre(nome, lat, lon):
    if not nome or not lat: return {"ok": False}
    ck = "%s|%.3f,%.3f" % (_nm(nome), lat, lon); ag = time.time()
    with SIT["lk"]:
        if SIT["c"] is None:
            try:
                with open(_sit_f(), encoding="utf-8") as f: SIT["c"] = json.load(f)
            except Exception: SIT["c"] = {}
        v = SIT["c"].get(ck)
    if v and ag - v["t"] < 14 * 86400: return v["d"]
    t = _sit_osm(nome, lat, lon)
    if t is None: return {"ok": False, "erro": "OpenStreetMap sem resposta"}
    web = (t.get("website") or t.get("contact:website") or t.get("url") or "").split(";")[0].strip()
    if web and not re.match(r"https?://", web): web = "http://" + web
    hotel = bool(t.get("tourism")); d = {"ok": True, "tel": (t.get("phone") or t.get("contact:phone") or t.get("contact:mobile") or "").split(";")[0].strip(), "web": web, "horario": t.get("opening_hours") or "", "estrelas": t.get("stars") or ""}
    if web and not re.search(r"(facebook|instagram|tripadvisor|booking|google)\.", web) and _publico(web):
        try:
            with SIT_AB.open(urllib.request.Request(web, headers={"User-Agent": "Mozilla/5.0 (compatible; cockpit-box/%s)" % VERSION, "Accept": "text/html", "Accept-Language": "pt"}), timeout=8) as r:
                x = _schema(r.read(1500000).decode("utf-8", "replace"), hotel) if "html" in (r.headers.get("Content-Type") or "") else {}
            for a, b in x.items():
                if not d.get(a): d[a] = b
        except Exception as e: ylog("sitio: %s" % type(e).__name__)
    with SIT["lk"]:
        C = SIT["c"]; C[ck] = {"t": int(ag), "d": d}
        while len(C) > 3000: C.pop(next(iter(C)))
        try: _guarda(_sit_f(), json.dumps(C, ensure_ascii=False, separators=(",", ":")).encode())
        except Exception: pass
    return d

def get_bytes(url, ua, a=None, b=None, timeout=20, tries=3):
    last = None
    for i in range(tries):
        try:
            h = {"User-Agent": ua}
            if a is not None: h["Range"] = "bytes=%d-%d" % (a, b)
            code, hd, r = http(url, h, timeout=timeout)
            d = r.read(); r.close()
            if code not in (200, 206): raise IOError("HTTP %d" % code)
            if a is not None and len(d) < b - a + 1: raise IOError("resposta curta")
            return d
        except Exception as e:
            last = e; time.sleep(0.3 * (i + 1))
    raise last

# ------------------------------------------------------------------ Foursquare (restaurantes e hotéis: telefone, site e categoria grátis até um limite por mês; estrelas, preço, horário e fotos só com créditos na conta)
FSQ_CACHE = {}; FSQ_DIA = [0, 0]; FSQ_MAX = 60; FSQ_SEM = [0]   # até quando não vale a pena pedir os campos pagos (estrelas, preço, horário e fotos)
def fsq_place(nome, lat, lon):
    k = (read_conf().get("fsqkey") or "").strip()
    if not k or not nome: return {"ok": False}
    ck = "%s|%.3f,%.3f" % (nome, lat, lon)
    hit = FSQ_CACHE.get(ck)
    if hit and time.time() - hit[0] < (86400 if hit[1].get("pago") else 21600 if hit[1].get("ok") else 3600 if not hit[1].get("erro") else 60): return hit[1]   # cada consulta paga custa uns 2 cêntimos: o mesmo sítio só se paga uma vez por dia; os erros não ficam guardados
    if len(FSQ_CACHE) > 1000: FSQ_CACHE.clear()   # a box tem pouca RAM: não deixa crescer sem limite
    def guarda(v):
        FSQ_CACHE[ck] = (time.time(), v); return v
    try:
        hh = {"Authorization": "Bearer " + k, "Accept": "application/json", "X-Places-Api-Version": "2025-06-17"}
        qp = urllib.parse.urlencode({"query": nome, "ll": "%.6f,%.6f" % (lat, lon), "radius": 400, "limit": 1})
        code, hd, r1 = http("https://places-api.foursquare.com/places/search?" + qp, hh, timeout=8)
        body = r1.read(); r1.close()
        if code != 200: raise IOError("busca HTTP %d: %s" % (code, body[:200].decode("utf-8", "replace")))
        res = json.loads(body).get("results") or []
        if not res: return guarda({"ok": False})
        fid = res[0].get("fsq_place_id") or res[0].get("fsq_id")   # a API nova chama-lhe fsq_place_id (fsq_id era o nome antigo)
        qp2 = urllib.parse.urlencode({"fields": "rating,price,tel,website,hours,categories,photos"})
        d = None; pago = True; hoje = int(time.time() // 86400)
        if FSQ_DIA[0] != hoje: FSQ_DIA[:] = [hoje, 0]
        if time.time() > FSQ_SEM[0] and FSQ_DIA[1] < FSQ_MAX:   # no máximo 60 consultas pagas por dia
            FSQ_DIA[1] += 1
            code, hd, r2 = http("https://places-api.foursquare.com/places/" + urllib.parse.quote(fid, safe="") + "?" + qp2, hh, timeout=8)
            body = r2.read(); r2.close()
            if code == 200: d = json.loads(body)
            elif code == 402 or code == 429 and b"credit" in body.lower(): FSQ_SEM[0] = time.time() + 1800; ylog("foursquare: conta sem créditos, ficam só os dados grátis")
            else: raise IOError("detalhe HTTP %d: %s" % (code, body[:200].decode("utf-8", "replace")))
        if d is None: d = res[0]; pago = False   # v1.59: a própria pesquisa já traz telefone, site e categoria
        fotos = []
        for ft in (d.get("photos") or [])[:3]:
            try: fotos.append(ft["prefix"] + "300x300" + ft["suffix"])
            except Exception: pass
        cats = [c.get("name") for c in (d.get("categories") or []) if c.get("name")]
        hrs = d.get("hours") or {}
        rt = d.get("rating")
        return guarda({
            "ok": True, "pago": pago,
            "rt": round(rt / 2, 1) if isinstance(rt, (int, float)) else None,   # a Foursquare usa 0-10; o Cockpit mostra em estrelas de 0-5
            "pr": d.get("price") if isinstance(d.get("price"), int) else None,
            "tel": d.get("tel") or "",
            "web": d.get("website") or "",
            "horario": hrs.get("display") or ("Aberto agora" if hrs.get("open_now") else ""),
            "categoria": ", ".join(cats[:2]),
            "fotos": fotos,
        })
    except Exception as e:
        ylog("foursquare: %s" % e)
        return guarda({"ok": False, "erro": str(e)})

# ------------------------------------------------------------------ YouTube
_vdata = [None, 0]
def visitor_data():
    if _vdata[0] and time.time() - _vdata[1] < 6 * 3600: return _vdata[0]
    try:
        t = get_bytes("https://www.youtube.com/sw.js_data", UA_SAFARI, tries=1).decode("utf-8", "replace")
        if t.startswith(")]}'"): t = t[4:]
        v = json.loads(t)[0][2][0][0][13]
        if v and len(v) > 10: _vdata[0], _vdata[1] = v, time.time(); return v
    except Exception as e:
        ylog("visitorData (sw.js_data): %s" % e)
    try:
        code, hd, r = http("https://www.youtube.com/?hl=pt", {"User-Agent": UA_SAFARI, "Cookie": "SOCS=CAI; CONSENT=YES+"}, timeout=15)
        t = r.read().decode("utf-8", "replace"); r.close()
        m = re.search(r'"(?:visitorData|VISITOR_DATA)":"([^"]+)"', t)
        if m: _vdata[0], _vdata[1] = m.group(1), time.time(); return m.group(1)
    except Exception as e:
        ylog("visitorData (página): %s" % e)
    return None

def ua_of(cli): return UA_VISION if cli == 4 else UA_VR if cli == 1 else UA_IOS

def player(vid, cli):
    if cli == 4:
        client = {"clientName": "VISIONOS", "clientVersion": "1.02", "deviceMake": "Apple", "deviceModel": "RealityDevice17,1",
                  "userAgent": UA_VISION, "osName": "visionOS", "osVersion": "26.5.23O471"}
        cname, cver = "101", "1.02"
    elif cli == 1:
        client = {"clientName": "ANDROID_VR", "clientVersion": "1.65.10", "deviceMake": "Oculus", "deviceModel": "Quest 3",
                  "androidSdkVersion": 32, "osName": "Android", "osVersion": "12L"}
        cname, cver = "28", "1.65.10"
    else:
        client = {"clientName": "IOS", "clientVersion": "20.10.4", "deviceMake": "Apple", "deviceModel": "iPhone16,2",
                  "osName": "iPhone", "osVersion": "18.3.2.22D82"}
        cname, cver = "5", "20.10.4"
    client.update({"hl": "pt", "gl": "PT"})
    vd = visitor_data()
    if vd: client["visitorData"] = vd
    body = json.dumps({"context": {"client": client}, "videoId": vid, "contentCheckOk": True, "racyCheckOk": True}).encode()
    h = {"Content-Type": "application/json", "User-Agent": ua_of(cli), "X-YouTube-Client-Name": cname,
         "X-YouTube-Client-Version": cver, "Origin": "https://www.youtube.com"}
    if vd: h["X-Goog-Visitor-Id"] = vd
    code, hd, r = http("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", h, data=body, method="POST", timeout=20)
    t = r.read(); r.close()
    if code >= 400: raise IOError("YouTube HTTP %d" % code)
    return json.loads(t.decode("utf-8", "replace"))

def status(j):
    ps = (j or {}).get("playabilityStatus") or {}
    s = ps.get("status", "?")
    return s + (" (%s)" % ps["reason"] if ps.get("reason") else "")
def okj(j): return status(j).startswith("OK")

def u32(b, p): return struct.unpack(">I", b[p:p + 4])[0]
def u64(b, p): return struct.unpack(">Q", b[p:p + 8])[0]

def sidx(b, anchor):
    p = 0
    while p + 8 <= len(b):
        sz = u32(b, p)
        if b[p + 4:p + 8] == b"sidx": break
        if sz < 8: raise IOError("sidx inválido")
        p += sz
    if p + 8 > len(b): raise IOError("sem sidx")
    box_end = p + u32(b, p)
    ver = b[p + 8]
    q = p + 16
    ts = u32(b, q); q += 4
    if ver == 0: fo = u32(b, q + 4); q += 8
    else: fo = u64(b, q + 8); q += 16
    q += 2
    cnt = struct.unpack(">H", b[q:q + 2])[0]; q += 2
    off = anchor + (box_end - len(b)) + fo
    out = []
    for _ in range(cnt):
        if q + 12 > len(b): break
        size = u32(b, q) & 0x7fffffff; dur = u32(b, q + 4)
        out.append((off, size, dur * 1000 // ts if ts else 5000))
        off += size; q += 12
    if not out: raise IOError("sidx vazio")
    return out

def playlist(f, seg, ua):
    i0, i1 = int(f["initRange"]["start"]), int(f["initRange"]["end"])
    x0, x1 = int(f["indexRange"]["start"]), int(f["indexRange"]["end"])
    L = sidx(get_bytes(f["url"], ua, x0, x1), x1 + 1)
    mx = max(1, max((s[2] + 999) // 1000 for s in L))
    o = ["#EXTM3U", "#EXT-X-VERSION:7", "#EXT-X-TARGETDURATION:%d" % mx, "#EXT-X-PLAYLIST-TYPE:VOD",
         "#EXT-X-MEDIA-SEQUENCE:0", "#EXT-X-INDEPENDENT-SEGMENTS", '#EXT-X-MAP:URI="%s",BYTERANGE="%d@%d"' % (seg, i1 - i0 + 1, i0)]
    for s in L:
        o += ["#EXTINF:%.3f," % (s[2] / 1000.0), "#EXT-X-BYTERANGE:%d@%d" % (s[1], s[0]), seg]
    o.append("#EXT-X-ENDLIST")
    return "\n".join(o) + "\n"

def codecs(f):
    m = re.search(r'codecs="([^"]+)"', f.get("mimeType", ""))
    return m.group(1) if m else ""

SESS = {}
def put(s):
    sid = "".join(random.choice("abcdefghijklmnopqrstuvwxyz0123456789") for _ in range(12))
    # 1.30: a hora entra antes de arrumar as sessões antigas; antes, com 30 sessões guardadas, a nova (sem hora) era
    # a primeira a sair e todos os vídeos seguintes davam logo «Sessão expirada» (HTTP 410)
    s["t"] = time.time()
    SESS[sid] = s
    if len(SESS) > 60:
        for k in sorted(SESS, key=lambda k: SESS[k].get("t", 0))[:len(SESS) - 60]: SESS.pop(k, None)
    return sid

def dash(j, vid, tp, maxh, aud_id, cli, so=False):
    sd = j.get("streamingData") or {}; vd = j.get("videoDetails") or {}
    r = {"ok": True, "id": vid, "title": vd.get("title", ""), "author": vd.get("author", ""),
         "seconds": int(vd.get("lengthSeconds") or 0), "live": bool(vd.get("isLive"))}
    th = ((vd.get("thumbnail") or {}).get("thumbnails") or [])
    if th: r["thumb"] = th[-1].get("url", "")
    if vd.get("isLive") and sd.get("hlsManifestUrl"):
        r["hls"] = tp + "/yl/live.m3u8?url=" + urllib.parse.quote(sd["hlsManifestUrl"], safe="")
        return r
    bv = None; aud = collections.OrderedDict(); hs = set()
    for f in sd.get("adaptiveFormats") or []:
        if "url" not in f or "indexRange" not in f or "initRange" not in f: continue
        m = f.get("mimeType", "")
        if m.startswith("video/mp4") and "avc1" in m:
            hs.add(f.get("height", 0))
            h, fps = f.get("height", 0), f.get("fps", 30)
            if h > maxh: continue
            if bv is None: bv = f; continue
            bh, bf = bv.get("height", 0), bv.get("fps", 30)
            if (h > bh and "av01" not in bv.get("mimeType", "")) or (h == bh and bf > 30 and fps <= 30 and "avc1" in bv.get("mimeType", "")): bv = f
        elif m.startswith("video/mp4") and "av01" in m and f.get("height", 0) > 1080:
            # 1.24: acima de 1080p o YouTube só tem AV1 (ou VP9): em mp4/av01 entra no mesmo HLS fMP4; só quando o Cockpit pede > 1080p
            h, fps = f.get("height", 0), f.get("fps", 30); hs.add(h)
            if h > maxh: continue
            bh = bv.get("height", 0) if bv else 0
            if bv is None or h > bh or (h == bh and bv.get("fps", 30) > 30 and fps <= 30): bv = f
        elif m.startswith("audio/mp4") and "mp4a" in m and not f.get("isDrc"):
            at = f.get("audioTrack") or {}; aid = at.get("id", "")
            cur = aud.get(aid)
            if cur is None or (f.get("bitrate", 0) > cur.get("bitrate", 0) and f.get("bitrate", 0) <= 200000): aud[aid] = f
    ba = None
    for aid, f in aud.items():
        at = f.get("audioTrack") or {}
        if aud_id and aud_id == aid: ba = f; break
        if ba is None or at.get("audioIsDefault"): ba = f
    r["qualidades"] = sorted(h for h in hs if h > 0)
    r["audios"] = [{"id": aid, "nome": (f.get("audioTrack") or {}).get("displayName", "Original"), "def": (f.get("audioTrack") or {}).get("audioIsDefault", True)} for aid, f in aud.items()]
    s = {"id": vid, "cli": cli, "ua": ua_of(cli), "maxh": maxh, "aud": aud_id}
    if ba: s["at"] = (ba.get("audioTrack") or {}).get("id", "")
    if so and ba:
        # 1.63: só música: não precisa de vídeo nem das listas de bocados (menos dois pedidos ao YouTube); antes, sem vídeo em 144p não havia som
        r["_vlen"] = int(ba.get("contentLength") or 0)
        s.update(a=ba["url"], ai=ba.get("itag"))
        r.update(som=tp + "/yh/" + put(s) + "/a.mp4", audio=s["at"])
        return r
    if bv and ba:
        r["_vlen"] = int(bv.get("contentLength") or 0)
        s.update(v=bv["url"], a=ba["url"], vi=bv.get("itag"), ai=ba.get("itag"))
        s["vpl"] = playlist(bv, "v.mp4", s["ua"]); s["apl"] = playlist(ba, "a.mp4", s["ua"])
        vc, ac = codecs(bv), codecs(ba)
        s["master"] = ("#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-INDEPENDENT-SEGMENTS\n"
                       '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="Áudio",DEFAULT=YES,AUTOSELECT=YES,URI="a.m3u8"\n'
                       "#EXT-X-STREAM-INF:BANDWIDTH=%d,RESOLUTION=%dx%d%s,AUDIO=\"a\"\nv.m3u8\n" % (
                           bv.get("bitrate", 1500000) + ba.get("bitrate", 128000), bv.get("width", 0), bv.get("height", 0),
                           (',CODECS="%s%s"' % (vc, "," + ac if ac else "")) if vc else ""))
        sid = put(s)
        r.update(hls=tp + "/yh/" + sid + "/master.m3u8", height=bv.get("height", 0), audio=(ba.get("audioTrack") or {}).get("id", ""))
        return r
    best = None
    for f in sd.get("formats") or []:
        if "url" in f and (best is None or f.get("height", 0) > best.get("height", 0)): best = f
    if best:
        s.update(m=best["url"], mi=best.get("itag")); r["_vlen"] = int(best.get("contentLength") or 0)
        sid = put(s)
        r.update(mp4=tp + "/yh/" + sid + "/m.mp4", height=best.get("height", 0))
        return r
    return {"ok": False, "status": "SEM_FORMATOS", "motivo": "sem formatos com endereço"}

def renew(s):
    try:
        j = player(s["id"], s["cli"])
        if not okj(j): return False
        sd = j.get("streamingData") or {}
        by = {f.get("itag"): f for f in (sd.get("adaptiveFormats") or []) + (sd.get("formats") or []) if "url" in f}
        ok = False
        for f in sd.get("adaptiveFormats") or []:   # 1.63: com várias línguas o mesmo itag repete-se: fica a faixa que estava a tocar
            if "url" in f and f.get("itag") == s.get("ai") and (f.get("audioTrack") or {}).get("id", "") == s.get("at", "") and not f.get("isDrc"): by[s["ai"]] = f; break
        for k, ik in (("v", "vi"), ("a", "ai"), ("m", "mi")):
            if s.get(ik) in by: s[k] = by[s[ik]]["url"]; ok = True
        return ok
    except Exception as e:
        ylog("renovar: %s" % e); return False

def probe(url, length, ua):
    off = int(length * 0.7) if length > 0 else 6000000
    try:
        code, hd, r = http(url, {"User-Agent": ua, "Range": "bytes=%d-%d" % (off, off + 2047)}, timeout=10)
        try: r.read(4096)
        except Exception: pass
        r.close()
        if code in (200, 206) or (code == 416 and length <= 0): return None
        return "HTTP %d aos %d MB" % (code, off // 1048576)
    except Exception as e:
        return str(e)

def open_video(vid, tp, maxh, aud_id, so=False):
    if maxh < 144: maxh = MAXH
    diag = ["box Enigma2 v" + VERSION]
    diag.append("visitorData: ok" if visitor_data() else "visitorData: não obtida")
    first = None
    for cli in (4, 1, 0):
        name = CLIENT_NAMES[cli]
        try:
            j = player(vid, cli); diag.append("%s: %s" % (name, status(j)))
            if not okj(j): continue
            if first is None: first = (j, cli)
            if (j.get("videoDetails") or {}).get("isLive"):
                r = dash(j, vid, tp, maxh, aud_id, cli, so); r["via"] = "box-" + name.lower(); r["diag"] = diag; return r
            r = dash(j, vid, tp, maxh, aud_id, cli, so)
            if not r.get("ok"): diag.append("%s: %s" % (name, r.get("motivo"))); continue
            m = re.search(r"/yh/([a-z0-9]+)/", r.get("som") or r.get("hls") or r.get("mp4") or "")
            s = SESS.get(m.group(1)) if m else None
            pe = probe(s.get("v") or s.get("m") or s.get("a"), r.get("_vlen", 0), s["ua"]) if s else "sem sessão"
            diag.append("%s: %s" % (name, "passou na prova" if pe is None else "recusado (%s)" % pe))
            if pe is None or cli == 0:
                r["via"] = "box-" + name.lower(); r["diag"] = diag
                for d in diag: ylog("youtube: " + d)
                return r
        except Exception as e:
            diag.append("%s: erro %s" % (name, e))
    for d in diag: ylog("youtube: " + d)
    return {"ok": False, "status": "ERRO", "motivo": " · ".join(diag), "diag": diag}

# ------------------------------------------------------------------ respostas (pelo relay)
class Resp:
    """Liga as respostas às tramas do relay: [id:4][tipo:1][dados] — 1 cabeçalho JSON, 2 bytes, 3 fim, 4 erro."""
    def __init__(self, ws, rid): self.ws, self.rid = ws, rid
    def _f(self, t, d=b""): self.ws.send_bin(struct.pack(">IB", self.rid, t) + d)
    def head(self, code, h): self._f(1, json.dumps({"s": code, "h": h}).encode())
    def data(self, d):
        for i in range(0, len(d), 65536): self._f(2, d[i:i + 65536])
    def end(self): self._f(3)
    def error(self, why): self._f(4, str(why).encode()[:500])
    corta = error
    def full(self, code, ctype, body):
        if isinstance(body, str): body = body.encode()
        self.head(code, {"content-type": ctype, "content-length": str(len(body))}); self.data(body); self.end()

M3U = "application/vnd.apple.mpegurl"

def rewrite_m3u8(text, base):
    out = []
    for l in text.split("\n"):
        t = l.strip()
        if t and not t.startswith("#"):
            out.append("x?url=" + urllib.parse.quote(urllib.parse.urljoin(base, t), safe=""))
        elif 'URI="' in t:
            out.append(re.sub(r'URI="([^"]+)"', lambda m: 'URI="x?url=' + urllib.parse.quote(urllib.parse.urljoin(base, m.group(1)), safe="") + '"', l))
        else: out.append(l)
    return "\n".join(out)

def proxy_any(resp, url, ua, rng):
    h = {"User-Agent": ua}
    if rng: h["Range"] = rng
    code, hd, r = http(url, h, timeout=25)
    ct = hd.get("Content-Type", "") if hd else ""
    if code < 400 and (".m3u8" in url.split("?")[0] or "/hls_playlist/" in url or "mpegurl" in ct.lower()):
        t = r.read().decode("utf-8", "replace"); r.close()
        resp.full(200, M3U, rewrite_m3u8(t, r.geturl() if hasattr(r, "geturl") else url)); return
    hh = {"content-type": ct or "application/octet-stream"}
    for k in ("Content-Length", "Content-Range", "Accept-Ranges"):
        if hd and hd.get(k): hh[k.lower()] = hd.get(k)
    resp.head(code, hh)
    while True:
        d = r.read(65536)
        if not d: break
        resp.data(d)
    r.close(); resp.end()

# 1.27: o YouTube corta/abranda pedidos grandes de uma só vez (um vídeo/música de vários minutos inteiro): o leitor pedia «bytes=0-»
# e o som nunca chegava (clipes curtos davam porque cabem num pedido). Agora a box pede ao YouTube aos bocados de 4 MB e entrega
# ao leitor como um só fluxo contínuo, com o tamanho total certo.
YT_CH = 4 * 1048576
def yt_bytes(resp, method, s, f, rng):
    m = re.match(r"bytes=(\d+)-(\d*)$", (rng or "bytes=0-").strip())
    if method == "HEAD" or not m: return _yt_bytes_one(resp, method, s, f, rng)
    a = int(m.group(1)); b = int(m.group(2)) if m.group(2) else None
    if b is not None and b - a < YT_CH: return _yt_bytes_one(resp, method, s, f, rng)
    def fetch(x, y):
        code, hd = 0, None
        for att in range(3):
            u = s.get({"v.mp4": "v", "a.mp4": "a"}.get(f, "m"))
            if not u: return 404, None, None
            code, hd, r = http(u, {"User-Agent": s["ua"], "Range": "bytes=%d-%d" % (x, y)}, timeout=25)
            if code not in (403, 410): return code, hd, r
            try: r.close()
            except Exception: pass
            if not renew(s): break
        return code, hd, None
    code, hd, r = fetch(a, a + YT_CH - 1 if b is None else min(b, a + YT_CH - 1))
    mt = re.search(r"/(\d+)", (hd.get("Content-Range") if hd else "") or "")
    if r is None or code != 206 or not mt:
        if r is not None:
            try: r.close()
            except Exception: pass
        return _yt_bytes_one(resp, method, s, f, rng)
    total = int(mt.group(1)); end = total - 1 if b is None else min(b, total - 1)
    resp.head(206, {"content-type": "audio/mp4" if f.startswith("a") else "video/mp4", "content-length": str(end - a + 1),
                    "content-range": "bytes %d-%d/%d" % (a, end, total), "accept-ranges": "bytes"})
    # 1.63: um corte a meio é retomado no mesmo byte (até 4 vezes seguidas). Se não der mesmo, a ligação é cortada: assim o leitor sabe que falhou;
    # antes ficava à espera dos bytes que faltavam e o som parava sem aviso
    pos, t0, n, falhas = a, time.time(), 0, 0
    try:
        while pos <= end:
            p0 = pos
            while r is not None:
                try: d = r.read(65536)
                except Exception as e: ylog("corte do YouTube em %s aos %d KB: %s" % (f, pos // 1024, e)); break
                if not d: break
                d = d[:end - pos + 1]; resp.data(d); pos += len(d); n += len(d)
                if pos > end: break
            try: r and r.close()
            except Exception: pass
            r = None
            if pos > end: break
            falhas = 0 if pos > p0 else falhas + 1
            if falhas > 4: break
            if falhas: time.sleep(.4 * falhas)
            try: code, hd, r = fetch(pos, min(end, pos + YT_CH - 1))
            except Exception as e: code, r = 0, None; ylog("bocados %s: %s" % (f, e))
            if r is not None and code != 206:   # um 200 traria o ficheiro desde o início
                try: r.close()
                except Exception: pass
                r = None
    finally:
        try: r and r.close()
        except Exception: pass
    if pos > end: resp.end()
    else: resp.corta("parou aos %d de %d KB" % (pos // 1024, total // 1024))
    ylog("fim %s aos bocados (%s) em %d ms · %d bytes de %d" % (f, rng, (time.time() - t0) * 1000, n, total))

def _yt_bytes_one(resp, method, s, f, rng):
    code, hd, r = 0, None, None
    for att in range(3):
        u = s.get({"v.mp4": "v", "a.mp4": "a"}.get(f, "m"))
        if not u: resp.full(404, "text/plain", "nao encontrado"); return
        h = {"User-Agent": s["ua"]}
        if rng: h["Range"] = rng
        code, hd, r = http(u, h, method="HEAD" if method == "HEAD" else None, timeout=25)
        if code not in (403, 410): break
        try: r.close()
        except Exception: pass
        ok = renew(s)
        ylog("YouTube %d em %s %s: endereço renovado %s" % (code, f, rng, "(ok, %s)" % CLIENT_NAMES.get(s["cli"]) if ok else "(falhou)"))
        if not ok: r = None; break
    if r is None or code in (403, 410):
        resp.full(502, "text/plain", "YouTube %d" % code); return
    hh = {"content-type": "audio/mp4" if f.startswith("a") else "video/mp4"}
    for k in ("Content-Length", "Content-Range", "Accept-Ranges"):
        if hd.get(k): hh[k.lower()] = hd.get(k)
    t0 = time.time(); n = 0
    resp.head(code, hh)
    if method != "HEAD":
        while True:
            d = r.read(65536)
            if not d: break
            resp.data(d); n += len(d)
    r.close(); resp.end()
    ylog("fim %s %s em %d ms · HTTP %d, %d bytes" % (f, rng, (time.time() - t0) * 1000, code, n))

# ------------------------------------------------------------------ canal do IPTV transcodificado (pelo relay)
# Só um canal de cada vez: um novo pedido fecha o anterior. A app manda /tcstop quando sai; há também um limite de 4 h.
TC = {"proc": None, "sid": None}
TC_LOCK = threading.Lock()

def tc_stop(sid=None):
    with TC_LOCK:
        if sid and TC.get("sid") != sid: return
        p = TC.get("proc")
        if p and p.poll() is None:
            try: p.kill(); p.wait(3)
            except Exception: pass
        TC["proc"] = None; TC["sid"] = None

def tc_serve(resp, src, sid, hh, fps, kb, ss=0, leve=False):
    ff = shutil.which("ffmpeg")
    if not ff: resp.full(500, "text/plain", "sem ffmpeg na box"); return
    tc_stop()
    cmd = [ff, "-hide_banner", "-loglevel", "error", "-threads", "0", "-skip_loop_filter", "all"] + (["-user_agent", UA_DL] if src.startswith("http") else ["-re"]) + (["-ss", str(int(ss))] if ss else []) + (["-skip_frame", "noref"] if leve else []) + ["-i", src,
           "-vf", "fps=%d,scale=-2:%d:flags=fast_bilinear" % (fps, hh), "-c:v", "libx264", "-preset", "ultrafast", "-tune", "zerolatency",
           "-b:v", "%dk" % kb, "-maxrate", "%dk" % kb, "-bufsize", "%dk" % (kb * 2), "-g", str(fps * 2), "-c:a", "aac", "-b:a", "64k", "-ac", "2",
           "-f", "mpegts", "pipe:1"]
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    err = []
    threading.Thread(target=lambda: err.extend(p.stderr.read().decode("utf-8", "replace").strip().splitlines()[-3:]), daemon=True).start()
    sent = 0
    with TC_LOCK: TC["proc"] = p; TC["sid"] = sid
    ylog("canal transcodificado: %dp %d img/s %d kbps" % (hh, fps, kb))
    resp.head(200, {"content-type": "video/mp2t"})
    t_fim = time.time() + 4 * 3600
    try:
        while time.time() < t_fim:
            b = p.stdout.read(65536)
            if not b: break
            resp.data(b); sent += len(b)
    except Exception: pass
    finally:
        if not sent:
            time.sleep(0.5); ylog("transcodificação sem imagem: %s" % (" | ".join(err) or "o ffmpeg não produziu nada")[-300:])
        tc_stop(sid)
        try: resp.end()
        except Exception: pass

# ---------------------------------------------------------------- disco da box visto de fora (Cockpit no carro)
CTYPE = {"mp4": "video/mp4", "m4v": "video/mp4", "mkv": "video/x-matroska", "ts": "video/mp2t", "avi": "video/x-msvideo", "webm": "video/webm", "mov": "video/quicktime"}

def disk_roots(c):
    return [os.path.realpath(dl_dir(c)), os.path.realpath(rec_dir(c)), "/media/hdd/movie", "/media/usb/movie"]

def disk_file(c, p):
    f = os.path.realpath(p or "")
    return f if any(f.startswith(r + "/") for r in disk_roots(c)) and os.path.isfile(f) else None

def disk_list(c):
    out, seen = [], set()
    for d in list(DL["list"]):
        f = d.get("file", "")
        if d.get("st") != "done" or not os.path.isfile(f): continue
        seen.add(os.path.realpath(f)); st = os.stat(f)
        nm = d.get("name") or os.path.basename(f)
        if d.get("kind") == "episode" and d.get("group"): nm = "%s · T%dE%02d · %s" % (d["group"], d.get("season", 0), d.get("ep", 0), nm)
        out.append({"file": f, "name": nm, "tipo": "transferência", "logo": d.get("logo", ""), "size": st.st_size, "t": int(st.st_mtime * 1000)})
    for r in recordings(c):
        if os.path.realpath(r["file"]) in seen: continue
        out.append({"file": r["file"], "name": r["name"], "desc": r.get("desc", ""), "tipo": "gravação", "logo": "", "size": r["size"], "t": r["t"]})
    for x in out: x["ext"] = (os.path.splitext(x["file"])[1][1:] or "ts").lower()
    return sorted(out, key=lambda x: -x["t"])

def serve_file(resp, f, rng, method):
    size = os.path.getsize(f); a, b, code = 0, size - 1, 200
    m = re.match(r"bytes=(\d*)-(\d*)", rng or "")
    if m and (m.group(1) or m.group(2)):
        if m.group(1): a = int(m.group(1)); b = int(m.group(2)) if m.group(2) else size - 1
        else: a = max(0, size - int(m.group(2)))
        b = min(b, size - 1)
        if a > b: resp.full(416, "text/plain", "fora do ficheiro"); return
        code = 206
    hd = {"content-type": CTYPE.get(os.path.splitext(f)[1][1:].lower(), "application/octet-stream"), "accept-ranges": "bytes", "content-length": str(b - a + 1)}
    if code == 206: hd["content-range"] = "bytes %d-%d/%d" % (a, b, size)
    resp.head(code, hd)
    if method != "HEAD":
        with open(f, "rb") as fh:
            fh.seek(a); left = b - a + 1
            while left > 0:
                chunk = fh.read(min(262144, left))
                if not chunk: break
                resp.data(chunk); left -= len(chunk)
    resp.end()

def _route(resp, q, tok):
    try:
        method = q.get("m", "GET"); path = q.get("p", "/"); rng = (q.get("h") or {}).get("range", "")
        u = urllib.parse.urlsplit(path); qs = dict(urllib.parse.parse_qsl(u.query))
        parts = u.path.split("/")
        if len(parts) < 4 or parts[1] != "t" or parts[2] != tok:
            resp.full(403, "text/plain", "Token errado."); return
        tp, route = "/t/" + tok, parts[3]
        if route == "ylog":
            resp.full(200, "application/json; charset=utf-8", json.dumps(list(LOG), ensure_ascii=False)); return
        if route == "yt":
            vid = qs.get("id")
            if not vid: r = {"ok": True, "app": "cockpit-cast", "v": 1, "box": True, "versao": VERSION}
            elif not re.match(r"^[A-Za-z0-9_-]{11}$", vid): r = {"ok": False, "motivo": "id invalido"}
            else:
                t1 = time.time()
                try: mh = int(qs.get("h") or 0)
                except ValueError: mh = 0
                try: r = open_video(vid, tp, mh, qs.get("a") or "", qs.get("so") == "1")
                except Exception as e: r = {"ok": False, "status": "ERRO", "motivo": str(e)}
                ylog("abrir %s em %d ms · %s" % (vid, (time.time() - t1) * 1000, ("ok %s %s" % ("só som" if r.get("som") else "%sp" % r.get("height"), r.get("via"))) if r.get("ok") else r.get("motivo")))
            resp.full(200, "application/json; charset=utf-8", json.dumps(r, ensure_ascii=False)); return
        if route == "yh" and len(parts) >= 6:
            s = SESS.get(parts[4])
            if not s: resp.full(410, "text/plain", "Sessao expirada; abre o video outra vez."); return
            s["t"] = time.time(); f = parts[5]
            pl = {"master.m3u8": s.get("master"), "v.m3u8": s.get("vpl"), "a.m3u8": s.get("apl")}.get(f)
            if pl: resp.full(200, M3U, pl); return
            if f == "x" and qs.get("url"): proxy_any(resp, qs["url"], s["ua"], rng); return
            if f in ("v.mp4", "a.mp4", "m.mp4"): yt_bytes(resp, method, s, f, rng); return
            resp.full(404, "text/plain", "nao encontrado"); return
        if route in ("tc", "tc.ts") and qs.get("u", "").startswith("http"):
            tc_serve(resp, qs["u"], qs.get("s", ""), int(qs.get("h") or 480), int(qs.get("fps") or 25), int(qs.get("kbps") or 1500)); return
        if route == "disco":
            resp.full(200, "application/json; charset=utf-8", json.dumps({"ok": True, "list": disk_list(read_conf())}, ensure_ascii=False)); return
        if route == "df":
            f = disk_file(read_conf(), qs.get("p"))
            if not f: resp.full(404, "text/plain", "ficheiro não encontrado"); return
            serve_file(resp, f, rng, method); return
        if route == "dftc.ts":
            f = disk_file(read_conf(), qs.get("p"))
            if not f: resp.full(404, "text/plain", "ficheiro não encontrado"); return
            tc_serve(resp, f, qs.get("s", ""), int(qs.get("h") or 480), int(qs.get("fps") or 25), int(qs.get("kbps") or 1000), int(float(qs.get("ss") or 0)), qs.get("leve") == "1"); return
        if route == "tcstop":
            tc_stop(qs.get("s") or None); resp.full(200, "application/json; charset=utf-8", '{"ok": true}'); return
        if route == "scx" and len(parts) >= 5:
            # 1.26: ponte para a SolarCharge na mesma box (porta local 8098) quando o relay dela não responde (HTTP 503 no Cockpit)
            sub = parts[4]
            if sub not in ("sc", "scsess", "scinfo", "sclog"): resp.full(404, "text/plain", "nao encontrado"); return
            try:
                lp = 8098
                try:
                    for ln in open("/etc/solarcharge.conf", encoding="utf-8", errors="replace"):
                        m = re.match(r"\s*lan_porta\s*=\s*(\d+)", ln)
                        if m and int(m.group(1)) not in (0, 8099): lp = int(m.group(1))
                except Exception: pass
                code, hd, r = http("http://127.0.0.1:%d/%s?tok=%s" % (lp, sub, urllib.parse.quote(qs.get("sctok", ""))), {}, timeout=8)
                body = r.read(); r.close()
                resp.full(code, hd.get("Content-Type") or "application/json", body)
            except Exception as e:
                resp.full(502, "text/plain; charset=utf-8", "SolarCharge local: %s" % e)
            return
        if route == "setfsq":
            try:
                set_conf_value("fsqkey", (qs.get("k") or "").strip()); FSQ_SEM[0] = 0; FSQ_CACHE.clear()
                resp.full(200, "application/json; charset=utf-8", json.dumps({"ok": True}))
            except Exception as e:
                resp.full(500, "application/json; charset=utf-8", json.dumps({"ok": False, "erro": str(e)}))
            return
        if route == "places":
            try: lat = float(qs.get("lat") or 0)
            except ValueError: lat = 0
            try: lon = float(qs.get("lon") or 0)
            except ValueError: lon = 0
            resp.full(200, "application/json; charset=utf-8", json.dumps(fsq_place(qs.get("nome", ""), lat, lon), ensure_ascii=False)); return
        if route == "sitio":
            try: lat, lon = float(qs.get("lat") or 0), float(qs.get("lon") or 0)
            except ValueError: lat = lon = 0
            resp.full(200, "application/json; charset=utf-8", json.dumps(sitio_livre(qs.get("nome", "")[:120], lat, lon), ensure_ascii=False)); return
        if route == "yl" and qs.get("url"):
            proxy_any(resp, qs["url"], UA_IOS, rng); return
        resp.full(404, "text/plain", "nao encontrado")
    except Exception as e:
        ylog("erro em %s: %s" % (q.get("p"), e))
        try: resp.error(e)
        except Exception: pass

def serve(ws, q, tok):
    _route(Resp(ws, int(q.get("id", 0))), q, tok)

class HResp:
    """Mesma interface que Resp, mas escreve na ligação HTTP direta (https://ramaro.ddns.net/t/<tok>/…)."""
    def __init__(self, h): self.h = h; self.ini = False
    def head(self, code, hd):
        self.ini = True; self.h.send_response(code)
        for k, v in hd.items(): self.h.send_header(k, v)
        if "content-length" not in {k.lower() for k in hd}:
            self.h.send_header("Connection", "close"); self.h.close_connection = True
        self.h.send_header("Access-Control-Allow-Origin", "*")
        self.h.end_headers()
    def data(self, d):
        if self.h.command != "HEAD": self.h.wfile.write(d)
    def end(self): pass
    def corta(self, why): self.h.close_connection = True
    def error(self, why):
        if self.ini: self.corta(why)   # 1.63: a resposta já ia a meio: um segundo cabeçalho estragava o som
        else: self.full(500, "text/plain", str(why)[:500])
    def full(self, code, ctype, body):
        if isinstance(body, str): body = body.encode()
        self.head(code, {"content-type": ctype, "content-length": str(len(body))}); self.data(body)

# ------------------------------------------------------------------ WebSocket (só biblioteca padrão)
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
                   "Sec-WebSocket-Key: %s\r\nSec-WebSocket-Version: 13\r\nUser-Agent: cockpit-yt-box/%s\r\n\r\n" % (path, host, key, VERSION)).encode())
        buf = b""
        while b"\r\n\r\n" not in buf:
            d = s.recv(4096)
            if not d: raise IOError("relay fechou a ligação")
            buf += d
        head, rest = buf.split(b"\r\n\r\n", 1)
        first = head.split(b"\r\n")[0].decode("latin-1")
        if " 101 " not in first + " ":
            body = rest.decode("utf-8", "replace")[:200]
            raise IOError("%s %s" % (first, body))
        s.settimeout(None)
        # ligação meio-morta (router reiniciado, IP novo): o TCP keepalive deteta-a em ~2 min em vez de ficar parado para sempre
        try:
            raw.setsockopt(socket.SOL_SOCKET, socket.SO_KEEPALIVE, 1)
            raw.setsockopt(socket.IPPROTO_TCP, socket.TCP_KEEPIDLE, 60)
            raw.setsockopt(socket.IPPROTO_TCP, socket.TCP_KEEPINTVL, 15)
            raw.setsockopt(socket.IPPROTO_TCP, socket.TCP_KEEPCNT, 4)
        except Exception: pass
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
        if self.pending:
            out, self.pending = self.pending[:n], self.pending[n:]
        while len(out) < n:
            d = self.sock.recv(max(65536, n - len(out)))
            if not d: raise IOError("ligação fechada")
            need = n - len(out)
            out += d[:need]
            if len(d) > need: self.pending = d[need:] + self.pending
        return out

    def recv(self):
        """Devolve (opcode, dados) de uma mensagem completa."""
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
            if op >= 8: return op, d   # controlo
            if op != 0: op0 = op
            data += d
            if fin: return op0, data

    def close(self):
        self.alive = False
        try: self.sock.close()
        except Exception: pass


# ------------------------------------------------------------------ disco da box: transferências e ficheiros para a app Cockpit TV (rede de casa)
import http.server as _hs, socketserver, shutil
DL_LOCK = threading.Lock()
DL = {"list": [], "pause_until": 0, "paused": False, "cur": None, "stop": False}
UA_DL = "VLC/3.0.20 LibVLC/3.0.20"

def dl_dir(c):
    d = c.get("pasta", "").strip() or "/media/hdd/Transferencias"
    try: os.makedirs(d, exist_ok=True)
    except Exception: pass
    return d
def dl_state_file(c): return os.path.join(dl_dir(c), ".cockpit-transferencias.json")
def dl_load(c):
    try:
        with open(dl_state_file(c), encoding="utf-8") as f: DL["list"] = json.load(f)
    except Exception: DL["list"] = []
    for d in DL["list"]:
        if d.get("st") == "run": d["st"] = "queue"
def dl_save(c):
    try:
        tmp = dl_state_file(c) + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f: json.dump(DL["list"], f, ensure_ascii=False)
        os.replace(tmp, dl_state_file(c))
    except Exception as e: ylog("transferências: não guardei o estado: %s" % e)
def safe_name(s):
    r = re.sub(r"[^\w À-ÿ.()-]", "", s or "", flags=re.U).strip()
    r = re.sub(r"\s+", " ", r)
    return (r or "video")[:90]
def ext_of(u):
    p = urllib.parse.urlsplit(u).path
    m = re.search(r"\.([A-Za-z0-9]{2,4})$", p)
    e = m.group(1).lower() if m else ""
    return e if e in ("mp4", "mkv", "avi", "m4v", "mov", "ts", "webm", "mpg", "mpeg", "wmv", "flv") else "mp4"

def dl_add(c, items):
    n = 0
    with DL_LOCK:
        for it in items:
            u = it.get("url", "")
            if not u.startswith("http") or ".m3u8" in u.lower(): continue
            ex = next((d for d in DL["list"] if d["url"] == u), None)
            if ex:
                if ex["st"] in ("fail", "pause"): ex["st"] = "queue"; ex["err"] = ""; n += 1
                continue
            kind = "episode" if it.get("kind") == "episode" else "movie"
            name, group = it.get("name", ""), it.get("group", "")
            se, ep = int(it.get("season") or 0), int(it.get("ep") or 0)
            base = "%s - T%dE%02d - %s" % (safe_name(group), se, ep, safe_name(name)) if kind == "episode" else safe_name(name)
            sub = safe_name(group) if kind == "episode" and group else ""
            folder = os.path.join(dl_dir(c), sub) if sub else dl_dir(c)
            fn = os.path.join(folder, safe_name(base) + "." + ext_of(u)); k = 2
            while os.path.exists(fn) or any(d["file"] == fn for d in DL["list"]):
                fn = os.path.join(folder, "%s (%d).%s" % (safe_name(base), k, ext_of(u))); k += 1
            DL["list"].append({"id": "%x%04x" % (int(time.time() * 1000), random.randint(0, 65535)), "url": u, "name": name, "group": group,
                               "kind": kind, "sid": it.get("sid", ""), "logo": it.get("logo", ""), "season": se, "ep": ep, "file": fn,
                               "st": "queue", "err": "", "bytes": 0, "total": 0, "t": int(time.time() * 1000)})
            n += 1
        dl_save(c)
    if n: DL["paused"] = False
    return n

def dl_worker(c):
    while True:
        try:
            if DL["paused"] or time.time() < DL["pause_until"]: time.sleep(2); continue
            with DL_LOCK: d = next((x for x in DL["list"] if x["st"] in ("queue", "run")), None)
            if not d: time.sleep(3); continue
            DL["cur"] = d["id"]; DL["stop"] = False; d["st"] = "run"; d["err"] = ""
            tries = 0; last_have = -1
            while not DL["stop"] and not DL["paused"]:
                if time.time() < DL["pause_until"]: d["err"] = "em espera: estás a ver TV"; time.sleep(2); continue
                have = os.path.getsize(d["file"]) if os.path.exists(d["file"]) else 0
                if have > last_have: tries = 0; last_have = have
                try:
                    if dl_fetch(c, d) == "yield": continue
                    break
                except Exception as e:
                    if DL["stop"] or DL["paused"]: break
                    tries += 1; m = str(e)
                    hard = isinstance(e, ValueError)
                    ylog("transferência «%s»: falha aos %d MB: %s · tentativa %d" % (d["name"], d["bytes"] // 1048576, m, tries))
                    if (hard and tries >= 3) or tries >= 40: d["st"] = "fail"; d["err"] = m; break
                    w = min(60, 4 * tries); d["err"] = "a tentar de novo daqui a %d s · %s" % (w, m)
                    for _ in range(w):
                        if DL["stop"] or DL["paused"]: break
                        time.sleep(1)
            if d["st"] == "run" and (DL["stop"] or DL["paused"]): d["st"] = "pause" if d in DL["list"] else d["st"]
            DL["cur"] = None
            with DL_LOCK: dl_save(c)
        except Exception as e:
            ylog("transferências: erro %s" % e); time.sleep(5)

def dl_fetch(c, d):
    os.makedirs(os.path.dirname(d["file"]), exist_ok=True)
    have = os.path.getsize(d["file"]) if os.path.exists(d["file"]) else 0
    if d.get("total") and have >= d["total"]: d["st"] = "done"; d["bytes"] = have; return
    h = {"User-Agent": UA_DL}
    if have: h["Range"] = "bytes=%d-" % have
    code, hd, r = http(d["url"], h, timeout=45)
    if code == 416 and have: r.close(); d["st"] = "done"; d["bytes"] = have; return
    if code in (404, 410): r.close(); raise ValueError("HTTP %d (o título já não está no servidor)" % code)
    if code not in (200, 206): r.close(); raise IOError("HTTP %d%s" % (code, " (limite de ligações da conta)" if code in (403, 429, 458, 503, 509) else ""))
    append = code == 206 and have > 0
    if not append: have = 0
    ln = int(hd.get("Content-Length") or 0)
    cr = hd.get("Content-Range") or ""
    if "/" in cr:
        try: d["total"] = int(cr.rsplit("/", 1)[1])
        except ValueError: pass
    elif ln: d["total"] = have + ln
    free = shutil.disk_usage(os.path.dirname(d["file"])).free
    if ln and ln > free: r.close(); raise ValueError("sem espaço no disco da box")
    d["bytes"] = have; t0 = time.time(); b0 = have
    with open(d["file"], "ab" if append else "wb") as f:
        while True:
            if DL["stop"] or DL["paused"] or time.time() < DL["pause_until"]:
                r.close()
                if time.time() < DL["pause_until"]: d["err"] = "em espera: estás a ver TV"; return "yield"
                return None
            b = r.read(262144)
            if not b: break
            f.write(b); d["bytes"] += len(b)
            if time.time() - t0 > 2: d["spd"] = int((d["bytes"] - b0) / (time.time() - t0)); t0 = time.time(); b0 = d["bytes"]
    r.close()
    if d.get("total") and d["bytes"] < d["total"]: raise IOError("ligação cortada aos %d%%" % (d["bytes"] * 100 // d["total"]))
    d["st"] = "done"; d["err"] = ""; d["total"] = d.get("total") or d["bytes"]
    ylog("transferência acabou: %s (%d MB)" % (d["name"], d["bytes"] // 1048576))


# ------------------------------------------------------------------ gravações de canais em direto para o disco da box
REC_LOCK = threading.Lock()
REC = {"list": [], "running": {}}
def rec_dir(c):
    d = c.get("gravacoes", "").strip() or "/media/hdd/movie"
    try: os.makedirs(d, exist_ok=True)
    except Exception: pass
    return d
def rec_state_file(c): return os.path.join(dl_dir(c), ".cockpit-gravacoes.json")
def rec_load(c):
    try:
        with open(rec_state_file(c), encoding="utf-8") as f: REC["list"] = json.load(f)
    except Exception: REC["list"] = []
    now = time.time() * 1000
    for r in REC["list"]:
        if r.get("st") == "rec": r["st"] = "sched" if now < r["end"] + r.get("post", 0) else ("done" if r.get("bytes", 0) > 200000 else "fail")
def rec_save(c):
    try:
        tmp = rec_state_file(c) + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f: json.dump(REC["list"], f, ensure_ascii=False)
        os.replace(tmp, rec_state_file(c))
    except Exception as e: ylog("gravações: não guardei o estado: %s" % e)
def rec_url(u):
    """Canais Xtream em .m3u8 gravam-se pelo .ts (um só fluxo contínuo)."""
    return re.sub(r"(?i)\.m3u8(\?.*)?$", ".ts", u) if "/live/" in u else u

def rec_add(c, o):
    with REC_LOCK:
        rid = o.get("id") or "%x" % int(time.time() * 1000)
        REC["list"] = [r for r in REC["list"] if r["id"] != rid]
        start, end = int(o.get("start") or 0), int(o.get("end") or 0)
        t = time.strftime("%Y%m%d %H%M", time.localtime(max(start - int(o.get("pre") or 0), time.time() * 1000) / 1000))
        fn = os.path.join(rec_dir(c), "%s - %s - %s.ts" % (t, safe_name(o.get("ch", "Canal")), safe_name(o.get("title", "Gravação"))))
        r = {"id": rid, "ch": o.get("ch", ""), "url": o.get("url", ""), "title": o.get("title", ""), "start": start, "end": end,
             "pre": int(o.get("pre") or 0), "post": int(o.get("post") or 0), "st": "sched", "file": fn, "err": "", "bytes": 0}
        REC["list"].append(r); rec_save(c)
    ylog("gravação agendada: %s · %s · %s–%s" % (r["ch"], r["title"], time.strftime("%d/%m %H:%M", time.localtime(start / 1000)), time.strftime("%H:%M", time.localtime(end / 1000))))
    return r

def rec_meta(r):
    """Ficheiro .meta do Enigma2: a gravação aparece com nome e descrição na lista de gravações da box."""
    try:
        with open(r["file"] + ".meta", "w", encoding="utf-8") as m:
            m.write("1:0:0:0:0:0:0:0:0:0:%s\n%s\n%s\n%d\n\n%d\n\n" % (urllib.parse.quote(r["url"], safe=""), r["title"] or r["ch"], r["ch"], int(r["start"] / 1000), int(r["end"] / 1000)))
    except Exception: pass

def rec_run(c, r):
    REC["running"][r["id"]] = True
    r["st"] = "rec"; r["err"] = ""
    with REC_LOCK: rec_save(c)
    rec_meta(r)
    until = (r["end"] + r["post"]) / 1000.0
    ylog("a gravar: %s · %s até %s" % (r["ch"], r["title"], time.strftime("%H:%M", time.localtime(until))))
    os.makedirs(os.path.dirname(r["file"]), exist_ok=True)
    fails = 0
    with open(r["file"], "ab") as f:
        while time.time() < until and REC["running"].get(r["id"]):
            DL["pause_until"] = max(DL["pause_until"], time.time() + 20)   # as transferências esperam (a conta só tem 1 ligação)
            try:
                code, hd, resp = http(rec_url(r["url"]), {"User-Agent": UA_DL}, timeout=20)
                if code != 200: resp.close(); raise IOError("HTTP %d" % code)
                fails = 0; last = time.time()
                while time.time() < until and REC["running"].get(r["id"]):
                    b = resp.read(131072)
                    if not b: raise IOError("o canal fechou a ligação")
                    f.write(b); r["bytes"] += len(b)
                    if time.time() - last > 15: DL["pause_until"] = max(DL["pause_until"], time.time() + 20); last = time.time()
                resp.close()
            except Exception as e:
                fails += 1; r["err"] = "%s (a repetir)" % e
                if fails in (1, 5, 20): ylog("gravação %s: %s · tentativa %d" % (r["title"], e, fails))
                time.sleep(min(10, 2 * fails))
    r["st"] = "done" if r["bytes"] > 200000 else "fail"
    if r["st"] == "fail" and not r["err"]: r["err"] = "o canal não enviou vídeo"
    if r["st"] == "done": r["err"] = ""
    REC["running"].pop(r["id"], None)
    with REC_LOCK: rec_save(c)
    ylog("gravação %s: %s (%d MB)" % ("acabou" if r["st"] == "done" else "falhou", r["title"], r["bytes"] // 1048576))

def rec_worker(c):
    while True:
        try:
            now = time.time() * 1000
            for r in list(REC["list"]):
                if r["st"] == "sched":
                    if now > r["end"] + r["post"]: r["st"] = "fail"; r["err"] = "o programa já acabou"; continue
                    if now >= r["start"] - r["pre"] and r["id"] not in REC["running"]:
                        threading.Thread(target=rec_run, args=(c, r), daemon=True).start()
        except Exception as e: ylog("gravações: %s" % e)
        time.sleep(2)


# ------------------------------------------------------------------ teste de transcodificação (gastar menos dados no carro)
import subprocess
def ts_info(buf):
    """Vê num bocado de MPEG-TS se há sincronismo e que codec de vídeo vem na PMT."""
    if len(buf) < 188 * 10: return {"ts": False}
    i = buf.find(b"\x47")
    sync = all(buf[i + k * 188:i + k * 188 + 1] == b"\x47" for k in range(1, 8)) if i >= 0 else False
    codec = ""
    names = {0x1b: "H.264", 0x24: "H.265", 0x02: "MPEG-2", 0x01: "MPEG-1"}
    pmt_pids = set()
    for p in range(i, min(len(buf) - 188, i + 188 * 4000), 188):
        pk = buf[p:p + 188]
        if pk[0] != 0x47: continue
        pid = ((pk[1] & 0x1f) << 8) | pk[2]; pusi = pk[1] & 0x40
        if not pusi: continue
        off = 4 + (pk[4] + 1 if pk[3] & 0x20 else 0)
        if off >= 188: continue
        pl = pk[off:]
        if pid == 0 and len(pl) > 12:
            pl = pl[1 + pl[0]:]; ln = ((pl[1] & 0x0f) << 8) | pl[2]
            for k in range(8, 3 + ln - 4, 4):
                if k + 4 > len(pl): break
                if (pl[k] << 8 | pl[k + 1]) != 0: pmt_pids.add(((pl[k + 2] & 0x1f) << 8) | pl[k + 3])
        elif pid in pmt_pids and len(pl) > 16:
            pl = pl[1 + pl[0]:]; ln = ((pl[1] & 0x0f) << 8) | pl[2]; pil = ((pl[10] & 0x0f) << 8) | pl[11]; k = 12 + pil
            while k + 5 <= 3 + ln - 4 and k + 5 <= len(pl):
                st = pl[k]; es = ((pl[k + 3] & 0x0f) << 8) | pl[k + 4]
                if st in names and not codec: codec = names[st]
                k += 5 + es
        if codec: break
    return {"ts": sync, "video": codec}

def read_for(url, secs, ua=UA_DL, maxb=40_000_000):
    t0 = time.time(); n = 0; head = b""
    try:
        code, hd, r = http(url, {"User-Agent": ua}, timeout=15)
        if code != 200: r.close(); return {"ok": False, "motivo": "HTTP %d" % code}
        while time.time() - t0 < secs and n < maxb:
            b = r.read(65536)
            if not b: break
            n += len(b)
            if len(head) < 2_000_000: head += b
        r.close()
    except Exception as e:
        return {"ok": n > 0, "motivo": str(e), "mbps": round(n * 8 / max(0.1, time.time() - t0) / 1e6, 2)}
    dt = max(0.1, time.time() - t0)
    o = {"ok": n > 100000, "mbps": round(n * 8 / dt / 1e6, 2), "mb": round(n / 1048576, 1)}
    o.update(ts_info(head))
    return o

def lan_ip():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.connect(("8.8.8.8", 53)); ip = s.getsockname()[0]; s.close(); return ip
    except Exception: return ""
def port_host(p):
    """Em que endereço responde a porta (o Enigma2 às vezes só escuta em IPv6 ou no IP da rede)."""
    for h in ("127.0.0.1", lan_ip(), "::1"):
        if not h: continue
        try:
            s = socket.create_connection((h, p), timeout=2); s.close(); return h
        except Exception: pass
    return None
def port_open(p): return port_host(p) is not None

def transcode_test(url, width=854, height=480, kbps=1000):
    DL["pause_until"] = max(DL["pause_until"], time.time() + 120)   # a conta só tem 1 ligação: as transferências esperam
    rep = {"versao": VERSION}
    u = rec_url(url)
    ylog("transcodificação: teste com %s…" % re.sub(r"/[^/]+/[^/]+/(\d+)", r"/•••/•••/\1", u)[-60:])
    rep["origem"] = read_for(u, 8)
    time.sleep(3)   # deixa o servidor fechar a ligação anterior
    ref = "4097:0:1:0:0:0:0:0:0:0:" + urllib.parse.quote(u, safe="") + ":Cockpit teste"
    h2, h1 = port_host(8002), port_host(8001)
    hw = {"porta8002": bool(h2), "porta8001": bool(h1)}
    try:
        with open("/etc/enigma2/settings", encoding="utf-8", errors="replace") as fs:
            hw["definicoes"] = [l.strip() for l in fs if re.search(r"transcod|streaming|encoder", l, re.I)][:12]
    except Exception: pass
    q = "?bitrate=%d&width=%d&height=%d&aspectratio=2&interlaced=0" % (kbps * 1000, width, height)
    tries = []
    for host, port in ((h2, 8002), (h1, 8001)):
        if not host: continue
        hh = "[%s]" % host if ":" in host else host
        res = read_for("http://%s:%d/" % (hh, port) + urllib.parse.quote(ref, safe=":") + q, 12, ua="Mozilla/5.0")
        res["porta"] = port; tries.append(res)
        o0 = rep["origem"].get("mbps") or 0
        if res.get("ok") and res.get("ts") and res.get("video") and (not o0 or res.get("mbps", 99) < o0 * 0.6):
            hw.update(res); hw["ok"] = True; break
        time.sleep(3)
    hw["tentativas"] = tries
    if not hw.get("ok"):
        hw["ok"] = False
        hw["motivo"] = "o codificador da box não aceita canais IPTV (só canais da antena); não há pacote que resolva isto"
    rep["hardware"] = hw
    time.sleep(3)
    ff = shutil.which("ffmpeg")
    sw = {"ffmpeg": bool(ff), "perfis": []}
    if ff:
        # perfis do mais pesado ao mais leve; o descodificador salta o filtro de blocos (a parte mais cara em software)
        perfis = [("720p 25 img/s", 720, 25, kbps * 2), ("480p 25 img/s", height, 25, kbps), ("480p 15 img/s", height, 15, kbps * 3 // 4), ("360p 15 img/s", 360, 15, kbps // 2)]
        for nome, hh, fps, kb in perfis:
            try:
                t0 = time.time()
                cmd = [ff, "-hide_banner", "-nostats", "-threads", "0", "-skip_loop_filter", "all", "-t", "10", "-user_agent", UA_DL, "-i", u,
                       "-vf", "fps=%d,scale=-2:%d:flags=fast_bilinear" % (fps, hh), "-c:v", "libx264", "-preset", "ultrafast", "-tune", "zerolatency",
                       "-b:v", "%dk" % kb, "-maxrate", "%dk" % kb, "-bufsize", "%dk" % (kb * 2), "-g", str(fps * 2), "-c:a", "aac", "-b:a", "64k", "-ac", "2",
                       "-f", "mpegts", "-y", "/tmp/cockpit-tc.ts"]
                p = subprocess.run(cmd, capture_output=True, timeout=90)
                dt = time.time() - t0; sz = os.path.getsize("/tmp/cockpit-tc.ts") if os.path.exists("/tmp/cockpit-tc.ts") else 0
                pr = {"perfil": nome, "ok": p.returncode == 0 and sz > 100000, "segundos_para_10s": round(dt, 1), "tempo_real": dt <= 11.0, "mbps": round(sz * 8 / 10 / 1e6, 2)}
                if p.returncode != 0: pr["motivo"] = p.stderr.decode("utf-8", "replace")[-160:]
                sw["perfis"].append(pr)
                ylog("transcodificação %s: %.1f s para 10 s · %.2f Mb/s" % (nome, dt, pr["mbps"]))
                if pr["ok"] and pr["tempo_real"]: break
                time.sleep(3)
            except Exception as e: sw["perfis"].append({"perfil": nome, "ok": False, "motivo": str(e)})
        try: os.remove("/tmp/cockpit-tc.ts")
        except Exception: pass
        best = next((x for x in sw["perfis"] if x.get("ok") and x.get("tempo_real")), None) or (min((x for x in sw["perfis"] if x.get("ok")), key=lambda x: x["segundos_para_10s"], default=None))
        if best: sw.update({"ok": True, "segundos_para_10s": best["segundos_para_10s"], "tempo_real": best["tempo_real"], "mbps": best["mbps"], "perfil": best["perfil"]})
        else: sw.update({"ok": False, "motivo": (sw["perfis"][-1].get("motivo") if sw["perfis"] else "")})
    # codificador de vídeo por hardware: dispositivos que o Enigma2 usa para transcodificar
    import glob
    hw["dispositivos"] = sorted(set(glob.glob("/dev/encoder*") + glob.glob("/dev/bcm_enc*") + glob.glob("/dev/hi_venc*") + glob.glob("/dev/venc*") + glob.glob("/proc/stb/encoder/*")))[:12]
    hw["instalados"] = []
    try:
        st = subprocess.run(["opkg", "list-installed"], capture_output=True, timeout=30).stdout.decode("utf-8", "replace")
        hw["instalados"] = sorted({l.split(" - ")[0] for l in st.splitlines() if l.startswith("enigma2-plugin-") and re.search(r"transcod|streamproxy", l, re.I)})
    except Exception: pass
    # pacotes de transcodificação por hardware disponíveis na imagem (não instala nada)
    try:
        out = subprocess.run(["opkg", "list"], capture_output=True, timeout=60).stdout.decode("utf-8", "replace")
        hw["pacotes"] = sorted({l.split(" - ")[0].strip() for l in out.splitlines() if re.match(r"^[a-z0-9][a-z0-9.+-]+ - ", l) and l.startswith("enigma2-plugin-") and re.search(r"transcod|streamproxy", l.split(" - ")[0], re.I)} - set(hw["instalados"]))[:8]
    except Exception: pass
    rep["software"] = sw
    o = rep["origem"].get("mbps") or 0
    if hw.get("ok") and hw.get("ts") and hw.get("mbps", 0) > 0.2:
        rep["conclusao"] = "Funciona por hardware: %.1f Mb/s → %.1f Mb/s (%d%% menos dados)." % (o, hw["mbps"], max(0, 100 - hw["mbps"] * 100 / o) if o else 0)
    elif sw.get("ok") and sw.get("tempo_real"):
        rep["conclusao"] = "Dá por software em %s: %.1f → %.1f Mb/s (%d%% menos dados)." % (sw.get("perfil", ""), o, sw["mbps"], max(0, 100 - sw["mbps"] * 100 / o) if o else 0)
    elif sw.get("ok"):
        rep["conclusao"] = "Por software a box é lenta demais: 10 s de vídeo levaram %.0f s. Sem hardware, não dá em tempo real." % sw["segundos_para_10s"]
    else:
        rep["conclusao"] = "Não dá: sem transcodificação por hardware para canais IPTV" + ("" if ff else " e sem ffmpeg instalado") + "."
    ylog("transcodificação: " + rep["conclusao"])
    DL["pause_until"] = time.time() + 5
    return rep

def recordings(c):
    out = []
    for base in ("/media/hdd/movie", "/media/usb/movie"):
        try:
            for fn in sorted(os.listdir(base)):
                if not fn.endswith(".ts"): continue
                p = os.path.join(base, fn); title = fn[:-3]; desc = ""
                try:
                    with open(p + ".meta", encoding="utf-8", errors="replace") as m:
                        lines = m.read().split("\n"); title = lines[1] or title; desc = lines[2] if len(lines) > 2 else ""
                except Exception: pass
                st = os.stat(p); o = {"file": p, "name": title, "desc": desc, "size": st.st_size, "t": int(st.st_mtime * 1000)}
                d = rec_dur(p, st)
                if d: o["dur"] = d
                out.append(o)
        except Exception: pass
    return sorted(out, key=lambda x: -x["t"])

# 1.25: duração das gravações (s) para a barra de progresso da Cockpit TV. ffprobe por ficheiro, guardado por (tamanho, data);
# o 1.º pedido espera no máximo ~4 s no total, o resto é medido em segundo plano e aparece na lista seguinte.
DUR_C = {}; DUR_LOCK = threading.Lock(); DUR_Q = []; DUR_RUN = [False]
def _probe_dur(p):
    try:
        r = subprocess.run([shutil.which("ffprobe") or "ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", p], capture_output=True, timeout=15)
        return int(float(r.stdout.decode().strip().split("\n")[0]))
    except Exception: return 0
def _dur_bg():
    while True:
        with DUR_LOCK:
            if not DUR_Q: DUR_RUN[0] = False; return
            p, k = DUR_Q.pop(0)
        d = _probe_dur(p)
        with DUR_LOCK: DUR_C[p] = (k, d)
def rec_dur(p, st):
    k = (st.st_size, int(st.st_mtime))
    with DUR_LOCK:
        c = DUR_C.get(p)
        if c and c[0] == k: return c[1]
    if time.time() - getattr(rec_dur, "t0", 0) < 4:
        d = _probe_dur(p)
        with DUR_LOCK: DUR_C[p] = (k, d)
        return d
    start = False
    with DUR_LOCK:
        if all(x[0] != p for x in DUR_Q): DUR_Q.append((p, k))
        if not DUR_RUN[0]: DUR_RUN[0] = True; start = True
    if start: threading.Thread(target=_dur_bg, daemon=True).start()
    return c[1] if c else 0

# ---------------------------------------------------------------- Cast (telemóvel → Tesla) sem a Cloudflare
SYNC = {}   # id -> (expira, texto já cifrado na app)
SYNC_LOCK = threading.Lock()

def cast_route(h, path, q):
    c = read_conf(); chave = c.get("chave", "").strip()
    def out(code, body, ctype="text/plain; charset=utf-8"):
        b = body.encode() if isinstance(body, str) else body
        h.send_response(code); h.send_header("Content-Type", ctype); h.send_header("Content-Length", str(len(b)))
        h.send_header("Access-Control-Allow-Origin", "*"); h.send_header("Cache-Control", "no-store"); h.end_headers()
        if h.command != "HEAD": h.wfile.write(b)
    if not chave or q.get("k", "") != chave: return out(403, "Chave errada.")
    if path == "/turn":
        import turn_box
        dom = c.get("dominio", "").strip()
        user, pw = turn_box.credentials(chave)
        pe = int(c.get("turn_porta", "3478") or 3478)   # porta externa no router (se a 3478 estiver ocupada na MEO, usa outra e encaminha-a para a 3478 da box)
        servers = [{"urls": ["stun:%s:%d" % (dom, pe)]}, {"urls": ["turn:%s:%d?transport=udp" % (dom, pe)], "username": user, "credential": pw}]
        return out(200, json.dumps({"iceServers": servers, "turn": "box", "turnErr": ""}), "application/json")
    sid = q.get("id", "")
    if not re.match(r"^[A-Z2-9]{6}$", sid): return out(400, "Identificador inválido.")
    now = time.time()
    with SYNC_LOCK:
        for k2 in [k2 for k2, v2 in SYNC.items() if v2[0] < now]: SYNC.pop(k2, None)
        if h.command == "POST":
            ln = int(h.headers.get("Content-Length") or 0)
            body = h.rfile.read(ln) if 0 < ln <= 200000 else b""
            if not body: return out(413, "Tamanho inválido.")
            SYNC[sid] = (now + 600, body)
            return out(200, "ok")
        v = SYNC.get(sid)
    if not v: return out(404, "Não encontrado ou expirado.")
    return out(200, v[1], "application/json")

# ---------------------------------------------------------------- proxy da box (mesma API do Worker: /?k=<chave>&url=…)
# O Cockpit no GitHub Pages é https e o browser bloqueia canais em http ("conteúdo misto"). Pela box, em
# https://ramaro.ddns.net, o vídeo sai pela internet de casa (IP de casa, não de datacenter) e chega ao Tesla em https.
import http.client as _hc
# 1.28: servidores SHOUTcast antigos respondem "ICY 200 OK" em vez de "HTTP/1.0 200 OK" e o Python recusava-os
# (as rádios não abriam com «Som pela box»). Troca-se a primeira linha da resposta antes de a ler.
class _IcyFP:
    def __init__(self, fp): self._fp, self._first = fp, True
    def readline(self, *a):
        ln = self._fp.readline(*a)
        if self._first:
            self._first = False
            if ln[:4] == b"ICY ": ln = b"HTTP/1.0 " + ln[4:]
        return ln
    def __getattr__(self, n): return getattr(self._fp, n)
if not getattr(_hc.HTTPResponse, "_icy_ok", False):
    _hc_init = _hc.HTTPResponse.__init__
    def _hc_init_icy(self, *a, **k):
        _hc_init(self, *a, **k)
        try: self.fp = _IcyFP(self.fp)
        except Exception: pass
    _hc.HTTPResponse.__init__ = _hc_init_icy
    _hc.HTTPResponse._icy_ok = True
UA_BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
UA_BY_NAME = {"IOS": UA_IOS, "ANDROID_VR": UA_VR}

class _NoRedir(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k): return None
_PX_OPENER = urllib.request.build_opener(_NoRedir, urllib.request.HTTPSHandler(context=ssl.create_default_context()))

PX_LIVE = {"resp": None}   # canal em direto que a box está a ir buscar (as contas IPTV costumam aceitar só 1 ligação)
PX_LOCK = threading.Lock()
PX_BAD = {}   # anfitrião -> (falhas seguidas, até quando não vale a pena tentar)
# 1.35: ligações IPTV abertas pela box (para a ferramenta «Ligações IPTV» da Cockpit TV). Sem palavras-passe: só o servidor,
# o número do canal, quem pediu, desde quando e quantos dados passaram.
PX_STREAMS = {}; PX_SN = [0]
IPTV_ACC = {}   # último servidor/conta vistos (só em memória) para perguntar ao fornecedor quantas ligações tem abertas
def _xt_parts(u):
    try:
        t = urllib.parse.urlsplit(u); m = re.match(r"^/(live|movie|series)/([^/]+)/([^/]+)/(\d+)", t.path)
        if m: return {"tipo": {"live": "canal", "movie": "filme", "series": "série"}[m.group(1)], "host": t.netloc, "id": m.group(4), "user": m.group(2), "pw": m.group(3), "scheme": t.scheme}
        m = re.match(r"^/([^/]+)/([^/]+)/(\d+)(\.\w+)?$", t.path)
        if m: return {"tipo": "canal", "host": t.netloc, "id": m.group(3), "user": m.group(1), "pw": m.group(2), "scheme": t.scheme}
    except Exception: pass
    return None
def px_reg(u, ip, ua, kind="direto", resp=None):
    x = _xt_parts(u) or {"tipo": kind, "host": urllib.parse.urlsplit(u).netloc, "id": ""}
    if x.get("user"): IPTV_ACC.update({"host": x["host"], "user": x["user"], "pw": x["pw"], "scheme": x.get("scheme", "http")})
    with PX_LOCK:
        PX_SN[0] += 1; sid = str(PX_SN[0])
        PX_STREAMS[sid] = {"id": sid, "origem": kind, "tipo": x["tipo"], "servidor": x["host"], "canal": x["id"], "cliente": ip, "app": (ua or "")[:80],
                           "desde": int(time.time() * 1000), "bytes": 0, "ultimo": int(time.time() * 1000), "_r": resp}
    return sid
def px_upd(sid, n):
    st = PX_STREAMS.get(sid)
    if st: st["bytes"] += n; st["ultimo"] = int(time.time() * 1000)
def px_unreg(sid):
    with PX_LOCK: PX_STREAMS.pop(sid, None)
def px_troca(u, ip, ua):
    """1.54: o mesmo aparelho pediu outro canal ou filme: fecha o anterior, que ficava a ocupar a conta até 3 min (só acontecia nos filmes)."""
    x = _xt_parts(u)
    if not x or not x.get("user"): return 0
    with PX_LOCK: velhos = [s for s in PX_STREAMS.values() if s["cliente"] == ip and s["app"] == (ua or "")[:80] and s["servidor"] == x["host"] and s["canal"] and s["canal"] != x["id"]]
    for s in velhos: _px_kill(s["_r"])
    if velhos: ylog("proxy: fechei %d ligação(ões) anterior(es) do mesmo aparelho" % len(velhos)); time.sleep(0.5)
    return len(velhos)
def live_guess(path): return bool(re.search(r"/live/[^/]+/[^/]+/\d+(\.ts)?$", path))

def _px_kill(r):
    """Corta a ligação ao fornecedor a sério (o close() de outra thread não fecha a socket enquanto alguém lê)."""
    try:
        sk = r.fp.raw._sock
        sk.shutdown(socket.SHUT_RDWR)
    except Exception: pass
    try: r.close()
    except Exception: pass

def _e2_atual():
    """Canal que o próprio recetor Enigma2 está a dar (OpenWebif na própria box). Se for um canal IPTV, também ocupa a conta."""
    for port in (80, 8080):
        try:
            with urllib.request.urlopen("http://127.0.0.1:%d/api/getcurrent" % port, timeout=2) as r: j = json.loads(r.read().decode("utf-8", "replace"))
            i = j.get("info") or {}; ref = i.get("ref", "") or ""; nm = i.get("name", "") or ""
            url = ""
            if "%3a//" in ref.lower() or "://" in ref:
                parts = ref.split(":"); url = urllib.parse.unquote(":".join(parts[10:]) if len(parts) > 10 else ref)
            x = _xt_parts(url) if url else None
            return {"ok": True, "nome": nm, "iptv": bool(url), "servidor": x["host"] if x else (urllib.parse.urlsplit(url).netloc if url else ""), "canal": x["id"] if x else "",
                    "em_espera": bool(j.get("inStandby") or (j.get("info") or {}).get("inStandby"))}
        except urllib.error.HTTPError as e:
            return {"ok": False, "motivo": "OpenWebif pediu autenticação (%d)" % e.code}
        except Exception: continue
    return {"ok": False, "motivo": "OpenWebif não respondeu"}

def _fornecedor():
    """Pergunta ao fornecedor Xtream (com a conta do último canal pedido pela box) quantas ligações tem abertas."""
    a = dict(IPTV_ACC)
    if not a.get("user"):   # ainda nenhum canal pela box: usa a conta de uma gravação ou transferência
        for u in [r.get("url", "") for r in REC["list"]] + [d.get("url", "") for d in DL["list"]]:
            x = _xt_parts(u or "")
            if x and x.get("user"): a = {"host": x["host"], "user": x["user"], "pw": x["pw"], "scheme": x.get("scheme", "http")}; break
    if not a.get("user"): return {"ok": False, "motivo": "ainda nenhum canal passou pela box desde que arrancou"}
    try:
        u = "%s://%s/player_api.php?username=%s&password=%s" % (a.get("scheme", "http"), a["host"], urllib.parse.quote(a["user"]), urllib.parse.quote(a["pw"]))
        with _PX_OPENER.open(urllib.request.Request(u, headers={"User-Agent": UA_DL}), timeout=8) as r: j = json.loads(r.read().decode("utf-8", "replace"))
        ui = j.get("user_info") or {}
        exp = ui.get("exp_date")
        return {"ok": True, "servidor": a["host"], "estado": ui.get("status", ""), "abertas": int(ui.get("active_cons") or 0), "maximo": int(ui.get("max_connections") or 0),
                "expira": time.strftime("%Y-%m-%d", time.localtime(int(exp))) if str(exp or "").isdigit() else ""}
    except Exception as e: return {"ok": False, "servidor": a.get("host", ""), "motivo": str(e)[:160]}

def iptv_estado():
    agora = int(time.time() * 1000)
    with PX_LOCK: L = [{k: v for k, v in x.items() if k != "_r"} for x in PX_STREAMS.values()]
    for x in L:
        dt = max(1, (agora - x["desde"]) / 1000); x["seg"] = int(dt); x["kbps"] = int(x["bytes"] * 8 / dt / 1000); x["parado_s"] = int((agora - x["ultimo"]) / 1000)
    rec = [{"id": "rec:" + r["id"], "origem": "gravação", "titulo": r.get("title", ""), "canal_nome": r.get("ch", ""), "bytes": r.get("bytes", 0),
            "ate": int(r.get("end", 0) + r.get("post", 0))} for r in REC["list"] if r.get("id") in REC["running"]]
    dl = [{"id": "dl:" + d["id"], "origem": "transferência", "titulo": d.get("name", ""), "bytes": d.get("bytes", 0)} for d in DL["list"] if d.get("id") == DL["cur"] and d.get("st") == "run"]
    tc = [{"id": "tc", "origem": "conversão (480p)"}] if TC.get("proc") is not None and TC["proc"].poll() is None else []
    forn = _fornecedor(); e2 = _e2_atual()
    box_n = len(L) + len(rec) + len(dl) + (1 if e2.get("iptv") and not e2.get("em_espera") else 0)
    concl = ""
    if forn.get("ok"):
        if forn["abertas"] > box_n: concl = "O fornecedor tem %d ligação(ões) aberta(s) e a box só %d: há outro aparelho ou app a usar a conta." % (forn["abertas"], box_n)
        elif forn["abertas"] >= forn["maximo"] > 0: concl = "A conta está no máximo (%d/%d) e as ligações são da box." % (forn["abertas"], forn["maximo"])
        else: concl = "A conta tem lugar livre (%d/%d)." % (forn["abertas"], forn["maximo"])
    return {"ok": True, "versao": VERSION, "agora": agora, "proxy": L, "gravacoes": rec, "transferencias": dl, "conversao": tc, "recetor": e2, "fornecedor": forn, "conclusao": concl}

def iptv_fechar(i):
    n = 0
    with PX_LOCK: alvo = [x for x in PX_STREAMS.values() if i in ("todas", x["id"])]
    for x in alvo:
        if x.get("_r") is not None: _px_kill(x["_r"]); n += 1
    if i == "todas" or i.startswith("rec:"):
        for rid in list(REC["running"].keys()):
            if i == "todas" or i == "rec:" + rid: REC["running"][rid] = False; n += 1
    if i == "todas" or i.startswith("dl:"):
        if DL["cur"]: DL["stop"] = True; n += 1
    if i in ("todas", "tc") and TC.get("proc") is not None:
        tc_stop(); n += 1
    ylog("ligações IPTV: fechei %d (%s)" % (n, i))
    return {"ok": True, "fechadas": n}

def box_proxy(h, q, head=False):
    c = read_conf(); chave = c.get("chave", "").strip()
    def out(code, body, ctype="text/plain; charset=utf-8", extra=None):
        b = body.encode() if isinstance(body, str) else body
        h.send_response(code); h.send_header("Content-Type", ctype); h.send_header("Content-Length", str(len(b)))
        h.send_header("Access-Control-Allow-Origin", "*"); h.send_header("Cache-Control", "no-store")
        for k2, v2 in (extra or {}).items(): h.send_header(k2, v2)
        h.end_headers()
        if not head: h.wfile.write(b)
    if not chave or q.get("k", "") != chave: return out(403, "Chave errada.")
    target = q.get("url", "")
    try: t = urllib.parse.urlsplit(target)
    except Exception: return out(400, "URL inválido.")
    if t.scheme not in ("http", "https") or not t.netloc: return out(400, "Só http e https.")
    hd = {"User-Agent": UA_DL}
    for k2 in ("Authorization", "Range", "Content-Type"):
        if h.headers.get(k2): hd[k2] = h.headers.get(k2)
    for k2, v2 in h.headers.items():
        if k2.lower().startswith("x-fwd-"): hd[k2[6:]] = v2
    ref = q.get("ref", "")
    if re.match(r"^https?://", ref):
        hd["Referer"] = ref
        try: o = urllib.parse.urlsplit(ref); hd["Origin"] = "%s://%s" % (o.scheme, o.netloc)
        except Exception: pass
    ua = q.get("ua", "")
    if ua == "1": hd["User-Agent"] = UA_BROWSER
    elif ua in UA_BY_NAME: hd["User-Agent"] = UA_BY_NAME[ua]
    body = None
    if h.command == "POST":
        ln = int(h.headers.get("Content-Length") or 0)
        body = h.rfile.read(ln) if ln else b""
    debug, hops, cur, resp = q.get("debug") == "1", [], target, None
    if not debug and not live_guess(t.path) and PX_BAD.get(t.netloc, (0, 0))[1] > time.time():
        return out(502, "Servidor %s sem resposta (pausa de 1 min)." % t.netloc)
    live = bool(re.search(r"/live/[^/]+/[^/]+/\d+(\.ts)?$", t.path)) and not debug and q.get("resolve") != "1"
    if live:   # muda de canal: fecha já a ligação do canal anterior, para o fornecedor libertar o lugar
        with PX_LOCK:
            old, PX_LIVE["resp"] = PX_LIVE["resp"], None
        if old is not None:
            _px_kill(old)
            time.sleep(0.5)
    if not debug and not head and q.get("resolve") != "1":
        try: px_troca(target, h.client_address[0], h.headers.get("User-Agent", ""))
        except Exception: pass
    for i in range(8):
        r, err = None, None
        for a in range(3):
            try:
                rq = urllib.request.Request(cur, data=body if i == 0 else None, headers=hd, method=(h.command if i == 0 and h.command in ("GET", "POST", "HEAD") else "GET"))
                r = _PX_OPENER.open(rq, timeout=25 if live else 12); break
            except urllib.error.HTTPError as e:
                r = e; break
            except Exception as e:
                err = e; time.sleep(0.4 * (a + 1))
        if r is None:
            if debug: hops.append({"host": urllib.parse.urlsplit(cur).netloc, "error": str(err)}); break
            ylog("proxy: não consegui ligar a %s: %s" % (urllib.parse.urlsplit(cur).netloc, err))
            nl = urllib.parse.urlsplit(cur).netloc
            n_f = PX_BAD.get(nl, (0, 0))[0] + 1   # só pausa depois de 3 falhas seguidas, e só 1 minuto
            PX_BAD[nl] = (n_f, time.time() + 60 if n_f >= 3 else 0)
            return out(502, "Não consegui ligar a %s: %s" % (urllib.parse.urlsplit(cur).netloc, err))
        PX_BAD.pop(urllib.parse.urlsplit(cur).netloc, None)
        code = r.getcode() if hasattr(r, "getcode") else r.code
        loc = r.headers.get("Location")
        if q.get("resolve") == "1" and i == 0:
            try: r.close()
            except Exception: pass
            return out(200, json.dumps({"status": code, "location": urllib.parse.urljoin(cur, loc) if loc else None}), "application/json")
        if 300 <= code < 400 and loc:
            nx = urllib.parse.urljoin(cur, loc)
            if live: ylog("proxy: %s redireciona para %s" % (urllib.parse.urlsplit(cur).netloc, urllib.parse.urlsplit(nx).netloc))
            if debug: hops.append({"host": urllib.parse.urlsplit(cur).netloc, "status": code, "redirect": urllib.parse.urlsplit(nx).netloc, "server": r.headers.get("Server", "")})
            try: r.close()
            except Exception: pass
            cur = nx; continue
        resp = r
        if debug:
            try: sn = r.read(240)
            except Exception: sn = b""
            hops.append({"host": urllib.parse.urlsplit(cur).netloc, "status": code, "type": r.headers.get("Content-Type", ""), "server": r.headers.get("Server", ""),
                         "snippet": "(dados de vídeo)" if re.search(rb"[\x00-\x08\x0e-\x1f]", sn) else sn.decode("utf-8", "replace")[:160]})
        break
    if debug: return out(200, json.dumps({"hops": hops, "via": "box"}), "application/json")
    if resp is None: return out(508, "Demasiados redirecionamentos.")
    code = resp.getcode() if hasattr(resp, "getcode") else resp.code
    ct = resp.headers.get("Content-Type", "")
    path = urllib.parse.urlsplit(cur).path
    if code < 400 and (re.search(r"mpegurl", ct, re.I) or path.lower().endswith(".m3u8") or "/api/manifest/hls_" in path):
        txt = resp.read().decode("utf-8", "replace"); resp.close()
        if "#EXT-X-" in txt or txt.startswith("#EXTM3U"):
            host = h.headers.get("Host", "")
            selfu = "https://%s/?k=%s&%s%surl=" % (host, urllib.parse.quote(chave, safe=""), ("ref=" + urllib.parse.quote(ref, safe="") + "&") if ref else "", ("ua=" + urllib.parse.quote(ua, safe="") + "&") if ua else "")
            if not isinstance(h.connection, ssl.SSLSocket): selfu = "http" + selfu[5:]
            ab = lambda p_: selfu + urllib.parse.quote(urllib.parse.urljoin(cur, p_), safe="")
            lines = []
            for ln_ in txt.split("\n"):
                st = ln_.strip()
                if not st: lines.append(ln_)
                elif st.startswith("#"): lines.append(re.sub(r'URI="([^"]+)"', lambda m: 'URI="%s"' % ab(m.group(1)), ln_))
                else: lines.append(ab(st))
            return out(code, "\n".join(lines), "application/vnd.apple.mpegurl")
        return out(code, txt, ct or "text/plain")
    first = b""
    if live: ylog("proxy: %s respondeu %s (%s)" % (urllib.parse.urlsplit(cur).netloc, code, resp.headers.get("Content-Type", "?")))
    if live and h.command != "HEAD":
        # canal em direto: espera pelos primeiros dados; se o fornecedor não envia nada (lugar ainda ocupado), tenta de novo
        for att in range(3):
            try: first = (resp.read1 if hasattr(resp, "read1") else resp.read)(65536)
            except Exception: first = b""
            if first and code < 400: break
            _px_kill(resp)
            ylog("proxy: %s respondeu %s sem dados (tentativa %d)" % (t.netloc, code, att + 1))
            if att == 2:
                try: return out(502, "O fornecedor IPTV não enviou dados (conta ocupada noutro aparelho?).")
                except Exception: return
            time.sleep(1.5)
            try:
                resp = _PX_OPENER.open(urllib.request.Request(cur, headers=hd), timeout=25); code = resp.getcode()
            except urllib.error.HTTPError as e: resp, code = e, e.code
            except Exception as e: ylog("proxy: %s: %s" % (t.netloc, e)); resp, code = None, 0
            if resp is None:
                try: return out(502, "Não consegui ligar ao fornecedor IPTV.")
                except Exception: return
        with PX_LOCK: PX_LIVE["resp"] = resp
    h.send_response(code)
    for k2 in ("Content-Type", "Content-Length", "Content-Range", "Accept-Ranges", "Last-Modified", "ETag"):
        if resp.headers.get(k2): h.send_header(k2, resp.headers.get(k2))
    if not resp.headers.get("Content-Length"): h.send_header("Connection", "close"); h.close_connection = True
    h.send_header("Access-Control-Allow-Origin", "*")
    h.send_header("Access-Control-Expose-Headers", "Content-Length, Content-Range, Accept-Ranges, Content-Type")
    h.send_header("Cache-Control", "no-store")
    h.end_headers()
    sreg = None
    if not head and h.command != "HEAD" and (live or _xt_parts(cur)):
        try: sreg = px_reg(cur, h.client_address[0], h.headers.get("User-Agent", ""), "direto" if live else "filme/série", resp)
        except Exception: sreg = None
    try:
        if not head and h.command != "HEAD":
            if first: h.wfile.write(first); sreg and px_upd(sreg, len(first))
            rd = resp.read1 if hasattr(resp, "read1") else resp.read   # devolve o que já chegou (não espera por 64 KB)
            while True:
                d = rd(65536)
                if not d: break
                h.wfile.write(d)
                if sreg: px_upd(sreg, len(d))
    except Exception: pass
    finally:
        if sreg: px_unreg(sreg)
        try: resp.close()
        except Exception: pass
        with PX_LOCK:
            if PX_LIVE["resp"] is resp: PX_LIVE["resp"] = None

# 1.29: logótipo de uma rádio, procurado pela box quando a rádio é usada (o Tesla não consegue: http, páginas sem CORS).
# Ordem: favicon do diretório (também http) · ícones da página da rádio (apple-touch-icon, ícones grandes, og:image) ·
# /apple-touch-icon.png · outra entrada com o mesmo nome no radio-browser · Google · DuckDuckGo. Fica em cache (disco e memória).
RLOGO_DIR = "/tmp/cockpit-rlogo"
RLOGO_MEM = {}
def _img_size(b):
    try:
        if b[:8] == b"\x89PNG\r\n\x1a\n": return struct.unpack(">II", b[16:24])
        if b[:6] in (b"GIF87a", b"GIF89a"): return struct.unpack("<HH", b[6:10])
        if b[:4] == b"\x00\x00\x01\x00":
            n = struct.unpack("<H", b[4:6])[0]; best = 0
            for i in range(min(n, 30)):
                w, h = b[6 + 16 * i], b[7 + 16 * i]; best = max(best, w or 256, h or 256)
            return best, best
        if b[:4] == b"RIFF" and b[8:12] == b"WEBP":
            if b[12:16] == b"VP8X": return 1 + int.from_bytes(b[24:27], "little"), 1 + int.from_bytes(b[27:30], "little")
            if b[12:16] == b"VP8L": v = int.from_bytes(b[21:25], "little"); return 1 + (v & 0x3fff), 1 + ((v >> 14) & 0x3fff)
            if b[12:16] == b"VP8 ": return struct.unpack("<HH", b[26:30])[0] & 0x3fff, struct.unpack("<HH", b[26:30])[1] & 0x3fff
        if b[:2] == b"\xff\xd8":
            i = 2
            while i < len(b) - 9:
                if b[i] != 0xFF: i += 1; continue
                m = b[i + 1]
                if m in (0xC0, 0xC1, 0xC2, 0xC3): h, w = struct.unpack(">HH", b[i + 5:i + 9]); return w, h
                i += 2 + struct.unpack(">H", b[i + 2:i + 4])[0]
        head = b[:600].lstrip().lower()
        if head.startswith(b"<svg") or (head.startswith(b"<?xml") and b"<svg" in head): return 512, 512
    except Exception: pass
    return 0, 0
def _rl_get(u, n=2_000_000, t=7):
    try:
        ctx = ssl.create_default_context(); ctx.check_hostname = False; ctx.verify_mode = ssl.CERT_NONE   # só imagens públicas
        r = urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": UA_BROWSER, "Accept": "*/*"}), timeout=t, context=ctx)
        return r.read(n), r.geturl(), r.headers.get("Content-Type", "")
    except Exception:
        return None, u, ""
def _rl_cands(fav, home, name):
    out = []
    if fav.startswith("http"): out.append(fav)
    homes = [home] if home.startswith("http") else []
    if not fav and not homes and name:
        for base in ("https://de1.api.radio-browser.info", "https://nl1.api.radio-browser.info"):
            b, _, _ = _rl_get(base + "/json/stations/byname/" + urllib.parse.quote(name) + "?limit=20", 3_000_000, 10)
            if not b: continue
            try:
                for z in json.loads(b):
                    if (z.get("favicon") or "").startswith("http"): out.append(z["favicon"])
                    if (z.get("homepage") or "").startswith("http") and z["homepage"] not in homes: homes.append(z["homepage"])
            except Exception: pass
            break
    for hp in homes[:2]:
        b, fin, ct = _rl_get(hp, 700_000)
        host = urllib.parse.urlsplit(fin if b else hp).netloc
        if b and "html" in ct.lower():
            t = b.decode("utf-8", "replace"); found = []
            for tag in re.findall(r"<(?:link|meta)\b[^>]*>", t, re.I):
                rel = (re.search(r'rel=["\']?([^"\'>]+)', tag, re.I) or [None, ""])[1].lower()
                prop = (re.search(r'(?:property|name)=["\']?([^"\'>]+)', tag, re.I) or [None, ""])[1].lower()
                href = (re.search(r'(?:href|content)=["\']([^"\']+)', tag, re.I) or [None, ""])[1]
                if not href: continue
                if "icon" in rel:
                    sz = max([int(x) for x in re.findall(r"(\d+)x\d+", tag)] or [0])
                    found.append((300 if "apple-touch" in rel else sz or 32, href))
                elif prop in ("og:image", "twitter:image"): found.append((100, href))
            for _, h2 in sorted(found, key=lambda x: -x[0]): out.append(urllib.parse.urljoin(fin, h2))
        if host:
            out += ["https://%s/apple-touch-icon.png" % host, "https://www.google.com/s2/favicons?sz=256&domain=" + host, "https://icons.duckduckgo.com/ip3/%s.ico" % host]
    return list(dict.fromkeys(out))
# ===== v1.31: mapa 3D do Cockpit — a box vai buscar as ruas e os edifícios ao OpenStreetMap (Overpass), =====
# simplifica-os e guarda-os em memória; o carro recebe só o essencial (menos dados, menos trabalho no browser do Tesla).
OSM3D = collections.OrderedDict(); OSM3D_LOCK = threading.Lock(); OSM3D_MAX = 160
OVP = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter",
       "https://overpass.private.coffee/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter"]
OSM_HWY = "motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link"
OSM_ROADW = {"motorway": 12, "trunk": 11, "primary": 9, "secondary": 8, "tertiary": 7, "unclassified": 6, "residential": 6, "living_street": 5, "service": 4,
             "motorway_link": 6, "trunk_link": 6, "primary_link": 6, "secondary_link": 6, "tertiary_link": 6}
OSM3D_GRID = 0.004

def _osm_cell(la, lo):
    return "%.3f,%.3f" % (round(la / OSM3D_GRID) * OSM3D_GRID, round(lo / OSM3D_GRID) * OSM3D_GRID)

def _osm_query(L, r, tmo):
    # L: "lat,lon" ou "lat,lon,lat,lon,..." (corredor); r: raios em metros
    return ('[out:json][timeout:%d];(way["highway"~"^(%s)$"](around:%d,%s);way["building"](around:%d,%s);node["highway"~"^(traffic_signals|stop)$"](around:%d,%s);'
            'node["natural"="tree"](around:%d,%s);node["highway"="crossing"](around:%d,%s);node["highway"="street_lamp"](around:%d,%s);way["leisure"~"^(park|garden|pitch)$"](around:%d,%s);'
            'way["landuse"~"^(grass|forest|meadow|recreation_ground)$"](around:%d,%s););out geom tags;'
            % (tmo, OSM_HWY, r[0], L, r[1], L, r[2], L, r[3], L, r[4], L, int(r[4] * .8), L, r[5], L, r[5], L))

def _osm_fetch(q, tmo):
    errs = []
    for u in OVP:
        try:
            rq = urllib.request.Request(u, data=urllib.parse.urlencode({"data": q}).encode(), headers={"User-Agent": "cockpit-box/" + VERSION})
            with urllib.request.urlopen(rq, timeout=tmo, context=CTX) as r:
                return json.loads(r.read().decode("utf-8", "replace")), errs
        except urllib.error.HTTPError as e: errs.append("%s:%d" % (u.split("/")[2], e.code))
        except Exception as e: errs.append("%s:%s" % (u.split("/")[2], type(e).__name__))
    return None, errs

def _osm_parse(j):
    R = lambda v: round(v, 6)
    roads, bld, sig, trees, green, cross, lamps = [], [], [], [], [], [], []
    for e in j.get("elements", []):
        t = e.get("tags") or {}
        if e.get("type") == "node":
            p = [R(e["lat"]), R(e["lon"])]
            if t.get("natural") == "tree": trees.append(p + [_osm_tree(t)])
            elif t.get("highway") == "crossing": cross.append(p)
            elif t.get("highway") == "street_lamp": lamps.append(p)
            else: sig.append({"lat": p[0], "lon": p[1], "k": t.get("highway", "")})
            continue
        g = e.get("geometry") or []
        if len(g) < 2: continue
        pts = [[R(x["lat"]), R(x["lon"])] for x in g if x]
        if t.get("leisure") or t.get("landuse"): green.append(pts); continue
        if t.get("building"):
            try: h = float(t.get("height", "0"))
            except Exception: h = 0
            try: lv = float(t.get("building:levels", "0"))
            except Exception: lv = 0
            if not h > 0: h = lv * 3.1 + 1 if lv > 0 else 7 + (e.get("id", 0) % 5) * 1.3
            bld.append({"pts": pts, "h": min(120, h), "lv": lv, "kind": t.get("building", ""), "roof": t.get("roof:shape", ""), "col": t.get("building:colour", ""), "rcol": t.get("roof:colour", ""), "rel": 1 if (t.get("amenity") == "place_of_worship" or re.search("church|chapel|cathedral", t.get("building", ""))) else 0, "id": e.get("id", 0)})
        elif t.get("highway"):
            hw = t["highway"]; w = OSM_ROADW.get(hw, 6)
            try: ln = int(t.get("lanes", "0"))
            except Exception: ln = 0
            if ln > 0: w = max(w, ln * 3.3 + (0 if t.get("oneway") == "yes" else .5))
            roads.append({"pts": pts, "w": w, "main": bool(re.search("motorway|trunk|primary", hw)), "oneway": t.get("oneway") == "yes" or t.get("junction") == "roundabout",
                          "lanes": ln, "round": t.get("junction") == "roundabout", "hw": hw, "sw": _osm_sw(t), "ms": _int0(t.get("maxspeed")), "nm": t.get("name", ""), "br": 1 if t.get("bridge") not in (None, "", "no") else 0, "tn": 1 if t.get("tunnel") not in (None, "", "no", "building_passage", "covered") else 0, "ly": int(re.match(r"-?\d+", t.get("layer", "")).group(0)) if re.match(r"-?\d+", t.get("layer", "")) else 0})
            if t.get("bridge") and t.get("bridge:structure"): roads[-1]["bs"] = t["bridge:structure"]
    return {"roads": roads, "bld": bld, "sig": sig, "trees": trees, "green": green, "cross": cross, "lamps": lamps}

def _int0(v):
    try: return int(re.match(r"\d+", str(v)).group(0))
    except Exception: return 0

def _osm_tree(t):
    """v1.34: espécie da árvore (para o modelo 3D)"""
    g = " ".join([t.get("genus", ""), t.get("species", ""), t.get("taxon", "")])
    if re.search("Pinus", g, re.I) or t.get("leaf_type") == "needleleaved": return "pine"
    for q, k in (("Quercus (suber|ilex|rotundifolia)", "sobreiro"), ("Ceratonia", "alfarroba"), ("Citrus", "laranja"), ("Jacaranda", "jacaranda"), ("Platanus|Tilia|Populus|Acer|Celtis|Fraxinus", "platano"), ("Prunus", "amendoa"), ("Eucalyptus", "eucalipto")):
        if re.search(q, g, re.I): return k
    if re.search("Phoenix|Washingtonia|Trachycarpus|Chamaerops|palm", g, re.I): return "palm"
    if re.search("Olea", g, re.I): return "olive"
    if re.search("Cupressus|Juniperus", g, re.I): return "cypress"
    return ""

def _osm_sw(t):
    """v1.33: passeios (etiquetas sidewalk do OSM) -> both/left/right/no/separate ou vazio"""
    v = t.get("sidewalk") or ("" if not t.get("sidewalk:both") else ("no" if t.get("sidewalk:both") == "no" else "both"))
    if v: return v
    l, r = t.get("sidewalk:left"), t.get("sidewalk:right")
    if l or r:
        L = bool(l) and l not in ("no", "separate"); R = bool(r) and r not in ("no", "separate")
        return "both" if L and R else "left" if L else "right" if R else "no"
    return ""

def _osm_split(A, key):
    la, lo = [float(x) for x in key.split(",")]; kl = math.cos(la * math.pi / 180)
    near = lambda p, m: abs(p[0] - la) * 111000 < m and abs(p[1] - lo) * 111000 * kl < m
    return {"roads": [x for x in A["roads"] if any(near(p, 800) for p in x["pts"])], "bld": [x for x in A["bld"] if near(x["pts"][0], 420)],
            "sig": [x for x in A["sig"] if near([x["lat"], x["lon"]], 650)], "trees": [p for p in A["trees"] if near(p, 320)],
            "green": [x for x in A["green"] if any(near(p, 480) for p in x)], "cross": [p for p in A["cross"] if near(p, 500)], "lamps": [p for p in A.get("lamps", []) if near(p, 400)]}

# ===== v1.42: armazém do mapa em disco (disco da box, se houver; senão /tmp com pouco espaço) =====
MAPA_CELL = re.compile(r"^-?\d{1,2}\.\d{3},-?\d{1,3}\.\d{3}$"); MAPA_T = re.compile(r"^([vt])/(\d{1,2})/(\d{1,6})/(\d{1,6})$"); MAPA = {"dir": None, "max": 0, "rota": 0, "est": {}, "tj": None, "tjt": 0}
def mapa_dir():
    if gzip is None: return None
    d = MAPA["dir"]
    if d and os.path.isdir(d): return d
    pas = read_conf().get("pasta", "").strip() or "/media/hdd/Transferencias"; m = "/".join(pas.split("/")[:3]); cand = []
    if m.startswith("/media/") and os.path.ismount(m): cand.append((m + "/cockpit-mapa", 1500))
    cand.append(("/tmp/cockpit-mapa", 25))
    for d, mb in cand:
        try:
            for x in ("z", "m", "h"): os.makedirs(os.path.join(d, x), exist_ok=True)
            t = os.path.join(d, ".w")
            with open(t, "w") as f: f.write("1")
            os.remove(t); MAPA["dir"], MAPA["max"] = d, mb * 1048576; MAPA["usado"] = sum(e.stat().st_size for x in ("z", "m", "h") for e in os.scandir(os.path.join(d, x))); return d
        except Exception: continue
    return None

def _guarda(fp, b):
    if MAPA.get("usado", 0) + len(b) > MAPA["max"]:   # cheio: liberta espaço; sem disco isto protege a memória da box
        with LIMPA_LK:
            if MAPA["usado"] + len(b) > MAPA["max"]: mapa_limpa()
    MAPA["usado"] = MAPA.get("usado", 0) + len(b)
    try:
        t = "%s.%d.n" % (fp, threading.get_ident())
        with open(t, "wb") as f: f.write(b)
        os.replace(t, fp); return True
    except Exception: return False

LIMPA_LK = threading.Lock()
def mapa_limpa():
    """apaga o que não é usado há mais tempo, até ficar a 80 % do limite"""
    d = mapa_dir()
    if not d: return
    L = []
    for x in ("z", "m", "h"):
        for e in os.scandir(os.path.join(d, x)):
            try: st = e.stat(); L.append((max(st.st_mtime, st.st_atime), st.st_size, e.path))
            except OSError: pass
    tot = sum(x[1] for x in L)
    if tot > MAPA["max"] * .95:
        for _, n, p in sorted(L):
            try: os.remove(p); tot -= n
            except OSError: pass
            if tot < MAPA["max"] * .8: break
    MAPA["usado"] = tot

def _osm_le(key, dias=30):
    """zona guardada: memória primeiro, depois disco. Devolve {"t","pre","d"} ou None"""
    with OSM3D_LOCK:
        v = OSM3D.get(key)
        if v: OSM3D.move_to_end(key)
    if not v:
        d = mapa_dir()
        if not d or not MAPA_CELL.match(key): return None
        try:
            with open(os.path.join(d, "z", key + ".gz"), "rb") as f: v = json.loads(gzip.decompress(f.read()).decode())
        except Exception: return None
        with OSM3D_LOCK:
            OSM3D[key] = v
            while len(OSM3D) > OSM3D_MAX: OSM3D.popitem(last=False)
    return v if time.time() - v["t"] < dias * 86400 else None

def _json_out(h, code, o):
    """resposta JSON comprimida: uma zona passa de centenas de KB para dezenas"""
    b = json.dumps(o, ensure_ascii=False, separators=(",", ":")).encode(); gz = gzip and len(b) > 1500 and "gzip" in (h.headers.get("Accept-Encoding") or "")
    if gz: b = gzip.compress(b, 5)
    h.send_response(code); h.send_header("Content-Type", "application/json; charset=utf-8")
    if gz: h.send_header("Content-Encoding", "gzip")
    h.send_header("Content-Length", str(len(b))); h.send_header("Access-Control-Allow-Origin", "*"); h.send_header("Cache-Control", "no-store"); h.end_headers()
    if h.command != "HEAD": h.wfile.write(b)

def _corredor(pts):
    cells = []
    for i in range(1, len(pts)):
        for k in range(4):
            t = k / 4.0; kk = _osm_cell(pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t)
            if kk not in cells: cells.append(kk)
    kk = _osm_cell(pts[-1][0], pts[-1][1])
    if kk not in cells: cells.append(kk)
    return cells

CORR_LK = threading.Lock()
def _osm_corredor(pts, devolve=True):
    """zonas ao longo de um troço; só pergunta ao OpenStreetMap se faltar alguma"""
    cells = _corredor(pts)
    def ja():
        R = {}
        for kk in cells:
            v = _osm_le(kk)
            if not v: return None
            R[kk] = v["d"] if devolve else 1
        return R
    res = ja()
    if res is not None: return res, [], True
    with CORR_LK:   # um pedido de cada vez ao OpenStreetMap
        res = ja()
        if res is not None: return res, [], True
        j, errs = _osm_fetch(_osm_query(",".join("%.5f,%.5f" % (a, b) for a, b in pts), [350, 220, 300, 150, 250, 250], 60), 75)
        if j is None or j.get("remark"): return None, errs or ["incompleto"], False
        A = _osm_parse(j); res = {}
        for kk in cells:
            d = _osm_split(A, kk); _osm_put(kk, d, True); res[kk] = d
    return res, [], False

def _osm_put(key, d, pre):
    old = _osm_le(key, 7)
    if pre and old and not old["pre"]: return
    v = {"t": time.time(), "pre": pre, "d": d}; dd = mapa_dir()
    if dd and MAPA_CELL.match(key): _guarda(os.path.join(dd, "z", key + ".gz"), gzip.compress(json.dumps(v, ensure_ascii=False, separators=(",", ":")).encode(), 5))
    with OSM3D_LOCK:
        OSM3D[key] = v; OSM3D.move_to_end(key)
        while len(OSM3D) > OSM3D_MAX: OSM3D.popitem(last=False)

def osm3d(h, q):
    c = read_conf(); chave = c.get("chave", "").strip()
    def out(code, o): _json_out(h, code, o)
    if not chave or q.get("k", "") != chave: return out(403, {"ok": False, "motivo": "chave errada"})
    try:
        if h.command == "POST":
            # corredor ao longo da rota: {"pts":[[lat,lon],...]} (até 60 pontos, ~150 m entre eles) → zonas guardadas e devolvidas
            ln = int(h.headers.get("Content-Length") or 0)
            if not 0 < ln <= 100000: return out(413, {"ok": False})
            pts = [[float(a), float(b)] for a, b in json.loads(h.rfile.read(ln).decode()).get("pts", [])[:60]]
            if len(pts) < 2: return out(400, {"ok": False})
            res, errs, tinha = _osm_corredor(pts)
            if res is None: return out(502, {"ok": False, "erros": " ".join(errs)})
            return out(200, {"ok": True, "cells": res, "cache": 1 if tinha else 0})
        la, lo = float(q.get("lat", "x")), float(q.get("lon", "x")); key = _osm_cell(la, lo)
        v = _osm_le(key, 90); _uso(key)
        if v and not v["pre"] and time.time() - v["t"] < 21 * 86400: return out(200, {"ok": True, "key": key, "d": v["d"], "cache": 1})
        clat, clon = [float(x) for x in key.split(",")]
        for f in (1, .55):
            r = [int(x * f) for x in (700, 320, 600, 260, 450, 400)]
            j, errs = _osm_fetch(_osm_query("%.5f,%.5f" % (clat, clon), r, 25 if f == 1 else 15), 30)
            if j is not None: break
        if j is None:
            if v: return out(200, {"ok": True, "key": key, "d": v["d"], "cache": 1, "pre": 1})
            return out(502, {"ok": False, "erros": " ".join(errs)})
        d = _osm_parse(j); _osm_put(key, d, False)
        return out(200, {"ok": True, "key": key, "d": d})
    except Exception as e:
        return out(500, {"ok": False, "motivo": type(e).__name__})

# v1.41: portagens, pórticos, gasolineiras e carregadores de Portugal, em 5 faixas (uma lista por faixa, guardada 30 dias)
LUG_F = [36.8, 37.9, 39, 40.1, 41.2, 42.3]; LUG_LK = threading.Lock(); LUG_DIR = "/tmp/cockpit-lugares"
def lugares(h, q, head=False):
    c = read_conf(); chave = c.get("chave", "").strip()
    def out(code, b):
        h.send_response(code); h.send_header("Content-Type", "text/tab-separated-values; charset=utf-8"); h.send_header("Content-Length", str(len(b)))
        h.send_header("Access-Control-Allow-Origin", "*"); h.send_header("Cache-Control", "no-store"); h.end_headers()
        if not head: h.wfile.write(b)
    if not chave or q.get("k", "") != chave: return out(403, b"chave")
    try: i = int(q.get("b", "x"))
    except Exception: return out(400, b"faixa")
    if not 0 <= i < 6: return out(400, b"faixa")   # 5 = turbinas eólicas do país (v1.58)
    dl = mapa_dir() or LUG_DIR; fp = os.path.join(dl, "f%d.tsv" % i)
    with LUG_LK:
        old = b""
        try:
            with open(fp, "rb") as f: old = f.read()
            if time.time() - os.path.getmtime(fp) < 30 * 86400: return out(200, old)
        except Exception: pass
        Q = ('[out:csv(::lat,::lon,"barrier","highway","amenity","brand","name","operator","capacity","socket:type2_combo:output","socket:tesla_supercharger:output","charging_station:output","socket:type2_combo";false;"\t")]'
             '[timeout:80][bbox:%s,-9.6,%s,-6.15];(node["barrier"="toll_booth"];node["highway"="toll_gantry"];nwr["amenity"="fuel"];nwr["amenity"="charging_station"];);out center;' % (LUG_F[min(i, 4)], LUG_F[min(i, 4) + 1]))
        if i == 5:
            Q = '[out:csv(::lat,::lon,"height:hub","rotor:diameter","height";false;"\t")][timeout:80][bbox:36.8,-9.6,42.3,-6.15];nwr["power"="generator"]["generator:source"="wind"];out center;'
        for u in OVP:
            try:
                rq = urllib.request.Request(u, data=urllib.parse.urlencode({"data": Q}).encode(), headers={"User-Agent": "cockpit-box/" + VERSION})
                with urllib.request.urlopen(rq, timeout=45, context=CTX) as r: d = r.read()
                if d.count(b"\n") < 5 or d.lstrip()[:1] == b"<": continue
                os.makedirs(dl, exist_ok=True)
                with open(fp + ".n", "wb") as f: f.write(d)
                os.replace(fp + ".n", fp); return out(200, d)
            except Exception: continue
        return out(200, old) if old else out(502, b"sem resposta")

# v1.43: supermercados, restaurantes, cafés, farmácias, hospitais, multibancos e hotéis, pelas mesmas 5 faixas
LOC_LK = [threading.Lock() for _ in range(5)]
def locais(h, q, head=False):
    c = read_conf(); chave = c.get("chave", "").strip()
    def out(code, b):
        gz = code == 200 and len(b) > 2000 and "gzip" in (h.headers.get("Accept-Encoding") or "")
        if gz:
            import gzip as _gz
            b = _gz.compress(b, 5)
        h.send_response(code); h.send_header("Content-Type", "text/tab-separated-values; charset=utf-8"); h.send_header("Content-Length", str(len(b)))
        if gz: h.send_header("Content-Encoding", "gzip")
        h.send_header("Access-Control-Allow-Origin", "*"); h.send_header("Cache-Control", "no-store"); h.end_headers()
        if not head: h.wfile.write(b)
    if not chave or q.get("k", "") != chave: return out(403, b"chave")
    try: i = int(q.get("b", "x"))
    except Exception: return out(400, b"faixa")
    if not 0 <= i < 5: return out(400, b"faixa")
    dl = mapa_dir() or LUG_DIR; fp = os.path.join(dl, "loc%d.tsv" % i)
    with LOC_LK[i]:
        old = b""
        try:
            with open(fp, "rb") as f: old = f.read()
            if time.time() - os.path.getmtime(fp) < 30 * 86400: return out(200, old)
        except Exception: pass
        Q = ('[out:csv(::lat,::lon,"shop","amenity","tourism","brand","name","cuisine","opening_hours","addr:street","addr:housenumber","addr:city";false;"\t")]'
             '[timeout:90][bbox:%s,-9.6,%s,-6.15];(nwr["shop"~"^(supermarket|bakery|pastry)$"];nwr["amenity"~"^(restaurant|fast_food|cafe|pharmacy|hospital|clinic|atm|bank)$"];nwr["tourism"~"^(hotel|guest_house|hostel|motel)$"];);out center;' % (LUG_F[i], LUG_F[i + 1]))
        for u in OVP:
            try:
                rq = urllib.request.Request(u, data=urllib.parse.urlencode({"data": Q}).encode(), headers={"User-Agent": "cockpit-box/" + VERSION})
                with urllib.request.urlopen(rq, timeout=60, context=CTX) as r: d = r.read()
                if d.count(b"\n") < 5 or d.lstrip()[:1] == b"<": continue
                try:
                    os.makedirs(dl, exist_ok=True)
                    with open(fp + ".n", "wb") as f: f.write(d)
                    os.replace(fp + ".n", fp)
                except Exception: pass
                return out(200, d)
            except Exception: continue
        return out(200, old) if old else out(502, b"sem resposta")

# ===== v1.42: a box prepara o mapa das viagens =====
# /mapa (POST {"pts":[[lat,lon],...]}): prepara a viagem inteira em segundo plano (ruas e edifícios, mosaicos e relevo)
# /pacote (POST {"b":["v/14/x/y","t/14/x/y",...]}): até 80 blocos num só pedido; o que faltar vai buscar em paralelo
# /estradas (POST {"pts":[...]}): autoestradas por onde se passou, para calcular as portagens
def _usos():
    U = MAPA.get("uso")
    if U is None:
        try:
            with open(os.path.join(mapa_dir(), "uso.json")) as f: U = json.load(f)
        except Exception: U = {}
        MAPA["uso"] = U
    return U

def _uso(key):
    """conta as zonas onde o carro anda, para as renovar de noite"""
    try:
        U = _usos(); x = U.setdefault(key, [0, 0])
        if time.time() - x[1] > 6 * 3600:
            x[0] += 1; x[1] = int(time.time())
            if len(U) > 3000:
                for k in sorted(U, key=lambda k: U[k][1])[:500]: U.pop(k, None)
            _guarda(os.path.join(mapa_dir(), "uso.json"), json.dumps(U).encode())
    except Exception: pass

def _tj():
    """endereço atual dos mosaicos (muda quando o mapa é atualizado)"""
    if MAPA["tj"] and time.time() - MAPA["tjt"] < 86400: return MAPA["tj"]
    with urllib.request.urlopen(urllib.request.Request("https://tiles.openfreemap.org/planet", headers={"User-Agent": "cockpit-box/" + VERSION}), timeout=15, context=CTX) as r: u = json.loads(r.read().decode())["tiles"][0]
    if not u.startswith("https://tiles.openfreemap.org/"): raise ValueError("mosaicos")
    MAPA["tj"], MAPA["tjt"] = u, time.time(); return u

def _bloco(n, dias=30):
    """um bloco do mapa (v = mosaico vetorial, comprimido; t = relevo): do disco ou da internet. b"" = não existe"""
    m = MAPA_T.match(n); d = mapa_dir()
    if not m or not d: return None
    k, z, x, y = m.group(1), int(m.group(2)), int(m.group(3)), int(m.group(4))
    if z > 14 or x >= 1 << z or y >= 1 << z: return None
    fp = os.path.join(d, "m", "%s-%d-%d-%d" % (k, z, x, y)); velho = None
    try:
        with open(fp, "rb") as f: velho = f.read()
        if k == "t" or time.time() - os.path.getmtime(fp) < dias * 86400: return velho
    except OSError: pass
    try:
        u = _tj().replace("{z}", str(z)).replace("{x}", str(x)).replace("{y}", str(y)) if k == "v" else "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/%d/%d/%d.png" % (z, x, y)
        with urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "cockpit-box/" + VERSION, "Accept-Encoding": "gzip"}), timeout=15, context=CTX) as r:
            b = r.read(3000000) if r.status == 200 else b""
        if k == "v" and b and b[:2] != b"\x1f\x8b": b = gzip.compress(b, 5)
        _guarda(fp, b); return b
    except urllib.error.HTTPError as e:
        if e.code == 404: _guarda(fp, b""); return b""
    except Exception: pass
    return velho

def _blocos(L, fios=6):
    O = {}; F = list(L); lk = threading.Lock()
    def um():
        while True:
            with lk:
                if not F: return
                n = F.pop()
            O[n] = _bloco(n)
    T = [threading.Thread(target=um, daemon=True) for _ in range(min(fios, max(1, len(F))))]
    for t in T: t.start()
    for t in T: t.join(60)
    return O

def _mz(la, lo, z):
    n = 2 ** z; a = math.radians(la); return int((lo + 180) / 360 * n), int((1 - math.asinh(math.tan(a)) / math.pi) / 2 * n)

def _blocos_rota(pts):
    S = collections.OrderedDict()
    for la, lo in pts:
        for z in (10, 12, 13): S["v/%d/%d/%d" % ((z,) + _mz(la, lo, z))] = 1
        x, y = _mz(la, lo, 14)
        for a in (-1, 0, 1):
            for b in (-1, 0, 1): S["v/14/%d/%d" % (x + a, y + b)] = S["t/14/%d/%d" % (x + a, y + b)] = 1
    return list(S)

def _metros(a, b):
    return math.hypot((a[0] - b[0]) * 110540, (a[1] - b[1]) * 111320 * math.cos(math.radians(a[0])))

def _passos(P, m):
    """pontos de m em m metros ao longo do percurso"""
    O = [P[0]]; falta = m
    for i in range(1, len(P)):
        a, b = P[i - 1], P[i]; d = _metros(a, b); f = 0.0
        while d - f >= falta:
            f += falta; falta = m; t = f / d; O.append([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
        falta -= d - f
    if _metros(O[-1], P[-1]) > 20: O.append(P[-1])
    return O

def _prepara(P, vez):
    E = MAPA["est"] = {"km": 0, "blocos": 0, "troços": 0, "pormenores": 0, "falhas": 0, "fim": False}
    try:
        Q = _passos(P, 150.0); E["km"] = round(len(Q) * .15, 1); N = 27; T = [Q[i:i + N + 1] for i in range(0, len(Q), N)]
        for t in T:   # primeiro o que é rápido: mosaicos e relevo da viagem toda
            if MAPA["rota"] != vez: return
            E["blocos"] += sum(1 for v in _blocos(_blocos_rota(t[::5] + [t[-1]]), 4).values() if v is not None)
        QE = list(collections.OrderedDict(("%d,%d" % (math.floor(a / .02), math.floor(b / .02)), 1) for a, b in Q))
        # v1.64: os quadrados do percurso ficam prontos pela ordem da viagem, sempre à frente do carro: 3 por cada troço de 4 km (antes era 1, e os que sobravam nunca se faziam)
        def quadrados(n):
            while QE and n:
                if MAPA["rota"] != vez: return
                c = QE.pop(0)
                try:
                    novo = not _porm_tem(c); L = _porm(c); E["pormenores"] += L is not None; _est(c)
                    if novo: n -= 1; time.sleep(1.5 if L is not None else 8)   # sem pressa: o OpenStreetMap é um serviço gratuito
                except Exception: n -= 1
        for t in T:
            if MAPA["rota"] != vez: return
            if len(t) < 2: continue
            quadrados(3)
            res, errs, tinha = _osm_corredor([[round(a, 5), round(b, 5)] for a, b in t], False); E["troços"] += 1
            _tel_pede([k for k in _tel_rota(t) if not _tel_ok(k)])   # v1.46: telhados e alturas pela fotografia aérea, já com as casas deste troço
            if res is None: E["falhas"] += 1; time.sleep(20)
            elif not tinha: time.sleep(4)   # sem pressa: o OpenStreetMap é um serviço gratuito
        quadrados(9999)
        mapa_limpa()
    except Exception as e: E["erro"] = type(e).__name__
    E["fim"] = True

def _mapa_noite():
    """de madrugada renova as zonas onde o carro passa mais vezes"""
    while True:
        time.sleep(1500)
        try:
            h = time.localtime()
            if h.tm_hour not in (3, 4) or MAPA.get("noite") == h.tm_yday: continue
            MAPA["noite"] = h.tm_yday
            n = 0
            for k, x in sorted(list(_usos().items()), key=lambda q: -q[1][0]):
                if x[0] < 3 or n >= 40: break
                v = _osm_le(k, 14)
                if v and not v["pre"]: continue
                la, lo = [float(c) for c in k.split(",")]; j, _ = _osm_fetch(_osm_query("%.5f,%.5f" % (la, lo), [700, 320, 600, 260, 450, 400], 25), 40); n += 1
                if j is not None and not j.get("remark"): _osm_put(k, _osm_parse(j), False)
                _blocos(_blocos_rota([[la, lo]]), 2); _tel_pede([k for k in _tel_rota([[la, lo]]) if not _tel_ok(k)]); time.sleep(15)
            mapa_limpa()
        except Exception: pass

def _ler_pts(h, maximo):
    ln = int(h.headers.get("Content-Length") or 0)
    if not 0 < ln <= 200000: raise ValueError("tamanho")
    o = json.loads(h.rfile.read(ln).decode()); P = [[float(a), float(b)] for a, b in (o.get("pts") or [])[:maximo]]
    if any(not (-85 < a < 85 and -180 <= b <= 180) for a, b in P): raise ValueError("pontos")
    return o, P

def mapa(h, path, q):
    c = read_conf(); chave = c.get("chave", "").strip()
    if not chave or q.get("k", "") != chave: h.close_connection = True; return _json_out(h, 403, {"ok": False, "motivo": "chave errada"})
    try:
        if path == "/mapa":
            if h.command != "POST": return _json_out(h, 200, dict(MAPA["est"], ok=True, disco=bool(mapa_dir() and mapa_dir().startswith("/media/"))))
            _, P = _ler_pts(h, 3000)
            if len(P) < 2: return _json_out(h, 400, {"ok": False})
            if sum(_metros(P[i - 1], P[i]) for i in range(1, len(P))) > 900000: return _json_out(h, 413, {"ok": False, "motivo": "comprido"})
            MAPA["rota"] = vez = time.time(); threading.Thread(target=_prepara, args=(P, vez), daemon=True).start()
            return _json_out(h, 200, {"ok": True, "disco": bool(mapa_dir() and mapa_dir().startswith("/media/"))})
        if h.command != "POST": return _json_out(h, 405, {"ok": False})
        if path == "/pacote":
            o, _ = _ler_pts(h, 0); L = [n for n in dict.fromkeys(o.get("b") or []) if isinstance(n, str) and MAPA_T.match(n)][:80]; O = _blocos(L, 8)
            I = [[n, len(O[n])] for n in L if O.get(n) is not None]; cab = json.dumps(I, separators=(",", ":")).encode()
            h.send_response(200); h.send_header("Content-Type", "application/octet-stream"); h.send_header("Content-Length", str(4 + len(cab) + sum(x[1] for x in I)))
            h.send_header("Access-Control-Allow-Origin", "*"); h.send_header("Cache-Control", "no-store"); h.end_headers(); h.wfile.write(struct.pack(">I", len(cab)) + cab)
            for n, _ in I: h.wfile.write(O[n])
            return
        if path == "/estradas":
            _, P = _ler_pts(h, 200)
            if len(P) < 2: return _json_out(h, 400, {"ok": False})
            j, errs = _osm_fetch('[out:json][timeout:50];way["highway"="motorway"](around:70,%s);out tags geom;' % ",".join("%.5f,%.5f" % (a, b) for a, b in P), 60)
            if j is None or j.get("remark"): return _json_out(h, 502, {"ok": False, "erros": " ".join(errs)})
            return _json_out(h, 200, {"ok": True, "w": [{"r": (e.get("tags") or {}).get("ref", ""), "t": (e.get("tags") or {}).get("toll", ""), "p": [[round(g["lat"], 5), round(g["lon"], 5)] for g in e.get("geometry") or [] if g]} for e in j.get("elements", []) if e.get("type") == "way"]})
    except Exception as e: h.close_connection = True; return _json_out(h, 500, {"ok": False, "motivo": type(e).__name__})
    return _json_out(h, 404, {"ok": False})

# ===== v1.46: a box lê a fotografia aérea (telhados, cor e altura das casas) em vez do carro =====
# /telhados (POST {"t":["x/y",...]}, quadrados de zoom 16): devolve o que já está feito e põe o resto na fila.
# As contas correm num processo à parte, com prioridade mínima, para não atrapalhar o vídeo. São as mesmas do Cockpit (fsdgl.js, «FA»).
TEL_N = 768; TEL_T = re.compile(r"^(\d{1,5})/(\d{1,5})$"); TEL = {"p": None, "lk": threading.Lock(), "fila": {}}
TEL_S = [("https://cartografia.dgterritorio.gov.pt/wms/ortos2025?", "Ortos2025-RGB"), ("https://geo.dgterritorio.gov.pt/wms/ortos2025?", "Ortos2025-RGB"), ("https://cartografia.dgterritorio.gov.pt/wms/ortos2018?", "Ortos2018-RGB")]
def _b36(n):
    s = ""; a = abs(n)
    while True:
        a, r = divmod(a, 36); s = "0123456789abcdefghijklmnopqrstuvwxyz"[r] + s
        if not a: return ("-" if n < 0 else "") + s
def _jr(v): return math.floor(v + .5)   # Math.round do JavaScript
def _tx(lo): return (lo + 180) / 360 * 65536
def _ty(la): a = math.radians(la); return (1 - math.log(math.tan(a) + 1 / math.cos(a)) / math.pi) / 2 * 65536
def _tel_dentro(la, lo): return 36.7 < la < 42.3 and -9.7 < lo < -6.1

def _tel_pasta():
    d = mapa_dir()
    if not d: return None
    h = os.path.join(d, "h"); os.makedirs(h, exist_ok=True); return h

def _tel_le(k):
    """resultado guardado de um quadrado, ou None"""
    d = _tel_pasta(); m = TEL_T.match(k)
    if not d or not m: return None
    try:
        with open(os.path.join(d, "%s-%s.json" % m.groups()), encoding="utf-8") as f: v = json.load(f)
        return v if time.time() - v["t"] < 200 * 86400 else None
    except Exception: return None

def _tel_ok(k):
    """feito e já com o chão, as árvores (v1.59) e os quintais (v1.61)"""
    v = _tel_le(k); return bool(v and "j" in v)

def _tel_pede(L, urgente=False):
    """manda quadrados para o processo que faz as contas (arranca-o se preciso)"""
    with TEL["lk"]:
        ag = time.time(); F = TEL["fila"]
        for k in [k for k, t in F.items() if ag - t > 1800]: F.pop(k, None)
        L = [k for k in L if TEL_T.match(k) and (urgente or k not in F)]
        if not L: return
        p = TEL["p"]
        try:
            if p is None or p.poll() is not None:
                import subprocess
                p = TEL["p"] = subprocess.Popen([sys.executable, os.path.abspath(__file__), "telhados"], stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True)
            for k in L: F[k] = ag; p.stdin.write((("!" if urgente else "") + k + "\n").encode())
            p.stdin.flush()
        except Exception as e:
            TEL["p"] = None; ylog("telhados: %s" % type(e).__name__)

def _tel_rota(P):
    """quadrados à volta do percurso (o carro mostra casas até ~430 m)"""
    S = collections.OrderedDict()
    for la, lo in P:
        if not _tel_dentro(la, lo): continue
        x, y = _tx(lo), _ty(la); S["%d/%d" % (x, y)] = 1
        for a, b in ((.45, 0), (-.45, 0), (0, .45), (0, -.45)): S["%d/%d" % (x + a, y + b)] = 1
    return list(S)

def telhados(h, q):
    try:
        o, _ = _ler_pts(h, 0); L = [k for k in dict.fromkeys(o.get("t") or []) if isinstance(k, str) and TEL_T.match(k)][:80]; R = {}; F = []; S = {}; solo = bool(o.get("s"))
        for k in L:
            v = _tel_le(k)
            if v:
                R[k] = v["r"]
                if solo and "a" in v: S[k] = [v.get("g") or "", v["a"], v.get("j") or ""]
            if not v or "j" not in v or not v.get("z") and time.time() - v["t"] > 3600: F.append(k)
        if F: _tel_pede(F, True)
        return _json_out(h, 200, {"ok": True, "r": R, "f": [k for k in F if k not in R or solo and k not in S], "s": S})
    except Exception as e: h.close_connection = True; return _json_out(h, 500, {"ok": False, "motivo": type(e).__name__})

# ===== v1.56: casas que faltam no OpenStreetMap (como em São Bartolomeu de Messines), do banco mundial de edifícios da Microsoft
# (Global ML Building Footprints, licença CDLA Permissive 2.0). Cada ladrilho tem uns 60 km de lado: é lido aos poucos num processo à parte,
# com prioridade mínima, e fica no disco dividido em quadradinhos de 0,02 graus. O Cockpit pergunta e volta a perguntar enquanto não estiver pronto. =====
MS_DATASET = "https://bfppub.blob.core.windows.net/%24web/2026-11-12/dataset-links.csv"
MS_README = "https://raw.githubusercontent.com/microsoft/GlobalMLBuildingFootprints/main/README.md"   # se a lista mudar de sítio, o endereço novo está aqui
MS_LK = threading.Lock(); MS_P = {}; MS_C = 0.02

def _ms_quadkey(la, lo, zoom=9):
    n = 1 << zoom; x = int((lo + 180.0) / 360.0 * n); y = int((1.0 - math.asinh(math.tan(math.radians(la))) / math.pi) / 2.0 * n)
    return "".join(str((x >> i & 1) + 2 * (y >> i & 1)) for i in range(zoom - 1, -1, -1))

def _ms_pasta():
    d = mapa_dir()
    if not d: return None
    p = os.path.join(d, "ms"); os.makedirs(p, exist_ok=True); return p

def _ms_urls(qk):
    """endereços dos ficheiros deste ladrilho (junto à fronteira há um por país)"""
    import csv
    p = os.path.join(_ms_pasta(), "links.csv"); txt = None
    if os.path.exists(p) and time.time() - os.path.getmtime(p) < 30 * 86400:
        with open(p, encoding="utf-8", errors="replace") as f: txt = f.read()
    if not txt:
        er = None; tent = [MS_DATASET]
        for i in range(2):
            for u in tent:
                try:
                    t = get_bytes(u, "cockpit-box/" + VERSION, timeout=60, tries=2).decode("utf-8", "replace")
                    if "quadkey" not in t[:300].lower(): raise IOError("lista estranha")
                    txt = t; break
                except Exception as e: er = e
            if txt or i: break
            t = get_bytes(MS_README, "cockpit-box/" + VERSION, timeout=30, tries=2).decode("utf-8", "replace")
            tent = sorted(set(re.findall(r"https://[^\s)*\"'<>]+/dataset-links\.csv", t)) - {MS_DATASET}, key=lambda u: (re.findall(r"20\d\d-\d\d-\d\d", u) or [""])[0], reverse=True)[:3]
        if not txt: raise er or IOError("sem lista")
        with open(p + ".n", "w", encoding="utf-8") as f: f.write(txt)
        os.replace(p + ".n", p)
    if qk == "pt":   # todos os ladrilhos de Portugal continental
        R = csv.reader(txt.splitlines()); H = [c.strip().lower() for c in next(R)]; il, iq = H.index("location"), H.index("quadkey"); O = []
        for i in range(12):
            for j in range(8):
                O.append(_ms_quadkey(36.95 + i * .47, -9.5 + j * .46))
        T = {r[iq].strip().zfill(9) for r in R if len(r) > max(il, iq) and r[il].strip().lower() == "portugal"}
        return [k for k in dict.fromkeys(O) if k in T]
    R = csv.reader(txt.splitlines()); H = [c.strip().lower() for c in next(R)]; iq, iu = H.index("quadkey"), H.index("url")
    return [r[iu].strip() for r in R if len(r) > max(iq, iu) and r[iq].strip().zfill(9) == qk]

def _ms_linhas(r):
    """linhas de um ficheiro comprimido, sem o pôr inteiro na memória"""
    import io
    return io.TextIOWrapper(gzip.GzipFile(fileobj=r), encoding="utf-8", errors="replace")

def ms_processo(qk):
    """processo à parte: descarrega um ladrilho e divide-o em quadradinhos"""
    import shutil
    try: os.nice(17)
    except Exception: pass
    p = _ms_pasta(); dst = os.path.join(p, qk); tmp = dst + ".tmp"; er = dst + ".err"; n = 0
    try:
        shutil.rmtree(tmp, ignore_errors=True); os.makedirs(tmp); B = {}; urls = _ms_urls(qk)
        def despeja():
            for k, L in B.items():
                with open(os.path.join(tmp, k), "ab") as f: f.write(gzip.compress(("\n".join(L) + "\n").encode(), 5))
            B.clear()
        for u in urls:
            code, _, r = http(u, {"User-Agent": "cockpit-box/" + VERSION}, timeout=60)
            if code != 200: r.close(); raise IOError("HTTP %d" % code)
            for ln in _ms_linhas(r):
                if len(ln) < 20: continue
                try:
                    g = json.loads(ln); g = g.get("geometry") or g
                    for P in [g["coordinates"]] if g["type"] == "Polygon" else g["coordinates"] if g["type"] == "MultiPolygon" else []:
                        R = P[0]
                        if len(R) < 4: continue
                        k = "%d,%d" % (math.floor(R[0][1] / MS_C), math.floor(R[0][0] / MS_C))   # a Microsoft dá [lon, lat]
                        B.setdefault(k, []).append(";".join("%.6f,%.6f" % (q[1], q[0]) for q in R)); n += 1
                except (ValueError, KeyError, TypeError, IndexError): continue
                if n % 15000 == 0: despeja()
            r.close()
        if urls and not n: raise IOError("ficheiro sem casas")
        despeja()
        with open(os.path.join(tmp, "ok"), "w") as f: f.write(str(n))
        shutil.rmtree(dst, ignore_errors=True); os.rename(tmp, dst)
        try: os.remove(er)
        except OSError: pass
        L = sorted((e for e in os.scandir(p) if e.is_dir() and e.name.isdigit()), key=lambda e: e.stat().st_mtime)
        for e in L[:-(70 if not p.startswith("/tmp/") else 1)]: shutil.rmtree(e.path, ignore_errors=True)
    except Exception as e:
        shutil.rmtree(tmp, ignore_errors=True)
        with open(er, "w", encoding="utf-8") as f: f.write(("%s: %s" % (type(e).__name__, e))[:160])

def _ms_estado(qk):
    """("ok"|"espera"|"erro", texto); se faltar o ladrilho, manda-o buscar"""
    p = _ms_pasta()
    if not p: return "erro", "a box não tem onde guardar"
    ok, er = os.path.join(p, qk, "ok"), os.path.join(p, qk + ".err")
    with MS_LK:
        pr = MS_P.get(qk)
        if pr is not None and pr.poll() is not None: MS_P.pop(qk, None); pr = None; ylog("casasms: %s %s" % (qk, "pronto" if os.path.exists(ok) else "falhou"))
        pronto = os.path.exists(ok); velho = pronto and time.time() - os.path.getmtime(ok) > 240 * 86400; falhou = os.path.exists(er) and time.time() - os.path.getmtime(er) < 900
        if pr is None and (not pronto or velho) and not falhou and len(MS_P) < 2:
            import subprocess
            MS_P[qk] = subprocess.Popen([sys.executable, os.path.abspath(__file__), "casasms", qk], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True); ylog("casasms: a buscar %s" % qk)
    if pronto: return "ok", ""
    if falhou:
        with open(er, encoding="utf-8") as f: return "erro", f.read()
    return "espera", ""

def _ms_antes():
    """v1.57: vai buscar as casas do país todo antes de serem precisas, um ladrilho de cada vez, a começar pela zona onde o carro anda; só com disco e com a box livre"""
    time.sleep(240)
    while True:
        try:
            import shutil
            p = _ms_pasta()
            if not p or p.startswith("/tmp/"): return
            L = _ms_urls("pt"); u = sorted(_usos().items(), key=lambda q: -q[1][0])[:1]; la, lo = [float(c) for c in u[0][0].split(",")] if u else (37.2, -8.3)
            c = {}
            for i in range(12):
                for j in range(8):
                    y, x = 36.95 + i * .47, -9.5 + j * .46; c.setdefault(_ms_quadkey(y, x), math.hypot(y - la, (x - lo) * .8))
            falta = 0
            for qk in sorted(L, key=lambda k: c.get(k, 99)):
                while _at_ocupada() or MS_P:
                    time.sleep(60)
                    for k in list(MS_P): _ms_estado(k)
                if shutil.disk_usage(p).free < 3 << 30: return ylog("casasms: disco quase cheio, não adianta mais zonas")
                e, _ = _ms_estado(qk)
                while e == "espera": time.sleep(5); e, _ = _ms_estado(qk)
                if e == "erro": falta += 1; time.sleep(60)
                if falta >= 4: break
                time.sleep(3)
            if not falta: ylog("casasms: casas do país todo prontas (%d zonas)" % len(L)); time.sleep(20 * 86400); continue
        except Exception as e: ylog("casasms: adiantar falhou: %s" % type(e).__name__)
        time.sleep(3 * 3600)

def casasms(h, q):
    try:
        ln = int(h.headers.get("Content-Length") or 0)
        if not 0 < ln <= 2000: raise ValueError("tamanho")
        o = json.loads(h.rfile.read(ln).decode()); la, lo = float(o.get("la")), float(o.get("lo"))
        if not _tel_dentro(la, lo): return _json_out(h, 200, {"ok": True, "b": []})
        ky = 110540; kx = 111320 * math.cos(math.radians(la)); D = max(300, min(1500, float(o.get("r") or 700))); a, b = D / ky, D / kx; O = []; esp = 0; mal = ""
        for qk in sorted({_ms_quadkey(la + i * a, lo + j * b) for i in (-1, 1) for j in (-1, 1)}):
            e, t = _ms_estado(qk)
            if e == "espera": esp = 1
            if e == "erro": mal = t
            if e != "ok": continue
            for i in range(math.floor((la - a) / MS_C), math.floor((la + a) / MS_C) + 1):
                for j in range(math.floor((lo - b) / MS_C), math.floor((lo + b) / MS_C) + 1):
                    fp = os.path.join(_ms_pasta(), qk, "%d,%d" % (i, j))
                    if not os.path.exists(fp): continue
                    with open(fp, "rb") as f: L = gzip.decompress(f.read()).decode().split("\n")
                    for l in L:
                        if not l: continue
                        x, y = l.split(";", 1)[0].split(","); d = math.hypot((float(x) - la) * ky, (float(y) - lo) * kx)
                        if d < D: O.append((d, l))
        O.sort()
        return _json_out(h, 200, {"ok": True, "b": [[[float(v) for v in q.split(",")] for q in l.split(";")] for _, l in O[:3500]], "espera": esp, "erro": mal})
    except Exception as e:
        h.close_connection = True; return _json_out(h, 500, {"ok": False, "motivo": type(e).__name__})

# ===== v1.47: zonas de estacionamento do OpenStreetMap, em quadrados de 0,02 graus (guardadas 45 dias) =====
EST_T = re.compile(r"^-?\d{2,5},-?\d{1,5}$"); EST_LK = threading.Lock()
def _est_parse(j):
    O = []; P = lambda g: [[round(p["lat"], 6), round(p["lon"], 6)] for p in g or [] if p]
    for e in j.get("elements", []):
        t = e.get("tags") or {}; k = e.get("type", "w")[0] + str(e.get("id")); am = t.get("amenity")
        if am in ("parking", "parking_space"):
            if re.match("underground|multi-storey|rooftop|sheds|carports|garage", t.get("parking", "")) or t.get("building", "no") != "no": continue
            for i, g in enumerate([P(e.get("geometry"))] if e.get("type") == "way" else [P(m.get("geometry")) for m in e.get("members") or [] if m.get("role") == "outer"]):
                if len(g) > 3 and g[0] == g[-1]: O.append({"k": k + ("" if not i else "." + str(i)), "R": g, "s": t.get("parking", ""), "o": t.get("orientation", ""), "e": 1 if am == "parking_space" else 0, "n": _int0(t.get("capacity"))})
        elif t.get("highway"):
            g = P(e.get("geometry"))
            for sd, L in ((1, "right"), (-1, "left")):
                s = t.get("parking:" + L) or t.get("parking:both"); o = t.get("parking:%s:orientation" % L) or t.get("parking:both:orientation") or ""; v = t.get("parking:lane:" + L) or t.get("parking:lane:both")
                if not s and v in ("parallel", "diagonal", "perpendicular"): s, o = "lane", v
                if s in ("lane", "street_side", "on_kerb", "half_on_kerb") and len(g) > 1:
                    O.append({"k": k + L[0], "L": g, "sd": sd, "s": s, "o": o, "hw": t["highway"], "lanes": _int0(t.get("lanes")), "ow": 1 if t.get("oneway") == "yes" else 0})
    return O

def _est(c, dias=45):
    """zonas de um quadrado, ou None se o OpenStreetMap não responder"""
    a, o = [int(v) for v in c.split(",")]; d = mapa_dir(); fp = d and os.path.join(d, "h", "e%d_%d.json" % (a, o)); velho = None
    try:
        with open(fp, encoding="utf-8") as f: velho = json.load(f)
        if time.time() - velho["t"] < dias * 86400: return velho["l"]
    except Exception: pass
    with EST_LK:   # um pedido de cada vez
        w = '["highway"]["parking%s:%s"~"^(%s)$"]'; bb = "%.3f,%.3f,%.3f,%.3f" % (a * .02, o * .02, a * .02 + .02, o * .02 + .02)
        q = "[out:json][timeout:50][bbox:%s];(way[amenity=parking];rel[amenity=parking];way[amenity=parking_space];%s);out geom qt;" % (bb, "".join("way" + w % (l, s, v) + ";" for l, v in (("", "lane|street_side|on_kerb|half_on_kerb"), (":lane", "parallel|diagonal|perpendicular")) for s in ("both", "left", "right")))
        j, _ = _osm_fetch(q, 60)
    if j is None or j.get("remark"): return velho["l"] if velho else None
    L = _est_parse(j)[:4000]
    if d: _guarda(fp, json.dumps({"t": time.time(), "l": L}, separators=(",", ":")).encode())
    return L

def estac(h, q):
    c = q.get("c", "")
    if not EST_T.match(c): return _json_out(h, 400, {"ok": False})
    L = _est(c); return _json_out(h, 502 if L is None else 200, {"ok": L is not None, "l": L})

# ===== v1.61: muros, vedações, paragens, esplanadas, contentores, fontes e piscinas do OpenStreetMap, nos mesmos quadrados (guardados 45 dias) =====
def _porm_lista(j):
    """[tipo, lat, lon, nome do tipo] ou [tipo, [[lat, lon], ...], altura]"""
    O = []
    for e in j.get("elements") or []:
        t = e.get("tags") or {}; g = [[round(p["lat"], 6), round(p["lon"], 6)] for p in e.get("geometry") or [] if p]; p = [round(e["lat"], 6), round(e["lon"], 6)] if "lat" in e else g[0] if g else None; b = t.get("barrier", "")
        if not p: continue
        if b in ("wall", "fence", "hedge", "retaining_wall", "city_wall"):
            if len(g) > 1:
                try: h = min(4, max(.3, float(str(t.get("height", "")).split()[0].replace(",", "."))))
                except Exception: h = 0
                O.append([("p" if b != "wall" or t.get("wall") in ("dry_stone", "stone") or t.get("material") == "stone" else "w") if b not in ("fence", "hedge") else b[0], g, h])
        elif t.get("power") in ("line", "minor_line"):   # v1.62: [tipo, pontos (um por poste), kV]
            if len(g) > 1 and t.get("location") not in ("underground", "underwater"):
                try: kv = max([int(float(v)) for v in str(t.get("voltage", "0")).split(";")]) // 1000
                except Exception: kv = 0
                O.append(["L" if t["power"] == "line" else "l", g, kv])
        elif t.get("building") == "greenhouse" or t.get("landuse") == "greenhouse_horticulture": len(g) > 3 and O.append(["G" if t.get("building") == "greenhouse" else "g", g, 0])
        elif t.get("leisure") == "swimming_pool": len(g) > 3 and t.get("location") != "indoor" and O.append(["P", g, 0])
        elif t.get("highway") == "bus_stop": O.append(["B", p[0], p[1]])
        elif t.get("amenity") in ("cafe", "bar", "restaurant", "pub", "ice_cream"): O.append(["E" if t.get("outdoor_seating") != "no" else "", p[0], p[1]])
        elif t.get("amenity") in ("recycling", "waste_disposal"): t.get("recycling_type") != "centre" and O.append(["C" if t["amenity"] == "waste_disposal" else "R", p[0], p[1]])
        elif t.get("amenity") in ("fountain", "drinking_water"): O.append(["F", p[0], p[1]])
    return [o for o in O if o[0]][:5000]

def _porm(c):
    """pormenores de um quadrado, ou None se o OpenStreetMap não responder"""
    a, o = [int(v) for v in c.split(",")]; d = mapa_dir(); fp = d and os.path.join(d, "h", "n%d_%d.json" % (a, o)); velho = None
    try:
        with open(fp, encoding="utf-8") as f: velho = json.load(f)
    except Exception: pass
    L = velho["l"] if velho else None
    if not velho or time.time() - velho["t"] > 45 * 86400:
        with EST_LK:
            bb = "%.3f,%.3f,%.3f,%.3f" % (a * .02, o * .02, a * .02 + .02, o * .02 + .02)
            j, _ = _osm_fetch('[out:json][timeout:50][bbox:%s];(way[barrier~"^(wall|fence|hedge|retaining_wall|city_wall)$"];way[leisure=swimming_pool];way[power~"^(line|minor_line)$"];way[building=greenhouse];way[landuse=greenhouse_horticulture];node[amenity~"^(cafe|bar|restaurant|pub|ice_cream|recycling|waste_disposal|fountain|drinking_water)$"];way[amenity~"^(cafe|bar|restaurant|pub)$"];node[highway=bus_stop];);out geom qt;' % bb, 60)
        if j is not None and not j.get("remark"):
            L = _porm_lista(j)
            if d: _guarda(fp, json.dumps({"t": time.time(), "l": L}, separators=(",", ":")).encode())
    return L

def _porm_tem(c):
    d = mapa_dir()
    try: return bool(d) and time.time() - os.path.getmtime(os.path.join(d, "h", "n%s.json" % c.replace(",", "_"))) < 45 * 86400
    except OSError: return False

def porm(h, q):
    c = q.get("c", "")
    if not EST_T.match(c): return _json_out(h, 400, {"ok": False})
    L = _porm(c)
    return _json_out(h, 502 if L is None else 200, {"ok": L is not None, "l": L, "v": 2})

def _png(b):
    """PNG RGB de 8 bits -> pixels (só se não houver ffmpeg)"""
    import zlib
    w, hh, bits, cor = struct.unpack(">IIBB", b[16:26]); i = 8; Z = b""
    if bits != 8 or cor not in (2, 6): return None
    while i < len(b):
        n = struct.unpack(">I", b[i:i + 4])[0]
        if b[i + 4:i + 8] == b"IDAT": Z += b[i + 8:i + 8 + n]
        i += 12 + n
    D = zlib.decompress(Z); c = 3 if cor == 2 else 4; s = w * c; ant = bytearray(s); O = bytearray()
    for y in range(hh):
        f = D[y * (s + 1)]; L = bytearray(D[y * (s + 1) + 1:(y + 1) * (s + 1)])
        if f == 1:
            for i in range(c, s): L[i] = (L[i] + L[i - c]) & 255
        elif f == 2:
            for i in range(s): L[i] = (L[i] + ant[i]) & 255
        elif f == 3:
            for i in range(s): L[i] = (L[i] + (((L[i - c] if i >= c else 0) + ant[i]) >> 1)) & 255
        elif f == 4:
            for i in range(s):
                a = L[i - c] if i >= c else 0; u = ant[i]; d = ant[i - c] if i >= c else 0; pa, pb, pc = abs(u - d), abs(a - d), abs(a + u - 2 * d)
                L[i] = (L[i] + (a if pa <= pb and pa <= pc else u if pb <= pc else d)) & 255
        ant = L
        if c == 3: O += L
        else:
            R = bytearray(w * 3); R[0::3], R[1::3], R[2::3] = L[0::4], L[1::4], L[2::4]; O += R
    return bytes(O)

def _mvt_casas(b, z, x, y):
    """plantas dos edifícios de um mosaico vetorial, com as mesmas coordenadas que o carro vê"""
    if b[:2] == b"\x1f\x8b": b = gzip.decompress(b)
    def var(b, i):
        r = s = 0
        while True:
            c = b[i]; i += 1; r |= (c & 127) << s; s += 7
            if c < 128: return r, i
    def campos(b):
        i = 0; n = len(b)
        while i < n:
            t, i = var(b, i); w = t & 7
            if w == 0: v, i = var(b, i)
            elif w == 2: l, i = var(b, i); v = b[i:i + l]; i += l
            elif w == 5: v = b[i:i + 4]; i += 4
            elif w == 1: v = b[i:i + 8]; i += 8
            else: return
            yield t >> 3, v
    O = []
    for f, L in campos(b):
        if f != 3: continue
        C = list(campos(L)); nome = next((v for k, v in C if k == 1), b"")
        if nome != b"building": continue
        ext = next((v for k, v in C if k == 5), 4096); K = [v.decode("utf-8", "replace") for k, v in C if k == 3]; V = []
        for v in [v for k, v in C if k == 4]:
            n = 0
            for a, w in campos(v):
                if a in (4, 5): n = w
                elif a == 6: n = (w >> 1) ^ -(w & 1)
                elif a == 3: n = struct.unpack("<d", w)[0]
                elif a == 2: n = struct.unpack("<f", w)[0]
            V.append(n)
        size = ext * 2 ** z
        def proj(px, py): return [360 / math.pi * math.atan(math.exp((1 - (py + ext * y) * 2 / size) * math.pi)) - 90, (px + ext * x) * 360 / size - 180]
        for f2 in [v for k, v in C if k == 2]:
            G = T = b""; tp = 0
            for a, w in campos(f2):
                if a == 4: G = w
                elif a == 2: T = w
                elif a == 3: tp = w
            if tp != 3: continue
            tg = []; i = 0
            while i < len(T): v, i = var(T, i); tg.append(v)
            hh = 0
            for a in range(0, len(tg) - 1, 2):
                if K[tg[a]] == "render_height": hh = V[tg[a + 1]] or 0
            R = []; P = None; i = cx = cy = 0
            while i < len(G):
                c, i = var(G, i); op, n = c & 7, c >> 3
                if op == 7:
                    if P: P.append(P[0]); R.append(P); P = None
                    continue
                for _ in range(n):
                    a, i = var(G, i); e, i = var(G, i); cx += (a >> 1) ^ -(a & 1); cy += (e >> 1) ^ -(e & 1)
                    if op == 1: P = [(cx, cy)]
                    elif P is not None: P.append((cx, cy))
            sin = None
            for P in R:   # só o contorno de fora de cada polígono
                A = sum(P[j][0] * P[j + 1][1] - P[j + 1][0] * P[j][1] for j in range(len(P) - 1))
                if not A: continue
                if sin is None: sin = A > 0
                if (A > 0) == sin: O.append({"pts": [proj(*p) for p in P], "lv": _jr(hh / 3.1) if hh > 7.5 else 0})
    return O

def _chao_arvores(d, x, y, casas):
    """v1.59: cor do chão (64 x 64, RGB565) e copas das árvores (x, y, raio e tom) lidas na fotografia aérea de um quadrado.
    Copa = mancha mais escura do que o que a rodeia e com mais verde do que vermelho e azul. Uma sombra solta também denuncia uma árvore, que está a sul dela
    (as fotografias são tiradas perto do meio-dia)."""
    M = TEL_N // 2; mpp = 40075016.7 / 65536 / M * math.cos(math.atan(math.sinh(math.pi * (1 - 2 * (y + .5) / 65536)))); lin = TEL_N * 3
    Rr, Gg, Bb, L = [], [], [], []
    for j in range(M):   # média de dois pontos em diagonal de cada 2 x 2
        a = j * 2 * lin; b = a + lin + 3; u, v = d[a:a + lin], d[b:a + 2 * lin] + d[a + 2 * lin - 3:a + 2 * lin]
        r = [p + q for p, q in zip(u[0::6], v[0::6])]; g = [p + q for p, q in zip(u[1::6], v[1::6])]; w = [p + q for p, q in zip(u[2::6], v[2::6])]
        Rr.append(r); Gg.append(g); Bb.append(w); L.append([p + q + s for p, q, s in zip(r, g, w)])   # soma das três cores em dois pontos: 0 a 1530
    # casas (com 2 m de folga): nem chão nem árvore
    casa = [bytearray(M) for _ in range(M)]; fg = 2 / mpp
    for P in casas:
        X = [(_tx(p[1]) - x) * M for p in P]; Y = [(_ty(p[0]) - y) * M for p in P]; x0, x1 = max(0, int(min(X) - fg)), min(M, int(max(X) + fg) + 1); y0, y1 = max(0, int(min(Y) - fg * 2.5)), min(M, int(max(Y) + fg) + 1)   # a norte há a sombra da casa
        if x1 > x0 and (x1 - x0) * (y1 - y0) < 9000:
            for j in range(y0, y1): casa[j][x0:x1] = b"\1" * (x1 - x0)
    # luz à volta: mediana de blocos de 16 x 16 e média com os vizinhos (uns 60 m)
    K = M // 16; med = [[0] * K for _ in range(K)]; liso = [[0] * K for _ in range(K)]   # liso: campo regado ou lavrado por igual, sem copas
    for j in range(K):
        for i in range(K):
            q = sorted(v for n in range(j * 16, j * 16 + 16, 3) for v in L[n][i * 16:i * 16 + 16:3]); med[j][i] = q[len(q) * 6 // 10]; liso[j][i] = q[len(q) * 9 // 10] - q[len(q) // 10] < .28 * med[j][i]
    todos = sorted(v for q in med for v in q); geral = todos[len(todos) // 2]; loc = []
    for j in range(K):
        l = []
        for i in range(K):
            q = [med[b][a] for b in range(max(0, j - 1), min(K, j + 2)) for a in range(max(0, i - 1), min(K, i + 2))]; l.append(med[j][i] if liso[j][i] else max(sum(q) / len(q), geral * .8))
        loc.append(l)
    viz = [[[med[b][a] * .8 for b in range(max(0, j - 1), min(K, j + 2)) for a in range(max(0, i - 1), min(K, i + 2)) if liso[b][a]] for i in range(K)] for j in range(K)]   # na extrema de um campo liso, a cor dele não é copa
    pis = [[min(q) if q else 1e9 for q in l] for l in viz]
    m = [bytearray(M) for _ in range(M)]
    for j in range(M):
        r, g, w, l, c, o, t, z = Rr[j], Gg[j], Bb[j], L[j], casa[j], m[j], loc[j // 16], pis[j // 16]
        for i in range(M):
            v = l[i]; k = t[i >> 4]
            if v < k * .80 and v < z[i >> 4] and v > 90 and not c[i] and 2 * g[i] - r[i] - w[i] > v * (.05 if v < k * .7 else .08) and w[i] <= g[i]: o[i] = 1
            elif v < k * .6 and v < z[i >> 4] and not c[i]: o[i] = 1   # sombra da copa: diz que há ali uma árvore, do lado de onde vem o sol
    # limpar pontos soltos (maioria de 3 x 3) e distância à orla da copa
    D = [[0] * M for _ in range(M)]
    for j in range(1, M - 1):
        a, b, c, o = m[j - 1], m[j], m[j + 1], D[j]
        for i in range(1, M - 1):
            if b[i - 1] + b[i] + b[i + 1] + a[i - 1] + a[i] + a[i + 1] + c[i - 1] + c[i] + c[i + 1] >= 4 and b[i]: o[i] = 99
    for j in range(1, M - 1):
        a, o = D[j - 1], D[j]
        for i in range(1, M - 1):
            if o[i]: o[i] = min(o[i], a[i] + 3, o[i - 1] + 3, a[i - 1] + 4, a[i + 1] + 4)
    for j in range(M - 2, 0, -1):
        c, o = D[j + 1], D[j]
        for i in range(M - 2, 0, -1):
            if o[i]: o[i] = min(o[i], c[i] + 3, o[i + 1] + 3, c[i + 1] + 4, c[i - 1] + 4)
    C = []
    for j in range(1, M - 1):
        a, o, c = D[j - 1], D[j], D[j + 1]
        for i in range(1, M - 1):
            v = o[i]
            if v >= 3 and v >= a[i] and v >= c[i] and v >= o[i - 1] and v >= o[i + 1] and v >= a[i - 1] and v >= a[i + 1] and v >= c[i - 1] and v >= c[i + 1]: C.append((v, j, i))
    C.sort(reverse=True); cx = 5.2 / mpp; G = {}; A = bytearray(); n = 0; q0 = cx * 1.5; junto = 3.4 / mpp
    for v, j, i in C:
        rr = min(cx, v / 3.0); k = (int(i / q0), int(j / q0)); lim = False
        for a in (-1, 0, 1):
            for b in (-1, 0, 1):
                for p, q, s in G.get((k[0] + a, k[1] + b), ()):
                    if (p - i) ** 2 + (q - j) ** 2 < max(junto, max(s, rr) * 1.15 + min(s, rr) * .35) ** 2: lim = True; break
                if lim: break
            if lim: break
        if lim: continue
        G.setdefault(k, []).append((i, j, rr))
        def verde(b): return 2 * Gg[b][i] - Rr[b][i] - Bb[b][i] > L[b][i] * .06 and L[b][i] > 90
        if not verde(j): j = next((b for b in range(j + 1, min(M, j + 6)) if verde(b)), min(M - 1, j + _jr(rr * .9)))
        s = L[j][i] or 1; ex = (2 * Gg[j][i] - Rr[j][i] - Bb[j][i]) / s; tom = 0 if ex < .11 else 1 if s > geral * .5 else 2   # 0 acinzentada, 1 verde viva, 2 verde escura
        A += bytes((min(255, int((i + .5) * 256 / M)), min(255, int((j + .5) * 256 / M)), min(31, _jr(rr * mpp * 3)) | tom << 5)); n += 1
        if n >= 900: break
    # cor do chão sem copas, sombras nem casas; onde não sobra nada fica a cor média do quadrado, mais escura
    T = bytearray(); N = 64; q = M // N; W = []; S0 = [0, 0, 0, 0]
    for b in range(N):
        for a in range(N):
            s0 = s1 = s2 = c = 0
            for j in range(b * q, b * q + q):
                D1, h, l, r, g, w = D[j], casa[j], L[j], Rr[j], Gg[j], Bb[j]
                for i in range(a * q, a * q + q):
                    if not D1[i] and not h[i] and l[i] > loc[j >> 4][i >> 4] * .74: s0 += r[i]; s1 += g[i]; s2 += w[i]; c += 1
            W.append((s0, s1, s2, c)); S0[0] += s0; S0[1] += s1; S0[2] += s2; S0[3] += c
    md = [v / S0[3] / 2 for v in S0[:3]] if S0[3] else [120, 112, 90]
    for n, (s0, s1, s2, c) in enumerate(W):
        if c < 4:   # os quadradinhos à volta
            v = [W[k] for k in (n - 1, n + 1, n - N, n + N, n - N - 1, n - N + 1, n + N - 1, n + N + 1) if 0 <= k < N * N and abs(k % N - n % N) < 2]; s0, s1, s2, c = (sum(p[k] for p in v) for k in range(4))
        r, g, w = (s0 / c / 2, s1 / c / 2, s2 / c / 2) if c else [v * .8 for v in md]
        v = (min(31, int(r) >> 3) << 11) | (min(63, int(g) >> 2) << 5) | min(31, int(w) >> 3); T += bytes((v >> 8, v & 255))
    return base64.b64encode(bytes(T)).decode(), base64.b64encode(bytes(A)).decode()

def _quintais(d, x, y, casas):
    """v1.61: piscinas (0), pátios (1) e hortas ou relvados (2) junto às casas, lidos na fotografia aérea. 8 números por cada um: x e y (1/65536 do quadrado), comprimento e largura
    (0,25 m), ângulo (graus) e tipo. Só conta uma mancha de uma cor só, com forma de retângulo, com tamanho de quintal e perto de uma casa"""
    if not casas: return ""
    M = TEL_N // 2; mpp = 40075016.7 / 65536 / M * math.cos(math.atan(math.sinh(math.pi * (1 - 2 * (y + .5) / 65536)))); lin = TEL_N * 3; R = []; G = []; W = []
    for j in range(M):
        a = j * 2 * lin; b = a + lin + 3; u, v = d[a:a + lin], d[b:a + 2 * lin] + d[a + 2 * lin - 3:a + 2 * lin]
        R.append([p + q for p, q in zip(u[0::6], v[0::6])]); G.append([p + q for p, q in zip(u[1::6], v[1::6])]); W.append([p + q for p, q in zip(u[2::6], v[2::6])])
    casa = [bytearray(M) for _ in range(M)]; junto = [bytearray(M) for _ in range(M)]   # dentro da casa; a menos de 26 m de uma
    for P in casas:
        X = [(_tx(p[1]) - x) * M for p in P]; Y = [(_ty(p[0]) - y) * M for p in P]; x0, x1, y0, y1 = min(X), max(X), min(Y), max(Y)
        if (x1 - x0) * (y1 - y0) * mpp * mpp > 900: continue   # pavilhões e prédios grandes não têm quintal
        f = 26 / mpp; a, b = max(0, int(x0 - f)), min(M, int(x1 + f) + 1)
        if b > a:
            for j in range(max(0, int(y0 - f)), min(M, int(y1 + f) + 1)): junto[j][a:b] = b"\1" * (b - a)
        for j in range(max(0, int(y0)), min(M, int(y1) + 1)):   # contorno verdadeiro, com meio ponto de folga
            C = []
            for k in range(len(X) - 1):
                if (Y[k] > j + .5) != (Y[k + 1] > j + .5): C.append((X[k + 1] - X[k]) * (j + .5 - Y[k]) / (Y[k + 1] - Y[k]) + X[k])
            C.sort()
            for k in range(0, len(C) - 1, 2):
                a, b = max(0, int(C[k] - .5)), min(M, int(C[k + 1] + 1.5))
                if b > a: casa[j][a:b] = b"\1" * (b - a)
    T = [bytearray(M) for _ in range(M)]
    for j in range(M):
        r, g, w, c, n, t = R[j], G[j], W[j], casa[j], junto[j], T[j]
        for i in range(M):
            if not n[i] or c[i]: continue
            a, b, e = r[i], g[i], w[i]; l = a + b + e
            if e > a * 1.28 and b > a * 1.14 and l > 480 and e < a * 4 + 60: t[i] = 1
            elif l > 690 and max(a, b, e) - min(a, b, e) < l * .034: t[i] = 2
            elif 2 * b - a - e > l * .14 and l > 390 and b > a * 1.12: t[i] = 3
    T0 = [bytes(t) for t in T]; O = bytearray(); nt = [0, 0, 0]; LM = ((7, 150, .5), (34, 260, .62), (28, 300, .66))
    for j0 in range(M):
        for i0 in range(M):
            k = T[j0][i0]
            if not k: continue
            Q = [(i0, j0)]; T[j0][i0] = 0; n = 0
            while n < len(Q):
                i, j = Q[n]; n += 1
                for a, b in ((i + 1, j), (i - 1, j), (i, j + 1), (i, j - 1)):
                    if 0 <= a < M and 0 <= b < M and T[b][a] == k: T[b][a] = 0; Q.append((a, b))
            A = n * mpp * mpp; a0, a1, mn = LM[k - 1]
            if A < a0 or A > a1 or nt[k - 1] >= 80: continue
            mx, my = sum(q[0] for q in Q) / n, sum(q[1] for q in Q) / n; xx = sum((q[0] - mx) ** 2 for q in Q) / n + .083; yy = sum((q[1] - my) ** 2 for q in Q) / n + .083; xy = sum((q[0] - mx) * (q[1] - my) for q in Q) / n
            best = None
            for g in range(0, 90, 6):   # o retângulo mais justo à mancha
                c, s1 = math.cos(math.radians(g)), math.sin(math.radians(g)); U = sorted((q[0] - mx) * c + (q[1] - my) * s1 for q in Q); V = sorted((q[1] - my) * c - (q[0] - mx) * s1 for q in Q); e = n // 40; u0, u1, v0, v1 = U[e], U[-1 - e], V[e], V[-1 - e]; L, H = u1 - u0 + 1, v1 - v0 + 1
                if not best or L * H < best[0]: best = (L * H, L, H, g, (u0 + u1) / 2, (v0 + v1) / 2)
            ar, L, H, g, um, vm = best
            if n / ar < mn or min(L, H) * mpp < (2 if k == 1 else 3) or max(L, H) > min(L, H) * (4 if k == 1 else 3.5): continue
            c, s1 = math.cos(math.radians(g)), math.sin(math.radians(g)); cx, cy = mx + um * c - vm * s1 + .5, my + um * s1 + vm * c + .5
            if k > 1:   # à volta tem de ser outra coisa: um bocado de um campo ou de uma estrada não é um quintal
                v = w = 0
                for a in range(-4, 5):
                    for u, e in ((a / 4 * (L / 2 + 2.5), H / 2 + 2.5), (a / 4 * (L / 2 + 2.5), -H / 2 - 2.5), (L / 2 + 2.5, a / 4 * H / 2), (-L / 2 - 2.5, a / 4 * H / 2)):
                        i, j = int(cx + u * c - e * s1), int(cy + u * s1 + e * c)
                        if 0 <= i < M and 0 <= j < M: w += 1; v += T0[j][i] == k
                if v > w * .3: continue
            if H > L: L, H, g = H, L, g + 90
            X, Y = max(0, min(65535, int(cx / M * 65536))), max(0, min(65535, int(cy / M * 65536))); nt[k - 1] += 1
            O += bytes((X >> 8, X & 255, Y >> 8, Y & 255, min(255, _jr(L * mpp * 4)), min(255, _jr(H * mpp * 4)), g % 180, k - 1))
    return base64.b64encode(bytes(O)).decode()

class Telhados:
    """as contas da fotografia aérea, iguais às do Cockpit"""
    KY = 110540
    def __init__(self): self.C = collections.OrderedDict(); self.sol = None; self.lim = 0; self.via = 0; self.falhas = 0; self.zonas = collections.OrderedDict()
    def foto(self, x, y, rede=True):
        k = (x, y)
        if k in self.C: self.C.move_to_end(k); return self.C[k]
        if not rede: return None
        import shutil, subprocess
        W = 20037508.342789244; q = 2 * W / 65536; bb = ",".join("%.2f" % v for v in (x * q - W, W - (y + 1) * q, (x + 1) * q - W, W - y * q)); ff = shutil.which("ffmpeg"); err = None
        for n in range(len(TEL_S)):
            b, l = TEL_S[(self.via + n) % len(TEL_S)]
            try:
                u = b + "service=WMS&version=1.3.0&request=GetMap&layers=%s&styles=&crs=EPSG:3857&bbox=%s&width=%d&height=%d&format=image/%s" % (l, bb, TEL_N, TEL_N, "jpeg" if ff else "png")
                with urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "cockpit-box/" + VERSION}), timeout=25, context=CTX) as r:
                    if "image" not in (r.headers.get("Content-Type") or ""): raise ValueError("resposta")
                    im = r.read(6000000)
                d = subprocess.run([ff, "-v", "error", "-threads", "1", "-i", "pipe:0", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"], input=im, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=40).stdout if ff else _png(im)
                if not d or len(d) != TEL_N * TEL_N * 3: raise ValueError("imagem")
                self.via = (self.via + n) % len(TEL_S); s = d[::3 * 404]; g = d[1::3 * 404]; v = d[2::3 * 404]
                if sum(1 for a, c, e in zip(s, g, v) if a > 250 and c > 250 and e > 250 or a + c + e < 6) > len(s) * .97: d = b""
                self.C[k] = d
                while len(self.C) > 10: self.C.popitem(last=False)
                return d
            except Exception as e: err = e
        raise IOError(type(err).__name__)
    def cor(self, la, lo):
        fx, fy = _tx(lo), _ty(la); d = self.C.get((int(fx), int(fy)))
        if not d: return None
        i = (int(fy % 1 * TEL_N) * TEL_N + int(fx % 1 * TEL_N)) * 3; return d[i], d[i + 1], d[i + 2]
    def planta(self, b):
        ca, co = b["c"]; kx = 111320 * math.cos(math.radians(ca)); P = [((p[1] - co) * kx, (p[0] - ca) * self.KY) for p in b["pts"][:-1]]; n = len(P)
        A = sum(P[i][0] * P[(i + 1) % n][1] - P[(i + 1) % n][0] * P[i][1] for i in range(n)); s = 1 if A > 0 else -1; W = []
        for i in range(n):
            a, c = P[i], P[(i + 1) % n]; dx, dy = c[0] - a[0], c[1] - a[1]; l = math.hypot(dx, dy) or 1; W.append((a[0], a[1], dx, dy, l, s * dy / l, -s * dx / l))
        b["kx"], b["P"], b["A"], b["W"] = kx, P, abs(A / 2), W
    def ve(self, b):
        """tipo e cor do telhado: t = telha, p = cobertura plana, c = cinzento com duas águas, ? = não se percebe"""
        ca, co = b["c"]; kx, P = b["kx"], b["P"]; n = len(P); X = [p[0] for p in P]; Y = [p[1] for p in P]; x0, x1, y0, y1 = min(X), max(X), min(Y), max(Y); bl = 0; ux, uy = 1, 0
        for w in b["W"]:
            if w[4] > bl: bl = w[4]; ux, uy = w[2] / bl, w[3] / bl
        sp = max(.7, math.sqrt(b["A"] / 500)); tot = val = te = 0; sl = sat = s2 = 0.0; RG = [0, 0, 0]; RT = [0, 0, 0]; H = [0.0] * 4; HN = [0] * 4; y = y0
        ax = _tx(co); esc = 65536 / 360 / kx; N = TEL_N
        while y <= y1:
            yy = y / .84; K = []
            for i in range(n):
                a, c = P[i], P[i - 1]
                if (a[1] > yy) != (c[1] > yy): K.append(((c[0] - a[0]) * (yy - a[1]) / (c[1] - a[1]) + a[0]) * .84)
            if K:
                K.sort(); fy = _ty(ca + y / self.KY); ty = int(fy); ln = int((fy - ty) * N) * N
                for j in range(0, len(K) - 1, 2):
                    m = max(0, math.ceil((K[j] - x0) / sp - 1e-9)); x = x0 + m * sp
                    while x < K[j + 1] and x <= x1:
                        tot += 1; fx = ax + x * esc; tx = int(fx); d = self.C.get((tx, ty))
                        if d:
                            i = (ln + int((fx - tx) * N)) * 3; r, g, v = d[i], d[i + 1], d[i + 2]; l = (r + g + v) / 3
                            if not (l < 30 or g > r * 1.05 and g > v * 1.05):
                                val += 1; sl += l; s2 += l * l; RG[0] += r; RG[1] += g; RG[2] += v; mx, mn = max(r, g, v), min(r, g, v); sat += (mx - mn) / mx
                                if r > g * 1.14 and (r - v) / r > .18 and g >= v * .9: te += 1; RT[0] += r; RT[1] += g; RT[2] += v
                                a = 0 if x * ux + y * uy > 0 else 1; c = 2 if -x * uy + y * ux > 0 else 3; H[a] += l; HN[a] += 1; H[c] += l; HN[c] += 1
                        x += sp
            y += sp
        if val < 10 or val < tot * .4: return "?", None, 0
        f = te / val; c = [q / val for q in RG]; sd = math.sqrt(max(0, s2 / val - (sl / val) ** 2)); me = 1 if val > 60 and f < .1 and sd < 21 else 0
        if f >= .45: return "t", [q / te for q in RT], 0
        if f > .22: return "?", None, 0
        m = [H[i] / HN[i] if HN[i] else 0 for i in range(4)]; dif = max(abs(m[0] - m[1]) / max(m[0], m[1], 1), abs(m[2] - m[3]) / max(m[2], m[3], 1))
        return ("c" if dif > .17 and sat / val < .2 and sl / val < 150 else "p"), c, me
    def lado(self, am, az, d, cs, mi):
        s = n = 0; ux, uy = math.sin(az), math.cos(az)
        for b in am:
            for w in b["W"]:
                if w[5] * ux + w[6] * uy < cs or w[4] < mi: continue
                p = self.cor(b["c"][0] + (w[1] + w[3] / 2 + uy * d) / self.KY, b["c"][1] + (w[0] + w[2] / 2 + ux * d) / b["kx"])
                if p: s += sum(p) / 3; n += 1
        return s / n if n > 6 else None
    def raios(self, b, az, mx):
        ux, uy = math.sin(az), math.cos(az); O = []; nT = 0; ca, co = b["c"]; kx = b["kx"]; C = self.C; N = TEL_N; ax = _tx(co); ex = 65536 / 360 / kx
        ay = _ty(ca); ey = -65536 / 360 / self.KY / math.cos(math.radians(ca))   # a poucos metros da casa a escala é constante
        def le(d):
            fx = ax + (x0 + ux * d) * ex; fy = ay + (y0 + uy * d) * ey; tx, ty = int(fx), int(fy); f = C.get((tx, ty))
            if not f: return None
            i = (int((fy - ty) * N) * N + int((fx - tx) * N)) * 3; return f[i] + f[i + 1] + f[i + 2] < lim[(tx, ty)]
        lim = self.lims
        for w in b["W"]:
            if w[5] * ux + w[6] * uy < .45 or w[4] < 2: continue
            n = min(12, max(1, _jr(w[4] / 1.6)))
            for i in range(n):
                t = (i + .5) / n; x0, y0 = w[0] + w[2] * t, w[1] + w[3] * t; nT += 1
                if not mx:
                    a, c = le(1.4), le(2.4)
                    if a is not None and c is not None: O.append((.5 if a else 0) + (.5 if c else 0))
                    continue
                if not le(1.3): continue
                d = 1.3; f = 0; s = 1.9
                while s < mx:
                    if le(s): d = s; f = 0
                    else:
                        f += 1
                        if f > 1: break
                    s += .6
                O.append(d + .3)
        return O, nT
    def limites(self):
        self.lims = {}
        for k, d in self.C.items():
            if not d: continue
            if self.lim: self.lims[k] = self.lim * 3; continue
            L = sorted((d[i] + d[i + 1] + d[i + 2]) / 3 for i in range(0, len(d) - 2, 3 * 331)); self.lims[k] = min(80, (L[len(L) // 2] or 120) * .58) * 3
    def alturas(self, F):
        """altura pelo comprimento da sombra, acertada pelas casas de que se sabe o número de pisos"""
        V = [b for b in F if len(b["pts"]) > 4 and 45 < b["A"] < 3000]
        if len(V) < 12 and not self.sol: return
        if len(V) >= 12:
            am = V[::math.ceil(len(V) / 90)] if len(V) > 90 else V; LD = []; self.lim = 0; gm = 0
            for g in range(-180, 180, 15):
                a, c = self.lado(am, math.radians(g), 1.1, .75, 4), self.lado(am, math.radians(g), 2, .75, 4)
                if a is not None and c is not None: LD.append((g, (a + c) / 2))
            if len(LD) > 12:
                mi = min([q for q in LD if abs(q[0]) <= 90] or [(0, 1e9)], key=lambda q: q[1]); ma = [q[1] for q in LD if abs((q[0] - mi[0] + 540) % 360 - 180) > 110]; M = sum(ma) / len(ma) if ma else 0; gm = mi[0]
                if M and mi[1] / M < .82: self.lim = (mi[1] * .55 + M * .45) * .94
            self.limites(); S = []
            for g in range(-90, 91, 10):
                O = [v for b in am for v in self.raios(b, math.radians(g), 0)[0]]; S.append((g, sum(O) / len(O) if O else 0))
            top = max(S, key=lambda q: q[1]); med = sum(q[1] for q in S) / len(S)
            if top[1] < .4 or top[1] < med * 1.12 or self.lim and abs(top[0] - gm) > 35: self.lim = 0; return
            az = math.radians(top[0]); D = []
            for b in V:
                O, nT = self.raios(b, az, 45)
                if len(O) < 3 or len(O) < nT * .4: continue
                O.sort(); b["ls"] = O[int(len(O) * .7)]; D.append(b)
            cn = sorted((b["lv"] * 3.1 + .5) / b["ls"] for b in D if b["lv"] > 0); cs = sorted(6 / b["ls"] for b in D if not b["lv"] > 0 and 60 < b["A"] < 220)
            k = cn[len(cn) // 2] if len(cn) >= 4 else cs[len(cs) // 2] if len(cs) >= 8 else self.sol[1] if self.sol else 0
            if not k: return
            k = max(.6, min(3.4, k)); self.sol = (az, k)
            for b in D: b["hs"] = max(2.5, min(60, b["ls"] * k))
            return
        self.limites()
        for b in V:
            O, nT = self.raios(b, self.sol[0], 45)
            if len(O) < 3 or len(O) < nT * .4: continue
            O.sort(); b["hs"] = max(2.5, min(60, O[int(len(O) * .7)] * self.sol[1]))
    def casas(self, x, y):
        """edifícios com o centro dentro do quadrado: os do OpenStreetMap guardados na box e os que só o mapa vetorial tem"""
        lat = lambda v: math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * v / 65536)))); lon = lambda v: v / 65536 * 360 - 180; O = {}; perto = {}; nz = 0; Z = set()
        a = lat(y + 1)
        while a < lat(y) + OSM3D_GRID / 2:
            o = lon(x)
            while o < lon(x + 1) + OSM3D_GRID / 2: Z.add(_osm_cell(a, o)); o += OSM3D_GRID / 2
            a += OSM3D_GRID / 2
        def mete(b, mapa):
            p = b.get("pts") or []; m = len(p) - 1
            if m < 3: return
            sa = so = 0.0
            for i in range(m): sa += p[i][0]; so += p[i][1]
            ca, co = sa / m, so / m
            if int(_tx(co)) != x or int(_ty(ca)) != y: return
            k = _b36(_jr(ca * 2e4)) + _b36(_jr(-co * 2e4)); g = (int(ca * 2e4), int(co * 2e4))
            if k in O: return
            if mapa:
                for i in (-1, 0, 1):
                    for j in (-1, 0, 1):
                        for q in perto.get((g[0] + i, g[1] + j), ()):
                            if _metros(q, (ca, co)) < 2.5: return
            perto.setdefault(g, []).append((ca, co)); O[k] = {"pts": p, "c": (ca, co), "lv": float(b.get("lv") or 0)}
        for z in Z:
            v = _osm_le(z, 400)
            if v:
                nz += 1
                for b in v["d"].get("bld") or []: mete(b, False)
        X = {(x // 4, y // 4)}   # o mosaico vetorial de zoom 14 cobre 4 x 4 quadrados
        for a, b in X:
            m = _bloco("v/14/%d/%d" % (a, b), 60)
            if m:
                if (a, b) not in self.zonas:
                    self.zonas[(a, b)] = _mvt_casas(m, 14, a, b)
                    while len(self.zonas) > 3: self.zonas.popitem(last=False)
                for q in self.zonas[(a, b)]: mete(q, True)
        return O, nz >= len(Z) * .6
    def quadrado(self, k):
        x, y = [int(v) for v in TEL_T.match(k).groups()]; O, z = self.casas(x, y); R = {}; g = a = ""
        if O:
            for i in (0, 1, -1):   # os vizinhos servem para as casas da borda e para as sombras
                for j in (0, 1, -1):
                    if i or j:
                        if not (i and j) and (x + i, y + j) not in self.C and len(O) > 30:
                            try: self.foto(x + i, y + j)
                            except IOError: pass
                    else: self.foto(x, y)
            if self.foto(x, y):
                L = list(O.values())
                for b in L: self.planta(b); b["v"] = self.ve(b)
                self.alturas(L)
                for q, b in O.items():
                    v, c, me = b["v"]; s = v if v == "?" else v + "".join("%x" % max(0, min(15, _jr(n / 17))) for n in c) + str(me)
                    R[q] = s + ("h" + _b36(_jr(b["hs"] * 2)) if b.get("hs") else "")
        f = self.foto(x, y)   # também onde não há casas: é aí que o campo se vê mais
        j = ""
        if f: P = [b["pts"] for b in O.values()]; g, a = _chao_arvores(f, x, y, P); j = _quintais(f, x, y, P)
        _guarda(os.path.join(_tel_pasta(), "%d-%d.json" % (x, y)), json.dumps({"t": time.time(), "z": 1 if z else 0, "r": R, "g": g, "a": a, "j": j}, separators=(",", ":")).encode()); return len(R)

def telhados_processo():
    """processo à parte: lê quadrados do stdin e faz as contas, com a prioridade mais baixa"""
    try: os.nice(17)
    except Exception: pass
    A, B, lk = collections.deque(), collections.deque(), threading.Condition(); fim = [False]
    def le():
        for l in sys.stdin:
            l = l.strip()
            with lk:
                if l.startswith("!"):
                    if l[1:] not in A: A.append(l[1:])
                elif l and l not in B: B.append(l)
                lk.notify()
        with lk: fim[0] = True; lk.notify()
    threading.Thread(target=le, daemon=True).start(); T = Telhados(); mal = 0
    while True:
        with lk:
            t0 = time.time()
            while not A and not B:
                if fim[0] or time.time() - t0 > 900: return
                lk.wait(30)
            if fim[0]: return   # o serviço principal parou
            k = A.popleft() if A else B.popleft()
        v = _tel_le(k)
        if v and "a" in v and (v.get("z") or time.time() - v["t"] < 3600): continue
        try: T.quadrado(k); mal = 0; time.sleep(.2)
        except Exception:
            mal += 1
            if mal >= 4: time.sleep(300); mal = 0
            else: time.sleep(3)

# condicionamentos de trânsito de Lisboa: a lista (milhares de linhas) é lida aqui e o carro só recebe os que estão ativos
LXC = {"t": 0, "L": [], "u": None, "lk": threading.Lock(), "n": 0}
def _lx_data(s):
    m = re.search(r"(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d))?", str(s or ""))
    if not m:
        m = re.match(r"\s*(\d{10}|\d{13})\s*$", str(s or "")); return (int(m.group(1)) / (1000 if len(m.group(1)) == 13 else 1)) if m else None
    try: return time.mktime((int(m.group(1)), int(m.group(2)), int(m.group(3)), int(m.group(4) or 23), int(m.group(5) or 59), 0, 0, 0, -1))
    except Exception: return None

def _lx_le(t, agora):
    import ast, csv, io
    try: csv.field_size_limit(4000000)
    except Exception: pass
    R = csv.DictReader(io.StringIO(t), delimiter=";" if t[:400].count(";") > t[:400].count(",") else ","); O = []; n = 0
    for r in R:
        n += 1; r = {str(k or "").strip().lower(): v for k, v in r.items()}; f = _lx_data(r.get("periodos_condicionamentos['date_max']"))
        if f is None or f < agora: continue   # sem data de fim conhecida não se mostra: podia ser de há anos
        P = [d for d in (_lx_data(m) for m in re.findall(r"date_min['\"]*\s*:\s*['\"]?([^'\",}]+)", str(r.get("periodos_condicionamentos") or ""))) if d]
        if P and min(P) > agora + 43200: continue
        g = r.get("position") or ""
        try: g = json.loads(g)
        except Exception:
            try: g = ast.literal_eval(g)
            except Exception: continue
        if isinstance(g, dict) and g.get("type") == "Feature": g = g.get("geometry")
        c = g.get("coordinates") if isinstance(g, dict) else g
        try:
            while isinstance(c[0], (list, tuple)) and isinstance(c[0][0], (list, tuple)): c = c[0]
            if not isinstance(c[0], (list, tuple)): c = [c]
            a, b = c[0], c[-1]; a, b = [float(a[0]), float(a[1])], [float(b[0]), float(b[1])]
        except Exception: continue
        if not (38.68 <= a[1] <= 38.81 and -9.24 <= a[0] <= -9.08): continue
        O.append({"id": str(r.get("entity_id") or n), "a": [a[1], a[0]], "b": [b[1], b[0]], "r": str(r.get("restricao_circulacao") or "")[:80], "i": str(r.get("impacto") or "")[:40], "m": str(r.get("morada") or "")[:80], "o": str(r.get("motivo") or "")[:120]})
        if len(O) >= 400: break
    return O, n

def lisboa(h, q):
    n = int(h.headers.get("Content-Length") or 0)
    if 0 < n < 100000: h.rfile.read(n)
    with LXC["lk"]:
        if time.time() - LXC["t"] > 1200:
            LXC["t"] = time.time() - 900   # se falhar, volta a tentar ao fim de 5 minutos
            try:
                def vai(u, n):
                    with urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "cockpit-box/" + VERSION}), timeout=25, context=CTX) as r: return r.read(n).decode("utf-8-sig", "replace")
                j = json.loads(vai("https://dados.cm-lisboa.pt/api/3/action/package_show?id=condicionamentos-de-transito", 2000000)); R = (j.get("result") or {}).get("resources") or []
                u = next((r["url"] for r in R if "csv" in (str(r.get("format")) + str(r.get("url"))).lower()), None)
                if u and re.match(r"https?://[\w.-]*cm-lisboa\.pt/", u): LXC["L"], LXC["n"] = _lx_le(vai(u, 20000000), time.time()); LXC["t"] = time.time()
            except Exception as e: ylog("lisboa: %s" % type(e).__name__)
        return _json_out(h, 200, {"ok": True, "l": LXC["L"], "linhas": LXC["n"]})

# ===== v1.48: carregadores de Portugal com lugares livres, em tempo quase real =====
# Fonte: rede MOBI.E, pelo Ponto de Acesso Nacional (IMT), dados abertos em DATEX II. A lista dos postos tem ~185 MB (lê-se de 20 em 20 dias) e o
# estado ~38 MB (só enquanto o carro pergunta, no máximo de 5 em 5 minutos). Lê-se aos bocados, num processo à parte com a prioridade mais baixa.
EV_U = ["https://pgm.mobie.pt/integration/nap/", "https://ev-nap.mobie.pt/integration/nap/"]; EV = {"p": None, "t": 0, "m": 0, "d": None, "lk": threading.Lock()}
EV_T = {"iec62196T2COMBO": "CCS", "chademo": "CHAdeMO", "iec62196T2": "Tipo 2", "teslaConnectorEurope": "Tesla", "domesticF": "Schuko", "iec62196T1COMBO": "CCS1"}
def _ev_dir():
    d = mapa_dir() or "/tmp"; return d
def _ev_locais(nome, fim):
    """vai buscar um dos ficheiros e devolve cada local (<...fim>) à medida que chega, sem guardar o ficheiro"""
    F = re.compile(rb"</(?:[\w.\-]+:)?" + fim + rb"\s*>"); I = re.compile(rb"<(?:[\w.\-]+:)?" + fim + rb"[\s>]"); err = None
    for u in EV_U:
        n = 0
        try:
            with urllib.request.urlopen(urllib.request.Request(u + nome, headers={"User-Agent": "cockpit-box/" + VERSION, "Accept": "application/xml"}), timeout=120, context=CTX) as r:
                b = b""; p = 0
                while True:
                    c = r.read(262144)
                    if not c: break
                    b += c
                    while True:
                        m = F.search(b, p)
                        if not m: p = max(0, len(b) - 80); break
                        i = I.search(b, 0, m.start())
                        if i: n += 1; yield b[i.start():m.end()]
                        b = b[m.end():]; p = 0
                    if len(b) > 30000000: raise ValueError("formato")
            if n: return
        except GeneratorExit: raise
        except Exception as e:
            err = e
            if n: raise   # cortado a meio: não se mistura com o outro endereço
    raise IOError("mobie: %s" % type(err).__name__)

def _ev_x(b, tag, i=0):
    m = re.compile(rb"<(?:[\w.\-]+:)?" + tag + rb"(?:\s[^>]*)?>\s*([^<]*?)\s*<").search(b, i); return _html.unescape(m.group(1).decode("utf-8", "replace")) if m else ""
def _ev_nome(b, tag):
    m = re.compile(rb"<((?:[\w.\-]+:)?)" + tag + rb"(?:\s[^>]*)?>(.*?)</\1" + tag + rb">", re.S).search(b)
    if not m: return ""
    V = re.findall(rb"<(?:[\w.\-]+:)?value(\s[^>]*)?>([^<]+)<", m.group(2)); V = sorted(V, key=lambda v: b'"pt' not in v[0]); return " ".join(_html.unescape(V[0][1].decode("utf-8", "replace")).split()) if V else ""

_EV_D = {"monday": 0, "tuesday": 1, "wednesday": 2, "thursday": 3, "friday": 4, "saturday": 5, "sunday": 6}
def _ev_horas(s):
    """v1.50: horário do posto: "24" ou sete textos (segunda a domingo; vazio = fechado); None se não estiver indicado"""
    m = re.search(rb"<((?:[\w.\-]+:)?)operatingHours(\s[^>]*?)?(/>|>(.*?)</\1operatingHours>)", s, re.S)
    if not m: return None
    if b"OpenAllHours" in (m.group(2) or b""): return "24"
    D = [[] for _ in range(7)]
    for v in re.findall(rb"<(?:[\w.\-]+:)?validPeriod>(.*?)</(?:[\w.\-]+:)?validPeriod>", m.group(4) or b"", re.S):
        T = [(a.decode(), b.decode()) for a, b in re.findall(rb"startTimeOfPeriod>\s*(\d\d:\d\d).*?endTimeOfPeriod>\s*(\d\d:\d\d)", v, re.S)]; T = ["%s-%s" % (a, "24:00" if b in ("00:00", "23:59") else b) for a, b in T]
        for d in [x.decode() for x in re.findall(rb"applicableDay>\s*(\w+)\s*<", v)] or list(_EV_D):
            if d in _EV_D: D[_EV_D[d]] += T
    D = [",".join(sorted(set(x))) for x in D]
    return None if not any(D) else "24" if set(D) == {"00:00-24:00"} else D

def _ev_infra():
    """lista dos postos: {id: [nome, operador, lat, lon, morada, {ponto: [kW, fichas, cabo, com cartão de comercializador]}, extras]}"""
    O = {}; RP = re.compile(rb'<((?:[\w.\-]+:)?)refillPoint\s[^>]*?\bid="([^"]+)"[^>]*>(.*?)</\1refillPoint>', re.S); OP = re.compile(rb"<((?:[\w.\-]+:)?)operator[\s>].*?</\1operator>", re.S)
    for s in _ev_locais("evChargingInfra", b"energyInfrastructureSite"):
        try:
            h = re.search(rb'\bid="([^"]+)"', s[:600]).group(1).decode(); la, lo = float(_ev_x(s, b"latitude")), float(_ev_x(s, b"longitude")); o = OP.search(s); q = {}
            for m in RP.finditer(s):
                c = m.group(3); kw = [float(v) for v in re.findall(rb"<(?:[\w.\-]+:)?maxPowerAtSocket>\s*([\d.]+)", c)] or [float(v) for v in re.findall(rb"<(?:[\w.\-]+:)?availableChargingPower>\s*([\d.]+)", c)]
                q[m.group(2).decode()] = [round(max(kw or [0]) / 1000, 1), "/".join(dict.fromkeys(EV_T.get(t.decode(), "outra") for t in re.findall(rb"<(?:[\w.\-]+:)?connectorType>\s*(\w+)", c)))]
                fm = re.findall(rb"<(?:[\w.\-]+:)?connectorFormat>\s*(\w+)", c); q[m.group(2).decode()] += [-1 if not fm else 1 if any(x.startswith(b"cable") for x in fm) else 0, 1 if _ev_x(c, b"brandsAccepted") else 0]
            if not q or not (29 < la < 43 and -32 < lo < -6): continue
            so = o.group(0) if o else b""; cab = s[:s.find(b"energyInfrastructureStation")].replace(so, b"") if so else s
            O[h] = [_ev_nome(cab, b"name")[:80], _ev_nome(so, b"name")[:60], round(la, 6), round(lo, 6), ", ".join(x for x in (_ev_nome(cab, b"addressLine"), _ev_nome(cab, b"city")) if x)[:120], q]
            ex = {"x": _ev_x(cab, b"externalIdentifier"), "h": _ev_horas(s), "t": _ev_x(so, b"telephoneNumber")[:20], "p": sorted(set(x.decode() for x in re.findall(rb"authenticationAndIdentificationMethods>\s*(\w+)\s*<", s))), "g": 1 if re.search(rb"isGreenEnergy>\s*true", s) else 0}
            O[h].append({k: v for k, v in ex.items() if v})
        except Exception: continue
    if len(O) < 100: raise IOError("lista incompleta")
    return O

def _ev_tarifas():
    """v1.50: o que significa cada preço. A MOBI.E separa o preço sem contrato (com energia) da taxa do operador (sem energia, que o cartão cobra à parte).
    {posto: {tomada: ["f"|"o", €/kWh, [[€/min, a partir de, até]], € por carregamento]}}. Guardado um dia"""
    fp = os.path.join(_ev_dir(), "ev-tarifas.json"); V = None
    try:
        with open(fp, encoding="utf-8") as f: V = json.load(f)
        if time.time() - V["t"] < 86400: return V["l"]
    except Exception: pass
    try:
        with urllib.request.urlopen(urllib.request.Request("https://data.mobie.pt/data/tariffs.json", headers={"User-Agent": "cockpit-box/" + VERSION, "Accept": "application/json"}), timeout=60, context=CTX) as r: b = r.read(40000001)
        if len(b) > 40000000: raise ValueError("tamanho")
        if b[:2] == b"\x1f\x8b": b = gzip.decompress(b)
        j = json.loads(b.decode("utf-8-sig")); S = []
        for c in j["sets"]:
            c = [x for x in c if isinstance(x, dict) and isinstance(x.get("price"), (int, float))]
            k = "f" if any(x.get("plan") == "adhoc" for x in c) else "o"; c = [x for x in c if (x.get("plan") == "adhoc") == (k == "f")]
            e = [float(x["price"]) for x in c if x.get("unit") == "kWh"]; s = [float(x["price"]) for x in c if x.get("unit") == "charge"]
            m = sorted(([float(x["price"]), float(x.get("after") or 0), float(x["until"]) if x.get("until") is not None else 0] for x in c if x.get("unit") == "min" and float(x["price"]) > 0), key=lambda x: x[1])
            S.append([k, max(e) if e else 0, m[:3], sum(s)])
        L = {str(p): {_ev_tom(t): S[i] for t, i in q.items() if isinstance(i, int) and 0 <= i < len(S)} for p, q in j["stations"].items() if isinstance(q, dict)}
        if len(L) < 100: raise ValueError("lista incompleta")
        with open(fp + ".n", "w", encoding="utf-8") as f: json.dump({"t": time.time(), "l": L}, f, separators=(",", ":"))
        os.replace(fp + ".n", fp); return L
    except Exception as e: return V["l"] if V else {}

def _ev_tom(p):
    """tomada: último número do identificador, sem zeros à esquerda"""
    u = re.split(r"[-*_/ ]", str(p))[-1]
    return str(int(u)) if u.isdigit() else u

def _ev_preco(p, x, n, ceme):
    """preço de um ponto: [tipo, €/kWh, [[€/min, a partir de, até]], € por carregamento]. n = o que o ponto publica agora. Tipo: f = final, com energia; o = só a taxa do posto; n = não se sabe"""
    if x is None and p and len({json.dumps(v) for v in p.values()}) == 1: x = next(iter(p.values()))
    if x:
        v = [x[0], x[1], x[2], x[3]]
        if n and n[0]: v[1] = n[0]
        if n and not v[2] and n[1]: v[2] = [[n[1], 0, 0]]
    elif n: v = ["n" if ceme else "f", n[0], [[n[1], 0, 0]] if n[1] else [], n[2]]
    else: return None
    return v if v[1] or v[2] or v[3] else None

def _ev_estado():
    """estado e preço de cada ponto: {local: {ponto: [estado, [€/kWh, €/min, € por carregamento] ou None]}}"""
    PR = re.compile(rb"pricingPolicy>\s*(\w+)\s*<(?:(?!pricingPolicy>\s*\w).)*?minimumDeliveryFee>\s*([\d.]+)\s*<", re.S); PK = {b"pricePerDeliveryUnit": 0, b"pricePerChargingTime": 1, b"flatRate": 2}
    O = {}; R = re.compile(rb'<(?:[\w.\-]+:)?reference\s[^>]*?\bid="([^"]+)"'); P = re.compile(rb"<((?:[\w.\-]+:)?)refillPointStatus[\s>].*?</\1refillPointStatus>", re.S)
    for s in _ev_locais("evActualStatus", b"energyInfrastructureSiteStatus"):
        L = P.findall(s) and list(P.finditer(s)); m = R.search(s)
        if not L or not m or m.start() > L[0].start(): continue
        q = O.setdefault(m.group(1).decode(), {})
        for x in L:
            r = R.search(x.group(0))
            if not r: continue
            v = [0, 0, 0]; tem = False
            for a, b in PR.findall(x.group(0)):
                if a in PK:
                    try: v[PK[a]] = max(v[PK[a]], round(float(b), 4)); tem = True
                    except ValueError: pass
            q[r.group(1).decode()] = [_ev_x(x.group(0), b"status"), v if tem else None]
    if len(O) < 100: raise IOError("estado incompleto")
    return O

def _ev_junta(I, E, TF=None):
    """[nome, operador, lat, lon, morada, [[kW, ficha, total, livres, ocupados, avariados, preço, cabo, €/kWh mais alto se variar], ...], extras] por local"""
    L = []
    for k, v in I.items():
        n, o, la, lo, m, q = v[:6]; ex = dict(v[6]) if len(v) > 6 else {}; tf = (TF or {}).get(ex.pop("x", "") or k) or (TF or {}).get(k) or {}; e = E.get(k, {}); G = {}; PG = {}
        for p, c in q.items():
            kw, f = c[0], c[1]; cabo = c[2] if len(c) > 2 else -1; s, np = e.get(p, ("", None))
            if s in ("planned", "removed"): continue
            g = G.setdefault((kw, f, cabo), [0, 0, 0, 0]); g[0] += 1; pr = _ev_preco(tf, tf.get(_ev_tom(p)), np, c[3] if len(c) > 3 else 1)
            if pr: PG.setdefault((kw, f, cabo), []).append(pr)
            if s == "available": g[1] += 1
            elif s in ("charging", "reserved"): g[2] += 1
            elif s in ("outOfOrder", "inoperative", "blocked"): g[3] += 1
        if not G: continue
        R = []
        for g, c in sorted(G.items(), key=lambda x: -x[0][0]):
            P = sorted(PG.get(g, []), key=lambda x: x[1]); mx = P[-1][1] if P else 0; R.append([g[0], g[1]] + c + [P[0] if P else None, g[2], mx if P and mx > P[0][1] + .0005 else 0])
        L.append([n, o, la, lo, m, R, ex])
    return L

def carregadores_processo():
    try: os.nice(17)
    except Exception: pass
    d = _ev_dir(); fi, fe = os.path.join(d, "ev-postos.json"), os.path.join(d, "ev-estado.json"); I = None
    def poe(fp, o):
        with open(fp + ".n", "w", encoding="utf-8") as f: json.dump(o, f, ensure_ascii=False, separators=(",", ":"))
        os.replace(fp + ".n", fp)
    try:
        with open(fi, encoding="utf-8") as f: v = json.load(f)
        I = v["l"]; velha = time.time() - v["t"] > 20 * 86400 or v.get("v") != 2   # v1.50: lista antiga sem horários nem cabos
    except Exception: velha = True
    if velha:
        try: I = _ev_infra(); poe(fi, {"t": time.time(), "v": 2, "l": I})
        except Exception:
            if not I: raise
    TF = _ev_tarifas(); t = time.time(); poe(fe, {"t": t, "tar": len(TF), "l": _ev_junta(I, _ev_estado(), TF)})

def _ev_pede():
    with EV["lk"]:
        p = EV["p"]
        if p is not None and p.poll() is None: return True
        if time.time() - EV["t"] < 290: return False
        EV["t"] = time.time()
        try:
            import subprocess
            EV["p"] = subprocess.Popen([sys.executable, os.path.abspath(__file__), "carregadores"], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, close_fds=True); return True
        except Exception as e: ylog("carregadores: %s" % type(e).__name__); return False

def carga(h, q):
    """/carga (POST {"pts":[[lat,lon],...], "r":km}): postos perto destes sítios, com os lugares livres"""
    try:
        o, P = _ler_pts(h, 60); r = max(.2, min(40.0, float(o.get("r") or 15))) * 1000; a = _ev_pede(); fp = os.path.join(_ev_dir(), "ev-estado.json")
        try:
            m = os.path.getmtime(fp)
            with EV["lk"]:
                if m != EV["m"]:
                    with open(fp, encoding="utf-8") as f: EV["d"] = json.load(f)
                    EV["m"] = m
        except OSError: pass
        d = EV["d"]
        if not d: return _json_out(h, 200, {"ok": True, "prep": 1, "l": []})
        O = []
        for x in d["l"]:
            D = min((_metros((x[2], x[3]), p) for p in P if abs(p[0] - x[2]) * 110540 < r), default=1e9)
            if D < r: O.append((D - (6000 if len(P) > 1 and x[5][0][0] >= 50 else 0), x))   # numa viagem, os rápidos primeiro
        O.sort(key=lambda v: v[0]); return _json_out(h, 200, {"ok": True, "t": int(d["t"]), "tar": d.get("tar", -1), "l": [x for _, x in O[:220]], "atualiza": 1 if a else 0})
    except Exception as e: h.close_connection = True; return _json_out(h, 500, {"ok": False, "motivo": type(e).__name__})

# onde o carro ficou estacionado (só o último sítio, só para os aparelhos com a tua chave)
CARRO_LK = threading.Lock()
def carro_sitio(h, q):
    fp = os.path.join(mapa_dir() or LUG_DIR, "carro.json")
    try:
        n = int(h.headers.get("Content-Length") or 0); o = json.loads(h.rfile.read(n).decode()) if 0 < n < 4000 else {}
        with CARRO_LK:
            if o.get("apaga"):
                try: os.remove(fp)
                except OSError: pass
            elif "lat" in o:
                S = lambda x: {"lat": _num(x["lat"], -90, 90), "lon": _num(x["lon"], -180, 180), "nome": str(x.get("nome") or "")[:120]}
                v = dict(S(o), t=int(o["t"])); v["dest"] = S(o["dest"]) if o.get("dest") else None
                if v["lat"] is None or v["lon"] is None: raise ValueError
                os.makedirs(os.path.dirname(fp), exist_ok=True)
                with open(fp + ".n", "w", encoding="utf-8") as f: json.dump(v, f)
                os.replace(fp + ".n", fp)
            try:
                with open(fp, encoding="utf-8") as f: v = json.load(f)
                if time.time() * 1000 - v["t"] > 14 * 86400000: v = None
            except Exception: v = None
        return _json_out(h, 200, {"ok": True, "c": v})
    except Exception: h.close_connection = True; return _json_out(h, 400, {"ok": False})

def radio_logo(h, q, head=False):
    c = read_conf(); chave = c.get("chave", "").strip()
    def out(code, body, ctype):
        h.send_response(code); h.send_header("Content-Type", ctype); h.send_header("Content-Length", str(len(body)))
        h.send_header("Access-Control-Allow-Origin", "*"); h.send_header("Cache-Control", "public, max-age=604800" if code == 200 else "no-store"); h.end_headers()
        if not head: h.wfile.write(body)
    if not chave or q.get("k", "") != chave: return out(403, b"chave", "text/plain")
    fav, home, name = q.get("f", ""), q.get("h", ""), q.get("n", "")[:80]
    key = hashlib.md5(("%s|%s|%s|%s" % (q.get("id", ""), fav, home, name)).encode()).hexdigest()[:16]
    hit = RLOGO_MEM.get(key)
    if hit is None:
        try:
            os.makedirs(RLOGO_DIR, exist_ok=True); fp = os.path.join(RLOGO_DIR, key)
            if os.path.exists(fp) and time.time() - os.path.getmtime(fp) < 14 * 86400:
                with open(fp, "rb") as f: d = f.read()
                hit = (d[64:], d[:64].rstrip(b" ").decode()) if len(d) > 64 else (b"", "")
        except Exception: pass
    if hit is None:
        best = None
        for u in _rl_cands(fav, home, name):
            b, _, ct = _rl_get(u)
            if not b: continue
            w, hh = _img_size(b); m = min(w, hh)
            if not m: continue
            ty = "image/svg+xml" if m == 512 and b"<svg" in b[:600].lower() else (ct.split(";")[0] if ct.startswith("image/") else "image/png")
            if b[:4] == b"\x00\x00\x01\x00": ty = "image/x-icon"
            if m >= 64: best = (b, ty); break
            if m >= 32 and (not best or m > min(_img_size(best[0]))): best = (b, ty)
        hit = best or (b"", "")
        try:
            with open(os.path.join(RLOGO_DIR, key), "wb") as f: f.write(hit[1].encode().ljust(64)[:64] + hit[0])
        except Exception: pass
    RLOGO_MEM[key] = hit
    if len(RLOGO_MEM) > 600: RLOGO_MEM.clear()
    if not hit[0]: return out(404, b"sem logotipo", "text/plain")
    return out(200, hit[0], hit[1])

# ------------------------------------------------------------------ partilhar a viagem em direto
# O carro cria a viagem (com a chave do Cockpit) e manda a posição de 15 em 15 s. Quem tiver o endereço (22 letras ao acaso) vê o mapa.
# Fica só na memória: nada vai para o disco nem para o registo. Apaga-se 10 min depois de acabar, 30 min sem notícias do carro ou ao fim de 12 h.
VIAG = {}
VIAG_LOCK = threading.Lock()
def _viag_limpa():
    n = time.time()
    for k in [k for k, v in VIAG.items() if n - v["t"] > (600 if v["fim"] else 1800) or n - v["t0"] > 43200]: VIAG.pop(k, None)
def _num(v, a, b):
    try: v = float(v)
    except Exception: return None
    return v if a <= v <= b else None
def viagem(h, path, q):
    def out(code, b, ctype="application/json; charset=utf-8", extra=()):
        if not isinstance(b, bytes): b = json.dumps(b, ensure_ascii=False, separators=(",", ":")).encode()
        h.close_connection = True
        h.send_response(code); h.send_header("Content-Type", ctype); h.send_header("Content-Length", str(len(b))); h.send_header("Connection", "close")
        h.send_header("Cache-Control", "no-store"); h.send_header("X-Robots-Tag", "noindex, nofollow"); h.send_header("X-Content-Type-Options", "nosniff")
        for a, v in extra: h.send_header(a, v)
        h.end_headers()
        if h.command != "HEAD": h.wfile.write(b)
    cors = [("Access-Control-Allow-Origin", "*")]
    with VIAG_LOCK: _viag_limpa()
    if path == "/viagem":
        chave = read_conf().get("chave", "").strip()
        if not chave or q.get("k", "") != chave: return out(403, {"ok": False, "motivo": "chave errada"}, extra=cors)
        if h.command != "POST": return out(200, {"ok": True, "versao": VERSION, "ativas": len(VIAG)}, extra=cors)
        ln = int(h.headers.get("Content-Length") or 0)
        if not 0 < ln <= 60000: return out(413, {"ok": False}, extra=cors)
        try: o = json.loads(h.rfile.read(ln).decode("utf-8"))
        except Exception: return out(400, {"ok": False}, extra=cors)
        if not isinstance(o, dict): return out(400, {"ok": False}, extra=cors)
        with VIAG_LOCK:
            i = str(o.get("id") or ""); v = VIAG.get(i)
            if o.get("fim"):
                if v: v["fim"] = "chegou" if o.get("chegou") else "parou"; v["t"] = time.time(); v["pos"] = None; v["rota"] = []   # a posição deixa logo de estar disponível
                return out(200, {"ok": True}, extra=cors)
            if not v or v["fim"]:
                if i: return out(410, {"ok": False, "motivo": "acabou"}, extra=cors)
                import secrets
                while len(VIAG) >= 5: VIAG.pop(min(VIAG, key=lambda k: VIAG[k]["t"]), None)
                i = secrets.token_urlsafe(16); v = VIAG[i] = {"t0": time.time(), "t": 0, "fim": "", "pos": None, "rota": [], "dest": "", "eta": None, "falta": None, "kmh": None}
            la, lo = _num(o.get("lat"), -90, 90), _num(o.get("lon"), -180, 180)
            if la is not None and lo is not None: v["pos"] = [round(la, 5), round(lo, 5)]
            v["eta"] = _num(o.get("eta"), 0, 1e14); v["falta"] = _num(o.get("falta"), 0, 1e8); v["kmh"] = _num(o.get("kmh"), 0, 300); v["t"] = time.time()
            if isinstance(o.get("dest"), str): v["dest"] = o["dest"][:80]
            if isinstance(o.get("rota"), list):
                R = []
                for p in o["rota"][:400]:
                    if isinstance(p, list) and len(p) == 2:
                        a, b = _num(p[0], -90, 90), _num(p[1], -180, 180)
                        if a is not None and b is not None: R.append([round(a, 5), round(b, 5)])
                v["rota"] = R
        return out(200, {"ok": True, "id": i}, extra=cors)
    m = re.match(r"^/v/([A-Za-z0-9_-]{20,30})(\.json)?$", path)
    if not m or h.command not in ("GET", "HEAD"): return out(404, b"", "text/plain")
    with VIAG_LOCK: v = VIAG.get(m.group(1)); v = dict(v) if v else None
    if m.group(2):
        if not v: return out(404, {"ok": False})
        return out(200, {"ok": True, "pos": v["pos"], "rota": v["rota"], "dest": v["dest"], "eta": v["eta"], "falta": v["falta"], "kmh": v["kmh"], "fim": v["fim"], "ha": int(time.time() - v["t"])})
    return out(200, VIAG_HTML.encode("utf-8"), "text/html; charset=utf-8", [("Referrer-Policy", "origin"), ("X-Frame-Options", "DENY"),
        ("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline' https://cdnjs.cloudflare.com; style-src 'unsafe-inline' https://cdnjs.cloudflare.com; img-src data: https://tile.openstreetmap.org https://cdnjs.cloudflare.com; connect-src 'self'; base-uri 'none'; form-action 'none'")])
VIAG_HTML = r"""<!doctype html><html lang="pt"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex"><title>Viagem em direto</title>
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css" crossorigin="anonymous">
<style>html,body{margin:0;height:100%;background:#0c1119;color:#fff;font:16px/1.4 system-ui,sans-serif}body{display:flex;flex-direction:column}#m{flex:1;min-height:0;background:#1a2230}#c{padding:16px 18px calc(16px + env(safe-area-inset-bottom))}
#h{font-size:28px;font-weight:700;margin:0}#s{margin:2px 0 0;color:#b7c4d6}#d{margin:8px 0 0;overflow-wrap:anywhere}#a{margin:8px 0 0;font-size:13px;color:#8ea0b8}.p{width:22px;height:22px;border-radius:50%;background:#2f8cff;border:4px solid #fff;box-shadow:0 2px 10px #0009;box-sizing:border-box}</style></head>
<body><div id="m"></div><div id="c"><p id="h">A carregar…</p><p id="s"></p><p id="d"></p><p id="a"></p></div>
<script src="https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js" crossorigin="anonymous"></script>
<script>(function(){var $=function(i){return document.getElementById(i)},L=window.L,m=null,k=null,r=null,rk="",ini=false,T=0;
if(L){m=L.map("m").setView([39.5,-8.2],7);L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{maxZoom:19,attribution:'&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'}).addTo(m)}
function hm(t){return new Date(t).toLocaleTimeString("pt-PT",{hour:"2-digit",minute:"2-digit"})}
function km(x){return x<1000?Math.round(x/10)*10+" m":(x/1000).toLocaleString("pt-PT",{maximumFractionDigits:1})+" km"}
function acaba(t,s){$("h").textContent=t;$("s").textContent=s;$("a").textContent="";if(k){m.removeLayer(k);k=null}if(r){m.removeLayer(r);r=null}}
function ve(){fetch(location.pathname+".json",{cache:"no-store"}).then(function(x){if(x.status===404)return null;return x.json()}).then(function(v){
if(!v){acaba("Esta partilha já acabou","O endereço deixou de funcionar.");return}
$("d").textContent=v.dest?"Destino: "+v.dest:"";if(v.fim){acaba(v.fim==="chegou"?"Chegou ao destino":"A partilha foi parada","");return}
var min=v.eta?Math.max(0,Math.round((v.eta-Date.now())/60000)):null;$("h").textContent=v.eta?"Chega às "+hm(v.eta):"A caminho";
$("s").textContent=[min!=null?"faltam "+(min>=60?Math.floor(min/60)+" h "+min%60+" min":min+" min"):"",v.falta!=null?km(v.falta):""].filter(Boolean).join(" · ");
$("a").textContent=v.ha<60?"Posição de agora mesmo":"Última posição há "+Math.round(v.ha/60)+" min"+(v.ha>120?" (o carro pode estar sem rede)":"");
if(m){var q=JSON.stringify(v.rota);if(q!==rk){rk=q;if(r)m.removeLayer(r);r=v.rota.length>1?L.polyline(v.rota,{color:"#2f8cff",weight:6,opacity:.75}).addTo(m):null}
if(v.pos){if(!k)k=L.marker(v.pos,{icon:L.divIcon({className:"",html:'<div class="p"></div>',iconSize:[22,22],iconAnchor:[11,11]})}).addTo(m);else k.setLatLng(v.pos);if(!ini){ini=true;r?m.fitBounds(r.getBounds().extend(v.pos),{padding:[30,30]}):m.setView(v.pos,14)}else if(!m.getBounds().contains(v.pos))m.panTo(v.pos)}}
T=setTimeout(ve,document.hidden?60000:10000)}).catch(function(){$("a").textContent="Sem ligação. A tentar outra vez…";T=setTimeout(ve,15000)})}
document.addEventListener("visibilitychange",function(){if(!document.hidden){clearTimeout(T);ve()}});ve()})();</script></body></html>"""

# v1.45: relatos de cada aparelho (acidente, polícia…), partilhados entre os que têm a mesma chave
REL_LK = threading.Lock(); REL = {"d": None}
def relatos(h, q):
    fp = os.path.join(mapa_dir() or LUG_DIR, "relatos.json"); agora = time.time() * 1000
    ln = int(h.headers.get("Content-Length") or 0)
    if h.command != "POST" or not 0 < ln <= 60000: return h._j({"ok": False, "motivo": "pedido inválido"}, 400)
    try:
        o = json.loads(h.rfile.read(ln).decode("utf-8")); dev = str(o["d"]); M = []
        if not re.match(r"^[a-z0-9]{4,16}$", dev): raise ValueError
        for r in list(o["m"])[:40]:
            x = {"k": str(r["k"])[:12], "sub": str(r.get("sub") or "")[:40], "lat": float(r["lat"]), "lon": float(r["lon"]), "t": int(r["t"]), "h": min(336.0, float(r["h"])), "hd": None if r.get("hd") is None else int(r["hd"]) % 360}
            if re.match(r"^[a-z]+$", x["k"]) and abs(x["lat"]) <= 90 and abs(x["lon"]) <= 180 and x["t"] <= agora + 600000: M.append(x)
    except Exception: return h._j({"ok": False, "motivo": "pedido inválido"}, 400)
    with REL_LK:
        if REL["d"] is None:
            try:
                with open(fp, encoding="utf-8") as f: REL["d"] = json.load(f)
            except Exception: REL["d"] = {}
        D = REL["d"]; antes = json.dumps(D, sort_keys=True); D[dev] = M
        for k in list(D):
            D[k] = [r for r in D[k] if agora - r["t"] < r["h"] * 3600000]
            if not D[k]: del D[k]
        for k in list(D)[:-20]: del D[k]
        if json.dumps(D, sort_keys=True) != antes:
            try:
                os.makedirs(os.path.dirname(fp), exist_ok=True)
                with open(fp + ".n", "w", encoding="utf-8") as f: json.dump(D, f)
                os.replace(fp + ".n", fp)
            except Exception: pass
        out = [dict(r, d=k) for k, L in D.items() if k != dev for r in L]
    return h._j({"ok": True, "o": out})

# ===== v1.44: a box atualiza-se a pedido do Cockpit, de qualquer lado =====
# Só instala o que está publicado no repositório oficial (o pedido não traz endereços nem comandos). Antes de mexer em nada descarrega
# tudo e confirma que o Python o aceita; depois um processo à parte guarda a versão atual, instala, e se a nova não responder repõe a anterior.
AT_DIR = os.path.dirname(os.path.abspath(__file__)); AT_LK = threading.Lock(); AT = {"visto": 0, "ultima": "", "base": "", "t": 0}
AT_REPO = "ramarozte-sketch/cockpit"; AT_RAW = os.environ.get("COCKPIT_TESTE_RAW") or "https://raw.githubusercontent.com/" + AT_REPO + "/"
AT_FICH = ("cockpit_yt_box.py", "turn_box.py", "acme_tls.py", "install.sh")
AT_SH = r"""#!/bin/sh
# criado pelo serviço; $1 versão nova, $2 versão atual, $3 endereço dos ficheiros, $4 porta, $5 havia https
D=__D__; A=$D/anterior; E=$D/atualizacao.txt; I=__I__; C=__C__; PT=$4
est() { echo "$1|$2|$(date +%s)" > "$E.n" && mv "$E.n" "$E"; }
vivo() { python3 -c "import json,sys,urllib.request as u; j=json.loads(u.build_opener(u.ProxyHandler({})).open('http://127.0.0.1:$PT/saude',timeout=6).read().decode()); sys.exit(0 if j.get('versao')==sys.argv[1] and (sys.argv[2]!='1' or j.get('https')) else 1)" "$1" "$2" 2>/dev/null; }
espera() { n=0; ok=0; while [ $n -lt $3 ]; do if vivo "$1" "$2"; then ok=$((ok+1)); [ $ok -ge 5 ] && return 0; else ok=0; fi; n=$((n+1)); sleep 5; done; return 1; }
est instalar "A instalar a versão $1"
rm -rf "$A.n"; mkdir -p "$A.n" && cp -p "$D"/*.py "$A.n/" && cp -p "$I" "$A.n/init" && cp -p "$C" "$A.n/conf" && rm -rf "$A" && mv "$A.n" "$A" || { est falhou "Não consegui guardar a versão atual (sem espaço?). Nada foi mudado."; exit 1; }
COCKPIT_REMOTO=1 COCKPIT_URL="$3" sh "$D/novo/install.sh" > /tmp/cockpit-atualiza.log 2>&1 < /dev/null
est confirmar "A confirmar que a versão $1 responde"
if espera "$1" "$5" 36; then est ok "Box atualizada para a versão $1"; rm -rf "$D/novo"; exit 0; fi
est repor "A versão $1 não respondeu; a repor a $2"
cp -p "$A"/*.py "$D/"; cp -p "$A/init" "$I"; cp -p "$A/conf" "$C"; "$I" restart >/dev/null 2>&1
if espera "$2" 0 24; then est reposta "A versão $1 não arrancou bem. A box voltou sozinha à $2."; else est falhou "A versão $1 falhou e a $2 não respondeu. É preciso ver a box em casa."; fi
rm -rf "$D/novo"
"""

def _at_num(v): return [int(x) for x in re.findall(r"\d+", v)]

def _at_get(u, n=4000000):
    with urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "cockpit-box/" + VERSION, "Accept": "application/vnd.github.sha" if "api.github.com" in u else "*/*"}), timeout=20, context=CTX if u.startswith("https") else None) as r: return r.read(n)

def at_ultima(forca=False):
    """(versão publicada, endereço dos ficheiros desse mesmo commit); guardado 2 min"""
    if AT["ultima"] and time.time() - AT["visto"] < (15 if forca else 120): return AT["ultima"], AT["base"]
    ref = "main"
    if AT_RAW.startswith("https://raw.githubusercontent.com/"):
        try:
            s = _at_get("https://api.github.com/repos/%s/commits/main" % AT_REPO, 64).decode().strip()
            if re.match(r"^[0-9a-f]{40}$", s): ref = s
        except Exception: pass
    b = AT_RAW + ref + "/box"; m = re.search(rb'^VERSION = "([\d.]+)"', _at_get(b + "/cockpit_yt_box.py"), re.M)
    if not m: raise IOError("não percebi a versão publicada")
    AT.update(ultima=m.group(1).decode(), base=b, visto=time.time()); return AT["ultima"], b

def at_estado():
    try:
        with open(os.path.join(AT_DIR, "atualizacao.txt"), encoding="utf-8") as f: e, m, t = f.read().strip().split("|")
        ha = max(0, int(time.time()) - int(t))
        if e in ("instalar", "confirmar", "repor") and ha > 900: e, m = "falhou", "A atualização ficou a meio."
        return {"estado": e, "texto": m, "ha_s": ha}
    except Exception: return {"estado": "", "texto": "", "ha_s": -1}

def _at_ocupada():
    if REC["running"]: return "há uma gravação a decorrer"
    if DL["cur"]: return "há uma transferência a decorrer"
    if PX_STREAMS: return "há alguém a ver TV pela box"
    return ""

def atualizar(h, q, porta):
    """GET: versões e estado. POST: começa (forcar=1 mesmo com a box ocupada)."""
    o = {"ok": True, "versao": VERSION}
    if h.command != "POST":
        o.update(at_estado())
        if q.get("so") != "estado":
            try: o["ultima"] = at_ultima()[0]; o["nova"] = _at_num(o["ultima"]) > _at_num(VERSION)
            except Exception as e: o["ultima"] = ""; o["erro"] = str(e)[:120]
            o["ocupada"] = _at_ocupada()
        return h._j(o)
    if not AT_LK.acquire(False): return h._j({"ok": False, "motivo": "Já há uma atualização a começar."})
    try:
        if at_estado()["estado"] in ("instalar", "confirmar", "repor"): return h._j({"ok": False, "motivo": "Já há uma atualização a decorrer."})
        try: nova, b = at_ultima(True)
        except Exception as e: return h._j({"ok": False, "motivo": "A box não conseguiu ver a última versão (%s)." % str(e)[:80]})
        if _at_num(nova) <= _at_num(VERSION): return h._j({"ok": True, "versao": VERSION, "ultima": nova, "estado": "atual", "texto": "A box já tem a última versão (%s)." % VERSION})
        oc = _at_ocupada()
        if oc and q.get("forcar") != "1": return h._j({"ok": False, "ocupada": oc, "motivo": "Agora " + oc + "."})
        c = read_conf()
        if not c.get("proxy") or not c.get("chave"): return h._j({"ok": False, "motivo": "Falta configuração na box; esta atualização tem de ser feita em casa."})
        N = os.path.join(AT_DIR, "novo")
        try:
            import shutil as _sh
            _sh.rmtree(N, ignore_errors=True); os.makedirs(N)
            for f in AT_FICH:
                d = _at_get(b + "/" + f)
                if len(d) < 200: raise IOError(f + " veio vazio")
                if f.endswith(".py"): compile(d, f, "exec")
                elif not d.startswith(b"#!/bin/sh") or b"COCKPIT_REMOTO" not in d: raise IOError("instalador inesperado")
                with open(os.path.join(N, f), "wb") as fh: fh.write(d)
            with open(os.path.join(N, "cockpit_yt_box.py"), "rb") as fh:
                if ('VERSION = "%s"' % nova).encode() not in fh.read(): raise IOError("as versões não batem certo")
            sh = os.path.join(AT_DIR, "atualiza.sh")
            with open(sh, "w", encoding="utf-8") as fh: fh.write(AT_SH.replace("__D__", AT_DIR).replace("__I__", "/etc/init.d/cockpit-yt").replace("__C__", CONF))
        except Exception as e:
            return h._j({"ok": False, "motivo": "Não descarreguei a versão %s inteira e nada foi mudado (%s)." % (nova, str(e)[:90])})
        with open(os.path.join(AT_DIR, "atualizacao.txt"), "w", encoding="utf-8") as fh: fh.write("instalar|A instalar a versão %s|%d" % (nova, int(time.time())))
        ylog("atualização pedida pela app: %s -> %s" % (VERSION, nova))
        h._j({"ok": True, "versao": VERSION, "ultima": nova, "estado": "instalar", "texto": "A instalar a versão " + nova})
        subprocess.Popen(["sh", "-c", 'sleep 2; exec sh "$0" "$@"', sh, nova, VERSION, b, str(porta), "1" if HTTPS["srv"] is not None else "0"], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True, cwd="/")
    finally: AT_LK.release()

def lan_server(c):
    code = c.get("codigo", "").strip()
    _bid, TOK = keys(c.get("chave", "").strip() or c.get("proxy", "").strip().rstrip("/"))
    port = int(c.get("porta", "8099") or 8099)
    roots = [os.path.realpath(dl_dir(c)), os.path.realpath(rec_dir(c)), "/media/hdd/movie", "/media/usb/movie"]
    class H(_hs.BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"
        timeout = 180   # sem isto, ligações meio-abertas do telemóvel/carro prendiam um fio para sempre
        def handle_one_request(self):
            # à espera do próximo pedido (keep-alive): no máximo 30 s parado, para não gastar fios com ligações inativas
            try: self.connection.settimeout(30)
            except Exception: pass
            return super().handle_one_request()
        def parse_request(self):
            try: self.connection.settimeout(self.timeout)
            except Exception: pass
            return super().parse_request()
        def log_message(self, *a): pass
        def _j(self, o, st=200):
            b = json.dumps(o, ensure_ascii=False).encode()
            self.send_response(st); self.send_header("Content-Type", "application/json; charset=utf-8"); self.send_header("Content-Length", str(len(b)))
            self.send_header("Access-Control-Allow-Origin", "*"); self.end_headers(); self.wfile.write(b)
        def do_POST(self): self.do_GET()
        def do_HEAD(self): self.do_GET(head=True)
        def do_OPTIONS(self):
            self.send_response(204)
            self.send_header("Access-Control-Allow-Origin", "*"); self.send_header("Access-Control-Allow-Headers", self.headers.get("Access-Control-Request-Headers") or "Range, Content-Type")
            self.send_header("Access-Control-Allow-Methods", "GET, HEAD, POST, OPTIONS"); self.send_header("Content-Length", "0"); self.end_headers()
        def do_GET(self, head=False):
            u = urllib.parse.urlsplit(self.path); q = dict(urllib.parse.parse_qsl(u.query))
            if u.path.startswith("/t/"):
                # acesso direto (Cockpit web e app Cast): o token do caminho é a autorização, como no relay
                return _route(HResp(self), {"id": 0, "m": self.command, "p": self.path, "h": {"range": self.headers.get("Range", "")}}, TOK)
            if u.path == "/saude":   # diagnóstico rápido, sem dados privados
                return self._j({"ok": True, "versao": VERSION, "ativo_h": round((time.time() - T_ARRANQUE) / 3600, 1), "fios": threading.active_count(),
                                "https": HTTPS["srv"] is not None, "recusadas": NET["recusadas"], "ip_publico": ESTADO["ip_publico"], "ddns_ip": ESTADO["ddns_ip"],
                                "relay_min": int((time.time() - ESTADO["relay_ok"]) / 60), "solar": _servico_vivo("/var/run/solarcharge.pid")})
            if u.path == "/rlogo":
                return radio_logo(self, q, head)
            if u.path == "/lugares":
                return lugares(self, q, head)
            if u.path == "/atualizar":
                ch = c.get("chave", "").strip()
                if not ch or not hmac.compare_digest(q.get("k", "").encode(), ch.encode()): time.sleep(1); return self._j({"ok": False, "motivo": "chave errada"}, 403)
                return atualizar(self, q, port)
            if u.path in ("/iptv", "/iptv/fechar"):   # 1.54: quem ocupa a conta IPTV, e fechar o que for da box (Cockpit do carro)
                ch = c.get("chave", "").strip()
                if not ch or not hmac.compare_digest(q.get("k", "").encode(), ch.encode()): return self._j({"ok": False, "motivo": "chave errada"}, 403)
                return self._j(iptv_estado() if u.path == "/iptv" else iptv_fechar(q.get("id", "")))
            if u.path == "/relatos":
                ch = c.get("chave", "").strip()
                if not ch or not hmac.compare_digest(q.get("k", "").encode(), ch.encode()): return self._j({"ok": False, "motivo": "chave errada"}, 403)
                return relatos(self, q)
            if u.path in ("/telhados", "/lisboa", "/estac", "/carga", "/carro", "/casasms", "/porm"):
                ch = c.get("chave", "").strip()
                if not ch or not hmac.compare_digest(q.get("k", "").encode(), ch.encode()): self.close_connection = True; return self._j({"ok": False, "motivo": "chave errada"}, 403)
                return estac(self, q) if u.path == "/estac" else porm(self, q) if u.path == "/porm" else carga(self, q) if u.path == "/carga" else carro_sitio(self, q) if u.path == "/carro" else telhados(self, q) if u.path == "/telhados" else casasms(self, q) if u.path == "/casasms" else lisboa(self, q)
            if u.path == "/locais":
                return locais(self, q, head)
            if u.path == "/osm3d":
                return osm3d(self, q)
            if u.path in ("/mapa", "/pacote", "/estradas"):
                return mapa(self, u.path, q)
            if u.path == "/viagem" or u.path.startswith("/v/"):
                return viagem(self, u.path, q)
            if u.path in ("/sync", "/turn"):
                return cast_route(self, u.path, q)
            if u.path in ("/", "/px") and "url" in q:
                return box_proxy(self, q, head)
            if not code or q.get("k") != code: return self._j({"ok": False, "motivo": "código errado"}, 403)
            p = u.path
            if p == "/api/atualizar": return atualizar(self, q, port)
            if p == "/api/conf":
                # muda o código, o endereço do Worker e a chave da box; só a partir da rede de casa e com o código atual
                ip = self.client_address[0]
                if self.command != "POST" or not re.match(r"^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.|127\.)", ip):
                    return self._j({"ok": False, "motivo": "só POST da rede de casa"}, 403)
                ln = int(self.headers.get("Content-Length") or 0)
                try: o = json.loads((self.rfile.read(ln) if ln else b"{}").decode("utf-8"))
                except Exception: return self._j({"ok": False, "motivo": "pedido inválido"}, 400)
                cur = read_conf()
                for kk in ("proxy", "chave", "codigo"):
                    if isinstance(o.get(kk), str): cur[kk] = o[kk].strip()
                if not re.match(r"^[A-Za-z0-9]{4,12}$", cur.get("codigo", "")):
                    return self._j({"ok": False, "motivo": "código: 4 a 12 letras ou números"}, 400)
                tmp = CONF + ".new"
                with open(tmp, "w", encoding="utf-8") as fh: fh.write("".join("%s=%s\n" % (k2, v2) for k2, v2 in cur.items()))
                os.chmod(tmp, 0o600); os.replace(tmp, CONF)
                self._j({"ok": True, "reinicia": True})
                subprocess.Popen(["sh", "-c", "sleep 2; /etc/init.d/cockpit-yt restart"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
                return
            if p == "/api/info":
                du = shutil.disk_usage(dl_dir(c))
                return self._j({"ok": True, "app": "cockpit-box", "versao": VERSION, "pasta": dl_dir(c), "livre": du.free, "total": du.total, "pausa": DL["paused"]})
            if p == "/api/dl":
                return self._j({"ok": True, "paused": DL["paused"], "espera": max(0, int(DL["pause_until"] - time.time())), "list": DL["list"]})
            if p == "/api/dl/add":
                ln = int(self.headers.get("Content-Length") or 0)
                body = self.rfile.read(ln) if ln else b"[]"
                try: items = json.loads(body.decode("utf-8") or "[]")
                except Exception: items = []
                return self._j({"ok": True, "n": dl_add(c, items)})
            if p in ("/api/dl/pause", "/api/dl/resume", "/api/dl/del"):
                i = q.get("id", "")
                with DL_LOCK:
                    d = next((x for x in DL["list"] if x["id"] == i), None)
                    if d:
                        if p.endswith("pause") and d["st"] != "done":
                            d["st"] = "pause"
                            if DL["cur"] == i: DL["stop"] = True
                        elif p.endswith("resume") and d["st"] != "done": d["st"] = "queue"; d["err"] = ""; DL["paused"] = False
                        elif p.endswith("del"):
                            if DL["cur"] == i: DL["stop"] = True; time.sleep(0.5)
                            DL["list"].remove(d)
                            try: os.remove(d["file"])
                            except Exception: pass
                    dl_save(c)
                return self._j({"ok": bool(d)})
            if p == "/api/dl/all":
                if q.get("a") == "pause": DL["paused"] = True; DL["stop"] = True
                else:
                    DL["paused"] = False
                    with DL_LOCK:
                        for d in DL["list"]:
                            if d["st"] in ("pause", "fail"): d["st"] = "queue"; d["err"] = ""
                        dl_save(c)
                return self._j({"ok": True})
            if p == "/api/pausa":
                DL["pause_until"] = time.time() + min(120, int(q.get("seg") or 15)); return self._j({"ok": True})
            if p == "/api/gravacoes":
                rec_dur.t0 = time.time()
                return self._j({"ok": True, "list": recordings(c)})
            if p == "/api/transcode-instalar":
                pk = q.get("pkg", "")
                if not re.match(r"^enigma2-plugin-[a-z0-9.+-]*(transcod|streamproxy)[a-z0-9.+-]*$", pk, re.I): return self._j({"ok": False, "motivo": "pacote não permitido"}, 400)
                subprocess.run(["opkg", "update"], capture_output=True, timeout=180)
                r = subprocess.run(["opkg", "install", pk], capture_output=True, timeout=300)
                out = (r.stdout + r.stderr).decode("utf-8", "replace")[-400:]
                ylog("transcodificação: opkg install %s → %d" % (pk, r.returncode))
                return self._j({"ok": r.returncode == 0, "saida": out, "porta8002": port_open(8002)})
            if p == "/api/transcode-teste":
                if not q.get("url"): return self._j({"ok": False, "motivo": "falta o canal"}, 400)
                return self._j(dict(ok=True, **transcode_test(q["url"], int(q.get("w") or 854), int(q.get("h") or 480), int(q.get("kbps") or 1000))))
            if p == "/api/iptv": return self._j(iptv_estado())
            if p == "/api/iptv/fechar":
                return self._j(iptv_fechar(q.get("id", "")))
            if p == "/api/rec": return self._j({"ok": True, "agora": int(time.time() * 1000), "list": REC["list"]})
            if p == "/api/rec/add":
                ln = int(self.headers.get("Content-Length") or 0)
                try: o = json.loads((self.rfile.read(ln) if ln else b"{}").decode("utf-8"))
                except Exception: o = {}
                if not o.get("url"): return self._j({"ok": False, "motivo": "sem canal"}, 400)
                return self._j({"ok": True, "rec": rec_add(c, o)})
            if p in ("/api/rec/stop", "/api/rec/del"):
                i = q.get("id", "")
                if i in REC["running"]: REC["running"][i] = False   # o fio da gravação vê e fecha o ficheiro
                with REC_LOCK:
                    r = next((x for x in REC["list"] if x["id"] == i), None)
                    if r and p.endswith("stop") and r["st"] == "sched": r["st"] = "fail"; r["err"] = "cancelada"
                    if r and p.endswith("del"):
                        REC["list"].remove(r)
                        if q.get("f") == "1":
                            for fx in (r["file"], r["file"] + ".meta", r["file"] + ".ap", r["file"] + ".sc", r["file"] + ".cuts"):
                                try: os.remove(fx)
                                except Exception: pass
                    rec_save(c)
                return self._j({"ok": bool(r)})
            if p == "/tc":
                # canal do IPTV transcodificado pela box e entregue ao carro (fluxo MPEG-TS, termina quando o cliente sai)
                src = q.get("u", "")
                if not src.startswith("http"): return self._j({"ok": False, "motivo": "sem canal"}, 400)
                ff = shutil.which("ffmpeg")
                if not ff: return self._j({"ok": False, "motivo": "sem ffmpeg na box"}, 500)
                hh = int(q.get("h") or 480); fps = int(q.get("fps") or 25); kb = int(q.get("kbps") or 1500)
                cmd = [ff, "-hide_banner", "-loglevel", "error", "-threads", "0", "-skip_loop_filter", "all", "-user_agent", UA_DL, "-i", src,
                       "-vf", "fps=%d,scale=-2:%d:flags=fast_bilinear" % (fps, hh), "-c:v", "libx264", "-preset", "ultrafast", "-tune", "zerolatency",
                       "-b:v", "%dk" % kb, "-maxrate", "%dk" % kb, "-bufsize", "%dk" % (kb * 2), "-g", str(fps * 2), "-c:a", "aac", "-b:a", "64k", "-ac", "2",
                       "-f", "mpegts", "pipe:1"]
                self.send_response(200); self.send_header("Content-Type", "video/mp2t"); self.send_header("Connection", "close"); self.end_headers()
                self.close_connection = True
                pr = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
                try:
                    while True:
                        b = pr.stdout.read(65536)
                        if not b: break
                        self.wfile.write(b)
                except Exception: pass
                finally:
                    pr.kill(); pr.wait()
                return
            if p == "/f":
                f = os.path.realpath(q.get("p", ""))
                if not any(f.startswith(r + "/") for r in roots) or not os.path.isfile(f): return self._j({"ok": False}, 404)
                if q.get("remux") == "1":
                    # gravação da box limpa para leitores exigentes: só imagem e o 1.º som, som em AAC, imagem copiada (quase sem CPU)
                    ff = shutil.which("ffmpeg")
                    if not ff: return self._j({"ok": False, "motivo": "sem ffmpeg"}, 500)
                    ss = int(float(q.get("ss") or 0))
                    # gravações em 1080i (entrelaçadas): muitos telemóveis/TV não as descodificam (o leitor fica sem imagem);
                    # nesse caso a box recodifica para 480p progressivo, como no Cockpit do carro
                    fo = ""
                    try:
                        fo = subprocess.run([shutil.which("ffprobe") or "ffprobe", "-v", "error", "-select_streams", "v", "-show_entries", "stream=field_order,width",
                                             "-of", "csv=p=0", "-read_intervals", "%+3", f], capture_output=True, timeout=8).stdout.decode("utf-8", "replace")
                    except Exception: pass
                    if re.search(r"\b(tt|bb|tb|bt)\b", fo) and q.get("forcar") != "copia":
                        ylog("gravação entrelaçada (%s): vai em 480p para a app" % fo.strip().replace("\n", " ")[:60])
                        return tc_serve(HResp(self), f, "app-" + str(int(time.time())), int(q.get("h") or 480), int(q.get("fps") or 25), int(q.get("kbps") or 1500), ss, q.get("leve") == "1")
                    cmd = [ff, "-hide_banner", "-loglevel", "error"] + (["-ss", str(ss)] if ss else []) + ["-i", f, "-sn", "-dn",
                           "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-ac", "2", "-f", "mpegts", "pipe:1"]
                    pr = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
                    first = pr.stdout.read(65536)
                    if not first:   # o ffmpeg não conseguiu ler nada: quase sempre gravação encriptada (canal pago gravado sem desencriptar)
                        err = pr.stderr.read().decode("utf-8", "replace").strip().splitlines()[-1:] if pr.poll() is not None else []
                        try: pr.kill()
                        except Exception: pass
                        ylog("gravação ilegível: %s · %s" % (os.path.basename(f), " ".join(err)[:200]))
                        return self._j({"ok": False, "motivo": "gravação ilegível fora da box (provavelmente encriptada)"}, 422)
                    self.send_response(200); self.send_header("Content-Type", "video/mp2t"); self.send_header("Connection", "close"); self.end_headers()
                    self.close_connection = True
                    try:
                        if not head:
                            self.wfile.write(first)
                            while True:
                                chunk = pr.stdout.read(262144)
                                if not chunk: break
                                self.wfile.write(chunk)
                    except Exception: pass
                    finally:
                        try: pr.kill(); pr.wait(5)
                        except Exception: pass
                    return
                size = os.path.getsize(f); a, b = 0, size - 1; st = 200
                rec = next((r for r in REC["list"] if r.get("file") == f and r.get("st") == "rec"), None)
                rm = re.match(r"bytes=(\d*)-", self.headers.get("Range") or "")
                if rec and (not rm or not rm.group(1) or int(rm.group(1)) == 0):
                    # gravação a decorrer: envia o ficheiro e continua a enviar o que vai sendo gravado (sem tamanho fixo),
                    # senão o leitor parava quando chegava ao tamanho que o ficheiro tinha ao abrir
                    self.send_response(200); self.send_header("Content-Type", "video/mp2t"); self.send_header("Connection", "close"); self.end_headers()
                    self.close_connection = True
                    if head: return
                    with open(f, "rb") as fh:
                        if q.get("live") == "1":   # ver o canal em direto a partir da gravação: começa perto do fim (≈ 3 MB atrás)
                            off = max(0, os.path.getsize(f) - 3 * 1024 * 1024); fh.seek(off - off % 188)
                        idle = 0
                        while True:
                            chunk = fh.read(262144)
                            if chunk:
                                idle = 0
                                try: self.wfile.write(chunk)
                                except Exception: break
                                continue
                            if rec.get("st") != "rec": break
                            idle += 1
                            if idle > 120: break   # 1 min sem nada novo
                            time.sleep(0.5)
                    return
                m = re.match(r"bytes=(\d*)-(\d*)", self.headers.get("Range") or "")
                if m:
                    st = 206
                    if m.group(1): a = int(m.group(1)); b = int(m.group(2)) if m.group(2) else size - 1
                    else: a = max(0, size - int(m.group(2))); b = size - 1
                    if a >= size: self.send_response(416); self.send_header("Content-Range", "bytes */%d" % size); self.send_header("Content-Length", "0"); self.end_headers(); return
                    b = min(b, size - 1)
                ext = f.rsplit(".", 1)[-1].lower()
                self.send_response(st)
                self.send_header("Content-Type", {"mp4": "video/mp4", "m4v": "video/mp4", "mkv": "video/x-matroska", "ts": "video/mp2t", "avi": "video/x-msvideo", "webm": "video/webm"}.get(ext, "application/octet-stream"))
                self.send_header("Accept-Ranges", "bytes"); self.send_header("Content-Length", str(b - a + 1))
                if st == 206: self.send_header("Content-Range", "bytes %d-%d/%d" % (a, b, size))
                self.end_headers()
                if head: return
                with open(f, "rb") as fh:
                    fh.seek(a); left = b - a + 1
                    while left > 0:
                        chunk = fh.read(min(262144, left))
                        if not chunk: break
                        try: self.wfile.write(chunk)
                        except Exception: break
                        left -= len(chunk)
                return
            return self._j({"ok": False, "motivo": "não encontrado"}, 404)
    class S(socketserver.ThreadingMixIn, _hs.HTTPServer):
        daemon_threads = True; allow_reuse_address = True
        request_queue_size = 64
        def process_request(self, request, client_address):
            # limite de fios: acima dele recusa a ligação em vez de a box ficar sem memória e deixar de responder
            if not CONN_SEM.acquire(blocking=False):
                NET["recusadas"] += 1
                if NET["recusadas"] % 50 == 1: ylog("servidor: demasiadas ligações em simultâneo (%d); a recusar novas" % MAX_CONN)
                try: request.close()
                except Exception: pass
                return
            try: super().process_request(request, client_address)
            except Exception:
                CONN_SEM.release(); raise
        def process_request_thread(self, request, client_address):
            try: super().process_request_thread(request, client_address)
            finally: CONN_SEM.release()
        def handle_error(self, request, client_address):
            # cliente que desliga a meio (normal no carro): não encher o registo com tracebacks
            e = sys.exc_info()[1]
            if isinstance(e, (ConnectionError, socket.timeout, TimeoutError, ssl.SSLError, BrokenPipeError, OSError)): return
            ylog("servidor: erro inesperado de %s: %r" % (client_address[0], e))
    srv = None
    for i in range(30):   # num reinício a versão anterior pode ainda estar a largar a porta: espera até 30 s
        try: srv = S(("0.0.0.0", port), H); break
        except OSError as e:
            if i == 0: ylog("porta %d ocupada (%s); a aguardar que fique livre" % (port, e))
            time.sleep(1)
    if srv is None:
        ylog("porta %d continua ocupada: a sair para o serviço arrancar de novo" % port); time.sleep(1); os._exit(4)
    ylog("disco da box: servidor na rede de casa na porta %d · pasta %s" % (port, dl_dir(c)))
    threading.Thread(target=https_manager, args=(c, H, S), daemon=True).start()
    threading.Thread(target=vigia, args=(port,), daemon=True).start()
    while True:
        try: srv.serve_forever()
        except Exception as e: ylog("servidor da porta %d parou: %r · a reiniciar" % (port, e))
        time.sleep(2)

def _responde(port, tls=False):
    try:
        raw = socket.create_connection(("127.0.0.1", port), timeout=10)
        s = raw
        if tls:
            cx = ssl.create_default_context(); cx.check_hostname = False; cx.verify_mode = ssl.CERT_NONE
            s = cx.wrap_socket(raw)
        s.settimeout(10)
        s.sendall(b"GET /saude HTTP/1.0\r\nHost: 127.0.0.1\r\n\r\n")
        ok = s.recv(16).startswith(b"HTTP/")
        s.close(); return ok
    except Exception:
        return False

def vigia(port):
    # vigilante: se a box deixar de responder a si própria durante ~3 min, sai para o serviço arrancar de novo (init.d)
    time.sleep(60); falhas = 0
    while True:
        bad = []
        if not _responde(port): bad.append(str(port))
        if HTTPS["srv"] is not None and not _responde(443, True): bad.append("443")
        falhas = falhas + 1 if bad else 0
        if falhas:
            ylog("vigia: a porta %s não respondeu (%d/3) · fios ativos %d" % ("/".join(bad), falhas, threading.active_count()))
        if falhas >= 3:
            ylog("vigia: serviço sem resposta; a reiniciar o processo")
            time.sleep(1); os._exit(3)
        time.sleep(60)

# HTTPS na porta 443 com certificado Let's Encrypt obtido pela própria box (acme_tls.py).
HTTPS = {"srv": None, "th": None}
MAX_CONN = 120
CONN_SEM = threading.BoundedSemaphore(MAX_CONN)
NET = {"recusadas": 0}

def https_start(H, S, dominio):
    import ssl
    import acme_tls
    ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    ctx.load_cert_chain(acme_tls.FULLCHAIN, acme_tls.PRIVKEY)
    class TS(S):
        def process_request_thread(self, request, client_address):
            try:
                request.settimeout(20)
                request = ctx.wrap_socket(request, server_side=True)
                request.settimeout(None)
            except Exception:
                try: request.close()
                except Exception: pass
                CONN_SEM.release()   # handshake falhado: devolve o lugar (sem isto, cada falha gastava um dos 120 lugares para sempre)
                return
            super().process_request_thread(request, client_address)
    s = TS(("0.0.0.0", 443), H)
    HTTPS["srv"] = s
    HTTPS["th"] = threading.Thread(target=s.serve_forever, daemon=True); HTTPS["th"].start()
    ylog("https: a servir em https://%s (porta 443)" % dominio)

def https_stop():
    s = HTTPS["srv"]
    if s is not None:
        HTTPS["srv"] = None
        s.shutdown(); s.server_close()

def https_manager(c, H, S):
    dominio = (c.get("dominio") or "").strip()
    if not dominio:
        ylog("https: sem dominio em %s (ex.: dominio=ramaro.ddns.net)" % CONF); return
    try:
        import acme_tls
    except Exception as e:
        ylog("https: módulo acme_tls em falta: %s" % e); return
    prox_renov = 0
    while True:
        try:
            if time.time() >= prox_renov and acme_tls.precisa(dominio):
                prox_renov = time.time() + 6 * 3600   # se falhar, só volta a tentar daqui a 6 h
                tem = os.path.exists(acme_tls.FULLCHAIN)
                https_stop()   # a validação TLS-ALPN precisa da porta 443 durante uns segundos
                try: acme_tls.obter(dominio, c.get("email", ""), c.get("acme") == "staging", log=ylog)
                except Exception as e:
                    ylog("https: renovação falhou (%s)%s" % (e, "; continua com o certificado atual" if tem else ""))
            th = HTTPS.get("th")
            if HTTPS["srv"] is not None and (th is None or not th.is_alive()):
                ylog("https: o servidor tinha parado; a reiniciar")
                try: HTTPS["srv"].server_close()
                except Exception: pass
                HTTPS["srv"] = None
            if HTTPS["srv"] is None and os.path.exists(acme_tls.FULLCHAIN):
                https_start(H, S, dominio)
        except Exception as e:
            ylog("https: %s" % e)
        time.sleep(120)

# ------------------------------------------------------------------ avisos no telemóvel (ntfy): a box vigia-se a si própria
# Configuração: aviso=<tópico ntfy> em /etc/cockpit-yt.conf (a app ntfy no telemóvel subscreve o mesmo tópico).
ESTADO = {"relay_ok": time.time(), "ip_publico": None, "ddns_ip": None}
AVISOS = {}   # problema -> quando foi avisado

def avisar(topico, titulo, texto, prio="default", tags=""):
    try:
        rq = urllib.request.Request("https://ntfy.sh/" + topico, data=texto.encode("utf-8"), method="POST",
                                    headers={"Title": titulo.encode("utf-8").decode("latin-1", "replace"), "Priority": prio, "Tags": tags})
        urllib.request.urlopen(rq, timeout=15).read()
        ylog("aviso enviado: %s" % titulo)
    except Exception as e:
        ylog("aviso não enviado (%s): %s" % (titulo, e))

def _ip_publico():
    for u in ("https://api.ipify.org", "https://ifconfig.me/ip"):
        try:
            ip = urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "curl/8"}), timeout=10).read().decode().strip()
            if re.match(r"^\d+\.\d+\.\d+\.\d+$", ip): return ip
        except Exception: pass
    return None

def _servico_vivo(pidf):
    try: return os.path.exists("/proc/%d" % int(open(pidf).read().strip()))
    except Exception: return None   # não instalado / sem informação

def vigia_avisos(c):
    topico = (c.get("aviso") or "").strip()
    if not re.match(r"^[A-Za-z0-9_-]{8,64}$", topico): return
    dom = (c.get("dominio") or "").strip()
    time.sleep(90)
    mk = "/etc/cockpit-yt-aviso.ok"
    try: ja = open(mk).read().strip() == topico
    except Exception: ja = False
    if not ja:   # primeira vez com este tópico: mensagem de teste para confirmar que chega ao telemóvel
        avisar(topico, "Avisos da box ligados", "A box %s vai avisar-te aqui se o domínio, o relay, o disco, o certificado ou a SolarCharge tiverem problemas." % (dom or ""), "default", "tada")
        try: open(mk, "w").write(topico)
        except Exception: pass
    # o processo anterior caiu? (o ciclo do init.d escreve «serviço saiu (código N)» no registo)
    try:
        cauda = open("/tmp/cockpit-yt.log", encoding="utf-8", errors="replace").read()[-6000:]
        m = re.findall(r"serviço saiu \(código (\d+)\)", cauda)
        if m and m[-1] not in ("0", "143"):
            avisar(topico, "Box: o serviço reiniciou sozinho", "O serviço Cockpit da box parou (código %s) e voltou a arrancar (versão %s)." % (m[-1], VERSION), "default", "arrows_counterclockwise")
    except Exception: pass
    while True:
        prob = {}
        ip = _ip_publico(); ESTADO["ip_publico"] = ip
        if dom:
            try: dip = socket.gethostbyname(dom)
            except Exception: dip = None
            ESTADO["ddns_ip"] = dip
            if ip and dip and ip != dip:
                prob["ddns"] = ("Box: o %s aponta para o IP errado" % dom, "O IP público de casa é %s mas o %s aponta para %s. O DDNS não atualizou: atualiza-o no router ou no no-ip." % (ip, dom, dip))
        if (c.get("proxy") or "").strip() and time.time() - ESTADO["relay_ok"] > 45 * 60:
            prob["relay"] = ("Box: relay em baixo há mais de 45 min", "A box não consegue ligar ao cockpit-relay da Cloudflare. O acesso direto pelo %s não é afetado." % (dom or "domínio"))
        try:
            st = os.statvfs(dl_dir(c)); livre = st.f_bavail * st.f_frsize
            if livre < 3 * 1024 ** 3: prob["disco"] = ("Box: disco quase cheio", "Restam %.1f GB livres em %s." % (livre / 1024 ** 3, dl_dir(c)))
        except Exception: pass
        try:
            import acme_tls
            d = acme_tls.dias_restantes(acme_tls.FULLCHAIN)
            if 0 <= d < 10: prob["cert"] = ("Box: certificado HTTPS a expirar", "O certificado do %s expira em %d dias e a renovação automática ainda não conseguiu." % (dom, d))
        except Exception: pass
        if _servico_vivo("/var/run/solarcharge.pid") is False:
            prob["solar"] = ("Box: SolarCharge parada", "O serviço SolarCharge da box não está a correr. O carregamento solar volta a ser feito pela app no telemóvel.")
        agora = time.time()
        for k, (t, txt) in prob.items():
            if agora - AVISOS.get(k, 0) > 6 * 3600:   # o mesmo problema no máximo de 6 em 6 horas
                AVISOS[k] = agora; avisar(topico, t, txt, "high", "warning")
        for k in [k for k in AVISOS if k not in prob]:
            del AVISOS[k]; avisar(topico, "Box: resolvido", {"ddns": "O domínio voltou a apontar para casa.", "relay": "O relay voltou a ligar.", "disco": "O disco já tem espaço.",
                                                            "cert": "O certificado foi renovado.", "solar": "A SolarCharge voltou a correr."}.get(k, k), "low", "white_check_mark")
        time.sleep(300)

def start_box_disk():
    c = read_conf()
    if not c.get("codigo"): ylog("disco da box: sem código em %s (corre o instalador outra vez)" % CONF); return
    dl_load(c); rec_load(c)
    threading.Thread(target=dl_worker, args=(c,), daemon=True).start()
    threading.Thread(target=rec_worker, args=(c,), daemon=True).start()
    threading.Thread(target=lan_server, args=(c,), daemon=True).start()
    threading.Thread(target=vigia_avisos, args=(c,), daemon=True).start()
    threading.Thread(target=_mapa_noite, daemon=True).start()
    threading.Thread(target=_ms_antes, daemon=True).start()
    if c.get("turn", "1") != "0" and c.get("chave", "").strip() and c.get("dominio", "").strip():
        try:
            import turn_box
            turn_box.start(c["chave"].strip(), c["dominio"].strip(), log=ylog)
        except Exception as e: ylog("turn: não arrancou: %s" % e)

# ------------------------------------------------------------------ principal
def so_um():
    """Garante um único serviço: se já houver outro a correr (ficou para trás num reinício), termina-o e fica com o lugar."""
    import fcntl, signal
    f = open("/tmp/cockpit-yt.lock", "a+")
    for i in range(15):
        try:
            fcntl.flock(f, fcntl.LOCK_EX | fcntl.LOCK_NB)
            f.seek(0); f.truncate(); f.write(str(os.getpid())); f.flush()
            return f
        except OSError:
            try:
                f.seek(0); old = int(f.read().strip() or 0)
                if old and old != os.getpid():
                    if i == 0: ylog("já havia outro serviço a correr (pid %d): a terminá-lo" % old)
                    os.kill(old, signal.SIGTERM if i < 8 else signal.SIGKILL)
            except Exception: pass
            time.sleep(1)
    ylog("não consegui ficar como único serviço; a sair"); os._exit(5)

def run():
    _lock = so_um()
    try: threading.stack_size(1024 * 1024)   # 1 MB por fio em vez de 8 MB: cabem muitos mais fios na memória da box
    except Exception: pass
    c = read_conf()
    proxy = c.get("proxy", "").strip().rstrip("/")
    sec = c.get("chave", "").strip() or proxy
    rb = c.get("relay", "").strip().rstrip("/") or relay_base(proxy)
    try: start_box_disk()   # disco, gravações e HTTPS funcionam mesmo sem o relay configurado
    except Exception as e: ylog("disco da box: %s" % e)
    if not sec or not rb:
        ylog("Configuração em falta: corre o instalador com «sh -s config» (Worker https://cockpit-proxy.<conta>.workers.dev e a chave). O disco e as gravações continuam a funcionar.")
        while True: time.sleep(3600)
    bid, tok = keys(sec)
    url = rb.replace("https://", "wss://", 1) + "/ws/" + bid + "?tok=" + tok
    ylog("Cockpit YouTube na box v%s · relay %s · id %s" % (VERSION, rb.replace("https://", ""), bid))
    wait = 2
    while True:
        ws = WS(url)
        try:
            ws.connect(); wait = 2
            ylog("ligado ao relay"); ESTADO["relay_ok"] = time.time()
            def keep():
                while ws.alive:
                    time.sleep(20)
                    try: ws.send_text("k")
                    except Exception:
                        try: ws.sock.shutdown(socket.SHUT_RDWR)   # desbloqueia o recv() do ciclo principal
                        except Exception: pass
                        break
            threading.Thread(target=keep, daemon=True).start()
            while True:
                op, d = ws.recv()
                ESTADO["relay_ok"] = time.time()
                if op == 0x9: ws._send(0xA, d); continue
                if op == 0x8: raise IOError("relay fechou (%s)" % (d[2:].decode("utf-8", "replace") if len(d) > 2 else ""))
                if op == 0x1:
                    try: q = json.loads(d.decode("utf-8"))
                    except Exception: continue
                    threading.Thread(target=serve, args=(ws, q, tok), daemon=True).start()
        except Exception as e:
            ylog("relay em baixo: %s · nova tentativa em %d s" % (e, wait))
            if "403" in str(e): ylog("O relay recusou este identificador: confirma a chave em %s" % CONF)
        finally:
            ws.close()
        time.sleep(wait); wait = min(wait * 2, 60)

def canal_atual():
    # canal que a box tem sintonizado agora (API web do Enigma2) e o respetivo fluxo no relay da porta 8001
    import re as _re, urllib.request as _ur
    xml = _ur.urlopen("http://127.0.0.1/web/getcurrent", timeout=5).read().decode("utf-8", "replace")
    m = _re.search(r"<e2servicereference>([^<]+)</e2servicereference>", xml)
    if not m: raise RuntimeError("não encontrei o canal sintonizado")
    return "http://127.0.0.1:8001/" + m.group(1)

if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "transcodificacao":
        url = sys.argv[2] if len(sys.argv) > 2 and sys.argv[2] != "ultimo" else canal_atual()
        print(json.dumps(transcode_test(url), ensure_ascii=False, indent=1)); sys.exit(0)
    if len(sys.argv) > 1 and sys.argv[1] == "carregadores": carregadores_processo(); os._exit(0)
    if len(sys.argv) > 1 and sys.argv[1] == "telhados": telhados_processo(); os._exit(0)
    if len(sys.argv) > 2 and sys.argv[1] == "casasms" and re.match(r"^[0-3]{9}$", sys.argv[2]): ms_processo(sys.argv[2]); os._exit(0)
    if len(sys.argv) > 1 and sys.argv[1] == "teste":
        vid = sys.argv[2] if len(sys.argv) > 2 else "aqz-KE-bpKQ"
        r = open_video(vid, "/t/x", MAXH, "")
        print(json.dumps({k: v for k, v in r.items() if k != "_vlen"}, ensure_ascii=False, indent=1))
    else:
        run()
