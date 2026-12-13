import { ChangeDetectionStrategy, Component, effect, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { genders, splitInterests, type Friend, type Gender, type Notice, type Profile } from '../core/models';
import { WorkspaceState } from '../workspace/workspace-state';

@Component({
  selector: 'app-account', imports: [FormsModule, DatePipe], templateUrl: './account.component.html',
  styleUrl: './account.component.scss', changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AccountComponent {
  readonly section = input<'all' | 'friends' | 'activity' | 'profile'>('all');
  readonly state = inject(WorkspaceState);
  readonly genders = genders;
  readonly friends = signal<Friend[]>([]);
  readonly notices = signal<Notice[]>([]);
  readonly blocks = signal<{ peer: string; name: string }[]>([]);
  readonly avatarVersion = signal(0);
  readonly saving = signal(false);
  name = '';
  gender: Gender | null = null;
  interests = '';

  constructor() {
    effect(() => {
      const profile = this.state.profile();
      if (!profile) return;
      this.name = profile.name;
      this.gender = profile.gender;
      this.interests = profile.interests.join(', ');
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

  async avatar(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    await this.state.run(async () => {
      if (file.size > 1_048_576) throw new Error('Choose an image under 1 MB.');
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(',')[1]);
        reader.onerror = () => reject(new Error('Could not read the image.'));
        reader.readAsDataURL(file);
      });
      await this.state.api.request('profile/avatar', 'PUT', { base64 });
      this.avatarVersion.update(value => value + 1);
      this.state.notice.set('Profile photo saved.');
    });
  }

  async update(path: string, method: 'PATCH' | 'DELETE') {
    await this.state.run(async () => {
      await this.state.api.request(path, method);
      await Promise.all([this.refresh(), this.state.refreshRooms()]);
    });
  }
}
