/* Calderne, la page d'attente : le titre traversé par le blob. Version 2, « le blob qui enveloppe »
   (27/11/2026, d'après ce qu'Alain voyait ; la version 1, « la coulée », reste dans blob-coulee.js).

   De temps en temps, le blob, un liquide bleu, lisse et lumineux, visqueux mais propre, arrive de la
   gauche comme une fusée, traîne derrière lui. Il traverse le titre d'un seul mouvement, sans
   s'arrêter : les lettres qu'il touche sont enveloppées (avalées, on les devine encore dedans).
   Celles qu'il quitte redeviennent dorées, glitchent un court instant (des tranches qui sautent, un
   écho bleu, un écho d'or) et reviennent intactes. Puis il repart à droite, aussi vite qu'il est
   venu. « Coming Soon » est parcouru un peu après « Calderne ». (Les gouttes qui tombaient des
   lettres sont éteintes pour l'instant, à la demande d'Alain : REGLAGES.gouttes.)

   Le dessin se fait sur la carte graphique (WebGL) : un « shader », petit programme qui calcule la
   couleur de chaque point du titre. Entre deux passages, plus rien ne se calcule : la dernière image
   reste affichée. Sans WebGL, sans JavaScript, ou pour qui a demandé à son système de réduire les
   animations, le titre reste le texte de la page, en or et fixe.

   Pour une image figée d'un passage (les essais, les captures) : index.html?arret=0.4
   (0 : le début du passage, 1 : la fin). */
(function () {
  'use strict';

  // Les réglages, à retoucher selon le ressenti.
  var REGLAGES = {
    premierPassage: [1.2, 2.0],  // secondes entre l'ouverture de la page et le premier passage
    intervalle: [8, 12],         // secondes entre deux passages, tirées au hasard dans cet écart
    traversee: 2.4,              // secondes pour traverser un mot, d'un mouvement égal, sans s'arrêter
    elan: 1.6,                   // en entrant et en sortant, il file plus vite, comme une fusée (+160 %)
    retardBientot: 0.25,         // « Coming Soon » est atteint un peu après « Calderne » (secondes)
    gouttes: 0,                  // la part des lettres qui laissent tomber une goutte (Alain, 27/11 : pas pour l'instant)
    dureeGlitch: 0.4,            // secondes de glitch sur une lettre, une fois le blob passé
    forceGlitch: 1.0,            // 0 : aucun glitch ; 1 : normal ; 2 : fort
    densiteMax: 2                // pixels de l'écran par pixel de la page, au plus (les téléphones)
  };
  var GOUTTES_MAX = 8;   // gouttes à l'écran en même temps, au plus (les deux lignes)
  var GLITCHS_MAX = 6;   // lettres qui glitchent en même temps, au plus

  var canevas = document.getElementById('blob');
  var lignes = [document.querySelector('.ligne-nom'), document.querySelector('.ligne-bientot')];
  var arret = lireArret();
  var reduit = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  if (!canevas || !lignes[0] || !lignes[1]) return;
  if (reduit && reduit.matches && arret === null) return;

  var gl = null;
  try {
    var options = { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false,
      powerPreference: 'low-power' };
    gl = canevas.getContext('webgl', options) || canevas.getContext('experimental-webgl', options);
  } catch (e) { gl = null; }
  if (!gl) return;
  // Le hasard du shader a besoin d'une bonne précision ; sans elle (de très vieux téléphones), le titre reste fixe.
  var precision = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
  if (!precision || precision.precision < 16) return;

  // ——— Les programmes de la carte graphique ———

  var SOMMETS = 'attribute vec2 aPos; void main() { gl_Position = vec4(aPos, 0.0, 1.0); }';

  // Le flou, en deux passes (de côté, puis de haut en bas). Calculé une fois, quand la page change de taille.
  var FLOU = [
    'precision highp float;',
    'uniform sampler2D uSource;',
    'uniform vec2 uTaille;',
    'uniform vec2 uPas;',
    'float lire(vec2 uv) { return texture2D(uSource, uv).r; }',
    'void main() {',
    '  vec2 uv = gl_FragCoord.xy / uTaille;',
    '  vec2 d = uPas / uTaille;',
    '  float s = lire(uv) * 0.2270270270',
    '    + (lire(uv + d) + lire(uv - d)) * 0.1945945946',
    '    + (lire(uv + 2.0 * d) + lire(uv - 2.0 * d)) * 0.1216216216',
    '    + (lire(uv + 3.0 * d) + lire(uv - 3.0 * d)) * 0.0540540541',
    '    + (lire(uv + 4.0 * d) + lire(uv - 4.0 * d)) * 0.0162162162;',
    '  gl_FragColor = vec4(s, s, s, 1.0);',
    '}'
  ].join('\n');

  var TITRE = [
    'precision highp float;',
    'uniform sampler2D uMasque;      // les lettres, nettes (rouge)',
    'uniform sampler2D uFlous;       // rouge : flou court ; vert : flou large (le halo) ; bleu : flou moyen (l\'enveloppe)',
    'uniform vec2 uTaille;           // le canevas, en pixels',
    'uniform vec2 uEms;              // la taille des lettres de chaque ligne, en pixels',
    'uniform vec2 uMilieux;          // la hauteur du milieu de chaque ligne',
    'uniform vec4 uFenetre[2];       // le blob sur chaque ligne : centre x, centre y, demi-largeur, demi-hauteur',
    'uniform vec4 uCorps[2];         // son corps : demi-longueur, demi-hauteur, présence, taille des lettres',
    'uniform vec4 uTrainee[2];       // sa traîne : recul, demi-longueur, demi-hauteur, force',
    'uniform vec4 uGoutte[' + GOUTTES_MAX + '];    // une goutte : x, y du pied sous la lettre, y de la goutte, rayon',
    'uniform vec4 uGoutte2[' + GOUTTES_MAX + '];   // rayon du filet qui la retient, force (0 : partie)',
    'uniform vec4 uBoite[' + GLITCHS_MAX + '];     // une lettre qui glitche : x0, y0, x1, y1',
    'uniform vec4 uBoite2[' + GLITCHS_MAX + '];    // force du glitch, graine, taille des lettres',
    'uniform float uTemps;           // secondes depuis le début du passage',
    'uniform float uActif;           // 0 au repos, 1 pendant un passage',

    // Les couleurs du jeu : l'or (Theme.OR, OR_VIF) et son bleu (lueur_bleue).
    'const vec3 OR = vec3(0.910, 0.788, 0.353);',
    'const vec3 OR_VIF = vec3(0.953, 0.843, 0.478);',
    'const vec3 BLEU = vec3(0.35, 0.68, 1.0);',
    'const vec3 BLEU_PROFOND = vec3(0.10, 0.27, 0.66);',
    'const vec3 BLEU_CLAIR = vec3(0.80, 0.92, 1.0);',
    'const vec3 LUMIERE = vec3(-0.45, -0.7, 0.55);',
    'const float SEUIL = 0.3;        // le bord du liquide, dans son champ',

    'float hasard(vec2 p) {',
    '  p = fract(p * vec2(123.34, 456.21));',
    '  p += dot(p, p + 45.32);',
    '  return fract(p.x * p.y);',
    '}',
    'float masque(vec2 p) { return texture2D(uMasque, p / uTaille).r; }',
    'vec3 flous(vec2 p) { return texture2D(uFlous, p / uTaille).rgb; }',
    'void poser(inout vec4 acc, vec3 c, float a) { acc = vec4(c * a, a) + acc * (1.0 - a); }',

    // Le champ du liquide : plus il est fort, plus on est dedans. Il réunit, en se fondant les uns dans
    // les autres comme des gouttes de mercure, les lettres enveloppées (gonflées, leurs creux remplis),
    // le corps du blob qui s'étire d'une lettre à l'autre, et les gouttes qui tombent.
    'float champ(vec2 p) {',
    '  float enveloppe = texture2D(uFlous, p / uTaille).b * 1.7;',
    '  float F = 0.0;',
    '  for (int i = 0; i < 2; i++) {',
    '    vec4 w = uFenetre[i];',
    '    vec4 c = uCorps[i];',
    '    if (c.z <= 0.001) continue;',
    '    vec2 d = abs(p - w.xy) - w.zw;',
    '    float doux = 0.09 * c.w;',
    '    float fenetre = (1.0 - smoothstep(-doux, doux, d.x)) * (1.0 - smoothstep(-doux, doux, d.y));',
    '    F = max(F, fenetre * enveloppe * c.z);',
    '    vec2 b = (p - vec2(w.x, w.y + 0.1 * c.w)) / vec2(c.x, c.y);',
    '    F += 0.8 * c.z * exp(-dot(b, b));',
    '    vec4 tr = uTrainee[i];',
    '    vec2 bt = (p - vec2(w.x - tr.x, w.y + 0.12 * c.w)) / tr.yz;',
    '    F += tr.w * c.z * exp(-dot(bt, bt));',
    '  }',
    '  for (int i = 0; i < ' + GOUTTES_MAX + '; i++) {',
    '    vec4 g = uGoutte[i];',
    '    vec4 g2 = uGoutte2[i];',
    '    if (g2.y <= 0.001) continue;',
    '    vec2 dd = p - g.xz;',
    '    F += g2.y * exp(-dot(dd, dd) / (g.w * g.w));',
    '    if (g2.x > 0.01) {',
    '      vec2 dn = p - vec2(g.x, clamp(p.y, g.y, g.z));',
    '      F += g2.y * 0.9 * exp(-dot(dn, dn) / (g2.x * g2.x));',
    '    }',
    '  }',
    '  return F;',
    '}',

    'void main() {',
    '  vec2 p = vec2(gl_FragCoord.x, uTaille.y - gl_FragCoord.y);   // en pixels, depuis le haut',
    '  float k = smoothstep(uMilieux.x, uMilieux.y, p.y);           // 0 sur « Calderne », 1 sur « Coming Soon »',
    '  float em = mix(uEms.x, uEms.y, k);',
    '  float milieu = p.y < mix(uMilieux.x, uMilieux.y, 0.5) ? uMilieux.x : uMilieux.y;',
    // L'or des lettres, un peu plus vif en haut.
    '  vec3 orLettres = mix(OR_VIF, OR * 0.92, smoothstep(-0.42 * em, 0.34 * em, p.y - milieu));',
    '  vec4 acc = vec4(0.0);',

    // Au repos : l'or seul, avec un halo discret.
    '  if (uActif < 0.5) {',
    '    poser(acc, OR, flous(p).g * 0.10);',
    '    poser(acc, orLettres, masque(p));',
    '    gl_FragColor = acc;',
    '    return;',
    '  }',

    // Le glitch, sur les lettres dorées que le blob vient de quitter : des tranches qui sautent par à-coups.
    '  vec2 q = p;',
    '  float zone = 0.0;',
    '  float emG = em;',
    '  float graine = 0.0;',
    '  float centre = p.x;',
    '  for (int i = 0; i < ' + GLITCHS_MAX + '; i++) {',
    '    vec4 b = uBoite[i];',
    '    vec4 b2 = uBoite2[i];',
    '    if (b2.x > 0.001 && p.x > b.x && p.x < b.z && p.y > b.y && p.y < b.w && b2.x > zone) {',
    '      zone = b2.x;',
    '      graine = b2.y;',
    '      emG = b2.z;',
    '      centre = 0.5 * (b.x + b.z);',
    '    }',
    '  }',
    '  float s = 0.0;',
    '  float trait = 0.0;',
    '  vec3 couleurTrait = BLEU;',
    '  if (zone > 0.001) {',
    '    float pas = floor(uTemps * 10.0);',
    '    float hTranche = emG * mix(0.08, 0.2, hasard(vec2(pas, 3.1 + graine)));',
    '    float tranche = floor((p.y + hasard(vec2(pas, 7.7 + graine)) * emG) / hTranche);',
    '    float r = hasard(vec2(tranche, pas + graine * 31.0));',
    '    q.x -= step(0.5, r) * (hasard(vec2(tranche + 0.5, pas + 5.3)) - 0.5) * 0.24 * emG * zone;',
    '    s = 0.06 * emG * zone;',
    // Des traits fins qui fusent : une rangée de pixels où la lettre s'étire en longueur.
    '    float rt = hasard(vec2(floor(p.y / max(1.5, 0.016 * emG)), pas + 2.9 + graine));',
    '    if (rt > 0.95 && zone > 0.35) {',
    '      float bloc = 0.025 * emG;',
    '      trait = masque(vec2(centre + ((floor(p.x / bloc) + 0.5) * bloc - centre) * 0.18, p.y));',
    '      couleurTrait = rt > 0.985 ? OR_VIF : BLEU;',
    '    }',
    '  }',
    '  float m = masque(q);',
    '  float mBleu = s > 0.5 ? masque(q - vec2(s, 0.0)) : 0.0;',
    '  float mOr = s > 0.5 ? masque(q + vec2(s, 0.0)) : 0.0;',
    '  vec3 f = flous(p);',

    // Le blob.
    '  float F = champ(p);',
    '  float gel = 0.0;',
    '  vec3 couleurGel = BLEU;',
    '  if (F > 0.06) {',
    // La pente se mesure sur quelques pixels : plus près, le grain du flou (256 nuances) se verrait en trame.
    '    float e = max(2.5, 0.022 * em);',
    '    vec2 grad = vec2(champ(p + vec2(e, 0.0)) - champ(p - vec2(e, 0.0)),',
    '                     champ(p + vec2(0.0, e)) - champ(p - vec2(0.0, e))) / (2.0 * e);',
    // Un bord net mais adouci sur un pixel, quelle que soit la pente du champ.
    '    gel = clamp((F - SEUIL) / (length(grad) + 1e-4) + 0.5, 0.0, 1.0);',
    // Le relief : une goutte bombée, raide au bord, presque plate au cœur.
    '    float x = clamp((F - SEUIL) / 0.5, 0.03, 1.0);',
    '    float pente = 0.5 / sqrt(x) / 0.5;',
    '    vec3 n = normalize(vec3(-grad * pente * 0.1 * em, 1.0));',
    '    vec3 l = normalize(LUMIERE);',
    '    vec3 h = normalize(l + vec3(0.0, 0.0, 1.0));',
    '    float diffus = 0.5 + 0.5 * dot(n, l);',
    '    float nh = max(dot(n, h), 0.0);',
    '    float bord = pow(1.0 - n.z, 2.0);',
    '    float coeur = smoothstep(0.0, 1.0, x);',
    '    couleurGel = mix(BLEU_PROFOND, BLEU, 0.25 + 0.6 * diffus);',
    '    couleurGel += BLEU * 0.22 * coeur;                         // le cœur, lumineux',
    '    couleurGel += BLEU_CLAIR * 0.28 * masque(p);               // la lettre avalée, qu\'on devine dedans',
    '    couleurGel += BLEU_CLAIR * (0.28 * pow(nh, 12.0) + 0.6 * pow(nh, 90.0) + 0.3 * bord);',
    '    couleurGel = clamp(couleurGel, 0.0, 1.0);',
    '  }',
    // La lueur autour du blob, sur le fond seulement : jamais mêlée à l'or.
    '  float lueur = smoothstep(0.02, SEUIL, F) * 0.38 * (1.0 - gel) * (1.0 - m);',

    '  poser(acc, OR, f.g * 0.10);            // le halo de l\'or',
    '  poser(acc, BLEU, mBleu * 0.85);        // l\'écho bleu',
    '  poser(acc, OR_VIF, mOr * 0.7);         // l\'écho d\'or',
    '  poser(acc, orLettres, m);              // les lettres',
    '  poser(acc, couleurTrait, trait);       // les traits qui fusent',
    '  poser(acc, BLEU, lueur);               // la lueur du blob',
    '  poser(acc, couleurGel, gel);           // le blob',
    '  gl_FragColor = acc;',
    '}'
  ].join('\n');

  function compiler(type, source) {
    var s = gl.createShader(type);
    // Les commentaires partent avant la compilation : leurs accents ne sont pas permis dans un shader.
    gl.shaderSource(s, source.replace(/\/\/[^\n]*/g, ''));
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  function programme(source) {
    var p = gl.createProgram();
    gl.attachShader(p, compiler(gl.VERTEX_SHADER, SOMMETS));
    gl.attachShader(p, compiler(gl.FRAGMENT_SHADER, source));
    gl.bindAttribLocation(p, 0, 'aPos');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    var u = {};
    var n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (var i = 0; i < n; i++) {
      var nom = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, '');
      u[nom] = gl.getUniformLocation(p, nom);
    }
    return { p: p, u: u };
  }
  function texture() {
    var t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  var progFlou, progTitre;
  try {
    progFlou = programme(FLOU);
    progTitre = programme(TITRE);
  } catch (e) {
    if (window.console) console.warn('Calderne : le titre reste fixe (' + e.message + ')');
    return;
  }

  // Un triangle qui couvre tout le canevas.
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  var texMasque = texture();
  var texTemp = texture();
  var texFlous = texture();
  var fboTemp = gl.createFramebuffer();
  var fboFlous = gl.createFramebuffer();

  // Le masque des lettres : le titre dessiné en blanc sur noir, à la place exacte du texte de la page.
  var toile = document.createElement('canvas');
  var ctx = toile.getContext('2d', { willReadFrequently: true });   // on y relit le haut et le bas des lettres
  var mise = null;

  function mettreEnPage() {
    var rc = canevas.getBoundingClientRect();
    if (rc.width < 2 || rc.height < 2) return false;
    var densite = Math.min(window.devicePixelRatio || 1, REGLAGES.densiteMax);
    var maxi = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096;
    densite = Math.min(densite, maxi / rc.width, maxi / rc.height);
    var L = Math.max(1, Math.round(rc.width * densite));
    var H = Math.max(1, Math.round(rc.height * densite));
    canevas.width = L;
    canevas.height = H;
    toile.width = L;
    toile.height = H;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, L, H);
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    var infos = lignes.map(function (el) {
      var r = el.getBoundingClientRect();
      var taille = parseFloat(getComputedStyle(el).fontSize) * densite;
      ctx.font = taille + 'px "IM Fell English", Georgia, serif';
      var texte = el.textContent;
      var m = ctx.measureText(texte);
      var montee = m.fontBoundingBoxAscent || taille * 0.9;
      var descente = m.fontBoundingBoxDescent || taille * 0.3;
      var haut = (r.top - rc.top) * densite;
      var h = r.height * densite;
      var ligneDeBase = haut + (h - (montee + descente)) / 2 + montee;
      var gauche = (r.left + r.width / 2 - rc.left) * densite - m.width / 2;
      ctx.fillText(texte, gauche, ligneDeBase);
      // Les lettres, une à une (les espaces ne comptent pas).
      var lettres = [];
      for (var i = 0; i < texte.length; i++) {
        if (texte[i] === ' ') continue;
        lettres.push({
          x0: gauche + ctx.measureText(texte.slice(0, i)).width,
          x1: gauche + ctx.measureText(texte.slice(0, i + 1)).width
        });
      }
      return { taille: taille, haut: haut, milieu: ligneDeBase - taille * 0.3, lettres: lettres };
    });

    // Le haut, le bas et le « pied » de chaque lettre (le point le plus bas, d'où tombe la goutte),
    // lus dans le masque.
    var pixels = ctx.getImageData(0, 0, L, H).data;
    infos.forEach(function (ligne, n) {
      var yMin = n === 0 ? 0 : Math.round(ligne.haut);
      var yMax = n === 0 ? Math.round(infos[1].haut) : H;
      ligne.lettres.forEach(function (lettre) {
        var xa = Math.max(0, Math.round(lettre.x0) + 1);
        var xb = Math.min(L - 1, Math.round(lettre.x1) - 1);
        var haut = -1;
        var bas = -1;
        for (var y = yMin; y < yMax; y++) {
          for (var x = xa; x <= xb; x++) {
            if (pixels[(y * L + x) * 4] > 110) {
              if (haut < 0) haut = y;
              bas = y;
              break;
            }
          }
        }
        if (haut < 0) { haut = ligne.milieu - ligne.taille * 0.35; bas = ligne.milieu + ligne.taille * 0.3; }
        // Dans la rangée du bas, le morceau d'encre le plus proche du milieu de la lettre.
        var milieuX = (lettre.x0 + lettre.x1) / 2;
        var pied = milieuX;
        var meilleur = 1e9;
        var debutRun = -1;
        for (var x2 = xa; x2 <= xb + 1; x2++) {
          var encre = x2 <= xb && pixels[(bas * L + x2) * 4] > 110;
          if (encre && debutRun < 0) debutRun = x2;
          if (!encre && debutRun >= 0) {
            var c = (debutRun + x2 - 1) / 2;
            if (Math.abs(c - milieuX) < meilleur) { meilleur = Math.abs(c - milieuX); pied = c; }
            debutRun = -1;
          }
        }
        lettre.haut = haut;
        lettre.bas = bas;
        lettre.cx = milieuX;
        lettre.piedX = pied;
        lettre.piedY = bas - ligne.taille * 0.015;
      });
    });

    mise = {
      L: L, H: H,
      ems: [infos[0].taille, infos[1].taille],
      milieux: [infos[0].milieu, infos[1].milieu],
      lignes: [
        { lettres: infos[0].lettres, em: infos[0].taille, retard: 0 },
        { lettres: infos[1].lettres, em: infos[1].taille, retard: REGLAGES.retardBientot }
      ]
    };
    mise.lignes.forEach(trajet);
    mise.duree = Math.max.apply(null, mise.lignes.map(function (lg) {
      return lg.retard + lg.duree;
    })) + REGLAGES.dureeGlitch + 0.1;

    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);   // le flou va être réécrit : il ne doit plus être lu
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texMasque);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, toile);
    [[texTemp, fboTemp], [texFlous, fboFlous]].forEach(function (paire) {
      gl.bindTexture(gl.TEXTURE_2D, paire[0]);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, L, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, paire[1]);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, paire[0], 0);
    });

    // Trois flous : un court (rouge), un large (vert, le halo), un moyen (bleu, l'enveloppe du blob).
    var court = mise.ems[0] * 0.06 / 4;
    var large = mise.ems[0] * 0.28 / 4;
    var moyen = mise.ems[0] * 0.15 / 4;
    gl.useProgram(progFlou.p);
    gl.uniform2f(progFlou.u.uTaille, L, H);
    gl.uniform1i(progFlou.u.uSource, 0);
    gl.activeTexture(gl.TEXTURE0);
    gl.viewport(0, 0, L, H);
    passe(texMasque, fboTemp, [court, 0], [true, true, true, true]);
    passe(texTemp, fboFlous, [0, court], [true, false, false, false]);
    passe(texFlous, fboTemp, [large, 0], [true, true, true, true]);
    passe(texTemp, fboFlous, [0, large], [false, true, false, false]);
    // Le flou moyen part du flou court, déjà doux : parti des lettres nettes, il laisserait une trame.
    passe(texFlous, fboTemp, [moyen, 0], [true, true, true, true]);
    passe(texTemp, fboFlous, [0, moyen], [false, false, true, false]);
    gl.colorMask(true, true, true, true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return true;
  }

  function passe(source, cible, pas, couleurs) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, cible);
    gl.colorMask(couleurs[0], couleurs[1], couleurs[2], couleurs[3]);
    gl.bindTexture(gl.TEXTURE_2D, source);
    gl.uniform2f(progFlou.u.uPas, pas[0], pas[1]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // ——— Où en est le blob, à l'instant t ———

  function borne(x) { return Math.max(0, Math.min(1, x)); }
  function lisse(x) { x = borne(x); return x * x * (3 - 2 * x); }

  // Le trajet du blob sur une ligne, d'un seul mouvement : il arrive très vite de la gauche (comme une
  // fusée), traverse les lettres d'un pas égal, sans s'arrêter, puis repart très vite à droite. On en
  // tire une fois pour toutes l'instant où il passe à chaque abscisse (le pas : un centième de lettre).
  function trajet(lg) {
    var em = lg.em;
    var a = lg.lettres[0].x0;
    var b = lg.lettres[lg.lettres.length - 1].x1;
    var v = (b - a) / REGLAGES.traversee;
    lg.depart = a - 1.5 * em;
    lg.fin = b + 1.5 * em;
    lg.pasX = Math.max(1, 0.01 * em);
    lg.instants = [];
    var t = 0;
    for (var x = lg.depart; x <= lg.fin + lg.pasX; x += lg.pasX) {
      lg.instants.push(t);
      t += lg.pasX / (v * (1 + REGLAGES.elan * elan(lg, x)));
    }
    lg.duree = t;
    lg.haut = Math.min.apply(null, lg.lettres.map(function (l) { return l.haut; }));
    lg.bas = Math.max.apply(null, lg.lettres.map(function (l) { return l.bas; }));
  }
  // 1 hors du mot (il file), 0 dans les lettres (le pas égal), et un passage doux entre les deux.
  function elan(lg, x) {
    var a = lg.lettres[0].x0;
    var b = lg.lettres[lg.lettres.length - 1].x1;
    return (1 - lisse((x - (a - 0.9 * lg.em)) / (0.9 * lg.em))) + lisse((x - b) / (0.9 * lg.em));
  }
  // Où est le blob t secondes après son départ (le trajet lu à l'envers).
  function position(lg, t) {
    var ins = lg.instants;
    if (t <= 0) return lg.depart;
    if (t >= lg.duree) return lg.fin;
    var bas = 0;
    var haut = ins.length - 1;
    while (haut - bas > 1) {
      var mi = (bas + haut) >> 1;
      if (ins[mi] <= t) bas = mi; else haut = mi;
    }
    var f = (t - ins[bas]) / Math.max(1e-6, ins[haut] - ins[bas]);
    return lg.depart + (bas + f) * lg.pasX;
  }
  // L'instant où le blob passe à l'abscisse x.
  function instant(lg, x) {
    var i = Math.max(0, Math.min(lg.instants.length - 1, Math.round((x - lg.depart) / lg.pasX)));
    return lg.instants[i];
  }
  // Un hasard fixé pour chaque lettre et chaque passage (le même d'une image à l'autre).
  function alea(i) { var s = Math.sin(i * 12.9898 + graine * 78.233) * 43758.5453; return s - Math.floor(s); }

  var fenetres = new Float32Array(8);
  var corps = new Float32Array(8);
  var trainees = new Float32Array(8);
  var gouttes = new Float32Array(GOUTTES_MAX * 4);
  var gouttes2 = new Float32Array(GOUTTES_MAX * 4);
  var boites = new Float32Array(GLITCHS_MAX * 4);
  var boites2 = new Float32Array(GLITCHS_MAX * 4);

  function calculer(t) {
    var nGouttes = 0;
    var nBoites = 0;
    gouttes2.fill(0);
    boites2.fill(0);
    mise.lignes.forEach(function (lg, n) {
      var lettres = lg.lettres;
      var nb = lettres.length;
      var em = lg.em;
      var tl = t - lg.retard;
      var centre = position(lg, tl);
      var file = elan(lg, centre);                 // 0 dans les lettres, 1 quand il file en entrant ou en sortant
      // Il apparaît en entrant, et s'efface en sortant.
      var presence = tl < 0 ? 0 : lisse((centre - lg.depart) / (0.5 * em)) * (1 - lisse((centre - (lg.fin - 0.5 * em)) / (0.5 * em)));

      // La fenêtre où les lettres sont enveloppées glisse avec lui, sans à-coup.
      fenetres.set([centre, (lg.haut + lg.bas) / 2, 0.36 * em, (lg.bas - lg.haut) / 2 + 0.04 * em], n * 4);
      // Son corps, étiré comme un liquide visqueux en mouvement, et sa traîne, plus longue quand il file.
      corps.set([(0.2 + 0.16 * file) * em, (0.19 - 0.04 * file) * em, presence, em], n * 4);
      trainees.set([(0.2 + 0.3 * file) * em, (0.16 + 0.22 * file) * em, (0.12 - 0.03 * file) * em, 0.55], n * 4);

      lettres.forEach(function (lettre, k) {
        // La goutte : elle naît sous la lettre quand le blob la quitte, s'étire, se détache, tombe et s'efface.
        var tau = tl - instant(lg, lettre.x1 + 0.15 * em);
        if (tau >= 0 && tau < 0.5 && alea(n * 31 + k) < REGLAGES.gouttes && nGouttes < GOUTTES_MAX) {
          var taille = 0.75 + 0.4 * alea(n * 31 + k + 0.5);
          var r0 = 0.05 * em * taille;
          var yGoutte, rayon, col, force;
          if (tau < 0.13) {
            var g = tau / 0.13;
            yGoutte = lettre.piedY + (0.02 + 0.1 * g) * em;
            rayon = r0 * (0.55 + 0.45 * g);
            col = 0.024 * em * taille;
          } else {
            var ff = tau - 0.13;
            yGoutte = lettre.piedY + 0.12 * em + 2.2 * em * ff * ff;
            rayon = r0;
            col = 0.024 * em * taille * Math.max(0, 1 - ff / 0.07);
          }
          force = 1 - lisse((tau - 0.2) / 0.25);
          gouttes.set([lettre.piedX, lettre.piedY, yGoutte, rayon], nGouttes * 4);
          gouttes2.set([col, force, 0, 0], nGouttes * 4);
          nGouttes++;
        }
        // Le glitch : une fois le blob passé, la lettre redevenue dorée glitche un instant.
        var tg = tl - instant(lg, lettre.x1 + 0.36 * em);
        if (tg >= 0 && tg < REGLAGES.dureeGlitch && nBoites < GLITCHS_MAX) {
          var forceG = lisse(tg / 0.05) * (1 - lisse((tg - REGLAGES.dureeGlitch * 0.55) / (REGLAGES.dureeGlitch * 0.45)));
          boites.set([lettre.x0 - 0.07 * em, lettre.haut - 0.06 * em, lettre.x1 + 0.07 * em, lettre.bas + 0.06 * em], nBoites * 4);
          boites2.set([forceG, alea(n * 31 + k + 0.25) * 10, em, 0], nBoites * 4);
          nBoites++;
        }
      });
    });
  }

  // Dessine le titre : au repos (t < 0), ou t secondes après le début d'un passage.
  function dessiner(t) {
    if (!mise) return;
    var actif = t >= 0;
    if (actif) calculer(t);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, mise.L, mise.H);
    gl.colorMask(true, true, true, true);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(progTitre.p);
    var v = progTitre.u;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texMasque);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, texFlous);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(v.uMasque, 0);
    gl.uniform1i(v.uFlous, 1);
    gl.uniform2f(v.uTaille, mise.L, mise.H);
    gl.uniform2f(v.uEms, mise.ems[0], mise.ems[1]);
    gl.uniform2f(v.uMilieux, mise.milieux[0], mise.milieux[1]);
    gl.uniform1f(v.uTemps, Math.max(0, t));
    gl.uniform1f(v.uActif, actif ? 1 : 0);
    if (actif) {
      gl.uniform4fv(v.uFenetre, fenetres);
      gl.uniform4fv(v.uCorps, corps);
      gl.uniform4fv(v.uTrainee, trainees);
      gl.uniform4fv(v.uGoutte, gouttes);
      gl.uniform4fv(v.uGoutte2, gouttes2);
      gl.uniform4fv(v.uBoite, boites);
      gl.uniform4fv(v.uBoite2, boites2);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  // ——— Le calendrier des passages ———

  var graine = 0.37;
  var enCours = false;
  var debut = 0;
  var minuterie = 0;

  function auHasard(ecart) { return ecart[0] + Math.random() * (ecart[1] - ecart[0]); }

  function programmer(secondes) {
    clearTimeout(minuterie);
    minuterie = setTimeout(lancer, secondes * 1000);
  }

  function lancer() {
    if (document.hidden || (reduit && reduit.matches)) return;
    enCours = true;
    graine = Math.random();
    debut = performance.now();
    requestAnimationFrame(image);
  }

  function image(maintenant) {
    var t = Math.max(0, (maintenant - debut) / 1000);
    if (!mise || t >= mise.duree) {
      enCours = false;
      dessiner(-1);                    // l'or intact ; plus rien ne se calcule jusqu'au prochain passage
      programmer(auHasard(REGLAGES.intervalle));
      return;
    }
    dessiner(t);
    requestAnimationFrame(image);
  }

  function lireArret() {
    var m = /arret=([0-9.]+)/.exec((window.location.search || '') + (window.location.hash || ''));
    return m ? borne(parseFloat(m[1])) : null;
  }

  function dessinerArret() { dessiner(arret * mise.duree); }

  function demarrer() {
    try {
      if (!mettreEnPage()) return;
    } catch (e) {
      return;
    }
    if (arret !== null) {
      dessinerArret();
    } else {
      dessiner(-1);
      programmer(auHasard(REGLAGES.premierPassage));
    }
    document.documentElement.classList.add('anime');   // le texte de la page s'efface derrière le canevas

    var attente = 0;
    window.addEventListener('resize', function () {
      clearTimeout(attente);
      attente = setTimeout(function () {
        if (mettreEnPage() && !enCours) {
          if (arret !== null) dessinerArret(); else dessiner(-1);
        }
      }, 120);
    });
    document.addEventListener('visibilitychange', function () {
      if (arret !== null) return;
      if (document.hidden) clearTimeout(minuterie);
      else if (!enCours) programmer(auHasard(REGLAGES.premierPassage));
    });
    canevas.addEventListener('webglcontextlost', function (e) {
      e.preventDefault();
      clearTimeout(minuterie);
      mise = null;
      document.documentElement.classList.remove('anime');   // la carte graphique s'est retirée : le texte revient
    });
  }

  // On attend la police : le masque des lettres doit être dessiné avec elle.
  if (document.fonts && document.fonts.load) {
    Promise.all([document.fonts.load('100px "IM Fell English"'), document.fonts.ready]).then(demarrer, demarrer);
  } else {
    setTimeout(demarrer, 400);
  }
})();
