/**
 * Modus 1: Ultra-detailreiche Sanduhr mit 2D-Granulat-Physik (Zellulärer Automat + Fallstrahl),
 * mathematisch exakter Zeitsynchronisation und 180°-Umdrehen-Animation.
 */

const GRID_W = 144;
const GRID_H = 264;
const MID_Y = GRID_H >> 1; // 132
const GRAVITY_CELLS = 460; // Zellen/s^2 für realistischen Fallstrahl

/**
 * Analytische halbe Glas-Innenbreite in normierten Koordinaten [0..0.5]
 * für u in [0..1] (0 = enger Hals in der Mitte, 1 = oberer/unterer Deckel).
 * Identisch für Physik-Maske und Hochdetail-Glas-Rendering.
 * @param {number} u
 * @returns {number}
 */
export function hourglassHalfWidthNorm(u) {
  const t = Math.max(0, Math.min(1, u));
  // Sehr enge Taille am Hals, klassisch bauchige Glaskolben, sanfte Schulter am Deckel
  const neck = 0.029;
  const s1 = t * t * (3 - 2 * t); // smoothstep
  const belly = Math.pow(Math.sin(Math.min(1, t * 1.12) * Math.PI * 0.62), 1.35);
  const flare = s1 * 0.36 + belly * 0.14;
  // Leichte Einziehung direkt am Holz-/Messingsockel
  const capTuck = t > 0.84 ? Math.pow((t - 0.84) / 0.16, 2) * 0.075 : 0;
  return Math.max(neck, Math.min(0.465, neck + flare - capTuck));
}

/**
 * 16 feine Gold-, Champagner-, Sand- und Ocker-Farbtöne (RGBA).
 * Vorgefertigt für blitzschnelles Uint32-ImageData-Schreiben.
 */
const SAND_COLORS_RGB = [
  [0, 0, 0],         // 0 = leer
  [244, 219, 169],   // helles Champagner-Quarz
  [236, 203, 145],   // warmer Wüstensand
  [226, 187, 124],   // Goldsand
  [217, 174, 108],   // Honigsand
  [231, 195, 134],   // Sonnen-Beige
  [208, 162, 95],    // satter Ocker
  [249, 231, 188],   // glitzerndes Quarz-Korn
  [221, 181, 117],   // klassisches Sandgold
  [199, 151, 86],    // dunklerer Bernstein-Sand
  [239, 211, 156],   // feines Elfenbein-Gold
  [213, 169, 103],   // warmes Messing-Korn
  [229, 191, 129],   // helles Gold
  [190, 141, 78],    // subtiles Mineral-Korn
  [242, 215, 163],   // seidiges Beige
  [255, 241, 206],   // helles Funkel-Korn
  [204, 157, 91],    // warmes Bronze-Korn
];

/**
 * Deterministischer, schneller PRNG (Mulberry32) für reproduzierbare & flüssige Simulation.
 */
function createRng(seed = 0x5a7d1234) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Headless-fähige 2D-Granulat-Physik-Engine der Sanduhr.
 * Kann sowohl vom Canvas-Renderer als auch direkt in Node.js-Tests ausgeführt werden.
 */
export class HourglassPhysics {
  constructor(seed = 20261213) {
    this.w = GRID_W;
    this.h = GRID_H;
    this.midY = MID_Y;
    this.cx = Math.floor(GRID_W / 2);

    this.grid = new Uint8Array(GRID_W * GRID_H);
    this.mask = new Uint8Array(GRID_W * GRID_H);
    this.leftBound = new Int16Array(GRID_H);
    this.rightBound = new Int16Array(GRID_H);

    this.rng = createRng(seed);
    this.falling = [];
    this.sparks = [];

    this.totalGrains = 0;
    this.upperCount = 0;
    this.lowerCount = 0;
    this.lowerApexY = GRID_H - 2;
    this.frameCounter = 0;
    this.postFlipSettleSteps = 0;

    this._buildMask();
    this.resetFull();
  }

  _buildMask() {
    const padY = 4;
    const halfSpan = this.midY - padY;

    for (let y = 0; y < this.h; y++) {
      if (y < padY || y >= this.h - padY) {
        this.leftBound[y] = this.cx;
        this.rightBound[y] = this.cx - 1;
        continue;
      }

      const distFromMid = Math.abs(y - this.midY + 0.5);
      const u = Math.min(1, distFromMid / halfSpan);
      const halfW = Math.max(2, Math.round(hourglassHalfWidthNorm(u) * (this.w - 8)));
      const x0 = Math.max(2, this.cx - halfW);
      const x1 = Math.min(this.w - 3, this.cx + halfW);

      this.leftBound[y] = x0;
      this.rightBound[y] = x1;

      for (let x = x0; x <= x1; x++) {
        this.mask[y * this.w + x] = 1;
      }
    }
  }

  /** Füllt die obere Kammer sauber auf ~72 % Volumen (natürliche Sandmenge). */
  resetFull() {
    this.grid.fill(0);
    this.falling.length = 0;
    this.sparks.length = 0;
    this.upperCount = 0;
    this.lowerCount = 0;
    this.lowerApexY = this.h - 5;
    this.postFlipSettleSteps = 0;

    // Obere Füllgrenze (~70% der oberen Kammerhöhe für edle Proportion)
    const fillTopY = Math.floor(this.midY * 0.30);
    const neckY = this.midY - 1;

    for (let y = fillTopY; y <= neckY; y++) {
      const x0 = this.leftBound[y];
      const x1 = this.rightBound[y];
      // Ganz leicht abgerundete Oberfläche oben
      const rowOffset = y - fillTopY;
      for (let x = x0; x <= x1; x++) {
        const dxNorm = Math.abs(x - this.cx) / Math.max(1, (x1 - x0) * 0.5);
        if (rowOffset < 3 && dxNorm > 0.72 + rowOffset * 0.1) continue;
        const colorIdx = this._pickGrainColor();
        this.grid[y * this.w + x] = colorIdx;
        this.upperCount++;
      }
    }

    this.totalGrains = this.upperCount;
  }

  /**
   * Spiegelt den Sand beim 180°-Umdrehen und startet eine lebendige Schwerkraft-Kaskade
   * in der neuen oberen Kammer, sodass der volle Countdown neu starten kann.
   */
  applyFlipGravity() {
    const oldGrid = new Uint8Array(this.grid);
    this.grid.fill(0);
    this.falling.length = 0;
    this.sparks.length = 0;

    // 1. Vorhandene Körner der unteren Kammer landen durch die 180°-Drehung
    //    oben an der Decke der neuen oberen Kammer!
    let placedUpper = 0;
    const overflowColors = [];

    for (let y = this.midY; y < this.h; y++) {
      for (let x = this.leftBound[y]; x <= this.rightBound[y]; x++) {
        const c = oldGrid[y * this.w + x];
        if (!c) continue;
        const ny = this.h - 1 - y;
        const nx = this.w - 1 - x;
        if (ny < this.midY && this.mask[ny * this.w + nx] && !this.grid[ny * this.w + nx]) {
          this.grid[ny * this.w + nx] = c;
          placedUpper++;
        } else {
          overflowColors.push(c);
        }
      }
    }

    // 2. Falls mitten im Lauf umgedreht wurde: verbleibende Körner so oben einreihen,
    //    dass der neu gestartete Timer exakt mit voller Ladung (totalGrains) startet.
    const needed = this.totalGrains - placedUpper;
    if (needed > 0) {
      let added = 0;
      for (let y = 5; y < this.midY && added < needed; y++) {
        const x0 = this.leftBound[y];
        const x1 = this.rightBound[y];
        for (let x = x0; x <= x1 && added < needed; x++) {
          const idx = y * this.w + x;
          if (this.mask[idx] && this.grid[idx] === 0) {
            this.grid[idx] = overflowColors.length > 0 ? overflowColors.pop() : this._pickGrainColor();
            added++;
            placedUpper++;
          }
        }
      }
    }

    this.upperCount = placedUpper;
    this.lowerCount = 0;
    this.lowerApexY = this.h - 5;
    // Kräftige Fall-Kaskade in der oberen Kammer, bis sich der Sand am Hals gesammelt hat
    this.postFlipSettleSteps = 75;
  }

  /**
   * Berechnet die erwartete Fallzeit eines Korns vom Hals bis zur aktuellen Kegelspitze (ms).
   */
  getTransitTimeMs() {
    const dropCells = Math.max(4, this.lowerApexY - this.midY);
    return Math.sqrt((2 * dropCells) / GRAVITY_CELLS) * 1000;
  }

  /**
   * Führt einen physikalischen Zeitschritt aus, exakt gekoppelt an elapsedMs / durationMs.
   * @param {number} dtSec Vergangene Frame-Zeit in Sekunden (geklemmt)
   * @param {number} elapsedMs Bisher vergangene Timer-Zeit in ms
   * @param {number} durationMs Gesamte Timer-Dauer in ms
   * @param {boolean} isRunning Ob der Timer aktiv läuft
   * @param {boolean} isFlipping Ob gerade die 180°-Animation läuft
   */
  step(dtSec, elapsedMs, durationMs, isRunning, isFlipping = false) {
    this.frameCounter++;
    const dt = Math.min(0.05, Math.max(0.001, dtSec));

    // Während des Spins pausieren wir das Durchrieseln durch den Hals
    if (isFlipping) {
      return;
    }

    // Nach dem Umdrehen fällt der Sand in der oberen Kammer rasch nach unten zum Hals
    if (this.postFlipSettleSteps > 0) {
      const passes = Math.min(4, this.postFlipSettleSteps);
      for (let i = 0; i < passes; i++) {
        this._settleUpperChamber(true);
      }
      this.postFlipSettleSteps -= passes;
    }

    const finished = elapsedMs >= durationMs;

    if (isRunning || finished) {
      const transitMs = this.getTransitTimeMs();
      // Letztes Korn verlässt den Hals rechtzeitig um transitMs vor 00:00,
      // damit es punktgenau bei 00:00 auf dem unteren Sandkegel landet.
      const releaseDurationMs = Math.max(durationMs * 0.65, durationMs - transitMs);
      const releaseProgress = finished
        ? 1
        : Math.max(0, Math.min(1, elapsedMs / releaseDurationMs));
      const targetUpper = finished
        ? 0
        : Math.round(this.totalGrains * (1 - releaseProgress));

      const toRelease = Math.max(0, this.upperCount - targetUpper);

      if (toRelease > 0) {
        // Normale Durchflussrate: direkt als sichtbarer Fallstrahl
        // Bei großen Zeitsprüngen (z. B. Tab-Wechsel): sichtbar max. 28, Rest direkt einlagern
        const streamQuota = finished ? 0 : Math.min(toRelease, 28);
        const fastDeposit = toRelease - streamQuota;

        if (fastDeposit > 0) {
          this._releaseGrains(fastDeposit, true);
        }
        if (streamQuota > 0) {
          this._releaseGrains(streamQuota, false);
        }

        // Obere Kammer nachrutschen lassen -> bildet den realistischen Trichter
        const upperPasses = toRelease > 12 ? 4 : 2;
        for (let p = 0; p < upperPasses; p++) {
          this._settleUpperChamber(false);
        }
      }
    }

    // Fallende Körner im Luftstrahl bewegen & auf dem unteren Kegel ablagern
    this._updateFallingParticles(dt, finished);

    // Falls Timer exakt beendet: sicherstellen, dass keine Restkörner mehr schweben
    if (finished && (this.upperCount > 0 || this.falling.length > 0)) {
      if (this.upperCount > 0) {
        this._releaseGrains(this.upperCount, true);
      }
      while (this.falling.length > 0) {
        const p = this.falling.pop();
        this._depositToLower(Math.round(p.x), p.colorIdx);
      }
    }

    // Untere Kammer: Schüttwinkel-Lawinen an den Kegelflanken
    const lowerPasses = isRunning || this.falling.length > 0 || finished ? 3 : 1;
    for (let p = 0; p < lowerPasses; p++) {
      this._settleLowerChamber();
    }

    this._updateSparks(dt);
  }

  /**
   * Entnimmt exakt `count` Körner möglichst nahe am unteren Hals der oberen Kammer.
   */
  _releaseGrains(count, fastDeposit) {
    let released = 0;
    const maxRadius = 24;

    // Von ganz unten am Hals nach oben suchen, jeweils zentriert um cx
    for (let y = this.midY - 1; y >= 4 && released < count; y--) {
      const x0 = this.leftBound[y];
      const x1 = this.rightBound[y];
      const rowOff = y * this.w;

      // Erst eng um die Mittelachse suchen, dann breiter
      const limit = Math.min(maxRadius, Math.max(this.cx - x0, x1 - this.cx));
      for (let d = 0; d <= limit && released < count; d++) {
        const dir = ((this.frameCounter + y + d) & 1) === 0 ? 1 : -1;
        const candidates = d === 0 ? [this.cx] : [this.cx + d * dir, this.cx - d * dir];
        for (const x of candidates) {
          if (x < x0 || x > x1) continue;
          const idx = rowOff + x;
          const colorIdx = this.grid[idx];
          if (colorIdx === 0) continue;

          this.grid[idx] = 0;
          this.upperCount--;
          released++;

          if (fastDeposit) {
            this._depositToLower(this.cx + Math.round((this.rng() - 0.5) * 3), colorIdx);
          } else {
            this.falling.push({
              x: this.cx + (this.rng() - 0.5) * 1.9,
              y: this.midY + this.rng() * 1.2,
              vx: (this.rng() - 0.5) * 5.5,
              vy: 26 + this.rng() * 18,
              colorIdx,
            });
          }

          if (released >= count) break;
        }
      }

      // Falls nach engem Suchradius noch Körner benötigt werden, ganze Reihe prüfen
      if (released < count) {
        for (let x = x0; x <= x1 && released < count; x++) {
          const idx = rowOff + x;
          const colorIdx = this.grid[idx];
          if (colorIdx === 0) continue;
          this.grid[idx] = 0;
          this.upperCount--;
          released++;
          if (fastDeposit) {
            this._depositToLower(this.cx, colorIdx);
          } else {
            this.falling.push({
              x: this.cx + (this.rng() - 0.5) * 1.8,
              y: this.midY + this.rng(),
              vx: (this.rng() - 0.5) * 5,
              vy: 28 + this.rng() * 16,
              colorIdx,
            });
          }
        }
      }
    }

    // Bei Fast-Deposit kurz setzen lassen, damit der Kegel sofort natürlich geformt ist
    if (fastDeposit && released > 0) {
      const extraPasses = Math.min(24, Math.ceil(released / 60) + 4);
      for (let i = 0; i < extraPasses; i++) {
        this._settleLowerChamber();
      }
    }
  }

  _updateFallingParticles(dt, forceFinish) {
    const w = this.w;
    const h = this.h;

    for (let i = this.falling.length - 1; i >= 0; i--) {
      const p = this.falling[i];
      p.vy += GRAVITY_CELLS * dt;
      // Sehr feine Luftturbulenz im Sandstrahl
      p.vx += (this.rng() - 0.5) * 18 * dt;
      p.vx *= 0.96;

      const nextX = p.x + p.vx * dt;
      const nextY = p.y + p.vy * dt;

      // Strahl innerhalb der Glaswände halten
      const iyClamped = Math.max(this.midY, Math.min(h - 5, Math.floor(nextY)));
      const clampedX = Math.max(this.leftBound[iyClamped] + 1, Math.min(this.rightBound[iyClamped] - 1, nextX));

      // Kollision entlang des Weges prüfen (kein Tunneling durch die Kegelspitze)
      const steps = Math.max(1, Math.ceil(nextY - p.y));
      let landed = forceFinish;
      let hitY = iyClamped;

      for (let s = 1; s <= steps && !landed; s++) {
        const sy = Math.floor(p.y + ((nextY - p.y) * s) / steps);
        const sx = Math.round(p.x + ((clampedX - p.x) * s) / steps);
        if (sy >= h - 5) {
          landed = true;
          hitY = h - 5;
          break;
        }
        if (sy >= this.midY && this.grid[sy * w + sx] !== 0) {
          landed = true;
          hitY = Math.max(this.midY, sy - 1);
          break;
        }
      }

      if (landed) {
        const ix = Math.round(clampedX);
        this._depositToLower(ix, p.colorIdx, hitY);
        // Kleiner goldener Aufprall-Funken auf der Kegelspitze
        if (this.sparks.length < 28 && this.rng() < 0.35) {
          this.sparks.push({
            x: clampedX,
            y: hitY,
            vx: (this.rng() - 0.5) * 26,
            vy: -14 - this.rng() * 18,
            life: 0.16 + this.rng() * 0.12,
            maxLife: 0.28,
            colorIdx: p.colorIdx,
          });
        }
        this.falling.splice(i, 1);
      } else {
        p.x = clampedX;
        p.y = nextY;
      }
    }
  }

  /** Lagert ein Korn sauber auf dem unteren Sandkegel ab. */
  _depositToLower(preferX, colorIdx, startY = this.midY + 1) {
    const w = this.w;
    const minY = this.midY;
    const maxY = this.h - 5;

    let y = Math.max(minY, Math.min(maxY, startY));
    const cx = Math.max(this.leftBound[y], Math.min(this.rightBound[y], preferX));

    // Falls Zielzelle frei: bis auf Boden/Sand fallen lassen
    if (this.mask[y * w + cx] && this.grid[y * w + cx] === 0) {
      while (y + 1 <= maxY && this.mask[(y + 1) * w + cx] && this.grid[(y + 1) * w + cx] === 0) {
        y++;
      }
      this.grid[y * w + cx] = colorIdx;
      this.lowerCount++;
      if (y < this.lowerApexY) this.lowerApexY = y;
      return;
    }

    // Andernfalls seitlich/oberhalb den nächsten freien Platz auf dem Kegel finden
    for (let dy = 0; dy <= 18; dy++) {
      const ry = y - dy;
      if (ry < minY) break;
      const x0 = this.leftBound[ry];
      const x1 = this.rightBound[ry];
      for (let dx = 0; dx <= 28; dx++) {
        const dir = ((this.frameCounter + dx + dy) & 1) === 0 ? 1 : -1;
        const xs = dx === 0 ? [cx] : [cx + dx * dir, cx - dx * dir];
        for (const rx of xs) {
          if (rx < x0 || rx > x1) continue;
          const idx = ry * w + rx;
          if (this.mask[idx] && this.grid[idx] === 0) {
            this.grid[idx] = colorIdx;
            this.lowerCount++;
            if (ry < this.lowerApexY) this.lowerApexY = ry;
            return;
          }
        }
      }
    }

    // Fallback: gesamte untere Kammer von unten nach oben nach freiem Platz scannen
    for (let ry = maxY; ry >= minY; ry--) {
      for (let rx = this.leftBound[ry]; rx <= this.rightBound[ry]; rx++) {
        const idx = ry * w + rx;
        if (this.mask[idx] && this.grid[idx] === 0) {
          this.grid[idx] = colorIdx;
          this.lowerCount++;
          if (ry < this.lowerApexY) this.lowerApexY = ry;
          return;
        }
      }
    }
  }

  /**
   * Zellulärer Automat für die obere Kammer:
   * Erzeugt den charakteristischen Trichter über dem engen Hals.
   */
  _settleUpperChamber(fastCascade) {
    const w = this.w;
    const grid = this.grid;
    const mask = this.mask;
    const rng = this.rng;
    const slipProb = fastCascade ? 0.92 : 0.72;

    for (let y = this.midY - 2; y >= 4; y--) {
      const x0 = this.leftBound[y];
      const x1 = this.rightBound[y];
      const leftToRight = ((this.frameCounter + y) & 1) === 0;
      const row = y * w;
      const rowBelow = (y + 1) * w;

      for (let i = 0; i <= x1 - x0; i++) {
        const x = leftToRight ? x0 + i : x1 - i;
        const idx = row + x;
        const cell = grid[idx];
        if (cell === 0) continue;

        // 1. Senkrecht nach unten fallen
        const below = rowBelow + x;
        if (mask[below] && grid[below] === 0) {
          grid[below] = cell;
          grid[idx] = 0;
          continue;
        }

        // 2. Diagonal abrutschen (bevorzugt leicht Richtung Zentrum -> sauberer Trichter)
        const preferCenter = x < this.cx ? 1 : x > this.cx ? -1 : rng() < 0.5 ? 1 : -1;
        const d1 = preferCenter;
        const d2 = -preferCenter;

        const b1 = rowBelow + x + d1;
        const b2 = rowBelow + x + d2;
        const can1 = mask[b1] && grid[b1] === 0;
        const can2 = mask[b2] && grid[b2] === 0;

        if (can1 && (fastCascade || rng() < slipProb)) {
          grid[b1] = cell;
          grid[idx] = 0;
        } else if (can2 && (fastCascade || rng() < slipProb * 0.85)) {
          grid[b2] = cell;
          grid[idx] = 0;
        } else if (y < this.midY - 3 && rng() < 0.28) {
          // Sanfteres Böschungsgleiten (2:1) für natürlichen Schüttwinkel (~34°)
          const s1 = rowBelow + x + d1 * 2;
          const side1 = row + x + d1;
          if (x + d1 * 2 >= 2 && x + d1 * 2 < w - 2 && mask[s1] && grid[s1] === 0 && mask[side1] && grid[side1] === 0) {
            grid[s1] = cell;
            grid[idx] = 0;
          }
        }
      }
    }
  }

  /**
   * Zellulärer Automat für die untere Kammer:
   * Formt einen realistischen, natürlichen Sandkegel (~33° Schüttwinkel) mit Flanken-Lawinen.
   */
  _settleLowerChamber() {
    const w = this.w;
    const grid = this.grid;
    const mask = this.mask;
    const rng = this.rng;
    let highestY = this.h - 5;

    for (let y = this.h - 6; y >= this.midY; y--) {
      const x0 = this.leftBound[y];
      const x1 = this.rightBound[y];
      const leftToRight = ((this.frameCounter + y) & 1) === 0;
      const row = y * w;
      const rowBelow = (y + 1) * w;

      for (let i = 0; i <= x1 - x0; i++) {
        const x = leftToRight ? x0 + i : x1 - i;
        const idx = row + x;
        const cell = grid[idx];
        if (cell === 0) continue;

        if (y < highestY) highestY = y;

        // 1. Senkrecht fallen
        const below = rowBelow + x;
        if (mask[below] && grid[below] === 0) {
          grid[below] = cell;
          grid[idx] = 0;
          continue;
        }

        // 2. Diagonal abrutschen
        const d1 = rng() < 0.5 ? -1 : 1;
        const d2 = -d1;
        const b1 = rowBelow + x + d1;
        const b2 = rowBelow + x + d2;

        if (mask[b1] && grid[b1] === 0) {
          grid[b1] = cell;
          grid[idx] = 0;
          continue;
        }
        if (mask[b2] && grid[b2] === 0) {
          grid[b2] = cell;
          grid[idx] = 0;
          continue;
        }

        // 3. Flacherer Schüttwinkel (~32-35°): Wenn 2 Felder seitlich darunter frei sind
        if (rng() < 0.42) {
          const far1 = rowBelow + x + d1 * 2;
          const side1 = row + x + d1;
          if (
            x + d1 * 2 >= 2 &&
            x + d1 * 2 < w - 2 &&
            mask[far1] &&
            grid[far1] === 0 &&
            mask[side1] &&
            grid[side1] === 0
          ) {
            grid[far1] = cell;
            grid[idx] = 0;
          }
        }
      }
    }

    this.lowerApexY = highestY;
  }

  _updateSparks(dt) {
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.sparks.splice(i, 1);
        continue;
      }
      s.vy += 120 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
    }
  }

  _pickGrainColor() {
    const r = this.rng();
    if (r < 0.04) return 15; // glitzerndes Quarz-Highlight
    if (r < 0.09) return 13; // dunkles Mineral-Korn
    return 1 + Math.floor(this.rng() * 14);
  }
}

/**
 * Hochdetail-Canvas-Renderer für die Sanduhr:
 * - Vorgerenderte Retina-Layer für gedrechseltes Walnussholz, Messing & Glas-Reflexionen
 * - 60-FPS-Granulat-Darstellung mit 3D-Zylinderschattierung & Lichtbrechung
 * - Geschmeidige 180°-Umdrehen-Physik-Animation
 */
export class HourglassScene {
  constructor() {
    this.physics = new HourglassPhysics();

    this.width = 0;
    this.height = 0;
    this.dpr = 1;

    // Layout-Metriken in CSS-Pixeln
    this.layout = {
      cx: 0,
      cy: 0,
      glassW: 0,
      glassH: 0,
      frameW: 0,
      frameH: 0,
      capH: 0,
    };

    // Flip-Animation State
    this.flipActive = false;
    this.flipElapsed = 0;
    this.flipDuration = 0.78; // Sekunden
    this._onFlipComplete = null;

    // Offscreen-Canvas für blitzschnelle Sand-Pixel-Ausgabe
    this._sandCanvas = null;
    this._sandCtx = null;
    this._sandImageData = null;
    this._sandPixels32 = null;

    // Vorgerenderte statische Retina-Layer
    this._backLayer = null;
    this._frontGlassLayer = null;

    // Vorgerechnete Uint32-Farbpalette (ABGR little-endian für Canvas ImageData)
    this._palette32 = new Uint32Array(SAND_COLORS_RGB.length);
    for (let i = 1; i < SAND_COLORS_RGB.length; i++) {
      const [r, g, b] = SAND_COLORS_RGB[i];
      this._palette32[i] = (255 << 24) | (b << 16) | (g << 8) | r;
    }

    this._initSandCanvas();
  }

  _initSandCanvas() {
    if (typeof document === 'undefined') return;
    this._sandCanvas = document.createElement('canvas');
    this._sandCanvas.width = GRID_W;
    this._sandCanvas.height = GRID_H;
    this._sandCtx = this._sandCanvas.getContext('2d');
    this._sandImageData = this._sandCtx.createImageData(GRID_W, GRID_H);
    this._sandPixels32 = new Uint32Array(this._sandImageData.data.buffer);
  }

  resize(width, height, dpr) {
    this.width = width;
    this.height = height;
    this.dpr = dpr;

    // Harmonische Hochformat-Proportion mit Platz für Top-HUD und Bottom-Dock
    const safeTop = Math.max(115, height * 0.165);
    const safeBottom = Math.max(158, height * 0.215);
    const availH = Math.max(240, height - safeTop - safeBottom);
    const availW = width * 0.82;

    const glassH = Math.min(availH * 0.84, availW * 1.62, 470);
    const glassW = glassH * (GRID_W / GRID_H);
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
    this.flipActive = false;
    this.flipElapsed = 0;
    this._onFlipComplete = null;
    this.physics.resetFull();
  }

  /**
   * Startet die 180°-Umdrehen-Animation. Nach Abschluss der Drehung fällt der Sand
   * in die neue obere Kammer und `onReadyToRestart()` startet den Timer neu.
   * @param {() => void} onReadyToRestart
   */
  triggerFlip(onReadyToRestart) {
    if (this.flipActive) return;
    this.flipActive = true;
    this.flipElapsed = 0;
    this._onFlipComplete = onReadyToRestart;
  }

  /**
   * @param {number} dtSec
   * @param {{ elapsedMs: number, durationMs: number, isRunning: boolean }} timerState
   */
  update(dtSec, timerState) {
    if (this.flipActive) {
      this.flipElapsed += dtSec;
      if (this.flipElapsed >= this.flipDuration) {
        this.flipActive = false;
        this.flipElapsed = 0;
        this.physics.applyFlipGravity();
        if (typeof this._onFlipComplete === 'function') {
          const cb = this._onFlipComplete;
          this._onFlipComplete = null;
          cb();
        }
      }
      return;
    }

    this.physics.step(
      dtSec,
      timerState.elapsedMs,
      timerState.durationMs,
      timerState.isRunning,
      false
    );
  }

  /**
   * Rendert die komplette Sanduhr bei 60 FPS auf den Haupt-Canvas.
   * @param {CanvasRenderingContext2D} ctx
   */
  render(ctx) {
    const { cx, cy, glassW, glassH } = this.layout;
    if (!this._backLayer || !this._frontGlassLayer) return;

    // 1. Subtiler warmer OLED-Hintergrund-Lichtschein (stationär)
    const halo = ctx.createRadialGradient(cx, cy, glassW * 0.1, cx, cy, glassH * 0.78);
    halo.addColorStop(0, 'rgba(218, 165, 92, 0.085)');
    halo.addColorStop(0.55, 'rgba(130, 86, 40, 0.03)');
    halo.addColorStop(1, 'rgba(5, 5, 7, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, this.width, this.height);

    // 2. Weicher Bodenschatten unter der Sanduhr (verblasst leicht beim Drehen in der Luft)
    const flipRatio = this.flipActive ? Math.min(1, this.flipElapsed / this.flipDuration) : 0;
    const liftFactor = this.flipActive ? Math.sin(flipRatio * Math.PI) : 0;
    const shadowY = cy + this.layout.frameH * 0.5 + 14;
    const shadowRx = this.layout.frameW * (0.56 - liftFactor * 0.14);
    const shadowRy = 14 - liftFactor * 4;
    const shadowGrad = ctx.createRadialGradient(cx, shadowY, 4, cx, shadowY, shadowRx);
    shadowGrad.addColorStop(0, `rgba(0, 0, 0, ${0.72 - liftFactor * 0.35})`);
    shadowGrad.addColorStop(0.6, `rgba(0, 0, 0, ${0.32 - liftFactor * 0.16})`);
    shadowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.save();
    ctx.translate(cx, shadowY);
    ctx.scale(1, shadowRy / Math.max(1, shadowRx));
    ctx.beginPath();
    ctx.arc(0, 0, shadowRx, 0, Math.PI * 2);
    ctx.fillStyle = shadowGrad;
    ctx.fill();
    ctx.restore();

    // 3. Rotationstransformation für die 180°-Umdrehen-Animation
    ctx.save();
    ctx.translate(cx, cy);
    if (this.flipActive) {
      const angle = this._flipEaseAngle(flipRatio);
      const scale = 1 + Math.sin(flipRatio * Math.PI) * 0.045;
      ctx.scale(scale, scale);
      ctx.rotate(angle);
    }

    const layerW = this._backLayer.width / this.dpr;
    const layerH = this._backLayer.height / this.dpr;

    // 3a. Vorgerenderter Holz-/Messingrahmen + Glas-Rückwand
    ctx.drawImage(this._backLayer, -layerW * 0.5, -layerH * 0.5, layerW, layerH);

    // 3b. Dynamisches Sand-Granulat (geclippt exakt auf den Glaskolben-Innenraum)
    ctx.save();
    this._traceGlassPath(ctx, 0, 0, glassW, glassH, 0.992);
    ctx.clip();

    this._syncSandImageData();
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(this._sandCanvas, -glassW * 0.5, -glassH * 0.5, glassW, glassH);

    // Zylindrische 3D-Schattierung über der Sandmasse für räumliche Tiefe
    const sandShade = ctx.createLinearGradient(-glassW * 0.5, 0, glassW * 0.5, 0);
    sandShade.addColorStop(0, 'rgba(18, 10, 4, 0.42)');
    sandShade.addColorStop(0.24, 'rgba(255, 240, 210, 0.08)');
    sandShade.addColorStop(0.42, 'rgba(255, 248, 232, 0.12)');
    sandShade.addColorStop(0.75, 'rgba(30, 18, 6, 0.08)');
    sandShade.addColorStop(1, 'rgba(10, 6, 2, 0.52)');
    ctx.fillStyle = sandShade;
    ctx.fillRect(-glassW * 0.5, -glassH * 0.5, glassW, glassH);

    // Kontinuierlicher, hochauflösender Fallstrahl + Aufprall-Funken
    this._renderFallingStream(ctx, glassW, glassH);

    ctx.restore();

    // 3c. Vorgerenderte Glas-Vorderseite (Reflexionen, Lichtbrechungen, Glanzpunkte)
    ctx.drawImage(this._frontGlassLayer, -layerW * 0.5, -layerH * 0.5, layerW, layerH);

    ctx.restore();
  }

  /** Easing mit sanftem Einrasten bei 180°. */
  _flipEaseAngle(t) {
    // Sanfter Kubischer Anlauf + winziges physikalisches Feder-Überschwingen
    if (t < 0.84) {
      const k = t / 0.84;
      const eased = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      return eased * Math.PI * 1.022;
    }
    const s = (t - 0.84) / 0.16;
    const settle = 1.022 - 0.022 * (1 - Math.pow(1 - s, 2));
    return settle * Math.PI;
  }

  _syncSandImageData() {
    const grid = this.physics.grid;
    const pixels = this._sandPixels32;
    const pal = this._palette32;
    const len = grid.length;

    for (let i = 0; i < len; i++) {
      const c = grid[i];
      pixels[i] = c === 0 ? 0 : pal[c];
    }

    this._sandCtx.putImageData(this._sandImageData, 0, 0);
  }

  _renderFallingStream(ctx, glassW, glassH) {
    const falling = this.physics.falling;
    const sparks = this.physics.sparks;
    if (falling.length === 0 && sparks.length === 0) return;

    const sx = glassW / GRID_W;
    const sy = glassH / GRID_H;
    const ox = -glassW * 0.5;
    const oy = -glassH * 0.5;

    // Feiner goldener Kern-Lichtschimmer im Fallstrahl bei aktiver Strömung
    if (falling.length >= 2) {
      const streamTop = oy + MID_Y * sy;
      const streamBot = oy + Math.min(GRID_H - 5, this.physics.lowerApexY + 1) * sy;
      const streamGrad = ctx.createLinearGradient(0, streamTop, 0, streamBot);
      streamGrad.addColorStop(0, 'rgba(248, 224, 174, 0.55)');
      streamGrad.addColorStop(0.5, 'rgba(232, 195, 130, 0.32)');
      streamGrad.addColorStop(1, 'rgba(248, 224, 174, 0.45)');
      ctx.strokeStyle = streamGrad;
      ctx.lineWidth = Math.max(1.2, sx * 1.15);
      ctx.beginPath();
      ctx.moveTo(0, streamTop);
      ctx.lineTo(0, streamBot);
      ctx.stroke();
    }

    // Einzelne fallende Sandkörner mit leichter Bewegungsunschärfe
    for (let i = 0; i < falling.length; i++) {
      const p = falling[i];
      const px = ox + p.x * sx;
      const py = oy + p.y * sy;
      const [r, g, b] = SAND_COLORS_RGB[p.colorIdx];
      const streak = Math.min(7, Math.max(1.8, p.vy * 0.015 * sy));

      ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.92)`;
      ctx.lineWidth = Math.max(1.25, sx * 0.95);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(px, py - streak * 0.6);
      ctx.lineTo(px, py + streak * 0.4);
      ctx.stroke();
    }

    // Zarte Aufprall-Partikel an der Kegelspitze
    for (let i = 0; i < sparks.length; i++) {
      const s = sparks[i];
      const alpha = Math.max(0, s.life / s.maxLife) * 0.85;
      const [r, g, b] = SAND_COLORS_RGB[s.colorIdx];
      ctx.fillStyle = `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(ox + s.x * sx, oy + s.y * sy, Math.max(0.9, sx * 0.55), 0, Math.PI * 2);
      ctx.fill();
    }
  }

  /** Erstellt die hochdetaillierten statischen Offscreen-Layer (Holz, Messing, Glas). */
  _rebuildStaticLayers() {
    if (typeof document === 'undefined') return;
    const { glassW, glassH, frameW, frameH, capH } = this.layout;
    const pad = 28;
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
    this._drawWoodAndBrassCap(bCtx, -glassH * 0.5, frameW, capH, -1); // oberer Sockel
    this._drawWoodAndBrassCap(bCtx, glassH * 0.5, frameW, capH, 1);   // unterer Sockel

    this._frontGlassLayer = document.createElement('canvas');
    this._frontGlassLayer.width = canvasW;
    this._frontGlassLayer.height = canvasH;
    const fCtx = this._frontGlassLayer.getContext('2d');
    fCtx.scale(this.dpr, this.dpr);
    fCtx.translate((frameW + pad * 2) * 0.5, (frameH + pad * 2) * 0.5);

    this._drawGlassFrontReflections(fCtx, glassW, glassH);
  }

  /** Zeichnet die gedrechselten seitlichen Messing-Stützsäulen. */
  _drawSidePillars(ctx, glassW, glassH, frameW) {
    const pillarX = frameW * 0.435;
    const pillarW = Math.max(5.5, glassW * 0.036);
    const topY = -glassH * 0.5;
    const botY = glassH * 0.5;

    for (const side of [-1, 1]) {
      const px = side * pillarX;

      // Zylindrischer Messing-Schaft
      const grad = ctx.createLinearGradient(px - pillarW * 0.5, 0, px + pillarW * 0.5, 0);
      grad.addColorStop(0, '#362411');
      grad.addColorStop(0.25, '#a77c3e');
      grad.addColorStop(0.45, '#f2d398');
      grad.addColorStop(0.7, '#7e5926');
      grad.addColorStop(1, '#22160a');

      ctx.fillStyle = grad;
      ctx.fillRect(px - pillarW * 0.5, topY - 4, pillarW, glassH + 8);

      // Gedrechselte Messing-Zierringe (oben, Mitte, unten)
      const ringYs = [topY + 12, -12, 0, 12, botY - 12];
      for (const ry of ringYs) {
        const isCenter = ry === 0;
        const rw = pillarW * (isCenter ? 2.15 : 1.7);
        const rh = isCenter ? 8 : 5.5;
        const rGrad = ctx.createLinearGradient(px - rw * 0.5, 0, px + rw * 0.5, 0);
        rGrad.addColorStop(0, '#2a1b0d');
        rGrad.addColorStop(0.3, '#c89b55');
        rGrad.addColorStop(0.5, '#fff0c8');
        rGrad.addColorStop(0.78, '#7a5422');
        rGrad.addColorStop(1, '#1e1308');

        ctx.fillStyle = rGrad;
        ctx.beginPath();
        ctx.roundRect(px - rw * 0.5, ry - rh * 0.5, rw, rh, rh * 0.5);
        ctx.fill();
      }
    }
  }

  /** Zeichnet die gedrechselten Nussbaum-Holzsockel mit gebürstetem Messing-Kragen. */
  _drawWoodAndBrassCap(ctx, innerY, frameW, capH, dir) {
    // dir = -1 (oben), +1 (unten)
    ctx.save();
    ctx.scale(1, dir);
    const y0 = innerY * dir; // positiver Startpunkt ab Glaskante nach außen

    // 1. Messing-Kragen direkt am Glas
    const collarW = frameW * 0.78;
    const collarH = capH * 0.28;
    const brassGrad = ctx.createLinearGradient(-collarW * 0.5, 0, collarW * 0.5, 0);
    brassGrad.addColorStop(0, '#30200f');
    brassGrad.addColorStop(0.18, '#8f6730');
    brassGrad.addColorStop(0.36, '#ebca89');
    brassGrad.addColorStop(0.48, '#fff2cf');
    brassGrad.addColorStop(0.68, '#9a7034');
    brassGrad.addColorStop(0.88, '#4e3518');
    brassGrad.addColorStop(1, '#201408');

    ctx.fillStyle = brassGrad;
    ctx.beginPath();
    ctx.roundRect(-collarW * 0.5, y0 - 2, collarW, collarH + 2, 4);
    ctx.fill();

    // 2. Gedrechselte innere Holzstufe
    const step1W = frameW * 0.94;
    const step1H = capH * 0.34;
    const step1Y = y0 + collarH - 1;
    this._fillWoodRect(ctx, -step1W * 0.5, step1Y, step1W, step1H, 5);

    // 3. Breite Haupt-Sockelplatte (Walnussholz)
    const baseW = frameW * 1.04;
    const baseH = capH * 0.52;
    const baseY = step1Y + step1H - 2;
    this._fillWoodRect(ctx, -baseW * 0.5, baseY, baseW, baseH, 7);

    // Feine Messing-Zierlinie auf der Hauptplatte
    ctx.fillStyle = brassGrad;
    ctx.fillRect(-baseW * 0.46, baseY + baseH * 0.44, baseW * 0.92, 1.5);

    // Zarter Glanzrand oben auf der Kante
    ctx.strokeStyle = 'rgba(255, 226, 178, 0.22)';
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

    // Zylindrischer Walnuss-Grundverlauf
    const woodGrad = ctx.createLinearGradient(x, 0, x + w, 0);
    woodGrad.addColorStop(0, '#1b0f08');
    woodGrad.addColorStop(0.16, '#432514');
    woodGrad.addColorStop(0.35, '#6b3d22');
    woodGrad.addColorStop(0.47, '#7e4a2b');
    woodGrad.addColorStop(0.66, '#4d2b17');
    woodGrad.addColorStop(0.86, '#2a160c');
    woodGrad.addColorStop(1, '#120905');
    ctx.fillStyle = woodGrad;
    ctx.fillRect(x, y, w, h);

    // Vertikale Abschattung für gedrechselte Rundung
    const bevelGrad = ctx.createLinearGradient(0, y, 0, y + h);
    bevelGrad.addColorStop(0, 'rgba(255, 218, 172, 0.16)');
    bevelGrad.addColorStop(0.35, 'rgba(0, 0, 0, 0)');
    bevelGrad.addColorStop(1, 'rgba(0, 0, 0, 0.45)');
    ctx.fillStyle = bevelGrad;
    ctx.fillRect(x, y, w, h);

    // Prozedurale feine Holzmaserung
    ctx.strokeStyle = 'rgba(22, 10, 4, 0.28)';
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

  /** Zeichnet die leicht rauchige Kristallglas-Rückseite. */
  _drawGlassBack(ctx, glassW, glassH) {
    ctx.save();
    this._traceGlassPath(ctx, 0, 0, glassW, glassH, 1.0);

    const glassFill = ctx.createLinearGradient(-glassW * 0.5, 0, glassW * 0.5, 0);
    glassFill.addColorStop(0, 'rgba(255, 240, 215, 0.08)');
    glassFill.addColorStop(0.25, 'rgba(220, 235, 255, 0.03)');
    glassFill.addColorStop(0.5, 'rgba(15, 18, 24, 0.18)');
    glassFill.addColorStop(0.8, 'rgba(220, 235, 255, 0.035)');
    glassFill.addColorStop(1, 'rgba(255, 240, 215, 0.09)');

    ctx.fillStyle = glassFill;
    ctx.fill();
    ctx.restore();
  }

  /** Zeichnet Glas-Reflexionen, Lichtbrechungen, Glanzpunkte & Kristallkanten. */
  _drawGlassFrontReflections(ctx, glassW, glassH) {
    ctx.save();

    // 1. Äußere & innere Glas-Kontur (Fresnel-Lichtbrechung)
    this._traceGlassPath(ctx, 0, 0, glassW, glassH, 1.0);
    const rimGrad = ctx.createLinearGradient(-glassW * 0.5, -glassH * 0.5, glassW * 0.5, glassH * 0.5);
    rimGrad.addColorStop(0, 'rgba(255, 245, 228, 0.42)');
    rimGrad.addColorStop(0.3, 'rgba(215, 232, 255, 0.18)');
    rimGrad.addColorStop(0.5, 'rgba(255, 236, 200, 0.34)');
    rimGrad.addColorStop(0.75, 'rgba(200, 220, 255, 0.14)');
    rimGrad.addColorStop(1, 'rgba(255, 240, 214, 0.36)');
    ctx.strokeStyle = rimGrad;
    ctx.lineWidth = 1.65;
    ctx.stroke();

    // 2. Geschwungene Studio-Lichtreflexe links & rechts entlang beider Kolben
    ctx.clip();

    for (const sign of [-1, 1]) {
      // Linker breiter Softbox-Reflex (warm-weiß)
      this._drawCurvedHighlight(ctx, glassW, glassH, sign, -1, 0.72, 0.87, 'rgba(255, 250, 240, 0.25)', 'rgba(255, 250, 240, 0.0)');
      // Feiner scharfer Glanzstreifen ganz außen links
      this._drawCurvedHighlight(ctx, glassW, glassH, sign, -1, 0.89, 0.94, 'rgba(255, 255, 255, 0.42)', 'rgba(255, 255, 255, 0.06)');
      // Subtiler kühler Gegenreflex auf der rechten Glasflanke
      this._drawCurvedHighlight(ctx, glassW, glassH, sign, 1, 0.82, 0.92, 'rgba(210, 230, 255, 0.14)', 'rgba(210, 230, 255, 0.0)');
    }

    // 3. Lichtbrechungs-Glanz am engen Glashals
    const neckGlow = ctx.createRadialGradient(0, 0, 1, 0, 0, glassW * 0.16);
    neckGlow.addColorStop(0, 'rgba(255, 248, 230, 0.24)');
    neckGlow.addColorStop(0.5, 'rgba(255, 236, 200, 0.08)');
    neckGlow.addColorStop(1, 'rgba(255, 236, 200, 0)');
    ctx.fillStyle = neckGlow;
    ctx.fillRect(-glassW * 0.2, -glassH * 0.08, glassW * 0.4, glassH * 0.16);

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

  /** Zeichnet den exakten symmetrischen Glaskolben-Pfad aus der analytischen Wandfunktion. */
  _traceGlassPath(ctx, cx, cy, glassW, glassH, scaleX = 1.0) {
    const samples = 48;
    const halfH = glassH * 0.5;

    ctx.beginPath();
    // Rechte Kontur von oben nach unten
    for (let i = 0; i <= samples * 2; i++) {
      const v = -1 + (2 * i) / (samples * 2); // -1 (oben) bis +1 (unten)
      const hw = hourglassHalfWidthNorm(Math.abs(v)) * glassW * scaleX;
      const x = cx + hw;
      const y = cy + v * halfH;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    // Linke Kontur von unten nach oben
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
