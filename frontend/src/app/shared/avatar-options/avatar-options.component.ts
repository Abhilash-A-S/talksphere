import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import type { AvatarGroup, PresetAvatar } from './avatar-catalog';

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
  readonly activeGroup = signal<AvatarGroup | null>(null);
  readonly visibleGroup = computed(() => this.activeGroup()
    ?? this.options().find(option => option.id === this.selected())?.group
    ?? this.options()[0]?.group);
  readonly visibleOptions = computed(() => this.options().filter(option => option.group === this.visibleGroup()));
  readonly picked = output<PresetAvatar>();
}
