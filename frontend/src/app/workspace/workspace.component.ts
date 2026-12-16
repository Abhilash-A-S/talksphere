import { ChangeDetectionStrategy, Component, inject, OnDestroy, OnInit, signal, effect } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { NgTemplateOutlet } from '@angular/common';
import { FriendsComponent } from '../account/friends/friends.component';
import { AccountComponent } from '../account/account.component';
import { ChatComponent } from '../chat/chat.component';
import type { Profile, Room, Session } from '../core/models';
import { ProfilePictureComponent } from '../account/profile-picture/profile-picture.component';
import { DiscoverComponent } from './discover/discover.component';
import { ConversationListComponent } from './conversations/conversation-list.component';
import { WorkspaceState } from './workspace-state';

@Component({
  selector: 'app-workspace',
  host: {
    '(document:pointerdown)': 'state.sounds.unlock()',
    '(document:keydown)': 'state.sounds.unlock()',
  }, imports: [FormsModule, AccountComponent, ChatComponent, DiscoverComponent, NgTemplateOutlet, ProfilePictureComponent, ConversationListComponent, FriendsComponent],
  providers: [WorkspaceState], templateUrl: './workspace.component.html',
  styleUrl: './workspace.component.scss', changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WorkspaceComponent implements OnInit, OnDestroy {
  readonly state = inject(WorkspaceState);
  private readonly router = inject(Router);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly confirmed = signal(false);
  readonly section = signal<'discover' | 'chats' | 'friends' | 'activity' | 'profile'>('discover');
  readonly navigation = [
    { id: 'discover', label: 'Discover', path: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Zm6-2 4 4' },
    { id: 'chats', label: 'Chats', path: 'M20 11a8 8 0 0 1-8 8c-1.3 0-2.5-.3-3.5-.8L4 20l1.4-4.1A8 8 0 1 1 20 11Z' },
    { id: 'friends', label: 'Friends', path: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM3 20v-2c0-2 2-4 6-4s6 2 6 4v2m1-15a3 3 0 0 1 0 6m1 3c2.5.3 4 1.8 4 4v2' },
    { id: 'activity', label: 'Activity', path: 'M6 10a6 6 0 0 1 12 0c0 5 2 6 2 7H4c0-1 2-2 2-7Zm4 10c.4 1 1 1.5 2 1.5s1.6-.5 2-1.5' },
    { id: 'profile', label: 'Profile', path: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21v-1c0-3 3.4-5 8-5s8 2 8 5v1' },
  ] as const;

  constructor() {
    effect(() => {
      if (!this.loading() && !this.state.api.session() && !this.state.error()) void this.router.navigateByUrl('/');
    });
    effect(() => {
      if (this.state.current()) this.section.set('chats');
    });
    effect(() => {
      const pending = this.state.media.incoming() ?? this.state.media.call();
      if (!pending) return;
      this.section.set('chats');
      if (this.state.api.session()?.kind !== 'member') return;
      const current = this.state.current();
      if (current?.id === pending.roomId) return;
      const room = this.state.rooms().find(room => room.id === pending.roomId);
      if (room) void this.openConversation(room);
    });
    effect(() => {
      if (this.state.matchOffer() || this.state.guestEnded()) this.section.set('discover');
    });
  }

  ngOnInit() {
    return this.load();
  }

  async load() {
    this.loading.set(true);
    await this.state.run(async () => {
      const session = await this.state.api.restore();
      if (session?.adult) await this.prepareWorkspace(session);
    });
    this.loading.set(false);
  }

  async age() {
    if (!this.confirmed() || this.busy()) return;
    this.busy.set(true);
    await this.state.run(async () => {
      await this.state.api.confirmMemberAge();
      const session = this.state.api.session();
      if (session) await this.prepareWorkspace(session);
    });
    this.busy.set(false);
  }

  async finishSetup(profile: Profile) {
    const session = this.state.api.session();
    if (session?.kind !== 'member' || !profile.hasAvatar || profile.id !== session.actor) return;
    this.state.profile.set(profile);
    this.section.set('discover');
    await this.state.run(() => this.state.enter(session));
  }

  private async prepareWorkspace(session: Session) {
    if (session.kind === 'member') {
      const profile = await this.state.api.request<Profile>('profile');
      this.state.profile.set(profile);
      if (!profile.hasAvatar) return;
    }
    await this.state.enter(session);
  }

  selectSection(section: typeof this.navigation[number]['id']) {
    if (this.state.media.call() || this.state.media.incoming()) return;
    if (section !== this.section()) this.state.notice.set('');
    if (section === 'discover') this.state.guestEnded.set(false);
    this.section.set(section);
  }

  openConversation(room: Room) {
    const current = this.state.current();
    if (current?.guest && current.id !== room.id) {
      this.state.notice.set('End the temporary chat before opening a saved conversation.');
      this.section.set('chats');
      return Promise.resolve();
    }
    this.section.set('chats');
    return this.state.run(() => this.state.openRoom(room));
  }

  async logout() {
    await this.state.run(async () => {
      await this.state.api.logout();
      await this.router.navigateByUrl('/');
    });
  }

  ngOnDestroy() {
    this.state.sounds.setSearching(false);
    this.state.live.close();
    this.state.media.reset();
  }
}
