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
    // Organischer Keimling-Bogen richtet sich aus der Erde auf und öffnet zwei runde Keimblätter
    const archH = 12 * open;
    const unfold = Math.pow(open, 1.15);
    const leafLen = 13 * unfold;
    const leafW = 6.2 * unfold;

    ctx.save();
    ctx.translate(cx, y);
    ctx.rotate(sway * 0.08);

    // Zarter hellgrüner Keimstängel (Hypokotyl)
    ctx.strokeStyle = '#7bb854';
    ctx.lineWidth = 2.6 * (0.5 + 0.5 * open);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 3);
    ctx.quadraticCurveTo(-4 * (1 - open), -archH * 0.5, 0, -archH);
    ctx.stroke();

    // Zwei rundliche, glänzende Keimblätter
    ctx.translate(0, -archH);
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.rotate(side * (0.18 + unfold * 0.92));
      const grad = ctx.createLinearGradient(0, 0, 0, -leafLen);
      grad.addColorStop(0, '#4d8a39');
      grad.addColorStop(0.55, '#7ec258');
      grad.addColorStop(1, '#b0e67e');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(side * leafW * 1.1, -leafLen * 0.3, side * leafW * 0.9, -leafLen * 0.95, 0, -leafLen);
      ctx.bezierCurveTo(-side * leafW * 0.75, -leafLen * 0.9, -side * leafW * 0.85, -leafLen * 0.25, 0, 0);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  _renderStemAndLeaves(ctx, baseX, baseY, tipX, tipY, maxStemH) {
    const p = this.physics;
    const segs = 32;

    // 1. Organisch verjüngter 3D-Stängel (erdig-oliv an der Basis -> sattes Chlorophyll-Grün)
    for (let i = 0; i < segs; i++) {
      const t0 = i / segs;
      const t1 = (i + 1) / segs;
      const p0 = this._stemPoint(t0, tipX, tipY, baseX, baseY);
      const p1 = this._stemPoint(t1, tipX, tipY, baseX, baseY);
      const width = (6.8 - t0 * 3.1) * (0.42 + 0.58 * p.stemGrowth);

      // Natürlicher Farbverlauf vom leicht rötlich-oliven Erdansatz zum saftigen Grün
      const r = Math.round(78 - t0 * 24);
      const g = Math.round(88 + t0 * 44);
      const b = Math.round(46 + t0 * 10);

      // Dunklere Schattenseite rechts
      ctx.strokeStyle = `rgb(${Math.max(20, r - 24)}, ${Math.max(30, g - 28)}, ${Math.max(15, b - 14)})`;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p0.x + width * 0.08, p0.y);
      ctx.lineTo(p1.x + width * 0.08, p1.y);
      ctx.stroke();

      // Haupt-Stängel
      ctx.strokeStyle = `rgb(${r}, ${g}, ${b})`;
      ctx.lineWidth = width * 0.86;
      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.lineTo(p1.x, p1.y);
      ctx.stroke();

      // Warmes Sonnenlicht-Highlight links am Stängel
      ctx.strokeStyle = 'rgba(182, 236, 134, 0.36)';
      ctx.lineWidth = Math.max(0.9, width * 0.28);
      ctx.beginPath();
      ctx.moveTo(p0.x - width * 0.24, p0.y);
      ctx.lineTo(p1.x - width * 0.24, p1.y);
      ctx.stroke();
    }

    // 2. Sechs organisch überhängende, zweifarbig schattierte Blätter an echten Blattknoten & Stielen
    for (let i = 0; i < LEAF_SPECS.length; i++) {
      const g = p.leafGrowth[i];
      if (g <= 0.01) continue;
      const spec = LEAF_SPECS[i];
      const anchorT = Math.min(0.94, spec.t / Math.max(0.24, p.stemGrowth));
      if (spec.t > p.stemGrowth * 1.02) continue;

      const anchor = this._stemPoint(anchorT, tipX, tipY, baseX, baseY);

      // Kleiner geschwollener Blattknoten (Node) am Stängel
      ctx.fillStyle = '#3b6f31';
      ctx.beginPath();
      ctx.ellipse(anchor.x, anchor.y, 3.2 * (0.5 + 0.5 * g), 2.2 * (0.5 + 0.5 * g), 0, 0, Math.PI * 2);
      ctx.fill();

      // Natürliches Auffalten: junge Blätter stehen steil nach oben, reife Blätter neigen sich weich heraus
      const leafLen = Math.min(62, maxStemH * 0.25) * spec.size * g;
      const leafW = leafLen * 0.42;
      const unfurlAngle = spec.side * (0.22 + (Math.abs(spec.angle) + 0.12) * Math.pow(g, 0.85));
      const rot = unfurlAngle + p.sway * (0.14 + anchorT * 0.08);

      this._drawBotanicalLeaf(ctx, anchor.x, anchor.y, leafLen, leafW, rot, spec.side, g, i === 2);
    }
  }

  /**
   * Zeichnet ein botanisch realistisches, leicht bogenförmig überhängendes Blatt
   * mit Blattstiel (Petiole), Licht-/Schatten-Halbierung entlang der Mittelrippe,
   * feinen gebogenen Adern und optionalem glitzerndem Tautropfen.
   */
  _drawBotanicalLeaf(ctx, x, y, len, halfW, rot, side, growth, hasDewdrop) {
    const petioleLen = len * 0.22;
    const droop = len * 0.24 * growth; // Natürlicher Schwerkraft-Überhang zur Blattspitze!

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);

    // 1. Gebogener schlanker Blattstiel (Petiole)
    ctx.strokeStyle = '#3c7330';
    ctx.lineWidth = Math.max(1.2, 2.5 * growth);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(side * petioleLen * 0.55, -petioleLen * 0.22, side * petioleLen, -petioleLen * 0.1);
    ctx.stroke();

    // Blatt-Basis am Ende des Stiels
    const bx = side * petioleLen;
    const by = -petioleLen * 0.1;
    const tipX = bx + side * len * 0.88;
    const tipY = by - len * 0.18 + droop;
    const midX = bx + side * len * 0.46;
    const midY = by - len * 0.22 + droop * 0.28;

    // 2. Obere, sonnenbeschienene Blatthälfte (helleres frisches Smaragd-Grün)
    const upperGrad = ctx.createLinearGradient(bx, by - halfW, tipX, tipY);
    upperGrad.addColorStop(0, '#3a7a30');
    upperGrad.addColorStop(0.45, '#5ca844');
    upperGrad.addColorStop(1, '#92d666');

    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.bezierCurveTo(
      bx + side * len * 0.22,
      by - halfW * 1.15,
      bx + side * len * 0.64,
      by - halfW * 0.92 + droop * 0.25,
      tipX,
      tipY
    );
    ctx.quadraticCurveTo(midX, midY, bx, by);
    ctx.closePath();
    ctx.fillStyle = upperGrad;
    ctx.fill();

    // 3. Untere, leicht im Schatten liegende Blatthälfte (erzeugt echte 3D-Blattfaltung!)
    const lowerGrad = ctx.createLinearGradient(bx, by, tipX, tipY + halfW * 0.6);
    lowerGrad.addColorStop(0, '#224c1e');
    lowerGrad.addColorStop(0.5, '#356f2c');
    lowerGrad.addColorStop(1, '#5d9e44');

    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(midX, midY, tipX, tipY);
    ctx.bezierCurveTo(
      bx + side * len * 0.66,
      by + halfW * 0.52 + droop * 0.55,
      bx + side * len * 0.24,
      by + halfW * 0.72 + droop * 0.15,
      bx,
      by
    );
    ctx.closePath();
    ctx.fillStyle = lowerGrad;
    ctx.fill();

    // 4. Feiner Lichtsaum am oberen Blattrand
    ctx.strokeStyle = 'rgba(202, 246, 154, 0.34)';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.bezierCurveTo(
      bx + side * len * 0.22,
      by - halfW * 1.15,
      bx + side * len * 0.64,
      by - halfW * 0.92 + droop * 0.25,
      tipX,
      tipY
    );
    ctx.stroke();

    // 5. Gebogene zentrale Mittelrippe & fein verzweigte Seitenadern
    ctx.strokeStyle = 'rgba(196, 242, 148, 0.5)';
    ctx.lineWidth = Math.max(0.8, 1.35 * growth);
    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(midX, midY, tipX - side * 2, tipY);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(182, 232, 134, 0.3)';
    ctx.lineWidth = 0.7;
    for (const f of [0.22, 0.42, 0.62, 0.78]) {
      const mt = 1 - f;
      const vx = mt * mt * bx + 2 * mt * f * midX + f * f * tipX;
      const vy = mt * mt * by + 2 * mt * f * midY + f * f * tipY;
      const spread = (1 - f * 0.55) * halfW * 0.68;
      ctx.beginPath();
      ctx.moveTo(vx, vy);
      ctx.quadraticCurveTo(vx + side * len * 0.08, vy - spread * 0.6, vx + side * len * 0.15, vy - spread * 0.95);
      ctx.moveTo(vx, vy);
      ctx.quadraticCurveTo(vx + side * len * 0.08, vy + spread * 0.5, vx + side * len * 0.15, vy + spread * 0.82);
      ctx.stroke();
    }

    // 6. Zarter glitzernder Morgentautropfen auf einem reifen Blatt
    if (hasDewdrop && growth > 0.72) {
      const dewAlpha = (growth - 0.72) / 0.28;
      const dx = midX + side * len * 0.06;
      const dy = midY - halfW * 0.26;
      const dr = 2.6 * dewAlpha;
      ctx.fillStyle = `rgba(218, 250, 255, ${(0.55 * dewAlpha).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(dx, dy, dr * 1.15, dr * 0.85, 0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(255, 255, 255, ${(0.92 * dewAlpha).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(dx - dr * 0.35, dy - dr * 0.25, dr * 0.32, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  /**
   * Zeichnet ein einzelnes, organisch gewelltes, samtiges Blütenblatt mit feinen Adern.
   */
  _drawVelvetPetal(ctx, len, halfW, baseCol, midCol, tipCol, veinAlpha = 0.22) {
    const grad = ctx.createLinearGradient(0, 0, len, 0);
    grad.addColorStop(0, baseCol);
    grad.addColorStop(0.45, midCol);
    grad.addColorStop(0.86, tipCol);
    grad.addColorStop(1, '#fff2e4');

    // Organische, leicht gewellte & an der Spitze sanft herzförmig geschwungene Blütenblatt-Kontur
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(len * 0.24, -halfW * 0.92, len * 0.72, -halfW * 1.18, len * 0.97, -halfW * 0.22);
    ctx.quadraticCurveTo(len * 1.03, 0, len * 0.97, halfW * 0.22);
    ctx.bezierCurveTo(len * 0.72, halfW * 1.18, len * 0.24, halfW * 0.92, 0, 0);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Zarte durchscheinende Blütenblatt-Adern
    ctx.strokeStyle = `rgba(255, 236, 224, ${veinAlpha})`;
    ctx.lineWidth = 0.65;
    for (const spread of [-0.36, -0.14, 0.14, 0.36]) {
      ctx.beginPath();
      ctx.moveTo(len * 0.08, 0);
      ctx.quadraticCurveTo(len * 0.52, halfW * spread * 1.15, len * 0.88, halfW * spread * 0.8);
      ctx.stroke();
    }

    // Feine lichte Blütenblatt-Kante
    ctx.strokeStyle = 'rgba(255, 244, 236, 0.26)';
    ctx.lineWidth = 0.75;
    ctx.stroke();
  }

  /**
   * Rendert den botanischen Blütenboden, geschwungene Kelchblätter & die
   * echte 3D-geschichtete, leicht zum Betrachter geneigte Blüte (voll geöffnet exakt bei 00:00).
   */
  _renderBlossom(ctx, x, y, budGrowth, bloomOpen) {
    const scale = Math.max(0.16, budGrowth);

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(this.physics.sway * 0.2);

    // 1. Warmer gold-rosafarbener Lichtschein beim Aufblühen
    if (bloomOpen > 0.08) {
      const auraR = 64 * (0.62 + bloomOpen * 0.75);
      const aura = ctx.createRadialGradient(0, -10, 4, 0, -10, auraR);
      aura.addColorStop(0, `rgba(255, 224, 152, ${(0.32 * bloomOpen).toFixed(3)})`);
      aura.addColorStop(0.45, `rgba(246, 128, 124, ${(0.14 * bloomOpen).toFixed(3)})`);
      aura.addColorStop(1, 'rgba(240, 100, 100, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, -10, auraR, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Grüner Blütenboden (Receptacle — rundlicher Übergang vom Stängel zur Blüte)
    const recepW = 6.5 * scale;
    const recepH = 10.5 * scale;
    const recepGrad = ctx.createLinearGradient(-recepW, 0, recepW, 0);
    recepGrad.addColorStop(0, '#2a5a26');
    recepGrad.addColorStop(0.45, '#599842');
    recepGrad.addColorStop(1, '#234c20');
    ctx.fillStyle = recepGrad;
    ctx.beginPath();
    ctx.ellipse(0, 3 * scale, recepW, recepH * 0.65, 0, 0, Math.PI * 2);
    ctx.fill();

    // Hintere zurückgerollte Kelchblätter (peelen sich beim Öffnen nach unten weg)
    for (const side of [-1, 1]) {
      ctx.save();
      const peel = side * (0.28 + bloomOpen * 1.48);
      ctx.translate(0, 1 * scale);
      ctx.rotate(peel);
      const sepLen = 22 * scale;
      ctx.fillStyle = '#31642a';
      ctx.beginPath();
      ctx.moveTo(0, 2);
      ctx.bezierCurveTo(side * 6, -sepLen * 0.4, side * 4, -sepLen * 0.85, side * (bloomOpen * 6), -sepLen);
      ctx.bezierCurveTo(-side * 4, -sepLen * 0.72, -side * 5, -sepLen * 0.32, 0, 2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // Blütenkelch-Zentrum leicht über dem Blütenboden, leicht in 3D nach vorne geneigt!
    const cupY = -9 * scale;

    // 3. EBENE 1 (Hintere große, samtige Blütenblätter — tiefes Karmin-Rosé -> helles Korall-Creme)
    const backAngles = [-2.55, -2.1, -1.57, -1.04, -0.59];
    const backLen = (25 + bloomOpen * 29) * scale;
    const backW = (11 + bloomOpen * 10.5) * scale;

    for (let i = 0; i < backAngles.length; i++) {
      const targetA = backAngles[i];
      const closedA = -Math.PI * 0.5 + (i - 2) * 0.1;
      const angle = closedA + (targetA - closedA) * (0.1 + bloomOpen * 0.9);

      ctx.save();
      ctx.translate(0, cupY);
      ctx.rotate(angle);
      ctx.translate(bloomOpen * 4 * scale, 0);
      this._drawVelvetPetal(ctx, backLen, backW, '#8e233b', '#dc596e', '#f9b3a8', 0.22);
      ctx.restore();
    }

    // 4. EBENE 2 (Mittlere seitlich ausladende Blütenblätter mit weichem Samt-Schatten)
    const midAngles = [-2.95, -2.32, -1.82, -1.32, -0.82, -0.19];
    const midLen = (21 + bloomOpen * 25) * scale;
    const midW = (9.5 + bloomOpen * 9.5) * scale;

    for (let i = 0; i < midAngles.length; i++) {
      const targetA = midAngles[i];
      const closedA = -Math.PI * 0.5 + (i - 2.5) * 0.11;
      const angle = closedA + (targetA - closedA) * (0.08 + bloomOpen * 0.92);

      ctx.save();
      ctx.translate(0, cupY + 1.5 * scale);
      ctx.rotate(angle);
      ctx.shadowColor = 'rgba(65, 10, 22, 0.34)';
      ctx.shadowBlur = 7;
      this._drawVelvetPetal(ctx, midLen, midW, '#a82c44', '#ee727d', '#ffd4be', 0.24);
      ctx.restore();
    }

    // 5. EBENE 3 (Goldenes Blütenherz + 18 feine geschwungene Staubfäden mit Staubbeuteln!)
    if (bloomOpen > 0.12) {
      const heartOpen = Math.min(1, (bloomOpen - 0.12) / 0.88);
      ctx.save();
      ctx.translate(0, cupY + 2 * scale);

      // Samtiges warm-dunkles Blütenkelch-Innere
      const cupShadow = ctx.createRadialGradient(0, 0, 1, 0, 0, 15 * scale * heartOpen);
      cupShadow.addColorStop(0, 'rgba(96, 22, 30, 0.72)');
      cupShadow.addColorStop(1, 'rgba(96, 22, 30, 0)');
      ctx.fillStyle = cupShadow;
      ctx.beginPath();
      ctx.ellipse(0, 0, 16 * scale * heartOpen, 11 * scale * heartOpen, 0, 0, Math.PI * 2);
      ctx.fill();

      // 18 geschwungene feine Staubfäden (Filamente) + glühende goldene Staubbeutel (Antheren)
      for (let i = 0; i < 18; i++) {
        const ang = (i / 18) * Math.PI * 2;
        const dist = (10 + (i % 3) * 4.2) * scale * heartOpen;
        const ex = Math.cos(ang) * dist;
        const ey = Math.sin(ang) * dist * 0.64 - 2.5 * scale * heartOpen;

        ctx.strokeStyle = 'rgba(255, 232, 168, 0.65)';
        ctx.lineWidth = 0.85;
        ctx.beginPath();
        ctx.moveTo(0, 1);
        ctx.quadraticCurveTo(ex * 0.45, ey * 0.45 - 4 * scale, ex, ey);
        ctx.stroke();

        ctx.fillStyle = i % 2 === 0 ? '#ffd75e' : '#f29f2e';
        ctx.beginPath();
        ctx.ellipse(ex, ey, 1.9 * heartOpen, 1.2 * heartOpen, ang, 0, Math.PI * 2);
        ctx.fill();
      }

      // Leuchtender goldener Blütenstempel in der Mitte
      const coreR = (4.2 + heartOpen * 4.8) * scale;
      const coreGrad = ctx.createRadialGradient(-1.5, -1.5, 0.8, 0, 0, coreR);
      coreGrad.addColorStop(0, '#fff9ce');
      coreGrad.addColorStop(0.55, '#f4bc3c');
      coreGrad.addColorStop(1, '#a85a14');
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.ellipse(0, 0, coreR, coreR * 0.78, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }

    // 6. EBENE 4 (Vordere leicht verkürzte 3D-Kelch-Blütenblätter — umschließen die Vorderseite des Kelchs!)
    const frontAngles = [0.22, 0.78, 1.57, 2.36, 2.92];
    const frontLen = (19 + bloomOpen * 16) * scale;
    const frontW = (9 + bloomOpen * 9.5) * scale;

    for (let i = 0; i < frontAngles.length; i++) {
      const targetA = frontAngles[i];
      // Im Knospenzustand umschließen die vorderen Blätter die Knospe steil nach oben (-π/2)
      const closedA = -Math.PI * 0.5 + (i - 2) * 0.14;
      const angle = closedA + this._angleDiff(targetA, closedA) * Math.pow(bloomOpen, 0.85);
      // Leichte 3D-Verkürzung für nach vorne klappende Blütenblätter!
      const foreshorten = 1 - Math.max(0, Math.sin(angle)) * 0.28 * bloomOpen;

      ctx.save();
      ctx.translate(0, cupY + 3.5 * scale);
      ctx.rotate(angle);
      ctx.shadowColor = 'rgba(55, 8, 18, 0.36)';
      ctx.shadowBlur = 6;
      this._drawVelvetPetal(ctx, frontLen * foreshorten, frontW, '#b8324c', '#f5848a', '#ffe3d0', 0.2);
      ctx.restore();
    }

    // 7. Vorderes zentrales Kelchblatt (liegt eng an der Knospe und kippt beim Öffnen nach vorne ab)
    ctx.save();
    ctx.translate(0, 3 * scale);
    const frontSepLen = 19 * scale * (1 - bloomOpen * 0.45);
    ctx.fillStyle = '#478237';
    ctx.beginPath();
    ctx.moveTo(0, 2);
    ctx.quadraticCurveTo(6.5 * scale, -frontSepLen * 0.45, 0, -frontSepLen);
    ctx.quadraticCurveTo(-6.5 * scale, -frontSepLen * 0.45, 0, 2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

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
