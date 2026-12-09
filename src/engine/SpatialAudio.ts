import type { Camera, Vector3 } from 'three/webgpu';
import { Vector3 as Vec3 } from 'three/webgpu';
import type { ElementType } from '../types/arena';

export class SpatialAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private windGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windSource: AudioBufferSourceNode | null = null;
  private muted = false;
  private unlocked = false;
  private disposed = false;

  private readonly tmpForward = new Vec3();
  private readonly tmpUp = new Vec3();
  private readonly tmpPos = new Vec3();
  private lastBarrierPing = 0;

  public isMuted(): boolean {
    return this.muted;
  }

  public isUnlocked(): boolean {
    return this.unlocked;
  }

  public unlock(): void {
    if (this.disposed) return;

    if (!this.ctx) {
      const AudioCtx = window.AudioContext;
      if (!AudioCtx) return;

      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.72;
      this.masterGain.connect(this.ctx.destination);

      this.noiseBuffer = this.createNoiseBuffer(this.ctx, 2.0);
      this.startAmbientWind(this.ctx, this.masterGain, this.noiseBuffer);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().then(() => {
        this.unlocked = this.ctx?.state === 'running';
      });
    } else {
      this.unlocked = this.ctx.state === 'running';
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.72, this.ctx.currentTime, 0.03);
    }
  }

  public toggleMute(): boolean {
    this.unlock();
    this.setMuted(!this.muted);
    return this.muted;
  }

  public updateListener(camera: Camera, flightSpeed: number): void {
    if (!this.ctx || !this.unlocked || this.disposed) return;

    const now = this.ctx.currentTime;
    const listener = this.ctx.listener;

    camera.getWorldPosition(this.tmpPos);
    camera.getWorldDirection(this.tmpForward);
    this.tmpUp.set(0, 1, 0).applyQuaternion(camera.quaternion).normalize();

    if (listener.positionX) {
      listener.positionX.setTargetAtTime(this.tmpPos.x, now, 0.02);
      listener.positionY.setTargetAtTime(this.tmpPos.y, now, 0.02);
      listener.positionZ.setTargetAtTime(this.tmpPos.z, now, 0.02);
      listener.forwardX.setTargetAtTime(this.tmpForward.x, now, 0.02);
      listener.forwardY.setTargetAtTime(this.tmpForward.y, now, 0.02);
      listener.forwardZ.setTargetAtTime(this.tmpForward.z, now, 0.02);
      listener.upX.setTargetAtTime(this.tmpUp.x, now, 0.02);
      listener.upY.setTargetAtTime(this.tmpUp.y, now, 0.02);
      listener.upZ.setTargetAtTime(this.tmpUp.z, now, 0.02);
    }

    if (this.windGain && this.windFilter) {
      const normalizedSpeed = Math.min(1, flightSpeed / 36);
      const targetGain = this.muted ? 0 : 0.035 + normalizedSpeed * 0.085;
      const targetFreq = 260 + normalizedSpeed * 980;
      this.windGain.gain.setTargetAtTime(targetGain, now, 0.08);
      this.windFilter.frequency.setTargetAtTime(targetFreq, now, 0.08);
    }
  }

  public playShockwave(pos: Vector3, element: ElementType): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;

    const now = this.ctx.currentTime;
    const panner = this.createSpatialPanner(this.ctx, pos);
    panner.connect(this.masterGain);

    // 1. Sub-bass impact drop
    const subOsc = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    subOsc.type = 'sine';
    const startPitch = element === 'Thunder' ? 165 : element === 'Dark' ? 92 : 128;
    subOsc.frequency.setValueAtTime(startPitch, now);
    subOsc.frequency.exponentialRampToValueAtTime(34, now + 0.45);
    subGain.gain.setValueAtTime(0.65, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.52);
    subOsc.connect(subGain).connect(panner);
    subOsc.start(now);
    subOsc.stop(now + 0.55);

    // 2. Filtered blast noise burst
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = element === 'Thunder' ? 'bandpass' : 'lowpass';
    filter.frequency.setValueAtTime(element === 'Thunder' ? 2400 : 1200, now);
    filter.frequency.exponentialRampToValueAtTime(180, now + 0.42);
    filter.Q.value = element === 'Thunder' ? 2.4 : 1.1;

    const noiseGain = this.ctx.createGain();
    noiseGain.gain.setValueAtTime(0.45, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
    noise.connect(filter).connect(noiseGain).connect(panner);
    noise.start(now);
    noise.stop(now + 0.48);

    // 3. Elemental harmonic accent
    const accent = this.ctx.createOscillator();
    const accentGain = this.ctx.createGain();
    accent.type = element === 'Thunder' ? 'sawtooth' : element === 'Dark' ? 'triangle' : 'square';
    const accentFreq = element === 'Thunder' ? 920 : element === 'Dark' ? 260 : 520;
    accent.frequency.setValueAtTime(accentFreq, now);
    accent.frequency.exponentialRampToValueAtTime(accentFreq * 0.32, now + 0.28);
    accentGain.gain.setValueAtTime(0.14, now);
    accentGain.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    accent.connect(accentGain).connect(panner);
    accent.start(now);
    accent.stop(now + 0.32);

    this.triggerHaptics([40, 20, 60]);
  }

  public playChronoRewind(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;

    const now = this.ctx.currentTime;
    const duration = 0.9;

    // Blueprint spec: harmonic pitch ramp 220Hz -> 880Hz + filtered noise
    const carrier = this.ctx.createOscillator();
    const fifth = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();

    carrier.type = 'sine';
    fifth.type = 'triangle';
    carrier.frequency.setValueAtTime(220, now);
    carrier.frequency.exponentialRampToValueAtTime(880, now + duration);
    fifth.frequency.setValueAtTime(330, now);
    fifth.frequency.exponentialRampToValueAtTime(1320, now + duration);

    oscGain.gain.setValueAtTime(0.001, now);
    oscGain.gain.linearRampToValueAtTime(0.24, now + 0.14);
    oscGain.gain.setValueAtTime(0.22, now + duration - 0.12);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    carrier.connect(oscGain);
    fifth.connect(oscGain);
    oscGain.connect(this.masterGain);

    carrier.start(now);
    fifth.start(now);
    carrier.stop(now + duration + 0.02);
    fifth.stop(now + duration + 0.02);

    // Rising reverse-shimmer filtered noise
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 3.2;
    bp.frequency.setValueAtTime(320, now);
    bp.frequency.exponentialRampToValueAtTime(3200, now + duration);

    const nGain = this.ctx.createGain();
    nGain.gain.setValueAtTime(0.001, now);
    nGain.gain.linearRampToValueAtTime(0.18, now + duration * 0.72);
    nGain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    noise.connect(bp).connect(nGain).connect(this.masterGain);
    noise.start(now);
    noise.stop(now + duration + 0.02);

    this.triggerHaptics([20, 30, 20, 30, 50]);
  }

  public playDash(pos: Vector3): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;

    const now = this.ctx.currentTime;
    const panner = this.createSpatialPanner(this.ctx, pos);
    panner.connect(this.masterGain);

    const noise = this.ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.6;
    filter.frequency.setValueAtTime(480, now);
    filter.frequency.exponentialRampToValueAtTime(1850, now + 0.14);
    filter.frequency.exponentialRampToValueAtTime(380, now + 0.28);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.24, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

    noise.connect(filter).connect(gain).connect(panner);
    noise.start(now);
    noise.stop(now + 0.3);
  }

  public playBarrierContact(pos: Vector3): void {
    if (!this.ctx || !this.masterGain || this.muted || !this.unlocked) return;
    const now = this.ctx.currentTime;
    if (now - this.lastBarrierPing < 0.35) return;
    this.lastBarrierPing = now;

    const panner = this.createSpatialPanner(this.ctx, pos);
    panner.connect(this.masterGain);

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.22);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(gain).connect(panner);
    osc.start(now);
    osc.stop(now + 0.25);

    this.triggerHaptics([18]);
  }

  public playLockToggle(locked: boolean): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(locked ? 540 : 480, now);
    osc.frequency.exponentialRampToValueAtTime(locked ? 860 : 300, now + 0.11);
    gain.gain.setValueAtTime(0.12, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  public playOrbPickup(pos: Vector3, synchroEnergy: number): void {
    if (!this.ctx || !this.masterGain || this.muted || !this.unlocked) return;
    const now = this.ctx.currentTime;
    const panner = this.createSpatialPanner(this.ctx, pos);
    panner.connect(this.masterGain);

    const baseFreq = 580 + (synchroEnergy / 100) * 440;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.45, now + 0.14);
    gain.gain.setValueAtTime(0.11, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(gain).connect(panner);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  public playVortexPulse(pos: Vector3, isBlackHole: boolean): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const panner = this.createSpatialPanner(this.ctx, pos);
    panner.connect(this.masterGain);

    const dur = isBlackHole ? 1.55 : 1.7;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = isBlackHole ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(isBlackHole ? 140 : 280, now);
    osc.frequency.exponentialRampToValueAtTime(isBlackHole ? 42 : 760, now + dur);

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = isBlackHole ? 420 : 1200;

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.18);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    osc.connect(filter).connect(gain).connect(panner);
    osc.start(now);
    osc.stop(now + dur + 0.03);
    this.triggerHaptics([30, 40, 30]);
  }

  public playWarpEvolution(pos: Vector3): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const panner = this.createSpatialPanner(this.ctx, pos);
    panner.connect(this.masterGain);

    // Rising crystalline digital arpeggio chord for Mid-Air Warp Evolution
    const notes = [330, 440, 554.37, 659.25, 880];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const start = now + idx * 0.095;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(freq, start);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.12, start + 0.32);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.14, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.38);
      osc.connect(gain).connect(panner);
      osc.start(start);
      osc.stop(start + 0.4);
    });
    this.triggerHaptics([25, 25, 45]);
  }

  public triggerHaptics(pattern: number[]): void {
    if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
    const ua = (navigator as Navigator & { userActivation?: { hasBeenActive?: boolean } }).userActivation;
    if (ua && !ua.hasBeenActive) return;
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore haptics errors on unsupported devices
    }
  }

  public dispose(): void {
    this.disposed = true;
    try {
      this.windSource?.stop();
    } catch {
      // Already stopped
    }
    this.windSource?.disconnect();
    this.windFilter?.disconnect();
    this.windGain?.disconnect();
    this.masterGain?.disconnect();

    if (this.ctx && this.ctx.state !== 'closed') {
      void this.ctx.close();
    }
    this.ctx = null;
    this.masterGain = null;
    this.noiseBuffer = null;
    this.windSource = null;
    this.windFilter = null;
    this.windGain = null;
    this.unlocked = false;
  }

  private createSpatialPanner(ctx: AudioContext, pos: Vector3): PannerNode {
    const panner = ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = 10;
    panner.maxDistance = 240;
    panner.rolloffFactor = 1.15;
    panner.positionX.value = pos.x;
    panner.positionY.value = pos.y;
    panner.positionZ.value = pos.z;
    return panner;
  }

  private createNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      data[i] = (b0 + b1 + b2 + white * 0.1848) * 0.14;
    }
    return buffer;
  }

  private startAmbientWind(
    ctx: AudioContext,
    master: GainNode,
    buffer: AudioBuffer,
  ): void {
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 340;
    filter.Q.value = 0.85;

    const gain = ctx.createGain();
    gain.gain.value = 0.035;

    source.connect(filter).connect(gain).connect(master);
    source.start();

    this.windSource = source;
    this.windFilter = filter;
    this.windGain = gain;
  }
}
