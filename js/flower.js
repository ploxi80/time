/**
 * Modus 6: Wachsende Sonnenblume (Helianthus annuus)
 * - Echter 3D-Terrakotta-Topf mit feuchter Gartenerde
 * - Stetiges, stängel-gekoppeltes Wachstum ohne abruptes Aufploppen:
 *   Jedes Blatt entsteht erst exakt dann, wenn die Stängelspitze seinen Knoten passiert,
 *   und wächst gleichmäßig ab 0.000 von einer winzigen Knospe zum voll entfalteten Sonnenblumenblatt.
 * - Exakt bei 00:00 öffnet sich eine fotorealistische Sonnenblume mit
 *   echter Vogel/Fibonacci-Phyllotaxis (~196 Kerne/Röhrenblüten), leuchtendem Pollenring,
 *   36 zweireihigen gerippten Zungenblüten und überlappenden grünen Hüllblättern.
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

/**
 * Wechselständige Blätter entlang der vollen Stängelhöhe `t` (0 = Erde, 1 = Blütenansatz).
 * Jedes Blatt startet exakt dann bei g = 0.000, wenn `stemGrowth` seinen Knoten passiert.
 */
export const LEAF_SPECS = [
  { t: 0.16, side: -1, size: 0.86, angle: -0.78, hasDew: false },
  { t: 0.28, side: 1,  size: 0.96, angle: 0.74,  hasDew: false },
  { t: 0.41, side: -1, size: 1.04, angle: -0.70, hasDew: true  },
  { t: 0.54, side: 1,  size: 0.94, angle: 0.66,  hasDew: false },
  { t: 0.66, side: -1, size: 0.80, angle: -0.58, hasDew: false },
  { t: 0.77, side: 1,  size: 0.66, angle: 0.50,  hasDew: false },
];

const LEAF_START_OFFSET = 0.015; // Stängelspitze liegt bereits sicher über dem Blattknoten
const LEAF_GROWTH_SPAN = 0.28;   // Einheitliche, gleichmäßige Wachstumsdauer für jedes Blatt
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5)); // 137.507764° (echte Vogel-Phyllotaxis)

/**
 * Stetiger Wachstumsfaktor [0..1] für einzelne gelbe Sonnenblumen-Zungenblüten:
 * Startet garantiert bei exakt 0.000 ohne Sprung-Offset und erreicht exakt 1.000 bei bloomOpen === 1.
 */
export function computeSunflowerPetalFactor(budGrowth, bloomOpen, openDelay, isFront) {
  const peek = isFront
    ? smoothstep(0.66, 1.0, budGrowth) * 0.14
    : smoothstep(0.55, 0.98, budGrowth) * 0.18;
  const span = isFront ? 0.8 : 0.78;
  const open = smoothstep(openDelay, Math.min(1, openDelay + span), bloomOpen);
  return peek + (1 - peek) * open;
}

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
    this.stemGrowth = smoothstep(0.02, 0.78, progress);
    this.budGrowth = smoothstep(0.48, 0.84, progress);

    // Blüte beginnt bei 78% sich aufzufalten und erreicht exakt bei 100% (00:00) die volle Pracht
    this.bloomOpen = progress >= 1.0 ? 1.0 : smoothstep(0.78, 1.0, progress);
    this.fullyBloomed = progress >= 1.0;

    // Stetige, direkt an die Stängelhöhe gekoppelte Blatt-Wachstumskoordinate:
    // Für progress <= 0.62 ist smoothstep(0.62, 0.92, progress) === 0 (stemGrowth erreicht dort 0.886),
    // sodass ALLE 6 Blätter garantiert erst bei stemGrowth > spec.t + 0.015 ab exakt 0.000 starten.
    const leafDrive = this.stemGrowth + 0.30 * smoothstep(0.62, 0.92, progress);
    for (let i = 0; i < LEAF_SPECS.length; i++) {
      const startAt = LEAF_SPECS[i].t + LEAF_START_OFFSET;
      this.leafGrowth[i] = smoothstep(startAt, startAt + LEAF_GROWTH_SPAN, leafDrive);
    }

    // 2. Sanftes organisches Wiegen im leichten Wind + sanfte Handy-Neigung
    const wind = Math.sin(this.time * 1.1) * 0.45 + Math.sin(this.time * 2.25 + 1.2) * 0.18;
    const targetSway = (wind + this.tiltTarget * 0.85) * (0.22 + this.stemGrowth * 0.78);
    this.sway += (targetSway - this.sway) * Math.min(1, dt * 3.4);

    // 3. Schwebende goldene Pollenfunken aus dem Pollenring bei geöffneter Sonnenblume
    if (this.bloomOpen > 0.55) {
      const rate = this.fullyBloomed ? 10 : 4;
      this._pollenAcc += dt * rate;
      while (this._pollenAcc >= 1) {
        this._pollenAcc -= 1;
        if (this.pollen.length < 36) {
          const ringA = this.rng() * Math.PI * 2;
          const ringR = 8 + this.rng() * 14;
          this.pollen.push({
            x: Math.cos(ringA) * ringR,
            y: Math.sin(ringA) * ringR * 0.85,
            vx: (this.rng() - 0.5) * 16,
            vy: -13 - this.rng() * 18,
            size: 1.15 + this.rng() * 1.75,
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
      pt.x += (pt.vx + Math.sin(pt.age * 2.5 + pt.phase) * 11) * dt;
      pt.y += pt.vy * dt;
    }
  }
}

/**
 * Hochdetail-Canvas-Renderer für die wachsende Sonnenblume im OLED-Look.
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

    this._initBotanicalGeometry();
  }

  /**
   * Deterministisch vorberechnete Sonnenblumen-Anatomie (kein Flackern, 60 FPS):
   * - 16 überlappende Hüllblätter (2 Ringe à 8)
   * - 36 Zungenblüten (18 hinten + 18 versetzt vorne)
   * - 196 Fibonacci-Röhrenblüten/Kerne im Blütenkorb
   */
  _initBotanicalGeometry() {
    const rng = createRng(0x504e4e34);

    // 1. Hüllblätter (Involucral Bracts) in zwei versetzten Kränzen
    this._bracts = [];
    for (let ring = 0; ring < 2; ring++) {
      const count = 8;
      for (let i = 0; i < count; i++) {
        const baseA = ((i + ring * 0.5) / count) * Math.PI * 2 - Math.PI * 0.5;
        this._bracts.push({
          ring,
          angle: baseA + (rng() - 0.5) * 0.08,
          lenScale: (ring === 0 ? 1.06 : 0.9) * (0.93 + rng() * 0.14),
          wScale: (ring === 0 ? 1.04 : 0.92) * (0.92 + rng() * 0.16),
          curve: (rng() - 0.5) * 0.18,
        });
      }
    }

    // 2. Hinterer & vorderer Kranz aus je 18 individuellen Zungenblüten
    const makePetalRing = (count, phaseOffset, ringIdx) => {
      const list = [];
      for (let i = 0; i < count; i++) {
        const angle = ((i + phaseOffset) / count) * Math.PI * 2 - Math.PI * 0.5;
        list.push({
          angle: angle + (rng() - 0.5) * 0.035,
          lenScale: 0.92 + rng() * 0.16,
          wScale: 0.92 + rng() * 0.16,
          bend: (rng() - 0.5) * 0.16,
          tipShift: (rng() - 0.5) * 0.08,
          openDelay: rng() * 0.12 + ringIdx * 0.08,
          shade: 0.94 + rng() * 0.12,
        });
      }
      return list;
    };

    this._backPetals = makePetalRing(18, 0.0, 0);
    this._frontPetals = makePetalRing(18, 0.5, 1);

    // 3. Echte Vogel/Fibonacci-Phyllotaxis im Blütenkorb (196 Kerne/Röhrenblüten)
    this._florets = [];
    const totalFlorets = 196;
    for (let k = 0; k < totalFlorets; k++) {
      const rNorm = Math.sqrt((k + 0.5) / totalFlorets);
      const theta = k * GOLDEN_ANGLE;
      const nx = Math.cos(theta) * rNorm;
      const ny = Math.sin(theta) * rNorm;
      // 3D-Kuppel-Normale & weiches Sonnenlicht von links oben
      const nz = Math.sqrt(Math.max(0.1, 1 - rNorm * rNorm * 0.72));
      const light = Math.max(0.22, Math.min(1.22, nx * -0.46 + ny * -0.54 + nz * 0.76));
      this._florets.push({
        nx,
        ny,
        rNorm,
        theta,
        light,
        domeScale: Math.sqrt(Math.max(0.35, 1 - rNorm * rNorm * 0.34)),
        jitter: 0.88 + rng() * 0.24,
        pollenDot: rng() > 0.28,
      });
    }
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
    // Genug Kopffreiheit oben, damit die volle Sonnenblumenkrone nie die Digitalanzeige berührt
    const maxStemH = Math.max(120, Math.min(soilY - safeTop - 72, 272));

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

  /** Evaluiert den geschwungenen Sonnenblumenstängel (kubische Bézierkurve) bei t in [0..1]. */
  _stemPoint(t, tipX, tipY, baseX, baseY) {
    const h = baseY - tipY;
    const swayPx = this.physics.sway * 17;
    const c1x = baseX - h * 0.065 + swayPx * 0.2;
    const c1y = baseY - h * 0.34;
    const c2x = baseX + h * 0.075 + swayPx * 0.68;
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
    const tipX = cx + p.sway * 21 * p.stemGrowth;
    const tipY = soilY - stemH;

    // 1. Warmes goldenes Sonnenlicht von oben (leuchtet beim Aufblühen der Sonnenblume stärker)
    const bloomGlow = 0.07 + p.bloomOpen * 0.18;
    const bgGlow = ctx.createRadialGradient(tipX, tipY, 8, cx, soilY - maxStemH * 0.55, this.width * 0.88);
    bgGlow.addColorStop(0, `rgba(255, 206, 92, ${bloomGlow.toFixed(3)})`);
    bgGlow.addColorStop(0.42, `rgba(112, 148, 72, ${(0.04 + p.stemGrowth * 0.035).toFixed(3)})`);
    bgGlow.addColorStop(1, 'rgba(5, 5, 7, 0)');
    ctx.fillStyle = bgGlow;
    ctx.fillRect(0, 0, this.width, this.height);

    // 2. Hinterer 3D-Topfrand & feuchte Gartenerde
    this._renderSoilAndBackRim(ctx, cx, soilY, potW);

    // 3. Keimling (zwei kleine Keimblätter direkt an der Erde, stetig ab 0.000)
    if (p.sproutOpen > 0.002) {
      this._renderCotyledons(ctx, cx, soilY - 2, p.sproutOpen, p.sway);
    }

    // 4. Kräftiger Stängel + 6 absolut stetig wachsende Sonnenblumenblätter
    if (p.stemGrowth > 0.002) {
      this._renderStemAndLeaves(ctx, cx, soilY, tipX, tipY, maxStemH);
    }

    // 5. Sonnenblumenknospe & sich exakt bei 00:00 voll öffnende Sonnenblume
    if (p.budGrowth > 0.002 || p.bloomOpen > 0.002) {
      this._renderSunflowerBlossom(ctx, tipX, tipY, p.budGrowth, p.bloomOpen, maxStemH);
    }

    // 6. Schwebende goldene Pollenfunken bei geöffneter Sonnenblume
    this._renderPollen(ctx, tipX, tipY);

    // 7. Vorderer 3D-Terrakotta-Pflanztopf + Bodenschatten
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
    // Organischer Keimling richtet sich absolut stetig ab 0.000 aus der Erde auf
    const archH = 12.5 * open;
    const unfold = Math.pow(open, 1.15);
    const leafLen = 13.5 * unfold;
    const leafW = 6.4 * unfold;

    ctx.save();
    ctx.globalAlpha = Math.min(1, open * 4.5);
    ctx.translate(cx, y);
    ctx.rotate(sway * 0.08);

    // Zarter hellgrüner Keimstängel (Hypokotyl) — skaliert ab 0
    ctx.strokeStyle = '#7bb854';
    ctx.lineWidth = 2.6 * open;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 2 * open);
    ctx.quadraticCurveTo(-4 * (1 - open) * open, -archH * 0.5, 0, -archH);
    ctx.stroke();

    // Zwei rundliche, glänzende Keimblätter
    ctx.translate(0, -archH);
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.rotate(side * (0.16 + unfold * 0.94));
      const grad = ctx.createLinearGradient(0, 0, 0, -Math.max(0.5, leafLen));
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
    const stemScale = Math.pow(p.stemGrowth, 0.75);

    // 1. Kräftiger, leicht verjüngter Sonnenblumen-Stängel (erdig-oliv -> sattes Chlorophyll-Grün)
    for (let i = 0; i < segs; i++) {
      const t0 = i / segs;
      const t1 = (i + 1) / segs;
      const p0 = this._stemPoint(t0, tipX, tipY, baseX, baseY);
      const p1 = this._stemPoint(t1, tipX, tipY, baseX, baseY);
      const width = (7.4 - t0 * 2.8) * stemScale;
      if (width <= 0.15) continue;

      const r = Math.round(74 - t0 * 20);
      const g = Math.round(92 + t0 * 44);
      const b = Math.round(44 + t0 * 10);

      // Dunklere Schattenseite rechts
      ctx.strokeStyle = `rgb(${Math.max(18, r - 25)}, ${Math.max(28, g - 30)}, ${Math.max(14, b - 14)})`;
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

      // Sonnenlicht-Highlight links am Stängel
      ctx.strokeStyle = 'rgba(186, 238, 134, 0.36)';
      ctx.lineWidth = width * 0.28;
      ctx.beginPath();
      ctx.moveTo(p0.x - width * 0.24, p0.y);
      ctx.lineTo(p1.x - width * 0.24, p1.y);
      ctx.stroke();
    }

    // 2. Sechs wechselständige Sonnenblumenblätter — absolut stetig ab g = 0.000 ohne jedes Aufploppen!
    for (let i = 0; i < LEAF_SPECS.length; i++) {
      const g = p.leafGrowth[i];
      if (g <= 1e-4) continue;

      const spec = LEAF_SPECS[i];
      // Da g > 0 erst bei stemGrowth > spec.t + 0.015 gilt, liegt anchorT garantiert in (0, 0.985)
      // und hält das Blatt auf seiner konstanten realen Höhe über der Erde.
      const anchorT = Math.min(0.985, spec.t / Math.max(1e-4, p.stemGrowth));
      const anchor = this._stemPoint(anchorT, tipX, tipY, baseX, baseY);

      // Geschwollener Blattknoten (wächst stetig ab 0.0 px!)
      const nodeFade = Math.min(1, g * 5);
      ctx.save();
      ctx.globalAlpha = nodeFade;
      ctx.fillStyle = '#386b2e';
      ctx.beginPath();
      ctx.ellipse(anchor.x, anchor.y, 3.4 * g, 2.3 * g, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Organische Größenzunahme ab 0.0 px + sanftes Herausneigen aus der aufrechten Knospenhaltung
      const leafLen = Math.min(64, maxStemH * 0.255) * spec.size * g;
      const leafW = leafLen * 0.48; // Breite herzförmige Sonnenblumenblätter
      const unfurlAngle = spec.side * (0.14 + (Math.abs(spec.angle) + 0.14) * Math.pow(g, 0.82));
      const rot = unfurlAngle + p.sway * (0.13 + anchorT * 0.07);

      this._drawSunflowerLeaf(ctx, anchor.x, anchor.y, leafLen, leafW, rot, spec.side, g, spec.hasDew);
    }
  }

  /**
   * Zeichnet ein authentisches, breites, leicht herzförmiges (cordate-ovate) Sonnenblumenblatt
   * mit gebogenem Stiel, Licht-/Schatten-Faltung entlang der Mittelrippe,
   * fein gewelltem Blattrand, palmater/fiederiger Aderung und optionalem Morgentautropfen.
   * Skaliert nahtlos ab growth = 0.000.
   */
  _drawSunflowerLeaf(ctx, x, y, len, halfW, rot, side, growth, hasDewdrop) {
    if (len < 0.2) return;

    const petioleLen = len * 0.24;
    const droop = len * 0.22 * growth; // Natürlicher Überhang reifer Sonnenblumenblätter
    const alpha = Math.min(1, growth * 5);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.rotate(rot);

    // 1. Gebogener kräftiger Blattstiel (Petiole) — skaliert ab 0
    ctx.strokeStyle = '#3a702e';
    ctx.lineWidth = Math.max(0.25, 2.8 * growth);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(side * petioleLen * 0.55, -petioleLen * 0.22, side * petioleLen, -petioleLen * 0.08);
    ctx.stroke();

    // Blatt-Basis am Ende des Stiels
    const bx = side * petioleLen;
    const by = -petioleLen * 0.08;
    const tipX = bx + side * len * 0.86;
    const tipY = by - len * 0.14 + droop;
    const midX = bx + side * len * 0.44;
    const midY = by - len * 0.2 + droop * 0.26;

    // 2. Obere, sonnenbeschienene Blatthälfte (breite, herzförmige Sonnenblumen-Kontur)
    const upperGrad = ctx.createLinearGradient(bx, by - halfW, tipX, tipY);
    upperGrad.addColorStop(0, '#36752c');
    upperGrad.addColorStop(0.45, '#56a23e');
    upperGrad.addColorStop(1, '#8fd25f');

    ctx.beginPath();
    ctx.moveTo(bx, by);
    // Leichter Herz-Lappen an der Blattbasis -> breite organische Flanke -> zugespitzte Spitze
    ctx.bezierCurveTo(
      bx - side * len * 0.04,
      by - halfW * 0.72,
      bx + side * len * 0.24,
      by - halfW * 1.24,
      bx + side * len * 0.48,
      by - halfW * 0.96 + droop * 0.12
    );
    ctx.bezierCurveTo(
      bx + side * len * 0.66,
      by - halfW * 0.74 + droop * 0.32,
      bx + side * len * 0.78,
      by - halfW * 0.34 + droop * 0.66,
      tipX,
      tipY
    );
    ctx.quadraticCurveTo(midX, midY, bx, by);
    ctx.closePath();
    ctx.fillStyle = upperGrad;
    ctx.fill();

    // 3. Untere, leicht im Schatten liegende Blatthälfte (plastische 3D-Faltung)
    const lowerGrad = ctx.createLinearGradient(bx, by, tipX, tipY + halfW * 0.65);
    lowerGrad.addColorStop(0, '#1e461a');
    lowerGrad.addColorStop(0.5, '#316a28');
    lowerGrad.addColorStop(1, '#589a3e');

    ctx.beginPath();
    ctx.moveTo(bx, by);
    ctx.quadraticCurveTo(midX, midY, tipX, tipY);
    ctx.bezierCurveTo(
      bx + side * len * 0.76,
      by + halfW * 0.24 + droop * 0.72,
      bx + side * len * 0.62,
      by + halfW * 0.62 + droop * 0.44,
      bx + side * len * 0.42,
      by + halfW * 0.78 + droop * 0.2
    );
    ctx.bezierCurveTo(
      bx + side * len * 0.18,
      by + halfW * 0.88 + droop * 0.06,
      bx - side * len * 0.04,
      by + halfW * 0.46,
      bx,
      by
    );
    ctx.closePath();
    ctx.fillStyle = lowerGrad;
    ctx.fill();

    // 4. Feiner Lichtsaum am oberen Blattrand (blendet sanft mit growth ein)
    const detailFade = smoothstep(0.08, 0.35, growth);
    if (detailFade > 0.01) {
      ctx.strokeStyle = `rgba(204, 246, 152, ${(0.32 * detailFade).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.3, 0.85 * growth);
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.bezierCurveTo(
        bx - side * len * 0.04,
        by - halfW * 0.72,
        bx + side * len * 0.24,
        by - halfW * 1.24,
        bx + side * len * 0.48,
        by - halfW * 0.96 + droop * 0.12
      );
      ctx.bezierCurveTo(
        bx + side * len * 0.66,
        by - halfW * 0.74 + droop * 0.32,
        bx + side * len * 0.78,
        by - halfW * 0.34 + droop * 0.66,
        tipX,
        tipY
      );
      ctx.stroke();

      // 5. Kräftige Mittelrippe & charakteristische Seitenadern (faden sanft ein)
      ctx.strokeStyle = `rgba(198, 244, 146, ${(0.52 * detailFade).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.3, 1.45 * growth);
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(midX, midY, tipX - side * 1.5 * growth, tipY);
      ctx.stroke();

      ctx.strokeStyle = `rgba(182, 232, 132, ${(0.32 * detailFade).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.25, 0.72 * growth);
      for (const f of [0.16, 0.36, 0.56, 0.74]) {
        const mt = 1 - f;
        const vx = mt * mt * bx + 2 * mt * f * midX + f * f * tipX;
        const vy = mt * mt * by + 2 * mt * f * midY + f * f * tipY;
        const spread = (1 - f * 0.52) * halfW * 0.72;
        ctx.beginPath();
        ctx.moveTo(vx, vy);
        ctx.quadraticCurveTo(vx + side * len * 0.09, vy - spread * 0.62, vx + side * len * 0.17, vy - spread * 0.92);
        ctx.moveTo(vx, vy);
        ctx.quadraticCurveTo(vx + side * len * 0.09, vy + spread * 0.52, vx + side * len * 0.16, vy + spread * 0.76);
        ctx.stroke();
      }
    }

    // 6. Zarter glitzernder Morgentautropfen auf einem reifen Blatt
    if (hasDewdrop && growth > 0.72) {
      const dewAlpha = (growth - 0.72) / 0.28;
      const dx = midX + side * len * 0.04;
      const dy = midY - halfW * 0.28;
      const dr = 2.6 * dewAlpha;
      ctx.fillStyle = `rgba(218, 250, 255, ${(0.56 * dewAlpha).toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(dx, dy, dr * 1.15, dr * 0.85, 0.15, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = `rgba(255, 255, 255, ${(0.92 * dewAlpha).toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(dx - dr * 0.34, dy - dr * 0.24, dr * 0.32, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  /**
   * Zeichnet ein einzelnes, lanzettförmiges, fein längsgeripptes Sonnenblumen-Zungenblütenblatt
   * mit Honig-Ocker-Basis, leuchtend goldgelbem Körper, feiner Mittelrinne & Sonnenlicht-Kante.
   */
  _drawSunflowerPetal(ctx, len, halfW, bend, isFront, shade, growth = 1) {
    if (len < 0.12 || halfW < 0.06) return;

    const bendY = bend * len * 0.26;
    const grad = ctx.createLinearGradient(0, 0, len, bendY);
    if (isFront) {
      grad.addColorStop(0, '#c86606');
      grad.addColorStop(0.18, '#eb9912');
      grad.addColorStop(0.58, '#fccb24');
      grad.addColorStop(0.9, '#ffe658');
      grad.addColorStop(1, '#fff394');
    } else {
      grad.addColorStop(0, '#9c4b04');
      grad.addColorStop(0.22, '#cf7d0c');
      grad.addColorStop(0.62, '#e9a818');
      grad.addColorStop(0.92, '#f9cf36');
      grad.addColorStop(1, '#ffe46a');
    }

    // Charakteristische Sonnenblumen-Blütenblattkontur (schmale Basis -> bauchige Mitte -> feine Spitze)
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(
      len * 0.22,
      -halfW * 0.96 + bendY * 0.15,
      len * 0.64,
      -halfW * 1.04 + bendY * 0.62,
      len,
      bendY
    );
    ctx.bezierCurveTo(
      len * 0.64,
      halfW * 1.04 + bendY * 0.62,
      len * 0.22,
      halfW * 0.96 + bendY * 0.15,
      0,
      0
    );
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Leichte Helligkeitsvariation pro Blütenblatt
    if (shade < 0.99) {
      ctx.fillStyle = `rgba(92, 34, 0, ${((1 - shade) * 0.55).toFixed(3)})`;
      ctx.fill();
    }

    // Charakteristische längs verlaufende Doppel-Falte & Adern blenden sanft mit growth ein
    const detailFade = smoothstep(0.08, 0.35, growth);
    if (detailFade > 0.01) {
      ctx.strokeStyle = isFront
        ? `rgba(182, 86, 4, ${(0.26 * detailFade).toFixed(3)})`
        : `rgba(130, 56, 2, ${(0.28 * detailFade).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.2, halfW * 0.14);
      ctx.beginPath();
      ctx.moveTo(len * 0.06, -halfW * 0.12);
      ctx.quadraticCurveTo(len * 0.5, -halfW * 0.18 + bendY * 0.48, len * 0.9, bendY * 0.9);
      ctx.stroke();

      ctx.strokeStyle = isFront
        ? `rgba(255, 250, 196, ${(0.42 * detailFade).toFixed(3)})`
        : `rgba(255, 238, 160, ${(0.28 * detailFade).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.2, halfW * 0.15);
      ctx.beginPath();
      ctx.moveTo(len * 0.1, halfW * 0.1);
      ctx.quadraticCurveTo(len * 0.52, halfW * 0.16 + bendY * 0.5, len * 0.92, bendY * 0.92);
      ctx.stroke();

      // Zarte parallele Aderlinien
      ctx.strokeStyle = isFront
        ? `rgba(255, 245, 180, ${(0.22 * detailFade).toFixed(3)})`
        : `rgba(255, 230, 140, ${(0.14 * detailFade).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.2, 0.55 * growth);
      for (const s of [-0.42, 0.42]) {
        ctx.beginPath();
        ctx.moveTo(len * 0.12, halfW * s * 0.35);
        ctx.quadraticCurveTo(len * 0.54, halfW * s * 0.85 + bendY * 0.5, len * 0.88, halfW * s * 0.25 + bendY * 0.88);
        ctx.stroke();
      }
    }
  }

  /**
   * Zeichnet ein einzelnes spitzes, grünes Hüllblatt (Involucral Bract).
   */
  _drawInvolucralBract(ctx, len, halfW, curve, darkTone) {
    if (len < 0.6) return;
    const tipY = curve * len * 0.4;
    const grad = ctx.createLinearGradient(0, 0, len, tipY);
    if (darkTone) {
      grad.addColorStop(0, '#1e4219');
      grad.addColorStop(0.55, '#336a28');
      grad.addColorStop(1, '#55963e');
    } else {
      grad.addColorStop(0, '#2a5922');
      grad.addColorStop(0.5, '#468735');
      grad.addColorStop(1, '#77ba52');
    }

    ctx.beginPath();
    ctx.moveTo(0, -halfW * 0.65);
    ctx.quadraticCurveTo(len * 0.46, -halfW * 0.92 + tipY * 0.35, len, tipY);
    ctx.quadraticCurveTo(len * 0.46, halfW * 0.92 + tipY * 0.35, 0, halfW * 0.65);
    ctx.closePath();
    ctx.fillStyle = grad;
    ctx.fill();

    // Feine Mittelader auf dem Hüllblatt
    ctx.strokeStyle = 'rgba(190, 236, 138, 0.26)';
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    ctx.moveTo(len * 0.08, 0);
    ctx.quadraticCurveTo(len * 0.52, tipY * 0.4, len * 0.92, tipY * 0.92);
    ctx.stroke();
  }

  /**
   * Rendert die komplette botanische Sonnenblume:
   * - Schwellende grüne Knospe ab budGrowth = 0.000 (kein Aufploppen!)
   * - 16 überlappende grüne Hüllblätter (Involucrum)
   * - 36 zweireihige goldgelbe Zungenblüten mit Längsfalten
   * - Plastischer 3D-Blütenkorb mit 196 Vogel/Fibonacci-Kernen & leuchtendem Pollenring
   */
  _renderSunflowerBlossom(ctx, x, y, budGrowth, bloomOpen, maxStemH) {
    const scale = budGrowth;
    if (scale <= 0.002 && bloomOpen <= 0.002) return;

    const headScale = Math.min(1.14, Math.max(0.84, maxStemH / 238));
    const s = Math.max(scale, bloomOpen) * headScale;
    const discR = (10.5 + bloomOpen * 16.5) * s;

    // Leichte 3D-Perspektivneigung der Sonnenblume leicht zur Sonne/zum Betrachter
    const tiltY = 0.86 + bloomOpen * 0.08;
    const headY = -discR * 0.38 - bloomOpen * 4 * s;

    ctx.save();
    ctx.globalAlpha = Math.min(1, s * 5);
    ctx.translate(x, y);
    ctx.rotate(this.physics.sway * 0.18);

    // 1. Warmer goldener Sonnenlicht-Heiligenschein beim Aufblühen (stetig ab 0.000)
    if (bloomOpen > 0.001) {
      const auraR = 78 * (0.55 + bloomOpen * 0.65) * headScale;
      const aura = ctx.createRadialGradient(0, headY, 4, 0, headY, auraR);
      aura.addColorStop(0, `rgba(255, 224, 112, ${(0.34 * bloomOpen).toFixed(3)})`);
      aura.addColorStop(0.42, `rgba(240, 152, 24, ${(0.15 * bloomOpen).toFixed(3)})`);
      aura.addColorStop(1, 'rgba(220, 110, 10, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(0, headY, auraR, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Verdickter grüner Blütenboden (Receptacle — kräftiger Übergang vom Stängel zum Korb)
    const recepW = 10.5 * s;
    const recepH = 8.5 * s;
    const recepGrad = ctx.createLinearGradient(-recepW, 0, recepW, 0);
    recepGrad.addColorStop(0, '#224a1e');
    recepGrad.addColorStop(0.42, '#4e8f3b');
    recepGrad.addColorStop(1, '#1d3e19');
    ctx.fillStyle = recepGrad;
    ctx.beginPath();
    ctx.ellipse(0, 2.5 * s, recepW, recepH, 0, 0, Math.PI * 2);
    ctx.fill();

    // Blütenkopf-Zentrum mit sanfter 3D-Neigung
    ctx.save();
    ctx.translate(0, headY);
    ctx.scale(1, tiltY);

    // 3. Hinterer Kranz grüner Hüllblätter (stetig ab 0.000, auch der innere Ring ohne Sprung!)
    const bractOpen = smoothstep(0.0, 0.85, bloomOpen);
    const innerBractScale = smoothstep(0.15, 0.65, bloomOpen);
    for (let i = 0; i < this._bracts.length; i++) {
      const b = this._bracts[i];
      const ringScale = b.ring === 0 ? 1 : innerBractScale;
      if (ringScale <= 0.002) continue;

      const bractLen = (15 + bractOpen * 16) * s * b.lenScale * ringScale;
      const bractW = (5.2 + bractOpen * 2.2) * s * b.wScale * ringScale;

      ctx.save();
      if (ringScale < 0.999) ctx.globalAlpha *= Math.min(1, ringScale * 3);
      ctx.rotate(b.angle);
      ctx.translate(discR * (0.45 + bractOpen * 0.42), 0);
      this._drawInvolucralBract(ctx, bractLen, bractW, b.curve, b.ring === 0);
      ctx.restore();
    }

    // 4. Hinterer Ring aus 18 gold-ockerfarbenen Zungenblüten — wächst garantiert ab exakt 0 px!
    for (let i = 0; i < this._backPetals.length; i++) {
      const pt = this._backPetals[i];
      const g = computeSunflowerPetalFactor(budGrowth, bloomOpen, pt.openDelay, false);
      if (g <= 1e-4) continue;

      const pLen = 44 * g * s * pt.lenScale;
      const pW = 7.9 * Math.pow(g, 0.82) * s * pt.wScale;
      const baseR = discR * (0.42 + g * 0.52);

      ctx.save();
      ctx.globalAlpha *= Math.min(1, g * 5);
      ctx.rotate(pt.angle);
      ctx.translate(baseR, 0);
      this._drawSunflowerPetal(ctx, pLen, pW, pt.bend, false, pt.shade, g);
      ctx.restore();
    }

    // 5. Vorderer Ring aus 18 versetzten, leuchtend sonnengelben Zungenblüten — wächst ab exakt 0 px!
    for (let i = 0; i < this._frontPetals.length; i++) {
      const pt = this._frontPetals[i];
      const g = computeSunflowerPetalFactor(budGrowth, bloomOpen, pt.openDelay, true);
      if (g <= 1e-4) continue;

      const pLen = 40.5 * g * s * pt.lenScale;
      const pW = 7.6 * Math.pow(g, 0.82) * s * pt.wScale;
      const baseR = discR * (0.4 + g * 0.53);

      ctx.save();
      ctx.globalAlpha *= Math.min(1, g * 5);
      ctx.rotate(pt.angle);
      ctx.translate(baseR, 0);
      ctx.shadowColor = 'rgba(66, 24, 2, 0.34)';
      ctx.shadowBlur = 5 * g;
      this._drawSunflowerPetal(ctx, pLen, pW, pt.bend, true, pt.shade, g);
      ctx.restore();
    }

    // 6. DER BLÜTENKORB — Plastische 3D-Scheibe mit 196 echten Vogel/Fibonacci-Kernen & Pollenring!
    const discReveal = smoothstep(0.02, 0.88, bloomOpen);
    if (discReveal > 0.01) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, discReveal * 1.4);

      // Samtige dunkle Unterlage mit 3D-Kugelbeleuchtung (links oben wärmer, rechts unten tiefbraun)
      const discGrad = ctx.createRadialGradient(
        -discR * 0.24,
        -discR * 0.24,
        discR * 0.08,
        0,
        0,
        discR * 1.05
      );
      discGrad.addColorStop(0, '#462310');
      discGrad.addColorStop(0.55, '#2b1408');
      discGrad.addColorStop(0.86, '#3d1c0a');
      discGrad.addColorStop(1, '#190a04');
      ctx.fillStyle = discGrad;
      ctx.beginPath();
      ctx.arc(0, 0, discR, 0, Math.PI * 2);
      ctx.fill();

      // Subtiler Schattenring um den äußeren Korbrand (trennt Korb plastisch von den Zungenblüten)
      ctx.strokeStyle = 'rgba(120, 52, 6, 0.55)';
      ctx.lineWidth = Math.max(0.8, 2.0 * s);
      ctx.beginPath();
      ctx.arc(0, 0, discR * 0.98, 0, Math.PI * 2);
      ctx.stroke();

      // 196 Fibonacci-Röhrenblüten/Kerne in 3 botanischen Reifezonen
      const baseSeedR = discR * 0.082;
      for (let k = 0; k < this._florets.length; k++) {
        const f = this._florets[k];
        const fx = f.nx * discR * 0.94;
        const fy = f.ny * discR * 0.94;
        const seedR = baseSeedR * f.domeScale * f.jitter * (0.76 + f.rNorm * 0.34);

        // Botanische Zonierung:
        // Zone 1 (r < 0.38): dunkel-olive/espresso geschlossene Innenknospen
        // Zone 2 (0.38..0.78): leuchtender gold-bernsteinfarbener Pollen-Blühring (reift mit bloomOpen!)
        // Zone 3 (r >= 0.78): kupfer-mahagonifarbene äußere Röhrenblüten
        const pollenRing = smoothstep(0.32, 0.44, f.rNorm) * (1 - smoothstep(0.72, 0.86, f.rNorm)) * bloomOpen;

        const baseRCol = Math.round((54 + pollenRing * 150 + (f.rNorm > 0.78 ? 36 : 0)) * f.light);
        const baseGCol = Math.round((30 + pollenRing * 102 + (f.rNorm > 0.78 ? 14 : 0)) * f.light);
        const baseBCol = Math.round((13 + pollenRing * 10) * f.light);

        ctx.fillStyle = `rgb(${Math.min(255, baseRCol)}, ${Math.min(230, baseGCol)}, ${Math.min(120, baseBCol)})`;
        ctx.beginPath();
        ctx.ellipse(fx, fy, seedR * 1.12, seedR * 0.86, f.theta, 0, Math.PI * 2);
        ctx.fill();

        // Helle winzige Pollen-Spitzen auf dem fruchtbaren Ring & leichter Glanzpunkt im Zentrum
        if (pollenRing > 0.35 && f.pollenDot) {
          ctx.fillStyle = `rgba(255, 232, 118, ${(pollenRing * 0.85 * f.light).toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(fx - seedR * 0.2, fy - seedR * 0.2, seedR * 0.44, 0, Math.PI * 2);
          ctx.fill();
        } else if (f.rNorm < 0.38 && f.light > 0.72) {
          ctx.fillStyle = 'rgba(138, 112, 62, 0.38)';
          ctx.beginPath();
          ctx.arc(fx - seedR * 0.22, fy - seedR * 0.22, seedR * 0.32, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Zarter warmer Glanzreflex auf der 3D-Kuppel des Blütenkorbs
      const domeHighlight = ctx.createRadialGradient(
        -discR * 0.28,
        -discR * 0.28,
        1,
        -discR * 0.2,
        -discR * 0.2,
        discR * 0.72
      );
      domeHighlight.addColorStop(0, 'rgba(255, 232, 160, 0.16)');
      domeHighlight.addColorStop(1, 'rgba(255, 220, 120, 0)');
      ctx.fillStyle = domeHighlight;
      ctx.beginPath();
      ctx.arc(0, 0, discR, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }

    // 7. Vordere schützende grüne Hüllblätter im Knospenstadium (klappen beim Öffnen vollständig weg!)
    const budWrap = 1 - smoothstep(0.0, 0.52, bloomOpen);
    if (budWrap > 0.01) {
      ctx.save();
      ctx.globalAlpha = budWrap;
      const cupR = discR * 0.92;

      // Geschlossene grüne Sonnenblumen-Knospe mit spitz zulaufenden überlappenden Hüllblättern
      const budGrad = ctx.createRadialGradient(-cupR * 0.25, -cupR * 0.2, 1, 0, 0, cupR * 1.1);
      budGrad.addColorStop(0, '#62a844');
      budGrad.addColorStop(0.6, '#346d29');
      budGrad.addColorStop(1, '#1c4017');
      ctx.fillStyle = budGrad;
      ctx.beginPath();
      ctx.arc(0, 0, cupR * 0.88, 0, Math.PI * 2);
      ctx.fill();

      // 8 nach innen gekrümmte Hüllblatt-Spitzen, die sich sternförmig über der Knospe schließen
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 - Math.PI * 0.5;
        ctx.save();
        ctx.rotate(a);
        ctx.translate(cupR * (0.28 + (1 - budWrap) * 0.45), 0);
        this._drawInvolucralBract(ctx, cupR * 0.95, cupR * 0.34, 0.08, i % 2 === 0);
        ctx.restore();
      }

      // Kleiner goldgelber Schimmer in der Knospenmitte kurz vor dem Aufblühen
      if (budGrowth > 0.6) {
        const tipGlow = smoothstep(0.6, 1.0, budGrowth);
        ctx.fillStyle = `rgba(252, 206, 46, ${(0.85 * tipGlow).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(0, 0, cupR * 0.32 * tipGlow, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }

    ctx.restore(); // Ende 3D-Neigung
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
      grad.addColorStop(0, `rgba(255, 248, 196, ${alpha.toFixed(3)})`);
      grad.addColorStop(0.5, `rgba(255, 204, 72, ${(alpha * 0.52).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(255, 176, 40, 0)');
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
    ctx.ellipse(cx, soilY, rimOuterRx, rimOuterRy, 0, 0, Math.PI, false);
    ctx.lineTo(cx - rimOuterRx, soilY + rimH);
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
}
