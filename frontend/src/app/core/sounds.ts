import { Injectable, signal } from '@angular/core';

type Ring = 'ringback' | 'ringtone';
type Cadence = Ring | 'search';
type Note = [frequency: number, delay: number, duration: number, volume: number];

const patterns: Record<Cadence, { repeat: number; notes: Note[] }> = {
  ringback: { repeat: 2600, notes: [[440, 0, .48, .065], [480, 0, .48, .04]] },
  ringtone: { repeat: 1850, notes: [[540, 0, .23, .095], [690, .25, .3, .085]] },
  search: { repeat: 3800, notes: [[390, 0, .22, .065], [495, .16, .2, .048]] },
};

@Injectable({ providedIn: 'root' })
export class Sounds {
  readonly muted = signal(this.savedPreference());
  private context?: AudioContext;
  private ring: Ring | null = null;
  private searching = false;
  private activeCadence: Cadence | null = null;
  private timer?: ReturnType<typeof setInterval>;
  private readonly notes = new Set<OscillatorNode>();
  private readonly cadenceNotes = new Set<OscillatorNode>();
  private lastMessage = 0;

  async unlock() {
    if (this.muted() || typeof AudioContext === 'undefined') return;
    try {
      this.context ??= new AudioContext();
      if (this.context.state === 'suspended') await this.context.resume();
      this.syncCadence();
    } catch {
      // Audio permission is independent of chat and calls.
    }
  }

  toggle() {
    this.muted.update(value => !value);
    try { localStorage.setItem('talksphere-muted-sounds', String(this.muted())); } catch { /* storage is optional */ }
    if (this.muted()) {
      this.syncCadence();
      this.stopNotes(this.notes);
    } else {
      void this.unlock();
    }
  }

  setRing(ring: Ring | null) {
    this.ring = ring;
    this.syncCadence();
  }

  setSearching(searching: boolean) {
    this.searching = searching;
    this.syncCadence();
  }

  matchFound() {
    this.cue([[620, 0, .13, .045], [830, .12, .2, .042]]);
  }

  friendRequestSent() {
    this.cue([[520, 0, .16, .095], [695, .12, .23, .073]]);
  }

  messageSent() {
    this.cue([[570, 0, .075, .034]]);
  }

  message() {
    if (this.ring || Date.now() - this.lastMessage < 350) return;
    this.lastMessage = Date.now();
    this.cue([[720, 0, .1, .07], [920, .087, .13, .05]]);
  }

  private cue(notes: Note[]) {
    if (this.ring) return;
    for (const note of notes) this.play(note);
  }

  private syncCadence() {
    const next = !this.muted() && this.context?.state === 'running'
      ? this.ring ?? (this.searching ? 'search' : null)
      : null;
    if (next === this.activeCadence) return;
    clearInterval(this.timer);
    this.stopNotes(this.cadenceNotes);
    this.activeCadence = next;
    if (!next) return;
    const pattern = patterns[next];
    const repeat = () => {
      for (const note of pattern.notes) this.play(note, true);
    };
    repeat();
    this.timer = setInterval(repeat, pattern.repeat);
  }

  private stopNotes(notes: Set<OscillatorNode>) {
    for (const note of notes) {
      try { note.stop(); } catch { /* already ended */ }
    }
    notes.clear();
  }

  private play([frequency, delay, duration, volume]: Note, cadence = false) {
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
    this.notes.add(osc);
    if (cadence) this.cadenceNotes.add(osc);
    osc.onended = () => {
      this.notes.delete(osc);
      this.cadenceNotes.delete(osc);
      osc.disconnect();
      gain.disconnect();
    };
    osc.start(start);
    osc.stop(start + duration);
  }

  private savedPreference() {
    try { return localStorage.getItem('talksphere-muted-sounds') === 'true'; }
    catch { return false; }
  }
}
