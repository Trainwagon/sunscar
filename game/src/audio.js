// audio.js — every sound in SUNSCAR, made from oscillators and one noise buffer. Nothing is a file:
// the mine burst is filtered noise pitched by block, the sizzle a band of noise whose crackle speeds
// up as the heat climbs, the relief a filtered breath out, the obelisk a three-note glass bell.
import { BLOCKS } from './config.js';

/** A mono noise buffer of `seconds`, made once and reused by every burst. */
function noiseBuffer(ctx, seconds) {
  const length = Math.floor(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < length; i += 1) {
    const white = Math.random() * 2 - 1;
    last = (last + 0.02 * white) / 1.02;
    data[i] = last * 3.2 + white * 0.35;
  }
  return buffer;
}

export class AudioRig {
  constructor() {
    this.ctx = null;
    this.ready = false;
    this.muted = false;
    this.lastMine = 0;
  }

  /** Build the graph. Browsers only allow this after a click, so the loop calls it on the first one. */
  start() {
    if (this.ctx) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.85;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -16;
    limiter.knee.value = 10;
    limiter.ratio.value = 5;
    limiter.attack.value = 0.004;
    limiter.release.value = 0.25;
    this.master.connect(limiter);
    limiter.connect(ctx.destination);
    this.noise = noiseBuffer(ctx, 2);

    // wind: a low, quiet loop under everything
    const wind = ctx.createBufferSource();
    wind.buffer = this.noise;
    wind.loop = true;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'lowpass';
    windFilter.frequency.value = 380;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0.05;
    wind.connect(windFilter);
    windFilter.connect(this.windGain);
    this.windGain.connect(this.master);
    wind.start();

    // sizzle: a band of noise with a square-wave tremolo, the crackle of the sun on skin
    const sizzle = ctx.createBufferSource();
    sizzle.buffer = this.noise;
    sizzle.loop = true;
    const sizzleFilter = ctx.createBiquadFilter();
    sizzleFilter.type = 'bandpass';
    sizzleFilter.frequency.value = 2500;
    sizzleFilter.Q.value = 0.9;
    this.sizzleGain = ctx.createGain();
    this.sizzleGain.gain.value = 0;
    sizzle.connect(sizzleFilter);
    sizzleFilter.connect(this.sizzleGain);
    this.sizzleGain.connect(this.master);
    sizzle.start();
    this.lfo = ctx.createOscillator();
    this.lfo.type = 'square';
    this.lfo.frequency.value = 4;
    this.lfoGain = ctx.createGain();
    this.lfoGain.gain.value = 0;
    this.lfo.connect(this.lfoGain);
    this.lfoGain.connect(this.sizzleGain.gain);
    this.lfo.start();

    // the gasp: a low sine that arrives when the heat is past 70
    this.gasp = ctx.createOscillator();
    this.gasp.type = 'sine';
    this.gasp.frequency.value = 86;
    this.gaspGain = ctx.createGain();
    this.gaspGain.gain.value = 0;
    this.gasp.connect(this.gaspGain);
    this.gaspGain.connect(this.master);
    this.gasp.start();

    if (ctx.state === 'suspended') ctx.resume();
    this.ready = true;
  }

  toggleMute() {
    if (!this.ready) return;
    this.muted = !this.muted;
    this.master.gain.setTargetAtTime(this.muted ? 0 : 0.85, this.ctx.currentTime, 0.05);
  }

  /** The warning, driven every frame: louder and faster the hotter the body, quiet in shade. */
  setHeat(heat, rising) {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    const danger = Math.max(0, (heat - 40) / 60);
    const level = rising ? danger * 0.16 : Math.min(0.008, danger * 0.02);
    this.sizzleGain.gain.setTargetAtTime(level, now, 0.12);
    this.lfo.frequency.setTargetAtTime(3.2 + heat * 0.13, now, 0.25);
    this.lfoGain.gain.setTargetAtTime(level * 0.7, now, 0.15);
    this.gaspGain.gain.setTargetAtTime(heat > 70 ? ((heat - 70) / 30) * 0.055 : 0, now, 0.18);
    this.windGain.gain.setTargetAtTime(level > 0.05 ? 0.02 : 0.05, now, 0.35);
  }

  /** A short filtered noise burst: the body of a hit. */
  burst(frequency, duration, gain, type = 'bandpass') {
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    source.playbackRate.value = 0.9 + Math.random() * 0.2;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = type === 'bandpass' ? 1.4 : 0.7;
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(gain, now);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(this.master);
    source.start(now);
    source.stop(now + duration + 0.02);
  }

  /** Mining: a burst pitched by what is being broken — basalt dull, glass bright. */
  mine(id) {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    if (now - this.lastMine < 0.06) return;
    this.lastMine = now;
    const block = BLOCKS[id] ?? BLOCKS[1];
    this.burst(block.minePitch, 0.11, 0.22);
    const thud = this.ctx.createOscillator();
    thud.type = 'triangle';
    thud.frequency.setValueAtTime(block.minePitch * 0.35, now);
    thud.frequency.exponentialRampToValueAtTime(block.minePitch * 0.2, now + 0.09);
    const envelope = this.ctx.createGain();
    envelope.gain.setValueAtTime(0.09, now);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);
    thud.connect(envelope);
    envelope.connect(this.master);
    thud.start(now);
    thud.stop(now + 0.12);
  }

  /** Placing: a soft thud with a click on the front. */
  place() {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(90, now + 0.08);
    const envelope = this.ctx.createGain();
    envelope.gain.setValueAtTime(0.16, now);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + 0.1);
    osc.connect(envelope);
    envelope.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.11);
    this.burst(2400, 0.03, 0.08, 'highpass');
  }

  /** Relief: the breath out when the shade takes the sun off you. */
  relief() {
    if (!this.ready) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const source = ctx.createBufferSource();
    source.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2600, now);
    filter.frequency.exponentialRampToValueAtTime(420, now + 0.5);
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(0.0001, now);
    envelope.gain.exponentialRampToValueAtTime(0.12, now + 0.06);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);
    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(this.master);
    source.start(now);
    source.stop(now + 0.6);
  }

  /** An obelisk: three glassy FM notes that climb with each one lit, over a low boom. */
  chime(index) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const base = 392 * 2 ** ((index - 1) / 12);
    const notes = [0, 4, 7];
    notes.forEach((semi, i) => {
      const at = now + i * 0.14;
      const freq = base * 2 ** (semi / 12);
      const carrier = ctx.createOscillator();
      carrier.type = 'sine';
      carrier.frequency.value = freq;
      const modulator = ctx.createOscillator();
      modulator.type = 'sine';
      modulator.frequency.value = freq * 3.5;
      const modGain = ctx.createGain();
      modGain.gain.setValueAtTime(freq * 1.2, at);
      modGain.gain.exponentialRampToValueAtTime(freq * 0.05, at + 1.1);
      modulator.connect(modGain);
      modGain.connect(carrier.frequency);
      const envelope = ctx.createGain();
      envelope.gain.setValueAtTime(0.0001, at);
      envelope.gain.exponentialRampToValueAtTime(0.16, at + 0.02);
      envelope.gain.exponentialRampToValueAtTime(0.0001, at + 1.4);
      carrier.connect(envelope);
      envelope.connect(this.master);
      modulator.start(at);
      carrier.start(at);
      modulator.stop(at + 1.5);
      carrier.stop(at + 1.5);
    });
    const boom = ctx.createOscillator();
    boom.type = 'sine';
    boom.frequency.setValueAtTime(72, now);
    boom.frequency.exponentialRampToValueAtTime(38, now + 0.7);
    const boomGain = ctx.createGain();
    boomGain.gain.setValueAtTime(0.0001, now);
    boomGain.gain.exponentialRampToValueAtTime(0.22, now + 0.03);
    boomGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);
    boom.connect(boomGain);
    boomGain.connect(this.master);
    boom.start(now);
    boom.stop(now + 1);
  }

  /** The end of a run: a low fall, or a rising ring for a win. */
  ending(won) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(won ? 330 : 220, now);
    osc.frequency.exponentialRampToValueAtTime(won ? 660 : 70, now + (won ? 1.1 : 0.9));
    const envelope = ctx.createGain();
    envelope.gain.setValueAtTime(0.0001, now);
    envelope.gain.exponentialRampToValueAtTime(0.15, now + 0.05);
    envelope.gain.exponentialRampToValueAtTime(0.0001, now + (won ? 1.4 : 1.1));
    osc.connect(envelope);
    envelope.connect(this.master);
    osc.start(now);
    osc.stop(now + 1.6);
  }
}
