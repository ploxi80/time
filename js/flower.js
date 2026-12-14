/**
 * Modus 6: Wachsende Blume
 * - Texturierter dunkler Keramik-/Terrakotta-Topf mit Gartenerde
 * - Keimling bricht hervor, geschwungener Stängel wächst im leichten Wind,
 *   6 geäderte Blätter entfalten sich nacheinander, Knospe schwillt an
 * - Exakt bei 00:00 öffnet sich die mehrschichtige Blüte in voller Pracht mit goldenen Pollenfunken
 */

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function createRng(seed = 0xf10e2026) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const LEAF_SPECS = [
  { t: 0.22, side: -1, startP: 0.18, endP: 0.42, size: 0.72, angle: -0.78 },
  { t: 0.34, side: 1,  startP: 0.26, endP: 0.5,  size: 0.84, angle: 0.72 },
  { t: 0.5,  side: -1, startP: 0.36, endP: 0.62, size: 0.96, angle: -0.68 },
  { t: 0.62, side: 1,  startP: 0.45, endP: 0.7,  size: 0.9,  angle: 0.65 },
  { t: 0.76, side: -1, startP: 0.54, endP: 0.78, size: 0.76, angle: -0.56 },
  { t: 0.84, side: 1,  startP: 0.62, endP: 0.84, size: 0.68, angle: 0.52 },
];

/**
 * Headless-fähige botanische Wachstums-Physik exakt synchronisiert auf progress [0..1].
 */
export class FlowerPhysics {
  constructor(seed = 20261214) {
    this.rng = createRng(seed);
    this.soilCrumbs = [];
    for (let i = 0; i < 36; i++) {
      this.soilCrumbs.push({
        x: (this.rng() - 0.5) * 1.78,
        y: (this.rng() - 0.5) * 0.7,
        r: 1.1 + this.rng() * 2.4,
        shade: 0.6 + this.rng() * 0.6,
      });
    }
    this.reset();
  }

  reset() {
    this.time = 0;
    this.progress = 0;
    this.sproutOpen = 0;
    this.stemGrowth = 0;
    this.budGrowth = 0;
    this.bloomOpen = 0; // Exakt 1.0 bei progress === 1.0 (00:00)
    this.fullyBloomed = false;

    this.leafGrowth = new Float32Array(LEAF_SPECS.length);
    this.sway = 0;
    this.tiltTarget = 0;

    this.pollen = [];
    this._pollenAcc = 0;
  }

  setTiltGamma(gammaDeg) {
    if (!Number.isFinite(gammaDeg)) return;
    const clamped = Math.max(-45, Math.min(45, gammaDeg));
    this.tiltTarget = clamped / 45;
  }

  step(dtSec, elapsedMs, durationMs, isRunning) {
    const dt = Math.min(0.05, Math.max(0.001, dtSec));
    this.time += dt;

    const safeDur = Math.max(1000, durationMs);
    const progress = Math.max(0, Math.min(1, elapsedMs / safeDur));
    this.progress = progress;

    // 1. Organische Wachstumsphasen exakt gekoppelt an progress
    this.sproutOpen = smoothstep(0.0, 0.14, progress);
    this.stemGrowth = smoothstep(0.03, 0.8, progress);
    this.budGrowth = smoothstep(0.56, 0.88, progress);

    // Blüte beginnt bei 80% sich zart zu öffnen und erreicht exakt bei 100% (00:00) die volle Pracht!
    this.bloomOpen = progress >= 1.0 ? 1.0 : smoothstep(0.78, 1.0, progress);
    this.fullyBloomed = progress >= 1.0;

    for (let i = 0; i < LEAF_SPECS.length; i++) {
      const spec = LEAF_SPECS[i];
      this.leafGrowth[i] = smoothstep(spec.startP, spec.endP, progress);
    }

    // 2. Sanftes organisches Wiegen im leichten Wind + sanfte Handy-Neigung
    const wind = Math.sin(this.time * 1.15) * 0.48 + Math.sin(this.time * 2.35 + 1.2) * 0.2;
    const targetSway = (wind + this.tiltTarget * 0.9) * (0.25 + this.stemGrowth * 0.75);
    this.sway += (targetSway - this.sway) * Math.min(1, dt * 3.5);

    // 3. Schwebende goldene Pollen-/Lichtfunken sobald die Blüte sich öffnet / voll geöffnet ist
    if (this.bloomOpen > 0.55) {
      const rate = this.fullyBloomed ? 10 : 4;
      this._pollenAcc += dt * rate;
      while (this._pollenAcc >= 1) {
        this._pollenAcc -= 1;
        if (this.pollen.length < 36) {
          this.pollen.push({
            x: (this.rng() - 0.5) * 28,
            y: (this.rng() - 0.5) * 18,
            vx: (this.rng() - 0.5) * 16,
            vy: -14 - this.rng() * 18,
            size: 1.2 + this.rng() * 1.8,
            age: 0,
            maxAge: 2.2 + this.rng() * 1.8,
            phase: this.rng() * Math.PI * 2,
          });
        }
      }
    } else if (!isRunning && progress === 0) {
      this.pollen.length = 0;
    }

    for (let i = this.pollen.length - 1; i >= 0; i--) {
      const pt = this.pollen[i];
      pt.age += dt;
      if (pt.age >= pt.maxAge) {
        this.pollen.splice(i, 1);
        continue;
      }
      pt.x += (pt.vx + Math.sin(pt.age * 2.6 + pt.phase) * 12) * dt;
      pt.y += pt.vy * dt;
    }
  }
}

/**
 * Hochdetail-Canvas-Renderer für die wachsende Blume im OLED-Look.
 */
export class FlowerScene {
  constructor() {
    this.physics = new FlowerPhysics();
    this.width = 0;
    this.height = 0;
    this.dpr = 1;

    this.layout = {
      cx: 0,
      soilY: 0,
      potW: 0,
      potH: 0,
      maxStemH: 0,
    };
  }

  setTiltGamma(gammaDeg) {
    this.physics.setTiltGamma(gammaDeg);
  }

  resize(width, height, dpr) {
    this.width = width;
    this.height = height;
    this.dpr = dpr;

    const safeTop = Math.max(138, height * 0.185);
    const safeBottom = Math.max(132, height * 0.175);
    const availH = Math.max(240, height - safeTop - safeBottom);

    const potH = Math.min(availH * 0.24, 96);
    const potW = Math.min(width * 0.44, potH * 1.75, 168);
    const soilY = height - safeBottom - potH - 12;
    const maxStemH = Math.max(120, Math.min(soilY - safeTop - 48, 280));

    this.layout = {
      cx: width * 0.5,
      soilY,
      potW,
      potH,
      maxStemH,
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

  /** Evaluiert den geschwungenen Stängel (kubische Bézierkurve) bei t in [0..1]. */
  _stemPoint(t, tipX, tipY, baseX, baseY) {
    const h = baseY - tipY;
    const swayPx = this.physics.sway * 18;
    const c1x = baseX - h * 0.08 + swayPx * 0.22;
    const c1y = baseY - h * 0.34;
    const c2x = baseX + h * 0.09 + swayPx * 0.68;
    const c2y = baseY - h * 0.7;

    const mt = 1 - t;
    const x =
      mt * mt * mt * baseX +
      3 * mt * mt * t * c1x +
      3 * mt * t * t * c2x +
      t * t * t * tipX;
    const y =
      mt * mt * mt * baseY +
      3 * mt * mt * t * c1y +
      3 * mt * t * t * c2y +
      t * t * t * tipY;
    return { x, y };
  }

  render(ctx) {
    const p = this.physics;
    const { cx, soilY, potW, potH, maxStemH } = this.layout;

    const stemH = maxStemH * p.stemGrowth;
    const tipX = cx + p.sway * 22 * p.stemGrowth;
    const tipY = soilY - stemH;

    // 1. Sanftes warmes Sonnen-/Blütenlicht von oben (leuchtet beim Aufblühen stärker!)
    const bloomGlow = 0.08 + p.bloomOpen * 0.16;
    const bgGlow = ctx.createRadialGradient(tipX, tipY, 8, cx, soilY - maxStemH * 0.55, this.width * 0.85);
    bgGlow.addColorStop(0, `rgba(255, 198, 134, ${bloomGlow.toFixed(3)})`);
    bgGlow.addColorStop(0.45, `rgba(98, 152, 92, ${(0.045 + p.stemGrowth * 0.035).toFixed(3)})`);
    bgGlow.addColorStop(1, 'rgba(5, 5, 7, 0)');
    ctx.fillStyle = bgGlow;
    ctx.fillRect(0, 0, this.width, this.height);

    // 2. Hinterer Topfrand & feuchte Gartenerde
    this._renderSoilAndBackRim(ctx, cx, soilY, potW);

    // 3. Keimling (zwei kleine Keimblätter direkt an der Erde)
    if (p.sproutOpen > 0.01) {
      this._renderCotyledons(ctx, cx, soilY - 3, p.sproutOpen, p.sway);
    }

    // 4. Geschwungener grüner Stängel + 6 entfaltende, geäderte Blätter
    if (p.stemGrowth > 0.01) {
      this._renderStemAndLeaves(ctx, cx, soilY, tipX, tipY, maxStemH);
    }

    // 5. Knospe & sich exakt bei 00:00 voll öffnende Blüte
    if (p.budGrowth > 0.01 || p.bloomOpen > 0.01) {
      this._renderBlossom(ctx, tipX, tipY, p.budGrowth, p.bloomOpen);
    }

    // 6. Schwebende goldene Pollenfunken bei geöffneter Blüte
    this._renderPollen(ctx, tipX, tipY);

    // 7. Vorderer Terrakotta-/Keramik-Pflanztopf + Bodenschatten
    this._renderPotFront(ctx, cx, soilY, potW, potH);
  }

  _renderSoilAndBackRim(ctx, cx, soilY, potW) {
    const rimOuterRx = potW * 0.52;
    const rimOuterRy = potW * 0.125;
    const rimInnerRx = potW * 0.445;
    const rimInnerRy = potW * 0.1;

    // 1. Komplette 3D-Oberseite des gedrehten Terrakotta-Topfrands (hintere Wandstärke)
    const lipGrad = ctx.createLinearGradient(cx - rimOuterRx, 0, cx + rimOuterRx, 0);
    lipGrad.addColorStop(0, '#5a2d1e');
    lipGrad.addColorStop(0.28, '#9b553b');
    lipGrad.addColorStop(0.5, '#ba6d50');
    lipGrad.addColorStop(0.78, '#733b28');
    lipGrad.addColorStop(1, '#3b1c12');
    ctx.fillStyle = lipGrad;
    ctx.beginPath();
    ctx.ellipse(cx, soilY, rimOuterRx, rimOuterRy, 0, 0, Math.PI * 2);
    ctx.fill();

    // Feine hintere Lichtkante auf dem Topfrand
    ctx.strokeStyle = 'rgba(255, 214, 184, 0.2)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(cx, soilY, rimOuterRx * 0.99, rimOuterRy * 0.98, 0, Math.PI * 1.05, Math.PI * 1.95);
    ctx.stroke();

    // 2. Vertiefte innere Topfwand (dunkler schattierter Ton innen)
    const cavityGrad = ctx.createLinearGradient(0, soilY - rimInnerRy, 0, soilY + rimInnerRy);
    cavityGrad.addColorStop(0, '#4f271a');
    cavityGrad.addColorStop(0.55, '#2b150e');
    cavityGrad.addColorStop(1, '#1a0d09');
    ctx.fillStyle = cavityGrad;
    ctx.beginPath();
    ctx.ellipse(cx, soilY + 1.5, rimInnerRx, rimInnerRy, 0, 0, Math.PI * 2);
    ctx.fill();

    // 3. Feuchte, leicht gewölbte Gartenerde exakt innerhalb der Topföffnung
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(cx, soilY + 2, rimInnerRx * 0.98, rimInnerRy * 0.96, 0, 0, Math.PI * 2);
    ctx.clip();

    const soilGrad = ctx.createRadialGradient(cx - rimInnerRx * 0.1, soilY + 1, rimInnerRx * 0.08, cx, soilY + 2, rimInnerRx);
    soilGrad.addColorStop(0, '#4c3424');
    soilGrad.addColorStop(0.58, '#2e1e14');
    soilGrad.addColorStop(1, '#180f0a');
    ctx.fillStyle = soilGrad;
    ctx.fillRect(cx - rimInnerRx - 2, soilY - rimInnerRy - 2, rimInnerRx * 2 + 4, rimInnerRy * 2 + 6);

    // Organische Erdkrümel
    for (let i = 0; i < this.physics.soilCrumbs.length; i++) {
      const c = this.physics.soilCrumbs[i];
      const px = cx + c.x * rimInnerRx * 0.48;
      const py = soilY + 2.5 + c.y * rimInnerRy * 0.72;
      ctx.fillStyle = `rgba(${Math.round(82 * c.shade)}, ${Math.round(54 * c.shade)}, ${Math.round(36 * c.shade)}, 0.88)`;
      ctx.beginPath();
      ctx.arc(px, py, c.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _renderCotyledons(ctx, cx, y, open, sway) {
    const len = 14 * open;
    const w = 5.5 * open;

    ctx.save();
    ctx.translate(cx, y);
    ctx.rotate(sway * 0.08);
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.rotate(side * (0.45 + open * 0.52));
      const grad = ctx.createLinearGradient(0, 0, 0, -len);
      grad.addColorStop(0, '#4f8a3c');
      grad.addColorStop(1, '#98d66b');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(side * w, -len * 0.55, 0, -len);
      ctx.quadraticCurveTo(-side * w * 0.7, -len * 0.55, 0, 0);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  _renderStemAndLeaves(ctx, baseX, baseY, tipX, tipY, maxStemH) {
    const p = this.physics;
    const segs = 28;

    // 1. Organisch verjüngter grüner Pflanzenstängel
    for (let i = 0; i < segs; i++) {
      const t0 = i / segs;
      const t1 = (i + 1) / segs;
      const p0 = this._stemPoint(t0, tipX, tipY, baseX, baseY);
      const p1 = this._stemPoint(t1, tipX, tipY, baseX, baseY);
      const width = (6.4 - t0 * 2.8) * (0.45 + 0.55 * p.stemGrowth);

      ctx.strokeStyle = '#3d7434';
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();

      // Sonnenlicht-Kante links am Stängel
      ctx.strokeStyle = 'rgba(162, 224, 118, 0.42)';
      ctx.lineWidth = Math.max(1, width * 0.34);
      ctx.beginPath();
      ctx.moveTo(p0.x - width * 0.22, p0.y);
      ctx.lineTo(p1.x - width * 0.22, p1.y);
      ctx.stroke();
    }

    // 2. Sechs nacheinander sprießende, detailreich geäderte Blätter
    for (let i = 0; i < LEAF_SPECS.length; i++) {
      const g = p.leafGrowth[i];
      if (g <= 0.01) continue;
      const spec = LEAF_SPECS[i];
      // Blatt sitzt an fester relativer Höhe entlang des gewachsenen Stängels
      const anchorT = Math.min(0.95, spec.t / Math.max(0.25, p.stemGrowth));
      if (spec.t > p.stemGrowth * 1.02) continue;

      const anchor = this._stemPoint(anchorT, tipX, tipY, baseX, baseY);
      const leafLen = Math.min(54, maxStemH * 0.22) * spec.size * g;
      const leafW = leafLen * 0.44;
      const rot = spec.angle * (0.35 + 0.65 * g) + p.sway * 0.14;

      this._drawDetailedLeaf(ctx, anchor.x, anchor.y, leafLen, leafW, rot, spec.side);
    }
  }

  _drawDetailedLeaf(ctx, x, y, len, halfW, rot, side) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);

    // Blattform (geschwungen spitz zulaufend)
    const leafGrad = ctx.createLinearGradient(0, 0, side * len, -len * 0.25);
    leafGrad.addColorStop(0, '#2d5c28');
    leafGrad.addColorStop(0.45, '#4d923d');
    leafGrad.addColorStop(1, '#82c45e');

    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(side * len * 0.32, -halfW * 1.15, side * len * 0.78, -halfW * 0.72, side * len, 0);
    ctx.bezierCurveTo(side * len * 0.74, halfW * 0.78, side * len * 0.28, halfW * 0.95, 0, 0);
    ctx.closePath();
    ctx.fillStyle = leafGrad;
    ctx.fill();

    // Zarte Blatt-Mittelrippe & Seitenadern
    ctx.strokeStyle = 'rgba(184, 236, 138, 0.42)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(side * len * 0.5, -halfW * 0.08, side * len * 0.9, 0);
    ctx.stroke();

    ctx.lineWidth = 0.75;
    for (const frac of [0.28, 0.52, 0.74]) {
      const vx = side * len * frac;
      ctx.beginPath();
      ctx.moveTo(vx, 0);
      ctx.lineTo(vx + side * len * 0.12, -halfW * (0.48 - frac * 0.25));
      ctx.moveTo(vx, 0);
      ctx.lineTo(vx + side * len * 0.12, halfW * (0.42 - frac * 0.22));
      ctx.stroke();
    }

    ctx.restore();
  }

  /** Rendert Knospe, Kelchblätter & die sich exakt bei 00:00 voll öffnende Blüte. */
  _renderBlossom(ctx, x, y, budGrowth, bloomOpen) {
    const scale = Math.max(0.15, budGrowth);

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(this.physics.sway * 0.18);

    // 1. Warmer gold-korallener Heiligenschein beim Aufblühen
    if (bloomOpen > 0.1) {
      const auraR = 54 * (0.6 + bloomOpen * 0.75);
      const aura = ctx.createRadialGradient(0, -6, 4, 0, -6, auraR);
      aura.addColorStop(0, `rgba(255, 222, 138, ${(0.34 * bloomOpen).toFixed(3)})`);
      aura.addColorStop(0.5, `rgba(255, 136, 118, ${(0.14 * bloomOpen).toFixed(3)})`);
      aura.addColorStop(1, 'rgba(255, 120, 100, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, -6, auraR, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Äußere Blütenblätter (8 samtige Korallen-Rosé-Blätter, öffnen sich von geschlossen -> voll offen!)
    const outerCount = 8;
    const outerLen = (24 + bloomOpen * 26) * scale;
    const outerW = (10 + bloomOpen * 9) * scale;

    for (let i = 0; i < outerCount; i++) {
      const baseAngle = (i / outerCount) * Math.PI * 2 - Math.PI * 0.5;
      // Geschlossen: alle Blätter zeigen gebündelt nach oben (-π/2). Offen: voller 360°-Kreis!
      const spread = 0.08 + bloomOpen * 0.92;
      const angle = -Math.PI * 0.5 + this._angleDiff(baseAngle, -Math.PI * 0.5) * spread;
      const pushOut = bloomOpen * 7 * scale;

      ctx.save();
      ctx.rotate(angle);
      ctx.translate(pushOut, 0);

      const petGrad = ctx.createLinearGradient(0, 0, outerLen, 0);
      petGrad.addColorStop(0, '#c84b60');
      petGrad.addColorStop(0.5, '#f07b7e');
      petGrad.addColorStop(1, '#ffd4b8');

      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(outerLen * 0.35, -outerW, outerLen * 0.85, -outerW * 0.85, outerLen, 0);
      ctx.bezierCurveTo(outerLen * 0.85, outerW * 0.85, outerLen * 0.35, outerW, 0, 0);
      ctx.closePath();
      ctx.fillStyle = petGrad;
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 232, 214, 0.28)';
      ctx.lineWidth = 0.8;
      ctx.stroke();
      ctx.restore();
    }

    // 3. Innere leuchtende Blütenblätter (8 versetzte Pfirsich-Gold-Blätter)
    if (bloomOpen > 0.05) {
      const innerCount = 8;
      const innerLen = (16 + bloomOpen * 19) * scale;
      const innerW = (7 + bloomOpen * 6.5) * scale;

      for (let i = 0; i < innerCount; i++) {
        const baseAngle = ((i + 0.5) / innerCount) * Math.PI * 2 - Math.PI * 0.5;
        const spread = 0.1 + bloomOpen * 0.9;
        const angle = -Math.PI * 0.5 + this._angleDiff(baseAngle, -Math.PI * 0.5) * spread;

        ctx.save();
        ctx.rotate(angle);
        const inGrad = ctx.createLinearGradient(0, 0, innerLen, 0);
        inGrad.addColorStop(0, '#df6e52');
        inGrad.addColorStop(0.55, '#fcb07e');
        inGrad.addColorStop(1, '#fff0c8');

        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.bezierCurveTo(innerLen * 0.38, -innerW, innerLen * 0.85, -innerW * 0.8, innerLen, 0);
        ctx.bezierCurveTo(innerLen * 0.85, innerW * 0.8, innerLen * 0.38, innerW, 0, 0);
        ctx.closePath();
        ctx.fillStyle = inGrad;
        ctx.fill();
        ctx.restore();
      }
    }

    // 4. Grüne Kelchblätter (umschließen die Knospe und biegen sich beim Öffnen nach unten weg)
    for (const side of [-1, 0, 1]) {
      ctx.save();
      const peel = side * (0.24 + bloomOpen * 0.85);
      ctx.rotate(peel);
      const sepalLen = 19 * scale;
      ctx.fillStyle = side === 0 ? '#4d8a3c' : '#386e2e';
      ctx.beginPath();
      ctx.moveTo(0, 4);
      ctx.quadraticCurveTo(side * 7 + 5, -sepalLen * 0.45, 0, -sepalLen * (1 - bloomOpen * 0.45));
      ctx.quadraticCurveTo(side * 7 - 5, -sepalLen * 0.45, 0, 4);
      ctx.fill();
      ctx.restore();
    }

    // 5. Leuchtend goldene Blütenmitte & feine Staubgefäße (sichtbar sobald sie sich öffnet)
    if (bloomOpen > 0.15) {
      const centerR = (4.5 + bloomOpen * 8.5) * scale;
      const coreGrad = ctx.createRadialGradient(-2, -2, 1, 0, 0, centerR);
      coreGrad.addColorStop(0, '#fff7c4');
      coreGrad.addColorStop(0.55, '#f2b838');
      coreGrad.addColorStop(1, '#b86818');
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.arc(0, 0, centerR, 0, Math.PI * 2);
      ctx.fill();

      // Feine goldene Staubgefäße rund um den Blütenkern
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const sr = centerR * (1.28 + (i % 2) * 0.16);
        ctx.fillStyle = 'rgba(255, 240, 174, 0.9)';
        ctx.beginPath();
        ctx.arc(Math.cos(a) * sr, Math.sin(a) * sr, 1.4 * bloomOpen, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }

  _renderPollen(ctx, originX, originY) {
    const pollen = this.physics.pollen;
    if (pollen.length === 0) return;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < pollen.length; i++) {
      const pt = pollen[i];
      const life = pt.age / pt.maxAge;
      const alpha = Math.sin(life * Math.PI) * 0.85;
      if (alpha < 0.01) continue;
      const px = originX + pt.x;
      const py = originY + pt.y;
      const grad = ctx.createRadialGradient(px, py, 0.2, px, py, pt.size * 2.6);
      grad.addColorStop(0, `rgba(255, 248, 200, ${alpha.toFixed(3)})`);
      grad.addColorStop(0.5, `rgba(255, 204, 102, ${(alpha * 0.5).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(255, 180, 70, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, py, pt.size * 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _renderPotFront(ctx, cx, soilY, potW, potH) {
    const rimOuterRx = potW * 0.52;
    const rimOuterRy = potW * 0.125;
    const bodyTopHalfW = potW * 0.465;
    const botHalfW = potW * 0.345;
    const botRy = potW * 0.082;
    const rimH = potH * 0.23;
    const botY = soilY + potH;

    // 1. Weicher Bodenschatten unter dem Topf
    const shGrad = ctx.createRadialGradient(cx, botY + 8, 6, cx, botY + 8, botHalfW * 1.65);
    shGrad.addColorStop(0, 'rgba(0, 0, 0, 0.84)');
    shGrad.addColorStop(0.65, 'rgba(0, 0, 0, 0.34)');
    shGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.save();
    ctx.translate(cx, botY + 8);
    ctx.scale(1, 0.25);
    ctx.beginPath();
    ctx.arc(0, 0, botHalfW * 1.65, 0, Math.PI * 2);
    ctx.fillStyle = shGrad;
    ctx.fill();
    ctx.restore();

    // 2. Konischer 3D-Terrakotta-Topfkörper (nahtlos unter dem runden Kragen)
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(cx - bodyTopHalfW, soilY + rimH * 0.72);
    ctx.lineTo(cx - botHalfW, botY);
    ctx.ellipse(cx, botY, botHalfW, botRy, 0, Math.PI, 0, true);
    ctx.lineTo(cx + bodyTopHalfW, soilY + rimH * 0.72);
    ctx.closePath();

    const bodyGrad = ctx.createLinearGradient(cx - bodyTopHalfW, 0, cx + bodyTopHalfW, 0);
    bodyGrad.addColorStop(0, '#361a11');
    bodyGrad.addColorStop(0.22, '#7d412c');
    bodyGrad.addColorStop(0.4, '#a2593f');
    bodyGrad.addColorStop(0.72, '#5e2f1f');
    bodyGrad.addColorStop(1, '#24110b');
    ctx.fillStyle = bodyGrad;
    ctx.fill();

    // Gebogener Schlagschatten des überhängenden 3D-Kragens auf dem Topfkörper
    ctx.clip();
    ctx.strokeStyle = 'rgba(18, 7, 4, 0.56)';
    ctx.lineWidth = 8.5;
    ctx.beginPath();
    ctx.ellipse(cx, soilY + rimH + 2.5, rimOuterRx * 0.96, rimOuterRy * 0.96, 0, 0, Math.PI);
    ctx.stroke();

    // Sanfte Bodenabdunklung am Fuß des Topfes
    const footShade = ctx.createLinearGradient(0, botY - 18, 0, botY + botRy);
    footShade.addColorStop(0, 'rgba(0, 0, 0, 0)');
    footShade.addColorStop(1, 'rgba(15, 6, 3, 0.45)');
    ctx.fillStyle = footShade;
    ctx.fillRect(cx - bodyTopHalfW, botY - 18, bodyTopHalfW * 2, 18 + botRy + 4);
    ctx.restore();

    // 3. Echter 3D-geschwungener vorderer Terrakotta-Kragen (folgt exakt derselben 3D-Ellipse!)
    ctx.save();
    ctx.beginPath();
    // Vordere obere Kragenkante entlang der Ellipse (rechts -> vorne -> links)
    ctx.ellipse(cx, soilY, rimOuterRx, rimOuterRy, 0, 0, Math.PI, false);
    // Linke Außenkante nach unten
    ctx.lineTo(cx - rimOuterRx, soilY + rimH);
    // Vordere untere Kragenkante entlang derselben Ellipse (links -> vorne -> rechts)
    ctx.ellipse(cx, soilY + rimH, rimOuterRx, rimOuterRy, 0, Math.PI, 0, true);
    ctx.closePath();

    const collarGrad = ctx.createLinearGradient(cx - rimOuterRx, 0, cx + rimOuterRx, 0);
    collarGrad.addColorStop(0, '#411f15');
    collarGrad.addColorStop(0.24, '#8f4c35');
    collarGrad.addColorStop(0.42, '#b6674a');
    collarGrad.addColorStop(0.74, '#673423');
    collarGrad.addColorStop(1, '#2a130c');
    ctx.fillStyle = collarGrad;
    ctx.fill();

    // Vertikale Rundungs-Beleuchtung des Kragens (oben heller, unten leicht abgedunkelt)
    ctx.save();
    ctx.clip();
    const collarBevel = ctx.createLinearGradient(0, soilY, 0, soilY + rimH + rimOuterRy);
    collarBevel.addColorStop(0, 'rgba(255, 224, 198, 0.16)');
    collarBevel.addColorStop(0.45, 'rgba(0, 0, 0, 0)');
    collarBevel.addColorStop(1, 'rgba(18, 7, 4, 0.34)');
    ctx.fillStyle = collarBevel;
    ctx.fillRect(cx - rimOuterRx - 2, soilY - 2, rimOuterRx * 2 + 4, rimH + rimOuterRy + 6);
    ctx.restore();

    // Zarter gebogener Glanzlicht-Bogen entlang der vorderen 3D-Topflippe
    ctx.strokeStyle = 'rgba(255, 222, 194, 0.32)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.ellipse(cx, soilY + 0.6, rimOuterRx * 0.985, rimOuterRy * 0.96, 0, Math.PI * 0.08, Math.PI * 0.92);
    ctx.stroke();

    // Feine dunkle Unterkante des Kragens für plastische Schärfe
    ctx.strokeStyle = 'rgba(24, 10, 6, 0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(cx, soilY + rimH, rimOuterRx * 0.995, rimOuterRy * 0.99, 0, Math.PI * 0.04, Math.PI * 0.96);
    ctx.stroke();

    ctx.restore();
  }

  _angleDiff(a, b) {
    let d = a - b;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    return d;
  }
}
