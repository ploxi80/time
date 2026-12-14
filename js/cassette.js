/**
 * Modus 5: Retro-Musikkassette
 * - Exakte Magnetband-Flächenerhaltung (R²): linke Spule leert sich, rechte Spule füllt sich bis 00:00
 * - Physikalisch realistische Drehzahlen (ω = v / R): leerere Spule dreht spürbar schneller!
 * - Detailreiches Vintage-Gehäuse (Schrauben, Etikett mit dynamischer Spielzeit, Acrylfenster, Bandführung)
 */

const R_HUB = 0.36; // Leerer weißer Spulenkern
const R_MAX = 1.0;  // Voll gewickelte Spule
const TAPE_AREA = R_MAX * R_MAX - R_HUB * R_HUB;
const LINEAR_TAPE_SPEED = 1.65; // Optisch harmonische Bandgeschwindigkeit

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

    this.leftRadius = R_MAX;
    this.rightRadius = R_HUB;
    this.leftAngle = 0;
    this.rightAngle = 0.4;
    this.tapePhase = 0;

    this.finished = false;
    this.stopRecoil = 0; // Kurzer mechanischer Rückstoß beim Auto-Stopp bei 00:00
    this.isRunning = false;
  }

  step(dtSec, elapsedMs, durationMs, isRunning) {
    const dt = Math.min(0.05, Math.max(0.001, dtSec));
    this.time += dt;
    this.durationMs = Math.max(1000, durationMs);
    this.isRunning = Boolean(isRunning);

    const progress = Math.max(0, Math.min(1, elapsedMs / this.durationMs));
    this.progress = progress;

    // 1. Exakte Flächenerhaltung des Magnetbands: R_left² + R_right² = R_max² + R_hub² = const!
    this.leftRadius = Math.sqrt(R_HUB * R_HUB + (1 - progress) * TAPE_AREA);
    this.rightRadius = Math.sqrt(R_HUB * R_HUB + progress * TAPE_AREA);

    // 2. Physikalisch echte Winkelgeschwindigkeiten (ω = v / R -> leere Spule dreht schneller!)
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
 * Hochdetail-Canvas-Renderer für die Retro-Audiokassette im OLED-Look.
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

    const safeTop = Math.max(132, height * 0.18);
    const safeBottom = Math.max(132, height * 0.18);
    const availH = Math.max(200, height - safeTop - safeBottom);

    // Klassisches Kassetten-Seitenverhältnis (~1.58 : 1), groß & gestochen scharf zentriert
    const cassW = Math.min(width * 0.9, availH * 1.4, 380);
    const cassH = cassW / 1.58;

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

    // 1. Subtiler warmer Hi-Fi-Bernstein-Lichtschein im Hintergrund
    const halo = ctx.createRadialGradient(cx, cy, cassW * 0.12, cx, cy, cassW * 0.85);
    halo.addColorStop(0, 'rgba(232, 162, 76, 0.12)');
    halo.addColorStop(0.55, 'rgba(120, 68, 28, 0.04)');
    halo.addColorStop(1, 'rgba(5, 5, 7, 0)');
    ctx.fillStyle = halo;
    ctx.fillRect(0, 0, this.width, this.height);

    // Mechanischer kleiner Rückstoß-Zuck beim Auto-Stopp bei 00:00
    const recoilY = p.stopRecoil > 0 ? Math.sin(p.stopRecoil * Math.PI * 3) * 2.5 * p.stopRecoil : 0;

    ctx.save();
    ctx.translate(cx, cy + recoilY);

    const hw = cassW * 0.5;
    const hh = cassH * 0.5;
    const rad = cassW * 0.036;

    // 2. Weicher Tiefenschatten hinter der Kassette
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.78)';
    ctx.shadowBlur = 32;
    ctx.shadowOffsetY = 14;
    ctx.fillStyle = '#141319';
    ctx.beginPath();
    ctx.roundRect(-hw, -hh, cassW, cassH, rad);
    ctx.fill();
    ctx.restore();

    // 3. Mattes Anthrazit-/Graphit-Gehäuse mit 3D-Fasen
    const shellGrad = ctx.createLinearGradient(-hw, -hh, hw, hh);
    shellGrad.addColorStop(0, '#2c2a32');
    shellGrad.addColorStop(0.35, '#1d1c23');
    shellGrad.addColorStop(0.75, '#141319');
    shellGrad.addColorStop(1, '#23212a');
    ctx.fillStyle = shellGrad;
    ctx.beginPath();
    ctx.roundRect(-hw, -hh, cassW, cassH, rad);
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 240, 215, 0.14)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // 4. Vintage-Papier-Etikett (Creme / Bernstein / Terrakotta)
    this._renderLabel(ctx, cassW, cassH, p.durationMs);

    // 5. Zentrales Sichtfenster + Spulen + Magnetband + Acryl-Reflex
    this._renderTapeWindowAndReels(ctx, cassW, cassH);

    // 6. Unteres trapezförmiges Tonkopf-Gehäuse mit Führungsstiften & Bandlauf
    this._renderBottomBridge(ctx, cassW, cassH);

    // 7. Vier metallische Kreuzschlitz-Schrauben in den Ecken
    const sx = hw - cassW * 0.055;
    const sy = hh - cassH * 0.082;
    this._drawScrew(ctx, -sx, -sy, cassW * 0.018);
    this._drawScrew(ctx, sx, -sy, cassW * 0.018);
    this._drawScrew(ctx, -sx, sy, cassW * 0.018);
    this._drawScrew(ctx, sx, sy, cassW * 0.018);

    // Kleine laufende Betriebs-LED-Reflexion oben rechts am Gehäuse
    const ledAlpha = p.isRunning ? 0.85 : p.finished ? 0.2 : 0.35;
    ctx.fillStyle = p.isRunning ? `rgba(255, 178, 72, ${ledAlpha})` : `rgba(255, 232, 192, ${ledAlpha})`;
    ctx.beginPath();
    ctx.arc(hw - cassW * 0.12, -hh + cassH * 0.075, 2.3, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  _renderLabel(ctx, w, h, durationMs) {
    const lx = -w * 0.425;
    const ly = -h * 0.415;
    const lw = w * 0.85;
    const lh = h * 0.625;
    const lr = w * 0.02;

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(lx, ly, lw, lh, lr);
    ctx.clip();

    // Warmes Vintage-Creme-Papier
    const paperGrad = ctx.createLinearGradient(0, ly, 0, ly + lh);
    paperGrad.addColorStop(0, '#f3e7d0');
    paperGrad.addColorStop(0.45, '#e8d6b6');
    paperGrad.addColorStop(1, '#d7be95');
    ctx.fillStyle = paperGrad;
    ctx.fillRect(lx, ly, lw, lh);

    // Ikonische Retro-Farbstreifen (Bernstein + Kupfer-Terrakotta)
    const stripeY = ly + lh * 0.28;
    ctx.fillStyle = '#cf7432';
    ctx.fillRect(lx, stripeY, lw, lh * 0.09);
    ctx.fillStyle = '#e5a94c';
    ctx.fillRect(lx, stripeY + lh * 0.09, lw, lh * 0.065);
    ctx.fillStyle = '#25212a';
    ctx.fillRect(lx, stripeY + lh * 0.155, lw, lh * 0.48);

    // Feine Schreiblinien oben auf dem Etikett
    ctx.strokeStyle = 'rgba(65, 48, 30, 0.22)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(lx + lw * 0.05, ly + lh * 0.19);
    ctx.lineTo(lx + lw * 0.95, ly + lh * 0.19);
    ctx.stroke();

    // Beschriftung: SIDE A, VISUAL TIMER & dynamische Spielzeit (z. B. C-05)
    const totalSec = Math.round(durationMs / 1000);
    const codeText = totalSec >= 60
      ? `C-${String(Math.round(totalSec / 60)).padStart(2, '0')}`
      : `${String(totalSec).padStart(2, '0')}S`;

    ctx.fillStyle = '#2a2018';
    ctx.font = `700 ${Math.max(10, Math.round(w * 0.036))}px -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText('A', lx + lw * 0.05, ly + lh * 0.115);

    ctx.font = `600 ${Math.max(9, Math.round(w * 0.028))}px -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillText('VISUAL TIMER · CHROME TYPE II', 0, ly + lh * 0.115);

    ctx.textAlign = 'right';
    ctx.font = `700 ${Math.max(10, Math.round(w * 0.033))}px -apple-system, BlinkMacSystemFont, sans-serif`;
    ctx.fillStyle = '#9c4518';
    ctx.fillText(codeText, lx + lw * 0.95, ly + lh * 0.115);

    ctx.restore();

    // Feine Kante ums Etikett
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(lx, ly, lw, lh, lr);
    ctx.stroke();
  }

  _renderTapeWindowAndReels(ctx, w, h) {
    const p = this.physics;
    const reelY = -h * 0.035;
    const reelOffsetX = w * 0.215;
    const maxTapeR = w * 0.195;
    const hubR = maxTapeR * R_HUB;

    // 1. Vertieftes dunkles Sichtfenster (zeigt beide Spulen + die Skala in der Mitte)
    const winW = w * 0.68;
    const winH = h * 0.32;
    const winX = -winW * 0.5;
    const winY = reelY - winH * 0.5;
    const winR = winH * 0.48;

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(winX, winY, winW, winH, winR);
    ctx.fillStyle = '#09090d';
    ctx.fill();
    ctx.clip();

    // 2. Magnetband-Wickel links & rechts (exakt nach R_left / R_right!)
    this._drawTapeSpool(ctx, -reelOffsetX, reelY, maxTapeR * p.leftRadius, hubR, p.leftAngle);
    this._drawTapeSpool(ctx, reelOffsetX, reelY, maxTapeR * p.rightRadius, hubR, p.rightAngle);

    // 3. Straffes Magnetband zwischen linker & rechter Spule (unten entlang sichtbar)
    const leftTangY = reelY + maxTapeR * p.leftRadius * 0.82;
    const rightTangY = reelY + maxTapeR * p.rightRadius * 0.82;
    ctx.strokeStyle = '#3a271c';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(-reelOffsetX, leftTangY);
    ctx.lineTo(reelOffsetX, rightTangY);
    ctx.stroke();

    // 4. Zentrales kleines Fenster-Balken-Overlay mit feiner Fortschrittsskala (0 · 50 · 100)
    const scaleW = w * 0.2;
    ctx.fillStyle = 'rgba(20, 18, 25, 0.72)';
    ctx.fillRect(-scaleW * 0.5, winY, scaleW, winH);

    // Feine weiße Skalen-Striche
    ctx.strokeStyle = 'rgba(246, 232, 206, 0.45)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 8; i++) {
      const tx = -scaleW * 0.4 + (scaleW * 0.8 * i) / 8;
      const tall = i % 4 === 0 ? 7 : i % 2 === 0 ? 4.5 : 2.5;
      ctx.beginPath();
      ctx.moveTo(tx, reelY + winH * 0.28);
      ctx.lineTo(tx, reelY + winH * 0.28 - tall);
      ctx.stroke();
    }

    // Kleiner wandernder Fortschrittszeiger in der Skala
    const markerX = -scaleW * 0.4 + scaleW * 0.8 * p.progress;
    ctx.fillStyle = '#e8a84a';
    ctx.beginPath();
    ctx.arc(markerX, reelY + winH * 0.34, 2.1, 0, Math.PI * 2);
    ctx.fill();

    // 5. Schräger Acryl-Glasreflex über das Sichtfenster
    const glassSheen = ctx.createLinearGradient(winX, winY, winX + winW * 0.6, winY + winH);
    glassSheen.addColorStop(0, 'rgba(255, 255, 255, 0.16)');
    glassSheen.addColorStop(0.32, 'rgba(255, 255, 255, 0.04)');
    glassSheen.addColorStop(0.55, 'rgba(255, 255, 255, 0)');
    glassSheen.addColorStop(0.8, 'rgba(255, 240, 215, 0.07)');
    glassSheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = glassSheen;
    ctx.fillRect(winX, winY, winW, winH);

    ctx.restore();

    // Feiner erhabener Rahmen ums Sichtfenster
    ctx.strokeStyle = 'rgba(255, 238, 210, 0.2)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(winX, winY, winW, winH, winR);
    ctx.stroke();
  }

  _drawTapeSpool(ctx, x, y, tapeR, hubR, angle) {
    ctx.save();
    ctx.translate(x, y);

    // 1. Aufgewickeltes Eisenoxid-Magnetband (tiefes Dunkelbraun-Anthrazit mit feinen Rillen)
    if (tapeR > hubR + 0.8) {
      const tapeGrad = ctx.createRadialGradient(-tapeR * 0.2, -tapeR * 0.2, hubR * 0.7, 0, 0, tapeR);
      tapeGrad.addColorStop(0, '#3e291d');
      tapeGrad.addColorStop(0.5, '#261811');
      tapeGrad.addColorStop(0.85, '#19100c');
      tapeGrad.addColorStop(1, '#3b281c');
      ctx.fillStyle = tapeGrad;
      ctx.beginPath();
      ctx.arc(0, 0, tapeR, 0, Math.PI * 2);
      ctx.fill();

      // Feine konzentrische Bandlagen-Glanzringe
      ctx.strokeStyle = 'rgba(255, 214, 172, 0.065)';
      ctx.lineWidth = 0.7;
      for (let r = hubR + 4; r < tapeR - 1; r += 3.6) {
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    // 2. Weißer drehender Spulenkern + 6 Zähne + Markierungs-Kerben
    ctx.rotate(angle);

    // Äußerer heller Kunststoffring der Spule
    ctx.fillStyle = '#ece5d8';
    ctx.beginPath();
    ctx.arc(0, 0, hubR, 0, Math.PI * 2);
    ctx.fill();

    // Sichtbare Speichen-Segmente auf dem weißen Ring (machen die Drehung sofort klar erkennbar!)
    ctx.strokeStyle = 'rgba(52, 42, 34, 0.34)';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * hubR * 0.62, Math.sin(a) * hubR * 0.62);
      ctx.lineTo(Math.cos(a) * hubR * 0.94, Math.sin(a) * hubR * 0.94);
      ctx.stroke();
    }

    // Dunkles Innenloch mit 6 typischen Kassetten-Mitnehmerzähnen
    const innerR = hubR * 0.58;
    ctx.fillStyle = '#09090d';
    ctx.beginPath();
    ctx.arc(0, 0, innerR, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#ece5d8';
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI * 2) / 6;
      ctx.save();
      ctx.rotate(a);
      ctx.fillRect(innerR - hubR * 0.2, -1.6, hubR * 0.24, 3.2);
      ctx.restore();
    }

    ctx.restore();
  }

  _renderBottomBridge(ctx, w, h) {
    const p = this.physics;
    const topW = w * 0.54;
    const botW = w * 0.64;
    const topY = h * 0.255;
    const botY = h * 0.5;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-topW * 0.5, topY);
    ctx.lineTo(topW * 0.5, topY);
    ctx.lineTo(botW * 0.5, botY);
    ctx.lineTo(-botW * 0.5, botY);
    ctx.closePath();

    const bridgeGrad = ctx.createLinearGradient(0, topY, 0, botY);
    bridgeGrad.addColorStop(0, '#2a2832');
    bridgeGrad.addColorStop(0.45, '#1b1a22');
    bridgeGrad.addColorStop(1, '#100f15');
    ctx.fillStyle = bridgeGrad;
    ctx.fill();

    ctx.strokeStyle = 'rgba(255, 240, 215, 0.14)';
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // Sichtbarer Magnetband-Schlitz in der unteren Brücke (Band bewegt sich fein beim Laufen!)
    const slotW = w * 0.26;
    const slotY = topY + (botY - topY) * 0.52;
    ctx.fillStyle = '#07070a';
    ctx.beginPath();
    ctx.roundRect(-slotW * 0.5, slotY - 4, slotW, 8, 3);
    ctx.fill();

    // Durchlaufendes Magnetband + subtiler goldener Druckfilz in der Mitte
    ctx.fillStyle = '#3b261a';
    ctx.fillRect(-slotW * 0.46, slotY - 2, slotW * 0.92, 4);
    if (p.isRunning) {
      ctx.strokeStyle = 'rgba(255, 218, 174, 0.22)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 8]);
      ctx.lineDashOffset = -p.tapePhase;
      ctx.beginPath();
      ctx.moveTo(-slotW * 0.44, slotY);
      ctx.lineTo(slotW * 0.44, slotY);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Führungsbohrungen (Capstan- & Positionierlöcher)
    const holeY = topY + (botY - topY) * 0.56;
    for (const hx of [-w * 0.21, -w * 0.155, w * 0.155, w * 0.21]) {
      const r = Math.abs(hx) > w * 0.18 ? w * 0.022 : w * 0.014;
      ctx.fillStyle = '#050507';
      ctx.beginPath();
      ctx.arc(hx, holeY, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 240, 215, 0.16)';
      ctx.lineWidth = 0.9;
      ctx.stroke();
    }

    ctx.restore();
  }

  _drawScrew(ctx, x, y, r) {
    ctx.save();
    ctx.translate(x, y);
    const grad = ctx.createRadialGradient(-r * 0.3, -r * 0.3, 0.5, 0, 0, r);
    grad.addColorStop(0, '#9c989e');
    grad.addColorStop(0.6, '#48464d');
    grad.addColorStop(1, '#1e1d22');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = 'rgba(10, 10, 14, 0.8)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-r * 0.55, 0);
    ctx.lineTo(r * 0.55, 0);
    ctx.moveTo(0, -r * 0.55);
    ctx.lineTo(0, r * 0.55);
    ctx.stroke();
    ctx.restore();
  }
}
