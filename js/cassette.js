/**
 * Modus 5 (v3): Fotorealistische Hochkant-Retro-Musikkassette
 * - Fein texturiertes mattes ABS-Kunststoffgehäuse mit Griff-Rillen & versenkten Schrauben-Mulden
 * - 100 % kreisrunde Spulen mit anisotropem Lichtglanz (echter Wickel-Glanz!), Umlenkrollen & Slip-Sheet
 * - Sichtbare Kupferfeder + Andruckfilz hinter dem laufenden Magnetband in der Tonkopf-Brücke
 * - Exakte Magnetband-Flächenerhaltung (R²) & physikalisch echte Drehzahlen (ω = v / R)
 */

const R_HUB = 0.36;
const R_MAX = 1.0;
const TAPE_AREA = R_MAX * R_MAX - R_HUB * R_HUB;
const LINEAR_TAPE_SPEED = 1.65;

/**
 * Headless-fähige Physik-Engine für Spulenradien, Drehzahlen & mechanischen Auto-Stopp.
 */
export class CassettePhysics {
  constructor() {
    this.reset();
  }

  reset() {
    this.time = 0;
    this.progress = 0;
    this.durationMs = 300_000;

    // leftRadius = Abwickel-Spule (oben), rightRadius = Aufwickel-Spule (unten)
    this.leftRadius = R_MAX;
    this.rightRadius = R_HUB;
    this.leftAngle = 0;
    this.rightAngle = 0.45;
    this.tapePhase = 0;

    this.finished = false;
    this.stopRecoil = 0;
    this.isRunning = false;
  }

  step(dtSec, elapsedMs, durationMs, isRunning) {
    const dt = Math.min(0.05, Math.max(0.001, dtSec));
    this.time += dt;
    this.durationMs = Math.max(1000, durationMs);
    this.isRunning = Boolean(isRunning);

    const progress = Math.max(0, Math.min(1, elapsedMs / this.durationMs));
    this.progress = progress;

    // Exakte Flächenerhaltung: R_left² + R_right² = const
    this.leftRadius = Math.sqrt(R_HUB * R_HUB + (1 - progress) * TAPE_AREA);
    this.rightRadius = Math.sqrt(R_HUB * R_HUB + progress * TAPE_AREA);

    // Physikalisch echte Drehzahlen (ω = v / R)
    if (progress >= 1.0) {
      if (!this.finished) {
        this.finished = true;
        this.stopRecoil = 1.0;
      }
      this.stopRecoil = Math.max(0, this.stopRecoil - dt * 5.2);
    } else {
      this.finished = false;
      this.stopRecoil = 0;
      if (isRunning) {
        this.leftAngle -= (LINEAR_TAPE_SPEED / this.leftRadius) * dt;
        this.rightAngle -= (LINEAR_TAPE_SPEED / this.rightRadius) * dt;
        this.tapePhase = (this.tapePhase + LINEAR_TAPE_SPEED * 28 * dt) % 24;
      }
    }
  }
}

/**
 * Fotorealistischer Canvas-Renderer (v3) für die Hochkant-Musikkassette.
 */
export class CassetteScene {
  constructor() {
    this.physics = new CassettePhysics();
    this.width = 0;
    this.height = 0;
    this.dpr = 1;

    this.layout = {
      cx: 0,
      cy: 0,
      cassW: 0,
      cassH: 0,
    };

    this._plasticTex = null;
    this._plasticPattern = null;
    this._buildPlasticTexture();
  }

  _buildPlasticTexture() {
    if (typeof document === 'undefined') return;
    const size = 128;
    const c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    const ctx = c.getContext('2d');
    const img = ctx.createImageData(size, size);
    const data = img.data;
    let seed = 0xca55e77e;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < data.length; i += 4) {
      const v = Math.floor(rand() * 255);
      data[i] = v;
      data[i + 1] = v;
      data[i + 2] = Math.min(255, v + 8);
      data[i + 3] = 28;
    }
    ctx.putImageData(img, 0, 0);
    this._plasticTex = c;
  }

  resize(width, height, dpr) {
    this.width = width;
    this.height = height;
    this.dpr = dpr;

    const safeTop = Math.max(114, height * 0.155);
    const safeBottom = Math.max(122, height * 0.165);
    const availH = Math.max(260, height - safeTop - safeBottom);

    const cassH = Math.min(availH * 0.9, width * 1.24, 480);
    const cassW = cassH / 1.56;

    this.layout = {
      cx: width * 0.5,
      cy: safeTop + availH * 0.5,
      cassW,
      cassH,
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
    const { cx, cy, cassW, cassH } = this.layout;
    if (cassW <= 0) return;

    if (!this._plasticPattern && this._plasticTex) {
      this._plasticPattern = ctx.createPattern(this._plasticTex, 'repeat');
    }

    // 1. Subtiler warmer Hi-Fi-Bernstein-Lichtschein im OLED-Hintergrund
    const halo = ctx.createRadialGradient(cx, cy, cassW * 0.12, cx, cy, cassH * 0.74);
    halo.addColorStop(0, 'rgba(232, 162, 76, 0.13)');
    halo.addColorStop(0.52, 'rgba(128, 70, 28, 0.045)');
    halo.addColorStop(1, 'rgba(5, 5, 7, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, this.width, this.height);

    const recoilY = p.stopRecoil > 0 ? Math.sin(p.stopRecoil * Math.PI * 3) * 2.8 * p.stopRecoil : 0;

    ctx.save();
    ctx.translate(cx, cy + recoilY);

    const hw = cassW * 0.5;
    const hh = cassH * 0.5;
    const rad = cassW * 0.056;

    // 2. Realistischer weicher Tiefenschatten hinter dem Gehäuse
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.86)';
    ctx.shadowBlur = 38;
    ctx.shadowOffsetY = 16;
    ctx.fillStyle = '#121117';
    ctx.beginPath();
    ctx.roundRect(-hw, -hh, cassW, cassH, rad);
    ctx.fill();
    ctx.restore();

    // 3. Geformtes ABS-Kunststoffgehäuse mit feiner Satin-Mikrotextur & 3D-Fase
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(-hw, -hh, cassW, cassH, rad);

    const shellGrad = ctx.createLinearGradient(-hw, -hh, hw, hh);
    shellGrad.addColorStop(0, '#34323c');
    shellGrad.addColorStop(0.28, '#23212a');
    shellGrad.addColorStop(0.68, '#16151c');
    shellGrad.addColorStop(1, '#26242f');
    ctx.fillStyle = shellGrad;
    ctx.fill();

    // Feine ABS-Plastik-Oberflächentextur & geprägte Gehäuse-Griff-Rillen
    ctx.save();
    ctx.clip();
    if (this._plasticPattern) {
      ctx.fillStyle = this._plasticPattern;
      ctx.fillRect(-hw, -hh, cassW, cassH);
    }

    // Feine geprägte Griff-Rillen an der Ober- und Unterkante des Gehäuses
    this._drawGripRibs(ctx, -hw + cassW * 0.24, -hh + 3, cassW * 0.52, cassH * 0.032);
    this._drawGripRibs(ctx, -hw + cassW * 0.24, hh - cassH * 0.032 - 3, cassW * 0.52, cassH * 0.032);

    // Zartes Studio-Streiflicht über die linke obere Gehäusekante
    const bevelTop = ctx.createLinearGradient(0, -hh, 0, -hh + 14);
    bevelTop.addColorStop(0, 'rgba(255, 246, 230, 0.22)');
    bevelTop.addColorStop(1, 'rgba(255, 246, 230, 0)');
    ctx.fillStyle = bevelTop;
    ctx.fillRect(-hw, -hh, cassW, 14);
    ctx.restore();

    // Äußere Gehäuse-Lichtkante & feine Innenfase
    ctx.strokeStyle = 'rgba(255, 242, 220, 0.2)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(-hw + 2.5, -hh + 2.5, cassW - 5, cassH - 5, rad * 0.85);
    ctx.stroke();
    ctx.restore();

    // 4. Eingelassenes Vintage-Etikett mit feiner Papiertextur & Mikro-Typografie
    this._renderVerticalLabel(ctx, cassW, cassH, p.durationMs);

    // 5. Linke Tonkopf-Brücke mit Kupferfeder, Andruckfilz & abgeschrägten Capstan-Löchern
    this._renderLeftHeadBridge(ctx, cassW, cassH);

    // 6. Großes Acryl-Sichtfenster mit Slip-Sheet, Umlenkrollen & 100 % runden, glänzenden Spulen
    this._renderVerticalTapeWindow(ctx, cassW, cassH);

    // 7. Fünf realistische versenkte Kreuzschlitz-Schrauben (4 Ecken + 1 Mitte Brücke)
    const sx = hw - cassW * 0.088;
    const sy = hh - cassH * 0.052;
    const sr = cassW * 0.026;
    this._drawRecessedScrew(ctx, -sx, -sy, sr, 0.2);
    this._drawRecessedScrew(ctx, sx, -sy, sr, 0.9);
    this._drawRecessedScrew(ctx, -sx, sy, sr, 1.3);
    this._drawRecessedScrew(ctx, sx, sy, sr, 0.5);
    this._drawRecessedScrew(ctx, -hw + cassW * 0.19, 0, sr * 0.85, 0.7);

    // Kleine warme Betriebs-LED-Reflexion oben rechts
    if (p.isRunning) {
      const ledGlow = ctx.createRadialGradient(hw - cassW * 0.09, -hh + cassH * 0.115, 0.5, hw - cassW * 0.09, -hh + cassH * 0.115, 9);
      ledGlow.addColorStop(0, 'rgba(255, 198, 92, 0.95)');
      ledGlow.addColorStop(0.45, 'rgba(255, 142, 42, 0.35)');
      ledGlow.addColorStop(1, 'rgba(255, 120, 20, 0)');
      ctx.fillStyle = ledGlow;
      ctx.beginPath();
      ctx.arc(hw - cassW * 0.09, -hh + cassH * 0.115, 9, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = p.isRunning ? '#ffd584' : 'rgba(255, 232, 192, 0.25)';
    ctx.beginPath();
    ctx.arc(hw - cassW * 0.09, -hh + cassH * 0.115, 2.3, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  _drawGripRibs(ctx, x, y, w, h) {
    const count = 14;
    const step = w / count;
    for (let i = 0; i < count; i++) {
      const rx = x + i * step + 1.5;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
      ctx.fillRect(rx, y, step * 0.42, h);
      ctx.fillStyle = 'rgba(255, 245, 230, 0.09)';
      ctx.fillRect(rx + step * 0.42, y, step * 0.25, h);
    }
  }

  _renderVerticalLabel(ctx, w, h, durationMs) {
    const lx = -w * 0.235;
    const ly = -h * 0.43;
    const lw = w * 0.65;
    const lh = h * 0.86;
    const lr = w * 0.03;

    // 1. Eingelassene Gehäuse-Vertiefung rund um das Etikett
    ctx.save();
    ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
    ctx.beginPath();
    ctx.roundRect(lx - 1.5, ly - 1.5, lw + 3, lh + 3, lr + 1);
    ctx.fill();

    ctx.beginPath();
    ctx.roundRect(lx, ly, lw, lh, lr);
    ctx.clip();

    // 2. Warmes Vintage-Creme-Etikettenpapier mit feiner Maserung
    const paperGrad = ctx.createLinearGradient(lx, ly, lx + lw, ly + lh);
    paperGrad.addColorStop(0, '#d8bd94');
    paperGrad.addColorStop(0.42, '#eee0c4');
    paperGrad.addColorStop(0.75, '#e5d1ae');
    paperGrad.addColorStop(1, '#d3b589');
    ctx.fillStyle = paperGrad;
    ctx.fillRect(lx, ly, lw, lh);

    // Subtile Papier-Textur
    if (this._plasticPattern) {
      ctx.save();
      ctx.globalAlpha = 0.25;
      ctx.fillStyle = this._plasticPattern;
      ctx.fillRect(lx, ly, lw, lh);
      ctx.restore();
    }

    // 3. Klassische 80er-Jahre Hi-Fi-Zierstreifen (Kupfer, Gold, Anthrazit-Feld)
    const stripeX = lx + lw * 0.625;
    ctx.fillStyle = '#c46326';
    ctx.fillRect(stripeX, ly, lw * 0.068, lh);
    ctx.fillStyle = '#e5a443';
    ctx.fillRect(stripeX - lw * 0.052, ly, lw * 0.052, lh);
    ctx.fillStyle = '#99371d';
    ctx.fillRect(stripeX + lw * 0.068, ly, lw * 0.022, lh);

    // Dunkles Graphit-Label-Feld um das Fenster
    const darkFieldGrad = ctx.createLinearGradient(lx, 0, stripeX - lw * 0.052, 0);
    darkFieldGrad.addColorStop(0, '#1c1a22');
    darkFieldGrad.addColorStop(1, '#2a2632');
    ctx.fillStyle = darkFieldGrad;
    ctx.fillRect(lx, ly, lw * 0.573, lh);

    // Feine graue Schreiblinien im rechten Papierfeld
    ctx.strokeStyle = 'rgba(72, 54, 34, 0.22)';
    ctx.lineWidth = 0.75;
    for (const frac of [0.76, 0.85, 0.93]) {
      const gx = lx + lw * frac;
      ctx.beginPath();
      ctx.moveTo(gx, ly + lh * 0.05);
      ctx.lineTo(gx, ly + lh * 0.95);
      ctx.stroke();
    }

    // 4. Authentische Retro-Mikro-Typografie im rechten Etiketten-Streifen
    const totalSec = Math.round(durationMs / 1000);
    const codeText = totalSec >= 60
      ? `C-${String(Math.round(totalSec / 60)).padStart(2, '0')}`
      : `${String(totalSec).padStart(2, '0')}S`;

    ctx.save();
    ctx.translate(lx + lw * 0.855, 0);
    ctx.rotate(Math.PI * 0.5);
    ctx.textBaseline = 'middle';

    // Quadratisches "A"-Seiten-Badge
    const badgeSize = Math.max(13, Math.round(w * 0.065));
    const badgeX = -lh * 0.445;
    ctx.fillStyle = '#251d16';
    ctx.beginPath();
    ctx.roundRect(badgeX, -badgeSize * 0.5, badgeSize, badgeSize, 2.5);
    ctx.fill();
    ctx.fillStyle = '#f2e4c9';
    ctx.font = `700 ${Math.round(badgeSize * 0.74)}px -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('A', badgeX + badgeSize * 0.5, 0.5);

    // Haupt-Titel & Hi-Fi-Specs
    ctx.fillStyle = '#2a2018';
    ctx.font = `700 ${Math.max(9, Math.round(w * 0.039))}px -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('VISUAL TIMER · SA-X', -lh * 0.04, -lw * 0.045);

    ctx.fillStyle = 'rgba(54, 40, 26, 0.68)';
    ctx.font = `500 ${Math.max(7.5, Math.round(w * 0.028))}px -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.fillText('HIGH BIAS 70µs · SUPER AVILYN', -lh * 0.04, lw * 0.045);

    // Dynamischer Bandlängen-Code (z. B. C-05)
    ctx.textAlign = 'right';
    ctx.font = `800 ${Math.max(11, Math.round(w * 0.052))}px -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.fillStyle = '#9c3e16';
    ctx.fillText(codeText, lh * 0.445, 0);
    ctx.restore();

    ctx.restore();

    // Zarter Glanzrand der Etiketten-Vertiefung
    ctx.strokeStyle = 'rgba(255, 240, 215, 0.14)';
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.roundRect(lx, ly, lw, lh, lr);
    ctx.stroke();
  }

  _renderVerticalTapeWindow(ctx, w, h) {
    const p = this.physics;
    const spoolX = w * 0.025;
    const spoolOffsetY = h * 0.205;
    const maxTapeR = Math.min(h * 0.166, w * 0.25);
    const hubR = maxTapeR * R_HUB;

    const winW = maxTapeR * 2.26;
    const winH = h * 0.785;
    const winX = spoolX - winW * 0.5;
    const winY = -winH * 0.5;
    const winR = winW * 0.46;

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(winX, winY, winW, winH, winR);

    // 1. Realistisches inneres Kassetten-Innenleben (graphit-silberne Gleitfolie / Slip-Sheet)
    const winBg = ctx.createLinearGradient(winX, winY, winX + winW, winY + winH);
    winBg.addColorStop(0, '#2a2834');
    winBg.addColorStop(0.38, '#3d3948');
    winBg.addColorStop(0.68, '#322f3c');
    winBg.addColorStop(1, '#23212c');
    ctx.fillStyle = winBg;
    ctx.fill();
    ctx.clip();

    // Dezente geprägte Diagonal-Falten der inneren Teflon-Gleitfolie (Slip-Sheet)
    ctx.strokeStyle = 'rgba(255, 248, 236, 0.055)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(winX, -h * 0.11);
    ctx.lineTo(winX + winW, -h * 0.04);
    ctx.moveTo(winX, h * 0.11);
    ctx.lineTo(winX + winW, h * 0.04);
    ctx.stroke();

    // Vertiefte Schattenkante oben & links im Fenster-Ausschnitt
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.roundRect(winX + 1, winY + 1, winW, winH, winR);
    ctx.stroke();

    // 2. Feine geätzte Skalen-Striche im offenen Zwischenraum (keine eckige Box!)
    ctx.strokeStyle = 'rgba(250, 236, 212, 0.34)';
    ctx.lineWidth = 1.05;
    for (let i = 0; i <= 8; i++) {
      const ty = -h * 0.06 + (h * 0.12 * i) / 8;
      const tickW = i % 4 === 0 ? 11 : i % 2 === 0 ? 7 : 4;
      ctx.beginPath();
      ctx.moveTo(winX + winW - 7, ty);
      ctx.lineTo(winX + winW - 7 - tickW, ty);
      ctx.stroke();
    }
    const dotY = -h * 0.06 + h * 0.12 * p.progress;
    ctx.fillStyle = '#f2b85c';
    ctx.beginPath();
    ctx.arc(winX + winW - 4, dotY, 2.2, 0, Math.PI * 2);
    ctx.fill();

    // 3. Kleine weiße Band-Umlenkrollen oben links & unten links + straffes Magnetband
    const topR = maxTapeR * p.leftRadius;
    const botR = maxTapeR * p.rightRadius;
    const rollerX = winX + 11;
    const topRollerY = -winH * 0.41;
    const botRollerY = winH * 0.41;

    // Straffes glänzendes Kupfer-Magnetband: obere Spule -> Umlenkrolle -> Tonkopf-Seite -> untere Umlenkrolle -> untere Spule
    ctx.strokeStyle = '#a46032';
    ctx.lineWidth = 2.4;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(spoolX - topR * 0.86, -spoolOffsetY - topR * 0.25);
    ctx.lineTo(rollerX, topRollerY);
    ctx.lineTo(rollerX - 3, botRollerY);
    ctx.lineTo(spoolX - botR * 0.86, spoolOffsetY + botR * 0.25);
    ctx.stroke();

    // Helle Lichtreflex-Linie auf dem laufenden Band
    ctx.strokeStyle = 'rgba(255, 214, 166, 0.32)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(rollerX + 0.8, topRollerY);
    ctx.lineTo(rollerX - 2.2, botRollerY);
    ctx.stroke();

    this._drawGuideRoller(ctx, rollerX, topRollerY, 4.8);
    this._drawGuideRoller(ctx, rollerX, botRollerY, 4.8);

    // 4. BEIDE 100 % KREISRUNDEN SPULEN MIT ANISOTROPEM BANDGLANZ!
    this._drawTapeSpool(ctx, spoolX, -spoolOffsetY, topR, hubR, p.leftAngle);
    this._drawTapeSpool(ctx, spoolX, spoolOffsetY, botR, hubR, p.rightAngle);

    // 5. Realistischer schräger Acrylglas-Reflex über das gesamte Fenster
    const glassSheen = ctx.createLinearGradient(winX, winY, winX + winW * 0.95, winY + winH * 0.55);
    glassSheen.addColorStop(0, 'rgba(255, 255, 255, 0.16)');
    glassSheen.addColorStop(0.24, 'rgba(255, 255, 255, 0.04)');
    glassSheen.addColorStop(0.42, 'rgba(255, 255, 255, 0)');
    glassSheen.addColorStop(0.48, 'rgba(255, 255, 255, 0.075)');
    glassSheen.addColorStop(0.54, 'rgba(255, 255, 255, 0)');
    glassSheen.addColorStop(0.86, 'rgba(255, 240, 215, 0.06)');
    glassSheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = glassSheen;
    ctx.fillRect(winX, winY, winW, winH);

    ctx.restore();

    // Erhabener abgeschrägter Fensterrahmen
    ctx.strokeStyle = 'rgba(255, 240, 216, 0.26)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(winX, winY, winW, winH, winR);
    ctx.stroke();
  }

  _drawGuideRoller(ctx, x, y, r) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = '#ddd6c9';
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.4)';
    ctx.lineWidth = 0.8;
    ctx.stroke();
    // Stahl-Achse in der Mitte
    ctx.fillStyle = '#6c707a';
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.42, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawTapeSpool(ctx, x, y, tapeR, hubR, angle) {
    ctx.save();
    ctx.translate(x, y);

    // 1. Aufgewickeltes kupfer-kastanienbraunes Magnetband (100 % rund + anisotroper Lichtglanz!)
    if (tapeR > hubR + 0.8) {
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.52)';
      ctx.shadowBlur = 10;
      const tapeGrad = ctx.createRadialGradient(-tapeR * 0.18, -tapeR * 0.18, hubR * 0.65, 0, 0, tapeR);
      tapeGrad.addColorStop(0, '#9a582c');
      tapeGrad.addColorStop(0.45, '#6e3818');
      tapeGrad.addColorStop(0.84, '#49220c');
      tapeGrad.addColorStop(1, '#844924');
      ctx.fillStyle = tapeGrad;
      ctx.beginPath();
      ctx.arc(0, 0, tapeR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Anisotroper Lichtglanz (echter Sanduhr-/Kegel-Reflex gewickelter Magnetband-Lagen!)
      ctx.save();
      ctx.beginPath();
      ctx.arc(0, 0, tapeR, 0, Math.PI * 2);
      ctx.clip();

      for (const rot of [-0.62, Math.PI - 0.62]) {
        ctx.save();
        ctx.rotate(rot);
        const coneGrad = ctx.createLinearGradient(0, -tapeR * 0.55, 0, tapeR * 0.55);
        coneGrad.addColorStop(0, 'rgba(255, 224, 182, 0)');
        coneGrad.addColorStop(0.5, 'rgba(255, 222, 174, 0.24)');
        coneGrad.addColorStop(1, 'rgba(255, 224, 182, 0)');
        ctx.fillStyle = coneGrad;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.arc(0, 0, tapeR, -0.45, 0.45);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }

      // Feine konzentrische Bandlagen-Rillen
      ctx.strokeStyle = 'rgba(255, 212, 158, 0.17)';
      ctx.lineWidth = 0.8;
      for (let r = hubR + 3.8; r < tapeR - 1.2; r += 3.8) {
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();

      // Klar definierter glänzender Außenrand der Bandrolle
      ctx.strokeStyle = 'rgba(220, 146, 86, 0.78)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(0, 0, tapeR - 0.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 2. Plastisch geformter, elfenbeinweißer 6-Zahn-Nylon-Spulenkern
    ctx.rotate(angle);

    // Leichter Schatten der Spulenkante auf dem Band
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    ctx.shadowBlur = 4;
    const hubGrad = ctx.createRadialGradient(-hubR * 0.25, -hubR * 0.25, hubR * 0.2, 0, 0, hubR);
    hubGrad.addColorStop(0, '#ffffff');
    hubGrad.addColorStop(0.65, '#eee7da');
    hubGrad.addColorStop(1, '#cfc5b4');
    ctx.fillStyle = hubGrad;
    ctx.beginPath();
    ctx.arc(0, 0, hubR, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 3 geformte Spulen-Rippen / Bandklemmen (machen Drehung plastisch sichtbar)
    ctx.strokeStyle = 'rgba(62, 52, 42, 0.38)';
    ctx.lineWidth = 2.0;
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * hubR * 0.62, Math.sin(a) * hubR * 0.62);
      ctx.lineTo(Math.cos(a) * hubR * 0.94, Math.sin(a) * hubR * 0.94);
      ctx.stroke();
    }

    // Eingelassene Band-Halteklammer (typisches Detail echter Kassetten-Spulen!)
    ctx.fillStyle = '#cf7432';
    ctx.beginPath();
    ctx.roundRect(hubR * 0.68, -2.2, hubR * 0.26, 4.4, 1.5);
    ctx.fill();

    // Feine geprägte Ringnut auf dem Spulenkern
    ctx.strokeStyle = 'rgba(130, 114, 96, 0.42)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(0, 0, hubR * 0.78, 0, Math.PI * 2);
    ctx.stroke();

    // Dunkles Mitnehmer-Innenloch mit 6 plastischen weißen Zähnen
    const innerR = hubR * 0.56;
    ctx.fillStyle = '#0e0d13';
    ctx.beginPath();
    ctx.arc(0, 0, innerR, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f4ede0';
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI * 2) / 6;
      ctx.save();
      ctx.rotate(a);
      ctx.fillRect(innerR - hubR * 0.22, -1.9, hubR * 0.25, 3.8);
      ctx.restore();
    }

    ctx.restore();
  }

  /** Linke Tonkopf-Brücke mit Kupfer-Andruckfeder, Filzpad & abgeschrägten Capstan-Löchern. */
  _renderLeftHeadBridge(ctx, w, h) {
    const p = this.physics;
    const innerX = -w * 0.255;
    const outerX = -w * 0.5;
    const innerHalfH = h * 0.27;
    const outerHalfH = h * 0.32;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(innerX, -innerHalfH);
    ctx.lineTo(innerX, innerHalfH);
    ctx.lineTo(outerX, outerHalfH);
    ctx.lineTo(outerX, -outerHalfH);
    ctx.closePath();

    const bridgeGrad = ctx.createLinearGradient(outerX, 0, innerX, 0);
    bridgeGrad.addColorStop(0, '#121118');
    bridgeGrad.addColorStop(0.5, '#201e28');
    bridgeGrad.addColorStop(1, '#302d3a');
    ctx.fillStyle = bridgeGrad;
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 240, 215, 0.17)';
    ctx.lineWidth = 1.15;
    ctx.stroke();

    // Zentraler Tonkopf-Ausschnitt mit sichtbarer KUPFERFEDER & ANDRUCKFILZ!
    const slotX = outerX + (innerX - outerX) * 0.38;
    const slotH = h * 0.24;
    ctx.fillStyle = '#07070b';
    ctx.beginPath();
    ctx.roundRect(slotX - 5.5, -slotH * 0.5, 11, slotH, 3);
    ctx.fill();

    // Glänzende Kupfer-Andruckfeder im Schlitz
    ctx.fillStyle = '#c8803c';
    ctx.fillRect(slotX + 1.5, -slotH * 0.34, 2.2, slotH * 0.68);
    // Kleiner hellgrauer Andruckfilz genau in der Mitte
    ctx.fillStyle = '#d8d2c6';
    ctx.fillRect(slotX - 0.5, -slotH * 0.14, 3.0, slotH * 0.28);

    // Glänzendes laufendes Magnetband direkt davor
    ctx.fillStyle = '#7e4724';
    ctx.fillRect(slotX - 3.6, -slotH * 0.46, 3.2, slotH * 0.92);
    if (p.isRunning) {
      ctx.strokeStyle = 'rgba(255, 224, 182, 0.36)';
      ctx.lineWidth = 1;
      ctx.setLineDash([5, 9]);
      ctx.lineDashOffset = -p.tapePhase;
      ctx.beginPath();
      ctx.moveTo(slotX - 2, -slotH * 0.44);
      ctx.lineTo(slotX - 2, slotH * 0.44);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Abgeschrägte Capstan- & Positionierbohrungen
    const holeX = outerX + (innerX - outerX) * 0.46;
    for (const hy of [-h * 0.21, -h * 0.15, h * 0.15, h * 0.21]) {
      const r = Math.abs(hy) > h * 0.18 ? w * 0.033 : w * 0.021;
      // Abgeschrägte Bohrungs-Fase
      ctx.fillStyle = 'rgba(255, 240, 215, 0.12)';
      ctx.beginPath();
      ctx.arc(holeX, hy, r + 1.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#060609';
      ctx.beginPath();
      ctx.arc(holeX, hy, r, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  /** Zeichnet eine realistische Kreuzschlitz-Schraube in einer versenkten Plastik-Mulde. */
  _drawRecessedScrew(ctx, x, y, r, rot = 0) {
    ctx.save();
    ctx.translate(x, y);

    // Versenkte Plastik-Mulde (Boss)
    ctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.45, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 245, 230, 0.12)';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.45, 0.2, Math.PI * 0.9);
    ctx.stroke();

    // Metallischer Schraubenkopf
    const grad = ctx.createRadialGradient(-r * 0.3, -r * 0.3, 0.4, 0, 0, r);
    grad.addColorStop(0, '#c0bcc4');
    grad.addColorStop(0.55, '#595660');
    grad.addColorStop(1, '#232129');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    // Gedrehter Kreuzschlitz
    ctx.rotate(rot);
    ctx.strokeStyle = 'rgba(10, 10, 14, 0.86)';
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.moveTo(-r * 0.56, 0);
    ctx.lineTo(r * 0.56, 0);
    ctx.moveTo(0, -r * 0.56);
    ctx.lineTo(0, r * 0.56);
    ctx.stroke();
    ctx.restore();
  }
}
