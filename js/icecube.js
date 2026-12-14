/**
 * Modus 4 (v2): Fotorealistischer schmelzender Eiswürfel & spiegelnde Wasserpfütze
 * - Eine einzige nahtlose, organische 3D-Eis-Silhouette (keine zusammengesetzten Teil-Polygone!)
 * - Echte Formveränderung beim Schmelzen: kantiger Eiswürfel -> asymmetrisch abgerundeter Block
 *   -> glänzendes rundes Eis-Kissen -> dünner kristallklarer Eissplitter bei 00:00
 * - Frostiger Luftblasen-Kern löst sich langsam auf; Schmelztropfen erzeugen Wellenringe auf der Pfütze
 */

function createRng(seed = 0x1ce02026) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Headless-fähige Physik-Engine für Schmelzvolumen, Form-Morphing, Pfütze, Tropfen & Ripples.
 */
export class IceCubePhysics {
  constructor(seed = 20261214) {
    this.rng = createRng(seed);
    this.bubbles = [];
    this.cracks = [];
    this._initInternalCrystalFeatures();
    this.reset();
  }

  _initInternalCrystalFeatures() {
    for (let i = 0; i < 28; i++) {
      // Mehr Bläschen im frostigen Kern als am klaren Rand
      const rDist = Math.pow(this.rng(), 1.35) * 0.42;
      const ang = this.rng() * Math.PI * 2;
      this.bubbles.push({
        x: Math.cos(ang) * rDist,
        y: Math.sin(ang) * rDist * 0.85,
        r: 0.012 + this.rng() * 0.032,
        alpha: 0.28 + this.rng() * 0.44,
      });
    }
    for (let i = 0; i < 5; i++) {
      const x0 = (this.rng() - 0.5) * 0.46;
      const y0 = (this.rng() - 0.5) * 0.4;
      const ang = this.rng() * Math.PI * 2;
      const len = 0.14 + this.rng() * 0.2;
      this.cracks.push({
        x0,
        y0,
        x1: x0 + Math.cos(ang) * len,
        y1: y0 + Math.sin(ang) * len,
        xm: x0 + Math.cos(ang + 0.3) * len * 0.5,
        ym: y0 + Math.sin(ang + 0.3) * len * 0.5,
      });
    }
  }

  reset() {
    this.time = 0;
    this.progress = 0;
    this.cubeScale = 1.0;        // Gesamtmaß [1 -> 0]
    this.widthScale = 1.0;       // Breite schmilzt etwas langsamer als Höhe
    this.heightScale = 1.0;      // Höhe schmilzt stärker -> Würfel flacht realistisch ab!
    this.aspectRatio = 1.0;      // heightScale / widthScale (1.0 -> ~0.42)
    this.meltRoundness = 0.14;   // Weichheit der Kanten [0.14 -> 0.50]
    this.frostCoreOpacity = 1.0; // Weißer Frostkern klärt sich beim Schmelzen auf
    this.puddleFraction = 0.06;  // [0.06 -> 1.0]
    this.melted = false;

    this.drops = [];
    this.ripples = [];
    this.mist = [];
    this._dropAcc = 0;
    this._mistAcc = 0;
  }

  step(dtSec, elapsedMs, durationMs, isRunning) {
    const dt = Math.min(0.05, Math.max(0.001, dtSec));
    this.time += dt;

    const safeDur = Math.max(1000, durationMs);
    const progress = Math.max(0, Math.min(1, elapsedMs / safeDur));
    this.progress = progress;

    // 1. Realistische Schmelz-Formveränderung (nicht nur proportionales Schrumpfen!):
    //    - Anfang: kompakter 3D-Eiswürfel (width ~1.0, height ~1.0)
    //    - Mitte: rundet oben stark ab, wird sichtbar flacher & weicher (Kissen-Form)
    //    - Ende: dünner glitzernder Eissplitter, exakt 0 bei 00:00
    if (progress >= 1.0) {
      if (!this.melted) {
        this.melted = true;
        this.ripples.push({ x: 0, y: 0, radius: 0.04, maxRadius: 0.94, age: 0, maxAge: 2.0 });
      }
      this.cubeScale = 0;
      this.widthScale = 0;
      this.heightScale = 0;
      this.aspectRatio = 0.4;
      this.meltRoundness = 0.5;
      this.frostCoreOpacity = 0;
      this.puddleFraction = 1.0;
    } else {
      this.melted = false;
      const rem = 1 - progress;
      this.widthScale = Math.pow(rem, 0.36);
      this.heightScale = Math.pow(rem, 0.58);
      this.cubeScale = Math.pow(rem, 0.44);
      this.aspectRatio = this.widthScale > 0.001 ? this.heightScale / this.widthScale : 0.4;
      this.meltRoundness = 0.14 + 0.36 * Math.pow(progress, 0.65);
      // Frostiger Luftkern im Inneren verschwindet ab ~75% -> Rest wird glasklar!
      this.frostCoreOpacity = Math.max(0, 1 - progress * 1.32);
      this.puddleFraction = Math.min(1, 0.06 + 0.94 * Math.pow(progress, 0.54));
    }

    // 2. Ablaufende Schmelzwasser-Tropfen & kühler Kondensationsnebel
    if (isRunning && !this.melted && this.cubeScale > 0.1) {
      const rate = Math.min(2.6, Math.max(0.75, 14_000 / safeDur));
      this._dropAcc += dt * rate;
      if (this._dropAcc >= 1) {
        this._dropAcc -= 1;
        if (this.drops.length < 10) {
          this.drops.push({
            xNorm: (this.rng() - 0.5) * 0.78,
            yFrac: 0.18 + this.rng() * 0.32,
            vy: 0.24 + this.rng() * 0.2,
            size: 2.1 + this.rng() * 1.5,
          });
        }
      }

      if (progress < 0.72) {
        this._mistAcc += dt * 4.2 * this.cubeScale;
        if (this._mistAcc >= 1) {
          this._mistAcc -= 1;
          if (this.mist.length < 16) {
            this.mist.push({
              x: (this.rng() - 0.5) * 0.88 * this.widthScale,
              y: -(0.22 + this.rng() * 0.58) * this.heightScale,
              vx: (this.rng() - 0.5) * 14,
              vy: 12 + this.rng() * 12,
              radius: 10 + this.rng() * 14,
              age: 0,
              maxAge: 1.5 + this.rng() * 1.0,
            });
          }
        }
      }
    }

    // Tropfen gleiten bis zur Pfütze & lösen Wellenringe (Ripples) aus
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.vy += 1.45 * dt;
      d.yFrac += d.vy * dt;
      if (d.yFrac >= 1.0) {
        if (this.ripples.length < 12) {
          this.ripples.push({
            x: d.xNorm * this.widthScale * 0.44,
            y: (this.rng() - 0.5) * 0.12,
            radius: 0.04,
            maxRadius: 0.44 + this.rng() * 0.46,
            age: 0,
            maxAge: 1.3 + this.rng() * 0.7,
          });
        }
        this.drops.splice(i, 1);
      }
    }

    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i];
      r.age += dt;
      if (r.age >= r.maxAge) {
        this.ripples.splice(i, 1);
        continue;
      }
      const k = r.age / r.maxAge;
      r.radius = 0.04 + (r.maxRadius - 0.04) * (1 - Math.pow(1 - k, 2.2));
    }

    for (let i = this.mist.length - 1; i >= 0; i--) {
      const m = this.mist[i];
      m.age += dt;
      if (m.age >= m.maxAge) {
        this.mist.splice(i, 1);
        continue;
      }
      m.x += (m.vx / 140) * dt;
      m.y += (m.vy / 140) * dt;
      m.radius += dt * 7;
    }
  }
}

/**
 * Nahtloser 3D-Canvas-Renderer (v2) für den organisch schmelzenden Eiswürfel.
 */
export class IceCubeScene {
  constructor() {
    this.physics = new IceCubePhysics();
    this.width = 0;
    this.height = 0;
    this.dpr = 1;

    this.layout = {
      cx: 0,
      surfaceY: 0,
      maxW: 0,
      maxH: 0,
      maxPuddleRx: 0,
      maxPuddleRy: 0,
    };
  }

  resize(width, height, dpr) {
    this.width = width;
    this.height = height;
    this.dpr = dpr;

    const safeTop = Math.max(135, height * 0.18);
    const safeBottom = Math.max(138, height * 0.185);
    const availH = Math.max(220, height - safeTop - safeBottom);

    const maxSize = Math.min(width * 0.42, availH * 0.4, 168);
    const surfaceY = safeTop + availH * 0.67;
    const maxPuddleRx = Math.min(width * 0.45, maxSize * 1.48);
    const maxPuddleRy = maxPuddleRx * 0.34;

    this.layout = {
      cx: width * 0.5,
      surfaceY,
      maxW: maxSize,
      maxH: maxSize * 0.94,
      maxPuddleRx,
      maxPuddleRy,
    };
  }

  reset() {
    this.physics.reset();
  }

  update(dtSec, timerState) {
    this.physics.step(
      dtSec,
      timerState.elapsedMs,
      timerState.durationMs,
      timerState.isRunning
    );
  }

  render(ctx) {
    const p = this.physics;
    const { cx, surfaceY, maxW, maxH, maxPuddleRx, maxPuddleRy } = this.layout;
    const curW = maxW * p.widthScale;
    const curH = maxH * p.heightScale;

    // 1. Kühle arktische OLED-Atmosphäre
    const bgGlow = ctx.createRadialGradient(cx, surfaceY - curH * 0.35, 10, cx, surfaceY, this.width * 0.85);
    bgGlow.addColorStop(0, 'rgba(116, 212, 248, 0.13)');
    bgGlow.addColorStop(0.45, 'rgba(32, 96, 146, 0.048)');
    bgGlow.addColorStop(1, 'rgba(5, 5, 7, 0)');
    ctx.fillStyle = bgGlow;
    ctx.fillRect(0, 0, this.width, this.height);

    // 2. Organische, spiegelnde Wasserpfütze darunter
    const puddleRx = maxPuddleRx * (0.28 + 0.72 * p.puddleFraction);
    const puddleRy = maxPuddleRy * (0.28 + 0.72 * p.puddleFraction);
    this._renderPuddle(ctx, cx, surfaceY, puddleRx, puddleRy, curW, curH);

    // 3. Zarter kalter Kondensationsnebel
    this._renderMist(ctx, cx, surfaceY, maxW);

    // 4. Einziger, nahtloser, organisch schmelzender 3D-Eiswürfel
    if (curW > 2.5 && curH > 1.8) {
      this._renderUnifiedIceCube(ctx, cx, surfaceY, curW, curH, p.progress);
    }
  }

  _renderPuddle(ctx, cx, surfaceY, rx, ry, curW, curH) {
    const p = this.physics;

    ctx.save();
    ctx.beginPath();
    const segs = 56;
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const lobe =
        1 +
        Math.sin(a * 3 + 0.8) * 0.08 * p.puddleFraction +
        Math.cos(a * 5 - 1.1) * 0.045 * p.puddleFraction +
        Math.sin(a * 2 + 2.2) * 0.06;
      const x = cx + Math.cos(a) * rx * lobe;
      const y = surfaceY + Math.sin(a) * ry * lobe;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.closePath();

    const waterGrad = ctx.createRadialGradient(
      cx - rx * 0.15,
      surfaceY - ry * 0.18,
      rx * 0.08,
      cx,
      surfaceY,
      rx * 1.08
    );
    waterGrad.addColorStop(0, 'rgba(138, 226, 255, 0.35)');
    waterGrad.addColorStop(0.48, 'rgba(62, 162, 212, 0.25)');
    waterGrad.addColorStop(0.84, 'rgba(26, 90, 136, 0.22)');
    waterGrad.addColorStop(1, 'rgba(148, 228, 255, 0.34)');
    ctx.fillStyle = waterGrad;
    ctx.fill();

    ctx.save();
    ctx.clip();

    if (curW > 4) {
      // Sanfte Spiegelung des Eiswürfels im Wasser
      const reflGrad = ctx.createLinearGradient(0, surfaceY - 2, 0, surfaceY + curH * 0.55);
      reflGrad.addColorStop(0, 'rgba(205, 246, 255, 0.3)');
      reflGrad.addColorStop(0.55, 'rgba(115, 208, 245, 0.11)');
      reflGrad.addColorStop(1, 'rgba(80, 175, 220, 0)');
      ctx.fillStyle = reflGrad;
      ctx.beginPath();
      ctx.ellipse(cx, surfaceY + curH * 0.16, curW * 0.56, Math.max(4, curH * 0.24), 0, 0, Math.PI * 2);
      ctx.fill();

      // Kontaktschatten direkt unter dem Eis
      const contact = ctx.createRadialGradient(cx, surfaceY + 1, 2, cx, surfaceY + 1, curW * 0.58);
      contact.addColorStop(0, 'rgba(5, 22, 36, 0.52)');
      contact.addColorStop(0.72, 'rgba(8, 30, 48, 0.16)');
      contact.addColorStop(1, 'rgba(8, 30, 48, 0)');
      ctx.fillStyle = contact;
      ctx.beginPath();
      ctx.ellipse(cx, surfaceY + 1, curW * 0.58, Math.max(4, curW * 0.18), 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Konzentrische Wellenringe (Ripples)
    for (let i = 0; i < p.ripples.length; i++) {
      const r = p.ripples[i];
      const alpha = Math.pow(1 - r.age / r.maxAge, 1.5) * 0.55;
      if (alpha < 0.01) continue;
      ctx.strokeStyle = `rgba(218, 248, 255, ${alpha.toFixed(3)})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(
        cx + r.x * rx,
        surfaceY + r.y * ry,
        r.radius * rx,
        r.radius * ry,
        0,
        0,
        Math.PI * 2
      );
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(232, 250, 255, 0.34)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.ellipse(cx, surfaceY, rx * 0.94, ry * 0.92, 0, Math.PI * 0.12, Math.PI * 0.85);
    ctx.stroke();

    ctx.restore();

    ctx.strokeStyle = 'rgba(186, 238, 255, 0.36)';
    ctx.lineWidth = 1.15;
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Projiziert einen 3D-Punkt (x, y, z) im Raum auf die 2D-Bühne (3/4-Perspektive).
   * Gemeinsame 3D-Eckpunkte garantieren 100% nahtlose Flächen ohne Lücken!
   */
  _project3D(x, y, z, cx, baseY) {
    const yaw = 0.46;   // ~26° 3/4-Drehung: breite helle Vorderseite + klare rechte 3D-Flanke
    const pitch = 0.39; // ~22° Blick leicht von oben -> plastische Oberseite!
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);

    const x1 = x * cosY - z * sinY;
    const z1 = x * sinY + z * cosY;
    return {
      x: cx + x1,
      y: baseY - y * cosP + z1 * sinP,
    };
  }

  /** Zeichnet ein Polygon mit geschmeidig abgerundeten 3D-Kanten (quadratische Bézier-Fasen). */
  _traceRoundedPoly(ctx, pts, bevelFrac) {
    const n = pts.length;
    const r = Math.max(0.02, Math.min(0.42, bevelFrac));
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const prev = pts[(i - 1 + n) % n];
      const curr = pts[i];
      const next = pts[(i + 1) % n];
      const inX = curr.x + (prev.x - curr.x) * r;
      const inY = curr.y + (prev.y - curr.y) * r;
      const outX = curr.x + (next.x - curr.x) * r;
      const outY = curr.y + (next.y - curr.y) * r;
      if (i === 0) ctx.moveTo(inX, inY);
      else ctx.lineTo(inX, inY);
      ctx.quadraticCurveTo(curr.x, curr.y, outX, outY);
    }
    ctx.closePath();
  }

  /**
   * Rendert den echt 3D-projizierten, nahtlos abgerundeten Eiswürfel:
   * - 8 gemeinsame 3D-Eckpunkte mit organischem 3D-Schmelz-Morphing (flacht ab, verjüngt oben, rundet ab)
   * - Durchscheinende innere 3D-Rückkanten (echte Kristallglas-Optik!)
   * - 3 klar definierte, nahtlos verbundene 3D-Flächen (Oberseite, linke Front, rechte Flanke)
   */
  _renderUnifiedIceCube(ctx, cx, surfaceY, w, h, progress) {
    const p = this.physics;
    const melt = Math.pow(progress, 0.72);
    const rx = w * 0.44;
    const rz = w * 0.44;
    const baseY = surfaceY - rz * 0.14;

    // Organische 3D-Schmelz-Verformung:
    // Oben zieht sich der Würfel beim Schmelzen leicht konisch ein, rechts-hinten schmilzt er leicht tiefer
    const topScale = 1 - (0.04 + melt * 0.24);
    const asymDrop = Math.sin(progress * Math.PI) * h * 0.12;
    const bevel = 0.11 + melt * 0.28; // von kantigem 3D-Eiswürfel -> rundes geschmolzenes 3D-Kissen

    // 8 gemeinsame 3D-Eckpunkte (Boden y=0, Deckfläche y=h)
    const bBL = this._project3D(-rx, 0, -rz, cx, baseY);
    const bBR = this._project3D(rx, 0, -rz, cx, baseY);
    const bFR = this._project3D(rx, 0, rz, cx, baseY);
    const bFL = this._project3D(-rx, 0, rz, cx, baseY);

    const tBL = this._project3D(-rx * topScale, h * (1 - melt * 0.04), -rz * topScale, cx, baseY);
    const tBR = this._project3D(rx * topScale, h - asymDrop, -rz * topScale, cx, baseY);
    const tFR = this._project3D(rx * topScale, h - asymDrop * 0.45, rz * topScale, cx, baseY);
    const tFL = this._project3D(-rx * topScale, h, rz * topScale, cx, baseY);

    const outerHull = [tBL, tBR, bBR, bFR, bFL, tFL];
    const topFace = [tBL, tBR, tFR, tFL];
    const leftFrontFace = [tFL, tFR, bFR, bFL];
    const rightSideFace = [tFR, tBR, bBR, bFR];

    const center3D = this._project3D(0, h * 0.48, 0, cx, baseY);
    const minY = Math.min(tBL.y, tBR.y, tFR.y, tFL.y);
    const maxY = Math.max(bBL.y, bBR.y, bFR.y, bFL.y);

    ctx.save();

    // 1. Einheitliche abgerundete 3D-Außenkontur als Clip-Maske (garantiert 0 Lücken!)
    this._traceRoundedPoly(ctx, outerHull, bevel);
    const baseGlass = ctx.createLinearGradient(tFL.x, minY, bBR.x, maxY);
    baseGlass.addColorStop(0, 'rgba(220, 248, 255, 0.72)');
    baseGlass.addColorStop(0.45, 'rgba(122, 208, 244, 0.56)');
    baseGlass.addColorStop(1, 'rgba(26, 94, 146, 0.74)');
    ctx.fillStyle = baseGlass;
    ctx.fill();

    ctx.save();
    ctx.clip();

    // 2. Durchscheinende 3D-Rückkanten im transparenten Eis (stärkstes 3D-Tiefensignal!)
    ctx.save();
    ctx.strokeStyle = 'rgba(205, 245, 255, 0.24)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(tBL.x, tBL.y);
    ctx.lineTo(bBL.x, bBL.y);
    ctx.lineTo(bFL.x, bFL.y);
    ctx.moveTo(bBL.x, bBL.y);
    ctx.lineTo(bBR.x, bBR.y);
    ctx.stroke();
    ctx.restore();

    // 3. Linke Vorderfläche (helles, lichtdurchflutetes Gletscher-Aqua)
    this._traceRoundedPoly(ctx, leftFrontFace, bevel * 0.35);
    const lfGrad = ctx.createLinearGradient(tFL.x, tFL.y, bFR.x, bFR.y);
    lfGrad.addColorStop(0, 'rgba(218, 248, 255, 0.52)');
    lfGrad.addColorStop(0.5, 'rgba(126, 212, 246, 0.34)');
    lfGrad.addColorStop(1, 'rgba(48, 138, 192, 0.44)');
    ctx.fillStyle = lfGrad;
    ctx.fill();

    // 4. Rechte 3D-Seitenfläche (tieferes arktisches Blau-Cyan -> sofort klare 3D-Körperlichkeit!)
    this._traceRoundedPoly(ctx, rightSideFace, bevel * 0.35);
    const rsGrad = ctx.createLinearGradient(tFR.x, tFR.y, bBR.x, bBR.y);
    rsGrad.addColorStop(0, 'rgba(84, 184, 228, 0.44)');
    rsGrad.addColorStop(0.55, 'rgba(34, 118, 174, 0.54)');
    rsGrad.addColorStop(1, 'rgba(14, 62, 108, 0.68)');
    ctx.fillStyle = rsGrad;
    ctx.fill();

    // 5. Obere 3D-Deckfläche (helles Studio-Oberlicht, sanft abgerundet beim Schmelzen)
    this._traceRoundedPoly(ctx, topFace, bevel * 0.45);
    const topGrad = ctx.createLinearGradient(tBL.x, tBL.y, tFR.x, tFR.y);
    topGrad.addColorStop(0, 'rgba(250, 254, 255, 0.78)');
    topGrad.addColorStop(0.52, 'rgba(202, 242, 255, 0.56)');
    topGrad.addColorStop(1, 'rgba(138, 218, 248, 0.42)');
    ctx.fillStyle = topGrad;
    ctx.fill();

    // 6. Frostig-weißer 3D-Luftkern im Zentrum (klärt sich beim Schmelzen auf!)
    if (p.frostCoreOpacity > 0.02) {
      const coreR = Math.min(w, h) * (0.34 * p.frostCoreOpacity + 0.06);
      const coreGrad = ctx.createRadialGradient(center3D.x, center3D.y, coreR * 0.08, center3D.x, center3D.y, coreR);
      coreGrad.addColorStop(0, `rgba(248, 254, 255, ${(0.58 * p.frostCoreOpacity).toFixed(3)})`);
      coreGrad.addColorStop(0.55, `rgba(204, 242, 255, ${(0.22 * p.frostCoreOpacity).toFixed(3)})`);
      coreGrad.addColorStop(1, 'rgba(165, 226, 250, 0)');
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.ellipse(center3D.x, center3D.y, coreR * 1.15, coreR * 0.85, -0.1, 0, Math.PI * 2);
      ctx.fill();
    }

    // Eingefrorene Luftbläschen & feine innere Lichtbrechungs-Risse
    for (let i = 0; i < p.bubbles.length; i++) {
      const b = p.bubbles[i];
      const bx = center3D.x + b.x * w * 0.85;
      const by = center3D.y + b.y * h * 0.82;
      const br = Math.max(0.65, b.r * Math.min(w, h));
      ctx.fillStyle = `rgba(248, 254, 255, ${(b.alpha * (0.35 + p.frostCoreOpacity * 0.65)).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.strokeStyle = `rgba(242, 252, 255, ${(0.28 * (0.4 + p.frostCoreOpacity * 0.6)).toFixed(3)})`;
    ctx.lineWidth = 0.9;
    for (let i = 0; i < p.cracks.length; i++) {
      const c = p.cracks[i];
      ctx.beginPath();
      ctx.moveTo(center3D.x + c.x0 * w * 0.78, center3D.y + c.y0 * h * 0.78);
      ctx.quadraticCurveTo(
        center3D.x + c.xm * w * 0.78,
        center3D.y + c.ym * h * 0.78,
        center3D.x + c.x1 * w * 0.78,
        center3D.y + c.y1 * h * 0.78
      );
      ctx.stroke();
    }

    // 7. Scharfe feuchte 3D-Glanzkanten entlang des vorderen Y-Grats (Oberkante & vordere Mittelkante!)
    const ridgeAlpha = Math.max(0.28, 0.82 - melt * 0.42);
    ctx.strokeStyle = `rgba(255, 255, 255, ${ridgeAlpha.toFixed(3)})`;
    ctx.lineWidth = Math.max(1.2, 2.2 - melt * 0.6);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(tFL.x + (tFR.x - tFL.x) * 0.14, tFL.y + (tFR.y - tFL.y) * 0.14);
    ctx.lineTo(tFR.x, tFR.y);
    ctx.lineTo(tBR.x + (tFR.x - tBR.x) * 0.14, tBR.y + (tFR.y - tBR.y) * 0.14);
    ctx.stroke();

    // Vertikale vordere 3D-Kante (tFR -> bFR)
    const vertRidgeGrad = ctx.createLinearGradient(tFR.x, tFR.y, bFR.x, bFR.y);
    vertRidgeGrad.addColorStop(0, `rgba(255, 255, 255, ${(ridgeAlpha * 0.95).toFixed(3)})`);
    vertRidgeGrad.addColorStop(0.55, `rgba(218, 248, 255, ${(ridgeAlpha * 0.42).toFixed(3)})`);
    vertRidgeGrad.addColorStop(1, 'rgba(200, 244, 255, 0.25)');
    ctx.strokeStyle = vertRidgeGrad;
    ctx.lineWidth = Math.max(1.1, 1.9 - melt * 0.5);
    ctx.beginPath();
    ctx.moveTo(tFR.x, tFR.y);
    ctx.lineTo(bFR.x, bFR.y);
    ctx.stroke();

    // Knackiger Glanzpunkt direkt an der vorderen 3D-Ecke tFR
    const cornerGlow = ctx.createRadialGradient(tFR.x, tFR.y, 0.5, tFR.x, tFR.y, Math.max(6, w * 0.16));
    cornerGlow.addColorStop(0, 'rgba(255, 255, 255, 0.85)');
    cornerGlow.addColorStop(0.45, 'rgba(225, 250, 255, 0.28)');
    cornerGlow.addColorStop(1, 'rgba(225, 250, 255, 0)');
    ctx.fillStyle = cornerGlow;
    ctx.beginPath();
    ctx.arc(tFR.x, tFR.y, Math.max(6, w * 0.16), 0, Math.PI * 2);
    ctx.fill();

    // 8. Helles Kaustik-Leuchten entlang der nassen Bodenkante (bFL -> bFR -> bBR)
    ctx.strokeStyle = 'rgba(222, 250, 255, 0.55)';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(bFL.x, bFL.y - 1);
    ctx.lineTo(bFR.x, bFR.y - 1);
    ctx.lineTo(bBR.x, bBR.y - 1);
    ctx.stroke();

    // 9. Ablaufende Schmelzwasser-Tropfen auf der linken & rechten 3D-Fläche
    for (let i = 0; i < p.drops.length; i++) {
      const d = p.drops[i];
      const onRight = d.xNorm > 0.15;
      const u = onRight ? (d.xNorm - 0.15) / 0.35 : (d.xNorm + 0.4) / 0.55;
      const clampedU = Math.max(0.1, Math.min(0.9, u));
      const topPt = onRight
        ? { x: tFR.x + (tBR.x - tFR.x) * clampedU, y: tFR.y + (tBR.y - tFR.y) * clampedU }
        : { x: tFL.x + (tFR.x - tFL.x) * clampedU, y: tFL.y + (tFR.y - tFL.y) * clampedU };
      const botPt = onRight
        ? { x: bFR.x + (bBR.x - bFR.x) * clampedU, y: bFR.y + (bBR.y - bFR.y) * clampedU }
        : { x: bFL.x + (bFR.x - bFL.x) * clampedU, y: bFL.y + (bFR.y - bFL.y) * clampedU };

      const dx = topPt.x + (botPt.x - topPt.x) * d.yFrac;
      const dy = topPt.y + (botPt.y - topPt.y) * d.yFrac;
      const dr = d.size * Math.max(0.55, p.cubeScale);

      ctx.fillStyle = 'rgba(225, 250, 255, 0.88)';
      ctx.beginPath();
      ctx.ellipse(dx, dy, dr * 0.7, dr * 1.18, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255, 255, 255, 0.94)';
      ctx.beginPath();
      ctx.arc(dx - dr * 0.18, dy - dr * 0.28, dr * 0.26, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();

    // 10. Gestochen scharfer kristallklarer Außen-Fresnel-Rand rund um die 3D-Kontur
    this._traceRoundedPoly(ctx, outerHull, bevel);
    const rimGrad = ctx.createLinearGradient(tBL.x, minY, bBR.x, maxY);
    rimGrad.addColorStop(0, 'rgba(255, 255, 255, 0.82)');
    rimGrad.addColorStop(0.5, 'rgba(190, 240, 255, 0.48)');
    rimGrad.addColorStop(1, 'rgba(218, 248, 255, 0.68)');
    ctx.strokeStyle = rimGrad;
    ctx.lineWidth = 1.45;
    ctx.stroke();

    ctx.restore();
  }

  _renderMist(ctx, cx, surfaceY, maxW) {
    const mist = this.physics.mist;
    for (let i = 0; i < mist.length; i++) {
      const m = mist[i];
      const life = m.age / m.maxAge;
      const alpha = Math.sin(life * Math.PI) * 0.12;
      if (alpha < 0.004) continue;
      const mx = cx + m.x * maxW;
      const my = surfaceY + m.y * maxW;
      const grad = ctx.createRadialGradient(mx, my, 1, mx, my, m.radius);
      grad.addColorStop(0, `rgba(205, 242, 255, ${alpha.toFixed(3)})`);
      grad.addColorStop(1, 'rgba(160, 220, 245, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(mx, my, m.radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}
