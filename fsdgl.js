/* Cockpit — vista 3D com mapa vetorial (MapLibre GL JS 5, BSD-3, alojado no próprio site; mapa OpenFreeMap / OpenMapTiles / © OpenStreetMap).
   O mapa é desenhado pela placa gráfica e as ruas/edifícios chegam em mosaicos já preparados, tratados em segundo plano (workers) —
   muito mais leve do que construir a cena à mão. Edifícios como moradias de 2 pisos, percurso na faixa da direita, Model Y em 3D (three.js),
   alertas e radares, dia/noite automático, zoom com dois dedos ou botões. Se o browser não aguentar, o Cockpit volta à vista 3D antiga. */
(function(){
  "use strict";
  const ML = window.maplibregl, T = window.THREE;
  const box = document.querySelector(".navmapbox"); if(!box || !ML) return;
  const log = (m, o) => { try{ LZ.log(m, o || {}); }catch(e){} };
  const fail = why => { if(window.__fsdGLFail) return; window.__fsdGLFail = why; window.__fsdGL = false; log("vista 3D (mapa vetorial): não deu — volta à vista antiga", {motivo:String(why).slice(0, 160)});
    try{ el.remove(); ui.remove(); }catch(e){} document.body.classList.remove("fsd3d"); window.__fsd3dOK = false; try{ window.__fsdLoadOld && window.__fsdLoadOld(); }catch(e){} };
  try{ const c = document.createElement("canvas"); if(!c.getContext("webgl2")) { window.__fsdGLFail = "sem WebGL2"; log("vista 3D (mapa vetorial): sem WebGL2"); window.__fsdLoadOld && window.__fsdLoadOld(); return; } }catch(e){}
  window.__fsdGL = true;

  const el = document.createElement("div"); el.id = "fsdGl"; box.appendChild(el);
  const active = () => (cfg.nvMapSrc || "osm") === "fsd" && typeof nv !== "undefined" && (!!window.__ckPas || !!nv.r && (!!nv.active || !window.__FONE)) && typeof nvCarMk !== "undefined" && nvCarMk && nvCarMk.getLatLng && !window.__fsdGLFail;

  /* ---------- tema ---------- */
  const sunIsUp = () => { const n = new Date(), h = n.getHours() + n.getMinutes() / 60, doy = (Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()) - Date.UTC(n.getFullYear(), 0, 0)) / 864e5;
    const a = Math.cos((doy + 10) / 365 * 2 * Math.PI); return h >= 7.0 + .9 * a && h < 18.6 - 2.4 * a; };
  const themeName = () => { const t = cfg.fsdTheme || "auto"; return t === "auto" ? (sunIsUp() ? "day" : "night") : t; };
  const C = {
    bg:["#eceeec", "#07090d"], land:["#e6e8e4", "#0d1117"], green:["#c9ddbb", "#0f1a13"], water:["#a7c8de", "#081622"],
    road:["#bfc5cc", "#3b424c"], kerb:["#d9d7d0", "#565e69"], tun:["#7d8186", "#1b2029"], tun0:["#8c8f93", "#20252f"], tunE:["#6f767e", "#565f69"], walk:["#eeebe4", "#262b32"], line:["#f6c445", "#c9a23a"], dash:["#ffffff", "#c9d3df"],
    bld:["#f1efea", "#3d4550"], vb0:["#ece7dc", "#23272e"], vb1:["#e3dac6", "#26282c"], vb2:["#d8d6d0", "#1f2329"], vb3:["#e9dfc4", "#292a2b"], vb4:["#c9c8c4", "#1c2026"], rail:["#9aa1a8", "#3a414b"],
    route:["#2f8cff", "#3ea0ff"], routeGlow:["#2f8cff", "#2f8cff"], roof:["#7d848c", "#1d2128"], roof2:["#9a9f9f", "#23272e"], roof3:["#6c7075", "#191c22"]
  };
  const pick = (k, th) => C[k][th === "night" ? 1 : 0];
  const MZ = 512 * 65536 / 40075016.7 / Math.cos(39.3 * Math.PI / 180);   /* v838: px por metro no zoom 16 (mosaicos de 512 px, latitude de Portugal). Estava .53 (mosaicos de 256): as ruas saíam com metade da largura e as pontes, em metros a sério, com o dobro */
  const W = m => ["interpolate", ["exponential", 2], ["zoom"], 12, m * MZ / 16, 20, m * MZ * 16, 24, m * MZ * 256];   /* v791: até ao zoom 24 — antes parava no 20 e, mais perto, as ruas ficavam estreitas em relação ao carro */   /* largura em metros → píxeis, a esta latitude */
  /* v775: larguras perto das reais (antes eram mais largas e a estrada aparecia por baixo das casas nas ruas estreitas) */
  /* v790: larguras como na realidade com passeio incluído (faixas de ~3,5 m + berma): o carro deixou de parecer maior que a rua */
  /* v852: agora sim as larguras reais (faixas de 3 a 3,5 m). As de antes compensavam um erro de escala corrigido na v838: uma rua residencial ficava com 10 m, mais 2,4 m de passeio de cada lado, e cortava 2 em cada 3 casas */
  const RW = {motorway:13.5, trunk:12, primary:10, secondary:9, tertiary:8, minor:6.8, service:4.6, track:3.4, raceway:12, busway:7};
  const MGR = 111194.93;   /* v843: metros por grau como o mapa os conta (esfera de 6371 km). Com 110540 os objetos 3D ficavam deslocados 0,6 % na direção norte-sul: 2 m aos 350 m do ponto de partida, 9 m aos 1500 m */
  const RK = 1.12;   /* ruas do OSM (largura base) → largura desenhada */
  /* v798: largura com que a rua é mesmo desenhada (classe do mapa vetorial ou largura do OSM, a maior) — postes, árvores e passeios ficam fora dela */
  const CLS = hw => !hw ? "" : /^motorway/.test(hw) ? "motorway" : /^trunk/.test(hw) ? "trunk" : /^primary/.test(hw) ? "primary" : /^secondary/.test(hw) ? "secondary" : /^tertiary/.test(hw) ? "tertiary" : hw === "service" ? "service" : hw === "track" ? "track" : hw === "busway" ? "busway" : "minor";
  const DWf = r => Math.max((RW[CLS(r.hw)] || 0), (r.w || 7) * RK);   /* v784: um pouco mais largas (as ruas pareciam estreitas) */
  const roadW = ["match", ["get", "class"], ...Object.entries(RW).flat(), 5];
  /* v785: altura real até 16 m (5 pisos) — os prédios altos encostados à rua tapavam o carro e o percurso, como se viu no vídeo */
  const APTP = ["match", ["%", ["to-number", ["id"], 0], 5], 0, "pre0", 1, "pre1", 2, "pre2", 3, "pre3", "pre4"];
  const BH = ["max", 6.6, ["min", 25, ["coalesce", ["feature-state", "h"], ["get", "render_height"], 6.6]]];   /* v793: "h" = altura estimada pela área (prédios sem nº de pisos no OSM) */   /* v787: até 25 m (8 pisos) */
  /* v799: céu conforme o tempo (Open-Meteo no sítio do carro): limpo, pouco nublado, nublado, nevoeiro, chuva, trovoada — de dia e de noite */
  const WX = {code:null, cloud:null, t:0, busy:false, lat:null, lon:null};
  const wxKind = () => { const c = WX.code, cl = WX.cloud; if(c == null) return "clear"; if(c >= 95) return "storm"; if(c >= 51) return "rain"; if(c >= 45) return "fog"; if(c === 3 || cl >= 80) return "over"; if(c === 2 || cl >= 35) return "part"; return "clear"; };
  const SKY = {day:{clear:["#4f93d6", "#d9e9f6", "#e2ebf2", .5], part:["#6f9fcc", "#e1e9ef", "#e0e6eb", .55], over:["#9ea8b2", "#cfd5da", "#cdd2d7", .75], rain:["#737d87", "#a5adb5", "#a3abb2", .85], fog:["#bfc5ca", "#d4d8db", "#d2d6d9", 1], storm:["#4b535d", "#828b94", "#858d94", .9]},
    night:{clear:["#02050b", "#13203a", "#0b1017", .5], part:["#060a11", "#192333", "#0d1219", .6], over:["#0e1218", "#20262e", "#141920", .8], rain:["#0b0e13", "#1b2027", "#12161c", .9], fog:["#171b20", "#262b31", "#1c2026", 1], storm:["#08090c", "#161a20", "#0f1216", .9]}};
  const TUN = {in:false, t:0, sig:0, seg:[], g:null, sai:[], v:0};   /* v838: túneis */
  const mixH = (a, b, t) => "#" + [1, 3, 5].map(i => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, "0")).join("");
  /* v844: com o sol baixo (nascer e pôr do sol) o céu aquece */
  const ouro = th => { try{ return th === "night" || !/clear|part/.test(wxKind()) ? 0 : Math.round(Math.max(0, Math.min(1, (13 - SUN.alt) / 11)) * 8) / 8; }catch(e){ return 0; } };
  const skyFor = th => { let S = (SKY[th] || SKY.day)[wxKind()] || SKY.day.clear; const o = ouro(th); if(o) S = [mixH(S[0], "#5b7fb4", o * .8), mixH(S[1], "#ffc48f", o * .85), mixH(S[2], "#f0c8a2", o * .8), S[3]]; return {"sky-color":S[0], "horizon-color":S[1], "fog-color":S[2], "fog-ground-blend":S[3], "horizon-fog-blend":.6, "sky-horizon-blend":.65, "atmosphere-blend":0}; };
  /* v859: estilo simples — cores lisas, ruas claras e largas, edifícios baixos e discretos, percurso violeta */
  const SIMP = {bg:["#e8edf2", "#1a2230"], land:["#e3e8ee", "#1c2533"], green:["#c3e6b8", "#1e3a2c"], water:["#9fd4f6", "#16405f"], road:["#ffffff", "#4a586f"], kerb:["#bccadb", "#2b3648"], walk:["#d8e0e9", "#2a3445"], dash:["#cbd5e2", "#66748c"], bld:["#d9dfe8", "#2c384a"], roof:["#e9edf3", "#34425a"], rota:["#5a55f2", "#7c78ff"]};
  const simp = (st, th) => { const c = k => SIMP[k][th === "night" ? 1 : 0], M = {bg:"bg", landuse:"land", green:"green", park:"green", lugrass:"green", jardG:"land", jardP:"land", water:"water", walk:"walk", islG:"green", swk:"walk", swkK:"kerb", cantP:"walk", cantK:"kerb", cant:"road", kerb:"kerb", roadB:"road", road:"road", roadW:"road", rotA:"road", rotE:"dash", rotL:"dash", center:"dash", centerFast:"dash", edgeL:"dash", yieldL:"dash", lanes:"dash", islK:"kerb", bld:"bld", bldT:"bld", roof:"roof"};
    st.layers.forEach(L => { const p = L.paint, t = L.type; if(/^route/.test(L.id)){ const q = p["line-color"]; p["line-color"] = q.slice(0, -1).concat([c("rota")]); if(L.id === "route") p["line-width"] = W(3); return; } const k = M[L.id]; if(!k) return; delete p[t + "-pattern"]; p[t + "-color"] = c(k); if(/^bld|^roof/.test(L.id)){ const h = ["*", .55, BH]; p["fill-extrusion-height"] = L.id === "roof" ? ["+", h, .3] : h; if(L.id === "roof") p["fill-extrusion-base"] = ["-", h, .02]; } }); return st; };
  const styleFor = th => cfg.fsdSimples ? simp(style0(th), th) : style0(th);
  const style0 = th => ({
    version:8, name:"cockpit-fsd",
    sources:{
      omt:{type:"vector", url:"https://tiles.openfreemap.org/planet"},
      route:{type:"geojson", maxzoom:16, tolerance:.1, data:{type:"FeatureCollection", features:[]}},
      gx:{type:"geojson", maxzoom:16, tolerance:.1, data:{type:"FeatureCollection", features:[]}}   /* v834: ilhas, faixas, passeios e riscas numa só fonte (eram 4: cada uma custava processador em todas as imagens) */
    },
    sky:skyFor(th),
    light:{anchor:"map", position:[1.4, 210, 40], intensity:th === "night" ? .35 : .5, color:th === "night" ? "#bcd2ff" : "#ffffff"},
    layers:[
      {id:"bg", type:"background", paint:{"background-pattern":"chao"}},
      {id:"landuse", type:"fill", source:"omt", "source-layer":"landuse", paint:{"fill-color":pick("land", th), "fill-opacity":.22}},
      {id:"green", type:"fill", source:"omt", "source-layer":"landcover", filter:["in", ["get", "class"], ["literal", ["grass", "wood", "farmland", "scrub"]]], paint:{"fill-pattern":["match", ["get", "class"], "farmland", "campo", ["wood", "scrub"], "mato", "grass"]}},
      {id:"park", type:"fill", source:"omt", "source-layer":"park", paint:{"fill-pattern":"grass"}},
      {id:"lugrass", type:"fill", source:"omt", "source-layer":"landuse", filter:["in", ["get", "class"], ["literal", ["grass", "cemetery", "pitch", "playground", "garden"]]], paint:{"fill-pattern":"grass"}},
      /* v844: jardins (relva), pátios e entradas (calçada) à volta das casas */
      {id:"jardG", type:"fill", source:"gx", minzoom:15, filter:["==", ["get", "g"], "jardG"], paint:{"fill-pattern":"grass"}},
      {id:"jardP", type:"fill", source:"gx", minzoom:15, filter:["==", ["get", "g"], "jardP"], paint:{"fill-pattern":"calcP"}},
      {id:"water", type:"fill", source:"omt", "source-layer":"water", paint:{"fill-pattern":"agua"}},
      {id:"walk", type:"line", source:"omt", "source-layer":"transportation", filter:["all", ["==", ["get", "class"], "path"], ["!=", ["get", "brunnel"], "tunnel"]], layout:{"line-cap":"round", "line-join":"round"}, paint:{"line-pattern":"calc", "line-width":W(2.2)}},
      {id:"islG", type:"fill", source:"gx", filter:["==", ["get", "g"], "isl"], paint:{"fill-pattern":"grass"}},
      {id:"rail", type:"line", source:"omt", "source-layer":"transportation", filter:["all", ["==", ["get", "class"], "rail"], ["!=", ["get", "brunnel"], "tunnel"]], paint:{"line-color":pick("rail", th), "line-width":W(1.6)}},
      /* v798: passeios ao lado das ruas (calçada) com lancil do lado da estrada */
      {id:"swk", type:"line", source:"gx", filter:["==", ["get", "g"], "swk"], minzoom:15, layout:{"line-cap":"butt", "line-join":"round"}, paint:{"line-pattern":"calc", "line-width":W(1.8)}},
      {id:"swkK", type:"line", source:"gx", filter:["==", ["get", "g"], "swk"], minzoom:15, layout:{"line-join":"round"}, paint:{"line-color":pick("kerb", th), "line-width":W(.3), "line-offset":["interpolate", ["exponential", 2], ["zoom"], 12, ["*", ["get", "s"], -.9 * MZ / 16], 20, ["*", ["get", "s"], -.9 * MZ * 16], 24, ["*", ["get", "s"], -.9 * MZ * 256]]}},
      /* v838: rua dentro de um túnel — por baixo das ruas da superfície, esbatida; com o carro lá dentro passa para cima de um fundo escuro (tunHi) */
      {id:"tunLo", type:"line", source:"omt", "source-layer":"transportation", filter:["all", ["in", ["get", "class"], ["literal", Object.keys(RW)]], ["==", ["get", "brunnel"], "tunnel"]], minzoom:13, layout:{"line-cap":"butt", "line-join":"round"}, paint:{"line-color":pick("tun", th), "line-width":["interpolate", ["exponential", 2], ["zoom"], 12, ["*", roadW, MZ / 16], 20, ["*", roadW, MZ * 16], 24, ["*", roadW, MZ * 256]], "line-opacity":.5}},
      {id:"tunLoE", type:"line", source:"omt", "source-layer":"transportation", filter:["all", ["in", ["get", "class"], ["literal", Object.keys(RW)]], ["==", ["get", "brunnel"], "tunnel"]], minzoom:15, layout:{"line-join":"round"}, paint:{"line-color":pick("tunE", th), "line-gap-width":["interpolate", ["exponential", 2], ["zoom"], 12, ["*", roadW, MZ / 16], 20, ["*", roadW, MZ * 16], 24, ["*", roadW, MZ * 256]], "line-width":W(.35), "line-opacity":.8, "line-dasharray":[6, 5]}},
      /* v862: esquinas em arco */
      {id:"cantP", type:"line", source:"gx", filter:["==", ["get", "g"], "cantP"], minzoom:15, layout:{"line-cap":"butt", "line-join":"round"}, paint:{"line-pattern":"calc", "line-width":W(3.9)}},
      {id:"kerb", type:"line", source:"omt", "source-layer":"transportation", filter:["all", ["in", ["get", "class"], ["literal", Object.keys(RW)]], ["!=", ["get", "brunnel"], "tunnel"]], layout:{"line-cap":"round", "line-join":"round"},
        paint:{"line-color":pick("kerb", th), "line-width":["interpolate", ["exponential", 2], ["zoom"], 12, ["*", roadW, MZ / 16 * 1.25], 20, ["*", roadW, MZ * 16 * 1.06], 24, ["*", roadW, MZ * 256 * 1.06]]}},
      /* v838: por baixo, a mesma rua em cor lisa com pontas redondas; a textura fica com pontas direitas (nas redondas apanhava a cor da relva) */
      {id:"cantK", type:"line", source:"gx", filter:["==", ["get", "g"], "cantK"], minzoom:15, layout:{"line-cap":"butt", "line-join":"round"}, paint:{"line-color":pick("kerb", th), "line-width":W(1)}},
      {id:"cant", type:"fill", source:"gx", filter:["==", ["get", "g"], "cant"], minzoom:15, paint:{"fill-pattern":"asph", "fill-antialias":false}},
      {id:"roadB", type:"line", source:"omt", "source-layer":"transportation", filter:["all", ["in", ["get", "class"], ["literal", Object.keys(RW)]], ["!=", ["get", "brunnel"], "tunnel"]], layout:{"line-cap":"round", "line-join":"round"},
        paint:{"line-color":pick("tun0", th), "line-width":["interpolate", ["exponential", 2], ["zoom"], 12, ["*", roadW, MZ / 16], 20, ["*", roadW, MZ * 16], 24, ["*", roadW, MZ * 256]]}},
      {id:"road", type:"line", source:"omt", "source-layer":"transportation", filter:["all", ["in", ["get", "class"], ["literal", Object.keys(RW)]], ["!=", ["get", "brunnel"], "tunnel"]], layout:{"line-cap":"butt", "line-join":"round"},
        paint:{"line-pattern":"asph", "line-width":["interpolate", ["exponential", 2], ["zoom"], 12, ["*", roadW, MZ / 16], 20, ["*", roadW, MZ * 16], 24, ["*", roadW, MZ * 256]]}},
      {id:"roadW", type:"line", source:"gx", filter:["==", ["get", "g"], "roadW"], minzoom:14, layout:{"line-cap":"butt", "line-join":"round"}, paint:{"line-pattern":"asph", "line-width":["interpolate", ["exponential", 2], ["zoom"], 12, ["*", ["get", "w"], MZ / 16], 20, ["*", ["get", "w"], MZ * 16], 24, ["*", ["get", "w"], MZ * 256]]}},
      /* v778: marcas como em Portugal — linha do meio branca, tracejada nas ruas e contínua nas vias rápidas */
      {id:"center", type:"line", source:"omt", "source-layer":"transportation", minzoom:15, filter:["all", ["in", ["get", "class"], ["literal", ["primary", "secondary", "tertiary", "minor"]]], ["!=", ["get", "oneway"], 1], ["!=", ["get", "brunnel"], "tunnel"]],
        paint:{"line-color":pick("dash", th), "line-width":W(.2), "line-opacity":.9, "line-dasharray":[12, 18]}},
      {id:"centerFast", type:"line", source:"omt", "source-layer":"transportation", minzoom:15, filter:["all", ["in", ["get", "class"], ["literal", ["motorway", "trunk"]]], ["!=", ["get", "oneway"], 1], ["!=", ["get", "brunnel"], "tunnel"]],
        paint:{"line-color":pick("dash", th), "line-width":W(.2), "line-opacity":.9}},
      /* v843: anel da rotunda por cima das riscas das ruas que lá chegam */
      {id:"rotA", type:"line", source:"gx", filter:["==", ["get", "g"], "rotA"], minzoom:15, layout:{"line-cap":"butt", "line-join":"round"}, paint:{"line-pattern":"asph", "line-width":["interpolate", ["exponential", 2], ["zoom"], 12, ["*", ["get", "w"], MZ / 16], 20, ["*", ["get", "w"], MZ * 16], 24, ["*", ["get", "w"], MZ * 256]]}},
      {id:"rotE", type:"line", source:"gx", filter:["==", ["get", "g"], "rotE"], minzoom:16, paint:{"line-color":pick("dash", th), "line-width":W(.16), "line-opacity":.9}},
      {id:"rotL", type:"line", source:"gx", filter:["==", ["get", "g"], "rotL"], minzoom:16, paint:{"line-color":pick("dash", th), "line-width":W(.18), "line-opacity":.85, "line-dasharray":[10, 12]}},
      {id:"edgeL", type:"line", source:"gx", minzoom:16, filter:["all", ["==", ["get", "g"], "marks"], ["==", ["get", "k"], 0]], paint:{"line-color":pick("dash", th), "line-width":W(.16), "line-opacity":.9}},
      {id:"yieldL", type:"line", source:"gx", minzoom:16, filter:["all", ["==", ["get", "g"], "marks"], ["==", ["get", "k"], 1]], paint:{"line-color":pick("dash", th), "line-width":W(.45), "line-opacity":.95, "line-dasharray":[1, 1]}},
      {id:"lanes", type:"line", source:"gx", filter:["==", ["get", "g"], "lanes"], minzoom:16, paint:{"line-color":pick("dash", th), "line-width":W(.18), "line-opacity":.85, "line-dasharray":[12, 18]}},
      {id:"islK", type:"line", source:"gx", filter:["==", ["get", "g"], "isl"], paint:{"line-color":pick("kerb", th), "line-width":W(.8)}},
      {id:"routeGlow", type:"line", source:"route", filter:["==", ["get", "t"], 0], layout:{"line-cap":"round", "line-join":"round"}, paint:{"line-color":["match", ["get", "c"], 1, "#ff9a1f", 2, "#ff3b30", pick("routeGlow", th)], "line-width":W(3.9), "line-blur":W(1.7), "line-opacity":.45}},
      {id:"route", type:"line", source:"route", filter:["==", ["get", "t"], 0], layout:{"line-cap":"round", "line-join":"round"}, paint:{"line-color":["match", ["get", "c"], 1, "#ff9a1f", 2, "#ff3b30", pick("route", th)], "line-width":W(2.1), "line-opacity":.92}},
      /* v783: troço do percurso dentro de um túnel — tracejado e esbatido */
      {id:"routeTun", type:"line", source:"route", filter:["==", ["get", "t"], 1], paint:{"line-color":["match", ["get", "c"], 1, "#ff9a1f", 2, "#ff3b30", pick("route", th)], "line-width":W(2.1), "line-opacity":.45, "line-dasharray":[1.2, 1]}},
      /* v764: edifícios como moradias modernas de 2 pisos (rés-do-chão + 1.º andar) */
      /* v774: altura real quando o OpenStreetMap a tem (mínimo 2 pisos), fachadas com janelas (3 cores), cobertura à parte */
      {id:"bld", type:"fill-extrusion", source:"omt", "source-layer":"building", minzoom:14,
        /* v841: cor lisa — com o desenho das janelas, ao longe, tremiam (o MapLibre não tem versões reduzidas da imagem) */ paint:{"fill-extrusion-color":["match", ["%", ["to-number", ["id"], 0], 5], 0, pick("vb0", th), 1, pick("vb1", th), 2, pick("vb2", th), 3, pick("vb3", th), pick("vb4", th)], "fill-extrusion-height":BH, "fill-extrusion-base":0, "fill-extrusion-opacity":1, "fill-extrusion-vertical-gradient":true}},
      /* v798: prédios (altura estimada pela área) — camada própria, com fachadas de prédio */
      {id:"bldT", type:"fill-extrusion", source:"omt", "source-layer":"building", minzoom:14, filter:["in", ["id"], ["literal", [-1]]],
        paint:{"fill-extrusion-color":["match", ["%", ["to-number", ["id"], 0], 5], 0, pick("vb0", th), 1, pick("vb1", th), 2, pick("vb2", th), 3, pick("vb3", th), pick("vb4", th)], "fill-extrusion-height":BH, "fill-extrusion-base":0, "fill-extrusion-opacity":1, "fill-extrusion-vertical-gradient":true}},
      {id:"roof", type:"fill-extrusion", source:"omt", "source-layer":"building", minzoom:14,
        paint:{"fill-extrusion-color":["match", ["%", ["to-number", ["id"], 0], 3], 0, pick("roof", th), 1, pick("roof2", th), pick("roof3", th)], "fill-extrusion-height":["+", BH, .35], "fill-extrusion-base":["-", BH, .02], "fill-extrusion-opacity":1, "fill-extrusion-vertical-gradient":false}}
    ]
  });

  /* ---------- texturas leves (desenhadas aqui, sem descarregar nada) ---------- */
  const cnv = (w, h, f) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d"); f(g, w, h); return g.getImageData(0, 0, w, h); };
  const rnd = (a => () => (a = (a * 16807) % 2147483647) / 2147483647)(7);
  /* v841: texturas realistas (pasta tex/, geradas para o Cockpit): alcatrão com trilhos dos pneus e remendos, calçada de cubos, relva, campo, mato,
     saibro, telha lusa, reboco, betão, folhagem e casca. São pequenas (300 KB ao todo) e ficam na cache; se alguma não chegar, usa-se a desenhada */
  const BT = {}, BTok = Promise.race([new Promise(r => setTimeout(r, 6000)), Promise.all(["alcatrao", "calcada", "relva", "campo", "mato", "chao", "telha", "reboco", "betao", "folha", "casca", "pedra", "sebe", "cobertura", "ardosia", "madeira"].map(k => new Promise(ok => { const i = new Image(); i.onload = () => { BT[k] = i; ok(); }; i.onerror = () => { log("vista 3D: textura em falta", {k}); ok(); }; i.src = "tex/" + k + ".webp?v=854"; })))]);
  /* v854: mapas de relevo (normais) das paredes, telhados e árvores: a luz do sol passa a apanhar as juntas da pedra, a curva das telhas e o grão do reboco. Chegam depois das cores, sem atrasar o mapa */
  const NMK = {tile:"telha", telg:"ardosia", conc:"betao", mbet:"betao", cob:"cobertura", mreb:"reboco", mfx:"reboco", mrip:"madeira", mped:"pedra", pedra:"pedra", sebe:"sebe", folha:"folha", casca:"casca"}, NMF = {tile:1.1, telg:.8, conc:.6, mbet:.7, cob:.6, mreb:.45, mfx:.45, mrip:1, mped:1, pedra:1, sebe:1, folha:.9, casca:1}, NMT = {}, NMW = {}; let NMoff = false, NMM = []; const relevoFora = () => { NMoff = true; NMM.forEach(m => { m.normalMap = null; m.needsUpdate = true; }); NMM = []; };
  const relevoDe = (m, k) => { const f = NMK[k]; if(!f || cfg.fsdLite) return m; const poe = t => { if(NMoff) return; NMM.push(m); m.normalMap = t; m.normalScale.set(-NMF[k], -NMF[k]); m.needsUpdate = true; }; if(NMT[f]){ poe(NMT[f]); return m; } if(NMW[f]){ NMW[f].push(poe); return m; } NMW[f] = [poe];
    const i = new Image(); i.onload = () => { const t = new T.Texture(i); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 4; t.needsUpdate = true; NMT[f] = t; NMW[f].forEach(q => { try{ q(t); }catch(e){} }); try{ map.triggerRepaint(); }catch(e){} }; i.src = "tex/" + f + "_n.webp?v=854"; return m; };
  const NOITE = "rgb(58,66,84)";
  const btc = (k, w, h, n, rec) => { const c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d", {willReadFrequently:true}); if(BT[k]) g.drawImage(BT[k], 0, 0, w, h); else if(rec){ const q = document.createElement("canvas"); q.width = rec.width; q.height = rec.height; q.getContext("2d").putImageData(rec, 0, 0); g.drawImage(q, 0, 0, w, h); return c; } else { g.fillStyle = "#c8c6c0"; g.fillRect(0, 0, w, h); }
    if(n){ g.globalCompositeOperation = "multiply"; g.fillStyle = NOITE; g.fillRect(0, 0, w, h); } return c; };
  const btd = (k, w, h, n, rec) => btc(k, w, h, n, rec).getContext("2d").getImageData(0, 0, w, h);
  const CHAO = ["agua", "asph", "calc", "calcP", "grass", "campo", "mato", "chao"];   /* as que o mapa usa; as fachadas só servem às casas em 3D */
  const QT = cfg.fsdLite ? 1 : 2;
  const IMG = (t, so) => { const n = t === "night"; const agua = waterImg(t, 0);
    return {
      campo:btd("campo", 256, 256, n), mato:btd("mato", 256, 256, n), chao:btd("chao", 256 * QT, 256 * QT, n),
      agua,
      asph:btd("alcatrao", 512, 256, n, BT.alcatrao ? null : cnv(64, 64, (g, w, h) => { g.fillStyle = n ? "#3b424c" : "#b8bec6"; g.fillRect(0, 0, w, h);
        /* v802: remendos e fissuras no alcatrão */ for(let i = 0; i < 2; i++){ g.fillStyle = n ? "rgba(0,0,0,.12)" : "rgba(60,66,74,.14)"; const x = rnd() * w, y = rnd() * h; g.fillRect(x, y, 8 + rnd() * 14, 6 + rnd() * 10); }
        g.strokeStyle = n ? "rgba(0,0,0,.25)" : "rgba(40,44,50,.28)"; g.lineWidth = .6; g.beginPath(); let cx = rnd() * w, cy = rnd() * h; g.moveTo(cx, cy); for(let i = 0; i < 6; i++){ cx += (rnd() - .5) * 10; cy += rnd() * 6; g.lineTo(cx, cy); } g.stroke();
        for(let i = 0; i < 900; i++){ const v = rnd(); g.fillStyle = v > .5 ? (n ? "rgba(255,255,255,.07)" : "rgba(255,255,255,.22)") : "rgba(0,0,0,.08)"; g.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 1.5, 1 + rnd() * 1.5); } })),
      calc:btd("calcada", 128, 128, n, BT.calcada ? null : cnv(32, 32, (g, w, h) => { g.fillStyle = n ? "#262b32" : "#d9d5cc"; g.fillRect(0, 0, w, h); for(let y = 0; y < h; y += 6) for(let x = (y / 6 % 2) * 3; x < w; x += 6){ const c = (n ? 70 : 228) + rnd() * 18; g.fillStyle = `rgb(${c},${c - 2},${c - 6})`; g.fillRect(x + .6, y + .6, 4.8, 4.8); } })),
      calcP:btd("calcada", 64 * QT, 64 * QT, n), grass:btd("relva", 256 * QT, 256 * QT, n, BT.relva ? null : cnv(64, 64, (g, w, h) => { g.fillStyle = n ? "#0e1912" : "#b9d6a4"; g.fillRect(0, 0, w, h);
        for(let i = 0; i < 700; i++){ g.fillStyle = rnd() > .5 ? (n ? "rgba(70,110,75,.12)" : "rgba(70,130,60,.18)") : (n ? "rgba(0,0,0,.2)" : "rgba(255,255,230,.2)"); g.fillRect(rnd() * w, rnd() * h, 1, 2 + rnd() * 2); } })),
      /* v812: fachadas novas. 64 unidades = 2 pisos (7 m × 6,4 m); o y do desenho cresce para baixo (rés-do-chão em baixo).
         cas0–cas3: construção tradicional portuguesa (para os edifícios com telhado) — cal branca, barra e cunhais pintados
         (ocre, azul, pedra, amarelo), molduras de cantaria, janelas de sacada com portadas de madeira, cornija sob o beirado.
         cas4–cas7: moradias modernas modulares (cobertura plana) — painéis com juntas, vãos horizontais de caixilho escuro,
         rés-do-chão envidraçado, ripado de madeira ou volume antracite.
         pre0–pre4: prédios modernos modulares — lajes brancas com guardas de vidro, grelha de módulos, palas verticais,
         antracite com vãos desencontrados, ripado de madeira. */
      ...(so ? {} : (() => { const O = {}, L = (c, k) => { const m = /^#(..)(..)(..)$/.exec(c); return `rgb(${[1, 2, 3].map(i => Math.round(parseInt(m[i], 16) * k)).join(",")})`; };
        const lit = () => rnd() < .3, glassC = on => n ? (on ? `hsl(${34 + rnd() * 12},72%,${50 + rnd() * 12}%)` : "#121820") : "#5f7a93";
        /* v841: vidro como se vê de dia na rua — escuro por dentro, com o céu refletido em cima, a silhueta da rua a meio e, às vezes, cortina */
        const pane = (g, x, y, w, h, on) => { g.fillStyle = glassC(on); g.fillRect(x, y, w, h); if(n) return; const gr = g.createLinearGradient(x, y, x + w * .15, y + h); gr.addColorStop(0, "#a9bfd0"); gr.addColorStop(.38, "#7189a0"); gr.addColorStop(.55, "#42525f"); gr.addColorStop(1, "#2a343d"); g.fillStyle = gr; g.fillRect(x, y, w, h);
          g.fillStyle = "rgba(38,48,56,.35)"; for(let k = 0; k < 4; k++){ const a = x + rnd() * w * .85, b = w * (.1 + rnd() * .16), t0 = h * (.3 + rnd() * .2); g.fillRect(a, y + t0, Math.min(b, x + w - a), h - t0); }
          if(rnd() < .45){ g.fillStyle = "rgba(240,236,226,.5)"; const cw = w * (.18 + rnd() * .2); g.fillRect(x, y, cw, h); if(rnd() < .6) g.fillRect(x + w - cw, y, cw, h); }
          g.fillStyle = "rgba(255,255,255,.13)"; g.beginPath(); g.moveTo(x + w * .1, y); g.lineTo(x + w * .34, y); g.lineTo(x + w * .12, y + h); g.lineTo(x, y + h); g.lineTo(x, y + h * .4); g.closePath(); g.fill(); g.fillStyle = "rgba(0,0,0,.28)"; g.fillRect(x, y, w, Math.min(.7, h * .05)); };
        const plaster = (g, k) => { for(let i = 0; i < k; i++){ g.fillStyle = rnd() > .5 ? "rgba(255,255,255,.05)" : "rgba(0,0,0,.03)"; g.fillRect(rnd() * 64, rnd() * 64, 1.4, 1.4); } };
        /* ---- tradicional ---- */
        const tradWin = (g, x, y, w, h, frame, shut, open) => {   /* moldura de cantaria + caixilho branco de quadrículas + portadas */
          const on = lit(); g.fillStyle = frame; g.fillRect(x - 1.3, y - 1.6, w + 2.6, h + 2.9);
          g.fillStyle = "rgba(0,0,0,.18)"; g.fillRect(x - 1.3, y + h + 1.3, w + 2.6, .5);
          pane(g, x, y, w, h, on); g.fillStyle = n ? "#3a3f46" : "#f7f7f4"; g.fillRect(x + w / 2 - .35, y, .7, h); for(let k = 1; k < 3; k++) g.fillRect(x, y + h * k / 3 - .3, w, .6);
          g.fillRect(x, y, w, .5); g.fillRect(x, y + h - .5, w, .5); g.fillRect(x, y, .5, h); g.fillRect(x + w - .5, y, .5, h);
          if(shut){ const sw = w * (open ? .5 : .5); g.fillStyle = n ? L(shut, .25) : shut;
            if(open){ g.fillRect(x - 1.3 - sw, y, sw - .3, h); g.fillRect(x + w + 1.6, y, sw - .3, h); g.fillStyle = "rgba(0,0,0,.2)"; for(let k = y + 1; k < y + h; k += 1.5){ g.fillRect(x - 1.3 - sw, k, sw - .3, .35); g.fillRect(x + w + 1.6, k, sw - .3, .35); } }
            else { g.fillRect(x, y, w, h * .45); g.fillStyle = "rgba(0,0,0,.22)"; for(let k = y + 1; k < y + h * .45; k += 1.4) g.fillRect(x, k, w, .35); } } };
        const tradDoor = (g, x, y, w, h, frame, wood) => { g.fillStyle = frame; g.fillRect(x - 1.3, y - 1.6, w + 2.6, h + 1.6); g.fillStyle = n ? L(wood, .3) : wood; g.fillRect(x, y, w, h);
          g.fillStyle = "rgba(0,0,0,.22)"; g.fillRect(x + w / 2 - .25, y, .5, h); for(const yy of [y + 2, y + h * .55]) { g.fillRect(x + 1, yy, w / 2 - 2, .4); g.fillRect(x + w / 2 + 1, yy, w / 2 - 2, .4); }
          pane(g, x + 1, y + 1.5, w - 2, 3, lit()); g.fillStyle = "#c9a86a"; g.fillRect(x + w / 2 + 1, y + h * .55, .9, .9); };
        [   /* parede, barra/cunhais, moldura, portadas, variante */
          ["#f7f5ef", "#d8a23c", "#e2d6bd", "#3f6b4a", 0],   /* cal branca, barra ocre, portadas verdes */
          ["#f6f4ee", "#2f5f9e", "#d9d4c8", "#2f5f9e", 1],   /* barra e portadas azuis (Algarve/Alentejo) */
          ["#f3efe6", "#9e978a", "#c7bfb0", "#6b4a2e", 2],   /* barra e cunhais de pedra, portadas de madeira */
          ["#f1e3b4", "#f7f5ef", "#f7f5ef", "#7a2e24", 3]    /* fachada amarela com barras brancas (casa de vila) */
        ].forEach(([wc, band, frame, shut, v], i) => {
          O["cas" + i] = cnv(512, 512, g => { g.scale(8, 8); const wall = n ? L(wc, .2) : wc, bnd = n ? L(band, .3) : band, frm = n ? L(frame, .3) : frame;
            g.fillStyle = wall; g.fillRect(0, 0, 64, 64); plaster(g, 300);
            g.fillStyle = n ? "#2b2e33" : "#fbfaf6"; g.fillRect(0, 0, 64, 2.6); g.fillStyle = "rgba(0,0,0,.2)"; g.fillRect(0, 2.6, 64, .7); g.fillStyle = "rgba(0,0,0,.08)"; g.fillRect(0, 3.3, 64, 1);   /* cornija sob o beirado */
            g.fillStyle = bnd; g.fillRect(0, 0, 2.8, 64); g.fillRect(61.2, 0, 2.8, 64);   /* cunhais */
            g.fillStyle = bnd; g.fillRect(0, 56, 64, 8); g.fillStyle = "rgba(0,0,0,.14)"; g.fillRect(0, 56, 64, .6);   /* barra */
            if(v === 2 && !n){ g.fillStyle = "rgba(0,0,0,.12)"; for(let y = 56; y < 64; y += 2.7) g.fillRect(0, y, 64, .35); for(let y = 0; y < 64; y += 3.2) { g.fillRect(0, y, 2.8, .35); g.fillRect(61.2, y, 2.8, .35); } }
            g.fillStyle = "rgba(0,0,0,.06)"; g.fillRect(2.8, 31.6, 58.4, .8);   /* friso entre pisos */
            /* v818: desenho mais leve — a imagem cobre agora 10,5 m: duas janelas em cima, uma janela e a porta em baixo */
            if(v === 1){ /* sacada com grade de ferro no 1.º andar */ tradWin(g, 15, 8, 7, 19, frm, null); tradWin(g, 42, 8, 7, 19, frm, null);
              g.fillStyle = n ? "#202327" : "#e9e6df"; g.fillRect(13, 27.2, 11, 1.4); g.fillRect(40, 27.2, 11, 1.4); g.fillStyle = n ? "#0d0f12" : "#2a2d31"; for(const x0 of [13, 40]){ g.fillRect(x0, 21, 11, .5); for(let x = x0; x <= x0 + 11; x += 1.4) g.fillRect(x, 21, .35, 6.2); } }
            else { tradWin(g, 15, 9, 7, 15, frm, shut, v !== 3); tradWin(g, 42, 9, 7, 15, frm, shut, v !== 3); }
            tradDoor(g, 42, 39, 7.5, 17, frm, v === 1 ? "#2f5f9e" : "#6b4a2e"); tradWin(g, 15, 40, 7, 12, frm, shut, v !== 3);
            if(v === 0 && !n){ g.fillStyle = "#e7dcc2"; g.fillRect(40.5, 55.2, 10.5, .9); } }); });
        /* ---- moradias modernas (v813, como as fotografias do Rui): reboco branco liso, capeamento escuro fino no topo, vãos grandes
           recuados (aro de reboco com sombra por dentro) com caixilho antracite, guardas de vidro, estores de lâmina cinzenta,
           rés-do-chão recuado sob o balanço com revestimento escuro, portão de garagem antracite ---- */
        const mW = n ? "#2b2d30" : "#f4f4f2", ant = n ? "#0d0f11" : "#33373b", antL = n ? "#16191c" : "#464a4f";
        const recess = (g, x, y, w, h, d) => {   /* vão recuado: sombra em cima e à esquerda, aresta clara em baixo/direita */
          g.fillStyle = n ? "#1c1e21" : "#d9dad8"; g.fillRect(x - d, y - d, w + 2 * d, h + 2 * d);
          g.fillStyle = n ? "#141618" : "#bfc1c0"; g.fillRect(x - d, y - d, w + 2 * d, d); g.fillRect(x - d, y - d, d, h + 2 * d);
          g.fillStyle = n ? "#25282b" : "#ecedeb"; g.fillRect(x - d, y + h, w + 2 * d, d * .6); };
        const bigWin = (g, x, y, w, h, opt) => { recess(g, x, y, w, h, 1.6); g.fillStyle = ant; g.fillRect(x, y, w, h); const on = lit();
          pane(g, x + .8, y + .8, w - 1.6, h - 1.6, on); if(!n && opt.curt){ g.fillStyle = "rgba(235,235,230,.45)"; for(let k = x + 1; k < x + w - 1; k += 1.1) g.fillRect(k, y + .8, .5, h - 1.6); }
          g.fillStyle = ant; g.fillRect(x + w * (opt.split || .38) - .4, y, .8, h);
          if(opt.shut){ const sd = (h - 1.6) * opt.shut; g.fillStyle = n ? "#3a3d41" : "#a9adb1"; g.fillRect(x + .8, y + .8, w - 1.6, sd); g.fillStyle = n ? "rgba(0,0,0,.4)" : "rgba(0,0,0,.18)"; for(let k = y + 1.4; k < y + .8 + sd; k += .9) g.fillRect(x + .8, k, w - 1.6, .3); }
          if(opt.rail){ g.fillStyle = n ? "rgba(110,140,150,.22)" : "rgba(160,205,200,.42)"; g.fillRect(x - 1, y + h - 8.5, w + 2, 8.5); g.fillStyle = n ? "rgba(200,230,230,.15)" : "rgba(255,255,255,.55)"; g.fillRect(x - 1, y + h - 8.5, w + 2, .45);
            g.fillStyle = "rgba(0,0,0,.12)"; for(let k = x - 1 + (w + 2) / 3; k < x + w; k += (w + 2) / 3) g.fillRect(k, y + h - 8.5, .25, 8.5); } };
        [0, 1, 2, 3].forEach(v => {
          O["cas" + (4 + v)] = cnv(512, 512, g => { g.scale(8, 8); g.fillStyle = mW; g.fillRect(0, 0, 64, 64); plaster(g, 120);
            g.fillStyle = ant; g.fillRect(0, 0, 64, 1.1); g.fillStyle = "rgba(0,0,0,.08)"; g.fillRect(0, 1.1, 64, .6);   /* capeamento antracite fino */
            /* 1.º andar */
            /* v818: mais leve — um só vão grande por piso, muita parede lisa (a imagem cobre 10,5 m) */
            if(v === 0) bigWin(g, 10, 8, 24, 22, {rail:1, curt:1});
            else if(v === 1) bigWin(g, 30, 8, 20, 21, {shut:.92});
            else if(v === 2) bigWin(g, 34, 8, 22, 22, {rail:1, curt:1, split:.6});
            else bigWin(g, 8, 9, 30, 21, {rail:1, curt:1, split:.33});
            /* rés-do-chão */
            if(v === 0 || v === 3){   /* recuado sob o balanço: sombra da laje + revestimento escuro + envidraçado */
              g.fillStyle = "rgba(0,0,0,.28)"; g.fillRect(0, 33, 64, 2.2); g.fillStyle = mW; g.fillRect(0, 32, 64, 1.2);
              g.fillStyle = n ? "#0b0c0e" : "#2c3034"; g.fillRect(v ? 0 : 8, 35.2, v ? 64 : 56, 28.8);
              if(!n){ g.fillStyle = "rgba(255,255,255,.05)"; for(let y = 36; y < 64; y += 2.4) for(let x = (y % 4.8 < 2.4 ? 0 : 3) + (v ? 0 : 8); x < 64; x += 6) g.fillRect(x, y, 5.4, 2); }   /* pedra escura (ardósia) */
              g.fillStyle = ant; g.fillRect(v ? 30 : 36, 38, 22, 26); pane(g, (v ? 30 : 36) + .8, 38.8, 20.4, 25.2, lit()); g.fillStyle = ant; g.fillRect((v ? 30 : 36) + 10.6, 38, .8, 26);
              if(!v){ g.fillStyle = mW; g.fillRect(0, 32, 8, 32); } }
            else if(v === 1){ g.fillStyle = ant; g.fillRect(12, 39, 7, 25); g.fillStyle = n ? "#ffd58a" : "#8c9297"; g.fillRect(17.4, 50, .45, 5); }
            else { recess(g, 6, 40, 22, 24, 1.2); g.fillStyle = ant; g.fillRect(6, 40, 22, 24); g.fillStyle = antL; for(let y = 41.5; y < 64; y += 2.2) g.fillRect(6, y, 22, .9); }   /* portão de garagem */
            g.fillStyle = "rgba(0,0,0,.12)"; g.fillRect(0, 63.2, 64, .8); }); });
        /* ---- prédios modernos modulares (2 pisos por imagem) ---- */
        ["laje", "grelha", "palas", "antracite", "ripado"].forEach((kind, i) => {
          O["pre" + i] = cnv(512, 512, g => { g.scale(8, 8); const wc = kind === "antracite" ? "#3b3f44" : kind === "grelha" ? "#ececea" : "#f5f5f3", wall = n ? L(wc, .2) : wc, frameC = n ? "#0b0d10" : "#2b2f33";
            g.fillStyle = wall; g.fillRect(0, 0, 64, 64);
            for(const y0 of [0, 32]){
              if(kind === "laje"){ pane(g, 0, y0 + 4, 64, 23, lit()); g.fillStyle = frameC; for(let x = 0; x < 64; x += 8) g.fillRect(x, y0 + 4, .6, 23);
                g.fillStyle = n ? "rgba(120,140,160,.16)" : "rgba(170,200,215,.5)"; g.fillRect(0, y0 + 18, 64, 9); g.fillStyle = n ? "#30353c" : "#b9c2c9"; g.fillRect(0, y0 + 18, 64, .6);   /* guarda de vidro */
                g.fillStyle = n ? "#30353c" : "#fbfbfa"; g.fillRect(0, y0 + 27, 64, 5); g.fillStyle = "rgba(0,0,0,.25)"; g.fillRect(0, y0 + 32 - .8, 64, .8); }
              else if(kind === "grelha"){ g.fillStyle = n ? "#30353c" : "#fbfbfa"; g.fillRect(0, y0, 64, 3); for(let x = 0; x < 64; x += 16) g.fillRect(x, y0, 2.2, 32);
                for(let x = 0; x < 64; x += 16){ const solid = ((x / 16) + y0 / 32) % 3 === 2; if(solid){ g.fillStyle = n ? "#22262b" : "#c9cdd0"; g.fillRect(x + 2.2, y0 + 3, 13.8, 29); } else { g.fillStyle = "rgba(0,0,0,.25)"; g.fillRect(x + 2.2, y0 + 3, 13.8, 1.2); pane(g, x + 3, y0 + 4.2, 12.2, 27.8, lit()); g.fillStyle = frameC; g.fillRect(x + 9, y0 + 4.2, .5, 27.8); } } }
              else if(kind === "palas"){ pane(g, 0, y0 + 3, 64, 26, lit()); g.fillStyle = frameC; g.fillRect(0, y0 + 16, 64, .5);
                g.fillStyle = n ? "#30353c" : "#fbfbfa"; g.fillRect(0, y0 + 29, 64, 3); for(let x = 0; x < 64; x += 5.33){ g.fillRect(x, y0, 1.6, 32); g.fillStyle = "rgba(0,0,0,.18)"; g.fillRect(x + 1.6, y0, .6, 29); g.fillStyle = n ? "#30353c" : "#fbfbfa"; } }
              else if(kind === "antracite"){ const off = y0 ? 6 : 0; for(const x of [4 + off, 26 + off, 48 - off]){ g.fillStyle = n ? "#d0d4d8" : "#f2f2f0"; g.fillRect(x - 1.2, y0 + 5.8, 14.4, 22.4); pane(g, x, y0 + 7, 12, 20, lit()); g.fillStyle = frameC; g.fillRect(x + 5.75, y0 + 7, .5, 20); }
                g.fillStyle = "rgba(255,255,255,.07)"; g.fillRect(0, y0 + 31.4, 64, .6); }
              else { g.fillStyle = n ? "#2a1d12" : "#a8743f"; g.fillRect(40, y0, 24, 32); g.fillStyle = n ? "rgba(0,0,0,.4)" : "rgba(70,40,15,.45)"; for(let x = 40; x < 64; x += 1.6) g.fillRect(x, y0, .5, 32);
                g.fillStyle = frameC; g.fillRect(3.2, y0 + 5.2, 33.6, 21.6); pane(g, 4, y0 + 6, 32, 20, lit()); g.fillStyle = frameC; g.fillRect(19.7, y0 + 6, .6, 20);
                g.fillStyle = n ? "rgba(120,140,160,.16)" : "rgba(170,200,215,.5)"; g.fillRect(2, y0 + 19, 36, 8); g.fillStyle = n ? "#30353c" : "#fbfbfa"; g.fillRect(0, y0 + 27, 40, 2.4); g.fillStyle = "rgba(0,0,0,.22)"; g.fillRect(0, y0 + 29.4, 40, .7); } } }); });
        return O; })()),
    }; };
  const PR = k => /^(grass|chao|calcP)$/.test(k) && !cfg.fsdLite ? 2 : 1;   /* v854: o dobro do detalhe na relva e no chão. O mapa guarda uma cópia destas imagens por cada bloco: com 1024 px ficava 3 vezes mais pesado para o processador */
  const putImgs = (t, upd) => { const I = IMG(t, 1); CHAO.map(k => [k, I[k]]).forEach(([k, v]) => { try{ if(map.hasImage(k)) map.updateImage(k, v); else map.addImage(k, v, {pixelRatio:PR(k)}); }catch(e){} }); };

  /* ---------- mapa ---------- */
  const GX = {}; let gxT = 0, gxA = 0; const setGx = (g, F) => { F.forEach(f => { (f.properties = f.properties || {}).g = g; }); GX[g] = F; clearTimeout(gxT); if(!gxA) gxA = performance.now();   /* v860: durante a montagem do bairro junta tudo num só envio (cada envio refaz todos os blocos do mapa) */
    const mont = () => { try{ return props.busy && performance.now() - gxA < 12000; }catch(e){ return false; } }, vai = () => { if(mont()){ gxT = setTimeout(vai, 250); return; } gxA = 0; let k = 0; const L = [].concat(...Object.values(GX)); try{ const j = JSON.stringify(L); if(j === setGx.j) return; setGx.j = j; const s = map.getSource("gx"); if(s) s.setData({type:"FeatureCollection", features:L}); else setGx.j = ""; }catch(e){} }; gxT = setTimeout(vai, 0); };
  /* v834: escolher os mosaicos à vista é metade do trabalho de processador de cada imagem. Com o carro a andar em frente a escolha
     quase não muda: refaz-se no máximo a cada 130 ms, ou logo que ande 3 m, rode 1,5° ou mude o zoom */
  const poupa = f => { let u = 0, k = null; return function(tr){ const n = performance.now(), c = tr.center, q = [c.lat, c.lng, tr.bearing, tr.zoom, tr.pitch, tr.height, tr.width];
      if(k && n - u < 130 && Math.abs(q[0] - k[0]) * 110540 < 3 && Math.abs(q[1] - k[1]) * 87000 < 3 && Math.abs(((q[2] - k[2] + 540) % 360) - 180) < 1.5 && Math.abs(q[3] - k[3]) < .02 && Math.abs(q[4] - k[4]) < .5 && q[5] === k[5] && q[6] === k[6]){ map._sourcesDirty = true; return; }
      u = n; k = q; return f.apply(this, arguments); }; };
  let ligT = 0;   /* quando o relevo mudou: dá 6 s para carregar antes de avaliar a fluidez */
  const BL = {max:0, n:0, q:0, s:0, js:0, jn:0};   /* v830: pior bloqueio e número de bloqueios (> 250 ms) entre registos — a média escondia-os */
  /* v841: arestas suaves também no Tesla, se a viagem anterior teve folga (3 minutos seguidos abaixo de 19 ms). Se pesarem (mais de 24 ms num minuto), ficam desligadas na viagem seguinte */
  const aaV = () => { try{ return localStorage.getItem("ck_fsdAA2"); }catch(e){ return null; } }, aaP = v => { try{ localStorage.setItem("ck_fsdAA2", v); }catch(e){} }, AA = cfg.fsdLite ? false : /* v853: no Tesla as arestas suaves voltam a começar ligadas. Tinham ficado desligadas para sempre por uma medição antiga, quando o mapa era bem mais lento; agora anda a 17-22 ms e há folga */ window.__T3 ? !(+aaV() > Date.now()) : true; let aaN = 0;
  /* v846: telemóveis e tablets têm ecrãs de 2,5 a 3 píxeis por ponto — a 1 ficava tudo serrilhado; no Tesla e no computador continua 1 */
  const PB = !window.__T3 && !cfg.fsdLite && (window.devicePixelRatio || 1) >= 1.8 && window.matchMedia && matchMedia("(pointer:coarse)").matches ? Math.max(1, Math.min(1.75, window.__dprR ? window.__dprR() : window.devicePixelRatio)) : window.__T3 && !cfg.fsdLite ? Math.max(1, Math.min(1.25, Math.round((window.devicePixelRatio || 1) * 100) / 100)) : 1;   /* v853: no Tesla começa na resolução nativa do ecrã (1,22) */
  /* se pesarem mesmo (mais de 28 ms em duas medições seguidas, já com a resolução em baixo), desligam-se durante 3 dias e depois volta-se a tentar */
  const aaMede = ms => { if(!window.__T3 || cfg.fsdLite || !AA) return; aaN = ms > 28 && Q2.res <= 1 ? aaN + 1 : 0; if(aaN === 2){ aaP(String(Date.now() + 3 * 864e5)); log("vista 3D: arestas suaves pesam, ficam desligadas 3 dias", {ms}); } };
  let map = null, th = themeName(), ready = false, t0 = performance.now();
  try{
    map = new ML.Map({container:el, style:styleFor(th), center:[-9.14, 38.72], zoom:cfg.fsdGlZoom || 20.7, pitch:64, maxPitch:76, maxZoom:23.5, bearing:0,
      attributionControl:{compact:true, customAttribution:"Telhados: ortofotos DGT (CC BY 4.0)"}, fadeDuration:0, pixelRatio:PB, canvasContextAttributes:{antialias:AA},   /* v831: no Tesla sem suavização de arestas por hardware (4 amostras por píxel) */   /* v791: arestas suaves (carro e edifícios) */   /* v776: 1 píxel por píxel do ecrã — no portátil de teste o mapa desenhava 2,25 vezes mais píxeis e ficava a 10 imagens por segundo */
      dragRotate:false, keyboard:false, touchPitch:false, maxTileCacheSize:200, refreshExpiredTiles:false});
  }catch(e){ fail(e && e.message || e); return; }
  window.__fsdMap = map;
  try{ const r0 = map._render.bind(map); map._render = function(){ const a = performance.now(), x = r0.apply(null, arguments); BL.js += Math.min(500, performance.now() - a); BL.jn++; return x; }; }catch(e){}   /* v831: tempo de processador por imagem, para o log */
  let errs = 0;
  map.on("styleimagemissing", e => { try{ if(!map.hasImage(e.id)){ const I = IMG(th, 1); if(I[e.id]) map.addImage(e.id, I[e.id], {pixelRatio:PR(e.id)}); } }catch(x){} });
  map.on("error", e => { errs++; if(errs <= 3) log("vista 3D (mapa vetorial): erro", {erro:String(e && e.error && e.error.message || e).slice(0, 160)}); });
  map.on("load", async () => { await BTok; ready = true; try{ const tr = map.triggerRepaint.bind(map); map.triggerRepaint = () => { if(!window.__fsdPhoto) tr(); }; window.__fsdRep = tr; }catch(e){}   /* v852: com a vista foto-realista por cima, este mapa pára mesmo (continuava a desenhar cada mosaico que chegava) */ try{ map.style._updateSources = poupa(map.style._updateSources.bind(map.style)); }catch(e){}
    try{ const S = map.style, up = S._updatePlacement.bind(S); let u = 0; S._updatePlacement = function(){ if(u && Date.now() - u < 5000) return false; u = Date.now(); return up.apply(null, arguments); }; }catch(e){}   /* v835: não há letreiros neste mapa: nada para arrumar em cada imagem */ log("vista 3D: mapa vetorial (MapLibre) pronto", {ms:Math.round(performance.now() - t0)}); putImgs(th); addCar(); setRoute(true); try{ reliefApply(); }catch(e){} });
  /* ---------- v828: relevo do terreno. Alturas abertas (Terrarium, AWS Open Data / Mapzen) — o MapLibre deforma o chão e as ruas
     e cada objeto 3D (casas, árvores, candeeiros, sinais, carro) é posto à altura do terreno no seu sítio. Botão ⛰ liga/desliga. ---------- */
  const DEM_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png", DZ = 14;
  const RLF = () => cfg.fsdRelief !== false;
  const DEM = {t:new Map(), fail:0};
  const demKey = (x, y) => DZ + "/" + x + "/" + y;
  const demLoad = (x, y) => { const k = demKey(x, y); if(!(x >= 0 && y >= 0)) return Promise.resolve(null); const f0 = DEM.ma && DEM.ma.get(k); if(f0 && Date.now() - f0 < 60000) return Promise.resolve(null);   /* v837: um mosaico que falhou só volta a ser pedido passado 1 min (era pedido em cada imagem) */
    if(DEM.t.has(k)) return DEM.t.get(k).p;
    const e = {d:null}; e.p = fetch(DEM_URL.replace("{z}", DZ).replace("{x}", x).replace("{y}", y)).then(r => { if(!r.ok) throw new Error("HTTP " + r.status); return r.blob(); }).then(b => createImageBitmap(b, {colorSpaceConversion:"none", premultiplyAlpha:"none"})).then(im => {
        const c = document.createElement("canvas"); c.width = c.height = 256; const g = c.getContext("2d", {willReadFrequently:true}); g.drawImage(im, 0, 0); const px = g.getImageData(0, 0, 256, 256).data, d = new Float32Array(65536);
        for(let i = 0; i < 65536; i++) d[i] = px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768; e.d = d; return d; }).catch(er => { DEM.fail++; (DEM.ma = DEM.ma || new Map()).set(k, Date.now()); if(DEM.fail <= 2) log("vista 3D: relevo — alturas falharam", {mosaico:k, erro:String(er && er.message || er).slice(0, 80)}); e.d = null; DEM.t.delete(k); return null; });
    DEM.t.set(k, e); if(DEM.t.size > 60){ const k0 = DEM.t.keys().next().value; DEM.t.delete(k0); } return e.p; };
  const tXY = (lat, lon) => { const n = 2 ** DZ, x = (lon + 180) / 360 * n, la = lat * Math.PI / 180, y = (1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2 * n; return [x, y]; };
  /* v829: usa sempre as alturas descarregadas aqui (zoom 14, o mesmo que o MapLibre usa para o chão). Perguntar ao MapLibre dava 0
     enquanto o terreno não estava carregado, e tudo o que fosse construído nesse momento ficava à altura errada */
  const elevAt = (lat, lon) => { const h = elevRaw(lat, lon); if(h != null) return h; try{ const q = map && RLF() && map.getTerrain && map.getTerrain() ? map.queryTerrainElevation([lon, lat]) : null; if(q) return q; }catch(e){} return null; };
  const elevRaw = (lat, lon) => { const [fx, fy] = tXY(lat, lon), tx = Math.floor(fx), ty = Math.floor(fy), e = DEM.t.get(demKey(tx, ty)); if(!e || !e.d){ if(!e) demLoad(tx, ty); return null; }
    const px = Math.min(254.999, Math.max(0, (fx - tx) * 256)), py = Math.min(254.999, Math.max(0, (fy - ty) * 256)),   /* sem meio pixel de desvio: igual à leitura do MapLibre */
      ix = Math.floor(px), iy = Math.floor(py), ax = px - ix, ay = py - iy, d = e.d, i = iy * 256 + ix;
    return (d[i] * (1 - ax) + d[i + 1] * ax) * (1 - ay) + (d[i + 256] * (1 - ax) + d[i + 257] * ax) * ay; };
  const demEnsure = (lat, lon, m) => { const [x0, y0] = tXY(lat + m / 110540, lon - m / 87000), [x1, y1] = tXY(lat - m / 110540, lon + m / 87000), ps = [];
    for(let x = Math.floor(x0); x <= Math.floor(x1); x++) for(let y = Math.floor(y0); y <= Math.floor(y1); y++) ps.push(demLoad(x, y)); return Promise.all(ps); };
  window.__fsdElev = elevAt;
  /* v831: relevo leve. O MapLibre desenhava o terreno com 33 mil triângulos por mosaico (um ponto a cada 80 cm, com alturas que só mudam de
     8 em 8 m), duas vezes por imagem; a segunda só servia para saber se os marcadores ficavam atrás de um monte, e para isso
     parava a placa gráfica uma vez por marcador (readPixels). Agora: malha de 32 × 32 e sem essa segunda passagem. */
  const CAMY = {y:null};
  const leveTerr = () => { try{ const tr = map.terrain, pt = map.painter;
      if(!map._semMonte){ map._semMonte = 1; const f = map._elevateCameraIfInsideTerrain.bind(map); map._elevateCameraIfInsideTerrain = t => TUN.in ? {} : f(t); }   /* v839: dentro do túnel o monte por cima não empurra a câmara */
      /* v835: a cada movimento, cada marcador (radar, alerta) perguntava ao MapLibre a altura do chão, e ele refazia a escolha de todos os mosaicos
         só para isso: com 18 marcadores custava o triplo do desenho do mapa inteiro. A altura vem agora da tabela já descarregada aqui */
      if(tr && !tr._alt){ tr._alt = 1; tr.getElevationForLngLat = ll => { if(TUN.in && PO){ const q = mx(ll.lat, ll.lng), a = tunAlt(q.x, q.z); return tunBase() + (a == null ? 0 : a - (TUN.y || 0)); } const h = elevRaw(ll.lat, ll.lng); if(SEG.g && SEG.g.size && PO){ const q = mx(ll.lat, ll.lng), p = piso(q.x, q.z, (g, d) => g.k !== "x" && d < 0); if(p) return p.y; } return h == null ? map.transform.elevation || 0 : h; };
        /* v862: em cima de um viaduto a câmara sobe com o carro (ficava à altura do vale e o carro saía do ecrã) */
        tr.getElevationForLngLatZoom = ll => { if(TUN.in) return map.transform.elevation || 0; if(CAMY.y != null && carLL && Math.abs(ll.lat - carLL.lat) < 2e-6 && Math.abs(ll.lng - carLL.lng) < 2e-6) return CAMY.y; const h = elevRaw(ll.lat, ll.lng); return h == null ? map.transform.elevation || 0 : h; }; }
      if(tr && tr.meshSize === 128){ tr.meshSize = 32; tr._meshCache = {}; }
      /* v832: o chão com relevo é pintado em mosaicos guardados na placa gráfica. O MapLibre só guardava 30: com mais do que isso à vista
         (câmara baixa, encostas) nenhum servia para a imagem seguinte e eram todos repintados em cada imagem. Agora: espaço para 120,
         com 1024 px e, quando os dados mudam, repinta no máximo 2 por imagem (os outros ficam como estavam) */
      const R = pt && pt.renderToTexture; if(R && R.pool && !R._leve){ R._leve = 1; R.pool._size = 120; if(!R.pool._objects.length) R.pool._tileSize = 1024; const go = R.pool.getOrCreateFreeObject.bind(R.pool); R.pool.getOrCreateFreeObject = () => { const P = R.pool; if(P._objects.length < 26){ const n = P._createObject(P._objects.length); P._objects.push(n); return n; } return go(); };   /* enche primeiro, para não tirar o lugar a um mosaico à vista */ try{ const cx = pt.context; if(cx.extTextureFilterAnisotropicMax > 4) cx.extTextureFilterAnisotropicMax = 4; }catch(e){}
        const tm = tr.tileManager; tm.tileSize = 1024;   /* v834: mosaicos com o dobro do lado — um quarto da quantidade */ tm.update = poupa(tm.update.bind(tm));
        /* v835: a correspondência mosaico do mapa → mosaico do chão só muda quando muda a lista de mosaicos */
        const gc0 = tm.getTerrainCoords.bind(tm); let gcL = null, gcM = new Map(); tm.getTerrainCoords = (id, rg) => { if(rg) return gc0(id, rg); if(gcL !== tm._renderableTilesKeys){ gcL = tm._renderableTilesKeys; gcM = new Map(); } let r = gcM.get(id.key); if(!r) gcM.set(id.key, r = gc0(id, rg)); return r; };
        const live = q => q.rtt && q.rtt.length && q.rtt.every(r => { const o = r && R.pool._objects[r.id]; return o && o.stamp === r.stamp; });
        tm.freeRtt = e => { for(const k in tm._tiles){ const q = tm._tiles[k]; if(!e || q.tileID.equals(e) || q.tileID.isChildOf(e) || e.isChildOf(q.tileID)) q._suja = 1; } };
        const pr = R.prepareForRender.bind(R); R.prepareForRender = (st, z) => { const L = tm.getRenderableTiles(), old = L.map(q => live(q) ? q.rtt : null); pr(st, z); const w = [];
          L.forEach((q, i) => { if(!old[i]){ q._suja = 0; q.rtt = []; return; } if(q._suja || !q.rtt.length){ q.rtt = old[i]; if(!q._suja) q._suja = 1; w.push(q); } });
          if(w.length){ w.sort((a, b) => (b._sv || 0) - (a._sv || 0) || b.tileID.canonical.z - a.tileID.canonical.z); w.forEach((q, i) => { if(i < 2){ q.rtt = []; q._suja = 0; q._sv = 0; } else q._sv = (q._sv || 0) + 1; }); map.triggerRepaint(); } BL.rt = w.length; BL.mt = Math.max(BL.mt || 0, L.length); }; }
      if(pt && !pt._leve && pt.maybeDrawDepth){ pt._leve = 1; const o = pt.maybeDrawDepth.bind(pt); pt.maybeDrawDepth = ex => ex ? o(ex) : undefined; } }catch(e){} };
  /* v833: o botão ⛰ mostra se o relevo está ligado */
  const reliefBt = () => { try{ const b = document.querySelector('#fsdZoomUi [data-rl]'); if(b){ b.classList.toggle("lig", RLF()); b.setAttribute("aria-pressed", RLF() ? "true" : "false"); } }catch(e){} };
  const reliefApply = () => { if(!map || !ready) return; try{
      if(RLF()){ if(!map.getSource("dem")) map.addSource("dem", {type:"raster-dem", tiles:[DEM_URL], encoding:"terrarium", tileSize:256, maxzoom:14, attribution:"Relevo: Terrarium (Mapzen/AWS Open Data)"});
        map.setTerrain({source:"dem", exaggeration:1}); leveTerr(); }
      else { map.setTerrain(null); clearBridges(); setRoute(true); }
      reliefBt(); if(BL.q > 15) log("vista 3D: fluidez até mudar o relevo", {relevo:!!BL.rl, ms:Math.round(BL.s / BL.q), js_ms:+(BL.js / Math.max(1, BL.jn)).toFixed(1), mover_ms:+((BL.mv || 0) / BL.q).toFixed(1), imagens:BL.q, pior_ms:Math.round(BL.max), mosaicos:BL.mt || 0, vista:cfg.fsdView | 0}); BL.rl = RLF();
      BL.max = BL.n = BL.q = BL.s = BL.js = BL.jn = BL.mt = BL.mv = 0; ligT = performance.now(); propKey = ""; arrKey = ""; }catch(e){ log("vista 3D: relevo falhou", {erro:String(e && e.message || e).slice(0, 100)}); } };
  /* põe um grupo de objetos 3D à altura do terreno (e constrói as pontes) */
  const BRG = [];
  let pT = 0; /* v855: a construir o bairro? (enquanto constrói, a lentidão é do processador e passa sozinha: não conta para baixar a qualidade) */
  const aMontar = () => props.busy && performance.now() - props.busy < 45000 || performance.now() - (props.fimB || 0) < 4000;
  const pausa = async tok => { const leve = window.__T3 && props.nB; if(performance.now() - pT > (leve ? 4 : 6)){ await new Promise(r => setTimeout(r, leve ? 14 : 10)); pT = performance.now(); } return tok !== props.tok; };
  const elevGroup = async (G, withBridges) => { if(!RLF() || !G || G.userData.elev || !PO) return; G.userData.elev = 1;
    try{ await demEnsure((carLL || {lat:PO.lat}).lat, (carLL || {lng:PO.lon}).lng, 1100); if(withBridges) await Promise.all([...bridgeSet(window.__fsdData)].map(r => { const a = r.pts[0], b = r.pts[r.pts.length - 1]; return Promise.all([a, b].map(p => { const t = tXY(p[0], p[1]); return demLoad(Math.floor(t[0]), Math.floor(t[1])); })); })); }catch(e){}
    const fora = () => G.userData.tok ? G.userData.tok !== props.tok : G.parent !== props.root; if(fora()) return;   /* entretanto foi substituído */
    const kx = MGR * Math.cos(PO.lat * Math.PI / 180), ll = (x, z) => [PO.lat - z / MGR, PO.lon + x / kx], hAt = (x, z) => { const [la, lo] = ll(x, z), h = elevAt(la, lo); return h == null ? 0 : h; };
    const M = new T.Matrix4(), V = new T.Vector3(); let nV = 0, nI = 0, nO = 0, nT = 0, PL = null; if(withBridges) try{ PL = await prepara(hAt, fora); }catch(e){ log("vista 3D: pontes falharam", {e:String(e && e.stack || e).slice(0, 200)}); }
    if(fora()) return; const dz = SEG.g && SEG.g.size;
    /* v829: cada casa fica direita, toda à mesma cota (antes cada canto seguia o chão e as casas entortavam nas encostas).
       A cota é a do canto mais alto, até 2,5 m acima do mais baixo; por baixo, um embasamento enche o desnível até ao terreno */
    const HS = G.userData.hs || [], base = new Float32Array(HS.length), foot = []; 
    HS.forEach((R, i) => { let lo = 1e9, hi = -1e9; const c = R.map((p, k) => { const q = R[(k + 1) % R.length], h = hAt(p[0], p[1]), m = hAt((p[0] + q[0]) / 2, (p[1] + q[1]) / 2); lo = Math.min(lo, h, m); hi = Math.max(hi, h, m); return h; });
      base[i] = Math.min(hi, lo + 2.5); if(hi - lo > .1) foot.push({R, c, y:base[i], lo}); });
    G.updateMatrixWorld(true);
    const OL = []; G.traverse(o => { if(o.isMesh || o.isPoints) OL.push(o); }); const sobe = o => {
      if(o.isInstancedMesh){ if(dz && !o.geometry.boundingBox) o.geometry.computeBoundingBox(); const by = dz ? o.geometry.boundingBox.max.y : 0; for(let i = 0; i < o.count; i++){ o.getMatrixAt(i, M); const e = M.elements, h = dz ? chaoObj(e[12], e[14], e[13] + by * Math.hypot(e[4], e[5], e[6])) : hAt(e[12], e[14]); if(h !== h){ e[0] = e[1] = e[2] = e[4] = e[5] = e[6] = e[8] = e[9] = e[10] = 0; e[13] = -500; nT++; } else e[13] += h; o.setMatrixAt(i, M); nI++; } o.instanceMatrix.needsUpdate = true; o.frustumCulled = false; return; }
      const g = o.geometry; if(!g || !g.attributes || !g.attributes.position) return; if(!g.boundingBox) g.computeBoundingBox(); const bb = g.boundingBox;
      /* geometria já em coordenadas do local (desenhos juntos por material): cada vértice à altura do seu sítio; objetos posicionados: inteiros */
      if(o.position.lengthSq() < 1e-6 && o.parent === G){ const P = g.attributes.position, an = g.userData.anc, di = g.userData.dir; for(let i = 0; i < P.count; i++){ if(di){ const h = hAt(P.getX(i), P.getZ(i)), d = deckAt(P.getX(i), P.getZ(i), di[i * 2], di[i * 2 + 1]); P.setY(i, P.getY(i) + (d != null ? d : h)); continue; } P.setY(i, P.getY(i) + (an && an[i] >= 0 ? base[an[i]] : dz ? chaoRis(P.getX(i), P.getZ(i)) : hAt(P.getX(i), P.getZ(i)))); nV++; } P.needsUpdate = true; g.computeBoundingBox(); g.computeBoundingSphere(); }
      else { V.copy(o.position); for(let q = o.parent; q && q !== G; q = q.parent){ q.updateMatrix(); V.applyMatrix4(q.matrix); } let h = hAt(V.x, V.z); if(dz && o.userData.s == null){ h = chaoObj(V.x, V.z, 2); if(h !== h){ o.visible = false; h = 0; } }
        if(o.userData.s != null){ const d = deckAt(V.x, V.z, -Math.sin(o.rotation.y), -Math.cos(o.rotation.y)); if(d != null) h = d; }   /* setas pintadas: em cima do tabuleiro */
        o.position.y += h; nO++; } };
    for(const o of OL){ sobe(o); if(G.userData.tok && await pausa(G.userData.tok)) return; }
    if(foot.length) try{ const B = Bk(); foot.forEach(f => { const A = ringArea(f.R); let acc = 0; for(let i = 0; i < f.R.length; i++){ const j = (i + 1) % f.R.length, a = f.R[i], b = f.R[j], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); if(L < .05) continue;
          const nrm = A > 0 ? [dz / L, 0, -dx / L] : [-dz / L, 0, dx / L], mid = hAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), dip = Math.max(0, (f.c[i] + f.c[j]) / 2 - mid), ya = Math.min(f.y, f.c[i] - dip) - .4, yb = Math.min(f.y, f.c[j] - dip) - .4, u0 = acc / 3, u1 = (acc + L) / 3; acc += L;
          quad(B, [a[0], ya, a[1]], [b[0], yb, b[1]], [b[0], f.y, b[1]], [a[0], f.y, a[1]], [u0, ya / 3], [u1, yb / 3], [u1, f.y / 3], [u0, f.y / 3], nrm); } });
        const me = flush(G, B, matOf("conc")); if(me) me.userData.elev = 1; }catch(e){ log("vista 3D: embasamentos falharam", {e:String(e).slice(0, 90)}); }
    if(G.userData.tok && await pausa(G.userData.tok)) return;
    if(withBridges) try{ buildBridges(G, hAt, PL); }catch(e){ log("vista 3D: pontes falharam", {e:String(e && e.stack || e).slice(0, 200)}); }
    G.userData.pronto = 1;
    try{ map.triggerRepaint(); }catch(e){}
    if(withBridges) log("vista 3D: relevo aplicado", {vertices:nV, instancias:nI, objetos:nO, pontes:PL ? PL.B.length : 0, desniveis:PL ? PL.corre.length : 0, estruturas:PL && PL.O ? PL.O.map(o => o.t + Math.round(o.L)).join(" ") : "", pedonaisEcomboio:PL && PL.X ? PL.X.length : 0, sobe:+(buildBridges.up || 0).toFixed(1), desce:+(buildBridges.fd || 0).toFixed(1), tirados:nT, plano_ms:PL ? PL.ms : 0, plano_pior:PL ? PL.pior : 0, casasNaEncosta:foot.length, alturaCarro:carLL ? Math.round(elevAt(carLL.lat, carLL.lng) || 0) : null}); };
  /* v829: pontes. Um viaduto vem no OpenStreetMap partido em vários troços ligados; a altura decide-se para o conjunto:
     nas pontas (onde liga a uma rua normal ou acaba) é a do terreno, nas junções do meio é a média pesada dos troços vizinhos.
     Os troços desenhados em 3D deixam de ser desenhados no chão (estrada, lancis, riscas, passeios e linha do percurso). */
  const NOBR = /^(footway|path|steps|cycleway|track|bridleway|pedestrian|corridor|platform)$/;
  const nKey = p => p[0].toFixed(5) + "," + p[1].toFixed(5);
  const isBr = r => r.br != null ? !!r.br : !!r.bv, lyOf = r => r.ly || r.lv || (isBr(r) ? 1 : tnl(r) ? -1 : 0);
  const RANK = r => ({motorway:5, trunk:4, primary:3, secondary:2, tertiary:1})[CLS(r.hw)] || 0;
  const bridgeSet = D => { const none = new Set(); if(!RLF() || !D || !D.roads || !PO || !carLL) return none; const k = D.t + ":" + PO.lat + ":" + D.roads.length + ":" + (TUN.bs || 0); if(bridgeSet.k === k) return bridgeSet.v; bridgeSet.k = k;
    const L = D.roads.filter(r => isBr(r) && !tnl(r) && r.pts && r.pts.length > 1 && !NOBR.test(r.hw || "")), par = L.map((_, i) => i), f = i => par[i] === i ? i : (par[i] = f(par[i])), at = new Map();
    L.forEach((r, i) => [r.pts[0], r.pts[r.pts.length - 1]].forEach(p => { const q = nKey(p); if(at.has(q)) par[f(i)] = f(at.get(q)); else at.set(q, i); }));
    /* v862: à volta do CARRO (era à volta da origem do desenho, que só muda de 1,5 em 1,5 km: as pontes ao pé do carro chegavam a não ser montadas) */
    const kx = MGR * Math.cos(PO.lat * Math.PI / 180), len = new Map(), ok = new Set();
    L.forEach((r, i) => { const g = f(i); let l = 0; for(let j = 1; j < r.pts.length; j++) l += Math.hypot((r.pts[j][1] - r.pts[j - 1][1]) * kx, (r.pts[j][0] - r.pts[j - 1][0]) * 110540); len.set(g, (len.get(g) || 0) + l); const X = p => ({x:(p[1] - carLL.lng) * kx, z:(p[0] - carLL.lat) * 110540}); for(let j = 1; j < r.pts.length; j++) if(segD(0, 0, X(r.pts[j - 1]), X(r.pts[j])) < 1100){ ok.add(g); break; } });   /* v867: distância à linha, não aos pontos (as pontes grandes têm poucos) */
    return bridgeSet.v = new Set(L.filter((r, i) => { const g = f(i); return ok.has(g) && len.get(g) >= 5 && len.get(g) < 60000; })); };
  /* esconde no mapa plano as pontes que estão desenhadas em 3D (e só essas) */
  const BRL = ["kerb", "roadB", "road", "center", "centerFast"], BRF = {};
  const hideFlat = list => { const k = list.map(r => nKey(r.pts[0]) + nKey(r.pts[r.pts.length - 1])).sort().join("|"); if(k === (hideFlat.k || "")) return; hideFlat.k = k;
    const geo = {type:"MultiLineString", coordinates:list.map(r => r.pts.map(p => [p[1], p[0]]))};
    BRL.forEach(id => { try{ if(!map.getLayer(id)) return; if(!BRF[id]) BRF[id] = map.getFilter(id); map.setFilter(id, list.length ? ["all", BRF[id], ["any", ["!=", ["get", "brunnel"], "bridge"], [">", ["distance", geo], 3]]] : BRF[id]); }catch(e){ log("vista 3D: não consegui esconder a ponte plana", {camada:id, e:String(e && e.message || e).slice(0, 90)}); } }); };
  const clearBridges = () => { BRG.length = 0; SEG.g = null; bridgeSet.k = ""; hideFlat([]); if(props.deckR){ props.root.remove(props.deckR); props.deckR.geometry.dispose(); props.deckR = null; } };
  /* ---------- v862: desníveis entre estradas ----------
     O terreno aberto não tem os aterros nem os cortes das estradas, por isso uma passagem superior ficava colada à estrada de baixo.
     Agora faz-se a conta: onde duas ruas se cruzam sem se ligarem tem de haver 5,8 m entre elas. Sobe a de cima (com rampas de acesso em aterro) ou,
     se a de cima for uma via rápida, desce a de baixo (em trincheira). As entradas dos túneis descem do mesmo modo quando não há monte por cima. */
  const CLR = 5.8, SEG = {g:null, bx:null};
  const decl = r => /^motorway$/.test(r.hw || "") ? .04 : /^trunk$/.test(r.hw || "") ? .05 : RANK(r) || /_link$/.test(r.hw || "") ? .08 : .11;
  /* linha esticada por cima dos pontos: o tabuleiro não copia os altos e baixos do terreno */
  const casca = Q => { const H = []; Q.sort((a, b) => a[0] - b[0] || a[1] - b[1]).forEach(p => { while(H.length > 1){ const a = H[H.length - 2], b = H[H.length - 1]; if((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) >= 0) H.pop(); else break; } H.push(p); });
    return c => { let i = 1; while(i < H.length - 1 && H[i][0] < c) i++; const a = H[i - 1], b = H[i] || a, l = b[0] - a[0]; return l < 1e-6 ? Math.max(a[1], b[1]) : a[1] + (b[1] - a[1]) * Math.max(0, Math.min(1, (c - a[0]) / l)); }; };
  const cruza = (a, b, c, d) => { const x1 = b.x - a.x, z1 = b.z - a.z, x2 = d.x - c.x, z2 = d.z - c.z, q = x1 * z2 - z1 * x2; if(Math.abs(q) < 1e-6) return null; const t = ((c.x - a.x) * z2 - (c.z - a.z) * x2) / q, u = ((c.x - a.x) * z1 - (c.z - a.z) * x1) / q;
    return t < 0 || t > 1 || u < 0 || u > 1 ? null : {t, u, sen:Math.max(.35, Math.abs(q) / (Math.hypot(x1, z1) * Math.hypot(x2, z2) || 1))}; };
  /* v862: curva suave em vez de cantos (as pontas ficam no sítio) */
  const arred = P => { for(let k = 0; k < 3; k++){ const x = P.map(p => p.x), z = P.map(p => p.z); for(let i = 1; i < P.length - 1; i++){ P[i].x = (x[i - 1] + 2 * x[i] + x[i + 1]) / 4; P[i].z = (z[i - 1] + 2 * z[i] + z[i + 1]) / 4; } } };
  const planear = async (hAt, resp) => { const D = window.__fsdData, set = bridgeSet(D), kx = MGR * Math.cos(PO.lat * Math.PI / 180), mxp = p => ({x:(p[1] - PO.lon) * kx, z:-(p[0] - PO.lat) * MGR}), cc = mxp([carLL.lat, carLL.lng]);
    const R = []; D.roads.forEach(r => { if(!r.pts || r.pts.length < 2 || NOBR.test(r.hw || "")) return; const X = r.pts.map(mxp); let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; X.forEach(p => { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); });
      if(!set.has(r) && (x1 < cc.x - 1200 || x0 > cc.x + 1200 || z1 < cc.z - 1200 || z0 > cc.z + 1200)) return; const c = [0]; for(let i = 1; i < X.length; i++) c.push(c[i - 1] + Math.hypot(X[i].x - X[i - 1].x, X[i].z - X[i - 1].z)); if(c[c.length - 1] < .3) return;
      const t = tnl(r); R.push({r, X, c, L:c[c.length - 1], x0, x1, z0, z1, K:null, br:set.has(r), longo:t && r.tg !== 0, curto:t && r.tg === 0, s:[]}); });
    const keys = q => q.K || (q.K = q.r._nk && q.r._nk.length === q.r.pts.length ? q.r._nk : (q.r._nk = q.r.pts.map(nKey))), POS = [], NEG = [], CAP = [], ptAt = (q, c) => { let i = 1; while(i < q.c.length - 1 && q.c[i] < c) i++; const t = (c - q.c[i - 1]) / (q.c[i] - q.c[i - 1] || 1), a = q.X[i - 1], b = q.X[i], l = Math.hypot(b.x - a.x, b.z - a.z) || 1; return {x:a.x + (b.x - a.x) * t, z:a.z + (b.z - a.z) * t, ux:(b.x - a.x) / l, uz:(b.z - a.z) / l, i, t}; };
    const cortes = (q, f) => { const S = new Set(keys(q)); R.forEach(o => { if(o === q || o.longo || o.x1 < q.x0 || o.x0 > q.x1 || o.z1 < q.z0 || o.z0 > q.z1) return; let lig = null;
        for(let i = 1; i < q.X.length; i++) for(let j = 1; j < o.X.length; j++){ const a = q.X[i - 1], b = q.X[i], c = o.X[j - 1], d = o.X[j]; if(Math.max(a.x, b.x) < Math.min(c.x, d.x) || Math.min(a.x, b.x) > Math.max(c.x, d.x) || Math.max(a.z, b.z) < Math.min(c.z, d.z) || Math.min(a.z, b.z) > Math.max(c.z, d.z)) continue;
          const k = cruza(a, b, c, d); if(!k) continue; if(lig == null) lig = keys(o).some(x => S.has(x)); if(lig) return; f(o, q.c[i - 1] + (q.c[i] - q.c[i - 1]) * k.t, o.c[j - 1] + (o.c[j] - o.c[j - 1]) * k.u, a.x + (b.x - a.x) * k.t, a.z + (b.z - a.z) * k.t, k.sen); } }); };
    /* pontes: nós fixos ao terreno nas pontas, livres nas junções entre troços de ponte */
    const N = new Map(), no = (k, p) => { let n = N.get(k); if(!n){ const h = hAt(p.x, p.z); N.set(k, n = {h, g:h, deg:0, fix:false, e:[], up:0}); } return n; }, B = R.filter(q => q.br);
    B.forEach(q => { q.a = no(keys(q)[0], q.X[0]); q.b = no(keys(q)[q.X.length - 1], q.X[q.X.length - 1]); q.a.deg++; q.b.deg++; q.a.e.push([q.b, q.L]); q.b.e.push([q.a, q.L]); });
    if(B.length) R.forEach(q => { if(!q.br) q.r.pts.forEach((p, i) => { const n = N.get(keys(q)[i]); if(n) n.fix = true; }); });
    const livre = []; N.forEach(n => { if(n.deg < 2) n.fix = true; if(!n.fix) livre.push(n); });
    for(let k = 0; k < 300 && livre.length; k++){ let mv = 0; livre.forEach(n => { let a = 0, w = 0; n.e.forEach(([m, l]) => { if(m === n) return; const q = 1 / Math.max(1, l); a += m.h * q; w += q; }); if(!w) return; const h = a / w; mv = Math.max(mv, Math.abs(h - n.h)); n.h = h; }); if(mv < .01) break; }
    livre.forEach(n => { n.h = Math.max(n.h, n.g); });
    B.forEach(q => { const w = DWf(q.r) / 2, n = Math.max(2, Math.ceil(q.L / (q.L > 2500 ? 20 : 8))); q.P = []; const cs = new Set(q.c.map(c => +c.toFixed(2))); for(let i = 0; i <= n; i++) cs.add(+(q.L * i / n).toFixed(2)); let u = -1; [...cs].sort((a, b) => a - b).forEach(c => { if(c - u < .8 && c < q.L - .01) return; u = c; const p = ptAt(q, c); q.P.push({...p, c}); });
      arred(q.P); q.P.forEach(p => { p.g = hAt(p.x, p.z); p.gm = Math.max(p.g, hAt(p.x - p.uz * w, p.z + p.ux * w), hAt(p.x + p.uz * w, p.z - p.ux * w)); }); q.rq = [];
      q.perfil = () => casca([[0, q.a.h + q.a.up], [q.L, q.b.h + q.b.up]].concat(q.P.filter(p => p.c > 4 && p.c < q.L - 4).map(p => [p.c, p.gm + .25]), q.rq)); q.y = q.perfil(); });
    const OB = B.length ? obraDe(B, mxp, R) : []; OB.forEach(o => { if(!o.alt) return; o.Q.forEach(q => { const c = q === o.q ? o.c : Math.max(0, Math.min(q.L, (() => { let b = 1e9, k = 0; q.P.forEach(p => { const d = Math.hypot(p.x - o.x, p.z - o.z); if(d < b){ b = d; k = p.c; } }); return k; })())), y = o.alt; if(q.y(c) > y - 1) return; q.rq.push([Math.max(.1, c - 40), y], [Math.min(q.L - .1, c + 40), y]); q.y = q.perfil(); POS.push({n:keys(q)[0], v:y - .028 * Math.max(0, c - 60) - q.a.h, r:q.r}, {n:keys(q)[q.X.length - 1], v:y - .028 * Math.max(0, q.L - c - 60) - q.b.h, r:q.r}); }); });
    if(await resp()) return null; B.sort((a, b) => lyOf(a.r) - lyOf(b.r)).forEach(q => cortes(q, (o, c, co, x, z, sen) => { if(c < 1.5 || c > q.L - 1.5 || o.br && lyOf(o.r) >= lyOf(q.r)) return; const ho = o.br ? o.y(co) : hAt(x, z), df = ho + CLR - q.y(c); if(df < .3) return;
      if(!o.br && RANK(q.r) >= 4 && RANK(o.r) < RANK(q.r)) NEG.push({q:o, c:co, v:Math.min(6.2, df), pl:DWf(q.r) / 2 / sen + 3});
      else { const pl = DWf(o.r) / 2 / sen + 2, y = ho + CLR; q.rq.push([Math.max(.1, c - pl), y], [Math.min(q.L - .1, c + pl), y]); q.y = q.perfil(); const s = decl(q.r) * .7; POS.push({n:keys(q)[0], v:y - s * Math.max(0, c - pl) - q.a.h, r:q.r}, {n:keys(q)[q.X.length - 1], v:y - s * Math.max(0, q.L - c - pl) - q.b.h, r:q.r}); } }));
    if(await resp()) return null;
    /* bocas de túnel sem monte por cima e passagens inferiores curtas */
    (TUN.bocas || []).forEach(m => { const g0 = hAt(m.x, m.z); let g = -1e9; for(let d = 6; d <= 40; d += 5) g = Math.max(g, hAt(m.x - m.ux * d, m.z - m.uz * d) - g0 - Math.max(0, d - 15) * .06); const q = R.find(x => x.r === m.r); let v = 6.4 - g;
      if(q) cortes(q, (o, c, co, x, z) => { const d = m.fim ? q.L - c : c; if(d < 80 && !o.br) v = Math.max(v, CLR + .4 - (hAt(x, z) - g0) - d * .05); }); m.v = Math.max(0, Math.min(6.2, v)); if(m.v < .6) m.v = 0; if(m.v) NEG.push({n:m.k, v:m.v, pl:5}); });
    R.filter(q => q.curto).forEach(q => { const ha = hAt(q.X[0].x, q.X[0].z), hb = hAt(q.X[q.X.length - 1].x, q.X[q.X.length - 1].z), base = c => ha + (hb - ha) * c / q.L; q.base = base; let n = 0;
      cortes(q, (o, c, co, x, z, sen) => { if(o.curto || o.br || !(RANK(o.r) || RANK(q.r) || /_link$/.test(o.r.hw + "|" + q.r.hw))) return; n++; NEG.push({q, c, v:Math.max(0, Math.min(6.4, CLR + .3 - (hAt(x, z) - base(c)))), pl:DWf(o.r) / 2 / sen + 2}); CAP.push({o, c:co, m:(DWf(q.r) / 2 + 1.2) / sen}); });
      if(!n){ if(RANK(q.r) >= 2 && q.L > 12){ const p = ptAt(q, q.L / 2); NEG.push({q, c:q.L / 2, v:Math.max(0, Math.min(6, 5.6 - (hAt(p.x, p.z) - base(q.L / 2)))), pl:q.L / 2}); } else q.curto = false; } });   /* v864: garagens e passagens por baixo de prédios ficam ao nível da rua */
    if(await resp()) return null;
    /* espalha os desníveis pela rede, a descer com a inclinação própria de cada tipo de rua */
    const corre = []; if(POS.some(p => p.v > .15) || NEG.length){ const V = new Map(); R.forEach(q => { if(q.longo) return; const k = keys(q); k.forEach((x, i) => { let n = V.get(x); if(!n) V.set(x, n = {p:0, n:0, e:[]}); if(i){ const m = V.get(k[i - 1]), l = q.c[i] - q.c[i - 1]; m.e.push([n, l, q]); n.e.push([m, l, q]); } }); });
      const espalha = (F, sb) => { const Q = []; const poe = (n, v) => { if(n && v > n[F] + .02){ n[F] = v; Q.push(n); } }; (F === "p" ? POS : NEG).forEach(s => { if(s.n){ const n = V.get(s.n); if(n && s.pl) s.at = 1; poe(n, s.v); } else { s.q.s.push(s); const sl = decl(s.q.r), K = keys(s.q); s.q.c.forEach((c, i) => poe(V.get(K[i]), s.v - sl * Math.max(0, Math.abs(c - s.c) - s.pl))); } });
        for(let i = 0; i < Q.length && i < 60000; i++){ const n = Q[i], v = n[F]; n.e.forEach(([m, l, q]) => { if(sb && q.br) return; poe(m, v - l * decl(q.r)); }); } };
      espalha("p", false); espalha("n", true); N.forEach((n, k) => { const v = V.get(k); n.up = v ? v.p : 0; }); B.forEach(q => { q.y = q.perfil(); });
      R.forEach(q => { if(q.br || q.longo) return; const K = keys(q), nv = K.map(k => V.get(k)); if(!q.curto && !q.s.length && !nv.some(n => n.p > .15 || n.n > .15)) return; const sl = decl(q.r), w = DWf(q.r) / 2, S = [];
        for(let i = 1; i < q.X.length; i++){ const l = q.c[i] - q.c[i - 1], n = Math.max(1, Math.ceil(l / 3)); for(let j = i > 1 ? 1 : 0; j <= n; j++){ const d = l * j / n, c = q.c[i - 1] + d; let p = Math.max(nv[i - 1].p - sl * d, nv[i].p - sl * (l - d), 0), m = Math.max(nv[i - 1].n - sl * d, nv[i].n - sl * (l - d), 0); q.s.forEach(s => { m = Math.max(m, s.v - sl * Math.max(0, Math.abs(c - s.c) - s.pl)); }); S.push({...ptAt(q, c), c, lv:p - m}); } }
        for(let k = 0; k < 2; k++){ const v = S.map(s => s.lv); for(let i = 1; i < S.length - 1; i++) if(v[i] * v[i - 1] > 0 && v[i] * v[i + 1] > 0) S[i].lv = (v[i - 1] + 2 * v[i] + v[i + 1]) / 4; }
        arred(S); let run = null; const fecha = () => { if(run && run.P.length > 1) corre.push(run); run = null; }; S.forEach((s, i) => { if(q.curto || Math.abs(s.lv) > .12){ if(!run){ run = {r:q.r, w, curto:q.curto, P:i && !q.curto ? [S[i - 1]] : []}; } run.P.push(s); } else if(run){ run.P.push(s); fecha(); } }); fecha();
        corre.forEach(u => { if(u.r === q.r) u.P.forEach(s => { if(s.y != null) return; s.g = hAt(s.x, s.z); s.y = (q.curto ? q.base(s.c) : s.g) + s.lv; }); }); }); }
    if(await resp()) return null;
    /* tampas: a rua que passa por cima de uma passagem inferior curta */
    const tampa = []; CAP.forEach(({o, c, m}) => { const P = []; for(let k = 0; k <= 4; k++){ const p = ptAt(o, Math.max(0, Math.min(o.L, c - m + 2 * m * k / 4))); p.y = hAt(p.x, p.z) + .06; P.push({...p, c:k * m / 2}); } tampa.push({r:o.r, w:DWf(o.r) / 2, P}); });
    return {B, corre, tampa, mxp, R, O:OB}; };
  /* que pedaço de ponte, rampa, trincheira ou túnel fica neste sítio (para pôr candeeiros, árvores e passeios à altura certa ou tirá-los do meio) */
  const poeSeg = (g, m) => { const C = 24, x1 = g.ax + g.ux * g.l, z1 = g.az + g.uz * g.l; for(let a = Math.floor((Math.min(g.ax, x1) - m) / C); a <= Math.floor((Math.max(g.ax, x1) + m) / C); a++) for(let b = Math.floor((Math.min(g.az, z1) - m) / C); b <= Math.floor((Math.max(g.az, z1) + m) / C); b++){ const k = (a + 4000) * 10000 + b + 4000; let L = SEG.g.get(k); if(!L) SEG.g.set(k, L = []); L.push(g); } };
  const piso = (x, z, f) => { if(!SEG.g || !SEG.g.size) return null; const L = SEG.g.get((Math.floor(x / 24) + 4000) * 10000 + Math.floor(z / 24) + 4000); if(!L) return null; let bg = null, bd = 1e9; for(const g of L){ const t = ((x - g.ax) * g.ux + (z - g.az) * g.uz) / g.l; if(t < -.03 || t > 1.03) continue; const d = Math.abs((x - g.ax) * -g.uz + (z - g.az) * g.ux) - g.w; if(d > g.m || d >= bd || f && !f(g, d)) continue; bd = d; bg = g; bg.t = Math.max(0, Math.min(1, t)); } return bg ? {g:bg, d:bd, y:bg.ya + (bg.yb - bg.ya) * bg.t} : null; };
  /* altura para um objeto no chão; NaN = tirar daqui */
  const chaoObj = (x, z, alto) => { const h = SEG.h(x, z), q = piso(x, z); if(!q) return h; const {g, d, y} = q; if(g.k === "x") return d < 1.6 ? NaN : h; if(g.k === "b") return d < .8 && h + alto > y - 1.2 ? NaN : h; if(g.k === "t") return d < .9 ? NaN : h; const H = y - h; return d <= .6 ? y : d < .6 + H * 1.4 ? y - (d - .6) / 1.4 : h; };
  const chaoRis = (x, z) => { const h = SEG.h(x, z), q = piso(x, z, g => g.k === "r" || g.k === "t"); if(!q) return h; if(q.g.k === "t") return q.d < -.05 ? q.y : h; const H = q.y - h; return q.d <= .6 ? q.y + .05 : q.d < .6 + H * 1.4 ? q.y - (q.d - .6) / 1.4 : h; };
  const furaU = {a:{value:new T.Vector2(1e6, 0)}, b:{value:new T.Vector2(1e6, 0)}, y:{value:0}};
  /* o que passar por cima do carro (tabuleiros, bocas de túnel) fica rendilhado à volta dele, para nunca o tapar */
  const fura = m => { m.onBeforeCompile = s => { Object.assign(s.uniforms, {fuA:furaU.a, fuB:furaU.b, fuY:furaU.y}); s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vFu;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvFu = position;");
      s.fragmentShader = s.fragmentShader.replace("void main() {", "varying vec3 vFu; uniform vec2 fuA, fuB; uniform float fuY;\nvoid main() {\nif(vFu.y > fuY + 2.4){ vec2 fp = vFu.xz - fuA, fd = fuB - fuA, fn = normalize(fuA - fuB + 1e-4); float fa = dot(fp, fn); if(fa > 0.) fp += fn * fa * 1.2; float fq = length(fp - fd * clamp(dot(fp, fd) / max(1e-3, dot(fd, fd)), 0., 1.)), fk = smoothstep(6., 13., fq); vec2 fc = mod(floor(gl_FragCoord.xy), 4.); float fb = mod(fc.x * 2. + fc.y * 3. + floor(fc.x / 2.) * 5. + floor(fc.y / 2.) * 7., 16.) / 16.; if(fb >= fk) discard; }"); }; m.customProgramCacheKey = () => "fura" + m.type; return m; };
  const bocaTex = {}; const texBoca = n => bocaTex[n] || (bocaTex[n] = (() => { const c = document.createElement("canvas"); c.width = 256; c.height = 128; const g = c.getContext("2d"), P = (x, y, t) => [128 + (x - 128) * t, 78 + (y - 78) * t]; g.fillStyle = "#07090c"; g.fillRect(0, 0, 256, 128);
      for(let i = 0; i < 14; i++){ const a = Math.pow(.78, i), b = Math.pow(.78, i + 1), v = Math.max(8, 62 - i * 5), F = (pts, k) => { g.fillStyle = k; g.beginPath(); pts.forEach((p, j) => j ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.fill(); }, q = (x0, y0, x1, y1, k) => F([P(x0, y0, a), P(x1, y1, a), P(x1, y1, b), P(x0, y0, b)], k);
        q(0, 0, 0, 128, `rgb(${v},${v + 3},${v + 7})`); q(256, 0, 256, 128, `rgb(${v},${v + 3},${v + 7})`); q(0, 0, 256, 0, `rgb(${v * .5 | 0},${v * .5 | 0},${v * .55 | 0})`); q(0, 128, 256, 128, `rgb(${v * .62 | 0},${v * .64 | 0},${v * .7 | 0})`); if(i % 2 === 0){ q(0, 14, 0, 24, "#ffdc96"); q(256, 14, 256, 24, "#ffdc96"); } if(i % 2) q(124, 128, 132, 128, "#c9ced4"); }
      const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.anisotropy = 4; return t; })());
  /* ---------- v867: pontes conforme são. Vão principal, tipo e sítio das maiores pontes portuguesas (dados públicos); nas outras vale a etiqueta bridge:structure
     do OpenStreetMap. [lat, lon, tipo, vão, vãos laterais, altura das torres acima do tabuleiro (ou flecha do arco), cota do tabuleiro, cor]
     s suspensa · t atirantada · u atirantada de um só mastro · a arco por baixo · c arco por cima · v viga de altura variável · g treliça · m arcos de pedra · p pórtico de pernas inclinadas */
  const OBRAS = [[38.68986, -9.17717, "s", 1013, 483, 118, 72, 0xb4472f], [38.78583, -9.08808, "t", 420, 203, 100, 50, 0xe6e4de], [37.23758, -7.42025, "t", 324, 135, 72, 23, 0xdedbd3], [41.27822, -7.75075, "t", 300, 126, 70, 0, 0xe2dfd8], [41.14122, -8.60158, "a", 280, 0, 25, 0, 0xcfccc4], [41.14747, -8.64031, "a", 270, 0, 52, 70, 0xc4c0b6], [37.15142, -8.50656, "t", 256, 107, 44, 20, 0xe2dfd8],
    [41.13897, -8.59536, "v", 250, 125, 14, 0, 0], [40.17447, -8.37783, "v", 250, 125, 14, 0, 0], [39.20125, -8.68061, "t", 246, 78, 55, 0, 0xe2dfd8], [40.14506, -8.84183, "t", 225, 90, 46, 38, 0xd9d4c8], [39.69711, -8.22975, "a", 224, 0, 45, 0, 0xc4c0b6], [41.32175, -7.36456, "v", 220, 140, 12, 0, 0], [40.19272, -8.42389, "u", 186, 60, 68, 0, 0xe9e7e2], [39.90461, -8.13931, "v", 180, 110, 10, 0, 0], [41.15258, -7.77706, "v", 180, 100, 10, 0, 0],
    [41.13994, -8.60942, "c", 172, 0, 42, 0, 0x6d7a84], [38.40781, -8.60058, "c", 160, 0, 26, 0, 0xe8e8e6], [41.14233, -8.58094, "v", 150, 115, 8, 0, 0], [41.25053, -7.98625, "v", 148, 80, 8, 0, 0], [41.17372, -7.76636, "v", 145, 95, 8, 0, 0], [41.26911, -7.78458, "v", 140, 90, 8, 0, 0], [39.01272, -8.93439, "v", 133, 127, 7, 0, 0], [41.48203, -7.65378, "v", 130, 79, 7, 0, 0], [41.02553, -6.92983, "c", 115, 0, 16, 0, 0x7d868c], [41.09228, -8.07781, "v", 110, 60, 6, 0, 0]];
  const obraDe = (B, mxp, PL0) => { const O = []; const poe = (o, x, z) => { let m = null; B.forEach(q => { for(let i = 1; i < q.P.length; i++){ const a = q.P[i - 1], b = q.P[i], d = segD(x, z, a, b); if(d < 160 && (!m || d < m.d)){ const l = Math.hypot(b.x - a.x, b.z - a.z) || 1, ux = (b.x - a.x) / l, uz = (b.z - a.z) / l, t = (x - a.x) * ux + (z - a.z) * uz; m = {d, q, i, ux, uz, x:a.x + ux * t, z:a.z + uz * t, c:a.c + t}; } } }); if(!m) return; let e0 = 0, e1 = 0;
        /* todos os tabuleiros paralelos fazem parte da mesma ponte */
        const Q = []; B.forEach(q => { for(let i = 1; i < q.P.length; i++){ const a = q.P[i - 1], b = q.P[i], l = Math.hypot(b.x - a.x, b.z - a.z) || 1; if(Math.abs((b.x - a.x) * m.ux + (b.z - a.z) * m.uz) / l < .96) continue; const s0 = (a.x - m.x) * m.ux + (a.z - m.z) * m.uz, s1 = (b.x - m.x) * m.ux + (b.z - m.z) * m.uz; if(Math.max(s0, s1) < -5 || Math.min(s0, s1) > 5) continue; const lt = -(a.x - m.x) * m.uz + (a.z - m.z) * m.ux; if(Math.abs(lt) > 34) continue; const w = DWf(q.r) / 2 + .4; e0 = Math.min(e0, lt - w); e1 = Math.max(e1, lt + w); Q.push(q); break; } });
        O.push(Object.assign({}, o, {x:m.x - m.uz * (e0 + e1) / 2, z:m.z + m.ux * (e0 + e1) / 2, ux:m.ux, uz:m.uz, hw:(e1 - e0) / 2, q:m.q, c:m.c, Q})); };
    OBRAS.forEach(o => { const p = mxp([o[0], o[1]]); if(Math.hypot(p.x, p.z) > 5000) return; poe({t:o[2], L:o[3], lat:o[4], H:o[5], alt:o[6], cor:o[7], nm:1}, p.x, p.z); });
    B.forEach(q => { const k = q.r.bs || "", nm = q.r.nm || "", h = Math.max(...q.P.map(p => q.y(p.c) - p.g)), sob = PL0.some(o => !o.br && !o.longo && o.r !== q.r && o.x1 > q.x0 && o.x0 < q.x1 && o.z1 > q.z0 && o.z0 < q.z1); if(q.L < 14 || h < 2.5 || O.some(o => o.Q.includes(q) || Math.hypot(o.x - q.P[0].x, o.z - q.P[0].z) < o.L)) return; const auto = /motorway|trunk/.test(q.r.hw || ""), velha = /romana|medieval|ponte velha|ponte antiga/i.test(nm); let t = /suspension/.test(k) ? "s" : /cable|extradosed/.test(k) ? "t" : /tied|bowstring/.test(k) ? "c" : /humpback/.test(k) ? "m" : /arch/.test(k) ? (q.L < 60 && !auto && h > 3 ? "m" : h > q.L * .13 ? "a" : "c") : /truss/.test(k) ? "g" : /floating|simple-suspension/.test(k) ? "" : velha ? "m" : "";
      /* sem etiqueta no mapa: só modelos por baixo do tabuleiro, escolhidos pelo tamanho (pórtico de pernas inclinadas nas passagens superiores) */
      if(!t && !k && q.L > 30 && q.L < 85 && h > 4.5 && h < 16 && sob && nKey(q.r.pts[0]).split("").reduce((a, c) => a + c.charCodeAt(0), 0) % 3 === 0) t = "p"; if(!t) return; if(t !== "p" && t !== "m" && q.L < 25) return; const p = q.P[q.P.length >> 1], L = q.L * (t === "s" || t === "t" ? .52 : t === "g" || t === "m" ? 1 : t === "p" ? .62 : .8); poe({t, L, lat:q.L * .24, H:L * (t === "s" ? .13 : t === "t" ? .24 : .18), alt:0, cor:t === "a" ? 0xb9b2a2 : t === "g" ? 0x7f8a90 : t === "m" ? 0xb09c7c : t === "p" ? 0xb4b5b1 : 0xdedbd3}, p.x, p.z); }); return O; };
  /* pontes pedonais e de comboio: vêm do mapa vetorial, por cima ou por baixo das estradas */
  const EXT = {}; const extras = (PL, hAt) => { const V = [], K = new Set(); try{ map.querySourceFeatures("omt", {sourceLayer:"transportation", filter:["all", ["==", ["get", "brunnel"], "bridge"], ["in", ["get", "class"], ["literal", ["path", "rail", "transit"]]]]}).forEach(f => { const g = f.geometry; (g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : []).forEach(L => { if(L.length < 2 || Math.abs(L[0][1] - carLL.lat) * 110540 > 900 || Math.abs(L[0][0] - carLL.lng) * 87000 > 900) return; const k = [L[0], L[L.length - 1]].map(p => p[0].toFixed(5) + p[1].toFixed(5)).sort().join(); if(K.has(k)) return; K.add(k); V.push({cl:f.properties.class === "path" ? "p" : "c", X:L.map(p => { const q = mx(p[1], p[0]); return {x:q.x, z:q.z}; })}); }); }); }catch(e){}
    for(let i = 0; i < V.length; i++) for(let j = i + 1; j < V.length; j++){ const a = V[i], b = V[j]; if(!a || !b || a.cl !== b.cl) continue; const E = (p, q) => Math.hypot(p.x - q.x, p.z - q.z) < 1.2, A = a.X, C = b.X, n = A.length - 1, m = C.length - 1; let N = null; if(E(A[n], C[0])) N = A.concat(C.slice(1)); else if(E(A[n], C[m])) N = A.concat(C.slice().reverse().slice(1)); else if(E(A[0], C[m])) N = C.concat(A.slice(1)); else if(E(A[0], C[0])) N = C.slice().reverse().concat(A.slice(1)); if(N){ a.X = N; V.splice(j, 1); j = i; } }
    const O = []; V.slice(0, 60).forEach(v => { const c = [0]; for(let i = 1; i < v.X.length; i++) c.push(c[i - 1] + Math.hypot(v.X[i].x - v.X[i - 1].x, v.X[i].z - v.X[i - 1].z)); const L = c[c.length - 1]; if(L < 7 || L > 1500) return; const n = Math.max(2, Math.ceil(L / 7)), P = []; let j = 1; for(let i = 0; i <= n; i++){ const s = L * i / n; while(j < c.length - 1 && c[j] < s) j++; const t = (s - c[j - 1]) / (c[j] - c[j - 1] || 1), a = v.X[j - 1], b = v.X[j], l = Math.hypot(b.x - a.x, b.z - a.z) || 1, x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t; P.push({x, z, c:s, g:hAt(x, z), ux:(b.x - a.x) / l, uz:(b.z - a.z) / l}); }
      let need = -1e9, nc = 0, dentro = 0; PL.R.forEach(o => { if(o.longo) return; for(let i = 1; i < P.length; i++) for(let k = 1; k < o.X.length; k++){ const a = P[i - 1], b = P[i], e = o.X[k - 1], f = o.X[k]; if(Math.max(a.x, b.x) < Math.min(e.x, f.x) || Math.min(a.x, b.x) > Math.max(e.x, f.x) || Math.max(a.z, b.z) < Math.min(e.z, f.z) || Math.min(a.z, b.z) > Math.max(e.z, f.z)) continue; const q = cruza(a, b, e, f); if(!q) continue; const x = a.x + (b.x - a.x) * q.t, z = a.z + (b.z - a.z) * q.t, l = Math.hypot(f.x - e.x, f.z - e.z) || 1, y = deckAt(x, z, (f.x - e.x) / l, (f.z - e.z) / l); need = Math.max(need, (y != null ? y : hAt(x, z)) + 5.7); nc++; } });
      /* passeio desenhado à parte ao longo de uma ponte de carros: já faz parte do tabuleiro; linha de comboio por baixo dele (25 de Abril) também não se repete */
      { P.forEach(p => { if(v.cl === "p" && deckAt(p.x, p.z, p.ux, p.uz) != null || PL.B.some(q => q.P.some((b, i) => i && Math.abs(b.ux * p.ux + b.uz * p.uz) > .9 && segD(p.x, p.z, q.P[i - 1], b) < DWf(q.r) / 2 + (v.cl === "p" ? 4 : 1)))) dentro++; }); if(dentro > P.length * .5) return; }
      const f = casca([[0, Math.max(P[0].g + .3, need > P[0].g + 1.5 && nc ? need : -1e9)], [L, Math.max(P[n].g + .3, need > P[n].g + 1.5 && nc ? need : -1e9)]].concat(P.slice(1, -1).map(p => [p.c, Math.max(p.g + .4, nc ? need : -1e9)]))); P.forEach(p => { p.y = f(p.c); }); O.push({cl:v.cl, P, L, w:v.cl === "p" ? 1.6 : 2.6, nc}); });
    O.forEach(o => { for(let i = 1; i < o.P.length; i++){ const A = o.P[i - 1], C = o.P[i], l = Math.hypot(C.x - A.x, C.z - A.z); if(l < .05) continue; poeSeg({ax:A.x, az:A.z, ya:A.y, yb:C.y, ea:[A.y, A.y], eb:[C.y, C.y], w:o.w, ux:(C.x - A.x) / l, uz:(C.z - A.z) / l, l, k:"b", r:o, m:1.5}, o.w + 1.5); } });
    const esc = O.length ? 1 : 0; if(EXT.v !== esc){ EXT.v = esc; ["rail", "walk"].forEach(id => { try{ if(!EXT[id]) EXT[id] = map.getFilter(id); map.setFilter(id, esc ? ["all", EXT[id], ["!=", ["get", "brunnel"], "bridge"]] : EXT[id]); }catch(e){} }); } return O; };
  /* desenho das estruturas. A[cor] junta os triângulos por cor */
  const desObras = (PL, hAt, cor, q4, posS, rel, relU) => { const box = (A, a, b, l, t) => { const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], n = Math.hypot(dx, dy, dz) || 1, hx = Math.hypot(dx, dz); let sx = hx > .01 * n ? -dz / hx : 1, sz = hx > .01 * n ? dx / hx : 0; const ux = dy * sz / n, uy = (dz * sx - dx * sz) / n, uz = -dy * sx / n, C = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([i, j]) => [sx * i * l / 2 + ux * j * t / 2, uy * j * t / 2, sz * i * l / 2 + uz * j * t / 2]); for(let k = 0; k < 4; k++){ const p = C[k], q = C[(k + 1) % 4]; q4(A, [a[0] + p[0], a[1] + p[1], a[2] + p[2]], [b[0] + p[0], b[1] + p[1], b[2] + p[2]], [b[0] + q[0], b[1] + q[1], b[2] + q[2]], [a[0] + q[0], a[1] + q[1], a[2] + q[2]]); } };
    /* bloco vertical orientado: centro (s, o) no eixo da ponte */
    const pil = (A, V, s, o, y0, y1, ds, dl, k) => { k = k || 1; const C = q => [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([i, j]) => V(s + i * ds / 2 * q, o + j * dl / 2 * q)), a = C(1), b = C(k); for(let i = 0; i < 4; i++){ const j = (i + 1) % 4; q4(A, [a[i][0], y0, a[i][1]], [a[j][0], y0, a[j][1]], [b[j][0], y1, b[j][1]], [b[i][0], y1, b[i][1]]); } q4(A, ...b.map(p => [p[0], y1, p[1]])); };
    (PL.O || []).forEach(o => { const V = (s, l) => [o.x + o.ux * s - o.uz * l, o.z + o.uz * s + o.ux * l], P3 = (s, l, y) => { const p = V(s, l); return [p[0], y, p[1]]; }, H2 = o.L / 2; let y0 = null; const Y = s => { const p = V(s, 0); let h = null; o.Q.forEach(q => { for(let i = 1; i < q.P.length; i++){ const a = q.P[i - 1], b = q.P[i], l = Math.hypot(b.x - a.x, b.z - a.z) || 1, t = ((p[0] - a.x) * (b.x - a.x) + (p[1] - a.z) * (b.z - a.z)) / l / l; if(t < 0 || t > 1) continue; if(Math.hypot(a.x + (b.x - a.x) * t - p[0], a.z + (b.z - a.z) * t - p[1]) > 34) continue; h = Math.max(h == null ? -1e9 : h, a.y + (b.y - a.y) * t); } }); if(h == null){ const d = deckAt(p[0], p[1], o.ux, o.uz); h = d; } if(h == null) h = y0; else y0 = h; return h; };
      y0 = Y(0); if(y0 == null) return; const Gd = s => { const p = V(s, 0); return hAt(p[0], p[1]); }, A = cor(o.cor || 0xb4b5b1), E = o.hw + 1.4;
      if(o.t === "s" || o.t === "t" || o.t === "u"){ const T = o.t === "u" ? [-H2] : [-H2, H2], vm = o.L > 600;
        T.forEach(s => { const d = Y(s), g = Math.min(Gd(s), d - 3) - 3, top = d + o.H, gl = vm ? 5.5 : Math.max(2.2, o.L / 95), gt = vm ? 7 : gl * 1.4; if(o.t === "u"){ box(A, P3(s, 0, d), P3(s - o.H * .22, 0, top), 4.2, 5); [-1, 1].forEach(k => box(A, P3(s, k * E, g), P3(s, 0, d + 1), 3, 4)); return; }
          [-1, 1].forEach(k => { if(vm) pil(A, V, s, k * (E + 1.5), g, top, gt, gl, .8); else { box(A, P3(s, k * (E + 1.2), g), P3(s, k * (E + 1.2), d), gl, gt); box(A, P3(s, k * (E + 1.2), d), P3(s, k * (E + 1.2) * .55, top), gl * .9, gt * .9); } });
          const tr = vm ? [-6, .34, .66, .985] : [-3.5, .72]; tr.forEach(f => { const y = f < 0 ? d + f : d + o.H * f, e = f < 0 || vm ? E + 1.5 : (E + 1.2) * (1 - .45 * f); box(A, P3(s, -e, y), P3(s, e, y), gt * .7, vm ? 5 : gl); });
          if(vm) for(let i = 0; i < 3; i++){ const a = d + o.H * [0.04, .37, .69][i], b = d + o.H * [.32, .64, .96][i]; box(A, P3(s, -E - 1.5, a), P3(s, E + 1.5, b), 1.6, 1.6); box(A, P3(s, E + 1.5, a), P3(s, -E - 1.5, b), 1.6, 1.6); } });
        if(o.t === "s"){ const cab = vm ? 1.1 : .5, C2 = cor(vm ? 0xb4472f : 0xd8d8d4); [-1, 1].forEach(k => { const l = k * (E + 1.5), yc = s => { const a = Math.abs(s); return a <= H2 ? Y(s) + 3 + (o.H - 3) * (s / H2) ** 2 : Y(s) + 1.2 + (o.H - 1.2) * Math.max(0, 1 - (a - H2) / o.lat) ** 1.25; }; const st = Math.max(10, o.L / 64), e = H2 + o.lat; let an = null; for(let s = -e; s <= e + .1; s += st){ const p = P3(s, l, yc(s)); if(an) box(C2, an, p, cab, cab); an = p; if(Math.abs(Math.abs(s) - H2) > 4) box(C2, p, P3(s, l, Y(s) - .5), .2, .2); } });
          /* viga em treliça por baixo do tabuleiro (na 25 de Abril leva o comboio) */
          if(vm){ const e = H2 + o.lat, st = 14; [-1, 1].forEach(k => { let an = null, i = 0; for(let s = -e; s <= e; s += st, i++){ const a = P3(s, k * E, Y(s) - 1.4), b = P3(s, k * E, Y(s) - 11); if(an){ box(A, an[0], a, .8, .8); box(A, an[1], b, .9, .9); box(A, i % 2 ? an[0] : an[1], i % 2 ? b : a, .6, .6); } box(A, a, b, .5, .5); an = [a, b]; } }); let an = null; for(let s = -e; s <= e; s += 28){ const a = P3(s, -E, Y(s) - 10.6), b = P3(s, E, Y(s) - 10.6); if(an) q4(posS, an[0], a, b, an[1]); an = [a, b]; } } }
        else { const C2 = cor(0xf0efec), n = Math.max(7, Math.min(16, Math.round(o.L / 24))); T.forEach(s0 => { const d = Y(s0), dir = Math.sign(s0) || 1; [-1, 1].forEach(lado => { const vao = o.t === "u" ? (lado > 0 ? o.L * .92 : o.lat) : lado === -dir ? H2 - 5 : o.lat - 4; for(let i = 1; i <= n; i++){ const s = s0 + lado * vao * i / n, f = .62 + .35 * i / n, h = d + o.H * f; (o.t === "u" ? [0] : [-1, 1]).forEach(k => box(C2, P3(s0 - (o.t === "u" ? o.H * .22 * f : 0), k * (E + 1.2) * (1 - .45 * f), h), P3(s, k * E, Y(s) + .3), .24, .24)); } }); }); } }
      else if(o.t === "a"){ const g = Math.min(Gd(-H2), Gd(H2), Gd(0)), fl = Math.max(4, Math.min(o.H, y0 - 3 - g)), n = 28, esp = Math.max(1.2, o.L / 62), y = s => Y(s) - 2 - fl * (s / H2) ** 2; [-1, 1].forEach(k => { let an = null; for(let i = 0; i <= n; i++){ const s = -H2 + o.L * i / n, p = P3(s, k * o.hw * .55, y(s) - esp / 2); if(an) box(A, an, p, o.hw * .5, esp * (1 + .5 * Math.abs(s / H2))); an = p; if(i % 2 === 0 && Y(s) - y(s) > 4) pil(A, V, s, k * o.hw * .55, y(s), Y(s) - 1.05, Math.max(.7, o.L / 230), o.hw * .42); } }); }
      else if(o.t === "c"){ const n = 24, esp = Math.max(.8, o.L / 90), y = s => Y(s) + 1 + o.H * (1 - (s / H2) ** 2); [-1, 1].forEach(k => { let an = null; for(let i = 0; i <= n; i++){ const s = -H2 + o.L * i / n, p = P3(s, k * E, y(s)); if(an) box(A, an, p, esp, esp * 1.4); an = p; if(i % 2 === 0 && i && i < n) box(A, p, P3(s, k * E, Y(s)), .28, .28); } }); for(let i = 5; i < n - 4; i += 2){ const s = -H2 + o.L * i / n; if(o.H * (1 - (s / H2) ** 2) > 7) box(A, P3(s, -E, y(s)), P3(s, E, y(s)), .7, .7); } }
      else if(o.t === "g"){ const h = Math.max(5.5, Math.min(9, o.L / 9)), n = Math.max(4, Math.round(o.L / h)); [-1, 1].forEach(k => { for(let i = 0; i < n; i++){ const a = -H2 + o.L * i / n, b = -H2 + o.L * (i + 1) / n, fa = i ? h : 0, fb = i < n - 1 ? h : 0; box(A, P3(a, k * E, Y(a) + fa), P3(b, k * E, Y(b) + fb), .55, .6); box(A, P3(b, k * E, Y(b)), P3(b, k * E, Y(b) + fb), .35, .35); if(i && i < n - 1) box(A, P3(i % 2 ? a : b, k * E, Y(a)), P3(i % 2 ? b : a, k * E, Y(a) + h), .3, .3); } }); for(let i = 1; i < n; i++){ const s = -H2 + o.L * i / n; box(A, P3(s, -E, Y(s) + h), P3(s, E, Y(s) + h), .35, .4); } }
      else if(o.t === "m"){ /* arcos de volta inteira em pedra, com talhamares e guarda de pedra */
        let g = 1e9; for(let i = 0; i <= 10; i++) g = Math.min(g, Gd(-H2 + o.L * i / 10)); const h = Math.max(2.5, y0 - g), na = Math.max(1, Math.round(o.L / Math.max(6, Math.min(22, h * 1.9)))), v = o.L / na, tp = Math.min(2.4, v * .17), rr = (v - tp) / 2, C2 = cor(0x8f7d61), n = 14;
        for(let a = 0; a < na; a++){ const c = -H2 + v * (a + .5), top = Y(c) - .7, fl = Math.min(rr, Math.max(1.2, top - g - .4)); let an = null; for(let i = 0; i <= n; i++){ const an0 = Math.PI * i / n, s = c - Math.cos(an0) * rr, y = top - fl + Math.sin(an0) * fl, b = {s, y}; if(an){ [-1, 1].forEach(k => q4(A, P3(an.s, k * E, an.y), P3(b.s, k * E, b.y), P3(b.s, k * E, Y(b.s) - .02), P3(an.s, k * E, Y(an.s) - .02))); q4(C2, P3(an.s, -E, an.y), P3(b.s, -E, b.y), P3(b.s, E, b.y), P3(an.s, E, an.y)); [-1, 1].forEach(k => box(C2, P3(an.s, k * (E + .06), an.y + .25), P3(b.s, k * (E + .06), b.y + .25), .22, .5)); } an = b; } }
        for(let a = 0; a <= na; a++){ const s = -H2 + v * a, gp = Math.min(Gd(s), Y(s) - 1) - 1; pil(A, V, s, 0, gp, Y(s) - .05, tp, 2 * E); if(a && a < na && Y(s) - gp > 3) [-1, 1].forEach(k => pil(C2, V, s, k * (E + .7), gp, gp + (Y(s) - gp) * .62, tp * .8, 1.5, .7)); }
        for(let i = 0; i < 12; i++){ const a = -H2 + o.L * i / 12, b = -H2 + o.L * (i + 1) / 12; [-1, 1].forEach(k => box(A, P3(a, k * (E - .2), Y(a) + .45), P3(b, k * (E - .2), Y(b) + .45), .4, .95)); } }
      else if(o.t === "p"){ const w = o.hw * .6; [-1, 1].forEach(l => { const s1 = l * o.L * .26, s0 = l * o.L * .5, g = Gd(s0) - .8; [-1, 1].forEach(k => box(posS, P3(s0, k * w * .7, g), P3(s1, k * w * .7, Y(s1) - 1.5), w * .55, 1)); }); const n = 12; [-1, 1].forEach(k => { for(let i = 0; i < n; i++){ const f = i => -o.L * .5 + o.L * i / n, h = s => 1.3 + 1.1 * Math.max(0, 1 - Math.abs(Math.abs(s) - o.L * .26) / (o.L * .2)), a = f(i), b = f(i + 1); q4(posS, P3(a, k * w, Y(a) - .9), P3(b, k * w, Y(b) - .9), P3(b, k * w, Y(b) - .9 - h(b)), P3(a, k * w, Y(a) - .9 - h(a))); if(k > 0) q4(posS, P3(a, w, Y(a) - .9 - h(a)), P3(b, w, Y(b) - .9 - h(b)), P3(b, -w, Y(b) - .9 - h(b)), P3(a, -w, Y(a) - .9 - h(a))); } }); }
      else { const S = [-H2, H2], e = H2 + o.lat * .8, n = 40, w = o.hw * .62, pr = s => { const d = Math.min(...S.map(q => Math.abs(s - q))); return 2.4 + (o.H - 2.4) * Math.max(0, 1 - d / H2) ** 1.8; }; let an = null; for(let i = 0; i <= n; i++){ const s = -e + 2 * e * i / n, h = Y(s), b = [P3(s, -w, h - .9), P3(s, w, h - .9), P3(s, w, h - .9 - pr(s)), P3(s, -w, h - .9 - pr(s))]; if(an) for(let k = 1; k < 4; k++) q4(posS, an[k], b[k], b[(k + 1) % 4], an[(k + 1) % 4]); an = b; } S.forEach(s => { const g = Gd(s) - 1, h = Y(s) - o.H - .6; if(h - g > 2) pil(posS, V, s, 0, g, h, Math.max(3, o.L / 40), w * 1.7, .92); }); } });
    /* pedonais e de comboio */
    (PL.X || []).forEach(o => { const P = o.P, w = o.w, n = P.map((p, i) => { const u = P[Math.max(0, i - 1)], v = P[Math.min(P.length - 1, i + 1)], l = Math.hypot(v.x - u.x, v.z - u.z) || 1; return [-(v.z - u.z) / l, (v.x - u.x) / l]; }), at = (i, s, y) => [P[i].x + n[i][0] * s, P[i].y + y, P[i].z + n[i][1] * s], A = cor(o.cl === "p" ? 0x4e7a6a : 0x8d9296), ch = cor(o.cl === "p" ? 0x9b9a94 : 0x6f6a62), tr = cor(0x4a4d51);
      for(let i = 1; i < P.length; i++){ const j = i - 1; q4(ch, at(j, w, 0), at(i, w, 0), at(i, -w, 0), at(j, -w, 0)); q4(posS, at(j, w, -.8), at(i, w, -.8), at(i, -w, -.8), at(j, -w, -.8)); [-1, 1].forEach(k => { q4(o.cl === "p" ? A : posS, at(j, k * w, -.8), at(i, k * w, -.8), at(i, k * w, .1), at(j, k * w, .1)); if(o.cl === "p"){ box(A, at(j, k * w, 1.25), at(i, k * w, 1.25), .1, .1); box(A, at(j, k * w, .65), at(i, k * w, .65), .05, .05); box(A, at(i, k * w, 0), at(i, k * w, 1.25), .09, .09); box(A, at(j, k * w, i % 2 ? .1 : 1.2), at(i, k * w, i % 2 ? 1.2 : .1), .06, .06); } else { q4(posS, at(j, k * w, .1), at(i, k * w, .1), at(i, k * w, .6), at(j, k * w, .6)); box(tr, at(j, k * .82, .14), at(i, k * .82, .14), .12, .16); } }); if(o.cl === "c" && i % 7 === 3){ box(tr, at(i, w + .3, 0), at(i, w + .3, 6.4), .26, .26); box(tr, at(i, w + .3, 6), at(i, 0, 5.8), .12, .12); } }
      /* três modelos de passagem pedonal: em viga, em treliça com cobertura e com arco; escolhido sempre igual para a mesma ponte */
      if(o.cl === "p" && o.L > 22){ const md = Math.abs(Math.round(o.L * 7)) % 3, N = P.length - 1, LL = P[N].c, hb = Math.min(7, LL * .16), F = p => md === 1 ? 2.7 : .1 + hb * 4 * (p.c / LL) * (1 - p.c / LL), C3 = cor(md === 1 ? 0x3f6f9a : 0xd9dcdf); if(md) for(let i = 1; i <= N; i++) [-1, 1].forEach(k => { const j = i - 1, u = k * (w + .12), a = at(j, u, F(P[j])), b = at(i, u, F(P[i])); box(C3, a, b, md === 1 ? .16 : .32, md === 1 ? .16 : .42); if(i < N || md === 1) box(C3, at(i, u, 0), b, md === 1 ? .12 : .07, md === 1 ? .12 : .07); if(md === 1){ box(C3, i % 2 ? at(j, u, 0) : a, i % 2 ? b : at(i, u, 0), .09, .09); if(k > 0) box(C3, b, at(i, -u, 2.7), .1, .1); if(k > 0) q4(C3, a, b, at(i, -u, 2.7), at(j, -u, 2.7)); } }); }
      /* apoios, fora das estradas */
      for(let i = 0, last = -99; i < P.length; i++){ if(P[i].c - last < 18 && i !== P.length - 1 || P[i].y - P[i].g < 2.4 || livreP(PL, P[i].x, P[i].z, 1)) continue; last = P[i].c; const a = o.cl === "p" ? .45 : 1.6, V = (s, l) => [P[i].x + P[i].ux * s - P[i].uz * l, P[i].z + P[i].uz * s + P[i].ux * l]; pil(posS, V, 0, 0, P[i].g - .6, P[i].y - .8, o.cl === "p" ? .6 : 1, a * 2); }
      /* escadas (pedonais) ou aterro (comboio) nas pontas que ficam no ar */
      [[0, -1], [P.length - 1, 1]].forEach(([i, d]) => { const p = P[i], h = p.y - p.g; if(h < 1.6 || h > 9) return; const ux = p.ux * d, uz = p.uz * d; if(o.cl === "p"){ const T = (s, l, y) => [p.x + ux * s - uz * l, y, p.z + uz * s + ux * l], N = Math.round(h / .34), g1 = hAt(p.x + ux * h * 1.7, p.z + uz * h * 1.7), H = p.y - g1; for(let k = 0; k < N; k++){ const s0 = h * 1.7 * k / N, s1 = h * 1.7 * (k + 1) / N, y = p.y - H * (k + 1) / N; q4(ch, T(s0, w, y), T(s1, w, y), T(s1, -w, y), T(s0, -w, y)); q4(ch, T(s0, w, y), T(s0, -w, y), T(s0, -w, y + H / N), T(s0, w, y + H / N)); } [-1, 1].forEach(k => { box(A, T(0, k * w, p.y + 1.1), T(h * 1.7, k * w, g1 + 1.1), .1, .1); box(posS, T(0, k * w, p.y - .2), T(h * 1.7, k * w, g1 - .2), .16, .5); for(let s = 0; s <= h * 1.7; s += 2) box(A, T(s, k * w, p.y - H * s / (h * 1.7)), T(s, k * w, p.y - H * s / (h * 1.7) + 1.1), .07, .07); }); }
        else { let an = null; const D = h / .09; for(let s = 0; s <= D + .1; s += D / 9){ const x = p.x + ux * s, z = p.z + uz * s, g = hAt(x, z), y = Math.max(g + .05, p.y - (h + .1) * s / D), e = Math.max(0, y - g) * 1.4 + .3, L = [-1, 1].map(k => { const fx = x - uz * k * (w + e), fz = z + ux * k * (w + e); return [[x - uz * k * w, y, z + ux * k * w], [fx, hAt(fx, fz) - .1, fz]]; }); if(an){ q4(ch, an[0][0], L[0][0], L[1][0], an[1][0]); [0, 1].forEach(k => { const q = [an[k][0], L[k][0], L[k][1], an[k][1]]; q4(rel, ...q); [q[0], q[1], q[2], q[0], q[2], q[3]].forEach(v => relU.push(v[0] / 9, v[2] / 9)); }); } an = L; } } }); }); };
  /* há uma estrada (ao nível do chão) a menos de «m» metros deste ponto? */
  const livreP = (PL, x, z, m) => PL.R.some(o => { if(o.br || o.longo || x < o.x0 - 12 || x > o.x1 + 12 || z < o.z0 - 12 || z > o.z1 + 12) return false; const lim = DWf(o.r) / 2 + m; for(let t = 1; t < o.X.length; t++) if(segD(x, z, o.X[t - 1], o.X[t]) < lim) return true; return false; });
  const buildBridges = (G, hAt, PL) => { const D = window.__fsdData, night = th === "night", kx = MGR * Math.cos(PO.lat * Math.PI / 180), {B, corre, tampa, R} = PL || {B:[], corre:[], tampa:[], R:[]}, set = new Set(B.map(q => q.r));
    const pos = [], posU = [], posS = [], posT = [], posM = [], posR = [], rel = [], relU = [], mas = [], boc = [], bocU = [], q4 = (A, a, b, c, d) => A.push(...a, ...b, ...c, ...a, ...c, ...d); let up = 0, fd = 0;
    const NRM = P => P.map((p, i) => { const u = P[Math.max(0, i - 1)], v = P[Math.min(P.length - 1, i + 1)], dx = v.x - u.x, dz = v.z - u.z, l = Math.hypot(dx, dz) || 1; return [-dz / l, dx / l]; });
    /* chão da estrada + riscas. ye = altura de cada berma */
    const estrada = (r, P, n, w, at, livre) => { const rk = RANK(r), lanes = r.lanes || 0, off = []; if(lanes > 1) for(let j = 1; j < lanes; j++) off.push(j * 2 * w / lanes - w); else if(!r.oneway && (rk || set.has(r))) off.push(0);
      for(let i = 1; i < P.length; i++){ q4(pos, at(i - 1, w, 0), at(i, w, 0), at(i, 0, 0), at(i - 1, 0, 0)); q4(pos, at(i - 1, 0, 0), at(i, 0, 0), at(i, -w, 0), at(i - 1, -w, 0)); const a = P[i - 1].c / (2 * w), b = P[i].c / (2 * w); posU.push(a, 1, b, 1, b, .5, a, 1, b, .5, a, .5, a, .5, b, .5, b, 0, a, .5, b, 0, a, 0);
        if(rk > 1 || set.has(r)) for(const sd of [w, -w]){ if(livre && !livre(i, sd)) continue; const e = sd - Math.sign(sd) * .45; q4(posM, at(i - 1, e - .08, .03), at(i, e - .08, .03), at(i, e + .08, .03), at(i - 1, e + .08, .03)); }
        if(i % 2 && (!livre || livre(i, 0))) off.forEach(o => q4(posM, at(i - 1, o - .09, .03), at(i, o - .09, .03), at(i, o + .09, .03), at(i - 1, o + .09, .03))); } };
    const dentro = (x, z, r) => !!piso(x, z, (g, d) => g.r !== r && g.k !== "x" && d < -.7);   /* este ponto da berma cai em cima de outra estrada também desnivelada */
    /* v863: esquinas em arco nos cruzamentos que ficam numa rampa ou numa trincheira */
    const CTO = []; ((cruzam.C && PL) ? cruzam.C : []).forEach(c => { const X = c.pol.map(q => { const p = mx(q[1], q[0]); return [p.x, p.z]; }), A = X.slice(1, -1), cc = X[0], g = piso(cc[0], cc[1], q => q.k === "r" || q.k === "t"); if(!g || Math.abs(g.y - hAt(cc[0], cc[1])) < .25) return; const Y = A.map(p => { const q = piso(p[0], p[1], z => (z.k === "r" || z.k === "t") && (z.r === c.r1 || z.r === c.r2)); return (q ? q.y : g.y) + .055; }), y0 = g.y + .055, baixo = g.g.k === "t";
      CTO.push({A, C1:c.c1 && (p => [p.x, p.z])(mx(c.c1[1], c.c1[0])), baixo}); for(let i = 1; i < A.length; i++){ const a = A[i - 1], b = A[i]; pos.push(cc[0], y0, cc[1], a[0], Y[i - 1], a[1], b[0], Y[i], b[1]); posU.push(cc[0] / 9, cc[1] / 9, a[0] / 9, a[1] / 9, b[0] / 9, b[1] / 9); const ha = hAt(a[0], a[1]), hb = hAt(b[0], b[1]);
        if(baixo){ mas.push(cc[0], hAt(cc[0], cc[1]) + .12, cc[1], a[0], ha + .12, a[1], b[0], hb + .12, b[1]); q4(posT, [a[0], Y[i - 1], a[1]], [b[0], Y[i], b[1]], [b[0], hb + .6, b[1]], [a[0], ha + .6, a[1]]); } else { const pe = (p, y, h) => { const l = Math.hypot(p[0] - cc[0], p[1] - cc[1]) || 1, k = (.5 + Math.max(0, y - h) * 1.4) / l, x = p[0] + (p[0] - cc[0]) * k, z = p[1] + (p[1] - cc[1]) * k; return [x, hAt(x, z) - .15, z]; }, P1 = [a[0], Y[i - 1] - .03, a[1]], P2 = [b[0], Y[i] - .03, b[1]], P3 = pe(b, Y[i], hb), P4 = pe(a, Y[i - 1], ha); q4(rel, P1, P2, P3, P4); [P1, P2, P3, P1, P3, P4].forEach(q => relU.push(q[0] / 9, q[2] / 9)); } } });
    const naEsq = (x, z) => CTO.some(c => c.C1 && [c.A[0], c.A[c.A.length - 1]].some(e => segD(x, z, {x:c.C1[0], z:c.C1[1]}, {x:e[0], z:e[1]}) < 1));
    /* rampas em aterro e trincheiras */
    corre.forEach(({r, P, w, curto}) => { const n = NRM(P), ge = P.map((p, i) => [w, -w].map(o => hAt(p.x + n[i][0] * o, p.z + n[i][1] * o))), ye = P.map((p, i) => ge[i].map(h => p.y + (curto ? 0 : (h - p.g) * (1 - Math.min(1, Math.abs(p.lv) / 1.5)))));
      const yo = (i, o) => P[i].y + ((o >= 0 ? ye[i][0] : ye[i][1]) - P[i].y) * Math.min(1, Math.abs(o) / w), at = (i, o, y) => [P[i].x + n[i][0] * o, yo(i, o) + y + .05, P[i].z + n[i][1] * o], abs = (i, o, y) => [P[i].x + n[i][0] * o, y, P[i].z + n[i][1] * o], mid = i => [(P[i - 1].x + P[i].x) / 2, (P[i - 1].z + P[i].z) / 2];
      const livre = (i, sd) => { const [mx0, mz0] = mid(i); return !dentro(mx0 + n[i][0] * sd, mz0 + n[i][1] * sd, r) && !(CTO.length && sd && naEsq(mx0 + n[i][0] * sd, mz0 + n[i][1] * sd)); }; estrada(r, P, n, w, at, livre);
      for(let i = 1; i < P.length; i++){ const lv = (P[i - 1].lv + P[i].lv) / 2; if(lv < 0 || curto){ const m = w + .4; fd = Math.min(fd, lv); q4(mas, abs(i - 1, m, ge[i - 1][0] + .12), abs(i, m, ge[i][0] + .12), abs(i, -m, ge[i][1] + .12), abs(i - 1, -m, ge[i - 1][1] + .12));
          [w, -w].forEach((sd, k) => { if(!livre(i, sd)) return; const s = Math.sign(sd), e = sd + s * .4, f = sd + s * .75, j = i - 1, pa = Math.min(.9, -P[j].lv * .6 + (curto ? .5 : 0)), pb = Math.min(.9, -P[i].lv * .6 + (curto ? .5 : 0)), ta = Math.max(ge[j][k], ye[j][k]) + Math.max(.05, pa), tb = Math.max(ge[i][k], ye[i][k]) + Math.max(.05, pb);
            q4(posT, at(j, sd, 0), at(i, sd, 0), abs(i, e, tb), abs(j, e, ta)); q4(posT, abs(j, e, ta), abs(i, e, tb), abs(i, f, tb), abs(j, f, ta)); q4(posT, abs(j, f, ge[j][k] - .3), abs(i, f, ge[i][k] - .3), abs(i, f, tb), abs(j, f, ta)); }); }
        else [w, -w].forEach((sd, k) => { if(!livre(i, sd)) return; const s = Math.sign(sd), j = i - 1, pe = q => { const H = Math.max(0, ye[q][k] - ge[q][k]), o = sd + s * (.6 + H * 1.4); return {o, y:hAt(P[q].x + n[q][0] * o, P[q].z + n[q][1] * o) - .1, H}; }, a = pe(j), b = pe(i), muro = [a, b].some((c, z) => { const q = z ? i : j, x = P[q].x + n[q][0] * c.o, zz = P[q].z + n[q][1] * c.o; return c.H > .8 && R.some(o => { if(o.r === r || o.br || o.longo || x < o.x0 - 9 || x > o.x1 + 9 || zz < o.z0 - 9 || zz > o.z1 + 9) return false; const lim = DWf(o.r) / 2 + .8; for(let t = 1; t < o.X.length; t++) if(segD(x, zz, o.X[t - 1], o.X[t]) < lim) return true; return false; }); });
            if(muro){ q4(posS, at(j, sd + s * .05, 0), at(i, sd + s * .05, 0), abs(i, sd + s * .05, ge[i][k] - .4), abs(j, sd + s * .05, ge[j][k] - .4)); }
            else { const A = abs(j, sd + s * .6, ye[j][k] - .02), C = abs(i, sd + s * .6, ye[i][k] - .02), E = abs(i, b.o, b.y), F = abs(j, a.o, a.y); q4(rel, at(j, sd, -.03), at(i, sd, -.03), C, A); q4(rel, A, C, E, F); [at(j, sd, 0), at(i, sd, 0), C, at(j, sd, 0), C, A, A, C, E, A, E, F].forEach(q => relU.push(q[0] / 9, q[2] / 9)); }
            if(lv > 1.1){ const e = sd - s * .12; q4(posR, at(j, e, .42), at(i, e, .42), at(i, e, .78), at(j, e, .78)); } }); }
      [0, P.length - 1].forEach(i => { if(P[i].lv > .5) q4(posS, at(i, w, -.02), at(i, -w, -.02), abs(i, -w, ge[i][1] - .5), abs(i, w, ge[i][0] - .5)); }); });
    /* pontes */
    B.forEach(q => { const r = q.r, w = DWf(r) / 2, P = q.P, n = NRM(P), at = (i, o, y) => [P[i].x + n[i][0] * o, P[i].y + ((o >= 0 ? P[i].ye[0] : P[i].ye[1]) - P[i].y) * Math.min(1.1, Math.abs(o) / w) + y, P[i].z + n[i][1] * o]; estrada(r, P, n, w, at);
      for(let i = 1; i < P.length; i++){ const [mx0, mz0] = [(P[i - 1].x + P[i].x) / 2, (P[i - 1].z + P[i].z) / 2]; up = Math.max(up, P[i].y - P[i].g);
        for(const sd of [w, -w]){ const s = Math.sign(sd), e = sd + s * .32, viz = piso(mx0 + n[i][0] * sd, mz0 + n[i][1] * sd, (g, d) => g.r !== r && g.k === "b" && d < -.3 && Math.abs(g.ya - P[i].y) < 2.5); q4(posS, at(i - 1, e, -1.1), at(i, e, -1.1), at(i, e, viz ? -.05 : .85), at(i - 1, e, viz ? -.05 : .85)); if(viz) continue; q4(posS, at(i - 1, sd, -.02), at(i, sd, -.02), at(i, sd, .85), at(i - 1, sd, .85)); q4(posS, at(i - 1, sd, .85), at(i, sd, .85), at(i, e, .85), at(i - 1, e, .85)); }
        q4(posS, at(i - 1, w + .32, -1.1), at(i, w + .32, -1.1), at(i, -w - .32, -1.1), at(i - 1, -w - .32, -1.1)); }
      [0, P.length - 1].forEach(i => q4(posS, at(i, w, -.05), at(i, -w, -.05), [P[i].x - n[i][0] * w, P[i].g - 1.2, P[i].z - n[i][1] * w], [P[i].x + n[i][0] * w, P[i].g - 1.2, P[i].z + n[i][1] * w]));
      /* pilares: lâminas atravessadas, nunca em cima da estrada de baixo */
      const alto = Math.max(...P.map(p => p.y - p.g)), vao = Math.max(24, Math.min(62, alto * 1.7)), vig = alto > 7 ? Math.min(3.2, vao / 20) : 0, emObra = p => (PL.O || []).some(o => { if(!o.Q.includes(q) && Math.hypot(p.x - o.x, p.z - o.z) > o.L) return false; const s = Math.abs((p.x - o.x) * o.ux + (p.z - o.z) * o.uz), l = Math.abs(-(p.x - o.x) * o.uz + (p.z - o.z) * o.ux); return l < 40 && s < o.L / 2 + (/[stu]/.test(o.t) ? o.lat : o.t === "v" ? o.lat * .5 : o.t === "p" ? o.L * .3 : 4) - 3; });
      if(vig) for(let i = 1; i < P.length; i++){ if(emObra(P[i])) continue; const e = w * .52; q4(posS, at(i - 1, e, -1.1), at(i, e, -1.1), at(i, e * .8, -1.1 - vig), at(i - 1, e * .8, -1.1 - vig)); q4(posS, at(i - 1, -e, -1.1), at(i, -e, -1.1), at(i, -e * .8, -1.1 - vig), at(i - 1, -e * .8, -1.1 - vig)); q4(posS, at(i - 1, e * .8, -1.1 - vig), at(i, e * .8, -1.1 - vig), at(i, -e * .8, -1.1 - vig), at(i - 1, -e * .8, -1.1 - vig)); }
      /* v867: procura o sítio livre de metro a metro: numa passagem superior o pilar calha no separador da via rápida */
      const N = Math.max(1, Math.floor(q.L / vao)), dv = q.L / (N + 1); let ult = 0; for(let k = 1; k <= N || N === 1 && k === 1; k++){ const c0 = dv * k; for(let e = 0; e <= Math.min(9, dv * .4); e += .5){ let feito = false; for(const s of e ? [e, -e] : [0]){ const c = c0 + s; if(c < 6 || c > q.L - 6 || c - ult < 8 && ult) continue; let i = 1; while(i < P.length - 1 && P[i].c < c) i++; const A = P[i - 1], C = P[i], t = (c - A.c) / (C.c - A.c || 1), x = A.x + (C.x - A.x) * t, z = A.z + (C.z - A.z) * t, y = A.y + (C.y - A.y) * t, g = hAt(x, z), [nx, nz] = n[i], a = Math.min(4.2, w * .6), b = alto > 25 ? 1.3 : .55; if(y - g < 3.6 || emObra({x, z})){ feito = true; break; } const K = [[a, b], [a, -b], [-a, -b], [-a, b]].map(([o, d]) => [x + nx * o + nz * d, z + nz * o - nx * d]); if([[x, z], ...K].some(p => livreP(PL, p[0], p[1], .25))) continue;
            const top = y - 1.05 - vig, g0 = g - .8; for(let j = 0; j < 4; j++){ const B1 = K[j], E1 = K[(j + 1) % 4]; q4(posS, [B1[0], g0, B1[1]], [E1[0], g0, E1[1]], [E1[0], top, E1[1]], [B1[0], top, B1[1]]); } ult = c; feito = true; break; } if(feito) break; } } });
    { const S = PL && PL.sep || []; for(let i = 1; i < S.length; i++){ const A = S[i - 1], C = S[i]; if(A.q !== C.q || A.o !== C.o || C.j !== A.j + 1) continue; const E = t => { const p = t.q.P[t.j], ux = (t.x - p.x) / t.d, uz = (t.z - p.z) / t.d; return [[p.x + ux * (t.w + .2), p.y - .02, p.z + uz * (t.w + .2)], [t.x - ux * (t.wo + .2), p.y - .02, t.z - uz * (t.wo + .2)]]; }, a = E(A), c = E(C); q4(posS, a[0], c[0], c[1], a[1]); } }
    const CORES = new Map(), corDe = c => { let A = CORES.get(c); if(!A) CORES.set(c, A = []); return A; }; if(PL) try{ desObras(PL, hAt, corDe, q4, posS, rel, relU); }catch(e){ log("vista 3D: estruturas das pontes falharam", {e:String(e && e.stack || e).slice(0, 200)}); }
    /* a rua que passa por cima de uma passagem inferior */
    tampa.forEach(({r, P, w}) => { const n = NRM(P), at = (i, o, y) => [P[i].x + n[i][0] * o, P[i].y + y, P[i].z + n[i][1] * o]; estrada(r, P, n, w, at); for(let i = 1; i < P.length; i++) for(const sd of [w, -w]){ q4(posS, at(i - 1, sd, -.9), at(i, sd, -.9), at(i, sd, .8), at(i - 1, sd, .8)); } });
    /* bocas dos túneis: testa em betão, muros de ala, aterro por cima até encostar ao monte */
    (TUN.bocas || []).forEach(m => { const g0 = hAt(m.x, m.z), y0 = g0 - (m.v || 0), hw = m.hw, px = m.uz, pz = -m.ux, V = (o, d, y) => [m.x + px * o + m.ux * d, y, m.z + pz * o + m.uz * d], ab = y0 + 5.3, top = Math.max(y0 + 6.7, g0 + .9), f = hw + 1,
        /* outro tubo ao lado: entre os dois vai um muro direito, sem ala nem talude por cima da boca do vizinho */
        viz = s => { let q = null; TUN.bocas.forEach(o => { if(o === m || Math.abs(o.ux * m.ux + o.uz * m.uz) < .8) return; const dx = o.x - m.x, dz = o.z - m.z, lat = (dx * px + dz * pz) * s, fr = dx * m.ux + dz * m.uz; if(lat > 1 && lat < 45 && Math.abs(fr) < 30){ const g = (lat - o.hw - hw) / 2; if(q == null || g < q) q = g; } }); return q; }, vz = {1:viz(1), "-1":viz(-1)};
      q4(boc, V(-hw, -.5, ab), V(hw, -.5, ab), V(hw, -.5, y0 - .1), V(-hw, -.5, y0 - .1)); bocU.push(0, 1, 1, 1, 1, 0, 0, 1, 1, 0, 0, 0);
      q4(posS, V(-f, 0, top), V(f, 0, top), V(f, 0, ab), V(-f, 0, ab)); q4(posS, V(-f, 0, top), V(f, 0, top), V(f, -1.4, top), V(-f, -1.4, top)); q4(posS, V(-hw, 0, ab), V(hw, 0, ab), V(hw, -.5, ab), V(-hw, -.5, ab));
      for(const s of [1, -1]){ q4(posS, V(s * hw, 0, y0 - .2), V(s * f, 0, y0 - .2), V(s * f, 0, ab), V(s * hw, 0, ab)); q4(posS, V(s * hw, 0, y0 - .2), V(s * hw, -.5, y0 - .2), V(s * hw, -.5, ab), V(s * hw, 0, ab));
        const e = V(s * f, 0, 0), ge = hAt(e[0], e[2]), al = Math.max(0, top - ge) * 1.25, vg = vz[s]; if(vg != null && vg < al * 2 + 2){ const o = Math.max(f, hw + vg + .3); q4(posS, V(s * f, 0, ge - .6), V(s * o, 0, ge - .6), V(s * o, 0, top), V(s * f, 0, top)); } else if(al > .4){ const q = V(s * (f + al), 0, 0), gq = hAt(q[0], q[2]); q4(posS, V(s * f, 0, ge - .6), V(s * (f + al), 0, gq - .6), V(s * (f + al), 0, gq + .1), V(s * f, 0, top)); } }
      if(top - g0 > 1.4){ const q = R.find(x => x.r === m.r); let ant = null; const lim = q ? Math.min(q.L, 70) : 40; for(let d = 0; d <= lim; d += 5){ let x = m.x - m.ux * d, z = m.z - m.uz * d; if(q){ let c = m.fim ? q.L - d : d, i = 1; while(i < q.c.length - 1 && q.c[i] < c) i++; const t = (c - q.c[i - 1]) / (q.c[i] - q.c[i - 1] || 1); x = q.X[i - 1].x + (q.X[i].x - q.X[i - 1].x) * t; z = q.X[i - 1].z + (q.X[i].z - q.X[i - 1].z) * t; }
          const y = top - Math.max(0, d - 25) * .3, s = [-1, 1].map(k => { const vg = vz[k], jt = vg != null && vg < 12, ff = jt ? Math.max(f, hw + vg + .3) : f, ex = x + px * k * ff, ez = z + pz * k * ff, h = hAt(ex, ez), al = jt ? .05 : Math.max(0, y - h) * 1.4, fx = x + px * k * (ff + al), fz = z + pz * k * (ff + al); return {a:[ex, y, ez], b:[fx, hAt(fx, fz) - .15, fz], h}; }), cur = {s, alto:y - Math.min(s[0].h, s[1].h, hAt(x, z))};
          if(ant){ const L = [ant.s[0].b, ant.s[0].a, ant.s[1].a, ant.s[1].b], M = [s[0].b, s[0].a, s[1].a, s[1].b]; for(let k = 1; k < 4; k++){ q4(rel, L[k - 1], L[k], M[k], M[k - 1]); [L[k - 1], L[k], M[k], L[k - 1], M[k], M[k - 1]].forEach(q => relU.push(q[0] / 9, q[2] / 9)); } } if(cur.alto < .1) break; ant = cur; } } });
    const simpl = !!cfg.fsdSimples, nk = night ? 1 : 0, mk = (arr, mat, U) => { if(!arr.length) return null; const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(arr, 3)); if(U) g.setAttribute("uv", new T.Float32BufferAttribute(U, 2)); g.computeVertexNormals(); const m = new T.Mesh(g, mat); m.userData.elev = 1; G.add(m); return m; };
    /* v862: abre o chão por cima das trincheiras: o mapa já está pintado, por isso apaga-se só a profundidade nesse recorte e o que está em baixo aparece */
    if(mas.length){ const m = mk(mas, new T.ShaderMaterial({colorWrite:false, depthFunc:T.AlwaysDepth, side:T.DoubleSide, uniforms:{c:furaU.a}, vertexShader:"varying vec2 p; void main(){ p = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); gl_Position.z = gl_Position.w * .99995; }", fragmentShader:"varying vec2 p; uniform vec2 c; void main(){ if(distance(p, c) > 420.) discard; gl_FragColor = vec4(0.); }"})); m.renderOrder = -20; }
    mk(pos, fura(simpl ? new T.MeshBasicMaterial({color:new T.Color(SIMP.road[nk]).convertSRGBToLinear(), side:T.DoubleSide}) : new T.MeshBasicMaterial({map:asphTex(th), side:T.DoubleSide})), posU);   /* cor do asfalto do mapa, que também não leva luz */
    { const m = mk(pos, fura(new T.ShadowMaterial({opacity:.3, depthWrite:false, side:T.DoubleSide, polygonOffset:true, polygonOffsetFactor:-3, polygonOffsetUnits:-3}))); if(m){ m.receiveShadow = true; m.renderOrder = -1; } }   /* v841: o tabuleiro também recebe as sombras */
    mk(posS, fura(new T.MeshLambertMaterial({color:night ? 0x3b3f45 : 0xb4b5b1, side:T.DoubleSide})));
    CORES.forEach((A, c) => { const k = new T.Color(c); if(night) k.multiplyScalar(.42); const m = mk(A, fura(new T.MeshLambertMaterial({color:k, side:T.DoubleSide}))); if(m) m.frustumCulled = false; });
    mk(posT, new T.MeshLambertMaterial({color:night ? 0x3b3f45 : 0xb4b5b1, side:T.DoubleSide}));
    mk(posR, fura(new T.MeshLambertMaterial({color:night ? 0x6a7078 : 0xc9ced3, side:T.DoubleSide})));
    mk(rel, fura(simpl ? new T.MeshBasicMaterial({color:new T.Color(SIMP.green[nk]).convertSRGBToLinear(), side:T.DoubleSide}) : new T.MeshBasicMaterial({map:rTex("relva", night), color:night ? 0x9a9a8c : 0xe2d3b4, side:T.DoubleSide})), relU);
    mk(boc, fura(new T.MeshBasicMaterial({map:texBoca(nk), side:T.DoubleSide})), bocU);
    mk(posM, fura(new T.MeshBasicMaterial({color:night ? 0xaab2bc : 0xffffff, side:T.DoubleSide, polygonOffset:true, polygonOffsetFactor:-2, polygonOffsetUnits:-2})));
    hideFlat(B.map(q => q.r)); buildBridges.up = up; buildBridges.fd = fd; setRoute(true); };
  /* antes de pousar os objetos: planeia e guarda os pedaços (para o carro, o percurso e os objetos) */
  const prepara = async (hAt, morto) => { let gasto = 0, t0 = performance.now(), pior = 0; const fim = () => { const d = performance.now() - t0; gasto += d; pior = Math.max(pior, d); }, resp = async () => { fim(); await new Promise(r => setTimeout(r, 12)); t0 = performance.now(); return morto(); };   /* v864: aos bocados, para não parar a imagem */
    const PL = await planear(hAt, resp); if(!PL || await resp()) return null; BRG.length = 0; SEG.g = new Map(); SEG.h = hAt; const seg = (r, P, w, k) => { const n = P.map((p, i) => { const u = P[Math.max(0, i - 1)], v = P[Math.min(P.length - 1, i + 1)], l = Math.hypot(v.x - u.x, v.z - u.z) || 1; return [-(v.z - u.z) / l, (v.x - u.x) / l]; }), S = [];
        const ye = P.map((p, i) => p.ye || [1, -1].map(s => p.lv == null ? p.y : p.y + (hAt(p.x + n[i][0] * w * s, p.z + n[i][1] * w * s) - p.g) * (1 - Math.min(1, Math.abs(p.lv) / 1.5))));
        for(let i = 1; i < P.length; i++){ const A = P[i - 1], C = P[i], l = Math.hypot(C.x - A.x, C.z - A.z); if(l < .05) continue; const kk = k || ((A.lv + C.lv) / 2 < 0 ? "t" : "r"), g = {ax:A.x, az:A.z, ya:A.y, yb:C.y, ea:ye[i - 1], eb:ye[i], w, ux:(C.x - A.x) / l, uz:(C.z - A.z) / l, l, k:kk, r, m:kk === "r" ? 1 + Math.max(A.lv, C.lv) * 1.4 : 2}; S.push(g); poeSeg(g, w + g.m); } BRG.push({seg:S}); };
    /* v863: dois tabuleiros lado a lado (faixas de cada sentido) ficam à mesma altura no meio do vão; entre eles vai um separador */
    PL.sep = []; const par = []; PL.B.forEach((q, i) => { const w = DWf(q.r) / 2; q.P.forEach((p, j) => { PL.B.forEach((o, k) => { if(o === q || lyOf(o.r) !== lyOf(q.r) || p.x < o.x0 - 30 || p.x > o.x1 + 30 || p.z < o.z0 - 30 || p.z > o.z1 + 30) return; const wo = DWf(o.r) / 2; let c = 0;
          for(let t = 1; t < o.P.length; t++){ const a = o.P[t - 1], b = o.P[t], dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz); if(l < .05 || Math.abs(dx * p.ux + dz * p.uz) / l < .97) continue; const u = ((p.x - a.x) * dx + (p.z - a.z) * dz) / l / l; if(u < 0 || u > 1) continue; const x = a.x + dx * u, z = a.z + dz * u, d = Math.hypot(x - p.x, z - p.z), g = d - w - wo; if(g > 6 || g < -2) continue; c = a.c + (b.c - a.c) * u; const yo = o.y(c), y = q.y(p.c); if(Math.abs(yo - y) > 3) return;
            const e = Math.min(p.c, q.L - p.c, c, o.L - c), m = Math.min(1, Math.max(0, (e - 4) / 24)); if(yo > y) par.push([p, y + (yo - y) * m]); if(k > i && g > .1) PL.sep.push({q, o, j, x, z, d, w, wo}); return; } }); }); }); par.forEach(([p, y]) => { p.yp = Math.max(p.yp || -1e9, y); });
    PL.B.forEach(q => { const w = DWf(q.r) / 2; q.P.forEach(p => { const e = Math.min(p.c, q.L - p.c), k = Math.max(0, 1 - e / 14); p.y = (p.yp != null ? p.yp : q.y(p.c)) + .07 + .05 * (1 - k); p.ye = [1, -1].map(s => { const h = hAt(p.x - p.uz * w * s, p.z + p.ux * w * s); return Math.max(p.y + (h - p.g) * k, h + .1); }); });   /* nas pontas acompanha a inclinação de lado da estrada; no meio fica de nível */ seg(q.r, q.P, DWf(q.r) / 2, "b"); }); PL.corre.forEach(q => seg(q.r, q.P, q.w, q.curto ? "t" : null));
    (TUN.bocas || []).forEach(m => { const g = {ax:m.x - m.ux * 12, az:m.z - m.uz * 12, ux:m.ux, uz:m.uz, l:34, w:m.hw + 1, ya:0, yb:0, k:"x", m:2}; poeSeg(g, g.w + 2); });
    try{ PL.X = extras(PL, hAt); }catch(e){ PL.X = []; log("vista 3D: pontes pedonais e de comboio falharam", {e:String(e && e.stack || e).slice(0, 160)}); }
    fim(); PL.ms = Math.round(gasto); PL.pior = Math.round(pior); return PL; };
  const segD = (x, z, a, b) => { const dx = b.x - a.x, dz = b.z - a.z, L2 = dx * dx + dz * dz, t = L2 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / L2)) : 0; return Math.hypot(a.x + dx * t - x, a.z + dz * t - z); };
  /* altura da estrada neste ponto, se houver aqui uma ponte, rampa ou trincheira no mesmo sentido (senão, null). Numa rampa em aterro o sentido não interessa: não há nada por baixo */
  const deckAt = (x, z, hx, hz) => { let h = null, bd = 1e9; for(const b of BRG) for(const g of b.seg){ const t = ((x - g.ax) * g.ux + (z - g.az) * g.uz) / g.l; if(t < -.02 || t > 1.02) continue; const sd = (x - g.ax) * -g.uz + (z - g.az) * g.ux, d = Math.abs(sd), ds = Math.abs(hx * g.ux + hz * g.uz); if(d > g.w + .5 || ds < .8 && g.k !== "r") continue; const e = d + (ds < .8 ? 4 : 0); if(e >= bd) continue; bd = e; const q = Math.max(0, Math.min(1, t)), y0 = g.ya + (g.yb - g.ya) * q, k = sd >= 0 ? 0 : 1, y1 = g.ea[k] + (g.eb[k] - g.ea[k]) * q; h = y0 + (y1 - y0) * Math.min(1, d / g.w); } return h; };
  const deckLL = (la, lo, hd) => { if(!BRG.length || !PO || !RLF()) return null; const hr = hd * Math.PI / 180; return deckAt((lo - PO.lon) * MGR * Math.cos(PO.lat * Math.PI / 180), -(la - PO.lat) * MGR, Math.sin(hr), -Math.cos(hr)); };
  /* altura do carro: terreno, ou a da ponte / rampa / trincheira em que vai */
  const carAlt = () => { if(!RLF() || !carLL) return 0; let h = elevAt(carLL.lat, carLL.lng); if(h == null) h = carAlt.last || 0;
    const d = deckLL(carLL.lat, carLL.lng, carHd); carAlt.d = d != null; if(d != null) h = d; carAlt.last = h; return h; };
  /* linha do percurso em cima das pontes: uma faixa 3D colada ao tabuleiro (a do mapa plano passaria por baixo) */
  const deckRoute = parts => fita(parts, props, props.root), fita = (parts, dono, raiz) => { if(dono.deckR){ raiz.remove(dono.deckR); dono.deckR.geometry.dispose(); dono.deckR = null; } if(!parts.length || !raiz) return;
    const p = [], c = [], col = new T.Color(); parts.forEach(({pts, c:cc}) => { col.set(cc === 2 ? "#ff3b30" : cc === 1 ? "#ff9a1f" : pick("route", th)).convertSRGBToLinear(); const n = pts.map((q, i) => { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], dx = b[0] - a[0], dz = b[2] - a[2], l = Math.hypot(dx, dz) || 1; return [-dz / l * 1.05, dx / l * 1.05]; });
      for(let i = 1; i < pts.length; i++){ const v = (j, s2) => [pts[j][0] + n[j][0] * s2, pts[j][1] + .1, pts[j][2] + n[j][1] * s2], A = v(i - 1, 1), B = v(i, 1), C = v(i, -1), E = v(i - 1, -1); p.push(...A, ...B, ...C, ...A, ...C, ...E); for(let k = 0; k < 6; k++) c.push(col.r, col.g, col.b); } });
    const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(p, 3)); g.setAttribute("color", new T.Float32BufferAttribute(c, 3)); g.computeBoundingSphere();
    dono.deckR = new T.Mesh(g, new T.MeshBasicMaterial({vertexColors:true, side:T.DoubleSide, transparent:true, opacity:.94, toneMapped:false, polygonOffset:true, polygonOffsetFactor:-4, polygonOffsetUnits:-4})); dono.deckR.frustumCulled = false; raiz.add(dono.deckR); };
  let tilesOk = false, actT = 0;
  map.on("data", e => { if(e.sourceId === "omt" && e.tile){ tilesOk = true; checkSoon(); } });
  /* se ao fim de 20 s com a vista aberta não chegou nenhum mosaico do mapa, volta à vista 3D antiga (Overpass / box) */
  const chk = setInterval(() => { if(tilesOk){ clearInterval(chk); return; } if(!active() || document.hidden || frame.pre){ actT = 0; return; } if(!actT) actT = Date.now();   /* v781: só conta com a página à vista */
    if(Date.now() - actT > 30000){ clearInterval(chk); fail((ready ? "sem mosaicos do mapa" : "o mapa vetorial não carregou") + " em 30 s" + (errs ? " (" + errs + " erros)" : "")); } }, 2000);
  map.on("zoomend", e => { if(e.originalEvent){ cfg.fsdGlZoom = +map.getZoom().toFixed(2); try{ saveCfg(); }catch(x){} } });

  const setTheme = () => { const n = themeName(); if(n === th || !ready) return; th = n;
    try{ const s = styleFor(th); s.layers.forEach(L => { Object.entries(L.paint || {}).forEach(([k, v]) => { if(/color/.test(k)) map.setPaintProperty(L.id, k, v); }); });
      map.setSky(s.sky); map.setLight(s.light); putImgs(th, 1); setGx.j = ""; setGx("x", []); wetOn = null; ASP.img = null; carKey = ""; propKey = ""; }catch(e){} skyFx.key = ""; };
  window.__fsdSimples = () => { document.body.classList.toggle("fsdSimp", !!cfg.fsdSimples); if(!ready) return; const v = cfg.fsdSimples; cfg.fsdSimples = !v; const A = styleFor(th).layers; cfg.fsdSimples = v; const B = styleFor(th).layers;
    B.forEach((L, i) => { const a = A[i].paint || {}, b = L.paint || {}; new Set([...Object.keys(a), ...Object.keys(b)]).forEach(k => { if(JSON.stringify(a[k]) !== JSON.stringify(b[k])) try{ map.setPaintProperty(L.id, k, b[k]); }catch(e){ log("vista 3D: estilo", {camada:L.id, k, e:String(e).slice(0, 60)}); } }); }); propKey = ""; frame.k = ""; bZoff = 0; ["bld", "bldT", "roof"].forEach(l => { try{ map.setLayoutProperty(l, "visibility", "visible"); }catch(e){} }); log("vista 3D: estilo simples", {ligado:!!v}); };
  document.body.classList.toggle("fsdSimp", !!cfg.fsdSimples);
  /* tempo: de 15 em 15 min, ou quando o carro anda mais de 15 km */
  const wxPoll = async () => { if(WX.busy || !carLL) return; const far = WX.lat == null || Math.hypot((carLL.lat - WX.lat) * 111, (carLL.lng - WX.lon) * 87) > 15; if(!far && Date.now() - WX.t < 15 * 60000) return;
    WX.busy = true; try{ const r = await fetch("https://api.open-meteo.com/v1/forecast?latitude=" + carLL.lat.toFixed(3) + "&longitude=" + carLL.lng.toFixed(3) + "&current=weather_code,cloud_cover&timezone=auto");
      if(r.ok){ const j = await r.json(), c = j.current || {}; const k0 = wxKind(); WX.code = +c.weather_code; WX.cloud = +c.cloud_cover; WX.t = Date.now(); WX.lat = carLL.lat; WX.lon = carLL.lng;
        if(wxKind() !== k0 || !wxPoll.lg){ wxPoll.lg = 1; try{ map.setSky(skyFor(th)); }catch(e){} skyFx.key = ""; log("vista 3D: céu", {tempo:wxKind(), codigo:WX.code, nuvens:WX.cloud}); } } }catch(e){} finally{ WX.busy = false; } };
  /* estrelas e nuvens por cima do horizonte; chuva por cima do mapa */
  /* v806: chuva realista — gotas em 3 camadas de profundidade (perto: compridas, rápidas e nítidas; longe: curtas e ténues), vento a inclinar,
     salpicos no chão, ar mais cinzento e, na trovoada, relâmpagos de vez em quando. Intensidade pelo código do tempo (chuvisco, chuva, aguaceiros, trovoada).
     Corre a ~30 imagens/s em meia resolução e pára quando não chove ou a página está escondida. */
  const rainFx = {cv:null, mist:null, on:false, lvl:0, P:[], S:[], raf:0, lt:0, flash:0, nextFlash:0,
    mk(){ const c = this.cv = document.createElement("canvas"); c.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:3;display:none"; el.appendChild(c);
      const m = this.mist = document.createElement("div"); m.style.cssText = "position:absolute;inset:0;pointer-events:none;z-index:2;display:none;transition:opacity 1s"; el.appendChild(m); return c; },
    set(kind){ const c = WX.code, lvl = kind === "storm" ? 3 : kind !== "rain" ? 0 : c <= 55 || c === 80 ? 1 : c >= 63 && c !== 80 ? (c === 65 || c === 82 ? 3 : 2) : 1.5;
      if(lvl === this.lvl && this.on === lvl > 0 && this.th === th) return; this.lvl = lvl; this.th = th; this.on = lvl > 0; this.cv.style.display = this.mist.style.display = this.on ? "block" : "none";
      const n = th === "night"; this.mist.style.background = n ? `rgba(10,14,20,${.12 + lvl * .05})` : `linear-gradient(rgba(150,160,172,${.18 + lvl * .06}),rgba(120,130,142,${.08 + lvl * .04}))`;
      if(this.on && !this.raf) this.loop(); },
    loop(){ const f = t => { this.raf = 0; if(!this.on) return; if(document.visibilityState === "visible" && t - this.lt > 32){ this.draw(Math.min(.06, (t - (this.lt || t)) / 1000)); this.lt = t; } this.raf = requestAnimationFrame(f); }; this.raf = requestAnimationFrame(f); },
    draw(dt){ const c = this.cv, W = Math.round(el.clientWidth / 2), H = Math.round(el.clientHeight / 2); if(!W || !H) return; if(c.width !== W || c.height !== H){ c.width = W; c.height = H; }
      const g = c.getContext("2d"), n = th === "night", N = Math.round(W * H / 900 * this.lvl), wind = -.18 - this.lvl * .04; g.clearRect(0, 0, W, H);
      while(this.P.length < N){ const z = Math.random(); this.P.push({x:Math.random() * W * 1.2, y:Math.random() * H, z}); } if(this.P.length > N) this.P.length = N;
      /* gotas */
      for(const p of this.P){ const sp = (420 + p.z * 900) * (H / 360), L = 5 + p.z * 22; p.y += sp * dt; p.x += sp * wind * dt;
        if(p.y > H || p.x < -20){ if(p.z > .55 && p.y > H * .45 && this.S.length < 90) this.S.push({x:p.x, y:Math.min(H - 2, H * (.55 + Math.random() * .45)), r:0, a:1});
          p.y = -L - Math.random() * 40; p.x = Math.random() * W * 1.2; p.z = Math.random(); continue; }
        const a = (n ? .16 : .22) + p.z * (n ? .3 : .38); g.strokeStyle = n ? `rgba(190,205,225,${a})` : `rgba(235,240,248,${a})`; g.lineWidth = .5 + p.z * 1.1;
        g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - wind * L, p.y - L); g.stroke(); }
      /* salpicos no chão */
      for(let i = this.S.length - 1; i >= 0; i--){ const s = this.S[i]; s.r += dt * 28; s.a -= dt * 3.2; if(s.a <= 0){ this.S.splice(i, 1); continue; }
        g.strokeStyle = n ? `rgba(200,210,230,${s.a * .35})` : `rgba(255,255,255,${s.a * .5})`; g.lineWidth = .7; g.beginPath(); g.ellipse(s.x, s.y, s.r, s.r * .32, 0, 0, 7); g.stroke(); }
      /* relâmpago (trovoada) */
      if(this.lvl >= 3 && WX.code >= 95){ const now = performance.now(); if(!this.nextFlash) this.nextFlash = now + 8000 + Math.random() * 15000;
        if(now > this.nextFlash){ this.flash = 1; this.nextFlash = now + 9000 + Math.random() * 20000; }
        if(this.flash > 0){ g.fillStyle = `rgba(235,240,255,${this.flash * .55})`; g.fillRect(0, 0, W, H); this.flash -= dt * (this.flash > .6 ? 2.5 : 4); } } } };
  const skyFx = {key:"", cv:null, rain:null, hz:-1};
  const skyDraw = () => { const k = th + wxKind(), W = el.clientWidth, Hh = Math.round(skyFx.hz); if(!skyFx.cv){ const c = skyFx.cv = document.createElement("canvas"); c.style.cssText = "position:absolute;left:0;top:0;width:100%;pointer-events:none;z-index:2;-webkit-mask-image:linear-gradient(#000 55%,transparent);mask-image:linear-gradient(#000 55%,transparent)"; el.appendChild(c);
      skyFx.rain = rainFx.mk();
      const st = document.createElement("style"); st.textContent = "@keyframes fsdRain{from{background-position:0 0}to{background-position:-10px 46px}}"; document.head.appendChild(st); }
    const cv = skyFx.cv; cv.style.display = Hh > 6 && !TUN.in ? "block" : "none"; rainFx.set(TUN.in ? "clear" : wxKind());
    try{ const S = skyFor(th); el.style.background = S["fog-color"]; }catch(e){}   /* longe, onde ainda não há mapa, vê-se a cor do nevoeiro e não branco */
    if(Hh <= 6) return; const key = k + W + ":" + Hh; if(key === skyFx.key) return; skyFx.key = key;
    cv.width = Math.min(1600, W); cv.height = Hh; cv.style.height = Hh + "px"; const g = cv.getContext("2d"), r = (a => () => (a = (a * 16807) % 2147483647) / 2147483647)(42), kind = wxKind(), night = th === "night"; g.clearRect(0, 0, cv.width, Hh);
    if(night && /clear|part/.test(kind)){ const n = kind === "clear" ? cv.width * Hh / 2600 : cv.width * Hh / 9000; for(let i = 0; i < n; i++){ const x = r() * cv.width, y = r() * Hh, b = r(); g.fillStyle = `rgba(255,${235 + b * 20 | 0},${210 + b * 45 | 0},${.35 + b * .6})`; g.fillRect(x, y, b > .93 ? 2 : 1.2, b > .93 ? 2 : 1.2); } }
    if(kind !== "clear"){ const n = kind === "part" ? 7 : 16, col = night ? "rgba(60,68,80," : kind === "part" ? "rgba(255,255,255," : "rgba(215,220,226,";
      for(let i = 0; i < n; i++){ const cx = r() * cv.width, cy = Hh * (.25 + r() * .7), w = 90 + r() * 220; for(let k2 = 0; k2 < 6; k2++){ const gx = cx + (r() - .5) * w, gy = cy + (r() - .5) * w * .18, rr = w * (.18 + r() * .2), gr = g.createRadialGradient(gx, gy, 0, gx, gy, rr); gr.addColorStop(0, col + (kind === "part" ? .55 : .5) + ")"); gr.addColorStop(1, col + "0)"); g.fillStyle = gr; g.fillRect(gx - rr, gy - rr, rr * 2, rr * 2); } } } };
  const skyTick = () => { try{ const H = el.clientHeight, pd = map.getPadding ? map.getPadding() : {top:0, bottom:0}, P = map.getPitch(), fov = 36.87 * Math.PI / 180;
      const cy = H / 2 + ((pd.top || 0) - (pd.bottom || 0)) / 2, y = cy - Math.tan((90 - P) * Math.PI / 180) * (H / 2) / Math.tan(fov / 2);
      if(Math.abs(y - skyFx.hz) > 3 || !skyFx.cv){ skyFx.hz = y; } skyDraw(); }catch(e){} };

  /* ---------- percurso ---------- */
  /* ---------- v793: percurso colado às ruas desenhadas (OSM), na faixa certa, e carro a andar por cima dele sem saltos ---------- */
  /* grelha de troços de rua (dados da box/Overpass, os mesmos do mapa) */
  let SG = null, SGt = null; const SGC = .0005;
  const segGrid = () => { const D = window.__fsdData; if(!D || !D.roads || !D.roads.length) return null; const sk = Math.max(D.t || 0, D.tr || 0); if(SGt === sk) return SG; SGt = sk; SG = new Map();
    D.roads.forEach((r, ri) => { if((r.w || 6) < 3.5) return; for(let i = 1; i < r.pts.length; i++){ const a = r.pts[i - 1], b = r.pts[i];
      const la0 = Math.min(a[0], b[0]) - .00015, la1 = Math.max(a[0], b[0]) + .00015, lo0 = Math.min(a[1], b[1]) - .0002, lo1 = Math.max(a[1], b[1]) + .0002;
      for(let x = Math.floor(la0 / SGC); x <= Math.floor(la1 / SGC); x++) for(let y = Math.floor(lo0 / SGC); y <= Math.floor(lo1 / SGC); y++){ const k = x + "," + y; if(!SG.has(k)) SG.set(k, []); SG.get(k).push([a, b, r, ri]); } } });
    return SG; };
  const KX = la => 111320 * Math.cos(la * Math.PI / 180), KY = 110540;
  /* faixa: nas ruas de dois sentidos, a da direita; nos sentidos únicos com 2+ faixas, a da direita; nas rotundas e sentidos únicos de 1 faixa, ao meio */
  /* v794: sempre na faixa mais à direita do nosso sentido (centro dessa faixa = metade da rua menos meia faixa) */
  const laneOff = r => { const W = DWf(r), one = r.oneway || r.round, n = Math.max(1, one ? (r.lanes || (r.round && W >= 9 ? 2 : 1)) : Math.round((r.lanes || 2) / 2)), half = W / 2, lw = (one ? W : half) / n;
    return Math.max(0, Math.min(half - 1.4, half - lw / 2)); };
  /* DR: janela do percurso (−60 m … +3 km), em pontos de 6 m, já colada à rua e deslocada para a faixa */
  let DR = null, drV = 0;
  const buildDR = s0 => { const G = segGrid(), P = nv.r.pts, C = nv.r.cum; if(!P || P.length < 2) return null;
    const S = [], LA = [], LO = [], E = [], N = [], from = Math.max(0, s0 - 60), to = s0 + 3000;
    for(let i = 0; i < P.length - 1; i++){ if(C[i + 1] < from) continue; if(C[i] > to) break; const a = P[i], b = P[i + 1], L = C[i + 1] - C[i]; if(!(L > 0)) continue;
      const kx = KX(a[0]), e = (b[1] - a[1]) * kx / L, n = (b[0] - a[0]) * KY / L, m = Math.max(1, Math.ceil(L / 6));
      for(let k = 0; k < m; k++){ const sv = C[i] + L * k / m; if(sv < from || sv > to) continue; S.push(sv); LA.push(a[0] + (b[0] - a[0]) * k / m); LO.push(a[1] + (b[1] - a[1]) * k / m); E.push(e); N.push(n); } }
    if(S.length < 2) return null;
    /* colar à rua: troço mais perto (≤ 14 m) com o mesmo rumo; prefere continuar na mesma rua */
    const OFF = new Array(S.length), BX = new Array(S.length), BY = new Array(S.length), OFF0 = new Uint8Array(S.length); let prev = -1, nSnap = 0; const kx0 = KX(LA[0]);
    for(let q = 0; q < S.length; q++){ const la = LA[q], lo = LO[q]; let best = null;
      if(G){ const cx = Math.floor(la / SGC), cy = Math.floor(lo / SGC);
        for(let x = cx - 1; x <= cx + 1; x++) for(let y = cy - 1; y <= cy + 1; y++){ const L = G.get(x + "," + y); if(!L) continue;
          for(const [a, b, r, ri] of L){ const ax = (a[1] - lo) * kx0, ay = (a[0] - la) * KY, dx = (b[1] - a[1]) * kx0, dy = (b[0] - a[0]) * KY, L2 = dx * dx + dy * dy; if(!L2) continue;
            const dot = (dx * E[q] + dy * N[q]) / Math.sqrt(L2); if(r.oneway ? dot < .8 : Math.abs(dot) < .8) continue;
            const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)), px = ax + dx * t, py = ay + dy * t, d0 = Math.hypot(px, py); if(d0 > 14) continue;
            const d = d0 + (ri === prev ? 0 : 3); if(!best || d < best.d) best = {d, px, py, r, ri}; } } }
      if(best){ BX[q] = best.px; BY[q] = best.py; OFF[q] = laneOff(best.r); prev = best.ri; nSnap++; OFF0[q] = 1; } else { BX[q] = 0; BY[q] = 0; OFF[q] = LANE; prev = -1; } }
    /* suavizar o deslocamento (mudanças de rua/faixa graduais) e a correção da posição */
    const sm = (A, w) => A.map((_, q) => { let t = 0, c = 0; for(let k = Math.max(0, q - w); k <= Math.min(A.length - 1, q + w); k++){ t += A[k]; c++; } return t / c; });
    const off = sm(sm(OFF, 4), 3), bx = sm(BX, 2), by = sm(BY, 2);
    const X = S.map((_, q) => (LO[q] - LO[0]) * kx0 + bx[q]), Y = S.map((_, q) => (LA[q] - LA[0]) * KY + by[q]);
    /* v862: o percurso (e o carro) faz a curva arredondada como a estrada, em vez de virar num só ponto */
    for(let k = 0; k < 2; k++) [X, Y].forEach(A => { let a = A[0]; for(let q = 1; q < A.length - 1; q++){ const v = A[q]; A[q] = (a + 2 * v + A[q + 1]) / 4; a = v; } });
    const OLA = [], OLO = [], HE = [], HN = [];
    for(let q = 0; q < S.length; q++){ const a = Math.max(0, q - 1), c = Math.min(S.length - 1, q + 1); let e = X[c] - X[a], n = Y[c] - Y[a]; const L = Math.hypot(e, n) || 1; e /= L; n /= L; HE.push(e); HN.push(n);
      OLO.push(LO[0] + (X[q] + n * off[q]) / kx0); OLA.push(LA[0] + (Y[q] - e * off[q]) / KY); }
    return {s0, S, LA:OLA, LO:OLO, HE, HN, r:nv.r, t:SGt, snap:nSnap / S.length, perto:(k => { let a = 0, b = 0; for(let q = 0; q < S.length && S[q] < s0 + 800; q++){ b++; if(OFF0[q]) a++; } return b ? a / b : 0; })()}; };
  const drAt = s => { if(!DR || s < DR.S[0] || s > DR.S[DR.S.length - 1]) return null; let lo = 0, hi = DR.S.length - 1; while(hi - lo > 1){ const m = (lo + hi) >> 1; if(DR.S[m] <= s) lo = m; else hi = m; }
    const t = DR.S[hi] > DR.S[lo] ? (s - DR.S[lo]) / (DR.S[hi] - DR.S[lo]) : 0;
    return {la:DR.LA[lo] + (DR.LA[hi] - DR.LA[lo]) * t, lo:DR.LO[lo] + (DR.LO[hi] - DR.LO[lo]) * t, e:DR.HE[lo] + (DR.HE[hi] - DR.HE[lo]) * t, n:DR.HN[lo] + (DR.HN[hi] - DR.HN[lo]) * t}; };
  const drCheck = () => { if(typeof nv === "undefined" || !nv.r || !nv.r.cum){ DR = null; return; } const sN = nv.s || 0; segGrid();
    if(!DR || DR.r !== nv.r || DR.t !== SGt || sN > DR.s0 + 1500 || sN < DR.s0 - 50){ try{ DR = buildDR(sN); drV++; if(DR && window.__fsdData && window.__fsdData.roads && window.__fsdData.roads.length && Date.now() - (drCheck.lg || 0) > 90000){ drCheck.lg = Date.now(); log("vista 3D: percurso colado às ruas", {perto:Math.round(DR.perto * 100) + "%", em3km:Math.round(DR.snap * 100) + "%", ruas:window.__fsdData.roads.length}); }   /* v827: regista de 90 em 90 s (e só com ruas carregadas) */ }catch(e){ DR = null; } } };
  /* trânsito no percurso: troços [s1, s2] lentos (laranja) ou parados (vermelho), das filas da TomTom/Waze */
  let jamKey = "", JR = [];
  /* v810: correspondência tolerante — cada ponto da fila (amostrado a ~15 m) é projetado no percurso; conta o troço coberto
     se a maioria dos pontos ficar a ≤ 45 m e a fila andar no nosso sentido. Junta também os alertas de fila (início/fim)
     e a própria velocidade: parado > 40 s = vermelho, lento (< 15 km/h) durante 60 s = laranja, 200 m à frente. */
  const own = {t0:0, slow0:0, lv:0, at:0};
  const ownJam = () => { const G = typeof RD !== "undefined" && RD.gps || null, now = Date.now(); if(!G || now - (G.t || 0) > 5000 || !isFinite(G.kmh) || !(typeof nv !== "undefined" && nv.active)){ own.t0 = own.slow0 = 0; own.lv = 0; return 0; }
    const v = +G.kmh, left = nv.r && nv.r.total ? nv.r.total - (nv.s || 0) : 1e9;
    if(v < 4){ if(!own.t0) own.t0 = now; } else own.t0 = 0;
    if(v < 15){ if(!own.slow0) own.slow0 = now; } else own.slow0 = 0;
    const lv = left < 60 ? 0 : own.t0 && now - own.t0 > 40000 ? 2 : own.slow0 && now - own.slow0 > 60000 ? 1 : 0;
    if(lv !== own.lv){ own.lv = lv; own.at = nv.s || 0; try{ log("vista 3D: trânsito pela tua velocidade", {nivel:lv ? (lv === 2 ? "parado" : "lento") : "livre"}); }catch(e){} }
    return lv; };
  const jamRanges = () => { const TR = window.__TR, off = cfg.trafficOn === false, J = off ? [] : (TR && TR.jams || []), A = off ? [] : (TR && TR.alerts || []).filter(a => a.jam), ol = ownJam();
    const k = (nv.r && nv.r.total) + ":" + J.length + ":" + (J[0] && J[0].id) + ":" + (J.length && J[J.length - 1].id) + ":" + A.length + ":" + ol + ":" + (ol ? Math.round((nv.s || 0) / 25) : 0);
    if(k === jamKey) return JR; jamKey = k; JR = []; const P = nv.r.pts, C = nv.r.cum; if(!P) return JR;
    if(P.length < 2) return JR; const IX = routeIdx(P, C), inBox = () => true, proj = (la, lo, near) => IX.q(la, lo, 45, near);   /* v830: índice do percurso */
    const dens = pts => { const o = []; for(let i = 0; i < pts.length; i++){ o.push(pts[i]); if(i < pts.length - 1){ const a = pts[i], z = pts[i + 1], L = Math.hypot((z[0] - a[0]) * KY, (z[1] - a[1]) * KX(a[0])), n = Math.min(40, Math.floor(L / 15)); for(let q = 1; q < n; q++) o.push([a[0] + (z[0] - a[0]) * q / n, a[1] + (z[1] - a[1]) * q / n]); } } return o.length > 120 ? o.filter((_, i) => i % Math.ceil(o.length / 120) === 0 || i === o.length - 1) : o; };
    const seen = new Set();
    J.forEach(j => { const pts = j.pts; if(!pts || pts.length < 2 || !(j.level >= 2) || !pts.some(inBox)) return;
      const D = dens(pts), S = []; let prev = null; D.forEach(q => { const r = proj(q[0], q[1], prev); if(r && r.d <= 45){ S.push(r.s); prev = r.s; } });
      if(S.length < 2 || S.length < D.length * .55) return;
      let up = 0, dn = 0; for(let i = 1; i < S.length; i++){ if(S[i] > S[i - 1] + .5) up++; else if(S[i] < S[i - 1] - .5) dn++; }
      if(dn > up) return;   /* fila no outro sentido */
      const a = Math.min(...S), z = Math.max(...S); if(z - a < 10) return; JR.push([a, z, j.level >= 4 ? 2 : 1]); seen.add(j.id); });
    /* alertas de fila (o cartão vermelho/laranja): do início ao fim quando há, senão 150 m */
    A.forEach(x => { if(seen.has(x.id) || !inBox([x.lat, x.lon])) return; const pa = proj(x.lat, x.lon); if(!pa || pa.d > 45) return;
      let z = pa.s + 150; if(isFinite(x.lat2)){ const pz = proj(x.lat2, x.lon2, pa.s); if(pz && pz.d <= 45 && pz.s > pa.s + 10) z = pz.s; else if(pz && pz.d <= 45 && pz.s < pa.s - 10) return; }
      JR.push([pa.s, z, /parado/i.test(x.txt || "") ? 2 : 1]); });
    if(ol){ const sN = nv.s || 0; JR.push([sN - 20, sN + 200, ol]); }
    return JR; };
  window.__fsdJR = () => JR.map(r => r.map(v => Math.round(v)));
  const jamAt = s => { let c = 0; for(const r of JR) if(s >= r[0] && s <= r[1] && r[2] > c) c = r[2]; return c; };
  let routeR = null;
  let routeS = -1, routeDV = -1, routeJK = "";
  const setRoute = force => { const sNow = Math.max(0, (nv.s || 0) + 4); drCheck(); try{ jamRanges(); }catch(e){}
    if(!ready || (!force && nv.r === routeR && Math.abs(sNow - routeS) < (RLF() ? 30 : 12) && routeDV === drV && routeJK === jamKey)) return; routeR = nv.r; routeS = sNow; routeDV = drV; routeJK = jamKey;
    const src = map.getSource("route"); if(!src) return;
    /* pontos: a janela colada (DR) e, depois dela, o resto do percurso deslocado como antes */
    const P = nv.r && nv.r.pts || [], C = nv.r && nv.r.cum || [], out = [], SS = [];
    if(DR){ for(let q = 0; q < DR.S.length; q++) if(DR.S[q] >= sNow){ if(!out.length && q > 0){ const a = drAt(sNow); if(a){ out.push([a.lo, a.la]); SS.push(sNow); } } out.push([DR.LO[q], DR.LA[q]]); SS.push(DR.S[q]); } }
    const sFrom = DR ? DR.S[DR.S.length - 1] : sNow;
    for(let i = 0; i < P.length; i++){ if(C[i] <= sFrom) continue; const a = P[Math.max(0, i - 1)], c = P[Math.min(P.length - 1, i + 1)], k = Math.cos(P[i][0] * Math.PI / 180);
      let dx = (c[1] - a[1]) * k, dy = c[0] - a[0]; const n = Math.hypot(dx, dy) || 1; dx /= n; dy /= n;
      out.push([P[i][1] + dy * LANE / 111320 / k, P[i][0] - dx * LANE / 110540]); SS.push(C[i]); }
    if(out.length < 2){ if(!nv.r) try{ src.setData({type:"FeatureCollection", features:[]}); deckRoute([]); fita([], TUN, TUN.root); if(props.arr) props.arr.visible = false; }catch(e){} return; } if(props.arr) props.arr.visible = true;
    /* v829: em cima de uma ponte 3D a linha é uma faixa colada ao tabuleiro; perto das pontes o percurso é partido de 5 em 5 m */
    let DK = null; if(BRG.length && PO && RLF()){ const kx = MGR * Math.cos(PO.lat * Math.PI / 180), X = q => [(q[0] - PO.lon) * kx, -(q[1] - PO.lat) * MGR]; let bx0 = 1e9, bx1 = -1e9, bz0 = 1e9, bz1 = -1e9;
      BRG.forEach(b => b.seg.forEach(g => { bx0 = Math.min(bx0, g.ax - 40); bx1 = Math.max(bx1, g.ax + 40); bz0 = Math.min(bz0, g.az - 40); bz1 = Math.max(bz1, g.az + 40); }));
      const o2 = [], s2 = []; DK = []; for(let i = 0; i < out.length; i++){ if(!i){ o2.push(out[0]); s2.push(SS[0]); DK.push(null); continue; } const a = X(out[i - 1]), b = X(out[i]), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1e-6, hx = (b[0] - a[0]) / l, hz = (b[1] - a[1]) / l;
        const nr = !(Math.max(a[0], b[0]) < bx0 || Math.min(a[0], b[0]) > bx1 || Math.max(a[1], b[1]) < bz0 || Math.min(a[1], b[1]) > bz1), n = nr ? Math.min(2000, Math.max(1, Math.ceil(l / 5))) : 1;
        for(let j = 1; j <= n; j++){ const t = j / n, x = a[0] + (b[0] - a[0]) * t, z = a[1] + (b[1] - a[1]) * t, h = nr ? deckAt(x, z, hx, hz) : null; if(i === 1 && j === 1 && nr) { const h0 = deckAt(a[0], a[1], hx, hz); DK[0] = h0 == null ? null : [a[0], h0, a[1]]; }
          o2.push([out[i - 1][0] + (out[i][0] - out[i - 1][0]) * t, out[i - 1][1] + (out[i][1] - out[i - 1][1]) * t]); s2.push(SS[i - 1] + (SS[i] - SS[i - 1]) * t); DK.push(h == null ? null : [x, h, z]); } }
      out.length = 0; o2.forEach(q => out.push(q)); SS.length = 0; s2.forEach(q => SS.push(q)); }
    /* partir em troços: à superfície / em túnel / em ponte, e pela cor do trânsito */
    const tun = tunFlags(out.map(q => [q[1], q[0]])), feats = [], dparts = [], emT = i => { const q = mx(out[i][1], out[i][0]); return [q.x, elevRaw(out[i][1], out[i][0]) || 0, q.z]; };   /* v862: a faixa das pontes entra e sai do chão sem falhas */ let cur = [], ct = null, dc = null;
    const push = () => { const [tt, cc] = ct.split("|"); feats.push({type:"Feature", properties:{t:+tt, c:+cc}, geometry:{type:"LineString", coordinates:cur}}); };
    out.forEach((q, i) => { const jm = jamAt(SS[i]), t = (DK && DK[i] ? 2 : tun[i] ? 1 : 0) + "|" + jm; if(DK && DK[i]){ if(!dc || dc.c !== jm){ const lp = dc ? dc.pts[dc.pts.length - 1] : i ? emT(i - 1) : null; dc = {c:jm, pts:lp ? [lp] : []}; dparts.push(dc); } dc.pts.push(DK[i]); } else { if(dc) dc.pts.push(emT(i)); dc = null; } if(ct !== null && t !== ct){ cur.push(q); push(); cur = []; } ct = t; cur.push(q); });
    if(cur.length > 1) push();
    src.setData({type:"FeatureCollection", features:feats}); try{ deckRoute(dparts.filter(d => d.pts.length > 1)); }catch(e){}
    try{ const tp = []; if(TUN.root && PO){ if(TUN.in){ let u = null; const X = q => mx(q[1], q[0]); for(let i = 0; i < out.length && SS[i] < sNow + 3000; i++){ const a = X(out[Math.max(0, i - 1)]), b = X(out[Math.min(out.length - 1, i + 1)]), q = X(out[i]), l = Math.hypot(b.x - a.x, b.z - a.z) || 1, h = tunAlt(q.x, q.z, (b.x - a.x) / l, (b.z - a.z) / l), jm = jamAt(SS[i]);
            if(h == null){ u = null; continue; } if(!u || u.c !== jm){ const lp = u && u.pts[u.pts.length - 1]; u = {c:jm, pts:lp ? [lp] : []}; tp.push(u); } u.pts.push([q.x, h, q.z]); } } fita(tp.filter(d => d.pts.length > 1), TUN, TUN.root); } }catch(e){}
    if(JR.length && !setRoute.lg){ setRoute.lg = 1; log("vista 3D: trânsito no percurso", {trocos:JR.length}); } };
  /* carro: anda pela linha colada à velocidade do GPS, corrigido devagar para a posição medida — sem saltos de 1 em 1 s e sempre virado para onde a estrada vai */
  const mov = {sd:null, sm:null, tm:0, t:0, on:false};
  /* v864: a passear sem percurso — o carro vai na faixa da rua mais perto que segue no mesmo sentido (até 14 m); fora das ruas, na posição do GPS */
  const PAS = {x:0, y:0, hd:null, t:0};
  const pasPose = (now, ll) => { const G = segGrid(), h0 = window.__nvHead ? window.__nvHead() : 0, hr = h0 * Math.PI / 180, kx = KX(ll.lat), dt = PAS.t ? Math.min(300, now - PAS.t) : 9999; PAS.t = now; let b = null;
    if(G){ const L = G.get(Math.floor(ll.lat / SGC) + "," + Math.floor(ll.lng / SGC)) || []; for(const [p, q, r, ri] of L){ if(NOBR.test(r.hw || "")) continue; const ax = (p[1] - ll.lng) * kx, ay = (p[0] - ll.lat) * KY, dx = (q[1] - p[1]) * kx, dy = (q[0] - p[0]) * KY, l = Math.hypot(dx, dy); if(l < .1) continue; const co = (dx * Math.sin(hr) + dy * Math.cos(hr)) / l; if(r.oneway ? co < .8 : Math.abs(co) < .8) continue;
        const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l / l)), x = ax + dx * t, y = ay + dy * t, d = Math.hypot(x, y); if(d > 14) continue; const e = d + (ri === PAS.ri ? 0 : 3) + (r.hw === "service" ? 3 : 0); if(!b || e < b.e){ const s = co < 0 ? -1 : 1; b = {e, x, y, ux:dx / l * s, uy:dy / l * s, r, ri}; } } }
    let tx = 0, ty = 0, th = h0; if(b){ const o = laneOff(b.r); tx = b.x + b.uy * o; ty = b.y - b.ux * o; th = (Math.atan2(b.ux, b.uy) * 180 / Math.PI + 360) % 360; PAS.ri = b.ri; } else PAS.ri = -1;
    const k = Math.min(1, dt / 500); PAS.x += (tx - PAS.x) * k; PAS.y += (ty - PAS.y) * k; mov.on = !!b; mov.sd = null; return {lat:ll.lat + PAS.y / KY, lng:ll.lng + PAS.x / kx, hd:th}; };
  const carPose = (now, ll) => { mov.on = false; if(window.__ckPas && ll) return pasPose(now, ll); if(typeof nv === "undefined" || !nv.active || !nv.r || !DR || nv.s == null) return null;
    const G = typeof RD !== "undefined" && RD.gps || null, v = G && Date.now() - (G.t || 0) < 4000 && isFinite(G.kmh) ? Math.max(0, +G.kmh) / 3.6 : 0;
    if(nv.r !== mov.r){ mov.r = nv.r; mov.sd = null; mov.sm = null; }   /* v798: percurso novo — recomeça a partir da posição medida (o salto é absorvido no ecrã) */
    if(nv.s !== mov.sm){ mov.sm = nv.s; mov.tm = now; }
    const dt = mov.t ? Math.min(.25, (now - mov.t) / 1000) : 0; mov.t = now;
    const target = mov.sm + v * Math.min(3, (now - mov.tm) / 1000);
    if(mov.sd == null || Math.abs(target - mov.sd) > 60) mov.sd = target; else { mov.sd += v * dt; mov.sd += (target - mov.sd) * Math.min(1, dt / .8); }
    const p = drAt(mov.sd); if(!p) return null;
    if(ll && Math.hypot((ll.lat - p.la) * KY, (ll.lng - p.lo) * KX(p.la)) > 40){ mov.sd = null; return null; }   /* fora do percurso (a recalcular): usa o GPS */
    const a = drAt(mov.sd - 4) || p, b = drAt(mov.sd + 7) || p, kx = KX(p.la); let e = (b.lo - a.lo) * kx, n = (b.la - a.la) * KY; if(Math.hypot(e, n) < .5){ e = p.e; n = p.n; }
    mov.on = true; return {lat:p.la, lng:p.lo, hd:(Math.atan2(e, n) * 180 / Math.PI + 360) % 360}; };
  let tunG = null, brG = null, tunT = 0;
  const tunGrid = () => { if(!tunG || performance.now() - tunT > 15000){ tunT = performance.now(); tunG = new Map(); brG = new Map();
      try{ ["tunnel", "bridge"].forEach(bk => map.querySourceFeatures("omt", {sourceLayer:"transportation", filter:["all", ["==", ["get", "brunnel"], bk], ["in", ["get", "class"], ["literal", Object.keys(RW)]]]}).forEach(f => { const g = f.geometry, Ls = g.type === "LineString" ? [g.coordinates] : g.type === "MultiLineString" ? g.coordinates : [];
        Ls.forEach(L => { for(let i = 1; i < L.length; i++){ const a = L[i - 1], c = L[i], n = Math.max(1, Math.ceil(Math.hypot((c[0] - a[0]) * 87000, (c[1] - a[1]) * 110540) / 4));
          const bg = Math.atan2((c[0] - a[0]) * 87000, (c[1] - a[1]) * 110540); for(let k = 0; k <= n; k++){ const lo = a[0] + (c[0] - a[0]) * k / n, la = a[1] + (c[1] - a[1]) * k / n, key = Math.floor(la / .0002) + "," + Math.floor(lo / .0002), mp = bk === "bridge" ? brG : tunG; if(!mp.has(key)) mp.set(key, []); mp.get(key).push([la, lo, bg, f.properties.class, +f.properties.layer || 0]); } } }); })); }catch(e){} } return tunG; };
  const tunFlags = P => { tunGrid();
    /* v787: só conta como túnel se o percurso vai no mesmo sentido do túnel (não uma rua que passa por cima dele) e durante pelo menos 3 pontos seguidos */
    const F = P.map((p, i) => { const L = tunG.get(Math.floor(p[0] / .0002) + "," + Math.floor(p[1] / .0002)); if(!L) return false; const a = P[Math.max(0, i - 1)], c = P[Math.min(P.length - 1, i + 1)], br = Math.atan2((c[1] - a[1]) * 87000, (c[0] - a[0]) * 110540);
      return L.some(q => { if(Math.abs(q[0] - p[0]) * 110540 > 6 || Math.abs(q[1] - p[1]) * 87000 > 6) return false; let d = Math.abs(br - q[2]) % Math.PI; d = Math.min(d, Math.PI - d); return d < .44; }); });
    for(let i = 0; i < F.length;){ if(!F[i]){ i++; continue; } let j = i; while(j < F.length && F[j]) j++; if(j - i < 3) for(let k = i; k < j; k++) F[k] = false; i = j; }
    return F; };

  /* v838: que ruas do OpenStreetMap vão em túnel. Os dados novos trazem a etiqueta (tn); nos que já estavam guardados vê-se pelo mapa vetorial:
     mesma categoria, mesmo sentido e a menos de 6 m em 80 % do comprimento. Estas ruas deixam de contar para tudo o que é da superfície. */
  const tnl = r => r.tn != null ? !!r.tn : !!r.tv;
  const tunMarca = D => { if(!D || !D.roads) return; const G = tunGrid(), kt = D.t + ":" + D.roads.length + ":" + tunT; if(TUN.k === kt) return; TUN.k = kt; const C = .0002, zk = (a, b) => a * 1e6 + b, zona = G => { const Z = new Set(); G.forEach(q => { const a = Math.floor(q[0][0] / .001), b = Math.floor(q[0][1] / .001); for(let x = a - 1; x <= a + 1; x++) for(let y = b - 1; y <= b + 1; y++) Z.add(zk(x, y)); }); return Z; }, Z = zona(G), ZB = zona(brG), perto = (Z, r) => Z.has(zk(Math.floor(r.pts[0][0] / .001), Math.floor(r.pts[0][1] / .001))); let sig = 0, n = 0, bs = 0, nb = 0;
    const casa = (r, G) => { let ok = 0, tot = 0, sg = 0, mx2 = 0, ly = 0; const cl = CLS(r.hw), lim = i => (tot - ok) > 12 && i < r.pts.length;
        for(let i = 1; i < r.pts.length; i++){ if(lim(i)) break; const a = r.pts[i - 1], b = r.pts[i], dx = (b[1] - a[1]) * 87000, dy = (b[0] - a[0]) * 110540, L = Math.hypot(dx, dy); if(L < .5) continue; const bg = Math.atan2(dx, dy), m = Math.max(1, Math.round(L / 8));
          for(let k = 0; k < m; k++){ const la = a[0] + (b[0] - a[0]) * (k + .5) / m, lo = a[1] + (b[1] - a[1]) * (k + .5) / m, gx = Math.floor(la / C), gy = Math.floor(lo / C); tot++; let hit = false;
            for(let x = gx - 1; x <= gx + 1 && !hit; x++) for(let y = gy - 1; y <= gy + 1 && !hit; y++){ const Q = G.get(x + "," + y); if(Q) hit = Q.some(q => { if(q[3] !== cl || Math.hypot((q[0] - la) * 110540, (q[1] - lo) * 87000) > 6) return false; let d = Math.abs(bg - q[2]) % Math.PI; d = Math.min(d, Math.PI - d); return d < .35 && ((ly = q[4]), true); }); } if(hit){ ok++; mx2 = Math.max(mx2, ++sg); } else sg = 0; } }
        return tot && (ok / tot >= .8 || mx2 >= 18) ? {ly} : null; };
    D.roads.forEach((r, ri) => { if(!r.pts || r.pts.length < 2 || NOBR.test(r.hw || "")) return; if(r.tn == null && !r.tv && G.size && perto(Z, r) && casa(r, G)) r.tv = 1;   /* 18 pontos seguidos (≈ 150 m): túnel comprido com parte do mapa ainda por carregar */
      /* v862: idem para as pontes (as zonas guardadas antes de 17/12 não diziam quais eram) e para o nível de cada uma */
      if(!tnl(r) && !r.lv && (r.br == null ? !r.bv : r.br && !r.ly) && brG.size && perto(ZB, r)){ const c = casa(r, brG); if(c){ if(r.br == null) r.bv = 1; r.lv = c.ly || 1; } }
      if(isBr(r)){ nb++; bs = (bs * 31 + ri * 7 + (r.ly || r.lv || 1)) | 0; } if(tnl(r)){ n++; sig = (sig * 31 + ri + 1) | 0; } });
    const novo = TUN.bdt === D.t; TUN.bdt = D.t; if(bs !== TUN.bs){ TUN.bs = bs; if(novo) refaz("pontes"); if(nb) log("vista 3D: pontes no mapa", {trocos:nb}); }
    if(sig !== TUN.sig || (n && TUN.dt !== D.t)){ TUN.sig = sig; TUN.dt = D.t; propKey = ""; bGm.k = ""; bKey = ""; if(n) log("vista 3D: túneis", {trocos:n}); } };
  /* conjuntos de troços seguidos (um túnel vem partido em vários) → bocas nas pontas e paredes com luzes lá dentro. Abaixo de 40 m é só uma passagem: sem bocas */
  const tunObj = (G, near) => { const D = window.__fsdData, L = (D.roads || []).filter(r => r.pts && r.pts.length > 1 && tnl(r) && !NOBR.test(r.hw || "") && r.pts.some(p => near(p, 900))); TUN.bocas = []; if(!L.length){ if(!TUN.in) TUN.seg = []; return 0; }
    const par = L.map((_, i) => i), f = i => par[i] === i ? i : (par[i] = f(par[i])), N = new Map(), len = new Map();
    L.forEach((r, i) => [r.pts[0], r.pts[r.pts.length - 1]].forEach((p, e) => { const k = nKey(p); if(!N.has(k)) N.set(k, []); const q = N.get(k); if(q.length) par[f(i)] = f(q[0][0]); q.push([i, e]); }));
    const P = L.map(r => r.pts.map(p => mx(p[0], p[1]))); P.forEach((q, i) => { let l = 0; for(let j = 1; j < q.length; j++) l += Math.hypot(q[j].x - q[j - 1].x, q[j].z - q[j - 1].z); len.set(f(i), (len.get(f(i)) || 0) + l); });
    const longo = i => len.get(f(i)) >= 40; L.forEach((r, i) => { r.tg = longo(i) ? 1 : 0; });
    const boca = [], sai = [];
    N.forEach((q, k) => { if(q.length !== 1) return; const [i, e] = q[0]; if(!longo(i)) return; const p = P[i], a = e ? p[p.length - 1] : p[0]; let b = null; for(let j = 1; j < p.length; j++){ const c = e ? p[p.length - 1 - j] : p[j]; if(Math.hypot(c.x - a.x, c.z - a.z) > 3 || j === p.length - 1){ b = c; break; } }
      const l = Math.hypot(a.x - b.x, a.z - b.z) || 1, ux = (a.x - b.x) / l, uz = (a.z - b.z) / l, hw = DWf(L[i]) / 2 + .5, an = Math.atan2(ux, uz);
      boca.push({x:a.x, z:a.z, ux, uz, hw, r:L[i], fim:e, k, v:0}); sai.push({x:a.x + ux * .4, z:a.z + uz * .4, w:hw * 2, an, ll:e ? L[i].pts[L[i].pts.length - 1] : L[i].pts[0]}); });
    TUN.bocas = boca;   /* v862: as bocas são desenhadas com as pontes, já à altura certa */
    tunDentro(L.map((r, i) => ({r, p:P[i]})).filter((_, i) => longo(i)), sai).catch(e => log("vista 3D: interior do túnel falhou", {e:String(e).slice(0, 90)}));
    return boca.length; };
  /* v839: o interior é uma cena à parte, desenhada em vez do mapa: chão, paredes, luzes e linha do percurso seguem uma inclinação direita entre as duas
     bocas (antes o carro e a estrada subiam e desciam o monte que está por cima). Mesma conta das pontes: pontas à altura do terreno, junções à média
     pesada dos troços vizinhos. Se uma ponta ainda não estiver descarregada não se sobe para o cimo do monte: a inclinação fica limitada a 6 % */
  const tunDentro = async (W, sai) => { const po = PO, rl = RLF(), tk = TUN.tk = (TUN.tk || 0) + 1;
    if(rl) await Promise.race([Promise.all(W.map(({r}) => Promise.all([r.pts[0], r.pts[r.pts.length - 1]].map(q => { const t = tXY(q[0], q[1]); return demLoad(Math.floor(t[0]), Math.floor(t[1])); })))), new Promise(k => setTimeout(k, 6000))]);
    if(tk !== TUN.tk || po !== PO) return;
    const N = new Map(), no = q => { const k = nKey(q); let n = N.get(k); if(!n){ const h = rl ? elevRaw(q[0], q[1]) : 0; N.set(k, n = {h, ok:h != null, e:[]}); } return n; }, E = W.map(({r, p}) => { const cum = [0]; for(let i = 1; i < p.length; i++) cum.push(cum[i - 1] + Math.hypot(p[i].x - p[i - 1].x, p[i].z - p[i - 1].z)); const a = no(r.pts[0]), b = no(r.pts[r.pts.length - 1]), L = cum[cum.length - 1]; a.e.push([b, L]); b.e.push([a, L]); return {r, p, cum, L, a, b}; }).filter(e => e.L > .5);
    const ns = [...N.values()], kn = ns.filter(n => n.ok), h0 = kn.length ? kn.reduce((q, n) => q + n.h, 0) / kn.length : 0; ns.forEach(n => { n.fix = n.e.length < 2 && n.ok; if(!n.ok) n.h = h0; });
    for(let k = 0; k < 400; k++){ let mv = 0; ns.forEach(n => { if(n.fix) return; let a = 0, w = 0; n.e.forEach(([m, l]) => { if(m === n) return; const q = 1 / Math.max(1, l); a += m.h * q; w += q; }); if(!w) return; const h = a / w; mv = Math.max(mv, Math.abs(h - n.h)); n.h = h; }); if(mv < .01) break; }
    for(let k = 0; k < 40; k++){ let mv = 0; E.forEach(({a, b, L}) => { const M = .06 * L, d = b.h - a.h; if(Math.abs(d) > M + .01){ mv = 1; if(d > 0) b.h = a.h + M; else a.h = b.h + M; } }); if(!mv) break; }
    const G = new T.Group(), chao = [], uv = [], wall = [], topo = [], luz = [], marca = [], seg = [], q4 = (A, a, b, c, d) => A.push(...a, ...b, ...c, ...a, ...c, ...d);
    E.forEach(({r, p, cum, L, a, b}) => { const w = DWf(r) / 2 + .35, n = p.map((_, j) => { const u = p[Math.max(0, j - 1)], v = p[Math.min(p.length - 1, j + 1)], l = Math.hypot(v.x - u.x, v.z - u.z) || 1; return [-(v.z - u.z) / l, (v.x - u.x) / l]; }), Y = cum.map(c => a.h + (b.h - a.h) * c / L), lanes = r.lanes || 0, off = []; if(lanes > 1) for(let j = 1; j < lanes; j++) off.push(j * 2 * w / lanes - w); else if(!r.oneway) off.push(0);
      const at = (j, t, o, y) => { const k = j - 1, ex = n[k][0] + (n[j][0] - n[k][0]) * t, ez = n[k][1] + (n[j][1] - n[k][1]) * t; return [p[k].x + (p[j].x - p[k].x) * t + ex * o, Y[k] + (Y[j] - Y[k]) * t + y, p[k].z + (p[j].z - p[k].z) * t + ez * o]; };
      for(let j = 1; j < p.length; j++){ const l = cum[j] - cum[j - 1]; if(l < .05) continue; const u0 = cum[j - 1] / (2 * w), u1 = cum[j] / (2 * w); q4(chao, at(j, 0, w, 0), at(j, 1, w, 0), at(j, 1, -w, 0), at(j, 0, -w, 0)); uv.push(u0, 1, u1, 1, u1, 0, u0, 1, u1, 0, u0, 0);
        for(const sd of [w, -w]){ const e = sd - Math.sign(sd) * .6; q4(marca, at(j, 0, e - .08, .03), at(j, 1, e - .08, .03), at(j, 1, e + .08, .03), at(j, 0, e + .08, .03)); q4(wall, at(j, 0, sd, 0), at(j, 1, sd, 0), at(j, 1, sd, 2.6), at(j, 0, sd, 2.6)); const f = sd + Math.sign(sd) * .9; q4(topo, at(j, 0, sd, 2.6), at(j, 1, sd, 2.6), at(j, 1, f, 2.6), at(j, 0, f, 2.6)); }
        for(let d = Math.ceil(cum[j - 1] / 10) * 10; d < cum[j]; d += 10){ const t0 = (d - cum[j - 1]) / l, t1 = Math.min(1, t0 + 4 / l), t2 = Math.min(1, t0 + 2.6 / l); off.forEach(o => q4(marca, at(j, t0, o - .09, .03), at(j, t1, o - .09, .03), at(j, t1, o + .09, .03), at(j, t0, o + .09, .03)));
          for(const sd of [w, -w]){ const o = sd + Math.sign(sd) * .15, f = sd + Math.sign(sd) * .6; q4(luz, at(j, t0, o, 2.66), at(j, t2, o, 2.66), at(j, t2, f, 2.66), at(j, t0, f, 2.66)); } }
        seg.push({ax:p[j - 1].x, az:p[j - 1].z, ux:(p[j].x - p[j - 1].x) / l, uz:(p[j].z - p[j - 1].z) / l, l, ya:Y[j - 1], yb:Y[j], w}); } });
    const cor = h => new T.Color(h).convertSRGBToLinear(), mk = (A, mat, U) => { if(!A.length) return; const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(A, 3)); if(U) g.setAttribute("uv", new T.Float32BufferAttribute(U, 2)); const m = new T.Mesh(g, mat); m.frustumCulled = false; G.add(m); return m; };
    mk(chao, new T.MeshBasicMaterial({map:asphTex("night"), side:T.DoubleSide}), uv); mk(marca, new T.MeshBasicMaterial({color:cor(0xe8ecf0), side:T.DoubleSide, polygonOffset:true, polygonOffsetFactor:-2, polygonOffsetUnits:-2}));
    mk(wall, new T.MeshBasicMaterial({color:cor(0x59616a), side:T.DoubleSide, transparent:true, opacity:.6, depthWrite:false})); mk(topo, new T.MeshBasicMaterial({color:cor(0x6a727b), side:T.DoubleSide})); mk(luz, new T.MeshBasicMaterial({color:cor(0xffd890), side:T.DoubleSide}));
    const S = sai.map(o => { const n = N.get(nKey(o.ll)); if(!n) return null; const m = new T.Mesh(new T.PlaneGeometry(o.w, 5.4), new T.MeshBasicMaterial({color:cor(th === "night" ? 0x27313d : 0xe6f0f8), side:T.DoubleSide})); m.position.set(o.x, n.h + 2.7, o.z); m.rotation.y = o.an; m.frustumCulled = false; G.add(m); return m; }).filter(Boolean);
    if(!TUN.scene){ TUN.scene = new T.Scene(); TUN.root = new T.Group(); TUN.root.scale.z = -1; TUN.scene.add(TUN.root); }
    if(TUN.g){ TUN.root.remove(TUN.g); TUN.g.traverse(o => { if(o.geometry) o.geometry.dispose(); }); } TUN.g = G; TUN.sai = S; TUN.seg = seg; TUN.root.add(G); if(TUN.in) setRoute(true);
    if(rl && E.length){ const T0 = W.reduce((m, {r}) => r.pts.reduce((q, x) => { const h = elevRaw(x[0], x[1]); return h == null ? q : Math.max(q, h); }, m), -1e9), hs = ns.map(n => n.h); log("vista 3D: interior dos túneis", {metros:Math.round(E.reduce((q, e) => q + e.L, 0)), alturas:[Math.round(Math.min(...hs)), Math.round(Math.max(...hs))], monte:Math.round(T0)}); } };
  /* altura do chão do túnel neste ponto (mesmo rumo, se dado); null fora dele */
  const tunAlt = (x, z, hx, hz) => { let h = null, bd = 1e9; for(const g of TUN.seg){ const t = ((x - g.ax) * g.ux + (z - g.az) * g.uz) / g.l, m = 2 / g.l; if(t < -m || t > 1 + m) continue; const d = Math.abs((x - g.ax) * -g.uz + (z - g.az) * g.ux); if(d > g.w + 1 || d >= bd || (hx != null && Math.abs(hx * g.ux + hz * g.uz) < .8)) continue; bd = d; h = g.ya + (g.yb - g.ya) * Math.max(0, Math.min(1, t)); } return h; };
  /* desenha o interior: apaga o mapa que já lá está e usa a mesma câmara. As alturas são relativas ao carro, que fica sempre à altura que a câmara está a seguir */
  const tunDesenha = (gl, M) => { const q = mx(carLL.lat, carLL.lng), hr = carHd * Math.PI / 180; let y = tunAlt(q.x, q.z, Math.sin(hr), -Math.cos(hr)); if(y == null) y = TUN.y || 0; TUN.y = y; const po = ML.MercatorCoordinate.fromLngLat([PO.lon, PO.lat], 0), ps = po.meterInMercatorCoordinateUnits();
    TUN.sai.forEach(m => { m.visible = (m.position.x + TUN.g.position.x - q.x) * Math.sin(hr) - (m.position.z + TUN.g.position.z - q.z) * Math.cos(hr) > 8; });   /* a luz da saída só se vê à frente */
    gl.clearColor(.03, .04, .052, 1); gl.clearDepth(1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    car.cam.projectionMatrix = M.clone().multiply(new T.Matrix4().makeTranslation(po.x, po.y, (tunBase() - y) * ps).multiply(new T.Matrix4().makeScale(ps, ps, ps)).multiply(new T.Matrix4().makeRotationX(Math.PI / 2))); car.rend.render(TUN.scene, car.cam); };
  const tunBase = () => RLF() ? map.transform.elevation || 0 : 0;
  /* o carro está dentro de um túnel? Rua mais perto (≤ 8 m) com o mesmo rumo; com uma rua por cima, fica como estava */
  const tunVe = () => { if(!carLL) return; const G = segGrid(); let best = null; if(G){ const la = carLL.lat, lo = carLL.lng, kx = KX(la), hr = carHd * Math.PI / 180, L = G.get(Math.floor(la / SGC) + "," + Math.floor(lo / SGC)) || [];
      for(const [a, b, r] of L){ const ax = (a[1] - lo) * kx, ay = (a[0] - la) * KY, dx = (b[1] - a[1]) * kx, dy = (b[0] - a[0]) * KY, L2 = dx * dx + dy * dy; if(!L2 || Math.abs(dx * Math.sin(hr) + dy * Math.cos(hr)) / Math.sqrt(L2) < .85) continue;
        const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L2)), d = Math.hypot(ax + dx * t, ay + dy * t), v = !!(tnl(r) && r.tg); if(d > Math.max(8, DWf(r) / 2)) continue; const e = d + (v !== TUN.in ? 1.5 : 0); if(!best || e < best.e) best = {e, v}; } }
    const v = !!(best && best.v && TUN.seg.length); if(v !== TUN.in) tunLiga(v); };
  const tunLiga = v => { TUN.in = v; SUN.upd = 1; try{ skyFx.key = ""; skyDraw(); setRoute(true); map.triggerRepaint(); }catch(e){} log("vista 3D: " + (v ? "entrou no túnel" : "saiu do túnel"), {}); };

  /* ---------- carro (three.js numa camada própria do mapa) ---------- */
  const camY = dt => { if(!RLF() || TUN.in){ CAMY.y = null; return ""; } const h = carAlt(); CAMY.y = CAMY.y == null || Math.abs(h - CAMY.y) > 40 ? h : CAMY.y + (h - CAMY.y) * Math.min(1, dt / 260); if(Math.abs(h - CAMY.y) < .03) CAMY.y = h; return "|" + CAMY.y.toFixed(2); };
  const LANE = 2.3;   /* centro da faixa da direita */
  const PAINT = {branco:0xf2f2f2, preto:0x15171a, cinzento:0x6c7178, prata:0xb9bec4, azul:0x1f4f9c, vermelho:0xa3121a, verde:0x1f5e3b, amarelo:0xd9b21a, laranja:0xd8661c};
  let carKey = "", carLL = null, carHd = 0;
  const car = {scene:null, cam:null, rend:null, obj:null, st:0};
  const buildCar = () => { if(!car.scene) return; const key = (cfg.carColor || "") + th + car.st; if(key === carKey) return; carKey = key;
    if(car.obj){ car.root.remove(car.obj); car.obj = null; }
    const color = PAINT[cfg.carColor || "branco"] || PAINT.branco;
    if(car.st === 2 && car.glb){ const o = car.glb.clone(true);
      o.traverse(m => { if(!m.isMesh) return; const ms = Array.isArray(m.material) ? m.material : [m.material];
        /* v791: materiais como um carro real — pintura com verniz (clearcoat) e reflexos de estúdio, vidros fumados espelhados, jantes metálicas, pneus mate */
        const EI = th === "night" ? .3 : 1, metal = /prata|cinzento|azul|vermelho|verde|laranja|amarelo/.test(cfg.carColor || "branco");
        m.material = ms.map(x => { const c = /glass/.test(x.name) ? new T.MeshStandardMaterial({name:x.name, side:T.DoubleSide}) : x.clone(); if(car.env && "envMap" in c){ c.envMap = car.env; c.envMapIntensity = EI; }
          if(/glass/.test(x.name)){ c.color = new T.Color(0x020304); if("transmission" in c) c.transmission = 0; c.transparent = false; c.opacity = 1; c.polygonOffset = true; c.polygonOffsetFactor = -1; c.polygonOffsetUnits = -4; c.roughness = .14; c.metalness = 0; if(car.env2){ c.envMap = car.env2[th === "night" ? 1 : 0]; } c.envMapIntensity = th === "night" ? .8 : 1.5; if("ior" in c) c.ior = 1.75; }
          else if(x.name === "exterior_paint"){ c.color = new T.Color(color); c.metalness = metal ? .55 : 0; c.roughness = metal ? .32 : .42; if("clearcoat" in c){ c.clearcoat = 1; c.clearcoatRoughness = .04; } }
          else if(x.name === "wheel_finish"){ c.color = new T.Color(0x9ba0a7); c.metalness = .85; c.roughness = .32; c.envMapIntensity = EI * 1.1; }
          else if(x.name === "tire_rubber"){ c.color = new T.Color(0x0e0f11); c.metalness = 0; c.roughness = .92; c.envMapIntensity = .2; }
          else if(x.name === "satin_trim"){ c.color = new T.Color(0x08090a); c.metalness = .1; c.roughness = .3; c.envMapIntensity = EI * .35; }
          else if(x.name === "preto"){ c.color = new T.Color(0x000000); c.metalness = 0; c.roughness = 1; c.envMapIntensity = 0; }   /* v844: o que fica por baixo dos vidros do tejadilho */
          else if(x.name === "reflector"){ c.color = new T.Color(0x1c0406); if(c.emissive) c.emissive.set(0x000000); c.envMapIntensity = EI * .25; c.roughness = .7; c.metalness = .1; }   /* v843: refletor de baixo, vermelho escuro (parecia uma faixa acesa) */
          else if(x.name === "tail_housing"){ c.color = new T.Color(0x5a070c); if(c.emissive){ c.emissive.set(0xff1420); c.emissiveIntensity = th === "night" ? .9 : .28; } c.roughness = .25; c.metalness = 0; c.envMapIntensity = EI * .4; }
          if(/taillight_led|headlight_led|signature_led/.test(x.name) && "emissiveIntensity" in c) c.emissiveIntensity = th === "night" ? 3 : 1.2;
          return c; }); if(m.material.length === 1) m.material = m.material[0]; });
      car.obj = o; }
    else { const g = new T.Group(), body = new T.Mesh(new T.BoxGeometry(1.92, .9, 4.6), new T.MeshStandardMaterial({color, metalness:.1, roughness:.4, envMap:car.env || null})); body.position.y = .75; g.add(body);
      const top = new T.Mesh(new T.BoxGeometry(1.6, .6, 2.6), new T.MeshStandardMaterial({color:0x0a1016, roughness:.1, metalness:.3})); top.position.set(0, 1.45, .2); g.add(top); car.obj = g; }
    /* sombra suave por baixo do carro (assenta-o na estrada) */
    try{ if(!car.shTex){ const c = document.createElement("canvas"); c.width = 128; c.height = 256; const g = c.getContext("2d"); /* v843: sombra com a forma do carro, de bordos suaves */ g.filter = "blur(11px)"; g.fillStyle = "rgba(0,0,0,.9)"; g.beginPath(); g.moveTo(44, 28); g.arcTo(106, 28, 106, 228, 22); g.arcTo(106, 228, 22, 228, 22); g.arcTo(22, 228, 22, 28, 22); g.arcTo(22, 28, 106, 28, 22); g.fill(); car.shTex = new T.CanvasTexture(c); }
      const sh = new T.Mesh(new T.PlaneGeometry(2.95, 5.9), new T.MeshBasicMaterial({map:car.shTex, transparent:true, depthWrite:false, side:T.DoubleSide, polygonOffset:true, polygonOffsetFactor:-6, polygonOffsetUnits:-6, opacity:th === "night" ? .85 : .75})); sh.rotation.x = -Math.PI / 2; sh.position.y = .05; sh.renderOrder = -1; car.obj.add(sh); }catch(e){}
    /* v789: de noite, a luz dos faróis no chão à frente do carro */
    try{ if(th === "night"){ if(!car.hlTex){ const c = document.createElement("canvas"); c.width = 64; c.height = 128; const g = c.getContext("2d");
          for(let y = 0; y < 128; y++){ const f = y / 128, half = 6 + f * 26, a = .55 * (1 - f) * (1 - f); const gr = g.createLinearGradient(32 - half, 0, 32 + half, 0); gr.addColorStop(0, "rgba(255,244,214,0)"); gr.addColorStop(.5, `rgba(255,244,214,${a})`); gr.addColorStop(1, "rgba(255,244,214,0)"); g.fillStyle = gr; g.fillRect(0, 127 - y, 64, 1); }
          car.hlTex = new T.CanvasTexture(c); }
        const hl = new T.Mesh(new T.PlaneGeometry(8.5, 24), new T.MeshBasicMaterial({map:car.hlTex, transparent:true, depthWrite:false, blending:T.AdditiveBlending}));
        hl.rotation.x = -Math.PI / 2; hl.position.set(0, .05, -2.3 - 12); car.obj.add(hl); } }catch(e){}
    /* v792: rodas, luzes de travagem e piscas */
    car.wh = []; car.tl = []; car.sig = {L:[], R:[]};
    try{ car.obj.traverse(o => { if(o.userData && o.userData.wheel) car.wh.push(o); if(o.isMesh){ (Array.isArray(o.material) ? o.material : [o.material]).forEach(x => { if(x.name === "taillight_led" && "emissiveIntensity" in x){ x.userData.e0 = x.emissiveIntensity; car.tl.push(x); } }); } });
      const bb = car.obj.userData.bb || {x0:-.96, x1:.96, y0:0, y1:1.6, z0:-2.35, z1:2.35};
      if(!car.sgTex){ const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d"), gr = g.createRadialGradient(32, 32, 2, 32, 32, 31); gr.addColorStop(0, "rgba(255,190,60,1)"); gr.addColorStop(.3, "rgba(255,150,20,.6)"); gr.addColorStop(1, "rgba(255,120,0,0)"); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); car.sgTex = new T.CanvasTexture(c); }
      const sm = new T.SpriteMaterial({map:car.sgTex, transparent:true, depthWrite:false, depthTest:false, toneMapped:false});
      [[bb.z0 + .25, bb.y0 + (bb.y1 - bb.y0) * .45], [bb.z1 - .2, bb.y0 + (bb.y1 - bb.y0) * .6]].forEach(([z, y]) => [-1, 1].forEach(sd => {   /* frente é −z; direita é +x */
        const sp = new T.Sprite(sm); sp.scale.set(.9, .9, 1); sp.position.set(sd > 0 ? bb.x1 - .12 : bb.x0 + .12, y, z); sp.visible = false; car.obj.add(sp); car.sig[sd > 0 ? "R" : "L"].push(sp); })); }catch(e){}
    try{ const n = th === "night"; car.hemi.intensity = n ? .16 : .3; car.key.intensity = n ? .2 : .82; car.rim.intensity = n ? .5 : .35; }catch(e){}
    car.root.add(car.obj); };
  /* v792: junta as ~90 peças do Model Y numa por material (≈ 10 desenhos por imagem em vez de ~100) e separa as 4 rodas para poderem girar */
  const mergeCar = sc => { sc.updateMatrixWorld(true); const meshes = []; sc.traverse(o => { if(o.isMesh) meshes.push(o); });
    const box = m => new T.Box3().setFromObject(m), BB = new T.Box3(); meshes.forEach(m => BB.union(box(m)));
    const cx = (BB.min.x + BB.max.x) / 2, cz = (BB.min.z + BB.max.z) / 2, corner = c => (c.x > cx ? 1 : 0) + (c.z > cz ? 2 : 0);
    const wb = [0, 1, 2, 3].map(() => new T.Box3());
    meshes.forEach(m => { if(!Array.isArray(m.material) && m.material.name === "tire_rubber"){ const b = box(m); wb[corner(b.getCenter(new T.Vector3()))].union(b); } });
    const okW = wb.every(b => !b.isEmpty()), wc = wb.map(b => b.getCenter(new T.Vector3()));
    const bucket = new Map(), keep = []; let tri0 = 0, tri1 = 0;
    meshes.forEach(m => { if(Array.isArray(m.material) || !m.geometry.attributes.position || !m.geometry.attributes.normal){ keep.push(m); return; }
      let k = "b"; if(okW && !/paint|glass|led|reflector|tail/.test(m.material.name)){ const b = box(m), c = corner(b.getCenter(new T.Vector3())), e = wb[c].clone().expandByScalar(.03); if(e.containsBox(b)) k = "w" + c; }
      const key = k + "|" + m.material.name; if(!bucket.has(key)) bucket.set(key, []); bucket.get(key).push(m); });
    const out = new T.Group(), wheels = [0, 1, 2, 3].map(i => { const g = new T.Group(); g.position.copy(wc[i]); g.userData.wheel = 1; return g; });
    const nm = new T.Matrix3(), v = new T.Vector3();
    bucket.forEach((list, key) => { let nv = 0, ni = 0; list.forEach(m => { const g = m.geometry; nv += g.attributes.position.count; ni += g.index ? g.index.count : g.attributes.position.count; });
      let P = new Float32Array(nv * 3), N = new Float32Array(nv * 3); let I = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni), ov = 0, oi = 0;
      const wi = key[0] === "w" ? +key[1] : -1, off = wi >= 0 ? wc[wi] : null;
      list.forEach(m => { const g = m.geometry, pa = g.attributes.position, na = g.attributes.normal; nm.getNormalMatrix(m.matrixWorld);
        for(let i = 0; i < pa.count; i++){ v.fromBufferAttribute(pa, i).applyMatrix4(m.matrixWorld); if(off) v.sub(off); P[(ov + i) * 3] = v.x; P[(ov + i) * 3 + 1] = v.y; P[(ov + i) * 3 + 2] = v.z;
          v.fromBufferAttribute(na, i).applyMatrix3(nm).normalize(); N[(ov + i) * 3] = v.x; N[(ov + i) * 3 + 1] = v.y; N[(ov + i) * 3 + 2] = v.z; }
        if(g.index) for(let i = 0; i < g.index.count; i++) I[oi + i] = g.index.getX(i) + ov; else for(let i = 0; i < pa.count; i++) I[oi + i] = i + ov;
        oi += g.index ? g.index.count : pa.count; ov += pa.count; });
      /* v844: pneu redondo feito aqui (640 triângulos em vez de milhares de rasto que não se vê) */
      if(wi >= 0 && /tire/.test(key)){ let R = 0, w = 0; for(let i = 0; i < nv; i++){ R = Math.max(R, Math.hypot(P[i * 3 + 1], P[i * 3 + 2])); w = Math.max(w, Math.abs(P[i * 3])); }
        const pf = [[-.9, .74], [-1, .84], [-.97, .95], [-.78, 1], [.78, 1], [.97, .95], [1, .84], [.9, .74]].map(([a, b]) => [a * w, b * R]), nn = pf.map((_, i) => { const a = pf[Math.max(0, i - 1)], b = pf[Math.min(7, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l]; }), K = 44, p = [], q = [], t = [];
        for(let k = 0; k <= K; k++){ const a = k / K * 2 * Math.PI, c = Math.cos(a), s = Math.sin(a); pf.forEach(([x, r], j) => { p.push(x, r * c, r * s); q.push(nn[j][0], nn[j][1] * c, nn[j][1] * s); if(k < K && j < 7){ const o = k * 8 + j; t.push(o, o + 1, o + 8, o + 1, o + 9, o + 8); } }); }
        P = new Float32Array(p); N = new Float32Array(q); I = new Uint16Array(t); nv = p.length / 3; ni = t.length; }
      tri0 += ni / 3; tri1 += ni / 3;   /* v843: o modelo já vem simplificado de origem (superfícies lisas, sem buracos nas juntas) */
      if(/glass/.test(key)) for(let i = 0; i < nv; i++) if(P[i * 3 + 1] > 1 && Math.abs(P[i * 3]) < .67){ const x = P[i * 3] * .25, z = (P[i * 3 + 2] - .5) * .25, l = Math.hypot(x, 1, z); N[i * 3] = x / l; N[i * 3 + 1] = 1 / l; N[i * 3 + 2] = z / l; }   /* v844: tejadilho e vidros da frente e de trás com uma curvatura lisa (viam-se riscos e cantos brancos) */
      if(/glass/.test(key)) for(let i = 0; i < nv * 3; i++) P[i] += N[i] * .007;   /* v845: 7 mm para fora — no telemóvel os vidros misturavam-se com os aros e ficavam recortados */
      /* o mapa é espelhado: a ordem dos vértices tem de ser contrária à normal; os triângulos que vinham ao contrário apareciam brancos ou pretos */
      for(let i = 0; i < ni; i += 3){ const a = I[i] * 3, b = I[i + 1] * 3, c = I[i + 2] * 3, ax = P[b] - P[a], ay = P[b + 1] - P[a + 1], az = P[b + 2] - P[a + 2], bx = P[c] - P[a], by = P[c + 1] - P[a + 1], bz = P[c + 2] - P[a + 2]; if((ay * bz - az * by) * (N[a] + N[b] + N[c]) + (az * bx - ax * bz) * (N[a + 1] + N[b + 1] + N[c + 1]) + (ax * by - ay * bx) * (N[a + 2] + N[b + 2] + N[c + 2]) > 0){ const q = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = q; } }
      const G = new T.BufferGeometry(); G.setAttribute("position", new T.BufferAttribute(P, 3)); G.setAttribute("normal", new T.BufferAttribute(N, 3)); G.setIndex(new T.BufferAttribute(I, 1));
      G.computeBoundingSphere(); const M = new T.Mesh(G, list[0].material); (wi >= 0 ? wheels[wi] : out).add(M); });
    keep.forEach(m => { const c = m.clone(); c.applyMatrix4(m.matrixWorld); out.add(c); });
    if(okW) wheels.forEach(w => out.add(w));
    out.userData.bb = {x0:BB.min.x, x1:BB.max.x, y0:BB.min.y, y1:BB.max.y, z0:BB.min.z, z1:BB.max.z};
    log("vista 3D: carro otimizado", {pecas:meshes.length, desenhos:bucket.size + keep.length, rodas:okW ? 4 : 0, triangulos:Math.round(tri0), para:Math.round(tri1)}); return out; };
  const loadGLB = () => { if(car.st || (cfg.carShape || "tesla") !== "tesla") return; car.st = 1;
    const add = (src, cb) => { if(src === "gltfloader.js" && window.GLTFLoader) return cb(); if(src === "meshopt_decoder.js" && window.MeshoptDecoder) return cb(); const sc = document.createElement("script"); sc.src = src + "?v=r149"; sc.onload = cb; sc.onerror = () => { car.st = 3; carKey = ""; }; document.head.appendChild(sc); };
    add("meshopt_decoder.js", () => add("gltfloader.js", () => { try{ const ld = new window.GLTFLoader(); ld.setMeshoptDecoder(window.MeshoptDecoder);
      Promise.resolve().then(() => ld.load("models/juniper-m.glb?v=844", g => { const sc = g.scene, drop = []; sc.traverse(o => { if(/^(wheel_sport|performance_spoiler|cabin|seat|steering)$/.test(o.name) || (o.isMesh && !Array.isArray(o.material) && /^(interior_leather|brake_caliper|brake_rotor)$/.test(o.material.name))) drop.push(o); });   /* v791: sem interior nem travões (não se veem) — menos triângulos */ drop.forEach(o => o.parent && o.parent.remove(o));
        try{ car.glb = mergeCar(sc); }catch(e){ car.glb = sc; log("vista 3D: juntar peças do carro falhou", {e:String(e).slice(0, 80)}); } car.st = 2; carKey = ""; log("vista 3D: Model Y 3D carregado"); map && map.triggerRepaint(); }, undefined, () => { car.st = 3; carKey = ""; log("vista 3D: Model Y 3D falhou"); })); }catch(e){ car.st = 3; carKey = ""; } })); };
  /* ---------- objetos 3D à volta: árvores, semáforos, sinais STOP, passadeiras e ilhas das rotundas (dados OpenStreetMap via box/Overpass) ---------- */
  let propKey = "", PO = null; const props = {scene:null, g:null};
  const mx = (la, lo) => ({x:(lo - PO.lon) * MGR * Math.cos(PO.lat * Math.PI / 180), z:-(la - PO.lat) * MGR});
  /* ---------- v801: moradias e prédios em 3D a sério (three.js), a partir das plantas completas do OpenStreetMap ----------
     Moradias: 2 pisos, paredes de reboco com janelas à escala, beiral e telhado de quatro águas em telha (ou cobertura plana com platibanda nas modernas).
     Prédios: rés-do-chão de lojas (nalguns), andares com varandas salientes e guardas de vidro, platibanda, cobertura em terraço e casa das máquinas.
     As texturas repetem-se ao metro (as janelas não esticam). Os edifícios do mapa vetorial que ficam por baixo destes são escondidos. */
  const H3 = {tex:{}, th:"", ids:new Set(), polys:[], n:0, grid:null};
  /* v841: por cima do desenho da fachada: grão e manchas do reboco, escorridos da chuva debaixo da cornija e salpicos junto ao chão */
  const suja = (c, forte) => { const g = c.getContext("2d"), W2 = c.width, H2 = c.height; if(!BT.reboco) return c; g.globalCompositeOperation = "multiply"; g.fillStyle = g.createPattern(BT.reboco, "repeat"); g.fillRect(0, 0, W2, H2); if(forte) g.fillRect(0, 0, W2, H2);
    for(let i = 0; i < (forte ? 26 : 0); i++){ const x = Math.random() * W2, l = H2 * (.06 + Math.random() * .22), w = 1 + Math.random() * 5, gr = g.createLinearGradient(0, 0, 0, l), a = .05 + Math.random() * .08; gr.addColorStop(0, `rgba(92,84,70,${a})`); gr.addColorStop(1, "rgba(92,84,70,0)"); g.fillStyle = gr; g.fillRect(x, H2 * .04, w, l); }
    const b = g.createLinearGradient(0, H2 * .93, 0, H2); b.addColorStop(0, "rgba(110,98,78,0)"); b.addColorStop(1, "rgba(110,98,78,.3)"); if(forte){ g.fillStyle = b; g.fillRect(0, H2 * .93, W2, H2 * .07); } g.globalCompositeOperation = "source-over"; return c; };
  /* v847: materiais das moradias modernas — reboco liso, ripado de madeira, painel antracite, vãos envidraçados de caixilho preto, porta, portão de garagem, telha plana cinzenta e painéis solares */
  const texMod = (k, n) => { const c = document.createElement("canvas"), W2 = c.width = k === "mvid" || k === "mvidL" || k === "mgar" ? 512 : 256, H2 = c.height = 256, g = c.getContext("2d"), R = (x, y, w, h, f) => { g.fillStyle = f; g.fillRect(x, y, w, h); };
    const grao = (q, a) => { for(let i = 0; i < q; i++) R(Math.random() * W2, Math.random() * H2, 2, 2, Math.random() > .5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`); };
    const foto = {mreb:"reboco", mfx:"reboco", mrip:"madeira", mped:"pedra", mbet:"betao", telg:"ardosia"}[k]; if(foto && BT[foto]){ c.width = c.height = 512; g.drawImage(BT[foto], 0, 0, 512, 512); if(k === "mbet") [[.14, .14], [.36, .14], [.14, .36], [.36, .36]].forEach(([x, y]) => [0, .5].forEach(a => [0, .5].forEach(b => { g.fillStyle = "rgba(40,40,40,.5)"; g.beginPath(); g.arc((x + a) * 512, (y + b) * 512, 4, 0, 7); g.fill(); })));
      if(n){ g.globalCompositeOperation = "multiply"; g.fillStyle = /^m(reb|fx)$/.test(k) ? "#5a5e66" : NOITE; g.fillRect(0, 0, 512, 512); } return c; }
    if(k === "chapa" || k === "chapT"){ const tl = k === "chapT", p = tl ? 42.667 : 21.333; R(0, 0, W2, H2, n ? "#50545a" : "#e6e8ea"); for(let x = 0; x < W2; x += p){ const G = g.createLinearGradient(x, 0, x + p, 0); (tl ? [[0, 0], [.1, .42], [.2, 0], [.3, .1], [1, .02]] : [[0, .34], [.18, .06], [.5, 0], [.72, .1], [.86, .3], [1, .34]]).forEach(([q, a]) => G.addColorStop(q, `rgba(20,26,34,${a})`)); g.fillStyle = G; g.fillRect(x, 0, p, H2); R(x + p * (tl ? .24 : .32), 0, 1.4, H2, "rgba(255,255,255,.5)"); }
      for(let i = 0; i < 30; i++){ const x = Math.random() * W2, y = Math.random() * H2, l = 20 + Math.random() * 90, G = g.createLinearGradient(0, y, 0, y + l), a = tl ? .1 : .055; G.addColorStop(0, `rgba(${tl ? "96,72,50" : "70,66,58"},${a})`); G.addColorStop(1, "rgba(80,70,60,0)"); g.fillStyle = G; g.fillRect(x, y, 2 + Math.random() * 7, l); } R(0, 0, W2, 2, "rgba(0,0,0,.3)"); R(0, 2, W2, 1, "rgba(255,255,255,.4)"); if(tl) for(let x = p * .15; x < W2; x += p) [64, 192].forEach(y => R(x - 1, y, 3, 3, "rgba(30,34,40,.6)")); grao(900, .02); return c; }
    if(k === "mreb" || k === "mfx"){ R(0, 0, W2, H2, n ? "#565a61" : "#ffffff"); grao(1500, .018); }
    else if(k === "mrip"){ R(0, 0, W2, H2, n ? "#1c130c" : "#6d4a2e"); for(let x = 0; x < W2; x += 16){ const l = Math.random() * 10; R(x + 2, 0, 12, H2, n ? `hsl(26,38%,${11 + l / 3}%)` : `hsl(27,42%,${38 + l}%)`); R(x + 2, 0, 2, H2, "rgba(255,220,180,.16)"); for(let i = 0; i < 5; i++) R(x + 4 + Math.random() * 8, Math.random() * H2, 1, 30 + Math.random() * 60, "rgba(40,20,8,.18)"); } }
    else if(k === "mesc"){ R(0, 0, W2, H2, n ? "#121417" : "#43474c"); grao(900, .03); for(let y = 0; y < H2; y += 64) R(0, y, W2, 2, "rgba(0,0,0,.28)"); for(let x = 0; x < W2; x += 128) R(x, 0, 2, H2, "rgba(0,0,0,.28)"); }
    else if(k === "mped"){ R(0, 0, W2, H2, n ? "#17171a" : "#8d8577"); for(let y = 0; y < H2; y += 16) for(let x = -(y * 7 % 40); x < W2;){ const w = 26 + Math.random() * 44, l = Math.random() * 20; R(x + 1, y + 1, w - 2, 14, n ? `hsl(34,8%,${11 + l / 4}%)` : `hsl(${32 + l / 2},${10 + l / 2}%,${50 + l}%)`); R(x + 1, y + 1, w - 2, 2, "rgba(255,255,255,.12)"); x += w; } }
    else if(k === "mbet"){ R(0, 0, W2, H2, n ? "#2c2e31" : "#b3b2ae"); for(let i = 0; i < 26; i++){ const x = Math.random() * W2, y = Math.random() * H2, q = 20 + Math.random() * 50, gg = g.createRadialGradient(x, y, 0, x, y, q); gg.addColorStop(0, Math.random() > .5 ? "rgba(255,255,255,.07)" : "rgba(0,0,0,.06)"); gg.addColorStop(1, "rgba(0,0,0,0)"); R(x - q, y - q, q * 2, q * 2, gg); } grao(1200, .03); R(0, 0, W2, 2, "rgba(0,0,0,.24)"); R(0, 0, 2, H2, "rgba(0,0,0,.24)"); [[40, 40], [216, 40], [40, 216], [216, 216]].forEach(([x, y]) => { g.fillStyle = "rgba(0,0,0,.35)"; g.beginPath(); g.arc(x, y, 4, 0, 7); g.fill(); }); }
    else if(/^mjt/.test(k)){ const p = [["#2f5a41", "#234532"], ["#8a5a34", "#6d4526"], ["#e9e6df", "#c9c5bb"]][+k[3]], f = n ? "#4a4b4e" : "#f4f1ea"; R(0, 0, W2, H2, f); [16, 176].forEach(x => { R(x, 16, 64, 224, n ? "#15181a" : p[0]); for(let y = 26; y < 232; y += 12) R(x + 7, y, 50, 4, n ? "#0c0e10" : p[1]); }); R(84, 16, 88, 224, n ? (/L$/.test(k) ? "#ffcb80" : "#0c1018") : "#5d7688"); const q = g.createLinearGradient(84, 0, 172, 240); q.addColorStop(0, "rgba(200,225,240,.55)"); q.addColorStop(.6, "rgba(20,30,40,.35)"); q.addColorStop(1, "rgba(10,15,20,.5)"); if(!n) R(84, 16, 88, 224, q); R(124, 16, 8, 224, f); R(84, 90, 88, 7, f); R(84, 16, 7, 224, f); R(165, 16, 7, 224, f); }
    else if(k === "mptr"){ R(0, 0, W2, H2, n ? "#4a4b4e" : "#f0ece3"); R(26, 22, 204, 234, n ? "#1c120b" : "#6b4125"); [[46, 44, 70, 84], [140, 44, 70, 84], [46, 150, 70, 90], [140, 150, 70, 90]].forEach(([x, y, w, h]) => { R(x, y, w, h, "rgba(0,0,0,.28)"); R(x + 5, y + 5, w - 8, h - 8, n ? "#24170e" : "#7d4f2e"); }); R(126, 22, 4, 234, "rgba(0,0,0,.35)"); R(134, 140, 8, 14, "#c9b26a"); }
    else if(k === "telg"){ R(0, 0, W2, H2, n ? "#17191c" : "#565b61"); for(let y = 0; y < H2; y += 32) for(let x = (y / 32 % 2) * 21 - 42; x < W2; x += 42){ const l = Math.random() * 16; R(x + 1, y, 40, 29, n ? `hsl(214,6%,${9 + l / 5}%)` : `hsl(210,5%,${34 + l / 1.6}%)`); R(x + 1, y + 27, 40, 5, "rgba(0,0,0,.34)"); } }
    else if(k === "mgar"){ R(0, 0, W2, H2, n ? "#202328" : "#5a5f65"); for(let y = 0; y < H2; y += 51){ R(0, y, W2, 3, "rgba(0,0,0,.4)"); R(0, y + 3, W2, 2, "rgba(255,255,255,.13)"); } R(0, 0, 8, H2, "#1d2023"); R(W2 - 8, 0, 8, H2, "#1d2023"); R(0, 0, W2, 8, "#1d2023"); }
    else if(k === "mpor"){ R(0, 0, W2, H2, n ? "#23160d" : "#7a4f2d"); for(let y = 0; y < H2; y += 43) R(0, y, W2, 3, "rgba(0,0,0,.28)"); R(0, 0, 14, H2, "#1f2226"); R(W2 - 14, 0, 14, H2, "#1f2226"); R(0, 0, W2, 10, "#1f2226"); R(200, 70, 12, 130, "#c9ccd0"); }
    else if(k === "msol"){ R(0, 0, W2, H2, n ? "#05070c" : "#16243f"); for(let i = 0; i <= 256; i += 32){ R(i, 0, 1, H2, "rgba(190,210,240,.32)"); R(0, i, W2, 1, "rgba(190,210,240,.32)"); } for(let i = 0; i <= 256; i += 128){ R(i - 2, 0, 5, H2, "#b9bfc6"); R(0, i - 2, W2, 5, "#b9bfc6"); } }
    else { const lit = n && /L$/.test(k), gr = g.createLinearGradient(0, 0, W2 * .3, H2); (lit ? [[0, "#ffd998"], [.6, "#f0b765"], [1, "#a8703a"]] : n ? [[0, "#141c2a"], [1, "#07090d"]] : [[0, "#a9c8dc"], [.42, "#6f91a8"], [.6, "#46596a"], [1, "#2b3640"]]).forEach(([p, f]) => gr.addColorStop(p, f)); g.fillStyle = gr; g.fillRect(0, 0, W2, H2);
      if(!n){ g.fillStyle = "rgba(255,255,255,.13)"; g.beginPath(); g.moveTo(W2 * .12, 0); g.lineTo(W2 * .34, 0); g.lineTo(W2 * .1, H2); g.lineTo(-W2 * .12, H2); g.fill(); g.beginPath(); g.moveTo(W2 * .62, 0); g.lineTo(W2 * .7, 0); g.lineTo(W2 * .46, H2); g.lineTo(W2 * .38, H2); g.fill(); }
      const cw = W2 * .13; for(let x = 0; x < cw; x += 9){ R(x + W2 - cw, 0, 6, H2, lit ? "rgba(255,240,210,.4)" : n ? "rgba(120,130,150,.12)" : "rgba(240,238,230,.5)"); }
      const f = n ? "#0b0d10" : "#1f2327", e = 9; R(0, 0, W2, e, f); R(0, H2 - e, W2, e, f); R(0, 0, e, H2, f); R(W2 - e, 0, e, H2, f); if(/vid/.test(k)) [1, 2].forEach(i => R(W2 * i / 3 - 4, 0, 8, H2, f)); }
    return c; };
  /* v849: fachadas de prédio desenhadas em metros (largura do módulo × 2 pisos). «pr» = frente, «ps» = empena, quase cega.
     0–4 habitação moderna · 5–6 anos 70 a 90, com marquises e estores · 7–9 prédio antigo (azulejo, cantaria) · 10–11 escritórios */
  const PRW = [8.4, 7.6, 8, 7.2, 9, 8.4, 7.6, 5.6, 5.6, 5.6, 7.2, 9];
  /* as 12 fachadas vão numa única imagem (uma por baixo da outra): a placa gráfica desenha todos os prédios de uma vez */
  const FH = 341, FM = 10, texPre = (k, n) => { const lado = k[1] === "s", q = lado ? .5 : 1, c = document.createElement("canvas"); c.width = 512 * q; c.height = 4096 * q; const g = c.getContext("2d"); for(let t = 0; t < 12; t++){ g.save(); g.scale(q, q); g.beginPath(); g.rect(0, t * FH, 512, FH); g.clip(); g.translate(0, t * FH + FM); desPre(g, t, lado, n); g.restore(); } return c; };
  const desPre = (g, t, lado, n) => { const W = lado ? 7 : PRW[t]; g.scale(512 / W, (FH - 2 * FM) / 6.2); let sd = t * 77 + 13; const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
    const R = (x, y, w, h, f) => { g.fillStyle = f; g.fillRect(x, y, w, h); }, PAR = ["#f3f1ec", "#eceae5", "#d9d4ca", "#a07360", "#e4e4e2", "#e6d9bd", "#e3c3ad", "#dfe7ee", "#e8cf94", "#d3dfcf", "#39444d", "#d5d0c6"][t], esc = (h, f) => { const v = parseInt(h.slice(1), 16); return `rgb(${[v >> 16, v >> 8 & 255, v & 255].map(q => Math.round(q * f)).join(",")})`; }, N = f => n ? esc(f, .24) : f;
    R(0, -1, W, 8.2, N(PAR)); for(let i = 0; i < 700; i++) R(rnd() * W, rnd() * 6.2, .05, .05, rnd() > .5 ? "rgba(255,255,255,.05)" : "rgba(0,0,0,.045)");
    if(t === 3) for(let y = 0; y < 6.2; y += .1){ R(0, y, W, .014, "rgba(40,15,8,.28)"); }   /* tijolo à vista */
    const vid = (x, y, w, h, cx, o) => { o = o || {}; const lit = n && rnd() < .32, G = g.createLinearGradient(x, y, x + w * .4, y + h); (lit ? [[0, "#ffd998"], [1, "#c98c46"]] : n ? [[0, "#141c2a"], [1, "#07090d"]] : [[0, "#a4c2d5"], [.45, "#6c8ca2"], [1, "#303c47"]]).forEach(([p, f]) => G.addColorStop(p, f)); R(x - .06, y - .06, w + .12, h + .12, N(cx || "#26292d")); g.fillStyle = G; g.fillRect(x, y, w, h);
      if(o.est){ const e = h * o.est; R(x, y, w, e, N("#d9d5c9")); for(let q = y + .1; q < y + e; q += .11) R(x, q, w, .025, "rgba(0,0,0,.16)"); } if(o.cor) R(x, y, w * .16, h, lit ? "rgba(255,240,210,.45)" : n ? "rgba(120,130,150,.1)" : "rgba(238,236,228,.5)"); for(let i = 1; i < (o.f || 1); i++) R(x + w * i / o.f - .03, y, .06, h, N(cx || "#26292d"));
      /* v865: vão recuado na parede (sombra em cima e de lado), reflexo do prédio em frente, peitoril saliente e escorridos por baixo */
      if(!n){ if(w > .9 && h > 1){ g.fillStyle = "rgba(38,46,54,.26)"; let px = x; while(px < x + w){ const q = Math.min(x + w - px, .3 + rnd() * .6); g.fillRect(px, y + h * (.52 + rnd() * .22), q, y + h - (y + h * .6)); px += q; } g.fillStyle = "rgba(255,255,255,.2)"; g.beginPath(); g.moveTo(x + w * .55, y); g.lineTo(x + w * .72, y); g.lineTo(x + w * .4, y + h); g.lineTo(x + w * .23, y + h); g.fill(); }
        const q = g.createLinearGradient(0, y, 0, y + .3); q.addColorStop(0, "rgba(0,0,0,.5)"); q.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = q; g.fillRect(x, y, w, .3); const v = g.createLinearGradient(x, 0, x + .16, 0); v.addColorStop(0, "rgba(0,0,0,.34)"); v.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = v; g.fillRect(x, y, .16, h); }
      if(h < 1.9){ R(x - .12, y + h + .05, w + .24, .07, N("#dedad0")); R(x - .12, y + h + .12, w + .24, .05, "rgba(0,0,0,.24)"); if(!n) [x - .08, x + w - .02].forEach(px => { const l = .35 + rnd() * .5, q = g.createLinearGradient(0, y + h + .15, 0, y + h + .15 + l); q.addColorStop(0, "rgba(70,62,50,.2)"); q.addColorStop(1, "rgba(70,62,50,0)"); g.fillStyle = q; g.fillRect(px, y + h + .15, .1, l); }); } };
    const guarda = (x, y, w, vidro) => { if(vidro){ R(x, y, w, 1, n ? "rgba(90,110,130,.3)" : "rgba(196,218,230,.62)"); R(x, y - .03, w, .06, N("#c9cfd4")); } else { for(let q = x; q <= x + w; q += .16) R(q, y, .035, 1, N("#22262a")); R(x, y - .03, w, .06, N("#22262a")); } }, laje = (x, y, w, h) => { R(x, y, w, h || .2, N("#fafaf8")); R(x, y + (h || .2), w, .1, "rgba(0,0,0,.24)"); }, cant = (x, y, w, h) => { R(x - .17, y - .2, w + .34, h + .34, N("#cfc6b2")); R(x - .17, y + h + .14, w + .34, .05, "rgba(0,0,0,.25)"); };
    for(const y of [0, 3.1]){ const p = y ? 1 : 0;
      if(lado){ if(t >= 10){ vid(1.4, y + .7, 4.2, 1.5, "", {f:3}); continue; } if(t >= 7){ cant(3, y + .75, 1, 1.6); vid(3, y + .75, 1, 1.6, "#ece8dd", {f:2}); continue; } if(p) vid(t % 2 ? 2 : 4.4, y + .9, .8, 1.1, t > 4 ? "#d8d8d4" : "", {est:t > 4 ? .4 : 0}); else if(t !== 3) vid(t % 2 ? 2 : 4.4, y + .9, .8, 1.1, t > 4 ? "#d8d8d4" : ""); if(t === 6) R(0, y + 2.95, W, .15, "rgba(0,0,0,.1)"); continue; }
      if(t === 0){ R(5.1, y, 1.25, 3.1, N("#9a6a40")); for(let x = 5.1; x < 6.3; x += .14) R(x, y, .03, 3.1, "rgba(50,25,8,.4)"); vid(.9, y + .5, 3.9, 2.35, "", {f:3, cor:1}); guarda(.6, y + 1.9, 4.5, 1); laje(.5, y + 2.9, 4.7); vid(7, y + .8, .7, 1.7); }
      else if(t === 1){ R(p ? .5 : 3.5, y + .3, 3.6, 2.4, N("#474c52")); vid(p ? .7 : 4.7, y + .5, 2.2, 2, "", {f:2, cor:1}); vid(p ? 5.2 : 1, y + .8, 1.3, 1.5, "", {}); }
      else if(t === 2){ R(.7, y + .3, 4.4, 2.6, N("#8b867c")); R(.7, y + .3, 4.4, .5, "rgba(0,0,0,.3)"); R(.7, y + .3, .35, 2.6, "rgba(0,0,0,.22)"); vid(1.3, y + .6, 3.4, 2.2, "", {f:2, cor:1}); guarda(.7, y + 1.9, 4.4, 0); vid(6, y + .7, 1.1, 1.8, "", {}); }
      else if(t === 3){ vid(.9, y + .55, 1.5, 2.1, "", {cor:1}); vid(4.4 + p * .5, y + .55, 1.5, 2.1, "", {}); R(.7, y + 2.72, 1.9, .1, N("#d8d2c6")); R(4.2 + p * .5, y + 2.72, 1.9, .1, N("#d8d2c6")); }
      else if(t === 4){ vid(.9, y + .5, 3, 2.35, "", {f:2, cor:1}); vid(5.4, y + .5, 2.4, 2.35, "", {f:2}); guarda(0, y + 1.9, W, 1); laje(0, y + 2.9, W); }
      else if(t === 5){ R(.6, y + .35, 4.2, 2.7, N("#cfc3a5")); vid(.75, y + .55, 3.9, 1.35, "#e9e9e6", {f:4, est:p ? .3 : 0}); R(.6, y + 1.95, 4.2, 1.05, N("#f0e8d3")); R(.6, y + 3, 4.2, .1, "rgba(0,0,0,.25)"); vid(6, y + .75, 1.4, 1.35, "#d8d8d4", {f:2, est:p ? .75 : .25}); }
      else if(t === 6){ laje(0, y + 2.85, W, .15); vid(1, y + .7, 1.5, 1.4, "#e9e9e6", {f:2, est:p ? .2 : .6}); vid(4.6, y + .7, 1.7, 1.4, "#e9e9e6", {f:2, est:p ? .9 : .1}); }
      else if(t >= 7 && t < 10){ if(t !== 8){ const a = t === 7 ? "rgba(48,92,150,.5)" : "rgba(58,110,80,.5)"; for(let q = 0; q < 3.1; q += .31) for(let x = 0; x < W; x += .311){ R(x, y + q, .31, .012, "rgba(0,0,0,.12)"); R(x, y + q, .012, .31, "rgba(0,0,0,.12)"); g.fillStyle = a; g.beginPath(); g.moveTo(x + .155, y + q + .03); g.lineTo(x + .28, y + q + .155); g.lineTo(x + .155, y + q + .28); g.lineTo(x + .03, y + q + .155); g.fill(); } }
        [.9, 3.7].forEach(x => { cant(x, y + .55, 1, 2.2); vid(x, y + .55, 1, 2.2, "#f1ede2", {f:2}); R(x, y + 1.1, 1, .06, N("#f1ede2")); if(p) guarda(x - .3, y + 1.85, 1.6, 0); }); R(0, y + 2.95, W, .13, N("#cfc6b2")); }
      if(t >= 5 && t < 10){ R(W - .16, y, .09, 3.1, N(t > 6 ? "#8d8a80" : "#c9c7bf")); R(W - .07, y, .03, 3.1, "rgba(0,0,0,.22)"); if(y === 0) R(W - .19, .4, .15, .06, "rgba(0,0,0,.3)"); }   /* tubo de queda */
      if(t === 5 && p || t === 6 && !p){ R(3.2, y + 2.25, .8, .52, N("#e9e9e6")); R(3.24, y + 2.3, .44, .42, N("#9da2a6")); R(3.2, y + 2.77, .8, .05, "rgba(0,0,0,.35)"); }   /* ar condicionado */
      else if(t === 10){ for(let i = 0; i < 3; i++) vid(i * 2.4 + .05, y + .08, 2.3, 2.45, "#1c2126", {}); R(0, y + 2.6, W, .5, N("#2b343b")); }
      else { vid(.35, y + .6, W - .7, 1.55, "", {f:4}); R(0, y + 2.75, W, .05, "rgba(0,0,0,.18)"); } } };
  const texOf = (k, rep) => { const key = H3.th + k; if(H3.tex[key]) return H3.tex[key]; const nt = H3.th === "night";
    let img = null; if(/^(mreb|mfx|mrip|mesc|mped|mbet|mvid|mvidL|mjan|mjanL|mjt[0-2]L?|mptr|mpor|mgar|msol|telg|chapa|chapT)$/.test(k)) img = texMod(k, nt); else if(/^p[rs]A/.test(k)) img = texPre(k, nt); else if((k === "tile" && BT.telha) || (/^(conc|cob)$/.test(k) && BT.betao)) img = btc(k === "tile" ? "telha" : k === "cob" && BT.cobertura ? "cobertura" : "betao", k === "conc" ? 512 : 1024, k === "conc" ? 512 : 1024, nt); else if(k === "folha" || k === "casca" || ((k === "pedra" || k === "sebe") && BT[k])) img = btc(k, 512, 512, nt); else if(k === "shop" || k === "tile" || k === "conc" || k === "cap" || k === "muro" || k === "muroT" || k === "pedra" || k === "sebe" || k === "portao"){ const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d"), n = H3.th === "night";
        if(k === "tile"){ g.fillStyle = n ? "#3a1a14" : "#b4553a"; g.fillRect(0, 0, 128, 128); for(let y = 0; y < 128; y += 16){ g.fillStyle = n ? "rgba(0,0,0,.35)" : "rgba(80,25,10,.45)"; g.fillRect(0, y + 13, 128, 3); for(let x = (y / 16 % 2) * 8; x < 128; x += 16){ g.fillStyle = `rgba(${n ? 30 : 255},${n ? 10 : 160},${n ? 5 : 120},${.08 + Math.random() * .14})`; g.fillRect(x + 1, y, 14, 13); g.fillStyle = "rgba(0,0,0,.18)"; g.fillRect(x, y, 1, 13); } } }
        else if(k === "sebe"){ g.fillStyle = n ? "#121c0e" : "#4f7038"; g.fillRect(0, 0, 128, 128); }
        else if(k === "muroT" || k === "pedra"){ g.fillStyle = n ? "#2c2a26" : k === "pedra" ? "#a39880" : "#f3efe4"; g.fillRect(0, 0, 128, 128); g.fillStyle = n ? "#3a2418" : "#b0694a"; if(k === "muroT") g.fillRect(0, 0, 128, 12); g.fillStyle = "rgba(0,0,0,.14)"; g.fillRect(0, 12, 128, 3); g.fillStyle = n ? "#2b2620" : "#c9b48a"; if(k === "muroT") g.fillRect(0, 104, 128, 24); }
        else if(k === "muro"){ g.fillStyle = n ? "#2a2c2f" : "#f1f1ef"; g.fillRect(0, 0, 128, 128); for(let i = 0; i < 500; i++){ g.fillStyle = Math.random() > .5 ? "rgba(255,255,255,.05)" : "rgba(0,0,0,.035)"; g.fillRect(Math.random() * 128, Math.random() * 128, 2, 2); }
          g.fillStyle = n ? "#121417" : "#3a3e43"; g.fillRect(0, 0, 128, 7); g.fillStyle = "rgba(0,0,0,.1)"; g.fillRect(0, 7, 128, 3); g.fillStyle = "rgba(0,0,0,.08)"; g.fillRect(0, 120, 128, 8); }
        else if(k === "portao"){ g.fillStyle = n ? "#0e1012" : "#33373b"; g.fillRect(0, 0, 128, 128); g.fillStyle = n ? "#181b1e" : "#41454a"; for(let y = 4; y < 128; y += 14) g.fillRect(0, y, 128, 9); g.fillStyle = "rgba(255,255,255,.05)"; g.fillRect(0, 0, 3, 128); g.fillRect(125, 0, 3, 128); }
        else if(k === "cap"){ g.fillStyle = n ? "#15181c" : "#3a3e43"; g.fillRect(0, 0, 128, 128); g.fillStyle = n ? "#22262b" : "#55595e"; g.fillRect(0, 0, 128, 18); }
        else if(k === "conc"){ g.fillStyle = n ? "#2a2e33" : "#b9bcbd"; g.fillRect(0, 0, 128, 128); for(let i = 0; i < 900; i++){ g.fillStyle = Math.random() > .5 ? "rgba(255,255,255,.06)" : "rgba(0,0,0,.06)"; g.fillRect(Math.random() * 128, Math.random() * 128, 2, 2); } }
        else { g.fillStyle = n ? "#22262c" : "#d8d4cb"; g.fillRect(0, 0, 128, 128); g.fillStyle = n ? "#3b2f22" : "#2e3a46"; g.fillRect(0, 0, 128, 22);   /* reclamo */
          g.fillStyle = n ? "#ffd58a" : "#e8eef3"; for(let x = 10; x < 118; x += 18) g.fillRect(x, 8, 10, 5);
          g.fillStyle = n ? "#4a3a1e" : "#7f98ae"; g.fillRect(6, 30, 116, 90); g.fillStyle = n ? "rgba(255,210,140,.75)" : "rgba(255,255,255,.28)"; g.fillRect(6, 30, 116, n ? 90 : 26);
          g.fillStyle = n ? "#1b1e22" : "#5f666d"; for(let x = 6; x <= 122; x += 29) g.fillRect(x - 1.5, 30, 3, 90); g.fillRect(6, 118, 116, 4); }
        img = c; }
    else { if(H3.imgTh !== H3.th){ H3.img = IMG(H3.th); H3.imgTh = H3.th; } const I = H3.img[k]; if(!I) return null; const c = document.createElement("canvas"); c.width = I.width; c.height = I.height; c.getContext("2d").putImageData(I, 0, 0); img = c; }
    if(/^p[rs]A/.test(k)) suja(img, false); else if(/^(cas|muro|shop)/.test(k)) suja(img, /^cas[0-3]/.test(k)); else if(/^pre/.test(k)) suja(img, false);
    const t = new T.CanvasTexture(img); t.wrapS = t.wrapT = T.RepeatWrapping; t.encoding = T.sRGBEncoding; t.anisotropy = 8; if((k === "tile" && BT.telha) || (/^(conc|cob)$/.test(k) && BT.betao)) t.repeat.set(.5, .5); H3.tex[key] = t; return t; };
  const MATS = {};
  const matOf = (k, opt) => { const key = H3.th + k + JSON.stringify(opt || {}); if(MATS[key]) return MATS[key]; const n = H3.th === "night", map = texOf(k);
    const m = new T.MeshLambertMaterial(Object.assign({map, color:0xffffff}, opt || {}));
    if(/^m(vid|jan|por|gar|jt|ptr)/.test(k)){ m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -4; } else if(/^m(rip|esc|ped|bet|fx)$/.test(k)){ m.polygonOffset = true; m.polygonOffsetFactor = -1; m.polygonOffsetUnits = -2; }
    if(n && /^(cas|pre|p[rs]A|shop|mvidL|mjanL|mjt[0-2]L)/.test(k)){ m.emissive = new T.Color(0xffffff); m.emissiveMap = map; m.emissiveIntensity = k === "shop" ? .55 : /^m/.test(k) ? .85 : /^p[rs]/.test(k) ? .7 : .3; }
    relevoDe(m, k); MATS[key] = m; return m; };
  /* acumula triângulos por material (um desenho por material) */
  const Bk = () => ({p:[], u:[], c:[], a:[]});   /* a = casa a que pertence cada vértice (−1 = segue o chão) */
  const tri = (B, a, b, c, ua, ub, uc, nrm) => {   /* garante a face virada para nrm */
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const cx = e1[1] * e2[2] - e1[2] * e2[1], cy = e1[2] * e2[0] - e1[0] * e2[2], cz = e1[0] * e2[1] - e1[1] * e2[0];
    /* o mapa desenha estes objetos espelhados (eixo y do Mercator para sul): a face exterior fica com a ordem inversa e a normal é virada em flush */
    if(cx * nrm[0] + cy * nrm[1] + cz * nrm[2] > 0){ const t = b; b = c; c = t; const tu = ub; ub = uc; uc = tu; }
    B.p.push(...a, ...b, ...c); B.u.push(...ua, ...ub, ...uc); if(B.c){ const k = H3.tint || [1, 1, 1]; B.c.push(...k, ...k, ...k); } if(B.a){ const h = H3.anc == null ? -1 : H3.anc; B.a.push(h, h, h); } };
  const quad = (B, a, b, c, d, ua, ub, uc, ud, nrm) => { tri(B, a, b, c, ua, ub, uc, nrm); tri(B, a, c, d, ua, uc, ud, nrm); };
  const ringArea = R => { let A = 0; for(let i = 0; i < R.length; i++){ const p = R[i], q = R[(i + 1) % R.length]; A += p[0] * q[1] - q[0] * p[1]; } return A / 2; };
  /* paredes: R = [[x,z]...] (sem repetir o 1.º), y0→y1, textura com tw metros de largura e th2 metros de altura */
  const walls = (B, R, y0, y1, tw, th2, vOff) => { const A = ringArea(R); let acc = 0;
    for(let i = 0; i < R.length; i++){ const a = R[i], b = R[(i + 1) % R.length], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); if(L < .05) continue;
      const nrm = A > 0 ? [dz / L, 0, -dx / L] : [-dz / L, 0, dx / L], u0 = acc / tw, u1 = (acc + L) / tw, v0 = (y0 + (vOff || 0)) / th2, v1 = (y1 + (vOff || 0)) / th2; acc += L;
      quad(B, [a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], [u0, v0], [u1, v0], [u1, v1], [u0, v1], nrm);
      if(B.c && y0 <= .05 && y1 - y0 > 2 && L > 1) for(let k = B.p.length / 3 - 6; k < B.p.length / 3; k++) if(B.p[k * 3 + 1] === y0){ B.c[k * 3] *= .8; B.c[k * 3 + 1] *= .79; B.c[k * 3 + 2] *= .77; } } };   /* v854: base das paredes mais escura (salpicos e sombra do chão) */
  const capFlat = (B, R, y, s) => { try{ const ix = T.ShapeUtils.triangulateShape(R.map(p => new T.Vector2(p[0], p[1])), []);
      ix.forEach(([i, j, k]) => tri(B, [R[i][0], y, R[i][1]], [R[j][0], y, R[j][1]], [R[k][0], y, R[k][1]], [R[i][0] / s, R[i][1] / s], [R[j][0] / s, R[j][1] / s], [R[k][0] / s, R[k][1] / s], [0, 1, 0])); }catch(e){} };
  const obox = (B, cx, cz, ux, uz, L, D, y0, y1) => {   /* caixa orientada: comprimento L ao longo de (ux,uz), profundidade D */
    const vx = -uz, vz = ux, P = [[-L / 2, -D / 2], [L / 2, -D / 2], [L / 2, D / 2], [-L / 2, D / 2]].map(([a, b]) => [cx + ux * a + vx * b, cz + uz * a + vz * b]);
    walls(B, P, y0, y1, 2, 2); capFlat(B, P, y1, 2); };
  /* rectângulo orientado (pela aresta mais comprida) para o telhado */
  const obb = R => { let best = 0, ang = 0; for(let i = 0; i < R.length; i++){ const a = R[i], b = R[(i + 1) % R.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if(L > best){ best = L; ang = Math.atan2(b[1] - a[1], b[0] - a[0]); } }
    const ux = Math.cos(ang), uz = Math.sin(ang), vx = -uz, vz = ux; let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    R.forEach(p => { const u = p[0] * ux + p[1] * uz, v = p[0] * vx + p[1] * vz; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); });
    return {ux, uz, vx, vz, u0, u1, v0, v1, area:(u1 - u0) * (v1 - v0)}; };
  /* v848: plantas em L, T ou U com telha → vários telhados de quatro águas que se cruzam, como nas casas a sério */
  const cobre = (R, o, A) => { const U = [], V = [], add = (L, v) => { if(!L.some(q => Math.abs(q - v) < .8)) L.push(v); }; R.forEach(p => { add(U, p[0] * o.ux + p[1] * o.uz); add(V, p[0] * o.vx + p[1] * o.vz); }); if(U.length > 8 || V.length > 8) return null; U.sort((a, b) => a - b); V.sort((a, b) => a - b); const nu = U.length - 1, nv = V.length - 1, I = []; let S = 0;
    for(let i = 0; i < nu; i++) for(let j = 0; j < nv; j++){ const u = (U[i] + U[i + 1]) / 2, v = (V[j] + V[j + 1]) / 2, d = inRing(u * o.ux + v * o.vx, u * o.uz + v * o.vz, R); I[i * 8 + j] = d ? 1 : 0; if(d) S += (U[i + 1] - U[i]) * (V[j + 1] - V[j]); } if(Math.abs(S - A) > A * .1) return null;
    const O = [], C = {}; let cob = 0; for(let q = 0; q < 4 && cob < S * .97; q++){ let best = null, bs = 0; for(let a = 0; a < nu; a++) for(let b = a + 1; b <= nu; b++) for(let c = 0; c < nv; c++) for(let d = c + 1; d <= nv; d++){ if(U[b] - U[a] < 2 || V[d] - V[c] < 2) continue; let ok = 1, nw = 0; for(let i = a; i < b && ok; i++) for(let j = c; j < d; j++){ if(!I[i * 8 + j]){ ok = 0; break; } if(!C[i * 8 + j]) nw += (U[i + 1] - U[i]) * (V[j + 1] - V[j]); } if(!ok || !nw) continue; const s = nw + (U[b] - U[a]) * (V[d] - V[c]) * .1; if(s > bs){ bs = s; best = [a, b, c, d, nw]; } } if(!best) break;
      for(let i = best[0]; i < best[1]; i++) for(let j = best[2]; j < best[3]; j++) C[i * 8 + j] = 1; cob += best[4]; O.push(Object.assign({}, o, {u0:U[best[0]], u1:U[best[1]], v0:V[best[2]], v1:V[best[3]]})); }
    return cob >= S * .93 ? O : null; };
  const hipRoof = (B, o, y, ov) => { let {ux, uz, vx, vz} = o, u0 = o.u0 - ov, u1 = o.u1 + ov, v0 = o.v0 - ov, v1 = o.v1 + ov;
    if(u1 - u0 < v1 - v0){ [ux, uz, vx, vz] = [vx, vz, -ux, -uz]; [u0, u1, v0, v1] = [v0, v1, -o.u1 - ov, -o.u0 + ov]; }
    const P = (u, v, h) => [u * ux + v * vx, y + h, u * uz + v * vz], W = v1 - v0, h = Math.min(3.6, W / 2 * .5), vm = (v0 + v1) / 2, ra = u0 + W / 2, rb = u1 - W / 2;
    const c00 = P(u0, v0, 0), c10 = P(u1, v0, 0), c11 = P(u1, v1, 0), c01 = P(u0, v1, 0), r0 = P(Math.min(ra, (u0 + u1) / 2), vm, h), r1 = P(Math.max(rb, (u0 + u1) / 2), vm, h), sl = Math.hypot(W / 2, h);
    const n1 = [-vx * h, W / 2, -vz * h], n2 = [vx * h, W / 2, vz * h], n3 = [-ux * h, W / 2, -uz * h], n4 = [ux * h, W / 2, uz * h], L = (u1 - u0) / 2, s = 2.2;
    quad(B, c00, c10, r1, r0, [0, 0], [(u1 - u0) / s, 0], [(rb - u0) / s, sl / s], [(ra - u0) / s, sl / s], n1);
    quad(B, c11, c01, r0, r1, [0, 0], [(u1 - u0) / s, 0], [(rb - u0) / s, sl / s], [(ra - u0) / s, sl / s], n2);
    tri(B, c01, c00, r0, [0, 0], [W / s, 0], [W / 2 / s, sl / s], n3); tri(B, c10, c11, r1, [0, 0], [W / s, 0], [W / 2 / s, sl / s], n4); void L; };
  const flush = (G, B, mat) => { if(!B.p.length) return; const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(B.p, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(B.u, 2)); if(B.c && B.c.length === B.p.length){ g.setAttribute("color", new T.Float32BufferAttribute(B.c, 3)); mat.vertexColors = true; } g.computeVertexNormals(); { const N = g.attributes.normal.array; for(let i = 0; i < N.length; i++) N[i] = -N[i]; } g.computeBoundingSphere(); if(B.a && B.a.length * 3 === B.p.length) g.userData.anc = Int32Array.from(B.a); const me = new T.Mesh(g, mat); G.add(me); return me; };
  /* v841: edifícios à volta do carro que só o mapa vetorial tem (os dados detalhados cobrem ~320 m à volta de cada ponto): passam a ser construídos
     como os outros, com fachada e telhado, em vez de blocos lisos. Os que coincidem com um dos nossos ficam de fora */
  /* v848: telhados pela fotografia aérea oficial (ortofotos 2025 da Direção-Geral do Território, 25 cm, dados abertos CC BY 4.0). Para cada casa sem tipo de telhado no
     OpenStreetMap lê a cor dentro da planta: telha de barro → tradicional ("t"); cinzento com duas águas → telhado cinzento ("c"); branco, cinzento ou betão → cobertura plana ("p").
     O resultado fica guardado no aparelho, por isso cada casa só é vista uma vez */
  const FA = (() => { const Z = 16, N = 768, PT = [[36.7, 42.3], [-9.7, -6.1]], C = new Map(), R = new Map(); let si = 0, off = 0, st = 0, okLog = 0;
    try{ const j = JSON.parse(localStorage.getItem("ck_telhados3") || "{}"); Object.keys(j).forEach(k => R.set(k, j[k])); }catch(e){}
    const guarda = () => { clearTimeout(st); st = setTimeout(() => { try{ while(R.size > 5000) R.delete(R.keys().next().value); localStorage.removeItem("ck_telhados"); localStorage.setItem("ck_telhados3", JSON.stringify(Object.fromEntries(R))); }catch(e){} }, 3000); };
    const S = [["https://cartografia.dgterritorio.gov.pt/wms/ortos2025?", "Ortos2025-RGB"], ["https://geo.dgterritorio.gov.pt/wms/ortos2025?", "Ortos2025-RGB"], ["https://cartografia.dgterritorio.gov.pt/wms/ortos2018?", "Ortos2018-RGB"]];
    const vias = () => { const O = [], P = [cfg.proxy, cfg.proxy2].filter(Boolean).map(b => String(b).replace(/\/+$/, "")); S.forEach(q => { O.push([q, ""]); }); P.forEach(b => O.push([S[0], b])); P.forEach(b => O.push([S[2], b])); return O; };
    const TX = lon => (lon + 180) / 360 * 65536, TY = lat => { const a = lat * Math.PI / 180; return (1 - Math.log(Math.tan(a) + 1 / Math.cos(a)) / Math.PI) / 2 * 65536; };
    const pede = async (x, y) => { const W = 20037508.342789244, q = 2 * W / 65536, bb = [x * q - W, W - (y + 1) * q, (x + 1) * q - W, W - y * q].map(v => v.toFixed(2)).join(","), V = vias();
      for(; si < V.length; si++){ if(Date.now() < off) return null; const eu = si, [[b, l], px] = V[si], u = b + "service=WMS&version=1.3.0&request=GetMap&layers=" + l + "&styles=&crs=EPSG:3857&bbox=" + bb + "&width=" + N + "&height=" + N + "&format=image/jpeg", ac = new AbortController(), tm = setTimeout(() => ac.abort(), 9000);
        try{ const rr = await fetch(px ? px + "/?k=" + encodeURIComponent(cfg.pkey || "") + "&ua=1&url=" + encodeURIComponent(u) : u, {signal:ac.signal, referrerPolicy:"no-referrer"}); if(!rr.ok || !/image/.test(rr.headers.get("content-type") || "")) throw new Error("resposta " + rr.status);
          const im = await createImageBitmap(await rr.blob()), cv = document.createElement("canvas"); cv.width = cv.height = N; const g = cv.getContext("2d", {willReadFrequently:true}); g.drawImage(im, 0, 0, N, N); if(im.close) im.close(); const d = g.getImageData(0, 0, N, N).data; let br = 0, t = 0; for(let i = 0; i < d.length; i += 404 * 4){ t++; if(d[i] > 250 && d[i + 1] > 250 && d[i + 2] > 250 || d[i] + d[i + 1] + d[i + 2] < 6) br++; }
          if(!okLog){ okLog = 1; log("vista 3D: fotografia aérea disponível", {ano:l.slice(5, 9), via:px ? "proxy" : "direta"}); } return br > t * .97 ? null : d; }
        catch(e){ if(si !== eu){ si--; continue; } log("vista 3D: fotografia aérea falhou", {via:(px ? "proxy " : "direta ") + l.slice(5, 9) + " " + b.slice(8, 24), e:String(e && e.message || e).slice(0, 60)}); }finally{ clearTimeout(tm); } }
      si = 0; off = Date.now() + 600000; return null; };
    const mos = (x, y) => { const k = x + "/" + y; let t = C.get(k); if(!t){ t = {d:null, ok:0}; t.p = pede(x, y).then(d => { t.d = d; t.ok = 1; if(!d && Date.now() < off) C.delete(k); }); C.set(k, t); while(C.size > 12) C.delete(C.keys().next().value); } return t; };
    const chave = b => { const m = b.pts.length - 1; let a = 0, o = 0; for(let i = 0; i < m; i++){ a += b.pts[i][0]; o += b.pts[i][1]; } b.__fc = [a / m, o / m]; return Math.round(a / m * 2e4).toString(36) + Math.round(-o / m * 2e4).toString(36); };
    /* v865: além do tipo de cobertura, a fotografia dá a cor do telhado, se é chapa (lisa e uniforme) e a altura, pelo comprimento da sombra */
    const LUM = t => { if(t.md) return t.md; const L = []; for(let i = 0; i < t.d.length; i += 4 * 331) L.push((t.d[i] + t.d[i + 1] + t.d[i + 2]) / 3); L.sort((a, b) => a - b); return t.md = L[L.length >> 1] || 120; };
    const escuro = (la, lo) => { const fx = TX(lo), fy = TY(la), t = C.get(Math.floor(fx) + "/" + Math.floor(fy)); if(!t || !t.d) return null; const i = (Math.floor((fy % 1) * N) * N + Math.floor((fx % 1) * N)) * 4, l = (t.d[i] + t.d[i + 1] + t.d[i + 2]) / 3; return l < Math.min(80, LUM(t) * .58); };
    const planta = b => { if(b.__pl) return b.__pl; const [ca, co] = b.__fc, kx = KX(ca), P = b.pts.slice(0, -1).map(p => [(p[1] - co) * kx, (p[0] - ca) * KY]); let A = 0; P.forEach((p, i) => { const q = P[(i + 1) % P.length]; A += p[0] * q[1] - q[0] * p[1]; }); const s = A > 0 ? 1 : -1, W = P.map((p, i) => { const q = P[(i + 1) % P.length], dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy) || 1; return {p, dx, dy, l, nx:s * dy / l, ny:-s * dx / l}; }); return b.__pl = {P, A:Math.abs(A / 2), W, ca, co, kx}; };
    const raios = (b, az, max) => { const q = planta(b), ux = Math.sin(az), uy = Math.cos(az), O = []; let nT = 0; q.W.forEach(w => { if(w.nx * ux + w.ny * uy < .45 || w.l < 2) return; const n = Math.min(12, Math.max(1, Math.round(w.l / 1.6))); for(let i = 0; i < n; i++){ const t = (i + .5) / n, x0 = w.p[0] + w.dx * t, y0 = w.p[1] + w.dy * t, le = d => escuro(q.ca + (y0 + uy * d) / KY, q.co + (x0 + ux * d) / q.kx); nT++;
          if(!max){ const a = le(1.4), c = le(2.4); if(a != null && c != null) O.push((a ? .5 : 0) + (c ? .5 : 0)); continue; } if(!le(1.3)) continue; let d = 1.3, f = 0; for(let s = 1.9; s < max; s += .6){ if(le(s)){ d = s; f = 0; } else if(++f > 1) break; } O.push(d + .3); } }); return {O, nT}; };
    let SOL = null; const alturas = F => { const V = F.filter(b => b.__fv && b.pts.length > 4 && planta(b).A > 45 && planta(b).A < 3000); if(V.length < 12 && !SOL) return 0;
      if(V.length >= 12){ const am = V.length > 90 ? V.filter((_, i) => i % Math.ceil(V.length / 90) === 0) : V, S = []; for(let g = -80; g <= 80; g += 10){ let s = 0, n = 0; am.forEach(b => raios(b, g * Math.PI / 180, 0).O.forEach(v => { s += v; n++; })); S.push([g, n ? s / n : 0]); }
        const top = S.reduce((a, b) => b[1] > a[1] ? b : a), med = S.reduce((a, b) => a + b[1], 0) / S.length; if(top[1] < .4 || top[1] < med * 1.12){ log("vista 3D: sombras pouco claras na fotografia", {melhor:+top[1].toFixed(2), media:+med.toFixed(2), casas:am.length}); return 0; }
        const az = top[0] * Math.PI / 180, D = []; V.forEach(b => { const r = raios(b, az, 45); if(r.O.length < 3 || r.O.length < r.nT * .4) return; r.O.sort((x, y) => x - y); b.__ls = r.O[Math.floor(r.O.length * .7)]; D.push(b); });
        const cn = D.filter(b => +b.lv > 0).map(b => (b.lv * 3.1 + .5) / b.__ls), cs = D.filter(b => !(+b.lv > 0) && planta(b).A > 60 && planta(b).A < 220).map(b => 6 / b.__ls), m = L => { L.sort((a, b) => a - b); return L[L.length >> 1]; }; let k = cn.length >= 4 ? m(cn) : cs.length >= 8 ? m(cs) : SOL ? SOL.k : 0; if(!k) return 0; k = Math.max(.6, Math.min(3.4, k)); SOL = {az, k}; let n = 0; D.forEach(b => { b.__hs = Math.max(2.5, Math.min(60, b.__ls * k)); n++; });
        log("vista 3D: alturas pelas sombras", {casas:n, de:V.length, sombraPara:top[0], nitidez:+top[1].toFixed(2), metrosPorMetroDeSombra:+k.toFixed(2), acertoPor:cn.length >= 4 ? "pisos do mapa" : "casas típicas", mais3pisos:D.filter(b => b.__hs > 9.2).length}); return n; }
      V.forEach(b => { const r = raios(b, SOL.az, 45); if(r.O.length < 3 || r.O.length < r.nT * .4) return; r.O.sort((x, y) => x - y); b.__hs = Math.max(2.5, Math.min(60, r.O[Math.floor(r.O.length * .7)] * SOL.k)); }); return V.length; };
    const junta = (b, r) => r.v + (r.v === "?" ? "" : r.c.map(q => Math.max(0, Math.min(15, Math.round(q / 17))).toString(16)).join("") + (r.me ? 1 : 0)) + (b.__hs ? "h" + Math.round(b.__hs * 2).toString(36) : ""), abre = (b, s) => { const v = s[0]; b.__ft = v === "?" ? "" : v; if(v !== "?" && s.length > 4){ b.__cr = [1, 2, 3].map(i => parseInt(s[i], 16) * 17); b.__me = s[4] === "1"; } const h = s.indexOf("h"); if(h > 0) b.__hs = parseInt(s.slice(h + 1), 36) / 2; };
    const ve = b => { const [ca, co] = b.__fc, kx = KX(ca), P = b.pts.map(p => [(p[1] - co) * kx, (p[0] - ca) * KY]); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, A = 0; P.forEach((p, i) => { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); const q = P[(i + 1) % P.length]; A += p[0] * q[1] - q[0] * p[1]; });
      let bl = 0, ux = 1, uy = 0; for(let i = 0; i < P.length - 1; i++){ const dx = P[i + 1][0] - P[i][0], dy = P[i + 1][1] - P[i][1], l = Math.hypot(dx, dy); if(l > bl){ bl = l; ux = dx / l; uy = dy / l; } }
      const sp = Math.max(.7, Math.sqrt(Math.abs(A / 2) / 500)); let tot = 0, val = 0, te = 0, sl = 0, sat = 0, s2 = 0; const RG = [0, 0, 0], RT = [0, 0, 0], H = [0, 0, 0, 0], HN = [0, 0, 0, 0];
      for(let y = y0; y <= y1; y += sp) for(let x = x0; x <= x1; x += sp){ if(!inRing(x / .84, y / .84, P)) continue; tot++; const fx = TX(co + x / kx), fy = TY(ca + y / KY), t = C.get(Math.floor(fx) + "/" + Math.floor(fy)); if(!t || !t.d) continue;
        const i = (Math.floor((fy % 1) * N) * N + Math.floor((fx % 1) * N)) * 4, r = t.d[i], g = t.d[i + 1], v = t.d[i + 2], l = (r + g + v) / 3; if(l < 30 || g > r * 1.05 && g > v * 1.05) continue;   /* sombra funda ou copa de árvore por cima */
        val++; sl += l; s2 += l * l; RG[0] += r; RG[1] += g; RG[2] += v; const mx = Math.max(r, g, v), mn = Math.min(r, g, v); sat += (mx - mn) / mx; if(r > g * 1.14 && (r - v) / r > .18 && g >= v * .9){ te++; RT[0] += r; RT[1] += g; RT[2] += v; } const a = x * ux + y * uy > 0 ? 0 : 1, c = -x * uy + y * ux > 0 ? 2 : 3; H[a] += l; HN[a]++; H[c] += l; HN[c]++; }
      if(val < 10 || val < tot * .4) return {v:"?"}; const f = te / val, c = RG.map(q => q / val), sd = Math.sqrt(Math.max(0, s2 / val - (sl / val) ** 2)), me = val > 60 && f < .1 && sd < 21; if(f >= .45) return {v:"t", c:RT.map(q => q / te), me:false}; if(f > .22) return {v:"?"}; const m = HN.map((n, i) => n ? H[i] / n : 0), dif = Math.max(Math.abs(m[0] - m[1]) / Math.max(m[0], m[1], 1), Math.abs(m[2] - m[3]) / Math.max(m[2], m[3], 1)); return dif > .17 && sat / val < .2 && sl / val < 150 ? {v:"c", c, me} : {v:"p", c, me}; };
    const resumo = (L, c0, porque) => { const O = {telha:0, planas:0, cinzentos:0, incertas:0, porVer:0, noMapa:0}, kx = KX(c0.lat); L.forEach(b => { if(!b.pts || b.pts.length < 4 || Math.hypot((b.pts[0][0] - c0.lat) * KY, (b.pts[0][1] - c0.lng) * kx) > 430) return; if(b.roof){ O.noMapa++; return; } const v = (R.get(chave(b)) || "")[0]; O[v === "t" ? "telha" : v === "p" ? "planas" : v === "c" ? "cinzentos" : v === "?" ? "incertas" : "porVer"]++; }); log("vista 3D: tipos de telhado à volta do carro", Object.assign(O, {porque, guardadas:R.size})); };
    const corre = async (L, c0) => { const kx = KX(c0.lat), T0 = Date.now(), F = []; const nT = new Map(); if(cfg.fsdFoto === false) return; const dentro = c0.lat > PT[0][0] && c0.lat < PT[0][1] && c0.lng > PT[1][0] && c0.lng < PT[1][1];
      L.forEach(b => { if(!b.pts || b.pts.length < 4 || Math.hypot((b.pts[0][0] - c0.lat) * KY, (b.pts[0][1] - c0.lng) * kx) > 430) return; const k = chave(b), v = R.get(k); if(v){ abre(b, v); return; } b.__fk = k; F.push(b); const x = Math.floor(TX(b.__fc[1])), y = Math.floor(TY(b.__fc[0])); nT.set(x + "/" + y, [x, y, (nT.get(x + "/" + y) || [0, 0, 0])[2] + 1]); });
      if(!F.length || !dentro || Date.now() < off) return resumo(L, c0, !F.length ? "já vistas antes" : !dentro ? "fora de Portugal continental" : "fotografia indisponível"); let kmh = 0; try{ kmh = +RD.gps.kmh || 0; }catch(e){} if(kmh > 95) return;   /* em autoestrada não se veem as casas: não gasta dados */
      const M = [...nT.values()].sort((a, b) => b[2] - a[2]).slice(0, 9), Q = M.map(([x, y]) => mos(x, y)), le = () => { let n = 0; const O = {t:0, p:0, c:0, "?":0}; F.forEach(b => { if(b.__fv) return; const t = C.get(Math.floor(TX(b.__fc[1])) + "/" + Math.floor(TY(b.__fc[0]))); if(!t || !t.ok || !t.d) return; b.__fv = 1; const v = ve(b); O[v.v]++; b.__fr = v; n++; }); if(n){ const N1 = F.filter(b => b.__fr); try{ alturas(N1); }catch(e){ log("vista 3D: alturas falharam", {e:String(e).slice(0, 90)}); } N1.forEach(b => { const q = junta(b, b.__fr); b.__fr = null; b.__pl = null; R.set(b.__fk, q); abre(b, q); }); guarda(); log("vista 3D: telhados pela fotografia aérea", {casas:n, telha:O.t, planas:O.p, cinzentos:O.c, incertas:O["?"], ms:Date.now() - T0}); } return n; };
      const tudo = Promise.all(Q.map(t => t.p)); let fim = 0; tudo.then(() => { fim = 1; }); await Promise.race([tudo, new Promise(r => setTimeout(r, 3000))]); le(); resumo(L, c0, Date.now() < off ? "fotografia indisponível" : fim ? "vistas agora" : "fotografias ainda a chegar"); if(!fim) tudo.then(() => { try{ if(le() > 4) refaz("telhados pela fotografia"); }catch(e){} }); };
    return {corre, R, limpa:() => { C.clear(); R.clear(); si = 0; off = 0; }}; })();
  window.__fsdFoto = FA;
  const doMapa = (D, c0) => { const O = []; let F = []; try{ F = map.querySourceFeatures("omt", {sourceLayer:"building"}); }catch(e){ return O; } const kx = KX(c0.lat), C = .0004, B = new Map(), M = new Map();
    (D.bld || []).forEach(b => { if(!b.pts || b.pts.length < 4 || Math.abs(b.pts[0][0] - c0.lat) * KY > 520 || Math.abs(b.pts[0][1] - c0.lng) * kx > 520) return; const R = b.pts.map(p => [p[1], p[0]]); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; R.forEach(p => { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); });
      for(let a = Math.floor(y0 / C); a <= Math.floor(y1 / C); a++) for(let c = Math.floor(x0 / C); c <= Math.floor(x1 / C); c++){ const k = a + "," + c, L = B.get(k); if(L) L.push(R); else B.set(k, [R]); } });
    const dentro = (x, y) => { const L = B.get(Math.floor(y / C) + "," + Math.floor(x / C)); return !!L && L.some(R => inRing(x, y, R)); };
    for(const f of F){ const g = f.geometry, PS = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : []; PS.forEach((P, pi) => { const R = P[0]; if(!R || R.length < 4 || Math.abs(R[0][1] - c0.lat) * KY > 420 || Math.abs(R[0][0] - c0.lng) * kx > 420) return; const m = R.length - 1; let cx = 0, cy = 0; for(let i = 0; i < m; i++){ cx += R[i][0]; cy += R[i][1]; } cx /= m; cy /= m;
        if(dentro(cx, cy)) return; for(let i = 0; i < m; i++) if(dentro(R[i][0] + (cx - R[i][0]) * .15, R[i][1] + (cy - R[i][1]) * .15)) return;
        const id = f.id == null ? Math.abs(Math.round(cx * 1e6) * 31 + Math.round(cy * 1e6)) : f.id * 10 + pi, a = M.get(id); if(a && a.pts.length >= R.length) return; const h = +(f.properties || {}).render_height || 0; M.set(id, {pts:R.map(p => [p[1], p[0]]), id, lv:h > 7.5 ? Math.round(h / 3.1) : 0, kind:"yes", roof:"", col:"", rcol:""}); }); }
    M.forEach(v => O.push(v)); return O; };
  const buildHouses = async (D0, G, near, night, tok, livre) => { if(cfg.fsdSimples){ H3.polys = []; H3.ids = new Set(); H3.grid = new Map(); H3.cgrid = null; H3.rz = 0; H3.n = 0; H3.v = (H3.v || 0) + 1; setGx("jardG", []); setGx("jardP", []); return 0; } const c0 = {lat:carLL.lat, lng:carLL.lng}, extra = doMapa(D0, c0), D = extra.length ? Object.assign({}, D0, {bld:(D0.bld || []).concat(extra)}) : D0; H3.extra = extra.length; H3.anc = null; try{ await FA.corre(D.bld || [], c0); }catch(e){ log("vista 3D: telhados pela fotografia falharam", {e:String(e).slice(0, 90)}); } if(tok !== props.tok) return 0; const HS = G.userData.hs = []; H3.th = th; H3.ids = new Set(); H3.polys = []; const bG = bGridOf(D), CS = bG.CS;
    const onRoad = R => { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; R.forEach(p => { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }); let nin = 0;
      for(let a = Math.floor(y0 / CS); a <= Math.floor(y1 / CS); a++) for(let b = Math.floor(x0 / CS); b <= Math.floor(x1 / CS); b++){ const L = bG.get(a + "," + b); if(L) for(const q of L) if(q[0] > x0 && q[0] < x1 && q[1] > y0 && q[1] < y1 && inRing(q[0], q[1], R) && ++nin >= 3) return true; } return false; };
    const BKT = {}, bk = k => BKT[k] || (BKT[k] = Bk()); let n = 0;
    /* v818: as casas ficam sempre atrás do passeio. O mapa desenha as ruas mais largas do que são (e o passeio ao lado), por isso
       cada planta é cortada pela linha do fim do passeio (ou da berma, se não houver passeio) de cada rua que lhe toque.
       Se o centro da casa cair dentro da rua/passeio ou sobrar menos de 45 % da planta, não se desenha. */
    const SG = new Map(), SGC = 40, HQ = [], VIAS = [], ENT = []; let nCut = 0, nDrop = 0;
    (D.roads || []).forEach(r => { if(tnl(r) || !r.pts || r.pts.length < 2 || /^(footway|path|steps|cycleway|track|bridleway|pedestrian|service|corridor|platform)$/.test(r.hw || "")) return;
      if(!near(r.pts[0], 700) && !near(r.pts[r.pts.length - 1], 700)) return;
      const sw = r.sw || "", hasSw = /^(both|yes|left|right)$/.test(sw) || (!sw && !r.round && /^(residential|unclassified|living_street|tertiary|secondary|primary|tertiary_link|secondary_link)$/.test(r.hw || "residential") && DWf(r) < 17);
      const c = DWf(r) / 2 + (hasSw ? 1.9 : .35), cc = DWf(r) / 2 + (hasSw ? .6 : .3);   /* v852: as casas só são cortadas se entrarem mesmo na rua; sobre o passeio podem ficar, como nas aldeias */ if(!r.round && !isBr(r) && /^(residential|living_street|unclassified|tertiary|secondary)$/.test(r.hw || "residential")) VIAS.push({r, c});
      for(let i = 1; i < r.pts.length; i++){ const a = mx(r.pts[i - 1][0], r.pts[i - 1][1]), b = mx(r.pts[i][0], r.pts[i][1]), L = Math.hypot(b.x - a.x, b.z - a.z); if(L < .3) continue;
        const sg = {ax:a.x, az:a.z, ux:(b.x - a.x) / L, uz:(b.z - a.z) / L, L, c:cc};
        const x0 = Math.min(a.x, b.x) - c, x1 = Math.max(a.x, b.x) + c, z0 = Math.min(a.z, b.z) - c, z1 = Math.max(a.z, b.z) + c;
        for(let gx = Math.floor(x0 / SGC); gx <= Math.floor(x1 / SGC); gx++) for(let gz = Math.floor(z0 / SGC); gz <= Math.floor(z1 / SGC); gz++){ const k = gx + "," + gz; if(!SG.has(k)) SG.set(k, []); SG.get(k).push(sg); } } });
    /* v858: a rua desenhada é um pouco mais larga do que a verdadeira. Se a casa entra nela até 3 m, recua inteira (fica com a forma certa); só se corta quando não chega */
    let nMov = 0; const recua = R0 => { let R = R0, tx = 0, tz = 0; for(let v = 0; v < 4; v++){ let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, cx = 0, cz = 0; R.forEach(p => { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); cx += p[0]; cz += p[1]; }); cx /= R.length; cz /= R.length;
        const seen = new Set(); let pior = null; for(let gx = Math.floor(x0 / SGC); gx <= Math.floor(x1 / SGC); gx++) for(let gz = Math.floor(z0 / SGC); gz <= Math.floor(z1 / SGC); gz++) for(const g of SG.get(gx + "," + gz) || []){ if(seen.has(g)) continue; seen.add(g); const T2 = (x, z) => (x - g.ax) * g.ux + (z - g.az) * g.uz, S2 = (x, z) => (x - g.ax) * -g.uz + (z - g.az) * g.ux, sc = S2(cx, cz), tc = T2(cx, cz); if(Math.abs(sc) < g.c && tc > -1 && tc < g.L + 1) return null; const sd = sc >= 0 ? 1 : -1;
          let d = 0; R.forEach(p => { const t = T2(p[0], p[1]); if(t > -1 && t < g.L + 1) d = Math.max(d, g.c - sd * S2(p[0], p[1])); }); if(d > .01 && (!pior || d > pior.d)) pior = {d, x:-g.uz * sd, z:g.ux * sd}; }
        if(!pior) return v ? R : R0; tx += pior.x * (pior.d + .04); tz += pior.z * (pior.d + .04); if(Math.hypot(tx, tz) > 3) return null; R = R0.map(p => [p[0] + tx, p[1] + tz]); } return null; };
    const clipBehind = R0 => { const M = recua(R0); if(M){ if(M !== R0) nMov++; return M; } let R = R0, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; R.forEach(p => { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); });
      const seen = new Set(), A0 = Math.abs(ringArea(R0)); let cut = false;
      for(let gx = Math.floor(x0 / SGC); gx <= Math.floor(x1 / SGC); gx++) for(let gz = Math.floor(z0 / SGC); gz <= Math.floor(z1 / SGC); gz++){ const L = SG.get(gx + "," + gz); if(!L) continue;
        for(const g of L){ if(seen.has(g)) continue; seen.add(g); if(R.length < 3) return null;
          const T2 = p => (p[0] - g.ax) * g.ux + (p[1] - g.az) * g.uz, S2 = p => (p[0] - g.ax) * -g.uz + (p[1] - g.az) * g.ux;
          if(!R.some(p => { const t = T2(p), s2 = S2(p); return t > -1 && t < g.L + 1 && Math.abs(s2) < g.c; })) continue;
          let cx = 0, cz = 0; R.forEach(p => { cx += p[0]; cz += p[1]; }); const cc = [cx / R.length, cz / R.length], tc = T2(cc), sc = S2(cc);
          if(Math.abs(sc) < g.c && tc > -1 && tc < g.L + 1) return null;   /* casa no meio da rua */
          const sd = sc >= 0 ? 1 : -1, f = p => sd * S2(p) - g.c, O = [];   /* fica só a parte do lado da casa, para lá da linha */
          for(let i = 0; i < R.length; i++){ const P = R[i], Qp = R[(i + 1) % R.length], fp = f(P), fq = f(Qp);
            if(fp >= 0) O.push(P); if((fp >= 0) !== (fq >= 0)){ const t = fp / (fp - fq); O.push([P[0] + (Qp[0] - P[0]) * t, P[1] + (Qp[1] - P[1]) * t]); } }
          R = O; cut = true; } }
      if(!cut) return R0; if(R.length < 3 || Math.abs(ringArea(R)) < Math.max(12, A0 * .45)) return null; return R; };
    let nWall = 0;
    /* v819: cada casa tem OU telhado OU cobertura plana — casas encostadas umas às outras (anexos, garagens, partes da mesma
       moradia no OSM) decidem em conjunto: só levam telhado se todas as partes forem quase retangulares; senão todas ficam planas */
    /* v865: que tipo de edifício é? Mapa (etiquetas e zona: industrial, comercial, escola…) + planta + fotografia aérea (cobertura, chapa e altura pela sombra) */
    const ZN = []; try{ map.querySourceFeatures("omt", {sourceLayer:"landuse", filter:["in", ["get", "class"], ["literal", ["industrial", "commercial", "retail", "school", "university", "college", "hospital"]]]}).forEach(f => { const g = f.geometry, k = f.properties.class; (g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : []).forEach(P => { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; P[0].forEach(p => { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }); ZN.push({k, R:P[0], x0, x1, y0, y1}); }); }); }catch(e){}
    const tipo = (bd, A) => { if(bd.__tp && bd.__tp.hs === bd.__hs && bd.__tp.ft === bd.__ft && bd.__tp.nz === ZN.length) return bd.__tp; const kind = String(bd.kind || "yes"), lv = +bd.lv || 0, ft = bd.__ft || "", hs = bd.__hs || 0, small = /garage|shed|hut|carport|kiosk|roof|garages/.test(kind) || A < 35, p = bd.pts[0]; let z = ""; for(const q of ZN) if(p[1] > q.x0 && p[1] < q.x1 && p[0] > q.y0 && p[0] < q.y1 && inRing(p[1], p[0], q.R)){ z = q.k; break; }
      const pisos = lv || (hs ? Math.max(1, Math.round((hs - .7) / 3.1)) : 0), hab = /apartments|residential|^house|detached|terrace|office|hotel|hospital|school|university|public|civic|church/.test(kind) || bd.rel, fab = z === "industrial" || z === "retail" || z === "commercial";
      const pav = !small && !hab && ft !== "t" && A < 20000 && (/industrial|warehouse|hangar|manufacture|supermarket|barn|farm_auxiliary/.test(kind) && A > 90 || (!lv || lv < 3) && A > 180 && fab && !(hs > 12.5) || !lv && A > 650 && (bd.__me && !(hs > 12) || hs && hs < 8.8));
      const com = pav && (/retail|supermarket|commercial/.test(kind) || z === "retail" || z === "commercial"), esc = /school|university|college|hospital/.test(z) && A > 150 && !small && !pav && !/house|detached|terrace/.test(kind);
      const tall = !small && !pav && (pisos >= 3 || /apartments|commercial|office|retail|hotel|hospital|school|university|public|civic/.test(kind) || esc || A > 320); return bd.__tp = {small, pav, com, esc, tall, pisos, hs:bd.__hs, ft:bd.__ft, nz:ZN.length}; };
    const crFoto = (bd, base) => { const c = bd.__cr; if(!c) return null; return [0, 1, 2].map(i => Math.max(.62, Math.min(1.28, .3 + .7 * c[i] / base[i]))); };
    /* pavilhão ou loja grande: soco de betão, chapa canelada, portões, faixa de janelas em cima e cobertura de duas águas baixas com claraboias, na cor da fotografia */
    const nave = (bd, R, A, id, tp) => { const o = obb(R), W0 = Math.min(o.u1 - o.u0, o.v1 - o.v0), ret = A / o.area >= .88 && !bd.__enc && W0 > 7, H = bd.__hs ? Math.max(4.6, Math.min(14, bd.__hs)) : +bd.lv > 1 ? bd.lv * 3.4 : A > 2500 ? 9.4 : A > 900 ? 7.8 : 6.2, s = ringArea(R) > 0 ? 1 : -1, C1 = [[.95, .955, .96], [.8, .84, .88], [.62, .7, .8], [.9, .88, .82], [.7, .72, .73]][id % 5], rt = crFoto(bd, [150, 150, 147]) || [[1, 1, 1], [.86, .88, .9], [.8, .72, .66]][id % 3];
      H3.tint = null; walls(bk("mbet"), R, 0, 1.1, 2.8, 2.8); H3.tint = C1; walls(bk("chapa"), R, 1.1, H, 2.4, 2.4); H3.tint = null; const W = []; R.forEach((a, i) => { const b = R[(i + 1) % R.length], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); if(L < 5) return; const ux = dx / L, uz = dz / L, nx = s * uz, nz = -s * ux; W.push({a, L, ux, uz, nx, nz, d:livre ? livre((a[0] + b[0]) / 2 + nx, (a[1] + b[1]) / 2 + nz) - Math.min(L, 40) * .25 : 900 - L}); });
      const P = (w, t, y, e) => [w.a[0] + w.ux * t + w.nx * e, y, w.a[1] + w.uz * t + w.nz * e], X = (k, w, a, b, y0, y1, e, u, v) => b - a > .3 && quad(bk(k), P(w, a, y0, e), P(w, b, y0, e), P(w, b, y1, e), P(w, a, y1, e), [0, 0], [u || 1, 0], [u || 1, v || 1], [0, v || 1], [w.nx, 0, w.nz]), F = W.length ? W.reduce((a, b) => b.d < a.d ? b : a) : null;
      W.forEach(w => { const L = w.L; if(w === F){
          if(tp.com){ const a = L * .12, b = L * .88, h = Math.min(3.6, H - 1.6); X("mvid", w, a, b, .12, h, .06, Math.max(1, Math.round((b - a) / 5))); H3.tint = [[.75, .16, .14], [.1, .34, .62], [.12, .48, .3], [.93, .6, .1]][id % 4]; const q = P(w, L / 2, 0, .5); obox(bk("mreb"), q[0], q[2], w.ux, w.uz, b - a + .8, 1, h + .1, Math.min(H - .15, h + 1.35)); H3.tint = null; }
          else { const n = Math.max(1, Math.min(5, Math.floor((L - 3) / 8))), h = Math.min(4.4, H - 1.4), pz = L / (n + (L > 12 ? .6 : 0)); for(let i = 0; i < n; i++){ const m = pz * (i + .5); X("mgar", w, m - 1.9, m + 1.9, .03, h, .07); H3.tint = [1, .82, .2]; X("mfx", w, m - 2.12, m - 1.94, .03, 1.2, .1); X("mfx", w, m + 1.94, m + 2.12, .03, 1.2, .1); H3.tint = null; } if(L > 12){ X("mpor", w, L - 2.4, L - 1.35, .03, 2.3, .07); const q = P(w, L - 1.9, 0, .6); obox(bk("mreb"), q[0], q[2], w.ux, w.uz, 2, 1.2, 2.6, 2.75); } } }
        if(H > 5.2 && (w !== F || !tp.com)) for(let t = 2; t < L - 3.4; t += 5.2) X("mjan", w, t, t + 3.2, H - 1.75, H - .85, .05); });
      if(ret){ let {ux, uz, vx, vz, u0, u1, v0, v1} = o; if(u1 - u0 < v1 - v0){ [ux, uz, vx, vz, u0, u1, v0, v1] = [vx, vz, -ux, -uz, o.v0, o.v1, -o.u1, -o.u0]; } const ov = .3, V = (v1 - v0) / 2, h = Math.min(2.6, V * .17 + .25), vm = (v0 + v1) / 2, Q = (u, v, y) => [u * ux + v * vx, y, u * uz + v * vz], sl = Math.hypot(V, h);
        [-1, 1].forEach(k => { const e = vm + k * (V + ov), y = H - ov * h / V, n = [vx * k * h, V, vz * k * h], f = (t, a) => Q(a, vm + k * (V + ov) * (1 - t), y + (H + h - y) * t + .0), U = (u1 - u0) / 4, T1 = sl / 4; H3.tint = rt; quad(bk("chapT"), Q(u0 - ov, e, y), Q(u1 + ov, e, y), Q(u1 + ov, vm, H + h), Q(u0 - ov, vm, H + h), [0, 0], [U, 0], [U, T1], [0, T1], n); H3.tint = [.86, .93, .97];
          for(let a = u0 + 3.5; a < u1 - 2.5; a += 7.5){ const A1 = f(.18, a), B1 = f(.18, a + 1.1), C2 = f(.82, a + 1.1), D1 = f(.82, a); [A1, B1, C2, D1].forEach(q => { q[1] += .05; }); quad(bk("mfx"), A1, B1, C2, D1, [0, 0], [.3, 0], [.3, 2], [0, 2], n); } });
        H3.tint = C1; [[u0, -1], [u1, 1]].forEach(([u, k]) => tri(bk("chapa"), Q(u, v0, H), Q(u, v1, H), Q(u, vm, H + h), [0, 0], [V / 1.2, 0], [V / 2.4, h / 2.4], [ux * k, 0, uz * k])); H3.tint = null; }
      else { H3.tint = C1; walls(bk("chapa"), R, H, H + .7, 2.4, 2.4); H3.tint = null; walls(bk("cap"), R, H + .7, H + .82, 3, 3); H3.tint = rt; capFlat(bk("chapT"), R, H + .12, 4); H3.tint = null; if(A > 400){ const c = R.reduce((a, p) => [a[0] + p[0] / R.length, a[1] + p[1] / R.length], [0, 0]); if(inRing(c[0], c[1], R)) [-3, 3].forEach(k => obox(bk("mesc"), c[0] + o.ux * k, c[1] + o.uz * k, o.ux, o.uz, 2, 1.5, H + .1, H + 1.3)); } } };
    const PRE = new Map(), ROOF = new Map(); try{
      const cand = []; (D.bld || []).forEach(bd => { if(!bd.pts || bd.pts.length < 4) return; const P = bd.pts.slice(0, bd.pts[0][0] === bd.pts[bd.pts.length - 1][0] && bd.pts[0][1] === bd.pts[bd.pts.length - 1][1] ? -1 : undefined);
        if(P.length < 3 || !near(P[0], 420)) return; const R0 = P.map(p => { const q = mx(p[0], p[1]); return [q.x, q.z]; }); if(Math.abs(ringArea(R0)) < 12) return;
        const m0v = nMov, R = clipBehind(R0); PRE.set(bd, R); bd.__cut = !!R && R !== R0 && nMov === m0v; if(!R) return; const A = Math.abs(ringArea(R)), kind = String(bd.kind || "yes"), lv = +bd.lv || 0;
        const TP = tipo(bd, A), small = TP.small, tall = TP.tall;
        if(bd.rel || TP.pav) return; const o = obb(R), pitched = /^(gabled|hipped|pyramidal|half-hipped|mansard|gambrel|round)$/.test(bd.roof || "");
        const ft = bd.__ft || ""; bd.__rs = null; if(tall){ const q = pitched || ft === "t"; cand.push({bd, R, A, ft, ok:q && lv <= 5 && A < 1100 && A / o.area >= .86, want:q}); return; }   /* prédio encostado também conta para o conjunto */
        let ok = !/^(flat|skillion)$/.test(bd.roof || "") && A / o.area >= .86 && o.area <= 450; if(!ok && (pitched || ft === "t" || ft === "c") && A < 900){ bd.__rs = cobre(R, o, A); ok = !!bd.__rs; } cand.push({bd, R, A, ft, ok, want:pitched || (ft ? ft !== "p" : Math.abs(bd.id || 0) % 5 !== 0)}); });
      /* v841: nenhuma casa por cima de outra. Da maior para a mais pequena: a que está quase toda dentro de outra (repetida no OpenStreetMap) sai;
         a que só entra um pouco é cortada pela parede da vizinha */
      { const E = []; PRE.forEach((R, bd) => { if(R) E.push({bd, R, A:Math.abs(ringArea(R))}); }); E.sort((a, b) => b.A - a.A); const g0 = new Map(), GQ = 15, cel = (R, f) => { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; R.forEach(p => { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }); for(let a = Math.floor(x0 / GQ); a <= Math.floor(x1 / GQ); a++) for(let b = Math.floor(z0 / GQ); b <= Math.floor(z1 / GQ); b++) f(a * 100003 + b); };
        const fundo = (p, R) => { if(!inRing(p[0], p[1], R)) return 0; let d = 1e9; for(let i = 0; i < R.length; i++){ const a = R[i], b = R[(i + 1) % R.length], dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz, t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L2)) : 0; d = Math.min(d, Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t)); } return d; };
        const pontos = R => { let cx = 0, cz = 0; R.forEach(p => { cx += p[0]; cz += p[1]; }); cx /= R.length; cz /= R.length; const O = [[cx, cz]]; R.forEach((p, i) => { const q = R[(i + 1) % R.length]; O.push([p[0] + (cx - p[0]) * .04, p[1] + (cz - p[1]) * .04], [p[0] + (cx - p[0]) * .5, p[1] + (cz - p[1]) * .5], [(p[0] + q[0]) / 2 + (cx - (p[0] + q[0]) / 2) * .04, (p[1] + q[1]) / 2 + (cz - (p[1] + q[1]) / 2) * .04]); }); return O; };
        let nRep = 0, nRc = 0; E.forEach(e => { const V = new Set(); cel(e.R, k => (g0.get(k) || []).forEach(o => V.add(o))); for(const o of V){ if(!e.R) break; const S = pontos(e.R), d = S.map(p => fundo(p, o.R)), n = d.filter(x => x > .4).length; if(!n && !pontos(o.R).some(p => fundo(p, e.R) > .4)) continue;
              if(n / S.length > .6){ e.R = null; nRep++; break; } const A0 = Math.abs(ringArea(e.R)), sg = ringArea(o.R) > 0 ? 1 : -1; let best = null; for(let i = 0; i < o.R.length; i++){ const a = o.R[i], b = o.R[(i + 1) % o.R.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if(L < 1) continue; const nx = sg * (b[1] - a[1]) / L, nz = -sg * (b[0] - a[0]) / L, f = p => (p[0] - a[0]) * nx + (p[1] - a[1]) * nz - .06, O = [];
                for(let j = 0; j < e.R.length; j++){ const P = e.R[j], Q = e.R[(j + 1) % e.R.length], fp = f(P), fq = f(Q); if(fp >= 0) O.push(P); if((fp >= 0) !== (fq >= 0)){ const t = fp / (fp - fq); O.push([P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t]); } } if(O.length < 3) continue; const A = Math.abs(ringArea(O)); if(!best || A > best.A) best = {A, O}; }
              if(best && best.A > Math.max(12, A0 * .5)){ e.R = best.O; e.bd.__cut = true; nRc++; } else { e.R = null; nRep++; } }
          if(e.R) cel(e.R, k => { const L = g0.get(k); if(L) L.push(e); else g0.set(k, [e]); }); PRE.set(e.bd, e.R); e.bd.__rep = !e.R; });
        for(let i = cand.length - 1; i >= 0; i--){ const R = PRE.get(cand[i].bd); if(!R) cand.splice(i, 1); else { cand[i].R = R; cand[i].A = Math.abs(ringArea(R)); } }
        if(nRep + nRc && nRep + ":" + nRc !== H3.lrep){ H3.lrep = nRep + ":" + nRc; log("vista 3D: casas sobrepostas", {repetidasTiradas:nRep, cortadas:nRc}); } }
      const par = cand.map((_, i) => i), fnd = i => par[i] === i ? i : (par[i] = fnd(par[i])), VG = new Map(), VC = 3;
      cand.forEach((c, i) => c.R.forEach(p => { const k = Math.floor(p[0] / VC) + "," + Math.floor(p[1] / VC); if(!VG.has(k)) VG.set(k, []); VG.get(k).push(i); }));
      const dSeg = (p, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz, t = L2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L2)) : 0; return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t); };
      cand.forEach((c, i) => c.R.forEach(p => { const gx = Math.floor(p[0] / VC), gz = Math.floor(p[1] / VC);
        for(let a = -1; a <= 1; a++) for(let b = -1; b <= 1; b++) (VG.get((gx + a) + "," + (gz + b)) || []).forEach(j => { if(j === i || fnd(i) === fnd(j)) return; const R2 = cand[j].R;
          if(inRing(p[0], p[1], R2)){ par[fnd(i)] = fnd(j); return; }   /* v820: sobrepostas (uma planta dentro da outra) também contam */
          for(let k = 0; k < R2.length; k++) if(dSeg(p, R2[k], R2[(k + 1) % R2.length]) < .8){ par[fnd(i)] = fnd(j); break; } }); }));
      /* casas cujos cantos caem dentro de uma planta grande (longe dos cantos desta): procura pela caixa de cada planta */
      const BG = new Map(), BC2 = 20; cand.forEach((c, i) => { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; c.R.forEach(p => { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); });
        for(let a = Math.floor(x0 / BC2); a <= Math.floor(x1 / BC2); a++) for(let b = Math.floor(z0 / BC2); b <= Math.floor(z1 / BC2); b++){ const k = a + "," + b; if(!BG.has(k)) BG.set(k, []); BG.get(k).push(i); } });
      cand.forEach((c, i) => c.R.forEach(p => (BG.get(Math.floor(p[0] / BC2) + "," + Math.floor(p[1] / BC2)) || []).forEach(j => { if(j !== i && fnd(i) !== fnd(j) && inRing(p[0], p[1], cand[j].R)) par[fnd(i)] = fnd(j); })));
      const grp = new Map(); cand.forEach((c, i) => { const r = fnd(i); if(!grp.has(r)) grp.set(r, []); grp.get(r).push(c); });
      let nMix = 0; grp.forEach(L => { const lead = L.reduce((a, b) => b.A > a.A ? b : a), roof = lead.want && L.every(c => c.ok); if(L.length > 1 && !roof && L.some(c => c.ok && c.want)) nMix++; if(L.length > 1) L.forEach(c => { c.bd.__enc = 1; const g = L.filter(q => Math.abs(q.A - c.A) < c.A * .14); c.bd.__gem = g.length > 1 ? Math.min(...g.map(q => Math.abs(q.bd.id || 0))) : 0; }); L.forEach(c => ROOF.set(c.bd, c.ft ? c.want && c.ok : roof)); });
      if(nMix && nMix !== H3.lmix){ H3.lmix = nMix; try{ log("vista 3D: casas encostadas com telhado e terraço unificadas", {grupos:nMix}); }catch(e){} }
      H3.roofGroups = grp.size; H3.roofCand = cand.length;
    }catch(e){ try{ log("vista 3D: erro ao decidir telhados", {m:String(e && e.message || e).slice(0, 120)}); }catch(_){} }
    /* v836: casas que se sobrepõem um pouco e são cortadas pela mesma linha do passeio ficavam com as fachadas exatamente no mesmo plano: a placa
       gráfica ora mostrava uma, ora a outra (a textura piscava). A segunda fachada recua 15 cm (30, 45… se houver mais) */
    const FG = new Map(), FC = 12; let nRec = 0, nBico = 0, nProp = 0;
    const celas = (a, b, f) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), m = Math.max(1, Math.ceil(L / FC * 2)); let u = ""; for(let i = 0; i <= m; i++){ const k = Math.floor((a[0] + (b[0] - a[0]) * i / m) / FC) + "," + Math.floor((a[1] + (b[1] - a[1]) * i / m) / FC); if(k !== u){ u = k; f(k); } } };
    const igual = (a, b, nx, nz, meu) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L; let r = false; celas(a, b, k0 => { if(r) return; const [cx, cz] = k0.split(",").map(Number);
        for(let x = cx - 1; x <= cx + 1 && !r; x++) for(let z = cz - 1; z <= cz + 1 && !r; z++){ const Q = FG.get(x + "," + z); if(Q) for(const e of Q){ if(e.nx * nx + e.nz * nz < .9995) continue;   /* mesmo lado, menos de 2° */
          const d1 = (e.a[0] - a[0]) * nx + (e.a[1] - a[1]) * nz, d2 = (e.b[0] - a[0]) * nx + (e.b[1] - a[1]) * nz; if(Math.min(Math.abs(d1), Math.abs(d2)) > .1 && d1 * d2 > 0) continue; if(Math.max(Math.abs(d1), Math.abs(d2)) > 1.2) continue;
          const t1 = (e.a[0] - a[0]) * ux + (e.a[1] - a[1]) * uz, t2 = (e.b[0] - a[0]) * ux + (e.b[1] - a[1]) * uz; if(Math.min(L, Math.max(t1, t2)) - Math.max(0, Math.min(t1, t2)) > .15){ r = true; break; } } } }); if(!r && meu) for(const e of meu){ if(e.a === a || e.b === a || e.a === b || e.b === b || e.nx * nx + e.nz * nz < .9995) continue; const d1 = (e.a[0] - a[0]) * nx + (e.a[1] - a[1]) * nz, d2 = (e.b[0] - a[0]) * nx + (e.b[1] - a[1]) * nz; if(Math.max(Math.abs(d1), Math.abs(d2)) > .1) continue;
        const t1 = (e.a[0] - a[0]) * ux + (e.a[1] - a[1]) * uz, t2 = (e.b[0] - a[0]) * ux + (e.b[1] - a[1]) * uz; if(Math.min(L, Math.max(t1, t2)) - Math.max(0, Math.min(t1, t2)) > .15){ nProp++; return true; } }
      return r; };
    /* v837: «bicos» na planta de uma só casa: a parede avança, recua e volta a avançar na mesma linha (0 → 10 → 9 → 15 m). O bocado 9–10 ficava com
       duas paredes iguais no mesmo plano, com a textura desencontrada, a piscar. Tira o vértice que sobra (e os vértices repetidos) */
    const limpa = R0 => { let R = R0, mudou = true, voltas = 0; while(mudou && R.length > 3 && voltas++ < 40){ mudou = false; const N = R.length;
        for(let i = 0; i < N; i++){ const a = R[(i + N - 1) % N], b = R[i], c = R[(i + 1) % N], ux = b[0] - a[0], uz = b[1] - a[1], vx = c[0] - b[0], vz = c[1] - b[1], l1 = Math.hypot(ux, uz), l2 = Math.hypot(vx, vz);
          const rep = l2 < .03, bico = !rep && l1 > .03 && ux * vx + uz * vz < 0 && Math.abs(ux * vz - uz * vx) / Math.max(l1, l2) < .12; if(!rep && !bico) continue; if(bico) nBico++; R = R.filter((_, k) => k !== i); mudou = true; break; } }
      return R; };
    const separa = R0 => { const R = limpa(R0).map(p => p.slice()), sg = ringArea(R) > 0 ? 1 : -1, N = R.length, meu = [];
      for(let i = 0; i < N; i++){ const a = R[i], b = R[(i + 1) % N], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if(L < .3) continue; const nx = sg * (b[1] - a[1]) / L, nz = -sg * (b[0] - a[0]) / L;
        for(let k = 0; k < 4 && igual(a, b, nx, nz, meu); k++){ a[0] -= nx * .15; a[1] -= nz * .15; b[0] -= nx * .15; b[1] -= nz * .15; if(!k) nRec++; } meu.push({a, b, nx, nz}); }
      for(let i = 0; i < N; i++){ const a = R[i], b = R[(i + 1) % N], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if(L < .3) continue; const e = {a, b, nx:sg * (b[1] - a[1]) / L, nz:-sg * (b[0] - a[0]) / L}; celas(a, b, k => { const Q = FG.get(k); if(Q) Q.push(e); else FG.set(k, [e]); }); }
      return R; };
    const m0 = mx(c0.lat, c0.lng), longe = R => { let d = inRing(m0.x, m0.z, R) ? 0 : 1e9; for(let i = 0; i < R.length; i++){ const a = R[i], b = R[(i + 1) % R.length], dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz, t = L2 ? Math.max(0, Math.min(1, ((m0.x - a[0]) * dx + (m0.z - a[1]) * dz) / L2)) : 0; d = Math.min(d, Math.hypot(a[0] + dx * t - m0.x, a[1] + dz * t - m0.z)); } return d; };
    let RZ = 400;
    /* v847: moradia moderna — poucas aberturas e com intenção: frente para a rua com garagem, entrada em ripado de madeira e um grande envidraçado; em cima, um só vão
       largo (nas de cobertura plana, dentro de um volume saliente antracite, branco ou de madeira); atrás, a sala aberta para o jardim; dos lados, um rasgo ou uma janela */
    /* v848: dez moradias modernas diferentes. A escolha fica presa a cada casa e evita repetir a de uma vizinha a menos de 45 m */
    const VAR = H3.vr = H3.vr && H3.vr.size < 5000 ? H3.vr : new Map(), qual = (id, x, z, flat, LV) => { const P = LV || (flat ? [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] : [3, 4, 7, 9, 1]), o = {lat:PO.lat - z / MGR, lng:PO.lon + x / (MGR * Math.cos(PO.lat * Math.PI / 180))}, kx = KX(c0.lat), e = VAR.get(id); if(e && P.includes(e.v)) return e.v; const T = new Set(); VAR.forEach(q => { if(Math.abs(q.a - o.lat) * KY < 45 && Math.abs(q.o - o.lng) * kx < 45) T.add(q.v); }); const h = Math.floor(id * 2.399963) % P.length; let v = P[h]; for(let i = 0; i < P.length; i++){ const c = P[(h + i * 3) % P.length]; if(!T.has(c)){ v = c; break; } } VAR.set(id, {v, a:o.lat, o:o.lng}); return v; };
    const GAR = new Map(), PRT = new Map();   /* v858: portão de garagem e porta de cada casa, para abrir o muro mesmo em frente */
    const vaos = (R, H, id, bd, flat, cor, est, vr) => { const s = ringArea(R) > 0 ? 1 : -1, W = [], luz = (id >> 3) % 5 < 2 ? "L" : ""; let cx = 0, cz = 0; R.forEach(p => { cx += p[0]; cz += p[1]; }); cx /= R.length; cz /= R.length; const perto = Math.hypot(cx - m0.x, cz - m0.z) < 260;
      for(let i = 0; i < R.length; i++){ const a = R[i], b = R[(i + 1) % R.length], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); if(L < 3.2) continue; const ux = dx / L, uz = dz / L, nx = s * uz, nz = -s * ux; W.push({a, L, ux, uz, nx, nz, d:L >= 5 && perto && livre ? livre((a[0] + b[0]) / 2 + nx, (a[1] + b[1]) / 2 + nz) : 900 - L}); }
      if(!W.length) return; const F = W.reduce((p, q) => q.d < p.d ? q : p), T2 = W.filter(w => w !== F && w.L >= 5).sort((p, q) => (p.nx * F.nx + p.nz * F.nz) - (q.nx * F.nx + q.nz * F.nz))[0], dois = H > 4.6;
      const vao = (k, w, s0, s1, y0, y1, of) => { if(s1 - s0 < .3) return; if(w === F && (k === "mgar" || k === "mpor" || k === "mptr")){ const m = (s0 + s1) / 2; (k === "mgar" ? GAR : PRT).set(id, {x:w.a[0] + w.ux * m, z:w.a[1] + w.uz * m, nx:w.nx, nz:w.nz}); } const lg = /^m(rip|esc|ped|bet|fx)$/.test(k), U = lg ? (s1 - s0) / 2.4 : 1, V = lg ? (y1 - y0) / 2.4 : 1, p = (t, y) => [w.a[0] + w.ux * t + w.nx * (of || .05), y, w.a[1] + w.uz * t + w.nz * (of || .05)]; quad(bk(k), p(s0, y0), p(s1, y0), p(s1, y1), p(s0, y1), [0, 0], [U, 0], [U, V], [0, V], [w.nx, 0, w.nz]); };
      W.forEach((w, i) => { const L = w.L, rev = (id >> 1) % 2, X = (k, a, b, y0, y1, of) => rev ? vao(k, w, L - b, L - a, y0, y1, of) : vao(k, w, a, b, y0, y1, of);
        /* caixa saliente: de a a b ao longo da parede, avança «of» metros a partir de «d0» */
        const Bx = (k, a, b, y0, y1, of, tint, d0) => { const m = (a + b) / 2, t = rev ? L - m : m, e = (d0 || 0) + of / 2; H3.tint = tint || null; obox(bk(k), w.a[0] + w.ux * t + w.nx * e, w.a[1] + w.uz * t + w.nz * e, w.ux, w.uz, b - a, of, y0, y1); H3.tint = null; };
        if(est){   /* tradicional: parede caiada, rodapé e cunhais de cor, janelas pequenas com portadas, porta de madeira */
          const FX = [[.16, .34, .62], [.86, .62, .2], [.55, .55, .53], [.62, .27, .18], null][id % 5], jt = "mjt" + (id >> 2) % 3, jan = (m, y) => X(jt + (luz && (Math.round(m + y) + i) % 3 ? "L" : ""), m - .75, m + .75, y, y + 1.35); if(FX){ H3.tint = FX; X("mfx", 0, L, 0, .7, .03); if(L > 5){ X("mfx", 0, .28, .7, H, .03); X("mfx", L - .28, L, .7, H, .03); } H3.tint = null; }
          if(w === F){ const pt = L > 8 ? L * .5 : L * .3; X("mptr", pt - .55, pt + .55, .02, 2.25); if(L > 8){ jan(L * .22, .95); jan(L * .78, .95); } else if(L > 4.6) jan(L * .7, .95); if(dois){ if(L > 11 && id % 2){ jan(L * .2, 3.9); jan(L * .5, 3.9); jan(L * .8, 3.9); } else if(L > 6){ jan(L * .27, 3.9); jan(L * .73, 3.9); } else jan(L * .5, 3.9); } }
          else if(w === T2){ X("mptr", L * .3 - .5, L * .3 + .5, .02, 2.2); jan(L * .68, .95); if(dois){ jan(L * .3, 3.9); jan(L * .7, 3.9); } } else if(L > 5 && (id + i) % 2) jan(L * .5, dois ? 3.9 : .95); return; }
        if(w === F){ const g = L >= 9.5, y2 = Math.min(H - .55, 5.75), top = flat ? H + .34 : H - .1, W1 = [1, 1, 1], v = dois && L >= 7.5 ? vr : -1, re = (kE, sg) => { let p = .7; if(g && !sg){ X("mgar", p, p + 2.8, .02, 2.35, .07); p += 3.5; } if(L >= 5.2){ if(kE) X(kE, p, p + 2.1, 0, 2.85, .04); X("mpor", p + .5, p + 1.55, .02, 2.3, .08); p += 2.8; } const q = L - .7 - p; if(q >= 1.5) X("mvid" + luz, p, p + Math.min(4.6, q), .06, 2.4, .07); return p; }, pala = p => Bx("mreb", p - .3, p + 2.4, 2.95, 3.13, 1.1, cor);
          if(v < 0){ re("mrip"); if(L >= 5.2) pala(g ? 4.2 : .7); if(dois){ const l = Math.min(3.4, L * .46); X("mvid" + luz, L * .5 - l / 2, L * .5 + l / 2, 3.55, y2); } return; }
          if(v === 0 || v === 2){ const k = v ? "mrip" : "mesc", l = Math.max(4.2, Math.min(8.5, L * (v ? .44 : .56))), a = v ? .3 : L - .3 - l; re(v ? "mesc" : "mrip"); Bx(k, a, a + l, 2.9, top, 1); X("mvid" + luz, a + l * .16, a + l * .84, 3.3, y2, 1.05); if(v){ X("mjan", L - 2.6, L - 1.9, 3.4, y2); if(L > 10) X("mjan", L - 4.2, L - 3.5, 3.4, y2); } else if(a > 3) X("mjan", a * .5 - .32, a * .5 + .32, 3.5, y2); }
          else if(v === 1){ X("mped", 0, L, 0, 2.9, .03); re("mrip"); Bx("mreb", .3, L - .3, 2.9, top, .8, W1); X("mvid" + luz, L * .42, L * .88, 3.3, y2, .85); X("mjan", L * .16, L * .16 + .6, 3.3, y2, .85); }
          else if(v === 3){ X("mvid" + luz, L * .42, L - .5, .06, 2.6); X("mpor", L * .42 - 1.5, L * .42 - .4, .02, 2.4); if(g) X("mgar", .5, 3.2, .02, 2.35); Bx("mreb", .2, L - .2, 2.85, 3.08, 1.7, W1); Bx("mesc", .4, .54, 0, 2.85, .14, null, 1.45); Bx("mesc", L - .54, L - .4, 0, 2.85, .14, null, 1.45); X("mjan", L * .14, L * .86, 4.35, Math.min(H - .6, 5.35)); }
          else if(v === 4){ re("mrip"); const a = L * .3, b = L - .3; Bx("mreb", a, b, 2.85, 3.05, 1.35, W1); X("glass", a + .05, b - .05, 3.05, 4, 1.3); X("mvid" + luz, a + .4, a + (b - a) * .44, 3.08, y2); X("mvid", a + (b - a) * .56, b - .4, 3.08, y2); X("mrip", a + (b - a) * .44, a + (b - a) * .56, 3.08, y2, .04); }
          else if(v === 5){ const a = g ? 4 : .6; if(g) X("mgar", .6, 3.4, .02, 2.35); Bx("mped", a, a + 2.5, 0, H + 1, .55); X("mpor", a + .7, a + 1.8, .02, 2.3, .63); X("mjan" + luz, a + 1, a + 1.5, 3.2, H + .3, .6); const c = a + 3; if(L - c > 1.8){ X("mvid", c, L - .6, .06, 2.4); X("mvid" + luz, c, L - .6, 3.5, y2); } }
          else if(v === 6){ re("mrip"); const a = g ? L * .3 : .3, b = L - .3; X("mesc", a, b, 3.05, H, .03); Bx("mreb", a, b, 2.85, 3.08, .95, W1); Bx("mreb", a, b, top - .25, top, .95, W1); Bx("mreb", a, a + .24, 3.08, top - .25, .95, W1); Bx("mreb", b - .24, b, 3.08, top - .25, .95, W1); X("mvid" + luz, a + .7, a + (b - a) * .62, 3.12, y2 - .1); X("mrip", a + (b - a) * .72, b - .5, 3.1, y2, .06); }
          else if(v === 7){ re(""); X("mjan" + luz, L * .1, L * .9, 4.1, 5.05); X("mrip", g ? 3.9 : .5, g ? 6.6 : 3.2, 0, 3, .03); }
          else if(v === 8){ X("mesc", 0, L, 0, 2.9, .03); re("mrip"); Bx("mreb", .02, L - .02, 2.9, top, 1.25, cor); X("mvid" + luz, L * .1, L * .5, 3.3, y2, 1.3); X("mjan", L * .66, L * .66 + 1.7, 3.9, y2, 1.3); }
          else { re("mesc"); X("mvid" + luz, L * .1, L * .9, 3.25, y2); const st = 1.25; for(let t = L * .1; t < L * .9 - .5; t += st) Bx("mrip", t, t + .5, 3.1, y2 + .15, .12, null, .08); Bx("mreb", L * .06, L * .94, 2.9, 3.1, .5, W1); }
          return; }
        if(w === T2){ const l = Math.min(5.4, L * .5); X("mvid", L * .5 - l / 2, L * .5 + l / 2, .06, 2.45); if(dois){ X("mjan" + luz, L * .27 - .8, L * .27 + .8, 3.9, 5.4); if(L >= 9) X("mjan", L * .73 - .8, L * .73 + .8, 3.9, 5.4); } return; }
        if(L < 4.5) return; const t = (id + i) % 3; if(t === 0 && dois) X("mjan" + luz, L * .62 - .3, L * .62 + .3, .7, Math.min(H - .8, 5.5)); else if(t === 1 || !dois) X("mjan", L * .5 - 1.1, L * .5 + 1.1, dois ? 4.7 : 1.75, dois ? 5.35 : 2.4); else X("mjan", L * .35 - .7, L * .35 + .7, 3.9, 5.3); }); };
    const TIPOS = {"moradia isolada":0, "moradia em banda":0, "prédio encostado":0, "prédio isolado":0, "pavilhão":0, "loja grande":0, "escola ou hospital":0, anexo:0, igreja:0};
    const casa = bd => { if(!bd.pts || bd.pts.length < 4) return; const P = bd.pts[0][0] === bd.pts[bd.pts.length - 1][0] && bd.pts[0][1] === bd.pts[bd.pts.length - 1][1] ? bd.pts.slice(0, -1) : bd.pts.slice();
      if(P.length < 3) return; const R0 = P.map(p => { const q = mx(p[0], p[1]); return [q.x, q.z]; }); if(longe(R0) >= RZ) return; const LL = P.map(p => [p[1], p[0]]); if(onRoad(LL)){ H3.polys.push(LL); return; } if(Math.abs(ringArea(R0)) < 12) return;
      let R = PRE.has(bd) ? PRE.get(bd) : clipBehind(R0); if(!R){ nDrop++; H3.polys.push(LL); return; }   /* o bloco do mapa vetorial também fica escondido */ if(PRE.has(bd) ? bd.__cut : R !== R0) nCut++; const A = Math.abs(ringArea(R)); if(A < 12 || A > 20000) return; R = separa(R);
      const id = Math.abs(bd.id || n), kind = String(bd.kind || "yes"), lv = +bd.lv || 0;
      const TP = tipo(bd, A), small = TP.small, tall = TP.tall, pv = TP.pisos;
      let H = small ? 3 : tall ? (pv ? pv * 3.1 + .6 : A > 1400 ? 19 : A > 800 ? 16 : A > 500 ? 13 : 10.5) : (pv > 0 ? Math.max(3.4, Math.min(3, pv) * 3.1) : 6.4);
      H = Math.min(60, H) + (id % 11) * .04; n++;   /* v836: coberturas vizinhas nunca exatamente à mesma altura */  H3.polys.push(LL); H3.ids.add(bd.id); H3.anc = HS.length; HS.push(R); HQ.push({R, id, t:tall || TP.pav ? 2 : small ? 1 : 0, flat:ROOF.get(bd) === false}); TIPOS[bd.rel ? "igreja" : TP.pav ? (TP.com ? "loja grande" : "pavilhão") : small ? "anexo" : TP.esc ? "escola ou hospital" : tall ? (bd.__enc ? "prédio encostado" : "prédio isolado") : bd.__enc ? "moradia em banda" : "moradia isolada"]++;
      /* v802: cor do OSM (building:colour / roof:colour), suavizada; igrejas brancas com torre sineira */
      const tintOf = cs => { try{ if(!cs) return null; const c = new T.Color(); c.setStyle(String(cs).trim().replace(/^([0-9a-f]{6})$/i, "#$1")); c.lerp(new T.Color(1, 1, 1), .25); return [c.r, c.g, c.b]; }catch(e){ return null; } };
      const wT = bd.rel ? [1, 1, 1] : tintOf(bd.col), rT = tintOf(bd.rcol) || (bd.__ft === "t" ? crFoto(bd, [138, 82, 60]) : null), rP = bd.__ft === "p" || bd.__ft === "c" ? crFoto(bd, [150, 149, 146]) : null; H3.tint = null; if(TP.pav && !bd.rel){ nave(bd, R, A, id, TP); return; }
      if(bd.rel && !tall && !small){ H3.tint = wT; const o = obb(R), Hh = Math.max(H, 8); walls(bk("cas0"), R, 0, Hh, 7, 6.4); H3.tint = rT; hipRoof(bk("tile"), o, Hh, .3); H3.tint = [1, 1, 1];
        const tx = (o.u1 - 2.4) * o.ux + ((o.v0 + o.v1) / 2) * o.vx, tz = (o.u1 - 2.4) * o.uz + ((o.v0 + o.v1) / 2) * o.vz, TH = Hh + 9; obox(bk("cas0"), tx, tz, o.ux, o.uz, 4.4, 4.4, 0, TH);
        const P = (a, b) => [tx + o.ux * a + o.vx * b, TH, tz + o.uz * a + o.vz * b], top = [tx, TH + 3.4, tz], c4 = [P(-2.4, -2.4), P(2.4, -2.4), P(2.4, 2.4), P(-2.4, 2.4)]; H3.tint = rT;
        for(let i = 0; i < 4; i++){ const a = c4[i], b = c4[(i + 1) % 4], m = [(a[0] + b[0]) / 2 - tx, 1.5, (a[2] + b[2]) / 2 - tz]; tri(bk("tile"), a, b, top, [0, 0], [2, 0], [1, 1.6], m); } H3.tint = null; return; }
      const PAL = [[.97, .965, .945], [.93, .925, .9], [.86, .86, .85], [.9, .86, .79], [.98, .975, .965], [.8, .79, .77]], PAL2 = PAL.concat([[.78, .74, .68], [.88, .84, .76], [.7, .71, .72], [.96, .93, .86]]), cor = wT || PAL[id % 6];
      if(small){ if(ROOF.get(bd)){ H3.tint = cor; walls(bk("mreb"), R, 0, H, 4, 4); H3.tint = rT; hipRoof(bk("tile"), obb(R), H, bd.__enc ? .02 : .25); H3.tint = null; capFlat(bk("conc"), R, H - .15, 3); return; }
        H3.tint = cor; walls(bk("mreb"), R, 0, H, 4, 4); H3.tint = null; walls(bk("cap"), R, H, H + .22, 3, 3); capFlat(bk("conc"), R, H, 3); return; }
      if(!tall){   /* moradia */
        /* v812: com telhado → construção tradicional portuguesa; cobertura plana → moradia moderna modular.
           O telhado só vai onde a planta é quase retangular (senão o telhado ficava maior do que as paredes) */
        const o = obb(R), fit = A / o.area, pitched = /^(gabled|hipped|pyramidal|half-hipped|mansard|gambrel|round)$/.test(bd.roof || ""),
          flat = ROOF.has(bd) ? !ROOF.get(bd) : /^(flat|skillion)$/.test(bd.roof || "") || fit < .86 || o.area > 450 || (!pitched && id % 5 === 0);
        const ft = bd.__ft || "", est = !bd.rel && (ft === "t" || (!ft && !flat && (!!rT || (bd.__gem || id) % 5 > 2))), vr = est ? -1 : qual(bd.__gem || id, (R[0][0] + R[1][0]) / 2, (R[0][1] + R[1][1]) / 2, flat), c2 = est ? (wT || [[.985, .98, .965], [.97, .955, .92], [.99, .985, .975], [.95, .9, .78], [.98, .97, .95]][(id >> 1) % 5]) : wT || (vr === 1 || vr === 6 ? PAL[id % 2 * 4] : vr === 8 ? [.93, .925, .9] : PAL2[(id * 7 + vr) % PAL2.length]); H3.tint = vr === 7 ? null : c2; walls(bk(vr === 7 ? "mbet" : "mreb"), R, 0, H, vr === 7 ? 2.8 : 4, vr === 7 ? 2.8 : 4); H3.tint = null; vaos(R, H, id, bd, flat, c2, est, vr); H3.nv = H3.nv || {}; H3.nv[est ? "tradicional" : "moderna" + (vr + 1)] = (H3.nv[est ? "tradicional" : "moderna" + (vr + 1)] || 0) + 1;
        if(!flat){ H3.tint = est ? rT : bd.__ft === "c" ? crFoto(bd, [105, 106, 109]) : rT; (bd.__rs || [o]).forEach(q => hipRoof(bk(est ? "tile" : "telg"), q, H, bd.__enc ? .02 : .35)); H3.tint = null; capFlat(bk("conc"), R, H - .15, 3); if(est && id % 3 && !bd.__enc){ const q = (bd.__rs || [o])[0], a = q.u0 + (q.u1 - q.u0) * .3, b = q.v0 + (q.v1 - q.v0) * .3, x = a * q.ux + b * q.vx, z = a * q.uz + b * q.vz; H3.tint = [1, 1, 1]; obox(bk("mreb"), x, z, q.ux, q.uz, .75, .6, H, H + 2.5); obox(bk("mreb"), x, z, q.ux, q.uz, .95, .8, H + 2.5, H + 2.68); H3.tint = null; } }
        else if(est){ H3.tint = rT; capFlat(bk("tile"), R, H + .06, 2.2); H3.tint = [1, 1, 1]; walls(bk("mreb"), R, H, H + .08, 4, 4); H3.tint = null; }   /* telha, mas a planta não dá para desenhar as águas */
        else { H3.tint = cor; walls(bk("mreb"), R, H, H + .24, 4, 4); H3.tint = null; walls(bk("cap"), R, H + .24, H + .32, 3, 3); H3.tint = rP; capFlat(bk("cob"), R, H + .05, 3); H3.tint = null;
          if(id % 3 === 0 && A > 60 && o.u1 - o.u0 > 7 && o.v1 - o.v0 > 6 && fit > .8){ const cu = (o.u0 + o.u1) / 2, cv = (o.v0 + o.v1) / 2, q = (a, b, y) => [(cu + a) * o.ux + (cv + b) * o.vx, y, (cu + a) * o.uz + (cv + b) * o.vz]; [-1.9, 1.9].forEach(k => quad(bk("msol"), q(k - 1.7, -1.1, H + .15), q(k + 1.7, -1.1, H + .15), q(k + 1.7, 1.1, H + .75), q(k - 1.7, 1.1, H + .75), [0, 0], [1, 0], [1, 1], [0, 1], [0, 1, 0])); } }
        H3.tint = null; return; }
      /* prédio */
      /* v849: fachada conforme o que o mapa e a fotografia aérea dizem — escritórios só onde o mapa o indica; telha → prédio antigo ou dos anos 70 a 90; o resto, habitação */
      { const o = obb(R), ft = bd.__ft || "", tl = ROOF.has(bd) ? ROOF.get(bd) : /^(gabled|hipped|pyramidal|half-hipped|mansard)$/.test(bd.roof || "") && H <= 16 && A / o.area >= .86, lj = /commercial|retail/.test(kind) || (!/office|hospital|school|university|public|civic/.test(kind) && A > 260 && id % 3 === 0 && H > 6), gH = lj ? 3.9 : 0;
        const P = /office|commercial/.test(kind) ? [10, 11] : TP.esc || /hospital|school|university|public|civic/.test(kind) ? [11, 6] : bd.__enc && (tl || ft === "t") ? (H > 16 ? [5, 7, 8, 9] : [7, 8, 9]) : bd.__enc && ft === "p" ? [0, 1, 3, 5] : !bd.__enc && A > 260 && H > 12 && ft === "p" ? [0, 2, 4, 1] : tl ? (H > 13.5 ? [5, 6, 7, 8, 9] : [7, 8, 9, 5, 6]) : ft === "t" ? [5, 6] : ft === "p" ? [0, 1, 2, 3, 4, 0, 1, 2, 3, 4, 5] : [0, 1, 2, 3, 4, 5, 6];
        const s = ringArea(R) > 0 ? 1 : -1, PW = []; let mL = 0, md = 1e9, cx = 0, cz = 0; R.forEach(p => { cx += p[0]; cz += p[1]; }); cx /= R.length; cz /= R.length; const dc = Math.hypot(cx - m0.x, cz - m0.z);
        R.forEach((a, i) => { const b = R[(i + 1) % R.length], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); if(L < .05) return; const ux = dx / L, uz = dz / L, nx = s * uz, nz = -s * ux, d = L > 4 && dc < 300 && livre ? livre((a[0] + b[0]) / 2 + nx, (a[1] + b[1]) / 2 + nz) : 900 - L; PW.push({a, b, L, ux, uz, nx, nz, d}); mL = Math.max(mL, L); if(L > 4) md = Math.min(md, d); });
        const v = qual(id, cx, cz, true, P), TW = PRW[v], pt = (w, t, y, e) => [w.a[0] + w.ux * t + w.nx * e, y, w.a[1] + w.uz * t + w.nz * e], face = (k, w, t0, t1, y0, y1, e, u, v0, v1) => quad(bk(k), pt(w, t0, y0, e), pt(w, t1, y0, e), pt(w, t1, y1, e), pt(w, t0, y1, e), [0, v0], [u, v0], [u, v1], [0, v1], [w.nx, 0, w.nz]);
        const fac = (k, w, u) => { for(let y = gH; y < H - .01; y += 6.2){ const h = Math.min(6.2, H - y), b = 1 - (v * FH + FH - FM) / 4096; face(k, w, 0, w.L, y, y + h, 0, u, b, b + h / 6.2 * (FH - 2 * FM) / 4096); } };
        PW.forEach(w => { const L = w.L, rua = w.d <= md + 3, fr = L > 5 && (rua || L > mL * .72), nm = Math.max(1, Math.round(L / TW)); H3.tint = wT;
          if(gH){ if(rua && L > 4){ H3.tint = null; face("shop", w, 0, L, 0, gH, 0, Math.max(1, Math.round(L / 4.2)), 0, 1); H3.tint = wT; } else face("mped", w, 0, L, 0, gH, 0, L / 2.4, 0, gH / 2.4); }
          if(fr) fac("prA", w, nm); else fac("psA", w, L > 3.4 ? Math.max(1, Math.round(L / 9)) : L / 40);
          H3.tint = null; if(!gH && rua && w.d === md && L > 5){ const m = L * .5; if(v >= 7 && v < 10) face("mptr", w, m - .75, m + .75, .02, 2.7, .06, 1, 0, 1); else { face("mesc", w, m - 2, m + 2, 0, 3, .03, 1.7, 0, 1.25); face("mvid", w, m - 1.5, m + 1.5, .03, 2.5, .07, 1, 0, 1); const q = pt(w, m, 0, .7); obox(bk("mreb"), q[0], q[2], w.ux, w.uz, 4.2, 1.4, 2.95, 3.13); } }
          /* varandas a sério só perto do carro; ao longe bastam as desenhadas na fachada */
          if(fr && dc < 110 && (v === 0 || v === 4)){ const f = L / nm / TW, V = v === 4 ? [[.3, L - .3]] : Array.from({length:Math.min(nm, 5)}, (_, i) => { const a = i * L / nm; return [a + .5 * f, a + 5.2 * f]; });
            for(let y = gH + 3.1; y < H - 2; y += 3.1) V.forEach(([a, b]) => { const q = pt(w, (a + b) / 2, 0, .6); obox(bk("mreb"), q[0], q[2], w.ux, w.uz, b - a, 1.2, y - .2, y); face("glass", w, a, b, y, y + 1, 1.18, 1, 0, 1); }); } });
        if(tl){ H3.tint = rT; hipRoof(bk("tile"), o, H, bd.__enc ? .02 : .4); H3.tint = null; capFlat(bk("conc"), R, H - .15, 3); return; }
        H3.tint = v === 10 ? [.3, .33, .36] : v === 3 ? [.63, .45, .37] : [.95, .945, .93]; walls(bk("mreb"), R, H, H + .72, 4, 4); H3.tint = null; walls(bk("cap"), R, H + .72, H + .84, 3, 3); if(ft === "t") { H3.tint = rT; capFlat(bk("tile"), R, H + .3, 2.2); } else { H3.tint = rP; capFlat(bk("cob"), R, H + .1, 3); } H3.tint = null;
        if(A > 220 && ft !== "t"){ H3.tint = [.92, .92, .9]; obox(bk("mreb"), cx, cz, o.ux, o.uz, 3.4, 2.8, H, H + 2.6); H3.tint = null; if(id % 2 && Math.min(o.u1 - o.u0, o.v1 - o.v0) > 12 && A / o.area > .85) [-1, 1].forEach(q => { const e = 4.2 * q, x = cx + o.ux * e, z = cz + o.uz * e; obox(bk("mesc"), x, z, o.ux, o.uz, 1.5, 1.1, H + .1, H + 1.1); }); } } };
    const LB = (D.bld || []).filter(b => b.pts && b.pts.length).map(b => [Math.hypot((b.pts[0][0] - c0.lat) * 110540, (b.pts[0][1] - c0.lng) * 87000), b]).sort((a, b) => a[0] - b[0]).map((x, i) => { if(i === 700) RZ = Math.max(90, Math.min(400, x[0] - 25)); return x[1]; });   /* as mais perto primeiro; se houver mais de 700, a zona encolhe */ for(let i = 0; i < LB.length; i++){ casa(LB[i]); if(i % 8 === 7 && await pausa(tok)) return n; }
    H3.anc = null; H3.tint = null; Object.keys(TIPOS).forEach(k => { if(!TIPOS[k]) delete TIPOS[k]; }); TIPOS.comAlturaDaSombra = LB.filter(b => b.__hs).length; log("vista 3D: tipos de edifício", TIPOS); if(await pausa(tok)) return n;
    /* v842: muros ao longo do passeio. Antes só à frente das moradias modernas recuadas (4 a 10 em 400 casas). Agora percorre os dois lados de cada rua e mura
       tudo o que está livre e tem uma casa por trás (até 14 m): jardins da frente e espaços entre casas. Abre onde passa outra rua, um caminho ou uma entrada
       de garagem, e cada casa tem o seu tipo: reboco branco com capeamento escuro (modernas), caiado com telha em cima, pedra, sebe ou murete com grade */
    try{ const HG = new Map(), HC = 20, ALC = 14, bx = R => { let a = 1e9, b = -1e9, c = 1e9, d = -1e9; R.forEach(p => { a = Math.min(a, p[0]); b = Math.max(b, p[0]); c = Math.min(c, p[1]); d = Math.max(d, p[1]); }); return [a, b, c, d]; }, ch = (x, z) => x * 100003 + z;
      HQ.forEach(q => { const [a, b, c, d] = bx(q.R); for(let x = Math.floor((a - ALC) / HC); x <= Math.floor((b + ALC) / HC); x++) for(let z = Math.floor((c - ALC) / HC); z <= Math.floor((d + ALC) / HC); z++){ const L = HG.get(ch(x, z)); if(L) L.push(q); else HG.set(ch(x, z), [q]); } });
      const dS = (px, pz, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], L2 = dx * dx + dz * dz, t = L2 ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / L2)) : 0; return Math.hypot(px - a[0] - dx * t, pz - a[1] - dz * t); };
      const RB = new Map(); (D.roads || []).forEach(r => { if(tnl(r) || !r.pts) return; const v = r.hw || "", c = /^(footway|path|steps|cycleway|pedestrian|bridleway|corridor|platform)$/.test(v) ? 1.3 : v === "service" || v === "track" ? 2.6 : DWf(r) / 2 + 1.7; for(let i = 1; i < r.pts.length; i++){ if(!near(r.pts[i - 1], 420) && !near(r.pts[i], 420)) continue; const a = mx(r.pts[i - 1][0], r.pts[i - 1][1]), b = mx(r.pts[i][0], r.pts[i][1]), g = {r, a:[a.x, a.z], b:[b.x, b.z], c};
          for(let x = Math.floor((Math.min(a.x, b.x) - c - 1) / HC); x <= Math.floor((Math.max(a.x, b.x) + c + 1) / HC); x++) for(let z = Math.floor((Math.min(a.z, b.z) - c - 1) / HC); z <= Math.floor((Math.max(a.z, b.z) + c + 1) / HC); z++){ const L = RB.get(ch(x, z)); if(L) L.push(g); else RB.set(ch(x, z), [g]); } } });
      const casaDe = (x, z) => { let bd = 1e9, bq = null; for(const q of HG.get(ch(Math.floor(x / HC), Math.floor(z / HC))) || []){ if(inRing(x, z, q.R)) return {q, d:0}; for(let i = 0; i < q.R.length; i++){ const d = dS(x, z, q.R[i], q.R[(i + 1) % q.R.length]); if(d < bd){ bd = d; bq = q; } } } return bq && bd <= ALC ? {q:bq, d:bd} : null; };
      const feitos = new Map(); let metros = 0, nPort = 0; VIAS.forEach(v => { v.d = Math.min(...v.r.pts.map(p => Math.hypot((p[0] - c0.lat) * 110540, (p[1] - c0.lng) * 87000))); }); VIAS.sort((a, b) => a.d - b.d);   /* as ruas mais perto primeiro */
      for(const {r, c} of VIAS){ if(metros > 9000) break; if(await pausa(tok)) return n; for(const sd of [1, -1]) for(let i = 1; i < r.pts.length; i++){ if(!near(r.pts[i - 1], 330) && !near(r.pts[i], 330)) continue; if(await pausa(tok)) return n; const a = mx(r.pts[i - 1][0], r.pts[i - 1][1]), b = mx(r.pts[i][0], r.pts[i][1]), L = Math.hypot(b.x - a.x, b.z - a.z); if(L < 1.5) continue; const ux = (b.x - a.x) / L, uz = (b.z - a.z) / L, of = sd * (c + .35), N = Math.max(1, Math.round(L / 1.25)), P = t => [a.x + ux * t - uz * of, a.z + uz * t + ux * of];
          let ini = null, dono = null; const fecha = t1 => { if(ini == null || !dono) return; const t0 = ini, q = dono; ini = null; dono = null; if(t1 - t0 < 1) return; metros += t1 - t0; muro(P, t0, t1, ux, uz, q); };
          const muro = (P, t0, t1, ux, uz, q) => { nWall++; const k = q.flat ? "muro" : ["muroT", "pedra", "sebe", "muroT", "grade"][q.id % 5], alt = {muro:1.25, muroT:1.15, pedra:1.1, sebe:1.5, grade:.55}[k], esp = k === "sebe" ? .6 : k === "pedra" ? .34 : .22;
            const seg = (kk, x0, x1, y0, y1, D) => { const m = Math.max(1, Math.ceil((x1 - x0) / 6)); if(x1 - x0 < .15) return; for(let j = 0; j < m; j++){ const s0 = x0 + (x1 - x0) * j / m, s1 = x0 + (x1 - x0) * (j + 1) / m, o = P((s0 + s1) / 2); obox(bk(kk), o[0], o[1], ux, uz, s1 - s0, D, y0, y1); } };
            const cheio = (x0, x1) => { seg(k === "grade" ? "muroT" : k, x0, x1, -.4, alt, esp); if(k === "grade" || (k === "muro" && q.id % 3 === 0)) seg("portao", x0, x1, alt, alt + (k === "grade" ? .75 : .55), .05); };
            const alvo = (o, w) => { if(!o) return null; const t = (o.x - a.x) * ux + (o.z - a.z) * uz, m = P(t), dx = m[0] - o.x, dz = m[1] - o.z, d = Math.hypot(dx, dz); return t - w / 2 > t0 + .3 && t + w / 2 < t1 - .3 && d < 16 && (dx * o.nx + dz * o.nz) / (d || 1) > .8 ? {t, d} : null; };
            const l = t1 - t0, G0 = GAR.get(q.id), D0 = PRT.get(q.id); let gg = feitos.get(q) & 1 ? null : alvo(G0, 3.1), pp = feitos.get(q) & 2 ? null : alvo(D0, 1.1);
            if(!G0 && !(feitos.get(q) & 1) && l > 11) gg = {t:q.id % 2 ? t0 + 2.4 : t1 - 2.4, d:8};   /* sem garagem desenhada: portão para o carro numa ponta do muro */
            if(gg && pp && Math.abs(gg.t - pp.t) < 2.6){ const q1 = gg.t + 2.6, q0 = gg.t - 2.6; pp = pp.t >= gg.t && q1 < t1 - .9 ? {t:q1, d:pp.d} : q0 > t0 + .9 ? {t:q0, d:pp.d} : q1 < t1 - .9 ? {t:q1, d:pp.d} : null; }
            if(!gg && !pp){ cheio(t0, t1); return; } feitos.set(q, (feitos.get(q) | 0) | (gg ? 1 : 0) | (pp ? 2 : 0));
            let x = t0; [gg && {...gg, w:3.1}, pp && {...pp, w:1.1}].filter(Boolean).sort((p, c) => p.t - c.t).forEach(o => { const e0 = o.t - o.w / 2, e1 = o.t + o.w / 2, h = Math.max(1.5, alt); cheio(x, e0 - .3); seg(k === "muro" ? "muro" : "muroT", e0 - .3, e0, -.4, h + .18, .34); seg("portao", e0, e1, .04, h, .08); seg(k === "muro" ? "muro" : "muroT", e1, e1 + .3, -.4, h + .18, .34); x = e1 + .3;
              const m0 = P(e0), m1 = P(e1), sg = Math.sign((m0[0] - a.x) * -uz + (m0[1] - a.z) * ux), nx = -uz * sg, nz = ux * sg, f = Math.min(14, Math.max(2, o.d)); ENT.push([[m0[0] - nx * .5, m0[1] - nz * .5], [m1[0] - nx * .5, m1[1] - nz * .5], [m1[0] + nx * f, m1[1] + nz * f], [m0[0] + nx * f, m0[1] + nz * f]]); nPort++; });
            cheio(x, t1); };
          for(let j = 0; j <= N; j++){ const t = L * j / N, [x, z] = P(t); let ok = true; for(const g of RB.get(ch(Math.floor(x / HC), Math.floor(z / HC))) || []){ const lim = g.r === r ? c - .1 : g.c + .25; if(dS(x, z, g.a, g.b) < lim){ ok = false; break; } }
            const h = ok ? casaDe(x, z) : null; if(!h || h.d < .3 || h.q.t === 2){ fecha(t - L / N * .5); continue; } if(dono !== h.q){ if(ini != null) fecha(t - L / N * .5); ini = Math.max(0, t - L / N * .5); dono = h.q; } }
          fecha(L); } }
      H3.muros = Math.round(metros); H3.port = nPort; }catch(e){ log("vista 3D: muros falharam", {e:String(e).slice(0, 90)}); }
    try{ const LLs = R => { const o = R.map(p => { const q = unmxG(p[0], p[1]); return [q[1], q[0]]; }); o.push(o[0]); return {type:"Feature", geometry:{type:"Polygon", coordinates:[o]}}; }, JG = [], JP = [], AR = [];
      HQ.forEach(q => { const R = q.R, cx = R.reduce((a, p) => a + p[0], 0) / R.length, cz = R.reduce((a, p) => a + p[1], 0) / R.length, cres = e => R.map(p => { const l = Math.hypot(p[0] - cx, p[1] - cz) || 1; return [p[0] + (p[0] - cx) / l * e, p[1] + (p[1] - cz) / l * e]; });
        if(!near(unmxG(cx, cz), 520)) return; if(q.t === 2){ JP.push(LLs(cres(5.5))); return; } JG.push(LLs(cres(q.t === 1 ? 6 : 9.5))); JP.push(LLs(cres(1.5)));   /* relva até à do vizinho e uma faixa de calçada junto às paredes */
        if(AR.length < 420 && livre && near(unmxG(cx, cz), 260)) R.forEach((p, i) => { const h = (Math.abs(q.id | 0) * 7 + i * 13) % 10; if(h > 4) return; const l = Math.hypot(p[0] - cx, p[1] - cz) || 1, e = 2.3 + h * .35, x = p[0] + (p[0] - cx) / l * e, z = p[1] + (p[1] - cz) / l * e; if(livre(x, z, 3.4)) AR.push({x, z, s:.45 + h * .11, h}); }); });
      ENT.forEach(R => JP.push(LLs(R))); setGx("jardG", JG); setGx("jardP", JP); H3.jard = {jardins:JG.length, entradas:ENT.length, arbustos:AR.length};
      if(AR.length){ const m = new T.InstancedMesh(copa([[0, 0, 0, 1, .95, 1, 9]]), folhaMat(night, false), AR.length), M4 = new T.Matrix4(), Q = new T.Quaternion(), V = new T.Vector3(), S = new T.Vector3(), up = new T.Vector3(0, 1, 0), c = new T.Color(); AR.forEach((f, i) => { m.setMatrixAt(i, M4.compose(V.set(f.x, f.s * .55, f.z), Q.setFromAxisAngle(up, f.h), S.set(f.s, f.s * .85, f.s))); m.setColorAt(i, c.set([0x4f7a35, 0x3f6b30, 0x6c8a3c, 0x7d9148, 0x587f3a][f.h % 5]).multiplyScalar(night ? .9 : 1.5)); }); m.castShadow = m.receiveShadow = true; G.add(m); } }catch(e){ log("vista 3D: jardins falharam", {e:String(e).slice(0, 90)}); }
    if(nRec || nBico) log("vista 3D: fachadas sobrepostas corrigidas", {separadas:nRec, daPropriaCasa:nProp, bicos:nBico}); window.__fsdFG = FG;
    if(await pausa(tok)) return n;
    const mats = {conc:matOf("conc"), cap:matOf("cap"), tile:matOf("tile", {side:T.DoubleSide}), shop:matOf("shop"), glass:new T.MeshLambertMaterial({color:night ? 0x3a4a5a : 0xa9c6d8, transparent:true, opacity:.45, side:T.DoubleSide, depthWrite:false})};
    Object.entries(BKT).forEach(([k, B]) => flush(G, B, mats[k] || matOf(k)));
    /* grelha das plantas desenhadas, para esconder os edifícios do mapa vetorial que ficam por baixo */
    const grid = new Map(), GC = .0004; H3.polys.forEach((R, i) => { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; R.forEach(p => { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }); for(let a = Math.floor(y0 / GC); a <= Math.floor(y1 / GC); a++) for(let b = Math.floor(x0 / GC); b <= Math.floor(x1 / GC); b++){ const k = a + "," + b; if(!grid.has(k)) grid.set(k, []); grid.get(k).push(i); } }); H3.grid = grid; H3.rz = RZ; H3.rc = [c0.lng, c0.lat];   /* v841: em todas as quadrículas que toca — só pelo 1.º canto, um prédio comprido escapava e ficava desenhado duas vezes */ H3.n = n; H3.v = (H3.v || 0) + 1; if(nWall && nWall !== H3.lw){ H3.lw = nWall; try{ log("vista 3D: muros", {n:nWall, metros:H3.muros || 0, portoes:H3.port || 0}); }catch(e){} } if(nCut + nDrop && (nCut !== H3.lc || nDrop !== H3.ld)){ H3.lc = nCut; H3.ld = nDrop; try{ log("vista 3D: casas recuadas para trás do passeio", {recuadas:nMov, cortadas:nCut, retiradas:nDrop}); }catch(e){} }
    /* v814: grelha dos centros das plantas desenhadas — um edifício do mapa vetorial que contenha o centro de algum destes é escondido
       (o mapa vetorial junta casas geminadas num só bloco, cujo centro pode não cair dentro de nenhuma casa) */
    const cg = new Map(); H3.polys.forEach(R => { let cx = 0, cy = 0; R.forEach(p => { cx += p[0]; cy += p[1]; }); cx /= R.length; cy /= R.length; const k = Math.floor(cy / GC) + "," + Math.floor(cx / GC); if(!cg.has(k)) cg.set(k, []); cg.get(k).push([cx, cy]); }); H3.cgrid = cg;
    try{ setTimeout(() => { try{ checkBld(); }catch(e){} }, 50); }catch(e){}
    return n; };
  const inH3 = (lo, la) => { if(!H3.grid) return false; const GC = .0004, a0 = Math.floor(la / GC), b0 = Math.floor(lo / GC);
    { const L = H3.grid.get(a0 + "," + b0); if(L) for(const i of L) if(inRing(lo, la, H3.polys[i])) return true; } return false; };
  /* ---------- v802: mais realismo — sol e sombras, árvores por espécie, guardas nas vias rápidas, sinais de limite e placas de rua,
     carros estacionados, rodas da frente a virar, água a mexer, estrada molhada com chuva; desliga o mais pesado se a fluidez cair ---------- */
  const srG = v => { try{ v ? localStorage.setItem("ck_fsdSR", "1") : localStorage.removeItem("ck_fsdSR"); }catch(e){} };   /* v838: neste ecrã as sombras com relevo aguentaram */
  const Q2 = {sr:(() => { try{ return localStorage.getItem("ck_fsdSR") === "1"; }catch(e){ return false; } })(), shadows:true, parked:true, lowT:0, warned:false, res:PB};
  /* posição do sol (algoritmo simplificado do NOAA/SunCalc): azimute a partir do norte (sentido dos ponteiros) e altura, em graus */
  const sunPos = (d, la, lo) => { const rad = Math.PI / 180, J = d / 86400000 + 2440587.5 - 2451545, M = rad * (357.5291 + .98560028 * J), C = rad * (1.9148 * Math.sin(M) + .02 * Math.sin(2 * M) + .0003 * Math.sin(3 * M)),
      L = M + C + rad * 102.9372 + Math.PI, dec = Math.asin(Math.sin(L) * Math.sin(rad * 23.4397)), ra = Math.atan2(Math.sin(L) * Math.cos(rad * 23.4397), Math.cos(L)),
      th0 = rad * (280.16 + 360.9856235 * J) + rad * lo - ra, phi = rad * la, H = th0;
    const alt = Math.asin(Math.sin(phi) * Math.sin(dec) + Math.cos(phi) * Math.cos(dec) * Math.cos(H)), az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(phi) - Math.tan(dec) * Math.cos(phi));
    return {alt:alt / rad, az:(az / rad + 180 + 360) % 360}; };
  const SUN = {t:0, alt:45, az:180, upd:0, cx:null, cz:null};
  const sunTick = force => { if(!carLL || !props.scene || !props.dl) return; const now = Date.now(); if(!force && now - SUN.t < 30000) return; SUN.t = now;
    const p = sunPos(now, carLL.lat, carLL.lng); SUN.alt = p.alt; SUN.az = p.az; const night = th === "night", gold = p.alt < 12;
    try{ const dl = props.dl, rad = Math.PI / 180, ca = Math.cos(p.alt * rad); dl.userData.dir = [Math.sin(p.az * rad) * ca, Math.sin(Math.max(4, p.alt) * rad), -Math.cos(p.az * rad) * ca];   /* local: x este, z sul */
      dl.color.set(night ? 0x9fb4ff : gold ? 0xffc28a : 0xfff4e4); dl.intensity = night ? .3 : p.alt < 0 ? .45 : gold ? .75 : 1.05; props.hl.intensity = night ? .35 : gold ? .55 : .62;
      map.setLight({anchor:"map", position:[1.5, p.az, Math.max(10, Math.min(85, 90 - p.alt))], color:night ? "#8fa3d8" : gold ? "#ffd6a8" : "#ffffff", intensity:night ? .25 : .42}); }catch(e){}
    try{ const o = ouro(th) + th; if(o !== SUN.ouro){ SUN.ouro = o; map.setSky(skyFor(th)); skyFx.key = ""; } }catch(e){} SUN.upd = 1; };
  /* v844: névoa ao longe — três anéis transparentes à volta do carro; as casas próximas ficam à frente deles */
  const nevoa = () => { if(!props.nev){ const g = props.nev = new T.Group(); [[430, .2], [700, .34], [1050, .62]].forEach(([R, op]) => { const Y = [0, 10, 34, 60, 120], A = [0, .35, 1, .75, 0], N = 40, P = [], C = [], I = []; Y.forEach((y, j) => { for(let i = 0; i <= N; i++){ const a = i / N * 2 * Math.PI; P.push(Math.cos(a) * R, y * R / 700, Math.sin(a) * R); C.push(1, 1, 1, A[j]); if(j && i < N){ const q = j * (N + 1) + i; I.push(q, q + 1, q - N - 1, q + 1, q - N, q - N - 1); } } });
        const b = new T.BufferGeometry(); b.setAttribute("position", new T.Float32BufferAttribute(P, 3)); b.setAttribute("color", new T.Float32BufferAttribute(C, 4)); b.setIndex(I); const m = new T.Mesh(b, new T.MeshBasicMaterial({vertexColors:true, transparent:true, opacity:op, depthWrite:false, side:T.DoubleSide, toneMapped:false})); m.frustumCulled = false; m.renderOrder = -5; g.add(m); }); props.root.add(g); }
    const n = props.nev; n.visible = !TUN.in && !!carLL; if(!n.visible) return; const q = mx(carLL.lat, carLL.lng), y = RLF() ? elevRaw(carLL.lat, carLL.lng) || 0 : 0; if(Math.hypot(n.position.x - q.x, n.position.z - q.z) < 4 && Math.abs(n.position.y - y) < 1.5 && n.k === SUN.ouro + wxKind()) return; if(n.k !== SUN.ouro + wxKind()){ n.k = SUN.ouro + wxKind(); const c = new T.Color(skyFor(th)["fog-color"]); n.children.forEach(m => m.material.color.copy(c)); } n.position.set(q.x, y, q.z); n.updateMatrixWorld(true); };
  /* sombras: mapa de sombras de 2048 px à volta do carro, refeito quando o carro anda 25 m ou o sol muda — não a cada imagem */
  const shadowSetup = () => { if(props.shOn || !car.rend || !props.scene) return; props.shOn = 1;
    car.rend.shadowMap.enabled = true; car.rend.shadowMap.type = T.PCFSoftShadowMap; car.rend.shadowMap.autoUpdate = false;
    const dl = props.dl; dl.castShadow = true; dl.shadow.mapSize.set(2048, 2048); const c = dl.shadow.camera; c.left = -130; c.right = 130; c.top = 130; c.bottom = -130; c.near = 1; c.far = 600; dl.shadow.bias = -.0006; dl.shadow.normalBias = .1;
    props.scene.add(dl.target);
    props.gnd = new T.Mesh(new T.PlaneGeometry(320, 320).rotateX(-Math.PI / 2), new T.ShadowMaterial({opacity:.3, depthWrite:false, side:T.DoubleSide})); props.gnd.position.y = .04; props.gnd.receiveShadow = true; props.gnd.renderOrder = -1; props.root.add(props.gnd); };
  /* v835: árvores, candeeiros, sinais… só os que estão à frente da câmara (ou a menos de 100 m), até 420 m. Refeito a cada 350 ms ou quando a vista roda */
  const AF = {t:0, h:0, g:null}; const soAFrente = () => { const G = props.g; if(!G || !carLL || !PO) return; const n = performance.now(), hd = map.getBearing();
    if(RLF() && !G.userData.pronto){ return; } if(AF.g === G && n - AF.t < 350 && Math.abs(((hd - AF.h + 540) % 360) - 180) < 6) return; AF.t = n; AF.h = hd; AF.g = G;
    const q = mx(carLL.lat, carLL.lng), r = hd * Math.PI / 180, ux = Math.sin(r), uz = -Math.cos(r), lim = Math.cos(52 * Math.PI / 180), top = (cfg.fsdView | 0) === 3, bx = q.x - ux * 40, bz = q.z - uz * 40;
    G.children.forEach(m => { if(!m.isInstancedMesh) return; let U = m.userData.tudo; if(!U){ U = m.userData.tudo = {n:m.count, M:m.instanceMatrix.array.slice(), C:m.instanceColor ? m.instanceColor.array.slice() : null, k:0}; }
      const A = m.instanceMatrix.array, C = m.instanceColor && m.instanceColor.array; let k = 0, h = 0; for(let i = 0; i < U.n; i++){ const x = U.M[i * 16 + 12] - bx, z = U.M[i * 16 + 14] - bz, d2 = x * x + z * z; if(d2 > 176400) continue; if(!top && d2 > 10000){ const d = Math.sqrt(d2); if((x * ux + z * uz) / d < lim) continue; }
        h = (h * 31 + i) | 0; for(let j = 0; j < 16; j++) A[k * 16 + j] = U.M[i * 16 + j]; if(C) for(let j = 0; j < 3; j++) C[k * 3 + j] = U.C[i * 3 + j]; k++; }
      m.count = k; m.visible = k > 0; if(U.h !== h || U.k !== k){ U.h = h; U.k = k; m.instanceMatrix.needsUpdate = true; if(C) m.instanceColor.needsUpdate = true; } }); };
  /* v838: sombras também com relevo. O chão que as recebe é uma malha com os mesmos pontos das alturas do terreno (um a cada ~7 m), refeita quando o
     mapa de sombras é refeito (de 25 em 25 m). Com relevo só entram quando há folga e saem sozinhas se pesarem (ver frame) */
  const shOK = () => !cfg.fsdSimples && th !== "night" && SUN.alt > 3 && cfg.fsdShadows !== false;
  const GRN = 44; const chaoSombra = () => { if(!props.gndR){ const g = new T.PlaneGeometry(1, 1, GRN, GRN); g.deleteAttribute("uv"); const N = g.attributes.normal; for(let i = 0; i < N.count; i++) N.setXYZ(i, 0, 1, 0);
        props.gndR = new T.Mesh(g, new T.ShadowMaterial({opacity:.3, depthWrite:false, side:T.DoubleSide, polygonOffset:true, polygonOffsetFactor:-4, polygonOffsetUnits:-4})); props.gndR.material.onBeforeCompile = sh => { sh.vertexShader = sh.vertexShader.replace(/}\s*$/, "  gl_Position.z = gl_Position.w + (gl_Position.z - gl_Position.w) * gl_Position.w / max(1.0, gl_Position.w - 1.0);\n}"); };   /* v841: 1 m mais perto da câmara só para a profundidade: o terreno e esta malha não têm os mesmos triângulos e a sombra aparecia cortada */ props.gndR.receiveShadow = true; props.gndR.renderOrder = -1; props.gndR.frustumCulled = false; props.root.add(props.gndR); }
    const [fx, fy] = tXY(carLL.lat, carLL.lng), n = 2 ** DZ * 256, x0 = Math.round(fx * 256) - GRN / 2, y0 = Math.round(fy * 256) - GRN / 2, P = props.gndR.geometry.attributes.position; let k = 0;
    for(let j = 0; j <= GRN; j++){ const la = Math.atan(Math.sinh(Math.PI * (1 - 2 * (y0 + j) / n))) * 180 / Math.PI; for(let i = 0; i <= GRN; i++){ const lo = (x0 + i) / n * 360 - 180, q = mx(la, lo), h = elevRaw(la, lo); if(h == null) return false; P.setXYZ(k++, q.x, h + .12, q.z); } }
    P.needsUpdate = true; return true; };
  const shadowFrame = gl => { if(!props.shOn || !props.g || !PO) return false; const rl = RLF(), want = (rl ? Q2.sr : Q2.shadows) && shOK();
    props.gnd.visible = want && !rl && !TUN.in; if(props.gndR) props.gndR.visible = want && rl && !TUN.in && props.gndR.ok === true; props.dl.castShadow = want; if(!want || TUN.in) return false;
    const q = mx(carLL.lat, carLL.lng), moved = SUN.cx == null || Math.hypot(q.x - SUN.cx, q.z - SUN.cz) > 25;
    if(!moved && !SUN.upd && props.shV === propKey + rl) return false; let y = 0; if(rl){ const ok = chaoSombra(); props.gndR.ok = ok; if(!ok) return false; props.gndR.visible = !TUN.in; y = elevRaw(carLL.lat, carLL.lng) || 0; } SUN.cx = q.x; SUN.cz = q.z; SUN.upd = 0; props.shV = propKey + rl;
    /* a raiz está espelhada em z: posições do mundo = (x, y, −z) */
    const d = props.dl.userData.dir || [.4, .8, .4];
    /* v841: o centro anda em passos de um ponto do mapa de sombras; sem isto o recorte das sombras nas paredes mudava um pouco de cada vez que eram refeitas */
    { const px = 260 / 2048, D3 = new T.Vector3(d[0], d[1], -d[2]).normalize(), R3 = new T.Vector3(0, 1, 0).cross(D3).normalize(), U3 = D3.clone().cross(R3), c = new T.Vector3(q.x, y, -q.z), a = c.dot(R3), b = c.dot(U3); c.addScaledVector(R3, Math.round(a / px) * px - a).addScaledVector(U3, Math.round(b / px) * px - b); q.x = c.x; q.z = -c.z; y = c.y; }
    props.dl.target.position.set(q.x, y, -q.z); props.dl.position.set(q.x + d[0] * 250, y + d[1] * 250, -q.z - d[2] * 250); props.dl.target.updateMatrixWorld();
    props.gnd.position.x = q.x; props.gnd.position.z = q.z;
    try{ const vp = gl.getParameter(gl.VIEWPORT); car.rend.setViewport(vp[0], vp[1], vp[2], vp[3]); }catch(e){}
    car.rend.shadowMap.needsUpdate = true; return true; };
  /* geometrias juntas (para as árvores) */
  const mergeG = list => { const P = [], N = [], UV = []; list.forEach(g => { const n = g.index ? g.toNonIndexed() : g; if(!g.userData.lisa) n.computeVertexNormals(); P.push(...n.attributes.position.array); N.push(...n.attributes.normal.array); if(n.attributes.uv) UV.push(...n.attributes.uv.array); });
    const G = new T.BufferGeometry(); G.setAttribute("position", new T.Float32BufferAttribute(P, 3)); G.setAttribute("normal", new T.Float32BufferAttribute(N, 3)); if(UV.length * 3 === P.length * 2) G.setAttribute("uv", new T.Float32BufferAttribute(UV, 2)); return G; };
  /* v858: copas com folhas. Em vez de bolas cheias: um miolo escuro pequeno e ramos de folhas recortadas à volta, virados para fora. Fica com o contorno de uma
     árvore e tem metade dos triângulos. Imagem: metade esquerda folhagem fechada (miolo), metade direita um ramo com fundo transparente */
  let RAMO = null; const ramoTex = () => { if(RAMO) return RAMO; const c = document.createElement("canvas"); c.width = 512; c.height = 256; const g = c.getContext("2d"); let sd = 11; const R = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
    const fol = (x, y, t, a, l) => { g.save(); g.translate(x, y); g.rotate(a); g.fillStyle = `hsl(${84 + R() * 26},${8 + R() * 14}%,${l}%)`; g.beginPath(); g.ellipse(0, 0, t, t * .46, 0, 0, 7); g.fill(); g.fillStyle = "rgba(255,255,255,.13)"; g.fillRect(-t * .8, -.6, t * 1.6, 1.2); g.restore(); };
    g.fillStyle = "#4b5245"; g.fillRect(0, 0, 256, 256); g.save(); g.beginPath(); g.rect(0, 0, 256, 256); g.clip(); for(let i = 0; i < 900; i++) fol(R() * 256, R() * 256, 7 + R() * 7, R() * 6.3, 26 + i / 900 * 26 + R() * 10); g.restore();
    g.strokeStyle = "#5a4a38"; g.lineWidth = 4; for(let i = 0; i < 6; i++){ const a = i * 1.05 + .3; g.beginPath(); g.moveTo(384, 128); g.quadraticCurveTo(384 + Math.cos(a) * 50, 128 + Math.sin(a) * 40, 384 + Math.cos(a) * 92, 128 + Math.sin(a) * 92); g.stroke(); }
    for(let i = 0; i < 620; i++){ const a = R() * 6.283, borda = 88 + 26 * Math.sin(a * 5 + 1) * Math.cos(a * 3), q = Math.sqrt(R()) * borda; fol(384 + Math.cos(a) * q, 128 + Math.sin(a) * q, 8 + R() * 7, a + (R() - .5) * 1.8, 34 + i / 620 * 26 + R() * 12); }
    const t = RAMO = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.anisotropy = 4; return t; };
  const copa = B => { const P = [], N = [], U = [], v3 = (a, b, c) => new T.Vector3(a, b, c); let cy = 0; B.forEach(b => { cy += b[1]; }); cy /= B.length; B.forEach(([x, y, z, rx, ry, rz, n], bi) => {
      const g = new T.IcosahedronGeometry(1, 1), A = g.attributes.position, u = g.attributes.uv; for(let i = 0; i < A.count; i++){ const a = A.getX(i), b = A.getY(i), c = A.getZ(i), k = .74 * (1 + .16 * Math.sin(a * 5 + bi) * Math.cos(c * 6 + b * 3)); P.push(x + a * rx * k, y + b * ry * k, z + c * rz * k); N.push(a, b, c); U.push(.02 + (u.getX(i) * 2 % 1) * .46, .02 + u.getY(i) * .96); }
      for(let i = 0; i < n; i++){ const h = 1 - 2 * (i + .5) / n, q = Math.sqrt(1 - h * h), f = i * 2.39996 + bi, d = v3(Math.cos(f) * q, h, Math.sin(f) * q), o = v3(x + d.x * rx * .8, y + d.y * ry * .8, z + d.z * rz * .8), s = (rx + ry + rz) / 3 * .74, e = d.clone().add(v3(Math.sin(i * 7.3) * .55, Math.cos(i * 5.1) * .55, Math.sin(i * 3.7) * .55)).normalize(), r = v3(0, 1, 0).cross(e); if(r.length() < .05) r.set(1, 0, 0); r.normalize(); const w = e.clone().cross(r), Q = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [o.clone().addScaledVector(r, a * s).addScaledVector(w, b * s), a, b]);
        [0, 1, 2, 0, 2, 3].forEach(j => { const [p, a, b] = Q[j]; P.push(p.x, p.y, p.z); const m = v3(p.x - x * .7, p.y - (y * .7 + cy * .3), p.z - z * .7).normalize(); N.push(m.x, m.y, m.z); U.push(.75 + a * .245, .5 + b * .49); }); } });
    const G = new T.BufferGeometry(); G.setAttribute("position", new T.Float32BufferAttribute(P, 3)); G.setAttribute("normal", new T.Float32BufferAttribute(N, 3)); G.setAttribute("uv", new T.Float32BufferAttribute(U, 2)); return G; };
  /* luz igual dos dois lados do ramo: usa sempre a direção para fora da copa */
  const folhaMat = (night, vento) => { const m = new T.MeshLambertMaterial({map:ramoTex(), color:0xffffff, side:T.DoubleSide, alphaTest:.42, alphaToCoverage:AA, emissive:night ? 0x0a120a : 0x0c1408}); m.onBeforeCompile = sh => { sh.uniforms.uT = props.wind || (props.wind = {value:0});
      sh.vertexShader = "uniform float uT; varying float vAo;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n vAo = .6 + .5 * (normal.y * .5 + .5);" + (vento ? " { float f = instanceMatrix[3].x * .7 + instanceMatrix[3].z * .5, h = max(0., position.y - 1.5) * .022; transformed.x += sin(uT * 1.3 + f + position.y * .5) * h; transformed.z += cos(uT * 1.05 + f * 1.3 + position.x) * h * .8; }" : ""));
      sh.fragmentShader = "varying float vAo;\n" + sh.fragmentShader.replace("#include <color_fragment>", "#include <color_fragment>\n diffuseColor.rgb *= vAo;").replace("#include <normal_fragment_begin>", T.ShaderChunk.normal_fragment_begin.replace(/gl_FrontFacing/g, "true")); }; m.customProgramCacheKey = () => "ramo" + (vento ? 1 : 0); return m; };
  const TREE = {};
  const treeGeo = () => { if(TREE.ok) return TREE; TREE.ok = 1; /* v841: copas irregulares (não esferas), com luz suave e textura de folhagem */ const ico = (r, x, y, z, sx, sy, sz) => { const g = new T.IcosahedronGeometry(r, 1), A = g.attributes.position; for(let i = 0; i < A.count; i++){ const a = A.getX(i) / r, b = A.getY(i) / r, c = A.getZ(i) / r, k = 1 + .15 * Math.sin(a * 7.1 + x * 3 + 1) * Math.cos(c * 6.3 + z * 2) + .1 * Math.sin(b * 9.7 + a * 4.4 + y); A.setXYZ(i, a * r * k, b * r * k, c * r * k); }
      const N = g.attributes.normal; for(let i = 0; i < N.count; i++){ const l = Math.hypot(A.getX(i), A.getY(i), A.getZ(i)) || 1; N.setXYZ(i, A.getX(i) / l, A.getY(i) / l, A.getZ(i) / l); } g.userData.lisa = 1; const U = g.attributes.uv; if(U) for(let i = 0; i < U.count; i++) U.setXY(i, U.getX(i) * 3, U.getY(i) * 1.6); return g.scale(sx || 1, sy || 1, sz || 1).translate(x, y, z); };
    TREE.round = {trunk:new T.CylinderGeometry(.14, .22, 2.8, 6).translate(0, 1.4, 0), crown:copa([[0, 4, 0, 1.75, 1.7, 1.75, 16], [1.15, 3.5, .45, 1.3, 1.2, 1.3, 9], [-1, 3.55, -.55, 1.25, 1.2, 1.25, 9], [.1, 5.1, -.1, 1.25, 1.1, 1.25, 10]]), c:[0x2f6b2c, 0x3b7a31, 0x2a5f2a, 0x4a7f35]};
    TREE.pine = {trunk:new T.CylinderGeometry(.16, .26, 6.2, 6).translate(0, 3.1, 0), crown:copa([[0, 6.6, 0, 3.3, .95, 3.3, 22], [1.2, 6.2, .8, 1.8, .75, 1.8, 7], [-1.3, 6.3, -.6, 1.9, .75, 1.9, 7]]), c:[0x2d5a2b, 0x335f2c, 0x274f27]};
    /* palmeira: folhas compridas que sobem e caem na ponta */
    const fr = []; for(let i = 0; i < 13; i++){ const a = i / 13 * Math.PI * 2 + (i % 2) * .16, el = i % 3 * .22; [[0, 1.3, .5 - el, .34], [1.3, 1.3, -.1 - el, .5], [2.6, 1.2, -.75 - el, .3]].reduce((o, [, l, t, w]) => { const g = new T.BoxGeometry(w, .05, l).translate(0, 0, l / 2).rotateX(-t).translate(0, o[1], o[0]).rotateY(a).translate(0, 6.45, 0); fr.push(g); return [o[0] + Math.cos(t) * l, o[1] + Math.sin(t) * l]; }, [0, 0]); }
    TREE.palm = {trunk:new T.CylinderGeometry(.2, .3, 6.4, 7).translate(0, 3.2, 0), crown:mergeG(fr.concat([ico(.45, 0, 6.5, 0)])), c:[0x4f7a2e, 0x5c8236, 0x46702a]};
    TREE.olive = {trunk:new T.CylinderGeometry(.18, .32, 1.7, 6).translate(0, .85, 0), crown:copa([[0, 2.6, 0, 2.1, 1.3, 2.1, 16], [.9, 2.5, .6, 1.4, 1, 1.4, 7], [-.9, 2.7, -.5, 1.4, 1, 1.4, 7]]), c:[0x6d7f5a, 0x75876a, 0x66795a]};
    TREE.cypress = {trunk:new T.CylinderGeometry(.1, .14, .9, 5).translate(0, .45, 0), crown:copa([[0, 2.6, 0, .95, 1.9, .95, 12], [0, 4.7, 0, .78, 1.8, .78, 9], [0, 6.6, 0, .48, 1.4, .48, 6]]), c:[0x1f4a26, 0x23502a]};
    return TREE; };
  const SPEED = {};
  const speedTex = v => SPEED[v] || (SPEED[v] = (() => { const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d");
    g.fillStyle = "#fff"; g.beginPath(); g.arc(64, 64, 62, 0, 7); g.fill(); g.strokeStyle = "#d0021b"; g.lineWidth = 14; g.beginPath(); g.arc(64, 64, 54, 0, 7); g.stroke();
    g.fillStyle = "#111"; g.font = "bold " + (v >= 100 ? 44 : 54) + "px Arial,sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(String(v), 64, 68); const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; return t; })());
  const PLT = new Map(); const plateTex = nm => { let t = PLT.get(nm); if(t) return t; if(PLT.size > 150){ const [k0, t0] = PLT.entries().next().value; t0.dispose(); PLT.delete(k0); } t = plateDe(nm); PLT.set(nm, t); return t; };   /* v835: guardadas — eram desenhadas de novo em cada reconstrução e as antigas ficavam na memória da placa */
  const plateDe = nm => { const c = document.createElement("canvas"); c.width = 512; c.height = 112; const g = c.getContext("2d"); g.fillStyle = "#fbfbf8"; g.fillRect(0, 0, 512, 112); g.strokeStyle = "#1d4f91"; g.lineWidth = 10; g.strokeRect(5, 5, 502, 102);
    g.fillStyle = "#1d4f91"; let fs = 50; g.font = "bold " + fs + "px Arial,sans-serif"; while(g.measureText(nm).width > 470 && fs > 22){ fs -= 2; g.font = "bold " + fs + "px Arial,sans-serif"; } g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(nm, 256, 58);
    const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; return t; };
  /* parte do buildProps: árvores, guardas, sinais, placas e carros estacionados */
  const buildReal = (D, G, roads, near, brg, night, inst, M4, Q, V, S, TR) => { const out = {sinais:0, placas:0, guardas:0, estacionados:0};
    /* árvores por espécie (do OSM quando existe; senão pela zona: avenidas → palmeiras/plátanos, parques → pinheiro manso/oliveira) */
    try{ const TG = treeGeo(), kinds = ["round", "pine", "palm", "olive", "cypress"], by = {}; kinds.forEach(k => by[k] = []);
      TR.forEach((p, i) => { let k = p[2] || ""; if(!TREE[k]){ const h = (Math.abs(Math.round(p[0] * 1e5) * 31 + Math.round(p[1] * 1e5) * 17)) % 20; k = p.av ? (h < 7 ? "palm" : "round") : h < 9 ? "round" : h < 13 ? "pine" : h < 17 ? "olive" : h < 19 ? "palm" : "cypress"; } by[k].push(p); });
      const trunkM = relevoDe(new T.MeshLambertMaterial({map:texOf("casca"), color:0x9c8468}), "casca"), col = new T.Color();
      kinds.forEach(k => { const L = by[k]; if(!L.length) return; const tg = TREE[k], cm = k !== "palm" ? folhaMat(night, true) : relevoDe(new T.MeshLambertMaterial({map:texOf("folha"), color:0xffffff, emissive:night ? 0x0a120a : 0x0c1408}), "folha");
        /* v844: mais escura por baixo e com um ligeiro balanço ao vento (feito na placa gráfica) */
        if(k === "palm") cm.onBeforeCompile = sh => { sh.uniforms.uT = props.wind || (props.wind = {value:0}); sh.vertexShader = "uniform float uT; varying float vAo;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n vAo = .66 + .42 * (normal.y * .5 + .5); { float f = instanceMatrix[3].x * .7 + instanceMatrix[3].z * .5, h = max(0., position.y - 1.5) * .022; transformed.x += sin(uT * 1.3 + f + position.y * .5) * h; transformed.z += cos(uT * 1.05 + f * 1.3 + position.x) * h * .8; }"); sh.fragmentShader = "varying float vAo;\n" + sh.fragmentShader.replace("#include <color_fragment>", "#include <color_fragment>\n diffuseColor.rgb *= vAo;"); }; if(k === "palm") cm.customProgramCacheKey = () => "arv";
        const place = (x, i) => { const q = mx(x[0], x[1]), sc = .78 + ((i * 37) % 10) / 22; M4.compose(V.set(q.x, 0, q.z), Q.setFromAxisAngle(new T.Vector3(0, 1, 0), (i * 2.39) % 6.28), S.set(sc, sc * (.9 + ((i * 13) % 5) / 20), sc)); };
        inst(tg.trunk, trunkM, L, place);
        const m = new T.InstancedMesh(tg.crown, cm, L.length); L.forEach((x, i) => { place(x, i); m.setMatrixAt(i, M4); col.setHex(tg.c[i % tg.c.length]).lerp(new T.Color(.27, .29, .2), k === "palm" ? 0 : .28).multiplyScalar(night ? 2.2 : k === "palm" ? 1.75 : 1.45); m.setColorAt(i, col); }); m.instanceMatrix.needsUpdate = true; if(m.instanceColor) m.instanceColor.needsUpdate = true; G.add(m); }); }catch(e){}
    /* guardas metálicas nas vias rápidas (dos dois lados de cada faixa de sentido único — faz de separador central) */
    try{ const B = {p:[], u:[]}; roads.forEach(r => { if(!/^(motorway|trunk)/.test(r.hw || "")) return; const hw = DWf(r) / 2 + .35, sides = r.oneway ? [1, -1] : [1, -1];
        for(let i = 1; i < r.pts.length; i++){ const a0 = r.pts[i - 1], b0 = r.pts[i]; if(!near(a0, 420) && !near(b0, 420)) continue; const a = mx(a0[0], a0[1]), b = mx(b0[0], b0[1]), dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz); if(L < .5) continue;
          const ux = dx / L, uz = dz / L; sides.forEach(sd => { const ox = -uz * hw * sd, oz = ux * hw * sd; obox(B, (a.x + b.x) / 2 + ox, (a.z + b.z) / 2 + oz, ux, uz, L, .12, .45, .78); out.guardas++; }); } });
      flush(G, B, new T.MeshLambertMaterial({color:night ? 0x4b5058 : 0xb7bcc2})); }catch(e){}
    /* sinais de limite de velocidade (onde o OSM tem maxspeed) e placas com o nome da rua nos cruzamentos */
    try{ const SP = {}, poles = [], plates = []; const ends = new Map(); roads.forEach(r => { [r.pts[0], r.pts[r.pts.length - 1]].forEach(p => { const k = p[0].toFixed(5) + "," + p[1].toFixed(5); ends.set(k, (ends.get(k) || 0) + 1); }); });
      roads.forEach(r => { if(r.pts.length < 2 || r.round) return; let L = 0; for(let i = 1; i < r.pts.length; i++) L += Math.hypot((r.pts[i][0] - r.pts[i - 1][0]) * 110540, (r.pts[i][1] - r.pts[i - 1][1]) * 87000); if(L < 60) return;
        const at = (fromEnd, d) => { const P = fromEnd ? r.pts.slice().reverse() : r.pts; let acc = 0; for(let i = 1; i < P.length; i++){ const a = mx(P[i - 1][0], P[i - 1][1]), b = mx(P[i][0], P[i][1]), l = Math.hypot(b.x - a.x, b.z - a.z); if(acc + l >= d){ const t = (d - acc) / l, ux = (b.x - a.x) / l, uz = (b.z - a.z) / l; return {x:a.x + (b.x - a.x) * t, z:a.z + (b.z - a.z) * t, ux, uz}; } acc += l; } return null; };
        const hw = DWf(r) / 2 + .6, dirs = r.oneway ? [0] : [0, 1];
        if(r.ms >= 20 && r.ms <= 130) dirs.forEach(fe => { const p0 = fe ? r.pts[r.pts.length - 1] : r.pts[0]; if(!near(p0, 380)) return; const p = at(fe, 14); if(!p) return; const x = p.x - p.uz * hw, z = p.z + p.ux * hw; (SP[r.ms] = SP[r.ms] || []).push({x, z, a:Math.atan2(p.ux, p.uz)}); poles.push({x, z, h:2.4}); });
        if(r.nm && plates.length < 46){ const p0 = r.pts[0]; if(near(p0, 300) && (ends.get(p0[0].toFixed(5) + "," + p0[1].toFixed(5)) || 0) + 0 >= 1){ const p = at(0, 6); if(p){ const x = p.x - p.uz * hw, z = p.z + p.ux * hw; plates.push({x, z, a:Math.atan2(p.uz, -p.ux), nm:r.nm}); poles.push({x, z, h:2.59}); } } } });
      const poleG = new T.CylinderGeometry(.04, .05, 1, 6).translate(0, .5, 0), poleMt = new T.MeshLambertMaterial({color:night ? 0x3b4048 : 0x9aa0a6});
      inst(poleG, poleMt, poles, x => M4.compose(V.set(x.x, 0, x.z), Q.identity(), S.set(1, x.h, 1)));
      /* v842: lê-se bem dos dois lados (por trás aparecia ao espelho) */
      const doisLados = mt => { mt.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace("#include <map_fragment>", "vec4 sampledDiffuseColor = texture2D(map, gl_FrontFacing ? vec2(1.0 - vUv.x, vUv.y) : vUv); diffuseColor *= sampledDiffuseColor;"); }; mt.customProgramCacheKey = () => "2l"; return mt; };
      Object.entries(SP).forEach(([v, L]) => { const mt = doisLados(new T.MeshBasicMaterial({map:speedTex(+v), side:T.DoubleSide, toneMapped:false})); if(night) mt.color.setScalar(.55);
        inst(new T.CircleGeometry(.36, 20).translate(0, 2.55, 0), mt, L, x => M4.compose(V.set(x.x, 0, x.z), Q.setFromAxisAngle(new T.Vector3(0, 1, 0), x.a + Math.PI), S.set(1, 1, 1))); out.sinais += L.length; });
      plates.forEach(pl => { const mt = doisLados(new T.MeshBasicMaterial({map:plateTex(pl.nm), side:T.DoubleSide, toneMapped:false})); if(night) mt.color.setScalar(.55); const m = new T.Mesh(new T.PlaneGeometry(1.5, .33), mt);
        m.position.set(pl.x, 2.75, pl.z); m.rotation.y = pl.a; G.add(m);   /* virada para a rua, texto a ler da esquerda para a direita */ out.placas++; }); }catch(e){}
    /* carros estacionados (decorativos) nas ruas largas com casas, fora do percurso */
    try{ if(Q2.parked && cfg.fsdParked !== false){ const RT = []; if(DR) for(let q = 0; q < DR.S.length; q += 3) RT.push(mx(DR.LA[q], DR.LO[q]));
        const onRoute = (x, z) => RT.some(p => Math.abs(p.x - x) < 9 && Math.abs(p.z - z) < 9);
        const rnd = (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(Math.floor(Math.abs(PO.lat * 1e5)) + 7), PC = [];
        roads.forEach(r => { if(PC.length >= 150 || r.round || !/^(residential|living_street|tertiary|unclassified)$/.test(r.hw || "") || DWf(r) < 11) return;
          for(let i = 1; i < r.pts.length && PC.length < 150; i++){ const a0 = r.pts[i - 1], b0 = r.pts[i]; if(!near(a0, 260)) continue; const a = mx(a0[0], a0[1]), b = mx(b0[0], b0[1]), dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz); if(L < 20) continue;
            const ux = dx / L, uz = dz / L, off = DWf(r) / 2 - .95;
            for(let d = 12; d < L - 12; d += 6.2) for(const sd of [1, -1]){ if(rnd() > .45) continue; const x = a.x + ux * d - uz * off * sd, z = a.z + uz * d + ux * off * sd; if(onRoute(x, z)) continue; PC.push({x, z, a:Math.atan2(ux, uz) + (sd > 0 ? 0 : Math.PI), c:[0xf2f2f2, 0x1b1d21, 0x8b9096, 0xc5c9cd, 0x9a1b1b, 0x1f3f78, 0x4a4f55][Math.floor(rnd() * 7)]}); } } });
        if(PC.length){ const body = mergeG([new T.BoxGeometry(1.8, .7, 4.3).translate(0, .62, 0), new T.BoxGeometry(1.6, .55, 2.3).translate(0, 1.22, .25)]), col = new T.Color();
          const bm = new T.InstancedMesh(body, new T.MeshLambertMaterial({color:0xffffff}), PC.length); PC.forEach((x, i) => { M4.compose(V.set(x.x, 0, x.z), Q.setFromAxisAngle(new T.Vector3(0, 1, 0), x.a), S.set(1, 1, 1)); bm.setMatrixAt(i, M4); col.setHex(x.c); if(night) col.multiplyScalar(.3); bm.setColorAt(i, col); });
          bm.instanceMatrix.needsUpdate = true; if(bm.instanceColor) bm.instanceColor.needsUpdate = true; G.add(bm);
          const win = new T.BoxGeometry(1.62, .42, 2.0).translate(0, 1.24, .28); inst(win, new T.MeshLambertMaterial({color:night ? 0x0b0f14 : 0x27323d}), PC, x => M4.compose(V.set(x.x, 0, x.z), Q.setFromAxisAngle(new T.Vector3(0, 1, 0), x.a), S.set(1.005, 1, 1.01)));
          const wl = []; PC.forEach(x => [[-.82, 1.35], [.82, 1.35], [-.82, -1.35], [.82, -1.35]].forEach(([u, v]) => { const c = Math.cos(x.a), s = Math.sin(x.a); wl.push({x:x.x + u * c + v * s, z:x.z - u * s + v * c, a:x.a}); }));
          inst(new T.CylinderGeometry(.33, .33, .22, 10).rotateZ(Math.PI / 2).translate(0, .33, 0), new T.MeshLambertMaterial({color:0x111214}), wl, x => M4.compose(V.set(x.x, 0, x.z), Q.setFromAxisAngle(new T.Vector3(0, 1, 0), x.a), S.set(1, 1, 1))); out.estacionados = PC.length; } } }catch(e){}
    /* sombras: tudo projeta e recebe, menos vidro e chão */
    G.traverse(o => { if(o.isMesh && !(o.material && (o.material.transparent || o.material.isMeshBasicMaterial))){ o.castShadow = true; o.receiveShadow = true; } });
    return out; };
  /* v844: cruzamentos — onde duas ruas se encontram, as bermas param antes e fazem a curva da esquina; por baixo, um remendo de asfalto apaga as riscas que
     atravessavam; na rua de menor importância (ou na que acaba) fica a linha de cedência */
  const NMARC = /^(service|track|path|footway|cycleway|pedestrian|steps|corridor|platform|bridleway)$/;
  const cruzam = (roads, near) => { const J = new Map(), Z = {cut:new Map(), L:[], P:[], C:[], n:0}, key = p => p[0].toFixed(5) + "," + p[1].toFixed(5), rot = new Set(); roads.forEach(r => { if(r.round) r.pts.forEach(p => rot.add(key(p))); });
    roads.forEach(r => { if(r.round || r.pts.length < 2 || NMARC.test(r.hw || "") || DWf(r) < 6) return; r.pts.forEach((p, i) => { if(!near(p, 700)) return; const k = key(p), L = J.get(k); if(L){ if(!L.some(q => q.r === r && Math.abs(q.i - i) < 2)) L.push({r, i}); } else J.set(k, [{r, i}]); }); });
    const em = (P, d) => { for(let i = 0; i < P.length - 1; i++){ const a = P[i], b = P[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z); if(!l) continue; if(d <= l || i === P.length - 2){ const t = Math.min(1, d / l); return {x:a.x + (b.x - a.x) * t, z:a.z + (b.z - a.z) * t, ux:(b.x - a.x) / l, uz:(b.z - a.z) / l}; } d -= l; } return null; };
    const LL = (x, z) => { const q = unmxG(x, z); return [q[1], q[0]]; };
    J.forEach((L, k0) => { if(L.length < 2 || rot.has(k0)) return; const A = [];
      L.forEach(({r, i}) => [1, -1].forEach(dr => { if(!r.pts[i + dr]) return; const P = [mx(r.pts[i][0], r.pts[i][1])]; let len = 0; for(let j = i + dr; r.pts[j] && len < 60; j += dr){ const q = mx(r.pts[j][0], r.pts[j][1]), p = P[P.length - 1]; len += Math.hypot(q.x - p.x, q.z - p.z); P.push(q); }
        const q = em(P, Math.min(7, len)); if(len < 2 || !q) return; A.push({r, i, dr, P, len, a:Math.atan2(q.z - P[0].z, q.x - P[0].x), h:DWf(r) / 2 - .4, c:0, k:RW[CLS(r.hw)] || 0}); }));
      A.sort((p, q) => p.a - q.a); const df = (p, q) => ((q - p) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI), B = [], gem = []; A.forEach(p => { const g = B.find(q => { const d = df(q.a, p.a); return Math.min(d, 2 * Math.PI - d) < .25; }); if(g){ if(p.h > g.h) g.h = p.h; gem.push([p, g]); } else B.push(p); });
      if(B.length < 2 || (B.length === 2 && Math.abs(df(B[0].a, B[1].a) - Math.PI) < .16)) return; Z.n++; const cotov = B.length === 2;
      B.forEach((p, i) => { const q = B[(i + 1) % B.length], f = df(p.a, q.a); if(f > (cotov ? 3 : 2.6)) return; const sf = Math.sin(Math.max(.4, f)), cf = Math.cos(f), ra = Math.min(p.k, q.k) > 7 ? 6.5 : 5; p.c = Math.max(p.c, (q.h + p.h * cf) / sf + ra); q.c = Math.max(q.c, (p.h + q.h * cf) / sf + ra); });
      B.forEach(p => { p.c = Math.max(0, Math.min(p.c, 22, p.len * .48)); p.q = em(p.P, p.c); }); gem.forEach(([p, g]) => { p.c = Math.min(g.c, p.len * .48); });
      A.forEach(p => { let M = Z.cut.get(p.r); if(!M) Z.cut.set(p.r, M = new Map()); const o = M.get(p.i) || {f:0, b:0}; o[p.dr > 0 ? "f" : "b"] = Math.max(o[p.dr > 0 ? "f" : "b"], p.c); M.set(p.i, o); });
      const kM = Math.max(...B.map(p => p.k));
      B.forEach((p, i) => { const q = B[(i + 1) % B.length], u = p.q, v = q.q; if(!u || !v) return; const a = [u.x - u.uz * p.h, u.z + u.ux * p.h], b = [v.x + v.uz * q.h, v.z - v.ux * q.h], cr = u.ux * v.uz - u.uz * v.ux; let C = null;
        if(Math.abs(cr) > (cotov ? .12 : .25)){ const t = ((b[0] - a[0]) * v.uz - (b[1] - a[1]) * v.ux) / cr; if(t < 0 && t > -26) C = [a[0] + u.ux * t, a[1] + u.uz * t]; }
        const c = []; if(C) for(let j = 0; j <= 6; j++){ const t = j / 6, m = 1 - t; c.push(LL(m * m * a[0] + 2 * m * t * C[0] + t * t * b[0], m * m * a[1] + 2 * m * t * C[1] + t * t * b[1])); } else c.push(LL(a[0], a[1]), LL(b[0], b[1])); if(2 * p.h >= 6.2 && 2 * q.h >= 6.2) Z.L.push({k:0, c});
        /* v862: a esquina do asfalto também faz a curva (era um canto quadrado): enche-se o canto entre os dois lancis até ao arco */
        if(C && df(p.a, q.a) < 3.02){ const e = .42, A1 = [a[0] - u.uz * e, a[1] + u.ux * e], B1 = [b[0] + v.uz * e, b[1] - v.ux * e], t1 = ((B1[0] - A1[0]) * v.uz - (B1[1] - A1[1]) * v.ux) / cr; if(t1 < 0 && t1 > -26){ const C1 = [A1[0] + u.ux * t1, A1[1] + u.uz * t1], arc = []; for(let j = 0; j <= 10; j++){ const t = j / 10, m = 1 - t; arc.push([m * m * A1[0] + 2 * m * t * C1[0] + t * t * B1[0], m * m * A1[1] + 2 * m * t * C1[1] + t * t * B1[1]]); }
            const cen = [C1[0] - u.ux * 1.5 - v.ux * 1.5, C1[1] - u.uz * 1.5 - v.uz * 1.5]; Z.C.push({c1:LL(C1[0], C1[1]), r1:p.r, r2:q.r, arc:arc.map(q => LL(q[0], q[1])), pol:[LL(cen[0], cen[1]), ...arc.map(q => LL(q[0], q[1])), LL(cen[0], cen[1])]}); } }
        if(p.c > 1) Z.P.push({type:"Feature", properties:{w:2 * p.h - .5}, geometry:{type:"LineString", coordinates:[LL(p.P[0].x - Math.cos(p.a) * 1.2, p.P[0].z - Math.sin(p.a) * 1.2), ...(() => { const o = [LL(p.P[0].x, p.P[0].z)]; let d = 0; for(let j = 1; j < p.P.length; j++){ d += Math.hypot(p.P[j].x - p.P[j - 1].x, p.P[j].z - p.P[j - 1].z); if(d >= p.c) break; o.push(LL(p.P[j].x, p.P[j].z)); } o.push(LL(u.x, u.z)); return o; })()]}});
        const opo = B.some(o => o !== p && Math.abs(df(p.a, o.a) - Math.PI) < .5), menor = p.k < kM || (B.length > 2 && !opo && kM > 7); if(!menor || (p.r.oneway && p.dr > 0) || p.c < 2) return;
        const e = em(p.P, p.c + .5), rx = e.uz, rz = -e.ux, s0 = p.r.oneway ? -p.h : .15; Z.L.push({k:1, c:[LL(e.x + rx * s0, e.z + rz * s0), LL(e.x + rx * p.h, e.z + rz * p.h)]}); }); });
    cruzam.C = Z.C; return Z; };
  /* rua partida nos cruzamentos (e nas rotundas), já sem o bocado de dentro */
  const pedacos = (Z, r, naRot) => { const M = Z && Z.cut.get(r), n = r.pts.length, ra = naRot && naRot(r.pts[0]), rb = naRot && naRot(r.pts[n - 1]), out = [], K = M ? [...M.keys()].filter(i => i > 0 && i < n - 1).sort((a, b) => a - b) : []; let i0 = 0;
    [...K, n - 1].forEach(i1 => { const a = i0 === 0 && ra ? ra[2] : M && M.get(i0) ? M.get(i0).f : 0, b = i1 === n - 1 && rb ? rb[2] : M && M.get(i1) ? M.get(i1).b : 0, P = r.pts.slice(i0, i1 + 1), PT = a || b ? corta(P, a, b) : P; if(PT.length > 1) out.push({PT, ra:i0 === 0 ? ra : null, rb:i1 === n - 1 ? rb : null}); i0 = i1; }); return out; };
  /* v843: rotundas — junta os troços do mesmo anel, ajusta o centro e guarda o raio em cada direção (também dá para as ovais) */
  const corta = (P, a, b) => { const L = (p, q) => Math.hypot((q[0] - p[0]) * 110540, (q[1] - p[1]) * 111320 * Math.cos(p[0] * Math.PI / 180)); const um = (Q, d) => { let i = 0; while(i < Q.length - 1){ const l = L(Q[i], Q[i + 1]); if(l > d){ const t = d / l; return [[Q[i][0] + (Q[i + 1][0] - Q[i][0]) * t, Q[i][1] + (Q[i + 1][1] - Q[i][1]) * t], ...Q.slice(i + 1)]; } d -= l; i++; } return []; };
    let Q = a ? um(P, a) : P; if(b && Q.length > 1) Q = um(Q.slice().reverse(), b).reverse(); return Q; };
  const rotundas = roads => { const RR = roads.filter(r => r.round && r.pts.length > 1).map(r => ({r, P:r.pts.map(p => mx(p[0], p[1]))})), g = RR.map((_, i) => i), f = i => g[i] === i ? i : (g[i] = f(g[i])), pt = (a, b) => Math.hypot(a.x - b.x, a.z - b.z) < 1.5;
    RR.forEach((a, i) => { for(let j = 0; j < i; j++){ const b = RR[j], A = [a.P[0], a.P[a.P.length - 1]], B = [b.P[0], b.P[b.P.length - 1]]; if(A.some(p => B.some(q => pt(p, q)))) g[f(i)] = f(j); } });
    const J = new Map(); RR.forEach((a, i) => { const k = f(i); if(!J.has(k)) J.set(k, []); J.get(k).push(a); }); const out = [];
    J.forEach(L => { const P = []; L.forEach(a => a.P.forEach((p, i) => { P.push(p); const q = a.P[i + 1]; if(q){ const n = Math.floor(Math.hypot(q.x - p.x, q.z - p.z) / 3); for(let k = 1; k <= n; k++) P.push({x:p.x + (q.x - p.x) * k / (n + 1), z:p.z + (q.z - p.z) * k / (n + 1)}); } })); if(P.length < 6) return;
      /* círculo por mínimos quadrados */
      const n = P.length, mX = P.reduce((s, p) => s + p.x, 0) / n, mZ = P.reduce((s, p) => s + p.z, 0) / n; let uu = 0, vv = 0, uv = 0, a1 = 0, b1 = 0; P.forEach(p => { const u = p.x - mX, v = p.z - mZ, w = u * u + v * v; uu += u * u; vv += v * v; uv += u * v; a1 += u * w; b1 += v * w; });
      const D = 2 * (uu * vv - uv * uv); if(Math.abs(D) < 1e-3) return; const x = mX + (a1 * vv - b1 * uv) / D, z = mZ + (b1 * uu - a1 * uv) / D;
      const A = P.map(p => [Math.atan2(p.z - z, p.x - x), Math.hypot(p.x - x, p.z - z)]).sort((p, q) => p[0] - q[0]); let gap = A[0][0] + 2 * Math.PI - A[n - 1][0]; for(let i = 1; i < n; i++) gap = Math.max(gap, A[i][0] - A[i - 1][0]); if(gap > 1.9) return;
      const ra = a => { a = Math.atan2(Math.sin(a), Math.cos(a)); let i = A.findIndex(q => q[0] >= a); const q = A[i < 0 ? 0 : i], p = A[i <= 0 ? n - 1 : i - 1]; let d = q[0] - p[0], t = a - p[0]; if(d <= 0) d += 2 * Math.PI; if(t < 0) t += 2 * Math.PI; return p[1] + (q[1] - p[1]) * (d > 1e-4 ? Math.min(1, t / d) : 0); };
      const med = A.reduce((s, p) => s + p[1], 0) / n, w = Math.max(...L.map(a => DWf(a.r))), ln = Math.max(...L.map(a => a.r.lanes || 0)), ri = med - w / 2 - .5; if(med > 110 || out.some(o => Math.hypot(o.x - x, o.z - z) < 6)) return;
      out.push({x, z, r:ra, med, w, ri, ilha:ri > 1.2, n:Math.min(4, ln || (w >= 11.5 ? 2 : 1)), nm:L[0].r.nm}); }); return out; };
  /* ilha central em relevo (lancil, coroa em calçada, relva abaulada, canteiros e árvore), separadores e sinais nas entradas */
  const sinalTex = {}; const sinal = k => sinalTex[k] || (sinalTex[k] = (() => { const c = document.createElement("canvas"); c.width = k === "bal" ? 512 : 256; c.height = k === "bal" ? 128 : 256; const g = c.getContext("2d");
      if(k === "bal"){ g.fillStyle = "#0f4fae"; g.fillRect(0, 0, 512, 128); g.strokeStyle = "#fff"; g.lineWidth = 8; g.strokeRect(6, 6, 500, 116); g.lineWidth = 22; g.lineJoin = "miter"; for(let i = 0; i < 4; i++){ const x = 62 + i * 112; g.beginPath(); g.moveTo(x, 28); g.lineTo(x + 40, 64); g.lineTo(x, 100); g.stroke(); } }
      else if(k === "ced"){ const tri = (r, cor) => { g.fillStyle = cor; g.beginPath(); for(let i = 0; i < 3; i++){ const a = Math.PI / 2 + i * 2 * Math.PI / 3; g.lineTo(128 + Math.cos(a) * r, 100 + Math.sin(a) * r); } g.closePath(); g.lineJoin = "round"; g.lineWidth = 14; g.strokeStyle = cor; g.stroke(); g.fill(); }; tri(128, "#d0141e"); tri(78, "#fff"); }
      else { g.fillStyle = "#fff"; g.beginPath(); g.arc(128, 128, 126, 0, 7); g.fill(); g.fillStyle = "#0f4fae"; g.beginPath(); g.arc(128, 128, 118, 0, 7); g.fill(); g.strokeStyle = g.fillStyle = "#fff"; g.lineWidth = 20;
        for(let i = 0; i < 3; i++){ const a = i * 2 * Math.PI / 3 - .4; g.beginPath(); g.arc(128, 128, 62, a, a - 1.35, true); g.stroke(); const e = a - 1.35, x = 128 + Math.cos(e) * 62, y = 128 + Math.sin(e) * 62; g.save(); g.translate(x, y); g.rotate(e - Math.PI / 2); g.beginPath(); g.moveTo(30, 0); g.lineTo(-4, -26); g.lineTo(-4, 26); g.closePath(); g.fill(); g.restore(); } }
      const t = new T.CanvasTexture(c); t.anisotropy = 4; t.encoding = T.sRGBEncoding; return t; })());
  const rotTex = {}; const rTex = (k, night) => rotTex[k + night] || (rotTex[k + night] = (() => { const t = new T.CanvasTexture(btc(k, 256, 256, night)); t.wrapS = t.wrapT = T.RepeatWrapping; t.encoding = T.sRGBEncoding; t.anisotropy = 4; return t; })());
  /* v845: o mapa é espelhado e as formas fechadas (arbustos, copas, postes) viam-se por dentro; troca a ordem dos vértices, uma vez por forma */
  const vira = g => { if(g.userData.vir) return g; g.userData.vir = 1; if(g.index){ const I = g.index.array; for(let i = 0; i < I.length; i += 3){ const q = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = q; } g.index.needsUpdate = true; } else Object.values(g.attributes).forEach(a => { const A = a.array, k = a.itemSize; for(let i = 0; i < a.count; i += 3) for(let j = 0; j < k; j++){ const p = (i + 1) * k + j, o = (i + 2) * k + j, q = A[p]; A[p] = A[o]; A[o] = q; } a.needsUpdate = true; }); return g; };
  const SGP = -1, SGR = -1, carInc = {p:0, r:0, u:0, t:0};
  const rotMat = {};
  const rotObj = (A, roads, G, near, inst, M4, Q, V, S, TR, night, clearOf) => { const up = new T.Vector3(0, 1, 0), N = 56, nk = night ? 1 : 0;
    const Mt = rotMat[nk] || (rotMat[nk] = {relva:new T.MeshLambertMaterial({map:rTex("relva", night), side:T.DoubleSide}), calcada:new T.MeshLambertMaterial({map:rTex("calcada", night), color:night ? 0x8a7f78 : 0xd9c3b2, side:T.DoubleSide}), lancil:new T.MeshLambertMaterial({color:night ? 0x565b62 : 0xd4d2cb, side:T.DoubleSide}), poste:new T.MeshLambertMaterial({color:night ? 0x3b4048 : 0x9aa0a6}), flor:new T.MeshLambertMaterial({color:0xffffff})});
    const geo = {relva:[], calcada:[], lancil:[]}; const FL = [], BAL = [], CED = [], ROT = [], PO1 = [];
    const banda = (k, R, d0, y0, d1, y1) => { const B = geo[k]; for(let i = 0; i < N; i++){ const a = i / N * 2 * Math.PI, b = (i + 1) / N * 2 * Math.PI, p = (t, d, y) => { const q = Math.max(0, R.r(t) - R.w / 2 - .5 - d); return [R.x + Math.cos(t) * q, y, R.z + Math.sin(t) * q]; }, P = [p(a, d0, y0), p(b, d0, y0), p(b, d1, y1), p(a, d1, y1)]; B.push(...P[0], ...P[2], ...P[1], ...P[0], ...P[3], ...P[2]); } };
    A.forEach(R => { if(!R.ilha || !near(unmxG(R.x, R.z), 700)) return; const ri = R.ri, ap = ri > 4 ? Math.min(2, ri * .22) : 0, h0 = .16, h1 = ap ? .34 : .16;
      banda("lancil", R, 0, 0, 0, h0); banda("lancil", R, 0, h0, .28, h0);
      if(ap){ banda("calcada", R, .28, h0, .28 + ap, h0 + .03); banda("lancil", R, .28 + ap, h0 + .03, .28 + ap, h1); banda("lancil", R, .28 + ap, h1, .5 + ap, h1); }
      const g0 = (ap ? .5 + ap : .28), rg = ri - g0; if(rg < .5) return; const H = Math.min(1.5, rg * .11), prof = t => h1 + H * Math.sin(Math.min(1, t * 1.15) * Math.PI / 2); let ant = 0; [.12, .3, .55, .8, 1].forEach(t => { banda("relva", R, g0 + rg * ant, prof(ant), g0 + rg * t, prof(t)); ant = t; });
      /* canteiro em anel: flores e arbustos (cor por rotunda) */
      const hs = Math.abs(Math.round(R.x * 7 + R.z * 13)), cores = [[0x8a5fb5, 0x5f8f3e], [0xd9485f, 0x4f8a3a], [0xf0b429, 0x5a8f42], [0xe9e4ec, 0x5b8745]][hs % 4];
      if(rg > 2.2) [[.3, .5, 0], [.62, .42, 1]].forEach(([t, d, v]) => { const q = R.med - R.w / 2 - .5 - g0 - rg * t, n = Math.min(70, Math.floor(2 * Math.PI * q / (v ? 1.15 : .8))); if(q < 1.2) return; for(let i = 0; i < n; i++){ const a = i / n * 2 * Math.PI, e = (R.r(a) - R.w / 2 - .5) - g0 - rg * t, k = ((i * 37 + hs) % 10) / 10; FL.push({x:R.x + Math.cos(a) * e, z:R.z + Math.sin(a) * e, y:prof(t), s:d * (.8 + k * .5), c:cores[v], k}); } });
      const esp = ["olive", "palm", "pine", "round"][hs % 4]; if(rg > 3.5){ TR.push([...unmxG(R.x, R.z), esp]); if(rg > 11) for(let i = 0; i < 4; i++){ const a = i * Math.PI / 2 + .6; TR.push([...unmxG(R.x + Math.cos(a) * rg * .42, R.z + Math.sin(a) * rg * .42), esp === "palm" ? "round" : esp]); } } });
    /* entradas */
    roads.forEach(r => { if(r.round || r.pts.length < 2 || !(DWf(r) >= 6) || /^(service|track|path|footway|cycleway|pedestrian)$/.test(r.hw || "")) return;
      [0, 1].forEach(fim => { const P = fim ? r.pts.slice().reverse() : r.pts, p = mx(P[0][0], P[0][1]); if(!near(P[0], 450)) return; const R = A.find(o => Math.abs(Math.hypot(p.x - o.x, p.z - o.z) - o.r(Math.atan2(p.z - o.z, p.x - o.x))) < 2); if(!R) return;
        const D = corta(P, R.w / 2 + 1.2, 0).map(q => mx(q[0], q[1])); if(D.length < 2) return; const at = d => { let i = 0; while(i < D.length - 2){ const l = Math.hypot(D[i + 1].x - D[i].x, D[i + 1].z - D[i].z); if(l >= d) break; d -= l; i++; } const a = D[i], b = D[i + 1], l = Math.hypot(b.x - a.x, b.z - a.z) || 1; if(d > l) return null; return {x:a.x + (b.x - a.x) * d / l, z:a.z + (b.z - a.z) * d / l, ux:-(b.x - a.x) / l, uz:-(b.z - a.z) / l}; };
        const W2 = DWf(r) / 2, entra = !r.oneway || fim;   /* sentido único: só entra se acabar na rotunda (pontos invertidos = fim) */
        /* separador de entrada: gota em relevo no meio das ruas de dois sentidos */
        if(!r.oneway && W2 >= 3.6){ const B = geo, C = [[0, .5], [1.5, .62], [4.5, .42], [8.5, .12]].map(([d, w]) => { const q = at(d); return q && [q.x + q.uz * w, q.z - q.ux * w, q.x - q.uz * w, q.z + q.ux * w]; }); if(C.every(Boolean)){ const y = .15, qd = (k, a, b, c, d) => B[k].push(...a, ...b, ...c, ...a, ...c, ...d);
            for(let i = 0; i < 3; i++){ const a = C[i], b = C[i + 1]; qd("calcada", [a[0], y, a[1]], [a[2], y, a[3]], [b[2], y, b[3]], [b[0], y, b[1]]); qd("lancil", [a[0], 0, a[1]], [a[0], y, a[1]], [b[0], y, b[1]], [b[0], 0, b[1]]); qd("lancil", [a[2], y, a[3]], [a[2], 0, a[3]], [b[2], 0, b[3]], [b[2], y, b[3]]); } const a = C[0]; qd("lancil", [a[0], 0, a[1]], [a[0], y, a[1]], [a[2], y, a[3]], [a[2], 0, a[3]]); } }
        if(!entra) return; const q = at(1.2); if(!q) return; const sx = q.x - q.uz * (W2 + 1), sz = q.z + q.ux * (W2 + 1), an = Math.atan2(q.ux, q.uz); if(clearOf(sx, sz)){ PO1.push({x:sx, z:sz, h:3.05}); CED.push({x:sx, z:sz, a:an}); ROT.push({x:sx, z:sz, a:an}); }
        if(R.ilha && R.ri > 2.5){ const t = Math.atan2(q.z - R.z, q.x - R.x), e = R.r(t) - R.w / 2 - 1.1, bx = R.x + Math.cos(t) * e, bz = R.z + Math.sin(t) * e, a2 = Math.atan2(-Math.cos(t), -Math.sin(t)); BAL.push({x:bx, z:bz, a:a2}); [-.7, .7].forEach(d => PO1.push({x:bx + Math.sin(t) * d, z:bz - Math.cos(t) * d, h:1.0})); } }); });
    Object.entries(geo).forEach(([k, L]) => { if(!L.length) return; const g = new T.BufferGeometry(), P = new Float32Array(L), U = new Float32Array(L.length / 3 * 2), e = k === "relva" ? 5 : 2.2; for(let i = 0; i < P.length / 3; i++){ U[i * 2] = P[i * 3] / e; U[i * 2 + 1] = P[i * 3 + 2] / e; } g.setAttribute("position", new T.BufferAttribute(P, 3)); g.setAttribute("uv", new T.BufferAttribute(U, 2)); g.computeVertexNormals(); const nn = g.attributes.normal; if(k !== "lancil") for(let i = 0; i < nn.count; i++) if(nn.getY(i) < 0) nn.setXYZ(i, -nn.getX(i), -nn.getY(i), -nn.getZ(i));
      const m = new T.Mesh(g, Mt[k]); m.castShadow = k !== "calcada"; m.receiveShadow = true; G.add(m); });
    if(FL.length){ const m = new T.InstancedMesh(vira(new T.IcosahedronGeometry(1, 1)), Mt.flor, FL.length), c = new T.Color(); FL.forEach((f, i) => { m.setMatrixAt(i, M4.compose(V.set(f.x, f.y + f.s * .35, f.z), Q.setFromAxisAngle(up, f.k * 6), S.set(f.s, f.s * .8, f.s))); m.setColorAt(i, c.set(f.c).multiplyScalar((night ? .3 : .85) + f.k * .25)); }); m.castShadow = true; G.add(m); }
    inst(new T.CylinderGeometry(.04, .05, 1, 6).translate(0, .5, 0), Mt.poste, PO1, x => M4.compose(V.set(x.x, 0, x.z), Q.identity(), S.set(1, x.h, 1)));
    const ms = k => { const m = new T.MeshBasicMaterial({map:sinal(k), side:T.DoubleSide, alphaTest:.4, toneMapped:false}); if(night) m.color.setScalar(.6); m.onBeforeCompile = sh => { sh.fragmentShader = sh.fragmentShader.replace("#include <map_fragment>", "vec4 sampledDiffuseColor = texture2D(map, gl_FrontFacing ? vec2(1.0 - vUv.x, vUv.y) : vUv); diffuseColor *= sampledDiffuseColor;"); }; m.customProgramCacheKey = () => "2l"; return m; };
    const poe = (g, k, L) => inst(g, ms(k), L, x => M4.compose(V.set(x.x, 0, x.z), Q.setFromAxisAngle(up, x.a + Math.PI), S.set(1, 1, 1)));
    poe(new T.PlaneGeometry(2.2, .55).translate(0, .95, .06), "bal", BAL); poe(new T.PlaneGeometry(.95, .95).translate(0, 2.62, .06), "ced", CED); poe(new T.PlaneGeometry(.72, .72).translate(0, 1.78, .06), "rot", ROT);
    log("vista 3D: rotundas", {n:A.length, entradas:CED.length, arbustos:FL.length}); };
  const unmxG = (x, z) => [PO.lat - z / MGR, PO.lon + x / (MGR * Math.cos(PO.lat * Math.PI / 180))];
  /* marcações na estrada: linhas brancas contínuas nas bermas e linhas de cedência à entrada das rotundas */
  const markRoads = (D, roads, near, off, CZ) => { const F = []; try{
      const roundPts = []; roads.forEach(r => { if(r.round) r.pts.forEach(p => roundPts.push([p[0], p[1], DWf(r) / 2])); });
      const naRot = p => roundPts.find(z => Math.abs(z[0] - p[0]) < 2e-5 && Math.abs(z[1] - p[1]) < 2.6e-5);
      roads.forEach(r => { if(r.pts.length < 2 || r.round || NMARC.test(r.hw || "") || DWf(r) < 7 || !r.pts.some(p => near(p, 700))) return; const d = DWf(r) / 2 - .4;
       pedacos(CZ, r, naRot).forEach(({PT, ra, rb}) => {   /* v844: bermas em pedaços, a parar em cada cruzamento */
        F.push({type:"Feature", properties:{k:0}, geometry:{type:"LineString", coordinates:off(PT, d)}}, {type:"Feature", properties:{k:0}, geometry:{type:"LineString", coordinates:off(PT, -d)}});
        [[0, 1, ra], [PT.length - 1, PT.length - 2, rb]].forEach(([e, f, z]) => { const p = PT[e], q = PT[f]; if(!z) return;
          if(r.oneway && e !== PT.length - 1) return;   /* sentido único a sair da rotunda: sem cedência */
          const L = Math.hypot((q[0] - p[0]) * 110540, (q[1] - p[1]) * 87000); if(L < 1) return; const k = .5 / L, c = [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k];
          const ux = (q[1] - p[1]) * 87000 / L, uy = (q[0] - p[0]) * 110540 / L, W = DWf(r) / 2, s0 = r.oneway ? -W : 0;   /* faixa de entrada = do lado direito de quem chega */
          const side = e === 0 ? -1 : 1, P0 = [c[1] + uy * s0 * side / 87000, c[0] - ux * s0 * side / 110540], P1 = [c[1] + uy * W * side / 87000, c[0] - ux * W * side / 110540];
          F.push({type:"Feature", properties:{k:1}, geometry:{type:"LineString", coordinates:[P0, P1]}}); }); }); });
      if(CZ) CZ.L.forEach(x => F.push({type:"Feature", properties:{k:x.k}, geometry:{type:"LineString", coordinates:x.c}}));
    }catch(e){ log("vista 3D: marcas falharam", {e:String(e).slice(0, 90)}); } setGx("marks", F); return F.length; };
  /* água a mexer e estrada molhada */
  let wetOn = null;
  const waterTick = () => { try{ if(!ready || !map.hasImage("agua") || RLF() || ema > 30 || window.__fsdPhoto) return;   /* v831: a água só mexe se houver água à vista e folga */
      const n = Date.now(); if(n - (WTR.t || 0) > 4000){ WTR.t = n; WTR.on = map.queryRenderedFeatures({layers:["water"]}).length > 0; } if(!WTR.on) return; WTR.ph = (WTR.ph + 1) % 16; map.updateImage("agua", waterImg(th, WTR.ph)); }catch(e){} };
  const WTR = {ph:0};
  const waterImg = (t, ph) => { const n = t === "night", c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d"); g.fillStyle = n ? "#081622" : "#9ec3dc"; g.fillRect(0, 0, 128, 128);
    for(let y = 0; y < 128; y += 8){ g.strokeStyle = n ? "rgba(120,160,200,.12)" : "rgba(255,255,255,.35)"; g.lineWidth = 1.2; g.beginPath(); for(let x = 0; x <= 128; x += 4){ const yy = y + Math.sin((x / 128) * Math.PI * 4 + ph / 16 * Math.PI * 2 + y) * 1.6; x ? g.lineTo(x, yy) : g.moveTo(x, yy); } g.stroke(); }
    return g.getImageData(0, 0, 128, 128); };
  /* v839: a mesma textura do asfalto das ruas, para o tabuleiro das pontes e o chão dos túneis */
  const ASP = {}; const asphTex = k => { if(!ASP[k]){ const c = document.createElement("canvas"); c.width = 512; c.height = 256; c.getContext("2d").putImageData(k === th && ASP.img ? ASP.img : IMG(k, 1).asph, 0, 0); const t = ASP[k] = new T.CanvasTexture(c); t.wrapS = T.RepeatWrapping; t.repeat.x = .5; t.encoding = T.sRGBEncoding; t.anisotropy = 4; } return ASP[k]; };
  const asphPoe = d => { ASP.img = d; const t = ASP[th]; if(t){ t.image.getContext("2d").putImageData(d, 0, 0); t.needsUpdate = true; } };
  const wetTick = () => { try{ const w = /rain|storm/.test(wxKind()); if(w === wetOn || !ready) return; wetOn = w; const I = IMG(th, 1); if(w){ const c = document.createElement("canvas"); c.width = 512; c.height = 256; const g = c.getContext("2d"); g.putImageData(I.asph, 0, 0);
        g.fillStyle = th === "night" ? "rgba(0,0,0,.35)" : "rgba(30,40,55,.32)"; g.fillRect(0, 0, 512, 256); for(let i = 0; i < 90; i++){ g.fillStyle = th === "night" ? "rgba(255,220,160,.10)" : "rgba(255,255,255,.22)"; g.fillRect(Math.random() * 512, Math.random() * 256, 10 + Math.random() * 40, 1 + Math.random() * 3); }
        const d = g.getImageData(0, 0, 512, 256); map.updateImage("asph", d); asphPoe(d); } else { map.updateImage("asph", I.asph); asphPoe(I.asph); } setGx.j = ""; setGx("x", []); log("vista 3D: estrada", {molhada:w}); }catch(e){} };
  /* v835: a construção das casas e objetos corre aos bocados (no máximo ~6 ms de cada vez) e só troca pelos antigos quando está pronta, já à altura
     do terreno. Antes era tudo de seguida: o mapa parava 0,2 a 0,5 s, e as casas desapareciam e voltavam */
  /* v857: refazer sem pressa (telhados que chegaram, carros estacionados, acertos): espera 15 s depois da última montagem e junta tudo numa só */
  const refaz = m => { props.adia = Math.max(performance.now(), (props.fimB || 0) + 15000); props.mot = (props.mot ? props.mot + ", " : "") + m; };
  const buildProps = async () => { const D = window.__fsdData; if(!props.scene || !D || !carLL || D.hold > Date.now()) return; if(props.adia && performance.now() >= props.adia && !aMontar()){ props.adia = 0; propKey = ""; }   /* v830: espera pela junção das ruas da frente, para não construir duas vezes */
    const PO0 = PO; if(!PO || Math.hypot((carLL.lng - PO.lon) * 87000, (carLL.lat - PO.lat) * 110540) > 1500) PO = {lat:carLL.lat, lon:carLL.lng};
    tunMarca(D); const key = D.t + ":" + PO.lat + th + (cfg.fsdSimples ? "s" : ""); if(key === propKey) return; if(window.__fsdPhoto) return;   /* v851: por baixo da vista foto-realista não se constrói nada; faz-se ao voltar */ propKey = key; arrKey = ""; props.adia = 0; if(props.mot){ log("vista 3D: bairro refeito", {porque:props.mot}); props.mot = ""; }
    const tok = props.tok = (props.tok || 0) + 1; pT = props.busy = performance.now();
    const tira = () => { if(!props.g) return; props.root.remove(props.g); props.g.traverse(o => { if(o.geometry) o.geometry.dispose(); if(o.isInstancedMesh && o.dispose) o.dispose(); }); props.g = null; };
    if(PO0 && PO0 !== PO && TUN.g){ const d = mx(PO0.lat, PO0.lon); TUN.seg.forEach(g => { g.ax += d.x; g.az += d.z; }); TUN.g.position.x += d.x; TUN.g.position.z += d.z; if(TUN.in) setRoute(true); }   /* v839: num túnel comprido o interior acompanha a mudança de origem */
    if(PO0 && PO0 !== PO){ const d = mx(PO0.lat, PO0.lon); if(props.g){ props.g.position.x += d.x; props.g.position.z += d.z; props.mg = null; SUN.upd = 1; } BRG.forEach(b => b.seg.forEach(g => { g.ax += d.x; g.az += d.z; })); if(SEG.g){ SEG.g = new Map(); BRG.forEach(b => b.seg.forEach(g => poeSeg(g, g.w + g.m))); } setRoute(true); }   /* v862: a origem das coordenadas mudou: os que lá estão acompanham-na até chegarem os novos (desapareciam) */
    const G = new T.Group(); G.userData.tok = tok;
    try{ sunTick(true); }catch(e){}
    const night = th === "night", M4 = new T.Matrix4(), Q = new T.Quaternion(), V = new T.Vector3(), S = new T.Vector3(), up = new T.Vector3(0, 1, 0);
    const inst = (geo, mat, list, f) => { if(!list.length) return; if(mat.side === T.FrontSide) vira(geo); const m = new T.InstancedMesh(geo, mat, list.length); list.forEach((x, i) => { f(x, i); m.setMatrixAt(i, M4); }); m.instanceMatrix.needsUpdate = true; G.add(m); };
    const near = (p, r) => Math.abs(p[0] - carLL.lat) * 110540 < r && Math.abs(p[1] - carLL.lng) * 87000 < r;
    /* passadeiras: riscas brancas alinhadas com a rua mais próxima */
    const roads = (D.roads || []).filter(r => !tnl(r) && r.pts.some(p => near(p, 800))), br3 = bridgeSet(D), roadsG = br3.size ? roads.filter(r => !br3.has(r)) : roads;   /* roadsG: sem as pontes 3D (essas têm as suas próprias riscas) */
    /* rua mais próxima de um ponto. v830: por quadrículas de 40 m (antes percorria todas as ruas para cada árvore, candeeiro e sinal) */
    const RG = new Map(), RC = 40, RS = []; roads.forEach(r => { const w = DWf(r) / RK; for(let i = 1; i < r.pts.length; i++){ const a = mx(r.pts[i - 1][0], r.pts[i - 1][1]), c = mx(r.pts[i][0], r.pts[i][1]), sg = {x:a.x, z:a.z, dx:c.x - a.x, dz:c.z - a.z, w, m:0}; RS.push(sg);
      const x1 = Math.floor(Math.max(a.x, c.x) / RC), z1 = Math.floor(Math.max(a.z, c.z) / RC); for(let x = Math.floor(Math.min(a.x, c.x) / RC); x <= x1; x++) for(let z = Math.floor(Math.min(a.z, c.z) / RC); z <= z1; z++){ const k = x * 100003 + z, L = RG.get(k); if(L) L.push(sg); else RG.set(k, [sg]); } } });
    let bN = 0; const brg = p => { const q = mx(p[0], p[1]), gx = Math.floor(q.x / RC), gz = Math.floor(q.z / RC); let best = 1e9, bs = null, bt = 0; bN++;
      const tr = g => { if(g.m === bN) return; g.m = bN; const L = g.dx * g.dx + g.dz * g.dz || 1, t = Math.max(0, Math.min(1, ((q.x - g.x) * g.dx + (q.z - g.z) * g.dz) / L)), ex = g.x + g.dx * t - q.x, ez = g.z + g.dz * t - q.z, d = Math.sqrt(ex * ex + ez * ez); if(d < best){ best = d; bs = g; bt = t; } };
      for(let R = 1; R <= 3 && best > (R - 1) * RC; R++) for(let x = gx - R; x <= gx + R; x++) for(let z = gz - R; z <= gz + R; z++){ if(R > 1 && Math.abs(x - gx) < R && Math.abs(z - gz) < R) continue; const L = RG.get(x * 100003 + z); if(L) L.forEach(tr); }
      if(best > 3 * RC) RS.forEach(tr); if(!bs) return {b:0, w:7, d:1e9, nx:0, nz:0};
      return {b:Math.atan2(bs.dx, bs.dz), w:bs.w, d:best, nx:bs.x + bs.dx * bt, nz:bs.z + bs.dz * bt}; };   /* v798: w × RK = largura desenhada */
    /* v798: ponto (coordenadas locais) fora de todas as ruas desenhadas? (nos cruzamentos um poste podia cair na outra rua) */
    const unmx = (x, z) => [PO.lat - z / MGR, PO.lon + x / (MGR * Math.cos(PO.lat * Math.PI / 180))];
    const clearOf = (x, z) => { const o = brg(unmx(x, z)); return o.d > o.w * RK / 2 + .4; };
    if(await pausa(tok)) return;
    /* árvores */
    let TR = (D.trees || []).filter(p => near(p, 500)).slice(0, 500).filter(p => { const o = brg(p); return o.d > o.w * RK / 2 + .8; });
    /* v783: onde o OpenStreetMap tem poucas árvores, põe árvores nos parques e jardins e ao longo das avenidas largas (nunca na estrada nem dentro de casas) */
    let nFake = 0; if(TR.length < 40){ try{ const BG = new Map(), BC = .0003; (D.bld || []).forEach(bb => { if(!bb.pts || !near(bb.pts[0], 600)) return; const k = Math.floor(bb.pts[0][0] / BC) + "," + Math.floor(bb.pts[0][1] / BC); if(!BG.has(k)) BG.set(k, []); BG.get(k).push(bb.pts.map(p => [p[1], p[0]])); });
        const inB = (la, lo) => { for(let a = -1; a <= 1; a++) for(let b2 = -1; b2 <= 1; b2++){ const L = BG.get((Math.floor(la / BC) + a) + "," + (Math.floor(lo / BC) + b2)); if(L) for(const R of L) if(inRing(lo, la, R)) return true; } return false; };
        const ok = (la, lo) => { if(inB(la, lo)) return false; const o = brg([la, lo]); return o.d > o.w * RK / 2 + 1.5; };
        const add = [], rr = (seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647)(Math.floor(Math.abs(PO.lat * 1e5)) + 3);
        (D.green || []).forEach(G0 => { if(add.length > 260 || !G0.length || !near(G0[0], 600)) return; const R = G0.map(p => [p[1], p[0]]); let a0 = 1e9, a1 = -1e9, o0 = 1e9, o1 = -1e9; G0.forEach(p => { a0 = Math.min(a0, p[0]); a1 = Math.max(a1, p[0]); o0 = Math.min(o0, p[1]); o1 = Math.max(o1, p[1]); });
          const st = 13 / 110540, so = 13 / 87000; for(let la = a0 + st / 2; la < a1 && add.length < 260; la += st) for(let lo = o0 + so / 2; lo < o1 && add.length < 260; lo += so){ const jl = la + (rr() - .5) * st * .6, jo = lo + (rr() - .5) * so * .6; if(inRing(jo, jl, R) && ok(jl, jo)) add.push([jl, jo]); } });
        roadsG.filter(r => DWf(r) >= 7.9 && !r.round).forEach(r => { for(let i = 1; i < r.pts.length && add.length < 420; i++){ const a = r.pts[i - 1], c = r.pts[i], L = Math.hypot((c[0] - a[0]) * 110540, (c[1] - a[1]) * 87000); if(L < 1) continue;
            const ux = (c[1] - a[1]) * 87000 / L, uy = (c[0] - a[0]) * 110540 / L, f = DWf(r) / 2 + 2.3;
            for(let d = 8; d < L; d += 17) for(const sd of [1, -1]){ const la = a[0] + (c[0] - a[0]) * d / L - ux * f * sd / 110540, lo = a[1] + (c[1] - a[1]) * d / L + uy * f * sd / 87000; if(near([la, lo], 450) && ok(la, lo)){ const t = [la, lo]; t.av = 1; add.push(t); } } } });
        nFake = add.length; TR = TR.concat(add); }catch(e){} }   /* v775: nenhuma árvore em cima da estrada */
    /* v802: árvores desenhadas em buildReal (por espécie) */
    if(await pausa(tok)) return;
    /* semáforos e STOP */
    const kerb = x => { const o = brg([x.lat, x.lon]), q = mx(x.lat, x.lon), f = o.w * RK / 2 + .8; x.px = q.x + Math.cos(o.b) * f; x.pz = q.z - Math.sin(o.b) * f; return x; };   /* v775: postes no passeio, ao lado da rua */
    const SG = (D.sig || []).filter(x => near([x.lat, x.lon], 700) && x.k === "traffic_signals").map(kerb), ST = (D.sig || []).filter(x => near([x.lat, x.lon], 700) && x.k === "stop").map(kerb);
    const pole = new T.CylinderGeometry(.07, .09, 3.4, 8).translate(0, 1.7, 0), poleM = new T.MeshStandardMaterial({color:0x3b4048, metalness:.4, roughness:.5});
    inst(pole, poleM, SG.concat(ST), x => { M4.compose(V.set(x.px, 0, x.pz), Q.identity(), S.set(1, x.k === "stop" ? .7 : 1, 1)); });
    inst(new T.BoxGeometry(.36, 1.0, .3).translate(0, 3.5, 0), new T.MeshStandardMaterial({color:0x15181c, roughness:.6}), SG, x => { M4.compose(V.set(x.px, 0, x.pz), Q.identity(), S.set(1, 1, 1)); });
    [[0xff3030, 3.82], [0xffb020, 3.5], [0x30e070, 3.18]].forEach(([c, y]) => inst(new T.SphereGeometry(.11, 10, 8).translate(0, y, .16), new T.MeshStandardMaterial({color:c, emissive:c, emissiveIntensity:night ? 1.6 : .7}), SG, x => { M4.compose(V.set(x.px, 0, x.pz), Q.identity(), S.set(1, 1, 1)); }));
    inst(new T.CylinderGeometry(.42, .42, .05, 8).rotateX(Math.PI / 2).rotateZ(Math.PI / 8).translate(0, 2.55, .1), new T.MeshStandardMaterial({color:0xc8102e, emissive:0x400000, roughness:.5}), ST, x => { M4.compose(V.set(x.px, 0, x.pz), Q.identity(), S.set(1, 1, 1)); });
    /* v784: passadeiras do tamanho real — riscas de ~3 m no sentido da rua, espalhadas pela largura da rua; só sobre a estrada e sem repetir as que estão juntas */
    const ZB = [], zDone = []; (D.cross || []).filter(p => near(p, 600)).slice(0, 160).forEach(p => { const q = mx(p[0], p[1]), o = brg(p); if(o.d > 3.5) return; if(zDone.some(z => Math.hypot(z.x - q.x, z.z - q.z) < 9)) return; zDone.push(q);
      const w = Math.max(6, Math.min(18, o.w * RK)), n = Math.max(3, Math.round(w / 1.1)); const px = Math.cos(o.b), pz = -Math.sin(o.b);
      for(let k = 0; k < n; k++){ const d = -w / 2 + (k + .5) * w / n; ZB.push({x:q.x + px * d, z:q.z + pz * d, b:o.b}); } });
    inst(new T.PlaneGeometry(.5, 1).rotateX(-Math.PI / 2).translate(0, .06, 0), new T.MeshBasicMaterial({color:night ? 0xc8d0da : 0xffffff, transparent:true, opacity:.92, depthWrite:false}), ZB, x => { M4.compose(V.set(x.x, 0, x.z), Q.setFromAxisAngle(up, x.b), S.set(1, 1, 3)); });
    if(await pausa(tok)) return;
    /* rotundas: ilha verde com lancil no meio (mapa) */
    let CZ = null; try{ const A = rotundas(roads), F = [], E = [], L = [], P = [], pl = (R, d) => { const o = []; for(let i = 0; i <= 48; i++){ const a = i / 48 * 2 * Math.PI, q = R.r(a) + d; const [la, lo] = unmx(R.x + Math.cos(a) * q, R.z + Math.sin(a) * q); o.push([lo, la]); } return o; };
      A.forEach(R => { P.push({type:"Feature", properties:{w:R.w}, geometry:{type:"LineString", coordinates:pl(R, 0)}});
        if(R.ilha) F.push({type:"Feature", geometry:{type:"Polygon", coordinates:[pl(R, -R.w / 2 - .5)]}}); E.push({type:"Feature", geometry:{type:"LineString", coordinates:pl(R, -R.w / 2 + .35)}});
        for(let k = 1; k < R.n; k++) L.push({type:"Feature", geometry:{type:"LineString", coordinates:pl(R, -R.w / 2 + R.w * k / R.n)}}); });
      let CZ0 = null; try{ CZ0 = CZ = cruzam(roadsG, near); }catch(e){ log("vista 3D: cruzamentos falharam", {e:String(e).slice(0, 90)}); } setGx("rotA", P.concat(CZ0 ? CZ0.P : [])); setGx("isl", F); setGx("rotE", E); setGx("rotL", L); if(A.length) rotObj(A, roads, G, near, inst, M4, Q, V, S, TR, night, clearOf); }catch(e){ log("vista 3D: rotundas falharam", {e:String(e).slice(0, 90)}); }
    let nSwk = 0, nMk = 0;
    /* v778: separadores de faixas onde o OpenStreetMap diz quantas vias tem a rua */
    try{ const LF = [], off = (P, d) => { const o = []; for(let i = 0; i < P.length; i++){ const a = P[Math.max(0, i - 1)], c = P[Math.min(P.length - 1, i + 1)], k = Math.cos(P[i][0] * Math.PI / 180); let dx = (c[1] - a[1]) * k, dy = c[0] - a[0]; const nn = Math.hypot(dx, dy) || 1; dx /= nn; dy /= nn; o.push([P[i][1] + dy * d / 111320 / k, P[i][0] - dx * d / 110540]); } return o; };
      roadsG.forEach(r => { const n = r.lanes || 0; if(n < 2 || r.round) return; const RWd = Math.max(DWf(r), n * 3.3), lw = RWd / n;
        for(let j = 1; j < n; j++){ const d = j * lw - RWd / 2; if(!r.oneway && Math.abs(d) < .4) continue; pedacos(CZ, r).forEach(q => LF.push({type:"Feature", geometry:{type:"LineString", coordinates:off(q.PT, d)}})); } });
      setGx("lanes", LF);
      setGx("roadW", roadsG.filter(r => !r.round && !tnl(r) && r.pts.length > 1 && DWf(r) > (RW[CLS(r.hw)] || 5) + .4).map(r => ({type:"Feature", properties:{w:DWf(r)}, geometry:{type:"LineString", coordinates:r.pts.map(p => [p[1], p[0]])}})));
    if(await pausa(tok)) return;
      /* v798: passeios — onde o OSM diz que há (sidewalk=both/left/right); sem essa etiqueta, nas ruas urbanas com casas ao lado */
      if(CZ){ setGx("cant", CZ.C.map(c => ({type:"Feature", geometry:{type:"Polygon", coordinates:[c.pol]}}))); setGx("cantK", CZ.C.map(c => ({type:"Feature", geometry:{type:"LineString", coordinates:c.arc}}))); } const comP = new Set();
      const SW = [], BC = new Map(), CC = .0004; (D.bld || []).forEach(bb => { const p = bb.pts && bb.pts[0]; if(!p || !near(p, 900)) return; const k = Math.floor(p[0] / CC) + "," + Math.floor(p[1] / CC); BC.set(k, (BC.get(k) || 0) + 1); });
      const built = r => { let n = 0; for(let i = 0; i < r.pts.length; i += 2){ const p = r.pts[i]; for(let a = -1; a <= 1; a++) for(let b2 = -1; b2 <= 1; b2++) n += BC.get((Math.floor(p[0] / CC) + a) + "," + (Math.floor(p[1] / CC) + b2)) || 0; if(n >= 3) return true; } return false; };
      roadsG.forEach(r => { if(r.round || r.pts.length < 2) return; const sw = r.sw || ""; let sides = [];
        if(/^(both|yes)$/.test(sw)) sides = [1, -1]; else if(sw === "right") sides = [1]; else if(sw === "left") sides = [-1];
        else if(!sw && /^(residential|unclassified|living_street|tertiary|secondary|primary|tertiary_link|secondary_link)$/.test(r.hw || "residential") && DWf(r) < 17 && built(r)) sides = [1, -1];
        if(sides.length) comP.add(r); const d = DWf(r) / 2 + .9; sides.forEach(sd => SW.push({type:"Feature", properties:{s:sd}, geometry:{type:"LineString", coordinates:off(r.pts, d * sd)}})); });
      if(CZ) setGx("cantP", CZ.C.filter(c => comP.has(c.r1) || comP.has(c.r2)).map(c => ({type:"Feature", geometry:{type:"LineString", coordinates:c.arc}})));
      setGx("swk", SW); nSwk = SW.length; nMk = markRoads(D, roadsG, near, off, CZ); }catch(e){}
    if(await pausa(tok)) return;
    /* v780: linhas de paragem brancas antes dos semáforos e dos STOP (uma em cada sentido, na metade direita da rua) */
    try{ const SL = []; (D.sig || []).filter(x => near([x.lat, x.lon], 600)).forEach(x => { const o = brg([x.lat, x.lon]), q = mx(x.lat, x.lon), hw = o.w * RK / 2;
        /* v783: se o semáforo está no percurso, uma só linha, no sentido em que vais, antes do semáforo */
        let pr = null; try{ pr = nv.r ? nvProject(x.lat, x.lon) : null; }catch(e){}
        if(pr && pr.d < 12 && nv.r.cum){ const C = nv.r.cum, P = nv.r.pts, sA = Math.max(0, pr.s - 4.5); let i = 0; while(i < C.length - 2 && C[i + 1] < sA) i++; const t = (sA - C[i]) / ((C[i + 1] - C[i]) || 1);
          const a0 = mx(P[i][0], P[i][1]), b0 = mx(P[i + 1][0], P[i + 1][1]), dx = b0.x - a0.x, dz = b0.z - a0.z, n = Math.hypot(dx, dz) || 1, ux = dx / n, uz = dz / n, bx = a0.x + dx * t, bz = a0.z + dz * t;
          SL.push({x:bx - uz * hw / 2, z:bz + ux * hw / 2, b:Math.atan2(ux, uz), w:hw}); return; }
        /* v784: fora do percurso não se desenham (sem saber de que lado se pára, ficavam fora da estrada) */ });
      inst(new T.PlaneGeometry(1, .45).rotateX(-Math.PI / 2).translate(0, .065, 0), new T.MeshBasicMaterial({color:night ? 0xc8d0da : 0xffffff, transparent:true, opacity:.92, depthWrite:false}), SL, x => { M4.compose(V.set(x.x, 0, x.z), Q.setFromAxisAngle(up, x.b), S.set(Math.max(1.5, x.w - .3), 1, 1)); }); }catch(e){}
    if(await pausa(tok)) return;
    /* v780: candeeiros de rua a cada ~32 m nas ruas largas; de noite acesos, com uma mancha de luz no chão */
    let nLamp = 0; try{ const LP = [];
      /* v783: candeeiros reais do OpenStreetMap onde estão registados; só onde não há é que se põem a intervalos regulares */
      const real = (D.lamps || []).filter(p => near(p, 420)).slice(0, 300); real.forEach(p => { const q = mx(p[0], p[1]), o = brg(p), hw = o.w * RK / 2; let x = q.x, z = q.z;
        /* v798: um candeeiro do OSM que cai dentro da rua desenhada passa para a berma (o mapa alarga as ruas) */
        if(o.d < hw + .6){ let dx = q.x - o.nx, dz = q.z - o.nz, L = Math.hypot(dx, dz); if(L < .05){ dx = Math.cos(o.b); dz = -Math.sin(o.b); L = 1; } x = o.nx + dx / L * (hw + .7); z = o.nz + dz / L * (hw + .7); }
        LP.push({x, z, a:Math.atan2(o.nx - x, o.nz - z)}); });   /* v787: braço virado para a estrada */
      const cq = mx(carLL.lat, carLL.lng); if(real.length < 8) roadsG.filter(r => (r.w || 0) >= 6 && !r.round).forEach(r => { let acc = 16, side = 1;
        for(let i = 1; i < r.pts.length && LP.length < 260; i++){ const a = mx(r.pts[i - 1][0], r.pts[i - 1][1]), c = mx(r.pts[i][0], r.pts[i][1]), L = Math.hypot(c.x - a.x, c.z - a.z); if(!L) continue; const ux = (c.x - a.x) / L, uz = (c.z - a.z) / L;
          while(acc < L){ const x = a.x + ux * acc, z = a.z + uz * acc, f = DWf(r) / 2 + .7; const lx = x - uz * f * side, lz = z + ux * f * side;
            if(Math.hypot(lx - cq.x, lz - cq.z) < 420 && clearOf(lx, lz)) LP.push({x:lx, z:lz, a:Math.atan2(uz * side, -ux * side)}); acc += 32; side = -side; }
          acc -= L; } });
      nLamp = LP.length;
      inst(new T.CylinderGeometry(.06, .09, 7, 6).translate(0, 3.5, 0), new T.MeshStandardMaterial({color:0x4a5058, metalness:.4, roughness:.5}), LP, x => { M4.compose(V.set(x.x, 0, x.z), Q.identity(), S.set(1, 1, 1)); });
      inst(new T.BoxGeometry(.26, .12, 1.4).translate(0, 7, .6), new T.MeshStandardMaterial({color:night ? 0xfff2c8 : 0x9aa1a8, emissive:night ? 0xffe2a0 : 0x000000, emissiveIntensity:night ? 1.4 : 0}), LP, x => { M4.compose(V.set(x.x, 0, x.z), Q.setFromAxisAngle(up, x.a), S.set(1, 1, 1)); });
      /* v844: luz dos candeeiros no chão — mancha larga e quente, em malha, para assentar também nas ruas inclinadas */
      if(night && LP.length){ if(!props.pool){ const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d"), gr = g.createRadialGradient(64, 64, 2, 64, 64, 63); [[0, .62], [.18, .46], [.42, .2], [.7, .06], [1, 0]].forEach(([p, v]) => gr.addColorStop(p, `rgba(255,176,88,${v})`)); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); props.pool = new T.CanvasTexture(c); }
        const P = [], U = [], I = [], n = 4, R = 9; LP.forEach(x => { const cx = x.x + Math.sin(x.a) * 2, cz = x.z + Math.cos(x.a) * 2, b = P.length / 3; for(let i = 0; i <= n; i++) for(let j = 0; j <= n; j++){ P.push(cx + (i / n * 2 - 1) * R, .1, cz + (j / n * 2 - 1) * R); U.push(i / n, j / n); if(i < n && j < n){ const q = b + i * (n + 1) + j; I.push(q, q + 1, q + n + 1, q + 1, q + n + 2, q + n + 1); } } });
        const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(P, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(U, 2)); g.setIndex(I); const m = new T.Mesh(g, new T.MeshBasicMaterial({map:props.pool, transparent:true, depthWrite:false, side:T.DoubleSide, blending:T.AdditiveBlending, polygonOffset:true, polygonOffsetFactor:-3, polygonOffsetUnits:-30})); G.add(m);
        /* halo à volta da lâmpada */
        const h = new T.BufferGeometry(), hp = []; LP.forEach(x => hp.push(x.x + Math.sin(x.a) * .9, 6.95, x.z + Math.cos(x.a) * .9)); h.setAttribute("position", new T.Float32BufferAttribute(hp, 3)); G.add(new T.Points(h, new T.PointsMaterial({map:props.pool, size:3.4, transparent:true, depthWrite:false, blending:T.AdditiveBlending}))); } }catch(e){}
    if(await pausa(tok)) return;
    /* v780: telhados de telha (de quatro águas) nas moradias até 2 pisos — o mapa vetorial só faz coberturas planas */
    let nRoof = 0; try{ nRoof = await buildHouses(D, G, near, night, tok, (x, z, m) => { const o = brg(unmx(x, z)); return m == null ? o.d : o.d > o.w * RK / 2 + m; }); if(tok !== props.tok) return; checkSoon(); }catch(e){ H3.rz = 0; H3.v = (H3.v || 0) + 1; log("vista 3D: edifícios 3D falharam", {e:String(e).slice(0, 90)}); }
    if(await pausa(tok)) return;
    let RX = {}; try{ RX = buildReal(D, G, roadsG, near, brg, night, inst, M4, Q, V, S, cfg.fsdSimples ? [] : TR); }catch(e){ H3.rz = 0; H3.v = (H3.v || 0) + 1; log("vista 3D: edifícios 3D falharam", {e:String(e).slice(0, 90)}); }
    try{ if(!cfg.fsdOldRoofs) throw 0; const bGrid0 = bGridOf(D), pos = [];
      /* v783: o telhado só vai para cima de um edifício que o mapa vetorial desenha, e à altura das paredes dele (nem a flutuar nem enterrado) */
      const TB = new Map(), TC = .0003; let nTB = 0;
      try{ map.querySourceFeatures("omt", {sourceLayer:"building"}).forEach(f => { if(f.id != null && bIds.has(f.id)) return; const g = f.geometry; const R = g.type === "Polygon" ? g.coordinates[0] : g.type === "MultiPolygon" ? g.coordinates[0][0] : null; if(!R || R.length < 4) return;
        let cx = 0, cy = 0; R.forEach(p => { cx += p[0]; cy += p[1]; }); cx /= R.length; cy /= R.length; const k = Math.floor(cy / TC) + "," + Math.floor(cx / TC); if(!TB.has(k)) TB.set(k, []); TB.get(k).push({R, rh:+(f.properties || {}).render_height || 0}); nTB++; }); }catch(e){}
      props.roofWait = !nTB;
      const tileOf = (la, lo) => { for(let a = -1; a <= 1; a++) for(let b2 = -1; b2 <= 1; b2++){ const L = TB.get((Math.floor(la / TC) + a) + "," + (Math.floor(lo / TC) + b2)); if(L) for(const t of L) if(inRing(lo, la, t.R)) return t; } return null; }; const minR = P => { let best = null; for(let i = 0; i < P.length; i++){ const a = P[i], c = P[(i + 1) % P.length], th0 = Math.atan2(c.z - a.z, c.x - a.x), cs = Math.cos(th0), sn = Math.sin(th0);
          let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; P.forEach(p => { const u = p.x * cs + p.z * sn, v = -p.x * sn + p.z * cs; x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v); });
          const A = (x1 - x0) * (y1 - y0); if(!best || A < best.A) best = {A, cs, sn, x0, x1, y0, y1}; } return best; };
      const area = P => { let a = 0; for(let i = 0; i < P.length; i++){ const p = P[i], q = P[(i + 1) % P.length]; a += p.x * q.z - q.x * p.z; } return Math.abs(a / 2); };
      (D.bld || []).forEach(b => { if(nRoof >= 700 || (b.lv || 0) > 2 || !b.pts || b.pts.length < 4) return; if(!near(b.pts[0], 450)) return; if(bIds.size && b.id && bIds.has(b.id)) return;
        if(/^(industrial|warehouse|commercial|retail|church|school|hospital|garage|garages|roof|shed|parking)$/.test(b.kind || "")) return;
        const P = b.pts.slice(0, -1).map(p => mx(p[0], p[1])), A = area(P); if(A < 40 || A > 320) return; const R = minR(P); if(!R || A / R.A < .78) return;
        if(bGrid0){ const R2 = b.pts; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; R2.forEach(p => { x0 = Math.min(x0, p[1]); x1 = Math.max(x1, p[1]); y0 = Math.min(y0, p[0]); y1 = Math.max(y1, p[0]); }); const CS = bGrid0.CS; let hit = false;
          for(let a1 = Math.floor(y0 / CS); a1 <= Math.floor(y1 / CS) && !hit; a1++) for(let b1 = Math.floor(x0 / CS); b1 <= Math.floor(x1 / CS) && !hit; b1++){ const L = bGrid0.get(a1 + "," + b1); if(L) for(const q of L) if(inRing(q[0], q[1], R2.map(p => [p[1], p[0]]))){ hit = true; break; } } if(hit) return; }
        let cla = 0, clo = 0; b.pts.forEach(p => { cla += p[0]; clo += p[1]; }); cla /= b.pts.length; clo /= b.pts.length; const tb = tileOf(cla, clo); if(!tb) return;
        const wallH = Math.max(6.6, Math.min(25, tb.rh || 6.6)); if(wallH > 7.6) return;
        const base = wallH + .33, hgt = Math.min(2.6, Math.min(R.x1 - R.x0, R.y1 - R.y0) * .38);
        const W2 = (x, y) => [x * R.cs - y * R.sn, y * R.cs + x * R.sn];   /* do retângulo rodado para x/z */
        const lx = R.x1 - R.x0, ly = R.y1 - R.y0, long = lx >= ly, k = Math.min(lx, ly) / 2, cxr = (R.x0 + R.x1) / 2, cyr = (R.y0 + R.y1) / 2;
        const c4 = [[R.x0, R.y0], [R.x1, R.y0], [R.x1, R.y1], [R.x0, R.y1]].map(([u, v]) => W2(u, v));
        const r1 = long ? W2(R.x0 + k, cyr) : W2(cxr, R.y0 + k), r2 = long ? W2(R.x1 - k, cyr) : W2(cxr, R.y1 - k);
        const V3 = (p, y) => [p[0], y, p[1]], tri = (a, b, c) => pos.push(...a, ...b, ...c), lo = base, hi = base + hgt;
        const C = c4.map(p => V3(p, lo)), Q1 = V3(r1, hi), Q2 = V3(r2, hi);
        if(long){ tri(C[0], C[1], Q2); tri(C[0], Q2, Q1); tri(C[2], C[3], Q1); tri(C[2], Q1, Q2); tri(C[1], C[2], Q2); tri(C[3], C[0], Q1); }
        else { tri(C[1], C[2], Q2); tri(C[1], Q2, Q1); tri(C[3], C[0], Q1); tri(C[3], Q1, Q2); tri(C[0], C[1], Q1); tri(C[2], C[3], Q2); }
        nRoof++; });
      if(pos.length){ const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
        G.add(new T.Mesh(g, new T.MeshStandardMaterial({color:night ? 0x4a2219 : 0x8f3f2a, roughness:.9, side:T.DoubleSide, flatShading:true}))); } }catch(e){}
    let nBoca = 0; try{ nBoca = tunObj(G, near); if(!RLF() && nBoca) buildBridges(G, () => 0, null); }catch(e){ log("vista 3D: túneis falharam", {e:String(e).slice(0, 90)}); }
    if(await pausa(tok)) return; const alt = elevGroup(G, true).catch(() => {});
    await Promise.race([alt, new Promise(r => setTimeout(r, 4000))]); if(tok !== props.tok) return;   /* espera pelas alturas (no máximo 4 s) */
    /* v841: só troca depois de o mapa base ter escondido os edifícios que ficam por baixo dos novos */
    try{ checkBld(); for(let i = 0; i < 15 && !map.isSourceLoaded("omt"); i++) await new Promise(r => setTimeout(r, 100)); }catch(e){} if(tok !== props.tok) return;
    /* v860: a geometria nova (~10 MB) vai para a placa gráfica aos bocados, uma ou duas peças por imagem e sem se ver, e só depois se troca. Antes ia toda na mesma imagem */
    try{ const OB = []; G.traverse(o => { if((o.isMesh || o.isPoints) && !o.isInstancedMesh && o.geometry && o.geometry.attributes.position) OB.push(o); }); const W3 = new T.Group(); W3.matrixAutoUpdate = false; props.root.add(W3); let b = 0;
      for(const o of OB){ if(o.parent !== G) continue; const g = o.geometry, d = {s:g.drawRange.start, c:g.drawRange.count}, q = new T.Mesh(g, o.material); let kb = 0; Object.values(g.attributes).forEach(a => { kb += a.array.byteLength / 1024; }); if(kb < 40) continue; g.setDrawRange(0, 0); q.frustumCulled = false; W3.add(q); (W3.userData.d = W3.userData.d || []).push([g, d]); b += kb; if(b > 700){ b = 0; map.triggerRepaint(); await new Promise(r => setTimeout(r, 40)); } if(tok !== props.tok) break; }
      map.triggerRepaint(); await new Promise(r => setTimeout(r, 40)); props.root.remove(W3); (W3.userData.d || []).forEach(([g, d]) => g.setDrawRange(d.s, d.c)); }catch(e){ log("vista 3D: envio aos bocados falhou", {e:String(e).slice(0, 80)}); } if(tok !== props.tok) return;
    tira(); props.g = G; props.root.add(G); SUN.upd = 1; try{ map.triggerRepaint(); }catch(e){}
    props.busy = 0; props.fimB = performance.now(); props.nB = (props.nB || 0) + 1; if(props.nB <= 2){ ligT = Math.max(ligT, performance.now() + 4000); Q2.lowT = 0; ema = Math.min(ema, 33); }   /* v852: a fluidez só conta 10 s depois de o bairro estar montado (antes media durante o carregamento e baixava a resolução sem razão) */
    try{ log("vista 3D: objetos", {telhados:nRoof, candeeiros:nLamp, arvores:TR.length, arvoresPostas:nFake, semaforos:SG.length, stop:ST.length, passadeiras:zDone.length, passeios:nSwk, edificios3d:H3.n, doMapaBase:H3.extra || 0, marcas:nMk, bocasTunel:nBoca, cruzamentos:CZ ? CZ.n : 0, ...(H3.jard || {}), ...RX}); }catch(e){} };
  /* v780: setas brancas pintadas no chão 25 m e 60 m antes de cada manobra, na faixa do percurso */
  let arrKey = ""; window.__fsdProps = props; window.__fsdCar = car;
  const buildArrows = () => { try{ if(props.arr) props.arr.children.forEach(m => { m.visible = m.userData.s > (nv.s || 0) - 3; }); }catch(e){}   /* v786: as setas já passadas desaparecem */
    if(!props.scene || !PO || !nv.r || !nv.r.steps) return; const key = nv.r.total + ":" + PO.lat + ":" + th + ":" + drV; if(key === arrKey) return; arrKey = key;
    if(props.arr){ props.root.remove(props.arr); props.arr.traverse(o => { if(o.geometry) o.geometry.dispose(); }); } const G = props.arr = new T.Group(); props.root.add(G);
    const turnOf = st => { const a = st.arrow || "", m = st.maneuver && st.maneuver.modifier || ""; if(/↰|←|left/.test(a + m) && !/slight/.test(m)) return -2; if(/↱|→|right/.test(a + m) && !/slight/.test(m)) return 2; if(/↖|slight left/.test(a + m)) return -1; if(/↗|slight right/.test(a + m)) return 1; if(/↶|uturn/.test(a + m)) return 9; if(st.maneuver && /roundabout|rotary/.test(st.maneuver.type || "")) return 1; return 0; };   /* v783: rotunda: entrar pela direita */
    /* v804: setas como as pintadas na estrada — haste fina e comprida, curva suave e ponta larga (medidas em metros; a frente é −y, a esquerda −x) */
    const ribbon = (C, w, hw, hl) => { const L = [], R = [], n = C.length; for(let i = 0; i < n; i++){ const a = C[Math.max(0, i - 1)], b = C[Math.min(n - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l;
        L.push([C[i][0] + nx * w / 2, C[i][1] + ny * w / 2]); R.push([C[i][0] - nx * w / 2, C[i][1] - ny * w / 2]); }
      const e = C[n - 1], f = C[n - 2], dx = e[0] - f[0], dy = e[1] - f[1], l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l, nx = -uy, ny = ux, s = new T.Shape();
      const pts = [...L, [e[0] + nx * hw, e[1] + ny * hw], [e[0] + ux * hl, e[1] + uy * hl], [e[0] - nx * hw, e[1] - ny * hw], ...R.reverse()];
      s.moveTo(pts[0][0], pts[0][1]); pts.slice(1).forEach(p => s.lineTo(p[0], p[1])); s.closePath(); return s; };
    const shape = k => { const s = new T.Shape();
      if(k === 9){ /* v783: inversão de marcha — U com a ponta a voltar para trás */ s.moveTo(.55, 1.6); s.lineTo(.9, 1.6); s.lineTo(.9, -.3); s.absarc(0, -.3, .9, 0, Math.PI, true); s.lineTo(-.9, .4); s.lineTo(-1.3, .4); s.lineTo(-.72, 1.3); s.lineTo(-.14, .4); s.lineTo(-.55, .4); s.lineTo(-.55, -.3); s.absarc(0, -.3, .55, Math.PI, 0, false); s.closePath(); return s; }
      const W = .34, HW = .66, HL = 1.5;
      if(!k) return ribbon([[0, 2.6], [0, -1.1]], W, HW, HL);
      const g = Math.sign(k), C = [[0, 2.6], [0, .2]], centra = (S, d) => { S.userData = d; return S; };   /* v853: mais compactas, para caberem inteiras na faixa (com as ruas à largura real, a ponta ficava por baixo do passeio) */
      if(Math.abs(k) === 1){ const a = 38 * Math.PI / 180; for(let i = 1; i <= 6; i++){ const t = i / 6 * a; C.push([g * (1.2 - 1.2 * Math.cos(t)), .2 - 1.2 * Math.sin(t)]); } C.push([C[C.length - 1][0] + g * Math.sin(a) * .5, C[C.length - 1][1] - Math.cos(a) * .5]); return centra(ribbon(C, W, HW, HL), -g * .5); }
      const Rr = .62; for(let i = 1; i <= 10; i++){ const t = i / 10 * Math.PI / 2; C.push([g * (Rr - Rr * Math.cos(t)), .2 - Rr * Math.sin(t)]); } C.push([g * (Rr + .12), .2 - Rr]); return centra(ribbon(C, W, HW, 1.1), -g * .72); };
    /* v843: na própria manobra, uma seta larga que segue a curva do percurso (nas rotundas, todo o anel até à saída), com luz a correr no sentido da viagem */
    if(!props.flow){ const c = document.createElement("canvas"); c.width = 64; c.height = 128; const g = c.getContext("2d"); g.fillStyle = "#ffffff"; g.fillRect(0, 0, 64, 128); g.strokeStyle = "#2f86ff"; g.lineWidth = 15; g.lineJoin = "round"; g.lineCap = "round"; [0, 128].forEach(o => { g.beginPath(); g.moveTo(12, 84 - 0 + o - 64); g.lineTo(32, 60 + o - 64); g.lineTo(52, 84 + o - 64); g.stroke(); }); const t = props.flow = new T.CanvasTexture(c); t.wrapT = T.RepeatWrapping; t.encoding = T.sRGBEncoding; t.anisotropy = 4;
      const o = {transparent:true, depthWrite:false, side:T.DoubleSide, vertexColors:true, toneMapped:false, polygonOffset:true}; props.fm = [new T.MeshBasicMaterial({...o, color:0x0a48c4, polygonOffsetFactor:-4}), new T.MeshBasicMaterial({...o, map:t, polygonOffsetFactor:-6}), new T.MeshBasicMaterial({...o, polygonOffsetFactor:-6})]; }
    const fita = (st, k, G) => { let se = st.at; if(!k) return; const rot = /roundabout|rotary/.test(st.maneuver.type || ""); if(rot){ if(/exit/.test(st.maneuver.type)) return; const q = window.__nvRot && window.__nvRot(st); if(!q || !q.se) return; se = q.se; }
      const a = st.at - 13, b = se + (rot ? 13 : 11), C = []; for(let s = a; s <= b + .01; s += 1){ const p = drAt(s); if(!p) return; const q = mx(p.la, p.lo); C.push([q.x, q.z]); } if(C.length < 8) return;
      for(let n = 0; n < 12; n++) for(let i = 1; i < C.length - 1; i++) C[i] = [(C[i - 1][0] + C[i][0] * 2 + C[i + 1][0]) / 4, (C[i - 1][1] + C[i][1] * 2 + C[i + 1][1]) / 4];
      const U = C.map((_, i) => { const p = C[Math.max(0, i - 1)], q = C[Math.min(C.length - 1, i + 1)], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(q[0] - p[0]) / l, (q[1] - p[1]) / l]; }), n = C.length, e = C[n - 1], u = U[n - 1];
      const faz = (w, hw, hl, tr, y, ms) => { const mk = (P, UV, A, I, D, m) => { const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(P, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(UV, 2)); g.setAttribute("color", new T.Float32BufferAttribute(A, 4)); g.setIndex(I); g.userData.dir = D; const o = new T.Mesh(g, m); o.userData.s = b - 2; o.renderOrder = y > .2 ? 3 : 2; o.frustumCulled = false; G.add(o); };
        const P = [], UV = [], A = [], I = [], D = []; C.forEach((c, i) => { const [ux, uz] = U[i], f = Math.min(1, i / 7); [-1, 1].forEach(sd => { P.push(c[0] - uz * sd * w / 2, y, c[1] + ux * sd * w / 2); UV.push(sd < 0 ? 0 : 1, i / 2.6); A.push(1, 1, 1, f); D.push(ux, uz); }); if(i){ const q = i * 2; I.push(q - 2, q - 1, q, q - 1, q + 1, q); } }); mk(P, UV, A, I, D, ms[0]);
        const px = -u[1], pz = u[0], bx = e[0] - u[0] * tr, bz = e[1] - u[1] * tr; mk([bx + px * hw, y, bz + pz * hw, bx + u[0] * hl, y, bz + u[1] * hl, bx - px * hw, y, bz - pz * hw], [0, 0, .5, 1, 1, 0], new Array(12).fill(1), [0, 1, 2], [...u, ...u, ...u], ms[1]); };
      faz(2.15, 2.55, 4.3, .45, .17, [props.fm[0], props.fm[0]]); faz(1.45, 1.75, 3.05, 0, .21, [props.fm[1], props.fm[2]]); };
    const mat = new T.MeshBasicMaterial({color:th === "night" ? 0xd8e0ea : 0xffffff, transparent:true, opacity:.88, depthWrite:false, side:T.DoubleSide, polygonOffset:true, polygonOffsetFactor:-2});
    const c = nv.r.cum, P = nv.r.pts;
    nv.r.steps.forEach(st => { if(!st.maneuver || /depart|arrive/.test(st.maneuver.type)) return; const k = turnOf(st);
      [25, 60].forEach(back => { const sAt = st.at - back; if(sAt < 5) return; let i = 0; while(i < c.length - 2 && c[i + 1] < sAt) i++; const t = c[i + 1] > c[i] ? (sAt - c[i]) / (c[i + 1] - c[i]) : 0;
        const la = P[i][0] + (P[i + 1][0] - P[i][0]) * t, lo = P[i][1] + (P[i + 1][1] - P[i][1]) * t; if(Math.abs(la - PO.lat) * 110540 > 1500 || Math.abs(lo - PO.lon) * 87000 > 1500) return;
        const a0 = mx(P[i][0], P[i][1]), b0 = mx(P[i + 1][0], P[i + 1][1]), q = mx(la, lo), dx = b0.x - a0.x, dz = b0.z - a0.z, n = Math.hypot(dx, dz) || 1; let ux = dx / n, uz = dz / n, OX = -uz * LANE, OZ = ux * LANE;
        const dp = drAt(sAt); if(dp){ const q2 = mx(dp.la, dp.lo); OX = q2.x - q.x; OZ = q2.z - q.z; ux = dp.e; uz = -dp.n; }   /* v793: na linha colada à rua */
        const sh = shape(k), g = new T.ShapeGeometry(sh); if(sh.userData) g.translate(sh.userData, 0, 0); g.rotateX(-Math.PI / 2); g.scale(1, 1, k === 9 ? -1 : -1.65);   /* v853: alongadas no sentido da marcha, como as verdadeiras (vistas de dentro do carro ficam bem proporcionadas) */   /* v804: já em metros (≈ 5 m de comprimento); ponta para a frente */
        const m = new T.Mesh(g, mat); m.position.set(q.x + OX, .07, q.z + OZ); m.rotation.y = Math.atan2(-ux, -uz); m.userData.s = sAt; G.add(m);
        if(back === 25) fita(st, k, G);
        /* v787: nas rotundas, o número da saída pintado ao lado da seta */
        const ex = st.maneuver && /roundabout|rotary/.test(st.maneuver.type || "") && st.maneuver.exit; if(ex && back === 25){
          const cv = document.createElement("canvas"); cv.width = cv.height = 128; const cg = cv.getContext("2d"); cg.fillStyle = th === "night" ? "#d8e0ea" : "#ffffff"; cg.font = "bold 92px system-ui, sans-serif"; cg.textAlign = "center"; cg.textBaseline = "middle"; cg.fillText(String(ex), 64, 70);
          const tx = new T.CanvasTexture(cv), nm = new T.Mesh(new T.PlaneGeometry(1.6, 1.6).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({map:tx, transparent:true, depthWrite:false}));
          nm.position.set(q.x + OX + ux * 4.2, .08, q.z + OZ + uz * 4.2); nm.rotation.y = Math.atan2(-ux, -uz); nm.userData.s = sAt + 4; G.add(nm); } }); }); try{ elevGroup(G, false); }catch(e){} };
  /* v792: rodas a girar com a velocidade, luzes de travagem a acender ao abrandar, pisca antes das viragens */
  const anim = {t:0, ang:0, v:0, gt:0, gv:0, dec:0, rp:0};
  const animCar = () => { const now = performance.now(); if(props.flow) props.flow.offset.y = -(now / 1100) % 1; if(props.wind) props.wind.value = (now / 1000) % 6283; const dt = Math.min(.12, anim.t ? (now - anim.t) / 1000 : 0); anim.t = now;
    const G = typeof RD !== "undefined" && RD.gps || null, kmh = G && isFinite(G.kmh) ? +G.kmh : 0;
    if(G && G.t !== anim.gt){ const d = anim.gt ? (G.t - anim.gt) / 1000 : 0; if(d > .2 && d < 5){ const a = (anim.gv - kmh) / d; anim.dec = anim.dec * .4 + a * .6; } anim.gt = G.t; anim.gv = kmh; }
    anim.v += (kmh - anim.v) * Math.min(1, dt * 3);
    /* v802: rodas da frente viram com a curva (ângulo pela variação do rumo e da velocidade) */
    { const hd = carHd, dh = anim.hd == null ? 0 : ((hd - anim.hd + 540) % 360) - 180; anim.hd = hd; const yr = dt > 0 ? dh / dt : 0, vms = Math.max(1.5, anim.v / 3.6);
      const st = Math.max(-.5, Math.min(.5, Math.atan(2.9 * (yr * Math.PI / 180) / vms))); anim.st = (anim.st || 0) + (st - (anim.st || 0)) * Math.min(1, dt * 4); }
    if(car.wh && car.wh.length){ if(anim.v > .5) anim.ang -= anim.v / 3.6 / .37 * dt; car.wh.forEach(w => { w.rotation.order = "YXZ"; w.rotation.x = anim.ang; w.rotation.y = w.position.z < 0 ? -(anim.st || 0) : 0; }); }
    const brake = anim.dec > 2.5 || (kmh < 1.5 && typeof nv !== "undefined" && nv.active), n = th === "night";
    (car.tl || []).forEach(x => { x.emissiveIntensity = brake ? (n ? 7 : 5) : (x.userData.e0 || 1); });
    let side = 0; try{ if(nv.r && nv.r.steps){ const s0 = nv.s || 0, st = nv.r.steps.find(q => q.at > s0 - 8); if(st && st.at - s0 < 55){ const m = (st.maneuver && st.maneuver.modifier || "") + " " + (st.arrow || ""), ty = st.maneuver && st.maneuver.type || "";
        if(!/roundabout|rotary|arrive|depart/.test(ty) && !/straight/.test(m)){ if(/left|↰|←|↖/.test(m)) side = -1; else if(/right|↱|→|↗/.test(m)) side = 1; } } } }catch(e){}
    const on = false;   /* v800: piscas desligados (o Rui não os quer) */ side = 0;
    if(car.sig){ car.sig.L.forEach(sp => { sp.visible = on && side < 0; }); car.sig.R.forEach(sp => { sp.visible = on && side > 0; }); }
    if((side || anim.v > .5) && !anim.rp && !window.__fsdPhoto){ anim.rp = setTimeout(() => { anim.rp = 0; try{ map.triggerRepaint(); }catch(e){} }, side ? 90 : 60); } };
  const addCar = () => { if(!T || map.getLayer("car")) return;
    map.addLayer({id:"car", type:"custom", renderingMode:"3d",
      onAdd(m, gl){ car.cam = new T.Camera(); car.scene = new T.Scene();
        /* v791: o espelho do eixo (Mercator tem o y para sul) passa da projeção para o objeto — assim o three.js sabe que está espelhado e
           as faces/normais ficam do lado certo. Antes a luz batia "por dentro" do carro: pintura cinzenta e baça, a cor escolhida quase não se via */
        car.root = new T.Group(); car.root.scale.z = -1; car.scene.add(car.root);
        car.hemi = new T.HemisphereLight(0xffffff, 0x3a3f46, 1.1); car.scene.add(car.hemi); const d1 = car.key = new T.DirectionalLight(0xfff6ea, 2.6); d1.position.set(30, 60, 40); car.scene.add(d1); const d2 = car.rim = new T.DirectionalLight(0xbfd4ff, 1.1); d2.position.set(-40, 25, -30); car.scene.add(d2);
        try{ car.rend = new T.WebGLRenderer({canvas:m.getCanvas(), context:gl, antialias:true}); car.rend.autoClear = false; car.rend.outputEncoding = T.sRGBEncoding; }catch(e){ car.rend = null; }
        /* luz ambiente para os materiais do carro (sem isto a pintura e os vidros ficavam quase pretos) */
        try{ if(car.rend){ const es = new T.Scene(), sg = new T.SphereGeometry(50, 32, 16), col = [];
            for(let i = 0; i < sg.attributes.position.count; i++){ const y = sg.attributes.position.getY(i) / 50, c = new T.Color().lerpColors(new T.Color(0x1c1f23), new T.Color(0x9aa4b0), Math.max(0, Math.min(1, (y + .15) / 1.15))); col.push(c.r, c.g, c.b); }
            sg.setAttribute("color", new T.Float32BufferAttribute(col, 3)); es.add(new T.Mesh(sg, new T.MeshBasicMaterial({vertexColors:true, side:T.BackSide})));
            /* v791: "estúdio" — painéis de luz por cima e dos lados, para a pintura ter reflexos longos como nas fotos de carros */
            [[0, 40, 0, 60, 2, 18, 3.2], [-38, 14, 0, 2, 10, 60, 1.6], [38, 14, 0, 2, 10, 60, 1.6], [0, 16, 40, 50, 8, 2, 1.2]].forEach(([x, y, z, w, h, d, k]) => { const b = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshBasicMaterial({color:new T.Color(k, k, k)})); b.position.set(x, y, z); es.add(b); });
            const pm = new T.PMREMGenerator(car.rend); car.env = pm.fromScene(es, .04).texture;
            /* v844: os vidros refletem um céu a sério (azul em cima, claro no horizonte, com nuvens; de noite, escuro) */
            try{ car.env2 = [0, 1].map(nt => { const c = document.createElement("canvas"); c.width = 512; c.height = 256; const g = c.getContext("2d"), gr = g.createLinearGradient(0, 0, 0, 256); (nt ? [[0, "#05080f"], [.47, "#1c2740"], [.65, "#0a0c10"], [1, "#050607"]] : [[0, "#2f6fb5"], [.35, "#7fb2de"], [.47, "#d5e4ee"], [.6, "#7d8a94"], [.8, "#4a4f54"], [1, "#2c2f32"]]).forEach(([p, k]) => gr.addColorStop(p, k)); g.fillStyle = gr; g.fillRect(0, 0, 512, 256);
                if(!nt){ g.filter = "blur(5px)"; g.fillStyle = "rgba(255,255,255,.75)"; [[60, 50, 46, 9], [150, 82, 60, 8], [260, 36, 50, 10], [350, 74, 64, 9], [455, 54, 44, 8]].forEach(([x, y, a, b]) => { g.beginPath(); g.ellipse(x, y, a, b, 0, 0, 7); g.fill(); }); } const t = new T.CanvasTexture(c); t.mapping = T.EquirectangularReflectionMapping; t.encoding = T.sRGBEncoding; return pm.fromEquirectangular(t).texture; }); }catch(e){} pm.dispose(); car.rend.resetState(); } }catch(e){}
        props.scene = new T.Scene(); props.root = new T.Group(); props.root.scale.z = -1; props.scene.add(props.root); props.hl = new T.HemisphereLight(0xffffff, 0x50565f, .75); props.scene.add(props.hl); const pd = props.dl = new T.DirectionalLight(0xffffff, .9); pd.position.set(30, 60, 40); props.scene.add(pd);
        try{ shadowSetup(); }catch(e){} setInterval(() => { if(active()) waterTick(); }, 300);
        loadGLB(); buildCar(); },
      render(gl, args){ if(!car.rend || !carLL) return; buildCar(); try{ animCar(); }catch(e){}
        const mc = ML.MercatorCoordinate.fromLngLat([carLL.lng, carLL.lat], TUN.in && TUN.g ? tunBase() : carAlt()), s = mc.meterInMercatorCoordinateUnits(), hr = carHd * Math.PI / 180;
        if(!mov.on){ mc.x += s * LANE * Math.cos(hr); mc.y += s * LANE * Math.sin(hr); }   /* na faixa da direita, como o percurso (v793: na linha colada já vem na faixa) */
        const M = new T.Matrix4().fromArray(args.defaultProjectionData ? args.defaultProjectionData.mainMatrix : args);
        /* v846: com relevo, o carro inclina com a estrada (altura à frente, atrás e dos lados) — antes ficava sempre de nível e a roda do lado de cima enterrava-se */
        let pA = 0, rA = 0, up = 0; if(RLF() && !TUN.in){ const kx = 111195 * Math.cos(carLL.lat * Math.PI / 180), p0 = mc.toLngLat ? mc.toLngLat() : carLL, h = (f, d) => elevRaw(p0.lat + (Math.cos(hr) * f - Math.sin(hr) * d) / 111195, p0.lng + (Math.sin(hr) * f + Math.cos(hr) * d) / kx), c = h(0, 0), a = h(2.1, 0), b = h(-2.1, 0), e = h(0, -1.2), d = h(0, 1.2);
          if(c != null && a != null && b != null && e != null && d != null && !carAlt.d){ pA = Math.atan2(a - b, 4.2); rA = Math.atan2(e - d, 2.4); up = Math.max((a + b) / 2, (e + d) / 2, c) - carAlt() + .06; } }
        if(carAlt.d && !TUN.in){ const sn = Math.sin(hr), cs = Math.cos(hr), k = 111195 * Math.cos(carLL.lat * Math.PI / 180), A = deckLL(carLL.lat + cs * 2.4 / 111195, carLL.lng + sn * 2.4 / k, carHd), Z = deckLL(carLL.lat - cs * 2.4 / 111195, carLL.lng - sn * 2.4 / k, carHd); if(A != null && Z != null) pA = Math.atan2(A - Z, 4.8); up = .07; }
        if(PO){ const q = mx(carLL.lat, carLL.lng), ox = props.g ? props.g.position.x : 0, oz = props.g ? props.g.position.z : 0; furaU.a.value.set(q.x - ox + Math.sin(hr) * 2, q.z - oz - Math.cos(hr) * 2); furaU.b.value.set(q.x - ox - Math.sin(hr) * 34, q.z - oz + Math.cos(hr) * 34); furaU.y.value = carAlt() + ((cfg.fsdView | 0) === 4 ? 60 : 0); }
        const kI = carInc.t && performance.now() - carInc.t < 1000 ? .12 : 1; carInc.t = performance.now(); carInc.p += (Math.max(-.3, Math.min(.3, pA)) - carInc.p) * kI; carInc.r += (Math.max(-.2, Math.min(.2, rA)) - carInc.r) * kI; carInc.u += (Math.max(-1, Math.min(1.5, up)) - carInc.u) * kI; mc.z += carInc.u * s;
        const K = 1.45, L = new T.Matrix4().makeTranslation(mc.x, mc.y, mc.z).multiply(new T.Matrix4().makeScale(s * K, s * K, s * K))
          .multiply(new T.Matrix4().makeRotationZ(carHd * Math.PI / 180)).multiply(new T.Matrix4().makeRotationX(Math.PI / 2)).multiply(new T.Matrix4().makeRotationX(SGP * carInc.p)).multiply(new T.Matrix4().makeRotationZ(SGR * carInc.r));
        car.rend.resetState();
        if(TUN.in && TUN.g && PO) tunDesenha(gl, M);
        else if(props.g && PO){ const po = ML.MercatorCoordinate.fromLngLat([PO.lon, PO.lat], 0), ps = po.meterInMercatorCoordinateUnits();
          const LP = new T.Matrix4().makeTranslation(po.x, po.y, po.z).multiply(new T.Matrix4().makeScale(ps, ps, ps)).multiply(new T.Matrix4().makeRotationX(Math.PI / 2));
          car.cam.projectionMatrix = M.clone().multiply(LP); let sf = false; try{ sf = shadowFrame(gl); }catch(e){}
          try{ soAFrente(); }catch(e){} try{ nevoa(); }catch(e){}
          props.scene.matrixWorldAutoUpdate = false; if(sf || props.mg !== props.g || !(props.mn = ((props.mn || 0) + 1) % 10)){ props.mg = props.g; props.scene.updateMatrixWorld(); }   /* v834: casas, árvores e sinais estão parados */
          car.rend.render(props.scene, car.cam); }
        /* v844: posição verdadeira da câmara (tirada da matriz do mapa), para os reflexos da pintura e dos vidros — antes eram calculados como se se olhasse de debaixo do carro */
        const PM = M.multiply(L), hv = new T.Vector4(0, 0, 1, 0).applyMatrix4(PM.clone().invert()); if(Math.abs(hv.w) > 1e-12) car.cam.position.set(hv.x / hv.w, hv.y / hv.w, hv.z / hv.w); car.cam.updateMatrixWorld(true);
        car.cam.projectionMatrix = PM.multiply(new T.Matrix4().makeTranslation(car.cam.position.x, car.cam.position.y, car.cam.position.z)); car.rend.toneMapping = T.ACESFilmicToneMapping; car.rend.toneMappingExposure = th === "night" ? 1 : 1.15; car.rend.render(car.scene, car.cam); car.cam.position.set(0, 0, 0); car.cam.updateMatrixWorld(true); car.rend.toneMapping = T.NoToneMapping; }});
  };

  /* ---------- v775: nenhum edifício em cima de uma estrada — se a linha do meio de uma rua (OpenStreetMap) passa por dentro dele, não é desenhado ---------- */
  let bKey = "", bGrid = null, bDone = new Set(), bHid = 0, bTm = 0, bTall = 0, bH3v = -1; const bIds = new Set(), tIds = new Set(), bCov = new Set(); let bSemId = 0;   /* v798: tIds = prédios (camada bldT) */
  let bGm = {k:""}; const bGridOf = D => { const k = D.t + ":" + (D.roads || []).length; if(bGm.k === k) return bGm.G; const G = bGridDe(D); bGm = {k, G}; return G; };   /* v835: era feita duas vezes por reconstrução */
  const bGridDe = D => { const G = new Map(), CS = .0006; (D.roads || []).filter(r => (r.w || 6) > 4.6 && !tnl(r)).forEach(r => {   /* v783: sem ruas de serviço (entradas de garagens, pátios) */ for(let i = 1; i < r.pts.length; i++){ const a = r.pts[i - 1], c = r.pts[i], n = Math.max(1, Math.ceil(Math.hypot((c[0] - a[0]) * 110540, (c[1] - a[1]) * 87000) / 3));
      for(let k = 0; k <= n; k++){ const la = a[0] + (c[0] - a[0]) * k / n, lo = a[1] + (c[1] - a[1]) * k / n, key = Math.floor(la / CS) + "," + Math.floor(lo / CS); if(!G.has(key)) G.set(key, []); G.get(key).push([lo, la]); } } }); G.CS = CS; return G; };
  const inRing = (x, y, R) => { let c = false; for(let i = 0, j = R.length - 1; i < R.length; j = i++){ const a = R[i], b = R[j]; if(((a[1] > y) !== (b[1] > y)) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
  const bRo = new Set();   /* v844: os que estão em cima de uma estrada ficam sempre escondidos (voltavam a aparecer se os mosaicos ainda não estivessem prontos na troca das casas) */
  /* v846: prédios do mapa simples à vista a menos de 220 m = os mosaicos chegaram depois de as casas estarem feitas. Refaz a zona (no máximo 3 vezes por sítio) */
  const bVis = new Map(); let bT = {n:0, t:0, la:0, lo:0};
  const semNum = f => { const g = f.geometry; (g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : []).forEach(P => { const R = P[0]; if(!R || R.length < 4) return; const k = "s" + R[0][0].toFixed(5) + R[0][1].toFixed(5) + R.length; if(bDone.has(k)) return; bDone.add(k); let cx = 0, cy = 0; const m = R.length - 1; for(let i = 0; i < m; i++){ cx += R[i][0]; cy += R[i][1]; } cx /= m; cy /= m;
    if(inH3(cx, cy)) return; for(let i = 0; i < m; i++) if(inH3(R[i][0] + (cx - R[i][0]) * .15, R[i][1] + (cy - R[i][1]) * .15)) return; const kx = KX(R[0][1]); let A = 0; for(let i = 0; i < m; i++) A += (R[i][0] - cx) * kx * (R[i + 1][1] - cy) * KY - (R[i + 1][0] - cx) * kx * (R[i][1] - cy) * KY; if(Math.abs(A / 2) > 30) bVis.set(k, {id:0, p:R[0], n:m}); }); };
  const faltam = () => { if(cfg.fsdSimples || !carLL || !H3.v || !bVis.size) return; const kx = KX(carLL.lat), dm = p => Math.hypot((p[1] - carLL.lat) * KY, (p[0] - carLL.lng) * kx), now = Date.now(); if(Math.hypot((bT.la - carLL.lat) * KY, (bT.lo - carLL.lng) * kx) > 120) bT = {n:0, t:0, la:carLL.lat, lo:carLL.lng};
    const L = [...bVis.values()].map(v => ({...v, d:Math.round(dm(v.p))})).filter(v => v.d < 220).sort((a, b) => a.d - b.d); if(!L.length || now - bT.t < 3000) return; if(bT.n >= 3){ if(bT.n === 3){ bT.n = 4; log("vista 3D: prédios simples ao pé do carro", {n:L.length, perto_m:L[0].d, exemplo:L[0].id, cantos:L[0].n, casas3d:H3.n}); } return; } bT.n++; bT.t = now; propKey = ""; };
  /* v847: o corte por zona aplica-se logo que as casas trocam, sem esperar por mais nada (antes dependia dos dados das ruas); depois a própria app confirma no ecrã se ainda há edifícios simples dentro da zona e, se houver, desliga essa camada */
  const aplicaB = () => { const ID = ["to-number", ["id"], 0], hid = ["literal", [...bIds, -1]], tl = ["literal", [...tIds, -1]], flt = H3.rz ? ["all", ["!", ["in", ID, hid]], [">", ["distance", {type:"Point", coordinates:H3.rc}], H3.rz]] : ["!", ["in", ID, hid]];
    try{ map.setFilter("bld", ["all", flt, ["!", ["in", ID, tl]]]); map.setFilter("bldT", ["all", flt, ["in", ID, tl]]); map.setFilter("roof", flt); }catch(e){ log("vista 3D: filtro dos edifícios falhou", {e:String(e).slice(0, 90)}); } };
  let bZ = -1, bZt = 0, bZoff = 0;
  const confere = k => { clearTimeout(bZt); bZt = setTimeout(() => { try{ if(!H3.rz || bZoff || !map.getLayer("bld")) return; const kx = KX(H3.rc[1]), lim = H3.rz - 40; let n = 0; map.queryRenderedFeatures({layers:["bld", "bldT", "roof"]}).forEach(f => { const g = f.geometry, R = g.type === "Polygon" ? g.coordinates[0] : g.type === "MultiPolygon" ? g.coordinates[0][0] : null; if(R && R.length > 3 && R.every(p => Math.hypot((p[0] - H3.rc[0]) * kx, (p[1] - H3.rc[1]) * KY) < lim)) n++; });
    if(!n) return; if(k){ confere(k - 1); return; } bZoff = 1; ["bld", "bldT", "roof"].forEach(l => { try{ map.setLayoutProperty(l, "visibility", "none"); }catch(e){} }); log("vista 3D: edifícios simples por cima das casas — camada desligada", {n, casas3d:H3.n, raio:Math.round(H3.rz)}); }catch(e){} }, 2500); };
  const checkBld = () => { if(ready && bZ !== H3.v && H3.v){ bZ = H3.v; aplicaB(); confere(2); } const D = window.__fsdData; if(!ready || !D || !D.roads || !D.roads.length) return;
    if(bKey !== D.t){ bKey = D.t; bGrid = bGridOf(D); bDone = new Set(); bVis.clear(); }
    let ch = 0; if(bH3v !== H3.v){ bH3v = H3.v; bDone = new Set(); bVis.clear(); const an = cfg.fsdSimples ? [] : [...bCov]; bIds.clear(); bCov.clear(); an.forEach(i => bIds.add(i)); bRo.forEach(i => bIds.add(i)); ch = 1; }   /* v841: os que as casas ainda à vista tapam continuam escondidos até à troca seguinte — destapá-los antes punha dois edifícios no mesmo sítio, a piscar */   /* v801: novos edifícios 3D — volta a ver quais esconder */
    let F = []; try{ F = map.querySourceFeatures("omt", {sourceLayer:"building"}); }catch(e){ return; }
    const CS = bGrid.CS;
    for(const f of F){ if(f.id == null){ if(!bSemId) ch = 1; if(!bSemId++) log("vista 3D: edifícios do mapa sem número", {}); try{ semNum(f); }catch(e){} continue; } const g = f.geometry; const polys = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : []; const q0 = polys[0] && polys[0][0] && polys[0][0][0], kD = f.id + (q0 ? ":" + q0[0].toFixed(5) + q0[1].toFixed(5) + polys[0][0].length : ""); if(bDone.has(kD)) continue; bDone.add(kD);   /* v846: um edifício na junta de dois mosaicos vem em dois bocados — vê os dois */
      /* v793: prédios mais altos que as moradias — sem nº de pisos no OSM, a altura vem da área (moradia ≤ 320 m² fica com 2 pisos) */
      try{ const rh = +(f.properties || {}).render_height || 0, R0 = polys[0] && polys[0][0]; if(rh <= 7.5 && R0 && R0.length > 3){ const kx = KX(R0[0][1]); let A = 0; for(let i = 0; i < R0.length - 1; i++) A += (R0[i][0] * kx) * (R0[i + 1][1] * KY) - (R0[i + 1][0] * kx) * (R0[i][1] * KY); A = Math.abs(A / 2);
          if(A > 320){ const h = A > 1400 ? 19 : A > 800 ? 16 : A > 500 ? 13 : 10.5; map.setFeatureState({source:"omt", sourceLayer:"building", id:f.id}, {h}); bTall++; if(!tIds.has(f.id)){ tIds.add(f.id); ch = 1; } } } }catch(e){}
      /* v801: por baixo de um edifício 3D desenhado — esconde o do mapa vetorial */
      try{ const R0 = polys[0] && polys[0][0]; if(R0 && R0.length > 3){ let cx = 0, cy = 0; const m = R0.length - 1; for(let i = 0; i < m; i++){ cx += R0[i][0]; cy += R0[i][1]; } cx /= m; cy /= m; let cover = inH3(cx, cy);
          if(!cover && H3.cgrid){ const GC = .0004; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; R0.forEach(p => { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); });
            for(let a = Math.floor(y0 / GC); a <= Math.floor(y1 / GC) && !cover; a++) for(let b = Math.floor(x0 / GC); b <= Math.floor(x1 / GC) && !cover; b++){ const L = H3.cgrid.get(a + "," + b); if(L) for(const q of L) if(inRing(q[0], q[1], R0)){ cover = true; break; } } }
          if(!cover){ let k = 0; for(let i = 0; i < m && k < 1; i++){ const q = R0[i], z = R0[(i + 1) % m]; if(inH3(q[0] + (cx - q[0]) * .12, q[1] + (cy - q[1]) * .12) || inH3((q[0] + z[0]) / 2 + (cx - (q[0] + z[0]) / 2) * .12, (q[1] + z[1]) / 2 + (cy - (q[1] + z[1]) / 2) * .12)) k++; } cover = k >= 1; }   /* cantos dentro de casas desenhadas */
          if(cover){ bCov.add(f.id); if(!bIds.has(f.id)){ bIds.add(f.id); ch = 1; } continue; } } }catch(e){}
      let hit = false, nin = 0; for(const P of polys){ const R = P[0]; if(!R || R.length < 4) continue; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; R.forEach(p => { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); });
        for(let a = Math.floor(y0 / CS); a <= Math.floor(y1 / CS) && !hit; a++) for(let b = Math.floor(x0 / CS); b <= Math.floor(x1 / CS) && !hit; b++){ const L = bGrid.get(a + "," + b); if(L) for(const q of L) if(q[0] > x0 && q[0] < x1 && q[1] > y0 && q[1] < y1 && inRing(q[0], q[1], R) && ++nin >= 3){ hit = true; break; } } if(hit) break; }   /* v783: só se a rua passa mesmo por dentro (≥ 6 m), não arcadas nem esquinas */
      if(!hit && !bIds.has(f.id) && q0) bVis.set(kD, {id:f.id, p:q0, n:polys[0][0].length}); if(hit) bRo.add(f.id); if(hit && !bIds.has(f.id)){ bIds.add(f.id); bHid++; ch = 1; } }
    if(ch) aplicaB();
    try{ faltam(); }catch(e){} if(bHid && !checkBld.logged){ checkBld.logged = 1; log("vista 3D: edifícios em cima da estrada escondidos", {n:bHid}); } };
  const checkSoon = () => { clearTimeout(bTm); bTm = setTimeout(() => { try{ checkBld(); }catch(e){} if(props.roofWait){ props.roofWait = false; refaz("telhados"); } }, 700); };

  /* ---------- alertas e radares (v803: marcadores modernos — cartão de vidro escuro com ícone vetorial, sinal de limite, distância,
     haste e ponto no chão com pulso; ficam mais pequenos e esbatidos com a distância) ---------- */
  const SVG = {
    radar:'<path d="M4 8.5A2.5 2.5 0 0 1 6.5 6h1.7l1.2-1.8c.3-.4.7-.7 1.2-.7h2.8c.5 0 .9.3 1.2.7L15.8 6h1.7A2.5 2.5 0 0 1 20 8.5v8a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 16.5z" fill="currentColor"/><circle cx="12" cy="12.4" r="3.6" style="fill:var(--c)"/><circle cx="12" cy="12.4" r="2" fill="currentColor"/><circle cx="17.3" cy="8.8" r=".9" style="fill:var(--c)"/>',
    police:'<path d="M12 2.8 19 5.5v5.6c0 4.6-3 8.2-7 10.1-4-1.9-7-5.5-7-10.1V5.5z" fill="currentColor"/><path d="m12 7.6 1.3 2.7 2.9.4-2.1 2 .5 2.9-2.6-1.4-2.6 1.4.5-2.9-2.1-2 2.9-.4z" style="fill:var(--c)"/>',
    crash:'<path d="M5 14.5 6.6 10a2 2 0 0 1 1.9-1.3h7a2 2 0 0 1 1.9 1.3l1.6 4.5v3.3a1 1 0 0 1-1 1h-1.2a1 1 0 0 1-1-1V17H8.2v.8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z" fill="currentColor"/><path d="M12 2.5l.9 2.6 2.4-1.3-.6 2.4" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linecap="round"/><circle cx="8" cy="14.3" r="1.1" style="fill:var(--c)"/><circle cx="16" cy="14.3" r="1.1" style="fill:var(--c)"/>',
    hazard:'<path d="M10.3 3.9a2 2 0 0 1 3.4 0l7.6 13.2a2 2 0 0 1-1.7 3H4.4a2 2 0 0 1-1.7-3z" fill="currentColor"/><rect x="11" y="8.4" width="2" height="6" rx="1" style="fill:var(--c)"/><circle cx="12" cy="17" r="1.2" style="fill:var(--c)"/>',
    closed:'<circle cx="12" cy="12" r="9" fill="currentColor"/><rect x="6.5" y="10.6" width="11" height="2.8" rx="1.4" style="fill:var(--c)"/>',
    works:'<path d="M10.6 3.5h2.8l5 15h-12.8z" fill="currentColor"/><path d="M8.8 9h6.4l.8 2.6H8z M7.4 13.6h9.2l.8 2.6H6.6z" style="fill:var(--c)"/><rect x="4" y="18.5" width="16" height="2.4" rx="1.2" fill="currentColor"/>',
    jam:'<path d="M4.5 15 6.3 9.6A2.2 2.2 0 0 1 8.4 8h7.2a2.2 2.2 0 0 1 2.1 1.6L19.5 15v3.4a1 1 0 0 1-1 1h-1.3a1 1 0 0 1-1-1v-.9H7.8v.9a1 1 0 0 1-1 1H5.5a1 1 0 0 1-1-1z" fill="currentColor"/><circle cx="7.9" cy="14.6" r="1.2" style="fill:var(--c)"/><circle cx="16.1" cy="14.6" r="1.2" style="fill:var(--c)"/>'};
  Object.assign(SVG, {lomba:'<path d="M3 17h4.500c2.500 0 2.500-6 4.500-6s2 6 4.500 6H21" fill="none" stroke="currentColor" stroke-width="2.600" stroke-linecap="round" stroke-linejoin="round"/>', pn:'<path d="M8 20V6h8v14M8 11h8M6 21l2-3M18 21l-2-3" fill="none" stroke="currentColor" stroke-width="2.300" stroke-linecap="round" stroke-linejoin="round"/>', escola:'<path d="M12 4 2.500 9 12 14l9.500-5z" fill="currentColor"/><path d="M6.500 12v4c3 2.700 8 2.700 11 0v-4" fill="none" stroke="currentColor" stroke-width="2.200" stroke-linejoin="round"/>'});
  SVG.carga = '<path d="M13.2 2.5 5.5 13.4h5.2l-1 8.1 8-11.3h-5.3z" fill="currentColor"/>';
  const KIND = {carga:"carga", lomba:"lomba", pn:"pn", escola:"escola", "👮":"police", "💥":"crash", "⚠️":"hazard", "⚠":"hazard", "⛔":"closed", "🚫":"closed", "🚧":"works", "🚗":"jam", "📷":"radar"};
  const marks = new Map(); let alertSig = "";
  const setAlerts = () => { if(!ready) return; const L = [];
    (window.__TR && window.__TR.alerts || []).forEach(a => { if(!a.jam) L.push({k:"a" + a.id, lat:a.lat, lon:a.lon, ico:a.ico || "⚠️", bad:a.bad, t:a.txt || ""}); }); try{ window.__ckPts && window.__ckPts().forEach(q => L.push({k:"p" + q.id, lat:q.la, lon:q.lo, ico:q.k, t:q.nm || ""})); }catch(e){}
    if(cfg.radarOn !== false && typeof RD !== "undefined") (RD.cams || []).forEach(c => L.push({k:"r" + c.lat.toFixed(5) + c.lon.toFixed(5), lat:c.lat, lon:c.lon, ico:"📷", lim:c.max || 0, radar:1}));
    try{ window.__CG && window.__CG.perto(carLL, 2400, 8).forEach(c => L.push({k:"c" + c.id, lat:c.lat, lon:c.lon, ico:"carga", t:c.name, kw:c.kw, cg:c})); }catch(e){}
    const sg = L.map(x => x.k).join("|"); if(sg === alertSig) return; alertSig = sg; const keep = new Set(L.map(x => x.k));
    for(const [k, mk] of marks) if(!keep.has(k)){ mk.remove(); marks.delete(k); }
    L.forEach(x => { if(marks.has(x.k)) return; const kind = KIND[x.ico] || "", d = document.createElement("div");
      d.className = "fsdMk2 " + (x.radar ? "radar" : kind || "other") + (x.bad ? " bad" : "");
      d.innerHTML = '<div class="sc"><div class="card"><span class="ic">' + (SVG[kind] ? '<svg viewBox="0 0 24 24" aria-hidden="true">' + SVG[kind] + "</svg>" : "<em>" + x.ico + "</em>") + "</span>" +
        (x.cg ? '<span class="kw">' + (isFinite(x.kw) && x.kw ? Math.round(x.kw) + " kW" : "carga") + "</span>" : "") + (x.lim ? '<span class="lim"><b>' + x.lim + "</b></span>" : "") + '<span class="dst"></span></div><div class="stem"></div><div class="dot"></div></div>';
      if(x.t) d.title = x.t; if(x.cg){ if(x.kw >= 50) d.classList.add("rap"); ["pointerdown", "pointerup"].forEach(k => d.addEventListener(k, e => e.stopPropagation())); d.addEventListener("click", e => { e.stopPropagation(); window.__CG.abre(x.cg); }); }
      const mk = new ML.Marker({element:d, anchor:"bottom", pitchAlignment:"viewport", rotationAlignment:"viewport"}); mk._updateOpacity = () => {}; mk._up0 = mk._update; mk._update = e => { if(d.style.display !== "none" && !mk._tap) mk._up0(e); };   /* v835: os que estão escondidos (longe) não são recolocados */    /* v831: sem ler a placa gráfica por marcador */ mk.setLngLat([x.lon, x.lat]).addTo(map); mk._x = x; marks.set(x.k, mk); });
    mkTick(true); };
  /* distância, tamanho e opacidade (a cada 0,4 s) */
  let mkT = 0;
  const mkTick = force => { const now = Date.now(); if(!force && now - mkT < 400) return; mkT = now; if(!carLL) return; const kx = 111320 * Math.cos(carLL.lat * Math.PI / 180);
    /* v840: com 88 alertas à volta, recolocar todos custava 8 a 11 ms por imagem. Ficam os 24 mais perto que não estejam já para trás */
    const hr = carHd * Math.PI / 180, ds = []; for(const [, mk] of marks){ const dx = (mk._x.lon - carLL.lng) * kx, dy = (mk._x.lat - carLL.lat) * 110540; mk._d = Math.hypot(dx, dy); if(dx * Math.sin(hr) + dy * Math.cos(hr) < -200) mk._d += 1e5; if(mk._d < 2500) ds.push(mk._d); }
    ds.sort((a, b) => a - b); const lim = Math.min(2500, ds.length > 24 ? ds[23] : 2500);
    for(const [, mk] of marks){ const x = mk._x, el2 = mk.getElement(), dm = mk._d;
      if(dm > lim){ if(el2.style.display !== "none") el2.style.display = "none"; continue; } if(el2.style.display === "none"){ el2.style.display = ""; try{ mk._up0(); }catch(e){} }
      const sc = Math.max(.62, Math.min(1.08, 1.12 - dm / 1800)), op = Math.max(.55, Math.min(1, 1.15 - dm / 2200)); el2.style.setProperty("--s", sc.toFixed(2)); el2.style.setProperty("--o", op.toFixed(2));
      el2.classList.toggle("near", dm < 300); const t = dm < 1000 ? Math.round(dm / 10) * 10 + " m" : (dm / 1000).toFixed(1).replace(".", ",") + " km", sp = el2.querySelector(".dst"); if(sp && sp.textContent !== t) sp.textContent = t; }
    /* v810: sem sobreposições — o mais perto fica; os que tocam num já posto, no cartão da rua ou nos alertas ficam escondidos */
    try{ const vis = []; for(const [, mk] of marks){ const e2 = mk.getElement(); if(e2.style.display !== "none"){ if(mk._tap){ mk._tap = false; try{ mk._up0(); }catch(e){} } vis.push({mk, e:e2, d:Math.hypot((mk._x.lat - carLL.lat) * 110540, (mk._x.lon - carLL.lng) * kx)}); } }
      vis.sort((a, b) => a.d - b.d); const pad = 6, hit = (a, b) => a.left < b.right + pad && a.right > b.left - pad && a.top < b.bottom + pad && a.bottom > b.top - pad;
      const obs = [...document.querySelectorAll("#nvBanner:not([hidden]), #nfAlerts .al, #nfAlerts .more, #trBanner:not([hidden]), #rdBanner:not([hidden]), #fsdZoomUi")].map(o => o.getBoundingClientRect()).filter(r => r.width > 0);
      const kept = []; vis.forEach(v => { v.e.classList.remove("mkHid"); const r = v.e.getBoundingClientRect(); const bad = r.width > 0 && (kept.some(k => hit(r, k)) || obs.some(o => hit(r, o)));
        v.e.classList.toggle("mkHid", bad); v.mk._tap = bad;   /* tapado: só volta a ser colocado na próxima verificação */ if(!bad && r.width > 0) kept.push(r); }); }catch(e){} };

  /* ---------- botões ---------- */
  /* v793: ângulos de câmara — atrás (normal), perto, alto, por cima */
  const VIEWS = [{n:"atrás do carro", p:0, z:0, top:.42}, {n:"perto", p:9, z:.7, top:.5}, {n:"alto", p:-20, z:-1, top:.34}, {n:"por cima", p:-50, z:-1.5, top:.1}, {n:"traseira do Tesla", p:19, z:1.55, top:.46, max:75}], VORD = [0, 4, 1, 2, 3];   /* v865: atrás e perto do chão, a ver a traseira do carro */
  const ui = document.createElement("div"); ui.id = "fsdZoomUi";
  { const ic = k => window.__ico ? window.__ico(k) : "";
    ui.innerHTML = [['data-pi="1"', "Ver o percurso inteiro", "percurso"], ['data-rl="1"', "Relevo do terreno", "relevo"], ['data-ph="1"', "Vista foto-realista (Cesium ion)", "globo"], ['data-z="1"', "Aproximar", "mais"], ['data-z="-1"', "Afastar", "menos"], ['data-z="0"', "Distância normal", "repor"], ['data-th="1"', "Dia ou noite", "dianoite"], ['data-v="1"', "Ângulo da câmara", "camara"]].map(([d, t, k]) => `<button type="button" ${d} aria-label="${t}" title="${t}">${ic(k)}</button>`).join(""); }
  box.appendChild(ui); reliefBt();
  ui.addEventListener("click", e => { const b = e.target.closest("button"); if(!b || !map) return;
    if(b.dataset.pi){ try{ window.__ckInteiro && window.__ckInteiro(); }catch(x){} return; }
    if(b.dataset.rl){ cfg.fsdRelief = !RLF(); saveCfg(); reliefApply(); log("vista 3D: relevo", {ligado:RLF(), por:"botão"}); try{ toast("Vista 3D: relevo " + (RLF() ? "ligado" : "desligado")); }catch(x){} return; }
    if(b.dataset.ph){ try{ window.__photo3d && window.__photo3d.toggle(); }catch(x){} return; }
    if(b.dataset.v){ cfg.fsdView = VORD[(VORD.indexOf(cfg.fsdView | 0) + 1) % VORD.length]; saveCfg(); orb.yaw = 0; orb.pitch = 0; frame.k = ""; try{ toast("Vista 3D: " + VIEWS[cfg.fsdView].n); }catch(x){} return; }
    if(b.dataset.th){ const o = ["auto", "day", "night"], i = o.indexOf(cfg.fsdTheme || "auto"); cfg.fsdTheme = o[(i + 1) % 3]; saveCfg(); setTheme(); try{ toast("Vista 3D: " + ({auto:"dia/noite automático", day:"dia", night:"noite"})[cfg.fsdTheme]); }catch(x){} return; }
    const z = +b.dataset.z; cfg.fsdGlZoom = z ? Math.max(15, Math.min(21.5, (cfg.fsdGlZoom || 20.7) + z * .6)) : 20.7; saveCfg(); });

  /* ---------- visão 360°: um dedo roda a câmara, dois dedos fazem zoom; toque duplo volta ao normal ---------- */
  const orb = {yaw:0, pitch:0, down:false, x:0, y:0, t:0, id:null, n:0, tap:0};
  try{ map.dragPan.disable(); map.touchZoomRotate.disableRotation(); }catch(e){}
  el.addEventListener("pointerdown", e => { orb.n++; if(orb.n > 1){ orb.down = false; return; } orb.down = true; orb.id = e.pointerId; orb.x = e.clientX; orb.y = e.clientY; orb.t = performance.now();
    if(performance.now() - orb.tap < 320){ orb.yaw = 0; orb.pitch = 0; } orb.tap = performance.now(); });
  el.addEventListener("pointermove", e => { if(!orb.down || e.pointerId !== orb.id) return; const dx = e.clientX - orb.x, dy = e.clientY - orb.y; orb.x = e.clientX; orb.y = e.clientY;
    orb.yaw = ((orb.yaw - dx * .35 + 540) % 360) - 180; orb.pitch = Math.max(-40, Math.min(17, orb.pitch + dy * .25)); orb.t = performance.now(); frame.k = ""; });
  const up = e => { orb.n = Math.max(0, orb.n - 1); if(e.pointerId === orb.id){ orb.down = false; orb.t = performance.now(); } };
  el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up); el.addEventListener("pointerleave", up);

  /* ---------- ciclo: segue o carro ---------- */
  let last = 0, ema = 33, lastLog = 0, wasOn = false;
  document.addEventListener("visibilitychange", () => { last = 0; });   /* v853: o tempo com a página escondida não é lentidão */
  const frame = t => { if(window.__fsdGLFail){ try{ map && map.remove(); }catch(e){} map = null; return; } requestAnimationFrame(frame);
    /* v845: antes de iniciar a navegação vê-se o percurso todo no mapa normal; a vista 3D fica preparada por trás e aparece ao iniciar */
    const on = active(), pre = on && (!(nv.active || window.__ckPas) || !!window.__ckPerc); if(pre !== frame.pre){ frame.pre = pre; el.style.visibility = pre ? "hidden" : ""; if(!pre && on){ last = 0; frame.k = ""; ligT = Math.max(ligT, t); } }
    if(on !== wasOn){ wasOn = on; el.style.display = on ? "block" : "none"; if(on && map) map.resize(); if(!on) setTimeout(() => { try{ if(nvMap && nv.follow && nv.pos) nvMap.setView([nv.pos.lat, nv.pos.lon], nvMap.getZoom(), {animate:false}); }catch(e){} }, 60); }
    document.body.classList.toggle("fsd3d", on && !pre); window.__fsd3dOK = on; window.__fsd3dPre = pre; if(!on || !map || pre) return;
    /* v840: com o mapa fora do ecrã (velocímetros, música, definições…) não se desenha nada. Antes continuava a trabalhar às escondidas, num quadro de 400×300 */
    if(t - frame.vt > 250 || !frame.vt){ frame.vt = t; const v = el.offsetWidth > 0 && el.offsetHeight > 0; if(v !== !frame.oc){ frame.oc = !v; if(v){ map.resize(); ligT = Math.max(ligT, t - 9000); Q2.lowT = Q2.upT = 0; frame.k = ""; log("vista 3D: mapa à vista outra vez", {parado_s:Math.round((t - (frame.ot || t)) / 1000)}); } else frame.ot = t; } }
    if(frame.oc){ last = 0; return; }
    if(t - last < (ema > 45 ? 30 : 15)) return; const dt0 = last ? t - last : 33, dt = Math.min(200, dt0); if(dt0 < 60000 && document.visibilityState === "visible"){ if(frame.mv){ if(dt0 > BL.max) BL.max = dt0; if(dt0 > 1500 && ready){ const u = (window.__lzInfo || []).slice(-1)[0] || {}; const pa = last, pb = t, pi = {s:+(dt0 / 1000).toFixed(1), depoisDe:u.e, as:u.quando, aMontar:!!props.busy}; setTimeout(() => log("vista 3D: paragem", Object.assign(pi, window.__laf ? window.__laf(pa, pb) : {})), 700); } if(dt0 > 250) BL.n++; BL.q++; BL.s += dt; } } last = t; if(frame.mv && !aMontar()) ema = ema * .95 + dt * .05;   /* v831: só conta quando o mapa está mesmo a desenhar — parado dava 19 ms e escondia a lentidão */
    /* v831: se ficar lento em andamento (mais de 38 ms por imagem durante 4 s), baixa um degrau de cada vez: resolução, sombras, relevo, carros estacionados, resolução */
    if(ema > (window.__T3 ? Q2.res > 1 ? 28 : Q2.res === 1 ? 33 : 38 : 38) && !aMontar() && frame.mv && props.nB && t - ligT > 6000 && document.visibilityState === "visible" && !cfg.fsdQualFix && !window.__fsdPhoto){ if(!Q2.lowT) Q2.lowT = t; else if(t - Q2.lowT > 4000){ Q2.lowT = t; const m0 = Math.round(ema);
      const ql = o => log("vista 3D: qualidade reduzida", Object.assign(o, {ms:m0})), res = r => { Q2.res = r; map.setPixelRatio(r); ql({sem:"resolução", para:r}); };
      if(m0 <= 38 && Q2.res > 1){ res(1); Q2.teto = 1.01; Q2.tetoT = t; }
      else if(RLF() && Q2.sr && shOK()){ Q2.sr = false; Q2.srNo = 1; srG(0); ql({sem:"sombras (relevo)"}); }
      else if(Q2.res > 1) res(Q2.res > 1.3 ? 1.25 : 1);
      else if(!NMoff && !cfg.fsdLite){ relevoFora(); ql({sem:"relevo das paredes e telhas"}); }
      else if(Q2.res === 1) res(.85);
      else if(Q2.shadows && !RLF()){ Q2.shadows = false; ql({sem:"sombras"}); }
      else if(Q2.parked){ Q2.parked = false; propKey = ""; ql({sem:"carros estacionados"}); }
      else if(Q2.res > .7) res(.7);
      else if(RLF() && ema > 60 && (Q2.rlN = (Q2.rlN || 0) + 1) > 4){ cfg.fsdRelief = false; reliefApply(); ql({sem:"relevo"}); try{ toast("Vista 3D: relevo desligado para ficar mais fluido (⛰ volta a ligar)"); }catch(e){} } } } else if(ema <= (window.__T3 ? Q2.res > 1 ? 28 : Q2.res === 1 ? 33 : 38 : 38)){ Q2.lowT = 0; Q2.rlN = 0; }
    /* v836: e volta a subir quando há folga (menos de 20 ms durante 25 s): 0,7 → 0,85 → 1 → resolução nativa do ecrã. Se não aguentar o degrau (mais de 24 ms), desce e não insiste nesta viagem */
    if(frame.mv && !cfg.fsdQualFix && !window.__fsdPhoto && t - ligT > 10000 && document.visibilityState === "visible" && !aMontar()){ if(Q2.teto && t - (Q2.tetoT || 0) > 180000) Q2.teto = 0;   /* passados 3 min volta a tentar */ const nat = Math.max(1, Math.min(1.25, Math.round((window.devicePixelRatio || 1) * 100) / 100)), ST = [.7, .85, 1].concat(nat > 1.05 ? [nat] : [], PB > nat ? [PB] : []), i = ST.indexOf(Q2.res);
      const muda = (r, e) => { Q2.res = r; Q2.upT = 0; map.setPixelRatio(r); log(e, {para:r, ms:Math.round(ema)}); };
      /* v838: sombras com relevo — entram com folga (menos de 20 ms durante 25 s); se passar de 24 ms na experiência, ou de 26 ms durante 10 s depois, saem e não voltam nesta viagem */
      const sR = RLF() && Q2.sr && shOK(), tira = () => { Q2.sr = false; Q2.srNo = 1; Q2.srT = Q2.srH = 0; srG(0); log("vista 3D: sombras com relevo não aguentam", {ms:Math.round(ema)}); };
      if(sR && Q2.srT && t - Q2.srT > 4000){ if(ema > 24) tira(); else if(t - Q2.srT > 25000){ Q2.srT = 0; srG(1); log("vista 3D: sombras com relevo ficam", {ms:Math.round(ema)}); } }
      else if(sR && !Q2.srT && ema > 26){ if(!Q2.srH) Q2.srH = t; else if(t - Q2.srH > 10000) tira(); } else Q2.srH = 0;
      if(Q2.srT){} else if(Q2.subiu && t - Q2.subiu > 4000){ if(ema > (window.__T3 ? 28 : 24)){ Q2.teto = Q2.res; Q2.tetoT = t; Q2.subiu = 0; if(i > 0) muda(ST[i - 1], "vista 3D: resolução volta a baixar"); } else if(t - Q2.subiu > 25000) Q2.subiu = 0; }
      else if(!Q2.subiu && ema < 23 && i >= 0 && i < ST.length - 1 && ST[i + 1] < (Q2.teto || 9)){ if(!Q2.upR) Q2.upR = t; else if(t - Q2.upR > 7000){ Q2.upR = 0; Q2.subiu = t; muda(ST[i + 1], "vista 3D: resolução sobe"); } }   /* v855: a resolução é a primeira coisa a voltar, ao fim de 7 s com folga (antes ficava a 70 % a viagem toda) */
      else if(!Q2.subiu && ema < 20){ if(!Q2.upT) Q2.upT = t; else if(t - Q2.upT > 25000){ if(!Q2.parked){ Q2.parked = true; refaz("carros estacionados"); Q2.upT = 0; } else if(RLF() && !Q2.sr && !Q2.srNo && shOK()){ Q2.sr = true; Q2.srT = t; Q2.upT = 0; log("vista 3D: sombras com relevo ligadas", {ms:Math.round(ema)}); } else if(i >= 0 && i < ST.length - 1 && ST[i + 1] < (Q2.teto || 9)){ Q2.subiu = t; muda(ST[i + 1], "vista 3D: resolução sobe"); } } }
      else if(ema >= 20) Q2.upT = 0; if(ema >= 23) Q2.upR = 0; }
   /* v832: o relevo é escolha tua — só sai no fim, se continuar mesmo lento */
    if(t - lastLog > (BL.first ? 60000 : 25000) && BL.q > 60 && !window.__fsdPhoto){ BL.first = 1; lastLog = t; if(!frame.gpu){ try{ frame.gpu = String(window.__carTier().gpu || "?").slice(0, 90); }catch(e){ frame.gpu = "?"; } } const cv = map.getCanvas(); if(ready) aaMede(Math.round(ema)); log("vista 3D: fluidez", {ms:Math.round(BL.s / BL.q), arestas:AA, resolucao:Q2.res, relevoTexturas:!NMoff, js_ms:+(BL.js / Math.max(1, BL.jn)).toFixed(1), mover_ms:+((BL.mv || 0) / BL.q).toFixed(1), imagens:BL.q, tela:cv.width + "x" + cv.height, sombras:RLF() ? Q2.sr : Q2.shadows, placa:frame.gpu, marcadores:marks.size, pior_ms:Math.round(BL.max), bloqueios:BL.n, relevo:RLF(), mosaicos:RLF() ? BL.mt || 0 : 0, vista:cfg.fsdView | 0, filas:(window.__TR && window.__TR.jams || []).length, motor:"maplibre"}); BL.mv = BL.mt = BL.max = BL.n = BL.q = BL.s = BL.js = BL.jn = 0; }
    const H = document.body.classList.contains("nvFull") ? box.clientHeight : box.clientHeight - 66;
    if(Math.abs(el.clientHeight - H) > 2){ el.style.height = H + "px"; map.resize(); }
    if(t - (frame.tu || 0) > 300){ frame.tu = t; try{ tunVe(); }catch(e){} }
    if(t - (frame.rt || 0) > 900){ frame.rt = t; setRoute(); try{ if(props.arr) props.arr.children.forEach(m => { m.visible = m.userData.s > (nv.s || 0) - 3; }); }catch(e){} }
    const ll0 = nvCarMk.getLatLng(); if(!ll0) return; let pz = null; try{ pz = carPose(t, ll0); }catch(e){ pz = null; } const llT = pz ? {lat:pz.lat, lng:pz.lng} : ll0;
    /* v798: sem saltos — quando o alvo muda de repente (novo percurso, mudança de rua/faixa, correção do GPS), o carro não se teletransporta:
       a diferença é absorvida e desaparece suavemente em ~0,6 s */
    const ll = (() => { const kx = KX(llT.lat), dS = dt / 1000; let G = null; try{ G = RD.gps; }catch(e){} const vms = G && Date.now() - (G.t || 0) < 4000 && isFinite(G.kmh) ? G.kmh / 3.6 : 0;
      const dec = Math.exp(-dS / .6); frame.cx = (frame.cx || 0) * dec; frame.cy = (frame.cy || 0) * dec;
      if(frame.dl){ const jx = (llT.lng - frame.dl.lng) * kx + frame.cx, jy = (llT.lat - frame.dl.lat) * KY + frame.cy, J = Math.hypot(jx, jy), ok = vms * dS * 1.6 + .35;
        if(J > 150){ frame.cx = 0; frame.cy = 0; } else if(J > ok){ const k = (J - ok) / J; frame.cx -= jx * k; frame.cy -= jy * k; } }
      const o = {lat:llT.lat + frame.cy / KY, lng:llT.lng + frame.cx / kx}; frame.dl = o; return o; })();
    carLL = ll;
    /* v778: rumo suavizado (sem tremer nas curvas e quando o GPS oscila) e sem redesenhar quando nada mudou (parado no semáforo) */
    const hd = pz ? pz.hd : window.__nvHead ? window.__nvHead() : 0; let dh = ((hd - carHd + 540) % 360) - 180; carHd = !frame.hd0 ? hd : (carHd + dh * Math.min(1, dt / (Math.abs(dh) > 45 ? 110 : 170)) + 360) % 360; frame.hd0 = 1; window.__fsdCar = {lat:ll.lat, lon:ll.lng, hdg:carHd, t};   /* v823: para a vista foto-realista */
    if(window.__fsdPhoto){ frame.mv = 0; return; }   /* v823: com a vista foto-realista por cima, o MapLibre fica parado (não gasta processador) */   /* v793: o rumo vem da própria estrada à frente; viragens grandes rodam depressa mas sem salto */   /* v785: viragens grandes vão direto (a câmara não varre por dentro dos prédios) */
    /* v789: visão 360° — o deslize com um dedo roda a câmara à volta do carro (e para cima/baixo); volta sozinha 6 s depois */
    if(!orb.down && performance.now() - orb.t > 6000 && (Math.abs(orb.yaw) > .3 || Math.abs(orb.pitch) > .3)){ orb.yaw *= .9; orb.pitch *= .9; if(Math.abs(orb.yaw) < .3) orb.yaw = 0; if(Math.abs(orb.pitch) < .3) orb.pitch = 0; }
    /* v859: zoom automático — afasta até um nível a 110 km/h e volta a aproximar antes da manobra */
    if(t - (frame.azT || 0) > 400){ frame.azT = t; let a = 0; try{ const G = RD.gps, v = G && Date.now() - (G.t || 0) < 5000 ? +G.kmh || 0 : 0; if(cfg.fsdAutoZoom !== false && (nv.active || window.__ckPas)){ a = -Math.max(0, Math.min(1, (v - 45) / 65)); if(a && nv.r){ const st = nv.r.steps.find(q => q.at > (nv.s || 0) + 8), d = st ? st.at - (nv.s || 0) : 1e9, p = Math.max(200, v * 3.2); if(d < p) a *= .35; } } }catch(e){} frame.azA = a; }
    if(Math.abs((frame.azA || 0) - (frame.az || 0)) > .004) frame.az = (frame.az || 0) + (frame.azA - (frame.az || 0)) * Math.min(1, dt / 2600);
    const VW = VIEWS[cfg.fsdView | 0] || VIEWS[0], z = (cfg.fsdGlZoom || 20.7) + VW.z + Math.round((frame.az || 0) * 200) / 200, key = ll.lat.toFixed(7) + ll.lng.toFixed(7) + carHd.toFixed(1) + z + H + orb.yaw.toFixed(1) + orb.pitch.toFixed(1) + (cfg.fsdView | 0) + camY(dt);
    if(key === frame.k){ frame.mv = 0; return; } frame.k = key; frame.mv = 1;
    const jA = performance.now(); map.jumpTo({center:[ll.lng, ll.lat], bearing:(carHd + orb.yaw + 360) % 360, zoom:z, pitch:Math.max(0, Math.min(VW.max || 72, 55 + VW.p + orb.pitch)), padding:{top:Math.round(H * VW.top), bottom:0, left:0, right:0}}); if(t - (frame.sk || 0) > 250){ frame.sk = t; skyTick(); } try{ mkTick(); }catch(e){} BL.mv = (BL.mv || 0) + Math.min(500, performance.now() - jA);
  };
  setInterval(() => { try{ if(map && active() && !frame.oc){ setTheme(); setRoute(); setAlerts(); buildProps().catch(e => log("vista 3D: objetos falharam", {e:String(e).slice(0, 90)})); buildArrows(); wxPoll(); skyTick(); sunTick(); wetTick(); if(window.__fsdData && window.__fsdData.t !== bKey) checkSoon(); } }catch(e){} }, 2000);
  requestAnimationFrame(frame);
  log("vista 3D: motor MapLibre ativo", {v:ML.getVersion ? ML.getVersion() : "5"});
})();
