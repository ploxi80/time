/**
 * Driftfreie, deterministische Zeit-Engine auf Basis von performance.now().
 * Vollständig DOM-frei, damit sie auch direkt in automatisierten Node-Tests prüfbar ist.
 */
export class TimerEngine {
  /**
   * @param {Object} [options]
   * @param {number} [options.durationMs=300000] Standarddauer in Millisekunden (5 Min)
   * @param {() => number} [options.nowFn] Zeitquelle in ms
   * @param {(state: string) => void} [options.onStateChange]
   * @param {() => void} [options.onFinish]
   */
  constructor({
    durationMs = 300_000,
    nowFn = () => performance.now(),
    onStateChange = () => {},
    onFinish = () => {},
  } = {}) {
    this.nowFn = nowFn;
    this.onStateChange = onStateChange;
    this.onFinish = onFinish;

    this.durationMs = Math.max(1000, Math.round(durationMs));
    this.state = 'idle'; // 'idle' | 'running' | 'paused' | 'finished'
    this._accumulatedMs = 0;
    this._runStartedAt = 0;
  }

  /**
   * Setzt eine neue Zieldauer und setzt den Timer auf 'idle' zurück.
   * @param {number} durationMs
   */
  setDuration(durationMs) {
    this.durationMs = Math.max(1000, Math.round(durationMs));
    this._accumulatedMs = 0;
    this._runStartedAt = 0;
    this._setState('idle');
  }

  /** Startet oder setzt den Timer fort. Falls abgelaufen, startet er neu. */
  start() {
    if (this.state === 'running') return;
    if (this.state === 'finished') {
      this._accumulatedMs = 0;
    }
    this._runStartedAt = this.nowFn();
    this._setState('running');
  }

  /** Pausiert den laufenden Timer ohne Zeitverlust. */
  pause() {
    if (this.state !== 'running') return;
    this._accumulatedMs = this.getElapsedMs();
    this._runStartedAt = 0;
    this._setState('paused');
  }

  /** Setzt den Timer auf den Anfangszustand zurück (pausiert/idle). */
  reset() {
    this._accumulatedMs = 0;
    this._runStartedAt = 0;
    this._setState('idle');
  }

  /** Setzt zurück und startet sofort neu (z. B. beim Sanduhr-Umdrehen). */
  restart() {
    this._accumulatedMs = 0;
    this._runStartedAt = this.nowFn();
    this._setState('running');
  }

  /**
   * Aktualisiert den internen Zustand anhand der aktuellen Zeit.
   * Sollte in jedem Animationsframe aufgerufen werden.
   * @returns {{ elapsedMs: number, remainingMs: number, progress: number, finishedNow: boolean }}
   */
  tick() {
    let finishedNow = false;
    const elapsedMs = this.getElapsedMs();

    if (this.state === 'running' && elapsedMs >= this.durationMs) {
      this._accumulatedMs = this.durationMs;
      this._runStartedAt = 0;
      this._setState('finished');
      finishedNow = true;
      this.onFinish();
    }

    const finalElapsed = this.state === 'finished' ? this.durationMs : elapsedMs;
    const remainingMs = Math.max(0, this.durationMs - finalElapsed);
    const progress = this.durationMs > 0 ? Math.min(1, finalElapsed / this.durationMs) : 1;

    return {
      elapsedMs: finalElapsed,
      remainingMs,
      progress,
      finishedNow,
    };
  }

  /** Gibt die bisher vergangene Zeit in ms zurück (geklemmt auf [0, durationMs]). */
  getElapsedMs() {
    if (this.state === 'idle') return 0;
    if (this.state === 'finished') return this.durationMs;
    if (this.state === 'paused') return Math.min(this.durationMs, this._accumulatedMs);
    const live = this._accumulatedMs + Math.max(0, this.nowFn() - this._runStartedAt);
    return Math.min(this.durationMs, live);
  }

  /** Gibt die verbleibende Zeit in ms zurück. */
  getRemainingMs() {
    return Math.max(0, this.durationMs - this.getElapsedMs());
  }

  /** Gibt den Fortschritt exakt im Bereich [0, 1] zurück. */
  getProgress() {
    return this.durationMs > 0 ? Math.min(1, this.getElapsedMs() / this.durationMs) : 1;
  }

  /** Formatiert die verbleibende Zeit als MM:SS. */
  formatRemaining() {
    return TimerEngine.formatMs(this.getRemainingMs());
  }

  /**
   * @param {number} ms
   * @returns {string}
   */
  static formatMs(ms) {
    const totalSeconds = Math.max(0, Math.ceil(ms / 1000));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }

  _setState(nextState) {
    if (this.state !== nextState) {
      this.state = nextState;
      this.onStateChange(nextState);
    }
  }
}
