/**
 * Modus 2: Ultra-detailreiche abbrennende Stumpenkerze mit:
 * - Prozeduraler Wachstextur & Subsurface-Scattering (warmes Durchleuchten)
 * - Mehrschichtiger organischer Flamme + optionaler Smartphone-Neigungsreaktion
 * - Herablaufenden, abkühlenden & erstarrenden Wachsnasen (Wachstropfen)
 * - Exakter Zeitsynchronisation inkl. finalem Aufflackern, Erlöschen & Rauchfahne bei 00:00
 */

const MIN_HEIGHT_RATIO = 0.17; // Realistischer Kerzenstumpf bei 00:00
const MAX_DRIPS = 18;

/** Sanftes 1D-Value-Noise für organisches Flammenflackern und Rauchkräuseln. */
function smoothNoise(t) {
  const i = Math.floor(t);
  const f = t - i;
  const u = f * f * (3 - 2 * f);
  const h0 = Math.sin(i * 127.1 + 311.7) * 43758.5453123;
  const h1 = Math.sin((i + 1) * 127.1 + 311.7) * 43758.5453123;
  const r0 = h0 - Math.floor(h0);
  const r1 = h1 - Math.floor(h1);
  return (r0 + (r1 - r0) * u) * 2 - 1;
}

function fbmNoise(t) {
  return smoothNoise(t) * 0.58 + smoothNoise(t * 2.17 + 13.4) * 0.28 + smoothNoise(t * 4.53 + 29.1) * 0.14;
}

/**
 * Headless-fähige Physik-Simulation der abbrennenden Kerze.
 * Direkt in Node.js auf exakte Zeitsynchronisation testbar.
 */
export class CandlePhysics {
  constructor() {
    this.reset();
  }

  reset() {
    this.time = 0;
    this.heightRatio = 1.0;
    this.flameIntensity = 1.0; // 1 = volle Flamme, 0 = erloschen
    this.flameFlicker = 1.0;
    this.extinguished = false;
    this.emberGlow = 0; // Rotglühende Dochtspitze nach Erlöschen

    // Feder-Pendel für organische Flammenneigung (Luftzug + Handy-Neigung)
    this.sway = 0;
    this.swayVel = 0;
    this.tiltTarget = 0; // normiert [-1, 1] aus DeviceOrientationEvent

    // Herablaufende & erstarrte Wachsnasen
    this.drips = [];
    this._nextDripAtMs = 0;
    this._dripSeed = 17;

    // Rauch-Partikel (feine Fäden beim Brennen + kräftige Rauchfahne nach Erlöschen)
    this.smoke = [];
    this._extinguishSmokeRemaining = 0;
    this._smokeEmitAcc = 0;
    this._ambientSmokeAcc = 0;

    // Sanfte Rand-Welligkeit der oberen Wachsmulde (prozedural)
    this.rimProfile = [];
    for (let i = 0; i <= 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      this.rimProfile.push(Math.sin(a * 2 + 0.5) * 0.45 + Math.cos(a * 3 - 0.8) * 0.35);
    }
  }

  /**
   * Setzt die horizontale Geräte-Neigung (gamma in Grad, -45..+45).
   * @param {number} gammaDeg
   */
  setTiltGamma(gammaDeg) {
    if (!Number.isFinite(gammaDeg)) return;
    const clamped = Math.max(-45, Math.min(45, gammaDeg));
    // Auftrieb zeigt immer entgegen der Schwerkraft -> Neigung rechts biegt Flamme nach links
    this.tiltTarget = -clamped / 45;
  }

  /**
   * Simuliert einen Frame exakt synchron zur Timer-Zeit.
   * @param {number} dtSec
   * @param {number} elapsedMs
   * @param {number} durationMs
   * @param {boolean} isRunning
   */
  step(dtSec, elapsedMs, durationMs, isRunning) {
    const dt = Math.min(0.05, Math.max(0.001, dtSec));
    this.time += dt;

    const progress = durationMs > 0 ? Math.max(0, Math.min(1, elapsedMs / durationMs)) : 1;
    const remainingMs = Math.max(0, durationMs - elapsedMs);

    // 1. Exakte Kerzenhöhe synchron zu progress (0 -> 1.0, 1 -> MIN_HEIGHT_RATIO)
    this.heightRatio = 1 - progress * (1 - MIN_HEIGHT_RATIO);

    // 2. Flammen-Zustand & finales Aufflackern vor 00:00
    const dyingWindowMs = Math.min(4500, Math.max(1500, durationMs * 0.14));

    if (progress >= 1.0) {
      if (!this.extinguished) {
        this.extinguished = true;
        this.emberGlow = 1.0;
        this._extinguishSmokeRemaining = 4.6; // 4.6 Sekunden realistische Rauchfahne
      }
      this.flameIntensity = 0;
      this.emberGlow = Math.max(0, this.emberGlow - dt * 0.32);
    } else {
      this.extinguished = false;
      this.emberGlow = 0;
      this._extinguishSmokeRemaining = 0;

      if (isRunning && remainingMs <= dyingWindowMs) {
        const dyingP = 1 - remainingMs / dyingWindowMs; // 0 -> 1
        // Flamme schrumpft kontinuierlich, flackert nervös und lodert bei ~72% ein letztes Mal auf
        const baseShrink = Math.pow(Math.max(0, 1 - dyingP), 0.72);
        const lastGasp = Math.exp(-Math.pow((dyingP - 0.72) / 0.11, 2)) * 0.36;
        const sputter = 1 + smoothNoise(this.time * 16.5) * 0.24 * dyingP;
        this.flameIntensity = Math.max(0.04, Math.min(1.05, (baseShrink + lastGasp) * sputter));
      } else {
        // Ruhiges, lebendiges Brennen (im Idle/Pause brennt die Flamme sanft & einladend)
        this.flameIntensity = isRunning ? 1.0 : 0.92;
      }
    }

    // 3. Organisches Flackern & Luftzug-Pendel
    const draft = fbmNoise(this.time * 1.45) * 0.42 + smoothNoise(this.time * 4.3) * 0.12;
    const targetSway = draft * (0.65 + this.flameIntensity * 0.35) + this.tiltTarget * 0.85;
    const springK = 28;
    const damping = 5.6;
    this.swayVel += ((targetSway - this.sway) * springK - this.swayVel * damping) * dt;
    this.sway = Math.max(-1.35, Math.min(1.35, this.sway + this.swayVel * dt));

    const flickerNoise = fbmNoise(this.time * 6.8) * 0.085 + smoothNoise(this.time * 13.5) * 0.035;
    this.flameFlicker = Math.max(0.75, Math.min(1.22, 1 + flickerNoise));

    // 4. Flüssige Wachstropfen & erstarrende Wachsnasen (synchron zur Brenndauer)
    if (isRunning && !this.extinguished) {
      this._updateDripSpawning(elapsedMs, durationMs);
    }
    this._updateDrips(dt);

    // 5. Rauch-Simulation (feine Fäden während des Brennens + Rauchfahne nach 00:00)
    this._updateSmoke(dt, isRunning);
  }

  _updateDripSpawning(elapsedMs, durationMs) {
    // Intervall so skalieren, dass sowohl 10s-Läufe (~5 Tropfen) als auch 30-Min-Läufe (~16 Tropfen)
    // organisch & realistisch aussehen.
    const desiredCount = Math.min(15, Math.max(5, Math.round(3.5 + Math.log10(durationMs / 1000) * 4.2)));
    const avgInterval = (durationMs * 0.84) / desiredCount;

    if (this._nextDripAtMs === 0) {
      this._nextDripAtMs = Math.min(avgInterval * 0.35, 1600);
    }

    if (elapsedMs >= this._nextDripAtMs && elapsedMs < durationMs * 0.9) {
      const burnRatePerSec = (1 - MIN_HEIGHT_RATIO) / Math.max(1, durationMs / 1000);
      this._spawnDrip(burnRatePerSec);
      const jitter = 0.65 + this._pseudoRand() * 0.65;
      this._nextDripAtMs = elapsedMs + avgInterval * jitter;
    }
  }

  _spawnDrip(burnRatePerSec = 0) {
    // Zufällige Position an der vorderen Kerzenwand (bevorzugt gut sichtbare Front & Seitenränder)
    let xNorm = (this._pseudoRand() * 2 - 1) * 0.88;
    // Leichten Abstand zu den letzten Tropfen halten, damit sich schöne Gruppen bilden
    if (this.drips.length > 0) {
      const last = this.drips[this.drips.length - 1];
      if (Math.abs(xNorm - last.xNorm) < 0.16) {
        xNorm = ((xNorm + 0.62 + 1) % 1.76) - 0.88;
      }
    }

    // Bei sehr kurzen Timern (z. B. 10s) fließt das flüssige Wachs spürbar schneller
    // als die absinkende Schmelzkante, sodass plastische Wachsnasen sichtbar erstarren.
    const velBoost = burnRatePerSec * 2.4;

    const drip = {
      xNorm, // [-0.88 .. +0.88] relativ zur halben Kerzenbreite
      originHeightRatio: this.heightRatio,
      lengthNorm: 0.015, // gewachsene Länge in Kerzen-Max-Höheneinheiten
      maxLengthNorm: 0.14 + this._pseudoRand() * 0.28,
      velocity: 0.065 + this._pseudoRand() * 0.045 + velBoost,
      coolRate: 0.55 + this._pseudoRand() * 0.52,
      widthNorm: 0.056 + this._pseudoRand() * 0.042,
      heat: 1.0,
      solidified: false,
      wobblePhase: this._pseudoRand() * Math.PI * 2,
    };

    this.drips.push(drip);
    if (this.drips.length > MAX_DRIPS) {
      this.drips.shift();
    }
  }

  _updateDrips(dt) {
    for (let i = this.drips.length - 1; i >= 0; i--) {
      const d = this.drips[i];

      if (!d.solidified) {
        d.lengthNorm += d.velocity * dt;
        // Abkühlung mit zunehmender Distanz zur Flamme -> Viskosität steigt -> langsamer
        d.velocity *= Math.exp(-d.coolRate * dt);
        d.heat = Math.max(0, d.heat - dt * d.coolRate * 0.55);

        if (d.velocity < 0.003 || d.lengthNorm >= d.maxLengthNorm) {
          d.velocity = 0;
          d.solidified = true;
        }
      } else if (d.heat > 0) {
        d.heat = Math.max(0, d.heat - dt * 0.6);
      }

      // Wenn die abbrennende Oberkante komplett über die Wachsnase hinweggeschmolzen ist, entfernen
      const tipHeightRatio = d.originHeightRatio - d.lengthNorm;
      if (tipHeightRatio >= this.heightRatio - 0.005) {
        this.drips.splice(i, 1);
      }
    }
  }

  _updateSmoke(dt, isRunning) {
    // 1. Kräftige, fein kräuselnde Rauchfahne nach dem Erlöschen bei 00:00
    if (this.extinguished && this._extinguishSmokeRemaining > 0) {
      this._extinguishSmokeRemaining = Math.max(0, this._extinguishSmokeRemaining - dt);
      const strength = Math.min(1, this._extinguishSmokeRemaining / 2.6);
      this._smokeEmitAcc += dt * (28 * strength + 4);

      while (this._smokeEmitAcc >= 1) {
        this._smokeEmitAcc -= 1;
        this.smoke.push({
          x: (this._pseudoRand() - 0.5) * 2.5,
          y: 0,
          vx: (this._pseudoRand() - 0.5) * 6,
          vy: -36 - this._pseudoRand() * 20,
          radius: 2.2 + this._pseudoRand() * 2.4,
          age: 0,
          maxAge: 2.6 + this._pseudoRand() * 1.4,
          opacity: (0.28 + this._pseudoRand() * 0.16) * strength,
          phase: this._pseudoRand() * Math.PI * 2,
          isExtinguish: true,
        });
      }
    } else if (!this.extinguished && isRunning) {
      // 2. Sehr dezente, zarte Rauchfäden beim normalen Brennen
      this._ambientSmokeAcc += dt * 3.4;
      while (this._ambientSmokeAcc >= 1) {
        this._ambientSmokeAcc -= 1;
        this.smoke.push({
          x: this.sway * 10 + (this._pseudoRand() - 0.5) * 3,
          y: -52 * this.flameIntensity,
          vx: this.sway * 10,
          vy: -30 - this._pseudoRand() * 14,
          radius: 1.8 + this._pseudoRand() * 1.8,
          age: 0,
          maxAge: 1.5 + this._pseudoRand() * 0.9,
          opacity: 0.065 + this._pseudoRand() * 0.04,
          phase: this._pseudoRand() * Math.PI * 2,
          isExtinguish: false,
        });
      }
    }

    // Partikel bewegen und kräuseln
    for (let i = this.smoke.length - 1; i >= 0; i--) {
      const s = this.smoke[i];
      s.age += dt;
      if (s.age >= s.maxAge) {
        this.smoke.splice(i, 1);
        continue;
      }
      const p = s.age / s.maxAge;
      const curl = Math.sin(s.age * 3.4 + s.phase + s.y * 0.022) * (16 + p * 26);
      s.x += (s.vx + curl + this.tiltTarget * 14) * dt;
      s.y += s.vy * (1 - p * 0.32) * dt;
      s.radius += dt * (s.isExtinguish ? 7.5 : 4.2);
    }
  }

  _pseudoRand() {
    this._dripSeed = (this._dripSeed * 1664525 + 1013904223) >>> 0;
    return this._dripSeed / 4294967296;
  }
}

/**
 * Hochdetail-Canvas-Renderer für die Stumpenkerze bei konstanten 60 FPS.
 */
export class CandleScene {
  constructor() {
    this.physics = new CandlePhysics();
    this.width = 0;
    this.height = 0;
    this.dpr = 1;

    this.layout = {
      cx: 0,
      baseY: 0,
      candleW: 0,
      maxCandleH: 0,
      rimRy: 0,
    };

    this._waxTextureCanvas = null;
    this._buildWaxTexture();
  }

  setTiltGamma(gammaDeg) {
    this.physics.setTiltGamma(gammaDeg);
  }

  resize(width, height, dpr) {
    this.width = width;
    this.height = height;
    this.dpr = dpr;

    const safeBottom = Math.max(168, height * 0.22);
    const safeTop = Math.max(142, height * 0.195);
    const availH = Math.max(220, height - safeTop - safeBottom);

    const maxCandleH = Math.min(availH * 0.67, 340);
    const candleW = Math.min(width * 0.34, maxCandleH * 0.43, 146);

    this.layout = {
      cx: width * 0.5,
      baseY: height - safeBottom - 16,
      candleW,
      maxCandleH,
      rimRy: candleW * 0.145,
    };
  }

  reset() {
    this.physics.reset();
  }

  /**
   * @param {number} dtSec
   * @param {{ elapsedMs: number, durationMs: number, isRunning: boolean }} timerState
   */
  update(dtSec, timerState) {
    this.physics.step(
      dtSec,
      timerState.elapsedMs,
      timerState.durationMs,
      timerState.isRunning
    );
  }

  /**
   * Rendert Umgebungslicht, Kerzenteller, Wachskörper, SSS, Wachsnasen,
   * Wachsmulde, Docht, mehrschichtige Flamme und Rauchfahne.
   * @param {CanvasRenderingContext2D} ctx
   */
  render(ctx) {
    const { cx, baseY, candleW, maxCandleH, rimRy } = this.layout;
    const p = this.physics;

    const currentH = Math.max(26, maxCandleH * p.heightRatio);
    const topY = baseY - currentH;
    const halfW = candleW * 0.5;
    const lightPower = p.extinguished ? 0 : p.flameIntensity * p.flameFlicker;

    // 1. Dynamischer warmer Lichtschein auf dem dunklen OLED-Hintergrund
    if (lightPower > 0.01) {
      const flameCenterY = topY - 28 * Math.max(0.35, p.flameIntensity);
      const glowRadius = Math.max(this.width * 0.92, 340) * (0.82 + lightPower * 0.2);
      const swayX = cx + p.sway * 10;

      const bgGlow = ctx.createRadialGradient(swayX, flameCenterY, 8, swayX, flameCenterY, glowRadius);
      bgGlow.addColorStop(0, `rgba(255, 198, 108, ${(0.28 * lightPower).toFixed(3)})`);
      bgGlow.addColorStop(0.22, `rgba(235, 134, 46, ${(0.14 * lightPower).toFixed(3)})`);
      bgGlow.addColorStop(0.55, `rgba(145, 62, 18, ${(0.048 * lightPower).toFixed(3)})`);
      bgGlow.addColorStop(1, 'rgba(5, 5, 7, 0)');
      ctx.fillStyle = bgGlow;
      ctx.fillRect(0, 0, this.width, this.height);
    }

    // 2. Edler Kerzenteller (dunkler Messing-/Schieferteller mit Lichtreflex)
    this._renderHolderPlate(ctx, cx, baseY, candleW, rimRy, lightPower);

    // 3. Stumpenkerzen-Körper + Wachstextur + Subsurface-Scattering
    this._renderCandleBody(ctx, cx, topY, baseY, candleW, currentH, rimRy, lightPower);

    // 4. Flüssige Wachstropfen & plastische Wachsnasen an der Kerzenwand
    this._renderWaxDrips(ctx, cx, topY, baseY, candleW, maxCandleH, rimRy, lightPower);

    // 5. Flüssige Wachsmulde am oberen Rand
    this._renderMoltenPool(ctx, cx, topY, halfW, rimRy, lightPower);

    // 6. Gebogener verkohlter Docht + nachglühende Glutspitze
    const wickTip = this._renderWick(ctx, cx, topY, lightPower, p.emberGlow);

    // 7. Rauchfäden & Erlösch-Rauchfahne
    this._renderSmoke(ctx, wickTip.x, wickTip.y);

    // 8. Mehrschichtige organische Flamme (blauer Kern, gelb-weißer Körper, orange Spitze)
    if (!p.extinguished && p.flameIntensity > 0.01) {
      this._renderFlame(ctx, wickTip.x, wickTip.y, p.flameIntensity, p.flameFlicker, p.sway);
    }
  }

  _renderHolderPlate(ctx, cx, baseY, candleW, rimRy, lightPower) {
    const plateRx = candleW * 0.84;
    const plateRy = rimRy * 1.48;
    const plateY = baseY + rimRy * 0.35;

    // Weicher Schatten unter dem Teller
    const shadow = ctx.createRadialGradient(cx, plateY + 12, plateRx * 0.2, cx, plateY + 12, plateRx * 1.35);
    shadow.addColorStop(0, 'rgba(0, 0, 0, 0.85)');
    shadow.addColorStop(0.65, 'rgba(0, 0, 0, 0.35)');
    shadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = shadow;
    ctx.beginPath();
    ctx.ellipse(cx, plateY + 10, plateRx * 1.32, plateRy * 1.28, 0, 0, Math.PI * 2);
    ctx.fill();

    // Unterseite / Randstärke des Tellers
    const rimGrad = ctx.createLinearGradient(cx - plateRx, 0, cx + plateRx, 0);
    rimGrad.addColorStop(0, '#131014');
    rimGrad.addColorStop(0.28, '#3d2d1e');
    rimGrad.addColorStop(0.5, '#684e30');
    rimGrad.addColorStop(0.75, '#2b2016');
    rimGrad.addColorStop(1, '#0e0c0f');
    ctx.fillStyle = rimGrad;
    ctx.beginPath();
    ctx.ellipse(cx, plateY + 5, plateRx, plateRy, 0, 0, Math.PI * 2);
    ctx.fill();

    // Oberseite des Tellers
    const topGrad = ctx.createRadialGradient(
      cx,
      plateY - plateRy * 0.25,
      candleW * 0.2,
      cx,
      plateY,
      plateRx
    );
    const warmBoost = 0.08 + lightPower * 0.14;
    topGrad.addColorStop(0, `rgba(${Math.round(92 + 90 * warmBoost)}, ${Math.round(68 + 52 * warmBoost)}, ${Math.round(44 + 18 * warmBoost)}, 1)`);
    topGrad.addColorStop(0.62, '#221b18');
    topGrad.addColorStop(1, '#110e12');
    ctx.fillStyle = topGrad;
    ctx.beginPath();
    ctx.ellipse(cx, plateY, plateRx, plateRy, 0, 0, Math.PI * 2);
    ctx.fill();

    // Feine reflektierende Messing-Lippe
    ctx.strokeStyle = `rgba(245, 206, 142, ${(0.18 + lightPower * 0.22).toFixed(3)})`;
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.ellipse(cx, plateY, plateRx * 0.99, plateRy * 0.98, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Kontaktschatten direkt am Kerzenfuß
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.beginPath();
    ctx.ellipse(cx, baseY + 2, candleW * 0.53, rimRy * 0.92, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  _renderCandleBody(ctx, cx, topY, baseY, candleW, currentH, rimRy, lightPower) {
    const halfW = candleW * 0.5;
    const x0 = cx - halfW;

    ctx.save();
    // Exakte Zylinder-Silhouette mit abgerundetem Boden und leicht organischer Oberkante
    ctx.beginPath();
    ctx.moveTo(x0, topY);
    ctx.lineTo(x0, baseY);
    ctx.ellipse(cx, baseY, halfW, rimRy * 0.85, 0, Math.PI, 0, true);
    ctx.lineTo(x0 + candleW, topY);
    ctx.ellipse(cx, topY, halfW, rimRy, 0, 0, Math.PI, true);
    ctx.closePath();
    ctx.clip();

    // 1. Zylindrischer Elfenbein-/Bienenwachs-Grundkörper
    const ambientDim = 0.42 + lightPower * 0.58;
    const bodyGrad = ctx.createLinearGradient(x0, 0, x0 + candleW, 0);
    bodyGrad.addColorStop(0, this._scaleWarmRgb(78, 63, 48, ambientDim));
    bodyGrad.addColorStop(0.18, this._scaleWarmRgb(192, 168, 134, ambientDim));
    bodyGrad.addColorStop(0.42, this._scaleWarmRgb(240, 224, 194, ambientDim));
    bodyGrad.addColorStop(0.68, this._scaleWarmRgb(210, 186, 150, ambientDim));
    bodyGrad.addColorStop(0.88, this._scaleWarmRgb(126, 102, 76, ambientDim));
    bodyGrad.addColorStop(1, this._scaleWarmRgb(62, 48, 36, ambientDim));
    ctx.fillStyle = bodyGrad;
    ctx.fillRect(x0, topY - rimRy, candleW, currentH + rimRy * 2);

    // 2. Prozedurale feine Wachs-Textur (Gießringe & kristalline Körnung)
    if (this._waxTextureCanvas) {
      ctx.globalAlpha = 0.24;
      ctx.drawImage(this._waxTextureCanvas, x0, baseY - this.layout.maxCandleH, candleW, this.layout.maxCandleH + rimRy);
      ctx.globalAlpha = 1;
    }

    // 3. Vertikale Umgebungsabschattung (unten dunkler, weg von der Flamme)
    const vShade = ctx.createLinearGradient(0, topY, 0, baseY + rimRy);
    vShade.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vShade.addColorStop(0.45, 'rgba(18, 10, 6, 0.18)');
    vShade.addColorStop(1, 'rgba(8, 5, 4, 0.62)');
    ctx.fillStyle = vShade;
    ctx.fillRect(x0, topY - rimRy, candleW, currentH + rimRy * 2);

    // 4. Subsurface Scattering (SSS): Das obere Wachs glüht warm von innen durch die Flamme!
    if (lightPower > 0.01) {
      const sssDepth = Math.min(currentH * 0.92, candleW * 1.18);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      const sssCore = ctx.createRadialGradient(
        cx + this.physics.sway * 4,
        topY + rimRy * 0.35,
        candleW * 0.04,
        cx,
        topY + sssDepth * 0.35,
        sssDepth
      );
      sssCore.addColorStop(0, `rgba(255, 198, 96, ${(0.78 * lightPower).toFixed(3)})`);
      sssCore.addColorStop(0.28, `rgba(255, 146, 48, ${(0.52 * lightPower).toFixed(3)})`);
      sssCore.addColorStop(0.62, `rgba(218, 86, 22, ${(0.22 * lightPower).toFixed(3)})`);
      sssCore.addColorStop(1, 'rgba(120, 32, 8, 0)');

      ctx.fillStyle = sssCore;
      ctx.fillRect(x0, topY - rimRy, candleW, sssDepth + rimRy * 2);

      // Zusätzliches zartes Durchscheinen direkt unter der oberen Wachslippe
      const lipGlow = ctx.createLinearGradient(0, topY, 0, topY + Math.min(currentH * 0.5, 44));
      lipGlow.addColorStop(0, `rgba(255, 225, 152, ${(0.45 * lightPower).toFixed(3)})`);
      lipGlow.addColorStop(0.5, `rgba(255, 158, 62, ${(0.18 * lightPower).toFixed(3)})`);
      lipGlow.addColorStop(1, 'rgba(255, 130, 40, 0)');
      ctx.fillStyle = lipGlow;
      ctx.fillRect(x0, topY, candleW, Math.min(currentH * 0.5, 44));

      ctx.restore();
    }

    ctx.restore();
  }

  /** Rendert die flüssigen Wachstropfen & plastisch erstarrten Wachsnasen. */
  _renderWaxDrips(ctx, cx, topY, baseY, candleW, maxCandleH, rimRy, lightPower) {
    const halfW = candleW * 0.5;
    const drips = this.physics.drips;
    if (drips.length === 0) return;

    for (let i = 0; i < drips.length; i++) {
      const d = drips[i];
      const dx = cx + d.xNorm * halfW;
      // Perspektivischer Bogen entlang der elliptischen Vorderkante der Kerze
      const ellipseDrop = Math.sqrt(Math.max(0, 1 - d.xNorm * d.xNorm)) * rimRy * 0.92;
      const originY = baseY - d.originHeightRatio * maxCandleH + ellipseDrop;
      const startY = Math.max(topY + ellipseDrop * 0.72, originY);
      const rawTipY = originY + d.lengthNorm * maxCandleH;
      const tipY = Math.min(baseY + rimRy * 0.3, rawTipY);

      if (tipY - startY < 3) continue;

      const w = candleW * d.widthNorm * (0.72 + (1 - Math.abs(d.xNorm)) * 0.35);
      const headR = w * 0.64;

      // Seitenabhängige Zylinderschattierung der Wachsnase
      const sideLight = 0.52 + (1 - Math.abs(d.xNorm + 0.12)) * 0.48;
      const ambient = 0.45 + lightPower * 0.55;
      const lit = sideLight * ambient;

      // 1. Weicher Schlagschatten unter der plastischen Wachsnase
      ctx.save();
      ctx.fillStyle = 'rgba(24, 12, 5, 0.34)';
      this._traceDripPath(ctx, dx + (d.xNorm >= 0 ? 1.5 : -1.2), startY + 1.5, tipY + 2.2, w * 1.05, headR * 1.05, d.wobblePhase);
      ctx.fill();

      // 2. Wachsnasen-Körper (warm bernsteinig solange heiß, cremig-elfenbein erstarrt)
      const heat = d.heat;
      const r = Math.round((238 + heat * 17) * lit);
      const g = Math.round((218 - heat * 24) * lit);
      const b = Math.round((184 - heat * 68) * lit);

      const dripGrad = ctx.createLinearGradient(dx - w * 0.6, startY, dx + w * 0.6, tipY);
      dripGrad.addColorStop(0, `rgba(${Math.min(255, r + 18)}, ${Math.min(255, g + 14)}, ${Math.min(255, b + 8)}, ${0.88 + heat * 0.1})`);
      dripGrad.addColorStop(0.65, `rgba(${r}, ${g}, ${b}, 0.96)`);
      dripGrad.addColorStop(1, `rgba(${Math.max(40, r - 35)}, ${Math.max(30, g - 35)}, ${Math.max(20, b - 30)}, 0.98)`);

      this._traceDripPath(ctx, dx, startY, tipY, w, headR, d.wobblePhase);
      ctx.fillStyle = dripGrad;
      ctx.fill();

      // 3. Glänzender Specular-Lichtreflex auf dem runden Tropfenkopf (plastischer 3D-Effekt)
      ctx.fillStyle = `rgba(255, 246, 224, ${(0.28 + heat * 0.32) * (0.5 + lightPower * 0.5)})`;
      ctx.beginPath();
      ctx.ellipse(dx - headR * 0.25, tipY - headR * 0.3, headR * 0.28, headR * 0.42, -0.25, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    }
  }

  _traceDripPath(ctx, x, startY, tipY, width, headR, phase) {
    const neckW = width * 0.44;
    const midY = startY + (tipY - startY) * 0.55;
    const wobble = Math.sin(phase) * (width * 0.14);

    ctx.beginPath();
    ctx.moveTo(x - width * 0.62, startY);
    ctx.quadraticCurveTo(x - neckW + wobble, midY, x - headR, tipY - headR * 0.85);
    ctx.arc(x, tipY - headR * 0.72, headR, Math.PI * 0.95, Math.PI * 0.05, true);
    ctx.quadraticCurveTo(x + neckW + wobble, midY, x + width * 0.62, startY);
    ctx.closePath();
  }

  /** Zeichnet die obere Wachskante & die glänzende flüssige Wachsmulde. */
  _renderMoltenPool(ctx, cx, topY, halfW, rimRy, lightPower) {
    // 1. Äußere obere Wachsfläche (leicht abgeschrägt nach innen)
    const rimGrad = ctx.createRadialGradient(cx, topY + rimRy * 0.1, halfW * 0.15, cx, topY, halfW);
    const dim = 0.46 + lightPower * 0.54;
    rimGrad.addColorStop(0, this._scaleWarmRgb(255, 220, 148, dim));
    rimGrad.addColorStop(0.62, this._scaleWarmRgb(238, 206, 158, dim));
    rimGrad.addColorStop(0.92, this._scaleWarmRgb(208, 180, 142, dim));
    rimGrad.addColorStop(1, this._scaleWarmRgb(152, 126, 94, dim));

    ctx.beginPath();
    ctx.ellipse(cx, topY, halfW, rimRy, 0, 0, Math.PI * 2);
    ctx.fillStyle = rimGrad;
    ctx.fill();

    // 2. Concave flüssige Wachsmulde rund um den Docht
    const poolRx = halfW * 0.76;
    const poolRy = rimRy * 0.72;
    const poolGrad = ctx.createRadialGradient(
      cx + this.physics.sway * 2,
      topY + 1,
      2,
      cx,
      topY + 1.5,
      poolRx
    );
    if (lightPower > 0.02) {
      poolGrad.addColorStop(0, `rgba(255, 214, 120, ${(0.88 * lightPower).toFixed(3)})`);
      poolGrad.addColorStop(0.42, `rgba(232, 154, 62, ${(0.72 * lightPower).toFixed(3)})`);
      poolGrad.addColorStop(0.78, `rgba(148, 86, 36, ${(0.58 * lightPower).toFixed(3)})`);
      poolGrad.addColorStop(1, 'rgba(92, 58, 30, 0.35)');
    } else {
      // Abgekühlte Wachsmulde nach dem Erlöschen
      poolGrad.addColorStop(0, 'rgba(96, 82, 66, 0.65)');
      poolGrad.addColorStop(1, 'rgba(66, 54, 42, 0.35)');
    }

    ctx.beginPath();
    ctx.ellipse(cx, topY + 1.2, poolRx, poolRy, 0, 0, Math.PI * 2);
    ctx.fillStyle = poolGrad;
    ctx.fill();

    // 3. Feiner Glanzlicht-Bogen auf der flüssigen Wachsoberfläche
    if (lightPower > 0.05) {
      ctx.strokeStyle = `rgba(255, 242, 206, ${(0.42 * lightPower).toFixed(3)})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.ellipse(cx, topY + 1.5, poolRx * 0.88, poolRy * 0.82, 0, Math.PI * 0.12, Math.PI * 0.88);
      ctx.stroke();
    }
  }

  /** Zeichnet den leicht geschwungenen Baumwolldocht mit glühender Spitze. */
  _renderWick(ctx, cx, topY, lightPower, emberGlow) {
    const baseX = cx;
    const baseY = topY + 1.5;
    const tipX = cx + 2.4;
    const tipY = topY - 12.5;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineWidth = 2.6;
    const wickGrad = ctx.createLinearGradient(baseX, baseY, tipX, tipY);
    wickGrad.addColorStop(0, '#5a432e');
    wickGrad.addColorStop(0.55, '#251c17');
    wickGrad.addColorStop(1, lightPower > 0.05 || emberGlow > 0.05 ? '#ff7d2a' : '#1b1715');
    ctx.strokeStyle = wickGrad;
    ctx.beginPath();
    ctx.moveTo(baseX, baseY);
    ctx.quadraticCurveTo(cx - 0.8, topY - 6, tipX, tipY);
    ctx.stroke();

    // Glühende rote Dochtspitze (beim Brennen oder Nachglimmen nach dem Erlöschen)
    const glow = Math.max(lightPower * 0.85, emberGlow);
    if (glow > 0.03) {
      const ember = ctx.createRadialGradient(tipX, tipY, 0.4, tipX, tipY, 5.5);
      ember.addColorStop(0, `rgba(255, 232, 168, ${glow.toFixed(3)})`);
      ember.addColorStop(0.35, `rgba(255, 88, 20, ${(glow * 0.9).toFixed(3)})`);
      ember.addColorStop(1, 'rgba(255, 40, 0, 0)');
      ctx.fillStyle = ember;
      ctx.beginPath();
      ctx.arc(tipX, tipY, 5.5, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
    return { x: tipX, y: tipY };
  }

  /** Zeichnet die mehrschichtige, organisch flackernde Kerzenflamme. */
  _renderFlame(ctx, wx, wy, intensity, flicker, sway) {
    const scale = Math.max(0.18, intensity);
    const flameH = (56 + (flicker - 1) * 18) * scale;
    const flameW = (17.5 - (flicker - 1) * 3) * Math.pow(scale, 0.85);
    const tipOffsetX = sway * (18 * scale);

    ctx.save();
    ctx.translate(wx, wy + 2);

    // 1. Äußere weiche Licht-Korona (Additive)
    ctx.globalCompositeOperation = 'lighter';
    const corona = ctx.createRadialGradient(
      tipOffsetX * 0.35,
      -flameH * 0.46,
      flameW * 0.15,
      tipOffsetX * 0.3,
      -flameH * 0.46,
      flameH * 1.45
    );
    corona.addColorStop(0, `rgba(255, 194, 86, ${(0.34 * scale * flicker).toFixed(3)})`);
    corona.addColorStop(0.4, `rgba(255, 118, 28, ${(0.14 * scale).toFixed(3)})`);
    corona.addColorStop(1, 'rgba(255, 70, 0, 0)');
    ctx.fillStyle = corona;
    ctx.beginPath();
    ctx.arc(tipOffsetX * 0.3, -flameH * 0.46, flameH * 1.45, 0, Math.PI * 2);
    ctx.fill();

    // 2. Äußere gold-orange Flammenschicht (Tropfenform mit organischer Spitze)
    const outerGrad = ctx.createLinearGradient(0, 4, tipOffsetX, -flameH);
    outerGrad.addColorStop(0, 'rgba(255, 115, 20, 0.55)');
    outerGrad.addColorStop(0.28, 'rgba(255, 168, 42, 0.92)');
    outerGrad.addColorStop(0.7, 'rgba(255, 206, 78, 0.88)');
    outerGrad.addColorStop(1, 'rgba(255, 110, 20, 0.08)');
    this._traceFlameTeardrop(ctx, flameW * 1.12, flameH * 1.04, tipOffsetX);
    ctx.fillStyle = outerGrad;
    ctx.fill();

    // 3. Heller gelb-weißer Flammenkörper
    const midGrad = ctx.createLinearGradient(0, 0, tipOffsetX * 0.72, -flameH * 0.78);
    midGrad.addColorStop(0, 'rgba(255, 232, 148, 0.85)');
    midGrad.addColorStop(0.45, 'rgba(255, 250, 214, 0.96)');
    midGrad.addColorStop(1, 'rgba(255, 212, 92, 0.12)');
    this._traceFlameTeardrop(ctx, flameW * 0.66, flameH * 0.74, tipOffsetX * 0.72);
    ctx.fillStyle = midGrad;
    ctx.fill();

    // 4. Weißglühender innerer Kern
    const coreGrad = ctx.createRadialGradient(
      tipOffsetX * 0.18,
      -flameH * 0.27,
      0.5,
      tipOffsetX * 0.18,
      -flameH * 0.27,
      flameH * 0.34
    );
    coreGrad.addColorStop(0, 'rgba(255, 255, 252, 0.95)');
    coreGrad.addColorStop(0.55, 'rgba(255, 245, 205, 0.55)');
    coreGrad.addColorStop(1, 'rgba(255, 220, 120, 0)');
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.ellipse(tipOffsetX * 0.18, -flameH * 0.27, flameW * 0.34, flameH * 0.3, tipOffsetX * 0.008, 0, Math.PI * 2);
    ctx.fill();

    // 5. Charakteristischer blauer Kern direkt an der Basis rund um den Docht
    const blueGrad = ctx.createRadialGradient(0, -flameH * 0.07, 0.5, 0, -flameH * 0.06, flameW * 0.68);
    blueGrad.addColorStop(0, `rgba(60, 130, 255, ${(0.88 * scale).toFixed(3)})`);
    blueGrad.addColorStop(0.52, `rgba(38, 92, 235, ${(0.52 * scale).toFixed(3)})`);
    blueGrad.addColorStop(1, 'rgba(20, 45, 180, 0)');
    ctx.fillStyle = blueGrad;
    ctx.beginPath();
    ctx.ellipse(0, -flameH * 0.07, flameW * 0.54, flameH * 0.16, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  _traceFlameTeardrop(ctx, halfW, height, tipX) {
    ctx.beginPath();
    ctx.moveTo(0, 4);
    ctx.bezierCurveTo(
      -halfW * 1.15,
      -height * 0.14,
      -halfW * 0.92 + tipX * 0.35,
      -height * 0.62,
      tipX,
      -height
    );
    ctx.bezierCurveTo(
      halfW * 0.92 + tipX * 0.35,
      -height * 0.62,
      halfW * 1.15,
      -height * 0.14,
      0,
      4
    );
    ctx.closePath();
  }

  /** Zeichnet zarte aufsteigende Rauchfäden & die Erlösch-Rauchfahne. */
  _renderSmoke(ctx, originX, originY) {
    const smoke = this.physics.smoke;
    if (smoke.length === 0) return;

    ctx.save();
    // Weiche Rauch-Partikelwolken
    for (let i = 0; i < smoke.length; i++) {
      const s = smoke[i];
      const life = s.age / s.maxAge;
      // Sanftes Ein- und Ausblenden
      const fade = Math.sin(Math.min(1, life * 4) * Math.PI * 0.5) * Math.pow(1 - life, 1.5);
      const alpha = s.opacity * fade;
      if (alpha < 0.004) continue;

      const px = originX + s.x;
      const py = originY + s.y;

      const grad = ctx.createRadialGradient(px, py, 0.5, px, py, s.radius);
      grad.addColorStop(0, `rgba(218, 214, 210, ${alpha.toFixed(3)})`);
      grad.addColorStop(0.55, `rgba(182, 178, 176, ${(alpha * 0.48).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(150, 148, 150, 0)');

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, py, s.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // Zusammenhängender feiner Rauchfaden direkt über dem erloschenen Docht
    const extParticles = smoke.filter((s) => s.isExtinguish && s.age < 1.8);
    if (extParticles.length >= 3) {
      extParticles.sort((a, b) => a.age - b.age);
      ctx.beginPath();
      ctx.moveTo(originX, originY);
      for (let i = 0; i < extParticles.length; i++) {
        ctx.lineTo(originX + extParticles[i].x, originY + extParticles[i].y);
      }
      const ribbonGrad = ctx.createLinearGradient(originX, originY, originX, originY - 120);
      ribbonGrad.addColorStop(0, 'rgba(230, 226, 222, 0.32)');
      ribbonGrad.addColorStop(0.5, 'rgba(205, 200, 198, 0.14)');
      ribbonGrad.addColorStop(1, 'rgba(180, 176, 176, 0)');
      ctx.strokeStyle = ribbonGrad;
      ctx.lineWidth = 2.0;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.stroke();
    }

    ctx.restore();
  }

  /** Erstellt eine einmalige prozedurale Wachs-Oberflächentextur (feine Gießringe & Körnung). */
  _buildWaxTexture() {
    if (typeof document === 'undefined') return;
    const c = document.createElement('canvas');
    c.width = 160;
    c.height = 360;
    const ctx = c.getContext('2d');

    // Feine horizontale Gießschichten im Bienenwachs
    for (let y = 0; y < c.height; y += 3) {
      const wave = Math.sin(y * 0.085) * 0.5 + Math.cos(y * 0.23) * 0.5;
      ctx.fillStyle = wave > 0 ? `rgba(255, 246, 225, ${(wave * 0.16).toFixed(3)})` : `rgba(85, 62, 36, ${(-wave * 0.15).toFixed(3)})`;
      ctx.fillRect(0, y, c.width, 2);
    }

    // Feine mineralische Wachs-Körnung
    let seed = 918273;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 1400; i++) {
      const x = rand() * c.width;
      const y = rand() * c.height;
      const bright = rand() > 0.5;
      ctx.fillStyle = bright ? 'rgba(255, 250, 236, 0.12)' : 'rgba(65, 45, 24, 0.12)';
      ctx.fillRect(x, y, 1.5, 1.5);
    }

    this._waxTextureCanvas = c;
  }

  _scaleWarmRgb(r, g, b, factor) {
    return `rgb(${Math.round(r * factor)}, ${Math.round(g * factor)}, ${Math.round(b * factor)})`;
  }
}
