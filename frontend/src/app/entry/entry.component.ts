import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { Api } from '../core/api';

@Component({
  selector: 'app-entry', templateUrl: './entry.component.html',
  styleUrl: './entry.component.scss', changeDetection: ChangeDetectionStrategy.OnPush,
})
export class EntryComponent implements OnInit {
  readonly api = inject(Api);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  readonly error = signal('');
  readonly busy = signal(true);
  readonly adult = signal(false);
  readonly light = signal(false);
  readonly menuOpen = signal(false);
  readonly previewVisible = signal(true);

  async ngOnInit() {
    if (this.route.snapshot.queryParamMap.has('signIn')) this.error.set('Google sign-in could not be completed. Try again.');
    try {
      if (await this.api.restore()) await this.router.navigateByUrl('/app');
    } catch (error) { this.error.set((error as Error).message); }
    finally { this.busy.set(false); }
  }

  async guest() {
    if (!this.adult() || this.busy()) return;
    this.error.set('');
    this.busy.set(true);
    try {
      await this.api.enter('guest');
      await this.router.navigateByUrl('/app');
    } catch (error) { this.error.set((error as Error).message); }
    finally { this.busy.set(false); }
  }
}
