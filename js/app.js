import { TimerEngine } from './timer-engine.js';
import { WakeLockController, FullscreenController } from './wake-fullscreen.js';
import { AudioEngine } from './audio.js';
import { AuthGate } from './auth.js';
import { TIMERS_REGISTRY, getTimerDefinition } from './timers-registry.js';

const DEFAULT_DURATION_MS = 5 * 60 * 1000; // 5 Minuten Standard
const MAX_DPR = 2.5; // Gestochen scharf auf Retina/OLED bei konstanten 60 FPS

class VisualTimerApp {
  constructor() {
    // Ansichten & Haupt-DOM
    this.shell = document.getElementById('appShell');
    this.homeScreen = document.getElementById('homeScreen');
    this.timerGallery = document.getElementById('timerGallery');
    this.timerStage = document.getElementById('timerStage');
    this.canvas = document.getElementById('stage');
    this.ctx = this.canvas.getContext('2d', { alpha: false });

    // Timer-HUD
    this.digitalWrap = document.getElementById('digitalWrap');
    this.digitalReadout = document.getElementById('digitalReadout');
    this.statusLabel = document.getElementById('statusLabel');
    this.countdownPulse = document.getElementById('countdownPulse');
    this.countdownNum = document.getElementById('countdownNum');

    this.btnBackToHome = document.getElementById('btnBackToHome');
    this.btnOpenPicker = document.getElementById('btnOpenPicker');
    this.btnToggleDigital = document.getElementById('btnToggleDigital');
    this.audioButtons = Array.from(document.querySelectorAll('[data-audio-btn]'));
    this.fullscreenButtons = Array.from(document.querySelectorAll('[data-fullscreen-btn]'));
    this.wakeBadge = document.getElementById('wakeBadge');

    this.btnPlayPause = document.getElementById('btnPlayPause');
    this.playPauseLabel = document.getElementById('playPauseLabel');
    this.btnModeAction = document.getElementById('btnModeAction');
    this.modeActionLabel = document.getElementById('modeActionLabel');

    // Bestätigungsdialog zum Beenden eines laufenden/pausierten Timers
    this.confirmStopBackdrop = document.getElementById('confirmStopBackdrop');
    this.btnCancelStop = document.getElementById('btnCancelStop');
    this.btnConfirmStop = document.getElementById('btnConfirmStop');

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
    this.view = 'home'; // 'home' | 'timer'
    this.activeDef = null;
    this.activeScene = null;
    this.scenes = new Map();

    this.audio = new AudioEngine();
    this.fullscreen = new FullscreenController(this.fullscreenButtons);
    this.wakeLock = new WakeLockController((active) => {
      this.wakeBadge.classList.toggle('is-active', active);
    });

    this.authSplash = document.getElementById('authSplash');
    this.authGate = this.authSplash
      ? new AuthGate({
          shellEl: this.shell,
          splashEl: this.authSplash,
          onUnlocked: () => {
            if (this.view === 'timer') this._pokeHud();
          },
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
    this._lastCountdownSec = null;
    this._dimTimeout = null;
    this._finishWakeReleaseTimeout = null;
    this._orientationEnabled = false;
    this._digitalVisible = this._loadDigitalPreference();
    this._draftMinutes = 5;
    this._draftSeconds = 0;

    this._init();
  }

  _init() {
    this._buildTimerGallery();
    this._syncAudioButtons();
    this._applyDigitalVisibility();
    this._handleTimerStateChange(this.timer.state);
    this._updateDigitalDisplay(this.timer.getRemainingMs());
    this._showHomeView();

    this._bindEvents();
    this._resize();
    this._startLoop();
  }

  /** Baut den Start-Auswahlbildschirm dynamisch aus der erweiterbaren Timer-Registry. */
  _buildTimerGallery() {
    this.timerGallery.innerHTML = '';
    for (const def of TIMERS_REGISTRY) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'timer-card';
      card.setAttribute('role', 'listitem');
      card.dataset.timerId = def.id;
      card.setAttribute('aria-label', `${def.name} auswählen — ${def.subtitle}`);
      card.innerHTML = `
        ${def.previewSvg}
        <span class="timer-card-title">${def.name}</span>
        <span class="timer-card-sub">${def.subtitle}</span>
      `;
      card.addEventListener('click', () => {
        this.audio.unlock();
        this._openTimer(def.id);
      });
      this.timerGallery.appendChild(card);
    }
  }

  /** Lazy-Instanziierung einer registrierten Timer-Szene. */
  _getOrCreateScene(def) {
    if (!this.scenes.has(def.id)) {
      const scene = def.createScene();
      if (this.width > 0 && this.height > 0) {
        scene.resize(this.width, this.height, this.dpr);
      }
      this.scenes.set(def.id, scene);
    }
    return this.scenes.get(def.id);
  }

  /** Öffnet einen ausgewählten Timer vom Startbildschirm aus. */
  _openTimer(timerId) {
    const def = getTimerDefinition(timerId);
    this.activeDef = def;
    this.activeScene = this._getOrCreateScene(def);

    this.timer.reset();
    this.activeScene.reset();
    this._resetSoftCountdown();
    this._updateDigitalDisplay(this.timer.getRemainingMs());

    this.shell.dataset.mode = def.id;
    this.shell.dataset.actionIcon = def.actionIcon || 'reset';
    this.modeActionLabel.textContent = def.actionLabel;
    this.btnModeAction.setAttribute('aria-label', def.actionAria || def.actionLabel);

    this.view = 'timer';
    this.shell.dataset.view = 'timer';
    this.homeScreen.hidden = true;
    this.timerStage.hidden = false;

    this._resize();
    if (def.usesOrientation) {
      this._requestTiltPermissionIfNeeded();
    }
    this._unDimHud();
  }

  _showHomeView() {
    this.view = 'home';
    this.shell.dataset.view = 'home';
    this.homeScreen.hidden = false;
    this.timerStage.hidden = true;
    this._unDimHud();
  }

  /**
   * Strikte Regel: Während der Timer läuft ODER pausiert ist, darf nicht gewechselt werden.
   * Man muss den aktuellen Timer erst explizit beenden.
   */
  _handleBackRequest() {
    if (this.timer.state === 'running' || this.timer.state === 'paused') {
      this._openConfirmStop();
      return;
    }
    this._stopAndReturnHome();
  }

  _stopAndReturnHome() {
    this._closeConfirmStop();
    this.timer.reset();
    this._resetSoftCountdown();
    if (this.activeScene) {
      this.activeScene.reset();
    }
    this.audio.setAmbient(this.activeDef ? this.activeDef.audioMode : 'hourglass', false);
    this.wakeLock.setActive(false);
    this._showHomeView();
  }

  _openConfirmStop() {
    this.confirmStopBackdrop.hidden = false;
    requestAnimationFrame(() => {
      this.confirmStopBackdrop.classList.add('is-open');
    });
  }

  _closeConfirmStop() {
    this.confirmStopBackdrop.classList.remove('is-open');
    window.setTimeout(() => {
      if (!this.confirmStopBackdrop.classList.contains('is-open')) {
        this.confirmStopBackdrop.hidden = true;
      }
    }, 220);
  }

  _bindEvents() {
    const onResize = () => this._resize();
    window.addEventListener('resize', onResize, { passive: true });
    window.addEventListener('orientationchange', onResize, { passive: true });
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(onResize);
      ro.observe(this.shell);
    }

    this.shell.addEventListener('pointerdown', () => {
      this.audio.unlock();
      if (this.view === 'timer') this._pokeHud();
    }, { passive: true });

    // Zurück zur Timer-Auswahl (mit Schutz bei laufendem/pausiertem Timer)
    this.btnBackToHome.addEventListener('click', () => this._handleBackRequest());

    // Bestätigungsdialog
    this.btnCancelStop.addEventListener('click', () => this._closeConfirmStop());
    this.btnConfirmStop.addEventListener('click', () => this._stopAndReturnHome());
    this.confirmStopBackdrop.addEventListener('click', (e) => {
      if (e.target === this.confirmStopBackdrop) this._closeConfirmStop();
    });

    // Top-HUD-Buttons
    this.btnOpenPicker.addEventListener('click', () => this._openPicker());
    this.digitalReadout.addEventListener('click', () => this._openPicker());

    this.btnToggleDigital.addEventListener('click', () => {
      this._digitalVisible = !this._digitalVisible;
      this._saveDigitalPreference(this._digitalVisible);
      this._applyDigitalVisibility();
    });

    for (const btn of this.audioButtons) {
      btn.addEventListener('click', () => {
        this.audio.unlock();
        this.audio.toggleMute();
        this._syncAudioButtons();
      });
    }

    // Primäre Timer-Steuerung
    this.btnPlayPause.addEventListener('click', () => this._handlePlayPause());
    this.btnModeAction.addEventListener('click', () => this._handleModeAction());

    // Zeitwähler-Sheet
    this._bindPickerEvents();
  }

  _bindPickerEvents() {
    this.btnClosePicker.addEventListener('click', () => this._closePicker());
    this.pickerBackdrop.addEventListener('click', (e) => {
      if (e.target === this.pickerBackdrop) this._closePicker();
    });

    for (const chip of this.presetChips) {
      chip.addEventListener('click', () => {
        const totalSec = Number(chip.dataset.seconds) || 300;
        this._setDraftTime(Math.floor(totalSec / 60), totalSec % 60);
      });
    }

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

    this._bindDrumDrag(this.wheelMinutes, 'minutes');
    this._bindDrumDrag(this.wheelSeconds, 'seconds');

    this.inputMinutes.addEventListener('change', () => {
      const val = this._clampInt(this.inputMinutes.value, 0, 99);
      this._setDraftTime(val, this._draftSeconds);
    });
    this.inputSeconds.addEventListener('change', () => {
      const val = this._clampInt(this.inputSeconds.value, 0, 59);
      this._setDraftTime(this._draftMinutes, val);
    });

    this.btnApplyTime.addEventListener('click', () => this._commitDraftTime(false));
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
      const dy = lastY - e.clientY;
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
    const min = this._clampInt(this.inputMinutes.value, 0, 99);
    const sec = this._clampInt(this.inputSeconds.value, 0, 59);
    const totalSec = Math.max(1, min * 60 + sec);

    this.timer.setDuration(totalSec * 1000);
    this._resetSoftCountdown();
    if (this.activeScene) this.activeScene.reset();
    this._updateDigitalDisplay(this.timer.getRemainingMs());
    this._closePicker();

    if (autoStart) {
      if (this.activeDef && this.activeDef.usesOrientation) {
        this._requestTiltPermissionIfNeeded();
      }
      this.timer.start();
    }
  }

  _handlePlayPause() {
    if (!this.activeScene) return;
    this.audio.unlock();
    if (this.activeDef && this.activeDef.usesOrientation) {
      this._requestTiltPermissionIfNeeded();
    }

    if (this.timer.state === 'running') {
      this.timer.pause();
    } else if (this.timer.state === 'finished') {
      this._handleModeAction();
    } else {
      this.timer.start();
    }
  }

  /** Setzt den aktiven Timer direkt auf den vollen Anfangszustand zurück und startet neu. */
  _handleModeAction() {
    if (!this.activeScene || !this.activeDef) return;
    this.audio.unlock();
    if (this.activeDef.usesOrientation) {
      this._requestTiltPermissionIfNeeded();
    }
    this.audio.playModeStart(this.activeDef.audioMode);
    this._resetSoftCountdown();
    this.activeScene.reset();
    this.timer.restart();
  }

  _handleTimerStateChange(state) {
    this.shell.dataset.state = state;
    this._clearFinishWakeTimeout();
    const audioMode = this.activeDef ? this.activeDef.audioMode : 'hourglass';

    if (state === 'running') {
      this.playPauseLabel.textContent = 'Pause';
      this.btnPlayPause.setAttribute('aria-label', 'Timer pausieren');
      this.statusLabel.textContent = 'Läuft';
      this.wakeLock.setActive(true);
      this.audio.setAmbient(audioMode, true);
      this._pokeHud();
    } else if (state === 'paused') {
      this.playPauseLabel.textContent = 'Weiter';
      this.btnPlayPause.setAttribute('aria-label', 'Timer fortsetzen');
      this.statusLabel.textContent = 'Pausiert';
      this.wakeLock.setActive(false);
      this.audio.setAmbient(audioMode, false);
      this._unDimHud();
    } else if (state === 'finished') {
      this.playPauseLabel.textContent = 'Neustart';
      this.btnPlayPause.setAttribute('aria-label', 'Timer neu starten');
      this.statusLabel.textContent = 'Abgelaufen';
      this.audio.setAmbient(audioMode, false);
      this._unDimHud();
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
      this.audio.setAmbient(audioMode, false);
      this._unDimHud();
    }
  }

  _handleTimerFinish() {
    const audioMode = this.activeDef ? this.activeDef.audioMode : 'hourglass';
    this.audio.playFinish(audioMode);
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([45, 70, 85]);
    }
  }

  _requestTiltPermissionIfNeeded() {
    if (this._orientationEnabled || typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      return;
    }

    const attach = () => {
      if (this._orientationEnabled) return;
      this._orientationEnabled = true;
      window.addEventListener('deviceorientation', (e) => {
        if (typeof e.gamma === 'number' && this.activeScene && typeof this.activeScene.setTiltGamma === 'function') {
          this.activeScene.setTiltGamma(e.gamma);
        }
      }, { passive: true });
    };

    if (typeof DeviceOrientationEvent.requestPermission === 'function') {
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

    if (w !== this.width || h !== this.height || dpr !== this.dpr) {
      this.width = w;
      this.height = h;
      this.dpr = dpr;

      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);
      this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      for (const scene of this.scenes.values()) {
        scene.resize(w, h, dpr);
      }
    } else if (this.activeScene && this.activeScene.width === 0) {
      this.activeScene.resize(w, h, dpr);
    }
  }

  _startLoop() {
    const frame = (now) => {
      const dtSec = Math.min(0.05, Math.max(0.001, (now - this._lastFrameTime) / 1000));
      this._lastFrameTime = now;

      if (this.view === 'timer' && this.activeScene) {
        const snapshot = this.timer.tick();
        const isRunning = this.timer.state === 'running';
        this._updateDigitalDisplay(snapshot.remainingMs);
        this._updateSoftCountdown(snapshot.remainingMs, isRunning);

        this.activeScene.update(dtSec, {
          elapsedMs: snapshot.elapsedMs,
          durationMs: this.timer.durationMs,
          isRunning,
        });

        const ctx = this.ctx;
        ctx.fillStyle = '#050507';
        ctx.fillRect(0, 0, this.width, this.height);
        this.activeScene.render(ctx);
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

  /** Einheitlicher, softer 10-Sekunden-Countdown (10..1) für alle Timer-Arten. */
  _updateSoftCountdown(remainingMs, isRunning) {
    if (!isRunning || remainingMs <= 0) {
      if (remainingMs <= 0) this._resetSoftCountdown();
      return;
    }
    const secLeft = Math.ceil(remainingMs / 1000);
    if (secLeft >= 1 && secLeft <= 10) {
      if (this._lastCountdownSec !== secLeft) {
        this._lastCountdownSec = secLeft;
        this._triggerSoftCountdown(secLeft);
      }
    } else {
      this._lastCountdownSec = null;
    }
  }

  _triggerSoftCountdown(secLeft) {
    this.audio.playCountdownTick(secLeft);
    if (!this.countdownPulse || !this.countdownNum) return;
    this.countdownNum.textContent = String(secLeft);
    this.countdownPulse.classList.remove('is-beating');
    void this.countdownPulse.offsetWidth; // Reflow für geschmeidigen Neustart der 1-Sekunden-Animation
    this.countdownPulse.classList.add('is-beating');
  }

  _resetSoftCountdown() {
    this._lastCountdownSec = null;
    if (this.countdownPulse) {
      this.countdownPulse.classList.remove('is-beating');
    }
  }

  _syncAudioButtons() {
    const muted = this.audio.muted;
    for (const btn of this.audioButtons) {
      btn.setAttribute('aria-pressed', String(muted));
      btn.setAttribute('aria-label', muted ? 'Ton einschalten' : 'Ton stummschalten');
    }
  }

  _applyDigitalVisibility() {
    this.digitalWrap.classList.toggle('is-hidden', !this._digitalVisible);
    this.btnToggleDigital.setAttribute('aria-pressed', String(this._digitalVisible));
  }

  _pokeHud() {
    this._unDimHud();
    if (this.view === 'timer' && this.timer.state === 'running') {
      this._dimTimeout = window.setTimeout(() => {
        if (this.view === 'timer' && this.timer.state === 'running') {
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
  const app = new VisualTimerApp();

  if (
    'serviceWorker' in navigator &&
    (location.protocol === 'https:' ||
      location.hostname === 'localhost' ||
      location.hostname === '127.0.0.1')
  ) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloading = false;

    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloading) return;
      if (app.timer.state === 'running') return;
      reloading = true;
      window.location.reload();
    });

    navigator.serviceWorker
      .register('./sw.js', { scope: './', updateViaCache: 'none' })
      .then((reg) => reg.update().catch(() => {}))
      .catch(() => {});
  }
});
