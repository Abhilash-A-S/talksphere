import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { Api } from '../core/api';
import { WorkspaceState } from '../workspace/workspace-state';
import { AccountComponent } from './account.component';

describe('AccountComponent', () => {
  it('offers acceptance for incoming requests only', async () => {
    TestBed.configureTestingModule({ imports: [AccountComponent], providers: [WorkspaceState, provideHttpClient()] });
    vi.spyOn(TestBed.inject(Api), 'request').mockImplementation(async <T>(path: string) => (
      path === 'friends' ? [
        { peer: 'incoming', name: 'Incoming Person', accepted: false, incoming: true },
        { peer: 'outgoing', name: 'Outgoing Person', accepted: false, incoming: false },
      ] : []
    ) as T);
    const fixture = TestBed.createComponent(AccountComponent);
    const refresh = vi.spyOn(fixture.componentInstance, 'refresh');
    fixture.detectChanges();
    await refresh.mock.results[0].value;
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    const accept = Array.from(host.querySelectorAll('button')).filter(button => button.textContent === 'Accept request');
    expect(accept).toHaveLength(1);
    expect(accept[0].parentElement?.textContent).toContain('Incoming Person');
  });
});
