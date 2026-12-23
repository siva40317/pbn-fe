import { Component, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { environment } from '../../../environments/environment';
import { AuthService } from '../../core/services/auth.service';
import { PbnEngineService } from '../../core/services/pbn-engine.service';
import { CANVAS_PRESETS, StudioStoreService } from '../../core/services/studio-store.service';
import { ToastService } from '../../core/services/toast.service';
import type {
  CanvasPreset,
  CheckoutSettings,
  OrderRecord,
  PricingRow,
  RequestStatus,
  ResellerRecord,
  SalesPeriod,
  SavedPreviewRecord
} from '../../core/models/studio.models';

type AdminTab = 'previews' | 'orders' | 'requests' | 'resellers' | 'pricing' | 'checkout';

@Component({
  selector: 'app-admin',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './admin.component.html',
  styleUrl: './admin.component.css'
})
export class AdminComponent {
  readonly store = inject(StudioStoreService);
  readonly auth = inject(AuthService);
  private readonly engine = inject(PbnEngineService);
  private readonly toast = inject(ToastService);

  readonly activeTab = signal<AdminTab>('previews');
  readonly canvasPresets = CANVAS_PRESETS;
  readonly enabledSizeCount = computed(() => this.store.enabledCanvasIds().length);

  // Previews modal
  readonly inspectedPreview = signal<SavedPreviewRecord | null>(null);

  // Requests filter & notes
  readonly requestFilter = signal<RequestStatus | 'all'>('pending');
  readonly reviewNotes = signal<Record<string, string>>({});

  // Created reseller one-time credentials modal
  readonly newCredsModal = signal<{ sellerRef: string; name: string; password: string } | null>(null);

  // Resellers directory
  readonly salesPeriod = signal<SalesPeriod>('30d');
  readonly includeDeleted = signal<boolean>(false);
  readonly onboardModalOpen = signal<boolean>(false);
  readonly newReseller = signal({
    name: '',
    phone: '',
    email: '',
    instagramHandle: '',
    address: '',
    upiNumber: '',
    upiQrDataUrl: null as string | null,
    onboardedOn: new Date().toISOString().slice(0, 10),
    acceptOrders: true
  });

  // Pricing editor working copy
  readonly draftBasePrice = signal<number>(this.store.pricing().basePriceInr);
  readonly draftRows = signal<PricingRow[]>(this.cloneRows(this.store.pricing().rows));
  readonly pricingFilterColour = signal<string>('all');

  // Checkout settings working copy
  readonly draftCheckout = signal<CheckoutSettings>({ ...this.store.checkoutSettings() });

  readonly pendingRequestCount = computed(
    () => this.store.onboardingRequests().filter((r) => r.status === 'pending').length
  );

  readonly filteredRequests = computed(() => {
    const f = this.requestFilter();
    const list = this.store.onboardingRequests();
    return f === 'all' ? list : list.filter((r) => r.status === f);
  });

  readonly visibleResellers = computed(() => {
    const inc = this.includeDeleted();
    return this.store.resellers().filter((r) => inc || !r.deleted);
  });

  readonly filteredPricingRows = computed(() => {
    const fc = this.pricingFilterColour();
    const rows = this.draftRows();
    return fc === 'all' ? rows : rows.filter((r) => String(r.colours) === fc);
  });

  readonly kpiSummary = computed(() => {
    const orders = this.store.orders();
    const paid = orders.filter((o) => o.status === 'paid');
    const revenue = paid.reduce((acc, o) => acc + o.totalInr, 0);
    const pendingComm = paid
      .filter((o) => o.sellerRef && !o.commissionPaidAt)
      .reduce((acc, o) => acc + this.store.getOrderCommission(o), 0);
    return {
      previews: this.store.previews().length,
      paidOrders: paid.length,
      revenueInr: revenue,
      pendingCommInr: pendingComm
    };
  });

  private cloneRows(rows: PricingRow[]): PricingRow[] {
    return rows.map((r) => ({ ...r }));
  }

  getResellerSales(sellerRef: string): { count: number; eligibleInr: number; commissionInr: number } {
    const period = this.salesPeriod();
    const matched = this.store
      .orders()
      .filter(
        (o) =>
          o.sellerRef === sellerRef &&
          o.status === 'paid' &&
          this.store.isWithinIstPeriod(o.paidAt, period)
      );
    return {
      count: matched.length,
      eligibleInr: matched.reduce((s, o) => s + this.store.getEligibleOrderValue(o), 0),
      commissionInr: matched.reduce((s, o) => s + this.store.getOrderCommission(o), 0)
    };
  }

  getTotalPots(preview: SavedPreviewRecord): number {
    return preview.palette.reduce((s, p) => s + p.estimatedPots, 0);
  }

  async downloadSvg(preview: SavedPreviewRecord, forcePlain = false): Promise<void> {
    const usePlain = forcePlain && Boolean(preview.plainFramedSvgString);
    const rawContent = usePlain ? (preview.plainFramedSvgString ?? preview.svgString) : preview.svgString;
    const content = await this.engine.rebrandFramedSvg(
      rawContent,
      preview.refCode,
      environment.brandName,
      preview.widthCm,
      preview.heightCm
    );
    const tag = usePlain
      ? 'classic-bw'
      : preview.tintedCanvas === false
      ? 'classic-bw'
      : `tinted-${preview.outlineTintPercent ?? 18}pct`;
    const blob = new Blob([content], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${preview.refCode}-${preview.widthCm}x${preview.heightCm}cm-${tag}-framed.svg`;
    a.click();
    URL.revokeObjectURL(url);
    this.toast.show('Framed print-ready SVG (with latest logo) downloaded.');
  }

  async downloadColourJpeg(preview: SavedPreviewRecord): Promise<void> {
    const href = await this.engine.rebrandColourJpeg(
      preview.colourThumbUrl,
      preview.widthCm,
      preview.heightCm,
      preview.refCode,
      environment.brandName,
      preview.svgString
    );
    const a = document.createElement('a');
    a.href = href;
    a.download = `${preview.refCode}-production-colour.jpg`;
    a.click();
  }

  downloadPaletteCsv(preview: SavedPreviewRecord): void {
    const header = 'Number,StockCode,ShadeName,HEX,R,G,B,AreaPercent,Regions,Estimated3mlPots\n';
    const body = preview.palette
      .map(
        (s) =>
          `${s.index},${s.shadeCode},"${s.shadeName}",${s.hex},${s.r},${s.g},${s.b},${s.areaPercent},${s.regionCount},${s.estimatedPots}`
      )
      .join('\n');
    const blob = new Blob([header + body], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${preview.refCode}-paint-list.csv`;
    a.click();
    URL.revokeObjectURL(url);
    this.toast.show('Production paint-pot CSV exported.');
  }

  // Orders ledger actions
  verifyUpiOrder(order: OrderRecord): void {
    this.store.updateOrder(order.orderRef, { status: 'paid' });
    this.toast.show(`Order ${order.orderRef} marked paid.`);
  }

  toggleRefund(order: OrderRecord): void {
    const nextStatus = order.status === 'refunded' ? 'paid' : 'refunded';
    this.store.updateOrder(order.orderRef, { status: nextStatus });
    this.toast.show(
      nextStatus === 'refunded'
        ? `Order ${order.orderRef} refunded (excluded from commission).`
        : `Order ${order.orderRef} restored to paid.`
    );
  }

  toggleCommissionPaid(order: OrderRecord): void {
    const paidAt = order.commissionPaidAt ? null : new Date().toISOString();
    this.store.updateOrder(order.orderRef, { commissionPaidAt: paidAt });
    this.toast.show(paidAt ? 'Commission marked paid.' : 'Commission payout cleared.');
  }

  updateOrderComment(orderRef: string, comment: string): void {
    this.store.updateOrder(orderRef, { adminComment: comment });
  }

  // Maker-checker approval actions
  setReviewNote(reqId: string, note: string): void {
    this.reviewNotes.update((m) => ({ ...m, [reqId]: note }));
  }

  approveRequest(reqId: string): void {
    const reviewer = this.auth.session()?.email ?? 'admin@varnajaalam.demo';
    const note = this.reviewNotes()[reqId] ?? '';
    const created = this.store.approveOnboardingRequest(reqId, reviewer, note);
    if (created) {
      this.newCredsModal.set({
        sellerRef: created.reseller.sellerRef,
        name: created.reseller.name,
        password: created.oneTimePassword
      });
      this.toast.show(`Approved & created ${created.reseller.sellerRef}.`);
    }
  }

  rejectRequest(reqId: string): void {
    const reviewer = this.auth.session()?.email ?? 'admin@varnajaalam.demo';
    const note = this.reviewNotes()[reqId] ?? '';
    this.store.rejectOnboardingRequest(reqId, reviewer, note);
    this.toast.show('Onboarding request rejected.');
  }

  // Direct reseller onboarding
  updateNewReseller<K extends keyof ReturnType<AdminComponent['newReseller']>>(
    key: K,
    value: ReturnType<AdminComponent['newReseller']>[K]
  ): void {
    this.newReseller.update((cur) => ({ ...cur, [key]: value }));
  }

  onQrFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > 512 * 1024) {
      this.toast.show('UPI QR image must be 512 KB or smaller.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      this.updateNewReseller('upiQrDataUrl', String(reader.result));
    };
    reader.readAsDataURL(file);
  }

  submitDirectReseller(): void {
    const d = this.newReseller();
    if (!d.name.trim() || !d.email.trim()) {
      this.toast.show('Reseller name and email are required.');
      return;
    }
    const admin = this.auth.session()?.email ?? 'admin@varnajaalam.demo';
    const created = this.store.createResellerDirect(d, admin, admin);
    this.onboardModalOpen.set(false);
    this.newReseller.set({
      name: '',
      phone: '',
      email: '',
      instagramHandle: '',
      address: '',
      upiNumber: '',
      upiQrDataUrl: null,
      onboardedOn: new Date().toISOString().slice(0, 10),
      acceptOrders: true
    });
    this.newCredsModal.set({
      sellerRef: created.reseller.sellerRef,
      name: created.reseller.name,
      password: created.oneTimePassword
    });
  }

  copyCredentials(): void {
    const c = this.newCredsModal();
    if (!c) return;
    const link = `${window.location.origin}/?ref=${c.sellerRef}`;
    const text = `Varnajaalam Partner Login\nName: ${c.name}\nSeller Ref: ${c.sellerRef}\nPassword: ${c.password}\nReferral Link: ${link}`;
    void navigator.clipboard?.writeText(text);
    this.toast.show('Onboarding credentials copied to clipboard.');
  }

  toggleResellerDelete(r: ResellerRecord): void {
    this.store.toggleDeleteReseller(r.id, !r.deleted);
    this.toast.show(
      r.deleted ? `${r.sellerRef} restored.` : `${r.sellerRef} soft-deleted (history kept).`
    );
  }

  // Pricing matrix actions
  toggleCanvasSize(preset: CanvasPreset): void {
    const currentlyEnabled = this.store.isCanvasSizeEnabled(preset.id);
    const ok = this.store.setCanvasSizeEnabled(preset.id, !currentlyEnabled);
    if (!ok) {
      this.toast.show('Keep at least one frame size enabled in Customer Studio.');
      return;
    }
    const title = preset.label
      ? `${preset.label} (${preset.widthCm}×${preset.heightCm} cm)`
      : `${preset.widthCm}×${preset.heightCm} cm`;
    this.toast.show(currentlyEnabled ? `${title} disabled in Customer Studio.` : `${title} enabled in Customer Studio.`);
  }

  resetDefaultFrameSizes(): void {
    this.store.resetEnabledCanvasSizes();
    this.toast.show('Enabled sizes reset to A4 (22×30), A3 (33×45), and Square (22×22).');
  }

  updateRowField(id: string, field: 'widthCm' | 'heightCm' | 'colours' | 'adjustmentInr', val: number): void {
    this.draftRows.update((rows) =>
      rows.map((r) => (r.id === id ? { ...r, [field]: Number(val) } : r))
    );
  }

  addPricingRow(): void {
    const id = `custom-${Date.now()}`;
    this.draftRows.update((rows) => [
      { id, widthCm: 40, heightCm: 50, colours: 24, adjustmentInr: 625 },
      ...rows
    ]);
  }

  duplicatePricingRow(row: PricingRow): void {
    const copy: PricingRow = { ...row, id: `copy-${Date.now()}-${Math.floor(Math.random() * 99)}` };
    this.draftRows.update((rows) => [copy, ...rows]);
  }

  deletePricingRow(id: string): void {
    this.draftRows.update((rows) => rows.filter((r) => r.id !== id));
  }

  savePricingMatrix(): void {
    this.store.savePricing({
      basePriceInr: Number(this.draftBasePrice()),
      rows: this.cloneRows(this.draftRows()),
      updatedAt: new Date().toISOString()
    });
    this.toast.show('Pricing catalogue saved — live in Customer Studio immediately.');
  }

  resetPricingMatrix(): void {
    this.store.resetPricingDefaults();
    this.draftBasePrice.set(this.store.pricing().basePriceInr);
    this.draftRows.set(this.cloneRows(this.store.pricing().rows));
    this.toast.show('Default pricing restored.');
  }

  // Checkout settings actions
  updateCheckoutField<K extends keyof CheckoutSettings>(key: K, value: CheckoutSettings[K]): void {
    this.draftCheckout.update((c) => ({ ...c, [key]: value }));
  }

  saveCheckout(): void {
    this.store.saveCheckoutSettings(this.draftCheckout());
    this.toast.show('Checkout & commission settings updated.');
  }

  formatInr(v: number): string {
    return `₹${v.toLocaleString('en-IN')}`;
  }
}
