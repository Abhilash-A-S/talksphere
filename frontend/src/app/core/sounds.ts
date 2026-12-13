import { Injectable, signal } from '@angular/core';

type Ring = 'ringback' | 'ringtone';

@Injectable({ providedIn: 'root' })
export class Sounds {
  readonly muted = signal(this.savedPreference());
  private context?: AudioContext;
  private ring: Ring | null = null;
  private cadence?: ReturnType<typeof setInterval>;
  private ringingNotes = new Set<OscillatorNode>();
  private lastMessage = 0;

  async unlock() {
    if (this.muted() || typeof AudioContext === 'undefined') return;
    try {
      this.context ??= new AudioContext();
      if (this.context.state === 'suspended') await this.context.resume();
      this.startCadence();
    } catch {
      // Audio permission is independent of the call and message UI.
    }
  }

  toggle() {
    this.muted.update(value => !value);
    try { localStorage.setItem('talksphere-muted-sounds', String(this.muted())); } catch { /* storage is optional */ }
    if (this.muted()) this.stopCadence();
    else void this.unlock();
  }

  setRing(ring: Ring | null) {
    if (this.ring === ring) return;
    this.stopCadence();
    this.ring = ring;
    this.startCadence();
  }

  message() {
    if (this.ring || Date.now() - this.lastMessage < 350) return;
    this.lastMessage = Date.now();
    this.note(720, 0, .1, .07);
    this.note(920, .087, .13, .05);
  }

  private startCadence() {
    if (!this.ring || this.cadence !== undefined || this.muted() || this.context?.state !== 'running') return;
    const play = () => {
      if (this.ring === 'ringback') {
        this.note(440, 0, .48, .065, true);
        this.note(480, 0, .48, .04, true);
      } else {
        this.note(540, 0, .23, .095, true);
        this.note(690, .25, .3, .085, true);
      }
    };
    play();
    this.cadence = setInterval(play, this.ring === 'ringback' ? 2600 : 1850);
  }

  private stopCadence() {
    clearInterval(this.cadence);
    this.cadence = undefined;
    for (const note of this.ringingNotes) {
      try { note.stop(); } catch { /* already ended */ }
    }
    this.ringingNotes.clear();
  }

  private note(frequency: number, delay: number, duration: number, volume: number, ring = false) {
    const context = this.context;
    if (this.muted() || context?.state !== 'running') return;
    const start = context.currentTime + delay;
    const osc = context.createOscillator();
    const gain = context.createGain();
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(.001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + .02);
    gain.gain.exponentialRampToValueAtTime(.001, start + duration);
    osc.connect(gain);
    gain.connect(context.destination);
    if (ring) this.ringingNotes.add(osc);
    osc.onended = () => { this.ringingNotes.delete(osc); osc.disconnect(); gain.disconnect(); };
    osc.start(start);
    osc.stop(start + duration);
  }

  private savedPreference() {
    try { return localStorage.getItem('talksphere-muted-sounds') === 'true'; }
    catch { return false; }
  }
}
