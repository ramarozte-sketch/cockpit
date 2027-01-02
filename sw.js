/* Cockpit — service worker (v788)
   Objetivo: arranque rápido no Tesla sem nunca ficar preso numa versão antiga.
   - Página (index.html): vai primeiro à rede. Se ela não chegar inteira em 3,5 s, ou se a rede for lenta e a versão nova ainda tiver muitos ficheiros por
     descarregar (v994), abre já a cópia guardada, completa, e a nova descarrega-se em fundo para a próxima abertura.
   - Mosaicos do mapa e do relevo por onde já se passou: guardados (v994), para o mapa abrir com pouca rede.
   - Bibliotecas pesadas do próprio site com "?v=" no endereço (hls, three, MapLibre, vista 3D, app/N.js…):
     guardadas e servidas logo da cache — cada versão nova tem outro endereço, por isso nunca ficam velhas.
   - Outros ficheiros do site que valem a pena (ícones, letras, modelos 3D): servidos da cache e atualizados em fundo.
   - Nunca guarda: outros sites (mapas, APIs, rádio, TV, YouTube), pedidos com Range, vídeo/áudio, jogos e emuladores.
   - Abrir a página com ?nosw desliga e apaga tudo. */
"use strict";
const VER = "v996";
const PAGE = "cockpit-pagina", USO = "cockpit-uso", LIB = "cockpit-lib", ASSET = "cockpit-asset", MAPA = "cockpit-mapa", ROTA = "cockpit-rota";
const SKIP = /\/(emu|games|musica|sons|decoder|voz|proxy|relay|box|tools)\//;
const ASSET_EXT = /\.(png|svg|jpg|jpeg|webp|ico|woff2?|ttf|glb|webmanifest)$/i;
const LIB_EXT = /\.(js|css|wasm)$/i;

self.addEventListener("install", e => { self.skipWaiting(); });
self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    const keep = new Set([PAGE, USO, LIB, ASSET, MAPA, ROTA]);
    /* a página guardada passa de versão para versão: antes apagava-se aqui e com pouca rede não havia nada para abrir */
    const pg = await caches.open(PAGE); if(!(await pg.match("./"))) for(const k of (await caches.keys()).filter(k => /^cockpit-page-v\d+/.test(k)).sort((a, b) => +b.slice(14) - +a.slice(14))){ const h = await (await caches.open(k)).match("./"); if(h){ await pg.put("./", h); break; } }
    for(const k of await caches.keys()) if(k.startsWith("cockpit-") && !keep.has(k)) await caches.delete(k);
    await trimLib();
    await self.clients.claim();
  })());
});

/* a cache das bibliotecas não cresce para sempre: guarda as 300 entradas mais recentes (a app tem ~115 blocos app/N.js) */
async function trimLib(){ try{ const c = await caches.open(LIB), ks = (await c.keys()).filter(k => !/h264soft|dec_hevc|\/libav\//.test(k.url)); for(let i = 0; i < ks.length - 300; i++) await c.delete(ks[i]); }catch(e){} }

const timeout = (p, ms) => new Promise((ok, no) => { const t = setTimeout(() => no(new Error("tempo")), ms); p.then(r => { clearTimeout(t); ok(r); }, x => { clearTimeout(t); no(x); }); });

const DIAS = 864e5;
async function mosaico(e, r, u){
  const m = /\/(\d+)\/(\d+)\/(\d+)\.pbf$/.exec(u.pathname), ch = m ? `https://mapa.guardado/${m[1]}/${m[2]}/${m[3]}` : u.href;
  for(const n of [MAPA, ROTA]) if(await caches.has(n)){ const h = await (await caches.open(n)).match(ch); if(h && u.pathname !== "/planet") return h; }
  const c = await caches.open(USO), h = await c.match(ch), id = h ? Date.now() - (+h.headers.get("x-ck-t") || 0) : 1e15;
  if(h && u.pathname !== "/planet" && (!m || id < 10 * DIAS)) return h;   /* o relevo não muda */
  const rede = fetch(r).then(n => { if(n.ok && n.type !== "opaque") e.waitUntil(guarda(c, ch, n.clone())); return n; });
  if(h){ try{ const n = await timeout(rede, 2500); if(n.ok) return n; }catch(x){} return h; }
  if(u.pathname === "/planet" && await caches.has(MAPA)){ try{ const n = await timeout(rede, 5000); if(n.ok) return n; }catch(x){} const k = await (await caches.open(MAPA)).match(u.href); if(k) return k; }
  return rede;
}
let nUso = 0; async function guarda(c, ch, n){ try{ const H = new Headers(); for(const k of ["content-type"]) if(n.headers.get(k)) H.set(k, n.headers.get(k)); H.set("x-ck-t", String(Date.now())); H.set("access-control-allow-origin", "*"); await c.put(ch, new Response(await n.arrayBuffer(), {headers:H})); if(++nUso % 150 === 0){ const K = await c.keys(); for(let i = 0; i < K.length - 2600; i++) await c.delete(K[i]); } }catch(x){} }

const libs = t => [...new Set([...t.matchAll(/<script[^>]*\bsrc="([^"]+\?v=[^"]+)"/g)].map(m => m[1]))].filter(x => !/^https?:/.test(x)), versao = t => (/APP_VERSION\s*=\s*"(v\d+)"/.exec(t) || [])[1] || "";
const html = t => new Response(t, {headers:{"content-type":"text/html; charset=utf-8", "cache-control":"no-store"}});
async function faltam(t){ const c = await caches.open(LIB), F = []; for(const x of libs(t)) if(!(await c.match(new URL(x, self.registration.scope).href))) F.push(new URL(x, self.registration.scope).href); return F; }
/* descarrega em fundo o que falta da versão nova; só passa a ser a guardada quando está completa */
let aPrep = null; function prepara(t){ if(aPrep) return aPrep; return aPrep = (async () => { const t0 = Date.now(), c = await caches.open(LIB), F = await faltam(t); let n = 0; for(const x of F){ const q = await fetch(x); if(!q.ok) throw new Error("falta " + x); await c.put(x, q); n++; } await (await caches.open(PAGE)).put("./", html(t)); const v = await versaoDe(t); for(const k of await self.clients.matchAll({type:"window"})) k.postMessage({ck:"versao", v, n, s:Math.round((Date.now() - t0) / 1000)}); })().catch(() => {}).finally(() => { aPrep = null; }); }
/* a versão está num dos blocos app/N.js (ou na própria página, antes de ser separada) */
async function versaoDe(t){ const v = versao(t); if(v) return v; const m = /explorar\.js\?v=(\d+)/.exec(t); return m ? "v" + m[1] : ""; }
async function pagina(e, r){
  const c = await caches.open(PAGE), hit = await c.match("./"), t0 = Date.now(); let st = null;
  const rede = fetch(r, {cache:"no-store"}).then(async n => { if(!n.ok || n.redirected || !/html/.test(n.headers.get("content-type") || "")){ st = n; return null; } return n.text(); });
  if(!hit){ const t = await rede; if(t == null) return st; e.waitUntil(c.put("./", html(t))); return html(t); }
  let t = null; try{ t = await timeout(rede, 3500); }catch(x){ e.waitUntil(rede.then(t => t && prepara(t)).catch(() => {})); return hit; }
  if(t == null) return st && st.status < 500 ? st : hit;
  const lenta = Date.now() - t0 > 1500; if(lenta && (await faltam(t)).length > 2){ e.waitUntil(prepara(t)); return hit; }
  e.waitUntil(c.put("./", html(t))); return html(t);
}

self.addEventListener("fetch", e => {
  const r = e.request;
  if(r.method !== "GET" || r.headers.has("range")) return;
  const u = new URL(r.url);
  /* v859: mapa dos percursos guardados — servem-se daqui, com ou sem internet. v994: os mosaicos já usados também ficam guardados (os do mapa valem 10 dias sem perguntar; sem rede valem sempre) */
  if(u.hostname === "tiles.openfreemap.org" && u.pathname.startsWith("/planet") || u.hostname === "s3.amazonaws.com" && u.pathname.includes("/terrarium/") || u.hostname === "tiles.mapterhorn.com"){ e.respondWith(mosaico(e, r, u)); return; }
  if(u.origin !== self.location.origin) return;
  if(SKIP.test(u.pathname)) return;

  /* a página */
  if(r.mode === "navigate"){ e.respondWith(pagina(e, r)); return; }

  /* bibliotecas com versão no endereço */
  if(LIB_EXT.test(u.pathname) && (u.searchParams.has("v") || u.pathname.includes("/libav/"))){   /* v873: a libav traz a versão no nome do ficheiro */
    e.respondWith((async () => {
      const c = await caches.open(LIB), hit = await c.match(r);
      if(hit) return hit;
      const net = await fetch(r);
      if(net && net.ok && net.type === "basic") c.put(r, net.clone());
      return net;
    })());
    return;
  }

  /* ícones, letras, modelos e bibliotecas sem versão no endereço (hls, mpegts…): da cache e atualiza em fundo para a próxima vez */
  if(ASSET_EXT.test(u.pathname) || LIB_EXT.test(u.pathname)){
    e.respondWith((async () => {
      const c = await caches.open(ASSET), hit = await c.match(r);
      const upd = fetch(r).then(net => { if(net && net.ok && net.type === "basic") c.put(r, net.clone()); return net; }).catch(() => null);
      if(hit){ e.waitUntil(upd); return hit; }
      const net = await upd; return net || fetch(r);
    })());
  }
});

self.addEventListener("message", e => {
  if(e.data === "limpar") e.waitUntil((async () => { for(const k of await caches.keys()) if(k.startsWith("cockpit-")) await caches.delete(k); })());
});
