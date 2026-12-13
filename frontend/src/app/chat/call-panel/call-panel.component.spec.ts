import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { expect, it, vi } from 'vitest';
import { WorkspaceState } from '../../workspace/workspace-state';
import { CallPanelComponent } from './call-panel.component';

it('requires the recipient to accept an incoming call and keeps video controls out of guest audio', async () => {
  TestBed.configureTestingModule({ imports: [CallPanelComponent], providers: [WorkspaceState, provideHttpClient()] });
  const media = TestBed.inject(WorkspaceState).media;
  const fixture = TestBed.createComponent(CallPanelComponent);
  fixture.componentRef.setInput('actor', 'guest-a');
  fixture.componentRef.setInput('partner', 'Mira');
  const call = { id: 'call', roomId: 'room', from: 'guest-b', to: 'guest-a', kind: 'audio' as const, canVideo: false };
  const respond = vi.spyOn(media, 'respond').mockResolvedValue(undefined);
  media.incoming.set(call);
  fixture.detectChanges();
  const host = fixture.nativeElement as HTMLElement;
  expect(host.querySelector('h2')?.textContent).toBe('Incoming audio call');
  expect(host.querySelector('video')).toBeNull();
  expect(respond).not.toHaveBeenCalled();
  host.querySelector<HTMLButtonElement>('button.accept')!.click();
  await fixture.whenStable();
  expect(respond).toHaveBeenCalledWith(true);

  media.incoming.set(null);
  media.call.set(call);
  media.phase.set('connected');
  fixture.detectChanges();
  expect(host.textContent).toContain('Connected');
  expect(host.textContent).not.toContain('Request video');
  expect(host.textContent).toContain('End call');
});
