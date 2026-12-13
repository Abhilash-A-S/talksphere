import { inject, Injectable } from '@angular/core';
import { Api } from '../../core/api';
import type { Profile } from '../../core/models';

import { AvatarCatalog, type PresetAvatar } from '../../shared/avatar-options/avatar-catalog';
export type PictureChoice = { file: File } | { preset: PresetAvatar };

export const acceptedPhotos = ['image/jpeg', 'image/png', 'image/webp'];

@Injectable({ providedIn: 'root' })
export class ProfilePictureService {
  private readonly api = inject(Api);

  private readonly catalog = inject(AvatarCatalog);

  options() { return this.catalog.options(); }

  validate(file: File) {
    if (!acceptedPhotos.includes(file.type) || file.size > 1_048_576 || !file.size) {
      throw new Error('Choose a JPEG, PNG or WebP photo up to 1 MB.');
    }
  }

  async save(choice: PictureChoice) {
    if ('preset' in choice) return this.api.request<Profile>('profile/avatar', 'PUT', { preset: choice.preset.id });
    this.validate(choice.file);
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(',')[1]);
      reader.onerror = () => reject(new Error('Could not read the photo.'));
      reader.readAsDataURL(choice.file);
    });
    return this.api.request<Profile>('profile/avatar', 'PUT', { base64 });
  }
}
