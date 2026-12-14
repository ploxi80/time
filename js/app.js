import { TimerEngine } from './timer-engine.js';
import { WakeLockController, FullscreenController } from './wake-fullscreen.js';
import { AudioEngine } from './audio.js';
import { HourglassScene } from './hourglass.js';
import { CandleScene } from './candle.js';
import { AuthGate } from './auth.js';

const DEFAULT_DURATION_MS = 5 * 60 * 1000; // 5 Minuten Standard
const MAX_DPR = 2.5; // Gestochen scharf auf Retina/OLED bei konstanten 60 FPS

class VisualTimerApp {
  constructor() {
    // DOM-Referenzen
    this.shell = document.getElementById('appShell');
    this.canvas = document.getElementById('stage');
    this.ctx = this.canvas.getContext('2d', { alpha: false });

    this.digitalWrap = document.getElementById('digitalWrap');
    this.digitalReadout = document.getElementById('digitalReadout');
    this.statusLabel = document.getElementById('statusLabel');

    this.btnOpenPicker = document.getElementById('btnOpenPicker');
    this.btnToggleDigital = document.getElementById('btnToggleDigital');
    this.btnToggleAudio = document.getElementById('btnToggleAudio');
    this.btnFullscreen = document.getElementById('btnFullscreen');
    this.wakeBadge = document.getElementById('wakeBadge');

    this.btnPlayPause = document.getElementById('btnPlayPause');
    this.playPauseLabel = document.getElementById('playPauseLabel');
    this.btnModeAction = document.getElementById('btnModeAction');
    this.modeActionLabel = document.getElementById('modeActionLabel');
    this.modeSwitcher = document.getElementById('modeSwitcher');
    this.modeTabs = Array.from(document.querySelectorAll('.mode-tab'));

    // Zeitwähler-Sheet
    this.pickerBackdrop = document.getElementById('pickerBackdrop');
    this.btnClosePicker = document.getElementById('btnClosePicker');
    this.presetChips = Array.from(document.querySelectorAll('.preset-chip'));
    this.inputMinutes = document.getElementById('inputMinutes');
    this.inputSeconds = document.getElementById('inputSeconds');
    this.wheelMinutes = document.getElementById('wheelMinutes');
    this.wheelSeconds = document.getElementById('wheelSeconds');
    this.btnApplyTime = document.getElementById('btnApplyTime');
    this.btnStartFromPicker = document.getElementById('btnStartFromPicker');

    // Kernmodule
    this.mode = 'hourglass'; // 'hourglass' | 'candle'
    this.hourglass = new HourglassScene();
    this.candle = new CandleScene();
    this.audio = new AudioEngine();
    this.fullscreen = new FullscreenController(this.btnFullscreen);
    this.wakeLock = new WakeLockController((active) => {
      this.wakeBadge.classList.toggle('is-active', active);
    });

    this.authSplash = document.getElementById('authSplash');
    this.authGate = this.authSplash
      ? new AuthGate({
          shellEl: this.shell,
          splashEl: this.authSplash,
          onUnlocked: () => this._pokeHud(),
        })
      : null;

    this.timer = new TimerEngine({
      durationMs: DEFAULT_DURATION_MS,
      onStateChange: (state) => this._handleTimerStateChange(state),
      onFinish: () => this._handleTimerFinish(),
    });

    // Interaktions- & Animationszustand
    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this._lastFrameTime = performance.now();
    this._lastDisplayedText = '';
    this._dimTimeout = null;
    this._finishWakeReleaseTimeout = null;
    this._orientationEnabled = false;
    this._digitalVisible = this._loadDigitalPreference();
    this._draftMinutes = 5;
    this._draftSeconds = 0;

    // Sanfte Überblendung beim Moduswechsel (0 = Sanduhr, 1 = Kerze)
    this._modeBlend = 0;

    this._init();
  }

  _init() {
    this._syncAudioButton();
    this._applyDigitalVisibility();
    this._syncModeUI();
    this._handleTimerStateChange(this.timer.state);
    this._updateDigitalDisplay(this.timer.getRemainingMs());

    this._bindEvents();
    this._resize();
    this._startLoop();
  }

  _bindEvents() {
    // Resize & DPR-Überwachung
    const onResize = () => this._resize();
    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('orientationchange', onResize, { passive: true });
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(onResize);
      ro.observe(this.shell);
    }

    // HUD-Auto-Dimming bei jeder Berührung zurücksetzen
    this.shell.addEventListener('pointerdown', () => {
      this.audio.unlock();
      this._pokeHud();
    }, { passive: true });

    // Top-HUD-Buttons
    this.btnOpenPicker.addEventListener('click', () => this._openPicker());
    this.digitalReadout.addEventListener('click', () => this._openPicker());

    this.btnToggleDigital.addEventListener('click', () => {
      this._digitalVisible = !this._digitalVisible;
      this._saveDigitalPreference(this._digitalVisible);
      this._applyDigitalVisibility();
    });

    this.btnToggleAudio.addEventListener('click', () => {
      this.audio.unlock();
      this.audio.toggleMute();
      this._syncAudioButton();
    });

    // Primäre Steuerung
    this.btnPlayPause.addEventListener('click', () => this._handlePlayPause());
    this.btnModeAction.addEventListener('click', () => this._handleModeAction());

    // Modus-Umschalter
    for (const tab of this.modeTabs) {
      tab.addEventListener('click', () => {
        const nextMode = tab.dataset.mode;
        if (nextMode) this._setMode(nextMode);
      });
    }

    // Horizontale Swipe-Geste auf dem Canvas für nahtlosen Moduswechsel
    this._bindCanvasSwipe();

    // Zeitwähler-Sheet
    this._bindPickerEvents();
  }

  _bindCanvasSwipe() {
    let startX = 0;
    let startY = 0;
    let tracking = false;

    this.canvas.addEventListener('pointerdown', (e) => {
      if (!e.isPrimary || this.timer.state === 'running') return;
      tracking = true;
      startX = e.clientX;
      startY = e.clientY;
    }, { passive: true });

    this.canvas.addEventListener('pointerup', (e) => {
      if (!tracking || !e.isPrimary) return;
      tracking = false;
      if (this.timer.state === 'running') return;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.abs(dx) > 54 && Math.abs(dx) > Math.abs(dy) * 1.35) {
        if (dx < 0 && this.mode === 'hourglass') {
          this._setMode('candle');
        } else if (dx > 0 && this.mode === 'candle') {
          this._setMode('hourglass');
        }
      }
    }, { passive: true });

    this.canvas.addEventListener('pointercancel', () => {
      tracking = false;
    }, { passive: true });
  }

  _bindPickerEvents() {
    this.btnClosePicker.addEventListener('click', () => this._closePicker());
    this.pickerBackdrop.addEventListener('click', (e) => {
      if (e.target === this.pickerBackdrop) this._closePicker();
    });

    // Schnellauswahl-Buttons (1, 3, 5, 10, 15, 30 Min)
    for (const chip of this.presetChips) {
      chip.addEventListener('click', () => {
        const totalSec = Number(chip.dataset.seconds) || 300;
        this._setDraftTime(Math.floor(totalSec / 60), totalSec % 60);
      });
    }

    // Stepper-Buttons (+ / -)
    const stepWheels = document.querySelectorAll('.stepper-wheel');
    for (const wheel of stepWheels) {
      const unit = wheel.dataset.unit;
      const buttons = wheel.querySelectorAll('.wheel-step');
      for (const btn of buttons) {
        btn.addEventListener('click', () => {
          const delta = Number(btn.dataset.delta) || 0;
          this._adjustDraft(unit, delta);
        });
      }
    }

    // Touch-Scroll-/Drag-Gesten direkt auf den Minuten-/Sekunden-Feldern
    this._bindDrumDrag(this.wheelMinutes, 'minutes');
    this._bindDrumDrag(this.wheelSeconds, 'seconds');

    // Direkte Zahleneingabe
    this.inputMinutes.addEventListener('change', () => {
      const val = this._clampInt(this.inputMinutes.value, 0, 99);
      this._setDraftTime(val, this._draftSeconds);
    });
    this.inputSeconds.addEventListener('change', () => {
      const val = this._clampInt(this.inputSeconds.value, 0, 59);
      this._setDraftTime(this._draftMinutes, val);
    });

    this.btnApplyTime.addEventListener('click', () => {
      this._commitDraftTime(false);
    });

    this.btnStartFromPicker.addEventListener('click', () => {
      this.audio.unlock();
      this._commitDraftTime(true);
    });
  }

  _bindDrumDrag(drumEl, unit) {
    let dragging = false;
    let lastY = 0;
    let accum = 0;
    const stepPx = 18;

    drumEl.addEventListener('pointerdown', (e) => {
      if (e.target.tagName === 'INPUT' && document.activeElement === e.target) return;
      dragging = true;
      lastY = e.clientY;
      accum = 0;
      drumEl.setPointerCapture(e.pointerId);
    });

    drumEl.addEventListener('pointermove', (e) => {
      if (!dragging) return;
      const dy = lastY - e.clientY; // Nach oben ziehen erhöht den Wert
      lastY = e.clientY;
      accum += dy;
      while (Math.abs(accum) >= stepPx) {
        const dir = accum > 0 ? 1 : -1;
        accum -= dir * stepPx;
        this._adjustDraft(unit, dir);
      }
    });

    const stopDrag = () => {
      dragging = false;
    };
    drumEl.addEventListener('pointerup', stopDrag);
    drumEl.addEventListener('pointercancel', stopDrag);

    drumEl.addEventListener('wheel', (e) => {
      e.preventDefault();
      this._adjustDraft(unit, e.deltaY < 0 ? 1 : -1);
    }, { passive: false });
  }

  _adjustDraft(unit, delta) {
    if (unit === 'minutes') {
      const nextMin = (this._draftMinutes + delta + 100) % 100;
      this._setDraftTime(nextMin, this._draftSeconds);
    } else {
      const nextSec = (this._draftSeconds + delta + 60) % 60;
      this._setDraftTime(this._draftMinutes, nextSec);
    }
  }

  _setDraftTime(minutes, seconds) {
    this._draftMinutes = this._clampInt(minutes, 0, 99);
    this._draftSeconds = this._clampInt(seconds, 0, 59);
    this.inputMinutes.value = String(this._draftMinutes).padStart(2, '0');
    this.inputSeconds.value = String(this._draftSeconds).padStart(2, '0');

    const totalSec = this._draftMinutes * 60 + this._draftSeconds;
    for (const chip of this.presetChips) {
      chip.classList.toggle('is-selected', Number(chip.dataset.seconds) === totalSec);
    }
  }

  _openPicker() {
    const totalSec = Math.max(1, Math.round(this.timer.durationMs / 1000));
    this._setDraftTime(Math.floor(totalSec / 60), totalSec % 60);
    this.pickerBackdrop.hidden = false;
    requestAnimationFrame(() => {
      this.pickerBackdrop.classList.add('is-open');
    });
  }

  _closePicker() {
    this.pickerBackdrop.classList.remove('is-open');
    window.setTimeout(() => {
      if (!this.pickerBackdrop.classList.contains('is-open')) {
        this.pickerBackdrop.hidden = true;
      }
    }, 260);
  }

  _commitDraftTime(autoStart) {
    // Mindestens 1 Sekunde sicherstellen
    const min = this._clampInt(this.inputMinutes.value, 0, 99);
    const sec = this._clampInt(this.inputSeconds.value, 0, 59);
    const totalSec = Math.max(1, min * 60 + sec);

    this.timer.setDuration(totalSec * 1000);
    this.hourglass.reset();
    this.candle.reset();
    this._updateDigitalDisplay(this.timer.getRemainingMs());
    this._closePicker();

    if (autoStart) {
      this._requestTiltPermissionIfNeeded();
      this.timer.start();
    }
  }

  _handlePlayPause() {
    this.audio.unlock();
    this._requestTiltPermissionIfNeeded();

    if (this.timer.state === 'running') {
      this.timer.pause();
    } else if (this.timer.state === 'finished') {
      this._handleModeAction();
    } else {
      this.timer.start();
    }
  }

  /**
   * Kontextabhängige Primäraktion:
   * - Sanduhr: Direkt wieder voll gefüllt wie am Anfang & automatischer Neustart
   * - Kerze: Kerze neu entzünden & automatischer Neustart
   */
  _handleModeAction() {
    this.audio.unlock();
    this._requestTiltPermissionIfNeeded();

    if (this.mode === 'hourglass') {
      this.hourglass.reset();
      this.timer.restart();
    } else {
      this.audio.playLightCandle();
      this.candle.reset();
      this.timer.restart();
    }
  }

  _setMode(nextMode) {
    if (this.timer.state === 'running') return;
    if (nextMode !== 'hourglass' && nextMode !== 'candle') return;
    if (this.mode === nextMode) return;

    this.mode = nextMode;
    this._syncModeUI();

    if (nextMode === 'candle') {
      this._requestTiltPermissionIfNeeded();
    }

    // Aktuellen Timer-Fortschritt sofort sauber auf den neu gewählten Modus synchronisieren
    const isRunning = this.timer.state === 'running';
    this.audio.setAmbient(this.mode, isRunning);
    if (this.mode === 'hourglass') {
      this.hourglass.reset();
      if (this.timer.getElapsedMs() > 0) {
        this.hourglass.physics.step(
          0.016,
          this.timer.getElapsedMs(),
          this.timer.durationMs,
          true
        );
      }
    } else {
      this.candle.reset();
      this.candle.update(0.016, {
        elapsedMs: this.timer.getElapsedMs(),
        durationMs: this.timer.durationMs,
        isRunning,
      });
    }
  }

  _syncModeUI() {
    this.shell.dataset.mode = this.mode;
    for (const tab of this.modeTabs) {
      const active = tab.dataset.mode === this.mode;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
    }

    if (this.mode === 'hourglass') {
      this.modeActionLabel.textContent = 'Neustart';
      this.btnModeAction.setAttribute('aria-label', 'Sanduhr neu starten');
    } else {
      this.modeActionLabel.textContent = 'Neu entzünden';
      this.btnModeAction.setAttribute('aria-label', 'Kerze neu entzünden und neu starten');
    }
  }

  _handleTimerStateChange(state) {
    this.shell.dataset.state = state;
    this._clearFinishWakeTimeout();

    // Modus-Umschalter während des Laufens sperren
    const lockModes = state === 'running';
    if (this.modeSwitcher) {
      this.modeSwitcher.setAttribute('aria-disabled', String(lockModes));
    }
    for (const tab of this.modeTabs) {
      tab.disabled = lockModes;
    }

    if (state === 'running') {
      this.playPauseLabel.textContent = 'Pause';
      this.btnPlayPause.setAttribute('aria-label', 'Timer pausieren');
      this.statusLabel.textContent = 'Läuft';
      this.wakeLock.setActive(true);
      this.audio.setAmbient(this.mode, true);
      this._pokeHud();
    } else if (state === 'paused') {
      this.playPauseLabel.textContent = 'Weiter';
      this.btnPlayPause.setAttribute('aria-label', 'Timer fortsetzen');
      this.statusLabel.textContent = 'Pausiert';
      this.wakeLock.setActive(false);
      this.audio.setAmbient(this.mode, false);
      this._unDimHud();
    } else if (state === 'finished') {
      this.playPauseLabel.textContent = 'Neustart';
      this.btnPlayPause.setAttribute('aria-label', 'Timer neu starten');
      this.statusLabel.textContent = 'Abgelaufen';
      this.audio.setAmbient(this.mode, false);
      this._unDimHud();
      // Display noch 6 Sekunden wachhalten, damit Ausklingen/Rauchfahne sichtbar bleiben
      this._finishWakeReleaseTimeout = window.setTimeout(() => {
        if (this.timer.state !== 'running') {
          this.wakeLock.setActive(false);
        }
      }, 6000);
    } else {
      this.playPauseLabel.textContent = 'Starten';
      this.btnPlayPause.setAttribute('aria-label', 'Timer starten');
      this.statusLabel.textContent = 'Bereit';
      this.wakeLock.setActive(false);
      this.audio.setAmbient(this.mode, false);
      this._unDimHud();
    }
  }

  _handleTimerFinish() {
    this.audio.playFinish(this.mode);
    // Haptisches Feedback auf unterstützten Android-Smartphones
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([45, 70, 85]);
    }
  }

  /** Optionaler Neigungssensor für die Kerzenflamme (inkl. sicherer iOS-Abfrage). */
  _requestTiltPermissionIfNeeded() {
    if (this._orientationEnabled || typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      return;
    }

    const attach = () => {
      if (this._orientationEnabled) return;
      this._orientationEnabled = true;
      window.addEventListener('deviceorientation', (e) => {
        if (typeof e.gamma === 'number') {
          this.candle.setTiltGamma(e.gamma);
        }
      }, { passive: true });
    };

    if (typeof DeviceOrientationEvent.requestPermission === 'function') {
      if (this.mode !== 'candle') return;
      DeviceOrientationEvent.requestPermission()
        .then((res) => {
          if (res === 'granted') attach();
        })
        .catch(() => {});
    } else {
      attach();
    }
  }

  _resize() {
    const rect = this.shell.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);

    if (w === this.width && h === this.height && dpr === this.dpr) return;

    this.width = w;
    this.height = h;
    this.dpr = dpr;

    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    this.hourglass.resize(w, h, dpr);
    this.candle.resize(w, h, dpr);
  }

  _startLoop() {
    const frame = (now) => {
      const dtSec = Math.min(0.05, Math.max(0.001, (now - this._lastFrameTime) / 1000));
      this._lastFrameTime = now;

      const snapshot = this.timer.tick();
      const isRunning = this.timer.state === 'running';
      this._updateDigitalDisplay(snapshot.remainingMs);

      const timerPayload = {
        elapsedMs: snapshot.elapsedMs,
        durationMs: this.timer.durationMs,
        isRunning,
      };

      // Sanfte Überblendung zwischen Sanduhr (0) und Kerze (1)
      const targetBlend = this.mode === 'candle' ? 1 : 0;
      this._modeBlend += (targetBlend - this._modeBlend) * Math.min(1, dtSec * 9.5);
      if (Math.abs(targetBlend - this._modeBlend) < 0.002) {
        this._modeBlend = targetBlend;
      }

      // Aktive Szene(n) aktualisieren
      if (this._modeBlend < 0.999) {
        this.hourglass.update(dtSec, timerPayload);
      }
      if (this._modeBlend > 0.001) {
        this.candle.update(dtSec, timerPayload);
      }

      // Tiefschwarzer OLED-Hintergrund
      const ctx = this.ctx;
      ctx.fillStyle = '#050507';
      ctx.fillRect(0, 0, this.width, this.height);

      // Rendern mit flüssigem Crossfade
      if (this._modeBlend <= 0.001) {
        this.hourglass.render(ctx);
      } else if (this._modeBlend >= 0.999) {
        this.candle.render(ctx);
      } else {
        ctx.save();
        ctx.globalAlpha = 1 - this._modeBlend;
        this.hourglass.render(ctx);
        ctx.restore();

        ctx.save();
        ctx.globalAlpha = this._modeBlend;
        this.candle.render(ctx);
        ctx.restore();
      }

      requestAnimationFrame(frame);
    };

    requestAnimationFrame(frame);
  }

  _updateDigitalDisplay(remainingMs) {
    const text = TimerEngine.formatMs(remainingMs);
    if (text !== this._lastDisplayedText) {
      this._lastDisplayedText = text;
      this.digitalReadout.textContent = text;
    }
  }

  _syncAudioButton() {
    const muted = this.audio.muted;
    this.btnToggleAudio.setAttribute('aria-pressed', String(muted));
    this.btnToggleAudio.setAttribute('aria-label', muted ? 'Ton einschalten' : 'Ton stummschalten');
  }

  _applyDigitalVisibility() {
    this.digitalWrap.classList.toggle('is-hidden', !this._digitalVisible);
    this.btnToggleDigital.setAttribute('aria-pressed', String(this._digitalVisible));
  }

  _pokeHud() {
    this._unDimHud();
    if (this.timer.state === 'running') {
      this._dimTimeout = window.setTimeout(() => {
        if (this.timer.state === 'running') {
          this.shell.classList.add('is-dimmed');
        }
      }, 3600);
    }
  }

  _unDimHud() {
    if (this._dimTimeout !== null) {
      window.clearTimeout(this._dimTimeout);
      this._dimTimeout = null;
    }
    this.shell.classList.remove('is-dimmed');
  }

  _clearFinishWakeTimeout() {
    if (this._finishWakeReleaseTimeout !== null) {
      window.clearTimeout(this._finishWakeReleaseTimeout);
      this._finishWakeReleaseTimeout = null;
    }
  }

  _clampInt(val, min, max) {
    const n = Number.parseInt(val, 10);
    if (Number.isNaN(n)) return min;
    return Math.max(min, Math.min(max, n));
  }

  _loadDigitalPreference() {
    try {
      const saved = localStorage.getItem('visualTimer.digitalVisible');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  }

  _saveDigitalPreference(visible) {
    try {
      localStorage.setItem('visualTimer.digitalVisible', visible ? '1' : '0');
    } catch {
      // Ignorieren
    }
  }
}

// App & PWA Service Worker initialisieren
window.addEventListener('DOMContentLoaded', () => {
  new VisualTimerApp();

  if (
    'serviceWorker' in navigator &&
    (location.protocol === 'https:' ||
      location.hostname === 'localhost' ||
      location.hostname === '127.0.0.1')
  ) {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
  }
});
