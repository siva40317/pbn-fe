import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { StudioStoreService } from '../../core/services/studio-store.service';
import { ToastService } from '../../core/services/toast.service';
import type { SalesPeriod } from '../../core/models/studio.models';

@Component({
  selector: 'app-partner',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
    <div class="partner-shell">
      <header class="partner-header">
        <div class="partner-header-inner">
          <div class="portal-brand-group">
            <a routerLink="/" class="portal-brand-pill" title="Varnajaalam Studio">
              <img src="logo-side.png" alt="Varnajaalam" />
            </a>
            <div>
              <span class="badge badge-accent">Partner Programme · {{ store.checkoutSettings().commissionPercent }}% Commission</span>
              <h1>Welcome, {{ auth.session()?.displayName }}</h1>
              <small>Seller reference: <code>{{ sellerRef() }}</code></small>
            </div>
          </div>
          <div class="actions">
            <a [routerLink]="['/']" [queryParams]="{ ref: sellerRef() }" class="btn btn-sm btn-primary">Test my referral link ↗</a>
            <button type="button" class="btn btn-sm btn-ghost" (click)="auth.logout()">Sign out</button>
          </div>
        </div>
      </header>

      <main class="partner-main">
        <!-- Referral Link Card -->
        <section class="card ref-card">
          <div>
            <strong>Your shareable PBN Studio link</strong>
            <p class="sub">Share on Instagram bio or WhatsApp. Any order placed through this link credits your account automatically.</p>
          </div>
          <div class="ref-copy-row">
            <input type="text" class="input" readonly [value]="referralUrl()" />
            <button type="button" class="btn btn-dark" (click)="copyLink()">Copy link</button>
          </div>
        </section>

        <!-- Period selector + KPIs -->
        <div class="period-bar">
          <span class="sub">Totals computed in India Standard Time (IST). Fully refunded orders excluded.</span>
          <select class="select period-select" [ngModel]="period()" (ngModelChange)="period.set($event)">
            <option value="7d">Last 7 days</option>
            <option value="15d">Last 15 days</option>
            <option value="30d">Last 30 days</option>
            <option value="90d">Last 90 days</option>
            <option value="365d">Last 365 days</option>
            <option value="all">All time</option>
          </select>
        </div>

        <section class="kpi-grid">
          <div class="card kpi"><span>Paid orders</span><strong>{{ stats().paidCount }}</strong></div>
          <div class="card kpi"><span>Eligible sales</span><strong>{{ formatInr(stats().eligibleSales) }}</strong></div>
          <div class="card kpi"><span>Commission earned</span><strong class="sage">{{ formatInr(stats().earned) }}</strong></div>
          <div class="card kpi"><span>Pending payout</span><strong class="accent">{{ formatInr(stats().pending) }}</strong></div>
        </section>

        <!-- Orders Table -->
        <section class="card panel">
          <h2>Referral order &amp; payout history</h2>
          @if (myOrders().length === 0) {
            <p class="empty">No referred orders in this period yet. Click <strong>"Test my referral link"</strong> above to place a sample order!</p>
          } @else {
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Order Ref</th>
                    <th>Paid On</th>
                    <th>Kit</th>
                    <th>Status</th>
                    <th>Eligible Value</th>
                    <th>Commission</th>
                    <th>Payout</th>
                  </tr>
                </thead>
                <tbody>
                  @for (o of myOrders(); track o.orderRef) {
                    <tr>
                      <td><strong>{{ o.orderRef }}</strong><br /><small class="muted">{{ o.externalOrderId }}</small></td>
                      <td>{{ o.paidAt | date:'dd MMM yyyy' }}</td>
                      <td>{{ o.canvasLabel }} · {{ o.colours }} col</td>
                      <td>
                        <span class="badge"
                          [class.badge-sage]="o.status === 'paid'"
                          [class.badge-amber]="o.status === 'pending_verification'"
                          [class.badge-danger]="o.status === 'refunded'">
                          {{ o.status === 'pending_verification' ? 'Pending' : (o.status | titlecase) }}
                        </span>
                      </td>
                      <td>{{ formatInr(store.getEligibleOrderValue(o)) }}</td>
                      <td><strong>{{ formatInr(store.getOrderCommission(o)) }}</strong></td>
                      <td>
                        @if (o.status === 'refunded') {
                          <span class="muted">Excluded</span>
                        } @else if (o.commissionPaidAt) {
                          <span class="badge badge-sage">Paid {{ o.commissionPaidAt | date:'dd MMM' }}</span>
                        } @else {
                          <span class="badge badge-amber">Upcoming</span>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        </section>
      </main>
    </div>
  `,
  styles: [`
    .partner-shell { min-height: 100dvh; }
    .partner-header { background: var(--surface-dark); color: #FFF; padding: 18px 20px; }
    .partner-header h1 { color: #FFF; font-size: 22px; margin-top: 4px; }
    .partner-header small { color: #C7D3CD; font-size: 12px; }
    .partner-header-inner {
      max-width: 1080px; margin: 0 auto; display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap;
    }
    .portal-brand-group { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
    .portal-brand-pill {
      display: inline-flex; align-items: center; padding: 5px 12px; border-radius: 10px;
      background: #FCFBF8; border: 1px solid rgba(255, 255, 255, 0.2); flex-shrink: 0;
    }
    .portal-brand-pill img { display: block; height: 32px; width: auto; object-fit: contain; }
    .partner-header .btn-ghost { color: #D8E0DC; }
    .actions { display: flex; gap: 8px; flex-wrap: wrap; }
    .partner-main { max-width: 1080px; margin: 0 auto; padding: 20px; display: flex; flex-direction: column; gap: 16px; }
    .ref-card { padding: 18px; display: flex; flex-direction: column; gap: 12px; }
    .ref-copy-row { display: flex; gap: 8px; }
    .period-bar { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
    .period-select { width: auto; min-width: 160px; }
    .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; }
    .kpi { padding: 16px; display: flex; flex-direction: column; gap: 4px; }
    .kpi span { font-size: 12px; color: var(--ink-subtle); font-weight: 600; }
    .kpi strong { font-family: var(--font-display); font-size: 25px; }
    .kpi strong.sage { color: var(--sage); }
    .kpi strong.accent { color: var(--accent); }
    .panel { padding: 20px; display: flex; flex-direction: column; gap: 14px; }
    .sub, .muted { font-size: 12.5px; color: var(--ink-subtle); }
    .empty { padding: 24px 0; color: var(--ink-muted); text-align: center; }
    @media (max-width: 760px) { .kpi-grid { grid-template-columns: repeat(2, 1fr); } }
  `]
})
export class PartnerComponent {
  readonly store = inject(StudioStoreService);
  readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);

  readonly period = signal<SalesPeriod>('30d');
  readonly sellerRef = computed(() => this.auth.session()?.sellerRef ?? 'VJ-RSL-101');

  readonly referralUrl = computed(() => `${window.location.origin}/?ref=${this.sellerRef()}`);

  readonly myOrders = computed(() => {
    const ref = this.sellerRef();
    const p = this.period();
    return this.store
      .orders()
      .filter((o) => o.sellerRef === ref && this.store.isWithinIstPeriod(o.paidAt, p));
  });

  readonly stats = computed(() => {
    const paid = this.myOrders().filter((o) => o.status === 'paid');
    const eligibleSales = paid.reduce((s, o) => s + this.store.getEligibleOrderValue(o), 0);
    const earned = paid.reduce((s, o) => s + this.store.getOrderCommission(o), 0);
    const pending = paid
      .filter((o) => !o.commissionPaidAt)
      .reduce((s, o) => s + this.store.getOrderCommission(o), 0);
    return { paidCount: paid.length, eligibleSales, earned, pending };
  });

  copyLink(): void {
    void navigator.clipboard?.writeText(this.referralUrl());
    this.toast.show('Referral link copied to clipboard!');
  }

  formatInr(v: number): string {
    return `₹${v.toLocaleString('en-IN')}`;
  }
}
