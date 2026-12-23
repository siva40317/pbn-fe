import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { AuthService, DEMO_ACCOUNTS } from '../../core/services/auth.service';
import { ToastService } from '../../core/services/toast.service';
import { environment } from '../../../environments/environment';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
    <div class="login-page">
      <div class="login-card card">
        <a routerLink="/" class="back-link">← Back to customer studio</a>

        <div class="login-head">
          <img class="login-logo" src="logo-down.png" [alt]="brandName" />
          <span class="badge badge-sage">Auth-gated lazy routes</span>
          <p>Sign in with your individual team email or partner seller reference.</p>
        </div>

        <form class="login-form" (ngSubmit)="submit()">
          <div class="field">
            <label for="loginId">Email or Seller Reference</label>
            <input
              id="loginId"
              name="identifier"
              type="text"
              class="input"
              placeholder="e.g. admin&#64;varnajaalam.demo or VJ-RSL-101"
              required
              [ngModel]="identifier()"
              (ngModelChange)="identifier.set($event)" />
          </div>

          <div class="field">
            <label for="loginPw">Password</label>
            <input
              id="loginPw"
              name="password"
              type="password"
              class="input"
              placeholder="Enter password"
              required
              [ngModel]="password()"
              (ngModelChange)="password.set($event)" />
          </div>

          @if (errorMsg(); as err) {
            <div class="error-box">{{ err }}</div>
          }

          <button type="submit" class="btn btn-dark btn-lg btn-block">Sign in</button>
        </form>

        <div class="demo-box">
          <span class="demo-title">Quick local demo logins (mock RBAC)</span>
          <div class="demo-grid">
            @for (acc of demoAccounts; track acc.uid) {
              <button type="button" class="demo-btn" (click)="quickLogin(acc.identifier, acc.password)">
                <strong>{{ acc.role | titlecase }}</strong>
                <span>{{ acc.identifier }}</span>
                <small>{{ acc.password }}</small>
              </button>
            }
          </div>
          <p class="demo-note">
            New resellers approved in Admin Studio can also sign in here using their generated
            <code>VJ-RSL-XXX</code> reference and one-time password.
          </p>
        </div>
      </div>
    </div>
  `,
  styles: [`
    .login-page {
      min-height: 100dvh;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 24px 16px;
      background: radial-gradient(circle at top left, #EFE7DA 0%, #F7F3EC 55%);
    }
    .login-card {
      width: 100%;
      max-width: 460px;
      padding: 28px;
      display: flex;
      flex-direction: column;
      gap: 20px;
    }
    .back-link {
      font-size: 12.5px;
      font-weight: 600;
      color: var(--ink-muted);
    }
    .back-link:hover { color: var(--accent); }
    .login-head {
      display: flex;
      flex-direction: column;
      align-items: center;
      text-align: center;
      gap: 8px;
    }
    .login-logo {
      height: 110px;
      width: auto;
      max-width: 100%;
      object-fit: contain;
      margin-bottom: 2px;
    }
    .login-head p { font-size: 13.5px; color: var(--ink-muted); }
    .login-form {
      display: flex;
      flex-direction: column;
      gap: 13px;
    }
    .error-box {
      background: var(--danger-soft);
      border: 1px solid #EBC3C3;
      color: var(--danger);
      padding: 9px 12px;
      border-radius: 8px;
      font-size: 12.5px;
      font-weight: 500;
    }
    .demo-box {
      border-top: 1px solid var(--border);
      padding-top: 16px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .demo-title {
      font-size: 11.5px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--ink-subtle);
    }
    .demo-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
    }
    .demo-btn {
      padding: 9px 8px;
      border-radius: 10px;
      border: 1px solid var(--border-strong);
      background: var(--bg);
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 2px;
      text-align: left;
      transition: border-color 0.14s ease, background 0.14s ease;
    }
    .demo-btn:hover {
      border-color: var(--accent);
      background: var(--accent-soft);
    }
    .demo-btn strong { font-size: 12.5px; color: var(--ink); }
    .demo-btn span { font-size: 10px; color: var(--ink-muted); word-break: break-all; }
    .demo-btn small { font-size: 10px; font-family: monospace; color: var(--sage); }
    .demo-note { font-size: 11.5px; color: var(--ink-subtle); }
    @media (max-width: 520px) {
      .demo-grid { grid-template-columns: 1fr; }
    }
  `]
})
export class LoginComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly toast = inject(ToastService);

  readonly brandName = environment.brandName;
  readonly demoAccounts = DEMO_ACCOUNTS;
  readonly identifier = signal('');
  readonly password = signal('');
  readonly errorMsg = signal<string | null>(null);

  quickLogin(id: string, pw: string): void {
    this.identifier.set(id);
    this.password.set(pw);
    this.submit();
  }

  submit(): void {
    this.errorMsg.set(null);
    const res = this.auth.login(this.identifier(), this.password());
    if (!res.ok || !res.user) {
      this.errorMsg.set(res.error ?? 'Login failed.');
      return;
    }
    this.toast.show(`Signed in as ${res.user.displayName} (${res.user.role}).`);
    const returnUrl = this.route.snapshot.queryParamMap.get('returnUrl');
    const target = returnUrl || this.auth.getHomeRouteForRole(res.user.role);
    void this.router.navigateByUrl(target);
  }
}
