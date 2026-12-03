import { TimeKey } from './tourData';

/**
 * Synthesised soundscape (no audio downloads): a soft room tone, distant city air on the decks,
 * birds at sunset and crickets at night.
 */
export class Ambience {
  private context: AudioContext | null = null;
  private master: GainNode | null = null;
  private roomGain: GainNode | null = null;
  private airGain: GainNode | null = null;
  private chirpTimer: number | undefined;
  private outdoor = false;
  private time: TimeKey = 'sunset';

  async enable(): Promise<void> {
    if (!this.context) this.build();
    const context = this.context as AudioContext;
    await context.resume();
    (this.master as GainNode).gain.setTargetAtTime(0.7, context.currentTime, 0.6);
    this.apply();
    this.scheduleChirp();
  }

  disable(): void {
    window.clearTimeout(this.chirpTimer);
    if (!this.context || !this.master) return;
    this.master.gain.setTargetAtTime(0, this.context.currentTime, 0.15);
  }

  setScene(outdoor: boolean, time: TimeKey): void {
    this.outdoor = outdoor;
    this.time = time;
    this.apply();
  }

  dispose(): void {
    window.clearTimeout(this.chirpTimer);
    void this.context?.close();
    this.context = null;
  }

  private build(): void {
    const context = new AudioContext();
    const master = context.createGain();
    master.gain.value = 0;
    master.connect(context.destination);

    // Two seconds of brown noise, looped, is the raw material for the room tone and air.
    const buffer = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i += 1) {
      last = (last + 0.02 * (Math.random() * 2 - 1)) / 1.02;
      data[i] = last * 3.5;
    }

    const layer = (frequency: number): GainNode => {
      const source = context.createBufferSource();
      source.buffer = buffer;
      source.loop = true;
      const filter = context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = frequency;
      const gain = context.createGain();
      gain.gain.value = 0;
      source.connect(filter).connect(gain).connect(master);
      source.start();
      return gain;
    };

    this.context = context;
    this.master = master;
    this.roomGain = layer(160);
    this.airGain = layer(900);
  }

  private apply(): void {
    if (!this.context || !this.roomGain || !this.airGain) return;
    const now = this.context.currentTime;
    this.roomGain.gain.setTargetAtTime(this.outdoor ? 0.03 : 0.09, now, 0.8);
    this.airGain.gain.setTargetAtTime(this.outdoor ? 0.11 : 0.008, now, 0.8);
  }

  private scheduleChirp(): void {
    window.clearTimeout(this.chirpTimer);
    const wait = this.time === 'night' ? 700 + Math.random() * 500 : 2200 + Math.random() * 4200;
    this.chirpTimer = window.setTimeout(() => {
      if (this.time === 'night') this.cricket();
      else this.bird();
      this.scheduleChirp();
    }, wait);
  }

  private tone(frequency: number, endFrequency: number, at: number, length: number, level: number): void {
    const { context, master } = this;
    if (!context || !master || context.state !== 'running') return;
    const oscillator = context.createOscillator();
    oscillator.frequency.setValueAtTime(frequency, at);
    oscillator.frequency.exponentialRampToValueAtTime(endFrequency, at + length);
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(level, at + length * 0.25);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
    oscillator.connect(gain).connect(master);
    oscillator.start(at);
    oscillator.stop(at + length + 0.02);
  }

  private bird(): void {
    if (!this.context) return;
    const level = this.outdoor ? 0.035 : 0.006;
    const base = 2600 + Math.random() * 1400;
    const notes = 2 + Math.floor(Math.random() * 4);
    for (let i = 0; i < notes; i += 1) {
      this.tone(base * (1 + Math.random() * 0.2), base * 0.8, this.context.currentTime + i * 0.14, 0.09, level);
    }
  }

  private cricket(): void {
    if (!this.context) return;
    const level = this.outdoor ? 0.018 : 0.003;
    for (let i = 0; i < 7; i += 1) {
      this.tone(4300, 4250, this.context.currentTime + i * 0.045, 0.028, level);
    }
  }
}
