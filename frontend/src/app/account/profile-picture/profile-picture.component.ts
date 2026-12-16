import { NgTemplateOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy, Component, ElementRef, OnDestroy, OnInit, computed, inject, input, output, signal, viewChild,
} from '@angular/core';
import { AvatarOptionsComponent } from '../../shared/avatar-options/avatar-options.component';
import type { PresetAvatar } from '../../shared/avatar-options/avatar-catalog';
import type { Profile } from '../../core/models';
import { acceptedPhotos, type PictureChoice, ProfilePictureService } from './profile-picture.service';

@Component({
  selector: 'app-profile-picture',
  imports: [AvatarOptionsComponent, NgTemplateOutlet],
  templateUrl: './profile-picture.component.html',
  styleUrl: './profile-picture.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProfilePictureComponent implements OnInit, OnDestroy {
  private readonly service = inject(ProfilePictureService);
  readonly profile = input.required<Profile>();
  readonly onboarding = input(false);
  readonly editing = signal(false);
  private readonly photoDialog = viewChild<ElementRef<HTMLDialogElement>>('photoDialog');
  readonly saved = output<Profile>();
  readonly accepted = acceptedPhotos.join(',');
  readonly choices = signal<PresetAvatar[]>([]);
  readonly choice = signal<PictureChoice | null>(null);
  readonly busy = signal(false);
  readonly loading = signal(false);
  readonly catalogError = signal(false);
  readonly error = signal('');
  private readonly photoUrl = signal('');
  private readonly revision = signal(0);
  readonly initials = computed(() => this.profile().name.trim().split(/\s+/).slice(0, 2)
    .map(part => Array.from(part)[0]?.toUpperCase()).join(''));
  readonly preview = computed(() => {
    const choice = this.choice();
    if (choice) return 'preset' in choice ? choice.preset.url : this.photoUrl();
    return this.profile().hasAvatar ? this.profile().avatarUrl + '?v=' + this.revision() : '';
  });

  ngOnInit() { if (this.onboarding()) void this.loadAvatars(); }
  ngOnDestroy() { this.releasePreview(); }

  edit() {
    this.editing.set(true);
    this.photoDialog()?.nativeElement.showModal();
    if (!this.choices().length) void this.loadAvatars();
  }

  cancelDialog(event: Event) {
    event.preventDefault();
    if (!this.busy()) this.cancel();
  }

  cancel() {
    this.photoDialog()?.nativeElement.close();
    this.editing.set(false);
    this.choice.set(null);
    this.error.set('');
    this.releasePreview();
  }

  async loadAvatars() {
    this.loading.set(true);
    this.catalogError.set(false);
    try { this.choices.set(await this.service.options()); }
    catch { this.catalogError.set(true); }
    finally { this.loading.set(false); }
  }

  photo(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file || this.busy()) return;
    this.error.set('');
    try {
      this.service.validate(file);
      this.releasePreview();
      this.photoUrl.set(URL.createObjectURL(file));
      this.choice.set({ file });
    } catch (error) {
      this.error.set((error as Error).message);
    }
  }

  select(preset: PresetAvatar) {
    this.releasePreview();
    this.error.set('');
    this.choice.set({ preset });
  }

  readonly selectedId = computed(() => {
    const choice = this.choice();
    return choice && 'preset' in choice ? choice.preset.id : undefined;
  });

  async save() {
    const choice = this.choice();
    if (!choice || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      const profile = await this.service.save(choice);
      this.revision.update(value => value + 1);
      this.saved.emit(profile);
      this.cancel();
    } catch (error) {
      this.error.set((error as Error).message);
    } finally {
      this.busy.set(false);
    }
  }

  private releasePreview() {
    const url = this.photoUrl();
    if (url) URL.revokeObjectURL(url);
    this.photoUrl.set('');
  }
}
