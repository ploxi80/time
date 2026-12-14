/**
 * Kapselt Screen Wake Lock API (inkl. automatischer Reaktivierung bei visibilitychange)
 * sowie Fullscreen-Steuerung mit Browser-Fallbacks.
 */

export class WakeLockController {
  /**
   * @param {(active: boolean) => void} [onStatusChange]
   */
  constructor(onStatusChange = () => {}) {
    this.onStatusChange = onStatusChange;
    this._sentinel = null;
    this._wantActive = false;
    this._supported = typeof navigator !== 'undefined' && 'wakeLock' in navigator;

    this._handleVisibilityChange = this._handleVisibilityChange.bind(this);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this._handleVisibilityChange);
    }
  }

  /**
   * Aktiviert oder deaktiviert den gewünschten Wake-Lock-Zustand.
   * @param {boolean} active
   */
  async setActive(active) {
    this._wantActive = Boolean(active);
    if (!this._supported) return;

    if (this._wantActive) {
      await this._acquire();
    } else {
      await this._release();
    }
  }

  async _acquire() {
    if (!this._supported || !this._wantActive) return;
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
    if (this._sentinel && !this._sentinel.released) return;

    try {
      const sentinel = await navigator.wakeLock.request('screen');
      this._sentinel = sentinel;
      this.onStatusChange(true);

      sentinel.addEventListener('release', () => {
        if (this._sentinel === sentinel) {
          this._sentinel = null;
          this.onStatusChange(false);
        }
      });
    } catch {
      // Kann bei niedrigem Akkustand oder Browser-Richtlinie abgelehnt werden
      this.onStatusChange(false);
    }
  }

  async _release() {
    if (!this._sentinel) {
      this.onStatusChange(false);
      return;
    }
    try {
      const sentinel = this._sentinel;
      this._sentinel = null;
      await sentinel.release();
    } catch {
      // Ignorieren, falls bereits freigegeben
    }
    this.onStatusChange(false);
  }

  _handleVisibilityChange() {
    if (document.visibilityState === 'visible' && this._wantActive) {
      this._acquire();
    }
  }

  destroy() {
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this._handleVisibilityChange);
    }
    this._release();
  }
}

export class FullscreenController {
  /**
   * @param {HTMLButtonElement | HTMLButtonElement[] | NodeListOf<HTMLButtonElement>} buttons
   */
  constructor(buttons) {
    this.buttons = Array.isArray(buttons)
      ? buttons
      : buttons && typeof buttons.length === 'number'
        ? Array.from(buttons)
        : buttons
          ? [buttons]
          : [];

    const root = document.documentElement;
    this._supported = Boolean(
      (document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
      (typeof root.requestFullscreen === 'function' || typeof root.webkitRequestFullscreen === 'function')
    );

    if (!this._supported) {
      for (const btn of this.buttons) {
        btn.classList.add('is-unsupported');
      }
      return;
    }

    this._syncButtons = this._syncButtons.bind(this);
    this._toggle = this._toggle.bind(this);

    for (const btn of this.buttons) {
      btn.addEventListener('click', this._toggle);
    }
    document.addEventListener('fullscreenchange', this._syncButtons);
    document.addEventListener('webkitfullscreenchange', this._syncButtons);
    this._syncButtons();
  }

  isFullscreen() {
    return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
  }

  /** Aktiviert den Vollbildmodus (z. B. direkt bei Timer-Auswahl innerhalb einer User-Gesture). */
  async enter() {
    if (!this._supported || this.isFullscreen()) return;
    try {
      const root = document.documentElement;
      if (root.requestFullscreen) {
        await root.requestFullscreen({ navigationUI: 'hide' });
      } else if (root.webkitRequestFullscreen) {
        root.webkitRequestFullscreen();
      }
    } catch {
      // Browser hat automatischen Vollbildmodus blockiert
    }
    this._syncButtons();
  }

  async _toggle() {
    try {
      if (this.isFullscreen()) {
        if (document.exitFullscreen) {
          await document.exitFullscreen();
        } else if (document.webkitExitFullscreen) {
          document.webkitExitFullscreen();
        }
      } else {
        await this.enter();
        return;
      }
    } catch {
      // Fallback: Browser blockierte Fullscreen
    }
    this._syncButtons();
  }

  _syncButtons() {
    const active = this.isFullscreen();
    for (const btn of this.buttons) {
      btn.setAttribute('aria-pressed', String(active));
      btn.setAttribute('aria-label', active ? 'Vollbild beenden' : 'Vollbild aktivieren');
    }
  }
}
