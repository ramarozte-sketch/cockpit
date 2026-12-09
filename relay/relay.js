/* cockpit-relay — liga o Tesla ao telemóvel (app Cockpit Cast) através da Cloudflare, sem túneis de terceiros.
 *
 *  Telemóvel:  wss://cockpit-relay.<conta>.workers.dev/ws/<ID>?tok=<TOKEN>   (mantém a ligação aberta)
 *  Tesla:      https://cockpit-relay.<conta>.workers.dev/r/<ID>/<caminho>   (ex.: /r/ABC123/t/<TOKEN>/yh/…/master.m3u8)
 *
 *  Cada <ID> tem um Durable Object que guarda o WebSocket do telemóvel. Um pedido do Tesla segue pelo WebSocket como
 *  {id, m, p, h}; o telemóvel responde com tramas binárias [id:4][tipo:1][dados]: 1 = cabeçalho (JSON {s, h}),
 *  2 = bytes, 3 = fim, 4 = erro. O relay não guarda nada nem conhece a chave do Worker: o <ID> e o <TOKEN> saem da chave
 *  (calculados na app e no Cockpit) e é a app que valida o token em cada pedido. O primeiro telemóvel a ligar-se a um
 *  <ID> fixa o token desse <ID>; outro com token diferente é recusado.
 */
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Expose-Headers": "Content-Length, Content-Range, Content-Type, Accept-Ranges",
  "Access-Control-Max-Age": "86400",
};
const txt = (s, status = 200) => new Response(s, { status, headers: { "Content-Type": "text/plain; charset=utf-8", ...CORS } });

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
    const u = new URL(req.url);
    if (u.pathname === "/" || u.pathname === "") return txt("cockpit-relay a funcionar.");
    const m = u.pathname.match(/^\/(ws|r)\/([A-Z2-9]{6})(\/.*)?$/);
    if (!m) return txt("Caminho inválido.", 404);
    const stub = env.RELAY.get(env.RELAY.idFromName(m[2]));
    const inner = new URL("https://relay" + (m[1] === "ws" ? "/ws" : "/r" + (m[3] || "/")) + u.search);
    return stub.fetch(new Request(inner, req));
  },
};

export class Relay {
  constructor(state, env) {
    this.state = state;
    this.pend = new Map();
    this.seq = 0;
    // WebSocket em hibernação: enquanto não há vídeos a passar, o objeto dorme e não gasta "duração".
    // Antes ficava acordado 24 h por dia por cada ligação (box + telemóvel) e esgotava o limite gratuito
    // diário de 13 000 GB-s, e o relay passava a dar erro 1101 até à meia-noite UTC.
    // O "k" de manutenção da box é respondido pela própria Cloudflare sem acordar o objeto.
    try { state.setWebSocketAutoResponse(new WebSocketRequestResponsePair("k", "k")); } catch (e) {}
  }

  sock() { const a = this.state.getWebSockets(); return a.length ? a[a.length - 1] : null; }

  async fetch(req) {
    const u = new URL(req.url);
    if (u.pathname === "/ws") return this.phone(req, u);
    if (!this.sock()) return txt("O telemóvel não está ligado ao relay. Na app Cockpit Cast carrega em «Ligar YouTube para o Tesla».", 503);
    const path = u.pathname.slice(2) + u.search;   // tira o "/r"
    if (path === "/ping") return txt("ok");
    return this.forward(req, path);
  }

  async phone(req, u) {
    if (req.headers.get("Upgrade") !== "websocket") return txt("Esperava um WebSocket.", 426);
    const tok = u.searchParams.get("tok") || "";
    if (!/^[0-9a-f]{24}$/.test(tok)) return txt("Token inválido.", 400);
    const saved = await this.state.storage.get("tok");
    if (saved && saved !== tok) return txt("Este identificador pertence a outro telemóvel.", 403);
    if (!saved) await this.state.storage.put("tok", tok);
    const old = this.state.getWebSockets();
    if (old.length) { for (const o of old) { try { o.close(1000, "substituído"); } catch (e) {} } this.failAll(); }
    const [client, server] = Object.values(new WebSocketPair());
    this.state.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(ws, data) { if (ws === this.sock()) this.onMsg(data); }
  webSocketClose(ws) { if (!this.state.getWebSockets().some(o => o !== ws)) this.failAll(); }
  webSocketError(ws) { this.webSocketClose(ws); }

  failAll() {
    for (const p of this.pend.values()) { try { p.fail("o telemóvel desligou-se"); } catch (e) {} }
    this.pend.clear();
  }

  onMsg(data) {
    if (typeof data === "string") return;   // keepalive da app
    const b = new Uint8Array(data);
    if (b.length < 5) return;
    const id = (b[0] << 24 | b[1] << 16 | b[2] << 8 | b[3]) >>> 0, type = b[4], body = b.subarray(5);
    const p = this.pend.get(id);
    if (!p) return;
    if (type === 1) { let h = {}; try { h = JSON.parse(new TextDecoder().decode(body)); } catch (e) {} p.head(h); }
    else if (type === 2) p.data(body.slice());
    else if (type === 3) { p.end(); this.pend.delete(id); }
    else if (type === 4) { p.fail(new TextDecoder().decode(body)); this.pend.delete(id); }
  }

  forward(req, path) {
    const id = (this.seq = (this.seq + 1) >>> 0);
    const { readable, writable } = new TransformStream();
    const w = writable.getWriter();
    let answered = false;
    return new Promise(resolve => {
      const timer = setTimeout(() => { if (!answered) { answered = true; this.pend.delete(id); resolve(txt("O telemóvel não respondeu a tempo.", 504)); } }, 30000);
      this.pend.set(id, {
        head: h => {
          if (answered) return; answered = true; clearTimeout(timer);
          const hd = new Headers(CORS);
          for (const [k, v] of Object.entries(h.h || {})) if (v != null && /^(content-type|content-length|content-range|accept-ranges|cache-control)$/i.test(k)) hd.set(k, String(v));
          resolve(new Response(req.method === "HEAD" ? null : readable, { status: h.s || 200, headers: hd }));
        },
        data: chunk => { w.write(chunk).catch(() => {}); },
        end: () => { w.close().catch(() => {}); },
        fail: why => {
          if (!answered) { answered = true; clearTimeout(timer); resolve(txt("Falhou no telemóvel: " + why, 502)); }
          else w.abort(why).catch(() => {});
        },
      });
      try { this.sock().send(JSON.stringify({ id, m: req.method, p: path, h: { range: req.headers.get("Range") || "" } })); }
      catch (e) { clearTimeout(timer); this.pend.delete(id); resolve(txt("Não consegui falar com o telemóvel.", 502)); }
    });
  }
}
