import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { WorkspaceState } from '../workspace/workspace-state';
import { ChatComponent } from './chat.component';

describe('ChatComponent', () => {
  it('clears a previous room’s draft and offers guests audio only', () => {
    TestBed.configureTestingModule({ imports: [ChatComponent], providers: [WorkspaceState, provideHttpClient()] });
    const fixture = TestBed.createComponent(ChatComponent);
    const state = TestBed.inject(WorkspaceState);
    fixture.componentRef.setInput('actor', 'me');
    fixture.componentRef.setInput('member', false);
    state.current.set({ id: 'one', peer: 'peer', name: 'Guest', guest: true });
    fixture.detectChanges();
    fixture.componentInstance.draft = 'private draft';
    state.current.set({ id: 'two', peer: 'somebody else', name: 'Guest', guest: true });
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    expect(fixture.componentInstance.draft).toBe('');
    expect(host.textContent).toContain('Request audio call');
    expect(host.textContent).not.toContain('Request video call');
  });

  it('keeps a message draft when the send fails', async () => {
    TestBed.configureTestingModule({ imports: [ChatComponent], providers: [WorkspaceState, provideHttpClient()] });
    const fixture = TestBed.createComponent(ChatComponent);
    const state = TestBed.inject(WorkspaceState);
    fixture.componentRef.setInput('actor', 'me');
    fixture.componentRef.setInput('member', false);
    const room = { id: 'one', peer: 'peer', name: 'Guest', guest: true };
    state.current.set(room);
    fixture.detectChanges();
    const send = vi.spyOn(state, 'send').mockRejectedValue(new Error('Offline'));
    fixture.componentInstance.draft = ' try again ';
    await fixture.componentInstance.send();
    expect(send).toHaveBeenCalledWith(room, 'try again');
    expect(fixture.componentInstance.draft).toBe(' try again ');
  });
});
