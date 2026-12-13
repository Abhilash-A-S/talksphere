import { ChangeDetectionStrategy, Component, effect, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { WorkspaceState } from '../workspace/workspace-state';

@Component({
  selector: 'app-chat', imports: [FormsModule, DatePipe], templateUrl: './chat.component.html',
  styleUrl: './chat.component.scss', changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ChatComponent {
  readonly state = inject(WorkspaceState);
  readonly actor = input.required<string>();
  readonly member = input.required<boolean>();
  readonly sending = signal(false);
  readonly showReport = signal(false);
  readonly confirming = signal<'block' | 'clear' | null>(null);
  draft = '';
  reason = 'harassment';
  details = '';

  constructor() {
    effect(() => {
      this.state.current()?.id;
      this.draft = '';
      this.details = '';
      this.showReport.set(false);
      this.confirming.set(null);
    });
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
    if (!room || !this.member()) return;
    await this.state.run(async () => {
      await this.state.api.request('friends/' + room.peer, 'POST', {});
      this.state.accountChanged.update(value => value + 1);
      this.state.notice.set('Friend request recorded.');
    });
  }
}
