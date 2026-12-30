/* Cockpit — v918: escolher um lugar no mapa 3D. No modo «explorar» (botão 3D), um toque rápido num ponto do mapa
   poe um pino vermelho nesse sítio e, meio segundo depois, calcula o percurso até lá. Funciona com rato e com toque
   (browser do Tesla). Se o modo explorar não estiver ligado, não faz nada. */
(function(){
  "use strict";
  const log = (m, o) => { try{ LZ.log(m, o || {}); }catch(e){} };
  let pino = null, pinoT = 0;
  const tiraPino = () => { clearTimeout(pinoT); if(pino){ try{ pino.remove(); }catch(e){} pino = null; } };
  const poePino = (x, y) => {
    tiraPino(); const box = document.querySelector(".navmapbox"); if(!box) return;
    const d = document.createElement("div");
    d.style.cssText = "position:absolute;left:" + x + "px;top:" + y + "px;z-index:990;pointer-events:none;transform:translate(-50%,-100%);filter:drop-shadow(0 3px 6px rgba(0,0,0,.6));animation:ckPin .35s ease-out";
    d.innerHTML = '<svg width="34" height="44" viewBox="0 0 34 44"><path d="M17 43C17 43 33 26.5 33 15.5C33 7 25.8 1 17 1C8.2 1 1 7 1 15.5C1 26.5 17 43 17 43Z" fill="#e5343d" stroke="#fff" stroke-width="2.5"/><circle cx="17" cy="15" r="5.5" fill="#fff"/></svg>';
    if(!document.getElementById("ckPinK")){ const s = document.createElement("style"); s.id = "ckPinK"; s.textContent = "@keyframes ckPin{from{opacity:0;transform:translate(-50%,-140%)}to{opacity:1;transform:translate(-50%,-100%)}}"; document.head.appendChild(s); }
    box.appendChild(d); pino = d;
    pinoT = setTimeout(tiraPino, 4000);
  };
  const vai = p => {
    if(!p || !isFinite(p.lat) || !isFinite(p.lng)) return;
    const d = {name:"Ponto no mapa", sub:"Escolhido no mapa 3D", full:p.lat.toFixed(5) + ", " + p.lng.toFixed(5), lat:p.lat, lon:p.lng};
    log("mapa 3D: navegar para o ponto", {lat:+d.lat.toFixed(5), lon:+d.lon.toFixed(5)});
    try{ if(typeof openNav === "function") openNav(d); else if(typeof nvPlan === "function") nvPlan(d); }catch(e){ log("mapa 3D: erro ao navegar", {e:String(e && e.message || e).slice(0, 120)}); }
  };
  /* toque: só quando o modo explorar está ligado, fora da vista de rua e sem viagem ativa */
  const pode = () => { const LV = window.__ckLiv; return !!(LV && LV.on && !LV.rua && typeof nvPlan === "function" && !(typeof nv !== "undefined" && nv.active)); };
  let d0 = null;
  /* v954: só conta o toque dado no próprio mapa. Antes ouvia o ecrã todo: tocar em «Pôr casa», nas setas do cartão ou em qualquer botão também abria um percurso.
     Com um cartão aberto por cima do mapa também não conta */
  const noMapa = e => { const t = e.target; if(!t || !t.closest || !t.closest(".maplibregl-canvas-container") || t.closest("button,a,input,.maplibregl-marker")) return false; const c = document.getElementById("edCart"), LV = window.__ckLiv; return !(c && c.classList.contains("on")) && !(LV && LV.esc); };
  const onde = e => { const box = document.querySelector(".navmapbox"); if(!box) return null; const q = box.getBoundingClientRect(); return {x:e.clientX - q.left, y:e.clientY - q.top}; };
  addEventListener("pointerdown", e => { if(!pode() || !noMapa(e)) { d0 = null; return; } const p = onde(e); d0 = p ? {x:e.clientX, y:e.clientY, t:Date.now(), ...p} : null; }, true);
  addEventListener("pointerup", e => {
    const a = d0; d0 = null;
    if(!a || !pode() || !noMapa(e)) return;
    if(Date.now() - a.t > 350 || Math.hypot(e.clientX - a.x, e.clientY - a.y) > 12) return;   /* foi arrasto, não toque */
    const LV = window.__ckLiv, p = LV.sob ? LV.sob(e.clientX, e.clientY) : null;
    if(!p) return;
    poePino(a.x, a.y);
    setTimeout(() => { tiraPino(); try{ LV.desliga("ponto no mapa"); }catch(e){} vai(p); }, 450);
  }, true);
  addEventListener("pointercancel", () => { d0 = null; }, true);
})();