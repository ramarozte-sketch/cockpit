/* v993: Explorar arrumado. Lista e leitor lado a lado (ou a lista primeiro, no telemóvel); o leitor só ocupa espaço quando há alguma coisa a dar;
   os botões menos usados ficam em «Mais»; «Modo cinema» e «Ecrã inteiro» faziam o mesmo e são agora um só botão.
   Em ecrã inteiro nada muda: todas as regras são só para #v-tv.ex:not(.cinema) */
(function(){
  if(window.ANDROID) return;
  try{
  const V = $("v-tv"), W = V && V.querySelector(".tvwrap"); if(!W) return; const LADO = W.querySelector(".tvside"), PL = LADO.nextElementSibling, LI = $("tvList"), SE = $("tvGroup"), Q = $("tvSearch"), K = LADO.querySelector(".tvkinds"), topo = V.querySelector(":scope > .row");
  const X = "#v-tv.ex:not(.cinema) ";
  const css = document.createElement("style"); css.textContent = `
#btnCinema{display:none !important}
body:has(#v-tv.ex:not([hidden]):not(.cinema)) #halfBar{display:none !important}
${X}{gap:14px}
${X}.exT{display:flex;align-items:center;gap:8px;min-width:0}
${X}.exT .tvkinds{flex:1 1 auto;min-width:0;display:flex;gap:2px;overflow-x:auto;scrollbar-width:none}
${X}.tvkinds::-webkit-scrollbar,${X}.exC::-webkit-scrollbar{display:none}
${X}.tvkinds .tab{flex:none;display:block;position:relative;min-height:52px;padding:0 14px;border:0;border-radius:12px;background:none !important;box-shadow:none !important;color:var(--muted);font-size:18px;font-weight:650;white-space:nowrap}
${X}.tvkinds .tab i{display:none}
${X}.tvkinds .tab[aria-selected="true"]{color:var(--fg)}
${X}.tvkinds .tab[aria-selected="true"]::after{content:"";position:absolute;left:14px;right:14px;bottom:5px;height:3px;border-radius:2px;background:var(--accent)}
${X}.exB{flex:none;display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:50px;min-width:50px;padding:0 15px;border:0;border-radius:15px;background:color-mix(in srgb,var(--fg) 9%,transparent);color:var(--fg);font:650 16px/1 inherit;font-family:inherit;white-space:nowrap;cursor:pointer}
${X}.exB svg{width:21px;height:21px;fill:currentColor;flex:none}
${X}.exB:active,${X}.exC button:active{filter:brightness(1.4)}
/* as duas colunas */
${X}.tvwrap{grid-template-columns:minmax(0,1.02fr) minmax(0,1fr);gap:20px;height:var(--exH,auto)}
${X}.tvwrap>.panel{background:none;border:0;box-shadow:none;padding:0;min-width:0;min-height:0}
${X}.tvside{gap:10px;overflow:hidden}
${X}.tvfind{padding:0;background:none;gap:8px}
${X}.exL{display:flex;gap:8px}
${X}.exL .tvsearch{flex:1;min-width:0;border-radius:15px;min-height:50px;box-sizing:border-box;background:color-mix(in srgb,var(--fg) 7%,transparent);border-color:transparent}
${X}#btnOrg{width:50px;min-height:50px;border-radius:15px}
${X}.tvscope{display:none}
${X}.tvside.exQ .tvscope{display:flex}
${X}.tvscope .tab{min-height:38px;font-size:14px}
${X}.exC{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;flex:none}
${X}.exC:empty{display:none}
${X}.exC button{flex:none;min-height:42px;max-width:230px;padding:0 15px;border:0;border-radius:13px;background:color-mix(in srgb,var(--fg) 7%,transparent);color:var(--muted);font:600 15px/1 inherit;font-family:inherit;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer}
${X}.exC button.on{background:var(--fg);color:var(--bg,#0a0c10)}
${X}.tvcatrow{position:relative;flex:none}
${X}.tvcatrow select{min-height:46px;border-radius:13px}
${X}.tvcatrow.curto{display:none}
/* linhas */
${X}#tvList{flex:1 1 auto;min-height:0;max-height:none;gap:2px;border-radius:0;scrollbar-width:thin;overscroll-behavior:contain;padding-bottom:8px}
${X}#tvList div.item{position:relative;min-height:70px;padding:6px 4px 6px 8px;border-radius:15px;box-sizing:border-box;flex:none}
${X}#tvList div.item>button.item{flex:1 1 0;width:auto;min-width:0;gap:14px;background:none !important}
${X}#tvList .item img,${X}#tvList .item .ph{width:66px;height:48px;border-radius:11px;padding:5px;box-sizing:border-box;background:color-mix(in srgb,var(--fg) 8%,transparent)}
${X}#tvList .item .t b{font-size:17px;font-weight:650;line-height:1.3}
${X}#tvList .item .t span{font-size:14.5px;line-height:1.35}
${X}#tvList .exQl{display:inline-block;font-style:normal;margin-left:8px;padding:1px 6px;border-radius:6px;background:color-mix(in srgb,var(--fg) 12%,transparent);color:var(--muted);font-size:11.5px;font-weight:700;vertical-align:2px}
${X}#tvList div.item.exOn{background:color-mix(in srgb,var(--accent) 20%,transparent)}
${X}#tvList div.item[style*="--p"]::after{content:"";position:absolute;left:88px;right:60px;bottom:3px;height:3px;border-radius:2px;background:linear-gradient(90deg,var(--accent) var(--p),color-mix(in srgb,var(--fg) 12%,transparent) var(--p))}
${X}#tvList .star{min-width:50px;min-height:50px}
/* filmes e séries em capas */
${X}#tvList.exP{display:grid;grid-template-columns:repeat(auto-fill,minmax(116px,1fr));gap:14px 12px;align-content:start;grid-auto-rows:max-content}
${X}#tvList.exP div.item{display:block;padding:0;min-height:0}
${X}#tvList.exP div.item>button.item{display:block;width:100%;text-align:left}
${X}#tvList.exP div.item img,${X}#tvList.exP div.item .ph{display:block;width:100%;height:auto;aspect-ratio:2/3;object-fit:cover !important;padding:0;border-radius:13px}
${X}#tvList.exP .t{display:block;padding:7px 2px 0}
${X}#tvList.exP .t b{font-size:15px;white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
${X}#tvList.exP .t span{display:none}
${X}#tvList.exP .star{position:absolute;right:4px;top:4px;min-width:44px;min-height:44px;border-radius:13px;background:#000a;color:#fff}
${X}#tvList.exP .star.on{color:#ffd15a}
${X}#tvList.exP>:not(div.item){grid-column:1/-1}
${X}#tvCount{flex:none}
/* leitor */
${X}.tvwrap>.exJ{order:1;display:flex;flex-direction:row;flex-wrap:wrap;justify-content:flex-start;gap:8px;align-content:flex-start;align-items:center;overflow-y:auto;scrollbar-width:none}
${X}.exJ>*{flex:0 0 100%;box-sizing:border-box}
${X}.exJ .stage{border-radius:18px;margin-bottom:4px}
${X}.exJ .cinebar{display:contents}
${X}.exJ .cinename{order:1;flex:1 1 60%;min-width:0;text-align:left;font-size:22px;font-weight:700;line-height:1.2;color:var(--fg);padding:0 2px}
${X}.exJ .cineepg{order:3;flex:0 0 100%;text-align:left;font-size:15px;color:var(--muted);padding:0 2px 2px;min-height:0}
${X}.exJ .cineepg:empty{display:none}
${X}.exJ #btnFull{order:2;flex:none;min-height:50px;border:0;border-radius:15px;background:var(--fg);color:var(--bg,#0a0c10);font-weight:700;padding:0 18px}
${X}.exJ #btnFull *{color:inherit}
${X}.exJ .cinebar .btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;order:9;flex:1 1 auto;min-height:50px;padding:0 12px;font-size:15px;font-weight:600;border:0;border-radius:15px;background:color-mix(in srgb,var(--fg) 9%,transparent);color:var(--fg);box-shadow:none}
${X}.exJ .cinebar .btn:disabled{opacity:.4}
${X}.exJ .fsx .ic{display:inline-block;width:21px;height:21px;flex:none;background:currentColor;-webkit-mask-size:contain;mask-size:contain;-webkit-mask-repeat:no-repeat;mask-repeat:no-repeat;-webkit-mask-position:center;mask-position:center}
${X}.exJ :is(#chPrev,#tsBack,#tsPlay,#tsFwd,#chNext,#chMute) .lb{display:none}
${X}.exJ #chPrev{order:4}${X}.exJ #tsBack{order:4}${X}.exJ #tsPlay{order:5;background:var(--accent);color:var(--accent-ink)}${X}.exJ #tsFwd{order:6}${X}.exJ #chNext{order:7}${X}.exJ #chMute{order:7}
${X}.exJ #btnMirror{order:8;flex:1 1 42%}${X}.exJ .exMa{order:8;flex:1 1 42%;min-height:50px}
${X}.exJ:not(.mais) :is(#chStop,#chGuide,#chVolDn,#chVolV,#chVolUp,#chTracks,#chSubs,#chAspect,.slBtn,#tsLive,#chInfo,#ytOpts,[data-som],.exD){display:none !important}
${X}.exJ.mais .avval{order:9;align-self:center;flex:0 0 52px;text-align:center}
${X}.exD{order:10;display:flex;flex-wrap:wrap;gap:8px;align-items:center;padding-top:10px}
${X}.exD h3{flex:0 0 100%;margin:0;font-size:15px;font-weight:600;color:var(--muted);text-transform:none;letter-spacing:0}
${X}.exD .row{flex:0 0 100%;margin:0}
${X}.exJ .epg{order:11}
${X}.exJ #vStats{order:12}
/* nada a dar */
${X}.exV{display:none}
${X}.exJ.par>*{display:none}
${X}.exJ.par .exV{display:block}
${X}.exV b{display:block;font-size:22px;margin:2px 0 4px}${X}.exV p{margin:0 0 14px;color:var(--muted);font-size:15.5px;line-height:1.4}
${X}.exV .g{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}
${X}.exV .g button{display:flex;flex-direction:column;gap:9px;min-width:0;padding:10px;border:0;border-radius:17px;background:color-mix(in srgb,var(--fg) 7%,transparent);color:var(--fg);text-align:left;font-family:inherit;cursor:pointer}
${X}.exV .g i{display:flex;align-items:center;justify-content:center;height:84px;border-radius:11px;background:color-mix(in srgb,var(--fg) 7%,transparent);overflow:hidden;font-style:normal;font-size:26px;font-weight:700;color:var(--muted)}
${X}.exV .g img{width:100%;height:100%;object-fit:contain;padding:8px;box-sizing:border-box}
${X}.exV .g span{font-size:15.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
/* estreito: telemóvel ou janela pequena */
#v-tv.ex.exN:not(.cinema) .tvwrap{display:flex;flex-direction:column;height:auto;gap:16px}
#v-tv.ex.exN:not(.cinema) .tvwrap>.exJ{order:-1;overflow:visible}
#v-tv.ex.exN:not(.cinema) .exJ.par .exV>:is(b,p){display:none}
#v-tv.ex.exN:not(.cinema) .exV .g{display:flex;overflow-x:auto;scrollbar-width:none;gap:8px}
#v-tv.ex.exN:not(.cinema) .exV .g button{flex:0 0 108px;padding:7px}
#v-tv.ex.exN:not(.cinema) .exV .g i{height:54px}
#v-tv.ex.exN:not(.cinema) .exV .g span{font-size:13.5px}
#v-tv.ex.exN:not(.cinema) #tvList{max-height:calc(100dvh - 190px);flex:none}
#v-tv.ex.exN:not(.cinema) .exT{flex-wrap:wrap}
#v-tv.ex.exN:not(.cinema) .exJ{gap:6px}
#v-tv.ex.exN:not(.cinema) .exJ .cinename{flex:1 1 0;font-size:19px}
#v-tv.ex.exN:not(.cinema) .exJ .cinebar :is(#chPrev,#tsBack,#tsPlay,#tsFwd,#chNext,#chMute){flex:1 1 38px;min-width:0;padding:0}
#v-tv.ex.exN:not(.cinema) .exT .tvkinds{flex:1 0 100%;order:2}
#v-tv.ex.exN:not(.cinema) .exT .exS{flex:1}
#v-tv.ex:not(.exN) .exS{display:none}
#v-tv.ex.exM:not(.exN):not(.cinema) .exT .exG{padding:0}#v-tv.ex.exM:not(.exN):not(.cinema) .exT .exG span{display:none}
#v-tv.ex.exM:not(.cinema) .tvkinds .tab{padding:0 11px;font-size:17px}#v-tv.ex.exM:not(.cinema) .tvkinds .tab[aria-selected="true"]::after{left:11px;right:11px}
`; document.head.appendChild(css);
  const I = {casa:"M12 3.2L3 11h2.6v9h5v-6h2.8v6h5v-9H21z", guia:"M6 3v2H4.5A1.5 1.5 0 0 0 3 6.500v13A1.5 1.5 0 0 0 4.500 21h15a1.5 1.500 0 0 0 1.500-1.500v-13A1.500 1.500 0 0 0 19.500 5H18V3h-2v2H8V3zM5 10h14v9H5z", cine:"M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zm6 3.500v7l6-3.500z", mais:"M6 10a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm6 0a2 2 0 1 1 0 4 2 2 0 0 1 0-4zm6 0a2 2 0 1 1 0 4 2 2 0 0 1 0-4z"};
  const bt = (k, n, f, so) => { const b = document.createElement("button"); b.type = "button"; b.className = "exB"; b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + I[k] + '"/></svg>' + (so ? "" : "<span>" + n + "</span>"); b.setAttribute("aria-label", n); b.onclick = f; return b; };
  V.classList.add("ex"); PL.classList.add("exJ");
  /* cabeçalho: o tipo de conteúdo é o título; ao lado só o que leva a outro ecrã */
  const T = document.createElement("div"); T.className = "exT"; const sp = document.createElement("span"); sp.className = "exS"; const sair = $("btnLeavePassenger"); const casa = $("btnTvHome");
  T.append(K, sp, ...[sair].filter(Boolean), bt("casa", "Início da TV", () => casa ? casa.click() : show("tvinicio"), 1), (() => { const g = bt("guia", "Guia", () => openGuide()); g.classList.add("exG"); return g; })(), bt("cine", "Cinema", () => window.__cine ? window.__cine.entra() : show("cinema"))); V.insertBefore(T, V.firstChild);
  const nf = K.querySelector('[data-kind="fav"]'); if(nf) nf.lastChild.textContent = "Favoritos";
  /* pesquisa, categorias e organizar */
  const F = LADO.querySelector(".tvfind"), L1 = document.createElement("div"); L1.className = "exL"; F.prepend(L1); L1.append(F.querySelector(".tvsearch"), $("btnOrg")); const C = document.createElement("div"); C.className = "exC"; const cr = LADO.querySelector(".tvcatrow"); cr.before(C);
  const q = () => LADO.classList.toggle("exQ", !!Q.value.trim()); Q.addEventListener("input", q); q();
  /* as primeiras categorias em botões; a lista completa abre em «Todas…» */
  let aberta = 0, sigC = ""; const chips = () => { const O = [...SE.options], s = SE.hidden ? "" : O.length + "|" + SE.value + "|" + (O[1] ? O[1].value : "") + aberta; if(s === sigC) return; sigC = s; if(SE.hidden || O.length < 2){ C.innerHTML = ""; cr.classList.add("curto"); return; }
    const sel = O.find(o => o.value === SE.value) || O[0], P = O.slice(0, 16); if(!P.includes(sel)) P.splice(1, 0, sel); const x = C.scrollLeft; C.innerHTML = ""; P.forEach(o => { const b = document.createElement("button"); b.type = "button"; b.textContent = o.value === "" ? "Tudo" : o.textContent.replace(/\s+·\s+\d+\s*$/, "").replace(/^[^\p{L}\p{N}]+/u, "").trim() || o.textContent; if(o === sel) b.className = "on"; b.onclick = () => { if(SE.value === o.value) return; SE.value = o.value; SE.dispatchEvent(new Event("change")); LI.scrollTop = 0; chips(); }; C.appendChild(b); });
    if(O.length > 16){ const b = document.createElement("button"); b.type = "button"; b.textContent = aberta ? "Fechar lista" : "Todas as " + (O.length - 1) + "…"; b.onclick = () => { aberta = aberta ? 0 : 1; chips(); if(aberta) try{ SE.focus(); SE.showPicker && SE.showPicker(); }catch(e){} }; C.insertBefore(b, C.children[1] || null); } cr.classList.toggle("curto", !aberta); C.scrollLeft = x; };
  SE.addEventListener("change", () => { aberta = 0; chips(); }); new MutationObserver(chips).observe(SE, {childList:true, attributes:true, attributeFilter:["hidden"]}); chips();
  /* leitor: o essencial à vista, o resto em «Mais» */
  const ma = bt("mais", "Mais", () => { const on = PL.classList.toggle("mais"); ma.querySelector("span").textContent = on ? "Menos" : "Mais"; ma.setAttribute("aria-expanded", String(on)); }); ma.classList.add("exMa"); ma.setAttribute("aria-expanded", "false");
  const D = document.createElement("div"); D.className = "exD"; D.innerHTML = "<h3>Dois canais ao mesmo tempo</h3>"; const modos = topo.querySelector(".tabs"), alvo = PL.querySelector(":scope > .row"); D.append(...[modos, alvo, $("btnHttpDir")].filter(Boolean)); PL.append($("btnFull"), ma, D);
  topo.style.display = "none";
  const VZ = document.createElement("div"); VZ.className = "exV"; PL.prepend(VZ); let sigV = "";
  const ini = n => String(n || "?").replace(/^[A-Z]{2,3}\s*[|:-]\s*/, "").slice(0, 2).toUpperCase(), limpo = n => String(n || "").replace(/^\s*[A-Z]{2,3}\s*[|:]\s*/, "").replace(/^\s*[A-Z]{2}\s+-\s+/, "").trim();
  const vazio = () => { let R = []; try{ R = (LS.get("tvRecent", []) || []).filter(c => c && c.url && c.name && !(window.__parHide && window.__parHide(c))).slice(0, 6); }catch(e){} const s = R.map(c => c.url).join(); if(s === sigV && VZ.firstChild) return; sigV = s; VZ.innerHTML = "<b>" + (R.length ? "Voltar a ver" : "Escolhe um canal") + "</b><p>" + (R.length ? "Os últimos que abriste. O leitor aparece aqui quando escolheres." : "O leitor aparece aqui quando escolheres na lista.") + '</p><div class="g"></div>'; const g = VZ.lastChild; R.forEach(c => { const b = document.createElement("button"); b.type = "button"; b.innerHTML = "<i>" + (c.logo ? '<img alt="" loading="lazy" referrerpolicy="no-referrer" src="' + esc(imgSrc(c.logo)) + '">' : esc(ini(c.name))) + "</i><span></span>"; b.lastChild.textContent = limpo(c.name); const im = b.querySelector("img"); if(im) im.onerror = () => { im.parentNode.textContent = ini(c.name); }; b.onclick = () => playChannel(c); g.appendChild(b); }); };
  const aDar = () => !!(lastPlayed && (lastPlayed[0] || lastPlayed[1]));
  /* linhas: nome limpo, qualidade à parte, o que já passou do programa e o canal que está a dar */
  const QL = /\s+(?:UHD|4K|FHD|HD|SD|HEVC|H\.?265|RAW|50FPS|CAM|MULTI)\b/gi;
  const enfeita = () => { const S = window.__tvShown || [], R = LI.querySelectorAll(":scope > div.item[data-i]"), cap = R.length > 0 && S.length > 0 && S.slice(0, 30).every(c => c && (c.kind === "movie" || c.kind === "series")); LI.classList.toggle("exP", cap);
    R.forEach(d => { const c = S[+d.dataset.i], b = d.querySelector(".t b"); if(!c || !b || b.dataset.x) return; b.dataset.x = 1; const n = b.lastChild; if(!n || n.nodeType !== 3) return; b.title = c.name; let t = limpo(n.nodeValue), ql = (t.match(QL) || []).map(x => x.trim().toUpperCase()); t = t.replace(QL, "").replace(/\s*[-–]\s*$/, "").trim() || n.nodeValue; n.nodeValue = t; if(ql.length){ const e = document.createElement("em"); e.className = "exQl"; e.textContent = [...new Set(ql)].slice(0, 2).join(" "); b.appendChild(e); } }); anda(); };
  const anda = () => { const S = window.__tvShown || [], U = new Set([0, 1].map(i => lastPlayed[i] && lastPlayed[i].url).filter(Boolean)), n = Date.now(); LI.querySelectorAll(":scope > div.item[data-i]").forEach(d => { const c = S[+d.dataset.i]; if(!c) return; d.classList.toggle("exOn", U.has(c.url)); if(c.kind !== "live") return; const g = nowNext(c), p = g && g.now ? Math.max(0, Math.min(100, (n - g.now.start) / (g.now.stop - g.now.start) * 100)) : NaN; if(isFinite(p)) d.style.setProperty("--p", p.toFixed(0) + "%"); else d.style.removeProperty("--p"); }); };
  new MutationObserver(enfeita).observe(LI, {childList:true});
  const mede = () => { const w = V.clientWidth; if(!w) return; V.classList.toggle("exN", w < 700); V.classList.toggle("exM", w < 940); const m = V.closest("main") || document.scrollingElement; const t = W.getBoundingClientRect().top + (m.scrollTop || 0), h = Math.min(innerHeight, m.getBoundingClientRect().bottom || innerHeight) - t - 14; V.style.setProperty("--exH", Math.max(420, Math.round(h)) + "px"); };
  let era = null; const passo = () => { if(currentView !== "tv" || document.hidden) return; const d = aDar() || V.classList.contains("cinema"); if(d !== era){ era = d; PL.classList.toggle("par", !d); } if(!d) vazio(); chips(); q(); };
  const _p = window.playChannel; window.playChannel = function(){ PL.classList.remove("par"); era = true; const r = _p.apply(this, arguments); setTimeout(() => { passo(); anda(); }, 300); return r; };
  const _s = window.show; window.show = function(v){ const r = _s.apply(this, arguments); if(currentView === "tv"){ passo(); mede(); enfeita(); requestAnimationFrame(mede); } return r; };
  setInterval(passo, 1000); setInterval(() => { if(currentView === "tv" && !document.hidden && !V.classList.contains("cinema")){ anda(); mede(); } }, 5000); addEventListener("resize", () => setTimeout(mede, 120)); if(window.ResizeObserver) new ResizeObserver(mede).observe(V);
  window.__ex = {mede, enfeita, passo}; if(currentView === "tv"){ passo(); mede(); enfeita(); }
  }catch(e){ console.log("explorar", e); }
})();
