# Model Y 2025 «Juniper» (models/juniper.glb)

- Autor do modelo: BloxBloger — https://sketchfab.com/BloxBloger
- Original: «2025 Tesla Model Y» — https://sketchfab.com/3d-models/2025-tesla-model-y-619601e7800d418da5922c4fa7833f74
- Licença: Creative Commons Atribuição-NãoComercial 4.0 (CC BY-NC 4.0) — https://creativecommons.org/licenses/by-nc/4.0/
- Ficheiro preparado pelo projeto «Tesla Studio» (aditano, https://github.com/aditano/tesla-studio):
  eixos em metros (+Y para cima, −Z para a frente), comprimento ajustado a 4,794 m pelo manual do Model Y,
  materiais físicos (pintura, vidro, luzes, pneus) e compressão meshopt sem perdas.
- No Cockpit: usado sem alterações ao ficheiro; a cor da pintura e a intensidade das luzes são mudadas ao desenhar.
- Uso pessoal, sem fins comerciais, como a licença exige. «Tesla» e o desenho do veículo pertencem aos respetivos donos.

# Leitores (gltfloader.js, meshopt_decoder.js)

- GLTFLoader do three.js r149 (licença MIT) e descodificador meshoptimizer (licença MIT, Arseny Kapoulkine),
  convertidos para script clássico pelo Cockpit.

juniper-m.glb: versão simplificada do juniper.glb (sem interior, superfícies mantidas lisas) usada na vista 3D normal, mesma licença.

juniper-leve.glb: versão simplificada do juniper.glb feita pelo Cockpit para a vista foto-realista (peças juntas por material e
menos triângulos: 307 mil → 42 mil; na app, a cor da pintura é a escolhida nas definições). Mesmo autor e mesma licença (CC BY-NC 4.0).

tex/*.webp: texturas geradas por código para o Cockpit (sem imagens de terceiros).

# Model Y 2023 com jantes pretas (models/modely2023.glb e, com portas e malas separadas, models/modely2023-portas.glb)

- Autor do modelo: tonielpro520 (Sketchfab)
- Original: «2021 Tesla Model Y» — https://sketchfab.com/3d-models/2021-tesla-model-y-59e2ead369984b1a85c800ff6cf6789d
- Licença: Creative Commons Atribuição 4.0 (CC BY 4.0) — https://creativecommons.org/licenses/by/4.0/
- Partiu da versão preparada em https://github.com/unclestev/explorer3D (medidas acertadas, emblemas retirados).
- Alterações do Cockpit: menos triângulos (134 mil → 78 mil, sem estragar o brilho da pintura), fitas escuras nas folgas entre painéis, frente virada para −Z, peças com os nomes
  do outro modelo, jantes pretas e materiais mudados ao desenhar. «Tesla» e o desenho do veículo pertencem aos respetivos donos.
