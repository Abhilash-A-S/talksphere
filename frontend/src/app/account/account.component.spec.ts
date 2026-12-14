import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { expect, it, vi } from 'vitest';
import { Api } from '../core/api';
import { WorkspaceState } from '../workspace/workspace-state';
import { AccountComponent } from './account.component';

it('marks notifications as read from Activity', async () => {
  TestBed.configureTestingModule({ imports: [AccountComponent], providers: [WorkspaceState, provideHttpClient()] });
  const notice = { id: 'notice', text: 'New message', createdAt: '2026-12-13T14:00:00Z', readAt: null };
  let read = false;
  const request = vi.spyOn(TestBed.inject(Api), 'request').mockImplementation(async <T>(path: string, method?: string) => {
    if (path === 'notifications' && method === 'PATCH') read = true;
    return (path === 'notifications' ? [{ ...notice, readAt: read ? notice.createdAt : null }] : []) as T;
  });
  const fixture = TestBed.createComponent(AccountComponent);
  fixture.componentRef.setInput('section', 'activity');
  fixture.detectChanges();
  await vi.waitFor(() => expect(fixture.componentInstance.notices()).toHaveLength(1));
  fixture.detectChanges();
  const host = fixture.nativeElement as HTMLElement;
  expect(host.textContent).toContain('Unread');
  host.querySelector<HTMLButtonElement>('button')!.click();
  await vi.waitFor(() => expect(fixture.componentInstance.notices()[0].readAt).toBe(notice.createdAt));
  fixture.detectChanges();
  expect(request).toHaveBeenCalledWith('notifications', 'PATCH');
  expect(host.textContent).not.toContain('Unread');
});
