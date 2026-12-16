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
  const active = () => (cfg.nvMapSrc || "osm") === "fsd" && typeof nv !== "undefined" && !!nv.r && typeof nvCarMk !== "undefined" && nvCarMk && nvCarMk.getLatLng && !window.__fsdGLFail;

  /* ---------- tema ---------- */
  const sunIsUp = () => { const n = new Date(), h = n.getHours() + n.getMinutes() / 60, doy = (Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()) - Date.UTC(n.getFullYear(), 0, 0)) / 864e5;
    const a = Math.cos((doy + 10) / 365 * 2 * Math.PI); return h >= 7.0 + .9 * a && h < 18.6 - 2.4 * a; };
  const themeName = () => { const t = cfg.fsdTheme || "auto"; return t === "auto" ? (sunIsUp() ? "day" : "night") : t; };
  const C = {
    bg:["#eceeec", "#0b1017"], land:["#e6e8e4", "#121820"], green:["#c9ddbb", "#13221a"], water:["#a7c8de", "#0b1d2b"],
    road:["#bfc5cc", "#5d6573"], kerb:["#f7f8f9", "#2a3039"], walk:["#eeebe4", "#3a404a"], line:["#f6c445", "#c9a23a"], dash:["#ffffff", "#c9d3df"],
    bld:["#f1efea", "#3d4550"], rail:["#9aa1a8", "#3a414b"],
    route:["#2f8cff", "#3ea0ff"], routeGlow:["#2f8cff", "#2f8cff"]
  };
  const pick = (k, th) => C[k][th === "night" ? 1 : 0];
  const W = m => ["interpolate", ["exponential", 2], ["zoom"], 12, m * .53 / 16, 20, m * .53 * 16];   /* largura em metros → píxeis, a esta latitude */
  const RW = {motorway:15, trunk:13, primary:11, secondary:9.5, tertiary:8.5, minor:6.5, service:4.5, track:3, raceway:8, busway:6};
  const roadW = ["match", ["get", "class"], ...Object.entries(RW).flat(), 5];
  const styleFor = th => ({
    version:8, name:"cockpit-fsd",
    sources:{
      omt:{type:"vector", url:"https://tiles.openfreemap.org/planet"},
      route:{type:"geojson", data:{type:"FeatureCollection", features:[]}}
    },
    sky:th === "night" ? {"sky-color":"#05080d", "horizon-color":"#1a2534", "fog-color":"#0b1017", "fog-ground-blend":.6, "horizon-fog-blend":.6, "sky-horizon-blend":.6, "atmosphere-blend":0}
                       : {"sky-color":"#86b3dc", "horizon-color":"#e7eef4", "fog-color":"#dfe4e8", "fog-ground-blend":.6, "horizon-fog-blend":.5, "sky-horizon-blend":.7, "atmosphere-blend":0},
    light:{anchor:"map", position:[1.4, 210, 40], intensity:th === "night" ? .35 : .5, color:th === "night" ? "#bcd2ff" : "#ffffff"},
    layers:[
      {id:"bg", type:"background", paint:{"background-color":pick("bg", th)}},
      {id:"landuse", type:"fill", source:"omt", "source-layer":"landuse", paint:{"fill-color":pick("land", th)}},
      {id:"green", type:"fill", source:"omt", "source-layer":"landcover", filter:["in", ["get", "class"], ["literal", ["grass", "wood", "farmland", "scrub"]]], paint:{"fill-color":pick("green", th)}},
      {id:"park", type:"fill", source:"omt", "source-layer":"park", paint:{"fill-color":pick("green", th)}},
      {id:"water", type:"fill", source:"omt", "source-layer":"water", paint:{"fill-color":pick("water", th)}},
      {id:"walk", type:"line", source:"omt", "source-layer":"transportation", filter:["==", ["get", "class"], "path"], layout:{"line-cap":"round", "line-join":"round"}, paint:{"line-color":pick("walk", th), "line-width":W(2.2)}},
      {id:"rail", type:"line", source:"omt", "source-layer":"transportation", filter:["in", ["get", "class"], ["literal", ["rail", "transit"]]], paint:{"line-color":pick("rail", th), "line-width":W(1.6)}},
      {id:"kerb", type:"line", source:"omt", "source-layer":"transportation", filter:["in", ["get", "class"], ["literal", Object.keys(RW)]], layout:{"line-cap":"round", "line-join":"round"},
        paint:{"line-color":pick("kerb", th), "line-width":["interpolate", ["exponential", 2], ["zoom"], 12, ["*", roadW, .53 / 16 * 1.25], 20, ["*", roadW, .53 * 16 * 1.12]]}},
      {id:"road", type:"line", source:"omt", "source-layer":"transportation", filter:["in", ["get", "class"], ["literal", Object.keys(RW)]], layout:{"line-cap":"round", "line-join":"round"},
        paint:{"line-color":pick("road", th), "line-width":["interpolate", ["exponential", 2], ["zoom"], 12, ["*", roadW, .53 / 16], 20, ["*", roadW, .53 * 16]]}},
      {id:"center", type:"line", source:"omt", "source-layer":"transportation", minzoom:15, filter:["all", ["in", ["get", "class"], ["literal", ["motorway", "trunk", "primary", "secondary", "tertiary"]]], ["!=", ["get", "oneway"], 1]],
        paint:{"line-color":pick("line", th), "line-width":W(.22), "line-dasharray":[1, 0]}},
      {id:"dash", type:"line", source:"omt", "source-layer":"transportation", minzoom:15, filter:["in", ["get", "class"], ["literal", ["minor", "tertiary", "secondary"]]],
        paint:{"line-color":pick("dash", th), "line-width":W(.16), "line-opacity":.8, "line-dasharray":[8, 10]}},
      {id:"routeGlow", type:"line", source:"route", layout:{"line-cap":"round", "line-join":"round"}, paint:{"line-color":pick("routeGlow", th), "line-width":W(4.8), "line-blur":W(2.4), "line-opacity":.45, "line-offset":W(1.75)}},
      {id:"route", type:"line", source:"route", layout:{"line-cap":"round", "line-join":"round"}, paint:{"line-color":pick("route", th), "line-width":W(2.6), "line-opacity":.92, "line-offset":W(1.75)}},
      /* v764: edifícios como moradias modernas de 2 pisos (rés-do-chão + 1.º andar) */
      {id:"bld", type:"fill-extrusion", source:"omt", "source-layer":"building", minzoom:14,
        paint:{"fill-extrusion-color":pick("bld", th), "fill-extrusion-height":6.6, "fill-extrusion-base":0, "fill-extrusion-opacity":.96, "fill-extrusion-vertical-gradient":true}}
    ]
  });

  /* ---------- mapa ---------- */
  let map = null, th = themeName(), ready = false, t0 = performance.now();
  try{
    map = new ML.Map({container:el, style:styleFor(th), center:[-9.14, 38.72], zoom:cfg.fsdGlZoom || 20.3, pitch:64, maxPitch:72, maxZoom:22, bearing:0,
      attributionControl:{compact:true}, fadeDuration:0, pixelRatio:Math.min(window.devicePixelRatio || 1, (navigator.hardwareConcurrency || 4) <= 4 ? 1 : 1.5),
      dragRotate:false, keyboard:false, touchPitch:false, maxTileCacheSize:200, refreshExpiredTiles:false});
  }catch(e){ fail(e && e.message || e); return; }
  let errs = 0;
  map.on("error", e => { errs++; if(errs <= 3) log("vista 3D (mapa vetorial): erro", {erro:String(e && e.error && e.error.message || e).slice(0, 160)}); });
  map.on("load", () => { ready = true; log("vista 3D: mapa vetorial (MapLibre) pronto", {ms:Math.round(performance.now() - t0)}); addCar(); setRoute(true); });
  let tilesOk = false, actT = 0;
  map.on("data", e => { if(e.sourceId === "omt" && e.tile) tilesOk = true; });
  /* se ao fim de 20 s com a vista aberta não chegou nenhum mosaico do mapa, volta à vista 3D antiga (Overpass / box) */
  const chk = setInterval(() => { if(tilesOk){ clearInterval(chk); return; } if(!active()){ actT = 0; return; } if(!actT) actT = Date.now();
    if(Date.now() - actT > 20000){ clearInterval(chk); fail((ready ? "sem mosaicos do mapa" : "o mapa vetorial não carregou") + " em 20 s" + (errs ? " (" + errs + " erros)" : "")); } }, 2000);
  map.on("zoomend", e => { if(e.originalEvent){ cfg.fsdGlZoom = +map.getZoom().toFixed(2); try{ saveCfg(); }catch(x){} } });

  const setTheme = () => { const n = themeName(); if(n === th || !ready) return; th = n;
    try{ const s = styleFor(th); s.layers.forEach(L => { Object.entries(L.paint || {}).forEach(([k, v]) => { if(/color/.test(k)) map.setPaintProperty(L.id, k, v); }); });
      map.setSky(s.sky); map.setLight(s.light); carKey = ""; }catch(e){} };

  /* ---------- percurso ---------- */
  let routeR = null;
  const setRoute = force => { if(!ready || (!force && nv.r === routeR)) return; routeR = nv.r;
    const src = map.getSource("route"); if(!src) return;
    src.setData(nv.r && nv.r.pts ? {type:"Feature", geometry:{type:"LineString", coordinates:nv.r.pts.map(p => [p[1], p[0]])}} : {type:"FeatureCollection", features:[]}); };

  /* ---------- carro (three.js numa camada própria do mapa) ---------- */
  const PAINT = {branco:0xf2f2f2, preto:0x15171a, cinzento:0x6c7178, prata:0xb9bec4, azul:0x1f4f9c, vermelho:0xa3121a, verde:0x1f5e3b, amarelo:0xd9b21a, laranja:0xd8661c};
  let carKey = "", carLL = null, carHd = 0;
  const car = {scene:null, cam:null, rend:null, obj:null, st:0};
  const buildCar = () => { if(!car.scene) return; const key = (cfg.carColor || "") + th + car.st; if(key === carKey) return; carKey = key;
    if(car.obj){ car.scene.remove(car.obj); car.obj = null; }
    const color = PAINT[cfg.carColor || "branco"] || PAINT.branco;
    if(car.st === 2 && car.glb){ const o = car.glb.clone(true);
      o.traverse(m => { if(!m.isMesh) return; const ms = Array.isArray(m.material) ? m.material : [m.material];
        m.material = ms.map(x => { const c = x.clone(); if(car.env && "envMap" in c){ c.envMap = car.env; c.envMapIntensity = /glass/.test(x.name) ? 1.5 : 1.1; }
          if(/glass/.test(x.name)){ c.color = new T.Color(0x0a1016); if("transmission" in c) c.transmission = 0; c.opacity = Math.max(c.opacity || 1, .85); c.roughness = .05; c.metalness = .3; }
          if(x.name === "exterior_paint"){ c.color = new T.Color(color); c.metalness = .08; c.roughness = .38; }
          else if(!/glass/.test(x.name) && "metalness" in c) c.metalness = Math.min(c.metalness, .3);
          if(/taillight_led|headlight_led|signature_led/.test(x.name) && "emissiveIntensity" in c) c.emissiveIntensity = th === "night" ? 3 : 1.2;
          return c; }); if(m.material.length === 1) m.material = m.material[0]; });
      car.obj = o; }
    else { const g = new T.Group(), body = new T.Mesh(new T.BoxGeometry(1.92, .9, 4.6), new T.MeshStandardMaterial({color, metalness:.1, roughness:.4, envMap:car.env || null})); body.position.y = .75; g.add(body);
      const top = new T.Mesh(new T.BoxGeometry(1.6, .6, 2.6), new T.MeshStandardMaterial({color:0x0a1016, roughness:.1, metalness:.3})); top.position.set(0, 1.45, .2); g.add(top); car.obj = g; }
    car.scene.add(car.obj); };
  const loadGLB = () => { if(car.st || (cfg.carShape || "tesla") !== "tesla") return; car.st = 1;
    const add = (src, cb) => { if(src === "gltfloader.js" && window.GLTFLoader) return cb(); if(src === "meshopt_decoder.js" && window.MeshoptDecoder) return cb(); const sc = document.createElement("script"); sc.src = src + "?v=r149"; sc.onload = cb; sc.onerror = () => { car.st = 3; carKey = ""; }; document.head.appendChild(sc); };
    add("meshopt_decoder.js", () => add("gltfloader.js", () => { try{ const ld = new window.GLTFLoader(); ld.setMeshoptDecoder(window.MeshoptDecoder);
      ld.load("models/juniper.glb", g => { const sc = g.scene, drop = []; sc.traverse(o => { if(/^(wheel_sport|performance_spoiler|cabin|seat|steering)$/.test(o.name)) drop.push(o); }); drop.forEach(o => o.parent && o.parent.remove(o));
        car.glb = sc; car.st = 2; carKey = ""; log("vista 3D: Model Y 3D carregado"); map && map.triggerRepaint(); }, undefined, () => { car.st = 3; carKey = ""; log("vista 3D: Model Y 3D falhou"); }); }catch(e){ car.st = 3; carKey = ""; } })); };
  const addCar = () => { if(!T || map.getLayer("car")) return;
    map.addLayer({id:"car", type:"custom", renderingMode:"3d",
      onAdd(m, gl){ car.cam = new T.Camera(); car.scene = new T.Scene();
        car.scene.add(new T.HemisphereLight(0xffffff, 0x50565f, 2.2)); car.scene.add(new T.AmbientLight(0xffffff, .6)); const d1 = new T.DirectionalLight(0xffffff, 2.2); d1.position.set(30, 60, 40); car.scene.add(d1); const d2 = new T.DirectionalLight(0xbfd4ff, .6); d2.position.set(-40, 30, -30); car.scene.add(d2);
        try{ car.rend = new T.WebGLRenderer({canvas:m.getCanvas(), context:gl, antialias:true}); car.rend.autoClear = false; car.rend.outputEncoding = T.sRGBEncoding; }catch(e){ car.rend = null; }
        /* luz ambiente para os materiais do carro (sem isto a pintura e os vidros ficavam quase pretos) */
        try{ if(car.rend){ const es = new T.Scene(), sg = new T.SphereGeometry(50, 32, 16), col = [];
            for(let i = 0; i < sg.attributes.position.count; i++){ const y = sg.attributes.position.getY(i) / 50, c = new T.Color().lerpColors(new T.Color(0x3a3f46), new T.Color(0xf4f7fb), (y + 1) / 2); col.push(c.r, c.g, c.b); }
            sg.setAttribute("color", new T.Float32BufferAttribute(col, 3)); es.add(new T.Mesh(sg, new T.MeshBasicMaterial({vertexColors:true, side:T.BackSide})));
            const pm = new T.PMREMGenerator(car.rend); car.env = pm.fromScene(es, .04).texture; pm.dispose(); car.rend.resetState(); } }catch(e){}
        loadGLB(); buildCar(); },
      render(gl, args){ if(!car.rend || !carLL) return; buildCar();
        const mc = ML.MercatorCoordinate.fromLngLat([carLL.lng, carLL.lat], 0), s = mc.meterInMercatorCoordinateUnits(), hr = carHd * Math.PI / 180;
        mc.x += s * 1.75 * Math.cos(hr); mc.y += s * 1.75 * Math.sin(hr);   /* na faixa da direita, como o percurso */
        const M = new T.Matrix4().fromArray(args.defaultProjectionData ? args.defaultProjectionData.mainMatrix : args);
        const L = new T.Matrix4().makeTranslation(mc.x, mc.y, mc.z).multiply(new T.Matrix4().makeScale(s, s, s))
          .multiply(new T.Matrix4().makeRotationZ(carHd * Math.PI / 180)).multiply(new T.Matrix4().makeScale(1, -1, 1)).multiply(new T.Matrix4().makeRotationX(Math.PI / 2));
        car.cam.projectionMatrix = M.multiply(L); car.rend.resetState(); car.rend.render(car.scene, car.cam); }});
  };

  /* ---------- alertas e radares ---------- */
  const marks = new Map(); let alertSig = "";
  const setAlerts = () => { if(!ready) return; const L = [];
    (window.__TR && window.__TR.alerts || []).forEach(a => { if(!a.jam) L.push({k:"a" + a.id, lat:a.lat, lon:a.lon, ico:a.ico || "⚠️", bad:a.bad}); });
    if(cfg.radarOn !== false && typeof RD !== "undefined") (RD.cams || []).forEach((c, i) => L.push({k:"r" + c.lat.toFixed(5) + c.lon.toFixed(5), lat:c.lat, lon:c.lon, ico:"📷", txt:c.max ? String(c.max) : ""}));
    const sg = L.map(x => x.k).join("|"); if(sg === alertSig) return; alertSig = sg; const keep = new Set(L.map(x => x.k));
    for(const [k, mk] of marks) if(!keep.has(k)){ mk.remove(); marks.delete(k); }
    L.forEach(x => { if(marks.has(x.k)) return; const d = document.createElement("div"); d.className = "fsdMk" + (x.bad ? " bad" : ""); d.innerHTML = "<b>" + x.ico + "</b>" + (x.txt ? "<i>" + x.txt + "</i>" : "");
      marks.set(x.k, new ML.Marker({element:d, anchor:"bottom", pitchAlignment:"viewport", rotationAlignment:"viewport"}).setLngLat([x.lon, x.lat]).addTo(map)); }); };

  /* ---------- botões ---------- */
  const ui = document.createElement("div"); ui.id = "fsdZoomUi";
  ui.innerHTML = '<button type="button" data-z="1" aria-label="Aproximar">+</button><button type="button" data-z="-1" aria-label="Afastar">−</button><button type="button" data-z="0" aria-label="Distância normal">⤒</button><button type="button" data-th="1" aria-label="Dia ou noite">🌓</button>';
  box.appendChild(ui);
  ui.addEventListener("click", e => { const b = e.target.closest("button"); if(!b || !map) return;
    if(b.dataset.th){ const o = ["auto", "day", "night"], i = o.indexOf(cfg.fsdTheme || "auto"); cfg.fsdTheme = o[(i + 1) % 3]; saveCfg(); setTheme(); try{ toast("Vista 3D: " + ({auto:"dia/noite automático", day:"dia", night:"noite"})[cfg.fsdTheme]); }catch(x){} return; }
    const z = +b.dataset.z; cfg.fsdGlZoom = z ? Math.max(15, Math.min(21.5, (cfg.fsdGlZoom || 20.3) + z * .6)) : 20.3; saveCfg(); });

  /* ---------- ciclo: segue o carro ---------- */
  let last = 0, ema = 33, lastLog = 0, wasOn = false;
  const frame = t => { if(window.__fsdGLFail){ try{ map && map.remove(); }catch(e){} map = null; return; } requestAnimationFrame(frame);
    const on = active(); if(on !== wasOn){ wasOn = on; el.style.display = on ? "block" : "none"; if(on && map) map.resize(); }
    document.body.classList.toggle("fsd3d", on); window.__fsd3dOK = on; if(!on || !map) return;
    if(t - last < 30) return; const dt = last ? Math.min(200, t - last) : 33; last = t; ema = ema * .95 + dt * .05;
    if(t - lastLog > 120000){ lastLog = t; if(ready) log("vista 3D: fluidez", {ms:Math.round(ema), motor:"maplibre"}); }
    const H = document.body.classList.contains("nvFull") ? box.clientHeight : box.clientHeight - 66;
    if(Math.abs(el.clientHeight - H) > 2){ el.style.height = H + "px"; map.resize(); }
    const ll = nvCarMk.getLatLng(); if(!ll) return; carLL = ll; carHd = window.__nvHead ? window.__nvHead() : 0;
    map.jumpTo({center:[ll.lng, ll.lat], bearing:carHd, zoom:cfg.fsdGlZoom || 20.3, pitch:64, padding:{top:Math.round(H * .42), bottom:0, left:0, right:0}});
    if(t % 2000 < 40){ setTheme(); setRoute(); setAlerts(); }
  };
  setInterval(() => { try{ if(map && active()){ setTheme(); setRoute(); setAlerts(); } }catch(e){} }, 2000);
  requestAnimationFrame(frame);
  log("vista 3D: motor MapLibre ativo", {v:ML.getVersion ? ML.getVersion() : "5"});
})();
