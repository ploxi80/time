/**
 * Rein prozedurale Web-Audio-Engine ohne externe Audiodateien.
 * Generiert sanftes Sand-Rieseln, warmes Kerzen-Knistern, Umdrehen-Kaskade,
 * eine tibetische Klangschale sowie ein sanftes Auspusten bei 00:00.
 */
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.noiseBuffer = null;

    this._muted = this._loadMutePreference();
    this._ambientMode = null;
    this._ambientRunning = false;

    this._sandGain = null;
    this._candleGain = null;
    this._crackleTimer = null;
  }

  get muted() {
    return this._muted;
  }

  /** Muss beim ersten Nutzer-Tipp aufgerufen werden (iOS/Android Autoplay-Policy). */
  unlock() {
    if (typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this._muted ? 0 : 0.85;
      this.masterGain.connect(this.ctx.destination);

      this.noiseBuffer = this._createNoiseBuffer(3.0);
      this._setupAmbientNodes();
    }

    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  /** Schaltet Stummschaltung sanft um. */
  toggleMute() {
    this.setMuted(!this._muted);
    return this._muted;
  }

  /** @param {boolean} muted */
  setMuted(muted) {
    this._muted = Boolean(muted);
    this._saveMutePreference(this._muted);
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(this._muted ? 0 : 0.85, now, 0.04);
    }
  }

  /**
   * Steuert die dezente Hintergrund-Atmosphäre (Sandrieseln / Kerzenknistern).
   * @param {'hourglass' | 'candle'} mode
   * @param {boolean} isRunning
   */
  setAmbient(mode, isRunning) {
    this._ambientMode = mode;
    this._ambientRunning = Boolean(isRunning);

    if (!this.ctx || !this._sandGain || !this._candleGain) return;

    const now = this.ctx.currentTime;
    const sandTarget = isRunning && mode === 'hourglass' ? 0.036 : 0;
    const candleTarget = isRunning && mode === 'candle' ? 0.018 : 0;

    this._sandGain.gain.cancelScheduledValues(now);
    this._sandGain.gain.setTargetAtTime(sandTarget, now, 0.25);

    this._candleGain.gain.cancelScheduledValues(now);
    this._candleGain.gain.setTargetAtTime(candleTarget, now, 0.3);

    if (isRunning && mode === 'candle') {
      this._startCrackleLoop();
    } else {
      this._stopCrackleLoop();
    }
  }

  /** Kurze, physische Sand-Kaskade beim Umdrehen der Sanduhr. */
  playFlip() {
    this.unlock();
    if (!this.ctx || this._muted) return;

    const now = this.ctx.currentTime;

    // 1. Weiches Sand-Rauschen über 0.65s
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1600, now);
    bp.frequency.exponentialRampToValueAtTime(3400, now + 0.28);
    bp.frequency.exponentialRampToValueAtTime(1800, now + 0.65);
    bp.Q.value = 1.4;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.095, now + 0.16);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.7);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.masterGain);

    src.start(now);
    src.stop(now + 0.72);

    // 2. Sanfter hölzerner Einrast-Impuls am Ende der Drehung
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(155, now + 0.56);
    osc.frequency.exponentialRampToValueAtTime(72, now + 0.68);

    const tapGain = this.ctx.createGain();
    tapGain.gain.setValueAtTime(0.0001, now + 0.55);
    tapGain.gain.linearRampToValueAtTime(0.08, now + 0.57);
    tapGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.71);

    osc.connect(tapGain);
    tapGain.connect(this.masterGain);
    osc.start(now + 0.55);
    osc.stop(now + 0.72);
  }

  /** Zartes Entzünden-Geräusch beim Neustart der Kerze. */
  playLightCandle() {
    this.unlock();
    if (!this.ctx || this._muted) return;

    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(900, now);
    bp.frequency.exponentialRampToValueAtTime(2400, now + 0.12);
    bp.frequency.exponentialRampToValueAtTime(500, now + 0.28);
    bp.Q.value = 1.6;

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.065, now + 0.05);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);

    src.connect(bp);
    bp.connect(gain);
    gain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.32);
  }

  /**
   * Abschluss-Sound bei exakt 00:00.
   * @param {'hourglass' | 'candle'} mode
   */
  playFinish(mode) {
    this.unlock();
    this.setAmbient(mode, false);
    if (!this.ctx || this._muted) return;

    if (mode === 'candle') {
      this._playCandleBlowOut();
    } else {
      this._playSingingBowl();
    }
  }

  /** Warme tibetische Klangschale mit schwebenden Obertönen. */
  _playSingingBowl() {
    const now = this.ctx.currentTime;
    const partials = [
      { freq: 220.0, amp: 0.24, decay: 4.8 },
      { freq: 221.35, amp: 0.16, decay: 4.5 }, // sanfte Schwebung
      { freq: 606.5, amp: 0.085, decay: 3.1 },
      { freq: 1185.0, amp: 0.032, decay: 1.9 },
    ];

    for (const p of partials) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(p.freq, now);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(p.amp, now + 0.025);
      g.gain.exponentialRampToValueAtTime(0.0001, now + p.decay);

      osc.connect(g);
      g.connect(this.masterGain);

      osc.start(now);
      osc.stop(now + p.decay + 0.08);
    }
  }

  /** Sanftes Auspusten gefolgt von einem sehr zarten, warmen Ausklang. */
  _playCandleBlowOut() {
    const now = this.ctx.currentTime;

    // 1. Weicher Luftstoß (Auspusten)
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1450, now);
    filter.frequency.exponentialRampToValueAtTime(340, now + 0.48);
    filter.Q.value = 1.3;

    const puffGain = this.ctx.createGain();
    puffGain.gain.setValueAtTime(0.0001, now);
    puffGain.gain.linearRampToValueAtTime(0.14, now + 0.08);
    puffGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);

    src.connect(filter);
    filter.connect(puffGain);
    puffGain.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.58);

    // 2. Zarter, friedlicher Schlussklang (sehr warm und unaufdringlich)
    const chimes = [
      { freq: 329.63, amp: 0.09, decay: 3.0 },
      { freq: 493.88, amp: 0.04, decay: 2.4 },
    ];
    for (const c of chimes) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(c.freq, now + 0.22);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now + 0.22);
      g.gain.linearRampToValueAtTime(c.amp, now + 0.3);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.22 + c.decay);

      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now + 0.22);
      osc.stop(now + 0.3 + c.decay);
    }
  }

  _setupAmbientNodes() {
    // --- Sand-Rieseln: Dual-Bandpass-gefiltertes Rauschen mit feiner Körnung ---
    const sandSrc = this.ctx.createBufferSource();
    sandSrc.buffer = this.noiseBuffer;
    sandSrc.loop = true;

    const sandBp1 = this.ctx.createBiquadFilter();
    sandBp1.type = 'bandpass';
    sandBp1.frequency.value = 3600;
    sandBp1.Q.value = 2.0;

    const sandBp2 = this.ctx.createBiquadFilter();
    sandBp2.type = 'bandpass';
    sandBp2.frequency.value = 6900;
    sandBp2.Q.value = 3.2;

    const sandMerge = this.ctx.createGain();
    sandMerge.gain.value = 1.0;

    this._sandGain = this.ctx.createGain();
    this._sandGain.gain.value = 0;

    // Feine Amplitudenmodulation für rieselnde Sandkörner
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 6.2;
    const lfoDepth = this.ctx.createGain();
    lfoDepth.gain.value = 0.14;
    lfo.connect(lfoDepth);
    lfoDepth.connect(sandMerge.gain);
    lfo.start();

    sandSrc.connect(sandBp1);
    sandSrc.connect(sandBp2);
    sandBp1.connect(sandMerge);
    sandBp2.connect(sandMerge);
    sandMerge.connect(this._sandGain);
    this._sandGain.connect(this.masterGain);
    sandSrc.start();

    // --- Kerzen-Wärme: Tiefes, hauchzartes Flacker-Bett ---
    const candleSrc = this.ctx.createBufferSource();
    candleSrc.buffer = this.noiseBuffer;
    candleSrc.loop = true;

    const candleLp = this.ctx.createBiquadFilter();
    candleLp.type = 'lowpass';
    candleLp.frequency.value = 240;

    this._candleGain = this.ctx.createGain();
    this._candleGain.gain.value = 0;

    candleSrc.connect(candleLp);
    candleLp.connect(this._candleGain);
    this._candleGain.connect(this.masterGain);
    candleSrc.start();

    // Falls Ambient vor unlock() angefordert wurde, sofort anwenden
    if (this._ambientMode) {
      this.setAmbient(this._ambientMode, this._ambientRunning);
    }
  }

  _startCrackleLoop() {
    if (this._crackleTimer !== null) return;
    const scheduleNext = () => {
      const delayMs = 900 + Math.random() * 2400;
      this._crackleTimer = window.setTimeout(() => {
        this._crackleTimer = null;
        if (!this._ambientRunning || this._ambientMode !== 'candle') return;
        this._triggerSoftCrackle();
        scheduleNext();
      }, delayMs);
    };
    scheduleNext();
  }

  _stopCrackleLoop() {
    if (this._crackleTimer !== null) {
      window.clearTimeout(this._crackleTimer);
      this._crackleTimer = null;
    }
  }

  _triggerSoftCrackle() {
    if (!this.ctx || this._muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = 2600 + Math.random() * 2800;
    hp.Q.value = 3.5;

    const g = this.ctx.createGain();
    const peak = 0.015 + Math.random() * 0.02;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(peak, now + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);

    src.connect(hp);
    hp.connect(g);
    g.connect(this.masterGain);
    src.start(now, Math.random() * 1.5, 0.04);
  }

  /** Erzeugt einen 3-Sekunden-Puffer aus sanft gefiltertem rosa/weißem Rauschen. */
  _createNoiseBuffer(seconds) {
    const length = Math.floor(this.ctx.sampleRate * seconds);
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      // Leicht geglättetes Rauschen klingt organischer als reines hartes Weißrauschen
      last = (last + 0.35 * white) / 1.35;
      data[i] = last * 1.6;
    }
    return buffer;
  }

  _loadMutePreference() {
    try {
      return localStorage.getItem('visualTimer.muted') === '1';
    } catch {
      return false;
    }
  }

  _saveMutePreference(muted) {
    try {
      localStorage.setItem('visualTimer.muted', muted ? '1' : '0');
    } catch {
      // Speicher im privaten Modus evtl. gesperrt
    }
  }
}
