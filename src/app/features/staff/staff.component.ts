import { Component, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService } from '../../core/services/auth.service';
import { StudioStoreService } from '../../core/services/studio-store.service';
import { ToastService } from '../../core/services/toast.service';

@Component({
  selector: 'app-staff',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
    <div class="staff-shell">
      <header class="staff-header">
        <div class="staff-header-inner">
          <div class="portal-brand-group">
            <a routerLink="/" class="portal-brand-pill" title="Varnajaalam Studio">
              <img src="logo-side.png" alt="Varnajaalam" />
            </a>
            <div>
              <span class="badge badge-sage">Staff Portal · Maker Queue</span>
              <h1>Reseller Onboarding Requests</h1>
              <small>Signed in individually as {{ auth.session()?.email }} (audited)</small>
            </div>
          </div>
          <div class="actions">
            <a routerLink="/" class="btn btn-sm">Studio ↗</a>
            @if (auth.role() === 'admin') {
              <a routerLink="/admin" class="btn btn-sm btn-primary">Admin Checker</a>
            }
            <button type="button" class="btn btn-sm btn-ghost" (click)="auth.logout()">Log out</button>
          </div>
        </div>
      </header>

      <main class="staff-main">
        <section class="card panel">
          <div class="panel-head">
            <div>
              <h2>Submit new reseller for Admin approval</h2>
              <p class="sub">Account credentials and referral links are generated only after Admin approves.</p>
            </div>
            <div class="actions">
              <button type="button" class="btn btn-sm" (click)="downloadCsvTemplate()">↓ CSV Template</button>
              <label class="btn btn-sm">
                ↑ Import CSV
                <input type="file" accept=".csv,text/csv" hidden (change)="onCsvUpload($event)" />
              </label>
            </div>
          </div>

          <form class="form-wrap" (ngSubmit)="submit()">
            <div class="grid-2">
              <div class="field"><label>Reseller name *</label><input class="input" required name="name" [ngModel]="form().name" (ngModelChange)="patch('name', $event)" /></div>
              <div class="field"><label>Contact number *</label><input class="input" required name="phone" [ngModel]="form().phone" (ngModelChange)="patch('phone', $event)" /></div>
              <div class="field"><label>Email address *</label><input type="email" class="input" required name="email" [ngModel]="form().email" (ngModelChange)="patch('email', $event)" /></div>
              <div class="field"><label>Instagram handle</label><input class="input" name="ig" placeholder="&#64;studiohandle" [ngModel]="form().instagramHandle" (ngModelChange)="patch('instagramHandle', $event)" /></div>
              <div class="field"><label>UPI number (8–10 digits)</label><input class="input" name="upi" [ngModel]="form().upiNumber" (ngModelChange)="patch('upiNumber', $event)" /></div>
              <div class="field"><label>Onboarded on</label><input type="date" class="input" name="date" [ngModel]="form().onboardedOn" (ngModelChange)="patch('onboardedOn', $event)" /></div>
            </div>
            <div class="field">
              <label>Address</label>
              <input class="input" name="address" [ngModel]="form().address" (ngModelChange)="patch('address', $event)" />
            </div>
            <div class="field">
              <label>UPI QR code (PNG or JPEG · max 512 KB)</label>
              <input type="file" accept="image/png,image/jpeg" (change)="onQrSelected($event)" />
              @if (form().upiQrDataUrl; as qr) {
                <img class="qr-preview" [src]="qr" alt="Uploaded UPI QR preview" />
              }
            </div>
            <div>
              <button type="submit" class="btn btn-primary">Submit for approval</button>
            </div>
          </form>
        </section>

        <section class="card panel">
          <h2>Recent onboarding submissions</h2>
          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Reseller</th>
                  <th>Submitted</th>
                  <th>Status</th>
                  <th>Review Note</th>
                </tr>
              </thead>
              <tbody>
                @for (req of store.onboardingRequests(); track req.id) {
                  <tr>
                    <td><strong>{{ req.name }}</strong><br /><small class="muted">{{ req.instagramHandle }} · {{ req.email }}</small></td>
                    <td>{{ req.submittedAt | date:'dd MMM yyyy' }}<br /><small class="muted">{{ req.submittedBy }}</small></td>
                    <td>
                      <span class="badge"
                        [class.badge-amber]="req.status === 'pending'"
                        [class.badge-sage]="req.status === 'approved'"
                        [class.badge-danger]="req.status === 'rejected'">
                        {{ req.status | titlecase }}
                      </span>
                      @if (req.createdSellerRef) {
                        <div><small class="muted">{{ req.createdSellerRef }}</small></div>
                      }
                    </td>
                    <td>{{ req.reviewNote || 'Awaiting Admin review' }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        </section>
      </main>
    </div>
  `,
  styles: [`
    .staff-shell { min-height: 100dvh; }
    .staff-header { background: var(--surface-dark); color: #FFF; padding: 18px 20px; }
    .staff-header h1 { color: #FFF; font-size: 22px; margin-top: 4px; }
    .staff-header small { color: #C7D3CD; font-size: 12px; }
    .staff-header-inner {
      max-width: 1020px; margin: 0 auto; display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap;
    }
    .portal-brand-group { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
    .portal-brand-pill {
      display: inline-flex; align-items: center; padding: 5px 12px; border-radius: 10px;
      background: #FCFBF8; border: 1px solid rgba(255, 255, 255, 0.2); flex-shrink: 0;
    }
    .portal-brand-pill img { display: block; height: 32px; width: auto; object-fit: contain; }
    .staff-header .btn-ghost { color: #D8E0DC; }
    .staff-main { max-width: 1020px; margin: 0 auto; padding: 20px; display: flex; flex-direction: column; gap: 18px; }
    .panel { padding: 20px; display: flex; flex-direction: column; gap: 14px; }
    .panel-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; }
    .sub, .muted { font-size: 12.5px; color: var(--ink-subtle); }
    .actions { display: flex; gap: 8px; flex-wrap: wrap; }
    .form-wrap { display: flex; flex-direction: column; gap: 12px; }
    .grid-2 { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
    .qr-preview { width: 96px; height: 96px; object-fit: contain; border-radius: 8px; border: 1px solid var(--border); margin-top: 6px; }
    @media (max-width: 640px) { .grid-2 { grid-template-columns: 1fr; } }
  `]
})
export class StaffComponent {
  readonly store = inject(StudioStoreService);
  readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);

  readonly form = signal({
    name: '',
    phone: '',
    email: '',
    instagramHandle: '',
    address: '',
    upiNumber: '',
    upiQrDataUrl: null as string | null,
    onboardedOn: new Date().toISOString().slice(0, 10)
  });

  patch<K extends keyof ReturnType<StaffComponent['form']>>(
    key: K,
    value: ReturnType<StaffComponent['form']>[K]
  ): void {
    this.form.update((f) => ({ ...f, [key]: value }));
  }

  onQrSelected(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    if (file.size > 512 * 1024) {
      this.toast.show('QR code must be 512 KB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => this.patch('upiQrDataUrl', String(reader.result));
    reader.readAsDataURL(file);
  }

  downloadCsvTemplate(): void {
    const csv =
      'name,phone,email,instagramHandle,address,upiNumber,onboardedOn\n' +
      'Aditi Rao,9845099887,aditi@craftlane.in,@craftlane.in,"Jayanagar, Bengaluru",9845099887,2026-12-06\n';
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'reseller-onboarding-template.csv';
    a.click();
    URL.revokeObjectURL(url);
  }

  onCsvUpload(event: Event): void {
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const lines = String(reader.result)
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length < 2) {
        this.toast.show('CSV must contain a header row and one reseller row.');
        return;
      }
      const cols = this.parseCsvLine(lines[1]);
      this.form.set({
        name: cols[0] ?? '',
        phone: cols[1] ?? '',
        email: cols[2] ?? '',
        instagramHandle: cols[3] ?? '',
        address: cols[4] ?? '',
        upiNumber: cols[5] ?? '',
        upiQrDataUrl: null,
        onboardedOn: cols[6] || new Date().toISOString().slice(0, 10)
      });
      this.toast.show('Imported row from CSV — review fields before submitting.');
    };
    reader.readAsText(file);
  }


  private parseCsvLine(line: string): string[] {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (ch === ',' && !inQuotes) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  }

  submit(): void {
    const f = this.form();
    if (!f.name.trim() || !f.email.trim()) {
      this.toast.show('Please fill in name and email.');
      return;
    }
    this.store.submitOnboardingRequest({
      ...f,
      submittedBy: this.auth.session()?.email ?? 'staff@varnajaalam.demo'
    });
    this.form.set({
      name: '',
      phone: '',
      email: '',
      instagramHandle: '',
      address: '',
      upiNumber: '',
      upiQrDataUrl: null,
      onboardedOn: new Date().toISOString().slice(0, 10)
    });
    this.toast.show('Submitted to Admin Studio for Maker-Checker approval.');
  }
}
