import { ChangeDetectionStrategy, Component, inject, ViewEncapsulation } from '@angular/core';
import { ThemeService } from '../../core/services/theme.service';
import { SiteHeaderComponent } from '../../shared/components/site-header/site-header.component';
import { SiteFooterComponent } from '../../shared/components/site-footer/site-footer.component';
import { HeroComponent } from './components/hero/hero.component';
import { FeaturesComponent } from './components/features/features.component';
import { HowItWorksComponent } from './components/how-it-works/how-it-works.component';
import { SafetyComponent } from './components/safety/safety.component';

@Component({
  selector: 'app-landing',
  standalone: true,
  imports: [SiteHeaderComponent, SiteFooterComponent, HeroComponent, FeaturesComponent, HowItWorksComponent, SafetyComponent],
  templateUrl: './landing.component.html',
  styleUrl: './landing.component.scss',
  // The design stylesheet covers composed child components; scope its rules under .site.
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class LandingComponent {
  readonly theme = inject(ThemeService);
}
