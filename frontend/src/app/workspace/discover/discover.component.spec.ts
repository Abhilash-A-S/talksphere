import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { WorkspaceState } from '../workspace-state';
import { DiscoverComponent } from './discover.component';

describe('Discover', () => {
  it('uses the selected topic for shared-interest discovery and returns from the waiting state on cancel', async () => {
    TestBed.configureTestingModule({
      imports: [DiscoverComponent], providers: [WorkspaceState, provideHttpClient()],
    });
    const state = TestBed.inject(WorkspaceState);
    state.live.connected.set(true);
    const discover = vi.spyOn(state, 'discover').mockImplementation(async () => state.waiting.set(true));
    const cancel = vi.spyOn(state, 'cancel').mockImplementation(async () => state.waiting.set(false));
    const fixture = TestBed.createComponent(DiscoverComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;

    host.querySelector<HTMLButtonElement>('.topic')!.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(fixture.componentInstance.mode()).toBe('interests');
    host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    fixture.detectChanges();
    expect(discover).toHaveBeenCalledWith({ mode: 'interests', channel: 'text', interests: ['music'], preference: null });
    expect(host.querySelector('h1')?.textContent).toContain('Looking for someone');
    expect(host.querySelector('form')).toBeNull();

    host.querySelector<HTMLButtonElement>('.outline')!.click();
    await vi.waitFor(() => expect(fixture.componentInstance.cancelling()).toBe(false));
    fixture.detectChanges();
    expect(cancel).toHaveBeenCalled();
    expect(host.querySelector('h1')?.textContent).toContain('Find someone');
    expect(host.querySelector('.topic')?.getAttribute('aria-pressed')).toBe('true');
  });
});
