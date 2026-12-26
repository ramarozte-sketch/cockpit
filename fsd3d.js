/* Cockpit — vista 3D estilo FSD com WebGL (three.js r149, MIT, alojado no próprio site).
   Chão, ruas com marcações, percurso na faixa da direita, edifícios com fachadas, janelas e telhados, árvores e jardins,
   semáforos, alertas e radares, e um Model Y modelado. Tema diurno, noturno ou automático (pelo nascer e pôr do sol).
   Zoom: dois dedos, roda do rato ou botões. Arrastar com um dedo roda a câmara à volta do carro. */
(function(){
  "use strict";
  const T = window.THREE; if(!T) return;
  try{ if(T.ColorManagement) T.ColorManagement.legacyMode = false; }catch(e){}
  const box = document.querySelector(".navmapbox"); if(!box) return;
  const rad = Math.PI / 180, RE = 6371000;

  /* ---------- renderizador ---------- */
  let R;
  try{ R = new T.WebGLRenderer({antialias:true, alpha:false, powerPreference:"high-performance"}); }catch(e){ return; }
  const cv = R.domElement; cv.id = "fsd3d"; cv.style.display = ""; box.appendChild(cv);   /* v773: o three.js punha display:block no próprio canvas — a vista 3D ficava por cima depois de mudar de mapa */
  const lowEnd = (navigator.hardwareConcurrency || 4) <= 4;
  R.setPixelRatio(Math.min(lowEnd ? 1 : 1.5, window.devicePixelRatio || 1));
  R.outputEncoding = T.sRGBEncoding; R.toneMapping = T.ACESFilmicToneMapping; R.toneMappingExposure = 1.0;
  R.shadowMap.enabled = true; R.shadowMap.type = T.PCFShadowMap;
  const scene = new T.Scene(); scene.fog = new T.Fog(0x0c1118, 140, 720);
  const cam = new T.PerspectiveCamera(52, 1, .5, 1600);

  /* ---------- tema: dia / noite ---------- */
  const THEMES = {
    night:{bg:0x0b1017, sky:[0x05080d, 0x18222f], ground:0x2c343e, grid:[0x2a3848, 0x1c2632], road:0x646c7a, walk:0x50565f, line:0xe4ebf4, hemi:[0xa9bcd6, 0x1c222b, 1.05], sun:[0xbfd4ff, .75], exposure:1.3, green:0x2c4a33, trunk:0x2a2018, leaf:0x1b3a23},
    day:{bg:0xd9e2ea, sky:[0x8fb6dc, 0xe7eef4], ground:0xd6d2c4, grid:[0x939c93, 0x99a299], road:0xb4b8bd, walk:0xf2f0ea, line:0xffffff, hemi:[0xdfeaf6, 0x8a8f84, .85], sun:[0xfff1dc, 1.9], exposure:1.05, green:0xd8ecc8, trunk:0x6b4f38, leaf:0x5f9a4b}
  };
  const sunIsUp = () => { const n = new Date(), h = n.getHours() + n.getMinutes() / 60, doy = (Date.UTC(n.getFullYear(), n.getMonth(), n.getDate()) - Date.UTC(n.getFullYear(), 0, 0)) / 864e5;
    const a = Math.cos((doy + 10) / 365 * 2 * Math.PI); const rise = 7.0 + .9 * a, set = 18.6 - 2.4 * a; return h >= rise && h < set; };   /* Portugal: nascer ~6h10–7h55, pôr ~17h15–21h00 */
  /* posição do sol (algoritmo simplificado da NOAA): elevação e azimute para a hora e o lugar */
  const solar = (lat, lon, d) => { const D2 = d || new Date(), jd = D2 / 864e5 + 2440587.5, n = jd - 2451545, L = (280.46 + .9856474 * n) % 360, g = (357.528 + .9856003 * n) % 360 * rad;
    const lam = (L + 1.915 * Math.sin(g) + .02 * Math.sin(2 * g)) * rad, eps = (23.439 - 4e-7 * n) * rad, dec = Math.asin(Math.sin(eps) * Math.sin(lam)), ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam));
    const gmst = (18.697374558 + 24.06570982441908 * n) % 24, ha = ((gmst * 15 + lon) * rad - ra), la = lat * rad;
    const el = Math.asin(Math.sin(la) * Math.sin(dec) + Math.cos(la) * Math.cos(dec) * Math.cos(ha)), az = Math.atan2(-Math.sin(ha), Math.tan(dec) * Math.cos(la) - Math.sin(la) * Math.cos(ha));
    return {el:el / rad, az:(az / rad + 360) % 360}; };
  const SD = [.4, .8, .3];
  const sunDir = () => { try{ if(!O) return; const s = solar(O.lat, O.lon), e = Math.max(12, s.el) * rad, a = s.az * rad; SD[0] = Math.sin(a) * Math.cos(e); SD[1] = Math.sin(e); SD[2] = -Math.cos(a) * Math.cos(e); }catch(e){} };
  const sunUp = () => { try{ const p = (typeof rdPos === "function" && rdPos()) || {lat:38.7, lon:-9.1}; return solar(p.lat, p.lon).el; }catch(e){ return sunIsUp() ? 30 : -20; } };
  const themeName = () => { const m = cfg.fsdTheme || "auto"; return m === "auto" ? (sunUp() > -2 ? "day" : "night") : m; };
  let TH = null, thName = "";

  /* reflexos da pintura: um «céu» simples transformado em mapa de ambiente */
  const makeEnv = day => { try{ const env = new T.Scene(); const sky = new T.Mesh(new T.SphereGeometry(50, 32, 16), new T.MeshBasicMaterial({side:T.BackSide, vertexColors:true}));
      const col = [], pos = sky.geometry.attributes.position; for(let i = 0; i < pos.count; i++){ const y = pos.getY(i) / 50; const c = day ? new T.Color().setHSL(.58, .35, .35 + Math.max(0, y) * .55) : new T.Color().setHSL(.6, .25, .05 + Math.max(0, y) * .35); if(y < 0) c.multiplyScalar(day ? .55 : .3); col.push(c.r, c.g, c.b); }
      sky.geometry.setAttribute("color", new T.Float32BufferAttribute(col, 3)); env.add(sky);
      [[0, 30, -20, 34, 8], [-35, 18, 10, 14, 24], [35, 14, 5, 10, 18], [0, 40, 25, 30, 6]].forEach(p => { const m = new T.Mesh(new T.PlaneGeometry(p[3], p[4]), new T.MeshBasicMaterial({color:day ? 0xffffff : 0xb8c8e0, side:T.DoubleSide})); m.position.set(p[0], p[1], p[2]); m.lookAt(0, 0, 0); env.add(m); });
      const pm = new T.PMREMGenerator(R); const t = pm.fromScene(env, .04).texture; pm.dispose(); return t; }catch(e){ return null; } };
  const ENV = {};

  const hemi = new T.HemisphereLight(0x8fa8c8, 0x05070a, .45); scene.add(hemi);
  const sun = new T.DirectionalLight(0xfff3e0, 1.15); sun.castShadow = true; sun.shadow.mapSize.set(lowEnd ? 1024 : 2048, lowEnd ? 1024 : 2048);
  Object.assign(sun.shadow.camera, {left:-80, right:80, top:80, bottom:-80, near:1, far:420}); sun.shadow.bias = -.0005; sun.shadow.normalBias = .03; scene.add(sun); scene.add(sun.target);
  const headL = new T.SpotLight(0xe8f2ff, 0, 60, .55, .6, 1.2); scene.add(headL); scene.add(headL.target);   /* faróis à noite */

  /* céu em gradiente (cúpula que acompanha a câmara) */
  const skyMat = new T.ShaderMaterial({side:T.BackSide, depthWrite:false, fog:false, uniforms:{a:{value:new T.Color()}, b:{value:new T.Color()}},
    vertexShader:"varying float h; void main(){ vec4 w = modelMatrix * vec4(position,1.); h = normalize(w.xyz - cameraPosition).y; gl_Position = projectionMatrix * viewMatrix * w; }",
    fragmentShader:"uniform vec3 a; uniform vec3 b; varying float h; void main(){ gl_FragColor = vec4(mix(b, a, clamp(h * 2.2, 0., 1.)), 1.); }"});
  const skyDome = new T.Mesh(new T.SphereGeometry(1400, 24, 12), skyMat); skyDome.renderOrder = -1; scene.add(skyDome);

  /* chão */
  const groundMat = new T.MeshStandardMaterial({color:0x10151c, roughness:1});   /* textura aplicada depois de criada */
  const groundGeo = new T.PlaneGeometry(8000, 8000); groundGeo.rotateX(-Math.PI / 2); const ground = new T.Mesh(groundGeo, groundMat); ground.receiveShadow = true; scene.add(ground);
  let terrainMesh = null;
  const buildTerrain = () => { if(terrainMesh){ scene.remove(terrainMesh); terrainMesh.geometry.dispose(); terrainMesh = null; } if(!demReady || !DEM.on) { ground.visible = true; return; }
    const g = new T.PlaneGeometry(3000, 3000, 150, 150); g.rotateX(-Math.PI / 2); drape(g, -.25); planarUV(g); terrainMesh = new T.Mesh(g, groundMat); terrainMesh.receiveShadow = true; scene.add(terrainMesh); ground.visible = false; };
  let grid = null;

  /* ---------- relevo: altitudes do «Terrain Tiles» (AWS Open Data, gratuito, formato Terrarium) ---------- */
  const DEM = {z:13, tiles:{}, on:cfg.fsdRelief !== false};
  const tileXY = (lat, lon, z) => { const n = 2 ** z, x = (lon + 180) / 360 * n, y = (1 - Math.log(Math.tan(lat * rad) + 1 / Math.cos(lat * rad)) / Math.PI) / 2 * n; return [x, y]; };
  const loadTile = (x, y) => { const k = x + "/" + y; if(DEM.tiles[k]) return DEM.tiles[k].p; const o = {}; DEM.tiles[k] = o;
    o.p = new Promise(ok => { const im = new Image(); im.crossOrigin = "anonymous";
      im.onload = () => { try{ const c = document.createElement("canvas"); c.width = c.height = 256; const g = c.getContext("2d"); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, 256, 256).data, h = new Float32Array(65536);
          for(let i = 0; i < 65536; i++) h[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768; o.h = h; }catch(e){ o.fail = 1; } ok(); };
      im.onerror = () => { o.fail = 1; ok(); }; im.src = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${DEM.z}/${x}/${y}.png`; }); return o.p; };
  const elevLL = (lat, lon) => { const [fx, fy] = tileXY(lat, lon, DEM.z), x = Math.floor(fx), y = Math.floor(fy), o = DEM.tiles[x + "/" + y]; if(!o || !o.h) return null;
    const px = (fx - x) * 256 - .5, py = (fy - y) * 256 - .5, x0 = Math.max(0, Math.min(255, Math.floor(px))), y0 = Math.max(0, Math.min(255, Math.floor(py))), x1 = Math.min(255, x0 + 1), y1 = Math.min(255, y0 + 1), tx = px - x0, ty = py - y0, H = o.h;
    return (H[y0 * 256 + x0] * (1 - tx) + H[y0 * 256 + x1] * tx) * (1 - ty) + (H[y1 * 256 + x0] * (1 - tx) + H[y1 * 256 + x1] * tx) * ty; };
  const needTiles = (lat, lon) => { const [fx, fy] = tileXY(lat, lon, DEM.z), out = []; for(const dx of [-.35, 0, .35]) for(const dy of [-.35, 0, .35]){ const x = Math.floor(fx + dx), y = Math.floor(fy + dy); out.push(loadTile(x, y)); } return Promise.all(out); };

  /* ---------- coordenadas locais (metros) ---------- */
  let O = null, cl = 1;
  const setOrigin = (lat, lon) => { O = {lat, lon}; cl = Math.cos(lat * rad); };
  const X = lon => (lon - O.lon) * rad * RE * cl, Z = lat => -(lat - O.lat) * rad * RE;
  let E0 = 0, demReady = false;
  const elevXZ = (x, z) => { if(!demReady || !DEM.on) return 0; const lat = O.lat - z / (rad * RE), lon = O.lon + x / (rad * RE * cl), e = elevLL(lat, lon); return e == null ? 0 : e - E0; };
  const drape = (g, lift) => { if(!demReady || !DEM.on) return g; const p = g.attributes.position; for(let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + elevXZ(p.getX(i), p.getZ(i)) + (lift || 0)); p.needsUpdate = true; g.computeVertexNormals(); g.computeBoundingSphere(); return g; };

  /* ---------- texturas ---------- */
  const tex = (w, h, f) => { const c = document.createElement("canvas"); c.width = w; c.height = h; f(c.getContext("2d"), w, h); const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.anisotropy = 4; return t; };
  /* fachada: 4 janelas × 2 andares por bloco (12 m × 6 m) com caixilho, peitoril e alguns estores */
  /* v764: moradias modernas de 2 pisos — rés-do-chão com envidraçados até ao chão, 1.º andar com janelas corridas, laje marcada entre pisos */
  const facade = (wall, glass, frame) => tex(256, 128, (g, w, h) => {
    g.fillStyle = wall; g.fillRect(0, 0, w, h);
    g.fillStyle = "rgba(0,0,0,.035)"; for(let y = 0; y < h; y += 6) g.fillRect(0, y, w, 1);
    g.fillStyle = "rgba(0,0,0,.28)"; g.fillRect(0, 62, w, 3); g.fillStyle = "rgba(0,0,0,.18)"; g.fillRect(0, 0, w, 4);
    const win = (x, y, ww, hh) => { g.fillStyle = frame; g.fillRect(x - 2, y - 2, ww + 4, hh + 4); g.fillStyle = glass; g.fillRect(x, y, ww, hh);
      const gr = g.createLinearGradient(x, y, x + ww, y + hh); gr.addColorStop(0, "rgba(255,255,255,.28)"); gr.addColorStop(.55, "rgba(255,255,255,0)"); g.fillStyle = gr; g.fillRect(x, y, ww, hh);
      g.fillStyle = frame; for(let k = x + 40; k < x + ww - 8; k += 40) g.fillRect(k, y, 2, hh); };
    win(18, 18, 104, 26); win(150, 18, 88, 26);
    win(26, 78, 86, 50); win(156, 82, 72, 30);
  });
  const emis = () => tex(256, 128, (g, w, h) => { g.fillStyle = "#000"; g.fillRect(0, 0, w, h);
    [[18, 18, 104, 26], [150, 18, 88, 26], [26, 78, 86, 50], [156, 82, 72, 30]].forEach(r => { if(Math.random() < .5){ g.fillStyle = `hsl(${36 + Math.random() * 14},85%,${55 + Math.random() * 15}%)`; g.fillRect(...r); } }); });
  const shadowTex = tex(128, 128, (g, w) => { const gr = g.createRadialGradient(64, 64, 4, 64, 64, 62); gr.addColorStop(0, "rgba(0,0,0,.8)"); gr.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = gr; g.fillRect(0, 0, w, w); });
  const tileTex = tex(64, 64, (g) => { g.fillStyle = "#b5583a"; g.fillRect(0, 0, 64, 64); g.fillStyle = "rgba(0,0,0,.2)"; for(let y = 0; y < 64; y += 8){ g.fillRect(0, y, 64, 2); for(let x = (y / 8 % 2) * 8; x < 64; x += 16) g.fillRect(x, y, 1, 8); } });
  tileTex.wrapS = tileTex.wrapT = T.RepeatWrapping; tileTex.repeat.set(.4, .4);

  /* ---------- texturas do chão (procedimentais, repetíveis, mapeadas em metros no mundo) ---------- */
  const noiseFill = (g, w, h, base, amp, n) => { const im = g.getImageData(0, 0, w, h), d = im.data; for(let i = 0; i < d.length; i += 4){ const v = (Math.random() - .5) * amp; d[i] = base[0] + v; d[i + 1] = base[1] + v; d[i + 2] = base[2] + v; d[i + 3] = 255; } g.putImageData(im, 0, 0); };
  const rep = (t, r) => { t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(r, r); t.anisotropy = 8; return t; };
  /* asfalto: grão fino, manchas, remendos e fissuras */
  const asphalt = rep(tex(512, 512, (g, w, h) => { noiseFill(g, w, h, [108, 110, 114], 30);
    for(let i = 0; i < 26; i++){ const x = Math.random() * w, y = Math.random() * h, r = 20 + Math.random() * 60; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(${Math.random() < .5 ? "0,0,0" : "255,255,255"},${.05 + Math.random() * .06})`); gr.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); }
    g.fillStyle = "rgba(40,42,46,.35)"; for(let i = 0; i < 3; i++){ g.fillRect(Math.random() * w, Math.random() * h, 40 + Math.random() * 80, 30 + Math.random() * 50); }
    g.strokeStyle = "rgba(30,30,32,.55)"; g.lineWidth = 1.2; for(let i = 0; i < 7; i++){ let x = Math.random() * w, y = Math.random() * h; g.beginPath(); g.moveTo(x, y); for(let k = 0; k < 9; k++){ x += (Math.random() - .5) * 26; y += (Math.random() - .5) * 26; g.lineTo(x, y); } g.stroke(); } }), 1 / 9);
  /* calçada: pedras claras irregulares com juntas finas (v763: sem as ondas pretas, que à distância pareciam riscos estranhos) */
  const calcada = rep(tex(512, 512, (g, w, h) => { g.fillStyle = "#8f8a82"; g.fillRect(0, 0, w, h);
    for(let y = 0; y < h; y += 9) for(let x = (y / 9 % 2) * 4.5; x < w; x += 9){
      const c = 196 + Math.random() * 34; g.fillStyle = `rgb(${c},${c - 3},${c - 8})`; g.beginPath(); g.moveTo(x + 1 + Math.random() * 1.5, y + 1); g.lineTo(x + 8, y + 1 + Math.random() * 1.5); g.lineTo(x + 7.5 + Math.random() * 1.5, y + 8); g.lineTo(x + 1, y + 7.5 + Math.random() * 1.5); g.closePath(); g.fill(); } }), 1 / 4);
  /* relva: tufos em vários verdes */
  const grass = rep(tex(256, 256, (g, w, h) => { noiseFill(g, w, h, [92, 128, 70], 34); for(let i = 0; i < 2600; i++){ const x = Math.random() * w, y = Math.random() * h; g.strokeStyle = `hsla(${90 + Math.random() * 30},${35 + Math.random() * 25}%,${25 + Math.random() * 25}%,.8)`; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (Math.random() - .5) * 3, y - 2 - Math.random() * 4); g.stroke(); } }), 1 / 5);
  /* terreno à volta: terra e erva rala */
  const terrain = rep(tex(512, 512, (g, w, h) => { noiseFill(g, w, h, [134, 130, 116], 30); for(let i = 0; i < 60; i++){ const x = Math.random() * w, y = Math.random() * h, r = 15 + Math.random() * 55; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(${80 + Math.random() * 30},${110 + Math.random() * 30},${60},.35)`); gr.addColorStop(1, "rgba(0,0,0,0)"); g.fillStyle = gr; g.fillRect(x - r, y - r, r * 2, r * 2); } }), 1 / 30);
  /* terraço dos prédios: betão com juntas */
  const concrete = rep(tex(256, 256, (g, w, h) => { noiseFill(g, w, h, [150, 150, 146], 28); g.strokeStyle = "rgba(60,60,60,.35)"; g.lineWidth = 2; for(let k = 0; k <= w; k += 64){ g.beginPath(); g.moveTo(k, 0); g.lineTo(k, h); g.moveTo(0, k); g.lineTo(w, k); g.stroke(); } }), 1 / 8);
  /* coordenadas de textura no plano do chão (em metros) — sem costuras entre troços */
  const planarUV = g => { const p = g.attributes.position, uv = new Float32Array(p.count * 2); for(let i = 0; i < p.count; i++){ uv[i * 2] = p.getX(i); uv[i * 2 + 1] = p.getZ(i); } g.setAttribute("uv", new T.BufferAttribute(uv, 2)); return g; };

  /* fachadas portuguesas (branco, creme, ocre, rosa velho, azul-claro, cinzento) */
  const WALLS = ["#f3f3f0", "#ecebe7", "#f6f2ea", "#e2e3e1", "#d6d8d7", "#efeee9", "#4b4f55", "#f1f0ec", "#c9c3b8", "#e8e6e1"];
  const MATS = {}; let matTheme = "";
  const facadeMats = () => { if(matTheme === thName && MATS.walls) return MATS; matTheme = thName;
    (MATS.walls || []).forEach(m => { m.map && m.map.dispose(); m.emissiveMap && m.emissiveMap.dispose(); m.dispose(); });
    const night = thName === "night";
    MATS.walls = WALLS.map(c => { const t = facade(c, night ? "#1d2836" : "#5d7388", "#f3f1ec"); t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(1 / 12, 1 / 6.4);
      const m = new T.MeshStandardMaterial({map:t, roughness:.9, color:night ? 0x6a7482 : 0xffffff});
      if(night){ const e = emis(); e.wrapS = e.wrapT = T.RepeatWrapping; e.repeat.set(1 / 12, 1 / 6.4); m.emissive = new T.Color(0xffffff); m.emissiveMap = e; m.emissiveIntensity = .95; }
      return m; });
    MATS.flat = new T.MeshStandardMaterial({map:concrete, color:night ? 0x5a6170 : 0xe8e4dc, roughness:.95});
    MATS.tile = new T.MeshStandardMaterial({color:night ? 0x2c3036 : 0x464a51, roughness:.7, side:T.DoubleSide});   /* laje saliente da cobertura */
    MATS.edge = new T.LineBasicMaterial({color:night ? 0x8090a8 : 0x7a7369, transparent:true, opacity:night ? .25 : .35});
    return MATS; };

  /* ---------- materiais gerais ---------- */
  const M = {
    road:new T.MeshStandardMaterial({color:0x252c36, map:asphalt, bumpMap:asphalt, bumpScale:.6, roughness:.92, side:T.DoubleSide}),
    walk:new T.MeshStandardMaterial({color:0x1a2029, map:calcada, bumpMap:calcada, bumpScale:.4, roughness:.85, side:T.DoubleSide}),
    green:new T.MeshStandardMaterial({color:0x14261a, map:grass, bumpMap:grass, bumpScale:.5, roughness:1, side:T.DoubleSide}),
    dash:new T.LineDashedMaterial({color:0xc8d2e0, dashSize:3, gapSize:6, transparent:true, opacity:.55}),
    edge:new T.LineBasicMaterial({color:0xd8e2ee, transparent:true, opacity:.6}),
    route:new T.MeshBasicMaterial({color:0x2f9bff, transparent:true, opacity:.88, side:T.DoubleSide}),
    glow:new T.MeshBasicMaterial({color:0x3ea6ff, transparent:true, opacity:.22, blending:T.AdditiveBlending, depthWrite:false, side:T.DoubleSide}),
    core:new T.MeshBasicMaterial({color:0xd6eeff, transparent:true, opacity:.5, side:T.DoubleSide}),
    pole:new T.MeshStandardMaterial({color:0x5b6573, roughness:.6, metalness:.4}),
    paint:new T.MeshStandardMaterial({color:0xf4f6f8, roughness:.6, emissive:0x222222, side:T.DoubleSide, polygonOffset:true, polygonOffsetFactor:-2}),
    kerb:new T.MeshStandardMaterial({color:0xd9d6cf, roughness:.8, side:T.DoubleSide}),
    arrow:new T.MeshBasicMaterial({color:0xffffff, transparent:true, opacity:.9, side:T.DoubleSide, polygonOffset:true, polygonOffsetFactor:-3}),
    trunk:new T.MeshStandardMaterial({color:0x2a2018, roughness:1}),
    leaf:new T.MeshStandardMaterial({color:0x1b3a23, roughness:.95, flatShading:true})
  };

  let worldT = -1, carKey = "";
  groundMat.map = terrain; planarUV(groundGeo); groundMat.needsUpdate = true;
  /* crepúsculo: entre −6° e +8° de elevação do sol as cores do céu e da luz passam suavemente de noite para dia */
  const duskMix = () => { if((cfg.fsdTheme || "auto") !== "auto") return; const el = sunUp(), t = Math.max(0, Math.min(1, (el + 6) / 14)); if(t <= 0 || t >= 1) return;
    const N = THEMES.night, Dd = THEMES.day, mix = (a, b) => new T.Color(a).lerp(new T.Color(b), t);
    const warm = new T.Color(0xff9a5a); const bg = mix(N.bg, Dd.bg).lerp(warm, .25 * (1 - Math.abs(t - .5) * 2));
    scene.background = bg; scene.fog.color.copy(bg); skyMat.uniforms.a.value.copy(mix(N.sky[0], Dd.sky[0])); skyMat.uniforms.b.value.copy(mix(N.sky[1], Dd.sky[1]).lerp(warm, .45 * (1 - Math.abs(t - .5) * 2)));
    hemi.intensity = N.hemi[2] + (Dd.hemi[2] - N.hemi[2]) * t; sun.intensity = N.sun[1] + (Dd.sun[1] - N.sun[1]) * t; sun.color.copy(mix(N.sun[0], Dd.sun[0]).lerp(warm, .5 * (1 - t))); };
  const applyTheme = () => {
    const n = themeName(); if(n === thName) return; thName = n; TH = THEMES[n];
    scene.background = new T.Color(TH.bg); scene.fog.color.set(TH.bg);
    skyMat.uniforms.a.value.set(TH.sky[0]); skyMat.uniforms.b.value.set(TH.sky[1]);
    groundMat.color.set(TH.ground); M.road.color.set(TH.road); M.walk.color.set(TH.walk); M.green.color.set(TH.green); M.dash.color.set(TH.line); M.edge.color.set(TH.line); M.trunk.color.set(TH.trunk); M.leaf.color.set(TH.leaf);
    hemi.color.set(TH.hemi[0]); hemi.groundColor.set(TH.hemi[1]); hemi.intensity = TH.hemi[2]; sun.color.set(TH.sun[0]); sun.intensity = TH.sun[1];
    R.toneMappingExposure = TH.exposure; headL.intensity = n === "night" ? 2.2 : 0;
    /* v762: de noite a estrada, o passeio e o chão têm brilho próprio (como no FSD) — sem isto, num ecrã do carro, só se viam as linhas brancas */
    const nt = n === "night", glow = (m, c, map) => { m.emissive.set(nt ? c : 0); m.emissiveMap = nt ? map : null; m.needsUpdate = true; };
    try{ glow(M.road, 0x363c46, asphalt); glow(M.walk, 0x2a2e35, calcada); glow(groundMat, 0x161b22, terrain); glow(M.green, 0x14241a, grass); }catch(e){}
    duskMix();
    if(grid){ scene.remove(grid); grid.geometry.dispose(); } grid = new T.GridHelper(3000, 150, TH.grid[0], TH.grid[1]); grid.material.transparent = true; grid.material.opacity = n === "night" ? .25 : .08; grid.position.y = .01; scene.add(grid);
    ENV[n] = ENV[n] || makeEnv(n === "day"); carKey = ""; worldT = -1;
    const b = document.querySelector('#fsdZoomUi [data-z="theme"]'); if(b) b.textContent = {auto:"🌓", day:"☀️", night:"🌙"}[cfg.fsdTheme || "auto"];
  };

  /* ---------- geometria auxiliar ---------- */
  const ribbonGeo = (P, half, y, off) => { const v = [], idx = []; off = off || 0; for(let i = 0; i < P.length; i++){ const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)]; let dx = b[0] - a[0], dz = b[1] - a[1]; const n = Math.hypot(dx, dz) || 1; dx /= n; dz /= n;
      const cx = P[i][0] - dz * off, cz = P[i][1] + dx * off;   /* off > 0 = para a direita do sentido de marcha */
      v.push(cx + dz * half, y, cz - dx * half, cx - dz * half, y, cz + dx * half); if(i){ const k = i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); } }
    const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(v, 3)); g.setIndex(idx); g.computeVertexNormals(); return g; };
  const offLine = (P, off, y) => P.map((p, i) => { const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)]; let dx = b[0] - a[0], dz = b[1] - a[1]; const n = Math.hypot(dx, dz) || 1; dx /= n; dz /= n; return new T.Vector3(p[0] - dz * off, y, p[1] + dx * off); });
  const mergeGeos = list => { let n = 0, m = 0; list.forEach(g => { n += g.attributes.position.count; m += g.index.count; });
    const pos = new Float32Array(n * 3), idx = new Uint32Array(m); let o = 0, oi = 0;
    list.forEach(g => { pos.set(g.attributes.position.array, o * 3); const a = g.index.array; for(let i = 0; i < a.length; i++) idx[oi + i] = a[i] + o; o += g.attributes.position.count; oi += a.length; g.dispose(); });
    const g = new T.BufferGeometry(); g.setAttribute("position", new T.BufferAttribute(pos, 3)); g.setIndex(new T.BufferAttribute(idx, 1)); g.computeVertexNormals(); return g; };
  const disposeGroup = grp => { grp.traverse(o => { if(o.geometry && !o.userData.keepGeo) o.geometry.dispose(); const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach(m => { if(m && m.__own) m.dispose(); }); }); grp.clear(); };
  const area = pts => { let a = 0; for(let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j].x + pts[i].x) * (pts[j].y - pts[i].y); return -a / 2; };
  const rnd = id => { const x = Math.sin(id * 12.9898) * 43758.5453; return x - Math.floor(x); };

  /* ---------- mundo ---------- */
  const world = new T.Group(); scene.add(world); let worldO = null;
  const buildWorld = () => {
    const D = window.__fsdData; if(!D || !O) return; disposeGroup(world); worldT = D.t; worldO = O; const F = facadeMats();
    /* relva e parques */
    (D.green || []).forEach(pp => { try{ const pts = pp.map(p => new T.Vector2(X(p[1]), -Z(p[0]))); if(pts.length < 4) return; const g = new T.ShapeGeometry(new T.Shape(pts)); g.rotateX(-Math.PI / 2); g.translate(0, .012, 0); planarUV(g); drape(g, .02); const m = new T.Mesh(g, M.green); m.receiveShadow = true; world.add(m); }catch(e){} });
    /* ruas: passeio, asfalto, linhas */
    const walks = [], roads = [], dash = [], edges = [];
    D.roads.forEach(r => { const P = r.pts.map(p => [X(p[1]), Z(p[0])]); walks.push(ribbonGeo(P, r.w / 2 + 1.6, .02)); roads.push(ribbonGeo(P, r.w / 2, .035));
      if(r.w >= 6 && !r.oneway) for(let i = 1; i < P.length; i++) dash.push(P[i - 1][0], .055, P[i - 1][1], P[i][0], .055, P[i][1]);
      if(r.w >= 7){ for(const sd of [-1, 1]){ const L = offLine(P, sd * (r.w / 2 - .35), .056); for(let i = 1; i < L.length; i++) edges.push(L[i - 1].x, L[i - 1].y, L[i - 1].z, L[i].x, L[i].y, L[i].z); } } });
    /* cruzamentos: um disco de asfalto onde duas ou mais ruas se juntam (sem sobreposições estranhas) */
    const nodeW = new Map(); D.roads.forEach(r => r.pts.forEach((p, i) => { const k = p[0].toFixed(6) + "," + p[1].toFixed(6), o = nodeW.get(k) || {n:0, w:0, p}; o.n++; o.w = Math.max(o.w, r.w); nodeW.set(k, o); }));
    nodeW.forEach(o => { if(o.n < 2) return; const g = new T.CircleGeometry(o.w / 2 + .6, 20); g.rotateX(-Math.PI / 2); g.translate(X(o.p[1]), .04, Z(o.p[0])); g.setIndex(g.index || null); roads.push(g.index ? g : g.toNonIndexed()); });
    /* rotundas: ilha central em relva */
    D.roads.filter(r => r.round && r.pts.length > 5).forEach(r => { const P = r.pts.map(p => [X(p[1]), Z(p[0])]); const cx = P.reduce((a, p) => a + p[0], 0) / P.length, cz = P.reduce((a, p) => a + p[1], 0) / P.length;
      const rr = P.reduce((a, p) => a + Math.hypot(p[0] - cx, p[1] - cz), 0) / P.length - r.w / 2 - .4; if(rr < 1.5) return;
      const g = new T.CircleGeometry(rr, 36); g.rotateX(-Math.PI / 2); g.translate(cx, .07, cz); planarUV(g); drape(g, .05); const m = new T.Mesh(g, M.green); m.receiveShadow = true; world.add(m);
      const kerb = new T.Mesh(drape((() => { const k = new T.RingGeometry(rr, rr + .35, 36); k.rotateX(-Math.PI / 2); k.translate(cx, .08, cz); return k; })(), .05), M.kerb); world.add(kerb); });
    const idxOK = list => list.map(g => g.index ? g : (() => { const n = g.attributes.position.count, ix = []; for(let i = 0; i < n; i++) ix.push(i); g.setIndex(ix); return g; })());
    if(walks.length){ const w = new T.Mesh(drape(planarUV(mergeGeos(idxOK(walks))), .0), M.walk); w.receiveShadow = true; world.add(w); const r = new T.Mesh(drape(planarUV(mergeGeos(idxOK(roads))), .02), M.road); r.receiveShadow = true; world.add(r); }
    /* passadeiras: riscas brancas paralelas à rua, na rua mais próxima */
    const zebra = [];
    (D.cross || []).forEach(c => { const cx = X(c[1]), cz = Z(c[0]); let best = null;
      D.roads.forEach(r => { for(let i = 1; i < r.pts.length; i++){ const ax = X(r.pts[i - 1][1]), az = Z(r.pts[i - 1][0]), bx = X(r.pts[i][1]), bz = Z(r.pts[i][0]); const vx = bx - ax, vz = bz - az, L2 = vx * vx + vz * vz || 1; let t = ((cx - ax) * vx + (cz - az) * vz) / L2; t = Math.max(0, Math.min(1, t)); const d = Math.hypot(ax + vx * t - cx, az + vz * t - cz); if(!best || d < best.d) best = {d, vx, vz, w:r.w}; } });
      if(!best || best.d > 6) return; const n = Math.hypot(best.vx, best.vz) || 1, ux = best.vx / n, uz = best.vz / n, nx = -uz, nz = ux, half = best.w / 2 - .3;
      for(let o = -half + .3; o <= half - .3; o += 1.0){ const px = cx + nx * o, pz = cz + nz * o; const q = [[px - ux * 1.6 - nx * .25, pz - uz * 1.6 - nz * .25], [px + ux * 1.6 - nx * .25, pz + uz * 1.6 - nz * .25], [px + ux * 1.6 + nx * .25, pz + uz * 1.6 + nz * .25], [px - ux * 1.6 + nx * .25, pz - uz * 1.6 + nz * .25]];
        const b = zebra.length / 3; q.forEach(v => zebra.push(v[0], .075, v[1])); zebra.__ix = (zebra.__ix || []); zebra.__ix.push(b, b + 1, b + 2, b, b + 2, b + 3); } });
    if(zebra.length){ const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(zebra, 3)); g.setIndex(zebra.__ix); drape(g, .03); g.computeVertexNormals(); world.add(new T.Mesh(g, M.paint)); }
    if(dash.length){ const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(dash, 3)); drape(g, .03); const l = new T.LineSegments(g, M.dash); l.computeLineDistances(); world.add(l); }
    if(edges.length){ const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(edges, 3)); drape(g, .03); world.add(new T.LineSegments(g, M.edge)); }
    /* edifícios: fachada com janelas por andar, telhado de telha nas moradias, platibanda nos prédios.
       Tudo é juntado por material num só desenho (em vez de um por edifício) — a forma mais eficaz de manter a fluidez. */
    const acc = () => ({p:[], n:[], u:[]}), CAPS = acc(), WALLS = F.walls.map(acc), ROOF = acc(), EDGE = [];
    const take = (A, g, start, count) => { const P = g.attributes.position.array, N = g.attributes.normal.array, U = g.attributes.uv.array;
      for(let i = start; i < start + count; i++){ A.p.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); A.n.push(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]); A.u.push(U[i * 2], U[i * 2 + 1]); } };
    const flush = (A, mat) => { if(!A.p.length) return; const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(A.p, 3)); g.setAttribute("normal", new T.Float32BufferAttribute(A.n, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(A.u, 2)); g.computeBoundingSphere();
      const m = new T.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true; world.add(m); };
    /* v764: todos os edifícios como moradias modernas retangulares de 2 pisos (rés-do-chão + 1.º andar), cobertura plana com laje saliente */
    const minRect = pts => { let best = null; for(let i = 0; i < pts.length; i++){ const a = pts[i], c = pts[(i + 1) % pts.length], th = Math.atan2(c.y - a.y, c.x - a.x), cs = Math.cos(th), sn = Math.sin(th);
        let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; pts.forEach(p => { const u = p.x * cs + p.y * sn, v = -p.x * sn + p.y * cs; x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v); });
        const A = (x1 - x0) * (y1 - y0); if(!best || A < best.A) best = {A, cs, sn, x0, x1, y0, y1}; }
      const B = best, P = (u, v) => new T.Vector2(u * B.cs - v * B.sn, u * B.sn + v * B.cs); return {A:B.A, pts:[P(B.x0, B.y0), P(B.x1, B.y0), P(B.x1, B.y1), P(B.x0, B.y1)]}; };
    const BH = 6.6;
    /* v775: nenhuma moradia em cima da estrada — grelha com os troços das ruas (meia largura + 0,5 m de folga) */
    const RG = new Map(), CS = 40, ck = (x, z) => Math.floor(x / CS) + "," + Math.floor(z / CS);
    D.roads.forEach(r => { const hw = (r.w || 6) / 2 + .5; for(let i = 1; i < r.pts.length; i++){ const ax = X(r.pts[i - 1][1]), az = -Z(r.pts[i - 1][0]), bx = X(r.pts[i][1]), bz = -Z(r.pts[i][0]);
      const sg = {ax, az, bx, bz, hw}; for(let x = Math.floor((Math.min(ax, bx) - hw) / CS); x <= Math.floor((Math.max(ax, bx) + hw) / CS); x++) for(let z = Math.floor((Math.min(az, bz) - hw) / CS); z <= Math.floor((Math.max(az, bz) + hw) / CS); z++){ const k = x + "," + z; if(!RG.has(k)) RG.set(k, []); RG.get(k).push(sg); } } });
    const segD = (px, pz, g) => { const dx = g.bx - g.ax, dz = g.bz - g.az, L = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((px - g.ax) * dx + (pz - g.az) * dz) / L)); return Math.hypot(g.ax + dx * t - px, g.az + dz * t - pz); };
    const inPoly = (x, z, P) => { let c = false; for(let i = 0, j = P.length - 1; i < P.length; j = i++){ if(((P[i].y > z) !== (P[j].y > z)) && x < (P[j].x - P[i].x) * (z - P[i].y) / (P[j].y - P[i].y) + P[i].x) c = !c; } return c; };
    const onRoad = P => { const n = P.length; for(let i = 0; i < n; i++){ const a = P[i], c = P[(i + 1) % n];
        for(let k = 0; k <= 4; k++){ const x = a.x + (c.x - a.x) * k / 4, z = a.y + (c.y - a.y) * k / 4, L = RG.get(ck(x, z)); if(L) for(const g of L) if(segD(x, z, g) < g.hw) return true; } }
      return crossRoad(P); };
    /* a linha do meio de uma rua passa por dentro do edifício */
    const crossRoad = P => { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; P.forEach(p => { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.y); z1 = Math.max(z1, p.y); });
      for(let x = Math.floor(x0 / CS); x <= Math.floor(x1 / CS); x++) for(let z = Math.floor(z0 / CS); z <= Math.floor(z1 / CS); z++){ const L = RG.get(x + "," + z); if(L) for(const g of L) for(let k = 0; k <= 6; k++){ const t = k / 6; if(inPoly(g.ax + (g.bx - g.ax) * t, g.az + (g.bz - g.az) * t, P)) return true; } } return false; };
    let skipped = 0;
    D.bld.forEach(b => { try{
      let pts = b.pts.map(p => new T.Vector2(X(p[1]), -Z(p[0]))); if(pts.length > 1 && pts[0].distanceTo(pts[pts.length - 1]) < .01) pts = pts.slice(0, -1); if(pts.length < 3) return;
      let ar = Math.abs(area(pts)); if(ar < 12) return;
      const mr = minRect(pts); if(ar / mr.A > .72 && !onRoad(mr.pts)){ pts = mr.pts; ar = mr.A; } else if(crossRoad(pts)){ skipped++; return; }
      const r = rnd(b.id || ar), wi = Math.floor(r * F.walls.length);
      const g = new T.ExtrudeGeometry(new T.Shape(pts), {depth:BH, bevelEnabled:false}); g.rotateX(-Math.PI / 2);
      const base = demReady && DEM.on ? Math.min(...pts.map(p => elevXZ(p.x, -p.y))) - .3 : 0; if(base) g.translate(0, base, 0);
      g.groups.forEach(gr => take(gr.materialIndex === 0 ? CAPS : WALLS[wi], g, gr.start, gr.count));
      const eg = new T.EdgesGeometry(g, 30); EDGE.push(...eg.attributes.position.array); eg.dispose(); g.dispose();
      const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length, cy = pts.reduce((a, p) => a + p.y, 0) / pts.length, k = 1 + .7 / Math.sqrt(ar);
      const sl = new T.ExtrudeGeometry(new T.Shape(pts.map(p => new T.Vector2(cx + (p.x - cx) * k, cy + (p.y - cy) * k))), {depth:.28, bevelEnabled:false}); sl.rotateX(-Math.PI / 2); sl.translate(0, BH - .05 + base, 0);
      take(ROOF, sl, 0, sl.attributes.position.count); sl.dispose();
    }catch(e){} });

    flush(CAPS, F.flat); WALLS.forEach((A, i) => flush(A, F.walls[i])); flush(ROOF, F.tile);
    if(EDGE.length){ const eg = new T.BufferGeometry(); eg.setAttribute("position", new T.Float32BufferAttribute(EDGE, 3)); world.add(new T.LineSegments(eg, F.edge)); }
    /* árvores (instâncias: tronco + copa) */
    const TRs = (D.trees || []).slice(0, 600);
    if(TRs.length){ const tg = new T.CylinderGeometry(.16, .22, 2.6, 6); tg.translate(0, 1.3, 0); const lg = new T.IcosahedronGeometry(2.1, 1); lg.translate(0, 3.9, 0);
      const ti = new T.InstancedMesh(tg, M.trunk, TRs.length), li = new T.InstancedMesh(lg, M.leaf, TRs.length); const mm = new T.Matrix4();
      TRs.forEach((p, i) => { const s = .75 + rnd(i + 7) * .6; mm.compose(new T.Vector3(X(p[1]), elevXZ(X(p[1]), Z(p[0])), Z(p[0])), new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), rnd(i) * 6), new T.Vector3(s, s, s)); ti.setMatrixAt(i, mm); li.setMatrixAt(i, mm); });
      ti.castShadow = li.castShadow = true; world.add(ti, li); }
    /* semáforos e STOP */
    D.sig.forEach(sg => { const x = X(sg.lon), z = Z(sg.lat), ey = elevXZ(x, z); const p = new T.Mesh(new T.CylinderGeometry(.08, .1, 4.4, 8), M.pole); p.position.set(x, 2.2 + ey, z); world.add(p);
      if(sg.k === "stop"){ const o = new T.Mesh(new T.CylinderGeometry(.45, .45, .05, 8), new T.MeshStandardMaterial({color:0xd32f2f, emissive:0x400000})); o.material.__own = 1; o.rotation.x = Math.PI / 2; o.position.set(x, 4.3 + ey, z); world.add(o); }
      else { const h = new T.Mesh(new T.BoxGeometry(.38, 1.1, .3), new T.MeshStandardMaterial({color:0x10151c})); h.material.__own = 1; h.position.set(x, 4.5 + ey, z); world.add(h);
        [0xff3b3b, 0xffc928, 0x3ddc5c].forEach((c, k) => { const l = new T.Mesh(new T.SphereGeometry(.11, 10, 8), new T.MeshBasicMaterial({color:c, transparent:true, opacity:.8})); l.material.__own = 1; l.position.set(x, 4.85 - k * .34 + ey, z + .16); world.add(l); }); } });
    /* v764: tudo o que é do mapa está parado — calcula as posições uma vez em vez de em cada imagem */
    world.traverse(o => { if(o !== world){ o.updateMatrix(); o.matrixAutoUpdate = false; } });
  };

  /* ---------- percurso (na faixa da direita) ---------- */
  const LANE = 1.75;
  const routeG = new T.Group(); scene.add(routeG); let routeR = null, routeO = null;
  const buildRoute = () => { disposeGroup(routeG); routeR = nv.r; routeO = O; if(!nv.r || !O) return;
    const P = nv.r.pts.map(p => [X(p[1]), Z(p[0])]);
    const road = new T.Mesh(planarUV(ribbonGeo(P, 3.9, .04)), M.road); road.receiveShadow = true; routeG.add(road);
    for(const off of [-3.6, 3.6]) routeG.add(new T.Line(new T.BufferGeometry().setFromPoints(offLine(P, off, .065)), M.edge));
    const mid = new T.Line(new T.BufferGeometry().setFromPoints(offLine(P, 0, .065)), M.dash); mid.computeLineDistances(); routeG.add(mid);
    routeG.add(new T.Mesh(drape(ribbonGeo(P, 2.3, .07, LANE), .1), M.glow));
    routeG.add(new T.Mesh(drape(ribbonGeo(P, 1.25, .08, LANE), .1), M.route));
    routeG.add(new T.Mesh(drape(ribbonGeo(P, .3, .09, LANE), .1), M.core));
    /* setas pintadas no chão 25 m e 60 m antes de cada manobra, na faixa do percurso */
    const turnOf = st => { const a = st.arrow || "", m = st.maneuver && st.maneuver.modifier || ""; if(/↰|←|left/.test(a + m) && !/slight/.test(m)) return -90; if(/↱|→|right/.test(a + m) && !/slight/.test(m)) return 90; if(/↖|slight left/.test(a + m)) return -45; if(/↗|slight right/.test(a + m)) return 45; if(/↶|uturn/.test(a + m)) return 180; return 0; };
    const arrowShape = ang => { const s = new T.Shape(); /* haste e ponta apontadas para a frente (−Z); dobra para o lado na ponta */
      if(!ang){ s.moveTo(-.18, 1.6); s.lineTo(.18, 1.6); s.lineTo(.18, -.6); s.lineTo(.55, -.6); s.lineTo(0, -1.6); s.lineTo(-.55, -.6); s.lineTo(-.18, -.6); s.closePath(); return s; }
      const sg = Math.sign(ang); s.moveTo(-.18 * sg, 1.6); s.lineTo(.18 * sg, 1.6); s.lineTo(.18 * sg, -.2); s.lineTo(.6 * sg, -.2); s.lineTo(.6 * sg, -.55); s.lineTo(1.1 * sg, 0); s.lineTo(.6 * sg, .55 - 1.1); s.lineTo(.6 * sg, -.55 - .4); s.lineTo(-.18 * sg, -.95); s.closePath(); return s; };
    (nv.r.steps || []).forEach(st => { if(!st.maneuver || /depart|arrive/.test(st.maneuver.type)) return; const ang = turnOf(st); if(ang === 180) return;
      [25, 60].forEach(back => { const sAt = st.at - back; if(sAt < 5) return; const c = nv.r.cum, Pp = nv.r.pts; let i = 0; while(i < c.length - 2 && c[i + 1] < sAt) i++; const t = c[i + 1] > c[i] ? (sAt - c[i]) / (c[i + 1] - c[i]) : 0;
        const la = Pp[i][0] + (Pp[i + 1][0] - Pp[i][0]) * t, lo = Pp[i][1] + (Pp[i + 1][1] - Pp[i][1]) * t, dx = X(Pp[i + 1][1]) - X(Pp[i][1]), dz = Z(Pp[i + 1][0]) - Z(Pp[i][0]), n = Math.hypot(dx, dz) || 1;
        const ux = dx / n, uz = dz / n, x = X(lo) - uz * LANE, z = Z(la) + ux * LANE;
        const g = new T.ShapeGeometry(arrowShape(Math.abs(ang) === 45 ? Math.sign(ang) : ang ? Math.sign(ang) * 2 : 0)); g.rotateX(-Math.PI / 2); g.scale(1.4, 1, 1.4);
        const m = new T.Mesh(g, M.arrow); m.position.set(x, .14 + elevXZ(x, z), z); m.rotation.y = Math.atan2(-ux, -uz); routeG.add(m); }); }); };
  const ring = new T.Mesh(new T.RingGeometry(3.4, 4.1, 48), new T.MeshBasicMaterial({color:0xbfe6ff, transparent:true, opacity:.9, side:T.DoubleSide}));
  ring.rotation.x = -Math.PI / 2; ring.position.y = .12; scene.add(ring);

  /* ---------- Model Y ---------- */
  const PAINT = {branco:0xf3f5f7, preto:0x15181c, cinzento:0x6e757d, prata:0xc5cbd1, azul:0x1f4fa8, vermelho:0xa5101a, verde:0x1f6e40, amarelo:0xe2ad1c, laranja:0xdf6508};
  const carG = new T.Group(); scene.add(carG);
  /* perfil lateral (x = frente, y = altura, metros) desenhado com curvas */
  const bodyShape = k => { const s = new T.Shape(), L = k.L / 2;
    s.moveTo(-L + .05, .3);
    s.lineTo(-L - .02, .62); s.quadraticCurveTo(-L - .06, .92, -L + .12, 1.02);
    s.quadraticCurveTo(-L + .5, 1.06, -L + .7, k.belt + .01);
    s.lineTo(k.wsx, k.belt);
    s.quadraticCurveTo(k.wsx + .55, k.belt - .03, L - .55, k.hood);
    s.quadraticCurveTo(L - .05, k.hood - .04, L + .02, .72);
    s.quadraticCurveTo(L + .06, .45, L - .05, .3);
    s.lineTo(-L + .05, .3); return s; };
  const glassShape = k => { const s = new T.Shape(), L = k.L / 2;
    s.moveTo(-L + .6, k.belt - .02);
    s.bezierCurveTo(-L + .95, k.roof - .06, -L + 1.6, k.roof, -.1, k.roof);
    s.quadraticCurveTo(.55, k.roof, .78, k.roof - .07);
    s.lineTo(k.wsx + .06, k.belt + .02);
    s.closePath(); return s; };
  const KIT = {
    tesla:{L:4.75, W:1.92, belt:1.08, hood:.98, roof:1.62, wsx:.98, wb:1.445, wr:.375, gw:1.6},
    sport:{L:4.6, W:1.98, belt:.95, hood:.86, roof:1.32, wsx:.75, wb:1.4, wr:.36, gw:1.55},
    suv:{L:4.85, W:2.0, belt:1.2, hood:1.12, roof:1.85, wsx:1.05, wb:1.48, wr:.4, gw:1.72},
    van:{L:5.2, W:2.0, belt:1.15, hood:1.05, roof:2.25, wsx:1.45, wb:1.75, wr:.38, gw:1.9}
  };
  /* Model Y 2025 em 3D (models/juniper.glb — modelo de BloxBloger, CC BY-NC 4.0, ver models/CREDITS.md): carregado à parte, só quando a forma é «Tesla» */
  const GLB = {st:0, scene:null};
  const loadGLB = () => { if(GLB.st) return; GLB.st = 1;
    const add = (src, cb) => { if(src === "gltfloader.js" && window.GLTFLoader) return cb(); if(src === "meshopt_decoder.js" && window.MeshoptDecoder) return cb(); const sc = document.createElement("script"); sc.src = src + "?v=r149"; sc.onload = cb; sc.onerror = () => { GLB.st = 3; }; document.head.appendChild(sc); };
    add("meshopt_decoder.js", () => add("gltfloader.js", () => { try{
      const ld = new window.GLTFLoader(); ld.setMeshoptDecoder(window.MeshoptDecoder);
      ld.load("models/juniper.glb", g => { const sc = g.scene;
        /* rodas normais (não as desportivas), sem spoiler e sem o habitáculo (não se vê pelos vidros escuros e poupa triângulos) */
        const drop = []; sc.traverse(o => { if(/^(wheel_sport|performance_spoiler|cabin|seat|steering)$/.test(o.name)) drop.push(o); }); drop.forEach(o => o.parent && o.parent.remove(o));
        /* v764: o modelo não entra no mapa de sombras (eram mais 300 mil triângulos desenhados de novo em cada imagem) — a sombra do carro é a mancha suave por baixo */
        sc.traverse(o => { if(o.isMesh){ o.castShadow = false; o.receiveShadow = false; } });
        GLB.scene = sc; GLB.st = 2; carKey = ""; try{ LZ.log("vista 3D: Model Y 3D carregado", {}); }catch(e){} },
        undefined, () => { GLB.st = 3; try{ LZ.log("vista 3D: Model Y 3D falhou", {}); }catch(e){} });
    }catch(e){ GLB.st = 3; } })); };
  const buildCar = () => {
    const shp = cfg.carShape || "tesla", key = shp + (cfg.carColor || "") + thName + GLB.st; if(key === carKey) return; carKey = key; disposeGroup(carG);
    if(shp === "tesla" && GLB.st === 0 && cfg.fsdGlb !== false) loadGLB();
    if(shp === "tesla" && GLB.st === 2 && GLB.scene){
      const env = ENV[thName] || null, color = PAINT[cfg.carColor || "branco"] || PAINT.branco;
      const sh = new T.Mesh(new T.PlaneGeometry(3.0, 5.8), new T.MeshBasicMaterial({map:shadowTex, transparent:true, depthWrite:false, opacity:thName === "day" ? .7 : .9})); sh.material.__own = 1; sh.rotation.x = -Math.PI / 2; sh.position.y = .03; carG.add(sh);
      const car = GLB.scene.clone(true);
      car.traverse(o => { if(!o.isMesh) return; o.userData.keepGeo = true; const ms = Array.isArray(o.material) ? o.material : [o.material];
        o.material = ms.map(m => { const c = m.clone(); c.__own = 1; c.envMap = env; c.envMapIntensity = /glass/.test(m.name) ? 1.6 : 1.1;
          if(/glass/.test(m.name)){ c.color = new T.Color(0x0a1016); if("transmission" in c) c.transmission = 0; c.opacity = Math.max(c.opacity || 1, .85); c.roughness = .03; c.metalness = .25; }
          if(m.name === "exterior_paint"){ c.color = new T.Color(color); if("clearcoat" in c){ c.clearcoat = 1; c.clearcoatRoughness = .05; } c.metalness = .55; c.roughness = .26; }
          if(/taillight_led/.test(m.name) && "emissiveIntensity" in c) c.emissiveIntensity = thName === "night" ? 3 : 1.2;
          if(/headlight_led|signature_led/.test(m.name) && "emissiveIntensity" in c) c.emissiveIntensity = thName === "night" ? 3 : 1;
          return c; });
        if(o.material.length === 1) o.material = o.material[0]; });
      carG.add(car);
      if(thName === "night"){ const tl = new T.PointLight(0xff2033, .5, 5, 2); tl.position.set(0, .9, 2.9); carG.add(tl); }
      return; }
    const color = PAINT[cfg.carColor || "branco"] || PAINT.branco, env = ENV[thName] || null;
    const sh = new T.Mesh(new T.PlaneGeometry(3.2, 6.0), new T.MeshBasicMaterial({map:shadowTex, transparent:true, depthWrite:false, opacity:thName === "day" ? .75 : .95})); sh.material.__own = 1; sh.rotation.x = -Math.PI / 2; sh.position.y = .11; carG.add(sh);
    if(shp === "arrow" || shp === "dot"){
      const m = new T.MeshStandardMaterial({color, emissive:color, emissiveIntensity:.35, roughness:.4}); m.__own = 1;
      const s = new T.Shape(); if(shp === "arrow"){ s.moveTo(0, 2.6); s.lineTo(1.8, -2.2); s.lineTo(0, -1.2); s.lineTo(-1.8, -2.2); s.closePath(); }
      const g = shp === "arrow" ? new T.ExtrudeGeometry(s, {depth:.35, bevelEnabled:true, bevelSize:.08, bevelThickness:.08}) : new T.CylinderGeometry(1.2, 1.2, .4, 32);
      const a = new T.Mesh(g, m); if(shp === "arrow"){ a.rotation.x = -Math.PI / 2; a.position.y = .5; } else a.position.y = .4; a.castShadow = true; carG.add(a); return; }
    const k = KIT[shp] || KIT.tesla;
    const paint = new T.MeshPhysicalMaterial({color, metalness:.6, roughness:.25, clearcoat:1, clearcoatRoughness:.05, envMap:env, envMapIntensity:1.25}); paint.__own = 1;
    const glass = new T.MeshPhysicalMaterial({color:0x06090d, metalness:.3, roughness:.04, clearcoat:1, envMap:env, envMapIntensity:1.8}); glass.__own = 1;
    const black = new T.MeshStandardMaterial({color:0x0d0f12, roughness:.55, metalness:.2}); black.__own = 1;
    const holder = new T.Group();
    const bw = k.W - .36, body = new T.ExtrudeGeometry(bodyShape(k), {depth:bw, bevelEnabled:true, bevelThickness:.18, bevelSize:.18, bevelSegments:6, curveSegments:14}); body.translate(0, 0, -bw / 2);
    const bm = new T.Mesh(body, paint); bm.castShadow = true; bm.receiveShadow = true; holder.add(bm);
    const gw = k.gw - .2, gl = new T.ExtrudeGeometry(glassShape(k), {depth:gw, bevelEnabled:true, bevelThickness:.1, bevelSize:.1, bevelSegments:5, curveSegments:12}); gl.translate(0, 0, -gw / 2);
    const gm = new T.Mesh(gl, glass); gm.castShadow = true; holder.add(gm);
    const strip = new T.Mesh(new T.BoxGeometry(k.wsx + k.L / 2 - .7, .045, k.gw + .02), black); strip.position.set((k.wsx - k.L / 2 + .7) / 2, k.belt + .03, 0); holder.add(strip);
    for(const sz of [-1, 1]){ const sk = new T.Mesh(new T.BoxGeometry(k.L - 1.7, .16, .06), black); sk.position.set(0, .36, sz * (k.W / 2 - .02)); holder.add(sk);
      for(const sx of [-1, 1]){ const arch = new T.Mesh(new T.TorusGeometry(k.wr + .06, .055, 6, 18, Math.PI), black); arch.position.set(sx * k.wb, k.wr, sz * (k.W / 2 - .02)); holder.add(arch); } }
    for(const sz of [-1, 1]){ const mr = new T.Mesh(new T.BoxGeometry(.22, .12, .2), paint); mr.position.set(k.wsx - .2, k.belt + .1, sz * (k.gw / 2 + .12)); mr.castShadow = true; holder.add(mr); }
    const tire = new T.MeshStandardMaterial({color:0x0a0b0d, roughness:.9}); tire.__own = 1;
    const rim = new T.MeshStandardMaterial({color:0x9ea6ae, metalness:.95, roughness:.22, envMap:env}); rim.__own = 1;
    const rimDark = new T.MeshStandardMaterial({color:0x2a2f35, metalness:.8, roughness:.35, envMap:env}); rimDark.__own = 1;
    for(const sx of [-1, 1]) for(const sz of [-1, 1]){
      const w = new T.Mesh(new T.CylinderGeometry(k.wr, k.wr, .27, 32), tire); w.rotation.x = Math.PI / 2; w.position.set(sx * k.wb, k.wr, sz * (k.W / 2 - .14)); w.castShadow = true; holder.add(w);
      const hub = new T.Group(); hub.position.set(sx * k.wb, k.wr, sz * (k.W / 2 - .005));
      const disc = new T.Mesh(new T.CylinderGeometry(k.wr * .7, k.wr * .7, .02, 28), rimDark); disc.rotation.x = Math.PI / 2; hub.add(disc);
      for(let i = 0; i < 5; i++){ const sp = new T.Mesh(new T.BoxGeometry(.07, k.wr * 1.25, .03), rim); sp.rotation.z = i / 5 * Math.PI * 2; sp.position.z = sz * .012; hub.add(sp); }
      const cap = new T.Mesh(new T.CylinderGeometry(.06, .06, .04, 12), rim); cap.rotation.x = Math.PI / 2; hub.add(cap); holder.add(hub); }
    const L2 = k.L / 2, tz = k.W / 2 - .2;
    const red = new T.MeshBasicMaterial({color:0xff1f33}); red.__own = 1;
    const tb = new T.Mesh(new T.BoxGeometry(.04, .06, k.W - .5), red); tb.position.set(-L2 - .03, .9, 0); holder.add(tb);
    for(const sz of [-1, 1]){ const c = new T.Mesh(new T.BoxGeometry(.3, .07, .05), red); c.position.set(-L2 + .1, .9, sz * tz); c.rotation.y = sz * .45; holder.add(c); }
    if(thName === "night"){ const tl = new T.PointLight(0xff2033, 1.2, 6, 2); tl.position.set(-L2 - .4, .9, 0); holder.add(tl); }
    const white = new T.MeshBasicMaterial({color:0xeef6ff}); white.__own = 1;
    for(const sz of [-1, 1]){ const hl = new T.Mesh(new T.BoxGeometry(.05, .05, .5), white); hl.position.set(L2 - .04, .8, sz * (k.W / 2 - .38)); hl.rotation.y = sz * -.25; holder.add(hl); }
    holder.rotation.y = Math.PI / 2;   /* frente para −Z */
    carG.add(holder);
  };

  /* ---------- alertas e radares ---------- */
  const alertsG = new T.Group(); scene.add(alertsG); const spriteCache = {};
  const sprite = (ico, col, sub) => { const k = ico + col + (sub || ""); if(spriteCache[k]) return spriteCache[k];
    const t = tex(128, 160, (g) => { g.fillStyle = "rgba(12,17,26,.92)"; g.strokeStyle = col; g.lineWidth = 7; g.beginPath(); g.arc(64, 64, 54, 0, 7); g.fill(); g.stroke();
      g.font = "64px system-ui,'Noto Color Emoji',sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(ico, 64, 68);
      if(sub){ g.fillStyle = col; g.fillRect(34, 124, 60, 30); g.fillStyle = "#111"; g.font = "700 24px system-ui"; g.fillText(sub, 64, 140); } });
    return spriteCache[k] = new T.SpriteMaterial({map:t, depthTest:false, transparent:true}); };
  let alertSig = "";
  const buildAlerts = () => {
    /* v765: só refaz os marcadores quando os alertas à volta mudam (antes refazia tudo de 2 em 2 s) */
    try{ const car = carG.position, L = []; (window.__TR && window.__TR.alerts || []).forEach(a => L.push(a.lat.toFixed(5) + a.lon.toFixed(5) + (a.ico || "") + (a.bad ? 1 : 0)));
      if(cfg.radarOn && typeof RD !== "undefined") (RD.cams || []).forEach(c => L.push(c.lat.toFixed(5) + c.lon.toFixed(5) + (c.max || "")));
      const sg = L.join("|") + "#" + (O ? O.lat.toFixed(4) + O.lon.toFixed(4) : "") + (demReady ? 1 : 0) + "#" + Math.round(car.x / 150) + "," + Math.round(car.z / 150);
      if(sg === alertSig) return; alertSig = sg; }catch(e){}
    while(alertsG.children.length){ const o = alertsG.children.pop(); if(o.geometry && !o.isSprite) o.geometry.dispose(); if(o.material && o.material.__own) o.material.dispose(); } if(!O) return;
    const items = []; try{ (window.__TR && window.__TR.alerts || []).forEach(a => items.push({lat:a.lat, lon:a.lon, ico:a.ico || "⚠️", col:a.bad ? "#ff5252" : "#ffd54f"})); }catch(e){}
    try{ if(cfg.radarOn && typeof RD !== "undefined") (RD.cams || []).forEach(c => items.push({lat:c.lat, lon:c.lon, ico:"📷", col:"#ffb74d", sub:c.max ? String(c.max) : ""})); }catch(e){}
    const car = carG.position;
    items.map(it => ({it, x:X(it.lon), z:Z(it.lat)})).filter(o => Math.hypot(o.x - car.x, o.z - car.z) < 700).slice(0, 40).forEach(({it, x, z}) => {
      const ey = elevXZ(x, z); const s = new T.Sprite(sprite(it.ico, it.col, it.sub)); s.position.set(x, 6.2 + ey, z); s.scale.set(4.2, 5.25, 1); s.renderOrder = 10; alertsG.add(s);
      const r = new T.Mesh(new T.RingGeometry(2.6, 3.2, 40), new T.MeshBasicMaterial({color:new T.Color(it.col), transparent:true, opacity:.85, side:T.DoubleSide})); r.material.__own = 1; r.rotation.x = -Math.PI / 2; r.position.set(x, .16 + ey, z); alertsG.add(r);
      const pl = new T.Mesh(new T.CylinderGeometry(.05, .05, 4.2, 6), new T.MeshBasicMaterial({color:new T.Color(it.col), transparent:true, opacity:.6})); pl.material.__own = 1; pl.position.set(x, 2.1 + ey, z); alertsG.add(pl); }); };

  /* ---------- câmara, zoom, rotação manual e tema ---------- */
  let zoom = Math.max(.4, Math.min(3, +cfg.fsdZoom || 1)), yawOff = 0, yawT = 0, headS = null, posS = null;
  const setZoom = z => { zoom = Math.max(.4, Math.min(3, z)); cfg.fsdZoom = +zoom.toFixed(2); try{ saveCfg(); }catch(e){} };
  const stEl = document.createElement("div"); stEl.id = "fsdStat"; stEl.style.cssText = "position:absolute;left:50%;top:38%;transform:translateX(-50%);z-index:955;pointer-events:none;padding:8px 14px;border-radius:12px;background:rgba(10,14,20,.72);color:#cfe3ff;font:600 14px system-ui;max-width:80%;text-align:center;display:none"; let stTick = 0;
  const ui = document.createElement("div"); ui.id = "fsdZoomUi";
  ui.innerHTML = '<button type="button" data-z="in" aria-label="Aproximar">+</button><button type="button" data-z="out" aria-label="Afastar">−</button><button type="button" data-z="top" aria-label="Vista de cima">⤒</button><button type="button" data-z="theme" aria-label="Dia ou noite">🌓</button><button type="button" data-z="relief" aria-label="Relevo">⛰</button>'; box.appendChild(ui); box.appendChild(stEl);
  ui.onclick = e => { const b = e.target.closest("button"); if(!b) return; const z = b.dataset.z;
    if(z === "in") setZoom(zoom / 1.3); else if(z === "out") setZoom(zoom * 1.3); else if(z === "top") setZoom(zoom > 2 ? 1 : 2.8);
    else if(z === "relief"){ DEM.on = !DEM.on; cfg.fsdRelief = DEM.on; try{ saveCfg(); toast(DEM.on ? "⛰ Relevo ligado" : "Relevo desligado (chão plano)"); }catch(x){} O = null; }
    else if(z === "theme"){ const o = ["auto", "day", "night"]; cfg.fsdTheme = o[(o.indexOf(cfg.fsdTheme || "auto") + 1) % 3]; try{ saveCfg(); toast({auto:"🌓 Dia/noite automático", day:"☀️ Vista diurna", night:"🌙 Vista noturna"}[cfg.fsdTheme]); }catch(x){} thName = ""; applyTheme(); } };
  cv.addEventListener("wheel", e => { e.preventDefault(); setZoom(zoom * (e.deltaY > 0 ? 1.12 : 1 / 1.12)); }, {passive:false});
  const ptr = new Map(); let pinch0 = 0, z0 = 1, drag = null;
  cv.addEventListener("pointerdown", e => { ptr.set(e.pointerId, [e.clientX, e.clientY]); try{ cv.setPointerCapture(e.pointerId); }catch(x){}
    if(ptr.size === 2){ const [a, b] = [...ptr.values()]; pinch0 = Math.hypot(a[0] - b[0], a[1] - b[1]); z0 = zoom; drag = null; } else drag = {x:e.clientX, y0:yawOff}; });
  cv.addEventListener("pointermove", e => { if(!ptr.has(e.pointerId)) return; ptr.set(e.pointerId, [e.clientX, e.clientY]);
    if(ptr.size === 2 && pinch0){ const [a, b] = [...ptr.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]); setZoom(z0 * pinch0 / Math.max(20, d)); }
    else if(drag){ yawOff = drag.y0 + (e.clientX - drag.x) * .35; yawT = performance.now(); } });
  const up = e => { ptr.delete(e.pointerId); if(ptr.size < 2) pinch0 = 0; if(!ptr.size) drag = null; };
  cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);

  /* rumo do percurso no ponto onde o carro está (mais estável do que o rumo do GPS) */
  const routeAt = ss => { const c = nv.r.cum, P = nv.r.pts; ss = Math.max(0, Math.min(nv.r.total, ss)); let lo = 0, hi = c.length - 1; while(hi - lo > 1){ const m = (lo + hi) >> 1; if(c[m] < ss) lo = m; else hi = m; } const t = c[hi] > c[lo] ? (ss - c[lo]) / (c[hi] - c[lo]) : 0; return [P[lo][0] + (P[hi][0] - P[lo][0]) * t, P[lo][1] + (P[hi][1] - P[lo][1]) * t]; };

  /* ---------- ciclo ---------- */
  const active = () => (cfg.nvMapSrc || "osm") === "fsd" && typeof nv !== "undefined" && !!nv.r && !!nv.active && !window.__ckPerc && typeof nvCarMk !== "undefined" && nvCarMk && nvCarMk.getLatLng;
  let last = 0, alertsTick = 0, themeTick = 0;
  /* qualidade automática: se a imagem ficar lenta, tira primeiro as sombras, depois a nitidez; volta a pôr quando houver folga */
  const Q = {lvl:+cfg.fsdQ || 0, ema:33, t:0};
  const applyQ = () => { R.shadowMap.enabled = Q.lvl < 1; sun.castShadow = Q.lvl < 1; R.setPixelRatio(Q.lvl >= 2 ? .75 : Math.min(lowEnd ? 1 : 1.5, window.devicePixelRatio || 1));
    scene.traverse(o => { if(o.material){ const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach(m => m.needsUpdate = true); } }); cv.width = 0; };
  applyQ();
  const qTick = (dt, t) => { Q.ema = Q.ema * .92 + dt * .08; if(t - Q.t < 4000) return;
    if(Q.ema > 48 && Q.lvl < 2){ Q.lvl++; Q.t = t; applyQ(); try{ LZ.log("vista 3D: qualidade baixada", {nivel:Q.lvl, ms:Math.round(Q.ema)}); }catch(e){} }
    else if(Q.ema < 26 && Q.lvl > 0 && t - Q.t > 20000){ Q.lvl--; Q.t = t; applyQ(); } };
  const frame = t => {
    requestAnimationFrame(frame);
    const on = active(); document.body.classList.toggle("fsd3d", on); window.__fsd3dOK = on; if(cv.style.display !== (on ? "block" : "none")) cv.style.display = on ? "block" : "none"; if(!on) return;
    if(t - last < 33) return; const dt = last ? t - last : 33; last = t; qTick(Math.min(200, dt), t);
    if(t - themeTick > 5000 || !TH){ themeTick = t; applyTheme(); duskMix(); }
    if(t - stTick > 1000){ stTick = t; const D = window.__fsdData || {}, none = !(D.roads && D.roads.length) && !(D.bld && D.bld.length);
      const msg = !none ? "" : D.st === "fail" ? "Sem ruas nem edifícios: o servidor do mapa não respondeu — a tentar de novo" : D.st === "load" ? "A carregar ruas e edifícios…" : D.st === "ok" ? "Sem ruas nem edifícios no mapa aqui" : "À espera da posição para carregar o mapa…";
      if(stEl.textContent !== msg){ stEl.textContent = msg; stEl.style.display = msg ? "" : "none"; } }
    const W = box.clientWidth, H = document.body.classList.contains("nvFull") ? box.clientHeight : box.clientHeight - 66; if(W < 50 || H < 50) return;
    if(cv.width !== Math.round(W * R.getPixelRatio()) || cv.height !== Math.round(H * R.getPixelRatio())){ R.setSize(W, H, false); cv.style.width = W + "px"; cv.style.height = H + "px"; cam.aspect = W / H; cam.updateProjectionMatrix(); }
    const ll = nvCarMk.getLatLng(); if(!ll) return;
    if(!O || Math.hypot(X(ll.lng), Z(ll.lat)) > 1200){ setOrigin(ll.lat, ll.lng); demReady = false; if(terrainMesh){ scene.remove(terrainMesh); terrainMesh.geometry.dispose(); terrainMesh = null; ground.visible = true; }
      if(DEM.on){ const o0 = O; needTiles(ll.lat, ll.lng).then(() => { if(O !== o0) return; const e = elevLL(o0.lat, o0.lon); if(e == null) return; E0 = e; demReady = true; buildTerrain(); worldT = -1; routeR = null; try{ LZ.log("vista 3D: relevo", {alt:Math.round(e)}); }catch(x){} }); } }
    const D = window.__fsdData; if(D && (D.t !== worldT || worldO !== O)) buildWorld();
    if(nv.r !== routeR || routeO !== O) buildRoute();
    buildCar();
    if(t - alertsTick > 2000){ alertsTick = t; buildAlerts(); }
    /* posição: no percurso, na faixa da direita; rumo: o do percurso nesse ponto */
    let cx = X(ll.lng), cz = Z(ll.lat), h = window.__nvHead ? window.__nvHead() : 0, onRoute = false, s0 = 0;
    try{ const pr = nvProject(ll.lat, ll.lng); if(pr){ s0 = pr.s; if(pr.d < 30){ const a = routeAt(pr.s - 6), b = routeAt(pr.s + 10), c = routeAt(pr.s);
        const dx0 = X(b[1]) - X(a[1]), dz0 = Z(b[0]) - Z(a[0]), n = Math.hypot(dx0, dz0);
        if(n > .5){ const dx = dx0 / n, dz = dz0 / n; h = Math.atan2(dx, -dz) / rad; cx = X(c[1]) - dz * LANE; cz = Z(c[0]) + dx * LANE; onRoute = true; } } } }catch(e){}
    if(posS == null || Math.hypot(posS[0] - cx, posS[1] - cz) > 40) posS = [cx, cz]; else { posS[0] += (cx - posS[0]) * .35; posS[1] += (cz - posS[1]) * .35; }
    if(headS == null) headS = h; headS += (((h - headS) % 360 + 540) % 360 - 180) * (onRoute ? .2 : .1);
    const ey = elevXZ(posS[0], posS[1]); carG.position.set(posS[0], ey, posS[1]); carG.rotation.y = -headS * rad;
    /* inclina o carro com a subida/descida */ if(demReady && DEM.on){ const f1 = elevXZ(posS[0] + Math.sin(headS * rad) * 2.4, posS[1] - Math.cos(headS * rad) * 2.4), f0 = elevXZ(posS[0] - Math.sin(headS * rad) * 2.4, posS[1] + Math.cos(headS * rad) * 2.4); carG.children.forEach(ch => { if(ch.type === "Group") ch.rotation.z = 0; }); carG.rotation.order = "YXZ"; carG.rotation.x = Math.atan2(f1 - f0, 4.8); }
    /* próxima manobra */
    const nx = (nv.r.steps || []).find(st => st.at > s0 + 8 && (!st.maneuver || st.maneuver.type !== "depart"));
    if(nx && nx.at - s0 < 800){ const q = routeAt(nx.at); ring.visible = true; ring.position.set(X(q[1]), .16 + elevXZ(X(q[1]), Z(q[0])), Z(q[0])); const kk = 1 + .08 * Math.sin(t / 250); ring.scale.set(kk, kk, kk); } else ring.visible = false;
    /* câmara de perseguição; a rotação manual volta sozinha ao fim de 6 s */
    if(!drag && performance.now() - yawT > 6000) yawOff *= .92;
    const a = (headS + yawOff) * rad, fx = Math.sin(a), fz = -Math.cos(a), dist = 15 * zoom, hgt = 6.8 * zoom + (zoom > 2 ? (zoom - 2) * 24 : 0);
    const px = posS[0], pz = posS[1];
    const cy0 = elevXZ(px, pz), la = elevXZ(px + fx * 22, pz + fz * 22), behind = elevXZ(px - fx * dist, pz - fz * dist);
    cam.position.set(px - fx * dist, Math.max(cy0, behind) + hgt, pz - fz * dist); cam.lookAt(px + fx * 22, la, pz + fz * 22);
    const fz2 = Math.max(1, zoom * .8); scene.fog.near = 150 * fz2; scene.fog.far = (thName === "day" ? 900 : 720) * fz2;
    skyDome.position.copy(cam.position);
    sunDir(); sun.position.set(px + SD[0] * 160, cy0 + SD[1] * 160, pz + SD[2] * 160); sun.target.position.set(px, cy0, pz);
    headL.position.set(px + fx * 2.2, cy0 + 1.0, pz + fz * 2.2); headL.target.position.set(px + fx * 30, la, pz + fz * 30);
    if(grid){ grid.visible = !(demReady && DEM.on); grid.position.x = Math.round(px / 20) * 20; grid.position.z = Math.round(pz / 20) * 20; }
    R.render(scene, cam);
  };
  requestAnimationFrame(frame);
  try{ LZ.log("vista 3D: WebGL ativo", {fraco:lowEnd}); }catch(e){}
})();
