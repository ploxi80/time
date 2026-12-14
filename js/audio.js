/**
 * Rein prozedurale Web-Audio-Engine ohne externe Audiodateien.
 * Generiert für alle 7 Timer-Modi dezente Hintergrund-Atmosphären
 * sowie charakteristische Abschluss-Sounds bei exakt 00:00:
 * - hourglass: Sand-Rieseln + tibetische Klangschale
 * - candle: Kerzen-Wärme/Knistern + sanftes Auspusten
 * - fuse: Lunte-Zischen/Funken + Comic-„Puff/Bumm“
 * - ice: Zarte Schmelztropfen + kristalliner Eis-Glockenklang
 * - cassette: Analoges Band-Surren + mechanisches Deck-„Klick-Klack“
 * - flower: Sanfte Natur-Brise + aufblühender Harfen-Akkord
 * - watertank: Sanftes Ventil-Plätschern + letzter tiefer Wassertropfen
 */
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.noiseBuffer = null;

    this._muted = this._loadMutePreference();
    this._ambientMode = null;
    this._ambientRunning = false;

    this._gains = {};
    this._eventTimer = null;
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

  toggleMute() {
    this.setMuted(!this._muted);
    return this._muted;
  }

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
   * Steuert die dezente Hintergrund-Atmosphäre je nach aktivem Timer-Modus.
   * @param {string} mode
   * @param {boolean} isRunning
   */
  setAmbient(mode, isRunning) {
    this._ambientMode = mode;
    this._ambientRunning = Boolean(isRunning);

    if (!this.ctx || !this._gains.hourglass) return;

    const now = this.ctx.currentTime;
    const targets = {
      hourglass: 0.036,
      candle: 0.018,
      fuse: 0.032,
      cassette: 0.014,
      flower: 0.014,
      watertank: 0.026,
    };

    for (const [key, gainNode] of Object.entries(this._gains)) {
      const val = isRunning && mode === key ? (targets[key] || 0) : 0;
      gainNode.gain.cancelScheduledValues(now);
      gainNode.gain.setTargetAtTime(val, now, 0.24);
    }

    if (isRunning && (mode === 'candle' || mode === 'fuse' || mode === 'ice')) {
      this._startEventLoop(mode);
    } else {
      this._stopEventLoop();
    }
  }

  /** Kurzer, taktiler Start-/Neustart-Sound je nach Modus. */
  playModeStart(mode) {
    if (mode === 'candle' || mode === 'fuse') {
      this.playLightCandle();
    } else if (mode === 'cassette') {
      this._playCassetteClick(false);
    }
  }

  /**
   * Einheitlicher, sehr sanfter 10-Sekunden-Countdown-Puls (10..1) für alle Timer.
   * Weicher, warmer Marimba-/Sinus-Impuls, der auf den letzten 3 Sekunden sanft ansteigt.
   * @param {number} secondsLeft 10..1
   */
  playCountdownTick(secondsLeft) {
    if (!this.ctx || this._muted || this.ctx.state !== 'running') return;
    const sec = Math.max(1, Math.min(10, Math.round(secondsLeft)));
    const now = this.ctx.currentTime;

    // Ruhiger warmer Grundton (G4) für 10..4, sanfter musikalischer Anstieg bei 3, 2, 1
    let freq = 392.0; // G4
    let amp = 0.068;
    if (sec === 3) {
      freq = 440.0; // A4
      amp = 0.08;
    } else if (sec === 2) {
      freq = 493.88; // B4
      amp = 0.09;
    } else if (sec === 1) {
      freq = 523.25; // C5
      amp = 0.105;
    }

    // Haupt-Sinus (warm & samtig) + sehr zarter Oktav-Oberton
    this._playTone(freq, 'sine', amp, now, 0.018, 0.28);
    this._playTone(freq * 2, 'sine', amp * 0.16, now, 0.014, 0.14);
  }

  /** Zartes Entzünden-Geräusch (Kerze & Zündschnur). */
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
   * Charakteristischer Abschluss-Sound bei exakt 00:00.
   * @param {string} mode
   */
  playFinish(mode) {
    this.unlock();
    this.setAmbient(mode, false);
    if (!this.ctx || this._muted) return;

    switch (mode) {
      case 'candle':
        this._playCandleBlowOut();
        break;
      case 'fuse':
        this._playComicBoom();
        break;
      case 'ice':
        this._playIceChime();
        break;
      case 'cassette':
        this._playCassetteClick(true);
        break;
      case 'flower':
        this._playFlowerArpeggio();
        break;
      case 'watertank':
        this._playWaterFinish();
        break;
      default:
        this._playSingingBowl();
        break;
    }
  }

  /** Warme tibetische Klangschale (Sanduhr). */
  _playSingingBowl() {
    const now = this.ctx.currentTime;
    const partials = [
      { freq: 220.0, amp: 0.24, decay: 4.8 },
      { freq: 221.35, amp: 0.16, decay: 4.5 },
      { freq: 606.5, amp: 0.085, decay: 3.1 },
      { freq: 1185.0, amp: 0.032, decay: 1.9 },
    ];
    for (const p of partials) {
      this._playTone(p.freq, 'sine', p.amp, now, 0.025, p.decay);
    }
  }

  /** Sanftes Auspusten + zarter Ausklang (Kerze). */
  _playCandleBlowOut() {
    const now = this.ctx.currentTime;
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

    this._playTone(329.63, 'sine', 0.09, now + 0.22, 0.08, 3.0);
    this._playTone(493.88, 'sine', 0.04, now + 0.22, 0.08, 2.4);
  }

  /** Runder Comic-„Puff/Bumm“ (Brennende Zündschnur). */
  _playComicBoom() {
    const now = this.ctx.currentTime;

    // 1. Tiefer, weicher Bass-Thump
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.36);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.32, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.48);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.52);

    // 2. Gefilterter Rauchwolken-Puff
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(1600, now);
    lp.frequency.exponentialRampToValueAtTime(220, now + 0.55);

    const ng = this.ctx.createGain();
    ng.gain.setValueAtTime(0.0001, now);
    ng.gain.linearRampToValueAtTime(0.24, now + 0.02);
    ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.62);

    src.connect(lp);
    lp.connect(ng);
    ng.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.66);
  }

  /** Kristalliner Eis-Glockenklang + Wassertropfen-Echo (Schmelzender Eiswürfel). */
  _playIceChime() {
    const now = this.ctx.currentTime;
    this._triggerWaterDrop(0.11, now);
    this._playTone(1046.5, 'sine', 0.13, now + 0.06, 0.012, 2.8);
    this._playTone(1567.98, 'sine', 0.08, now + 0.12, 0.012, 2.4);
    this._playTone(2093.0, 'sine', 0.045, now + 0.18, 0.015, 2.0);
  }

  /** Authentisches mechanisches Kassetten-Deck „Klick-Klack“ (Musikkassette). */
  _playCassetteClick(isAutoStop) {
    this.unlock();
    if (!this.ctx || this._muted) return;

    const now = this.ctx.currentTime;
    const hits = isAutoStop
      ? [
          { offset: 0, freq: 1850, amp: 0.22, dur: 0.035 },
          { offset: 0.065, freq: 620, amp: 0.26, dur: 0.055 },
          { offset: 0.12, freq: 2400, amp: 0.12, dur: 0.028 },
        ]
      : [{ offset: 0, freq: 1450, amp: 0.14, dur: 0.03 }];

    for (const h of hits) {
      const t = now + h.offset;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = h.freq;
      bp.Q.value = 2.4;

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(h.amp, t + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, t + h.dur);

      src.connect(bp);
      bp.connect(g);
      g.connect(this.masterGain);
      src.start(t, Math.random(), h.dur + 0.02);
    }

    if (isAutoStop) {
      // Kleiner tiefer Gehäuse-Thump vom Auswerfen der Play-Taste
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(160, now + 0.06);
      osc.frequency.exponentialRampToValueAtTime(58, now + 0.13);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, now + 0.06);
      g.gain.linearRampToValueAtTime(0.16, now + 0.068);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now + 0.06);
      osc.stop(now + 0.17);
    }
  }

  /** Aufblühender warmer Dur-Harfen-Akkord (Wachsende Blume). */
  _playFlowerArpeggio() {
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 987.77, 1174.66]; // C5 E5 G5 B5 D6
    notes.forEach((freq, idx) => {
      const t = now + idx * 0.11;
      this._playTone(freq, 'sine', 0.11, t, 0.02, 2.9 - idx * 0.18);
      this._playTone(freq * 2, 'triangle', 0.024, t, 0.015, 1.5);
    });
  }

  /** Letztes sanftes Glucksen + tiefer klarer Tropfenklang (Wassertank). */
  _playWaterFinish() {
    const now = this.ctx.currentTime;
    this._triggerWaterDrop(0.12, now);
    this._triggerWaterDrop(0.16, now + 0.16, 420, 880);
    this._playTone(392.0, 'sine', 0.09, now + 0.24, 0.04, 2.8);
    this._playTone(587.33, 'sine', 0.05, now + 0.3, 0.04, 2.4);
  }

  _playTone(freq, type, amp, startTime, attack, decay) {
    const osc = this.ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, startTime);
    g.gain.linearRampToValueAtTime(amp, startTime + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, startTime + attack + decay);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(startTime);
    osc.stop(startTime + attack + decay + 0.08);
  }

  _triggerWaterDrop(amp = 0.045, startTime = null, fStart = 620, fEnd = 1350) {
    if (!this.ctx || this._muted) return;
    const t = startTime ?? this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(fStart, t);
    osc.frequency.exponentialRampToValueAtTime(fEnd, t + 0.085);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(amp, t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(t);
    osc.stop(t + 0.13);
  }

  _setupAmbientNodes() {
    // 1. Sanduhr: Dual-Bandpass-Rieseln
    const sandGain = this._createFilteredNoiseLoop([
      { type: 'bandpass', freq: 3600, q: 2.0 },
      { type: 'bandpass', freq: 6900, q: 3.2 },
    ], 6.2, 0.14);

    // 2. Kerze: Tiefes warmes Bett
    const candleGain = this._createFilteredNoiseLoop([{ type: 'lowpass', freq: 240, q: 0.8 }]);

    // 3. Zündschnur: Hochfrequentes Lunte-Zischen
    const fuseGain = this._createFilteredNoiseLoop([
      { type: 'bandpass', freq: 4700, q: 1.6 },
    ], 11.5, 0.28);

    // 4. Kassette: Sanftes analoges Tape-Surren
    const cassGain = this._createFilteredNoiseLoop([{ type: 'bandpass', freq: 320, q: 2.5 }], 2.1, 0.1);

    // 5. Blume: Hauchzarte langsame Brise
    const flowerGain = this._createFilteredNoiseLoop([{ type: 'bandpass', freq: 680, q: 1.2 }], 0.32, 0.35);

    // 6. Wassertank: Beruhigendes Ventil-Plätschern
    const waterGain = this._createFilteredNoiseLoop([
      { type: 'bandpass', freq: 1150, q: 1.8 },
      { type: 'bandpass', freq: 2450, q: 2.4 },
    ], 4.4, 0.22);

    this._gains = {
      hourglass: sandGain,
      candle: candleGain,
      fuse: fuseGain,
      cassette: cassGain,
      flower: flowerGain,
      watertank: waterGain,
    };

    if (this._ambientMode) {
      this.setAmbient(this._ambientMode, this._ambientRunning);
    }
  }

  _createFilteredNoiseLoop(filters, lfoFreq = 0, lfoAmp = 0) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const merge = this.ctx.createGain();
    merge.gain.value = 1.0;

    const outGain = this.ctx.createGain();
    outGain.gain.value = 0;

    for (const f of filters) {
      const bq = this.ctx.createBiquadFilter();
      bq.type = f.type;
      bq.frequency.value = f.freq;
      bq.Q.value = f.q;
      src.connect(bq);
      bq.connect(merge);
    }

    if (lfoFreq > 0 && lfoAmp > 0) {
      const lfo = this.ctx.createOscillator();
      lfo.frequency.value = lfoFreq;
      const depth = this.ctx.createGain();
      depth.gain.value = lfoAmp;
      lfo.connect(depth);
      depth.connect(merge.gain);
      lfo.start();
    }

    merge.connect(outGain);
    outGain.connect(this.masterGain);
    src.start();
    return outGain;
  }

  _startEventLoop(mode) {
    this._stopEventLoop();
    const schedule = () => {
      const delayMs =
        mode === 'fuse'
          ? 180 + Math.random() * 480
          : mode === 'ice'
            ? 1800 + Math.random() * 2600
            : 900 + Math.random() * 2400;

      this._eventTimer = window.setTimeout(() => {
        this._eventTimer = null;
        if (!this._ambientRunning || this._ambientMode !== mode) return;
        if (mode === 'ice') {
          this._triggerWaterDrop(0.032 + Math.random() * 0.022, null, 580 + Math.random() * 240, 1280 + Math.random() * 350);
        } else {
          this._triggerSoftCrackle(mode === 'fuse' ? 0.038 : 0.018);
        }
        schedule();
      }, delayMs);
    };
    schedule();
  }

  _stopEventLoop() {
    if (this._eventTimer !== null) {
      window.clearTimeout(this._eventTimer);
      this._eventTimer = null;
    }
  }

  _triggerSoftCrackle(baseAmp = 0.018) {
    if (!this.ctx || this._muted || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const hp = this.ctx.createBiquadFilter();
    hp.type = 'bandpass';
    hp.frequency.value = 2600 + Math.random() * 3400;
    hp.Q.value = 3.2;

    const g = this.ctx.createGain();
    const peak = baseAmp + Math.random() * baseAmp;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(peak, now + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.03);

    src.connect(hp);
    hp.connect(g);
    g.connect(this.masterGain);
    src.start(now, Math.random() * 1.5, 0.04);
  }

  _createNoiseBuffer(seconds) {
    const length = Math.floor(this.ctx.sampleRate * seconds);
    const buffer = this.ctx.createBuffer(1, length, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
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
