/**
 * Modus 5 (v2): Große Hochkant-Retro-Musikkassette
 * - 90° hochkant ausgerichtet für maximale Größe & Detailreichtum auf Smartphones
 * - 100 % kreisrunde Spulen (kein abschneidender Mittelkasten!) mit klarem Farbkontrast
 * - Exakte Magnetband-Flächenerhaltung (R²): obere Spule leert sich, untere Spule füllt sich bis 00:00
 * - Physikalisch echte Drehzahlen (ω = v / R): leerere Spule dreht spürbar schneller!
 */

const R_HUB = 0.36; // Leerer weißer Spulenkern
const R_MAX = 1.0;  // Voll gewickelte Spule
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

    // leftRadius = Abwickel-Spule (oben in Hochkant), rightRadius = Aufwickel-Spule (unten in Hochkant)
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

    // 1. Exakte Flächenerhaltung des Magnetbands: R_left² + R_right² = const
    this.leftRadius = Math.sqrt(R_HUB * R_HUB + (1 - progress) * TAPE_AREA);
    this.rightRadius = Math.sqrt(R_HUB * R_HUB + progress * TAPE_AREA);

    // 2. Physikalisch echte Drehzahlen (ω = v / R -> leerere Spule dreht spürbar schneller!)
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
 * Hochdetail-Canvas-Renderer (v2) für die große Hochkant-Musikkassette im OLED-Look.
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
  }

  resize(width, height, dpr) {
    this.width = width;
    this.height = height;
    this.dpr = dpr;

    const safeTop = Math.max(114, height * 0.155);
    const safeBottom = Math.max(122, height * 0.165);
    const availH = Math.max(260, height - safeTop - safeBottom);

    // Hochkant-Kassette (~1 : 1.56) -> füllt die Hochformat-Bühne fast doppelt so groß!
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

    // 1. Subtiler warmer Hi-Fi-Bernstein-Lichtschein im OLED-Hintergrund
    const halo = ctx.createRadialGradient(cx, cy, cassW * 0.12, cx, cy, cassH * 0.72);
    halo.addColorStop(0, 'rgba(232, 162, 76, 0.13)');
    halo.addColorStop(0.55, 'rgba(128, 70, 28, 0.045)');
    halo.addColorStop(1, 'rgba(5, 5, 7, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, this.width, this.height);

    // Mechanischer kleiner Rückstoß beim Auto-Stopp bei 00:00
    const recoilY = p.stopRecoil > 0 ? Math.sin(p.stopRecoil * Math.PI * 3) * 2.8 * p.stopRecoil : 0;

    ctx.save();
    ctx.translate(cx, cy + recoilY);

    const hw = cassW * 0.5;
    const hh = cassH * 0.5;
    const rad = cassW * 0.06;

    // 2. Weicher Tiefenschatten hinter der Kassette
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.82)';
    ctx.shadowBlur = 34;
    ctx.shadowOffsetY = 14;
    ctx.fillStyle = '#141319';
    ctx.beginPath();
    ctx.roundRect(-hw, -hh, cassW, cassH, rad);
    ctx.fill();
    ctx.restore();

    // 3. Mattes Anthrazit-/Graphit-Gehäuse mit feiner 3D-Fase
    const shellGrad = ctx.createLinearGradient(-hw, -hh, hw, hh);
    shellGrad.addColorStop(0, '#312f38');
    shellGrad.addColorStop(0.35, '#201e26');
    shellGrad.addColorStop(0.75, '#15141a');
    shellGrad.addColorStop(1, '#26242e');
    ctx.fillStyle = shellGrad;
    ctx.beginPath();
    ctx.roundRect(-hw, -hh, cassW, cassH, rad);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 240, 215, 0.16)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // 4. Vintage-Papier-Etikett (hochkant entlang der rechten Hauptfläche)
    this._renderVerticalLabel(ctx, cassW, cassH, p.durationMs);

    // 5. Linke Tonkopf-Brücke (trapezförmiges Kopfgehäuse mit Bandlauf & Führungen)
    this._renderLeftHeadBridge(ctx, cassW, cassH);

    // 6. Großes zentrales Acryl-Sichtfenster mit 100 % kreisrunden, kontrastreichen Spulen!
    this._renderVerticalTapeWindow(ctx, cassW, cassH);

    // 7. Vier metallische Kreuzschlitz-Schrauben in den Ecken
    const sx = hw - cassW * 0.088;
    const sy = hh - cassH * 0.054;
    const sr = cassW * 0.028;
    this._drawScrew(ctx, -sx, -sy, sr);
    this._drawScrew(ctx, sx, -sy, sr);
    this._drawScrew(ctx, -sx, sy, sr);
    this._drawScrew(ctx, sx, sy, sr);

    // Kleine laufende Betriebs-LED oben rechts
    const ledAlpha = p.isRunning ? 0.92 : p.finished ? 0.2 : 0.36;
    ctx.fillStyle = p.isRunning ? `rgba(255, 182, 72, ${ledAlpha})` : `rgba(255, 232, 192, ${ledAlpha})`;
    ctx.beginPath();
    ctx.arc(hw - cassW * 0.09, -hh + cassH * 0.11, 2.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  _renderVerticalLabel(ctx, w, h, durationMs) {
    const lx = -w * 0.24;
    const ly = -h * 0.435;
    const lw = w * 0.65;
    const lh = h * 0.87;
    const lr = w * 0.032;

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(lx, ly, lw, lh, lr);
    ctx.clip();

    // Warmes Vintage-Creme-Papier
    const paperGrad = ctx.createLinearGradient(lx, 0, lx + lw, 0);
    paperGrad.addColorStop(0, '#d8be96');
    paperGrad.addColorStop(0.55, '#ead8b8');
    paperGrad.addColorStop(1, '#f4e8d2');
    ctx.fillStyle = paperGrad;
    ctx.fillRect(lx, ly, lw, lh);

    // Klassische Retro-Streifen (vertikal entlang des rechten Papier-Rands)
    const stripeX = lx + lw * 0.62;
    ctx.fillStyle = '#cf7432';
    ctx.fillRect(stripeX, ly, lw * 0.08, lh);
    ctx.fillStyle = '#e7ac4e';
    ctx.fillRect(stripeX - lw * 0.06, ly, lw * 0.06, lh);
    ctx.fillStyle = '#25222c';
    ctx.fillRect(lx, ly, lw * 0.56, lh);

    // Feine gedrehte Beschriftung im rechten Creme-Streifen (wie eine echte hochkant eingelegte Kassette)
    const totalSec = Math.round(durationMs / 1000);
    const codeText = totalSec >= 60
      ? `C-${String(Math.round(totalSec / 60)).padStart(2, '0')}`
      : `${String(totalSec).padStart(2, '0')}S`;

    ctx.save();
    ctx.translate(lx + lw * 0.85, 0);
    ctx.rotate(Math.PI * 0.5);
    ctx.textBaseline = 'middle';

    ctx.fillStyle = '#2a2018';
    ctx.font = `700 ${Math.max(11, Math.round(w * 0.052))}px -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.textAlign = 'left';
    ctx.fillText('A', -lh * 0.44, 0);

    ctx.font = `600 ${Math.max(9, Math.round(w * 0.038))}px -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('VISUAL TIMER · CHROME II', 0, 0);

    ctx.textAlign = 'right';
    ctx.font = `700 ${Math.max(11, Math.round(w * 0.048))}px -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.fillStyle = '#9e4518';
    ctx.fillText(codeText, lh * 0.44, 0);
    ctx.restore();

    ctx.restore();

    ctx.strokeStyle = 'rgba(0, 0, 0, 0.38)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.roundRect(lx, ly, lw, lh, lr);
    ctx.stroke();
  }

  _renderVerticalTapeWindow(ctx, w, h) {
    const p = this.physics;
    // Geometrie garantiert: BEIDE Spulen (bis 100% voll) liegen komplett kreisrund im Fenster!
    const spoolX = w * 0.025;
    const spoolOffsetY = h * 0.205;
    const maxTapeR = Math.min(h * 0.168, w * 0.255);
    const hubR = maxTapeR * R_HUB;

    const winW = maxTapeR * 2.24;
    const winH = h * 0.785;
    const winX = spoolX - winW * 0.5;
    const winY = -winH * 0.5;
    const winR = winW * 0.46;

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(winX, winY, winW, winH, winR);

    // Hellerer, warm-metallischer Fensterhintergrund für klaren Farbkontrast zu den Spulen!
    const winBg = ctx.createLinearGradient(winX, winY, winX + winW, winY + winH);
    winBg.addColorStop(0, '#2b2833');
    winBg.addColorStop(0.5, '#3b3745');
    winBg.addColorStop(1, '#25232d');
    ctx.fillStyle = winBg;
    ctx.fill();
    ctx.clip();

    // Feine geätzte Skalen-Striche im offenen Zwischenraum (KEIN verdeckender Kasten!)
    ctx.strokeStyle = 'rgba(246, 232, 206, 0.28)';
    ctx.lineWidth = 1.1;
    for (let i = 0; i <= 6; i++) {
      const ty = -h * 0.055 + (h * 0.11 * i) / 6;
      const tickW = i % 3 === 0 ? 11 : 6;
      ctx.beginPath();
      ctx.moveTo(winX + winW - 8, ty);
      ctx.lineTo(winX + winW - 8 - tickW, ty);
      ctx.stroke();
    }
    // Zarter goldener Fortschrittspunkt an der seitlichen Skala
    const dotY = -h * 0.055 + h * 0.11 * p.progress;
    ctx.fillStyle = '#f2b85c';
    ctx.beginPath();
    ctx.arc(winX + winW - 4.5, dotY, 2.2, 0, Math.PI * 2);
    ctx.fill();

    // Sichtbares straffes Magnetband entlang der linken Fensterseite von oberer zu unterer Spule
    const topR = maxTapeR * p.leftRadius;
    const botR = maxTapeR * p.rightRadius;
    ctx.strokeStyle = '#9c5a2e';
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(spoolX - topR * 0.88, -spoolOffsetY);
    ctx.lineTo(spoolX - botR * 0.88, spoolOffsetY);
    ctx.stroke();

    // BEIDE 100 % KREISRUNDEN SPULEN (oben = Abwickelspule, unten = Aufwickelspule)
    this._drawTapeSpool(ctx, spoolX, -spoolOffsetY, topR, hubR, p.leftAngle);
    this._drawTapeSpool(ctx, spoolX, spoolOffsetY, botR, hubR, p.rightAngle);

    // Schräger, subtiler Acrylglas-Reflex über das Sichtfenster
    const glassSheen = ctx.createLinearGradient(winX, winY, winX + winW, winY + winH * 0.65);
    glassSheen.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
    glassSheen.addColorStop(0.28, 'rgba(255, 255, 255, 0.03)');
    glassSheen.addColorStop(0.55, 'rgba(255, 255, 255, 0)');
    glassSheen.addColorStop(0.82, 'rgba(255, 240, 215, 0.06)');
    glassSheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = glassSheen;
    ctx.fillRect(winX, winY, winW, winH);

    ctx.restore();

    // Erhabener Fensterrahmen
    ctx.strokeStyle = 'rgba(255, 238, 212, 0.24)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.roundRect(winX, winY, winW, winH, winR);
    ctx.stroke();
  }

  _drawTapeSpool(ctx, x, y, tapeR, hubR, angle) {
    ctx.save();
    ctx.translate(x, y);

    // 1. Aufgewickeltes kupfer-kastanienbraunes Magnetband (100% rund, starker Kontrast!)
    if (tapeR > hubR + 0.8) {
      // Feiner Schatten unter dem Bandwickel
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
      ctx.shadowBlur = 8;
      const tapeGrad = ctx.createRadialGradient(-tapeR * 0.22, -tapeR * 0.22, hubR * 0.65, 0, 0, tapeR);
      tapeGrad.addColorStop(0, '#96542a');
      tapeGrad.addColorStop(0.45, '#6e3919');
      tapeGrad.addColorStop(0.84, '#4c250e');
      tapeGrad.addColorStop(1, '#844924');
      ctx.fillStyle = tapeGrad;
      ctx.beginPath();
      ctx.arc(0, 0, tapeR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Feine konzentrische Wickel-Glanzringe (machen Banddicke sofort sichtbar!)
      ctx.strokeStyle = 'rgba(255, 210, 152, 0.18)';
      ctx.lineWidth = 0.85;
      for (let r = hubR + 4.5; r < tapeR - 1.5; r += 4.2) {
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Klar definierter kupferfarbener Außenrand des Bandwickels
      ctx.strokeStyle = 'rgba(214, 138, 78, 0.72)';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.arc(0, 0, tapeR - 0.5, 0, Math.PI * 2);
      ctx.stroke();
    }

    // 2. Kontrastreicher elfenbeinweißer 6-Zahn-Spulenkern (Drehung sofort ablesbar!)
    ctx.rotate(angle);

    ctx.fillStyle = '#f5efe4';
    ctx.beginPath();
    ctx.arc(0, 0, hubR, 0, Math.PI * 2);
    ctx.fill();

    // Markante dunkle Speichen-Ausschnitte auf dem weißen Spulenring
    ctx.strokeStyle = 'rgba(46, 36, 28, 0.42)';
    ctx.lineWidth = 2.0;
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * hubR * 0.62, Math.sin(a) * hubR * 0.62);
      ctx.lineTo(Math.cos(a) * hubR * 0.94, Math.sin(a) * hubR * 0.94);
      ctx.stroke();
    }

    // Warmer Messing-Zierring am Spulenkern
    ctx.strokeStyle = 'rgba(218, 158, 76, 0.65)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(0, 0, hubR * 0.78, 0, Math.PI * 2);
    ctx.stroke();

    // Dunkles Innenloch mit 6 klaren weißen Mitnehmer-Zähnen
    const innerR = hubR * 0.56;
    ctx.fillStyle = '#121118';
    ctx.beginPath();
    ctx.arc(0, 0, innerR, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f5efe4';
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI * 2) / 6;
      ctx.save();
      ctx.rotate(a);
      ctx.fillRect(innerR - hubR * 0.22, -1.9, hubR * 0.26, 3.8);
      ctx.restore();
    }

    ctx.restore();
  }

  _renderLeftHeadBridge(ctx, w, h) {
    const p = this.physics;
    const innerX = -w * 0.26;
    const outerX = -w * 0.5;
    const innerHalfH = h * 0.265;
    const outerHalfH = h * 0.315;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(innerX, -innerHalfH);
    ctx.lineTo(innerX, innerHalfH);
    ctx.lineTo(outerX, outerHalfH);
    ctx.lineTo(outerX, -outerHalfH);
    ctx.closePath();

    const bridgeGrad = ctx.createLinearGradient(outerX, 0, innerX, 0);
    bridgeGrad.addColorStop(0, '#121118');
    bridgeGrad.addColorStop(0.55, '#1e1d26');
    bridgeGrad.addColorStop(1, '#2c2a35');
    ctx.fillStyle = bridgeGrad;
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 240, 215, 0.15)';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // Vertikaler Magnetband-Laufschlitz in der Tonkopf-Brücke
    const slotX = outerX + (innerX - outerX) * 0.48;
    const slotH = h * 0.25;
    ctx.fillStyle = '#08080c';
    ctx.beginPath();
    ctx.roundRect(slotX - 4.5, -slotH * 0.5, 9, slotH, 3);
    ctx.fill();

    // Durchlaufendes Kupfer-Magnetband im Schlitz
    ctx.fillStyle = '#754122';
    ctx.fillRect(slotX - 2.2, -slotH * 0.46, 4.4, slotH * 0.92);
    if (p.isRunning) {
      ctx.strokeStyle = 'rgba(255, 218, 174, 0.32)';
      ctx.lineWidth = 1.1;
      ctx.setLineDash([5, 9]);
      ctx.lineDashOffset = -p.tapePhase;
      ctx.beginPath();
      ctx.moveTo(slotX, -slotH * 0.44);
      ctx.lineTo(slotX, slotH * 0.44);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Capstan- & Führungsbohrungen
    const holeX = outerX + (innerX - outerX) * 0.44;
    for (const hy of [-h * 0.205, -h * 0.15, h * 0.15, h * 0.205]) {
      const r = Math.abs(hy) > h * 0.18 ? w * 0.032 : w * 0.02;
      ctx.fillStyle = '#07070b';
      ctx.beginPath();
      ctx.arc(holeX, hy, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 240, 215, 0.18)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    ctx.restore();
  }

  _drawScrew(ctx, x, y, r) {
    ctx.save();
    ctx.translate(x, y);
    const grad = ctx.createRadialGradient(-r * 0.3, -r * 0.3, 0.5, 0, 0, r);
    grad.addColorStop(0, '#a4a0a8');
    grad.addColorStop(0.6, '#4b4952');
    grad.addColorStop(1, '#1e1d22');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(10, 10, 14, 0.8)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-r * 0.55, 0);
    ctx.lineTo(r * 0.55, 0);
    ctx.moveTo(0, -r * 0.55);
    ctx.lineTo(0, r * 0.55);
    ctx.stroke();
    ctx.restore();
  }
}
