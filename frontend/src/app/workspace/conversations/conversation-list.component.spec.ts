import { TestBed } from '@angular/core/testing';
import { expect, it, vi } from 'vitest';
import { ConversationListComponent } from './conversation-list.component';

it('shows the saved preview, identifies the active room, and opens the selected conversation', () => {
  const fixture = TestBed.createComponent(ConversationListComponent);
  const updated = '2026-12-13T10:00:00Z';
  const room = {
    id: 'conversation', peer: 'peer', name: 'Mira Lee', avatarUrl: '/api/people/peer/avatar',
    lastMessage: { senderId: 'me', text: 'See you later', createdAt: updated },
  };
  fixture.componentRef.setInput('rooms', [room, { id: 'empty', peer: 'other', name: 'Alex' }]);
  fixture.componentRef.setInput('actor', 'me');
  fixture.componentRef.setInput('activeId', room.id);
  const opened = vi.fn();
  fixture.componentInstance.opened.subscribe(opened);
  fixture.detectChanges();
  const host = fixture.nativeElement as HTMLElement;
  const current = host.querySelector<HTMLButtonElement>('button[aria-current=true]')!;
  expect(current.textContent).toContain('You: See you later');
  expect(current.querySelector('time')?.dateTime).toBe(updated);
  expect(current.querySelector('img')?.getAttribute('src')).toBe(room.avatarUrl);
  expect(host.textContent).toContain('No messages yet');
  current.click();
  expect(opened).toHaveBeenCalledWith(room);
});
