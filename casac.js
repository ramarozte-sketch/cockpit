/* v951: terceira moradia à medida: casa térrea (um só piso) branca com faixa e aros verdes, telhado de telha de quatro águas,
   varanda baixa com gradeamento simples de tubo, poço redondo caiado, anexo rústico ao lado e vedação de rede com esticadores brancos,
   desenhada a partir de fotografias. Sem morada, número nem coordenadas: o sítio fica só nas definições de quem a usa (cfg.casa3dC).
   Metros: u = ao longo da frente (para a direita de quem está na rua), v = do fundo para a rua, y = altura */
(function(){
  const BR = [1.26, 1.26, 1.25], VD = [.56, .7, .52], CIN = [.56, .56, .58], ANT = [.42, .36, .3], FER = [1, 1, 1], BRI = [1.5, 1.54, 1.6], TEL = [1.05, 1, .98], MAD = [.55, .42, .28], VEL = [.72, .5, .38];
  const L = 12.8, D = 8.6, Y0 = 2.95, YR = 4.35, R0 = 4.3, R1 = 8.5, VR = D / 2, T0 = D + .25, T1 = D + 1.65, SK = .62;
  const RUA = [[-5, T1 + 7.3], [17.3, T1 + 7.3]], FUNDO = [[17.3, -4], [-5, -4]];
  const faz = A => { const n = A.noite, f4 = (k, t, a, b, c, d, N, uv) => { A.tint(t); A.quad(k, a, b, c, d, uv || [[0, 0], [1, 0], [1, 1], [0, 1]], N); };
    const chapa = (k, t, u0, u1, v0, v1, y, up, s = 2) => f4(k, t, [u0, v0, y], [u1, v0, y], [u1, v1, y], [u0, v1, y], [0, 0, up], [[u0 / s, v0 / s], [u1 / s, v0 / s], [u1 / s, v1 / s], [u0 / s, v1 / s]]);
    const caixa = (k, t, u0, u1, v0, v1, y0, y1, s = 2, fundo) => { const q = (a, b, N) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); f4(k, t, [...a, y0], [...b, y0], [...b, y1], [...a, y1], N, [[0, y0 / s], [l / s, y0 / s], [l / s, y1 / s], [0, y1 / s]]); }; q([u0, v1], [u1, v1], [0, 1, 0]); q([u1, v0], [u0, v0], [0, -1, 0]); q([u0, v0], [u0, v1], [-1, 0, 0]); q([u1, v1], [u1, v0], [1, 0, 0]); chapa(k, t, u0, u1, v0, v1, y1, 1, s); if(fundo) chapa(k, t, u0, u1, v0, v1, y0, -1, s); };
    const frente = (k, t, u0, u1, y0, y1, v, H = [], s = 4) => { const X = [...new Set([u0, u1, ...H.flatMap(h => [h[0], h[1]])])].sort((a, b) => a - b), p = (a, b, c, d) => { if(b - a > .005 && d - c > .005) f4(k, t, [a, v, c], [b, v, c], [b, v, d], [a, v, d], [0, 1, 0], [[a / s, c / s], [b / s, c / s], [b / s, d / s], [a / s, d / s]]); }; for(let i = 1; i < X.length; i++){ let y = y0; H.filter(h => h[0] < X[i] - .001 && h[1] > X[i - 1] + .001).sort((a, b) => a[2] - b[2]).forEach(h => { p(X[i - 1], X[i], y, h[2]); y = h[3]; }); p(X[i - 1], X[i], y, y1); } };
    const tubo = (t, u, v, y0, y1, r = .045) => caixa("mreb", t, u - r, u + r, v - r, v + r, y0, y1, 1);
    /* varanda baixa com tubo simples (sem voluta), só dois varões */
    const rail = (a, b, y) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, x = (b[0] - a[0]) / l, z = (b[1] - a[1]) / l, N = [-z, x, 0]; tubo(FER, a[0], a[1], y, y + .78, .035); tubo(FER, b[0], b[1], y, y + .78, .035); [.4, .78].forEach(h => { const r = .022, q = (p, e) => [p[0] - N[0] * e, p[1] - N[1] * e]; f4("mreb", FER, [...q(a, -r), y + h - r], [...q(b, -r), y + h - r], [...q(b, -r), y + h + r], [...q(a, -r), y + h + r], N); }); };
    /* janela: aro verde, portadas de lâminas (opcional) */
    const jan = (u0, u1, y0, y1, v, o = {}) => { const e = .08; f4("mcal", VD, [u0, v, y0], [u0, v - e, y0], [u0, v - e, y1], [u0, v, y1], [1, 0, 0]); f4("mcal", VD, [u1, v, y0], [u1, v - e, y0], [u1, v - e, y1], [u1, v, y1], [-1, 0, 0]); chapa("mcal", VD, u0, u1, v - e, v, y1, -1); caixa("mreb", BRI, u0 - .05, u1 + .05, v - e, v + .03, y0 - .04, y0, 1, 1);
      const vidro = k => f4(k, null, [u0 + .04, v - e + .01, y0 + .04], [u1 - .04, v - e + .01, y0 + .04], [u1 - .04, v - e + .01, y1 - .04], [u0 + .04, v - e + .01, y1 - .04], [0, 1, 0]);
      if(o.est){ caixa("mreb", CIN, u0 - .02, u1 + .02, v + .005, v + .035, y0, y1, 1); const w = y1 - y0; for(let y = y0 + .04; y < y1 - .02; y += .1) f4("mreb", [CIN[0] * (y % .2 > .1 ? .92 : 1.08), CIN[1] * (y % .2 > .1 ? .92 : 1.08), CIN[2]], [u0, v + .012, y], [u1, v + .012, y], [u1, v + .012, Math.min(y1, y + .085)], [u0, v + .012, Math.min(y1, y + .085)], [0, 1, 0]); }
      else vidro(n ? "mvidL" : "mvid");
      if(o.porta){ caixa("mreb", ANT, u0 - .06, u0 + .02, v - .03, v + .03, y0 - .04, y1 + .07, 1); caixa("mreb", ANT, u1 - .02, u1 + .06, v - .03, v + .03, y0 - .04, y1 + .07, 1); caixa("mreb", ANT, u0 - .06, u1 + .06, v - .03, v + .03, y1 + .03, y1 + .1, 1, 1); f4("mreb", [.3, .26, .18], [(u0 + u1) / 2 - .02, v - e - .005, y0 + .3], [(u0 + u1) / 2 + .02, v - e - .005, y0 + .3], [(u0 + u1) / 2 + .02, v - e - .005, y0 + .6], [(u0 + u1) / 2 - .02, v - e - .005, y0 + .6], [0, 1, 0]); } };
    /* respiradouro cinza por cima da janela/porta */
    const vent = (u0, u1, y) => f4("mreb", [.55, .54, .5], [u0, T0 - .02, y], [u1, T0 - .02, y], [u1, T0 - .02, y + .08], [u0, T0 - .02, y + .08], [0, 1, 0]);
    A.ancora(true);
    /* ---- paredes, faixa verde no rodapé e esconsos ---- */
    const J1 = [1.3, 2.5, .9, 2.1], J2 = [3.6, 4.8, .9, 2.1], J3 = [7.9, 8.6, 1.3, 2.1], PO = [8.9, 10.1, 0, 2.3], J4 = [10.4, 11.6, .9, 2.1];
    frente("mcal", BR, 0, L, 0, Y0, T0, [J1, J2, J3, PO, J4]); frente("mcal", BR, 0, L, 0, Y0, 0, []); caixa("mcal", BR, 0, .02, 0, T0, 0, Y0, 2, 1); caixa("mcal", BR, L - .02, L, 0, T0, 0, Y0, 2, 1);
    chapa("mcal", VD, 0, L, 0, SK, 0, 1, 2); chapa("mcal", VD, 0, .02, 0, T0, SK, 1, 1); chapa("mcal", VD, L - .02, L, 0, T0, SK, 1, 1);
    jan(...J1, T0, {est:1}); jan(...J2, T0, {est:1}); jan(...J3, T0, {}); jan(...PO, T0, {porta:1}); jan(...J4, T0, {}); [J1, J2, J3, PO, J4].forEach(h => vent((h[0] + h[1]) / 2 - .22, (h[0] + h[1]) / 2 + .22, Y0 - .3));
    chapa("mlaj", [.9, .88, .82], 0, L, 0, T0, 0, -1, 2);
    /* ---- telhado de quatro águas (telha), com beirado de duas faixas brancas ---- */
    { const RA = [R0, VR, YR], RB = [R1, VR, YR], s = 2.6; f4("tile", TEL, [0, D, Y0], [L, D, Y0], [...RB], [...RA], [0, .45, .9], [[0, 0], [L / s, 0], [(R1 - R0) / 2 / s + .5, Math.hypot(D - VR, YR - Y0) / s], [-(R1 - R0) / 2 / s + .5, Math.hypot(D - VR, YR - Y0) / s]]);
      f4("tile", TEL, [L, 0, Y0], [0, 0, Y0], [...RA], [...RB], [0, -.45, .9], [[0, 0], [L / s, 0], [-(R1 - R0) / 2 / s + .5, Math.hypot(VR, YR - Y0) / s], [(R1 - R0) / 2 / s + .5, Math.hypot(VR, YR - Y0) / s]]);
      f4("tile", TEL, [0, D, Y0], [0, 0, Y0], [...RA], [...RA], [-.78, 0, .62]); f4("tile", TEL, [L, 0, Y0], [L, D, Y0], [...RB], [...RB], [.78, 0, .62]);
      [[0, D, 0, 1], [L, D, L, 1], [0, 0, 0, -1], [L, 0, L, -1]].forEach(([u0, v0, u1, s2]) => { caixa("mreb", BRI, Math.min(u0, u1) - .06, Math.max(u0, u1) + .06, v0 - .14 * s2, v0 + .02 * s2, Y0 + .14, Y0 + .26, 1, 1); caixa("mreb", BR, Math.min(u0, u1) - .1, Math.max(u0, u1) + .1, v0 - .2 * s2, v0 + .06 * s2, Y0 + .02, Y0 + .16, 1, 1); });
      tubo(ANT, (R0 + R1) / 2, VR, YR, YR + .5, .018); }
    /* ---- varanda/terraço baixo, escada à frente da porta, poço caiado ---- */
    { const u0 = .3, u1 = L - .3, S0 = PO[0] - .35, S1 = PO[1] + .35; chapa("mlaj", [.92, .9, .85], u0, u1, T0, T1, .42, 1, 1.4); caixa("mcal", VD, u0, u1, T0, T1, 0, .42, 1, 1);
      [[u0, S0], [S1, u1]].forEach(([a, b]) => { if(b - a > .05) rail([a, T1], [b, T1], .42); }); rail([u0, T0], [u0, T1], .42); rail([u1, T0], [u1, T1], .42);
      const K = 3; for(let i = 0; i < K; i++){ const y = .42 * (K - i) / K, v = T1 + i * .33; caixa("mcal", BR, S0, S1, v, v + .33, 0, y, 1.4); } }
    { const u = 6.8, v = T1 + .95, r = .5; { const M = 10; for(let i = 0; i < M; i++){ const a = i / M * 6.2832, b = (i + 1) / M * 6.2832; f4("mreb", BR, [u + Math.cos(a) * r, v + Math.sin(a) * r, 0], [u + Math.cos(b) * r, v + Math.sin(b) * r, 0], [u + Math.cos(b) * r, v + Math.sin(b) * r, .84], [u + Math.cos(a) * r, v + Math.sin(a) * r, .84], [Math.cos((a + b) / 2), Math.sin((a + b) / 2), 0]); } } chapa("mreb", BR, u - r, u + r, v - r, v + r, .84, 1, 1); chapa("mreb", MAD, u - r + .07, u + r - .07, v - r + .07, v + r - .07, .865, 1, .9); caixa("mreb", BR, u - r - .03, u + r + .03, v - r - .03, v + r + .03, .8, .86, 1, 1); }
    /* ---- anexo rústico, mais baixo e recuado, à esquerda da casa ---- */
    { const a0 = -4.2, a1 = -.5, b0 = 1.6, b1 = 6.1, h0 = 2.35, h1 = 2.85; caixa("mreb", VEL, a0, a1, b0, b1, 0, h0, 1.6, 1); f4("mreb", TEL, [a0 - .08, b0 - .08, h0], [a1 + .08, b0 - .08, h0], [a1 + .08, b1 + .08, h1], [a0 - .08, b1 + .08, h1], [0, -.2, .98], [[0, 0], [(a1 - a0) / 2, 0], [(a1 - a0) / 2, (b1 - b0) / 2], [0, (b1 - b0) / 2]]); caixa("mreb", [.25, .22, .18], a1 - 1.1, a1 - .4, b0 + .1, b0 + .13, 0, 1.9, 1, 1); }
    A.ancora(false);
    /* ---- quintal de terra batida/saibro e vedação de rede com esticadores brancos ---- */
    const re = (u, v) => A.recua(u, v), P = (u, dv = 0) => { const a = re(-5, T1 + 7.3), b = re(17.3, T1 + 7.3), t = (u + 5) / 22.3; return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t + dv]; };
    const ch = (k, t, u0, u1, v0, v1, s) => { for(let v = v0; v < v1; v += 1.1) for(let u = u0; u < u1; u += 1.6) f4(k, t, [u, v, .02], [Math.min(u1, u + 1.6), v, .02], [Math.min(u1, u + 1.6), Math.min(v1, v + 1.1), .02], [u, Math.min(v1, v + 1.1), .02], [0, 0, 1], [[u / s, v / s], [(u + 1.6) / s, v / s], [(u + 1.6) / s, (v + 1.1) / s], [u / s, (v + 1.1) / s]]); };
    ch("mreb", [.62, .5, .36], -5, L + 4.5, T1, T1 + 7.3, 2.2); chapa("mbet", [.72, .72, .72], L - 2.5, L + 2, T1 - .3, T1 + 3, .03, 1, 2.4);
    const vedPosto = (a, b, braco) => { const x = (b[0] - a[0]) / Math.hypot(b[0] - a[0], b[1] - a[1]) || 0, z = (b[1] - a[1]) / Math.hypot(b[0] - a[0], b[1] - a[1]) || 0; caixa("mcal", BR, a[0] - .08, a[0] + .08, a[1] - .08, a[1] + .08, 0, .35, 1, 1); if(braco) for(const s of [-1, 1]) tubo(BR, a[0] + x * .55 * s + z * .55 * s, a[1] + z * .55 * s - x * .55 * s, .34, .78, .045); };
    const vedacao = (a, b) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]), N = Math.max(1, Math.round(l / 2.2)); for(let i = 0; i <= N; i++){ const p = [a[0] + (b[0] - a[0]) * i / N, a[1] + (b[1] - a[1]) * i / N]; caixa("mcal", BR, p[0] - .07, p[0] + .07, p[1] - .07, p[1] + .07, 0, .32, 1, 1); tubo(FER, p[0], p[1], .3, .9, .018); } for(let h = .4; h <= .86; h += .23) f4("mreb", [.72, .72, .72], [...a, h], [...b, h], [...b, h + .01], [...a, h + .01], [0, 0, 1]); vedPosto(a, b, 1); vedPosto(b, a, 1); };
    [[-5, T1 + 7.3, 17.3, T1 + 7.3], [-5, -4, -5, T1 + 7.3], [17.3, -4, 17.3, T1 + 7.3]].forEach(([u0, v0, u1, v1]) => vedacao(re(u0, v0), re(u1, v1)));
    /* ---- videira ao longo da vedação lateral esquerda, em fiada ---- */
    for(let v = T1 + 1; v < T1 + 6.6; v += .85){ const p = re(-5, v); A.folhas(p[0] - 5, v, 0, .55, 0, .55, 1.15, [.5, .62, .32], 1); }
    A.tint(null); };
  window.__CASA3DC = {faz, alto:5, sombra:[[0, L, 0, D, Y0 + 1.6], [R0 - 1, R1 + 1, VR - 1, VR + 1, YR + .6]], rumo:null, centro:[L / 2, D / 2], nivel:[[-1, -2], [L + 1, -2], [L + 1, T1 + 1.5], [-1, T1 + 1.5]], base:[[0, 0], [L, 0], [L, D], [0, D]], lote:RUA.concat(FUNDO), relva:[], seixo:null};
})();
