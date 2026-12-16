import { ChangeDetectionStrategy, Component, afterNextRender, afterRenderEffect, effect, ElementRef, Injector, inject, input, signal, viewChild } from '@angular/core';
import { DatePipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { WorkspaceState } from '../workspace/workspace-state';
import { CallPanelComponent } from './call-panel/call-panel.component';

@Component({
  selector: 'app-chat',
  host: {
    '(document:pointerdown)': 'dismissOutside($event)',
    '(document:keydown.escape)': 'dismissWithEscape($event)',
  },
  imports: [FormsModule, DatePipe, NgTemplateOutlet, CallPanelComponent], templateUrl: './chat.component.html',
  styleUrl: './chat.component.scss', changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ChatComponent {
  readonly state = inject(WorkspaceState);
  private readonly injector = inject(Injector);
  readonly actor = input.required<string>();
  readonly member = input.required<boolean>();
  readonly sending = signal(false);
  readonly attachment = signal<File | null>(null);
  readonly attachmentError = signal('');
  readonly emojiOpen = signal(false);
  readonly emojis = ['😀', '😂', '😍', '😊', '😢', '😮', '😎', '😴', '❤️', '👍', '👋', '🎉', '🔥', '🙏', '🤔', '✨'];
  readonly sendingFriendRequest = signal(false);
  readonly safety = signal<'report' | 'submitted' | 'block' | 'clear' | null>(null);
  readonly safetyError = signal('');
  readonly moderating = signal(false);
  private readonly safetyDialog = viewChild<ElementRef<HTMLDialogElement>>('safetyDialog');
  readonly menuOpen = signal(false);
  readonly mobileChat = signal(false);
  readonly newMessages = signal(false);
  private readonly options = viewChild<ElementRef<HTMLElement>>('chatOptions');
  private readonly optionsButton = viewChild<ElementRef<HTMLButtonElement>>('optionsButton');
  private readonly timeline = viewChild<ElementRef<HTMLElement>>('timeline');
  private lastRenderedRoom = '';
  private lastRenderedMessage = '';
  private followingLatest = true;
  draft = '';
  reason = '';
  details = '';

  constructor() {
    effect(() => {
      this.state.current()?.id;
      this.draft = '';
      this.attachment.set(null);
      this.attachmentError.set('');
      this.emojiOpen.set(false);
      this.menuOpen.set(false);
      this.details = '';
      this.safety.set(null);
    });

    effect(() => {
      const upgrade = this.state.media.upgrade();
      if (!this.state.media.call() || (upgrade && upgrade.from !== this.actor())) this.mobileChat.set(false);
    });

    afterRenderEffect(() => {
      const dialog = this.safetyDialog()?.nativeElement;
      if (dialog && !dialog.open) dialog.showModal();
    });

    afterRenderEffect(() => {
      const timeline = this.timeline()?.nativeElement;
      const room = this.state.current();
      const latest = this.state.messages().at(-1);
      this.mobileChat();
      if (!timeline?.clientHeight || !room) return;
      const changedRoom = this.lastRenderedRoom !== room.id;
      if (!changedRoom && this.lastRenderedMessage === (latest?.id ?? '')) return;
      this.lastRenderedRoom = room.id;
      this.lastRenderedMessage = latest?.id ?? '';
      if (changedRoom || this.followingLatest || latest?.senderId === this.actor()) {
        this.scrollToLatest();
      } else {
        this.newMessages.set(true);
      }
    });
  }

  guestInitial(name: string) {
    return Array.from(name.trim())[0]?.toLocaleUpperCase() ?? 'G';
  }

  dismissOutside(event: PointerEvent) {
    const target = event.target;
    if (this.menuOpen() && target instanceof Node && !this.options()?.nativeElement.contains(target)) {
      this.menuOpen.set(false);
    }
  }

  dismissWithEscape(event: Event) {
    if (!this.menuOpen()) return;
    event.preventDefault();
    this.closeOptions();
  }

  closeOptions() {
    this.menuOpen.set(false);
    this.optionsButton()?.nativeElement.focus();
  }

  openSafety(action: 'report' | 'block' | 'clear') {
    this.closeOptions();
    this.safetyError.set('');
    this.reason = '';
    this.details = '';
    this.safety.set(action);
  }

  cancelSafety(event: Event) {
    event.preventDefault();
    if (!this.moderating()) this.closeSafety();
  }

  closeSafety() {
    this.safetyDialog()?.nativeElement.close();
    this.safety.set(null);
    this.optionsButton()?.nativeElement.focus();
  }

  trackScroll() {
    const timeline = this.timeline()?.nativeElement;
    if (!timeline) return;
    this.followingLatest = timeline.scrollHeight - timeline.scrollTop - timeline.clientHeight < 40;
    if (this.followingLatest) this.newMessages.set(false);
  }

  scrollToLatest() {
    const timeline = this.timeline()?.nativeElement;
    if (timeline) timeline.scrollTop = timeline.scrollHeight;
    this.followingLatest = true;
    this.newMessages.set(false);
  }

  async loadOlder() {
    const timeline = this.timeline()?.nativeElement;
    if (!timeline || this.state.loadingHistory()) return;
    const roomId = this.state.current()?.id;
    const height = timeline.scrollHeight;
    await this.state.run(() => this.state.older());
    afterNextRender(() => {
      if (this.state.current()?.id === roomId && this.timeline()?.nativeElement === timeline) {
        timeline.scrollTop += timeline.scrollHeight - height;
      }
    }, { injector: this.injector });
  }

  chooseAttachment(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.attachmentError.set('');
    this.attachment.set(null);
    if (!file.size || file.size >= 5_000_000) {
      this.attachmentError.set('Choose an image smaller than 5 MB.');
    } else if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      this.attachmentError.set('Choose a JPEG, PNG or WebP image.');
    } else {
      this.attachment.set(file);
    }
  }

  addEmoji(emoji: string, input: HTMLInputElement) {
    const start = input.selectionStart ?? this.draft.length;
    const end = input.selectionEnd ?? start;
    const next = this.draft.slice(0, start) + emoji + this.draft.slice(end);
    if (next.length <= 2000) {
      this.draft = next;
      input.value = next;
      input.setSelectionRange(start + emoji.length, start + emoji.length);
    }
    this.emojiOpen.set(false);
    input.focus();
  }

  async send() {
    const room = this.state.current();
    const text = this.draft.trim();
    const image = this.attachment();
    if (!room || (!text && !image) || this.sending()) return;
    this.sending.set(true);
    await this.state.run(async () => {
      if (image) await this.state.send(room, text, image);
      else await this.state.send(room, text);
      if (this.state.current()?.id !== room.id) return;
      if (this.draft.trim() === text) this.draft = '';
      if (this.attachment() === image) this.attachment.set(null);
    });
    this.sending.set(false);
  }

  async moderate(action: 'block' | 'report') {
    const room = this.state.current();
    if (!room || this.moderating()) return;
    this.moderating.set(true);
    this.safetyError.set('');
    try {
      await this.state.live.send(action, { roomId: room.id, ...(action === 'report'
        ? { reason: this.reason, details: this.details } : {}) });
      if (action === 'report' && this.state.current()?.id === room.id) this.safety.set('submitted');
      if (action === 'block') this.state.notice.set('Contact blocked.');
    } catch (error) {
      this.safetyError.set((error as Error).message);
    } finally {
      this.moderating.set(false);
    }
  }

  async friend() {
    const room = this.state.current();
    if (!room || room.guest || !this.member() || this.sendingFriendRequest()) return;
    this.sendingFriendRequest.set(true);
    void this.state.sounds.unlock();
    await this.state.run(async () => {
      const { created } = await this.state.api.request<{ created: boolean }>('friends/' + room.peer, 'POST', {});
      this.state.accountChanged.update(value => value + 1);
      this.state.notice.set(created ? 'Friend request sent.' : 'A friend request or friendship already exists.');
      if (created) this.state.sounds.friendRequestSent();
    });
    this.sendingFriendRequest.set(false);
  }
}
