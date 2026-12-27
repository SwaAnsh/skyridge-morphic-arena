import type { WeaponId } from '../types';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private gunshotBuffer: AudioBuffer | null = null;
  private bgmAudio: HTMLAudioElement | null = null;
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
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) this.ctx = new AC();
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
    if (!on && this.bgmAudio) this.bgmAudio.pause();
    else if (on && this.bgmUrl) this.startBgm();
  }

  public setBgmDuck(inMatch: boolean) {
    if (this.bgmAudio) {
      // Tactical Valorant feel: punchy music in lobby, subtle low bed in match so footsteps/shots pop
      this.bgmAudio.volume = inMatch ? 0.11 : 0.24;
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
      // Procedural fallback remains active
    }
  }

  private startBgm() {
    if (!this.bgmUrl || !this.enabled) return;
    if (!this.bgmAudio) {
      const el = new Audio(this.bgmUrl);
      el.loop = true;
      el.volume = 0.22;
      this.bgmAudio = el;
    }
    this.bgmAudio.play().catch(() => {});
  }

  public playGunshot(weapon: WeaponId = 'vandal', distance = 0) {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const att = Math.max(0.05, Math.min(1, 1 - distance / 64));

    if (weapon === 'operator') {
      // Heavy thunderous Operator sniper crack
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(160, now);
      osc.frequency.exponentialRampToValueAtTime(36, now + 0.32);
      gain.gain.setValueAtTime(0.42 * att, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.37);
    }

    if (this.gunshotBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.gunshotBuffer;
      const basePitch = weapon === 'operator' ? 0.64 : weapon === 'spectre' ? 1.24 : 0.94;
      src.playbackRate.value = basePitch + (Math.random() - 0.5) * 0.08;
      const gain = this.ctx.createGain();
      gain.gain.setValueAtTime((weapon === 'operator' ? 0.45 : 0.32) * att, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + Math.min(0.42, this.gunshotBuffer.duration));
      src.connect(gain);
      gain.connect(this.ctx.destination);
      src.start(now, 0, Math.min(0.45, this.gunshotBuffer.duration));
      return;
    }

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(weapon === 'spectre' ? 290 : 210, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.09);
    gain.gain.setValueAtTime(0.24 * att, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.11);
  }

  /** Crisp Valorant metallic headshot dink + escalating multi-kill banner synth! */
  public playHit(headshot: boolean, killCountInRound = 0) {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;

    // Headshot metallic crunch
    if (headshot) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(1950, now);
      osc.frequency.exponentialRampToValueAtTime(980, now + 0.09);
      gain.gain.setValueAtTime(0.26, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.11);
    } else {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(760, now);
      osc.frequency.exponentialRampToValueAtTime(480, now + 0.05);
      gain.gain.setValueAtTime(0.15, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.065);
    }

    // Valorant escalating kill chord (1K, 2K, 3K+!)
    if (killCountInRound > 0) {
      const notes = [440, 523.25, 659.25, 783.99, 987.77];
      const base = notes[Math.min(notes.length - 1, killCountInRound - 1)];
      [base, base * 1.5].forEach((freq, i) => {
        if (!this.ctx) return;
        const o = this.ctx.createOscillator();
        const g = this.ctx.createGain();
        o.type = i === 0 ? 'triangle' : 'sine';
        o.frequency.setValueAtTime(freq, now + 0.02);
        g.gain.setValueAtTime(0.18, now + 0.02);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
        o.connect(g);
        g.connect(this.ctx.destination);
        o.start(now + 0.02);
        o.stop(now + 0.44);
      });
    }
  }

  public playDash() {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const len = Math.floor(this.ctx.sampleRate * 0.18);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.setValueAtTime(900, now);
    flt.frequency.exponentialRampToValueAtTime(240, now + 0.18);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    src.connect(flt);
    flt.connect(g);
    g.connect(this.ctx.destination);
    src.start(now);
  }

  public playUpdraft() {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.22);
    g.gain.setValueAtTime(0.2, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  public playSmokeDeploy() {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(140, now + 0.34);
    g.gain.setValueAtTime(0.2, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.36);
    osc.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.37);
  }

  public playReload() {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    [0, 0.24].forEach((offset, i) => {
      if (!this.ctx) return;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'square';
      o.frequency.setValueAtTime(i === 0 ? 440 : 680, now + offset);
      g.gain.setValueAtTime(0.07, now + offset);
      g.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.05);
      o.connect(g);
      g.connect(this.ctx.destination);
      o.start(now + offset);
      o.stop(now + offset + 0.06);
    });
  }

  public playRoundHorn(victory = false) {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const freqs = victory ? [392, 523.25, 659.25] : [330, 440];
    freqs.forEach((f, i) => {
      if (!this.ctx) return;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(f, now + i * 0.08);
      g.gain.setValueAtTime(0.16, now + i * 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.08 + 0.45);
      o.connect(g);
      g.connect(this.ctx.destination);
      o.start(now + i * 0.08);
      o.stop(now + i * 0.08 + 0.46);
    });
  }

  public playSpikeBeep(urgent = false) {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(urgent ? 1480 : 1040, now);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    o.connect(g);
    g.connect(this.ctx.destination);
    o.start(now);
    o.stop(now + 0.1);
  }
}
