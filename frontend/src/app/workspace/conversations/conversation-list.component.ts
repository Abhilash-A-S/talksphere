import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { Room } from '../../core/models';

@Component({
  selector: 'app-conversation-list',
  imports: [DatePipe],
  templateUrl: './conversation-list.component.html',
  styleUrl: './conversation-list.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ConversationListComponent {
  readonly rooms = input.required<Room[]>();
  readonly activeId = input<string>();
  readonly actor = input.required<string>();
  readonly loading = input(false);
  readonly opened = output<Room>();
  readonly discover = output<void>();

  initials(name: string) {
    return name.trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]?.toLocaleUpperCase()).join('');
  }
}
