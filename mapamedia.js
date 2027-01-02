/* v991: música e rádio sobre o mapa. Barra com o que está a tocar e painel de pesquisa com Música, Rádio, Favoritos e Recentes.
   A pesquisa não mexe na fila que está a tocar: só muda quando se escolhe um resultado. Nada sai do aparelho além da própria pesquisa. */
(function(){ try{
  const mb = document.querySelector(".navmapbox"); if(!mb) return;
  const st = document.createElement("style"); st.textContent = `
#nvMedia{display:flex;position:absolute;left:16px;bottom:16px;z-index:900;align-items:center;gap:8px;padding:7px 9px;border-radius:20px;background:#0c111af2;color:#fff;box-shadow:0 10px 28px #0008;max-width:min(580px,calc(100% - 32px));box-sizing:border-box;border:1px solid #ffffff1a}
#nvMedia.off>*:not(.srch):not(.tgl){display:none !important}
#nvMedia.mini{padding:5px;gap:0}
#nvMedia.mini>*:not(.tgl){display:none !important}
#nvMedia .cp{flex:none;width:46px;height:46px;border-radius:11px;background:#ffffff14;overflow:hidden;display:flex;align-items:center;justify-content:center;font-size:20px}
#nvMedia .cp img{width:100%;height:100%;object-fit:cover}
#nvMedia .tt{flex:1;min-width:0;cursor:pointer}
#nvMedia .tt b,#nvMedia .tt span{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#nvMedia .tt b{font-size:17px;line-height:1.25}
#nvMedia .tt span{font-size:14px;color:#b4c1d0;line-height:1.3}
#nvMedia button{flex:none;width:46px;height:46px;border-radius:50%;border:0;background:#ffffff14;color:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;padding:0}
#nvMedia button svg,#nvMediaSrch svg{width:22px;height:22px;fill:currentColor;flex:none}
#nvMedia button.pp{background:var(--accent,#3d9bff);color:#fff}
#nvMedia button.fv[aria-pressed="true"],#nvMediaSrch .st[aria-pressed="true"]{color:#ffd15a}
#nvMedia button.tgl{width:34px;background:transparent;color:#b4c1d0}
#nvMedia.mini button.tgl{width:46px;color:#fff}
#nvMedia button:active,#nvMediaSrch button:active{filter:brightness(1.4)}
.navmapbox.mdP #nvMedia .pv,.navmapbox.mdP #nvMedia .fv,.navmapbox.mdX #nvMedia .cp,.navmapbox.mdX #nvMedia .nx{display:none}
.navmapbox.mdP #nvMediaSrch .tabs{gap:4px}
.navmapbox.mdP #nvMediaSrch .tabs button{font-size:13.5px;padding:0 2px}
.navmapbox.mdX #nvMediaSrch .tabs button{font-size:12px}
.navmapbox.mdX #nvMediaSrch .tabs .x{width:32px}
.navmapbox.mdX #nvMediaSrch .l .c,.navmapbox.mdX #nvMediaSrch .l .d{display:none}
#nvMediaSrch{display:none;position:absolute;left:16px;bottom:84px;z-index:1101;width:min(480px,calc(100% - 16px));box-sizing:border-box;max-height:70vh;background:#0c111afa;color:#fff;border-radius:20px;padding:12px;box-shadow:0 12px 34px #0009;border:1px solid #ffffff24;flex-direction:column;gap:10px}
#nvMediaSrch.on{display:flex}
#nvMediaSrch>*{flex:none}
#nvMediaSrch button{border:0;color:#fff;cursor:pointer;font:600 16px/1.2 inherit;font-family:inherit}
#nvMediaSrch .tabs{display:flex;gap:6px}
#nvMediaSrch .tabs button{flex:1;min-width:0;border-radius:12px;min-height:44px;background:#ffffff12;font-size:15px;padding:0 4px;overflow:hidden;text-overflow:ellipsis}
#nvMediaSrch .tabs button[aria-selected="true"]{background:var(--accent,#3d9bff)}
#nvMediaSrch .tabs .x{flex:none;width:44px;font-size:18px}
#nvMediaSrch form{display:flex;gap:6px;align-items:stretch}
#nvMediaSrch .cx{flex:1;min-width:0;position:relative}
#nvMediaSrch input{width:100%;box-sizing:border-box;height:48px;border-radius:14px;border:1px solid #ffffff2a;background:#ffffff10;color:#fff;padding:0 46px 0 14px;font-size:17px}
#nvMediaSrch input::-webkit-search-cancel-button{display:none}
#nvMediaSrch .lp{position:absolute;right:0;top:0;width:46px;height:48px;background:transparent;color:#b4c1d0}
#nvMediaSrch .mic,#nvMediaSrch .go{min-width:52px;border-radius:14px;background:#ffffff18;display:flex;align-items:center;justify-content:center}
#nvMediaSrch .go{background:var(--accent,#3d9bff)}
#nvMediaSrch .mic.on{background:#e5484d}
#nvMediaSrch .ch{display:flex;gap:8px;overflow-x:auto;scrollbar-width:none}
#nvMediaSrch .ch::-webkit-scrollbar{display:none}
#nvMediaSrch .ch:empty{display:none}
#nvMediaSrch .ch button{flex:none;min-height:42px;border-radius:12px;padding:0 14px;background:#ffffff14;font-size:15px;max-width:250px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#nvMediaSrch .ch button.s{background:#3d9bff40;outline:1px solid #3d9bff}
#nvMediaSrch .res{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;touch-action:pan-y}
#nvMediaSrch .l{display:flex;align-items:center;border-radius:12px}
#nvMediaSrch .l.on{background:#3d9bff33}
#nvMediaSrch .l .b{flex:1;min-width:0;display:flex;align-items:center;gap:12px;text-align:left;background:transparent;padding:6px 8px;min-height:60px}
#nvMediaSrch .l .c{flex:none;width:48px;height:48px;border-radius:10px;background:#ffffff14;display:flex;align-items:center;justify-content:center;overflow:hidden;font-size:20px}
#nvMediaSrch .l .c img{width:100%;height:100%;object-fit:cover}
#nvMediaSrch .l .n{flex:1;min-width:0}
#nvMediaSrch .l .n b,#nvMediaSrch .l .n i{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-style:normal}
#nvMediaSrch .l .n b{font-size:17px}
#nvMediaSrch .l .n i{font-size:14px;color:#b4c1d0;font-weight:400;margin-top:2px}
#nvMediaSrch .l .d{flex:none;font-size:14px;color:#b4c1d0;font-weight:400}
#nvMediaSrch .st{display:flex;align-items:center;justify-content:center;flex:none;width:50px;height:56px;background:transparent;color:#8fa0b4}
#nvMediaSrch .m{color:#b4c1d0;font-size:15px;padding:12px 8px;line-height:1.4}
#nvMediaSrch h4{margin:8px 8px 4px;font-size:14px;font-weight:600;color:#b4c1d0}
`; document.head.appendChild(st);
  const E = t => String(t == null ? "" : t).replace(/[&<>"]/g, c => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;"}[c]));
  const I = {prev:"M6 5h3v14H6zM20 5v14L10 12z", next:"M15 5h3v14h-3zM4 5v14l10-7z", play:"M7 4v16l13-8z", pause:"M6 4h4v16H6zM14 4h4v16h-4z", lupa:"M10 3a7 7 0 0 1 5.6 11.2l5 5-1.9 1.9-5-5A7 7 0 1 1 10 3zm0 2.6a4.4 4.4 0 1 0 0 8.8 4.4 4.4 0 0 0 0-8.8z", mic:"M12 3a3.2 3.2 0 0 1 3.2 3.2v5a3.2 3.2 0 0 1-6.4 0v-5A3.2 3.2 0 0 1 12 3zM5.5 11h2.2a4.3 4.3 0 0 0 8.6 0h2.2a6.5 6.5 0 0 1-5.4 6.4V21h-2.2v-3.6A6.5 6.5 0 0 1 5.5 11z", est:"M12 2.8l2.8 5.9 6.4.8-4.7 4.5 1.2 6.4L12 17.3l-5.7 3.1 1.2-6.4L2.8 9.5l6.4-.8z", baixo:"M5 8.5l7 7 7-7 1.8 1.8L12 19 3.2 10.3z", nota:"M9 4l11-2v13.5a3.5 3.5 0 1 1-2.4-3.3V7L11.4 8.1v9.4A3.5 3.5 0 1 1 9 14.2z"};
  const sv = k => '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + I[k] + '"/></svg>';
  const bt = (c, k, n) => { const b = document.createElement("button"); b.type = "button"; b.className = c; b.innerHTML = sv(k); b.setAttribute("aria-label", n); return b; };
  const log = (e, d) => { try{ LZ.log("média no mapa: " + e, d); }catch(x){} };
  const temAmp = () => !window.ANDROID && !!window.__wamp;
  const sem = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

  /* ---------- o que se guarda ---------- */
  const musSo = t => ({src:t.src, title:t.title, artist:t.artist, art:t.art || "", dur:t.dur || 0, url:t.url || "", yt:t.yt || "", full:!!t.full});   /* sem os endereços da box, que caducam */
  const idM = t => t.yt ? "y" + t.yt : sem(t.artist + "|" + t.title);
  const le = (k, d) => { try{ const v = LS.get(k, d); return Array.isArray(v) ? v : d; }catch(e){ return d; } };
  const favM = () => le("mdFavs", []), eFavM = t => favM().some(x => idM(x) === idM(t)), eFavR = s => radioFavs.some(f => f.id === s.id);
  const trocaM = t => { const L = favM(), i = L.findIndex(x => idM(x) === idM(t)); if(i >= 0) L.splice(i, 1); else L.unshift(musSo(t)); LS.set("mdFavs", L.slice(0, 200)); return i < 0; };
  const trocaR = s => { const i = radioFavs.findIndex(f => f.id === s.id); if(i >= 0) radioFavs.splice(i, 1); else radioFavs.unshift(s); LS.set("radioFavs", radioFavs); try{ radioUpdFav(); if(radioTab === "fav") renderRadios(radioFavs); }catch(e){} return i < 0; };
  const recente = (k, o) => { const id = k === "m" ? idM(o) : o.id, L = le("mdRec", []).filter(x => x.k !== k || (k === "m" ? idM(x.o) : x.o.id) !== id); L.unshift({k, o:k === "m" ? musSo(o) : {id:o.id, name:o.name, url:o.url, logo:o.logo, fav0:o.fav0, home:o.home, tags:o.tags, hls:o.hls, cc:o.cc}}); LS.set("mdRec", L.slice(0, 40)); };
  const buscou = (k, q) => { const L = le("mdQ", []).filter(x => !(x.k === k && sem(x.q) === sem(q))); L.unshift({k, q}); LS.set("mdQ", L.slice(0, 24)); };

  /* ---------- barra ---------- */
  const bar = document.createElement("div"); bar.id = "nvMedia";
  const cp = document.createElement("span"), tt = document.createElement("span"); cp.className = "cp"; tt.className = "tt"; tt.innerHTML = "<b></b><span></span>";
  const bP = bt("pv", "prev", "Anterior"), bT = bt("pp", "play", "Tocar ou pausa"), bN = bt("nx", "next", "Seguinte"), bF = bt("fv", "est", "Guardar nos favoritos"), bS = bt("srch", "lupa", "Pesquisar música ou rádio"), bM = bt("tgl", "baixo", "Esconder barra de média");
  [cp, tt, bP, bT, bN, bF, bS, bM].forEach(x => bar.appendChild(x)); mb.appendChild(bar);
  const agora = () => { try{ const q = window.__mdQuem ? window.__mdQuem() : "", W = window.__wamp;
    if(q === "amp"){ const c = W.cur; return {k:"m", o:c, t:c.title || "A tocar", s:c.artist || "", img:c.art || "", p:W.E.paused(), abre:W.E.paused() && !W.pausa}; }
    if(q === "radio"){ const a = document.getElementById("radioAud"), f = String(rnLast || ""); return {k:"r", o:radioCur, t:radioCur.name || "Rádio", s:f, img:radioCur.logo || "", p:!a || a.paused, abre:!!a && !a.paused && a.readyState < 3, faixa:f}; }
    if(q === "tv"){ const i = lastPlayed[tvTarget] ? tvTarget : lastPlayed[0] ? 0 : 1, v = document.getElementById("vid" + i); return {k:"t", t:lastPlayed[i].name || "TV", s:"TV", img:lastPlayed[i].logo || "", p:!v || v.paused}; } }catch(e){} return null; };
  let ass = null;
  const pinta = () => { const m = agora(), fav = m && (m.k === "m" ? eFavM(m.o) : m.k === "r" ? eFavR(m.o) : 0), x = m ? [m.k, m.t, m.s, m.img, m.p, m.abre, fav].join("|") : ""; if(x === ass) return; ass = x;
    bar.classList.toggle("off", !m); if(m){ tt.firstChild.textContent = m.t; tt.lastChild.textContent = m.abre ? "A abrir…" : m.s; tt.lastChild.hidden = !(m.abre || m.s);
      if(cp.dataset.u !== m.img + m.k){ cp.dataset.u = m.img + m.k; cp.innerHTML = m.img ? '<img alt="" src="' + E(m.img) + '">' : m.k === "r" ? "📻" : m.k === "t" ? "📺" : "🎵"; const im = cp.querySelector("img"); if(im) im.onerror = () => { cp.textContent = m.k === "r" ? "📻" : m.k === "t" ? "📺" : "🎵"; }; }
      bT.innerHTML = sv(m.p && !m.abre ? "play" : "pause"); bF.style.visibility = m.k === "t" ? "hidden" : ""; bF.setAttribute("aria-pressed", String(!!fav)); }
    if(aberto()) marca(); };
  const act = a => { try{ window.__wheelAct && window.__wheelAct(a); }catch(e){} setTimeout(pinta, 150); setTimeout(pinta, 700); };
  bT.onclick = () => act("toggle"); bP.onclick = () => act("prev"); bN.onclick = () => act("next");
  bF.onclick = () => { const m = agora(); if(!m || m.k === "t") return; const on = m.k === "m" ? trocaM(m.o) : trocaR(m.o); toast(on ? "Guardado nos favoritos." : "Retirado dos favoritos."); pinta(); if(aberto() && aba === "fav") desenha(); };
  const mini = on => { bar.classList.toggle("mini", on); bM.innerHTML = sv(on ? "nota" : "baixo"); bM.setAttribute("aria-label", on ? "Mostrar barra de média" : "Esconder barra de média"); if(on) fecha(); };
  bM.onclick = () => { const on = !bar.classList.contains("mini"); LS.set("nvMediaMini", on); mini(on); };

  /* ---------- painel ---------- */
  const box = document.createElement("div"); box.id = "nvMediaSrch"; box.setAttribute("role", "dialog"); box.setAttribute("aria-label", "Música e rádio");
  box.innerHTML = '<div class="tabs" role="tablist"><button type="button" data-t="amp">Música</button><button type="button" data-t="radio">Rádio</button><button type="button" data-t="fav">Favoritos</button><button type="button" data-t="rec">Recentes</button><button type="button" class="x" aria-label="Fechar">✕</button></div>' +
    '<form><div class="cx"><input type="search" autocomplete="off" enterkeyhint="search"><button type="button" class="lp" aria-label="Limpar" hidden>✕</button></div><button type="button" class="mic" aria-label="Pesquisar por voz">' + sv("mic") + '</button><button type="submit" class="go" aria-label="Procurar">' + sv("lupa") + '</button></form><div class="ch"></div><div class="res"></div>';
  mb.appendChild(box);
  const inp = box.querySelector("input"), res = box.querySelector(".res"), ch = box.querySelector(".ch"), form = box.querySelector("form"), lp = box.querySelector(".lp"), mic = box.querySelector(".mic");
  let aba = LS.get("mdAba", "amp"), pedido = 0, linhas = [], ult = {amp:null, radio:null}, txt = {amp:"", radio:""};
  const aberto = () => box.classList.contains("on");
  const arruma = () => window.__mdArruma && window.__mdArruma();
  const fecha = () => { box.classList.remove("on"); try{ inp.blur(); }catch(e){} };
  const FONTES = [["youtube", "YouTube Music"], ["audius", "Audius"], ["itunes", "iTunes, 30 s"]], nomeF = k => (FONTES.find(f => f[0] === k) || [0, k])[1];
  const fonte = () => { const f = LS.get("wampSrc", "audius"); return f === "youtube" && !cfg.ytKey ? "audius" : f; };
  const GEN = [["Populares", ""], ["Notícias", "news"], ["Pop", "pop"], ["Rock", "rock"], ["Fado", "fado"], ["Anos 80", "80s"], ["Dança", "dance"], ["Jazz", "jazz"], ["Clássica", "classical"], ["Brasil", "brazil"]]; let gen = "";
  const mmss = s => { s = Math.round(s || 0); return s ? Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0") : ""; };
  const PAIS = c => { if(!c || c === "PT") return ""; try{ return new Intl.DisplayNames(["pt-PT"], {type:"region"}).of(c) || ""; }catch(e){ return c; } };
  const aviso = (t, b, f) => { linhas = []; res.innerHTML = '<div class="m"></div>'; res.firstChild.textContent = t; if(b){ const x = document.createElement("button"); x.type = "button"; x.textContent = b; x.style.cssText = "min-height:44px;border-radius:12px;padding:0 16px;background:#ffffff18;margin:0 8px"; x.onclick = f; res.appendChild(x); } };
  const lista = L => { linhas = L; res.scrollTop = 0; res.innerHTML = L.map((x, i) => { if(x.h) return "<h4>" + E(x.h) + "</h4>"; const m = x.k === "m", o = x.o, img = m ? o.art : o.logo;
      return '<div class="l" data-i="' + i + '"><button type="button" class="b"><span class="c">' + (img ? '<img alt="" loading="lazy" decoding="async" src="' + E(img) + '">' : m ? "🎵" : "📻") + '</span><span class="n"><b>' + E(m ? o.title : o.name) + "</b><i>" + E(m ? o.artist : [PAIS(o.cc), o.tags].filter(Boolean).join(" · ") || "Rádio") + '</i></span><span class="d">' + (m ? o.full ? mmss(o.dur) : "30 s" : "") + '</span></button><button type="button" class="st" aria-label="Favorito" aria-pressed="' + (m ? eFavM(o) : eFavR(o)) + '">' + sv("est") + "</button></div>"; }).join("");
    res.querySelectorAll(".c img").forEach(im => im.onerror = () => { im.parentNode.textContent = linhas[+im.closest(".l").dataset.i].k === "m" ? "🎵" : "📻"; }); marca(); arruma(); };
  const marca = () => { const m = agora(), id = m && m.k !== "t" ? m.k + (m.k === "m" ? idM(m.o) : m.o.id) : ""; res.querySelectorAll(".l").forEach(d => { const x = linhas[+d.dataset.i]; if(!x || !x.o) return; d.classList.toggle("on", x.k + (x.k === "m" ? idM(x.o) : x.o.id) === id); d.querySelector(".st").setAttribute("aria-pressed", String(x.k === "m" ? eFavM(x.o) : eFavR(x.o))); }); };
  res.onclick = e => { const d = e.target.closest(".l"); if(!d) return; const i = +d.dataset.i, x = linhas[i]; if(!x) return;
    if(e.target.closest(".st")){ const on = x.k === "m" ? trocaM(x.o) : trocaR(x.o); e.target.closest(".st").setAttribute("aria-pressed", String(on)); ass = ""; pinta(); return; }
    /* a fila é a lista que se está a ver: «seguinte» continua por ela */
    if(x.k === "m"){ const L = linhas.filter(y => y.k === "m"); recente("m", x.o); window.__wamp.toca(L.map(y => Object.assign({}, y.o)), L.indexOf(x)); }
    else { const L = linhas.filter(y => y.k === "r").map(y => y.o); recente("r", x.o); if(aba === "fav") radioTab = "fav"; else { radioList = L; radioTab = "search"; radioLoaded = true; try{ renderRadios(radioList); }catch(z){} } playRadio(x.o); }
    log("escolha", {aba, tipo:x.k, posicao:i}); fecha(); ass = ""; pinta(); setTimeout(pinta, 600); };
  const chips = L => { ch.innerHTML = ""; L.forEach(([n, f, s]) => { const b = document.createElement("button"); b.type = "button"; b.textContent = n; if(s) b.className = "s"; b.onclick = f; ch.appendChild(b); }); };
  const poeTxt = q => { inp.value = q; txt[aba] = q; lp.hidden = !q; };
  const chipsAba = () => { const m = agora(), C = [];
    if(aba === "amp"){ if(m && m.k === "r" && m.faixa) C.push(["🎵 " + m.faixa, () => vai(m.faixa)]); if(m && m.k === "m" && m.o.artist) C.push(["Mais de " + m.o.artist, () => vai(m.o.artist)]); FONTES.forEach(([k, n]) => C.push([n, () => { if(k === "youtube" && !cfg.ytKey){ toast("Para o YouTube Music falta a chave do YouTube, em Definições › YouTube."); return; } LS.set("wampSrc", k); try{ document.getElementById("wampSrc").value = k; }catch(e){} chipsAba(); if(inp.value.trim()) procura(inp.value.trim()); }, fonte() === k])); }
    else if(aba === "radio") GEN.forEach(([n, g]) => C.push([n, () => { gen = g; poeTxt(""); radios("", g); }, !inp.value.trim() && gen === g]));
    chips(C); };
  const vai = q => { poeTxt(q); try{ inp.blur(); }catch(e){} procura(q); };
  const limite = (p, ms) => Promise.race([p, new Promise((_, n) => setTimeout(() => n(new Error("tempo")), ms))]);
  const musica = async q => { const n = ++pedido, f0 = fonte(), ordem = [f0, ...["audius", "itunes"].filter(x => x !== f0)], t0 = Date.now(); aviso("A procurar «" + q + "»…"); let erro = 0;
    for(const f of ordem){ let L = null; try{ L = await limite(window.__wamp.procura(q, f), 12000); }catch(e){ erro = 1; } if(n !== pedido) return; if(!L || !L.length){ if(L && f === f0 && !erro && f0 === "youtube") break; continue; }
      const R = L.slice(0, 40).map(o => ({k:"m", o})); ult.amp = f !== f0 ? [{h:nomeF(f0) + (erro ? " não respondeu" : " não tem isto") + ". Resultados de " + nomeF(f) + "."}, ...R] : R; buscou("m", q); if(aba === "amp") lista(ult.amp); log("pesquisa", {tipo:"música", fonte:f, n:L.length, ms:Date.now() - t0}); return; }
    log("pesquisa", {tipo:"música", fonte:f0, n:0, erro}); ult.amp = null; if(aba === "amp") erro ? aviso("Nenhuma fonte respondeu.", "Tentar outra vez", () => procura(q)) : aviso("Não encontrei «" + q + "». Experimenta só o nome do artista."); };
  const pedeR = p => rbGet("/json/stations/search?" + new URLSearchParams(Object.assign({order:"votes", reverse:"true", hidebroken:"true", limit:"60"}, p)));
  const radios = async (q, g, vivo) => { const n = ++pedido, t0 = Date.now(); if(!vivo) aviso(q ? "A procurar «" + q + "»…" : "A carregar rádios…"); chipsAba();
    try{ const pt = g === "brazil" ? {countrycode:"BR"} : Object.assign({countrycode:"PT"}, q ? {name:q} : g ? {tag:g} : {}); let j = await limite(pedeR(pt), 15000); if(n !== pedido) return;
      /* poucas em Portugal: junta as do resto do mundo a seguir */
      if((q || g) && g !== "brazil" && j.length < 8){ let k = []; try{ k = await limite(pedeR(q ? {name:q} : {tag:g}), 15000); }catch(e){} if(n !== pedido) return; if(q && !j.length && !k.length){ try{ k = await limite(pedeR({tag:q.toLowerCase()}), 15000); }catch(e){} if(n !== pedido) return; } j = j.concat(k); }
      const v = new Set(), L = j.map(rSlim).filter(s => s.url && s.name && !v.has(sem(s.name)) && v.add(sem(s.name))); if(q){ const a = sem(q); L.forEach((s, i) => { const b = sem(s.name); s._o = (b === a ? -300 : b.startsWith(a) ? -200 : 0) + (s.cc === "PT" ? -100 : 0) + i / 100; }); L.sort((x, y) => x._o - y._o); L.forEach(s => delete s._o); }
      if(q && !vivo) buscou("r", q); ult.radio = L.slice(0, 50).map(o => ({k:"r", o})); if(aba !== "radio") return; L.length ? lista(ult.radio) : aviso(q ? "Não encontrei nenhuma rádio «" + q + "»." : "Não há rádios deste género."); if(!vivo) log("pesquisa", {tipo:"rádio", n:L.length, ms:Date.now() - t0});
    }catch(e){ if(n === pedido && aba === "radio") aviso("O diretório de rádios não respondeu.", "Tentar outra vez", () => radios(q, g)); } };
  const filtra = (L, q) => { const a = sem(q); return a ? L.filter(x => sem(x.k === "m" ? x.o.artist + " " + x.o.title : x.o.name + " " + x.o.tags).includes(a)) : L; };
  const guardados = () => { const q = inp.value.trim(); let L; if(aba === "fav"){ const r = filtra(radioFavs.map(o => ({k:"r", o})), q), m = temAmp() ? filtra(favM().map(o => ({k:"m", o})), q) : []; L = [...(r.length ? [{h:"Rádios"}, ...r] : []), ...(m.length ? [{h:"Músicas"}, ...m] : [])]; } else L = filtra(le("mdRec", []).filter(x => x.k === "r" || temAmp()), q);
    L.length ? lista(L) : aviso(q ? "Nada com esse nome." : aba === "fav" ? "Ainda não tens favoritos. Toca na estrela de uma música ou rádio." : "O que escolheres aqui aparece nesta lista."); };
  const procura = q => { if(aba === "amp") return musica(q); if(aba === "radio"){ gen = ""; return radios(q, ""); } guardados(); };
  const ideias = () => { pedido++; const Q = le("mdQ", []).filter(x => x.k === "m").slice(0, 8), R = le("mdRec", []).filter(x => x.k === "m").slice(0, 8); if(R.length) lista([{h:"Ouvidas há pouco"}, ...R]); else aviso("Procura um artista, uma música ou um álbum.");
    if(Q.length){ const h = document.createElement("h4"), d = document.createElement("div"); h.textContent = "Pesquisas recentes"; d.style.cssText = "display:flex;flex-wrap:wrap;gap:8px;padding:0 8px 6px"; Q.forEach(x => { const b = document.createElement("button"); b.type = "button"; b.textContent = x.q; b.style.cssText = "min-height:42px;border-radius:12px;padding:0 14px;background:#ffffff14;font-size:15px"; b.onclick = () => vai(x.q); d.appendChild(b); }); res.prepend(h, d); } };
  const desenha = () => { if((aba === "amp") && !temAmp()) aba = "radio"; box.querySelectorAll("[data-t]").forEach(b => { b.hidden = b.dataset.t === "amp" && !temAmp(); b.setAttribute("aria-selected", String(b.dataset.t === aba)); });
    inp.placeholder = aba === "amp" ? "Artista ou música" : aba === "radio" ? "Nome da rádio" : "Filtrar"; inp.value = txt[aba] || ""; lp.hidden = !inp.value; chipsAba();
    if(aba === "amp") inp.value && ult.amp ? lista(ult.amp) : ideias(); else if(aba === "radio") ult.radio ? lista(ult.radio) : radios(inp.value.trim(), gen); else guardados(); arruma(); };
  box.querySelectorAll("[data-t]").forEach(b => b.onclick = () => { pedido++; aba = b.dataset.t; LS.set("mdAba", aba); desenha(); });
  box.querySelector(".x").onclick = fecha;
  const abre = () => { box.classList.add("on"); desenha(); pinta(); };
  bS.onclick = () => aberto() ? fecha() : abre(); tt.onclick = () => aberto() ? fecha() : abre();
  form.onsubmit = e => { e.preventDefault(); clearTimeout(deb); const q = inp.value.trim(); if(!q){ desenha(); return; } try{ inp.blur(); }catch(x){} procura(q); };
  let deb = 0; inp.oninput = () => { const q = inp.value.trim(); txt[aba] = inp.value; lp.hidden = !inp.value; clearTimeout(deb); if(aba === "fav" || aba === "rec") return guardados(); if(aba === "radio"){ if(q.length > 1) deb = setTimeout(() => { if(aba === "radio"){ gen = ""; radios(q, "", 1); } }, 450); return; } if(!q) ideias(); };   /* a rádio pesquisa enquanto se escreve; a música espera pelo «procurar», para não gastar as pesquisas do dia */
  lp.onclick = () => { clearTimeout(deb); poeTxt(""); if(aba === "radio"){ gen = ""; radios("", ""); } else if(aba === "amp") ideias(); else guardados(); inp.focus(); };
  /* voz: usa o reconhecimento que já está escolhido nas Definições; cala a música enquanto ouve */
  mic.onclick = () => { if(typeof startListening !== "function") return; const A = ["wampAud", "radioAud"].map(i => document.getElementById(i)).filter(a => a && !a.paused && !a.muted), ja = listening; if(!ja) A.forEach(a => a.muted = true);
    const fim = () => { clearInterval(t); mic.classList.remove("on"); A.forEach(a => a.muted = false); }; let k = 0, viu = ja; const t = setInterval(() => { if(listening) viu = true; if((viu && !listening) || ++k > 60) return fim(); if(!viu && k > 12) fim(); }, 250); mic.classList.toggle("on", !ja);
    try{ startListening(x => { const q = String(x || "").replace(/[.!?]+$/, "").replace(/^(toca|põe|poe|procura|pesquisa|ouvir|mete)( a| o)?( música| musica| rádio| radio)?( d[aeo]s?)? /i, "").trim(); if(q && aberto()) vai(q); }); }catch(e){ fim(); } };
  document.addEventListener("keydown", e => { if(e.key === "Escape" && aberto()) fecha(); });
  const larg = () => { const w = mb.clientWidth; mb.classList.toggle("mdP", w > 0 && w < 520); mb.classList.toggle("mdX", w > 0 && w < 340); }; if(window.ResizeObserver) new ResizeObserver(larg).observe(mb); larg();
  setInterval(() => { if(!document.hidden && currentView === "nav") pinta(); }, 1000); mini(!!LS.get("nvMediaMini", false)); pinta();
  window.__mdMapa = {abre, fecha, agora};
}catch(e){ console.log("v991 média no mapa", e); } })();
