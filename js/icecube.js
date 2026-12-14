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
   * Zeichnet eine EINZIGE, nahtlose, organisch schmelzende Außen-Silhouette des Eiswürfels:
   * - progress=0: definierter, leicht abgerundeter 3D-Eiswürfel mit leicht eingezogener Oberdelle
   * - progress=0.5: deutlich abgerundeter, asymmetrisch angeschmolzener Eisblock (oben schmaler)
   * - progress=0.85+: flaches, weiches, glänzendes Eis-Kissen / Splitter
   */
  _traceUnifiedIceContour(ctx, cx, surfaceY, w, h, progress) {
    const hw = w * 0.5;
    const baseY = surfaceY + h * 0.05;
    const topY = baseY - h;

    // Organisches Morphing:
    // - Oben schmilzt der Würfel schmaler (topTaper) und runder als unten im kalten Wasser!
    // - Rechte Schulter schmilzt leicht asymmetrisch schneller als links (natürliches Abschmelzen!)
    const melt = Math.pow(progress, 0.72);
    const topTaper = 0.06 + melt * 0.24; // oben zieht er sich kuppelförmig zusammen
    const asymDrop = Math.sin(progress * Math.PI) * h * 0.13; // organische Asymmetrie rechts
    const topDip = (1 - melt) * h * 0.045 - melt * h * 0.12; // erst kleine Gefrier-Delle, dann runde Kuppel!
    const sideBulge = hw * (0.04 + melt * 0.08);
    const baseCurve = Math.min(h * 0.18, hw * 0.14);

    const tlX = cx - hw * (1 - topTaper);
    const tlY = topY + melt * h * 0.08;
    const trX = cx + hw * (1 - topTaper * 1.12);
    const trY = topY + melt * h * 0.12 + asymDrop;

    const blX = cx - hw;
    const brX = cx + hw;

    ctx.beginPath();
    // Start unten links (weich abgerundete Bodenkante im Wasser)
    ctx.moveTo(blX + hw * 0.22, baseY + baseCurve * 0.35);

    // Linke Außenwand hoch zur linken oberen Schulter
    ctx.bezierCurveTo(
      blX - sideBulge * 0.4,
      baseY,
      blX - sideBulge,
      baseY - h * 0.52,
      tlX,
      tlY
    );

    // Obere Kontur (erst leichte Gefrier-Mulde, später geschmolzene organische Kuppel!)
    ctx.bezierCurveTo(
      cx - hw * 0.34,
      tlY + topDip,
      cx + hw * 0.28,
      trY + topDip * 0.8,
      trX,
      trY
    );

    // Rechte Außenwand hinunter zur rechten Bodenkante
    ctx.bezierCurveTo(
      brX + sideBulge * 0.9,
      baseY - h * 0.48 + asymDrop * 0.3,
      brX + sideBulge * 0.35,
      baseY,
      brX - hw * 0.22,
      baseY + baseCurve * 0.35
    );

    // Sanft gebogene nasse Unterkante (sitzt harmonisch in der Pfütze)
    ctx.quadraticCurveTo(cx, baseY + baseCurve * 0.85, blX + hw * 0.22, baseY + baseCurve * 0.35);
    ctx.closePath();
  }

  _renderUnifiedIceCube(ctx, cx, surfaceY, w, h, progress) {
    const p = this.physics;
    const hw = w * 0.5;
    const baseY = surfaceY + h * 0.05;
    const topY = baseY - h;

    ctx.save();

    // 1. Einheitlicher äußerer Eis-Körper (alles weitere wird exakt hierauf geclippt!)
    this._traceUnifiedIceContour(ctx, cx, surfaceY, w, h, progress);

    // Transluzenter arktischer Glas-Eis-Grundkörper
    const bodyGrad = ctx.createLinearGradient(cx - hw, topY, cx + hw, baseY);
    bodyGrad.addColorStop(0, 'rgba(226, 250, 255, 0.78)');
    bodyGrad.addColorStop(0.28, 'rgba(148, 224, 252, 0.54)');
    bodyGrad.addColorStop(0.68, 'rgba(66, 162, 214, 0.56)');
    bodyGrad.addColorStop(1, 'rgba(28, 96, 148, 0.72)');
    ctx.fillStyle = bodyGrad;
    ctx.fill();

    ctx.save();
    ctx.clip();

    // 2. Nahtlose 3D-Oberflächen-Facette (verleiht echte Würfel-Tiefe ohne getrennte Kanten!)
    const facetVisibility = Math.max(0.18, 1 - progress * 0.72);
    const topFacetH = h * (0.28 + progress * 0.1);
    const topFacetGrad = ctx.createLinearGradient(cx - hw * 0.4, topY, cx + hw * 0.2, topY + topFacetH * 1.15);
    topFacetGrad.addColorStop(0, `rgba(255, 255, 255, ${(0.56 * facetVisibility).toFixed(3)})`);
    topFacetGrad.addColorStop(0.55, `rgba(210, 245, 255, ${(0.24 * facetVisibility).toFixed(3)})`);
    topFacetGrad.addColorStop(1, 'rgba(140, 220, 250, 0)');
    ctx.fillStyle = topFacetGrad;
    ctx.beginPath();
    ctx.ellipse(cx - hw * 0.04, topY + topFacetH * 0.46, hw * 0.88, topFacetH * 0.62, -0.06, 0, Math.PI * 2);
    ctx.fill();

    // 3. Nahtlose rechte 3D-Schattierungsflanke (sanfte interne Tiefenbrechung)
    const rightShade = ctx.createLinearGradient(cx + hw * 0.12, 0, cx + hw * 1.05, 0);
    rightShade.addColorStop(0, 'rgba(18, 72, 118, 0)');
    rightShade.addColorStop(0.52, `rgba(22, 86, 138, ${(0.32 * facetVisibility + 0.14).toFixed(3)})`);
    rightShade.addColorStop(1, 'rgba(10, 46, 82, 0.52)');
    ctx.fillStyle = rightShade;
    ctx.fillRect(cx, topY - 10, hw * 1.2, h + 30);

    // 4. Frostig-weißer Innenkern aus eingeschlossener Luft (klärt sich beim Schmelzen auf!)
    if (p.frostCoreOpacity > 0.02) {
      const coreCx = cx - hw * 0.05;
      const coreCy = topY + h * 0.52;
      const coreR = Math.min(hw, h * 0.55) * (0.68 * p.frostCoreOpacity + 0.12);
      const coreGrad = ctx.createRadialGradient(coreCx, coreCy, coreR * 0.08, coreCx, coreCy, coreR);
      coreGrad.addColorStop(0, `rgba(246, 253, 255, ${(0.56 * p.frostCoreOpacity).toFixed(3)})`);
      coreGrad.addColorStop(0.5, `rgba(204, 242, 255, ${(0.24 * p.frostCoreOpacity).toFixed(3)})`);
      coreGrad.addColorStop(1, 'rgba(165, 226, 250, 0)');
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.ellipse(coreCx, coreCy, coreR * 1.12, coreR * 0.88, 0.12, 0, Math.PI * 2);
      ctx.fill();
    }

    // 5. Eingefrorene Luftbläschen & feine innere Lichtbrechungs-Risse
    for (let i = 0; i < p.bubbles.length; i++) {
      const b = p.bubbles[i];
      const bx = cx + b.x * w;
      const by = topY + h * 0.54 + b.y * h;
      const br = Math.max(0.65, b.r * Math.min(w, h));
      ctx.fillStyle = `rgba(248, 254, 255, ${(b.alpha * (0.35 + p.frostCoreOpacity * 0.65)).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.strokeStyle = `rgba(242, 252, 255, ${(0.26 * (0.4 + p.frostCoreOpacity * 0.6)).toFixed(3)})`;
    ctx.lineWidth = 0.9;
    for (let i = 0; i < p.cracks.length; i++) {
      const c = p.cracks[i];
      ctx.beginPath();
      ctx.moveTo(cx + c.x0 * w, topY + h * 0.52 + c.y0 * h);
      ctx.quadraticCurveTo(
        cx + c.xm * w,
        topY + h * 0.52 + c.ym * h,
        cx + c.x1 * w,
        topY + h * 0.52 + c.y1 * h
      );
      ctx.stroke();
    }

    // 6. Helles internes Kaustik-Leuchten entlang der nassen Bodenkante (typisch für echtes Eis!)
    const bottomCaustic = ctx.createLinearGradient(0, baseY - h * 0.24, 0, baseY + h * 0.12);
    bottomCaustic.addColorStop(0, 'rgba(180, 242, 255, 0)');
    bottomCaustic.addColorStop(0.65, 'rgba(195, 246, 255, 0.34)');
    bottomCaustic.addColorStop(1, 'rgba(240, 252, 255, 0.52)');
    ctx.fillStyle = bottomCaustic;
    ctx.fillRect(cx - hw * 1.1, baseY - h * 0.24, w * 1.2, h * 0.4);

    // 7. Scharfe feuchte Studio-Glanzlichter auf Schulter & linker Flanke
    const leftSheen = ctx.createLinearGradient(cx - hw, topY, cx - hw * 0.15, topY + h * 0.65);
    leftSheen.addColorStop(0, 'rgba(255, 255, 255, 0.55)');
    leftSheen.addColorStop(0.32, 'rgba(255, 255, 255, 0.14)');
    leftSheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = leftSheen;
    ctx.beginPath();
    ctx.ellipse(cx - hw * 0.48, topY + h * 0.24, hw * 0.26, h * 0.34, 0.28, 0, Math.PI * 2);
    ctx.fill();

    // Knackiger kleiner weißer Wasser-Glanzpunkt oben links
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.beginPath();
    ctx.ellipse(cx - hw * 0.44, topY + h * 0.18, Math.max(1.8, hw * 0.12), Math.max(1.2, h * 0.055), -0.32, 0, Math.PI * 2);
    ctx.fill();

    // 8. Ablaufende Schmelzwasser-Tropfen auf der glänzenden Eisfläche
    for (let i = 0; i < p.drops.length; i++) {
      const d = p.drops[i];
      const dx = cx + d.xNorm * hw * 0.85;
      const dy = topY + h * d.yFrac;
      const dr = d.size * Math.max(0.55, p.cubeScale);

      ctx.fillStyle = 'rgba(222, 250, 255, 0.85)';
      ctx.beginPath();
      ctx.ellipse(dx, dy, dr * 0.7, dr * 1.15, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
      ctx.beginPath();
      ctx.arc(dx - dr * 0.18, dy - dr * 0.28, dr * 0.26, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();

    // 9. Feiner kristallklarer Fresnel-Außenrand rund um die gesamte einheitliche Eisform
    this._traceUnifiedIceContour(ctx, cx, surfaceY, w, h, progress);
    const rimGrad = ctx.createLinearGradient(cx - hw, topY, cx + hw, baseY);
    rimGrad.addColorStop(0, 'rgba(255, 255, 255, 0.78)');
    rimGrad.addColorStop(0.45, 'rgba(188, 240, 255, 0.42)');
    rimGrad.addColorStop(1, 'rgba(224, 250, 255, 0.65)');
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
