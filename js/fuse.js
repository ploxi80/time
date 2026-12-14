/**
 * Modus 3: Brennende Zündschnur & Comic-Bombe
 * - Geflochtene Hanf-Lunte auf exakter Bogenlängen-S-Kurve (konstante Brenngeschwindigkeit)
 * - Physikalischer Funkenflug, Glutkern, feiner Rauch & dynamische Reflexion auf der Bombe
 * - Bei exakt 00:00: kurzer Screen-Shake, Lichtblitz & aufquellende Comic-Rauchwolke
 */

const PATH_SAMPLES = 320;

function createRng(seed = 0x7f4a7c15) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Erzeugt eine elegante S-förmige Zündschnur-Kurve in normierten Bühnen-Koordinaten:
 * x in [-1..1] (relativ zur halben Bühnenbreite), y in [0..1] (0 = oben, 1 = Bomben-Hals).
 */
function sampleRawCurve(t) {
  // Sanfte geschlängelte 3-Bogen-Lunte von oben links bis direkt in den Bombenhals (0, 1)
  const y = t;
  // Envelope sorgt dafür, dass die Schnur oben harmonisch beginnt und bei t=1 exakt bei x=0 endet
  const endTaper = Math.pow(1 - t, 0.85);
  const wave = Math.sin(t * Math.PI * 2.55 - 0.55) * 0.72 * endTaper;
  const bend = Math.sin(t * Math.PI) * 0.14 * (1 - t);
  const x = wave + bend;
  return { x, y };
}

/** Vorberechnete Bogenlängen-Tabelle für exakt gleichmäßige Brenngeschwindigkeit. */
function buildArcLengthPath() {
  const raw = [];
  const cumLen = new Float64Array(PATH_SAMPLES + 1);
  let total = 0;

  for (let i = 0; i <= PATH_SAMPLES; i++) {
    const t = i / PATH_SAMPLES;
    const pt = sampleRawCurve(t);
    raw.push(pt);
    if (i > 0) {
      const dx = pt.x - raw[i - 1].x;
      const dy = (pt.y - raw[i - 1].y) * 1.45; // Hochformat-Aspekt berücksichtigen
      total += Math.hypot(dx, dy);
      cumLen[i] = total;
    }
  }

  for (let i = 0; i <= PATH_SAMPLES; i++) {
    cumLen[i] /= total;
  }

  // Gleichmäßig nach Bogenlänge u in [0..1] neu abtasten
  const uniform = [];
  for (let i = 0; i <= PATH_SAMPLES; i++) {
    const u = i / PATH_SAMPLES;
    let lo = 0;
    let hi = PATH_SAMPLES;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (cumLen[mid] < u) lo = mid;
      else hi = mid;
    }
    const f = cumLen[hi] > cumLen[lo] ? (u - cumLen[lo]) / (cumLen[hi] - cumLen[lo]) : 0;
    const p0 = raw[lo];
    const p1 = raw[hi];
    uniform.push({
      x: p0.x + (p1.x - p0.x) * f,
      y: p0.y + (p1.y - p0.y) * f,
    });
  }

  return uniform;
}

const FUSE_PATH = buildArcLengthPath();

/**
 * Headless-fähige Physik-Engine für Zündschnur, Funkenflug, Screen-Shake & Comic-Rauchwolke.
 */
export class FusePhysics {
  constructor(seed = 20261214) {
    this.rng = createRng(seed);
    this.path = FUSE_PATH;
    this.reset();
  }

  reset() {
    this.time = 0;
    this.progress = 0; // 0 = volle Schnur, 1 = Bombe erreicht
    this.exploded = false;
    this.explodeElapsed = 0;

    // Screen-Shake Zustand bei 00:00
    this.shakeTime = 0;
    this.shakeX = 0;
    this.shakeY = 0;

    // Brennpunkt-Position (normiert)
    this.burnPoint = { ...this.path[0] };
    this.burnTangent = { x: 1, y: 0 };
    this.bombShake = 0;

    this.sparks = [];
    this.fuseSmoke = [];
    this.cloudPuffs = [];
    this.burstStars = [];
    this._sparkAcc = 0;
    this._smokeAcc = 0;
  }

  /** Gibt Position und Tangente bei normierter Bogenlänge u in [0..1] zurück. */
  getPointAt(u) {
    const clamped = Math.max(0, Math.min(1, u));
    const idxF = clamped * PATH_SAMPLES;
    const i0 = Math.min(PATH_SAMPLES - 1, Math.floor(idxF));
    const i1 = Math.min(PATH_SAMPLES, i0 + 1);
    const f = idxF - i0;
    const p0 = this.path[i0];
    const p1 = this.path[i1];
    const tx = p1.x - p0.x;
    const ty = p1.y - p0.y;
    const len = Math.hypot(tx, ty) || 1;
    return {
      x: p0.x + tx * f,
      y: p0.y + ty * f,
      tx: tx / len,
      ty: ty / len,
    };
  }

  step(dtSec, elapsedMs, durationMs, isRunning) {
    const dt = Math.min(0.05, Math.max(0.001, dtSec));
    this.time += dt;

    const safeDur = Math.max(1000, durationMs);
    const progress = Math.max(0, Math.min(1, elapsedMs / safeDur));
    this.progress = progress;

    const pt = this.getPointAt(progress);
    this.burnPoint = { x: pt.x, y: pt.y };
    this.burnTangent = { x: pt.tx, y: pt.ty };

    // Leichtes nervöses Zittern der Bombe auf den letzten 12%
    if (isRunning && !this.exploded && progress > 0.85) {
      const panic = (progress - 0.85) / 0.15;
      this.bombShake = panic * panic;
    } else {
      this.bombShake = 0;
    }

    // Explosion exakt bei progress >= 1.0 (00:00)
    if (progress >= 1.0) {
      if (!this.exploded) {
        this._triggerExplosion();
      }
      this.explodeElapsed += dt;
    } else {
      this.exploded = false;
      this.explodeElapsed = 0;
      this.shakeTime = 0;
      this.shakeX = 0;
      this.shakeY = 0;
      this.cloudPuffs.length = 0;
      this.burstStars.length = 0;
    }

    // Screen-Shake abklingen lassen
    if (this.shakeTime > 0) {
      this.shakeTime = Math.max(0, this.shakeTime - dt);
      const decay = this.shakeTime / 0.55;
      const amp = 13 * decay * decay;
      this.shakeX = Math.sin(this.time * 72) * amp + Math.cos(this.time * 47) * amp * 0.45;
      this.shakeY = Math.cos(this.time * 64) * amp * 0.85 + Math.sin(this.time * 53) * amp * 0.35;
    } else {
      this.shakeX = 0;
      this.shakeY = 0;
    }

    // Funkenflug & Lunte-Rauch während des Brennens
    if (isRunning && !this.exploded) {
      this._sparkAcc += dt * 78;
      while (this._sparkAcc >= 1) {
        this._sparkAcc -= 1;
        if (this.sparks.length < 85) {
          const angle = this.rng() * Math.PI * 2;
          const speed = 45 + this.rng() * 145;
          this.sparks.push({
            u: progress,
            x: 0, // lokaler Pixel-Offset ab aktuellem Brennpunkt beim Spawn
            y: 0,
            ox: pt.x,
            oy: pt.y,
            vx: Math.cos(angle) * speed - pt.tx * 28,
            vy: Math.sin(angle) * speed - 42,
            life: 0.22 + this.rng() * 0.34,
            maxLife: 0.56,
            size: 1.1 + this.rng() * 1.4,
            hot: 0.6 + this.rng() * 0.4,
          });
        }
      }

      this._smokeAcc += dt * 16;
      while (this._smokeAcc >= 1) {
        this._smokeAcc -= 1;
        if (this.fuseSmoke.length < 40) {
          this.fuseSmoke.push({
            ox: pt.x,
            oy: pt.y,
            x: (this.rng() - 0.5) * 4,
            y: -2,
            vx: (this.rng() - 0.5) * 14,
            vy: -28 - this.rng() * 18,
            radius: 2.5 + this.rng() * 3,
            age: 0,
            maxAge: 0.9 + this.rng() * 0.65,
          });
        }
      }
    }

    // Funken aktualisieren
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life -= dt;
      if (s.life <= 0) {
        this.sparks.splice(i, 1);
        continue;
      }
      s.vy += 290 * dt;
      s.vx *= Math.exp(-dt * 2.2);
      s.x += s.vx * dt;
      s.y += s.vy * dt;
    }

    // Feiner Lunte-Rauch
    for (let i = this.fuseSmoke.length - 1; i >= 0; i--) {
      const m = this.fuseSmoke[i];
      m.age += dt;
      if (m.age >= m.maxAge) {
        this.fuseSmoke.splice(i, 1);
        continue;
      }
      m.x += (m.vx + Math.sin(m.age * 5 + i) * 8) * dt;
      m.y += m.vy * dt;
      m.radius += dt * 9;
    }

    // Comic-Rauchwolke & Explosions-Sterne nach 00:00
    for (let i = this.cloudPuffs.length - 1; i >= 0; i--) {
      const c = this.cloudPuffs[i];
      c.age += dt;
      if (c.age >= c.maxAge) {
        this.cloudPuffs.splice(i, 1);
        continue;
      }
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      c.vx *= Math.exp(-dt * 2.6);
      c.vy = c.vy * Math.exp(-dt * 2.1) - 10 * dt;
      c.radius += dt * c.growSpeed * Math.max(0.15, 1 - c.age / c.maxAge);
    }

    for (let i = this.burstStars.length - 1; i >= 0; i--) {
      const b = this.burstStars[i];
      b.age += dt;
      if (b.age >= b.maxAge) {
        this.burstStars.splice(i, 1);
        continue;
      }
      b.vy += 240 * dt;
      b.vx *= Math.exp(-dt * 1.8);
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.rot += b.rotVel * dt;
    }
  }

  _triggerExplosion() {
    this.exploded = true;
    this.explodeElapsed = 0;
    this.shakeTime = 0.55;

    // 22 weich beleuchtete Comic-Rauchballen
    this.cloudPuffs.length = 0;
    for (let i = 0; i < 22; i++) {
      const ang = (i / 22) * Math.PI * 2 + (this.rng() - 0.5) * 0.35;
      const distSpeed = 24 + this.rng() * 96;
      const isCenter = i < 5;
      this.cloudPuffs.push({
        x: (this.rng() - 0.5) * 14,
        y: (this.rng() - 0.5) * 14,
        vx: Math.cos(ang) * (isCenter ? distSpeed * 0.35 : distSpeed),
        vy: Math.sin(ang) * (isCenter ? distSpeed * 0.35 : distSpeed) - 18,
        radius: isCenter ? 22 + this.rng() * 14 : 13 + this.rng() * 14,
        growSpeed: 26 + this.rng() * 24,
        age: 0,
        maxAge: 2.6 + this.rng() * 1.6,
        shade: 0.72 + this.rng() * 0.28,
      });
    }

    // 18 gold-orange Comic-Explosionsfunken
    this.burstStars.length = 0;
    for (let i = 0; i < 18; i++) {
      const ang = (i / 18) * Math.PI * 2 + (this.rng() - 0.5) * 0.3;
      const spd = 95 + this.rng() * 165;
      this.burstStars.push({
        x: 0,
        y: 0,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 40,
        size: 3 + this.rng() * 3.5,
        rot: this.rng() * Math.PI * 2,
        rotVel: (this.rng() - 0.5) * 10,
        age: 0,
        maxAge: 0.7 + this.rng() * 0.55,
      });
    }
  }
}

/**
 * Hochdetail-Canvas-Renderer für die Brennende Zündschnur & Comic-Bombe.
 */
export class FuseScene {
  constructor() {
    this.physics = new FusePhysics();
    this.width = 0;
    this.height = 0;
    this.dpr = 1;

    this.layout = {
      cx: 0,
      fuseTopY: 0,
      fuseBotY: 0,
      fuseHalfW: 0,
      bombY: 0,
      bombR: 0,
    };
  }

  resize(width, height, dpr) {
    this.width = width;
    this.height = height;
    this.dpr = dpr;

    const safeTop = Math.max(138, height * 0.185);
    const safeBottom = Math.max(132, height * 0.175);
    const availH = Math.max(240, height - safeTop - safeBottom);

    const bombR = Math.min(width * 0.165, availH * 0.155, 68);
    const bombY = height - safeBottom - bombR - 20;
    const fuseTopY = safeTop + 16;
    const fuseBotY = bombY - bombR - 14;
    const fuseHalfW = Math.min(width * 0.34, 150);

    this.layout = {
      cx: width * 0.5,
      fuseTopY,
      fuseBotY,
      fuseHalfW,
      bombY,
      bombR,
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

  _mapPt(nx, ny) {
    const { cx, fuseTopY, fuseBotY, fuseHalfW } = this.layout;
    return {
      x: cx + nx * fuseHalfW,
      y: fuseTopY + ny * (fuseBotY - fuseTopY),
    };
  }

  render(ctx) {
    const p = this.physics;
    const { cx, bombY, bombR } = this.layout;
    const burnPx = this._mapPt(p.burnPoint.x, p.burnPoint.y);

    ctx.save();
    // Screen-Shake direkt auf die gesamte Bühne bei 00:00!
    if (p.shakeTime > 0) {
      ctx.translate(p.shakeX, p.shakeY);
    }

    // 1. Dynamisches warmes Funken-Umgebungslicht auf dem OLED-Hintergrund
    if (!p.exploded) {
      const flicker = 0.85 + Math.sin(p.time * 28) * 0.15;
      const glowR = Math.max(150, this.width * 0.52);
      const glow = ctx.createRadialGradient(burnPx.x, burnPx.y, 4, burnPx.x, burnPx.y, glowR);
      glow.addColorStop(0, `rgba(255, 195, 86, ${(0.24 * flicker).toFixed(3)})`);
      glow.addColorStop(0.35, `rgba(235, 108, 28, ${(0.09 * flicker).toFixed(3)})`);
      glow.addColorStop(1, 'rgba(5, 5, 7, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(-30, -30, this.width + 60, this.height + 60);
    } else if (p.explodeElapsed < 0.35) {
      // Kurzer warmer Explosions-Blitz
      const flashAlpha = Math.max(0, 1 - p.explodeElapsed / 0.35);
      const flash = ctx.createRadialGradient(cx, bombY, 8, cx, bombY, this.width * 0.75);
      flash.addColorStop(0, `rgba(255, 246, 200, ${(0.72 * flashAlpha).toFixed(3)})`);
      flash.addColorStop(0.38, `rgba(255, 152, 46, ${(0.34 * flashAlpha).toFixed(3)})`);
      flash.addColorStop(1, 'rgba(5, 5, 7, 0)');
      ctx.fillStyle = flash;
      ctx.fillRect(-30, -30, this.width + 60, this.height + 60);
    }

    // 2. Bodenschatten / Rußfleck unter der Bombe
    const shadowY = bombY + bombR + 12;
    const shadowGrad = ctx.createRadialGradient(cx, shadowY, 4, cx, shadowY, bombR * 1.45);
    shadowGrad.addColorStop(0, p.exploded ? 'rgba(20, 18, 22, 0.7)' : 'rgba(0, 0, 0, 0.82)');
    shadowGrad.addColorStop(0.65, 'rgba(0, 0, 0, 0.32)');
    shadowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.save();
    ctx.translate(cx, shadowY);
    ctx.scale(1, 0.24);
    ctx.beginPath();
    ctx.arc(0, 0, bombR * 1.45, 0, Math.PI * 2);
    ctx.fillStyle = shadowGrad;
    ctx.fill();
    ctx.restore();

    // 3. Verbleibende geflochtene Zündschnur (verschwindet sauber hinter dem Brennpunkt)
    if (!p.exploded && p.progress < 0.999) {
      this._renderBraidedFuse(ctx, p.progress);
    }

    // 4. Comic-Bombe (bis zur Explosion bei 00:00)
    if (!p.exploded) {
      const bx = cx + (p.bombShake > 0 ? Math.sin(p.time * 68) * 3.2 * p.bombShake : 0);
      const by = bombY + (p.bombShake > 0 ? Math.cos(p.time * 54) * 2.2 * p.bombShake : 0);
      this._renderComicBomb(ctx, bx, by, bombR, burnPx);
    }

    // 5. Feiner Lunte-Rauch
    this._renderFuseSmoke(ctx);

    // 6. Glühender Brennpunkt & physikalischer Funkenflug
    if (!p.exploded) {
      this._renderBurnHeadAndSparks(ctx, burnPx);
    }

    // 7. Comic-Rauchwolke & Explosions-Sterne bei 00:00
    if (p.exploded) {
      this._renderExplosionCloud(ctx, cx, bombY);
    }

    ctx.restore();
  }

  _renderBraidedFuse(ctx, progress) {
    const startIdx = Math.min(PATH_SAMPLES - 1, Math.floor(progress * PATH_SAMPLES));
    const startPt = this.physics.getPointAt(progress);
    const pts = [this._mapPt(startPt.x, startPt.y)];
    for (let i = startIdx + 1; i <= PATH_SAMPLES; i++) {
      pts.push(this._mapPt(this.physics.path[i].x, this.physics.path[i].y));
    }
    if (pts.length < 2) return;

    const ropeW = 7.2;

    // 1. Weicher Schlagschatten der Schnur
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(pts[0].x + 3, pts[0].y + 6);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x + 3, pts[i].y + 6);
    ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.lineWidth = ropeW + 2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();

    // 2. Dunkle Hanf-Außenkontur
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.strokeStyle = '#5c4328';
    ctx.lineWidth = ropeW + 1.4;
    ctx.stroke();

    // 3. Warmer Hanf-Grundkörper
    ctx.strokeStyle = '#c29c68';
    ctx.lineWidth = ropeW - 0.6;
    ctx.stroke();

    // 4. Realistische geflochtene Seil-Windungen (diagonale Stränge)
    ctx.strokeStyle = 'rgba(66, 44, 22, 0.58)';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    for (let i = 2; i < pts.length - 1; i += 3) {
      const prev = pts[i - 1];
      const curr = pts[i];
      const next = pts[i + 1];
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const half = ropeW * 0.46;
      ctx.beginPath();
      ctx.moveTo(curr.x - nx * half - (dx / len) * 1.8, curr.y - ny * half - (dy / len) * 1.8);
      ctx.lineTo(curr.x + nx * half + (dx / len) * 1.8, curr.y + ny * half + (dy / len) * 1.8);
      ctx.stroke();
    }

    // 5. Zartes Oberlicht entlang der Schnur
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y - 1.2);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y - 1.2);
    ctx.strokeStyle = 'rgba(255, 236, 198, 0.34)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // 6. Verkohlte Spitze direkt am Brennpunkt
    const tipEnd = pts[Math.min(pts.length - 1, 3)];
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    ctx.lineTo(tipEnd.x, tipEnd.y);
    ctx.strokeStyle = '#241a15';
    ctx.lineWidth = ropeW;
    ctx.stroke();

    ctx.restore();
  }

  _renderComicBomb(ctx, cx, cy, r, burnPx) {
    ctx.save();

    // 1. Zylindrischer Messing-/Eisen-Halskragen oben auf der Bombe
    const collarW = r * 0.46;
    const collarH = r * 0.3;
    const collarY = cy - r - collarH * 0.45;
    const collarGrad = ctx.createLinearGradient(cx - collarW * 0.5, 0, cx + collarW * 0.5, 0);
    collarGrad.addColorStop(0, '#16161b');
    collarGrad.addColorStop(0.28, '#4a4c57');
    collarGrad.addColorStop(0.5, '#686b78');
    collarGrad.addColorStop(0.8, '#23242b');
    collarGrad.addColorStop(1, '#0d0d11');

    ctx.fillStyle = collarGrad;
    ctx.beginPath();
    ctx.roundRect(cx - collarW * 0.5, collarY, collarW, collarH, 5);
    ctx.fill();

    // Messing-Zierring am Halskragen
    const brassBand = ctx.createLinearGradient(cx - collarW * 0.5, 0, cx + collarW * 0.5, 0);
    brassBand.addColorStop(0, '#3a2610');
    brassBand.addColorStop(0.4, '#e5b96f');
    brassBand.addColorStop(0.75, '#7e5722');
    brassBand.addColorStop(1, '#241709');
    ctx.fillStyle = brassBand;
    ctx.fillRect(cx - collarW * 0.52, collarY + collarH * 0.22, collarW * 1.04, 3.2);

    // 2. Gusseiserne Bombenkugel
    const sphereGrad = ctx.createRadialGradient(
      cx - r * 0.34,
      cy - r * 0.36,
      r * 0.08,
      cx,
      cy,
      r * 1.08
    );
    sphereGrad.addColorStop(0, '#5a5d6b');
    sphereGrad.addColorStop(0.22, '#2d2f38');
    sphereGrad.addColorStop(0.58, '#15161c');
    sphereGrad.addColorStop(0.88, '#0b0c10');
    sphereGrad.addColorStop(1, '#1d1f28');

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = sphereGrad;
    ctx.fill();

    // Feiner äußerer Rim-Kontrast gegen den OLED-Hintergrund
    ctx.strokeStyle = 'rgba(210, 222, 245, 0.16)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    // 3. Dynamische orange Funken-Spiegelung auf der oberen Kugelhälfte (wird stärker je näher die Glut!)
    const dist = Math.hypot(burnPx.x - cx, burnPx.y - cy);
    const proximity = Math.max(0.15, Math.min(1, 1 - (dist - r) / (r * 4.2)));
    const flicker = 0.85 + Math.sin(this.physics.time * 32) * 0.15;
    const sparkRefl = ctx.createRadialGradient(
      cx + (burnPx.x - cx) * 0.25,
      cy - r * 0.62,
      2,
      cx,
      cy - r * 0.45,
      r * 0.95
    );
    sparkRefl.addColorStop(0, `rgba(255, 178, 66, ${(0.42 * proximity * flicker).toFixed(3)})`);
    sparkRefl.addColorStop(0.5, `rgba(235, 92, 22, ${(0.16 * proximity * flicker).toFixed(3)})`);
    sparkRefl.addColorStop(1, 'rgba(255, 100, 20, 0)');
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = sparkRefl;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    ctx.restore();

    // 4. Klassischer geschwungener Comic-Glanzpunkt oben links
    ctx.save();
    ctx.translate(cx - r * 0.36, cy - r * 0.34);
    ctx.rotate(-0.62);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.beginPath();
    ctx.ellipse(0, 0, r * 0.14, r * 0.27, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.48)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.02, -r * 0.08, r * 0.055, r * 0.09, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.restore();
  }

  _renderFuseSmoke(ctx) {
    const smoke = this.physics.fuseSmoke;
    for (let i = 0; i < smoke.length; i++) {
      const m = smoke[i];
      const base = this._mapPt(m.ox, m.oy);
      const px = base.x + m.x;
      const py = base.y + m.y;
      const life = m.age / m.maxAge;
      const alpha = (1 - life) * (1 - life) * 0.22;
      const grad = ctx.createRadialGradient(px, py, 0.5, px, py, m.radius);
      grad.addColorStop(0, `rgba(210, 208, 212, ${alpha.toFixed(3)})`);
      grad.addColorStop(1, 'rgba(180, 178, 184, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, py, m.radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _renderBurnHeadAndSparks(ctx, burnPx) {
    const p = this.physics;
    const pulse = 0.88 + Math.sin(p.time * 36) * 0.12;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // Glühender Kern am Brennpunkt
    const emberR = 17 * pulse;
    const emberGrad = ctx.createRadialGradient(burnPx.x, burnPx.y, 1, burnPx.x, burnPx.y, emberR);
    emberGrad.addColorStop(0, 'rgba(255, 255, 245, 0.98)');
    emberGrad.addColorStop(0.28, 'rgba(255, 212, 92, 0.92)');
    emberGrad.addColorStop(0.62, 'rgba(255, 108, 22, 0.45)');
    emberGrad.addColorStop(1, 'rgba(255, 50, 0, 0)');
    ctx.fillStyle = emberGrad;
    ctx.beginPath();
    ctx.arc(burnPx.x, burnPx.y, emberR, 0, Math.PI * 2);
    ctx.fill();

    // Fliegende Funken mit hellen Bewegungsspuren
    for (let i = 0; i < p.sparks.length; i++) {
      const s = p.sparks[i];
      const base = this._mapPt(s.ox, s.oy);
      const px = base.x + s.x;
      const py = base.y + s.y;
      const lifeRatio = Math.max(0, s.life / s.maxLife);

      const r = 255;
      const g = Math.round(115 + lifeRatio * 140);
      const b = Math.round(20 + lifeRatio * lifeRatio * 200);
      ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, ${(lifeRatio * 0.95).toFixed(3)})`;
      ctx.lineWidth = s.size * (0.5 + lifeRatio * 0.5);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px - s.vx * 0.032, py - s.vy * 0.032);
      ctx.stroke();
    }

    ctx.restore();
  }

  _renderExplosionCloud(ctx, cx, cy) {
    const p = this.physics;

    // 1. Aufquellende mehrschichtige Comic-Rauchwolke
    for (let i = 0; i < p.cloudPuffs.length; i++) {
      const c = p.cloudPuffs[i];
      const life = c.age / c.maxAge;
      const fade = Math.sin(Math.min(1, life * 6) * Math.PI * 0.5) * Math.pow(1 - life, 1.35);
      if (fade < 0.005) continue;

      const px = cx + c.x;
      const py = cy + c.y;

      // Warmer Explosions-Kern im allerersten Moment
      const fireHeat = Math.max(0, 1 - p.explodeElapsed * 2.4);
      const grad = ctx.createRadialGradient(
        px - c.radius * 0.25,
        py - c.radius * 0.28,
        c.radius * 0.1,
        px,
        py,
        c.radius
      );
      const litR = Math.round(230 * c.shade + fireHeat * 25);
      const litG = Math.round(224 * c.shade - fireHeat * 50);
      const litB = Math.round(218 * c.shade - fireHeat * 155);
      grad.addColorStop(0, `rgba(${litR}, ${litG}, ${litB}, ${(0.88 * fade).toFixed(3)})`);
      grad.addColorStop(0.65, `rgba(${Math.round(132 * c.shade)}, ${Math.round(126 * c.shade)}, ${Math.round(130 * c.shade)}, ${(0.68 * fade).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(65, 62, 68, 0)');

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(px, py, c.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // 2. Comic-Explosions-Sterne & Funken
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < p.burstStars.length; i++) {
      const b = p.burstStars[i];
      const life = 1 - b.age / b.maxAge;
      if (life <= 0) continue;
      ctx.save();
      ctx.translate(cx + b.x, cy + b.y);
      ctx.rotate(b.rot);
      ctx.fillStyle = `rgba(255, ${Math.round(160 + life * 90)}, ${Math.round(55 + life * 160)}, ${(life * 0.92).toFixed(3)})`;
      ctx.beginPath();
      // 4-zackiger Comic-Funkenstern
      for (let k = 0; k < 8; k++) {
        const ang = (k * Math.PI) / 4;
        const rad = k % 2 === 0 ? b.size * (0.6 + life * 0.7) : b.size * 0.28;
        if (k === 0) ctx.moveTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
        else ctx.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }
}
