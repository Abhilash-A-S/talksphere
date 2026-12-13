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
});
