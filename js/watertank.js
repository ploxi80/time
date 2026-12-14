/**
 * Modus 7: Wassertank mit Papierboot
 * - Doppelwandiger Glasbehälter mit seitlicher Messskala, Messing-Fassung & Boden-Ablassventil
 * - Lebendiges türkis-blaues Wasser mit Oberflächenwellen, Unterwasser-Kaustiken, Luftblasen & Auslaufstrahl
 * - Detailreiches Origami-Papierboot schwimmt & schaukelt auf den Wellen (inkl. Handy-Neigung)
 *   und setzt exakt bei 00:00 sanft auf dem nassen Glasboden auf
 */

function createRng(seed = 0x5ea2026) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Headless-fähige Physik-Engine für Wasserstand, Wellen, Boot-Auftrieb & Ventil-Auslauf.
 */
export class WaterTankPhysics {
  constructor(seed = 20261214) {
    this.rng = createRng(seed);
    this.reset();
  }

  reset() {
    this.time = 0;
    this.progress = 0;
    this.waterLevel = 1.0; // 1.0 = voll, exakt 0.0 bei 00:00
    this.valveOpen = false;
    this.empty = false;

    // Boot-Physik (Schwimmen, Schaukeln, sanftes Aufsetzen bei 00:00)
    this.boatX = 0;      // normiert [-0.35 .. +0.35] innerhalb des Tanks
    this.boatVelX = 0;
    this.boatAngle = 0;
    this.boatAngVel = 0;
    this.boatGrounded = false;

    // Optionale Handy-Neigung (lässt Wasser & Boot leicht mitschwappen)
    this.tiltTarget = 0;
    this.tiltSmooth = 0;

    // Partikel: Unterwasser-Bläschen & auslaufende Wassertropfen am Bodenventil
    this.bubbles = [];
    this.drainDrops = [];
    this._bubbleAcc = 0;
    this._drainAcc = 0;
  }

  setTiltGamma(gammaDeg) {
    if (!Number.isFinite(gammaDeg)) return;
    const clamped = Math.max(-40, Math.min(40, gammaDeg));
    this.tiltTarget = clamped / 40;
  }

  /** Berechnet lokale Wellenhöhe (normiert) an Position xNorm in [-1..1]. */
  getWaveOffset(xNorm) {
    const calmFactor = Math.min(1, this.waterLevel * 5); // kurz vor Boden beruhigen sich Wellen
    const activeAmp = (this.valveOpen ? 1.0 : 0.45) * calmFactor;
    const w1 = Math.sin(xNorm * 3.2 + this.time * 2.4) * 0.014 * activeAmp;
    const w2 = Math.cos(xNorm * 5.6 - this.time * 3.5) * 0.006 * activeAmp;
    const slosh = xNorm * this.tiltSmooth * 0.085 * calmFactor;
    return w1 + w2 + slosh;
  }

  /** Lokale Wellenschräge für realistisches Boots-Schaukeln. */
  getWaveSlope(xNorm) {
    const eps = 0.04;
    return (this.getWaveOffset(xNorm + eps) - this.getWaveOffset(xNorm - eps)) / (2 * eps);
  }

  step(dtSec, elapsedMs, durationMs, isRunning) {
    const dt = Math.min(0.05, Math.max(0.001, dtSec));
    this.time += dt;

    const safeDur = Math.max(1000, durationMs);
    const progress = Math.max(0, Math.min(1, elapsedMs / safeDur));
    this.progress = progress;

    // 1. Exakter Wasserstand synchron zu progress (1.0 -> exakt 0.0 bei 00:00)
    this.waterLevel = Math.max(0, 1 - progress);
    this.empty = progress >= 1.0;
    this.valveOpen = Boolean(isRunning && !this.empty);

    // Neigung weich filtern
    this.tiltSmooth += (this.tiltTarget - this.tiltSmooth) * Math.min(1, dt * 4.2);

    // 2. Papierboot-Auftrieb & Schaukel-Physik
    if (this.waterLevel <= 0.025) {
      this.boatGrounded = true;
      // Setzt sanft leicht schief auf dem feuchten Glasboden auf
      const restAngle = 0.14;
      this.boatAngle += (restAngle - this.boatAngle) * Math.min(1, dt * 6);
      this.boatVelX *= Math.exp(-dt * 8);
      this.boatX += this.boatVelX * dt;
    } else {
      this.boatGrounded = false;
      const slope = this.getWaveSlope(this.boatX);
      const targetAngle = Math.atan(slope * 1.8) + Math.sin(this.time * 1.9) * 0.045;
      // Feder-Dämpfer für geschmeidiges Schaukeln
      this.boatAngVel += ((targetAngle - this.boatAngle) * 18 - this.boatAngVel * 4.2) * dt;
      this.boatAngle += this.boatAngVel * dt;

      // Sanftes seitliches Driften durch Wellen & Neigung (bleibt sauber im Tank!)
      const driftForce = this.tiltSmooth * 0.32 + Math.sin(this.time * 0.85) * 0.05 - this.boatX * 0.9;
      this.boatVelX += (driftForce - this.boatVelX * 2.4) * dt;
      this.boatX = Math.max(-0.34, Math.min(0.34, this.boatX + this.boatVelX * dt));
    }

    // 3. Feine Unterwasser-Luftbläschen (steigen nach oben bis zur Wasseroberfläche)
    if (this.waterLevel > 0.08) {
      const bubbleRate = this.valveOpen ? 8 : 2.5;
      this._bubbleAcc += dt * bubbleRate;
      while (this._bubbleAcc >= 1) {
        this._bubbleAcc -= 1;
        if (this.bubbles.length < 28) {
          this.bubbles.push({
            x: (this.rng() - 0.5) * 1.65, // [-0.82 .. +0.82]
            y: this.rng() * 0.12,         // 0 = Boden, 1 = volle Tankhöhe
            vy: 0.16 + this.rng() * 0.18,
            r: 1.2 + this.rng() * 2.4,
            phase: this.rng() * Math.PI * 2,
          });
        }
      }
    }

    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const b = this.bubbles[i];
      b.y += b.vy * dt;
      b.x += Math.sin(this.time * 4 + b.phase) * 0.05 * dt;
      if (b.y >= this.waterLevel - 0.015) {
        this.bubbles.splice(i, 1);
      }
    }

    // 4. Auslaufende Wassertropfen aus dem Bodenventil
    if (this.valveOpen) {
      this._drainAcc += dt * 36;
      while (this._drainAcc >= 1) {
        this._drainAcc -= 1;
        if (this.drainDrops.length < 40) {
          this.drainDrops.push({
            x: (this.rng() - 0.5) * 2.4,
            y: 0,
            vx: (this.rng() - 0.5) * 8,
            vy: 85 + this.rng() * 45,
            r: 1.4 + this.rng() * 1.3,
            life: 0.55 + this.rng() * 0.25,
            maxLife: 0.8,
          });
        }
      }
    } else if (this.empty && this.drainDrops.length === 0 && this.progress === 1.0 && isRunning) {
      // Letzter Tropfen
      this.drainDrops.push({ x: 0, y: 0, vx: 0, vy: 50, r: 2.3, life: 0.7, maxLife: 0.7 });
    }

    for (let i = this.drainDrops.length - 1; i >= 0; i--) {
      const d = this.drainDrops[i];
      d.life -= dt;
      if (d.life <= 0) {
        this.drainDrops.splice(i, 1);
        continue;
      }
      d.vy += 420 * dt;
      d.x += d.vx * dt;
      d.y += d.vy * dt;
    }
  }
}

/**
 * Hochdetail-Canvas-Renderer für den Wassertank mit schaukelndem Origami-Papierboot.
 */
export class WaterTankScene {
  constructor() {
    this.physics = new WaterTankPhysics();
    this.width = 0;
    this.height = 0;
    this.dpr = 1;

    this.layout = {
      cx: 0,
      tankX: 0,
      tankY: 0,
      tankW: 0,
      tankH: 0,
      valveY: 0,
    };
  }

  setTiltGamma(gammaDeg) {
    this.physics.setTiltGamma(gammaDeg);
  }

  resize(width, height, dpr) {
    this.width = width;
    this.height = height;
    this.dpr = dpr;

    const safeTop = Math.max(134, height * 0.18);
    const safeBottom = Math.max(152, height * 0.2);
    const availH = Math.max(220, height - safeTop - safeBottom);

    const tankH = Math.min(availH * 0.84, 385);
    const tankW = Math.min(width * 0.64, tankH * 0.68, 250);
    const cx = width * 0.5;
    const tankX = cx - tankW * 0.5;
    const tankY = safeTop + (availH - tankH) * 0.36;
    const valveY = tankY + tankH;

    this.layout = {
      cx,
      tankX,
      tankY,
      tankW,
      tankH,
      valveY,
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
    const { cx, tankX, tankY, tankW, tankH, valveY } = this.layout;
    if (tankW <= 0) return;

    const innerPad = 5;
    const inX = tankX + innerPad;
    const inY = tankY + innerPad;
    const inW = tankW - innerPad * 2;
    const inH = tankH - innerPad * 2;
    const maxFillH = inH * 0.86;
    const floorY = inY + inH;
    const waterBaseY = floorY - p.waterLevel * maxFillH;

    // 1. Kühle türkis-marine OLED-Hintergrund-Atmosphäre
    const halo = ctx.createRadialGradient(cx, tankY + tankH * 0.55, tankW * 0.15, cx, tankY + tankH * 0.55, tankH * 0.9);
    halo.addColorStop(0, 'rgba(62, 184, 212, 0.12)');
    halo.addColorStop(0.55, 'rgba(18, 72, 102, 0.04)');
    halo.addColorStop(1, 'rgba(5, 5, 7, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, this.width, this.height);

    // 2. Auslaufender Wasserstrahl & Tropfen unter dem Bodenventil
    this._renderDrainStream(ctx, cx, valveY + 18);

    // 3. Messing-Ablassventil am Tankboden
    this._renderBrassValve(ctx, cx, valveY, p.valveOpen);

    // 4. Glasbehälter-Rückwand
    this._renderTankBack(ctx, tankX, tankY, tankW, tankH);

    // 5. Inneres des Tanks (geclippt auf Innenraum): Wasser, Kaustiken, Bläschen & Papierboot!
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(inX, inY, inW, inH, 10);
    ctx.clip();

    // 5a. Hintere Wellenkante (3D-Tiefe der Wasseroberfläche)
    if (p.waterLevel > 0.003) {
      this._renderBackWaterSurface(ctx, inX, inW, waterBaseY, floorY, maxFillH);
    }

    // 5b. Origami-Papierboot (sitzt exakt auf der Wasseroberfläche bzw. am Glasboden bei 00:00)
    const boatPxX = cx + p.boatX * (inW * 0.5);
    const waveAtBoat = p.waterLevel > 0.01 ? p.getWaveOffset(p.boatX) * maxFillH : 0;
    const boatY = p.boatGrounded ? floorY - 3 : waterBaseY + waveAtBoat;
    this._renderOrigamiBoat(ctx, boatPxX, boatY, Math.min(62, inW * 0.28), p.boatAngle, p.waterLevel > 0.03);

    // 5c. Vorderes transluzentes Wasservolumen + Kaustiken + Luftblasen + Ablauf-Strudel
    if (p.waterLevel > 0.002) {
      this._renderWaterVolume(ctx, inX, inW, waterBaseY, floorY, maxFillH);
    }

    ctx.restore();

    // 6. Doppelwandiges Kristallglas, Messskala, Studio-Reflexionen & Messing-Deckelrahmen
    this._renderTankFrontGlass(ctx, tankX, tankY, tankW, tankH, inY + inH - maxFillH, floorY);
  }

  _renderTankBack(ctx, x, y, w, h) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 14);
    const backGrad = ctx.createLinearGradient(x, 0, x + w, 0);
    backGrad.addColorStop(0, 'rgba(180, 232, 248, 0.09)');
    backGrad.addColorStop(0.25, 'rgba(20, 34, 46, 0.24)');
    backGrad.addColorStop(0.5, 'rgba(10, 18, 26, 0.34)');
    backGrad.addColorStop(0.78, 'rgba(20, 34, 46, 0.22)');
    backGrad.addColorStop(1, 'rgba(180, 232, 248, 0.1)');
    ctx.fillStyle = backGrad;
    ctx.fill();
    ctx.restore();
  }

  _renderBackWaterSurface(ctx, inX, inW, waterBaseY, floorY, maxFillH) {
    const p = this.physics;
    const samples = 36;
    const perspectiveOffset = 7;

    ctx.save();
    ctx.beginPath();
    for (let i = 0; i <= samples; i++) {
      const f = i / samples;
      const xn = -1 + f * 2;
      const px = inX + f * inW;
      const py = Math.min(floorY, waterBaseY - perspectiveOffset + p.getWaveOffset(-xn) * maxFillH * 0.75);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.lineTo(inX + inW, floorY + 2);
    ctx.lineTo(inX, floorY + 2);
    ctx.closePath();

    const backWaterGrad = ctx.createLinearGradient(0, waterBaseY - 10, 0, floorY);
    backWaterGrad.addColorStop(0, 'rgba(78, 198, 224, 0.38)');
    backWaterGrad.addColorStop(0.4, 'rgba(26, 118, 152, 0.45)');
    backWaterGrad.addColorStop(1, 'rgba(10, 48, 72, 0.65)');
    ctx.fillStyle = backWaterGrad;
    ctx.fill();
    ctx.restore();
  }

  _renderWaterVolume(ctx, inX, inW, waterBaseY, floorY, maxFillH) {
    const p = this.physics;
    const samples = 40;

    // 1. Vordere animierte Wellenkontur
    ctx.save();
    ctx.beginPath();
    for (let i = 0; i <= samples; i++) {
      const f = i / samples;
      const xn = -1 + f * 2;
      const px = inX + f * inW;
      const py = Math.min(floorY, waterBaseY + p.getWaveOffset(xn) * maxFillH);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.lineTo(inX + inW, floorY + 2);
    ctx.lineTo(inX, floorY + 2);
    ctx.closePath();

    const waterGrad = ctx.createLinearGradient(0, waterBaseY, 0, floorY);
    waterGrad.addColorStop(0, 'rgba(102, 218, 240, 0.62)');
    waterGrad.addColorStop(0.22, 'rgba(38, 156, 192, 0.56)');
    waterGrad.addColorStop(0.68, 'rgba(18, 92, 128, 0.66)');
    waterGrad.addColorStop(1, 'rgba(9, 44, 68, 0.8)');
    ctx.fillStyle = waterGrad;
    ctx.fill();

    // 2. Unterwasser-Kaustik-Lichtstrahlen & Luftbläschen (geclippt auf das Wasser)
    ctx.save();
    ctx.clip();

    // Zarte schräge Unterwasser-Lichtbänder
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < 4; i++) {
      const rayX = inX + inW * (0.16 + i * 0.22) + Math.sin(p.time * 0.9 + i * 1.6) * 10;
      const rayGrad = ctx.createLinearGradient(rayX, waterBaseY, rayX + 18, floorY);
      rayGrad.addColorStop(0, 'rgba(175, 242, 255, 0.14)');
      rayGrad.addColorStop(0.6, 'rgba(110, 212, 238, 0.05)');
      rayGrad.addColorStop(1, 'rgba(80, 180, 220, 0)');
      ctx.fillStyle = rayGrad;
      ctx.beginPath();
      ctx.moveTo(rayX - 8, waterBaseY - 4);
      ctx.lineTo(rayX + 10, waterBaseY - 4);
      ctx.lineTo(rayX + 28, floorY + 2);
      ctx.lineTo(rayX + 4, floorY + 2);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';

    // Aufsteigende Luftbläschen
    for (let i = 0; i < p.bubbles.length; i++) {
      const b = p.bubbles[i];
      const bx = inX + inW * (0.5 + b.x * 0.5);
      const by = floorY - b.y * maxFillH;
      ctx.strokeStyle = 'rgba(218, 250, 255, 0.52)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.arc(bx, by, b.r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
      ctx.beginPath();
      ctx.arc(bx - b.r * 0.3, by - b.r * 0.3, b.r * 0.3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Kleiner Ablauf-Strudel direkt über dem Bodenventil beim Entleeren
    if (p.valveOpen && p.waterLevel > 0.03) {
      const vortexH = Math.min(26, p.waterLevel * maxFillH * 0.4);
      const vx = inX + inW * 0.5;
      const vortexGrad = ctx.createLinearGradient(vx, floorY - vortexH, vx, floorY);
      vortexGrad.addColorStop(0, 'rgba(205, 248, 255, 0)');
      vortexGrad.addColorStop(1, 'rgba(205, 248, 255, 0.32)');
      ctx.strokeStyle = vortexGrad;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(vx - 5, floorY - vortexH);
      ctx.quadraticCurveTo(vx + Math.sin(p.time * 12) * 2.5, floorY - vortexH * 0.5, vx, floorY);
      ctx.moveTo(vx + 5, floorY - vortexH);
      ctx.quadraticCurveTo(vx - Math.sin(p.time * 12) * 2.5, floorY - vortexH * 0.5, vx, floorY);
      ctx.stroke();
    }

    ctx.restore();

    // 3. Scharfe glitzernde Meniskus-Oberflächenkante
    ctx.beginPath();
    for (let i = 0; i <= samples; i++) {
      const f = i / samples;
      const xn = -1 + f * 2;
      const px = inX + f * inW;
      const py = Math.min(floorY, waterBaseY + p.getWaveOffset(xn) * maxFillH);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.strokeStyle = 'rgba(225, 252, 255, 0.78)';
    ctx.lineWidth = 2.0;
    ctx.stroke();

    ctx.restore();
  }

  /** Zeichnet das gefaltete weiße Origami-Papierboot mit Faltkanten & Wasser-Spiegelung. */
  _renderOrigamiBoat(ctx, x, y, size, angle, hasWater) {
    const hw = size * 0.62;
    const hullH = size * 0.28;
    const sailH = size * 0.52;

    ctx.save();
    ctx.translate(x, y + 1.5);
    ctx.rotate(angle);

    // 1. Sanfte Spiegelung im Wasser unter dem Boot
    if (hasWater) {
      ctx.save();
      ctx.globalAlpha = 0.22;
      ctx.scale(1, -0.55);
      ctx.fillStyle = '#c8f2ff';
      ctx.beginPath();
      ctx.moveTo(-hw, -hullH * 0.4);
      ctx.lineTo(hw, -hullH * 0.4);
      ctx.lineTo(hw * 0.58, 2);
      ctx.lineTo(-hw * 0.58, 2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }

    // 2. Linke Segel-Dreiecksfläche (sonnenbeschienenes Papier-Weiß)
    ctx.beginPath();
    ctx.moveTo(0, -hullH - sailH);
    ctx.lineTo(-hw * 0.44, -hullH * 0.55);
    ctx.lineTo(0, -hullH * 0.35);
    ctx.closePath();
    ctx.fillStyle = '#fbf6ec';
    ctx.fill();

    // 3. Rechte Segel-Dreiecksfläche (kühlerer Papier-Schatten)
    ctx.beginPath();
    ctx.moveTo(0, -hullH - sailH);
    ctx.lineTo(hw * 0.44, -hullH * 0.55);
    ctx.lineTo(0, -hullH * 0.35);
    ctx.closePath();
    ctx.fillStyle = '#d7cfc0';
    ctx.fill();

    // 4. Hintere Innenfalte des Rumpfs
    ctx.beginPath();
    ctx.moveTo(-hw * 0.78, -hullH * 0.72);
    ctx.lineTo(hw * 0.78, -hullH * 0.72);
    ctx.lineTo(0, -hullH * 0.15);
    ctx.closePath();
    ctx.fillStyle = '#b9b1a2';
    ctx.fill();

    // 5. Linke Bug-Faltfläche (hell)
    ctx.beginPath();
    ctx.moveTo(-hw, -hullH * 0.82);
    ctx.lineTo(0, -hullH * 0.28);
    ctx.lineTo(0, 2);
    ctx.lineTo(-hw * 0.62, 2);
    ctx.closePath();
    ctx.fillStyle = '#f4eee2';
    ctx.fill();

    // 6. Rechte Heck-Faltfläche (leicht schattiert)
    ctx.beginPath();
    ctx.moveTo(hw, -hullH * 0.82);
    ctx.lineTo(0, -hullH * 0.28);
    ctx.lineTo(0, 2);
    ctx.lineTo(hw * 0.62, 2);
    ctx.closePath();
    ctx.fillStyle = '#dfd6c5';
    ctx.fill();

    // 7. Scharfe Origami-Faltkanten
    ctx.strokeStyle = 'rgba(72, 66, 58, 0.34)';
    ctx.lineWidth = 0.9;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -hullH - sailH);
    ctx.lineTo(0, 2);
    ctx.moveTo(-hw, -hullH * 0.82);
    ctx.lineTo(-hw * 0.62, 2);
    ctx.lineTo(hw * 0.62, 2);
    ctx.lineTo(hw, -hullH * 0.82);
    ctx.lineTo(0, -hullH * 0.28);
    ctx.closePath();
    ctx.stroke();

    ctx.restore();
  }

  _renderBrassValve(ctx, cx, valveY, isOpen) {
    ctx.save();
    ctx.translate(cx, valveY);

    // Messing-Flansch & Auslaufrohr
    const brass = ctx.createLinearGradient(-12, 0, 12, 0);
    brass.addColorStop(0, '#36230f');
    brass.addColorStop(0.32, '#c89b52');
    brass.addColorStop(0.5, '#f8dfa6');
    brass.addColorStop(0.75, '#7e5822');
    brass.addColorStop(1, '#241608');

    ctx.fillStyle = brass;
    ctx.beginPath();
    ctx.roundRect(-14, -2, 28, 8, 3);
    ctx.fill();

    ctx.beginPath();
    ctx.roundRect(-5, 5, 10, 14, 3);
    ctx.fill();

    // Kleines seitliches Ventil-Handrad (dreht sich je nach offen/geschlossen!)
    ctx.fillStyle = '#8d642b';
    ctx.fillRect(4, 8, 12, 3.2);
    ctx.fillStyle = isOpen ? '#e6ba78' : '#7a5d3b';
    ctx.beginPath();
    ctx.roundRect(14, isOpen ? 4 : 7.5, 4, isOpen ? 11 : 4.2, 2);
    ctx.fill();

    ctx.restore();
  }

  _renderDrainStream(ctx, cx, spoutY) {
    const p = this.physics;

    // 1. Klarer, glitzernder Auslauf-Wasserstrahl solange Ventil offen
    if (p.valveOpen && p.waterLevel > 0.005) {
      const streamLen = Math.min(82, this.height - spoutY - 8);
      if (streamLen > 6) {
        const grad = ctx.createLinearGradient(0, spoutY, 0, spoutY + streamLen);
        grad.addColorStop(0, 'rgba(182, 242, 255, 0.88)');
        grad.addColorStop(0.45, 'rgba(92, 206, 236, 0.56)');
        grad.addColorStop(1, 'rgba(62, 168, 210, 0)');
        ctx.strokeStyle = grad;
        ctx.lineWidth = 3.0;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(cx, spoutY);
        ctx.lineTo(cx + Math.sin(p.time * 18) * 0.7, spoutY + streamLen);
        ctx.stroke();
      }
    }

    // 2. Einzelne glitzernde Wassertropfen im Auslauf
    for (let i = 0; i < p.drainDrops.length; i++) {
      const d = p.drainDrops[i];
      const alpha = Math.max(0, d.life / d.maxLife) * 0.82;
      ctx.fillStyle = `rgba(196, 246, 255, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.ellipse(cx + d.x, spoutY + d.y, d.r * 0.72, d.r * 1.4, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _renderTankFrontGlass(ctx, x, y, w, h, topMarkY, botMarkY) {
    ctx.save();

    // 1. Seitliche weiße Messskala (25 / 50 / 75 / 100 %)
    ctx.strokeStyle = 'rgba(225, 246, 255, 0.34)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 10; i++) {
      const my = botMarkY - ((botMarkY - topMarkY) * i) / 10;
      const tickLen = i % 5 === 0 ? 14 : 7;
      ctx.beginPath();
      ctx.moveTo(x + w - 9, my);
      ctx.lineTo(x + w - 9 - tickLen, my);
      ctx.stroke();
    }

    // 2. Geschwungene Studio-Glasreflexe links & rechts
    const leftGlare = ctx.createLinearGradient(x + 6, 0, x + 28, 0);
    leftGlare.addColorStop(0, 'rgba(255, 255, 255, 0.24)');
    leftGlare.addColorStop(0.5, 'rgba(255, 255, 255, 0.06)');
    leftGlare.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = leftGlare;
    ctx.beginPath();
    ctx.roundRect(x + 7, y + 14, 22, h - 28, 8);
    ctx.fill();

    // Feine scharfe Glanzlinie links
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.38)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x + 10, y + 22);
    ctx.lineTo(x + 10, y + h - 22);
    ctx.stroke();

    // 3. Doppelwandige Glas-Außen- & Innenkante
    ctx.strokeStyle = 'rgba(224, 248, 255, 0.42)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 14);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(224, 248, 255, 0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x + 4.5, y + 4.5, w - 9, h - 9, 10);
    ctx.stroke();

    // 4. Obere & untere schmale Messing-Fassung
    const brass = ctx.createLinearGradient(x, 0, x + w, 0);
    brass.addColorStop(0, '#2e1e0d');
    brass.addColorStop(0.22, '#9a7033');
    brass.addColorStop(0.45, '#f2d396');
    brass.addColorStop(0.75, '#7e5722');
    brass.addColorStop(1, '#211408');

    ctx.fillStyle = brass;
    ctx.beginPath();
    ctx.roundRect(x - 4, y - 5, w + 8, 9, 4.5);
    ctx.fill();

    ctx.beginPath();
    ctx.roundRect(x - 4, y + h - 4, w + 8, 9, 4.5);
    ctx.fill();

    ctx.restore();
  }
}
