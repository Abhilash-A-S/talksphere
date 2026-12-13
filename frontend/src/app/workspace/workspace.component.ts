import { ChangeDetectionStrategy, Component, inject, OnDestroy, OnInit, signal, effect } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AccountComponent } from '../account/account.component';
import { ChatComponent } from '../chat/chat.component';
import { genders, splitInterests, type Gender } from '../core/models';
import { WorkspaceState } from './workspace-state';

@Component({
  selector: 'app-workspace', imports: [FormsModule, AccountComponent, ChatComponent],
  providers: [WorkspaceState], templateUrl: './workspace.component.html',
  styleUrl: './workspace.component.scss', changeDetection: ChangeDetectionStrategy.OnPush,
})
export class WorkspaceComponent implements OnInit, OnDestroy {
  readonly state = inject(WorkspaceState);
  private readonly router = inject(Router);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly confirmed = signal(false);
  readonly accountVisible = signal(false);
  readonly genders = genders;
  mode: 'random' | 'interests' = 'random';
  preference: Gender | null = null;
  gender: Gender | null = null;
  keywords = '';

  constructor() {
    effect(() => {
      if (!this.loading() && !this.state.api.session()) void this.router.navigateByUrl('/');
    });
  }

  async ngOnInit() {
    await this.state.run(async () => {
      const session = await this.state.api.restore();
      if (!session) return;
      if (session.adult) await this.state.enter(session);
    });
    if (this.state.profile()) this.keywords = this.state.profile()?.interests.join(', ') ?? '';
    this.loading.set(false);
  }

  async age() {
    if (!this.confirmed() || this.busy()) return;
    this.busy.set(true);
    await this.state.run(async () => {
      await this.state.api.enter('adult');
      const session = this.state.api.session();
      if (session) await this.state.enter(session);
    });
    this.busy.set(false);
  }

  search() {
    return this.state.run(() => this.state.discover({
      mode: this.mode, interests: splitInterests(this.keywords), gender: this.gender, preference: this.preference,
    }));
  }

  async logout() {
    await this.state.run(async () => {
      await this.state.api.logout();
      await this.router.navigateByUrl('/');
    });
  }

  ngOnDestroy() {
    this.state.live.close();
    this.state.media.reset();
  }
}
