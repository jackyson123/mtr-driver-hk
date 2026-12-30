// Procedural WebAudio foley: no audio files, everything synthesised.
export class TrainAudio {
  constructor() { this.ctx = null; this.muted = false; }
  init() {
    if (this.ctx) { this.ctx.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return;
    this.ctx = new C();
    this.master = this.ctx.createGain(); this.master.gain.value = 0.9;
    this.master.connect(this.ctx.destination);
    // traction hum: sawtooth + lowpass, pitch follows speed
    this.tractionOsc = this.ctx.createOscillator(); this.tractionOsc.type = 'sawtooth';
    this.tractionFilter = this.ctx.createBiquadFilter(); this.tractionFilter.type = 'lowpass'; this.tractionFilter.frequency.value = 420;
    this.tractionGain = this.ctx.createGain(); this.tractionGain.gain.value = 0;
    this.tractionOsc.connect(this.tractionFilter).connect(this.tractionGain).connect(this.master);
    this.tractionOsc.start();
    // rolling noise
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0); let last = 0;
    for (let i = 0; i < len; i++) { const w = Math.random() * 2 - 1; last = (last + 0.04 * w) / 1.04; d[i] = last * 3.2; }
    this.noiseBuf = buf;
    this.rollSrc = this.ctx.createBufferSource(); this.rollSrc.buffer = buf; this.rollSrc.loop = true;
    this.rollFilter = this.ctx.createBiquadFilter(); this.rollFilter.type = 'bandpass'; this.rollFilter.frequency.value = 300; this.rollFilter.Q.value = 0.6;
    this.rollGain = this.ctx.createGain(); this.rollGain.gain.value = 0;
    this.rollSrc.connect(this.rollFilter).connect(this.rollGain).connect(this.master);
    this.rollSrc.start();
    // rain noise (highpass)
    this.rainSrc = this.ctx.createBufferSource(); this.rainSrc.buffer = buf; this.rainSrc.loop = true; this.rainSrc.playbackRate.value = 1.7;
    this.rainFilter = this.ctx.createBiquadFilter(); this.rainFilter.type = 'highpass'; this.rainFilter.frequency.value = 1800;
    this.rainGain = this.ctx.createGain(); this.rainGain.gain.value = 0;
    this.rainSrc.connect(this.rainFilter).connect(this.rainGain).connect(this.master);
    this.rainSrc.start();
  }
  setMuted(m) { this.muted = m; if (this.master) this.master.gain.value = m ? 0 : 0.9; }
  update(speedKmh, notch, raining) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, v = Math.abs(speedKmh);
    this.tractionOsc.frequency.setTargetAtTime(46 + v * 2.6, t, 0.1);
    this.tractionGain.gain.setTargetAtTime(notch > 0 ? 0.028 + notch * 0.012 : (v > 2 ? 0.008 : 0), t, 0.15);
    this.rollGain.gain.setTargetAtTime(Math.min(0.16, v / 80 * 0.16), t, 0.2);
    this.rollFilter.frequency.setTargetAtTime(220 + v * 7, t, 0.2);
    this.rainGain.gain.setTargetAtTime(raining ? 0.05 : 0, t, 0.6);
  }
  tone(freq, dur, type = 'sine', gain = 0.12, when = 0, slideTo = null) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + when;
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + dur + 0.05);
  }
  noiseBurst(dur, freq, gain = 0.1, type = 'bandpass', when = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + when;
    const s = this.ctx.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.master); s.start(t); s.stop(t + dur + 0.05);
  }
  horn() { this.tone(370, 0.9, 'triangle', 0.16); this.tone(466, 0.9, 'triangle', 0.13); }
  doorChime() { [880, 659, 880].forEach((f, i) => this.tone(f, 0.34, 'sine', 0.11, i * 0.21)); }
  doorCloseWarn() { for (let i = 0; i < 4; i++) this.tone(1175, 0.13, 'square', 0.045, i * 0.24); }
  doorSlide() { this.noiseBurst(0.7, 900, 0.05); this.tone(180, 0.5, 'sine', 0.03, 0, 120); }
  brakeSqueal() { this.tone(2400, 0.8, 'sine', 0.025, 0, 1900); this.noiseBurst(0.6, 3200, 0.03, 'highpass'); }
  clickety() { this.noiseBurst(0.07, 500, 0.07); this.noiseBurst(0.07, 420, 0.06, 'bandpass', 0.13); }
  alarm() { for (let i = 0; i < 3; i++) { this.tone(988, 0.18, 'square', 0.05, i * 0.42); this.tone(740, 0.18, 'square', 0.05, i * 0.42 + 0.21); } }
  announceChime() { this.tone(784, 0.5, 'sine', 0.1); this.tone(1047, 0.7, 'sine', 0.1, 0.28); }
  thunder() { this.noiseBurst(2.4, 90, 0.22, 'lowpass'); }
  speak(text) {
    try {
      if (this.muted || !('speechSynthesis' in window)) return;
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'zh-HK'; u.rate = 0.95;
      const v = speechSynthesis.getVoices().find(v => /zh[-_]HK|Cantonese|粵/i.test(v.lang + v.name));
      if (v) u.voice = v;
      speechSynthesis.speak(u);
    } catch (e) { /* TTS optional */ }
  }
}
