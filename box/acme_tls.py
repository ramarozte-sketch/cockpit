"""Certificado Let's Encrypt para a box, sem bibliotecas externas.

Usa o desafio TLS-ALPN-01 na porta 443, por isso não precisa da porta 80
(o enigma2 ocupa o 80 em loopback). Só usa Python 3 (stdlib) e o binário openssl.
"""
import base64, datetime, hashlib, json, os, shutil, socket, ssl, subprocess, tempfile, threading, time
import urllib.request, urllib.error

OPENSSL = "/usr/bin/openssl"
DIR_PROD = "https://acme-v02.api.letsencrypt.org/directory"
DIR_STAGING = "https://acme-staging-v02.api.letsencrypt.org/directory"
CERT_DIR = "/etc/cockpit-yt-cert"
ACCOUNT_KEY = CERT_DIR + "/account.key"
FULLCHAIN = CERT_DIR + "/fullchain.pem"
PRIVKEY = CERT_DIR + "/privkey.pem"
DOMAIN_FILE = CERT_DIR + "/dominio.txt"
ACME_OID = "1.3.6.1.5.5.7.1.31"   # id-pe-acmeIdentifier
RENOVAR_DIAS = 30


def b64u(data):
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _ossl(args, entrada=None):
    r = subprocess.run([OPENSSL] + args, input=entrada, capture_output=True)
    if r.returncode != 0:
        raise RuntimeError("openssl: " + r.stderr.decode(errors="replace")[-300:])
    return r.stdout


def _ec_key(caminho):
    if not os.path.exists(caminho):
        _ossl(["ecparam", "-name", "prime256v1", "-genkey", "-noout", "-out", caminho])
        os.chmod(caminho, 0o600)
    return caminho


def _jwk(chave):
    der = _ossl(["ec", "-in", chave, "-pubout", "-outform", "DER"])
    ponto = der[-65:]          # 04 || x || y
    return {"crv": "P-256", "kty": "EC", "x": b64u(ponto[1:33]), "y": b64u(ponto[33:65])}


def _assinar(chave, dados):
    """ES256: converte a assinatura DER do openssl para r||s de 64 bytes."""
    der = _ossl(["dgst", "-sha256", "-sign", chave], dados)
    i = 2
    rl = der[i + 1]
    r = der[i + 2:i + 2 + rl]
    j = i + 2 + rl
    sl = der[j + 1]
    s = der[j + 2:j + 2 + sl]
    return r.lstrip(b"\0").rjust(32, b"\0") + s.lstrip(b"\0").rjust(32, b"\0")


def _gravar(caminho, dados, modo=0o644):
    tmp = caminho + ".new"
    with open(tmp, "wb") as f:
        f.write(dados)
    os.chmod(tmp, modo)
    os.replace(tmp, caminho)


def dias_restantes(pem):
    """Dias até expirar o certificado; -1 se não existir ou não ler."""
    if not os.path.exists(pem):
        return -1
    try:
        fim_txt = _ossl(["x509", "-in", pem, "-noout", "-enddate"]).decode().strip().split("=", 1)[1]
        fim = datetime.datetime.strptime(fim_txt, "%b %d %H:%M:%S %Y %Z")
    except Exception:
        return -1
    return (fim - datetime.datetime.utcnow()).days


def precisa(dominio):
    """Há certificado válido para este domínio com margem suficiente?"""
    try:
        if open(DOMAIN_FILE).read().strip() != dominio:
            return True
    except OSError:
        return True
    return dias_restantes(FULLCHAIN) <= RENOVAR_DIAS


class Acme:
    def __init__(self, diretorio, chave):
        self.chave = chave
        self.kid = None
        self.nonce = None
        self.jwk = _jwk(chave)
        with urllib.request.urlopen(diretorio, timeout=30) as r:
            self.d = json.loads(r.read())

    def _novo_nonce(self):
        req = urllib.request.Request(self.d["newNonce"], method="HEAD")
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.headers["Replay-Nonce"]

    def pedir(self, url, payload):
        """POST JWS. payload None = POST-as-GET. Devolve (corpo, cabeçalhos)."""
        for tentativa in range(2):
            prot = {"alg": "ES256", "nonce": self.nonce or self._novo_nonce(), "url": url}
            if self.kid:
                prot["kid"] = self.kid
            else:
                prot["jwk"] = self.jwk
            p = b64u(json.dumps(prot).encode())
            pl = "" if payload is None else b64u(json.dumps(payload).encode())
            assinatura = b64u(_assinar(self.chave, (p + "." + pl).encode()))
            corpo = json.dumps({"protected": p, "payload": pl, "signature": assinatura}).encode()
            req = urllib.request.Request(url, data=corpo, method="POST",
                                         headers={"Content-Type": "application/jose+json"})
            try:
                with urllib.request.urlopen(req, timeout=30) as r:
                    self.nonce = r.headers.get("Replay-Nonce")
                    return r.read(), r.headers
            except urllib.error.HTTPError as e:
                self.nonce = e.headers.get("Replay-Nonce")
                texto = e.read()[:300]
                if b"badNonce" in texto and tentativa == 0:
                    continue
                raise RuntimeError("ACME %s: %s" % (e.code, texto.decode(errors="replace")))

    def thumbprint(self):
        canon = json.dumps(self.jwk, sort_keys=True, separators=(",", ":"))
        return b64u(hashlib.sha256(canon.encode()).digest())

    def registar(self, email=""):
        pl = {"termsOfServiceAgreed": True}
        if email:
            pl["contact"] = ["mailto:" + email]
        _, h = self.pedir(self.d["newAccount"], pl)
        self.kid = h["Location"]

    def esperar(self, url, ok=("valid",), tentativas=45):
        for _ in range(tentativas):
            j = json.loads(self.pedir(url, None)[0])
            if j.get("status") in ok:
                return j
            if j.get("status") == "invalid":
                raise RuntimeError("ACME recusou: " + json.dumps(j)[:300])
            time.sleep(2)
        raise RuntimeError("ACME: tempo esgotado em " + url)


def _cert_desafio(dominio, digest_hex, pasta):
    crt = os.path.join(pasta, "ch.crt")
    key = os.path.join(pasta, "ch.key")
    ext = "%s=critical,DER:0420%s" % (ACME_OID, digest_hex)
    _ossl(["req", "-x509", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes",
           "-keyout", key, "-out", crt, "-days", "2", "-subj", "/CN=" + dominio,
           "-addext", "subjectAltName=DNS:" + dominio, "-addext", ext])
    return crt, key


class _AlpnServer:
    """Responde só às ligações ALPN acme-tls/1 durante a validação."""

    def __init__(self, porta, crt, key):
        self.porta = porta
        self.ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        self.ctx.load_cert_chain(crt, key)
        self.ctx.set_alpn_protocols(["acme-tls/1"])
        self.parar_ev = threading.Event()

    def iniciar(self):
        self.ls = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        self.ls.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        self.ls.bind(("0.0.0.0", self.porta))
        self.ls.listen(16)
        self.ls.settimeout(1)
        self.th = threading.Thread(target=self._correr, daemon=True)
        self.th.start()

    def _correr(self):
        while not self.parar_ev.is_set():
            try:
                raw, _ = self.ls.accept()
            except socket.timeout:
                continue
            except OSError:
                break
            try:
                raw.settimeout(10)
                self.ctx.wrap_socket(raw, server_side=True).close()
            except Exception:
                try:
                    raw.close()
                except Exception:
                    pass

    def parar(self):
        self.parar_ev.set()
        self.th.join(3)
        try:
            self.ls.close()
        except OSError:
            pass


def obter(dominio, email="", staging=False, log=print):
    """Pede (ou renova) o certificado. Requer a porta 443 livre e encaminhada no router."""
    os.makedirs(CERT_DIR, mode=0o700, exist_ok=True)
    _ec_key(ACCOUNT_KEY)
    ac = Acme(DIR_STAGING if staging else DIR_PROD, ACCOUNT_KEY)
    ac.registar(email)
    log("https: a pedir certificado para %s" % dominio)

    body, h = ac.pedir(ac.d["newOrder"], {"identifiers": [{"type": "dns", "value": dominio}]})
    ordem = json.loads(body)
    ordem_url = h["Location"]
    authz_url = ordem["authorizations"][0]
    autorizacao = json.loads(ac.pedir(authz_url, None)[0])
    desafio = next(x for x in autorizacao["challenges"] if x["type"] == "tls-alpn-01")
    chave_auth = desafio["token"] + "." + ac.thumbprint()
    digest = hashlib.sha256(chave_auth.encode()).hexdigest()

    tmp = tempfile.mkdtemp(prefix="acme-", dir="/tmp")
    try:
        crt, key = _cert_desafio(dominio, digest, tmp)
        srv = _AlpnServer(443, crt, key)
        srv.iniciar()
        try:
            ac.pedir(desafio["url"], {})
            ac.esperar(authz_url)
        finally:
            srv.parar()
        log("https: domínio validado")

        dom_key = os.path.join(tmp, "dominio.key")
        csr = os.path.join(tmp, "pedido.der")
        _ossl(["req", "-new", "-newkey", "ec", "-pkeyopt", "ec_paramgen_curve:prime256v1", "-nodes",
               "-keyout", dom_key, "-subj", "/CN=" + dominio,
               "-addext", "subjectAltName=DNS:" + dominio, "-outform", "DER", "-out", csr])
        with open(csr, "rb") as f:
            ac.pedir(ordem["finalize"], {"csr": b64u(f.read())})
        ordem = ac.esperar(ordem_url)
        cadeia = ac.pedir(ordem["certificate"], None)[0]
        _gravar(FULLCHAIN, cadeia)
        with open(dom_key, "rb") as f:
            _gravar(PRIVKEY, f.read(), 0o600)
        _gravar(DOMAIN_FILE, dominio.encode())
        log("https: certificado novo gravado (%d dias)" % dias_restantes(FULLCHAIN))
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    return True
