/* Calderne, la page d'attente : le fond, derrière le titre (étape 2 de la carte #101, 27/11/2026).

   Les fonds essayés avec Alain :
   - « les-deux » (son idée du 27/11, le fond par défaut) : la brume et le fanal réunis. Au-dessus de
     l'eau, la nuit, la brume, l'île et sa tour, et de temps en temps l'autochenille qui monte vers la
     tour, phares allumés ; la ligne de l'eau juste au-dessus du titre ; en dessous, la mer de plus en
     plus sombre, et tout au fond le sous-marin, de profil, son fanal et ses particules dorées ;
   - « brume » : la nuit, la mer, des nappes de brume qui glissent ; au loin, sur un cap, une tour
     qu'on devine quand la brume s'éclaircit ;
   - « fanal » : sous l'eau, le noir, une seule lumière chaude qui passe lentement avec son faisceau,
     des particules qui scintillent dans sa lumière, l'ombre d'une coque ;
   - « carte » (écartée par Alain le 27/11, gardée pour l'instant) : une carte d'explorateur à l'encre
     pâle sur un vieux papier sombre, tracée à la plume, éclairée par une bougie qui vacille.
   Rien n'y est nommé ni expliqué.

   On choisit le fond par l'adresse : index.html#les-deux, #brume, #fanal ou #carte (ou ?fond=carte) ;
   sans rien, « les-deux ». ?instant=12 fige le fond à cet instant, en secondes (les essais, les captures).

   La brume et le fanal se calculent sur la carte graphique (WebGL), en plus petit que l'écran (ils
   sont flous, ça ne se voit pas), 30 fois par seconde au plus, et s'arrêtent quand l'onglet est caché.
   Pour qui refuse les animations : une seule image, fixe. */
(function () {
  'use strict';

  var REGLAGES = {
    imagesParSeconde: 30,          // le fond bouge lentement : 30 images par seconde suffisent
    finesse: { brume: 0.5, fanal: 0.6, 'les-deux': 0.55 },   // la part de la taille de l'écran où le fond est calculé
    cycleChenille: 46,             // secondes entre deux passages de l'autochenille (« les deux »)
    premiereChenille: 6,           // elle passe la première fois quelques secondes après l'ouverture
    pixelsMax: 1100000,            // au plus, en pixels calculés (les très grands écrans)
    traverseeFanal: 75             // secondes pour que le fanal traverse l'écran
  };

  var conteneur = document.getElementById('fond');
  if (!conteneur) return;
  var reduit = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)').matches : false;
  var instant = lireInstant();
  var actuel = null;

  function lireInstant() {
    var m = /instant=([0-9.]+)/.exec(window.location.search || '');
    return m ? parseFloat(m[1]) : null;
  }

  function choisir() {
    var m = /(?:fond=|#)(les-deux|brume|fanal|carte)\b/.exec((window.location.search || '') + (window.location.hash || ''));
    return m ? m[1] : 'les-deux';
  }

  // La boîte du titre, pour assombrir le fond derrière lui.
  function boiteTitre() {
    var t = document.getElementById('titre');
    var r = t ? t.getBoundingClientRect() : { left: 0, top: 0, width: 0, height: 0 };
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, l: r.width / 2, h: r.height / 2 };
  }

  function lancer() {
    if (actuel) actuel.arreter();
    actuel = null;
    conteneur.innerHTML = '';
    var nom = choisir();
    document.documentElement.setAttribute('data-fond', nom);
    try {
      actuel = nom === 'carte' ? carte() : ombrage(nom);
    } catch (e) {
      if (window.console) console.warn('Calderne : le fond reste uni (' + e.message + ')');
    }
  }

  // ——— La brume et le fanal : un shader sur tout l'écran ———

  var COMMUN = [
    'precision highp float;',
    'uniform vec2 uTaille;      // le canevas, en pixels',
    'uniform float uTemps;      // secondes',
    'uniform vec4 uTitre;       // le titre : centre x, centre y (depuis le bas), demi-largeur, demi-hauteur',
    'float hasard(vec2 p) {',
    '  p = fract(p * vec2(123.34, 456.21));',
    '  p += dot(p, p + 45.32);',
    '  return fract(p.x * p.y);',
    '}',
    'float bruit(vec2 p) {',
    '  vec2 i = floor(p);',
    '  vec2 f = fract(p);',
    '  f = f * f * (3.0 - 2.0 * f);',
    '  return mix(mix(hasard(i), hasard(i + vec2(1.0, 0.0)), f.x),',
    '             mix(hasard(i + vec2(0.0, 1.0)), hasard(i + vec2(1.0, 1.0)), f.x), f.y);',
    '}',
    'float fbm(vec2 p) {',
    '  float s = 0.0;',
    '  float a = 0.5;',
    '  for (int i = 0; i < 5; i++) {',
    '    s += a * bruit(p);',
    '    p = p * 2.03 + vec2(17.1, 9.2);',
    '    a *= 0.5;',
    '  }',
    '  return s;',
    '}',
    // Deux formes simples : une capsule et une boîte arrondie (la distance à leur bord, négative dedans).
    'float capsule(vec2 p, vec2 a, vec2 b, float r) {',
    '  vec2 pa = p - a;',
    '  vec2 ba = b - a;',
    '  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);',
    '  return length(pa - ba * h) - r;',
    '}',
    'float boite(vec2 p, vec2 c, vec2 b, float r) {',
    '  vec2 q = abs(p - c) - b + r;',
    '  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;',
    '}',
    // Le sous-marin, strictement de profil et à l'horizontale, tourné vers la droite : la coque, la tourelle
    // au milieu, le gouvernail à l'arrière ; son fanal au nez, à l'origine.
    'float sousMarin(vec2 d) {',
    '  float s = capsule(d, vec2(-0.165, 0.0), vec2(-0.016, 0.0), 0.02);',
    '  s = min(s, boite(d, vec2(-0.09, 0.027), vec2(0.017, 0.012), 0.006));',
    '  s = min(s, boite(d, vec2(-0.19, 0.0), vec2(0.0045, 0.027), 0.003));',
    '  return s;',
    '}',
    // La lumière du fanal, vue depuis le point d : son halo, son faisceau droit devant, la distance devant lui.
    'vec3 fanalLumiere(vec2 d) {',
    '  vec2 dir = normalize(vec2(1.0, -0.035));',
    '  float halo = 0.55 * exp(-length(d) * 16.0) + 0.9 * exp(-length(d) * 60.0);',
    '  float avant = dot(d, dir);',
    '  float travers = abs(d.x * dir.y - d.y * dir.x) / (0.012 + max(avant, 0.0) * 0.3);',
    '  float faisceau = smoothstep(0.0, 0.03, avant) * exp(-travers * travers) * exp(-avant * 3.4);',
    '  return vec3(halo, faisceau, avant);',
    '}',
    // La neige des profondeurs : des particules en trois couches, qui scintillent (leur lumière vient d'ailleurs).
    'float neige(vec2 uv) {',
    '  float n = 0.0;',
    '  for (int i = 0; i < 3; i++) {',
    '    float fi = float(i);',
    '    vec2 p = uv * (34.0 + fi * 22.0) + vec2(uTemps * (0.25 + 0.15 * fi), uTemps * (0.12 + 0.05 * fi));',
    '    vec2 cel = floor(p);',
    '    vec2 f = fract(p) - 0.5;',
    '    float r = hasard(cel + fi * 7.31);',
    '    if (r > 0.6) {',
    '      vec2 o = vec2(hasard(cel + 1.37), hasard(cel + 2.71)) - 0.5;',
    '      float scint = 0.6 + 0.4 * sin(uTemps * (1.5 + 3.0 * r) + r * 40.0);',
    '      n += smoothstep(0.13 - fi * 0.02, 0.0, length(f - o * 0.6)) * (0.35 + 0.65 * r) * scint / (1.0 + fi * 0.6);',
    '    }',
    '  }',
    '  return n;',
    '}',
    // Le fond s'assombrit derrière le titre et sur les bords ; un grain très fin évite les marches du dégradé.
    'vec3 finir(vec3 c, vec2 frag, vec2 uv, float aspect) {',
    '  vec2 dt = (frag - uTitre.xy) / max(uTitre.zw * 1.35, vec2(1.0));',
    '  c *= 1.0 - 0.6 * exp(-dot(dt, dt));',
    '  vec2 v = (uv - vec2(0.5 * aspect, 0.5)) / vec2(aspect, 1.0);',
    '  c *= 1.0 - 0.45 * smoothstep(0.2, 0.75, length(v));',
    '  c += (hasard(frag + fract(uTemps * 7.13) * 91.0) - 0.5) * (1.5 / 255.0);',
    '  return c;',
    '}'
  ].join('\n');

  var SHADERS = {
    brume: [
      'void main() {',
      '  vec2 frag = gl_FragCoord.xy;',
      '  float aspect = uTaille.x / uTaille.y;',
      '  vec2 uv = frag / uTaille.y;            // y de 0 (bas) à 1 (haut), x de 0 à aspect',
      '  float px = 1.0 / uTaille.y;',
      '  float horizon = 0.36;',
      '  vec2 lune = vec2(aspect * (aspect < 1.0 ? 0.7 : 0.78), 0.84);',
      // Le ciel, presque noir, un peu plus clair vers l'horizon et sous la lune voilée.
      '  vec3 c = mix(vec3(0.045, 0.062, 0.088), vec3(0.016, 0.022, 0.034), smoothstep(horizon, 1.0, uv.y));',
      '  c += vec3(0.05, 0.062, 0.08) * exp(-length(uv - lune) * 3.2);',
      // Une bande de brume lointaine, sur l'horizon, que la lune éclaire un peu.
      '  float hz = (uv.y - horizon) / 0.035;',
      '  c += vec3(0.035, 0.045, 0.06) * exp(-hz * hz) * (0.6 + 0.4 * exp(-abs(uv.x - lune.x) * 1.5));',
      // La mer : sombre, avec de longs reflets qui tremblent sous la lune.
      '  if (uv.y < horizon) {',
      '    float y = horizon - uv.y;',
      '    float prof = y / horizon;',
      '    c = mix(vec3(0.028, 0.04, 0.058), vec3(0.008, 0.012, 0.019), pow(prof, 0.6));',
      // Les vagues vues de loin : des bandes longues et minces, plus serrées vers l'horizon.
      '    float z = 1.0 / (y + 0.02);',
      '    vec2 q = vec2((uv.x - lune.x) * z * 0.35 + uTemps * 0.03, z * 2.2 - uTemps * 0.5);',
      '    float vague = 0.65 * bruit(q) + 0.35 * bruit(q * vec2(2.3, 2.1) + 7.0);',
      '    float ecart = (uv.x - lune.x) * (1.6 + 3.0 * prof);',
      '    float reflet = smoothstep(0.55, 0.85, vague) * exp(-ecart * ecart);',
      '    c += vec3(0.1, 0.125, 0.16) * reflet * (1.0 - 0.7 * prof);',
      '  }',
      // Le cap et la tour, de simples silhouettes.
      '  float xt = aspect * (aspect < 1.0 ? 0.76 : 0.8);',
      '  float cap = horizon + 0.032 * smoothstep(xt - 0.3, xt - 0.03, uv.x) * (1.0 - smoothstep(xt + 0.04, xt + 0.24, uv.x))',
      '            + 0.004 * (bruit(vec2(uv.x * 60.0, 3.0)) - 0.5);',
      '  float terre = (1.0 - smoothstep(cap - px, cap + px, uv.y)) * smoothstep(horizon - 0.004, horizon, uv.y);',
      '  float base = horizon + 0.03;',
      '  float ht = 0.075;',
      '  float lt = 0.0095 * (1.0 - 0.18 * clamp((uv.y - base) / ht, 0.0, 1.0));',
      '  float dx = abs(uv.x - xt);',
      '  float tour = (1.0 - smoothstep(lt - px, lt + px, dx)) * step(base - 0.01, uv.y) * (1.0 - smoothstep(base + ht - px, base + ht + px, uv.y));',
      '  float creneau = step(0.45, fract((uv.x - xt) / 0.0055 + 0.5));',
      '  float couronne = (1.0 - smoothstep(0.0115 - px, 0.0115 + px, dx)) * step(base + ht - 0.004, uv.y)',
      '                 * (1.0 - smoothstep(base + ht + 0.007 - px, base + ht + 0.007 + px, uv.y))',
      '                 * mix(1.0, creneau, step(base + ht + 0.003, uv.y));',
      '  float silhouette = max(terre, max(tour, couronne));',
      '  c = mix(c, vec3(0.012, 0.016, 0.024), silhouette * 0.92);',
      // La brume : trois nappes qui glissent de gauche à droite, les plus proches plus vite et plus bas.
      '  float brume = 0.0;',
      '  for (int i = 0; i < 3; i++) {',
      '    float fi = float(i);',
      '    vec2 p = vec2(uv.x * (1.1 + fi * 0.5) - uTemps * (0.011 + 0.009 * fi), uv.y * (4.5 + fi * 1.5));',
      '    float n = fbm(p + vec2(fi * 13.7, fi * 3.1));',
      '    float centre = horizon + 0.045 - fi * 0.1;',
      '    float e = (uv.y - centre) / (0.1 + fi * 0.06);',
      '    float bande = exp(-e * e);',
      '    brume += smoothstep(0.32, 0.78, n) * bande * (0.55 + 0.2 * fi);',
      '  }',
      '  vec3 couleurBrume = vec3(0.27, 0.31, 0.37) + vec3(0.12, 0.135, 0.155) * exp(-length(uv - lune) * 1.4);',
      '  c = mix(c, couleurBrume, clamp(brume, 0.0, 0.9) * 0.6);',
      '  gl_FragColor = vec4(finir(c, frag, uv, aspect), 1.0);',
      '}'
    ].join('\n'),

    fanal: [
      'uniform vec3 uFanal;       // le fanal : x, y (en hauteurs d\'écran), et sa présence (0 hors de l\'écran)',
      'void main() {',
      '  vec2 frag = gl_FragCoord.xy;',
      '  float aspect = uTaille.x / uTaille.y;',
      '  vec2 uv = frag / uTaille.y;',
      '  float px = 1.0 / uTaille.y;',
      // L'eau des profondeurs : noire, à peine moins sombre vers la surface, très loin au-dessus.
      '  vec3 c = mix(vec3(0.003, 0.008, 0.013), vec3(0.016, 0.036, 0.052), pow(uv.y, 1.7));',
      '  c += vec3(0.008, 0.02, 0.026) * (fbm(vec2(uv.x * 2.0 + uTemps * 0.01, uv.y * 1.2 - uTemps * 0.006)) - 0.4) * uv.y;',
      // Le fanal : une lumière chaude, son halo, et son faisceau droit devant ; l'eau mange le rouge,
      // la lumière verdit en s'éloignant. Sur un écran en hauteur (téléphone), tout est plus petit.
      '  float k = min(1.0, aspect * 1.4);',
      '  vec2 d = (uv - uFanal.xy) / k;',
      '  vec3 lum = fanalLumiere(d) * vec3(uFanal.z, uFanal.z, 1.0);',
      '  vec3 chaud = vec3(1.0, 0.74, 0.42);',
      '  vec3 vert = vec3(0.22, 0.48, 0.5);',
      '  c += mix(chaud, vert, smoothstep(0.0, 0.5, lum.z)) * lum.y * 0.42 + chaud * lum.x * 0.55;',
      // Les particules ne brillent que dans sa lumière.
      '  c += vec3(0.95, 0.85, 0.7) * neige(uv) * (lum.y * 2.2 + lum.x * 1.2 + 0.035) * 0.55;',
      // La coque, de profil : une ombre, et son bord qui accroche un peu la lumière du fanal.
      '  float s = sousMarin(d) * k;',
      '  float coque = (1.0 - smoothstep(-px, 2.0 * px, s)) * uFanal.z;',
      '  float bord = (1.0 - smoothstep(0.0, 2.0 * px, abs(s))) * uFanal.z;',
      '  c = mix(c, vec3(0.003, 0.006, 0.009), coque * 0.94);',
      '  c += chaud * lum.x * 0.6 * bord;',
      '  gl_FragColor = vec4(finir(c, frag, uv, aspect), 1.0);',
      '}'
    ].join('\n'),

    // Les deux mondes : au-dessus de l'eau, la brume, l'île, la tour et l'autochenille ; la ligne de l'eau
    // juste au-dessus du titre ; en dessous, la mer de plus en plus sombre, et tout au fond le sous-marin.
    'les-deux': [
      'uniform vec3 uFanal;       // le fanal : x, y, présence',
      'uniform vec4 uIle;         // l\'île : x de son pied gauche, x de la tour, x de son pied droit, hauteur de la colline',
      'uniform vec2 uLigne;       // la ligne de l\'eau (y), la hauteur de la tour',
      'uniform vec4 uChenille;    // l\'autochenille : x, sens (1 vers la droite), présence, phares',
      // Le profil de la colline, sans ses aspérités (l'autochenille roule dessus).
      'float crete(float x) {',
      '  float monte = smoothstep(uIle.x, uIle.x + 0.65 * (uIle.y - uIle.x), x);',
      '  float descend = 1.0 - smoothstep(uIle.y + 0.03, uIle.z, x);',
      '  return uLigne.x + uIle.w * monte * descend;',
      '}',
      // L'autochenille de profil, tournée vers la droite, posée au sol en (0, 0), comme dans le jeu :
      // les chenilles à l'arrière, la roue avant, le châssis, le capot, la bâche arrondie.
      'float autochenille(vec2 q, float l, float h) {',
      '  float s = boite(q, vec2(-0.2 * l, 0.17 * h), vec2(0.27 * l, 0.17 * h), 0.08 * h);',
      '  s = min(s, length(q - vec2(0.33 * l, 0.17 * h)) - 0.17 * h);',
      '  s = min(s, boite(q, vec2(0.0, 0.42 * h), vec2(0.47 * l, 0.11 * h), 0.03 * h));',
      '  s = min(s, boite(q, vec2(0.37 * l, 0.56 * h), vec2(0.11 * l, 0.14 * h), 0.04 * h));',
      '  vec2 b = (q - vec2(-0.13 * l, 0.5 * h)) / vec2(0.31 * l, 0.5 * h);',
      '  float bache = max((length(b) - 1.0) * min(0.31 * l, 0.5 * h), 0.5 * h - q.y);',
      '  return min(s, bache);',
      '}',
      'void main() {',
      '  vec2 frag = gl_FragCoord.xy;',
      '  float aspect = uTaille.x / uTaille.y;',
      '  vec2 uv = frag / uTaille.y;',
      '  float px = 1.0 / uTaille.y;',
      '  float t = uTemps;',
      '  vec3 chaud = vec3(1.0, 0.74, 0.42);',
      // La surface de la mer, vue de côté, juste au-dessus du titre : elle ondule doucement.
      '  float ys = uLigne.x + 0.0035 * sin(uv.x * 23.0 + t * 1.3) + 0.002 * sin(uv.x * 57.0 - t * 2.1 + 1.7);',
      '  vec3 c;',
      '  if (uv.y > ys) {',
      // Au-dessus : la nuit, la lune voilée, la lueur de l'horizon.
      '    vec2 lune = vec2(aspect * (aspect < 1.0 ? 0.22 : 0.18), 0.95);',
      '    c = mix(vec3(0.045, 0.062, 0.088), vec3(0.016, 0.022, 0.034), smoothstep(uLigne.x, 1.0, uv.y));',
      '    c += vec3(0.05, 0.062, 0.08) * exp(-length(uv - lune) * 3.2);',
      '    float hz = (uv.y - uLigne.x) / 0.03;',
      '    c += vec3(0.035, 0.045, 0.06) * exp(-hz * hz);',
      // L'île et sa tour, en silhouette.
      '    float cr = crete(uv.x);',
      '    cr += 0.0025 * (bruit(vec2(uv.x * 70.0, 1.0)) - 0.5) * step(0.002, cr - uLigne.x);',
      '    float ile = 1.0 - smoothstep(cr - px, cr + px, uv.y);',
      '    float ht = uLigne.y;',
      '    float base = crete(uIle.y) - 0.004;',
      '    float lt = ht * 0.085 * (1.0 - 0.18 * clamp((uv.y - base) / ht, 0.0, 1.0));',
      '    float dx = abs(uv.x - uIle.y);',
      '    float tour = (1.0 - smoothstep(lt - px, lt + px, dx)) * step(base - 0.01, uv.y) * (1.0 - smoothstep(base + ht - px, base + ht + px, uv.y));',
      '    float creneau = step(0.45, fract((uv.x - uIle.y) / (ht * 0.05) + 0.5));',
      '    float couronne = (1.0 - smoothstep(ht * 0.105 - px, ht * 0.105 + px, dx)) * step(base + ht * 0.965, uv.y)',
      '                   * (1.0 - smoothstep(base + ht * 1.065 - px, base + ht * 1.065 + px, uv.y))',
      '                   * mix(1.0, creneau, step(base + ht * 1.025, uv.y));',
      // L'autochenille sur la crête, de temps en temps, à sa vraie taille près de la tour (un tiers de sa
      // hauteur) ; ses phares éclairent la brume devant elle.
      '    float engin = 0.0;',
      '    float phare = 0.0;',
      '    if (uChenille.z > 0.001) {',
      '      float l = ht * 0.34;',
      '      float h = ht * 0.17;',
      '      float x0 = uChenille.x;',
      '      float ang = atan((crete(x0 + 0.01) - crete(x0 - 0.01)) / 0.02);',
      '      vec2 q = uv - vec2(x0, crete(x0) - 0.0015);',
      '      q = vec2(cos(ang) * q.x + sin(ang) * q.y, -sin(ang) * q.x + cos(ang) * q.y);',
      '      q.x *= uChenille.y;',
      '      engin = (1.0 - smoothstep(-px, px, autochenille(q, l, h))) * uChenille.z;',
      '      vec2 f = q - vec2(0.49 * l, 0.5 * h);',
      '      float ampoule = exp(-dot(f, f) / (0.012 * h * h));',
      '      float devant = max(f.x, 0.0);',
      '      float ecart = (f.y + devant * 0.08) / (0.15 * h + devant * 0.35);',
      '      float cone = smoothstep(0.0, 0.2 * h, f.x) * exp(-ecart * ecart) * exp(-devant / (2.5 * l));',
      '      phare = (ampoule * 1.2 + cone * 0.35 + exp(-length(f) / (0.9 * h)) * 0.12) * uChenille.z * uChenille.w;',
      '    }',
      '    float sil = max(ile, max(max(tour, couronne), engin));',
      '    c = mix(c, vec3(0.012, 0.016, 0.024), sil * 0.92);',
      // La brume : trois nappes qui glissent de gauche à droite, posées sur la mer et sur l'île.
      '    float brume = 0.0;',
      '    for (int i = 0; i < 3; i++) {',
      '      float fi = float(i);',
      '      vec2 p = vec2(uv.x * (1.1 + fi * 0.5) - t * (0.011 + 0.009 * fi), uv.y * (5.5 + fi * 1.5));',
      '      float n = fbm(p + vec2(fi * 13.7, fi * 3.1));',
      '      float e = (uv.y - (uLigne.x + 0.03 + 0.05 * fi)) / (0.045 + fi * 0.03);',
      '      brume += smoothstep(0.32, 0.78, n) * exp(-e * e) * (0.75 - 0.15 * fi);',
      '    }',
      '    vec3 couleurBrume = vec3(0.27, 0.31, 0.37) + vec3(0.12, 0.135, 0.155) * exp(-length(uv - lune) * 1.4);',
      '    c = mix(c, couleurBrume, clamp(brume, 0.0, 0.9) * 0.55);',
      '    c += vec3(1.0, 0.86, 0.6) * phare * (0.55 + 0.6 * brume);',
      '  } else {',
      // En dessous : l'eau, de plus en plus sombre ; sous la surface, une bande claire qui ondoie ;
      // les rayons de lune qui descendent et s'éteignent avec la profondeur.
      '    float prof = ys - uv.y;',
      '    c = mix(vec3(0.026, 0.056, 0.075), vec3(0.003, 0.008, 0.013), 1.0 - exp(-prof * 4.5));',
      '    c += vec3(0.05, 0.09, 0.11) * exp(-prof * 45.0) * (0.6 + 0.4 * bruit(vec2(uv.x * 30.0 + t * 0.6, t * 0.4)));',
      '    float xr = uv.x + prof * 0.35;',
      '    float rayons = pow(bruit(vec2(xr * 7.0 + t * 0.03, t * 0.05)), 3.0) * 0.6 + pow(bruit(vec2(xr * 15.0 - t * 0.02, 3.0 + t * 0.07)), 4.0) * 0.4;',
      '    rayons *= exp(-prof * 3.0);',
      '    c += vec3(0.05, 0.08, 0.1) * rayons * 0.6;',
      // Tout au fond, le sous-marin de profil, son fanal, et les particules qui brillent dans la lumière.
      '    float k = min(1.0, aspect * 1.4);',
      '    vec2 d = (uv - uFanal.xy) / k;',
      '    vec3 lum = fanalLumiere(d) * vec3(uFanal.z, uFanal.z, 1.0);',
      '    vec3 vert = vec3(0.22, 0.48, 0.5);',
      '    c += mix(chaud, vert, smoothstep(0.0, 0.5, lum.z)) * lum.y * 0.42 + chaud * lum.x * 0.55;',
      '    c += vec3(0.95, 0.85, 0.7) * neige(uv) * (lum.y * 2.2 + lum.x * 1.2 + rayons * 0.25 + 0.03) * 0.55;',
      '    float s = sousMarin(d) * k;',
      '    float coque = (1.0 - smoothstep(-px, 2.0 * px, s)) * uFanal.z;',
      '    float bord = (1.0 - smoothstep(0.0, 2.0 * px, abs(s))) * uFanal.z;',
      '    c = mix(c, vec3(0.003, 0.006, 0.009), coque * 0.94);',
      '    c += (chaud * lum.x * 0.6 + vec3(0.03, 0.05, 0.06) * step(0.004, d.y)) * bord;',
      '  }',
      // La ligne de l'eau, un mince trait clair.
      '  float ml = (uv.y - ys) / (1.2 * px);',
      '  c += vec3(0.1, 0.13, 0.17) * exp(-ml * ml) * 0.8;',
      '  gl_FragColor = vec4(finir(c, frag, uv, aspect), 1.0);',
      '}'
    ].join('\n')
  };

  var SOMMETS = 'attribute vec2 aPos; void main() { gl_Position = vec4(aPos, 0.0, 1.0); }';

  function ombrage(nom) {
    var canevas = document.createElement('canvas');
    conteneur.appendChild(canevas);
    var options = { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' };
    var gl = canevas.getContext('webgl', options) || canevas.getContext('experimental-webgl', options);
    if (!gl) throw new Error('pas de WebGL');

    function compiler(type, source) {
      var s = gl.createShader(type);
      // Les commentaires partent avant la compilation : leurs accents ne sont pas permis dans un shader.
      gl.shaderSource(s, source.replace(/\/\/[^\n]*/g, ''));
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    }
    var p = gl.createProgram();
    gl.attachShader(p, compiler(gl.VERTEX_SHADER, SOMMETS));
    gl.attachShader(p, compiler(gl.FRAGMENT_SHADER, COMMUN + '\n' + SHADERS[nom]));
    gl.bindAttribLocation(p, 0, 'aPos');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    gl.useProgram(p);
    var u = {
      taille: gl.getUniformLocation(p, 'uTaille'),
      temps: gl.getUniformLocation(p, 'uTemps'),
      titre: gl.getUniformLocation(p, 'uTitre'),
      fanal: gl.getUniformLocation(p, 'uFanal'),
      ile: gl.getUniformLocation(p, 'uIle'),
      ligne: gl.getUniformLocation(p, 'uLigne'),
      chenille: gl.getUniformLocation(p, 'uChenille')
    };
    var ile = null;
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    var echelle = 1;
    function mettreEnPage() {
      var l = window.innerWidth;
      var h = window.innerHeight;
      echelle = Math.min(window.devicePixelRatio || 1, 1.5) * REGLAGES.finesse[nom];
      echelle = Math.min(echelle, Math.sqrt(REGLAGES.pixelsMax / Math.max(1, l * h)));
      canevas.width = Math.max(1, Math.round(l * echelle));
      canevas.height = Math.max(1, Math.round(h * echelle));
      gl.viewport(0, 0, canevas.width, canevas.height);
      var t = boiteTitre();
      gl.uniform2f(u.taille, canevas.width, canevas.height);
      gl.uniform4f(u.titre, t.x * echelle, (h - t.y) * echelle, t.l * echelle, t.h * echelle);
      if (nom === 'les-deux') {
        // La ligne de l'eau, juste au-dessus du titre ; l'île posée dessus, à droite, et sa tour.
        var aspect = l / h;
        var ligne = Math.max(0.55, Math.min(0.85, 1 - (t.y - t.h) / h + 0.02));
        var haut = 1 - ligne;
        var enHauteur = aspect < 1;
        ile = {
          a: aspect * (enHauteur ? 0.3 : 0.52),
          t: aspect * (enHauteur ? 0.72 : 0.8),
          b: aspect * (enHauteur ? 1.05 : 0.98),
          colline: Math.min(0.075, haut * 0.3),
          tour: Math.min(0.13, haut * 0.5)
        };
        gl.uniform4f(u.ile, ile.a, ile.t, ile.b, ile.colline);
        gl.uniform2f(u.ligne, ligne, ile.tour);
      }
    }

    // Le fanal traverse l'écran de gauche à droite, puis revient après un temps hors de vue.
    function fanal(t) {
      var aspect = canevas.width / canevas.height;
      var cycle = (t / REGLAGES.traverseeFanal) % 1;
      var x = -0.3 + cycle * (aspect + 0.6);
      var y = nom === 'les-deux' ? (aspect < 1 ? 0.15 : 0.12) : (aspect < 1 ? 0.2 : 0.17);
      y += 0.012 * Math.sin(t * 0.37);
      var presence = Math.min(1, Math.max(0, (x + 0.25) / 0.3), Math.max(0, (aspect + 0.25 - x) / 0.3));
      gl.uniform3f(u.fanal, x, y, presence);
    }

    // L'autochenille, de temps en temps : elle sort de la brume au pied de la colline, monte vers la
    // tour, s'arrête un moment phares allumés, puis repart derrière la tour et descend se perdre dans
    // la brume, de l'autre côté.
    function chenille(t) {
      var P = REGLAGES.cycleChenille;
      var c = (((t - origine + P - REGLAGES.premiereChenille) % P) + P) % P;
      var x0 = ile.a + (ile.t - ile.a) * 0.12;
      var x1 = ile.t - ile.tour * 0.34 * 0.75 - 0.01;
      var x2 = ile.t + (ile.b - ile.t) * 0.72;
      var x = x0;
      var presence = 0;
      if (c < 13) { x = x0 + (x1 - x0) * lisse(c / 13); presence = lisse(c / 1.5); }
      else if (c < 18) { x = x1; presence = 1; }
      else if (c < 30) { x = x1 + (x2 - x1) * lisse((c - 18) / 12); presence = 1 - lisse((c - 28.5) / 1.5); }
      gl.uniform4f(u.chenille, x, 1, presence, 1);
    }
    function lisse(x) { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); }

    function dessiner(t) {
      gl.uniform1f(u.temps, t);
      if (nom === 'fanal' || nom === 'les-deux') fanal(t);
      if (nom === 'les-deux') chenille(t);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // Un départ au hasard, pour que la page ne s'ouvre pas toujours sur la même image ; le fanal, lui,
    // commence déjà dans l'écran.
    var origine = nom === 'brume' ? 500 * Math.random() : REGLAGES.traverseeFanal * (0.18 + 0.25 * Math.random());
    if (instant !== null) origine = 0;   // une image figée : le même instant à chaque fois
    var debut = performance.now();
    var derniere = -1e9;
    var id = 0;
    var fige = reduit || instant !== null;

    function image(maintenant) {
      id = requestAnimationFrame(image);
      if (maintenant - derniere < 1000 / REGLAGES.imagesParSeconde - 3) return;
      derniere = maintenant;
      dessiner(origine + (maintenant - debut) / 1000);
    }

    mettreEnPage();
    if (fige) dessiner(instant !== null ? instant : origine);
    else id = requestAnimationFrame(image);

    var attente = 0;
    function surTaille() {
      clearTimeout(attente);
      attente = setTimeout(function () {
        mettreEnPage();
        if (fige) dessiner(instant !== null ? instant : origine);
      }, 100);
    }
    window.addEventListener('resize', surTaille);
    // Les polices changent la taille du titre : on reprend la boîte une fois qu'elles sont là.
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(surTaille);

    return {
      arreter: function () {
        cancelAnimationFrame(id);
        window.removeEventListener('resize', surTaille);
        var perte = gl.getExtension('WEBGL_lose_context');
        if (perte) perte.loseContext();
      }
    };
  }

  // ——— La carte à l'encre ———

  var SVG = 'http://www.w3.org/2000/svg';

  function carte() {
    var papier = document.createElement('canvas');
    var svg = document.createElementNS(SVG, 'svg');
    var bougie = document.createElement('div');
    var ombre = document.createElement('div');
    bougie.className = 'bougie';
    ombre.className = 'ombre';
    conteneur.appendChild(papier);
    conteneur.appendChild(svg);
    conteneur.appendChild(bougie);
    conteneur.appendChild(ombre);
    var fige = reduit || instant !== null;
    if (reduit) conteneur.classList.add('immobile');
    else conteneur.classList.remove('immobile');

    var graine = 7;
    function alea() { graine = (graine * 16807) % 2147483647; return (graine - 1) / 2147483646; }

    function dessiner(anime) {
      graine = 7;   // la même carte à chaque fois
      var l = window.innerWidth;
      var h = window.innerHeight;
      dessinerPapier(papier, l, h);
      svg.setAttribute('viewBox', '0 0 ' + l + ' ' + h);
      svg.innerHTML = '';
      var t = boiteTitre();
      ombre.style.setProperty('--ombre-x', (t.x / l * 100).toFixed(1) + '%');
      ombre.style.setProperty('--ombre-y', (t.y / h * 100).toFixed(1) + '%');
      ombre.style.setProperty('--ombre-l', (t.l * 1.5 / l * 100).toFixed(1) + '%');
      ombre.style.setProperty('--ombre-h', (t.h * 1.6 / h * 100).toFixed(1) + '%');
      encre(l, h, t, anime);
    }

    // Le papier : brun très sombre, taché, piqué, avec ses fibres et un vieux pli ; dessiné une fois.
    function dessinerPapier(c, l, h) {
      var e = 0.5;
      c.width = Math.max(1, Math.round(l * e));
      c.height = Math.max(1, Math.round(h * e));
      var g = c.getContext('2d');
      var W = c.width;
      var H = c.height;
      var fond = g.createRadialGradient(W * 0.45, H * 0.5, 0, W * 0.5, H * 0.5, Math.max(W, H) * 0.75);
      fond.addColorStop(0, '#1d160e');
      fond.addColorStop(1, '#0c0906');
      g.fillStyle = fond;
      g.fillRect(0, 0, W, H);
      // Les marbrures : du hasard à plusieurs tailles, agrandi et fondu.
      [[7, 0.10], [18, 0.07], [60, 0.05], [200, 0.035]].forEach(function (o) {
        var cw = o[0];
        var ch = Math.max(2, Math.round(cw * H / W));
        var petit = document.createElement('canvas');
        petit.width = cw;
        petit.height = ch;
        var pg = petit.getContext('2d');
        var img = pg.createImageData(cw, ch);
        for (var i = 0; i < cw * ch; i++) {
          var v = alea();
          img.data[i * 4] = 120 + 90 * v;
          img.data[i * 4 + 1] = 90 + 70 * v;
          img.data[i * 4 + 2] = 55 + 40 * v;
          img.data[i * 4 + 3] = 255;
        }
        pg.putImageData(img, 0, 0);
        g.globalAlpha = o[1];
        g.globalCompositeOperation = 'overlay';
        g.imageSmoothingEnabled = true;
        g.drawImage(petit, 0, 0, W, H);
      });
      g.globalCompositeOperation = 'source-over';
      // Les taches d'humidité, en auréoles.
      for (var k = 0; k < 4; k++) {
        var x = alea() * W;
        var y = alea() * H;
        var r = (0.12 + 0.2 * alea()) * Math.max(W, H);
        var tache = g.createRadialGradient(x, y, r * 0.75, x, y, r);
        tache.addColorStop(0, 'rgba(40, 28, 14, 0)');
        tache.addColorStop(0.85, 'rgba(70, 48, 24, 0.10)');
        tache.addColorStop(1, 'rgba(40, 28, 14, 0)');
        g.globalAlpha = 1;
        g.fillStyle = tache;
        g.fillRect(0, 0, W, H);
      }
      // Les fibres.
      g.lineWidth = 0.6;
      for (var f = 0; f < 260; f++) {
        var fx = alea() * W;
        var fy = alea() * H;
        var a = alea() * Math.PI;
        var lg = 3 + alea() * 9;
        g.strokeStyle = 'rgba(230, 205, 160, ' + (0.03 + 0.04 * alea()).toFixed(3) + ')';
        g.beginPath();
        g.moveTo(fx, fy);
        g.quadraticCurveTo(fx + Math.cos(a) * lg * 0.5 + alea() * 2, fy + Math.sin(a) * lg * 0.5, fx + Math.cos(a) * lg, fy + Math.sin(a) * lg);
        g.stroke();
      }
      // Un vieux pli, au tiers de la largeur : une ligne sombre et son bord éclairé.
      var xp = W * 0.34;
      g.fillStyle = 'rgba(0, 0, 0, 0.18)';
      g.fillRect(xp, 0, 1.2, H);
      g.fillStyle = 'rgba(230, 200, 150, 0.05)';
      g.fillRect(xp + 1.2, 0, 1.4, H);
    }

    function el(nom, attributs, parent) {
      var n = document.createElementNS(SVG, nom);
      for (var k in attributs) if (Object.prototype.hasOwnProperty.call(attributs, k)) n.setAttribute(k, attributs[k]);
      (parent || svg).appendChild(n);
      return n;
    }
    function chemin(points, ferme) {
      var s = 'M' + points[0][0].toFixed(1) + ' ' + points[0][1].toFixed(1);
      for (var i = 1; i < points.length; i++) s += 'L' + points[i][0].toFixed(1) + ' ' + points[i][1].toFixed(1);
      return s + (ferme ? 'Z' : '');
    }
    // Un trait qui se trace à la plume, ou qui paraît : son attente et sa durée, en secondes.
    function plume(n, mode, attente, duree, anime) {
      if (!anime) return n;
      n.setAttribute('class', (n.getAttribute('class') || '') + ' ' + mode);
      if (mode === 'trace') n.setAttribute('pathLength', '1');
      var decale = instant !== null ? attente - instant : attente;
      n.style.setProperty('--attente', decale.toFixed(2) + 's');
      n.style.setProperty('--duree', duree.toFixed(2) + 's');
      if (instant !== null) n.style.animationPlayState = 'paused';
      return n;
    }
    // Un contour qui ondule, refermé sur lui-même (une somme de sinus : il se rejoint sans couture).
    function ondulation(n) {
      var termes = [];
      for (var k = 2; k <= n; k++) termes.push([k, alea() * 6.283, (0.5 + alea()) / k]);
      return function (a) {
        var s = 0;
        for (var i = 0; i < termes.length; i++) s += termes[i][2] * Math.sin(termes[i][0] * a + termes[i][1]);
        return s;
      };
    }

    function encre(l, h, t, anime) {
      var court = Math.min(l, h);
      var traitFin = Math.max(0.5, court / 1400);
      var traitCote = Math.max(0.9, court / 650);

      // Le cadre de la feuille, double, gradué.
      var m = Math.max(10, court * 0.025);
      var cadre = el('g', { 'class': 'encre', 'stroke-opacity': '0.28', 'stroke-width': traitFin * 1.2 });
      plume(el('rect', { x: m, y: m, width: l - 2 * m, height: h - 2 * m }, cadre), 'trace', 0, 2.2, anime);
      plume(el('rect', { x: m + 6, y: m + 6, width: l - 2 * m - 12, height: h - 2 * m - 12 }, cadre), 'trace', 0.2, 2.2, anime);
      var graduation = '';
      var pas = Math.max(28, court / 18);
      for (var x = m + 6 + pas; x < l - m - 6; x += pas) graduation += 'M' + x.toFixed(1) + ' ' + m + 'v6M' + x.toFixed(1) + ' ' + (h - m - 6) + 'v6';
      for (var y = m + 6 + pas; y < h - m - 6; y += pas) graduation += 'M' + m + ' ' + y.toFixed(1) + 'h6M' + (l - m - 6) + ' ' + y.toFixed(1) + 'h6';
      plume(el('path', { d: graduation }, cadre), 'parait', 1.4, 1.2, anime);

      // L'île en anneau, un ovale autour du titre (le titre au milieu du cratère), ouverte au sud par sa passe.
      var cx = t.x;
      var cy = t.y + t.h * 0.12;
      var rx = Math.max(t.l * 1.13, court * 0.2);      // le bord du cratère
      var ry = Math.max(t.h * 1.45, court * 0.17, l < h ? rx * 0.85 : 0);   // en hauteur (téléphone), moins aplatie
      var terre = 1.36;                                 // le bord de la mer, en part du bord du cratère
      var ext = ondulation(9);
      var inte = ondulation(7);
      var passe = 0.17;
      var sud = Math.PI / 2;
      // Un point de l'anneau, à l'angle a : k = 1 sur le bord du cratère, k = terre sur la côte du large.
      function point(a, k, bruit) {
        return [cx + Math.cos(a) * rx * k * (1 + bruit), cy + Math.sin(a) * ry * k * (1 + bruit)];
      }
      var detail = ondulation(23);
      function large(a, k) { return point(a, k * terre, 0.09 * ext(a) + 0.025 * detail(a)); }
      function cratere(a, k) { return point(a, k, 0.07 * inte(a) + 0.015 * detail(a + 1.7)); }
      var cote = [];
      var n = 260;
      for (var i = 0; i <= n; i++) cote.push(large(sud + passe + (2 * Math.PI - 2 * passe) * i / n, 1));
      for (var j = n; j >= 0; j--) cote.push(cratere(sud + passe + (2 * Math.PI - 2 * passe) * j / n, 1));
      var R = rx * terre;

      // Les lignes de cap, tirées depuis deux roses (l'une hors de la feuille), d'un trait très fin.
      // La rose se pose dans un coin, au large de l'île (le premier coin où elle ne touche pas la côte).
      var tr = court * 0.075;
      var coins = l > h ? [[0.11, 0.19], [0.89, 0.19], [0.11, 0.81], [0.89, 0.81]] : [[0.2, 0.11], [0.8, 0.11], [0.2, 0.89], [0.8, 0.89]];
      var rose = null;
      var meilleur = -1;
      coins.forEach(function (c) {
        var x0 = c[0] * l;
        var y0 = c[1] * h;
        var marge = 1e9;
        for (var k = 0; k < 12; k++) {
          var a = k * Math.PI / 6;
          var ux = (x0 + Math.cos(a) * tr * 1.4 - cx) / (rx * terre * 1.12);
          var uy = (y0 + Math.sin(a) * tr * 1.4 - cy) / (ry * terre * 1.12);
          marge = Math.min(marge, ux * ux + uy * uy);
        }
        if (marge > meilleur + (meilleur > 1 ? 1e9 : 0)) { meilleur = marge; rose = [x0, y0]; }
      });
      var roses = [rose, [l * 1.08, h * 0.86]];
      var lignes = el('g', { 'class': 'encre', 'stroke-opacity': '0.11', 'stroke-width': traitFin });
      var portee = Math.hypot(l, h) * 1.2;
      roses.forEach(function (o, ri) {
        for (var k = 0; k < 16; k++) {
          var ang = k * Math.PI / 8 + ri * 0.13;
          plume(el('path', { d: 'M' + o[0].toFixed(1) + ' ' + o[1].toFixed(1) + 'l' + (Math.cos(ang) * portee).toFixed(1) + ' ' + (Math.sin(ang) * portee).toFixed(1) }, lignes),
            'trace', 0.3 + 0.05 * k + ri * 0.4, 2.4, anime);
        }
      });

      // Les hauts-fonds, en pointillé, autour de l'île.
      var hautsFonds = [];
      for (var q = 0; q <= 180; q++) hautsFonds.push(large(q / 180 * 2 * Math.PI, 1.1));
      plume(el('path', { d: chemin(hautsFonds, true), 'class': 'encre', 'stroke-opacity': '0.22', 'stroke-width': traitFin,
        'stroke-dasharray': '1 ' + (5 * traitCote).toFixed(1) }), 'parait', 3.6, 1.5, anime);

      // La côte, d'un seul trait de plume.
      plume(el('path', { d: chemin(cote, true), 'class': 'encre', 'stroke-opacity': '0.5', 'stroke-width': traitCote }), 'trace', 1.1, 3.4, anime);

      // Les hachures du relief : vers la mer sur le bord extérieur, vers le cratère sur le bord intérieur.
      var hachures = '';
      function trait(p1, p2) { return 'M' + p1[0].toFixed(1) + ' ' + p1[1].toFixed(1) + 'L' + p2[0].toFixed(1) + ' ' + p2[1].toFixed(1); }
      // Les traits du cratère, serrés et inégaux comme à la main ; ceux du large, plus rares, par bouquets.
      var ah = sud + passe + 0.03;
      var finH = sud + 2 * Math.PI - passe - 0.03;
      while (ah < finH) {
        var raide = 0.5 + 0.5 * Math.sin(ah * 3.0 + 1.3) * Math.sin(ah * 5.0);   // des pentes plus ou moins raides
        var le = (terre - 1) * (0.12 + 0.35 * raide * alea() + 0.08 * alea());
        hachures += trait(cratere(ah, 1.012), cratere(ah + (alea() - 0.5) * 0.01, 1.012 + le));
        if (alea() < 0.35 * raide) hachures += trait(large(ah, 0.988), large(ah, 0.988 - le * 0.5));
        ah += 0.022 + 0.03 * alea() * (1.2 - raide);
      }
      plume(el('path', { d: hachures, 'class': 'encre', 'stroke-opacity': '0.3', 'stroke-width': traitFin }), 'parait', 4.2, 1.8, anime);

      // Les îlots et les récifs, au large.
      for (var il = 0; il < 9; il++) {
        var ai = alea() * 2 * Math.PI;
        var pi = point(ai, terre * (1.2 + 0.5 * alea()), 0);
        var ix = pi[0];
        var iy = pi[1];
        if (ix < m * 3 || ix > l - m * 3 || iy < m * 3 || iy > h - m * 3) continue;
        var ti = court * (0.008 + 0.012 * alea());
        if (il % 3 === 2) {
          plume(el('circle', { cx: ix.toFixed(1), cy: iy.toFixed(1), r: (ti * 1.3).toFixed(1), 'class': 'encre', 'stroke-opacity': '0.3',
            'stroke-width': traitFin, 'stroke-dasharray': '1 ' + (3 * traitCote).toFixed(1) }), 'parait', 4.6 + 0.1 * il, 1, anime);
          continue;
        }
        var ond = ondulation(5);
        var ilot = [];
        for (var s = 0; s <= 40; s++) {
          var as = s / 40 * 2 * Math.PI;
          var rs = ti * (1 + 0.25 * ond(as));
          ilot.push([ix + Math.cos(as) * rs * 1.4, iy + Math.sin(as) * rs]);
        }
        plume(el('path', { d: chemin(ilot, true), 'class': 'encre', 'stroke-opacity': '0.42', 'stroke-width': traitCote * 0.8 }), 'trace', 4.0 + 0.12 * il, 0.9, anime);
      }

      // Les sondes : de petits chiffres penchés, plus grands à mesure qu'on s'éloigne, jamais dans le cratère.
      var sondes = el('g', { 'class': 'sondes', 'fill-opacity': '0.34', 'font-size': Math.max(10, court / 70).toFixed(1) });
      var posees = 0;
      for (var e = 0; e < 120 && posees < 34; e++) {
        var ae = alea() * 2 * Math.PI;
        var de = 1.16 + 1.2 * alea();
        var pe = point(ae, terre * de, 0);
        var ex = pe[0];
        var ey = pe[1];
        if (ex < m * 3 || ex > l - m * 3 || ey < m * 3 || ey > h - m * 3) continue;
        if (Math.abs(ex - rose[0]) < court * 0.12 && Math.abs(ey - rose[1]) < court * 0.12) continue;
        var profondeur = Math.round(4 + (de - 1.1) * 30 + alea() * 9);
        var texte = el('text', { x: ex.toFixed(1), y: ey.toFixed(1) }, sondes);
        texte.textContent = String(profondeur);
        plume(texte, 'parait', 5.0 + posees * 0.06, 0.8, anime);
        posees++;
      }

      // La rose des vents.
      var groupe = el('g', { 'class': 'encre', 'stroke-opacity': '0.42', 'stroke-width': traitFin * 1.4 });
      plume(el('circle', { cx: rose[0], cy: rose[1], r: tr * 1.15 }, groupe), 'trace', 0.6, 1.4, anime);
      plume(el('circle', { cx: rose[0], cy: rose[1], r: tr * 0.95, 'stroke-dasharray': '1 3' }, groupe), 'parait', 1.6, 1, anime);
      var branches = '';
      for (var bk = 0; bk < 8; bk++) {
        var ab = bk * Math.PI / 4 - Math.PI / 2;
        var lb = bk % 2 === 0 ? tr : tr * 0.55;
        var cote2 = tr * (bk % 2 === 0 ? 0.13 : 0.09);
        var px1 = rose[0] + Math.cos(ab) * lb;
        var py1 = rose[1] + Math.sin(ab) * lb;
        var g1 = [rose[0] + Math.cos(ab + Math.PI / 2) * cote2, rose[1] + Math.sin(ab + Math.PI / 2) * cote2];
        var g2 = [rose[0] + Math.cos(ab - Math.PI / 2) * cote2, rose[1] + Math.sin(ab - Math.PI / 2) * cote2];
        branches += chemin([g1, [px1, py1], g2], false);
      }
      plume(el('path', { d: branches }, groupe), 'trace', 0.9, 1.6, anime);
      var nord = el('text', { x: rose[0], y: (rose[1] - tr * 1.32).toFixed(1), 'text-anchor': 'middle', 'class': 'sondes',
        'fill-opacity': '0.5', 'font-size': (tr * 0.34).toFixed(1) });
      nord.style.fontStyle = 'normal';
      nord.textContent = 'N';
      plume(nord, 'parait', 2.2, 1, anime);
    }

    dessiner(!fige || instant !== null);
    var attente = 0;
    function surTaille() {
      clearTimeout(attente);
      attente = setTimeout(function () { dessiner(false); }, 150);
    }
    window.addEventListener('resize', surTaille);
    // Les polices changent la taille du titre : la carte se recale une fois qu'elles sont là, sans se retracer.
    var premiere = true;
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () {
        if (premiere) { premiere = false; dessiner(!fige || instant !== null); }
      });
    }
    return {
      arreter: function () {
        window.removeEventListener('resize', surTaille);
        conteneur.classList.remove('immobile');
      }
    };
  }

  window.addEventListener('hashchange', lancer);
  lancer();
})();
