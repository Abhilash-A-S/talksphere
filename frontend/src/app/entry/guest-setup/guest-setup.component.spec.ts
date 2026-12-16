import { provideHttpClient } from '@angular/common/http';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it, vi } from 'vitest';
import { Api } from '../../core/api';
import { AvatarCatalog } from '../../shared/avatar-options/avatar-catalog';
import { GuestSetupComponent } from './guest-setup.component';

describe('GuestSetupComponent', () => {
  it('requires the nickname and date, then displays age rejection without navigating', async () => {
    TestBed.configureTestingModule({ imports: [GuestSetupComponent], providers: [provideHttpClient()] });
    const avatars = [
      { id: 'moon', label: 'Arjun', group: 'male' as const, url: '/api/profile/avatars/moon' },
      { id: 'wave', label: 'Rohan', group: 'male' as const, url: '/api/profile/avatars/wave' },
    ];
    vi.spyOn(TestBed.inject(AvatarCatalog), 'options').mockResolvedValue(avatars);
    const fixture = TestBed.createComponent(GuestSetupComponent);
    const createGuest = vi.spyOn(TestBed.inject(Api), 'createGuest')
      .mockRejectedValue(new Error('TalkSphere is for adults aged 18 and older.'));
    const joined = vi.fn();
    fixture.componentInstance.joined.subscribe(joined);
    fixture.detectChanges();
    await fixture.whenStable();

    const host = fixture.nativeElement as HTMLElement;
    const form = host.querySelector('form')!;
    const submit = () => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    submit();
    expect(createGuest).not.toHaveBeenCalled();
    const fill = (name: string, value: string) => {
      const input = form.querySelector<HTMLInputElement>('[name="' + name + '"]')!;
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    await fixture.componentInstance.loadAvatars();
    fixture.detectChanges();
    form.querySelector<HTMLInputElement>('[aria-label="Rohan"]')!.click();
    fill('nickname', 'Alex');
    fill('dateOfBirth', '2026-01-01');
    submit();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(createGuest).toHaveBeenCalledWith({ nickname: 'Alex', gender: null, dateOfBirth: '2026-01-01', avatar: 'wave' });
    expect(host.querySelector('[role=alert]')?.textContent).toContain('18 and older');
    expect(joined).not.toHaveBeenCalled();
  });
});
