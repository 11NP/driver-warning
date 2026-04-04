// AlertSystem — Web Audio API beeps for collision alerts
class AlertSystem {
  constructor() {
    this.audioCtx = null;
    this.currentRisk = 'NONE';
    this.beepInterval = null;
    this.continuousOsc = null;
    this.totalAlerts = 0;
    this.enabled = true;
    this.initialized = false;
  }

  init() {
    if (this.initialized) return;
    try {
      this.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      this.initialized = true;
      console.log('[Audio] AudioContext initialized');
    } catch (e) {
      console.warn('[Audio] Web Audio API not available:', e);
    }
  }

  _ensureContext() {
    if (!this.audioCtx) return false;
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume();
    }
    return this.audioCtx.state !== 'closed';
  }

  /**
   * Play a short beep
   * @param {number} freq - Hz
   * @param {number} duration - seconds
   * @param {number} gain - 0-1
   * @param {string} type - oscillator type
   */
  _beep(freq = 880, duration = 0.15, gain = 0.4, type = 'sine') {
    if (!this._ensureContext() || !this.enabled) return;
    try {
      const osc = this.audioCtx.createOscillator();
      const gainNode = this.audioCtx.createGain();
      osc.connect(gainNode);
      gainNode.connect(this.audioCtx.destination);

      osc.type = type;
      osc.frequency.setValueAtTime(freq, this.audioCtx.currentTime);

      gainNode.gain.setValueAtTime(0, this.audioCtx.currentTime);
      gainNode.gain.linearRampToValueAtTime(gain, this.audioCtx.currentTime + 0.01);
      gainNode.gain.exponentialRampToValueAtTime(0.001, this.audioCtx.currentTime + duration);

      osc.start(this.audioCtx.currentTime);
      osc.stop(this.audioCtx.currentTime + duration);
    } catch (e) {
      // Ignore audio errors silently
    }
  }

  _stopAll() {
    if (this.beepInterval) {
      clearInterval(this.beepInterval);
      this.beepInterval = null;
    }
    if (this.continuousOsc) {
      try {
        this.continuousOsc.osc.stop();
        this.continuousOsc.gain.disconnect();
      } catch (e) {}
      this.continuousOsc = null;
    }
  }

  setRisk(risk) {
    if (risk === this.currentRisk) return;
    this.currentRisk = risk;

    this._stopAll();

    if (!this.enabled || risk === 'NONE' || risk === 'SAFE') return;

    this.totalAlerts++;
    window.perfMonitor?.recordAlert();

    switch (risk) {
      case 'MEDIUM':
        // Slow beep: every 1.5s
        this._beep(660, 0.15, 0.3);
        this.beepInterval = setInterval(() => {
          this._beep(660, 0.15, 0.3);
        }, 1500);
        break;

      case 'HIGH':
        // Rapid beep: every 0.4s
        this._beep(880, 0.12, 0.45, 'square');
        this.beepInterval = setInterval(() => {
          this._beep(880, 0.12, 0.45, 'square');
        }, 400);
        break;

      case 'CRITICAL':
        // Continuous alarm with pitch variation
        this._startContinuousAlarm();
        break;
    }
  }

  _startContinuousAlarm() {
    if (!this._ensureContext() || !this.enabled) return;
    try {
      const osc = this.audioCtx.createOscillator();
      const gainNode = this.audioCtx.createGain();
      osc.connect(gainNode);
      gainNode.connect(this.audioCtx.destination);

      osc.type = 'sawtooth';
      gainNode.gain.setValueAtTime(0.5, this.audioCtx.currentTime);

      // LFO for pitch modulation
      let t = this.audioCtx.currentTime;
      const sweep = () => {
        osc.frequency.linearRampToValueAtTime(1200, t + 0.3);
        osc.frequency.linearRampToValueAtTime(800, t + 0.6);
        t += 0.6;
      };
      osc.frequency.setValueAtTime(800, this.audioCtx.currentTime);
      sweep();
      this.continuousOsc = { osc, gain: gainNode };
      this.beepInterval = setInterval(sweep, 600);
      osc.start(this.audioCtx.currentTime);
    } catch (e) {}
  }

  stop() {
    this._stopAll();
    this.currentRisk = 'NONE';
  }

  toggle() {
    this.enabled = !this.enabled;
    if (!this.enabled) this.stop();
    return this.enabled;
  }

  getTotalAlerts() { return this.totalAlerts; }
}

window.AlertSystem = AlertSystem;
