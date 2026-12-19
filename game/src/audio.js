// audio.js — the sounds of the mail plane, all synthesised with WebAudio:
// a puttering engine whose note follows the throttle, wind that rises with
// airspeed, a two-note chime for a ring, a soft thud for the wheels and a
// crunch nobody wants to hear. Nothing is loaded; the first key press or
// click creates the context, as browsers require.

export class FlightAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
  }

  ensure() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55;
    this.master.connect(ctx.destination);

    // Engine: two detuned saws through a lowpass, pitch from the throttle,
    // with a slow amplitude putter at idle.
    this.engineGain = ctx.createGain(); this.engineGain.gain.value = 0;
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass'; engineFilter.frequency.value = 620;
    this.oscA = ctx.createOscillator(); this.oscA.type = 'sawtooth';
    this.oscB = ctx.createOscillator(); this.oscB.type = 'square';
    const putter = ctx.createOscillator(); putter.frequency.value = 11;
    const putterGain = ctx.createGain(); putterGain.gain.value = 0.35;
    putter.connect(putterGain); putterGain.connect(this.engineGain.gain);
    this.oscA.connect(engineFilter); this.oscB.connect(engineFilter);
    engineFilter.connect(this.engineGain); this.engineGain.connect(this.master);
    this.oscA.start(); this.oscB.start(); putter.start();

    // Wind: filtered noise, gain and brightness from airspeed.
    const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.noiseBuffer = noise;
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noise; windSrc.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass'; this.windFilter.frequency.value = 480; this.windFilter.Q.value = 0.6;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0;
    windSrc.connect(this.windFilter); this.windFilter.connect(this.windGain);
    this.windGain.connect(this.master);
    windSrc.start();
  }

  update(flight, flying) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const rpm = 52 + flight.throttle * 96 + flight.speed * 0.22;
    this.oscA.frequency.setTargetAtTime(rpm, t, 0.08);
    this.oscB.frequency.setTargetAtTime(rpm * 0.5 + 2, t, 0.08);
    this.engineGain.gain.setTargetAtTime(flying ? 0.05 + flight.throttle * 0.13 : 0, t, 0.12);
    const wind = flying ? Math.min(0.22, Math.max(0, (flight.speed - 18) / 260)) : 0;
    this.windGain.gain.setTargetAtTime(wind, t, 0.2);
    this.windFilter.frequency.setTargetAtTime(380 + flight.speed * 9, t, 0.2);
  }

  tone(freq, at, dur, type = 'sine', gain = 0.16) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const osc = ctx.createOscillator(); osc.type = type; osc.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(gain, at + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    osc.connect(g); g.connect(this.master);
    osc.start(at); osc.stop(at + dur + 0.05);
  }

  ring(centred) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    // A postman's two-note chime; dead-centre rings earn a third, brighter note.
    this.tone(880, t, 0.34, 'sine', 0.15);
    this.tone(1318, t + 0.09, 0.42, 'sine', 0.15);
    if (centred > 0.72) this.tone(1760, t + 0.18, 0.55, 'sine', 0.13);
  }

  nearMiss() {
    if (!this.ctx) return;
    this.tone(392, this.ctx.currentTime, 0.22, 'triangle', 0.08);
  }

  thud(strength = 1) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 180;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.5 * strength, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
    src.connect(filter); filter.connect(g); g.connect(this.master);
    src.start(t); src.stop(t + 0.45);
  }

  fanfare() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    [523, 659, 784, 1046].forEach((freq, i) => this.tone(freq, t + i * 0.13, 0.6, 'triangle', 0.14));
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.55;
    return this.muted;
  }
}
