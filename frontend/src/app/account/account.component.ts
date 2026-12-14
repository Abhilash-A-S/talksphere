import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { genders, splitInterests, type Friend, type Gender, type Notice, type Profile } from '../core/models';
import { WorkspaceState } from '../workspace/workspace-state';
import { ProfilePictureComponent } from './profile-picture/profile-picture.component';

@Component({
  selector: 'app-account', imports: [FormsModule, DatePipe, ProfilePictureComponent], templateUrl: './account.component.html',
  styleUrl: './account.component.scss', changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AccountComponent {
  readonly section = input<'all' | 'friends' | 'activity' | 'profile'>('all');
  readonly state = inject(WorkspaceState);
  readonly genders = genders;
  readonly friends = signal<Friend[]>([]);
  readonly notices = signal<Notice[]>([]);
  readonly blocks = signal<{ peer: string; name: string }[]>([]);
  private readonly profileDetails = computed(() => {
    const profile = this.state.profile();
    return profile ? { name: profile.name, gender: profile.gender, interests: profile.interests.join(', ') } : null;
  }, { equal: (a, b) => a?.name === b?.name && a?.gender === b?.gender && a?.interests === b?.interests });
  readonly saving = signal(false);
  name = '';
  gender: Gender | null = null;
  interests = '';

  constructor() {
    effect(() => {
      const profile = this.profileDetails();
      if (!profile) return;
      this.name = profile.name;
      this.gender = profile.gender;
      this.interests = profile.interests;
    });
    effect(() => {
      this.state.accountChanged();
      void this.state.run(() => this.refresh());
    });
  }

  async refresh() {
    const [friends, notices, blocks] = await Promise.all([
      this.state.api.request<Friend[]>('friends'),
      this.state.api.request<Notice[]>('notifications'),
      this.state.api.request<{ peer: string; name: string }[]>('blocks'),
    ]);
    this.friends.set(friends);
    this.notices.set(notices);
    this.blocks.set(blocks);
  }

  async save() {
    if (this.saving()) return;
    this.saving.set(true);
    await this.state.run(async () => {
      const profile = await this.state.api.request<Profile>('profile', 'PATCH', {
        name: this.name, gender: this.gender, interests: splitInterests(this.interests),
      });
      this.state.profile.set(profile);
      this.state.notice.set('Profile saved.');
    });
    this.saving.set(false);
  }

  pictureSaved(profile: Profile) {
    this.state.profile.set(profile);
    this.state.notice.set('Profile picture saved.');
  }

  async update(path: string, method: 'PATCH' | 'DELETE') {
    await this.state.run(async () => {
      await this.state.api.request(path, method);
      await Promise.all([this.refresh(), this.state.refreshRooms()]);
    });
  }
}
