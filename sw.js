/* Cockpit — service worker (v788)
   Objetivo: arranque rápido no Tesla sem nunca ficar preso numa versão antiga.
   - Página (index.html): vai SEMPRE primeiro à rede; só usa a cópia guardada se a rede não responder em 4 s ou falhar.
   - Bibliotecas pesadas do próprio site com "?v=" no endereço (hls, three, MapLibre, vista 3D, app/N.js…):
     guardadas e servidas logo da cache — cada versão nova tem outro endereço, por isso nunca ficam velhas.
   - Outros ficheiros do site que valem a pena (ícones, letras, modelos 3D): servidos da cache e atualizados em fundo.
   - Nunca guarda: outros sites (mapas, APIs, rádio, TV, YouTube), pedidos com Range, vídeo/áudio, jogos e emuladores.
   - Abrir a página com ?nosw desliga e apaga tudo. */
"use strict";
const VER = "v922";
const PAGE = "cockpit-page-" + VER, LIB = "cockpit-lib", ASSET = "cockpit-asset", MAPA = "cockpit-mapa", ROTA = "cockpit-rota";
const SKIP = /\/(emu|games|musica|sons|decoder|voz|proxy|relay|box|tools)\//;
const ASSET_EXT = /\.(png|svg|jpg|jpeg|webp|ico|woff2?|ttf|glb|webmanifest)$/i;
const LIB_EXT = /\.(js|css|wasm)$/i;

self.addEventListener("install", e => { self.skipWaiting(); });
self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    const keep = new Set([PAGE, LIB, ASSET, MAPA, ROTA]);
    for(const k of await caches.keys()) if(k.startsWith("cockpit-") && !keep.has(k)) await caches.delete(k);
    await trimLib();
    await self.clients.claim();
  })());
});

/* a cache das bibliotecas não cresce para sempre: guarda as 300 entradas mais recentes (a app tem ~115 blocos app/N.js) */
async function trimLib(){ try{ const c = await caches.open(LIB), ks = (await c.keys()).filter(k => !/h264soft|dec_hevc|\/libav\//.test(k.url)); for(let i = 0; i < ks.length - 300; i++) await c.delete(ks[i]); }catch(e){} }

const timeout = (p, ms) => new Promise((ok, no) => { const t = setTimeout(() => no(new Error("tempo")), ms); p.then(r => { clearTimeout(t); ok(r); }, x => { clearTimeout(t); no(x); }); });

self.addEventListener("fetch", e => {
  const r = e.request;
  if(r.method !== "GET" || r.headers.has("range")) return;
  const u = new URL(r.url);
  /* v859: mapa dos percursos guardados — os blocos guardados servem-se daqui, com ou sem internet; o resto vem da rede como sempre */
  if(u.hostname === "tiles.openfreemap.org" && u.pathname.startsWith("/planet") || u.hostname === "s3.amazonaws.com" && u.pathname.includes("/terrarium/")){ e.respondWith((async () => {
      const tm = await caches.has(MAPA), tr = await caches.has(ROTA); if(!tm && !tr) return fetch(r);
      const c = tm ? await caches.open(MAPA) : {match:async () => null};
      if(u.pathname === "/planet"){ try{ const n = await timeout(fetch(r), 5000); if(n.ok) return n; }catch(x){} return (await c.match(u.href)) || fetch(r); }
      const m = /\/(\d+)\/(\d+)\/(\d+)\.pbf$/.exec(u.pathname), hit = await c.match(m ? `https://mapa.guardado/${m[1]}/${m[2]}/${m[3]}` : u.href);
      if(hit) return hit; if(tr){ const h2 = await (await caches.open(ROTA)).match(m ? `https://mapa.guardado/${m[1]}/${m[2]}/${m[3]}` : u.href); if(h2) return h2; }
      return fetch(r); })()); return; }
  if(u.origin !== self.location.origin) return;
  if(SKIP.test(u.pathname)) return;

  /* a página */
  if(r.mode === "navigate"){
    e.respondWith((async () => {
      try{
        const net = await timeout(fetch(r, {cache:"no-store"}), 4000);
        if(net && net.ok){ const c = await caches.open(PAGE); c.put("./", net.clone()); }
        return net;
      }catch(x){
        const c = await caches.open(PAGE), hit = await c.match("./");
        if(hit) return hit;
        return fetch(r);
      }
    })());
    return;
  }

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
