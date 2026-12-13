import { ChangeDetectionStrategy, Component } from '@angular/core';

@Component({
  selector: 'app-safety',
  standalone: true,
  templateUrl: './safety.component.html',
  styleUrl: './safety.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SafetyComponent {

}
