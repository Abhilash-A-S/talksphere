import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ProductPreviewComponent } from '../product-preview/product-preview.component';

@Component({
  selector: 'app-hero',
  standalone: true,
  imports: [ProductPreviewComponent],
  templateUrl: './hero.component.html',
  styleUrl: './hero.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HeroComponent {

}
