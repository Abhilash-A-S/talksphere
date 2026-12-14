import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, expect, it, vi } from 'vitest';
import { Api } from '../core/api';
import { WorkspaceComponent } from './workspace.component';
import { WorkspaceState } from './workspace-state';

describe('WorkspaceComponent', () => {
  it('keeps discovery behind the member age gate', async () => {
    TestBed.configureTestingModule({ imports: [WorkspaceComponent], providers: [provideRouter([]), provideHttpClient()] });
    const fixture = TestBed.createComponent(WorkspaceComponent);
    const api = TestBed.inject(Api);
    const session = { actor: 'member', kind: 'member' as const, adult: false };
    vi.spyOn(api, 'restore').mockImplementation(async () => { api.session.set(session); return session; });
    const install = vi.spyOn(fixture.debugElement.injector.get(WorkspaceState), 'enter').mockResolvedValue(undefined);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.textContent).toContain('Confirm your eligibility');
    expect(host.textContent).not.toContain('Find a match');
    expect(install).not.toHaveBeenCalled();
  });

  it('opens Discover after a member saves a picture and skips setup for an existing picture', async () => {
    TestBed.configureTestingModule({ imports: [WorkspaceComponent], providers: [provideRouter([]), provideHttpClient()] });
    const fixture = TestBed.createComponent(WorkspaceComponent);
    const api = TestBed.inject(Api);
    const session = { actor: 'member', kind: 'member' as const, adult: true };
    const profile = { id: session.actor, name: 'Taylor', gender: null, interests: [], avatarUrl: '/api/people/member/avatar', hasAvatar: false };
    vi.spyOn(api, 'restore').mockImplementation(async () => { api.session.set(session); return session; });
    const request = vi.spyOn(api, 'request').mockImplementation(async <T>(path: string) => (path === 'profile' ? profile : []) as T);
    const enter = vi.spyOn(fixture.debugElement.injector.get(WorkspaceState), 'enter').mockResolvedValue(undefined);
    fixture.detectChanges();
    await vi.waitFor(() => expect(fixture.componentInstance.loading()).toBe(false));
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.textContent).toContain('Set up your profile');
    expect(host.querySelector('app-discover')).toBeNull();
    expect(enter).not.toHaveBeenCalled();

    const saved = { ...profile, hasAvatar: true };
    await fixture.componentInstance.finishSetup(saved);
    fixture.detectChanges();
    expect(host.querySelector('app-discover')).not.toBeNull();
    expect(enter).toHaveBeenCalledWith(session);

    enter.mockClear();
    request.mockResolvedValue(saved);
    await fixture.componentInstance.load();
    fixture.detectChanges();
    expect(host.textContent).not.toContain('Set up your profile');
    expect(enter).toHaveBeenCalledWith(session);
  });
});
