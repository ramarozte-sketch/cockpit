#!/bin/sh
# Cockpit · YouTube na box Enigma2 — instalação
# Na box (SSH/telnet):  wget -qO- https://raw.githubusercontent.com/ramarozte-sketch/cockpit/main/box/install.sh | sh
URL=https://raw.githubusercontent.com/ramarozte-sketch/cockpit/main/box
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
dl "$URL/cockpit_yt_box.py" "$D/cockpit_yt_box.py.new" && [ -s "$D/cockpit_yt_box.py.new" ] && mv "$D/cockpit_yt_box.py.new" "$D/cockpit_yt_box.py" || { echo "Não consegui descarregar o programa."; exit 1; }
if [ ! -s "$CONF" ] || [ "$1" = "reconfigurar" ]; then
  echo ""
  echo "Endereço do Worker do Cockpit (o mesmo da app Cockpit Cast), ex.: https://cockpit-proxy.aminhaconta.workers.dev"
  printf "Endereço: "; read P </dev/tty
  echo "Chave do Cockpit (a mesma da app; deixa vazio se na app também está vazia)"
  printf "Chave: "; read K </dev/tty
  printf "proxy=%s\nchave=%s\n" "$P" "$K" > "$CONF"; chmod 600 "$CONF"
fi
cat > /etc/init.d/cockpit-yt <<'EOT'
#!/bin/sh
# Cockpit · YouTube na box
PID=/var/run/cockpit-yt.pid
LOG=/tmp/cockpit-yt.log
case "$1" in
  start) start-stop-daemon -S -b -m -p $PID -x /bin/sh -- -c "exec python3 -u /usr/lib/cockpit-yt/cockpit_yt_box.py >>$LOG 2>&1" ;;
  stop) start-stop-daemon -K -p $PID >/dev/null 2>&1; rm -f $PID ;;
  restart) $0 stop; sleep 1; $0 start ;;
  status) if [ -f $PID ] && kill -0 $(cat $PID) 2>/dev/null; then echo "a correr"; else echo "parado"; fi; tail -n 15 $LOG 2>/dev/null ;;
  *) echo "uso: $0 {start|stop|restart|status}" ;;
esac
EOT
chmod 755 /etc/init.d/cockpit-yt
update-rc.d cockpit-yt defaults 99 >/dev/null 2>&1 || ln -sf ../init.d/cockpit-yt /etc/rc3.d/S99cockpit-yt
/etc/init.d/cockpit-yt restart
sleep 6
echo ""
tail -n 6 /tmp/cockpit-yt.log 2>/dev/null
echo ""
if grep -q "ligado ao relay" /tmp/cockpit-yt.log 2>/dev/null; then
  echo "Pronto: a box está ligada ao relay. No Cockpit, os vídeos do YouTube passam a vir da box (o telemóvel fica de reserva)."
else
  echo "Ainda não ligou ao relay. Vê o estado com:  /etc/init.d/cockpit-yt status"
fi
