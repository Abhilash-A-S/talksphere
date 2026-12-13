import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { WorkspaceState } from '../../workspace/workspace-state';

@Component({
  selector: 'app-call-panel',
  imports: [NgTemplateOutlet],
  templateUrl: './call-panel.component.html',
  styleUrl: './call-panel.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CallPanelComponent {
  readonly state = inject(WorkspaceState);
  readonly media = this.state.media;
  readonly actor = input.required<string>();
  readonly partner = input.required<string>();
  readonly avatarUrl = input<string>();
  readonly chatVisible = input(false);
  readonly toggleChat = output<void>();
  readonly busy = signal(false);
  readonly incomingUpgrade = computed(() => {
    const upgrade = this.media.upgrade();
    return upgrade !== null && upgrade.from !== this.actor();
  });
  readonly initial = computed(() => Array.from(this.partner().trim())[0]?.toLocaleUpperCase() ?? 'G');

  async act(work: () => Promise<unknown>) {
    if (this.busy()) return;
    this.busy.set(true);
    try { await this.state.run(work); }
    finally { this.busy.set(false); }
  }
}
