import { ChangeDetectionStrategy, Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule, type NgForm } from '@angular/forms';
import { splitInterests, type Discovery, type Gender, type MatchChannel, type MatchOffer } from '../../core/models';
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
  readonly channel = signal<MatchChannel>('text');
  readonly deciding = signal(false);
  readonly now = signal(Date.now());
  readonly secondsLeft = computed(() => {
    const offer = this.state.matchOffer();
    return offer ? Math.max(0, Math.ceil((offer.expiresAt - this.now()) / 1000)) : 0;
  });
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
    return (search.channel === 'audio' ? 'Audio' : 'Text') + ' · ' + (search.mode === 'random' ? 'Random' : 'Shared interests') + ' · ' + label;
  });

  constructor() {
    effect(onCleanup => {
      if (!this.state.matchOffer()) return;
      this.now.set(Date.now());
      const clock = setInterval(() => this.now.set(Date.now()), 250);
      onCleanup(() => clearInterval(clock));
    });
  }

  async decide(offer: MatchOffer, accept: boolean) {
    if (this.deciding()) return;
    this.deciding.set(true);
    await this.state.run(() => this.state.respondToMatch(offer, accept));
    this.deciding.set(false);
  }

  toggleTopic(topic: string) {
    this.mode.set('interests');
    this.selected.update(values => values.includes(topic) ? values.filter(value => value !== topic) : [...values, topic]);
  }

  search(form: NgForm) {
    if (!form.valid || this.validation() || !this.state.live.connected() || this.state.waiting()) return;
    const settings = {
      channel: this.channel(),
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
