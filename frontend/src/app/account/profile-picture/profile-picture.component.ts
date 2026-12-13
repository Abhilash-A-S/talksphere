import {
  ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, input, output, signal,
} from '@angular/core';
import { AvatarOptionsComponent } from '../../shared/avatar-options/avatar-options.component';
import type { PresetAvatar } from '../../shared/avatar-options/avatar-catalog';
import type { Profile } from '../../core/models';
import { acceptedPhotos, type PictureChoice, ProfilePictureService } from './profile-picture.service';

@Component({
  selector: 'app-profile-picture',
  imports: [AvatarOptionsComponent],
  templateUrl: './profile-picture.component.html',
  styleUrl: './profile-picture.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProfilePictureComponent implements OnInit, OnDestroy {
  private readonly service = inject(ProfilePictureService);
  readonly profile = input.required<Profile>();
  readonly onboarding = input(false);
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
  readonly preview = computed(() => {
    const choice = this.choice();
    if (choice) return 'preset' in choice ? choice.preset.url : this.photoUrl();
    return this.profile().hasAvatar ? this.profile().avatarUrl + '?v=' + this.revision() : '';
  });

  ngOnInit() { void this.loadAvatars(); }
  ngOnDestroy() { this.releasePreview(); }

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
      this.choice.set(null);
      this.releasePreview();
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
