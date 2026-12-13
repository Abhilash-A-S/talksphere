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
    expect(host.querySelector('.audio-action')?.textContent).toContain('Audio call');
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

  it('places incoming and outgoing guest messages on opposite sides and exposes safety controls in the menu', () => {
    TestBed.configureTestingModule({ imports: [ChatComponent], providers: [WorkspaceState, provideHttpClient()] });
    const fixture = TestBed.createComponent(ChatComponent);
    const state = TestBed.inject(WorkspaceState);
    fixture.componentRef.setInput('actor', 'me');
    fixture.componentRef.setInput('member', false);
    state.current.set({ id: 'room', peer: 'peer', name: 'Mira', guest: true });
    state.messages.set([
      { id: 'one', roomId: 'room', senderId: 'peer', text: 'Hi there', createdAt: '2026-12-13T10:00:00Z' },
      { id: 'two', roomId: 'room', senderId: 'me', text: 'Hello Mira', createdAt: '2026-12-13T10:01:00Z' },
    ]);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('.guest-identity')?.textContent).toContain('Temporary chat');
    expect(host.querySelector('.guest-messages .mine')?.textContent).toContain('Hello Mira');
    expect(host.querySelector('.guest-messages li:not(.mine)')?.textContent).toContain('Hi there');
    expect(host.querySelector('.options-popover')).toBeNull();
    host.querySelector<HTMLButtonElement>('[aria-label="Chat options"]')!.click();
    fixture.detectChanges();
    expect(host.querySelector('.options-popover')?.textContent).toContain('Report');
    expect(host.querySelector('.options-popover')?.textContent).toContain('Block');
  });
});
