#!/bin/sh
# Cockpit · SolarCharge na box Enigma2 — instalação
# Na box (SSH/telnet):  wget -qO- https://raw.githubusercontent.com/ramarozte-sketch/cockpit/main/box/install_solar.sh | sh
URL=${SC_URL:-https://raw.githubusercontent.com/ramarozte-sketch/cockpit/main/box}
D=/usr/lib/solarcharge
CONF=/etc/solarcharge.conf
echo "== Cockpit · SolarCharge na box =="
command -v python3 >/dev/null 2>&1 || { echo "Esta box não tem Python 3 (é precisa uma imagem OpenPLi/OpenATV recente)."; exit 1; }
dl() { wget -q -O "$2" "$1" 2>/dev/null || curl -fsSL -o "$2" "$1" 2>/dev/null || python3 -c "import urllib.request,sys;urllib.request.urlretrieve(sys.argv[1],sys.argv[2])" "$1" "$2"; }
if ! python3 -c "import ssl, json, hashlib, urllib.request, threading, socket, struct" 2>/dev/null; then
  echo "A instalar módulos do Python que faltam…"
  opkg update >/dev/null 2>&1
  opkg install python3-json python3-netclient python3-crypt python3-codecs python3-threading python3-compression >/dev/null 2>&1
fi
[ -n "$(ls /etc/ssl/certs 2>/dev/null)" ] || opkg install ca-certificates >/dev/null 2>&1
mkdir -p "$D"
dl "$URL/solarcharge_box.py" "$D/solarcharge_box.py.new" && [ -s "$D/solarcharge_box.py.new" ] && mv "$D/solarcharge_box.py.new" "$D/solarcharge_box.py" || { echo "Não consegui descarregar o programa."; exit 1; }
dl "$URL/solarcharge.conf.exemplo" "$D/solarcharge.conf.exemplo" 2>/dev/null
[ -s "$CONF" ] || cp "$D/solarcharge.conf.exemplo" "$CONF"
getk() { sed -n "s/^$1=//p" "$CONF" | tail -n 1; }
# grava chave=valor no ficheiro (sem tocar nas outras linhas); o valor vai por variável de ambiente, sem problemas de aspas
setk() { K="$1" V="$2" python3 - "$CONF" <<'PYEOF'
import os, sys
p, k, v = sys.argv[1], os.environ["K"], os.environ["V"]
try: lines = open(p, encoding="utf-8").read().split("\n")
except FileNotFoundError: lines = []
out, done = [], False
for l in lines:
    if l.split("=", 1)[0].strip() == k and not l.lstrip().startswith("#"):
        if not done: out.append("%s=%s" % (k, v)); done = True
    else: out.append(l)
if not done:
    while out and out[-1] == "": out.pop()
    out.append("%s=%s" % (k, v))
open(p, "w", encoding="utf-8").write("\n".join(out).rstrip("\n") + "\n")
PYEOF
}
ask() { # ask CHAVE "pergunta" [valor-por-omissão]   (Enter mantém o atual)
  cur=$(getk "$1"); [ -z "$cur" ] && cur="$3"
  printf "%s [%s]: " "$2" "$cur"; read ans </dev/tty
  [ -z "$ans" ] && ans="$cur"
  ans=$(echo "$ans" | tr -d '\r'); setk "$1" "$ans"
}
# Parâmetros já preparados: a app SolarCharge (Definições › Box) gera o comando completo com SC_TOKEN, SC_VIN, SC_IP, SC_JANELA,
# SC_ALVO, SC_MARGEM, SC_PROXY, SC_CHAVE (e SC_CONTROLO=1 para já controlar). Com SC_TOKEN presente não há perguntas.
AUTO=""
if [ -n "$SC_TOKEN" ]; then
  AUTO=1
  setk tessie_token "$SC_TOKEN"
  [ -n "$SC_VIN" ] && setk vin "$SC_VIN"
  [ -n "$SC_IP" ] && setk inversor "$SC_IP"
  [ -n "$SC_JANELA" ] && setk janela "$SC_JANELA"
  [ -n "$SC_ALVO" ] && setk alvo_pct "$SC_ALVO"
  [ -n "$SC_MARGEM" ] && setk margem "$SC_MARGEM"
  [ -n "$SC_AMPS" ] && setk amps_max "$SC_AMPS"
  [ -n "$SC_PROXY" ] && setk proxy "$SC_PROXY"
  [ -n "$SC_CHAVE" ] && setk chave "$SC_CHAVE"
  echo "Parâmetros recebidos da app: sem perguntas."
fi
if [ -z "$AUTO" ]; then
echo ""
echo "Responde a cada pergunta (Enter mantém o valor entre parênteses rectos)."
# 1) Tessie
cur=$(getk tessie_token)
if [ -n "$cur" ]; then echo "Token da Tessie: já guardado (Enter para manter)"; else echo "Token da Tessie (tessie.com › Settings › API) — o mesmo da app SolarCharge"; fi
printf "Token: "; stty -echo 2>/dev/null; read T </dev/tty; stty echo 2>/dev/null; echo ""
T=$(echo "$T" | tr -d ' \r'); [ -n "$T" ] && setk tessie_token "$T"
# 2) VIN (tenta descobri-lo sozinho pela Tessie)
V=$(getk vin)
if [ -z "$V" ]; then
  V=$(python3 - "$CONF" <<'PYEOF' 2>/dev/null
import json, sys, urllib.request
tok = ""
for l in open(sys.argv[1], encoding="utf-8"):
    if l.startswith("tessie_token="): tok = l.split("=", 1)[1].strip()
r = urllib.request.urlopen(urllib.request.Request("https://api.tessie.com/vehicles?only_active=true", headers={"Authorization": "Bearer " + tok}), timeout=20)
v = json.loads(r.read().decode()).get("results", [])
if len(v) == 1: print(v[0]["vin"])
PYEOF
)
  [ -n "$V" ] && { echo "VIN encontrado na Tessie: $V"; setk vin "$V"; }
fi
ask vin "VIN do carro"
# 3) inversor, horário, corrente
ask inversor "Endereço IP do inversor Growatt (o mesmo da app)" "192.168.1.71"
ask janela "Horário solar (HH:MM-HH:MM)" "09:00-18:00"
ask amps_max "Corrente máxima do carregador (A)" "32"
fi
# 4) relay do Cockpit: por omissão, o mesmo Worker e chave do serviço do YouTube
if [ -s /etc/cockpit-yt.conf ]; then
  [ -z "$(getk proxy)" ] && setk proxy "$(sed -n 's/^proxy=//p' /etc/cockpit-yt.conf | tail -n 1)"
  [ -z "$(getk chave)" ] && setk chave "$(sed -n 's/^chave=//p' /etc/cockpit-yt.conf | tail -n 1)"
fi
if [ -z "$AUTO" ]; then
ask proxy "Endereço do Worker do Cockpit (para ver o estado no Cockpit)"
ask chave "Chave do Cockpit (a mesma da app; vazio se na app também está vazia)"
fi
chmod 600 "$CONF"
# 5) serviço
cat > /etc/init.d/solarcharge <<'EOT'
#!/bin/sh
# Cockpit · SolarCharge na box
PID=/var/run/solarcharge.pid
LOG=/tmp/solarcharge.log
CONF=/etc/solarcharge.conf
case "$1" in
  start) start-stop-daemon -S -b -m -p $PID -x /bin/sh -- -c "while :; do python3 -u /usr/lib/solarcharge/solarcharge_box.py >$LOG 2>&1; sleep 5; done" ;;
  stop) start-stop-daemon -K -p $PID >/dev/null 2>&1; rm -f $PID
        # mata também cópias antigas (o ciclo sh e o python), procurando em /proc: o «ps» da box pode não as mostrar
        for i in 1 2 3; do for d in /proc/[0-9]*; do grep -qs "solarcharge_box.py" "$d/cmdline" && kill "${d#/proc/}" 2>/dev/null; done; sleep 1; done ;;
  restart) $0 stop; sleep 1; $0 start ;;
  status) if [ -f $PID ] && kill -0 $(cat $PID) 2>/dev/null; then echo "a correr"; else echo "parado"; fi
          grep -q '^controlo=1' $CONF 2>/dev/null && echo "CONTROLO ATIVO: a box manda no carregamento" || echo "só observação: a box não envia comandos"
          cat /tmp/solarcharge-estado.json 2>/dev/null; echo; tail -n 15 $LOG 2>/dev/null ;;
  ativar) sed -i 's/^controlo=.*/controlo=1/' $CONF; echo "Controlo ativo. Na app SolarCharge o controlo passa a ficar parado quando a box responde." ;;
  observar) sed -i 's/^controlo=.*/controlo=0/' $CONF; echo "Só observação: a box deixou de enviar comandos." ;;
  teste) python3 /usr/lib/solarcharge/solarcharge_box.py teste ;;
  detetar) python3 /usr/lib/solarcharge/solarcharge_box.py detetar "$2" ;;
  *) echo "uso: $0 {start|stop|restart|status|ativar|observar|teste|detetar [gravar]}" ;;
esac
EOT
chmod 755 /etc/init.d/solarcharge
update-rc.d solarcharge defaults 99 >/dev/null 2>&1 || ln -sf ../init.d/solarcharge /etc/rc3.d/S99solarcharge
echo ""
echo "A testar a ligação ao inversor e ao carro…"
python3 "$D/solarcharge_box.py" teste
echo ""
# numa atualização sem SC_CONTROLO a box mantém quem comanda (não volta a «só observação»)
if [ -n "$AUTO" ]; then ans="$SC_CONTROLO"; [ -z "$ans" ] && ans="$(getk controlo)"; [ "$ans" = "1" ] && ans=s; else printf "Começar já a controlar o carro? (s/N): "; read ans </dev/tty; fi
case "$ans" in s|S|sim|SIM) setk controlo 1; echo "Controlo ATIVO. Desliga o controlo automático na app SolarCharge se ainda não a atualizaste." ;; *) setk controlo 0; echo "Só observação: a box calcula e regista o que faria, sem enviar comandos. Para passar ao controlo real:  /etc/init.d/solarcharge ativar" ;; esac
/etc/init.d/solarcharge restart
sleep 8
echo ""
tail -n 8 /tmp/solarcharge.log 2>/dev/null
echo ""
echo "Comandos úteis:  /etc/init.d/solarcharge status | ativar | observar | teste"
