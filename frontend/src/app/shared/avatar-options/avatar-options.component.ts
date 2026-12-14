import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import type { PresetAvatar } from './avatar-catalog';

@Component({
  selector: 'app-avatar-options',
  templateUrl: './avatar-options.component.html',
  styleUrl: './avatar-options.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AvatarOptionsComponent {
  readonly options = input.required<PresetAvatar[]>();
  readonly selected = input<string>();
  readonly compact = input(false);
  readonly group = input.required<string>();
  readonly picked = output<PresetAvatar>();
}
