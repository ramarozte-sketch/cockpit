/* Cockpit — vista 3D estilo FSD com WebGL (three.js r149, MIT, alojado no próprio site).
   Desenha: chão, ruas, percurso brilhante, edifícios com janelas, semáforos, alertas e radares, e o carro modelado.
   Os dados vêm de window.__fsdData (OpenStreetMap), do percurso (nv.r) e dos alertas (window.__TR, RD.cams).
   Zoom: dois dedos, roda do rato ou botões + / −. Arrastar com um dedo roda a câmara à volta do carro. */
(function(){
  "use strict";
  const T = window.THREE; if(!T) return;
  try{ if(T.ColorManagement) T.ColorManagement.legacyMode = false; }catch(e){}   /* cores em sRGB, como no resto do Cockpit */
  const box = document.querySelector(".navmapbox"); if(!box) return;
  const rad = Math.PI / 180, RE = 6371000;

  /* ---------- renderizador ---------- */
  let R;
  try{ R = new T.WebGLRenderer({antialias:true, alpha:false, powerPreference:"high-performance"}); }catch(e){ return; }
  const cv = R.domElement; cv.id = "fsd3d"; box.appendChild(cv);
  const lowEnd = (navigator.hardwareConcurrency || 4) <= 4;
  R.setPixelRatio(Math.min(lowEnd ? 1 : 1.5, window.devicePixelRatio || 1));
  R.outputEncoding = T.sRGBEncoding; R.toneMapping = T.ACESFilmicToneMapping; R.toneMappingExposure = 1.05;
  R.shadowMap.enabled = true; R.shadowMap.type = T.PCFSoftShadowMap;
  const scene = new T.Scene(); const BG = 0x0c1118; scene.background = new T.Color(BG); scene.fog = new T.Fog(BG, 140, 720);
  const cam = new T.PerspectiveCamera(55, 1, .5, 1500);

  /* reflexos da pintura: um «céu» simples transformado em mapa de ambiente */
  try{ const env = new T.Scene(); const sky = new T.Mesh(new T.SphereGeometry(50, 24, 12), new T.MeshBasicMaterial({side:T.BackSide, vertexColors:true}));
    const col = []; const pos = sky.geometry.attributes.position; for(let i = 0; i < pos.count; i++){ const y = pos.getY(i) / 50; const c = new T.Color().setHSL(.6, .25, .08 + Math.max(0, y) * .55); col.push(c.r, c.g, c.b); }
    sky.geometry.setAttribute("color", new T.Float32BufferAttribute(col, 3)); env.add(sky);
    [[0, 30, -20, 30, 8], [-35, 18, 10, 14, 22], [35, 14, 5, 10, 18]].forEach(p => { const m = new T.Mesh(new T.PlaneGeometry(p[3], p[4]), new T.MeshBasicMaterial({color:0xffffff, side:T.DoubleSide})); m.position.set(p[0], p[1], p[2]); m.lookAt(0, 0, 0); env.add(m); });
    const pm = new T.PMREMGenerator(R); window.__fsdEnv = pm.fromScene(env, .04).texture; pm.dispose(); }catch(e){}

  scene.add(new T.HemisphereLight(0x8fa8c8, 0x05070a, .45));
  const sun = new T.DirectionalLight(0xfff3e0, 1.15); sun.castShadow = true; sun.shadow.mapSize.set(lowEnd ? 1024 : 2048, lowEnd ? 1024 : 2048);
  Object.assign(sun.shadow.camera, {left:-70, right:70, top:70, bottom:-70, near:1, far:400}); sun.shadow.bias = -.0006; scene.add(sun); scene.add(sun.target);

  /* chão */
  const ground = new T.Mesh(new T.PlaneGeometry(8000, 8000), new T.MeshStandardMaterial({color:0x10151c, roughness:1}));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
  const grid = new T.GridHelper(3000, 150, 0x1d2836, 0x16202b); grid.material.transparent = true; grid.material.opacity = .45; grid.position.y = .01; scene.add(grid);

  /* ---------- coordenadas locais (metros) ---------- */
  let O = null, cl = 1;
  const setOrigin = (lat, lon) => { O = {lat, lon}; cl = Math.cos(lat * rad); };
  const X = lon => (lon - O.lon) * rad * RE * cl, Z = lat => -(lat - O.lat) * rad * RE;

  /* ---------- texturas ---------- */
  const tex = (w, h, f) => { const c = document.createElement("canvas"); c.width = w; c.height = h; f(c.getContext("2d"), w, h); const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.anisotropy = 4; return t; };
  const winTex = tex(128, 128, (g, w, h) => { g.fillStyle = "#000"; g.fillRect(0, 0, w, h); for(let r = 0; r < 4; r++) for(let c = 0; c < 4; c++){ const lit = Math.random() < .38; g.fillStyle = lit ? `rgba(255,${200 + Math.random() * 40 | 0},${130 + Math.random() * 60 | 0},${.55 + Math.random() * .4})` : "rgba(40,60,90,.35)"; g.fillRect(c * 32 + 7, r * 32 + 8, 18, 16); } });
  winTex.wrapS = winTex.wrapT = T.RepeatWrapping; winTex.repeat.set(1 / 12, 1 / 12);
  const shadowTex = tex(128, 128, (g, w) => { const gr = g.createRadialGradient(64, 64, 4, 64, 64, 62); gr.addColorStop(0, "rgba(0,0,0,.75)"); gr.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = gr; g.fillRect(0, 0, w, w); });

  /* ---------- materiais ---------- */
  const M = {
    road:new T.MeshStandardMaterial({color:0x252c36, roughness:.92, side:T.DoubleSide}),
    walk:new T.MeshStandardMaterial({color:0x1a2029, roughness:1, side:T.DoubleSide}),
    dash:new T.LineDashedMaterial({color:0xc8d2e0, dashSize:3, gapSize:6, transparent:true, opacity:.45}),
    edge:new T.LineBasicMaterial({color:0xd8e2ee, transparent:true, opacity:.5}),
    route:new T.MeshBasicMaterial({color:0x3ea6ff, transparent:true, opacity:.9, side:T.DoubleSide}),
    glow:new T.MeshBasicMaterial({color:0x3ea6ff, transparent:true, opacity:.22, blending:T.AdditiveBlending, depthWrite:false, side:T.DoubleSide}),
    core:new T.MeshBasicMaterial({color:0xcdeaff, transparent:true, opacity:.55, side:T.DoubleSide}),
    bTop:new T.MeshStandardMaterial({color:0x3b4554, roughness:.85}),
    bSide:new T.MeshStandardMaterial({color:0x2c3440, roughness:.8, emissive:0xffffff, emissiveMap:winTex, emissiveIntensity:.9}),
    bLine:new T.LineBasicMaterial({color:0x7d8ea6, transparent:true, opacity:.28}),
    pole:new T.MeshStandardMaterial({color:0x5b6573, roughness:.6, metalness:.4})
  };

  /* ---------- geometria auxiliar ---------- */
  const ribbonGeo = (P, half, y) => { const v = [], idx = []; for(let i = 0; i < P.length; i++){ const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)]; let dx = b[0] - a[0], dz = b[1] - a[1]; const n = Math.hypot(dx, dz) || 1; dx /= n; dz /= n;
      v.push(P[i][0] - dz * half, y, P[i][1] + dx * half, P[i][0] + dz * half, y, P[i][1] - dx * half); if(i){ const k = i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); } }
    const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(v, 3)); g.setIndex(idx); g.computeVertexNormals(); return g; };
  const mergeGeos = list => { let n = 0, m = 0; list.forEach(g => { n += g.attributes.position.count; m += g.index.count; });
    const pos = new Float32Array(n * 3), idx = new Uint32Array(m); let o = 0, oi = 0;
    list.forEach(g => { pos.set(g.attributes.position.array, o * 3); const a = g.index.array; for(let i = 0; i < a.length; i++) idx[oi + i] = a[i] + o; o += g.attributes.position.count; oi += a.length; g.dispose(); });
    const g = new T.BufferGeometry(); g.setAttribute("position", new T.BufferAttribute(pos, 3)); g.setIndex(new T.BufferAttribute(idx, 1)); g.computeVertexNormals(); return g; };
  const disposeGroup = grp => { grp.traverse(o => { if(o.geometry) o.geometry.dispose(); if(o.material && o.material.map && o.material.__own) o.material.map.dispose(); if(o.material && o.material.__own) o.material.dispose(); }); grp.clear(); };

  /* ---------- mundo (ruas, edifícios, sinais) ---------- */
  const world = new T.Group(); scene.add(world); let worldT = -1, worldO = null;
  const buildWorld = () => {
    const D = window.__fsdData; if(!D || !O) return; disposeGroup(world); worldT = D.t; worldO = O;
    const walks = [], roads = [], dash = [];
    D.roads.forEach(r => { const P = r.pts.map(p => [X(p[1]), Z(p[0])]); walks.push(ribbonGeo(P, r.w / 2 + .9, .015)); roads.push(ribbonGeo(P, r.w / 2, .03));
      if(r.w >= 6) for(let i = 1; i < P.length; i++) dash.push(P[i - 1][0], .05, P[i - 1][1], P[i][0], .05, P[i][1]); });
    if(walks.length){ const w = new T.Mesh(mergeGeos(walks), M.walk); w.receiveShadow = true; world.add(w); const r = new T.Mesh(mergeGeos(roads), M.road); r.receiveShadow = true; world.add(r); }
    if(dash.length){ const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(dash, 3)); const l = new T.LineSegments(g, M.dash); l.computeLineDistances(); world.add(l); }
    D.bld.forEach(b => { try{ const pts = b.pts.map(p => new T.Vector2(X(p[1]), -Z(p[0]))); if(pts.length < 4) return;
      const shp = new T.Shape(pts); const g = new T.ExtrudeGeometry(shp, {depth:b.h, bevelEnabled:false}); g.rotateX(-Math.PI / 2);
      const m = new T.Mesh(g, [M.bTop, M.bSide]); m.castShadow = true; m.receiveShadow = true; world.add(m);
      const e = new T.LineSegments(new T.EdgesGeometry(g, 30), M.bLine); world.add(e); }catch(e){} });
    D.sig.forEach(sg => { const x = X(sg.lon), z = Z(sg.lat); const p = new T.Mesh(new T.CylinderGeometry(.08, .1, 4.4, 8), M.pole); p.position.set(x, 2.2, z); world.add(p);
      if(sg.k === "stop"){ const o = new T.Mesh(new T.CylinderGeometry(.45, .45, .05, 8), new T.MeshStandardMaterial({color:0xd32f2f, emissive:0x400000})); o.material.__own = 1; o.rotation.x = Math.PI / 2; o.position.set(x, 4.3, z); world.add(o); }
      else { const h = new T.Mesh(new T.BoxGeometry(.38, 1.1, .3), new T.MeshStandardMaterial({color:0x10151c})); h.material.__own = 1; h.position.set(x, 4.5, z); world.add(h);
        [0xff3b3b, 0xffc928, 0x3ddc5c].forEach((c, k) => { const l = new T.Mesh(new T.SphereGeometry(.11, 10, 8), new T.MeshBasicMaterial({color:c, transparent:true, opacity:.75})); l.material.__own = 1; l.position.set(x, 4.85 - k * .34, z + .16); world.add(l); }); } });
  };

  /* ---------- percurso ---------- */
  const routeG = new T.Group(); scene.add(routeG); let routeR = null, routeO = null;
  const buildRoute = () => { disposeGroup(routeG); routeR = nv.r; routeO = O; if(!nv.r || !O) return;
    const P = nv.r.pts.map(p => [X(p[1]), Z(p[0])]);
    const road = new T.Mesh(ribbonGeo(P, 6.5, .04), M.road); road.receiveShadow = true; routeG.add(road);
    const ed = []; const L = ribbonGeo(P, 6.5, .06).attributes.position.array; for(let s of [0, 3]){ const pts = []; for(let i = s; i < L.length; i += 6) pts.push(new T.Vector3(L[i], .06, L[i + 2])); const l = new T.Line(new T.BufferGeometry().setFromPoints(pts), M.edge); routeG.add(l); }
    const glow = new T.Mesh(ribbonGeo(P, 3.6, .07), M.glow); routeG.add(glow);
    const band = new T.Mesh(ribbonGeo(P, 1.7, .08), M.route); routeG.add(band);
    const core = new T.Mesh(ribbonGeo(P, .45, .09), M.core); routeG.add(core); };
  const ring = new T.Mesh(new T.RingGeometry(4.2, 5, 48), new T.MeshBasicMaterial({color:0xbfe6ff, transparent:true, opacity:.85, side:T.DoubleSide}));
  ring.rotation.x = -Math.PI / 2; ring.position.y = .12; scene.add(ring);

  /* ---------- carro modelado ---------- */
  const PAINT = {branco:0xf2f4f6, preto:0x1d2127, cinzento:0x7d848c, prata:0xc9ced4, azul:0x2a5fc0, vermelho:0xb3141b, verde:0x237a47, amarelo:0xe8b520, laranja:0xe56d0a};
  const carG = new T.Group(); scene.add(carG); let carKey = "";
  const prof = shape => { /* perfil lateral (x = frente, y = altura) e estufa de vidro */
    const P = {
      tesla:{b:[[-2.37,.34],[-2.41,.8],[-2.24,1.06],[-1.95,1.12],[.95,1.13],[2.08,.94],[2.38,.66],[2.31,.34]], g:[[-2.02,1.07],[-1.32,1.55],[.08,1.63],[1.02,1.09]], w:1.92, gw:1.62, wb:1.45, wr:.37},
      sport:{b:[[-2.3,.3],[-2.34,.72],[-2.1,.98],[-1.7,1.0],[.7,1.0],[1.9,.8],[2.33,.55],[2.27,.3]], g:[[-1.75,.95],[-1.0,1.3],[.05,1.34],[.85,.98]], w:1.98, gw:1.56, wb:1.4, wr:.36},
      suv:{b:[[-2.38,.4],[-2.42,.95],[-2.3,1.22],[-2.15,1.26],[.95,1.27],[2.05,1.08],[2.4,.8],[2.33,.4]], g:[[-2.2,1.2],[-2.0,1.8],[.2,1.86],[1.05,1.22]], w:2.0, gw:1.72, wb:1.48, wr:.4},
      van:{b:[[-2.6,.4],[-2.62,1.1],[-2.6,1.2],[1.4,1.2],[2.3,1.0],[2.62,.8],[2.55,.4]], g:[[-2.58,1.16],[-2.58,2.25],[1.0,2.3],[1.6,1.18]], w:2.0, gw:1.9, wb:1.75, wr:.38}
    }; return P[shape] || P.tesla; };
  const shapeOf = pts => { const s = new T.Shape(); pts.forEach((p, i) => i ? s.lineTo(p[0], p[1]) : s.moveTo(p[0], p[1])); s.closePath(); return s; };
  const buildCar = () => {
    const shp = cfg.carShape || "tesla", key = shp + (cfg.carColor || ""); if(key === carKey) return; carKey = key; disposeGroup(carG);
    const color = PAINT[cfg.carColor || "branco"] || PAINT.branco;
    const sh = new T.Mesh(new T.PlaneGeometry(3.4, 6.4), new T.MeshBasicMaterial({map:shadowTex, transparent:true, depthWrite:false})); sh.material.__own = 1; sh.rotation.x = -Math.PI / 2; sh.position.y = .11; carG.add(sh);
    if(shp === "arrow" || shp === "dot"){
      const m = new T.MeshStandardMaterial({color, emissive:color, emissiveIntensity:.35, roughness:.4}); m.__own = 1;
      const g = shp === "arrow" ? new T.ExtrudeGeometry(shapeOf([[0, 2.6], [1.8, -2.2], [0, -1.2], [-1.8, -2.2]]), {depth:.35, bevelEnabled:true, bevelSize:.08, bevelThickness:.08}) : new T.CylinderGeometry(1.2, 1.2, .4, 32);
      const a = new T.Mesh(g, m); if(shp === "arrow"){ a.rotation.x = -Math.PI / 2; a.position.y = .5; } else a.position.y = .4; a.castShadow = true; carG.add(a); return; }
    const p = prof(shp);
    const paint = new T.MeshPhysicalMaterial({color, metalness:.55, roughness:.28, clearcoat:1, clearcoatRoughness:.06, envMap:window.__fsdEnv || null, envMapIntensity:1.2}); paint.__own = 1;
    const glass = new T.MeshPhysicalMaterial({color:0x0b1016, metalness:.2, roughness:.05, clearcoat:1, envMap:window.__fsdEnv || null, envMapIntensity:1.6}); glass.__own = 1;
    const body = new T.ExtrudeGeometry(shapeOf(p.b), {depth:p.w - .24, bevelEnabled:true, bevelThickness:.12, bevelSize:.12, bevelSegments:5, curveSegments:8}); body.translate(0, 0, -(p.w - .24) / 2);
    const bm = new T.Mesh(body, paint); bm.castShadow = true;
    const gl = new T.ExtrudeGeometry(shapeOf(p.g), {depth:p.gw - .16, bevelEnabled:true, bevelThickness:.08, bevelSize:.08, bevelSegments:4}); gl.translate(0, 0, -(p.gw - .16) / 2);
    const gm = new T.Mesh(gl, glass); gm.castShadow = true;
    const holder = new T.Group(); holder.add(bm, gm);
    /* rodas e jantes */
    const tire = new T.MeshStandardMaterial({color:0x0b0c0e, roughness:.9}); tire.__own = 1; const rim = new T.MeshStandardMaterial({color:0xb8c0c8, metalness:.9, roughness:.25, envMap:window.__fsdEnv || null}); rim.__own = 1;
    for(const sx of [-1, 1]) for(const sz of [-1, 1]){ const w = new T.Mesh(new T.CylinderGeometry(p.wr, p.wr, .26, 28), tire); w.rotation.x = Math.PI / 2; w.position.set(sx * p.wb, p.wr, sz * (p.w / 2 - .12)); w.castShadow = true; holder.add(w);
      const r = new T.Mesh(new T.CylinderGeometry(p.wr * .62, p.wr * .62, .27, 20), rim); r.rotation.x = Math.PI / 2; r.position.copy(w.position); holder.add(r); }
    /* luzes */
    const tl = new T.Mesh(new T.BoxGeometry(.05, .07, p.w * .82), new T.MeshBasicMaterial({color:0xff2a3d})); tl.material.__own = 1; tl.position.set(p.b[1][0] - .02, p.b[1][1] + .06, 0); holder.add(tl);
    const tg = new T.Mesh(new T.PlaneGeometry(p.w * .9, .22), new T.MeshBasicMaterial({color:0xff2a3d, transparent:true, opacity:.12, blending:T.AdditiveBlending, depthWrite:false})); tg.material.__own = 1; tg.rotation.y = -Math.PI / 2; tg.position.set(p.b[1][0] - .08, p.b[1][1] + .06, 0); holder.add(tg);
    for(const sz of [-1, 1]){ const hl = new T.Mesh(new T.BoxGeometry(.05, .06, .42), new T.MeshBasicMaterial({color:0xe9f4ff})); hl.material.__own = 1; const f = p.b[p.b.length - 2]; hl.position.set(f[0] + .01, f[1] + .1, sz * (p.w / 2 - .32)); holder.add(hl); }
    holder.rotation.y = Math.PI / 2;   /* frente para −Z (norte quando o rumo é 0) */
    carG.add(holder);
  };

  /* ---------- alertas e radares ---------- */
  const alertsG = new T.Group(); scene.add(alertsG); let alertsT = 0; const spriteCache = {};
  const sprite = (ico, col, sub) => { const k = ico + col + (sub || ""); if(spriteCache[k]) return spriteCache[k];
    const t = tex(128, 160, (g) => { g.fillStyle = "rgba(12,17,26,.92)"; g.strokeStyle = col; g.lineWidth = 7; g.beginPath(); g.arc(64, 64, 54, 0, 7); g.fill(); g.stroke();
      g.font = "64px system-ui,'Noto Color Emoji',sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(ico, 64, 68);
      if(sub){ g.fillStyle = col; g.fillRect(34, 124, 60, 30); g.fillStyle = "#111"; g.font = "700 24px system-ui"; g.fillText(sub, 64, 140); } });
    return spriteCache[k] = new T.SpriteMaterial({map:t, depthTest:false, transparent:true}); };
  const buildAlerts = () => { while(alertsG.children.length){ const o = alertsG.children.pop(); if(o.geometry) o.geometry.dispose(); } if(!O) return;
    const items = []; try{ (window.__TR && window.__TR.alerts || []).forEach(a => items.push({lat:a.lat, lon:a.lon, ico:a.ico || "⚠️", col:a.bad ? "#ff5252" : "#ffd54f"})); }catch(e){}
    try{ if(cfg.radarOn && typeof RD !== "undefined") (RD.cams || []).forEach(c => items.push({lat:c.lat, lon:c.lon, ico:"📷", col:"#ffb74d", sub:c.max ? String(c.max) : ""})); }catch(e){}
    const car = carG.position;
    items.map(it => ({it, x:X(it.lon), z:Z(it.lat)})).filter(o => Math.hypot(o.x - car.x, o.z - car.z) < 700).slice(0, 40).forEach(({it, x, z}) => {
      const s = new T.Sprite(sprite(it.ico, it.col, it.sub)); s.position.set(x, 6.2, z); s.scale.set(4.2, 5.25, 1); s.renderOrder = 10; alertsG.add(s);
      const r = new T.Mesh(new T.RingGeometry(2.6, 3.2, 40), new T.MeshBasicMaterial({color:new T.Color(it.col), transparent:true, opacity:.85, side:T.DoubleSide})); r.material.__own = 1; r.rotation.x = -Math.PI / 2; r.position.set(x, .13, z); alertsG.add(r);
      const pl = new T.Mesh(new T.CylinderGeometry(.05, .05, 4.2, 6), new T.MeshBasicMaterial({color:new T.Color(it.col), transparent:true, opacity:.6})); pl.material.__own = 1; pl.position.set(x, 2.1, z); alertsG.add(pl); }); };

  /* ---------- câmara, zoom e rotação manual ---------- */
  let zoom = Math.max(.45, Math.min(3, +cfg.fsdZoom || 1)), yawOff = 0, yawT = 0, headS = null;
  const setZoom = z => { zoom = Math.max(.45, Math.min(3, z)); cfg.fsdZoom = +zoom.toFixed(2); try{ saveCfg(); }catch(e){} };
  const ui = document.createElement("div"); ui.id = "fsdZoomUi"; ui.innerHTML = '<button type="button" data-z="in" aria-label="Aproximar">+</button><button type="button" data-z="out" aria-label="Afastar">−</button><button type="button" data-z="top" aria-label="Vista de cima">⤒</button>'; box.appendChild(ui);
  ui.onclick = e => { const b = e.target.closest("button"); if(!b) return; if(b.dataset.z === "in") setZoom(zoom / 1.3); else if(b.dataset.z === "out") setZoom(zoom * 1.3); else setZoom(zoom > 2 ? 1 : 2.8); };
  cv.addEventListener("wheel", e => { e.preventDefault(); setZoom(zoom * (e.deltaY > 0 ? 1.12 : 1 / 1.12)); }, {passive:false});
  const ptr = new Map(); let pinch0 = 0, z0 = 1, drag = null;
  cv.addEventListener("pointerdown", e => { ptr.set(e.pointerId, [e.clientX, e.clientY]); try{ cv.setPointerCapture(e.pointerId); }catch(x){}
    if(ptr.size === 2){ const [a, b] = [...ptr.values()]; pinch0 = Math.hypot(a[0] - b[0], a[1] - b[1]); z0 = zoom; drag = null; } else drag = {x:e.clientX, y0:yawOff}; });
  cv.addEventListener("pointermove", e => { if(!ptr.has(e.pointerId)) return; ptr.set(e.pointerId, [e.clientX, e.clientY]);
    if(ptr.size === 2 && pinch0){ const [a, b] = [...ptr.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]); setZoom(z0 * pinch0 / Math.max(20, d)); }
    else if(drag){ yawOff = drag.y0 + (e.clientX - drag.x) * .35; yawT = performance.now(); } });
  const up = e => { ptr.delete(e.pointerId); if(ptr.size < 2) pinch0 = 0; if(!ptr.size) drag = null; };
  cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);

  /* ---------- ciclo ---------- */
  const active = () => (cfg.nvMapSrc || "osm") === "fsd" && typeof nv !== "undefined" && !!nv.r && typeof nvCarMk !== "undefined" && nvCarMk && nvCarMk.getLatLng;
  let last = 0, alertsTick = 0;
  const frame = t => {
    requestAnimationFrame(frame);
    const on = active(); document.body.classList.toggle("fsd3d", on); window.__fsd3dOK = on; if(!on) return;
    if(t - last < 33) return; last = t;
    const W = box.clientWidth, H = document.body.classList.contains("nvFull") ? box.clientHeight : box.clientHeight - 66; if(W < 50 || H < 50) return;
    if(cv.width !== Math.round(W * R.getPixelRatio()) || cv.height !== Math.round(H * R.getPixelRatio())){ R.setSize(W, H, false); cv.style.width = W + "px"; cv.style.height = H + "px"; cam.aspect = W / H; cam.updateProjectionMatrix(); }
    const ll = nvCarMk.getLatLng(); if(!ll) return;
    if(!O || Math.hypot(X(ll.lng), Z(ll.lat)) > 2500) setOrigin(ll.lat, ll.lng);
    const D = window.__fsdData; if(D && (D.t !== worldT || worldO !== O)) buildWorld();
    if(nv.r !== routeR || routeO !== O) buildRoute();
    buildCar();
    if(t - alertsTick > 2000){ alertsTick = t; buildAlerts(); }
    /* posição e rumo do carro */
    const cx = X(ll.lng), cz = Z(ll.lat); let h = window.__nvHead ? window.__nvHead() : 0;
    if(headS == null) headS = h; headS += (((h - headS) % 360 + 540) % 360 - 180) * .15;
    carG.position.set(cx, 0, cz); carG.rotation.y = -headS * rad;
    /* próxima manobra */
    let s0 = 0; try{ const pr = nvProject(ll.lat, ll.lng); s0 = pr ? pr.s : 0; }catch(e){}
    const nx = (nv.r.steps || []).find(st => st.at > s0 + 8 && (!st.maneuver || st.maneuver.type !== "depart"));
    if(nx && nx.at - s0 < 800){ const c = nv.r.cum, P = nv.r.pts; let i = c.findIndex(v => v >= nx.at); if(i < 0) i = P.length - 1; ring.visible = true; ring.position.set(X(P[i][1]), .12, Z(P[i][0])); const k = 1 + .08 * Math.sin(t / 250); ring.scale.set(k, k, k); } else ring.visible = false;
    /* câmara de perseguição; a rotação manual volta sozinha ao fim de 6 s */
    if(!drag && performance.now() - yawT > 6000) yawOff *= .92;
    const a = (headS + yawOff) * rad, fx = Math.sin(a), fz = -Math.cos(a), dist = 16 * zoom, hgt = 7.5 * zoom + (zoom > 2 ? (zoom - 2) * 22 : 0);
    cam.position.set(cx - fx * dist, hgt, cz - fz * dist); cam.lookAt(cx + fx * 24, 0, cz + fz * 24);
    scene.fog.near = 140 * Math.max(1, zoom * .8); scene.fog.far = 720 * Math.max(1, zoom * .8);
    sun.position.set(cx + 60, 120, cz + 40); sun.target.position.set(cx, 0, cz);
    grid.position.x = Math.round(cx / 20) * 20; grid.position.z = Math.round(cz / 20) * 20;
    R.render(scene, cam);
  };
  requestAnimationFrame(frame);
  try{ LZ.log("vista 3D: WebGL ativo", {fraco:lowEnd}); }catch(e){}
})();
