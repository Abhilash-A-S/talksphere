import { ChangeDetectionStrategy, Component, computed, effect, inject, output, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import type { Friend, Room } from '../../core/models';
import { WorkspaceState } from '../../workspace/workspace-state';

type Action = 'accept' | 'decline' | 'cancel' | 'remove';
const feedback: Record<Action, string> = {
  accept: 'Friend request accepted.',
  decline: 'Friend request declined.',
  cancel: 'Friend request cancelled.',
  remove: 'Friend removed.',
};

@Component({
  selector: 'app-friends',
  imports: [NgTemplateOutlet],
  templateUrl: './friends.component.html',
  styleUrl: './friends.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FriendsComponent {
  private readonly state = inject(WorkspaceState);
  readonly opened = output<Room>();
  readonly contacts = signal<Friend[]>([]);
  readonly loading = signal(true);
  readonly loadError = signal('');
  readonly actionError = signal('');
  readonly notice = signal('');
  readonly pending = signal<string | null>(null);
  readonly removing = signal<string | null>(null);
  readonly requests = computed(() => this.contacts().filter(friend => !friend.accepted));
  readonly friends = computed(() => this.contacts().filter(friend => friend.accepted));
  private refreshVersion = 0;

  constructor() {
    effect(() => {
      this.state.friendsChanged();
      void this.refresh();
    });
  }

  async refresh() {
    const version = ++this.refreshVersion;
    this.loadError.set('');
    try {
      const contacts = await this.state.api.request<Friend[]>('friends');
      if (version !== this.refreshVersion) return;
      this.contacts.set(contacts);
      if (!contacts.some(friend => friend.accepted && friend.peer === this.removing())) this.removing.set(null);
    } catch (error) {
      if (version === this.refreshVersion) this.loadError.set((error as Error).message);
    } finally {
      if (version === this.refreshVersion) this.loading.set(false);
    }
  }

  open(friend: Friend) {
    if (!friend.accepted) return;
    this.opened.emit({ id: friend.conversationId, name: friend.name, peer: friend.peer, avatarUrl: friend.avatarUrl });
  }

  async update(friend: Friend, action: Action) {
    if (this.pending()) return;
    this.pending.set(friend.peer);
    this.notice.set('');
    this.actionError.set('');
    const path = 'friends/' + friend.peer;
    try {
      if (action === 'accept') await this.state.api.request(path, 'PATCH');
      else await this.state.api.request(path + '?action=' + action, 'DELETE');
      this.removing.set(null);
      this.notice.set(feedback[action]);
    } catch (error) {
      this.actionError.set((error as Error).message);
    } finally {
      await this.refresh();
      this.pending.set(null);
    }
  }

  initials(name: string) {
    return name.trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]?.toLocaleUpperCase()).join('');
  }
}
