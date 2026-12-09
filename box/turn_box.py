"""Servidor TURN (RFC 8656, só UDP) para o Cast do Cockpit, sem bibliotecas externas.

O telemóvel e o Tesla, ambos em dados móveis, não se conseguem ver diretamente: o vídeo do Cast
passa a ir telemóvel → box (casa) → Tesla, em vez do relay da Cloudflare.

Credenciais temporárias no formato «TURN REST»: utilizador = "<expira>:cockpit",
palavra-passe = base64(HMAC-SHA1(segredo, utilizador)). O segredo é derivado da chave do Cockpit.
No router: UDP 3478 e UDP 49160–49200 encaminhados para a box.
"""
import base64, binascii, hashlib, hmac, os, selectors, socket, struct, threading, time

MAGIC = 0x2112A442
REALM = b"cockpit"
SOFTWARE = b"cockpit-box-turn"
PORT = 3478
RELAY_MIN, RELAY_MAX = 49160, 49200
LIFETIME = 600
PERM_LIFE = 300

# métodos
BINDING, ALLOCATE, REFRESH, SEND, DATA, CREATE_PERM, CHANNEL_BIND = 0x001, 0x003, 0x004, 0x006, 0x007, 0x008, 0x009
# classes
REQ, IND, OK, ERR = 0, 1, 2, 3
# atributos
A_USERNAME, A_MI, A_ERROR, A_CHANNEL, A_LIFETIME, A_XPEER, A_DATA, A_REALM, A_NONCE = 0x0006, 0x0008, 0x0009, 0x000C, 0x000D, 0x0012, 0x0013, 0x0014, 0x0015
A_XRELAYED, A_REQ_TRANSPORT, A_XMAPPED, A_SOFTWARE, A_FINGERPRINT = 0x0016, 0x0019, 0x0020, 0x8022, 0x8028


def turn_secret(chave):
    return hashlib.sha256(("cockpit-turn|" + (chave or "")).encode()).digest()


def credentials(chave, ttl=86400):
    user = "%d:cockpit" % (int(time.time()) + ttl)
    pw = base64.b64encode(hmac.new(turn_secret(chave), user.encode(), hashlib.sha1).digest()).decode()
    return user, pw


def msg_type(method, cls):
    return (method & 0x000F) | ((method & 0x0070) << 1) | ((method & 0x0F80) << 2) | ((cls & 1) << 4) | ((cls & 2) << 7)


def split_type(t):
    method = (t & 0x000F) | ((t & 0x00E0) >> 1) | ((t & 0x3E00) >> 2)
    cls = ((t >> 4) & 1) | ((t >> 7) & 2)
    return method, cls


def parse(buf):
    """Devolve (método, classe, tid, [(tipo, valor, início_do_atributo)]) ou None."""
    if len(buf) < 20 or buf[0] & 0xC0: return None
    t, ln, mc = struct.unpack_from("!HHI", buf, 0)
    if mc != MAGIC or ln + 20 > len(buf) or ln % 4: return None
    tid = buf[8:20]
    attrs, i = [], 20
    while i + 4 <= 20 + ln:
        at, al = struct.unpack_from("!HH", buf, i)
        attrs.append((at, buf[i + 4:i + 4 + al], i))
        i += 4 + al + ((4 - al % 4) % 4)
    m, c = split_type(t)
    return m, c, tid, attrs


def xaddr(ip, port, tid):
    """XOR-*-ADDRESS (IPv4)."""
    p = port ^ (MAGIC >> 16)
    a = struct.unpack("!I", socket.inet_aton(ip))[0] ^ MAGIC
    return struct.pack("!BBHI", 0, 1, p, a)


def unxaddr(v):
    if len(v) < 8 or v[1] != 1: return None
    p, a = struct.unpack_from("!HI", v, 2)
    return socket.inet_ntoa(struct.pack("!I", a ^ MAGIC)), p ^ (MAGIC >> 16)


def attr(t, v):
    return struct.pack("!HH", t, len(v)) + v + b"\0" * ((4 - len(v) % 4) % 4)


def build(method, cls, tid, attrs, key=None):
    body = b"".join(attr(t, v) for t, v in attrs) + attr(A_SOFTWARE, SOFTWARE)
    t = msg_type(method, cls)
    if key is not None:   # MESSAGE-INTEGRITY: o comprimento no cabeçalho já conta com ele
        hdr = struct.pack("!HHI", t, len(body) + 24, MAGIC) + tid
        mi = hmac.new(key, hdr + body, hashlib.sha1).digest()
        body += attr(A_MI, mi)
    hdr = struct.pack("!HHI", t, len(body) + 8, MAGIC) + tid
    fp = (binascii.crc32(hdr + body) & 0xFFFFFFFF) ^ 0x5354554E
    body += attr(A_FINGERPRINT, struct.pack("!I", fp))
    return struct.pack("!HHI", t, len(body), MAGIC) + tid + body


def check_mi(buf, mi_pos, key):
    """Verifica o MESSAGE-INTEGRITY de um pedido (o comprimento é ajustado até ao fim do MI)."""
    t = buf[0:2]
    ln = mi_pos - 20 + 24
    data = t + struct.pack("!H", ln) + buf[4:mi_pos]
    return hmac.compare_digest(hmac.new(key, data, hashlib.sha1).digest(), buf[mi_pos + 4:mi_pos + 24])


class Alloc:
    def __init__(self, client, sock, port, user, key):
        self.client, self.sock, self.port, self.user, self.key = client, sock, port, user, key
        self.expires = time.time() + LIFETIME
        self.perms = {}        # ip do par -> expira
        self.ch2peer, self.peer2ch = {}, {}


class TurnServer:
    def __init__(self, chave, public_host, log=print, port=PORT):
        self.secret = turn_secret(chave)
        self.public_host, self.log, self.port = public_host, log, port
        self.public_ip = None
        self.allocs = {}       # cliente (ip, porta) -> Alloc
        self.by_port = {}      # porta de relay -> Alloc
        self.nonce_key = os.urandom(16)
        self.sel = selectors.DefaultSelector()
        self.seen = {}         # diagnóstico: último registo por IP de origem
        self.lock = threading.Lock()

    # ---------------------------------------------------------------- credenciais
    def nonce(self):
        ts = int(time.time()) // 3600
        return ("%x-" % ts).encode() + hmac.new(self.nonce_key, str(ts).encode(), hashlib.sha1).hexdigest()[:16].encode()

    def nonce_ok(self, n):
        for d in (0, 1):
            ts = int(time.time()) // 3600 - d
            if n == ("%x-" % ts).encode() + hmac.new(self.nonce_key, str(ts).encode(), hashlib.sha1).hexdigest()[:16].encode():
                return True
        return False

    def user_key(self, user):
        try:
            exp = int(user.split(b":", 1)[0])
        except Exception:
            return None
        if exp < time.time(): return None
        pw = base64.b64encode(hmac.new(self.secret, user, hashlib.sha1).digest())
        return hashlib.md5(user + b":" + REALM + b":" + pw).digest()

    # ---------------------------------------------------------------- ciclo
    def resolve_public(self):
        try:
            ip = socket.gethostbyname(self.public_host)
            if ip != self.public_ip:
                self.public_ip = ip
                self.log("turn: endereço público %s (%s)" % (ip, self.public_host))
        except Exception as e:
            self.log("turn: não consegui resolver %s: %s" % (self.public_host, e))

    def serve_forever(self):
        self.main = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self.main.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.main.bind(("0.0.0.0", self.port))
        self.main.setblocking(False)
        self.sel.register(self.main, selectors.EVENT_READ, None)
        self.resolve_public()
        self.log("turn: a escutar em UDP %d (relay %d–%d)" % (self.port, RELAY_MIN, RELAY_MAX))
        last_tidy = last_dns = time.time()
        while True:
            for k, _ in self.sel.select(1.0):
                s, a = k.fileobj, k.data
                try:
                    buf, src = s.recvfrom(65535)
                except (BlockingIOError, InterruptedError):
                    continue
                except OSError:
                    continue
                try:
                    if a is None: self.on_client(buf, src)
                    else: self.on_peer(a, buf, src)
                except Exception as e:
                    self.log("turn: erro: %s" % e)
            now = time.time()
            if now - last_tidy > 10: last_tidy = now; self.tidy()
            if now - last_dns > 300: last_dns = now; self.resolve_public()

    def tidy(self):
        now = time.time()
        for cl, a in list(self.allocs.items()):
            if a.expires < now: self.free(a)
            else:
                for ip, ex in list(a.perms.items()):
                    if ex < now: del a.perms[ip]

    def free(self, a):
        self.allocs.pop(a.client, None); self.by_port.pop(a.port, None)
        try: self.sel.unregister(a.sock)
        except Exception: pass
        try: a.sock.close()
        except Exception: pass

    def sendc(self, data, client):
        try: self.main.sendto(data, client)
        except OSError: pass

    # ---------------------------------------------------------------- do par para o cliente
    def on_peer(self, a, buf, src):
        self.deliver(a, buf, src)

    def deliver(self, a, buf, src):
        ip, port = src
        if a.perms.get(ip, 0) < time.time(): return
        ch = a.peer2ch.get(src)
        if ch is not None:
            self.sendc(struct.pack("!HH", ch, len(buf)) + buf, a.client)
        else:
            self.sendc(build(DATA, IND, os.urandom(12), [(A_XPEER, xaddr(ip, port, None)), (A_DATA, buf)]), a.client)

    def relay_out(self, a, peer, data):
        """Do cliente para o par. Se o par é outra alocação desta box (o telemóvel e o Tesla ambos aqui),
        entrega por dentro: o router da MEO pode não fazer «hairpin» para o próprio IP público."""
        ip, port = peer
        if ip == self.public_ip and port in self.by_port:
            self.deliver(self.by_port[port], data, (self.public_ip, a.port))
            return
        try: a.sock.sendto(data, peer)
        except OSError: pass

    # ---------------------------------------------------------------- do cliente
    def on_client(self, buf, src):
        if not buf: return
        now = time.time()
        if now - self.seen.get(src[0], 0) > 60:   # diagnóstico: mostra quem chega à porta 3478 (no máximo 1 linha/min por IP)
            self.seen[src[0]] = now
            if len(self.seen) > 200: self.seen.clear()
            self.log("turn: pedido de %s:%d (%d bytes)" % (src[0], src[1], len(buf)))
        if 0x40 <= buf[0] <= 0x7F:   # ChannelData
            if len(buf) < 4: return
            ch, ln = struct.unpack_from("!HH", buf, 0)
            a = self.allocs.get(src)
            if not a: return
            peer = a.ch2peer.get(ch)
            if peer: self.relay_out(a, peer, buf[4:4 + ln])
            return
        p = parse(buf)
        if not p: return
        method, cls, tid, attrs = p
        A = {}
        mi_pos = None
        for t, v, pos in attrs:
            if t == A_MI and mi_pos is None: mi_pos = pos
            if mi_pos is None or t == A_MI: A.setdefault(t, v)
        if method == BINDING and cls == REQ:
            return self.sendc(build(BINDING, OK, tid, [(A_XMAPPED, xaddr(src[0], src[1], tid))]), src)
        if method == SEND and cls == IND:
            a = self.allocs.get(src)
            if not a or A_XPEER not in A or A_DATA not in A: return
            peer = unxaddr(A[A_XPEER])
            if peer and a.perms.get(peer[0], 0) >= time.time(): self.relay_out(a, peer, A[A_DATA])
            return
        if cls != REQ: return
        # autenticação de longo prazo
        user = A.get(A_USERNAME)
        key = self.user_key(user) if user else None
        if mi_pos is None or not user or A.get(A_REALM) != REALM or not self.nonce_ok(A.get(A_NONCE, b"")) or not key or not check_mi(buf, mi_pos, key):
            stale = mi_pos is not None and user and A.get(A_NONCE) and not self.nonce_ok(A.get(A_NONCE, b""))
            code = 438 if stale else 401
            return self.sendc(build(method, ERR, tid, [(A_ERROR, struct.pack("!HBB", 0, code // 100, code % 100) + (b"Stale Nonce" if stale else b"Unauthorized")),
                                                        (A_REALM, REALM), (A_NONCE, self.nonce())]), src)
        if method == ALLOCATE: return self.allocate(src, tid, A, user, key)
        a = self.allocs.get(src)
        if not a:
            return self.sendc(build(method, ERR, tid, [(A_ERROR, struct.pack("!HBB", 0, 4, 37) + b"Allocation Mismatch")], key), src)
        if method == REFRESH:
            life = LIFETIME
            if A_LIFETIME in A: life = min(struct.unpack("!I", A[A_LIFETIME][:4])[0], 3600)
            if life == 0:
                self.free(a)
            else:
                a.expires = time.time() + life
            return self.sendc(build(REFRESH, OK, tid, [(A_LIFETIME, struct.pack("!I", life))], key), src)
        if method == CREATE_PERM:
            for t, v, pos in attrs:
                if t == A_XPEER:
                    peer = unxaddr(v)
                    if peer: a.perms[peer[0]] = time.time() + PERM_LIFE
            return self.sendc(build(CREATE_PERM, OK, tid, [], key), src)
        if method == CHANNEL_BIND:
            ch = struct.unpack("!H", A.get(A_CHANNEL, b"\0\0")[:2])[0]
            peer = unxaddr(A.get(A_XPEER, b""))
            if not (0x4000 <= ch <= 0x7FFF) or not peer:
                return self.sendc(build(CHANNEL_BIND, ERR, tid, [(A_ERROR, struct.pack("!HBB", 0, 4, 0) + b"Bad Request")], key), src)
            old = a.ch2peer.get(ch)
            if old and old != peer:
                return self.sendc(build(CHANNEL_BIND, ERR, tid, [(A_ERROR, struct.pack("!HBB", 0, 4, 0) + b"Bad Request")], key), src)
            a.ch2peer[ch] = peer; a.peer2ch[peer] = ch
            a.perms[peer[0]] = time.time() + PERM_LIFE
            return self.sendc(build(CHANNEL_BIND, OK, tid, [], key), src)
        return self.sendc(build(method, ERR, tid, [(A_ERROR, struct.pack("!HBB", 0, 4, 0) + b"Bad Request")], key), src)

    def allocate(self, src, tid, A, user, key):
        old = self.allocs.get(src)
        if old:   # repetição do mesmo pedido: devolve o mesmo
            return self.sendc(build(ALLOCATE, OK, tid, [(A_XRELAYED, xaddr(self.public_ip or "0.0.0.0", old.port, tid)), (A_XMAPPED, xaddr(src[0], src[1], tid)),
                                                        (A_LIFETIME, struct.pack("!I", LIFETIME))], key), src)
        rt = A.get(A_REQ_TRANSPORT, b"")
        if not rt or rt[0] != 17:
            return self.sendc(build(ALLOCATE, ERR, tid, [(A_ERROR, struct.pack("!HBB", 0, 4, 42) + b"Unsupported Transport Protocol")], key), src)
        if not self.public_ip: self.resolve_public()
        sock = port = None
        for p in range(RELAY_MIN, RELAY_MAX + 1):
            if p in self.by_port: continue
            s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            try:
                s.bind(("0.0.0.0", p)); sock, port = s, p; break
            except OSError:
                s.close()
        if not sock:
            return self.sendc(build(ALLOCATE, ERR, tid, [(A_ERROR, struct.pack("!HBB", 0, 5, 8) + b"Insufficient Capacity")], key), src)
        sock.setblocking(False)
        try: sock.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 1 << 20)
        except OSError: pass
        a = Alloc(src, sock, port, user, key)
        self.allocs[src] = a; self.by_port[port] = a
        self.sel.register(sock, selectors.EVENT_READ, a)
        self.log("turn: nova ligação %s:%d → relay %s:%d" % (src[0], src[1], self.public_ip, port))
        return self.sendc(build(ALLOCATE, OK, tid, [(A_XRELAYED, xaddr(self.public_ip or "0.0.0.0", port, tid)), (A_XMAPPED, xaddr(src[0], src[1], tid)),
                                                    (A_LIFETIME, struct.pack("!I", LIFETIME))], key), src)


def start(chave, public_host, log=print):
    srv = TurnServer(chave, public_host, log)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv
