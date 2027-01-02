/* v992: Cinema. Um palco em vez de filas: o filme escolhido enche o ecrã e dá-lhe a cor, as capas passam em arco à frente dele e a app diz a que horas acaba
   e se cabe na carga do carro. As coleções escolhem-se na fita de baixo; «Ver todos» mostra a grelha. */
(function(){
  if(window.ANDROID) return;
  try{
  const X = s => esc(String(s == null ? "" : s)), nz = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  const PLAT = [["Netflix", /netflix/], ["Disney+", /disney/], ["HBO Max", /\bhbo\b|\bmax\b/], ["Prime Video", /prime|amazon/], ["Apple TV+", /apple/], ["SkyShowtime", /sky ?showtime/], ["Paramount+", /paramount/], ["Hulu", /hulu/]];
  const S = {kind:LS.get("cnKind", "movie") === "series" ? "series" : "movie", gen:"", L:[], sel:null, mexeu:0, tk:0, col:"", C:[], pos:0, n:0, gr:0, lim:60};
  const INF = new Map();
  const css = document.createElement("style"); css.textContent = `
#v-cinema{position:fixed;inset:0;z-index:60;margin:0;padding:0;max-width:none;background:#06070a;color:#fff;display:flex;flex-direction:column;overflow:hidden;--h:clamp(190px,39vh,480px);--w:calc(var(--h) * .667);user-select:none;-webkit-user-select:none}
#v-cinema[hidden]{display:none}
#v-cinema button{font-family:inherit;color:#fff;border:0;cursor:pointer}
#v-cinema svg{width:22px;height:22px;fill:currentColor;flex:none}
/* luz da sala: a imagem do filme reduzida a poucos pontos e esticada; faz de desfoque sem custar à placa gráfica */
#cnLuz{position:absolute;inset:-6%;width:112%;height:112%;opacity:0;transition:opacity .9s}#cnLuz.on{opacity:.62}
.cnF{position:absolute;inset:0 0 24% 0;background:center 22%/cover no-repeat;opacity:0;transition:opacity .7s;-webkit-mask-image:linear-gradient(180deg,#000 52%,transparent);mask-image:linear-gradient(180deg,#000 52%,transparent)}
.cnF.on{opacity:1}.cnF.capa{left:38%;background-position:center 15%}
#cnSom{position:absolute;inset:0;background:linear-gradient(90deg,#06070aeb 0%,#06070ab0 34%,#06070a1a 68%,#06070a00),linear-gradient(0deg,#06070af2 0%,#06070a99 30%,#06070a00 58%),linear-gradient(180deg,#06070a99,#06070a00 16%)}
#cnTop{position:relative;z-index:4;flex:none;display:flex;align-items:center;gap:10px;padding:16px 22px 0;overflow-x:auto;scrollbar-width:none}
#cnTop .v{flex:1;min-width:4px}
.cnB{flex:none;min-height:50px;min-width:50px;padding:0 18px;border-radius:16px;background:#12151cd9;font-size:17px;font-weight:600;white-space:nowrap;display:inline-flex;align-items:center;justify-content:center;gap:9px}
.cnB:active,.cnG:active{filter:brightness(1.5)}.cnB.so{padding:0}
.cnSg{flex:none;display:flex;background:#12151cd9;border-radius:16px;padding:4px}.cnSg .cnB{min-height:42px;border-radius:12px;background:none;color:#c3cad5}.cnSg .cnB.on{background:#fff;color:#0a0c10}
.cnB.pri{background:#fff;color:#0a0c10;font-weight:700;padding:0 26px;font-size:18px}.cnB.fv.on{color:#ffd15a}
#v-cinema .cnB.pri,#v-cinema .cnSg .cnB.on{color:#0a0c10}
#cnHero{position:relative;z-index:3;flex:1 1 auto;min-height:0;padding:10px 26px 0;display:flex;flex-direction:column;justify-content:flex-end;box-sizing:border-box;overflow:hidden}
#cnHero>*{max-width:min(820px,68%);flex:none}
#cnHero.troca>*{animation:cnEnt .5s cubic-bezier(.2,.8,.2,1) both}#cnHero.troca>*:nth-child(3){animation-delay:.05s}#cnHero.troca>*:nth-child(4){animation-delay:.1s}#cnHero.troca>*:nth-child(5){animation:none}
@keyframes cnEnt{from{opacity:0;transform:translateX(26px)}}
#cnLb{font:600 15px/1.2 "CkTech",system-ui;color:#ffffffb8;min-height:18px}
#v-cinema h2{text-transform:none;letter-spacing:0;color:#fff;opacity:1;background:none;-webkit-text-fill-color:#fff}
#cnHero h2{margin:2px 0 6px;font:700 clamp(34px,7.2vh,84px)/1 "CkTech",system-ui;letter-spacing:-.015em;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;padding-bottom:.06em;text-wrap:balance}
#cnMeta{display:flex;flex-wrap:wrap;gap:4px 16px;font-size:17px;color:#ffffffd6;min-height:24px;max-height:52px;overflow:hidden}#cnMeta b{font-weight:700;color:#fff}#cnMeta .hr{color:#8df0b5}#cnMeta .hr.nao{color:#ffc46b}
#cnPlot{margin:8px 0 0;font-size:16.5px;line-height:1.42;color:#ffffffcf;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
#cnPlot:empty{display:none}
#cnBt{display:flex;gap:10px;max-width:none !important;overflow-x:auto;scrollbar-width:none;padding-top:14px;min-height:50px}
/* palco: capas em arco */
#cnPal{position:relative;z-index:2;flex:none;height:calc(var(--h) + 30px);margin-top:4px;perspective:1300px;perspective-origin:50% 42%;touch-action:pan-y;cursor:grab;overflow:hidden}
.cnC{position:absolute;left:50%;top:16px;width:var(--w);height:var(--h);margin-left:calc(var(--w) / -2);border-radius:14px;background:#171b24;overflow:hidden;will-change:transform;contain:layout paint}
.cnC img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;pointer-events:none}
.cnC .t{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:12px;text-align:center;font:600 19px/1.2 "CkTech",system-ui;color:#ffffffc9}
.cnC .e{position:absolute;inset:0;background:#06070a;opacity:0;pointer-events:none}
.cnC .n{position:absolute;left:10px;top:8px;font:700 58px/1 "CkTech",system-ui;text-shadow:0 2px 14px #000,0 0 3px #000;pointer-events:none}
.cnC .p,.cnG .p{position:absolute;left:10px;right:10px;bottom:10px;height:6px;border-radius:3px;background:#0009;overflow:hidden}.cnC .p i,.cnG .p i{display:block;height:100%;background:#fff}
#cnFita{position:relative;z-index:4;flex:none;display:flex;gap:4px;overflow-x:auto;scrollbar-width:none;padding:0 18px 14px;scroll-padding:0 120px}
#cnFita button{flex:none;min-height:52px;padding:0 16px;background:none;color:#aeb7c4;font:600 18px/1 "CkTech",system-ui;border-radius:14px;position:relative;white-space:nowrap}
#cnFita button.on{color:#fff}#cnFita button.on::after{content:"";position:absolute;left:16px;right:16px;bottom:5px;height:3px;border-radius:2px;background:#fff}
#cnFita button:active{background:#ffffff1c}
:is(#cnTop,#cnBt,#cnFita,#cnGr,#cnEps .l,#cnEps .h,#cnTmp)::-webkit-scrollbar{display:none}
#cnTmp{position:relative;z-index:4;flex:none;display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;padding:12px 26px 0}#cnTmp[hidden]{display:none}
#cnVaz{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;text-align:center;font-size:18px;line-height:1.45;color:#ffffffc2;padding:0 30px;pointer-events:none}#cnVaz:empty{display:none}
#v-cinema.tmp{--h:clamp(170px,35vh,440px)}#v-cinema.tmp #cnPlot{display:none}
@media (max-width:1120px){#cnTop.cg [data-a=barra]{padding:0}#cnTop.cg [data-a=barra] .tx{display:none}}
/* grelha */
#cnGr{display:none;position:relative;z-index:3;flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:none;padding:14px 26px 20px;grid-template-columns:repeat(auto-fill,minmax(clamp(128px,13vw,190px),1fr));gap:16px 14px;align-content:start}
#v-cinema.gr #cnGr{display:grid}#v-cinema.gr :is(#cnHero,#cnPal,#cnTmp){display:none}#v-cinema.gr .cnF{opacity:0}
.cnG{padding:0;background:none;text-align:left;min-width:0}.cnG .f{display:block;position:relative;aspect-ratio:2/3;border-radius:12px;overflow:hidden;background:#171b24}.cnG img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.cnG b{display:block;margin-top:7px;font-size:15.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.cnG small{color:#aeb7c4;font-size:14px}
.cnG.mais{grid-column:1/-1;min-height:54px;border-radius:16px;background:#ffffff1a;text-align:center;font-size:17px;font-weight:600}
/* episódios */
#cnEps{position:absolute;inset:0;z-index:8;background:#06070a;display:flex;flex-direction:column;padding:16px 26px 0}#cnEps[hidden]{display:none}
#cnEps .h{display:flex;gap:10px;align-items:center;overflow-x:auto;scrollbar-width:none;flex:none;padding-bottom:14px}#cnEps h2{margin:0 10px 0 4px;font:700 30px/1.1 "CkTech",system-ui;white-space:nowrap}#cnEps .h .on{background:#fff;color:#0a0c10 !important}
#cnEps .l{flex:1;min-height:0;overflow-y:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,400px),1fr));gap:12px;align-content:start;padding-bottom:30px;scrollbar-width:none}
.cnE{position:relative;display:flex;gap:14px;align-items:center;min-height:104px;padding:10px;border-radius:16px;background:#171b24;text-align:left;overflow:hidden}.cnE.sel{background:#2b3242}
.cnE .f{flex:none;width:150px;aspect-ratio:16/9;border-radius:10px;background:#262c39;overflow:hidden;position:relative;display:flex;align-items:center;justify-content:center;font:700 26px "CkTech",system-ui;color:#ffffff80}.cnE .f img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.cnE .x{min-width:0;flex:1}.cnE .x b{display:block;font-size:17px;line-height:1.25}.cnE .x small{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;margin-top:4px;font-size:14px;line-height:1.35;color:#b6bfcc}
.cnE .p{position:absolute;left:0;bottom:0;height:5px;background:#fff}
.cnV{padding:30px 0;font-size:18px;color:#ffffffc2}
@media (max-width:760px){#cnHero>*{max-width:100%}#cnHero{padding:8px 18px 0}#cnTop{padding:12px 14px 0}.cnF.capa{left:0}#v-cinema{--h:clamp(170px,32vh,320px)}#cnSom{background:linear-gradient(0deg,#06070af5 20%,#06070a99 60%,#06070a66)}.cnE .f{width:112px}.cnB .tx{display:none}}
@media (max-height:620px){#cnPlot{-webkit-line-clamp:1}#v-cinema{--h:clamp(130px,31vh,240px)}#cnHero h2{-webkit-line-clamp:1}}
@media (prefers-reduced-motion:reduce){#cnHero.troca>*{animation:none}.cnF,#cnLuz{transition:none}}
`; document.head.appendChild(css);
  const I = {x:"M6.4 5L5 6.4 10.6 12 5 17.6 6.4 19 12 13.4 17.6 19 19 17.6 13.4 12 19 6.4 17.6 5 12 10.6z", lupa:"M10 3a7 7 0 0 1 5.6 11.2l5 5-1.9 1.9-5-5A7 7 0 1 1 10 3zm0 2.6a4.4 4.4 0 1 0 0 8.8 4.4 4.4 0 0 0 0-8.8z", dado:"M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm3 3.4a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4zm8 0a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4zm-4 3.9a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4zm-4 3.9a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4zm8 0a1.7 1.7 0 1 0 0 3.4 1.7 1.7 0 0 0 0-3.4z", gr:"M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z", pal:"M8 4h8v16H8zM2 7h4v10H2zM18 7h4v10h-4z", play:"M7 4v16l13-8z", est:"M12 2.8l2.8 5.9 6.4.8-4.7 4.5 1.2 6.4L12 17.3l-5.7 3.1 1.2-6.4L2.8 9.5l6.4-.8z", exp:"M4 4h6v2H6v4H4zM14 4h6v6h-2V6h-4zM4 14h2v4h4v2H4zM18 14h2v6h-6v-2h4z"}, sv = k => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + I[k] + '"/></svg>';
  const sec = document.createElement("section"); sec.className = "view"; sec.id = "v-cinema"; sec.hidden = true;
  sec.innerHTML = '<canvas id="cnLuz" width="24" height="14"></canvas><div class="cnF"></div><div class="cnF"></div><div id="cnSom"></div><div id="cnTop"></div><div id="cnHero"><div id="cnLb"></div><h2 id="cnTi"></h2><div id="cnMeta"></div><div id="cnPlot"></div><div id="cnBt"></div></div><div id="cnTmp" hidden></div><div id="cnPal" role="listbox" aria-label="Títulos" tabindex="0"><div id="cnVaz"></div></div><div id="cnGr"></div><div id="cnFita" role="tablist"></div><div id="cnEps" hidden></div>';
  document.body.appendChild(sec); const PAL = $("cnPal"), GR = $("cnGr"), HERO = $("cnHero");
  /* «FR - Skyscraper (2018) MULTI» → título limpo e ano */
  const parte = c => { let n = String(c.name || ""), y = 0; const m = /[([ ]((?:19|20)\d\d)[)\]]?(?=\D|$)/.exec(n); if(m){ y = +m[1]; if(m.index > 2) n = n.slice(0, m.index); } n = n.replace(/^\s*[|[(]?[A-Z]{2,3}(?:[-/][A-Z]{2,3})?[|\])]?\s*[-:|–]\s*/, "").replace(/\s*[-–([|]\s*$/, "").trim(); return {t:n || c.name || "", y}; };
  const ordem = c => +(c.sid || (/\/(\d+)\.\w+$/.exec(c.url || "") || [])[1] || 0);   /* número do fornecedor: maior = juntado há menos tempo */
  const base = () => { const k = S.kind, hid = new Set((TVORG.grpHide || {})[k] || []), ch = new Set(TVORG.chHide || []);
    const sig = k + "|" + S.gen + "|" + channels.length + "|" + hid.size + "|" + ch.size; if(S.bs === sig) return S.bl; S.bs = sig;
    return S.bl = channels.filter(c => c.kind === k && !hid.has(c.group) && !ch.has(c.url) && !(window.__parHide && window.__parHide(c)) && (!S.gen || genresOfGroup(c.group).includes(S.gen))).map(c => [ordem(c), c]).sort((a, b) => b[0] - a[0]).map(x => x[1]); };
  /* o mesmo filme em várias línguas ou qualidades aparece uma só vez por fila */
  const semRep = (l, n) => { const v = new Set(), o = []; for(const c of l){ const p = parte(c), k = nz(p.t) + p.y; if(v.has(k)) continue; v.add(k); o.push(c); if(o.length >= n) break; } return o; };
  const capa = c => c.logo || (window.__ahCovers && window.__ahCovers.map[c.url]) || "";
  const favL = () => { try{ return channels.filter(c => c.kind === S.kind && favs.has(c.url)); }catch(e){ return []; } };

  /* ---------- coleções ---------- */
  const colecoes = () => { const all = base(), C = [], ser = S.kind === "series", ano = new Date().getFullYear(), mete = (id, n, L, o) => { if(L.length) C.push(Object.assign({id, n, L}, o)); };
    if(window.RES) mete("cont", "Continuar", window.RES.list(S.kind).slice(0, 30).map(e => Object.assign({}, e, {_pct:Math.round(e.p / e.d * 100)})));
    mete("nov", "Novidades", all);
    const tp = all.slice(0, 400).filter(c => +c.nota > 0 && +c.nota < 10).sort((a, b) => b.nota - a.nota); if(tp.length >= 5) mete("top", "Top 10", semRep(tp, 10), {top:1});
    if(all.length && cfg.xs && cfg.xu) C.push({id:"tempo", n:"Tenho tempo para…", L:S.tpL || [], tempo:1});
    mete("fav", "A minha lista", favL());
    try{ const R = LS.get("tvRecent", []) || [], u = R.find(x => x && x.kind === S.kind), g = u && genresOfGroup(u.group)[0]; if(g){ const vi = new Set(R.map(x => x.url)), l = all.filter(c => !vi.has(c.url) && genresOfGroup(c.group).includes(g)); if(l.length >= 4) mete("pq", "Porque viste " + parte(u).t.slice(0, 26), l); } }catch(e){}
    const es = all.filter(c => parte(c).y >= ano - 1); if(es.length >= 5) mete("est", "De " + (ano - 1) + " e " + ano, es);
    for(const g of GENRES){ const l = all.filter(c => genresOfGroup(c.group).includes(g[0])); if(l.length >= 6) mete("ge" + g[0], g[1].replace(/^\S+\s/, ""), l); }
    const gn = new Map(); for(const [n, re] of PLAT){ const l = all.filter(c => { let v = gn.get(c.group); if(v === undefined) gn.set(c.group, v = nz(c.group)); return re.test(v); }); if(l.length >= 5) mete("pl" + n, n, l); }
    return C; };
  const coleccao = () => S.C.find(c => c.id === S.col) || S.C.find(c => c.id === "cont") || S.C[0] || null;

  /* ---------- palco: só existem as capas que se veem ---------- */
  let PX = {W:0, pw:160, v:3}; const NO = new Map(); let raf = 0, alvo = null, vel = 0, tt = 0;
  /* com capas suficientes a coleção dá a volta: a seguir à última vem a primeira */
  const volta = () => S.L.length > 8 && !S.fixo, mod = k => volta() ? ((k % S.L.length) + S.L.length) % S.L.length : k, it = k => S.L[mod(k)];
  const mede = () => { const W = PAL.clientWidth || innerWidth, h = PAL.clientHeight - 30, pw = h * .667; PX = {W, pw, v:Math.min(9, Math.ceil((W / 2 - pw * .2) / (pw * .58)) + 1)}; };
  const no = i => { let b = NO.get(i); if(b) return b; const c = it(i), u = capa(c), p = parte(c), t = coleccao(); b = document.createElement("button"); b.type = "button"; b.className = "cnC"; b.tabIndex = -1; b.dataset.i = i; b.setAttribute("role", "option"); b.setAttribute("aria-label", c.kind === "episode" ? (c.group || "") + " " + c.name : p.t);
    b.innerHTML = '<span class="t">' + X(c.kind === "episode" ? c.group || c.name : p.t) + "</span>" + (u ? '<img alt="" decoding="async" referrerpolicy="no-referrer" src="' + X(imgSrc(u)) + '" onerror="this.remove()">' : "") + (t && t.top ? '<span class="n">' + (mod(i) + 1) + "</span>" : "") + (c._pct ? '<span class="p"><i style="width:' + c._pct + '%"></i></span>' : "") + '<span class="e"></span>'; PAL.appendChild(b); NO.set(i, b); return b; };
  const pinta = () => { if(!S.L.length) return; const vv = volta() ? Math.min(PX.v, (S.L.length - 2) / 2) : PX.v, a = volta() ? Math.ceil(S.pos - vv) : Math.max(0, Math.floor(S.pos - vv)), z = volta() ? Math.floor(S.pos + vv) : Math.min(S.L.length - 1, Math.ceil(S.pos + vv)); for(const [i, b] of NO) if(i < a || i > z){ b.remove(); NO.delete(i); }
    for(let i = a; i <= z; i++){ const b = no(i), d = i - S.pos, m = Math.min(1, Math.abs(d)), s = Math.sign(d), x = s * (m * .74 + Math.max(0, Math.abs(d) - 1) * .56) * PX.pw, r = -s * m * 38, f = -m * PX.pw * .42 - Math.max(0, Math.abs(d) - 1) * PX.pw * .1;
      b.style.transform = "translate3d(" + x.toFixed(1) + "px,0," + f.toFixed(1) + "px) rotateY(" + r.toFixed(2) + "deg)"; b.style.zIndex = 100 - Math.round(Math.abs(d) * 4); b.lastElementChild.style.opacity = Math.min(.72, m * .3 + Math.max(0, Math.abs(d) - 1) * .13).toFixed(2); } };
  const passo = t => { raf = 0; const dt = Math.min(.05, (t - tt) / 1000 || .016); tt = t; if(alvo == null || currentView !== "cinema"){ return; } const f = alvo - S.pos; /* mola sem ressalto */ S.pos += f * (1 - Math.exp(-dt * 11)); if(Math.abs(f) < .004){ S.pos = alvo; alvo = null; pinta(); return; } pinta(); raf = requestAnimationFrame(passo); };
  const vaiPara = (i, lb) => { if(!S.L.length) return; if(!volta()) i = Math.max(0, Math.min(S.L.length - 1, i)); alvo = i; if(!raf){ tt = performance.now(); raf = requestAnimationFrame(passo); } if(matchMedia("(prefers-reduced-motion: reduce)").matches){ S.pos = i; pinta(); } S.i = i; const c = it(i); if(!S.sel || S.sel.url !== c.url) destaca(c, lb); };
  const monta = (L, i, entra, fixo) => { S.fixo = !!fixo; NO.forEach(b => b.remove()); NO.clear(); S.L = L; mede(); S.i = i = Math.max(0, Math.min(L.length - 1, i || 0)); S.pos = i; alvo = null; if(!L.length) return; if(entra && !document.hidden) S.pos = i + (volta() ? 3.2 : Math.min(3.2, Math.max(0, L.length - 1 - i) + 1.2)); pinta(); vaiPara(i); };
  /* arrastar, com embalo */
  let dg = null; PAL.addEventListener("pointerdown", e => { if(e.button) return; S.mexeu = Date.now(); dg = {id:e.pointerId, x:e.clientX, y:e.clientY, p:S.pos, on:0, t:performance.now(), ux:e.clientX}; vel = 0; });
  addEventListener("pointermove", e => { if(!dg || e.pointerId !== dg.id) return; const dx = e.clientX - dg.x; if(!dg.on){ if(Math.abs(dx) < 9) return; if(Math.abs(e.clientY - dg.y) > Math.abs(dx) * 1.6){ dg = null; return; } dg.on = 1; alvo = null; try{ PAL.setPointerCapture(e.pointerId); }catch(x){} } const n = performance.now(); if(n > dg.t){ vel = vel * .6 + (dg.ux - e.clientX) / (n - dg.t) * .4; dg.t = n; dg.ux = e.clientX; } let q = dg.p - dx / (PX.pw * .6); const m = S.L.length - 1; if(!volta()){ if(q < 0) q *= .3; if(q > m) q = m + (q - m) * .3; } S.pos = q; if(!dg.r) dg.r = requestAnimationFrame(() => { if(dg) dg.r = 0; pinta(); }); });
  let fimD = 0; const larga = e => { if(!dg || e.pointerId !== dg.id) return; const on = dg.on, parado = performance.now() - dg.t > 90; dg = null; if(!on) return; fimD = Date.now(); vaiPara(Math.round(S.pos + (parado ? 0 : Math.max(-7, Math.min(7, vel * 3.2))))); S.tocou = true; }; addEventListener("pointerup", larga); addEventListener("pointercancel", larga);
  PAL.addEventListener("wheel", e => { e.preventDefault(); const n = Date.now(); if(n - (S.rd || 0) < 110) return; S.rd = n; S.tocou = true; vaiPara((S.i || 0) + Math.sign(e.deltaY || e.deltaX)); }, {passive:false});

  /* ---------- desenho ---------- */
  const filtroCarga = () => { try{ const c = car && car.charge_state; return c && c.charging_state === "Charging" && +c.minutes_to_full_charge > 0 ? Math.round(+c.minutes_to_full_charge) : 0; }catch(e){ return 0; } };
  const hmin = m => m < 60 ? m + " min" : Math.floor(m / 60) + " h" + (m % 60 ? " " + String(m % 60).padStart(2, "0") : "");
  const topo = () => { $("cnTop").classList.toggle("cg", !!filtroCarga()); const b = (a, k, t, c) => '<button class="cnB' + (t ? "" : " so") + (c ? " " + c : "") + '" data-a="' + a + '" aria-label="' + (t || {sair:"Sair do Cinema", pesq:"Pesquisar"}[a] || "") + '">' + (k ? sv(k) : "") + (t ? '<span class="tx">' + t + "</span>" : "") + "</button>", g = filtroCarga();
    $("cnTop").innerHTML = b("sair", "x") + '<div class="cnSg"><button class="cnB' + (S.kind === "movie" ? " on" : "") + '" data-a="movie">Filmes</button><button class="cnB' + (S.kind === "series" ? " on" : "") + '" data-a="series">Séries</button></div><span class="v"></span>' + (g ? '<span class="cnB" style="cursor:default">⚡ ' + hmin(g) + "</span>" : "") + b("sorte", "dado", "Surpreende-me") + b("grelha", S.gr ? "pal" : "gr", S.gr ? "Palco" : "Ver todos") + b("pesq", "lupa") + (window.__TESLA && window.__semBarra && !window.__semBarra.ja() ? b("barra", "exp", "Sem barra") : ""); };
  const fita = () => { const F = $("cnFita"), x = F.scrollLeft, c = coleccao(); F.innerHTML = S.C.map(k => '<button type="button" role="tab" data-col="' + X(k.id) + '" class="' + (c && c.id === k.id ? "on" : "") + '" aria-selected="' + !!(c && c.id === k.id) + '">' + X(k.n) + "</button>").join(""); F.scrollLeft = x; const on = F.querySelector(".on"); if(on){ const a = on.offsetLeft - F.offsetLeft; if(a < F.scrollLeft + 20 || a + on.offsetWidth > F.scrollLeft + F.clientWidth - 20) F.scrollTo({left:a - F.clientWidth / 2 + on.offsetWidth / 2, behavior:"smooth"}); } };
  const grelha = () => { if(!S.gr){ GR.innerHTML = ""; return; } GR.innerHTML = S.L.slice(0, S.lim).map((c, i) => { const p = parte(c), u = capa(c); return '<button type="button" class="cnG" data-g="' + i + '"><span class="f"><span style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;text-align:center;padding:10px;font-size:16px;font-weight:600;color:#ffffffc9">' + X(p.t) + "</span>" + (u ? '<img alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" src="' + X(imgSrc(u)) + '" onerror="this.remove()">' : "") + (c._pct ? '<span class="p"><i style="width:' + c._pct + '%"></i></span>' : "") + "</span><b>" + X(c.kind === "episode" ? c.group || c.name : p.t) + "</b><small>" + X([p.y || "", +c.nota > 0 && +c.nota < 10 ? "★ " + String((+c.nota).toFixed(1)).replace(".", ",") : ""].filter(Boolean).join(" · ")) + "&nbsp;</small></button>"; }).join("") + (S.L.length > S.lim ? '<button type="button" class="cnG mais" data-a="mais">Ver mais</button>' : ""); };
  function desenha(entra){ if(currentView !== "cinema") return; S.n = channels.length; S.C = colecoes(); const c = coleccao(), ant = S.sel && S.sel.url; topo(); fita(); sec.classList.toggle("gr", !!S.gr); $("cnTmp").hidden = !(c && c.tempo); sec.classList.toggle("tmp", !!(c && c.tempo) && !S.gr); $("cnVaz").textContent = "";
    if(!c){ monta([], 0); vazio(); $("cnVaz").textContent = "Ainda não há " + (S.kind === "movie" ? "filmes" : "séries") + ". Junta a tua lista IPTV nas Definições; se já a tens, espera que acabe de carregar."; grelha(); return; }
    S.col = c.id; if(c.tempo){ tempo(); return; } const L = semRep(c.L, 240); let i = ant ? L.findIndex(x => x.url === ant) : 0; if(i < 0 && S.sel && (S.sel.kind === S.kind || S.kind === "series" && S.sel.kind === "episode")){ L.unshift(S.sel); i = 0; }   /* veio da pesquisa: fica à frente da coleção */ monta(L, Math.max(0, i), entra === true || i < 0); if(S.sel && S.L.length) destaca(it(S.i), S.lb, 1); grelha(); }
  const vazio = () => { S.sel = null; S.tk++; fundo(""); $("cnLb").textContent = ""; $("cnTi").textContent = S.kind === "movie" ? "Filmes" : "Séries"; $("cnMeta").innerHTML = $("cnPlot").textContent = $("cnBt").innerHTML = ""; };

  async function info(c){ if(INF.has(c.url)) return INF.get(c.url); let i = {};
    if(!(cfg.xs && cfg.xu && cfg.xp)) return i;
    const id = (/\/movie\/[^/]+\/[^/]+\/(\d+)\./.exec(c.url || "") || [])[1], d = c.sid ? await xApi("get_series_info", "&series_id=" + c.sid) : id ? await xApi("get_vod_info", "&vod_id=" + id) : null;
    i = Object.assign({}, d && !Array.isArray(d.info) && d.info || {}); if(c.sid) i._eps = d && d.episodes || {}; if(INF.size > 80) INF.delete(INF.keys().next().value); INF.set(c.url, i); return i; }
  /* fundo em duas camadas que se trocam, e a luz da sala tirada da mesma imagem */
  const FD = [...sec.querySelectorAll(".cnF")]; let fk = 0, fu = "";
  const fundo = (u, ehCapa) => { const my = S.tk, lz = $("cnLuz"); if(!u){ fu = ""; FD.forEach(b => b.classList.remove("on")); lz.classList.remove("on"); return; } const s = imgSrc(u); if(s === fu) return; const im = new Image(); im.referrerPolicy = "no-referrer"; im.onload = () => { if(my !== S.tk) return; fu = s; const b = FD[fk ^= 1], o = FD[fk ^ 1]; b.style.backgroundImage = 'url("' + s.replace(/["\\\n]/g, encodeURIComponent) + '")'; b.classList.toggle("capa", !!ehCapa); b.classList.add("on"); o.classList.remove("on");
      try{ const g = lz.getContext("2d"); g.imageSmoothingQuality = "high"; const w = im.naturalWidth || 300, h = im.naturalHeight || 450, y = ehCapa ? h * .12 : 0; g.globalAlpha = lz.classList.contains("on") ? .9 : 1; g.drawImage(im, 0, y, w, Math.min(h - y, w * .9), 0, 0, 24, 14); lz.classList.add("on"); }catch(e){} }; im.onerror = () => { if(my === S.tk && !ehCapa && S.sel) fundo(capa(S.sel), 1); }; im.src = s; };
  /* minutos do filme, guardados para «Tenho tempo para…» não voltar a perguntar */
  const DUR = LS.get("cnDur", {}) || {}, kD = c => (c.sid ? "s" + c.sid : (/\/(\d+)\.\w+$/.exec(c.url || "") || [])[1] || "");
  const minutos = (i, c) => { let m = 0; const d = String(i.duration || ""), h = /^(\d+):(\d+)(?::(\d+))?/.exec(d); if(+i.duration_secs > 60) m = i.duration_secs / 60; else if(h) m = h[3] != null ? +h[1] * 60 + +h[2] : +h[1] * (+h[1] < 6 ? 60 : 1) + (+h[1] < 6 ? +h[2] : 0); else if(parseFloat(d) > 5) m = parseFloat(d); else if(+i.episode_run_time > 0) m = +i.episode_run_time; else if(+i.runtime > 5) m = +i.runtime; m = m > 4 && m < 420 ? Math.round(m) : 0; const k = kD(c); if(k && DUR[k] !== m){ DUR[k] = m; clearTimeout(minutos.t); minutos.t = setTimeout(() => { const K = Object.keys(DUR); K.slice(0, Math.max(0, K.length - 1500)).forEach(q => delete DUR[q]); LS.set("cnDur", DUR); }, 1500); } return m; };
  const acaba = (c, m) => { if(!m) return ""; const at = window.RES && c.kind !== "series" ? window.RES.at(c.url) / 60 : 0, f = Math.max(1, Math.round(m - at)), g = filtroCarga(), fim = hm(Date.now() + f * 60000); if(c.kind === "series") return g ? '<span class="hr">' + (g >= m ? "a carga dá para " + Math.floor(g / m) + (g / m >= 2 ? " episódios" : " episódio") : "um episódio passa " + (m - g) + " min da carga") + "</span>" : ""; return '<span class="hr' + (g && f > g + 3 ? " nao" : "") + '">' + (at ? "faltam " + hmin(f) + ", acaba às " : "acaba às ") + fim + (g ? f <= g + 3 ? ", dentro da carga" : ", " + hmin(f - g) + " depois da carga" : "") + "</span>"; };
  const botoes = c => { const f = favs.has(c.url), at = window.RES && c.kind !== "series" ? window.RES.at(c.url) : 0;
    $("cnBt").innerHTML = '<button class="cnB pri" data-a="ver">' + sv("play") + (c.kind === "series" ? "Ver episódios" : at ? "Continuar" : "Ver agora") + "</button>" + (c.kind === "episode" ? (c.sid ? '<button class="cnB" data-a="eps">Episódios</button>' : "") : '<button class="cnB fv' + (f ? " on" : "") + '" data-a="fav" aria-pressed="' + f + '">' + sv("est") + (f ? "Na minha lista" : "Guardar") + '</button><button class="cnB" data-a="det">Detalhes</button>'); };
  function destaca(c, lb, mesmo){ const my = ++S.tk, p = parte(c); S.sel = c; S.lb = lb || ""; if(!mesmo){ HERO.classList.remove("troca"); void HERO.offsetWidth; HERO.classList.add("troca"); }
    $("cnLb").textContent = S.lb || (c.kind === "episode" ? c.group || "" : ""); $("cnTi").textContent = c.kind === "episode" ? c.name.replace(/^T(\d+) E(\d+) · .*$/, (m, t, e) => "Temporada " + t + ", episódio " + e) : p.t;
    const nota = +c.nota > 0 && +c.nota < 10 ? +c.nota : 0, junta = (r, y, m, g) => [r ? "<b>★ " + r.toFixed(1).replace(".", ",") + "</b>" : "", y ? "<span>" + X(y) + "</span>" : "", m ? "<span>" + hmin(m) + (c.kind === "series" ? " por episódio" : "") + "</span>" : "", acaba(c, m), g ? "<span>" + X(String(g).split(/[,/|]/).slice(0, 3).map(x => x.trim()).join(", ")) + "</span>" : ""].filter(Boolean).join("");
    const m0 = DUR[kD(c)] || (c.d ? Math.round(c.d / 60) : 0); $("cnMeta").innerHTML = junta(nota, p.y, m0, ""); if(!mesmo) $("cnPlot").textContent = ""; botoes(c); NO.forEach((b, i) => b.setAttribute("aria-selected", String(i === S.i)));
    const jaI = INF.has(c.url); if(!jaI) fundo(capa(c), 1);
    /* espera um pouco: a passar depressa por vários títulos não pede a ficha de todos */
    setTimeout(async () => { if(my !== S.tk || currentView !== "cinema") return; let i; try{ i = await info(c); }catch(e){ return; } if(my !== S.tk) return;
      const y = String(i.releasedate || i.releaseDate || i.year || "").slice(0, 4), rt = parseFloat(i.rating) || (parseFloat(i.rating_5based) || 0) * 2; $("cnMeta").innerHTML = junta(rt > 0 && rt <= 10 ? rt : nota, y || p.y, minutos(i, c) || m0, i.genre);
      $("cnPlot").textContent = i.plot || i.description || ""; const b = Array.isArray(i.backdrop_path) ? i.backdrop_path[0] : i.backdrop_path; if(b) fundo(b); else fundo(i.movie_image || i.cover_big || i.cover || capa(c), 1); }, jaI ? 0 : 420); }

  /* ---------- «Tenho tempo para…»: títulos que acabam dentro do tempo que há ---------- */
  const tempo = async () => { const g = filtroCarga(), ser = S.kind === "series", op = [...(g >= 15 ? [[g, "Até acabar a carga, " + hmin(g)]] : []), ...(ser ? [[25, "25 min"], [45, "45 min"], [60, "1 hora"]] : [[90, "1 h 30"], [105, "1 h 45"], [120, "2 horas"], [150, "2 h 30"]])]; if(!op.some(o => o[0] === S.tmp)) S.tmp = op[0][0];
    $("cnTmp").innerHTML = op.map(o => '<button class="cnB" style="' + (o[0] === S.tmp ? "background:#fff;color:#0a0c10" : "") + '" data-tmp="' + o[0] + '">' + o[1] + "</button>").join(""); const my = S.tpk = (S.tpk || 0) + 1, T = S.tmp, all = semRep(base().slice().sort((a, b) => (+b.nota > 0 && +b.nota < 10 ? +b.nota : 5) - (+a.nota > 0 && +a.nota < 10 ? +a.nota : 5)).slice(0, 260), 160), cabe = c => { const m = DUR[kD(c)]; return m > 0 && m <= T && m >= Math.min(T * .45, 75); };
    monta(all.filter(cabe).slice(0, 60), 0, true, true); if(!S.L.length){ vazio(); $("cnTi").textContent = "Até " + hmin(T); } grelha(); const falta = all.filter(c => DUR[kD(c)] === undefined).slice(0, 36), vivo = () => my === S.tpk && currentView === "cinema" && coleccao() && coleccao().tempo; if(!S.L.length) $("cnVaz").textContent = falta.length ? "A ver quanto dura cada " + (ser ? "série" : "filme") + "…" : "Não encontrei nada que caiba em " + hmin(T) + ".";
    const um = async () => { while(falta.length && vivo() && S.L.length < 40){ const c = falta.shift(); try{ const i = await info(c); minutos(i, c); if(!vivo()) return; if(cabe(c)){ $("cnVaz").textContent = ""; if(!S.L.length) monta([c], 0, true, true); else { S.L.push(c); pinta(); } } }catch(e){ DUR[kD(c)] = DUR[kD(c)] || 0; } } }; await Promise.all([um(), um()]); if(!vivo()) return; S.fixo = false; if(S.L.length && !dg) pinta(); if(!S.L.length) $("cnVaz").textContent = "Não encontrei nada que caiba em " + hmin(T) + ". Experimenta mais tempo."; grelha(); };
  /* «Surpreende-me»: dá uma volta às capas e para num título bem cotado */
  const sorte = () => { const c = coleccao(); if(!c) return; if(c.tempo || c.id === "cont" || S.L.length < 6){ S.col = "nov"; S.sel = null; desenha(); } const n = S.L.length; if(n < 2) return; if(S.gr){ S.gr = 0; desenha(); } const B = S.L.map((x, i) => [i, +x.nota > 0 && +x.nota < 10 ? +x.nota : 5]).filter(x => x[0] !== mod(S.i)), bons = B.filter(x => x[1] >= 6.5), P = bons.length > 4 ? bons : B, j = P[Math.floor(Math.random() * P.length)][0]; S.tocou = true;
    if(volta()){ S.pos = j - Math.min(14, n - 1); vaiPara(j, "Escolha ao acaso"); return; } if(Math.abs(j - S.pos) > 14) S.pos = Math.max(0, Math.min(n - 1, j + (j > S.pos ? -14 : 14))); vaiPara(j, "Escolha ao acaso"); };
  /* ver: ecrã total; ao sair volta ao Cinema, no mesmo sítio */
  function toca(c){ try{ if(tvBlocked(c)){ toast("Vídeo só com o carro parado.", true); return; } }catch(e){}
    S.sel = c; if(window.__ah) window.__ah.pass = Date.now() + 3000; window.__fsFromHome = false; const st = $("stage"); if(!st.classList.contains("single")) st.classList.add("solo");
    show("tv"); setCinema(true); window.__fsFromCine = true; window.playChannel(c, 0); try{ window.__goFull && window.__goFull(); }catch(e){} }
  new MutationObserver(() => { if(!window.__fsFromCine || $("v-tv").classList.contains("cinema")) return; window.__fsFromCine = false; if(currentView !== "tv") return;
    [0, 1].forEach(s => { try{ const c = lastPlayed[s], v = $("vid" + s); if(c && window.RES && isFinite(v.duration)) window.RES.save(c, v.currentTime, v.duration); }catch(e){} });
    try{ tvHaltPlayback(); }catch(e){} setTimeout(() => show("cinema"), 0); }).observe($("v-tv"), {attributes:true, attributeFilter:["class"]});
  async function episodios(c, temp){ const E = $("cnEps"), my = S.ek = (S.ek || 0) + 1; E.hidden = false; const nome = c.kind === "episode" ? c.group : parte(c).t, topoE = '<div class="h"><button class="cnB so" data-a="efecha" aria-label="Voltar">' + sv("x") + "</button><h2>" + X(nome) + "</h2>";
    E.innerHTML = topoE + '</div><p class="cnV">A carregar episódios…</p>'; let i; const ch = {url:"series:" + c.sid, sid:c.sid, kind:"series", name:nome, logo:c.logo || ""};
    try{ i = await info(ch); }catch(e){ if(my === S.ek) E.innerHTML = topoE + '</div><p class="cnV">Não consegui carregar os episódios. Volta atrás e tenta outra vez.</p>'; return; } if(my !== S.ek) return;
    const b = xBase(), u = encodeURIComponent(cfg.xu), p = encodeURIComponent(cfg.xp), todos = [], T = [];
    Object.entries(i._eps || {}).forEach(([s, l]) => { if(!Array.isArray(l)) return; T.push(s); l.forEach(ep => { const f = ep.info && !Array.isArray(ep.info) ? ep.info : {}; todos.push({s, name:"T" + s + " E" + ep.episode_num + " · " + (ep.title || ""), logo:"", group:nome, id:"", kind:"episode", url:b + "/series/" + u + "/" + p + "/" + ep.id + "." + (ep.container_extension || "mp4"), _n:ep.episode_num, _t:String(ep.title || "").replace(/^.*?S\d+\s*E\d+\s*[-–:]?\s*/i, "").trim(), _i:f.movie_image || f.cover_big || "", _p:f.plot || "", _m:+f.duration_secs > 60 ? Math.round(f.duration_secs / 60) : 0}); }); });
    if(!todos.length){ E.innerHTML = topoE + '</div><p class="cnV">O fornecedor não tem episódios desta série.</p>'; return; }
    const R = window.RES ? window.RES.all() : {}, ult = todos.filter(e => R[e.url]).sort((a, z) => R[z.url].t - R[a.url].t)[0]; if(!temp || !T.includes(temp)) temp = ult ? ult.s : T[0];
    S.eps = todos; S.serie = ch;
    E.innerHTML = topoE + T.map(s => '<button class="cnB' + (s === temp ? " on" : "") + '" data-t="' + X(s) + '">Temporada ' + X(s) + "</button>").join("") + '</div><div class="l">' + todos.map((e, k) => e.s !== temp ? "" : '<button class="cnE' + (ult && ult.url === e.url ? " sel" : "") + '" data-e="' + k + '"><span class="f">' + X(e._n) + (e._i ? '<img alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" src="' + X(imgSrc(e._i)) + '" onerror="this.remove()">' : "") + '</span><span class="x"><b>' + X(e._n + ". " + (e._t || "Episódio " + e._n)) + "</b><small>" + X([e._m ? hmin(e._m) : "", e._p].filter(Boolean).join(" · ")) + "</small></span>" + (R[e.url] ? '<span class="p" style="width:' + Math.round(R[e.url].p / R[e.url].d * 100) + '%"></span>' : "") + "</button>").join("") + "</div>"; const s = E.querySelector(".cnE.sel"); if(s) s.scrollIntoView({block:"center"}); }
  const ver = c => { if(!c) return; if(c.kind === "series") episodios(c); else toca(c); };
  const muda = id => { if(S.col === id && !(coleccao() || {}).tempo){ S.sel = null; vaiPara(0); GR.scrollTop = 0; return; } S.col = id; S.sel = null; S.tocou = false; S.lim = 60; GR.scrollTop = 0; desenha(true); };
  sec.addEventListener("pointerdown", () => { S.mexeu = Date.now(); });
  sec.addEventListener("click", e => { const b = e.target.closest("button"); if(!b) return; const d = b.dataset;
    if(d.i != null){ if(Date.now() - fimD < 250) return; const i = +d.i; S.tocou = true; if(i === S.i && Math.abs(S.pos - i) < .4) ver(it(i)); else vaiPara(i); return; }
    if(d.g != null){ const i = +d.g; S.gr = 0; S.sel = null; S.tocou = true; sec.classList.remove("gr"); sec.classList.toggle("tmp", !!(coleccao() || {}).tempo); topo(); mede(); S.pos = i; vaiPara(i); pinta(); return; }
    if(d.col){ muda(d.col); return; } if(d.tmp){ S.tmp = +d.tmp; S.sel = null; tempo(); return; }
    if(d.t){ episodios(S.serie, d.t); return; }
    if(d.e != null){ window.EPL = {list:S.eps, series:S.serie}; toca(S.eps[+d.e]); return; }
    const a = d.a, c = S.sel;
    if(a === "movie" || a === "series"){ if(S.kind !== a){ S.kind = a; LS.set("cnKind", a); S.sel = null; S.col = ""; S.tocou = false; S.lim = 60; } desenha(true); }
    else if(a === "sair") show("tv");
    else if(a === "sorte") sorte(); else if(a === "grelha"){ S.gr = S.gr ? 0 : 1; desenha(); } else if(a === "mais"){ S.lim += 60; grelha(); }
    else if(a === "pesq"){ if(window.__ahPesq){ LS.set("ahSrK", S.kind); window.__ahPesq("", false); document.querySelector('#ahSrch [data-sk="' + S.kind + '"]').click(); } }
    else if(a === "barra") window.__semBarra.vai();
    else if(a === "efecha"){ S.ek++; $("cnEps").hidden = true; }
    else if(a === "eps") episodios(c);
    else if(a === "ver") ver(c);
    else if(a === "det" && window.showMovieInfo) window.showMovieInfo(c);
    else if(a === "fav" && c){ favs.has(c.url) ? favs.delete(c.url) : favs.add(c.url); LS.set("tvfavs", [...favs]); botoes(c); S.C = colecoes(); fita(); } });
  document.addEventListener("keydown", e => { if(currentView !== "cinema" || !$("cnEps").hidden || !$("ahSrch").hidden || !$("mvDlg").hidden || /^(INPUT|TEXTAREA|SELECT)$/.test((e.target || {}).tagName || "")) return; const k = e.key, j = S.C.findIndex(c => c.id === S.col); S.mexeu = Date.now(); if(k === "ArrowRight" || k === "ArrowLeft"){ e.preventDefault(); S.tocou = true; vaiPara((S.i || 0) + (k === "ArrowRight" ? 1 : -1)); } else if((k === "ArrowDown" || k === "ArrowUp") && !S.gr){ e.preventDefault(); const c = S.C[j + (k === "ArrowDown" ? 1 : -1)]; if(c) muda(c.id); } else if(k === "Enter" && (e.target === document.body || e.target === PAL)){ e.preventDefault(); ver(S.sel); } });
  /* pesquisa e detalhes abertos no Cinema: ver em ecrã total e voltar aqui */
  /* (na janela, para correr antes do «ecrã total ao escolher um canal») */
  window.addEventListener("click", e => { if(currentView !== "cinema" || !e.target.closest) return; const r = e.target.closest("#ahSrRes [data-i]"), g = e.target.closest("#mvGo"); if(!r && !g) return;
    const _p = window.playChannel, _s = window.openSeries, rep = () => { window.playChannel = _p; window.openSeries = _s; };
    window.playChannel = c => { rep(); if(c && c.kind === "live"){ window.__ah && (window.__ah.pass = Date.now() + 3000); show("tv"); return _p(c, 0); } toca(c); }; window.openSeries = c => { rep(); show("cinema"); destaca(c, ""); episodios(c); }; setTimeout(rep, 0);
    if(g){ e.preventDefault(); e.stopImmediatePropagation(); rep(); $("mvClose").click(); ver(S.sel); } }, true);
  /* destaque a rodar pelas novidades enquanto não se mexe; a hora a que acaba acompanha o relógio */
  setInterval(() => { if(currentView !== "cinema" || document.hidden) return; if(S.n !== channels.length){ desenha(); return; } const n = Date.now();
    if(n - (S.mn || 0) > 60000){ S.mn = n; topo(); if(S.sel && INF.has(S.sel.url) && !S.gr && $("cnEps").hidden && !dg) destaca(S.sel, S.lb, 1); }
    if(S.gr || S.tocou || S.L.length < 2 || (coleccao() || {}).tempo || n - S.mexeu < 9000 || n - (S.rt || 0) < 9000 || !$("cnEps").hidden || !$("ahSrch").hidden || !$("mvDlg").hidden) return; S.rt = n; vaiPara(volta() ? (S.i || 0) + 1 : ((S.i || 0) + 1) % S.L.length); }, 1500);
  addEventListener("resize", () => { clearTimeout(S.rz); S.rz = setTimeout(() => { if(currentView !== "cinema") return; mede(); pinta(); }, 250); });
  const _show = window.show; window.show = function(v){ const r = _show.apply(this, arguments); document.body.classList.toggle("cnV", currentView === "cinema");
    if(v === "cinema" && currentView === "cinema"){ document.querySelectorAll('.nav[data-view="tv"]').forEach(b => b.setAttribute("aria-current", "page")); S.rt = S.mexeu = Date.now(); if(!$("cnEps").hidden && S.serie) episodios(S.serie); desenha(!S.sel); } return r; };
  /* entradas: Início da TV e lista */
  const bt = () => { const b = document.createElement("button"); b.className = "btn"; b.type = "button"; b.textContent = "🍿 Cinema"; b.onclick = () => { S.tocou = false; S.sel = null; S.gr = 0; S.col = ""; $("cnEps").hidden = true; show("cinema"); }; return b; };
  const t = document.querySelector("#v-tvinicio .ahTop"); if(t) t.insertBefore(bt(), t.querySelector('[data-go="explore"]')); const bc = $("btnCinema"); if(bc){ bc.parentNode.insertBefore(bt(), bc); }
  window.__cine = {S, desenha, toca, sorte, vaiPara, colecoes};
  if(currentView === "cinema") show("cinema");
  }catch(e){ console.log("cinema", e); }
})();
