/* Cockpit — «Som e imagem»: graves, médios, agudos, modo noite e volume igual (cadeia em window.__amp.fx, index.html); contraste, cor, brilho e nitidez do vídeo.
   Também desvia o robô quando está por cima de um botão. */
(function(){
  "use strict";
  if(window.ANDROID) return;
  const $ = id => document.getElementById(id), g = (k, d) => { try{ return LS.get(k, d); }catch(e){ return d; } };
  const PS = {normal:["Normal", 0, 0, 0, 0], musica:["Música", 4, -1, 3, 0], voz:["Voz", -4, 4, 1, 0], graves:["Mais graves", 7, 0, 0, 0], noite:["Noite", 0, 0, 0, 1]};
  const PI = {normal:["Normal", 100, 100, 100, 0], vivo:["Vivo", 108, 122, 102, 50], cinema:["Cinema", 104, 94, 96, 20], dia:["Muito sol", 112, 112, 116, 40]};
  const som = () => Object.assign({b:0, m:0, t:0, noite:false, igual:!!window.__TESLA}, g("somFx", null) || {}), img = () => Object.assign({c:100, s:100, l:100, n:0}, g("imgFx", null) || {});
  /* ---- imagem: o filtro só existe quando há algo mudado ---- */
  const st = document.createElement("style"); document.head.appendChild(st);
  const poeImg = () => { const i = img(), muda = i.c !== 100 || i.s !== 100 || i.l !== 100; window.__nitidez = i.n / 100; st.textContent = muda ? `#vid0,#vid1,#cv0,#cv1{filter:contrast(${i.c}%) saturate(${i.s}%) brightness(${i.l}%)}` : ""; };
  poeImg();
  let D = null;
  const linha = (k, n, mi, ma, pa, u) => `<label class="sfL"><span>${n}</span><input type="range" data-k="${k}" min="${mi}" max="${ma}" step="${pa}"><b data-v="${k}" data-u="${u}"></b></label>`;
  const cria = () => { D = document.createElement("div"); D.id = "sfDlg"; D.hidden = true;
    D.innerHTML = `<div class="sfC" role="dialog" aria-label="Som e imagem"><div class="sfH"><h2>Som e imagem</h2><button type="button" data-f aria-label="Fechar">✕</button></div>
      <h3>Som</h3><div class="sfP" data-g="s">${Object.entries(PS).map(([k, v]) => `<button type="button" data-p="${k}">${v[0]}</button>`).join("")}</div>
      ${linha("b", "Graves", -8, 10, 1, " dB")}${linha("m", "Médios", -8, 8, 1, " dB")}${linha("t", "Agudos", -8, 8, 1, " dB")}
      <label class="sfT"><input type="checkbox" data-c="igual"><span><b>Volume igual</b><small>Canais, rádios e músicas ficam à mesma altura.</small></span></label>
      <label class="sfT"><input type="checkbox" data-c="noite"><span><b>Modo noite</b><small>Menos graves e sem picos altos.</small></span></label><p class="sfN" data-n="s"></p>
      <h3>Imagem da TV e dos filmes</h3><div class="sfP" data-g="i">${Object.entries(PI).map(([k, v]) => `<button type="button" data-p="${k}">${v[0]}</button>`).join("")}</div>
      ${linha("c", "Contraste", 80, 130, 2, " %")}${linha("s", "Cor", 50, 150, 2, " %")}${linha("l", "Brilho", 80, 130, 2, " %")}${linha("n", "Nitidez", 0, 100, 10, " %")}
      <p class="sfN">A nitidez só atua nos canais 1080i, que são desenhados pela app.</p></div>`;
    document.body.appendChild(D);
    D.addEventListener("click", e => { if(e.target === D || e.target.closest("[data-f]")){ D.hidden = true; return; } const b = e.target.closest("[data-p]"); if(!b) return; const k = b.dataset.p; if(b.parentNode.dataset.g === "s"){ const v = PS[k]; gs({b:v[1], m:v[2], t:v[3], noite:!!v[4]}); } else { const v = PI[k]; gi({c:v[1], s:v[2], l:v[3], n:v[4]}); } });
    D.addEventListener("input", e => { const k = e.target.dataset.k; if(!k) return; const v = +e.target.value; /[bmt]/.test(k) ? gs({[k]:v}) : gi({[k]:v}); });
    D.addEventListener("change", e => { const k = e.target.dataset.c; if(k) gs({[k]:e.target.checked}); });
    document.addEventListener("keydown", e => { if(e.key === "Escape" && !D.hidden) D.hidden = true; }); };
  const gs = o => { LS.set("somFx", Object.assign(som(), o)); try{ __amp.fxPoe(); }catch(e){} pinta(); }, gi = o => { LS.set("imgFx", Object.assign(img(), o)); poeImg(); pinta(); };
  const pinta = () => { const s = som(), i = img(), T = Object.assign({}, {b:s.b, m:s.m, t:s.t}, {c:i.c, s:i.s, l:i.l, n:i.n}); for(const k in T){ const r = D.querySelector(`[data-k="${k}"]`), b = D.querySelector(`[data-v="${k}"]`); if(document.activeElement !== r || +r.value !== T[k]) r.value = T[k]; b.textContent = (/[bmt]/.test(k) && T[k] > 0 ? "+" : "") + T[k] + b.dataset.u; }
    D.querySelector('[data-c="igual"]').checked = !!s.igual; D.querySelector('[data-c="noite"]').checked = !!s.noite;
    D.querySelectorAll('[data-g="s"] button').forEach(b => { const v = PS[b.dataset.p]; b.setAttribute("aria-pressed", String(v[1] === s.b && v[2] === s.m && v[3] === s.t && !!v[4] === !!s.noite)); }); D.querySelectorAll('[data-g="i"] button').forEach(b => { const v = PI[b.dataset.p]; b.setAttribute("aria-pressed", String(v[1] === i.c && v[2] === i.s && v[3] === i.l && v[4] === i.n)); });
    /* diz quando o que está a tocar não deixa mexer no som */
    const W = window.__wamp, yt = W && W.cur && W.cur.yt && !W.cur.viaBox && W.playing && W.playing(), a = [...document.querySelectorAll("video,audio")].filter(x => !x.paused && !x.muted && x.currentTime > 0 && !x.loop);
    D.querySelector('[data-n="s"]').textContent = yt ? "Esta música toca no leitor do YouTube, que não deixa mexer no som. Liga «Som pela box»." : a.length && !a.some(x => x._amp || x._noAmp) && !(window.__sa && (__sa.on(0) || __sa.on(1))) ? "O que está a tocar vem direto do outro site e não deixa mexer no som. Nas rádios, liga «Som pela box»." : ""; };
  window.__somImg = () => { if(!D) cria(); D.hidden = false; try{ __amp.refresh(); }catch(e){} pinta(); setTimeout(() => { if(!D.hidden) pinta(); }, 900); };
  document.addEventListener("click", e => { const b = e.target.closest && e.target.closest("[data-som]"); if(b){ e.preventDefault(); window.__somImg(); } });
  const bot = (ao, antes) => { if(!ao) return; const b = document.createElement("button"); b.type = "button"; b.className = "btn"; b.dataset.som = "1"; b.textContent = "🎚 Som e imagem"; antes ? ao.before(b) : ao.after(b); };
  const mete = () => { bot($("btnMute")); bot($("chMute")); bot(document.querySelector("#radioPanel .somBoxBtn")); };
  document.readyState === "loading" ? document.addEventListener("DOMContentLoaded", mete) : mete();
  const css = document.createElement("style"); css.textContent = `#sfDlg{position:fixed;inset:0;z-index:9400;background:#000a;display:grid;place-items:center;padding:14px}#sfDlg[hidden]{display:none}#sfDlg .sfC{width:min(620px,100%);max-height:94vh;overflow-y:auto;background:var(--panel,#121a2a);border:1px solid var(--line);border-radius:22px;padding:18px 22px;color:var(--fg)}
    #sfDlg .sfH{display:flex;justify-content:space-between;align-items:center}#sfDlg h2{font-size:21px;letter-spacing:0;text-transform:none;color:var(--fg)}#sfDlg h3{margin:16px 0 8px;font-size:16px;color:var(--muted)}#sfDlg .sfH button{width:52px;height:52px;border-radius:50%;border:1px solid var(--line);background:var(--panel-2);color:var(--fg);font-size:20px;cursor:pointer}
    #sfDlg .sfP{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:8px}#sfDlg .sfP button{min-height:50px;padding:0 18px;border-radius:999px;border:1px solid var(--line);background:var(--panel-2);color:var(--fg);font:600 16px/1 inherit;font-family:inherit;cursor:pointer}#sfDlg .sfP button[aria-pressed="true"]{background:var(--accent);color:#04121f;border-color:transparent}
    #sfDlg .sfL{display:grid;grid-template-columns:96px 1fr 74px;align-items:center;gap:12px;min-height:46px;font-size:16px}#sfDlg .sfL input{width:100%;height:32px;accent-color:var(--accent)}#sfDlg .sfL b{text-align:right;font-variant-numeric:tabular-nums}
    #sfDlg .sfT{display:flex;gap:14px;align-items:center;min-height:56px}#sfDlg .sfT input{width:26px;height:26px;accent-color:var(--accent);flex:none}#sfDlg .sfT b,#sfDlg .sfT small{display:block}#sfDlg .sfT small{font-size:14px;color:var(--muted)}#sfDlg .sfN{margin:4px 0 0;font-size:14px;color:var(--muted)}#sfDlg .sfN:empty{display:none}`; document.head.appendChild(css);
  /* ---- robô: se tem um botão ou um campo por baixo, encolhe para a beira do ecrã ---- */
  const BT = "button,a,input,select,textarea,label,[role=button],.stat,.act";
  let pd = null; document.addEventListener("pointerdown", () => { pd = 1; }, true); addEventListener("scroll", () => { pd = 1; }, true);
  setInterval(() => { const b = $("avBox"); if(!b || document.hidden || !b.classList.contains("kCorner") || b.classList.contains("hidden")) return; const w = b.offsetWidth * .58, h = b.offsetHeight * .58, x1 = b.offsetLeft + b.offsetWidth, y1 = b.offsetTop + b.offsetHeight; if(!w) return; let n = false;
    for(const [u, v] of [[.2, .25], [.5, .25], [.8, .25], [.2, .6], [.5, .6], [.8, .6], [.5, .92]]){ const x = x1 - w + w * u, y = y1 - h + h * v; if(x >= innerWidth || y >= innerHeight) continue; if(document.elementsFromPoint(x, y).some(e => !b.contains(e) && e.id !== "avSay" && e.closest(BT) && !b.contains(e.closest(BT)))){ n = true; break; } } b.classList.toggle("desvia", n); pd = null; }, 900);
})();
