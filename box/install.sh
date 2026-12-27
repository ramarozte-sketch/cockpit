#!/bin/sh
# Cockpit · YouTube na box Enigma2 — instalação
# Na box (SSH/telnet):  wget -qO- https://raw.githubusercontent.com/ramarozte-sketch/cockpit/main/box/install.sh | sh
URL=${COCKPIT_URL:-https://raw.githubusercontent.com/ramarozte-sketch/cockpit/main/box}   # a app Cockpit TV passa o endereço do último commit (evita a cache de ~5 min do GitHub)
D=/usr/lib/cockpit-yt
CONF=/etc/cockpit-yt.conf
echo "== Cockpit · YouTube na box =="
command -v python3 >/dev/null 2>&1 || { echo "Esta box não tem Python 3 (é precisa uma imagem OpenPLi/OpenATV recente)."; exit 1; }
dl() { wget -q -O "$2" "$1" 2>/dev/null || curl -fsSL -o "$2" "$1" 2>/dev/null || python3 -c "import urllib.request,sys;urllib.request.urlretrieve(sys.argv[1],sys.argv[2])" "$1" "$2"; }
if ! python3 -c "import ssl, json, hashlib, urllib.request, threading" 2>/dev/null; then
  echo "A instalar módulos do Python que faltam…"
  opkg update >/dev/null 2>&1
  opkg install python3-json python3-netclient python3-crypt python3-codecs python3-threading python3-compression >/dev/null 2>&1
fi
[ -n "$(ls /etc/ssl/certs 2>/dev/null)" ] || opkg install ca-certificates >/dev/null 2>&1
mkdir -p "$D"
VA=$(sed -n 's/^VERSION = "\(.*\)"/\1/p' "$D/cockpit_yt_box.py" 2>/dev/null)
dl "$URL/cockpit_yt_box.py" "$D/cockpit_yt_box.py.new" && [ -s "$D/cockpit_yt_box.py.new" ] && mv "$D/cockpit_yt_box.py.new" "$D/cockpit_yt_box.py" || { echo "Não consegui descarregar o programa."; exit 1; }
VN=$(sed -n 's/^VERSION = "\(.*\)"/\1/p' "$D/cockpit_yt_box.py")
echo "A instalar a versão ${VN:-?}${VA:+ (estava a $VA)}"
dl "$URL/turn_box.py" "$D/turn_box.py.new" && [ -s "$D/turn_box.py.new" ] && mv "$D/turn_box.py.new" "$D/turn_box.py" || echo "Aviso: não consegui descarregar o servidor TURN do Cast."
dl "$URL/acme_tls.py" "$D/acme_tls.py.new" && [ -s "$D/acme_tls.py.new" ] && mv "$D/acme_tls.py.new" "$D/acme_tls.py" || { echo "Não consegui descarregar o módulo de certificados."; exit 1; }
# pede sempre os parâmetros (na reinstalação mostra os atuais: Enter mantém-nos)
OP=""; OK=""
[ -s "$CONF" ] && { OP=$(sed -n 's/^proxy=//p' "$CONF"); OK=$(sed -n 's/^chave=//p' "$CONF"); }
P="$OP"; K="$OK"
if [ -n "$OP" ] && [ -n "$OK" ] && [ "$1" != "config" ]; then
  echo "Configuração mantida (Worker $OP e a chave guardada). Para a mudar: wget -qO- $URL/install.sh | sh -s config"
else
echo ""
echo "Endereço do Worker do Cockpit (o mesmo da app Cockpit Cast), ex.: https://cockpit-proxy.aminhaconta.workers.dev"
[ -n "$OP" ] && echo "Atual: $OP  (Enter para manter)"
printf "Endereço: "; read P </dev/tty
P=$(echo "$P" | tr -d ' \r')
case "$P" in https://*.workers.dev|https://*.workers.dev/) ;; "") P="$OP" ;; *) echo "Isso não parece um endereço https://….workers.dev: fica o anterior."; P="$OP" ;; esac
echo "Chave do Cockpit (a mesma da app; vazio se na app também está vazia)"
[ -n "$OK" ] && echo "Já há uma chave guardada (Enter para manter; escreve - para a apagar)"
printf "Chave: "; read K </dev/tty
K=$(echo "$K" | tr -d '\r')
case "$K" in "") K="$OK" ;; "-") K="" ;; *" "*) echo "Isso parece um comando, não uma chave: fica a anterior."; K="$OK" ;; esac
fi
case "$P" in https://*.workers.dev|https://*.workers.dev/) ;; *) echo "Aviso: falta o endereço do Worker (https://….workers.dev); corre de novo com: sh -s config";; esac
OC=$(sed -n 's/^codigo=//p' "$CONF" 2>/dev/null)
[ -z "$OC" ] && OC=$(head -c 64 /dev/urandom | tr -dc 'A-HJ-NP-Z2-9' | head -c 6)
OD=$(sed -n 's/^pasta=//p' "$CONF" 2>/dev/null); [ -z "$OD" ] && OD=/media/hdd/Transferencias
OM=$(sed -n 's/^dominio=//p' "$CONF" 2>/dev/null); [ -z "$OM" ] && OM=ramaro.ddns.net
EXTRA=$(grep -vE '^(proxy|chave|codigo|pasta|porta|dominio)=' "$CONF" 2>/dev/null | grep '=')   # turn, acme, email, aviso…: mantêm-se
printf "proxy=%s\nchave=%s\ncodigo=%s\npasta=%s\nporta=8099\ndominio=%s\n" "$P" "$K" "$OC" "$OD" "$OM" > "$CONF.new"
[ -n "$EXTRA" ] && echo "$EXTRA" >> "$CONF.new"
if [ -n "$COCKPIT_AVISO" ]; then grep -v '^aviso=' "$CONF.new" > "$CONF.tmp"; echo "aviso=$COCKPIT_AVISO" >> "$CONF.tmp"; mv "$CONF.tmp" "$CONF.new"; fi
mv "$CONF.new" "$CONF"; chmod 600 "$CONF"
cat > /etc/init.d/cockpit-yt <<'EOT'
#!/bin/sh
# Cockpit · YouTube na box
PID=/var/run/cockpit-yt.pid
LOG=/tmp/cockpit-yt.log
# processos do serviço (ciclos vigilantes e Python), lidos de /proc: o «ps» da busybox corta as linhas compridas
pids() { for d in /proc/[0-9]*; do cat $d/cmdline 2>/dev/null | tr '\0' ' ' | grep -q '[c]ockpit_yt_box\.py' && echo ${d#/proc/}; done; }
case "$1" in
  start) PAS=$(sed -n 's/^pasta=//p' /etc/cockpit-yt.conf); M=$(echo "$PAS" | cut -d/ -f1-3)
         case "$M" in /media/*) for i in $(seq 1 30); do grep -q " $M " /proc/mounts && break; sleep 2; done ;; esac
         [ -n "$(pids)" ] && $0 stop
         # vigilante: se o Python cair (ou sair pelo vigia interno), volta a arrancar ao fim de 5 s;
         # o ciclo só continua enquanto for ele o registado em $PID (um ciclo antigo que tenha ficado para trás termina sozinho)
         start-stop-daemon -S -b -m -p $PID -x /bin/sh -- -c "while [ \"\$(cat $PID 2>/dev/null)\" = \"\$\$\" ]; do python3 -u /usr/lib/cockpit-yt/cockpit_yt_box.py >>$LOG 2>&1; echo \"\$(date +%H:%M:%S) serviço saiu (código \$?); a arrancar de novo\" >>$LOG; sleep 5; done" ;;
  stop) rm -f $PID
        for p in $(pids); do kill $p 2>/dev/null; done
        for p in $(ps | grep '[f]fmpeg.*pipe:1' | awk '{print $1}'); do kill $p 2>/dev/null; done
        # espera que tudo saia mesmo (largando as portas 8099/443); se não sair, força
        for i in 1 2 3 4 5 6 7 8; do P=$(pids); [ -z "$P" ] && break; kill $P 2>/dev/null; sleep 1; done
        for p in $(pids); do kill -9 $p 2>/dev/null; done ;;
  restart) $0 stop; sleep 1; $0 start ;;
  status) N=$(pids | wc -l); if [ -f $PID ] && kill -0 $(cat $PID) 2>/dev/null; then echo "a correr ($N processos: deve ser 2)"; else echo "parado"; fi; tail -n 15 $LOG 2>/dev/null ;;
  *) echo "uso: $0 {start|stop|restart|status}" ;;
esac
EOT
chmod 755 /etc/init.d/cockpit-yt
update-rc.d cockpit-yt defaults 99 >/dev/null 2>&1 || ln -sf ../init.d/cockpit-yt /etc/rc3.d/S99cockpit-yt
/etc/init.d/cockpit-yt restart
sleep 4; if /etc/init.d/cockpit-yt status 2>/dev/null | grep -q "a correr"; then echo "Serviço a correr com a versão $VN."; else echo "ATENÇÃO: o serviço não arrancou. Vê: tail -n 20 /tmp/cockpit-yt.log"; fi
sleep 6
echo ""
tail -n 6 /tmp/cockpit-yt.log 2>/dev/null
echo ""
IP=$(ip -4 addr show 2>/dev/null | sed -n 's/.*inet \([0-9.]*\).*/\1/p' | grep -v '^127\.' | head -n 1)
echo "Disco da box para a app Cockpit TV (Definições › Transferências › Box Enigma2):"
echo "   Endereço: ${IP:-IP-da-box}    Código: $(sed -n 's/^codigo=//p' "$CONF")    Pasta: $(sed -n 's/^pasta=//p' "$CONF")"
echo ""
# SolarCharge na box (instalada à parte com install_solar.sh): atualiza o programa e põe o arranque com vigilante
if [ -n "$COCKPIT_REMOTO" ]; then :   # atualização pedida pela app: a SolarCharge fica como está (não tem regresso automático)
elif [ -f /etc/init.d/solarcharge ] && [ -d /usr/lib/solarcharge ]; then
  SA=$(sed -n 's/^VERSION = "\(.*\)"/\1/p' /usr/lib/solarcharge/solarcharge_box.py 2>/dev/null)
  dl "$URL/solarcharge_box.py" /usr/lib/solarcharge/solarcharge_box.py.new && [ -s /usr/lib/solarcharge/solarcharge_box.py.new ] && mv /usr/lib/solarcharge/solarcharge_box.py.new /usr/lib/solarcharge/solarcharge_box.py
  if ! grep -q "while :" /etc/init.d/solarcharge; then
    sed -i 's#-c "exec python3 -u /usr/lib/solarcharge/solarcharge_box.py >$LOG 2>&1"#-c "while :; do python3 -u /usr/lib/solarcharge/solarcharge_box.py >$LOG 2>\&1; sleep 5; done"#' /etc/init.d/solarcharge
    sed -i 's#^  stop) start-stop-daemon -K -p $PID >/dev/null 2>\&1; rm -f $PID ;;#  stop) start-stop-daemon -K -p $PID >/dev/null 2>\&1; rm -f $PID; for d in /proc/[0-9]*; do cat $d/cmdline 2>/dev/null | tr "\\0" " " | grep -q "[s]olarcharge_box\\.py" \&\& kill ${d\#/proc/}; done; sleep 1 ;;#' /etc/init.d/solarcharge
  fi
  /etc/init.d/solarcharge restart >/dev/null 2>&1
  SN=$(sed -n 's/^VERSION = "\(.*\)"/\1/p' /usr/lib/solarcharge/solarcharge_box.py 2>/dev/null)
  echo "SolarCharge na box: versão ${SN:-?}${SA:+ (estava a $SA)}, reiniciada."
else
  echo "SolarCharge na box: não está instalada (instala-se pela app SolarCharge › Box)."
fi
grep -q '^aviso=' "$CONF" && echo "Avisos no telemóvel (ntfy): ligados." || echo "Avisos no telemóvel (ntfy): desligados."
if tail -n 4 /tmp/cockpit-yt.log 2>/dev/null | grep -q "ligado ao relay"; then
  echo "Pronto: a box está ligada ao relay. No Cockpit, os vídeos do YouTube passam a vir da box (o telemóvel fica de reserva)."
else
  echo "Ainda não ligou ao relay (o acesso direto pelo ramaro.ddns.net funciona na mesma). Vê o estado com:  /etc/init.d/cockpit-yt status"
fi
