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
  readonly sendingFriendRequest = signal(false);
  readonly showReport = signal(false);
  readonly menuOpen = signal(false);
  readonly mobileChat = signal(false);
  readonly newMessages = signal(false);
  private readonly options = viewChild<ElementRef<HTMLElement>>('chatOptions');
  private readonly optionsButton = viewChild<ElementRef<HTMLButtonElement>>('optionsButton');
  private readonly timeline = viewChild<ElementRef<HTMLElement>>('timeline');
  private lastRenderedRoom = '';
  private lastRenderedMessage = '';
  private followingLatest = true;
  readonly confirming = signal<'block' | 'clear' | null>(null);
  draft = '';
  reason = 'harassment';
  details = '';

  constructor() {
    effect(() => {
      this.state.current()?.id;
      this.draft = '';
      this.menuOpen.set(false);
      this.details = '';
      this.showReport.set(false);
      this.confirming.set(null);
    });

    effect(() => {
      const upgrade = this.state.media.upgrade();
      if (!this.state.media.call() || (upgrade && upgrade.from !== this.actor())) this.mobileChat.set(false);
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

  showReportForm() {
    this.closeOptions();
    this.confirming.set(null);
    this.showReport.set(true);
  }

  showBlockConfirmation() {
    this.closeOptions();
    this.showReport.set(false);
    this.confirming.set('block');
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

  async send() {
    const room = this.state.current();
    const text = this.draft.trim();
    if (!room || !text || this.sending()) return;
    this.sending.set(true);
    await this.state.run(async () => {
      await this.state.send(room, text);
      if (this.state.current()?.id === room.id && this.draft.trim() === text) this.draft = '';
    });
    this.sending.set(false);
  }

  async moderate(action: 'block' | 'report') {
    const room = this.state.current();
    if (!room) return;
    await this.state.run(async () => {
      await this.state.live.send(action, { roomId: room.id, ...(action === 'report'
        ? { reason: this.reason, details: this.details } : {}) });
      this.showReport.set(false);
      this.confirming.set(null);
      this.details = '';
      this.state.notice.set(action === 'report' ? 'Report submitted for review.' : 'Contact blocked.');
    });
  }

  async friend() {
    const room = this.state.current();
    if (!room || !this.member() || this.sendingFriendRequest()) return;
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
