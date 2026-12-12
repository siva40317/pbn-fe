import { Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { ToastService } from './core/services/toast.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet],
  template: `
    <router-outlet></router-outlet>
    @if (toast.message(); as msg) {
      <div class="toast" role="status" aria-live="polite">{{ msg }}</div>
    }
  `
})
export class AppComponent {
  readonly toast = inject(ToastService);
}
