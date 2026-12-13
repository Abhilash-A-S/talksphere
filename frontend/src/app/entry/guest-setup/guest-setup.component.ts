import { ChangeDetectionStrategy, Component, ElementRef, inject, output, signal, viewChild } from '@angular/core';
import { FormsModule, type NgForm } from '@angular/forms';
import { Api } from '../../core/api';
import type { Gender } from '../../core/models';

@Component({
  selector: 'app-guest-setup',
  imports: [FormsModule],
  templateUrl: './guest-setup.component.html',
  styleUrl: './guest-setup.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GuestSetupComponent {
  readonly joined = output<void>();
  readonly busy = signal(false);
  readonly error = signal('');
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
    if (!this.dialog().nativeElement.open) this.dialog().nativeElement.showModal();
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
      await this.api.createGuest({ nickname: nickname.trim(), gender: gender ?? null, dateOfBirth });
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
