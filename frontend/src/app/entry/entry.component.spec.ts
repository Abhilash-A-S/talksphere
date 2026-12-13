import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { Api } from '../core/api';
import { EntryComponent } from './entry.component';

describe('guest entry', () => {
  it('requires the adult affirmation before calling the guest API', async () => {
    TestBed.configureTestingModule({ imports: [EntryComponent], providers: [provideRouter([]), provideHttpClient()] });
    const api = TestBed.inject(Api);
    vi.spyOn(api, 'restore').mockResolvedValue(null);
    const enter = vi.spyOn(api, 'enter').mockRejectedValue(new Error('Session creation failed'));
    const fixture = TestBed.createComponent(EntryComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector<HTMLButtonElement>('.guest-action')?.disabled).toBe(true);
    await fixture.componentInstance.guest();
    expect(enter).not.toHaveBeenCalled();
    host.querySelector('input')?.click();
    fixture.detectChanges();
    expect(host.querySelector<HTMLButtonElement>('.guest-action')?.disabled).toBe(false);
    await fixture.componentInstance.guest();
    expect(enter).toHaveBeenCalledWith('guest');
    expect(fixture.componentInstance.error()).toBe('Session creation failed');
  });
});

describe('landing controls', () => {
  it('opens the mobile navigation and closes it when a destination is chosen', async () => {
    TestBed.configureTestingModule({ imports: [EntryComponent], providers: [provideRouter([]), provideHttpClient()] });
    vi.spyOn(TestBed.inject(Api), 'restore').mockResolvedValue(null);
    const fixture = TestBed.createComponent(EntryComponent);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const menu = host.querySelector<HTMLButtonElement>('.menu')!;
    menu.click();
    fixture.detectChanges();
    expect(menu.getAttribute('aria-expanded')).toBe('true');
    host.querySelector<HTMLAnchorElement>('nav a')!.click();
    fixture.detectChanges();
    expect(menu.getAttribute('aria-expanded')).toBe('false');
  });

  it('links directly to OAuth when enabled and explains when it is unavailable', async () => {
    TestBed.configureTestingModule({ imports: [EntryComponent], providers: [provideRouter([]), provideHttpClient()] });
    const api = TestBed.inject(Api);
    vi.spyOn(api, 'restore').mockResolvedValue(null);
    const fixture = TestBed.createComponent(EntryComponent);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.busy()).toBe(false));
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.textContent).toContain('Google sign-in is unavailable');
    api.googleEnabled.set(true);
    fixture.detectChanges();
    expect(host.querySelector('.google-action')?.getAttribute('href')).toBe('/api/auth/google');
  });
});
