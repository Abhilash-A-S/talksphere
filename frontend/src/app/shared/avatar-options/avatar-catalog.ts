import { Injectable, inject } from '@angular/core';
import { Api } from '../../core/api';

export type AvatarGroup = 'male' | 'female';
export type PresetAvatar = { id: string; label: string; url: string; group: AvatarGroup };

@Injectable({ providedIn: 'root' })
export class AvatarCatalog {
  private readonly api = inject(Api);

  options() {
    return this.api.request<PresetAvatar[]>('profile/avatars');
  }
}
