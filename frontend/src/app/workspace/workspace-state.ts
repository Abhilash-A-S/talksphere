import { inject, Injectable, signal } from '@angular/core';
import { Api } from '../core/api';
import { Live } from '../core/live';
import { Media } from '../core/media';
import { Sounds } from '../core/sounds';
import type { Discovery, MatchOffer, Message, Notice, Profile, Room, Session } from '../core/models';

@Injectable()
export class WorkspaceState {
  readonly api = inject(Api);
  readonly live = inject(Live);
  readonly media = inject(Media);
  readonly sounds = inject(Sounds);
  readonly current = signal<Room | null>(null);
  readonly rooms = signal<Room[]>([]);
  readonly loadingRooms = signal(false);
  readonly messages = signal<Message[]>([]);
  readonly profile = signal<Profile | null>(null);
  readonly waiting = signal(false);
  readonly matchOffer = signal<MatchOffer | null>(null);
  readonly acceptedOffer = signal(false);
  readonly guestEnded = signal(false);
  readonly loadingHistory = signal(false);
  readonly more = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly accountChanged = signal(0);
  readonly friendsChanged = signal(0);
  private historyVersion = 0;
  private roomsVersion = 0;
  private discoveryVersion = 0;

  async enter(session: Session) {
    const socket = this.live.open();
    this.media.bind(socket, session.actor);
    socket.on('discovery-stopped', () => this.stopWaiting());
    socket.on('match-offered', (offer: MatchOffer) => {
      this.stopWaiting();
      this.acceptedOffer.set(false);
      this.matchOffer.set(offer);
      this.sounds.matchFound();
    });
    socket.on('match-closed', ({ id, reason }: { id: string; reason: string }) => {
      if (this.matchOffer()?.id !== id) return;
      this.clearOffer();
      this.notice.set(reason);
    });
    socket.on('match', (room: Room) => {
      this.stopWaiting();
      this.guestEnded.set(false);
      this.clearOffer();
      this.notice.set('');
      void this.run(() => this.openRoom(room));
      if (!room.guest) void this.run(() => this.refreshRooms());
    });
    socket.on('message', (message: Message) => {
      const alreadyShown = this.messages().some(row => row.id === message.id);
      if (this.current()?.id === message.roomId) this.merge([message]);
      if (!alreadyShown && message.senderId !== session.actor) this.sounds.message();
      if (session.kind === 'member') void this.run(() => this.refreshRooms());
    });
    socket.on('message-deleted', ({ roomId, messageId }: { roomId: string; messageId: string }) => {
      if (this.current()?.id === roomId) this.messages.update(rows => rows.filter(row => row.id !== messageId));
      if (session.kind === 'member') void this.run(() => this.refreshRooms());
    });
    socket.on('friendship-changed', () => this.friendsChanged.update(value => value + 1));
    socket.on('notification', (notice: Notice) => {
      this.notice.set(notice.text);
      this.accountChanged.update(value => value + 1);
    });
    socket.on('guest-ended', ({ roomId }: { roomId: string }) => {
      if (this.current()?.id === roomId) this.endGuestRoom();
    });
    socket.on('contact-blocked', ({ actor, target }: { actor: string; target: string }) => {
      if ([actor, target].includes(this.current()?.peer ?? '')) this.closeRoom();
      if (session.kind === 'member') {
        void this.run(() => this.refreshRooms());
        this.accountChanged.update(value => value + 1);
        this.friendsChanged.update(value => value + 1);
      }
    });
    socket.on('disconnect', () => {
      this.stopWaiting();
      this.clearOffer();
      if (this.current()?.guest) this.endGuestRoom();
    });
    socket.on('connect', () => {
      const room = this.current();
      if (room && !room.guest) void this.run(() => this.openRoom(room));
      if (session.kind === 'member') {
        this.friendsChanged.update(value => value + 1);
        void this.run(() => this.refreshRooms());
      }
    });
    socket.connect();
  }

  async run(work: () => Promise<unknown>) {
    this.error.set('');
    try { await work(); }
    catch (error) { this.error.set((error as Error).message); }
  }

  async refreshRooms() {
    if (this.api.session()?.kind !== 'member') return;
    const version = ++this.roomsVersion;
    this.loadingRooms.set(true);
    try {
      const rooms = await this.api.request<Room[]>('conversations');
      if (version === this.roomsVersion) this.rooms.set(rooms);
    } finally {
      if (version === this.roomsVersion) this.loadingRooms.set(false);
    }
  }

  async discover(options: Discovery) {
    if (this.waiting() || this.matchOffer()) return;
    this.notice.set('');
    this.guestEnded.set(false);
    const version = ++this.discoveryVersion;
    this.waiting.set(true);
    void this.sounds.unlock();
    this.sounds.setSearching(true);
    try {
      const result = await this.live.send<{ waiting: boolean }>('discover', options);
      if (this.discoveryVersion === version && !result.waiting) this.stopWaiting();
    } catch (error) {
      if (this.discoveryVersion !== version) return;
      this.stopWaiting();
      throw error;
    }
  }

  async cancel() {
    const version = this.discoveryVersion;
    await this.live.send('cancel-discovery');
    if (this.discoveryVersion === version) this.stopWaiting();
  }

  async respondToMatch(offer: MatchOffer, accept: boolean) {
    if (this.matchOffer()?.id !== offer.id || (accept && this.acceptedOffer())) return;
    if (accept) this.acceptedOffer.set(true);
    try {
      await this.live.send('match-respond', { matchId: offer.id, accept });
    } catch (error) {
      if (this.matchOffer()?.id === offer.id && accept) this.acceptedOffer.set(false);
      throw error;
    }
  }

  private clearOffer() {
    this.matchOffer.set(null);
    this.acceptedOffer.set(false);
  }

  private stopWaiting() {
    ++this.discoveryVersion;
    this.waiting.set(false);
    this.sounds.setSearching(false);
  }

  private endGuestRoom() {
    this.closeRoom();
    this.guestEnded.set(true);
  }

  async openRoom(room: Room) {
    const version = ++this.historyVersion;
    this.current.set(room);
    this.messages.set([]);
    this.more.set(false);
    this.loadingHistory.set(!room.guest);
    if (room.guest) return;
    try {
      const rows = await this.api.request<Message[]>('conversations/' + room.id + '/messages');
      if (version !== this.historyVersion) return;
      this.merge(rows);
      this.more.set(rows.length === 50);
    } finally {
      if (version === this.historyVersion) this.loadingHistory.set(false);
    }
  }

  async older() {
    const room = this.current();
    const first = this.messages()[0];
    if (!room || !first || this.loadingHistory()) return;
    const version = this.historyVersion;
    this.loadingHistory.set(true);
    try {
      const rows = await this.api.request<Message[]>('conversations/' + room.id + '/messages?before=' + first.id);
      if (version !== this.historyVersion) return;
      this.merge(rows);
      this.more.set(rows.length === 50);
    } finally { if (version === this.historyVersion) this.loadingHistory.set(false); }
  }

  async send(room: Room, text: string, image?: File | null) {
    let message: Message;
    if (image) {
      const upload = new FormData();
      upload.set('image', image);
      upload.set('text', text);
      message = await this.api.request<Message>('chat/' + room.id + '/images', 'POST', upload);
    } else {
      message = await this.live.send<Message>('message', { roomId: room.id, text });
    }
    this.sounds.messageSent();
    if (this.current()?.id === room.id) this.merge([message]);
  }

  async remove(room: Room, message: Message) {
    await this.api.request('conversations/' + room.id + '/messages/' + message.id, 'DELETE');
    this.messages.update(rows => rows.filter(row => row.id !== message.id));
  }

  async clear(room: Room) {
    await this.api.request('conversations/' + room.id + '/history', 'DELETE');
    await Promise.all([this.refreshRooms(), this.current()?.id === room.id ? this.openRoom(room) : undefined]);
  }

  async leave(room: Room) {
    if (room.guest) {
      await this.live.send('leave-guest');
      if (this.current()?.id === room.id) this.endGuestRoom();
    } else if (this.current()?.id === room.id) {
      this.closeRoom();
    }
  }

  closeRoom() {
    ++this.historyVersion;
    this.current.set(null);
    this.messages.set([]);
    this.more.set(false);
    this.loadingHistory.set(false);
  }

  private merge(more: Message[]) {
    this.messages.update(rows => {
      const combined = [...new Map([...rows, ...more].map(row => [row.id, row])).values()]
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
      return this.current()?.guest ? combined.slice(-200) : combined;
    });
  }
}
