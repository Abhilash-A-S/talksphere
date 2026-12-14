import { ChangeDetectionStrategy, Component, ElementRef, inject, output, signal, viewChild } from '@angular/core';
import { FormsModule, type NgForm } from '@angular/forms';
import { Api } from '../../core/api';
import { AvatarCatalog, type PresetAvatar } from '../../shared/avatar-options/avatar-catalog';
import { AvatarOptionsComponent } from '../../shared/avatar-options/avatar-options.component';
import type { Gender } from '../../core/models';

@Component({
  selector: 'app-guest-setup',
  imports: [FormsModule, AvatarOptionsComponent],
  templateUrl: './guest-setup.component.html',
  styleUrl: './guest-setup.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GuestSetupComponent {
  readonly joined = output<void>();
  readonly busy = signal(false);
  readonly error = signal('');
  readonly options = signal<PresetAvatar[]>([]);
  readonly avatar = signal<string | undefined>(undefined);
  readonly avatarLoading = signal(false);
  readonly avatarUnavailable = signal(false);
  private readonly catalog = inject(AvatarCatalog);
  private readonly api = inject(Api);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  private readonly form = viewChild.required<NgForm>('setup');
  readonly genderOptions: { value: Gender; label: string }[] = [
    { value: 'female', label: 'Woman' },
    { value: 'male', label: 'Man' },
    { value: 'nonbinary', label: 'Nonbinary' },
    { value: 'other', label: 'Other' },
  ];

  open() {
    if (this.dialog().nativeElement.open) return;
    this.dialog().nativeElement.showModal();
    if (!this.options().length) void this.loadAvatars();
  }

  async loadAvatars() {
    if (this.avatarLoading()) return;
    this.avatarLoading.set(true);
    this.avatarUnavailable.set(false);
    try {
      const choices = await this.catalog.options();
      this.options.set(choices);
      this.avatar.set(choices[0]?.id);
    } catch {
      this.avatarUnavailable.set(true);
    } finally {
      this.avatarLoading.set(false);
    }
  }

  close() {
    if (!this.busy()) this.dialog().nativeElement.close();
  }

  cancel(event: Event) {
    if (this.busy()) event.preventDefault();
  }

  reset() {
    this.form().resetForm({ nickname: '', gender: null, dateOfBirth: '' });
    this.error.set('');
    this.avatar.set(this.options()[0]?.id);
  }

  async submit(form: NgForm) {
    if (!form.valid || this.busy()) return;
    const { nickname, gender, dateOfBirth } = form.value as {
      nickname: string; gender: Gender | null; dateOfBirth: string;
    };
    if (nickname.trim().length < 2) {
      this.error.set('Use at least two characters for your nickname.');
      return;
    }
    this.busy.set(true);
    this.error.set('');
    try {
      const avatar = this.avatar();
      await this.api.createGuest({ nickname: nickname.trim(), gender: gender ?? null, dateOfBirth, ...(avatar ? { avatar } : {}) });
    } catch (error) {
      this.error.set(error instanceof Error ? error.message : 'Guest entry failed. Try again.');
      return;
    } finally {
      this.busy.set(false);
    }
    this.reset();
    this.dialog().nativeElement.close();
    this.joined.emit();
  }
}
