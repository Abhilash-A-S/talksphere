import { ChangeDetectionStrategy, Component } from '@angular/core';

@Component({
  selector: 'app-landing-features',
  standalone: true,
  templateUrl: './features.component.html',
  styleUrl: './features.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FeaturesComponent {

}
