import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { expect, it, vi } from 'vitest';
import { Api } from '../../core/api';
import { WorkspaceState } from '../../workspace/workspace-state';
import { FriendsComponent } from './friends.component';

it('shows the correct request actions and opens the accepted friend’s existing conversation', async () => {
  TestBed.configureTestingModule({ imports: [FriendsComponent], providers: [WorkspaceState, provideHttpClient()] });
  const contacts = [
    { peer: 'neha', name: 'Neha Menon', accepted: false, incoming: true, conversationId: 'neha-chat' },
    { peer: 'mira', name: 'Mira Hale', accepted: false, incoming: false, conversationId: 'mira-chat' },
    { peer: 'aarav', name: 'Aarav Shah', accepted: true, incoming: false, conversationId: 'aarav-chat' },
  ];
  const api = vi.spyOn(TestBed.inject(Api), 'request').mockImplementation(async <T>(path: string) =>
    (path === 'friends' ? contacts : null) as T,
  );
  const fixture = TestBed.createComponent(FriendsComponent);
  const opened = vi.fn();
  fixture.componentInstance.opened.subscribe(opened);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();

  const host = fixture.nativeElement as HTMLElement;
  const row = (name: string) => Array.from(host.querySelectorAll('.contact')).find(el => el.textContent?.includes(name))!;
  const actions = (el: Element) => Array.from(el.querySelectorAll('button')).map(btn => btn.textContent?.trim());
  expect(actions(row('Neha Menon'))).toEqual(['Accept', 'Decline']);
  expect(actions(row('Mira Hale'))).toEqual(['Cancel request']);
  row('Aarav Shah').querySelector<HTMLButtonElement>('button')!.click();
  expect(opened).toHaveBeenCalledWith({ id: 'aarav-chat', name: 'Aarav Shah', peer: 'aarav', avatarUrl: undefined });
  row('Neha Menon').querySelector<HTMLButtonElement>('button')!.click();
  await fixture.whenStable();
  expect(api).toHaveBeenCalledWith('friends/neha', 'PATCH');
});
