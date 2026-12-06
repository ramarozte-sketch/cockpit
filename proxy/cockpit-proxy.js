// Cockpit proxy — Cloudflare Worker
// Acrescenta CORS e serve em https os pedidos ao servidor IPTV (Xtream/M3U/EPG),
// ao vídeo HLS e à API Tessie, para a app funcionar no browser do Tesla.
// v2 (dez/2026): rota /yt para o YouTube em andamento (ver mais abaixo).
//
// Instalação (grátis):
// 1. dash.cloudflare.com › Workers & Pages › Create › Create Worker › nome "cockpit-proxy" › Deploy
// 2. Edit code › apaga tudo › cola este ficheiro › Deploy
// 3. Settings › Variables and Secrets › Add › tipo Secret, nome KEY, valor = uma palavra-passe tua › Deploy
// 4. Na app: Definições › Proxy › endereço https://cockpit-proxy.<conta>.workers.dev e a mesma chave.
// 5. (Voz e IA) Settings › Bindings › Add › Workers AI › nome da variável AI › Deploy.
// 6. (Transferir definições) Storage & Databases › KV › Create namespace (ex.: cockpit-sync) e depois no Worker
//    Settings › Bindings › Add › KV namespace › nome da variável SYNC › escolhe o namespace › Deploy.

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, HEAD, OPTIONS",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Expose-Headers": "Content-Length, Content-Range, Content-Type",
  "Access-Control-Max-Age": "86400",
};

// Clientes do YouTube que devolvem endereços de vídeo diretos (sem assinatura cifrada). Se o YouTube os mudar,
// define a variável YT_CLIENTS no Worker com uma lista nova no mesmo formato, sem precisar de mexer no código.
const YT_CLIENTS = [
  { name: "IOS", num: 5, ua: "com.google.ios.youtube/20.10.4 (iPhone16,2; U; CPU iOS 18_3_2 like Mac OS X;)",
    ctx: { clientName: "IOS", clientVersion: "20.10.4", deviceMake: "Apple", deviceModel: "iPhone16,2", osName: "iPhone", osVersion: "18.3.2.22D82" } },
  { name: "ANDROID_VR", num: 28, ua: "com.google.android.apps.youtube.vr.oculus/1.62.27 (Linux; U; Android 12L; eureka-user Build/SQ3A.220605.009.A1) gzip",
    ctx: { clientName: "ANDROID_VR", clientVersion: "1.62.27", deviceMake: "Oculus", deviceModel: "Quest 3", androidSdkVersion: 32, osName: "Android", osVersion: "12L" } },
];
const UA_BY_NAME = Object.fromEntries(YT_CLIENTS.map((c) => [c.name, c.ua]));

function withCors(resp) {
  const h = new Headers(resp.headers);
  for (const [k, v] of Object.entries(CORS)) h.set(k, v);
  h.delete("Content-Security-Policy");
  h.delete("X-Frame-Options");
  return new Response(resp.body, { status: resp.status, statusText: resp.statusText, headers: h });
}

const text = (msg, status = 200) => withCors(new Response(msg, { status, headers: { "Content-Type": "text/plain; charset=utf-8" } }));

export default {
  async fetch(req, env) {
    if (req.method === "OPTIONS") return withCors(new Response(null, { status: 204 }));

    const me = new URL(req.url);
    const key = me.searchParams.get("k") || "";
    if (env.KEY && key !== env.KEY) return text("Chave do proxy errada.", 403);

    // Reconhecimento de voz (Whisper na Cloudflare). Precisa do binding Workers AI com o nome AI.
    if (me.pathname === "/stt") {
      if (req.method !== "POST") return text("Usa POST com o áudio.", 405);
      if (!env.AI) return text("Falta o binding Workers AI com o nome AI.", 501);
      const bytes = new Uint8Array(await req.arrayBuffer());
      if (!bytes.length) return text("Áudio vazio.", 400);
      const lang = (me.searchParams.get("lang") || "pt").slice(0, 2);
      let out;
      try {
        let bin = "";
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        out = await env.AI.run("@cf/openai/whisper-large-v3-turbo", { audio: btoa(bin), language: lang, vad_filter: true });
      } catch (e1) {
        try { out = await env.AI.run("@cf/openai/whisper", { audio: [...bytes] }); }
        catch (e2) { return text("Erro no reconhecimento: " + e2.message, 502); }
      }
      return withCors(Response.json({ text: (out && out.text || "").trim() }));
    }

    // IA (Workers AI): interpreta frases livres e escreve emails. Usa o mesmo binding AI da voz.
    if (me.pathname === "/ai") {
      if (req.method !== "POST") return text("Usa POST.", 405);
      if (!env.AI) return text("Falta o binding Workers AI com o nome AI.", 501);
      let p;
      try { p = await req.json(); } catch { return text("JSON inválido.", 400); }
      const messages = Array.isArray(p.messages) ? p.messages.slice(-12) : [];
      if (!messages.length) return text("Sem mensagens.", 400);
      const max_tokens = Math.min(+p.max_tokens || 400, 1200);
      const models = ["@cf/meta/llama-3.3-70b-instruct-fp8-fast", "@cf/meta/llama-3.1-8b-instruct-fast"];
      let lastErr;
      for (const [i, model] of models.entries()) {
        try {
          const opts = { messages, max_tokens, temperature: 0.2 };
          if (p.json && i === 0) opts.response_format = { type: "json_object" };
          const r = await env.AI.run(model, opts);
          const out = typeof r?.response === "string" ? r.response : JSON.stringify(r?.response ?? "");
          return withCors(Response.json({ text: out, model }));
        } catch (e) { lastErr = e; }
      }
      return text("Erro na IA: " + (lastErr?.message || "desconhecido"), 502);
    }

    // Servidores STUN/TURN para o Cast (WebRTC). Com TURN o Cast liga mesmo com o telemóvel em dados móveis e o Tesla noutra rede.
    // Opcional e melhor: Cloudflare › Realtime › TURN › Create → guarda o Key ID e o API token como secrets TURN_KEY_ID e TURN_API_TOKEN.
    // Sem isso usa o relay público openrelay (gratuito, com limites).
    if (me.pathname === "/turn") {
      let servers = [{ urls: ["stun:stun.cloudflare.com:3478", "stun:stun.l.google.com:19302"] }];
      let turnMode = "none", turnErr = "";
      if (env.TURN_KEY_ID && env.TURN_API_TOKEN) {
        try {
          const r = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${String(env.TURN_KEY_ID).trim()}/credentials/generate`, {
            method: "POST", headers: { Authorization: `Bearer ${String(env.TURN_API_TOKEN).trim()}`, "Content-Type": "application/json" }, body: JSON.stringify({ ttl: 7200 }) });
          if (r.ok) { const j = await r.json(); const x = j.iceServers; if (x) { servers = servers.concat(Array.isArray(x) ? x : [x]); turnMode = "cloudflare"; } else turnErr = "resposta sem iceServers"; }
          else { turnErr = "Cloudflare respondeu " + r.status + (r.status === 401 || r.status === 403 ? " (API token errado)" : r.status === 404 ? " (Key ID errado)" : ""); }
        } catch (e) { turnErr = "falha a contactar a Cloudflare: " + e.message; }
      } else {
        servers.push({ urls: ["turn:openrelay.metered.ca:80", "turn:openrelay.metered.ca:443", "turn:openrelay.metered.ca:443?transport=tcp"], username: "openrelayproject", credential: "openrelayproject" });
        turnMode = "openrelay";
      }
      return withCors(new Response(JSON.stringify({ iceServers: servers, turn: turnMode, turnErr }), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }));
    }

    // Transferência de definições telemóvel → Tesla (sincronização do comando do telemóvel).
    // v300: aceita novo envio no mesmo identificador (sem 409) e não apaga ao ler; validade de 10 minutos.
    // Guarda só texto já cifrado na app (o servidor não tem a chave). Precisa de um KV com o nome de variável SYNC.
    if (me.pathname === "/sync") {
      if (!env.SYNC) return text("Falta o KV binding com o nome SYNC.", 501);
      const id = me.searchParams.get("id") || "";
      if (!/^[A-Z2-9]{6}$/.test(id)) return text("Identificador inválido.", 400);
      if (req.method === "POST") {
        const body = await req.text();
        if (!body || body.length > 200000) return text("Tamanho inválido.", 413);
        await env.SYNC.put(id, body, { expirationTtl: 600 });
        return text("ok");
      }
      if (req.method === "GET") {
        const v = await env.SYNC.get(id);
        if (!v) return text("Não encontrado ou expirado.", 404);
        return withCors(new Response(v, { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }));
      }
      return text("Método não suportado.", 405);
    }

    // Cofre de definições (cifrado na app com password; o servidor só guarda texto cifrado e não o consegue ler).
    // Usa o mesmo KV (binding SYNC), com o prefixo "v:" e sem validade. O identificador é derivado da password na app.
    if (me.pathname === "/vault") {
      if (!env.SYNC) return text("Falta o KV binding com o nome SYNC.", 501);
      const id = me.searchParams.get("id") || "";
      if (!/^[0-9a-f]{32}$/.test(id)) return text("Identificador inválido.", 400);
      const kk = "v:" + id;
      if (req.method === "PUT" || req.method === "POST") {
        const body = await req.text();
        if (!body || body.length > 900000) return text("Tamanho inválido.", 413);
        await env.SYNC.put(kk, body);
        return withCors(new Response("ok"));
      }
      if (req.method === "GET") {
        const v = await env.SYNC.get(kk);
        if (!v) return text("Não encontrado.", 404);
        return withCors(new Response(v, { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }));
      }
      if (req.method === "DELETE") {
        await env.SYNC.delete(kk);
        return withCors(new Response("ok"));
      }
      return text("Método não suportado.", 405);
    }

    // ---------- v2 (dez/2026): YouTube em andamento ----------
    // /yt?id=<vídeo>: pede o vídeo ao YouTube (API InnerTube, como as apps de iPhone e de óculos VR, que dão endereços diretos)
    // e devolve a lista HLS a passar por este Worker. O Cockpit toca-a com o leitor da TV (modo Andamento: imagem desenhada por software).
    // Os clientes podem ser trocados sem mexer no código: variável YT_CLIENTS (JSON) nas definições do Worker.
    if (me.pathname === "/yt") {
      const id = me.searchParams.get("id") || "";
      if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return text("Identificador de vídeo inválido.", 400);
      let clients = YT_CLIENTS;
      try { if (env.YT_CLIENTS) clients = JSON.parse(env.YT_CLIENTS); } catch {}
      const tried = [];
      for (const c of clients) {
        let j;
        try {
          const r = await fetch("https://www.youtube.com/youtubei/v1/player?prettyPrint=false", {
            method: "POST",
            headers: { "Content-Type": "application/json", "User-Agent": c.ua, "X-YouTube-Client-Name": String(c.num), "X-YouTube-Client-Version": c.ctx.clientVersion, "Origin": "https://www.youtube.com" },
            body: JSON.stringify({ context: { client: Object.assign({ hl: "pt", gl: "PT" }, c.ctx) }, videoId: id, contentCheckOk: true, racyCheckOk: true }),
          });
          j = await r.json();
        } catch (e) { tried.push({ client: c.name, erro: e.message }); continue; }
        const ps = j.playabilityStatus || {};
        if (ps.status !== "OK") { tried.push({ client: c.name, status: ps.status, motivo: (ps.reason || "").slice(0, 160) }); continue; }
        const sd = j.streamingData || {}, vd = j.videoDetails || {};
        const muxed = (sd.formats || []).filter((f) => f.url).sort((a, b) => (b.height || 0) - (a.height || 0));
        const mp4 = muxed.find((f) => (f.height || 0) <= 720) || muxed[muxed.length - 1];
        if (!sd.hlsManifestUrl && !mp4) { tried.push({ client: c.name, status: "sem endereços diretos" }); continue; }
        const self = `${me.origin}/?${key ? "k=" + encodeURIComponent(key) + "&" : ""}ua=${encodeURIComponent(c.name)}&url=`;
        const thumbs = (vd.thumbnail && vd.thumbnail.thumbnails) || [];
        return withCors(Response.json({
          ok: true, client: c.name, id, title: vd.title || "", author: vd.author || "", seconds: +vd.lengthSeconds || 0, live: !!vd.isLive,
          thumb: thumbs.length ? thumbs[thumbs.length - 1].url : "",
          hls: sd.hlsManifestUrl ? self + encodeURIComponent(sd.hlsManifestUrl) : null,
          mp4: mp4 ? self + encodeURIComponent(mp4.url) : null, mp4h: mp4 ? mp4.height || 0 : 0,
          tried,
        }, { headers: { "Cache-Control": "no-store" } }));
      }
      return withCors(Response.json({ ok: false, id, tried }, { status: 502, headers: { "Cache-Control": "no-store" } }));
    }

    const target = me.searchParams.get("url");
    if (!target) return text("Cockpit proxy a funcionar. Versão 2 (com /yt).");
    let t;
    try { t = new URL(target); } catch { return text("URL inválido.", 400); }
    if (!/^https?:$/.test(t.protocol)) return text("Só http e https.", 400);

    const headers = new Headers();
    for (const h of ["Authorization", "Range", "Content-Type"]) {
      const v = req.headers.get(h);
      if (v) headers.set(h, v);
    }
    // Cabeçalhos próprios de outras APIs (ex.: "token" da Growatt) chegam como X-Fwd-<nome>.
    for (const [k, v] of req.headers) if (k.toLowerCase().startsWith("x-fwd-")) headers.set(k.slice(6), v);
    // Muitos servidores IPTV só respondem a leitores de vídeo conhecidos.
    headers.set("User-Agent", "VLC/3.0.20 LibVLC/3.0.20");
    // ref=<endereço>: alguns canais só respondem se o pedido vier do site da estação.
    const ref = me.searchParams.get("ref");
    if (ref && /^https?:\/\//.test(ref)) { headers.set("Referer", ref); try { headers.set("Origin", new URL(ref).origin); } catch {} }
    // ua=1: canais abertos só respondem a um browser normal (com o User-Agent de VLC devolvem 204 vazio).
    // ua=IOS / ua=ANDROID_VR: vídeo do YouTube pedido com o mesmo User-Agent da app que obteve o endereço (rota /yt).
    const uaParam = me.searchParams.get("ua") || "";
    const wantBrowserUa = uaParam === "1";
    if (wantBrowserUa) headers.set("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36");
    else if (UA_BY_NAME[uaParam]) headers.set("User-Agent", UA_BY_NAME[uaParam]);

    // Os Workers não podem aceder a endereços IP diretos (erro 1003).
    // Troca o IP por um nome do sslip.io que aponta para o mesmo IP (85.117.231.61 → 85-117-231-61.sslip.io).
    const viaName = (u) => {
      const x = new URL(u);
      if (/^\d{1,3}(\.\d{1,3}){3}$/.test(x.hostname)) x.hostname = x.hostname.replace(/\./g, "-") + ".sslip.io";
      return x.toString();
    };

    // resolve=1: só devolve para onde o primeiro servidor redireciona (sem pedir o vídeo). A app usa isto quando o servidor
    // de vídeo final bloqueia a Cloudflare (403): o Tesla liga-se diretamente a esse endereço, com o IP do próprio carro.
    if (me.searchParams.get("resolve") === "1") {
      try {
        const r = await fetch(viaName(t.toString()), { headers, redirect: "manual" });
        const loc = r.headers.get("Location");
        try { await r.body?.cancel(); } catch {}
        return withCors(Response.json({ status: r.status, location: loc ? new URL(loc, t).toString() : null }));
      } catch (e) { return text("Não consegui ligar a " + t.host + ": " + e.message, 502); }
    }

    // Segue os redirecionamentos à mão para poder corrigir cada salto. Devolve a resposta final e o URL real.
    const debug = me.searchParams.get("debug") === "1";
    const hops = [];
    let cur = t.toString(), resp = null;
    const body = req.method === "POST" ? await req.arrayBuffer() : undefined;
    for (let i = 0; i < 8; i++) {
      const cu = new URL(cur), fetchUrl = viaName(cur);
      let r, lastErr;
      // Os servidores de vídeo às vezes cortam a primeira ligação: tenta até 3 vezes.
      for (let a = 0; a < 3 && !r; a++) {
        try { r = await fetch(fetchUrl, { method: i === 0 ? req.method : "GET", headers, body: i === 0 ? body : undefined, redirect: "manual" }); }
        catch (e) { lastErr = e; if (a < 2) await new Promise((res) => setTimeout(res, 400 * (a + 1))); }
      }
      if (!r) {
        if (debug) { hops.push({ host: cu.host, error: lastErr.message }); break; }
        return text("Não consegui ligar a " + cu.host + ": " + lastErr.message, 502);
      }
      const loc = r.headers.get("Location");
      if (r.status >= 300 && r.status < 400 && loc) {
        const nx = new URL(loc, cur);
        if (debug) hops.push({ host: cu.host + (fetchUrl !== cur ? " (via sslip.io)" : ""), status: r.status, redirect: nx.host, server: r.headers.get("Server") || "" });
        try { await r.body?.cancel(); } catch {}
        cur = nx.toString();
        continue;
      }
      resp = r;
      if (debug) {
        const hop = { host: cu.host + (fetchUrl !== cur ? " (via sslip.io)" : ""), status: r.status, type: r.headers.get("Content-Type") || "", server: r.headers.get("Server") || "" };
        let snippet = "";
        try { const rd = r.body.getReader(); const { value } = await rd.read(); snippet = new TextDecoder().decode((value || new Uint8Array()).slice(0, 240)); rd.cancel().catch(() => {}); } catch {}
        hop.snippet = /[\x00-\x08\x0e-\x1f]/.test(snippet) ? "(dados de vídeo)" : snippet.replace(/\s+/g, " ").slice(0, 160);
        hops.push(hop);
      }
      break;
    }
    if (debug) return withCors(Response.json({ hops }));
    if (!resp) return text("Demasiados redirecionamentos.", 508);
    const finalUrl = cur;

    // Playlists HLS: reescrever os segmentos para também passarem pelo proxy.
    const ct = resp.headers.get("Content-Type") || "";
    const looksHls = /mpegurl/i.test(ct) || /\.m3u8$/i.test(new URL(finalUrl).pathname) || /\/api\/manifest\/hls_/i.test(new URL(finalUrl).pathname);
    if (looksHls && resp.ok) {
      const body = await resp.text();
      if (body.includes("#EXT-X-") || body.startsWith("#EXTM3U")) {
        const self = `${me.origin}${me.pathname}?${key ? "k=" + encodeURIComponent(key) + "&" : ""}${ref ? "ref=" + encodeURIComponent(ref) + "&" : ""}${uaParam ? "ua=" + encodeURIComponent(uaParam) + "&" : ""}url=`;
        const abs = (p) => self + encodeURIComponent(new URL(p, finalUrl).toString());
        const out = body.split("\n").map((line) => {
          const s = line.trim();
          if (!s) return line;
          if (s.startsWith("#")) return line.replace(/URI="([^"]+)"/g, (_, p) => `URI="${abs(p)}"`);
          return abs(s);
        }).join("\n");
        return withCors(new Response(out, { status: resp.status, headers: { "Content-Type": "application/vnd.apple.mpegurl", "Cache-Control": "no-store" } }));
      }
      return withCors(new Response(body, { status: resp.status, headers: resp.headers }));
    }

    return withCors(resp);
  },
};
