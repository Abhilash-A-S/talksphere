import { afterEach, expect, it, vi } from 'vitest';
import { Sounds } from './sounds';

afterEach(() => {
  localStorage.removeItem('talksphere-muted-sounds');
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('prioritizes ringtones over discovery and stops the search cadence when muted or cancelled', async () => {
  vi.useFakeTimers();
  const played: number[] = [];
  const silence = vi.fn();
  const gain = { setValueAtTime: vi.fn(), exponentialRampToValueAtTime: vi.fn() };
  vi.stubGlobal('AudioContext', class {
    state = 'running';
    currentTime = 0;
    createGain() { return { gain, connect: vi.fn(), disconnect: vi.fn() }; }
    createOscillator() {
      const frequency = { value: 0 };
      return {
        frequency, connect: vi.fn(), disconnect: vi.fn(),
        start: () => played.push(frequency.value), stop: silence,
      };
    }
  });

  const sounds = new Sounds();
  await sounds.unlock();
  sounds.setSearching(true);
  expect(played).toEqual([390, 495]);
  sounds.setRing('ringtone');
  expect(played.slice(-2)).toEqual([540, 690]);
  sounds.matchFound();
  expect(played).not.toContain(620);
  sounds.setSearching(false);
  sounds.setRing(null);
  vi.advanceTimersByTime(10_000);
  expect(played).toHaveLength(4);

  sounds.setSearching(true);
  sounds.toggle();
  sounds.matchFound();
  sounds.friendRequestSent();
  sounds.messageSent();
  vi.advanceTimersByTime(10_000);
  expect(played).toHaveLength(6);
  expect(silence).toHaveBeenCalled();
});
