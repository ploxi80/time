/**
 * Modus 2 (v2): Fotorealistische abbrennende Stumpenkerze mit:
 * - Organisch ausgehöhltem, welligem & warm durchscheinendem Wachsrand („Laternen-Effekt“ / SSS)
 * - 5-Knoten-Feder-Flamme mit echtem dunklem Innenkern, saphirblauem Saum & S-Wellen-Bewegung
 * - Silhouette-brechenden, abkühlenden Wachsnasen & wachsender Wachslache auf dem Messingteller
 * - Exakter Zeitsynchronisation inkl. finalem Aufflackern, glimmendem Docht & seidigen Rauch-Filamenten bei 00:00
 */

const MIN_HEIGHT_RATIO = 0.17; // Realistischer Wachsstumpf bei 00:00
const MAX_DRIPS = 20;
const SPINE_NODES = 5;

function smoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

/**
 * Stetige Geometrie der Boden-Wachslache auf dem Kerzenteller:
 * Startet bei basePuddle === 0 strikt innerhalb des Kerzenfußes (0 px Überstand)
 * und kriecht mit wachsenden organischen Ausbuchtungen nahtlos nach außen.
 */
export function computeBasePuddleMetrics(basePuddle, candleW, rimRy) {
  const t = Math.max(0, Math.min(1, basePuddle));
  return {
    rx: candleW * (0.48 + t * 0.28),
    ry: rimRy * (0.82 + t * 0.48),
    lobeAmp: t,
    alpha: Math.min(1, t * 6),
  };
}

/**
 * Stetiger Ausblend-/Abschmelz-Faktor [0..1] für das letzte Stück einer Wachsschliere,
 * wenn die brennende Kerzenoberkante die Tropfenspitze einholt (kein abruptes Wegploppen!).
 */
export function computeDripMeltFactor(remPx, baseWidthPx) {
  const meltZone = Math.max(14, baseWidthPx * 1.9);
  return smoothstep(0, meltZone, remPx);
}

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
  return (
    smoothNoise(t) * 0.56 +
    smoothNoise(t * 2.23 + 11.7) * 0.29 +
    smoothNoise(t * 4.71 + 27.3) * 0.15
  );
}

/**
 * Headless-fähige Physik-Simulation der abbrennenden Kerze.
 */
export class CandlePhysics {
  constructor() {
    this.reset();
  }

  reset() {
    this.time = 0;
    this.progress = 0;
    this.heightRatio = 1.0;
    this.craterDepth = 0.08; // [0..1] wie tief die Mitte relativ zum äußeren Wachsrand ausgehöhlt ist
    this.basePuddle = 0;     // [0..1] wachsende abgekühlte Wachslache auf dem Kerzenteller

    this.flameIntensity = 1.0;
    this.flameFlicker = 1.0;
    this.flameStretch = 1.0;
    this.extinguished = false;
    this.emberGlow = 0;

    // 5-Knoten-Wirbelsäule für echte S-Wellen-Bewegung der Flamme
    this.spineX = new Float32Array(SPINE_NODES);
    this.spineVel = new Float32Array(SPINE_NODES);
    this.sway = 0;
    this.tiltTarget = 0;

    // Herablaufende & erstarrte Wachsnasen
    this.drips = [];
    this._nextDripAtMs = 0;
    this._dripSeed = 4219;

    // Zusammenhängende Rauch-Filamente (3 verwirbelte Stränge nach dem Erlöschen + zarte Hitze-Fäden)
    this.smoke = [];
    this.smokeRibbons = [[], [], []];
    this._extinguishSmokeRemaining = 0;
    this._ribbonEmitAcc = 0;
    this._ambientSmokeAcc = 0;

    // Organisches Rand-Profil der Kerzen-Oberkante (vertieft sich mit progress)
    this.rimSeedPhase = 0.6;
  }

  setTiltGamma(gammaDeg) {
    if (!Number.isFinite(gammaDeg)) return;
    const clamped = Math.max(-45, Math.min(45, gammaDeg));
    this.tiltTarget = -clamped / 45;
  }

  /**
   * Gibt die organische Höhenmodulation des oberen Wachsrands für Winkel theta in [0..2π] zurück.
   * Positive Werte = höherer Rand, negative Werte = geschmolzene Überlauf-Kerbe.
   */
  getRimMod(theta) {
    const meltMaturity = Math.min(1, Math.pow(this.progress * 2.4, 0.72));
    const w1 = Math.sin(theta * 2 + this.rimSeedPhase) * 0.42;
    const w2 = Math.cos(theta * 3 - 0.9) * 0.34;
    const w3 = Math.sin(theta * 5 + 1.8) * 0.16;
    // Sanfte tiefere Kerbe leicht links/rechts vorne für realistischen Schmelzrand
    const breach1 = -Math.exp(-Math.pow(Math.sin((theta - 0.85) * 0.5), 2) * 18) * 0.65;
    const breach2 = -Math.exp(-Math.pow(Math.sin((theta - 2.35) * 0.5), 2) * 22) * 0.52;
    return (w1 + w2 + w3 + breach1 + breach2) * meltMaturity;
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

    const safeDur = Math.max(1000, durationMs);
    const progress = Math.max(0, Math.min(1, elapsedMs / safeDur));
    const remainingMs = Math.max(0, safeDur - elapsedMs);
    this.progress = progress;

    // 1. Exakte Kerzenhöhe synchron zu progress (1.0 -> MIN_HEIGHT_RATIO)
    this.heightRatio = 1 - progress * (1 - MIN_HEIGHT_RATIO);

    // 2. Organische Aushöhlung (Laternen-Krater) & wachsende Boden-Wachslache
    //    Baut sich in den ersten 18% rasch auf, bleibt tief & leuchtend, flacht am Stumpf leicht ab
    const buildUp = Math.min(1, progress / 0.16);
    const stubFlatten = progress > 0.86 ? 1 - ((progress - 0.86) / 0.14) * 0.35 : 1;
    this.craterDepth = 0.08 + 0.92 * Math.pow(buildUp, 0.78) * stubFlatten;
    this.basePuddle = smoothstep(0.06, 0.96, progress);

    // 3. Flammen-Zustand & finales Flackern/Erlöschen bei exakt 00:00
    const dyingWindowMs = Math.min(4800, Math.max(1600, safeDur * 0.14));

    if (progress >= 1.0) {
      if (!this.extinguished) {
        this.extinguished = true;
        this.emberGlow = 1.0;
        this._extinguishSmokeRemaining = 5.2;
      }
      this.flameIntensity = 0;
      this.emberGlow = Math.max(0, this.emberGlow - dt * 0.28);
    } else {
      this.extinguished = false;
      this.emberGlow = 0;
      this._extinguishSmokeRemaining = 0;

      if (isRunning && remainingMs <= dyingWindowMs) {
        const dyingP = 1 - remainingMs / dyingWindowMs;
        const shrink = Math.pow(Math.max(0, 1 - dyingP), 0.74);
        const lastFlare = Math.exp(-Math.pow((dyingP - 0.74) / 0.1, 2)) * 0.38;
        const sputter = 1 + smoothNoise(this.time * 18.0) * 0.28 * dyingP;
        this.flameIntensity = Math.max(0.05, Math.min(1.08, (shrink + lastFlare) * sputter));
      } else {
        this.flameIntensity = isRunning ? 1.0 : 0.93;
      }
    }

    // 4. 5-Knoten-Feder-Wirbelsäule für lebendige S-Kurven-Flamme
    const slowDraft = fbmNoise(this.time * 1.35) * 0.52;
    const fastGust = smoothNoise(this.time * 4.8) * 0.22;
    const flutter = smoothNoise(this.time * 11.2) * 0.08;

    this.spineX[0] = 0;
    for (let i = 1; i < SPINE_NODES; i++) {
      const hFrac = i / (SPINE_NODES - 1);
      // Aufsteigende Verzögerung erzeugt natürliche S-Wellen von unten nach oben!
      const wavePhase = this.time * 6.2 - i * 0.85;
      const ripple = Math.sin(wavePhase) * 0.16 * hFrac * (0.4 + Math.abs(slowDraft));
      const target =
        this.spineX[i - 1] * 0.88 +
        (slowDraft * 0.42 + fastGust * 0.35 + flutter + ripple + this.tiltTarget * 0.58) * hFrac;

      const k = 34 - i * 3.5;
      const damp = 6.2 - i * 0.45;
      this.spineVel[i] += ((target - this.spineX[i]) * k - this.spineVel[i] * damp) * dt;
      this.spineX[i] = Math.max(-1.45, Math.min(1.45, this.spineX[i] + this.spineVel[i] * dt));
    }
    this.sway = this.spineX[SPINE_NODES - 1];

    const flickerN = fbmNoise(this.time * 7.2) * 0.095 + smoothNoise(this.time * 15.4) * 0.04;
    this.flameFlicker = Math.max(0.76, Math.min(1.24, 1 + flickerN));
    this.flameStretch = Math.max(0.84, Math.min(1.22, 1 + smoothNoise(this.time * 5.6 + 4.2) * 0.12 - Math.abs(this.sway) * 0.08));

    // 5. Organische Wachstropfen & Silhouette-brechende Wachsnasen
    if (isRunning && !this.extinguished) {
      this._updateDripSpawning(elapsedMs, safeDur);
    }
    this._updateDrips(dt);

    // 6. Seidige Rauch-Filamente
    this._updateSmoke(dt, isRunning);
  }

  _updateDripSpawning(elapsedMs, durationMs) {
    const desiredCount = Math.min(17, Math.max(5, Math.round(4 + Math.log10(durationMs / 1000) * 4.5)));
    const avgInterval = (durationMs * 0.84) / desiredCount;

    if (this._nextDripAtMs === 0) {
      this._nextDripAtMs = Math.min(avgInterval * 0.32, 1500);
    }

    if (elapsedMs >= this._nextDripAtMs && elapsedMs < durationMs * 0.91) {
      const burnRatePerSec = (1 - MIN_HEIGHT_RATIO) / Math.max(1, durationMs / 1000);
      this._spawnDrip(burnRatePerSec);
      const jitter = 0.62 + this._pseudoRand() * 0.72;
      this._nextDripAtMs = elapsedMs + avgInterval * jitter;
    }
  }

  _spawnDrip(burnRatePerSec = 0) {
    // Schlieren über die gesamte runde Vorderseite & geschwungene Flanken (±0.90),
    // sodass jede Schliere sauber auf dem gekrümmten Kerzenkörper anliegt.
    let xNorm;
    const edgeRoll = this._pseudoRand();
    if (edgeRoll < 0.34) {
      xNorm = (this._pseudoRand() < 0.5 ? -1 : 1) * (0.72 + this._pseudoRand() * 0.18);
    } else {
      xNorm = (this._pseudoRand() * 2 - 1) * 0.72;
    }

    if (this.drips.length > 0) {
      const last = this.drips[this.drips.length - 1];
      if (Math.abs(xNorm - last.xNorm) < 0.14) {
        xNorm = Math.max(-0.9, Math.min(0.9, -xNorm * 0.88));
      }
    }

    const velBoost = burnRatePerSec * 2.55;

    const drip = {
      xNorm,
      originHeightRatio: this.heightRatio,
      lengthNorm: 0.014,
      maxLengthNorm: 0.15 + this._pseudoRand() * 0.34,
      velocity: 0.068 + this._pseudoRand() * 0.048 + velBoost,
      coolRate: 0.52 + this._pseudoRand() * 0.48,
      widthNorm: 0.052 + this._pseudoRand() * 0.048,
      heat: 1.0,
      solidified: false,
      meander: (this._pseudoRand() - 0.5) * 0.04,
      wobblePhase: this._pseudoRand() * Math.PI * 2,
      bulges: 1 + Math.floor(this._pseudoRand() * 2),
      age: 0,
    };

    this.drips.push(drip);
    if (this.drips.length > MAX_DRIPS) {
      this.drips.shift();
    }
  }

  _updateDrips(dt) {
    for (let i = this.drips.length - 1; i >= 0; i--) {
      const d = this.drips[i];
      d.age = (d.age || 0) + dt;
      if (!d.solidified) {
        d.lengthNorm += d.velocity * dt;
        d.velocity *= Math.exp(-d.coolRate * dt);
        d.heat = Math.max(0, d.heat - dt * d.coolRate * 0.52);
        if (d.velocity < 0.0028 || d.lengthNorm >= d.maxLengthNorm) {
          d.velocity = 0;
          d.solidified = true;
        }
      } else if (d.heat > 0) {
        d.heat = Math.max(0, d.heat - dt * 0.55);
      }

      const tipHeightRatio = d.originHeightRatio - d.lengthNorm;
      // Erst entfernen, wenn die Tropfenspitze vollständig über den aktuellen Wachsrand weggeschmolzen ist
      // (im Renderer ist meltOut dann bereits exakt 0.000 — kein plötzliches Wegploppen!)
      if (tipHeightRatio >= this.heightRatio + 0.008) {
        this.drips.splice(i, 1);
      }
    }
  }

  _updateSmoke(dt, isRunning) {
    // 1. Seidige, zusammenhängende Rauch-Filamente nach dem Erlöschen bei 00:00
    if (this.extinguished && this._extinguishSmokeRemaining > 0) {
      this._extinguishSmokeRemaining = Math.max(0, this._extinguishSmokeRemaining - dt);
      const strength = Math.min(1, this._extinguishSmokeRemaining / 2.8);
      this._ribbonEmitAcc += dt * 32;

      while (this._ribbonEmitAcc >= 1) {
        this._ribbonEmitAcc -= 1;
        for (let r = 0; r < this.smokeRibbons.length; r++) {
          this.smokeRibbons[r].push({
            x: (r - 1) * 1.1,
            y: 0,
            age: 0,
            maxAge: 2.8 + r * 0.45,
            phase: r * 2.1 + this.time * 0.6,
            strength,
          });
        }
        // Für Kompatibilität & sanfte Nebel-Aura entlang des Rauchfadens
        this.smoke.push({
          x: (this._pseudoRand() - 0.5) * 2.2,
          y: 0,
          vx: (this._pseudoRand() - 0.5) * 5,
          vy: -42 - this._pseudoRand() * 18,
          radius: 2.0 + this._pseudoRand() * 2.4,
          age: 0,
          maxAge: 2.5 + this._pseudoRand() * 1.2,
          opacity: (0.14 + this._pseudoRand() * 0.09) * strength,
          phase: this._pseudoRand() * Math.PI * 2,
          isExtinguish: true,
        });
      }
    } else if (!this.extinguished && isRunning) {
      // Hauchzarte, kaum merkliche Hitze-/Rauchfäden beim Brennen
      this._ambientSmokeAcc += dt * 2.6;
      while (this._ambientSmokeAcc >= 1) {
        this._ambientSmokeAcc -= 1;
        this.smoke.push({
          x: this.sway * 14 + (this._pseudoRand() - 0.5) * 3,
          y: -58 * this.flameIntensity,
          vx: this.sway * 8,
          vy: -32 - this._pseudoRand() * 12,
          radius: 1.6 + this._pseudoRand() * 1.6,
          age: 0,
          maxAge: 1.3 + this._pseudoRand() * 0.7,
          opacity: 0.042 + this._pseudoRand() * 0.028,
          phase: this._pseudoRand() * Math.PI * 2,
          isExtinguish: false,
        });
      }
    }

    // Rauch-Ribbon-Knoten mit weicher Wirbel-Strömung (Curl-Turbulenz) nach oben bewegen
    for (let r = 0; r < this.smokeRibbons.length; r++) {
      const strand = this.smokeRibbons[r];
      for (let i = strand.length - 1; i >= 0; i--) {
        const pt = strand[i];
        pt.age += dt;
        if (pt.age >= pt.maxAge) {
          strand.splice(i, 1);
          continue;
        }
        const p = pt.age / pt.maxAge;
        const speedY = -(48 + r * 6) * (1 - p * 0.42);
        const eddy1 = Math.sin(pt.age * 3.1 + pt.phase + pt.y * 0.025) * (10 + p * 34);
        const eddy2 = Math.cos(pt.age * 1.7 - pt.phase * 0.7 + pt.y * 0.014) * (6 + p * 18);
        pt.x += (eddy1 + eddy2 + this.tiltTarget * 16) * dt;
        pt.y += speedY * dt;
      }
    }

    for (let i = this.smoke.length - 1; i >= 0; i--) {
      const s = this.smoke[i];
      s.age += dt;
      if (s.age >= s.maxAge) {
        this.smoke.splice(i, 1);
        continue;
      }
      const p = s.age / s.maxAge;
      const curl = Math.sin(s.age * 3.1 + s.phase + s.y * 0.024) * (12 + p * 26);
      s.x += (s.vx + curl + this.tiltTarget * 14) * dt;
      s.y += s.vy * (1 - p * 0.35) * dt;
      s.radius += dt * (s.isExtinguish ? 7.2 : 3.8);
    }
  }

  _pseudoRand() {
    this._dripSeed = (this._dripSeed * 1664525 + 1013904223) >>> 0;
    return this._dripSeed / 4294967296;
  }
}

/**
 * Fotorealistischer Canvas-Renderer (v2) für die abbrennende Stumpenkerze.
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

    const safeBottom = Math.max(128, height * 0.17);
    const safeTop = Math.max(134, height * 0.185);
    const availH = Math.max(220, height - safeTop - safeBottom);

    const maxCandleH = Math.min(availH * 0.69, 365);
    const candleW = Math.min(width * 0.36, maxCandleH * 0.43, 154);

    this.layout = {
      cx: width * 0.5,
      baseY: height - safeBottom - 18,
      candleW,
      maxCandleH,
      rimRy: candleW * 0.15,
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
    const { cx, baseY, candleW, maxCandleH, rimRy } = this.layout;
    const p = this.physics;

    const currentH = Math.max(28, maxCandleH * p.heightRatio);
    const topY = baseY - currentH;
    const halfW = candleW * 0.5;
    const craterDrop = Math.min(currentH * 0.32, 13 * p.craterDepth);
    const poolCenterY = topY + craterDrop;
    const lightPower = p.extinguished ? 0 : p.flameIntensity * p.flameFlicker;

    // 1. Lebendiger warmer OLED-Umgebungslichtschein
    if (lightPower > 0.01) {
      const flameCenterY = poolCenterY - 32 * Math.max(0.35, p.flameIntensity);
      const glowRadius = Math.max(this.width * 0.96, 360) * (0.84 + lightPower * 0.2);
      const swayX = cx + p.sway * 12;

      const bgGlow = ctx.createRadialGradient(swayX, flameCenterY, 6, swayX, flameCenterY, glowRadius);
      bgGlow.addColorStop(0, `rgba(255, 198, 104, ${(0.31 * lightPower).toFixed(3)})`);
      bgGlow.addColorStop(0.2, `rgba(235, 130, 42, ${(0.155 * lightPower).toFixed(3)})`);
      bgGlow.addColorStop(0.52, `rgba(145, 58, 16, ${(0.052 * lightPower).toFixed(3)})`);
      bgGlow.addColorStop(1, 'rgba(5, 5, 7, 0)');
      ctx.fillStyle = bgGlow;
      ctx.fillRect(0, 0, this.width, this.height);
    }

    // 2. Edler Messing-/Schiefer-Kerzenteller + langsam wachsende Boden-Wachslache
    this._renderHolderPlate(ctx, cx, baseY, candleW, rimRy, lightPower, p.basePuddle);

    // 3. Hintere innere Wachsrand-Wand (glüht warm von innen durch die Flamme!)
    this._renderBackCraterRim(ctx, cx, topY, poolCenterY, halfW, rimRy, lightPower);

    // 4. Flüssige Wachsmulde tief im ausgehöhlten Krater
    this._renderMoltenPool(ctx, cx, poolCenterY, halfW * 0.82, rimRy * 0.78, lightPower);

    // 5. Haupt-Wachskörper (mit welliger Oberkante, Textur & intensivem Laternen-SSS)
    this._renderCandleBody(ctx, cx, topY, poolCenterY, baseY, candleW, currentH, rimRy, lightPower);

    // 6. Silhouette-brechende, organische Wachsnasen an der Kerzenwand
    this._renderWaxDrips(ctx, cx, topY, baseY, candleW, maxCandleH, rimRy, lightPower);

    // 7. Geschwungener verkohlter Docht + glühendes Kohlen-Köpfchen
    const wickTip = this._renderWick(ctx, cx, poolCenterY, lightPower, p.emberGlow);

    // 8. Seidige Rauch-Filamente (beim Brennen & nach Erlöschen bei 00:00)
    this._renderSmoke(ctx, wickTip.x, wickTip.y);

    // 9. Fotorealistische 5-Knoten-Flamme (dunkle Innenzone, blauer Saum, weiß-goldene Spitze)
    if (!p.extinguished && p.flameIntensity > 0.01) {
      this._renderArticulatedFlame(ctx, wickTip.x, wickTip.y, p.flameIntensity, p.flameFlicker, p.flameStretch, p.spineX);
    }

    // 10. Hauchzartes Vorderkanten-Durchleuchten, wenn die Flamme tief im Krater sitzt
    if (lightPower > 0.05) {
      this._renderFrontLipTranslucentGlow(ctx, cx, topY, halfW, rimRy, lightPower);
    }
  }

  _renderHolderPlate(ctx, cx, baseY, candleW, rimRy, lightPower, basePuddle) {
    const plateRx = candleW * 0.88;
    const plateRy = rimRy * 1.54;
    const plateY = baseY + rimRy * 0.36;

    // Bodenschatten
    const shadow = ctx.createRadialGradient(cx, plateY + 12, plateRx * 0.2, cx, plateY + 12, plateRx * 1.38);
    shadow.addColorStop(0, 'rgba(0, 0, 0, 0.88)');
    shadow.addColorStop(0.65, 'rgba(0, 0, 0, 0.38)');
    shadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = shadow;
    ctx.beginPath();
    ctx.ellipse(cx, plateY + 10, plateRx * 1.35, plateRy * 1.3, 0, 0, Math.PI * 2);
    ctx.fill();

    // Teller-Randstärke
    const rimGrad = ctx.createLinearGradient(cx - plateRx, 0, cx + plateRx, 0);
    rimGrad.addColorStop(0, '#120f13');
    rimGrad.addColorStop(0.28, '#402f1e');
    rimGrad.addColorStop(0.5, '#725534');
    rimGrad.addColorStop(0.76, '#2b2015');
    rimGrad.addColorStop(1, '#0d0b0e');
    ctx.fillStyle = rimGrad;
    ctx.beginPath();
    ctx.ellipse(cx, plateY + 5, plateRx, plateRy, 0, 0, Math.PI * 2);
    ctx.fill();

    // Teller-Oberfläche mit warmem Flacker-Reflex
    const topGrad = ctx.createRadialGradient(cx, plateY - plateRy * 0.2, candleW * 0.16, cx, plateY, plateRx);
    const warm = 0.08 + lightPower * 0.16;
    topGrad.addColorStop(0, `rgb(${Math.round(98 + 100 * warm)}, ${Math.round(72 + 56 * warm)}, ${Math.round(44 + 20 * warm)})`);
    topGrad.addColorStop(0.62, '#211a16');
    topGrad.addColorStop(1, '#100d11');
    ctx.fillStyle = topGrad;
    ctx.beginPath();
    ctx.ellipse(cx, plateY, plateRx, plateRy, 0, 0, Math.PI * 2);
    ctx.fill();

    // Messing-Lippe
    ctx.strokeStyle = `rgba(248, 210, 146, ${(0.2 + lightPower * 0.24).toFixed(3)})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.ellipse(cx, plateY, plateRx * 0.99, plateRy * 0.98, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Organische, nahtlos unter dem Kerzenfuß (ab exakt 0 px Überstand) herauskriechende Wachslache
    if (basePuddle > 0.001) {
      const { rx: pRx, ry: pRy, lobeAmp, alpha } = computeBasePuddleMetrics(basePuddle, candleW, rimRy);
      const dim = 0.44 + lightPower * 0.56;

      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      const segs = 36;
      for (let i = 0; i <= segs; i++) {
        const a = (i / segs) * Math.PI * 2;
        const lobe = 1 + (Math.sin(a * 3 + 0.7) * 0.085 + Math.cos(a * 5 - 1.2) * 0.055) * lobeAmp;
        const px = cx + Math.cos(a) * pRx * lobe;
        const py = baseY + 2 + Math.sin(a) * pRy * lobe;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();

      const innerR = Math.min(candleW * 0.3, pRx * 0.6);
      const puddleGrad = ctx.createRadialGradient(cx, baseY + 2, innerR, cx, baseY + 2, pRx * 1.12);
      puddleGrad.addColorStop(0, this._scaleWarmRgb(226, 206, 172, dim));
      puddleGrad.addColorStop(0.72, this._scaleWarmRgb(192, 168, 134, dim));
      puddleGrad.addColorStop(1, this._scaleWarmRgb(126, 104, 78, dim));
      ctx.fillStyle = puddleGrad;
      ctx.fill();

      ctx.strokeStyle = `rgba(255, 240, 212, ${(0.18 * dim * lobeAmp).toFixed(3)})`;
      ctx.lineWidth = 0.9;
      ctx.stroke();
      ctx.restore();
    }

    // Kontaktschatten direkt am Fuß der Kerze
    ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
    ctx.beginPath();
    ctx.ellipse(cx, baseY + 2, candleW * 0.52, rimRy * 0.88, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  /** Zeichnet den hinteren, von der Flamme warm angeleuchteten Bogen der ausgehöhlten Wachswand. */
  _renderBackCraterRim(ctx, cx, topY, poolCenterY, halfW, rimRy, lightPower) {
    const segs = 32;
    const modAmp = rimRy * 0.52;

    ctx.save();
    ctx.beginPath();
    // Hintere Oberkante (theta von π bis 2π -> von links nach rechts hinten herum)
    for (let i = 0; i <= segs; i++) {
      const theta = Math.PI + (Math.PI * i) / segs;
      const x = cx + Math.cos(theta) * halfW;
      const y = topY + Math.sin(theta) * rimRy - this.physics.getRimMod(theta) * modAmp;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.lineTo(cx + halfW, poolCenterY + rimRy);
    ctx.lineTo(cx - halfW, poolCenterY + rimRy);
    ctx.closePath();

    // Innenwand glüht stark bernsteinfarben durch die Nähe zur Flamme!
    const innerGrad = ctx.createRadialGradient(
      cx + this.physics.sway * 5,
      poolCenterY - 4,
      halfW * 0.1,
      cx,
      topY,
      halfW * 1.15
    );
    if (lightPower > 0.02) {
      innerGrad.addColorStop(0, `rgba(255, 212, 122, ${(0.95 * lightPower).toFixed(3)})`);
      innerGrad.addColorStop(0.5, `rgba(244, 152, 58, ${(0.88 * lightPower).toFixed(3)})`);
      innerGrad.addColorStop(1, `rgba(176, 108, 52, ${(0.78 * lightPower + 0.18).toFixed(3)})`);
    } else {
      innerGrad.addColorStop(0, '#5a4c3e');
      innerGrad.addColorStop(1, '#3d3228');
    }
    ctx.fillStyle = innerGrad;
    ctx.fill();
    ctx.restore();
  }

  /** Zeichnet die flüssige Wachsmulde tief im ausgehöhlten Krater. */
  _renderMoltenPool(ctx, cx, poolY, poolRx, poolRy, lightPower) {
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(cx, poolY, poolRx, poolRy, 0, 0, Math.PI * 2);

    const poolGrad = ctx.createRadialGradient(
      cx + this.physics.sway * 3,
      poolY,
      2,
      cx,
      poolY,
      poolRx
    );
    if (lightPower > 0.02) {
      poolGrad.addColorStop(0, `rgba(255, 224, 134, ${(0.95 * lightPower).toFixed(3)})`);
      poolGrad.addColorStop(0.45, `rgba(235, 152, 54, ${(0.82 * lightPower).toFixed(3)})`);
      poolGrad.addColorStop(0.82, `rgba(148, 82, 30, ${(0.68 * lightPower).toFixed(3)})`);
      poolGrad.addColorStop(1, 'rgba(92, 52, 22, 0.5)');
    } else {
      poolGrad.addColorStop(0, '#4f4338');
      poolGrad.addColorStop(1, '#332a22');
    }
    ctx.fillStyle = poolGrad;
    ctx.fill();

    // Spiegelnder Flüssigwachs-Glanzbogen
    if (lightPower > 0.05) {
      ctx.strokeStyle = `rgba(255, 245, 212, ${(0.46 * lightPower).toFixed(3)})`;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.ellipse(cx, poolY + 0.5, poolRx * 0.84, poolRy * 0.78, 0, Math.PI * 0.08, Math.PI * 0.92);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** Exakte 3D-Randhöhe der vorderen Kerzen-Oberkante an Position x. */
  _getFrontRimY(x, cx, topY, halfW, rimRy) {
    const xn = Math.max(-1, Math.min(1, (x - cx) / Math.max(1e-4, halfW)));
    const theta = Math.acos(xn); // 0..π (Vorderseite)
    const modAmp = rimRy * 0.52;
    return topY + Math.sin(theta) * rimRy - this.physics.getRimMod(theta) * modAmp;
  }

  /** Gemeinsamer Pfad des Kerzenkörpers (für Körper-Füllung & Schlagschatten-Clipping). */
  _traceCandleBodyOutline(ctx, cx, topY, baseY, candleW, rimRy) {
    const halfW = candleW * 0.5;
    const x0 = cx - halfW;
    const segs = 36;
    const modAmp = rimRy * 0.52;

    ctx.beginPath();
    // Vordere organische Wachs-Lippe (theta von 0 bis π -> von rechts nach links vorne herum)
    for (let i = 0; i <= segs; i++) {
      const theta = (Math.PI * i) / segs;
      const x = cx + Math.cos(theta) * halfW;
      const y = topY + Math.sin(theta) * rimRy - this.physics.getRimMod(theta) * modAmp;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.lineTo(x0, baseY);
    ctx.ellipse(cx, baseY, halfW, rimRy * 0.85, 0, Math.PI, 0, true);
    ctx.closePath();
  }

  /** Zeichnet den Wachskörper mit organisch welliger Vorderlippe & starkem Subsurface-Scattering. */
  _renderCandleBody(ctx, cx, topY, poolCenterY, baseY, candleW, currentH, rimRy, lightPower) {
    const halfW = candleW * 0.5;
    const x0 = cx - halfW;
    const segs = 36;
    const modAmp = rimRy * 0.52;

    ctx.save();
    this._traceCandleBodyOutline(ctx, cx, topY, baseY, candleW, rimRy);
    ctx.clip();

    // 1. Zylindrischer Bienenwachs-/Elfenbein-Grundkörper
    const ambientDim = 0.36 + lightPower * 0.64;
    const bodyGrad = ctx.createLinearGradient(x0, 0, x0 + candleW, 0);
    bodyGrad.addColorStop(0, this._scaleWarmRgb(68, 54, 40, ambientDim));
    bodyGrad.addColorStop(0.16, this._scaleWarmRgb(186, 160, 126, ambientDim));
    bodyGrad.addColorStop(0.4, this._scaleWarmRgb(242, 224, 192, ambientDim));
    bodyGrad.addColorStop(0.68, this._scaleWarmRgb(208, 182, 146, ambientDim));
    bodyGrad.addColorStop(0.88, this._scaleWarmRgb(120, 96, 70, ambientDim));
    bodyGrad.addColorStop(1, this._scaleWarmRgb(54, 42, 31, ambientDim));
    ctx.fillStyle = bodyGrad;
    ctx.fillRect(x0 - 2, topY - rimRy * 2, candleW + 4, currentH + rimRy * 4);

    // 2. Prozedurale Wachs-Textur (Gießringe & kristalline Körnung)
    if (this._waxTextureCanvas) {
      ctx.globalAlpha = 0.28;
      ctx.drawImage(this._waxTextureCanvas, x0, baseY - this.layout.maxCandleH, candleW, this.layout.maxCandleH + rimRy);
      ctx.globalAlpha = 1;
    }

    // 3. Realistischer Lichtabfall nach unten (oben lichtdurchflutet, unten dunkel)
    const vShade = ctx.createLinearGradient(0, topY, 0, baseY + rimRy);
    vShade.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vShade.addColorStop(0.42, 'rgba(20, 11, 6, 0.22)');
    vShade.addColorStop(1, 'rgba(7, 4, 3, 0.68)');
    ctx.fillStyle = vShade;
    ctx.fillRect(x0 - 2, topY - rimRy * 2, candleW + 4, currentH + rimRy * 4);

    // 4. Intensives, mehrstufiges Subsurface-Scattering („Laternen-Effekt“):
    //    Der dünne ausgehöhlte Wachsrand oben glüht feurig-warm orange-golden von innen!
    if (lightPower > 0.01) {
      const sssDepth = Math.min(currentH * 0.96, candleW * 1.38);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';

      // Tiefer Bernsteinglow im oberen Wachsdrittel
      const sssDeep = ctx.createRadialGradient(
        cx + this.physics.sway * 5,
        poolCenterY + 6,
        candleW * 0.05,
        cx,
        topY + sssDepth * 0.34,
        sssDepth
      );
      sssDeep.addColorStop(0, `rgba(255, 206, 98, ${(0.88 * lightPower).toFixed(3)})`);
      sssDeep.addColorStop(0.24, `rgba(255, 142, 38, ${(0.64 * lightPower).toFixed(3)})`);
      sssDeep.addColorStop(0.55, `rgba(222, 78, 16, ${(0.28 * lightPower).toFixed(3)})`);
      sssDeep.addColorStop(1, 'rgba(110, 26, 4, 0)');
      ctx.fillStyle = sssDeep;
      ctx.fillRect(x0 - 2, topY - rimRy * 2, candleW + 4, sssDepth + rimRy * 3);

      // Heller durchscheinender „Laternen-Rand“ direkt an der geschmolzenen Oberkante
      const lanternBand = ctx.createLinearGradient(0, topY - rimRy, 0, topY + Math.min(currentH * 0.55, 58));
      lanternBand.addColorStop(0, `rgba(255, 232, 154, ${(0.62 * lightPower).toFixed(3)})`);
      lanternBand.addColorStop(0.38, `rgba(255, 158, 48, ${(0.34 * lightPower).toFixed(3)})`);
      lanternBand.addColorStop(1, 'rgba(255, 110, 20, 0)');
      ctx.fillStyle = lanternBand;
      ctx.fillRect(x0 - 2, topY - rimRy * 1.5, candleW + 4, Math.min(currentH * 0.55, 58) + rimRy * 1.5);

      ctx.restore();
    }

    ctx.restore();

    // 5. Zarte durchscheinende Oberkanten-Lippe vorne (plastische Wachsdicke)
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i <= segs; i++) {
      const theta = (Math.PI * i) / segs;
      const x = cx + Math.cos(theta) * halfW;
      const y = topY + Math.sin(theta) * rimRy - this.physics.getRimMod(theta) * modAmp;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = lightPower > 0.05
      ? `rgba(255, 224, 158, ${(0.52 * lightPower).toFixed(3)})`
      : 'rgba(165, 146, 122, 0.35)';
    ctx.lineWidth = 2.1;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();
  }

  /**
   * Rendert perspektivisch an den runden Kerzenrand angepasste Wachsschlieren,
   * die weich über den Rand quellen und beim Abbrennen ohne Aufploppen wegschmelzen.
   */
  _renderWaxDrips(ctx, cx, topY, baseY, candleW, maxCandleH, rimRy, lightPower) {
    const halfW = candleW * 0.5;
    const drips = this.physics.drips;
    if (drips.length === 0) return;

    for (let i = 0; i < drips.length; i++) {
      const d = drips[i];
      const clampedXNorm = Math.max(-0.9, Math.min(0.9, d.xNorm));
      const theta = Math.acos(clampedXNorm); // 0..π (Vorderseite)
      const sinTheta = Math.sin(theta);
      const dx = cx + clampedXNorm * halfW;

      const rimAtCenter = this._getFrontRimY(dx, cx, topY, halfW, rimRy);
      const ellipseDrop = rimAtCenter - topY;

      const originY = baseY - d.originHeightRatio * maxCandleH + ellipseDrop;
      const startY = Math.max(rimAtCenter, originY);
      const rawTipY = originY + d.lengthNorm * maxCandleH;
      const fullTipY = Math.min(baseY + rimRy * 0.32, rawTipY);
      const remPx = fullTipY - startY;
      if (remPx <= 0.4) continue;

      const emerge = smoothstep(0, 0.34, d.age ?? 1);
      // Perspektivische Zylinder-Verkürzung an den runden Flanken
      const cylForeshorten = 0.42 + 0.58 * sinTheta;
      const baseW = candleW * d.widthNorm * cylForeshorten;
      const meltOut = computeDripMeltFactor(remPx, baseW);
      if (emerge <= 0.01 || meltOut <= 0.01) continue;

      const tipY = startY + remPx * emerge;
      const span = tipY - startY;
      if (span < 0.8) continue;

      const sizeScale = (0.35 + 0.65 * emerge) * (0.28 + 0.72 * meltOut);
      const w = baseW * sizeScale;
      // Tropfenkopf schrumpft sauber mit der verbleibenden Restlänge — nie ein plötzlich stehenbleibender Knubbel!
      const headR = Math.min(w * 0.64, Math.max(0.45, span * 0.44));
      const meanderPx = d.meander * candleW * emerge * sinTheta;

      // Linke & rechte Ansatzpunkte liegen strikt auf der gekrümmten 3D-Oberkante der Kerze
      const topHalfW = w * 0.62;
      const leftX = Math.max(cx - halfW + 0.4, dx - topHalfW);
      const rightX = Math.min(cx + halfW - 0.4, dx + topHalfW);
      const rimAtLeft = this._getFrontRimY(leftX, cx, topY, halfW, rimRy);
      const rimAtRight = this._getFrontRimY(rightX, cx, topY, halfW, rimRy);
      const leftStartY = Math.min(tipY - 0.25, startY + (rimAtLeft - rimAtCenter));
      const rightStartY = Math.min(tipY - 0.25, startY + (rimAtRight - rimAtCenter));

      const rawTipX = dx + meanderPx * 0.6;
      const tipX = Math.max(cx - halfW + headR * 0.45, Math.min(cx + halfW - headR * 0.45, rawTipX));

      const sideLight = 0.48 + (1 - Math.abs(clampedXNorm + 0.14)) * 0.52;
      const ambient = 0.38 + lightPower * 0.62;
      const lit = sideLight * ambient;
      const sssProximity = Math.max(0, 1 - (startY - topY) / (candleW * 0.95)) * lightPower;
      const visAlpha = emerge * Math.min(1, meltOut * 1.85);

      ctx.save();
      ctx.globalAlpha = visAlpha;

      // 1. Weicher plastischer Schatten — strikt auf den Kerzenkörper geclippt (nie im Leeren!)
      ctx.save();
      this._traceCandleBodyOutline(ctx, cx, topY, baseY, candleW, rimRy);
      ctx.clip();
      const shadowShiftX = clampedXNorm >= 0 ? -1.1 : 1.3;
      ctx.fillStyle = 'rgba(20, 9, 3, 0.36)';
      this._traceOrganicDripPath(
        ctx,
        leftX + shadowShiftX,
        leftStartY + 1.2,
        dx + shadowShiftX,
        startY + 1.4,
        rightX + shadowShiftX,
        rightStartY + 1.2,
        tipX + shadowShiftX,
        tipY + 2.0,
        w * 1.05,
        headR * 1.05,
        meanderPx
      );
      ctx.fill();
      ctx.restore();

      // 2. Wachskörper der Schliere (warm bernsteinig oben/flüssig, cremig-elfenbein unten/erstarrt)
      const warmth = Math.min(1, d.heat * 0.85 + sssProximity * 0.55);
      const r = Math.min(255, Math.round((236 + warmth * 19) * lit));
      const g = Math.min(255, Math.round((216 - warmth * 26) * lit));
      const b = Math.min(255, Math.round((180 - warmth * 78) * lit));

      const gradTopY = Math.min(leftStartY, startY, rightStartY);
      const dripGrad = ctx.createLinearGradient(leftX, gradTopY, rightX, tipY);
      dripGrad.addColorStop(0, `rgba(${Math.min(255, r + 20)}, ${Math.min(255, g + 14)}, ${Math.min(255, b + 8)}, 0.92)`);
      dripGrad.addColorStop(0.62, `rgba(${r}, ${g}, ${b}, 0.97)`);
      dripGrad.addColorStop(1, `rgba(${Math.max(36, r - 38)}, ${Math.max(26, g - 38)}, ${Math.max(18, b - 34)}, 0.99)`);

      this._traceOrganicDripPath(
        ctx,
        leftX,
        leftStartY,
        dx,
        startY,
        rightX,
        rightStartY,
        tipX,
        tipY,
        w,
        headR,
        meanderPx
      );
      ctx.fillStyle = dripGrad;
      ctx.fill();

      // 3. Scharfer feuchter Glanzpunkt am runden Tropfen-Kopf (skaliert weich mit meltOut)
      if (headR > 1.1) {
        ctx.fillStyle = `rgba(255, 248, 228, ${((0.28 + d.heat * 0.36) * (0.45 + lightPower * 0.55) * meltOut).toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(tipX - headR * 0.24, tipY - headR * 0.52, headR * 0.26, headR * 0.42, -0.22, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }
  }

  _traceOrganicDripPath(ctx, leftX, leftStartY, centerX, startY, rightX, rightStartY, tipX, tipY, width, headR, meanderPx) {
    const neckW = Math.min(width * 0.38, Math.max(0.4, (rightX - leftX) * 0.44));
    const headCenterY = Math.max(startY + headR * 0.15, tipY - headR * 0.72);
    const leftMidY = leftStartY + (headCenterY - leftStartY) * 0.55;
    const rightMidY = rightStartY + (headCenterY - rightStartY) * 0.55;

    ctx.beginPath();
    ctx.moveTo(leftX, leftStartY);
    ctx.bezierCurveTo(
      leftX + (tipX - leftX) * 0.22,
      leftStartY + (leftMidY - leftStartY) * 0.6,
      tipX - neckW + meanderPx * 0.25,
      leftMidY,
      tipX - headR,
      headCenterY
    );
    ctx.arc(tipX, headCenterY, headR, Math.PI * 0.96, Math.PI * 0.04, true);
    ctx.bezierCurveTo(
      tipX + neckW + meanderPx * 0.25,
      rightMidY,
      rightX + (tipX - rightX) * 0.22,
      rightStartY + (rightMidY - rightStartY) * 0.6,
      rightX,
      rightStartY
    );
    // Oberer Abschluss folgt exakt der gekrümmten runden Kerzenkante!
    ctx.quadraticCurveTo(centerX, startY, leftX, leftStartY);
    ctx.closePath();
  }

  /** Zeichnet den gebogenen verkohlten Baumwolldocht mit glühender Kohlenspitze. */
  _renderWick(ctx, cx, poolY, lightPower, emberGlow) {
    const baseX = cx;
    const baseY = poolY + 1.5;
    const tipX = cx + 2.8;
    const tipY = poolY - 13.5;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineWidth = 2.5;
    const wickGrad = ctx.createLinearGradient(baseX, baseY, tipX, tipY);
    wickGrad.addColorStop(0, '#5a422b');
    wickGrad.addColorStop(0.5, '#1d1612');
    wickGrad.addColorStop(1, lightPower > 0.05 || emberGlow > 0.05 ? '#ff7c24' : '#181412');
    ctx.strokeStyle = wickGrad;
    ctx.beginPath();
    ctx.moveTo(baseX, baseY);
    ctx.quadraticCurveTo(cx - 0.8, poolY - 7, tipX, tipY);
    ctx.stroke();

    // Kleines glühendes Kohlen-Köpfchen an der gebogenen Dochtspitze
    const glow = Math.max(lightPower * 0.9, emberGlow);
    if (glow > 0.03) {
      const ember = ctx.createRadialGradient(tipX, tipY, 0.4, tipX, tipY, 5.2);
      ember.addColorStop(0, `rgba(255, 236, 174, ${glow.toFixed(3)})`);
      ember.addColorStop(0.38, `rgba(255, 86, 18, ${(glow * 0.92).toFixed(3)})`);
      ember.addColorStop(1, 'rgba(255, 36, 0, 0)');
      ctx.fillStyle = ember;
      ctx.beginPath();
      ctx.arc(tipX, tipY, 5.2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
    return { x: tipX, y: tipY };
  }

  /**
   * Fotorealistische 5-Knoten-Flamme mit:
   * - S-Wellen-Wirbelsäule
   * - Saphirblauem Basis-Saum
   * - Charakteristischer dunkler Sauerstoff-Innenzone direkt über dem Docht
   * - Weißglühendem Kern & gold-oranger Spitze
   */
  _renderArticulatedFlame(ctx, wx, wy, intensity, flicker, stretch, spineX) {
    const scale = Math.max(0.2, intensity);
    const flameH = (60 + (flicker - 1) * 16) * stretch * scale;
    const maxHalfW = (14.2 - (stretch - 1) * 2.5) * Math.pow(scale, 0.86);

    // 5 Stützpunkte entlang der beweglichen Wirbelsäule in lokalen Koordinaten
    const pts = [];
    for (let i = 0; i < SPINE_NODES; i++) {
      const t = i / (SPINE_NODES - 1);
      pts.push({
        x: spineX[i] * (16 * scale),
        y: 3 - t * flameH,
      });
    }
    const midPt = pts[2];
    const tipPt = pts[SPINE_NODES - 1];

    ctx.save();
    ctx.translate(wx, wy + 2);

    // 1. Weiche additive Licht-Korona
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const corona = ctx.createRadialGradient(midPt.x, midPt.y, maxHalfW * 0.2, midPt.x, midPt.y, flameH * 1.55);
    corona.addColorStop(0, `rgba(255, 194, 84, ${(0.36 * scale * flicker).toFixed(3)})`);
    corona.addColorStop(0.36, `rgba(255, 114, 24, ${(0.15 * scale).toFixed(3)})`);
    corona.addColorStop(1, 'rgba(255, 60, 0, 0)');
    ctx.fillStyle = corona;
    ctx.beginPath();
    ctx.arc(midPt.x, midPt.y, flameH * 1.55, 0, Math.PI * 2);
    ctx.fill();

    // 2. Äußere gold-orange Flammenschicht (entlang der 5-Knoten-S-Kurve!)
    const outerGrad = ctx.createLinearGradient(0, 4, tipPt.x, tipPt.y);
    outerGrad.addColorStop(0, 'rgba(255, 118, 22, 0.42)');
    outerGrad.addColorStop(0.25, 'rgba(255, 168, 42, 0.92)');
    outerGrad.addColorStop(0.68, 'rgba(255, 206, 78, 0.88)');
    outerGrad.addColorStop(0.92, 'rgba(255, 128, 24, 0.45)');
    outerGrad.addColorStop(1, 'rgba(255, 80, 10, 0.04)');
    this._traceSpineFlame(ctx, pts, maxHalfW * 1.12);
    ctx.fillStyle = outerGrad;
    ctx.fill();

    // 3. Leuchtend gelb-weißer innerer Flammenkörper
    const innerPts = pts.map((pt, idx) => ({
      x: pt.x * 0.84,
      y: 2 + (pt.y - 2) * (0.78 + idx * 0.015),
    }));
    const midGrad = ctx.createLinearGradient(0, 0, innerPts[4].x, innerPts[4].y);
    midGrad.addColorStop(0, 'rgba(255, 232, 152, 0.72)');
    midGrad.addColorStop(0.45, 'rgba(255, 252, 224, 0.96)');
    midGrad.addColorStop(0.85, 'rgba(255, 226, 122, 0.6)');
    midGrad.addColorStop(1, 'rgba(255, 185, 65, 0.06)');
    this._traceSpineFlame(ctx, innerPts, maxHalfW * 0.68);
    ctx.fillStyle = midGrad;
    ctx.fill();

    // 4. Weißglühender Hotspot im oberen Mittelteil
    const hotGrad = ctx.createRadialGradient(
      pts[2].x * 0.75,
      pts[2].y * 0.88,
      0.5,
      pts[2].x * 0.75,
      pts[2].y * 0.88,
      flameH * 0.34
    );
    hotGrad.addColorStop(0, 'rgba(255, 255, 254, 0.96)');
    hotGrad.addColorStop(0.55, 'rgba(255, 246, 204, 0.5)');
    hotGrad.addColorStop(1, 'rgba(255, 220, 120, 0)');
    ctx.fillStyle = hotGrad;
    ctx.beginPath();
    ctx.ellipse(pts[2].x * 0.75, pts[2].y * 0.88, maxHalfW * 0.36, flameH * 0.28, (pts[3].x - pts[1].x) * 0.012, 0, Math.PI * 2);
    ctx.fill();

    // 5. Zarter saphirblauer Reaktions-Saum an der Basis rund um den Docht
    const blueGrad = ctx.createRadialGradient(0, -flameH * 0.07, 1, 0, -flameH * 0.06, maxHalfW * 0.82);
    blueGrad.addColorStop(0, `rgba(48, 124, 255, ${(0.82 * scale).toFixed(3)})`);
    blueGrad.addColorStop(0.58, `rgba(28, 86, 240, ${(0.56 * scale).toFixed(3)})`);
    blueGrad.addColorStop(1, 'rgba(16, 40, 180, 0)');
    ctx.fillStyle = blueGrad;
    ctx.beginPath();
    ctx.ellipse(0, -flameH * 0.06, maxHalfW * 0.62, flameH * 0.16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 6. Realistische dunkle Sauerstoff-Innenzone direkt über dem Docht (normales Blending!)
    const darkZoneGrad = ctx.createRadialGradient(
      pts[1].x * 0.25,
      -flameH * 0.14,
      0.4,
      pts[1].x * 0.25,
      -flameH * 0.14,
      flameH * 0.16
    );
    darkZoneGrad.addColorStop(0, `rgba(18, 16, 24, ${(0.56 * scale).toFixed(3)})`);
    darkZoneGrad.addColorStop(0.6, `rgba(26, 22, 34, ${(0.24 * scale).toFixed(3)})`);
    darkZoneGrad.addColorStop(1, 'rgba(26, 22, 34, 0)');
    ctx.fillStyle = darkZoneGrad;
    ctx.beginPath();
    ctx.ellipse(pts[1].x * 0.25, -flameH * 0.14, maxHalfW * 0.3, flameH * 0.14, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  /** Zeichnet eine glatte, organische Tropfen-Hülle entlang der 5-Knoten-Wirbelsäule. */
  _traceSpineFlame(ctx, pts, maxHalfW) {
    // Breitenprofil an den 5 Knoten: runde Basis -> bauchige untere Mitte -> spitz zulaufend
    const widths = [0.22, 0.96, 0.88, 0.44, 0.0];
    const left = [];
    const right = [];
    for (let i = 0; i < pts.length; i++) {
      const w = maxHalfW * widths[i];
      left.push({ x: pts[i].x - w, y: pts[i].y });
      right.push({ x: pts[i].x + w, y: pts[i].y });
    }

    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y + 2);
    // Linke Seite hoch bis zur Spitze (glatte quadratische Splines)
    for (let i = 0; i < left.length - 1; i++) {
      const curr = left[i];
      const next = left[i + 1];
      const mx = (curr.x + next.x) * 0.5;
      const my = (curr.y + next.y) * 0.5;
      ctx.quadraticCurveTo(curr.x, curr.y, mx, my);
    }
    ctx.lineTo(pts[pts.length - 1].x, pts[pts.length - 1].y);

    // Rechte Seite wieder hinunter zur Basis
    for (let i = right.length - 1; i > 0; i--) {
      const curr = right[i];
      const prev = right[i - 1];
      const mx = (curr.x + prev.x) * 0.5;
      const my = (curr.y + prev.y) * 0.5;
      ctx.quadraticCurveTo(curr.x, curr.y, mx, my);
    }
    ctx.quadraticCurveTo(right[0].x, right[0].y, pts[0].x, pts[0].y + 2);
    ctx.closePath();
  }

  /** Zartes Überstrahlen der Flamme durch die vordere obere Wachslippe. */
  _renderFrontLipTranslucentGlow(ctx, cx, topY, halfW, rimRy, lightPower) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const glow = ctx.createRadialGradient(
      cx + this.physics.sway * 4,
      topY + rimRy * 0.4,
      2,
      cx,
      topY + rimRy * 0.4,
      halfW * 0.95
    );
    glow.addColorStop(0, `rgba(255, 198, 96, ${(0.22 * lightPower).toFixed(3)})`);
    glow.addColorStop(0.55, `rgba(255, 138, 38, ${(0.09 * lightPower).toFixed(3)})`);
    glow.addColorStop(1, 'rgba(255, 110, 20, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.ellipse(cx, topY + rimRy * 0.45, halfW * 0.92, rimRy * 1.15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** Zeichnet seidige, verwirbelte Rauch-Filamente nach dem Erlöschen bei 00:00. */
  _renderSmoke(ctx, originX, originY) {
    const p = this.physics;
    const hasRibbons = p.smokeRibbons.some((s) => s.length >= 3);
    if (!hasRibbons && p.smoke.length === 0) return;

    ctx.save();

    // 1. Weiche Rauch-Aura entlang der Partikel
    for (let i = 0; i < p.smoke.length; i++) {
      const s = p.smoke[i];
      const life = s.age / s.maxAge;
      const fade = Math.sin(Math.min(1, life * 4) * Math.PI * 0.5) * Math.pow(1 - life, 1.65);
      const alpha = s.opacity * fade;
      if (alpha < 0.003) continue;

      const px = originX + s.x;
      const py = originY + s.y;
      const grad = ctx.createRadialGradient(px, py, 0.5, px, py, s.radius);
      grad.addColorStop(0, `rgba(224, 220, 218, ${alpha.toFixed(3)})`);
      grad.addColorStop(0.55, `rgba(186, 184, 186, ${(alpha * 0.44).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(150, 150, 154, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, py, s.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Drei feine, ineinander verwirbelte seidige Rauch-Filamente (Smooth Bézier Ribbons!)
    for (let r = 0; r < p.smokeRibbons.length; r++) {
      const strand = p.smokeRibbons[r];
      if (strand.length < 3) continue;

      // Segmentweise mit abnehmender Deckkraft und zunehmender Breite zeichnen
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let i = 1; i < strand.length - 1; i++) {
        const a = strand[i - 1];
        const b = strand[i];
        const c = strand[i + 1];
        const life = b.age / b.maxAge;
        const fade = Math.sin(Math.min(1, life * 5) * Math.PI * 0.5) * Math.pow(1 - life, 1.55);
        const alpha = (r === 1 ? 0.34 : 0.2) * b.strength * fade;
        if (alpha < 0.004) continue;

        const mx1 = originX + (a.x + b.x) * 0.5;
        const my1 = originY + (a.y + b.y) * 0.5;
        const mx2 = originX + (b.x + c.x) * 0.5;
        const my2 = originY + (b.y + c.y) * 0.5;

        ctx.strokeStyle = `rgba(228, 226, 224, ${alpha.toFixed(3)})`;
        ctx.lineWidth = (1.3 + life * 4.6) * (r === 1 ? 1.15 : 0.85);
        ctx.beginPath();
        ctx.moveTo(mx1, my1);
        ctx.quadraticCurveTo(originX + b.x, originY + b.y, mx2, my2);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  _buildWaxTexture() {
    if (typeof document === 'undefined') return;
    const c = document.createElement('canvas');
    c.width = 180;
    c.height = 380;
    const ctx = c.getContext('2d');

    for (let y = 0; y < c.height; y += 3) {
      const wave = Math.sin(y * 0.085) * 0.5 + Math.cos(y * 0.21) * 0.5;
      ctx.fillStyle = wave > 0
        ? `rgba(255, 246, 226, ${(wave * 0.16).toFixed(3)})`
        : `rgba(82, 58, 34, ${(-wave * 0.15).toFixed(3)})`;
      ctx.fillRect(0, y, c.width, 2);
    }

    let seed = 918273;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 1800; i++) {
      const x = rand() * c.width;
      const y = rand() * c.height;
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255, 250, 236, 0.13)' : 'rgba(60, 40, 20, 0.13)';
      ctx.fillRect(x, y, 1.5, 1.5);
    }

    this._waxTextureCanvas = c;
  }

  _scaleWarmRgb(r, g, b, factor) {
    return `rgb(${Math.round(r * factor)}, ${Math.round(g * factor)}, ${Math.round(b * factor)})`;
  }
}
