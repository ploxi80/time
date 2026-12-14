/**
 * Modus 4: Schmelzender Eiswürfel & sich ausbreitende Wasserpfütze
 * - Kristallklarer 3D-Eiswürfel mit inneren Luftbläschen, feinen Kristallrissen & Kanten-Abrundung
 * - Exakt synchrones Schrumpfen bis 00:00, während darunter eine spiegelnde Wasserpfütze wächst
 * - Ablaufende Schmelztropfen erzeugen konzentrische Wellenringe (Ripples) + kühler Nebel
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
 * Headless-fähige Physik-Engine für Schmelzvolumen, Pfützenwachstum, Tropfen & Wellenringe.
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
    // Eingefrorene Luftbläschen im Kern des Eiswürfels
    for (let i = 0; i < 24; i++) {
      this.bubbles.push({
        x: (this.rng() - 0.5) * 0.68,
        y: (this.rng() - 0.5) * 0.64,
        r: 0.015 + this.rng() * 0.036,
        alpha: 0.25 + this.rng() * 0.42,
      });
    }
    // Feine innere Kristall-Bruchlinien
    for (let i = 0; i < 6; i++) {
      const x0 = (this.rng() - 0.5) * 0.55;
      const y0 = (this.rng() - 0.5) * 0.5;
      const ang = this.rng() * Math.PI * 2;
      const len = 0.14 + this.rng() * 0.22;
      this.cracks.push({
        x0,
        y0,
        x1: x0 + Math.cos(ang) * len,
        y1: y0 + Math.sin(ang) * len,
        xm: x0 + Math.cos(ang + 0.25) * len * 0.5,
        ym: y0 + Math.sin(ang + 0.25) * len * 0.5,
      });
    }
  }

  reset() {
    this.time = 0;
    this.progress = 0;
    this.cubeScale = 1.0;       // 1.0 -> exakt 0.0 bei 00:00
    this.meltRoundness = 0.12;  // Kanten werden beim Schmelzen weicher & runder
    this.puddleFraction = 0.05; // 0.05 -> 1.0 (ausgebreitete Pfütze bei 00:00)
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

    // 1. Exakte 3D-Massen-Synchronisation:
    //    Eiswürfel-Volumen V ~ (1 - progress) -> Kantenlänge ~ (1 - progress)^0.38
    //    So bleibt er bis kurz vor Schluss schön plastisch und verschwindet exakt bei 00:00!
    if (progress >= 1.0) {
      if (!this.melted) {
        this.melted = true;
        // Letzter feiner Wellenring beim vollständigen Auflösen
        this.ripples.push({ x: 0, y: 0, radius: 0.04, maxRadius: 0.92, age: 0, maxAge: 1.9 });
      }
      this.cubeScale = 0;
      this.meltRoundness = 0.5;
      this.puddleFraction = 1.0;
    } else {
      this.melted = false;
      const rem = 1 - progress;
      this.cubeScale = Math.pow(rem, 0.42);
      this.meltRoundness = 0.12 + 0.38 * Math.pow(progress, 0.7);
      // Pfütze breitet sich kontinuierlich und monoton unter dem Würfel aus
      this.puddleFraction = Math.min(1, 0.06 + 0.94 * Math.pow(progress, 0.56));
    }

    // 2. Ablaufende Schmelztropfen (skaliert mit Laufzeit für immer lebendiges Schmelzen)
    if (isRunning && !this.melted && this.cubeScale > 0.12) {
      const rate = Math.min(2.6, Math.max(0.7, 14_000 / safeDur));
      this._dropAcc += dt * rate;
      if (this._dropAcc >= 1) {
        this._dropAcc -= 1;
        if (this.drops.length < 10) {
          this.drops.push({
            xNorm: (this.rng() - 0.5) * 0.84, // relativ zur aktuellen Würfelbreite
            yFrac: 0.15 + this.rng() * 0.35,  // gleitet von 0..1 die Eiswand hinunter
            vy: 0.25 + this.rng() * 0.2,
            size: 2.2 + this.rng() * 1.6,
          });
        }
      }

      // Kühler Kondensationsnebel (solange der Würfel noch groß & kalt ist)
      if (progress < 0.78) {
        this._mistAcc += dt * 4.5 * this.cubeScale;
        if (this._mistAcc >= 1) {
          this._mistAcc -= 1;
          if (this.mist.length < 18) {
            this.mist.push({
              x: (this.rng() - 0.5) * 0.95 * this.cubeScale,
              y: -(0.3 + this.rng() * 0.6) * this.cubeScale,
              vx: (this.rng() - 0.5) * 14,
              vy: 12 + this.rng() * 12, // Kalter Nebel sinkt sanft nach unten!
              radius: 10 + this.rng() * 14,
              age: 0,
              maxAge: 1.6 + this.rng() * 1.1,
            });
          }
        }
      }
    }

    // Tropfen bewegen -> bei Ankunft an der Basis Wellenring (Ripple) auslösen!
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.vy += 1.5 * dt;
      d.yFrac += d.vy * dt;
      if (d.yFrac >= 1.0) {
        if (this.ripples.length < 12) {
          this.ripples.push({
            x: d.xNorm * this.cubeScale * 0.42,
            y: (this.rng() - 0.5) * 0.12,
            radius: 0.04,
            maxRadius: 0.45 + this.rng() * 0.45,
            age: 0,
            maxAge: 1.3 + this.rng() * 0.7,
          });
        }
        this.drops.splice(i, 1);
      }
    }

    // Wellenringe auf der Pfütze ausdehnen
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

    // Kühler Nebel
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
 * Hochdetail-Canvas-Renderer für den schmelzenden 3D-Eiswürfel & spiegelnde Wasserpfütze.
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
      maxCubeSize: 0,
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

    const maxCubeSize = Math.min(width * 0.36, availH * 0.38, 152);
    const surfaceY = safeTop + availH * 0.68;
    const maxPuddleRx = Math.min(width * 0.44, maxCubeSize * 1.48);
    const maxPuddleRy = maxPuddleRx * 0.34;

    this.layout = {
      cx: width * 0.5,
      surfaceY,
      maxCubeSize,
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
    const { cx, surfaceY, maxCubeSize, maxPuddleRx, maxPuddleRy } = this.layout;
    const cubeSize = maxCubeSize * p.cubeScale;

    // 1. Kühle arktische OLED-Atmosphäre
    const bgGlow = ctx.createRadialGradient(cx, surfaceY - cubeSize * 0.35, 10, cx, surfaceY, this.width * 0.82);
    bgGlow.addColorStop(0, 'rgba(110, 206, 245, 0.12)');
    bgGlow.addColorStop(0.45, 'rgba(34, 92, 138, 0.045)');
    bgGlow.addColorStop(1, 'rgba(5, 5, 7, 0)');
    ctx.fillStyle = bgGlow;
    ctx.fillRect(0, 0, this.width, this.height);

    // 2. Organische, sich ausbreitende Wasserpfütze mit Wellenringen & Spiegelung
    const puddleRx = maxPuddleRx * (0.28 + 0.72 * p.puddleFraction);
    const puddleRy = maxPuddleRy * (0.28 + 0.72 * p.puddleFraction);
    this._renderPuddle(ctx, cx, surfaceY, puddleRx, puddleRy, cubeSize);

    // 3. Zarter kalter Kondensationsnebel (hinter/um den Würfel)
    this._renderMist(ctx, cx, surfaceY, maxCubeSize);

    // 4. Kristallklarer 3D-Eiswürfel (schrumpft und rundet sich ab bis 00:00)
    if (cubeSize > 1.5) {
      this._renderIceCube(ctx, cx, surfaceY, cubeSize, p.meltRoundness);
    }
  }

  _renderPuddle(ctx, cx, surfaceY, rx, ry, cubeSize) {
    const p = this.physics;

    ctx.save();
    // Organisch gelappte Pfützen-Kontur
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

    // Tiefer, klarer Wasser-Verlauf
    const waterGrad = ctx.createRadialGradient(
      cx - rx * 0.15,
      surfaceY - ry * 0.18,
      rx * 0.08,
      cx,
      surfaceY,
      rx * 1.08
    );
    waterGrad.addColorStop(0, 'rgba(135, 224, 255, 0.34)');
    waterGrad.addColorStop(0.48, 'rgba(62, 162, 212, 0.24)');
    waterGrad.addColorStop(0.84, 'rgba(28, 92, 138, 0.22)');
    waterGrad.addColorStop(1, 'rgba(140, 224, 255, 0.32)');
    ctx.fillStyle = waterGrad;
    ctx.fill();

    // Innerhalb der Pfütze: Eiswürfel-Spiegelung, Kontaktschatten & Ripple-Wellen
    ctx.save();
    ctx.clip();

    // Zarte Spiegelung des Eiswürfels im Wasser
    if (cubeSize > 3) {
      const reflGrad = ctx.createLinearGradient(0, surfaceY - 4, 0, surfaceY + cubeSize * 0.52);
      reflGrad.addColorStop(0, 'rgba(195, 242, 255, 0.26)');
      reflGrad.addColorStop(0.55, 'rgba(115, 205, 242, 0.1)');
      reflGrad.addColorStop(1, 'rgba(80, 175, 220, 0)');
      ctx.fillStyle = reflGrad;
      ctx.beginPath();
      ctx.ellipse(cx, surfaceY + cubeSize * 0.16, cubeSize * 0.56, cubeSize * 0.26, 0, 0, Math.PI * 2);
      ctx.fill();

      // Weicher Kontaktschatten direkt unter der Eisbasis
      const contact = ctx.createRadialGradient(cx, surfaceY, 2, cx, surfaceY, cubeSize * 0.68);
      contact.addColorStop(0, 'rgba(6, 22, 36, 0.52)');
      contact.addColorStop(0.7, 'rgba(8, 30, 48, 0.18)');
      contact.addColorStop(1, 'rgba(8, 30, 48, 0)');
      ctx.fillStyle = contact;
      ctx.beginPath();
      ctx.ellipse(cx, surfaceY, cubeSize * 0.68, cubeSize * 0.24, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Konzentrische Wasser-Wellenringe (Ripples)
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

    // Glanzlicht-Bogen auf der Pfützenoberfläche
    ctx.strokeStyle = 'rgba(232, 250, 255, 0.34)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.ellipse(cx, surfaceY, rx * 0.94, ry * 0.92, 0, Math.PI * 0.12, Math.PI * 0.85);
    ctx.stroke();

    ctx.restore();

    // Heller Fresnel-Meniskus-Rand der Pfütze
    ctx.strokeStyle = 'rgba(186, 238, 255, 0.36)';
    ctx.lineWidth = 1.15;
    ctx.stroke();

    ctx.restore();
  }

  _renderIceCube(ctx, cx, surfaceY, size, roundness) {
    const p = this.physics;
    // Leichte 3D-Perspektive: breite Vorderseite + sichtbare Oberseite + schmale rechte Flanke
    const w = size * 0.92;
    const h = size * (0.86 - p.progress * 0.16); // schmilzt auch leicht flacher
    const depthX = size * 0.28;
    const depthY = size * 0.22;
    const r = Math.min(w, h) * roundness;

    const frontX = cx - w * 0.5 - depthX * 0.32;
    const frontY = surfaceY - h + size * 0.04;

    ctx.save();

    // 1. Rechte 3D-Seitenfläche (tieferes arktisches Blau-Cyan)
    ctx.beginPath();
    ctx.moveTo(frontX + w - r * 0.25, frontY + r * 0.25);
    ctx.lineTo(frontX + w + depthX - r * 0.3, frontY - depthY + r * 0.25);
    ctx.quadraticCurveTo(frontX + w + depthX, frontY - depthY + r * 0.5, frontX + w + depthX, frontY - depthY + h * 0.25);
    ctx.lineTo(frontX + w + depthX, frontY - depthY + h - r * 0.4);
    ctx.quadraticCurveTo(frontX + w + depthX, frontY - depthY + h, frontX + w + depthX - r * 0.4, frontY - depthY + h + r * 0.15);
    ctx.lineTo(frontX + w - r * 0.2, frontY + h - r * 0.1);
    ctx.closePath();

    const sideGrad = ctx.createLinearGradient(frontX + w, frontY - depthY, frontX + w + depthX, frontY + h);
    sideGrad.addColorStop(0, 'rgba(128, 214, 245, 0.62)');
    sideGrad.addColorStop(0.55, 'rgba(54, 146, 198, 0.58)');
    sideGrad.addColorStop(1, 'rgba(26, 86, 134, 0.72)');
    ctx.fillStyle = sideGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(218, 248, 255, 0.34)';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // 2. Obere 3D-Deckfläche (helles, lichtfangendes Eis-Weiß-Cyan)
    ctx.beginPath();
    ctx.moveTo(frontX + r * 0.4, frontY + r * 0.12);
    ctx.lineTo(frontX + depthX + r * 0.35, frontY - depthY);
    ctx.lineTo(frontX + w + depthX - r * 0.45, frontY - depthY);
    ctx.lineTo(frontX + w - r * 0.25, frontY + r * 0.2);
    ctx.closePath();

    const topGrad = ctx.createLinearGradient(frontX, frontY - depthY, frontX + w + depthX, frontY + r);
    topGrad.addColorStop(0, 'rgba(244, 253, 255, 0.84)');
    topGrad.addColorStop(0.5, 'rgba(182, 236, 255, 0.72)');
    topGrad.addColorStop(1, 'rgba(122, 210, 244, 0.62)');
    ctx.fillStyle = topGrad;
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.56)';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // 3. Vorderfläche (kristallklar mit abgerundeten Schmelzkanten)
    ctx.beginPath();
    ctx.roundRect(frontX, frontY, w, h, r);
    const frontGrad = ctx.createLinearGradient(frontX, frontY, frontX + w, frontY + h);
    frontGrad.addColorStop(0, 'rgba(226, 250, 255, 0.68)');
    frontGrad.addColorStop(0.32, 'rgba(148, 224, 252, 0.48)');
    frontGrad.addColorStop(0.7, 'rgba(72, 168, 216, 0.52)');
    frontGrad.addColorStop(1, 'rgba(42, 122, 174, 0.66)');
    ctx.fillStyle = frontGrad;
    ctx.fill();

    // Innere Eis-Details (eingefrorene Bläschen, Kristallrisse & Kern-Frost)
    ctx.save();
    ctx.clip();

    // Frostiger weißer Innenkern (typisch für echte Eiswürfel!)
    const coreGrad = ctx.createRadialGradient(
      frontX + w * 0.48,
      frontY + h * 0.48,
      w * 0.04,
      frontX + w * 0.48,
      frontY + h * 0.48,
      w * 0.42
    );
    coreGrad.addColorStop(0, 'rgba(240, 252, 255, 0.42)');
    coreGrad.addColorStop(0.55, 'rgba(195, 238, 255, 0.16)');
    coreGrad.addColorStop(1, 'rgba(160, 224, 250, 0)');
    ctx.fillStyle = coreGrad;
    ctx.fillRect(frontX, frontY, w, h);

    // Eingefrorene Luftbläschen
    for (let i = 0; i < p.bubbles.length; i++) {
      const b = p.bubbles[i];
      const bx = frontX + w * (0.5 + b.x);
      const by = frontY + h * (0.5 + b.y);
      const br = Math.max(0.7, b.r * size);
      ctx.fillStyle = `rgba(245, 253, 255, ${b.alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
    }

    // Feine innere Kristall-Lichtbrechungen
    ctx.strokeStyle = 'rgba(240, 252, 255, 0.28)';
    ctx.lineWidth = 0.9;
    for (let i = 0; i < p.cracks.length; i++) {
      const c = p.cracks[i];
      ctx.beginPath();
      ctx.moveTo(frontX + w * (0.5 + c.x0), frontY + h * (0.5 + c.y0));
      ctx.quadraticCurveTo(
        frontX + w * (0.5 + c.xm),
        frontY + h * (0.5 + c.ym),
        frontX + w * (0.5 + c.x1),
        frontY + h * (0.5 + c.y1)
      );
      ctx.stroke();
    }

    // Scharfer diagonaler Studio-Glanzstreifen auf der Vorderseite
    const sheen = ctx.createLinearGradient(frontX, frontY, frontX + w * 0.65, frontY + h * 0.65);
    sheen.addColorStop(0, 'rgba(255, 255, 255, 0.42)');
    sheen.addColorStop(0.28, 'rgba(255, 255, 255, 0.08)');
    sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = sheen;
    ctx.beginPath();
    ctx.moveTo(frontX, frontY);
    ctx.lineTo(frontX + w * 0.62, frontY);
    ctx.lineTo(frontX + w * 0.18, frontY + h * 0.72);
    ctx.lineTo(frontX, frontY + h * 0.55);
    ctx.closePath();
    ctx.fill();

    ctx.restore();

    // Knackige helle Eis-Kante vorne
    ctx.strokeStyle = 'rgba(232, 251, 255, 0.62)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(frontX, frontY, w, h, r);
    ctx.stroke();

    // 4. Ablaufende Schmelzwasser-Tropfen an der Eiswand
    for (let i = 0; i < p.drops.length; i++) {
      const d = p.drops[i];
      const dx = frontX + w * (0.5 + d.xNorm * 0.46);
      const dy = frontY + h * d.yFrac;
      const dr = d.size * Math.max(0.55, p.cubeScale);

      ctx.fillStyle = 'rgba(218, 248, 255, 0.85)';
      ctx.beginPath();
      ctx.ellipse(dx, dy, dr * 0.72, dr * 1.15, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
      ctx.beginPath();
      ctx.arc(dx - dr * 0.2, dy - dr * 0.3, dr * 0.28, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  _renderMist(ctx, cx, surfaceY, maxCubeSize) {
    const mist = this.physics.mist;
    for (let i = 0; i < mist.length; i++) {
      const m = mist[i];
      const life = m.age / m.maxAge;
      const alpha = Math.sin(life * Math.PI) * 0.12;
      if (alpha < 0.004) continue;
      const mx = cx + m.x * maxCubeSize;
      const my = surfaceY + m.y * maxCubeSize;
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
