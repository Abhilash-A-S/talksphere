import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule, type NgForm } from '@angular/forms';
import { splitInterests, type Discovery, type Gender } from '../../core/models';
import { WorkspaceState } from '../workspace-state';

@Component({
  selector: 'app-discover',
  imports: [FormsModule],
  templateUrl: './discover.component.html',
  styleUrl: './discover.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DiscoverComponent {
  readonly state = inject(WorkspaceState);
  readonly mode = signal<Discovery['mode']>('random');
  readonly selected = signal<string[]>([]);
  readonly extraTopics = signal('');
  readonly preference = signal<Gender | null>(null);
  readonly searchSettings = signal<Discovery | null>(null);
  readonly cancelling = signal(false);
  readonly genders: { value: Gender; label: string }[] = [
    { value: 'female', label: 'Women' }, { value: 'male', label: 'Men' },
    { value: 'nonbinary', label: 'Nonbinary people' }, { value: 'other', label: 'Other' },
  ];
  readonly topics = computed(() => [...new Set(['music', 'travel', 'films', ...(this.state.profile()?.interests ?? [])])]);
  readonly interests = computed(() => splitInterests([...this.selected(), this.extraTopics()].join(',')));
  readonly validation = computed(() => {
    if (this.mode() === 'random') return '';
    const values = this.interests();
    if (!values.length) return 'Choose at least one topic for shared interests.';
    if (values.length > 12 || values.some(topic => topic.length > 32)) {
      return 'Use up to 12 topics, each no longer than 32 characters.';
    }
    return '';
  });
  readonly searchLabel = computed(() => {
    const search = this.searchSettings();
    if (!search) return '';
    const label = this.genders.find(choice => choice.value === search.preference)?.label ?? 'Anyone';
    return (search.mode === 'random' ? 'Random' : 'Shared interests') + ' · ' + label;
  });

  toggleTopic(topic: string) {
    this.mode.set('interests');
    this.selected.update(values => values.includes(topic) ? values.filter(value => value !== topic) : [...values, topic]);
  }

  search(form: NgForm) {
    if (!form.valid || this.validation() || !this.state.live.connected() || this.state.waiting()) return;
    const settings = {
      mode: this.mode(),
      interests: this.mode() === 'interests' ? this.interests() : [],
      preference: this.preference(),
    };
    this.searchSettings.set(settings);
    return this.state.run(() => this.state.discover(settings));
  }

  async cancel() {
    if (this.cancelling()) return;
    this.cancelling.set(true);
    await this.state.run(() => this.state.cancel());
    this.cancelling.set(false);
  }
}
