/**
 * Modus 1 (v2): Fotorealistische Sanduhr mit:
 * - Exakter 3D-Rotationsvolumen-Integration (V = ∫ π · R(y)² dy)
 * - Hochauflösender prozeduraler Mineral-Sandtextur mit fließender Strömung im oberen Kolben
 * - 3D-Perspektiv-Trichter oben & Schüttwinkel-Kegel (~33°) mit echten Hang-Lawinen unten
 * - Durchgehendem, seidigem Goldsand-Strahl inkl. sichtbarem Abriss des letzten Korns exakt bei 00:00
 * - Doppelwandigem Kristallglas, Studio-Lichtbrechung, Kaustik & gedrechseltem Walnuss-/Messingrahmen
 */

const LUT_STEPS = 400;
const MAX_FILL_FRACTION = 0.72; // Realistische maximale Kolbenfüllung (72% des 3D-Volumens)
const GRAVITY_NORM = 2.65; // Normierte Fallbeschleunigung (1.0 = halbe Glashöhe) pro s^2
const CONE_SLOPE_TAN = 0.64; // ~32.6° natürlicher Schüttwinkel von feinem Quarzsand
const PROFILE_SAMPLES = 48;
const CONE_TIP_K = 0.014;
const CONE_TIP_C0 = Math.sqrt(CONE_TIP_K);
const CONE_TIP_C1 = Math.sqrt(1 + CONE_TIP_K);

/**
 * Exakt normiertes Kegel-Profil für |t| in [0..1]:
 * Garantiert coneProfileNorm(0) === 0 (exakte Kegelspitze ohne Luftversatz)
 * und coneProfileNorm(1) === 1 (exakter Randanschluss) bei weich gerundeter Spitze.
 * @param {number} absT
 * @returns {number}
 */
export function coneProfileNorm(absT) {
  const t = Math.max(0, Math.min(1, absT));
  return (Math.sqrt(t * t + CONE_TIP_K) - CONE_TIP_C0) / (CONE_TIP_C1 - CONE_TIP_C0);
}

/**
 * Analytische halbe Glas-Innenbreite in normierten Koordinaten [0..0.5]
 * für u in [0..1] (0 = enger Glashals in der Mitte, 1 = oberer/unterer Deckel).
 * @param {number} u
 * @returns {number}
 */
export function hourglassHalfWidthNorm(u) {
  const t = Math.max(0, Math.min(1, u));
  const neck = 0.025;
  const s1 = t * t * (3 - 2 * t);
  const belly = Math.pow(Math.sin(Math.min(1, t * 1.1) * Math.PI * 0.63), 1.32);
  const flare = s1 * 0.365 + belly * 0.145;
  const capTuck = t > 0.85 ? Math.pow((t - 0.85) / 0.15, 2) * 0.072 : 0;
  return Math.max(neck, Math.min(0.468, neck + flare - capTuck));
}

function createRng(seed = 0x9e3779b9) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Vorberechnete 3D-Volumen-Lookup-Tabellen für eine perfekte rotationssymmetrische Glasform.
 */
function buildVolumeTables() {
  const upperCumVol = new Float64Array(LUT_STEPS + 1); // von u=0 (Hals) bis u=1 (Deckel)
  const lowerCumVol = new Float64Array(LUT_STEPS + 1); // von u=1 (Boden) aufwärts bis u=0 (Hals)
  const du = 1 / LUT_STEPS;

  let accU = 0;
  for (let i = 1; i <= LUT_STEPS; i++) {
    const uMid = (i - 0.5) * du;
    const r = hourglassHalfWidthNorm(uMid);
    accU += Math.PI * r * r * du;
    upperCumVol[i] = accU;
  }
  const totalBulbVol = accU;
  for (let i = 0; i <= LUT_STEPS; i++) {
    upperCumVol[i] /= totalBulbVol;
  }

  let accL = 0;
  for (let i = 1; i <= LUT_STEPS; i++) {
    // s = Höhe vom Boden (s=0 -> u=1, s=1 -> u=0)
    const sMid = (i - 0.5) * du;
    const r = hourglassHalfWidthNorm(1 - sMid);
    accL += Math.PI * r * r * du;
    lowerCumVol[i] = accL / totalBulbVol;
  }

  return { upperCumVol, lowerCumVol, totalBulbVol };
}

const VOL_TABLES = buildVolumeTables();

/** Invertiert eine monoton steigende [0..1]-Tabelle per Binärsuche. */
function invertLUT(lut, target) {
  const t = Math.max(0, Math.min(1, target));
  let lo = 0;
  let hi = lut.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (lut[mid] < t) lo = mid;
    else hi = mid;
  }
  const v0 = lut[lo];
  const v1 = lut[hi];
  const frac = v1 > v0 ? (t - v0) / (v1 - v0) : 0;
  return (lo + frac) / (lut.length - 1);
}

/**
 * Headless-fähige 3D-Volumen- & Granulat-Physik-Engine der Sanduhr.
 * Mathematisch exakt synchronisiert über beliebige Zeiten (10 Sek bis 99 Min).
 */
export class HourglassPhysics {
  constructor(seed = 20261214) {
    this.rng = createRng(seed);
    // Nominale Kornzahl für präzise Metriken & Kornerhaltungstests
    this.totalGrains = 10_000;

    this.upperCount = this.totalGrains;
    this.lowerCount = 0;
    this.remainingFraction = 1.0; // [0..1] verbleibendes Sandvolumen oben
    this.depositedFraction = 0.0; // [0..1] gelandetes Sandvolumen unten

    // 3D-Oberflächenmetriken (normiert auf halbe Glashöhe [0..1])
    this.upperEdgeU = 0;   // Randhöhe oben (u=0 am Hals, u=1 am Deckel)
    this.funnelDepthU = 0; // Tiefe des Einzugstrichters in der Mitte
    this.lowerApexS = 0;   // Kegelspitze unten (s=0 am Boden, s=1 am Hals)
    this.lowerEdgeS = 0;   // Randhöhe unten an der Glaswand

    // Kontinuierlicher Fallstrahl-Zustand
    this.streamActive = false;
    this.streamHeadY = 0; // 0 = Hals, 1 = Boden (normiert)
    this.streamTailY = 0; // > 0 wenn das letzte Korn sich vom Hals gelöst hat
    this.streamIntensity = 0; // relative Stärke/Dicke des Sandstrahls
    this.flowAdvection = 0; // kumulierte Strömungsbewegung für Textur-Advection oben

    // Lebendige Partikel: Fallstrahl-Körner, Aufprall-Funken & Hang-Lawinen
    this.falling = [];
    this.sparks = [];
    this.avalancheGrains = [];

    // Mikro-Welligkeit & Lawinen-Rhythmus
    this._avalancheCooldown = 0;
    this.coneJitter = new Float32Array(PROFILE_SAMPLES + 1);
    this._streamSpawnAcc = 0;

    this.resetFull();
  }

  /** Füllt die obere Kammer sauber auf den Anfangszustand. */
  resetFull() {
    this.remainingFraction = 1.0;
    this.depositedFraction = 0.0;
    this.upperCount = this.totalGrains;
    this.lowerCount = 0;

    this.upperEdgeU = invertLUT(VOL_TABLES.upperCumVol, MAX_FILL_FRACTION);
    this.funnelDepthU = 0.015;
    this.lowerApexS = 0;
    this.lowerEdgeS = 0;

    this.streamActive = false;
    this.streamHeadY = 0;
    this.streamTailY = 0;
    this.streamIntensity = 0;
    this.flowAdvection = 0;

    this.falling.length = 0;
    this.sparks.length = 0;
    this.avalancheGrains.length = 0;
    this._avalancheCooldown = 0.35;
    this._streamSpawnAcc = 0;

    for (let i = 0; i <= PROFILE_SAMPLES; i++) {
      this.coneJitter[i] = (this.rng() - 0.5) * 0.0038;
    }
  }

  /**
   * Erwartete freie Fallzeit vom Hals (y=0) bis zur aktuellen Kegelspitze (y = 1 - lowerApexS) in ms.
   */
  getTransitTimeMs() {
    const dropDist = Math.max(0.12, 1 - this.lowerApexS);
    return Math.sqrt((2 * dropDist) / GRAVITY_NORM) * 1000;
  }

  /**
   * Berechnet exakt synchron zur Timer-Zeit den 3D-Sandzustand, Trichter, Kegel, Strahl & Lawinen.
   * @param {number} dtSec
   * @param {number} elapsedMs
   * @param {number} durationMs
   * @param {boolean} isRunning
   */
  step(dtSec, elapsedMs, durationMs, isRunning) {
    const dt = Math.min(0.05, Math.max(0.001, dtSec));
    const safeDur = Math.max(1000, durationMs);
    const finished = elapsedMs >= safeDur;
    const progress = Math.max(0, Math.min(1, elapsedMs / safeDur));

    const transitMs = this.getTransitTimeMs();
    const releaseDurationMs = Math.max(safeDur * 0.72, safeDur - transitMs);

    // 1. Exakte 3D-Volumen-Synchronisation:
    //    - Oben verlässt das allerletzte Korn den Hals bei `releaseDurationMs`.
    //    - Unten erreicht das Volumen exakt 100% bei `durationMs` (00:00).
    const releaseProgress = finished
      ? 1
      : Math.max(0, Math.min(1, elapsedMs / releaseDurationMs));
    const depositDelayMs = Math.min(transitMs * 0.85, safeDur * 0.14);
    const depositProgress = finished
      ? 1
      : elapsedMs <= depositDelayMs
        ? 0
        : Math.max(0, Math.min(1, (elapsedMs - depositDelayMs) / Math.max(1, safeDur - depositDelayMs)));

    const prevDeposited = this.depositedFraction;
    this.remainingFraction = Math.max(0, 1 - releaseProgress);
    this.depositedFraction = depositProgress;

    // Exakte Kornzahlen für deterministische Prüfungen (100% Kornerhaltung)
    this.upperCount = finished ? 0 : Math.round(this.totalGrains * this.remainingFraction);
    if (finished) {
      this.lowerCount = this.totalGrains;
    } else {
      const inFlightGrains = Math.max(0, Math.round(this.totalGrains * (releaseProgress - depositProgress)));
      this.lowerCount = Math.max(0, this.totalGrains - this.upperCount - inFlightGrains);
    }

    // 2. Exakte 3D-Füllhöhen aus der Volumen-Tabelle ableiten
    this._updateUpperGeometry(dt, isRunning && this.remainingFraction > 0);
    this._updateLowerGeometry();

    // 3. Durchgehender seidiger Fallstrahl (inkl. realistischem Abriss des letzten Korns vor 00:00)
    const apexY = Math.max(0.06, 1 - this.lowerApexS);
    if (finished) {
      this.streamActive = false;
      this.streamHeadY = apexY;
      this.streamTailY = apexY;
      this.streamIntensity = 0;
      this.falling.length = 0;
    } else if (isRunning) {
      // Strahl startet bei t=0 von oben nach unten und reißt am Hals ab sobald releaseProgress >= 1
      const timeSinceStartSec = elapsedMs / 1000;
      this.streamHeadY = Math.min(apexY, 0.5 * GRAVITY_NORM * timeSinceStartSec * timeSinceStartSec);

      if (releaseProgress >= 1) {
        const tailTimeSec = Math.max(0, (elapsedMs - releaseDurationMs) / 1000);
        this.streamTailY = Math.min(apexY, 0.5 * GRAVITY_NORM * tailTimeSec * tailTimeSec);
      } else {
        this.streamTailY = 0;
      }

      this.streamActive = this.streamHeadY > this.streamTailY + 0.004;

      // Sanfte Durchfluss-Intensität (auch bei 30 Min noch klar & edel sichtbar!)
      const rateNorm = Math.min(1, Math.max(0.28, 12_000 / safeDur));
      const tailFade = releaseProgress > 0.94 ? Math.max(0.25, (1 - releaseProgress) / 0.06) : 1;
      this.streamIntensity = this.streamActive ? (0.55 + rateNorm * 0.45) * tailFade : 0;

      // Strömungs-Advection für fein rieselnde Sandtextur oben
      if (this.remainingFraction > 0) {
        const advectSpeed = (0.045 + rateNorm * 0.18) * (0.4 + 0.6 * Math.min(1, progress * 6));
        this.flowAdvection += advectSpeed * dt;
      }

      this._updateStreamParticles(dt, apexY, releaseProgress < 1);
    } else {
      // Pausiert oder Idle: Strahl ruht sauber, schwebende Körner setzen sich rasch
      this.streamActive = false;
      this.streamIntensity = Math.max(0, this.streamIntensity - dt * 5);
      this._updateStreamParticles(dt, apexY, false);
    }

    // 4. Aufprall-Funken & rollende Hang-Lawinen auf den Kegelflanken
    this._updateAvalanchesAndSparks(dt, apexY, isRunning && this.streamActive && this.streamHeadY >= apexY - 0.02);
  }

  _updateUpperGeometry(dt, isFlowing) {
    if (this.remainingFraction <= 0.0001) {
      this.upperEdgeU = 0;
      this.funnelDepthU = 0;
      return;
    }

    // Grundhöhe aus 3D-Volumen
    const baseU = invertLUT(VOL_TABLES.upperCumVol, this.remainingFraction * MAX_FILL_FRACTION);

    // Einzugstrichter vertieft sich realistisch beim Rieseln (bis ~33° Böschungswinkel)
    const bulbR = hourglassHalfWidthNorm(baseU);
    const naturalFunnel = Math.min(baseU * 0.72, bulbR * CONE_SLOPE_TAN * 0.92);
    const targetFunnel = isFlowing ? Math.max(0.02, naturalFunnel) : Math.min(this.funnelDepthU, naturalFunnel * 0.75);
    this.funnelDepthU += (targetFunnel - this.funnelDepthU) * Math.min(1, dt * 2.8);

    // Da das Trichtervolumen in der Mitte fehlt, liegt der äußere Rand an der Glaswand
    // physikalisch leicht höher als der flache Durchschnittspegel (Volumenerhaltung!)
    const rimLift = this.funnelDepthU * 0.34;
    this.upperEdgeU = Math.min(0.95, baseU + rimLift);
  }

  _updateLowerGeometry() {
    if (this.depositedFraction <= 0.0001) {
      this.lowerApexS = 0;
      this.lowerEdgeS = 0;
      return;
    }

    // Exaktes 3D-Kegelvolumen + Wandanschnitt:
    // Der mittlere Füllstand baseS entspricht dem flachen 3D-Volumen.
    // Ein Schüttkegel gleicher Masse ragt in der Mitte höher auf und liegt am Glasrand tiefer.
    const baseS = invertLUT(VOL_TABLES.lowerCumVol, this.depositedFraction * MAX_FILL_FRACTION);
    const wallR = hourglassHalfWidthNorm(1 - baseS);

    // Kegelhöhe über dem Rand: wächst organisch mit dem Radius und dem Füllstand
    const fillGrowth = Math.min(1, Math.pow(this.depositedFraction * 4.5, 0.52));
    const maxConeRelief = wallR * CONE_SLOPE_TAN * 1.12 * fillGrowth;
    // Bei kleiner Sandmenge am Anfang sitzt der Kegel frei auf dem Boden (lowerEdgeS = 0)
    const targetApex = Math.min(0.86, baseS + maxConeRelief * 0.56);
    const targetEdge = Math.max(0, baseS - maxConeRelief * 0.44);

    // Strikte Monotonie: Solange Sand einrieselt, wächst der Kegel ruhig & stetig ohne je abzusacken!
    this.lowerApexS = Math.max(this.lowerApexS, targetApex);
    this.lowerEdgeS = Math.max(this.lowerEdgeS, targetEdge);
  }

  _updateStreamParticles(dt, apexY, spawning) {
    if (spawning) {
      // Immer ein lebendiger, seidiger Strom feiner Körner (ca. 45–85 Körner/Sekunde)
      const spawnRate = 48 + this.streamIntensity * 42;
      this._streamSpawnAcc += dt * spawnRate;
      while (this._streamSpawnAcc >= 1) {
        this._streamSpawnAcc -= 1;
        if (this.falling.length < 75) {
          this.falling.push({
            x: (this.rng() - 0.5) * 0.014, // eng am Hals
            y: 0.005 + this.rng() * 0.015,
            vx: (this.rng() - 0.5) * 0.022,
            vy: 0.32 + this.rng() * 0.24,
            size: 0.7 + this.rng() * 0.8,
            tone: this.rng(),
          });
        }
      }
    }

    for (let i = this.falling.length - 1; i >= 0; i--) {
      const p = this.falling[i];
      p.vy += GRAVITY_NORM * dt;
      p.vx += (this.rng() - 0.5) * 0.08 * dt;
      p.vx *= 0.94;
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      if (p.y >= apexY) {
        // Aufprall auf Kegelspitze -> feine Quarz-Funken & rollendes Korn auf einer Flanke
        if (this.sparks.length < 24 && this.rng() < 0.42) {
          const dir = this.rng() < 0.5 ? -1 : 1;
          this.sparks.push({
            x: p.x,
            y: apexY,
            vx: dir * (0.04 + this.rng() * 0.11),
            vy: -(0.06 + this.rng() * 0.14),
            life: 0.14 + this.rng() * 0.14,
            maxLife: 0.28,
            tone: p.tone,
          });
        }
        if (this.avalancheGrains.length < 55 && this.rng() < 0.48 && this.depositedFraction > 0.008) {
          const side = this.rng() < 0.5 ? -1 : 1;
          this.avalancheGrains.push({
            u: 0.02 + this.rng() * 0.04, // normierte Distanz entlang der Kegelflanke [0..1]
            side,
            speed: 0.38 + this.rng() * 0.35,
            tone: p.tone,
            size: 0.8 + this.rng() * 0.75,
            alpha: 0.9,
          });
        }
        this.falling.splice(i, 1);
      }
    }
  }

  _updateAvalanchesAndSparks(dt, apexY, hittingCone) {
    // Periodische, organische Oberflächen-Lawinen an den Kegelflanken (ohne Kegel-Absacken!)
    this._avalancheCooldown -= dt;
    if (hittingCone && this.depositedFraction > 0.025 && this._avalancheCooldown <= 0) {
      const side = this.rng() < 0.5 ? -1 : 1;
      const burst = 6 + Math.floor(this.rng() * 7);
      for (let k = 0; k < burst && this.avalancheGrains.length < 70; k++) {
        this.avalancheGrains.push({
          u: 0.01 + this.rng() * 0.14,
          side,
          speed: 0.46 + this.rng() * 0.4,
          tone: 0.55 + this.rng() * 0.45,
          size: 0.85 + this.rng() * 0.85,
          alpha: 0.94,
        });
      }
      this._avalancheCooldown = 0.55 + this.rng() * 0.95;
    }

    // Rollende Flanken-Körner bewegen & langsam abbremsen
    for (let i = this.avalancheGrains.length - 1; i >= 0; i--) {
      const g = this.avalancheGrains[i];
      g.u += g.speed * dt;
      g.speed *= Math.exp(-dt * 1.15);
      if (g.u >= 0.96 || g.speed < 0.06) {
        g.alpha -= dt * 3.5;
      }
      if (g.alpha <= 0.02 || g.u >= 1.0) {
        this.avalancheGrains.splice(i, 1);
      }
    }

    // Aufprall-Funken
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.sparks.splice(i, 1);
        continue;
      }
      s.vy += 0.9 * dt;
      s.x += s.vx * dt;
      s.y = Math.min(apexY + 0.01, s.y + s.vy * dt);
    }
  }
}

/**
 * Hochdetail-Canvas-Renderer (v2) für die fotorealistische Sanduhr.
 */
export class HourglassScene {
  constructor() {
    this.physics = new HourglassPhysics();
    this.width = 0;
    this.height = 0;
    this.dpr = 1;

    this.layout = {
      cx: 0,
      cy: 0,
      glassW: 0,
      glassH: 0,
      frameW: 0,
      frameH: 0,
      capH: 0,
    };

    this._sandTex = null;
    this._sandPattern = null;
    this._backLayer = null;
    this._frontGlassLayer = null;

    this._buildMineralSandTexture();
  }

  resize(width, height, dpr) {
    this.width = width;
    this.height = height;
    this.dpr = dpr;

    const safeTop = Math.max(110, height * 0.155);
    const safeBottom = Math.max(122, height * 0.165);
    const availH = Math.max(240, height - safeTop - safeBottom);
    const availW = width * 0.84;

    const glassH = Math.min(availH * 0.84, availW * 1.68, 495);
    const glassW = glassH * 0.56;
    const capH = Math.max(24, glassH * 0.088);
    const frameW = glassW * 1.24;
    const frameH = glassH + capH * 2;

    this.layout = {
      cx: width * 0.5,
      cy: safeTop + availH * 0.5,
      glassW,
      glassH,
      frameW,
      frameH,
      capH,
    };

    this._rebuildStaticLayers();
  }

  reset() {
    this.physics.resetFull();
  }

  update(dtSec, timerState) {
    this.physics.step(
      dtSec,
      timerState.elapsedMs,
      timerState.durationMs,
      timerState.isRunning
    );
  }

  /**
   * Rendert die komplette fotorealistische Sanduhr bei konstanten 60 FPS.
   * @param {CanvasRenderingContext2D} ctx
   */
  render(ctx) {
    const { cx, cy, glassW, glassH } = this.layout;
    if (!this._backLayer || !this._frontGlassLayer) return;

    // 1. Subtiler warmer OLED-Umgebungs-Lichtschein
    const halo = ctx.createRadialGradient(cx, cy, glassW * 0.08, cx, cy, glassH * 0.82);
    halo.addColorStop(0, 'rgba(222, 172, 98, 0.095)');
    halo.addColorStop(0.5, 'rgba(135, 90, 42, 0.032)');
    halo.addColorStop(1, 'rgba(5, 5, 7, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, this.width, this.height);

    // 2. Realistischer weicher Bodenschatten + zarte goldene Glas-Kaustik
    const shadowY = cy + this.layout.frameH * 0.5 + 13;
    const shadowRx = this.layout.frameW * 0.58;
    const shadowRy = 14;
    const shadowGrad = ctx.createRadialGradient(cx, shadowY, 4, cx, shadowY, shadowRx);
    shadowGrad.addColorStop(0, 'rgba(0, 0, 0, 0.78)');
    shadowGrad.addColorStop(0.58, 'rgba(0, 0, 0, 0.34)');
    shadowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.save();
    ctx.translate(cx, shadowY);
    ctx.scale(1, shadowRy / Math.max(1, shadowRx));
    ctx.beginPath();
    ctx.arc(0, 0, shadowRx, 0, Math.PI * 2);
    ctx.fillStyle = shadowGrad;
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(cx, cy);

    const layerW = this._backLayer.width / this.dpr;
    const layerH = this._backLayer.height / this.dpr;

    // 3. Vorgerenderter gedrechselter Holz-/Messingrahmen + Glas-Rückseite
    ctx.drawImage(this._backLayer, -layerW * 0.5, -layerH * 0.5, layerW, layerH);

    // 4. Dynamische 3D-Sandmassen + seidiger Fallstrahl (geclippt exakt auf Innen-Glaswand)
    ctx.save();
    this._traceGlassPath(ctx, 0, 0, glassW, glassH, 0.968);
    ctx.clip();

    if (!this._sandPattern && this._sandTex) {
      this._sandPattern = ctx.createPattern(this._sandTex, 'repeat');
    }

    this._renderUpperSand(ctx, glassW, glassH);
    this._renderLowerSand(ctx, glassW, glassH);
    this._renderFallingStream(ctx, glassW, glassH);

    ctx.restore();

    // 5. Doppelwandige Kristallglas-Vorderseite (Reflexionen, Lichtbrechung, Glanzkanten)
    ctx.drawImage(this._frontGlassLayer, -layerW * 0.5, -layerH * 0.5, layerW, layerH);

    ctx.restore();
  }

  /**
   * Gemeinsame Pixel-Geometrie für die untere Kammer, damit Sandkegel, Fallstrahl,
   * Einzelkörner, Funken und Hang-Lawinen auf den Zehntel-Pixel exakt zusammentreffen.
   */
  _getLowerMetrics(glassW, glassH) {
    const p = this.physics;
    const dropSpan = glassH * 0.5 - 3;
    const botY = dropSpan;
    const apexY = botY - p.lowerApexS * dropSpan; // === (1 - p.lowerApexS) * dropSpan
    const edgeY = botY - p.lowerEdgeS * dropSpan;
    const edgeU = Math.max(0.05, 1 - p.lowerEdgeS);
    const wallHalfW = hourglassHalfWidthNorm(edgeU) * glassW * 0.975;
    const freeBaseHalfW = Math.min(
      wallHalfW,
      Math.max(5, ((botY - apexY) / CONE_SLOPE_TAN) * 1.15)
    );
    const coneHalfW = p.lowerEdgeS > 0.005 ? wallHalfW : freeBaseHalfW;

    return { dropSpan, botY, apexY, edgeY, coneHalfW };
  }

  /** Rendert den oberen Sandkörper bündig an der Glaswand + 3D-Trichter innerhalb der oberen Ellipse. */
  _renderUpperSand(ctx, glassW, glassH) {
    const p = this.physics;
    if (p.remainingFraction <= 0.0005) return;

    const halfH = glassH * 0.5;
    const edgeU = p.upperEdgeU;
    const rimY = -edgeU * halfH;
    const rimHalfW = hourglassHalfWidthNorm(edgeU) * glassW * 0.975;
    const neckHalfW = hourglassHalfWidthNorm(0) * glassW * 0.96;
    // Ellipsenhöhe schrumpft proportional zum Hals, sodass sie nie unter y=0 hinausragt
    const ellipseRy = Math.max(1.2, Math.min(rimHalfW * 0.22, edgeU * halfH * 0.45));

    // 1. Geschlossene vordere Sandmasse direkt an der Glaswand (keine Lücke in der Front!)
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-rimHalfW, rimY);
    ctx.lineTo(rimHalfW, rimY);
    // Entlang der rechten Glaswand bis in den Hals
    const wallSamples = 22;
    for (let i = 1; i <= wallSamples; i++) {
      const u = edgeU * (1 - i / wallSamples);
      const x = hourglassHalfWidthNorm(u) * glassW * 0.975;
      const y = -u * halfH;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(neckHalfW, 2);
    ctx.lineTo(-neckHalfW, 2);
    // Entlang der linken Glaswand wieder nach oben
    for (let i = wallSamples - 1; i >= 0; i--) {
      const u = edgeU * (1 - i / wallSamples);
      const x = -hourglassHalfWidthNorm(u) * glassW * 0.975;
      const y = -u * halfH;
      ctx.lineTo(x, y);
    }
    ctx.closePath();

    // Basis-Goldton + fein fließende prozedurale Mineral-Sandtextur
    ctx.fillStyle = '#c89b5a';
    ctx.fill();

    ctx.save();
    ctx.clip();

    if (this._sandPattern) {
      const shiftY = (p.flowAdvection * 240) % 256;
      ctx.save();
      ctx.translate(0, shiftY);
      ctx.fillStyle = this._sandPattern;
      ctx.fillRect(-glassW * 0.55, -halfH - shiftY - 10, glassW * 1.1, halfH + 30);
      ctx.restore();
    }

    // Zylindrische 3D-Lichtmodellierung (links Studio-Licht, rechts warmer Kernschatten)
    const bodyShade = ctx.createLinearGradient(-glassW * 0.48, 0, glassW * 0.48, 0);
    bodyShade.addColorStop(0, 'rgba(38, 22, 8, 0.56)');
    bodyShade.addColorStop(0.22, 'rgba(255, 236, 198, 0.16)');
    bodyShade.addColorStop(0.4, 'rgba(255, 246, 224, 0.22)');
    bodyShade.addColorStop(0.72, 'rgba(65, 38, 12, 0.14)');
    bodyShade.addColorStop(1, 'rgba(18, 10, 4, 0.68)');
    ctx.fillStyle = bodyShade;
    ctx.fillRect(-glassW * 0.5, -halfH, glassW, halfH + 6);

    // Tiefenschattierung im engen Hals (dicht komprimierter Sand)
    const neckAO = ctx.createLinearGradient(0, rimY, 0, 2);
    neckAO.addColorStop(0, 'rgba(0, 0, 0, 0)');
    neckAO.addColorStop(0.7, 'rgba(42, 24, 8, 0.18)');
    neckAO.addColorStop(1, 'rgba(22, 11, 3, 0.52)');
    ctx.fillStyle = neckAO;
    ctx.fillRect(-glassW * 0.5, rimY, glassW, -rimY + 4);

    ctx.restore();
    ctx.restore();

    // 2. 3D-Perspektiv-Oberfläche oben: voll deckende Ellipse mit realistischem Einzugstrichter innen!
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(0, rimY, rimHalfW, ellipseRy, 0, 0, Math.PI * 2);
    ctx.clip();

    // Voll deckender Trichter-Böschungsverlauf (Außen heller Rand -> Mitte schattiger Trichter)
    const funnelStrength = Math.min(1, p.funnelDepthU / 0.18);
    const vortexY = rimY + ellipseRy * (0.08 + funnelStrength * 0.12);
    const craterGrad = ctx.createRadialGradient(
      0,
      vortexY,
      Math.max(1, rimHalfW * 0.04),
      0,
      rimY,
      rimHalfW * 1.06
    );
    craterGrad.addColorStop(0, funnelStrength > 0.15 ? '#6d471d' : '#b8894a');
    craterGrad.addColorStop(0.28, funnelStrength > 0.15 ? '#a97a3e' : '#cea05f');
    craterGrad.addColorStop(0.68, '#deb775');
    craterGrad.addColorStop(1, '#f0d39a');
    ctx.fillStyle = craterGrad;
    ctx.fillRect(-rimHalfW - 2, rimY - ellipseRy - 2, rimHalfW * 2 + 4, ellipseRy * 2 + 4);

    // Mineral-Sandtextur auf der Trichter-Oberfläche
    if (this._sandPattern) {
      ctx.save();
      ctx.globalAlpha = 0.52;
      const tShift = (p.flowAdvection * 115) % 256;
      ctx.translate(0, tShift);
      ctx.fillStyle = this._sandPattern;
      ctx.fillRect(-rimHalfW - 2, rimY - ellipseRy - tShift - 4, rimHalfW * 2 + 4, ellipseRy * 2 + 8);
      ctx.restore();
    }

    // Gerichtete 3D-Trichter-Beleuchtung: hintere Trichterwand fängt Licht, vordere Wand im Schatten
    const craterDir = ctx.createLinearGradient(0, rimY - ellipseRy, 0, rimY + ellipseRy);
    craterDir.addColorStop(0, 'rgba(255, 246, 224, 0.34)');
    craterDir.addColorStop(0.48, 'rgba(110, 68, 25, 0.1)');
    craterDir.addColorStop(1, 'rgba(28, 14, 4, 0.36)');
    ctx.fillStyle = craterDir;
    ctx.fillRect(-rimHalfW - 2, rimY - ellipseRy - 2, rimHalfW * 2 + 4, ellipseRy * 2 + 4);

    // Tiefer konischer Einzugspunkt genau in der Mitte des Trichters (weicher warmer Goldschatten)
    if (funnelStrength > 0.08) {
      const pitRx = Math.min(rimHalfW * 0.42, 3 + funnelStrength * rimHalfW * 0.3);
      const pitRy = Math.max(1.5, pitRx * 0.32);
      ctx.save();
      ctx.translate(0, vortexY);
      ctx.scale(1, pitRy / Math.max(1, pitRx));
      const pitGrad = ctx.createRadialGradient(0, 0, 0.5, 0, 0, pitRx);
      pitGrad.addColorStop(0, `rgba(92, 54, 18, ${(0.42 * funnelStrength).toFixed(3)})`);
      pitGrad.addColorStop(0.58, `rgba(124, 78, 28, ${(0.18 * funnelStrength).toFixed(3)})`);
      pitGrad.addColorStop(1, 'rgba(124, 78, 28, 0)');
      ctx.fillStyle = pitGrad;
      ctx.beginPath();
      ctx.arc(0, 0, pitRx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    ctx.restore();

    // Zarte, nahtlose vordere Übergangskante an der Glaswand
    ctx.strokeStyle = 'rgba(255, 242, 212, 0.24)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.ellipse(0, rimY, rimHalfW * 0.99, ellipseRy, 0, 0.12, Math.PI - 0.12);
    ctx.stroke();
  }

  /** Rendert den unteren 3D-Sandkegel mit exakter Spitze, Hangbeleuchtung & Oberflächen-Lawinen. */
  _renderLowerSand(ctx, glassW, glassH) {
    const p = this.physics;
    if (p.depositedFraction <= 0.0005) return;

    const { dropSpan, botY, apexY, edgeY, coneHalfW } = this._getLowerMetrics(glassW, glassH);

    // 1. Kontur des unteren Sandkegels (exakt coneProfileNorm(0) === 0 an der Spitze!)
    ctx.save();
    ctx.beginPath();
    const samples = PROFILE_SAMPLES;
    for (let i = 0; i <= samples; i++) {
      const t = -1 + (2 * i) / samples; // -1..+1
      const x = t * coneHalfW;
      const absT = Math.abs(t);
      const profile = coneProfileNorm(absT);
      // Mikro-Körnung an den Flanken, an Spitze (0) und Rand (1) exakt 0 für sauberen Kontakt!
      const jitter = p.coneJitter[i] * dropSpan * Math.sin(absT * Math.PI);
      const y = apexY + (edgeY - apexY) * profile + jitter;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }

    // Rechte Wand bis zum Boden (bei kleinem Anfangskegel exakt auf ±coneHalfW schließen!)
    if (p.lowerEdgeS > 0.005) {
      const steps = 12;
      for (let i = 1; i <= steps; i++) {
        const s = p.lowerEdgeS * (1 - i / steps);
        const u = 1 - s;
        ctx.lineTo(hourglassHalfWidthNorm(u) * glassW * 0.975, botY - s * dropSpan);
      }
      ctx.lineTo(hourglassHalfWidthNorm(1) * glassW * 0.98, botY + 5);
      ctx.lineTo(-hourglassHalfWidthNorm(1) * glassW * 0.98, botY + 5);
      for (let i = steps - 1; i >= 0; i--) {
        const s = p.lowerEdgeS * (1 - i / steps);
        const u = 1 - s;
        ctx.lineTo(-hourglassHalfWidthNorm(u) * glassW * 0.975, botY - s * dropSpan);
      }
    } else {
      ctx.lineTo(coneHalfW, botY + 5);
      ctx.lineTo(-coneHalfW, botY + 5);
    }
    ctx.closePath();

    // Grundton + scharfe stationäre Mineral-Sandtextur
    ctx.fillStyle = '#cca060';
    ctx.fill();

    ctx.save();
    ctx.clip();

    if (this._sandPattern) {
      ctx.fillStyle = this._sandPattern;
      ctx.fillRect(-glassW * 0.55, apexY - 8, glassW * 1.1, botY - apexY + 18);
    }

    // 2. Gerichtete 3D-Kegel-Beleuchtung:
    //    Linke Flanke fängt warmes Atelierlicht, rechte Flanke liegt im reichen Bernstein-Schatten!
    const coneLight = ctx.createLinearGradient(-coneHalfW, apexY, coneHalfW, edgeY);
    coneLight.addColorStop(0, 'rgba(34, 18, 6, 0.38)');
    coneLight.addColorStop(0.24, 'rgba(255, 244, 214, 0.28)');
    coneLight.addColorStop(0.49, 'rgba(255, 248, 228, 0.16)');
    coneLight.addColorStop(0.56, 'rgba(55, 30, 8, 0.24)');
    coneLight.addColorStop(0.84, 'rgba(32, 16, 4, 0.44)');
    coneLight.addColorStop(1, 'rgba(14, 7, 2, 0.62)');
    ctx.fillStyle = coneLight;
    ctx.fillRect(-glassW * 0.55, apexY - 8, glassW * 1.1, botY - apexY + 18);

    // 3. Weiche Kontakt-Okklusion am unteren Glasboden
    const floorAO = ctx.createLinearGradient(0, botY - 22, 0, botY + 5);
    floorAO.addColorStop(0, 'rgba(0, 0, 0, 0)');
    floorAO.addColorStop(1, 'rgba(18, 9, 3, 0.52)');
    ctx.fillStyle = floorAO;
    ctx.fillRect(-glassW * 0.55, botY - 22, glassW * 1.1, 28);

    // 4. Feiner Licht-Highlight-Punkt exakt auf der beregneten Kegelspitze
    const apexGlow = ctx.createRadialGradient(-1.5, apexY + 1.5, 0.5, 0, apexY + 3, Math.min(22, coneHalfW * 0.45));
    apexGlow.addColorStop(0, 'rgba(255, 250, 232, 0.36)');
    apexGlow.addColorStop(1, 'rgba(255, 240, 200, 0)');
    ctx.fillStyle = apexGlow;
    ctx.beginPath();
    ctx.arc(0, apexY + 3, Math.min(22, coneHalfW * 0.45), 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
    ctx.restore();

    // 5. Lebendige, glitzernde Hang-Lawinen exakt entlang der sichtbaren Kegelflanke
    const grains = p.avalancheGrains;
    if (grains.length > 0) {
      for (let i = 0; i < grains.length; i++) {
        const g = grains[i];
        const t = g.u;
        const gx = g.side * t * coneHalfW * 0.96;
        const gy = apexY + (edgeY - apexY) * coneProfileNorm(t) - 0.4;
        const bright = g.side < 0 ? 1 : 0.78;
        const r = Math.round((224 + g.tone * 31) * bright);
        const gr = Math.round((192 + g.tone * 42) * bright);
        const b = Math.round((130 + g.tone * 58) * bright);

        ctx.fillStyle = `rgba(${r}, ${gr}, ${b}, ${(g.alpha * 0.92).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(gx, gy, g.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  /** Rendert den seidigen, durchgehenden Goldsand-Strahl exakt bis auf die sichtbare Kegelspitze. */
  _renderFallingStream(ctx, glassW, glassH) {
    const p = this.physics;
    const { dropSpan, apexY } = this._getLowerMetrics(glassW, glassH);
    const contactY = apexY + 1.8; // 1.8px sauber in die Spitze eingebettet -> niemals Luftspalt!

    // 1. Durchgehender seidiger Goldsand-Faden direkt aus dem Glashals bis in die Kegelspitze
    if (p.streamActive && p.streamIntensity > 0.02) {
      const yTop = p.streamTailY > 0.002 ? p.streamTailY * dropSpan : -2;
      const headPx = p.streamHeadY * dropSpan;
      const yBot = headPx >= apexY - 1.5 ? contactY : headPx;

      if (yBot > yTop + 1) {
        const threadW = Math.max(1.2, 1.15 + p.streamIntensity * 1.1);

        // Sanfter äußerer Goldschimmer
        const glowGrad = ctx.createLinearGradient(0, yTop, 0, yBot);
        glowGrad.addColorStop(0, `rgba(248, 224, 174, ${(0.28 * p.streamIntensity).toFixed(3)})`);
        glowGrad.addColorStop(0.5, `rgba(235, 198, 134, ${(0.22 * p.streamIntensity).toFixed(3)})`);
        glowGrad.addColorStop(1, `rgba(252, 232, 186, ${(0.34 * p.streamIntensity).toFixed(3)})`);
        ctx.strokeStyle = glowGrad;
        ctx.lineWidth = threadW * 2.1;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(0, yTop);
        ctx.lineTo(0, yBot);
        ctx.stroke();

        // Scharfer seidiger Kernstrahl
        const coreGrad = ctx.createLinearGradient(0, yTop, 0, yBot);
        coreGrad.addColorStop(0, `rgba(252, 234, 194, ${(0.92 * p.streamIntensity).toFixed(3)})`);
        coreGrad.addColorStop(0.55, `rgba(232, 194, 128, ${(0.78 * p.streamIntensity).toFixed(3)})`);
        coreGrad.addColorStop(1, `rgba(255, 240, 204, ${(0.9 * p.streamIntensity).toFixed(3)})`);
        ctx.strokeStyle = coreGrad;
        ctx.lineWidth = threadW;
        ctx.beginPath();
        ctx.moveTo(0, yTop);
        ctx.lineTo(0, yBot);
        ctx.stroke();
      }
    }

    // 2. Einzelne beschleunigte Sandkörner im Fallstrahl exakt bis zur sichtbaren Kegelspitze
    const falling = p.falling;
    for (let i = 0; i < falling.length; i++) {
      const f = falling[i];
      const fx = f.x * glassW;
      const fy = Math.min(contactY, f.y * dropSpan);
      const streak = Math.min(6.5, Math.max(1.6, f.vy * 2.4));
      const r = Math.round(220 + f.tone * 35);
      const g = Math.round(186 + f.tone * 46);
      const b = Math.round(124 + f.tone * 64);

      ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.9)`;
      ctx.lineWidth = f.size;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(fx, fy - streak * 0.65);
      ctx.lineTo(fx, Math.min(contactY, fy + streak * 0.35));
      ctx.stroke();
    }

    // 3. Feine Quarz-Aufprall-Funken direkt auf der sichtbaren Kegelspitze
    const sparks = p.sparks;
    for (let i = 0; i < sparks.length; i++) {
      const s = sparks[i];
      const alpha = Math.max(0, s.life / s.maxLife) * 0.85;
      ctx.fillStyle = `rgba(255, 238, 198, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(s.x * glassW, Math.min(contactY, s.y * dropSpan), 0.95, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /** Generiert eine hochauflösende, nahtlos kachelbare Mineral-Sandtextur (40.000+ Körnchen). */
  _buildMineralSandTexture() {
    if (typeof document === 'undefined') return;
    const size = 256;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');

    ctx.fillStyle = '#c89b5a';
    ctx.fillRect(0, 0, size, size);

    const img = ctx.getImageData(0, 0, size, size);
    const data = img.data;
    const rng = createRng(0x5a4d2026);

    const palette = [
      [246, 224, 178],
      [236, 206, 148],
      [224, 188, 126],
      [212, 172, 108],
      [198, 154, 90],
      [182, 136, 74],
      [254, 240, 204], // helles Quarz-Korn
      [158, 114, 58],  // feines dunkles Mineral-Korn
    ];

    for (let i = 0; i < data.length; i += 4) {
      const rPick = rng();
      let col;
      if (rPick < 0.05) col = palette[6];
      else if (rPick < 0.12) col = palette[7];
      else col = palette[Math.floor(rng() * 6)];

      const micro = (rng() - 0.5) * 18;
      data[i] = Math.max(0, Math.min(255, col[0] + micro));
      data[i + 1] = Math.max(0, Math.min(255, col[1] + micro * 0.9));
      data[i + 2] = Math.max(0, Math.min(255, col[2] + micro * 0.75));
      data[i + 3] = 255;
    }

    ctx.putImageData(img, 0, 0);
    this._sandTex = c;
  }

  /** Erstellt die hochdetaillierten statischen Retina-Layer (Walnuss, Messing, Doppelwand-Glas). */
  _rebuildStaticLayers() {
    if (typeof document === 'undefined') return;
    const { glassW, glassH, frameW, frameH, capH } = this.layout;
    const pad = 32;
    const canvasW = Math.ceil((frameW + pad * 2) * this.dpr);
    const canvasH = Math.ceil((frameH + pad * 2) * this.dpr);

    this._backLayer = document.createElement('canvas');
    this._backLayer.width = canvasW;
    this._backLayer.height = canvasH;
    const bCtx = this._backLayer.getContext('2d');
    bCtx.scale(this.dpr, this.dpr);
    bCtx.translate((frameW + pad * 2) * 0.5, (frameH + pad * 2) * 0.5);

    this._drawSidePillars(bCtx, glassW, glassH, frameW);
    this._drawGlassBack(bCtx, glassW, glassH);
    this._drawWoodAndBrassCap(bCtx, -glassH * 0.5, frameW, capH, -1);
    this._drawWoodAndBrassCap(bCtx, glassH * 0.5, frameW, capH, 1);

    this._frontGlassLayer = document.createElement('canvas');
    this._frontGlassLayer.width = canvasW;
    this._frontGlassLayer.height = canvasH;
    const fCtx = this._frontGlassLayer.getContext('2d');
    fCtx.scale(this.dpr, this.dpr);
    fCtx.translate((frameW + pad * 2) * 0.5, (frameH + pad * 2) * 0.5);

    this._drawGlassFrontReflections(fCtx, glassW, glassH);
  }

  _drawSidePillars(ctx, glassW, glassH, frameW) {
    const pillarX = frameW * 0.435;
    const pillarW = Math.max(5.5, glassW * 0.035);
    const topY = -glassH * 0.5;
    const botY = glassH * 0.5;

    for (const side of [-1, 1]) {
      const px = side * pillarX;
      const grad = ctx.createLinearGradient(px - pillarW * 0.5, 0, px + pillarW * 0.5, 0);
      grad.addColorStop(0, '#2a1b0c');
      grad.addColorStop(0.24, '#a67b3c');
      grad.addColorStop(0.45, '#f6db9f');
      grad.addColorStop(0.7, '#7c5624');
      grad.addColorStop(1, '#1d1208');

      ctx.fillStyle = grad;
      ctx.fillRect(px - pillarW * 0.5, topY - 4, pillarW, glassH + 8);

      const ringYs = [topY + 11, -13, 0, 13, botY - 11];
      for (const ry of ringYs) {
        const isCenter = ry === 0;
        const rw = pillarW * (isCenter ? 2.15 : 1.72);
        const rh = isCenter ? 8 : 5.5;
        const rGrad = ctx.createLinearGradient(px - rw * 0.5, 0, px + rw * 0.5, 0);
        rGrad.addColorStop(0, '#25170a');
        rGrad.addColorStop(0.3, '#ca9c54');
        rGrad.addColorStop(0.48, '#fff2cc');
        rGrad.addColorStop(0.78, '#754f1f');
        rGrad.addColorStop(1, '#180f06');

        ctx.fillStyle = rGrad;
        ctx.beginPath();
        ctx.roundRect(px - rw * 0.5, ry - rh * 0.5, rw, rh, rh * 0.5);
        ctx.fill();
      }
    }
  }

  _drawWoodAndBrassCap(ctx, innerY, frameW, capH, dir) {
    ctx.save();
    ctx.scale(1, dir);
    const y0 = innerY * dir;

    const collarW = frameW * 0.78;
    const collarH = capH * 0.28;
    const brassGrad = ctx.createLinearGradient(-collarW * 0.5, 0, collarW * 0.5, 0);
    brassGrad.addColorStop(0, '#2b1c0d');
    brassGrad.addColorStop(0.18, '#8d652e');
    brassGrad.addColorStop(0.36, '#edcc8c');
    brassGrad.addColorStop(0.48, '#fff4d4');
    brassGrad.addColorStop(0.68, '#966d32');
    brassGrad.addColorStop(0.88, '#4a3216');
    brassGrad.addColorStop(1, '#1d1207');

    ctx.fillStyle = brassGrad;
    ctx.beginPath();
    ctx.roundRect(-collarW * 0.5, y0 - 2, collarW, collarH + 2, 4);
    ctx.fill();

    const step1W = frameW * 0.94;
    const step1H = capH * 0.34;
    const step1Y = y0 + collarH - 1;
    this._fillWoodRect(ctx, -step1W * 0.5, step1Y, step1W, step1H, 5);

    const baseW = frameW * 1.04;
    const baseH = capH * 0.52;
    const baseY = step1Y + step1H - 2;
    this._fillWoodRect(ctx, -baseW * 0.5, baseY, baseW, baseH, 7);

    // Messing-Zierlinie
    ctx.fillStyle = brassGrad;
    ctx.fillRect(-baseW * 0.46, baseY + baseH * 0.44, baseW * 0.92, 1.5);

    // Warmer Kaustik-Schimmer auf dem unteren Sockel
    if (dir === 1) {
      const caustic = ctx.createRadialGradient(0, y0 + 2, 4, 0, y0 + 6, collarW * 0.55);
      caustic.addColorStop(0, 'rgba(255, 214, 134, 0.2)');
      caustic.addColorStop(1, 'rgba(255, 200, 110, 0)');
      ctx.fillStyle = caustic;
      ctx.fillRect(-collarW * 0.55, y0 - 2, collarW * 1.1, collarH + 12);
    }

    ctx.strokeStyle = 'rgba(255, 228, 182, 0.24)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-baseW * 0.46, baseY + 1);
    ctx.lineTo(baseW * 0.46, baseY + 1);
    ctx.stroke();

    ctx.restore();
  }

  _fillWoodRect(ctx, x, y, w, h, radius) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, radius);
    ctx.clip();

    const woodGrad = ctx.createLinearGradient(x, 0, x + w, 0);
    woodGrad.addColorStop(0, '#180d06');
    woodGrad.addColorStop(0.16, '#402312');
    woodGrad.addColorStop(0.35, '#683a20');
    woodGrad.addColorStop(0.47, '#7d4829');
    woodGrad.addColorStop(0.66, '#4a2815');
    woodGrad.addColorStop(0.86, '#27140a');
    woodGrad.addColorStop(1, '#100804');
    ctx.fillStyle = woodGrad;
    ctx.fillRect(x, y, w, h);

    const bevelGrad = ctx.createLinearGradient(0, y, 0, y + h);
    bevelGrad.addColorStop(0, 'rgba(255, 220, 174, 0.18)');
    bevelGrad.addColorStop(0.35, 'rgba(0, 0, 0, 0)');
    bevelGrad.addColorStop(1, 'rgba(0, 0, 0, 0.48)');
    ctx.fillStyle = bevelGrad;
    ctx.fillRect(x, y, w, h);

    ctx.strokeStyle = 'rgba(20, 9, 3, 0.3)';
    ctx.lineWidth = 0.85;
    for (let i = 0; i < 6; i++) {
      const gy = y + (h * (i + 0.5)) / 6;
      ctx.beginPath();
      for (let gx = x; gx <= x + w; gx += 12) {
        const wave = Math.sin(gx * 0.045 + i * 1.7) * 1.1;
        if (gx === x) ctx.moveTo(gx, gy + wave);
        else ctx.lineTo(gx, gy + wave);
      }
      ctx.stroke();
    }

    ctx.restore();
  }

  _drawGlassBack(ctx, glassW, glassH) {
    ctx.save();
    this._traceGlassPath(ctx, 0, 0, glassW, glassH, 1.0);

    const glassFill = ctx.createLinearGradient(-glassW * 0.5, 0, glassW * 0.5, 0);
    glassFill.addColorStop(0, 'rgba(255, 242, 220, 0.1)');
    glassFill.addColorStop(0.22, 'rgba(220, 236, 255, 0.03)');
    glassFill.addColorStop(0.5, 'rgba(12, 15, 22, 0.22)');
    glassFill.addColorStop(0.8, 'rgba(220, 236, 255, 0.04)');
    glassFill.addColorStop(1, 'rgba(255, 242, 220, 0.11)');

    ctx.fillStyle = glassFill;
    ctx.fill();
    ctx.restore();
  }

  /** Doppelwandiges Kristallglas mit realistischer Wandstärke, Reflexen & Hals-Kaustik. */
  _drawGlassFrontReflections(ctx, glassW, glassH) {
    ctx.save();

    // 1. Äußere Glaswand-Kontur
    this._traceGlassPath(ctx, 0, 0, glassW, glassH, 1.0);
    const outerRim = ctx.createLinearGradient(-glassW * 0.5, -glassH * 0.5, glassW * 0.5, glassH * 0.5);
    outerRim.addColorStop(0, 'rgba(255, 248, 232, 0.48)');
    outerRim.addColorStop(0.3, 'rgba(210, 230, 255, 0.2)');
    outerRim.addColorStop(0.5, 'rgba(255, 236, 200, 0.4)');
    outerRim.addColorStop(0.75, 'rgba(200, 222, 255, 0.16)');
    outerRim.addColorStop(1, 'rgba(255, 242, 218, 0.4)');
    ctx.strokeStyle = outerRim;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    // 2. Innere Glaswand-Kante (erzeugt sichtbare Kristallglas-Dicke!)
    this._traceGlassPath(ctx, 0, 0, glassW, glassH, 0.968);
    ctx.strokeStyle = 'rgba(255, 244, 224, 0.14)';
    ctx.lineWidth = 1.0;
    ctx.stroke();

    // 3. Geschwungene Studio-Lichtreflexe
    this._traceGlassPath(ctx, 0, 0, glassW, glassH, 0.995);
    ctx.clip();

    for (const sign of [-1, 1]) {
      this._drawCurvedHighlight(ctx, glassW, glassH, sign, -1, 0.72, 0.87, 'rgba(255, 252, 244, 0.26)', 'rgba(255, 250, 240, 0.0)');
      this._drawCurvedHighlight(ctx, glassW, glassH, sign, -1, 0.895, 0.95, 'rgba(255, 255, 255, 0.46)', 'rgba(255, 255, 255, 0.06)');
      this._drawCurvedHighlight(ctx, glassW, glassH, sign, 1, 0.83, 0.93, 'rgba(212, 232, 255, 0.16)', 'rgba(212, 232, 255, 0.0)');
    }

    // 4. Lichtbrechungs-Glanz am engen Glashals
    const neckGlow = ctx.createRadialGradient(0, 0, 1, 0, 0, glassW * 0.17);
    neckGlow.addColorStop(0, 'rgba(255, 250, 234, 0.28)');
    neckGlow.addColorStop(0.5, 'rgba(255, 236, 200, 0.09)');
    neckGlow.addColorStop(1, 'rgba(255, 236, 200, 0)');
    ctx.fillStyle = neckGlow;
    ctx.fillRect(-glassW * 0.22, -glassH * 0.09, glassW * 0.44, glassH * 0.18);

    ctx.restore();
  }

  _drawCurvedHighlight(ctx, glassW, glassH, bulbSign, sideSign, innerFrac, outerFrac, colStart, colEnd) {
    const steps = 26;
    const uMin = 0.14;
    const uMax = 0.84;
    const halfH = glassH * 0.5;

    ctx.beginPath();
    for (let i = 0; i <= steps; i++) {
      const u = uMin + ((uMax - uMin) * i) / steps;
      const hw = hourglassHalfWidthNorm(u) * glassW;
      const x = sideSign * hw * outerFrac;
      const y = bulbSign * u * halfH;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    for (let i = steps; i >= 0; i--) {
      const u = uMin + ((uMax - uMin) * i) / steps;
      const hw = hourglassHalfWidthNorm(u) * glassW;
      const x = sideSign * hw * innerFrac;
      const y = bulbSign * u * halfH;
      ctx.lineTo(x, y);
    }
    ctx.closePath();

    const grad = ctx.createLinearGradient(0, bulbSign * uMin * halfH, 0, bulbSign * uMax * halfH);
    grad.addColorStop(0, colEnd);
    grad.addColorStop(0.28, colStart);
    grad.addColorStop(0.68, colStart);
    grad.addColorStop(1, colEnd);
    ctx.fillStyle = grad;
    ctx.fill();
  }

  _traceGlassPath(ctx, cx, cy, glassW, glassH, scaleX = 1.0) {
    const samples = 48;
    const halfH = glassH * 0.5;

    ctx.beginPath();
    for (let i = 0; i <= samples * 2; i++) {
      const v = -1 + (2 * i) / (samples * 2);
      const hw = hourglassHalfWidthNorm(Math.abs(v)) * glassW * scaleX;
      const x = cx + hw;
      const y = cy + v * halfH;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    for (let i = samples * 2; i >= 0; i--) {
      const v = -1 + (2 * i) / (samples * 2);
      const hw = hourglassHalfWidthNorm(Math.abs(v)) * glassW * scaleX;
      const x = cx - hw;
      const y = cy + v * halfH;
      ctx.lineTo(x, y);
    }
    ctx.closePath();
  }
}
