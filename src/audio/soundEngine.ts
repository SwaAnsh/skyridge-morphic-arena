export class SoundEngine {
  private ctx: AudioContext | null = null;
  private gunshotBuffer: AudioBuffer | null = null;
  private bgmAudio: HTMLAudioElement | null = null;
  private bgmGain = 0.24;
  private enabled = true;
  private bgmUrl: string | null = null;
  private gunshotUrl: string | null = null;

  public configure(gunshotUrl: string | null, bgmUrl: string | null) {
    this.gunshotUrl = gunshotUrl;
    this.bgmUrl = bgmUrl;
    if (this.ctx && gunshotUrl && !this.gunshotBuffer) {
      void this.loadGunshotBuffer(gunshotUrl);
    }
  }

  public unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) {
        this.ctx = new AC();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    if (this.gunshotUrl && !this.gunshotBuffer) {
      void this.loadGunshotBuffer(this.gunshotUrl);
    }
    if (this.enabled && this.bgmUrl && !this.bgmAudio) {
      this.startBgm();
    }
  }

  public setEnabled(on: boolean) {
    this.enabled = on;
    if (!on && this.bgmAudio) {
      this.bgmAudio.pause();
    } else if (on && this.bgmUrl) {
      this.startBgm();
    }
  }

  public isEnabled(): boolean {
    return this.enabled;
  }

  private async loadGunshotBuffer(url: string) {
    if (!this.ctx) return;
    try {
      const res = await fetch(url);
      if (!res.ok) return;
      const arr = await res.arrayBuffer();
      this.gunshotBuffer = await this.ctx.decodeAudioData(arr);
    } catch {
      // Fallback procedural gunshot stays active
    }
  }

  private startBgm() {
    if (!this.bgmUrl || !this.enabled) return;
    if (!this.bgmAudio) {
      const el = new Audio(this.bgmUrl);
      el.loop = true;
      el.volume = this.bgmGain;
      this.bgmAudio = el;
    }
    this.bgmAudio.play().catch(() => {
      // Will start on next user interaction
    });
  }

  public playGunshot(distance = 0) {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const att = Math.max(0.06, Math.min(1, 1 - distance / 58));

    if (this.gunshotBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.gunshotBuffer;
      src.playbackRate.value = 0.94 + Math.random() * 0.14;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime(0.32 * att, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + Math.min(0.42, this.gunshotBuffer.duration));
      src.connect(gain);
      gain.connect(this.ctx.destination);
      src.start(now, 0, Math.min(0.45, this.gunshotBuffer.duration));
      return;
    }

    // Crisp fallback tactical pulse SMG synth
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(220 + Math.random() * 40, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.09);
    gain.gain.setValueAtTime(0.22 * att, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.11);

    // Punchy noise burst
    const len = Math.floor(this.ctx.sampleRate * 0.06);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1400;
    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.24 * att, now);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    noise.connect(filter);
    filter.connect(nGain);
    nGain.connect(this.ctx.destination);
    noise.start(now);
  }

  public playHitmarker(kill = false, headshot = false) {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = kill ? 'triangle' : 'sine';
    const base = kill ? 1320 : headshot ? 1120 : 880;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(kill ? 1760 : base * 0.65, now + (kill ? 0.14 : 0.06));
    gain.gain.setValueAtTime(kill ? 0.24 : 0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (kill ? 0.16 : 0.07));
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + (kill ? 0.17 : 0.08));
  }

  public playJetBurst() {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const len = Math.floor(this.ctx.sampleRate * 0.12);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * 0.5;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(750, now);
    filter.frequency.linearRampToValueAtTime(300, now + 0.12);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now);
  }

  public playDash() {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.18);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  public playJumpPad() {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.exponentialRampToValueAtTime(860, now + 0.24);
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.27);
  }

  public playReload() {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    [0, 0.22].forEach((offset, i) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(i === 0 ? 480 : 690, now + offset);
      gain.gain.setValueAtTime(0.08, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.05);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.06);
    });
  }

  public playNodeCaptured() {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    [523.25, 659.25, 783.99].forEach((freq, i) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.07);
      gain.gain.setValueAtTime(0.14, now + i * 0.07);
      gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.07 + 0.35);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now + i * 0.07);
      osc.stop(now + i * 0.07 + 0.36);
    });
  }
}
