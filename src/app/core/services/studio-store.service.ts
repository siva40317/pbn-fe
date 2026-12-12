import { Injectable, signal } from '@angular/core';
import type {
  CanvasPreset,
  CheckoutSettings,
  OrderRecord,
  PaymentMethod,
  PricingCatalogue,
  PricingRow,
  ResellerOnboardingRequest,
  ResellerRecord,
  SalesPeriod,
  SavedPreviewRecord
} from '../models/studio.models';

const STORAGE_KEYS = {
  pricing: 'pc_pricing_v1',
  previews: 'pc_previews_v1',
  orders: 'pc_orders_v1',
  resellers: 'pc_resellers_v1',
  requests: 'pc_requests_v1',
  checkout: 'pc_checkout_v1',
  referral: 'pc_active_ref_v1',
  resellerCreds: 'pc_reseller_creds_v1'
};

export const COLOUR_TIERS: number[] = [8, 12, 18, 24, 30, 36, 42, 48];

export const CANVAS_PRESETS: CanvasPreset[] = [
  { id: '32x50', widthCm: 32, heightCm: 50, pathLimit: 2800 },
  { id: '40x40', widthCm: 40, heightCm: 40, pathLimit: 2800 },
  { id: '35x46', widthCm: 35, heightCm: 46, pathLimit: 3000 },
  { id: '37x54', widthCm: 37, heightCm: 54, popular: true, pathLimit: 3500 },
  { id: '40x50', widthCm: 40, heightCm: 50, popular: true, pathLimit: 3500 },
  { id: '45x45', widthCm: 45, heightCm: 45, popular: true, pathLimit: 3500 },
  { id: '45x55', widthCm: 45, heightCm: 55, pathLimit: 4200 },
  { id: '50x50', widthCm: 50, heightCm: 50, pathLimit: 4200 },
  { id: '48x60', widthCm: 48, heightCm: 60, pathLimit: 4800 },
  { id: '54x54', widthCm: 54, heightCm: 54, pathLimit: 4800 }
];

function daysAgoIso(days: number): string {
  const d = new Date(Date.now() - days * 86400_000);
  return d.toISOString();
}

function buildDefaultPricing(): PricingCatalogue {
  const basePriceInr = 1200;
  const sizeAdj: Record<string, number> = {
    '32x50': 175,
    '40x40': 175,
    '35x46': 225,
    '37x54': 300,
    '40x50': 325,
    '45x45': 350,
    '45x55': 475,
    '50x50': 500,
    '48x60': 650,
    '54x54': 675
  };
  const colourAdj: Record<number, number> = {
    8: 0,
    12: 75,
    18: 175,
    24: 300, // 40x50 + 24 colours = 1200 + 325 + 300 = ₹1,825
    30: 425,
    36: 550,
    42: 700,
    48: 850
  };
  const rows: PricingRow[] = [];
  for (const p of CANVAS_PRESETS) {
    for (const c of COLOUR_TIERS) {
      rows.push({
        id: `${p.widthCm}x${p.heightCm}-${c}`,
        widthCm: p.widthCm,
        heightCm: p.heightCm,
        colours: c,
        adjustmentInr: (sizeAdj[p.id] ?? 250) + (colourAdj[c] ?? 0)
      });
    }
  }
  return {
    basePriceInr,
    rows,
    updatedAt: new Date().toISOString()
  };
}

function buildSeedResellers(): ResellerRecord[] {
  return [
    {
      id: 'rsl-1',
      sellerRef: 'PC-RSL-101',
      name: 'Meera Nair',
      phone: '9845012345',
      email: 'partner@palettecraft.demo',
      instagramHandle: '@meeracrafts.in',
      address: 'Indiranagar, Bengaluru 560038',
      upiNumber: '9845012345',
      upiQrDataUrl: null,
      onboardedOn: '2026-06-14',
      performanceRating: 5,
      acceptOrders: true,
      deleted: false,
      createdBy: 'ananya.staff@palettecraft.demo',
      approvedBy: 'admin@palettecraft.demo'
    },
    {
      id: 'rsl-2',
      sellerRef: 'PC-RSL-102',
      name: 'Rohan Kulkarni',
      phone: '9820198765',
      email: 'rohan@artboxstudio.in',
      instagramHandle: '@rohan.paints',
      address: 'Kothrud, Pune 411038',
      upiNumber: '9820198765',
      upiQrDataUrl: null,
      onboardedOn: '2026-08-22',
      performanceRating: 4,
      acceptOrders: true,
      deleted: false,
      createdBy: 'ananya.staff@palettecraft.demo',
      approvedBy: 'admin@palettecraft.demo'
    },
    {
      id: 'rsl-3',
      sellerRef: 'PC-RSL-103',
      name: 'Divya Subramanian',
      phone: '9884055612',
      email: 'divya@brushandhue.in',
      instagramHandle: '@brushandhue.chennai',
      address: 'Adyar, Chennai 600020',
      upiNumber: '9884055612',
      upiQrDataUrl: null,
      onboardedOn: '2026-10-03',
      performanceRating: 4,
      acceptOrders: true,
      deleted: false,
      createdBy: 'admin@palettecraft.demo',
      approvedBy: 'admin@palettecraft.demo'
    }
  ];
}

function buildSeedRequests(): ResellerOnboardingRequest[] {
  return [
    {
      id: 'req-101',
      name: 'Kavya Deshmukh',
      phone: '9765411223',
      email: 'kavya@pastelnotes.in',
      instagramHandle: '@pastelnotes.studio',
      address: 'Bandra West, Mumbai 400050',
      upiNumber: '9765411223',
      upiQrDataUrl: null,
      onboardedOn: '2026-12-04',
      submittedBy: 'staff@palettecraft.demo',
      submittedAt: daysAgoIso(2),
      status: 'pending',
      reviewedBy: null,
      reviewedAt: null,
      reviewNote: '',
      createdSellerRef: null
    },
    {
      id: 'req-100',
      name: 'Meera Nair',
      phone: '9845012345',
      email: 'partner@palettecraft.demo',
      instagramHandle: '@meeracrafts.in',
      address: 'Indiranagar, Bengaluru 560038',
      upiNumber: '9845012345',
      upiQrDataUrl: null,
      onboardedOn: '2026-06-14',
      submittedBy: 'staff@palettecraft.demo',
      submittedAt: daysAgoIso(45),
      status: 'approved',
      reviewedBy: 'admin@palettecraft.demo',
      reviewedAt: daysAgoIso(44),
      reviewNote: 'Verified Instagram page and UPI holder name.',
      createdSellerRef: 'PC-RSL-101'
    }
  ];
}

function buildSeedOrders(): OrderRecord[] {
  return [
    {
      orderRef: 'PC-842190',
      externalOrderId: '#SHP-4109',
      previewRef: 'PRV-1021',
      customerName: 'Aarav Menon',
      customerEmail: 'aarav.m@example.com',
      customerPhone: '9900112233',
      canvasLabel: '40 × 50 cm · Portrait',
      colours: 24,
      subtotalInr: 1825,
      taxInr: 219,
      shippingInr: 99,
      totalInr: 2143,
      sellerRef: 'PC-RSL-101',
      commissionRate: 0.2,
      paymentMethod: 'shopify',
      status: 'paid',
      paidAt: daysAgoIso(2),
      commissionPaidAt: null,
      adminComment: ''
    },
    {
      orderRef: 'PC-842144',
      externalOrderId: 'pay_Rzp98K21x',
      previewRef: 'PRV-1018',
      customerName: 'Sneha Iyer',
      customerEmail: 'sneha.iyer@example.com',
      customerPhone: '9840099112',
      canvasLabel: '48 × 60 cm · Landscape',
      colours: 36,
      subtotalInr: 2400,
      taxInr: 288,
      shippingInr: 0,
      totalInr: 2688,
      sellerRef: 'PC-RSL-101',
      commissionRate: 0.2,
      paymentMethod: 'razorpay',
      status: 'paid',
      paidAt: daysAgoIso(11),
      commissionPaidAt: daysAgoIso(5),
      adminComment: 'UPI ref 6342190811'
    },
    {
      orderRef: 'PC-841990',
      externalOrderId: '#SHP-4042',
      previewRef: 'PRV-1009',
      customerName: 'Vikram Rao',
      customerEmail: 'vikram.rao@example.com',
      customerPhone: '9886123400',
      canvasLabel: '45 × 45 cm · Square',
      colours: 18,
      subtotalInr: 1725,
      taxInr: 207,
      shippingInr: 99,
      totalInr: 2031,
      sellerRef: 'PC-RSL-102',
      commissionRate: 0.2,
      paymentMethod: 'shopify',
      status: 'paid',
      paidAt: daysAgoIso(19),
      commissionPaidAt: null,
      adminComment: ''
    },
    {
      orderRef: 'PC-841812',
      externalOrderId: '#SHP-3998',
      previewRef: 'PRV-0997',
      customerName: 'Priya Sharma',
      customerEmail: 'priya.s@example.com',
      customerPhone: '9811223344',
      canvasLabel: '37 × 54 cm · Portrait',
      colours: 24,
      subtotalInr: 1800,
      taxInr: 216,
      shippingInr: 99,
      totalInr: 2115,
      sellerRef: 'PC-RSL-101',
      commissionRate: 0.2,
      paymentMethod: 'shopify',
      status: 'refunded',
      paidAt: daysAgoIso(25),
      commissionPaidAt: null,
      adminComment: 'Customer requested cancellation before print.'
    }
  ];
}

function buildDefaultCheckout(): CheckoutSettings {
  return {
    shopifyConnected: true,
    shopifyStoreDomain: 'palettecraft-demo.myshopify.com',
    shopifyClientId: 'shpca_demo_9f8a7b6c',
    shopifyScopes: ['write_draft_orders', 'read_orders', 'write_orders'],
    razorpayEnabled: true,
    razorpayKeyId: 'rzp_test_demo123456',
    manualUpiEnabled: true,
    upiPayeeName: 'PaletteCraft Studio Pvt Ltd',
    upiId: 'palettecraft@okhdfcbank',
    commissionBasis: 'net_subtotal',
    commissionPercent: 20
  };
}

/**
 * Local-storage backed store mirroring the exact REST contract you will expose
 * from Firebase Cloud Functions (2nd gen) + PostgreSQL.
 */
@Injectable({ providedIn: 'root' })
export class StudioStoreService {
  readonly pricing = signal<PricingCatalogue>(this.read(STORAGE_KEYS.pricing, buildDefaultPricing()));
  readonly previews = signal<SavedPreviewRecord[]>(this.read(STORAGE_KEYS.previews, []));
  readonly orders = signal<OrderRecord[]>(this.read(STORAGE_KEYS.orders, buildSeedOrders()));
  readonly resellers = signal<ResellerRecord[]>(this.read(STORAGE_KEYS.resellers, buildSeedResellers()));
  readonly onboardingRequests = signal<ResellerOnboardingRequest[]>(
    this.read(STORAGE_KEYS.requests, buildSeedRequests())
  );
  readonly checkoutSettings = signal<CheckoutSettings>(
    this.read(STORAGE_KEYS.checkout, buildDefaultCheckout())
  );
  readonly activeReferral = signal<string | null>(this.read<string | null>(STORAGE_KEYS.referral, null));

  private read<T>(key: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  }

  private write<T>(key: string, value: T): void {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Ignore quota exceeded on very large SVG strings in demo localStorage
    }
  }

  setActiveReferral(ref: string | null): void {
    if (!ref) {
      this.activeReferral.set(null);
      localStorage.removeItem(STORAGE_KEYS.referral);
      return;
    }
    const clean = ref.trim().toUpperCase();
    const valid = this.resellers().find(
      (r) => r.sellerRef.toUpperCase() === clean && !r.deleted && r.acceptOrders
    );
    if (valid) {
      this.activeReferral.set(valid.sellerRef);
      this.write(STORAGE_KEYS.referral, valid.sellerRef);
    }
  }

  /** Lookup live kit price (normalizes rotated landscape/portrait sizes). */
  getKitPrice(widthCm: number, heightCm: number, colours: number): number {
    const cat = this.pricing();
    const match = cat.rows.find(
      (r) =>
        r.colours === colours &&
        ((r.widthCm === widthCm && r.heightCm === heightCm) ||
          (r.widthCm === heightCm && r.heightCm === widthCm))
    );
    if (match) {
      return cat.basePriceInr + match.adjustmentInr;
    }
    return cat.basePriceInr + 500;
  }

  getPathLimit(widthCm: number, heightCm: number): number {
    const preset = CANVAS_PRESETS.find(
      (p) =>
        (p.widthCm === widthCm && p.heightCm === heightCm) ||
        (p.widthCm === heightCm && p.heightCm === widthCm)
    );
    if (preset) return preset.pathLimit;
    return Math.round(Math.max(2500, Math.min(5500, widthCm * heightCm * 1.75)));
  }

  savePricing(catalogue: PricingCatalogue): void {
    const next: PricingCatalogue = {
      ...catalogue,
      updatedAt: new Date().toISOString()
    };
    this.pricing.set(next);
    this.write(STORAGE_KEYS.pricing, next);
  }

  resetPricingDefaults(): void {
    const fresh = buildDefaultPricing();
    this.pricing.set(fresh);
    this.write(STORAGE_KEYS.pricing, fresh);
  }

  savePreview(record: SavedPreviewRecord): void {
    const existing = this.previews().filter((p) => p.refCode !== record.refCode);
    // Keep latest 15 in localStorage to stay comfortably under browser quota
    const next = [record, ...existing].slice(0, 15);
    this.previews.set(next);
    this.write(STORAGE_KEYS.previews, next);
  }

  createOrder(params: {
    preview: SavedPreviewRecord;
    customerName: string;
    customerEmail: string;
    customerPhone: string;
    paymentMethod: PaymentMethod;
  }): OrderRecord {
    const cfg = this.checkoutSettings();
    const subtotalInr = params.preview.priceInr;
    const taxInr = Math.round(subtotalInr * 0.12); // 12% GST on art canvas kits
    const shippingInr = subtotalInr >= 2200 ? 0 : 99;
    const totalInr = subtotalInr + taxInr + shippingInr;
    const rand = Math.floor(100000 + Math.random() * 899999);
    const orderRef = `PC-${rand}`;

    const externalOrderId =
      params.paymentMethod === 'shopify'
        ? `#SHP-${Math.floor(4200 + Math.random() * 5000)}`
        : params.paymentMethod === 'razorpay'
        ? `pay_Rzp${rand}`
        : `UPI-${rand}`;

    const order: OrderRecord = {
      orderRef,
      externalOrderId,
      previewRef: params.preview.refCode,
      customerName: params.customerName.trim() || 'Guest Painter',
      customerEmail: params.customerEmail.trim(),
      customerPhone: params.customerPhone.trim(),
      canvasLabel: `${params.preview.widthCm} × ${params.preview.heightCm} cm · ${this.titleCase(
        params.preview.orientation
      )}${params.preview.tintedCanvas === false ? ' · Classic B&W (−10%)' : ' · Tinted'}`,
      colours: params.preview.colours,
      tintedCanvas: params.preview.tintedCanvas ?? true,
      discountInr: params.preview.discountInr ?? 0,
      subtotalInr,
      taxInr,
      shippingInr,
      totalInr,
      sellerRef: params.preview.sellerRef,
      commissionRate: cfg.commissionPercent / 100,
      paymentMethod: params.paymentMethod,
      status: params.paymentMethod === 'upi_qr' ? 'pending_verification' : 'paid',
      paidAt: new Date().toISOString(),
      commissionPaidAt: null,
      adminComment: '',
      colourThumbUrl: params.preview.colourThumbUrl
    };

    const nextOrders = [order, ...this.orders()];
    this.orders.set(nextOrders);
    this.write(STORAGE_KEYS.orders, nextOrders);

    // Mark preview confirmed/paid
    const updatedPreviews = this.previews().map((p) =>
      p.refCode === params.preview.refCode
        ? { ...p, status: (order.status === 'paid' ? 'paid' : 'confirmed') as SavedPreviewRecord['status'] }
        : p
    );
    this.previews.set(updatedPreviews);
    this.write(STORAGE_KEYS.previews, updatedPreviews);

    return order;
  }

  findOrder(ref: string): OrderRecord | undefined {
    const clean = ref.trim().toUpperCase();
    return this.orders().find(
      (o) => o.orderRef.toUpperCase() === clean || o.previewRef.toUpperCase() === clean
    );
  }

  updateOrder(orderRef: string, patch: Partial<OrderRecord>): void {
    const next = this.orders().map((o) => (o.orderRef === orderRef ? { ...o, ...patch } : o));
    this.orders.set(next);
    this.write(STORAGE_KEYS.orders, next);
  }

  /** Calculates eligible value & commission respecting global net-vs-gross policy. */
  getEligibleOrderValue(order: OrderRecord): number {
    if (order.status !== 'paid') return 0;
    const basis = this.checkoutSettings().commissionBasis;
    return basis === 'net_subtotal' ? order.subtotalInr : order.totalInr;
  }

  getOrderCommission(order: OrderRecord): number {
    if (!order.sellerRef || order.status !== 'paid') return 0;
    return Math.round(this.getEligibleOrderValue(order) * order.commissionRate);
  }

  /** Filter orders by IST (Asia/Kolkata, UTC+5:30) day window. */
  isWithinIstPeriod(isoDate: string, period: SalesPeriod): boolean {
    if (period === 'all') return true;
    const daysMap: Record<Exclude<SalesPeriod, 'all'>, number> = {
      '7d': 7,
      '15d': 15,
      '30d': 30,
      '90d': 90,
      '365d': 365
    };
    const istOffsetMs = 5.5 * 3600_000;
    const nowIst = Date.now() + istOffsetMs;
    const targetIst = new Date(isoDate).getTime() + istOffsetMs;
    const cutoff = nowIst - daysMap[period] * 86400_000;
    return targetIst >= cutoff;
  }

  submitOnboardingRequest(
    payload: Omit<
      ResellerOnboardingRequest,
      'id' | 'submittedAt' | 'status' | 'reviewedBy' | 'reviewedAt' | 'reviewNote' | 'createdSellerRef'
    >
  ): ResellerOnboardingRequest {
    const req: ResellerOnboardingRequest = {
      ...payload,
      id: `req-${Date.now().toString().slice(-5)}`,
      submittedAt: new Date().toISOString(),
      status: 'pending',
      reviewedBy: null,
      reviewedAt: null,
      reviewNote: '',
      createdSellerRef: null
    };
    const next = [req, ...this.onboardingRequests()];
    this.onboardingRequests.set(next);
    this.write(STORAGE_KEYS.requests, next);
    return req;
  }

  createResellerDirect(
    data: {
      name: string;
      phone: string;
      email: string;
      instagramHandle: string;
      address: string;
      upiNumber: string;
      upiQrDataUrl: string | null;
      onboardedOn: string;
      acceptOrders: boolean;
    },
    createdBy: string,
    approvedBy: string
  ): { reseller: ResellerRecord; oneTimePassword: string } {
    const num = 101 + this.resellers().length + Math.floor(Math.random() * 5);
    const sellerRef = `PC-RSL-${num}`;
    const oneTimePassword = `PC@${Math.random().toString(36).slice(2, 8).toUpperCase()}`;

    const reseller: ResellerRecord = {
      id: `rsl-${Date.now()}`,
      sellerRef,
      name: data.name.trim(),
      phone: data.phone.trim(),
      email: data.email.trim(),
      instagramHandle: data.instagramHandle.trim(),
      address: data.address.trim(),
      upiNumber: data.upiNumber.trim(),
      upiQrDataUrl: data.upiQrDataUrl,
      onboardedOn: data.onboardedOn || new Date().toISOString().slice(0, 10),
      performanceRating: 5,
      acceptOrders: data.acceptOrders,
      deleted: false,
      createdBy,
      approvedBy
    };

    const next = [reseller, ...this.resellers()];
    this.resellers.set(next);
    this.write(STORAGE_KEYS.resellers, next);

    // Save mock login credential so the newly onboarded reseller can test login locally
    const creds = this.read<Record<string, { password: string; name: string; email: string }>>(
      STORAGE_KEYS.resellerCreds,
      {}
    );
    creds[sellerRef.toUpperCase()] = {
      password: oneTimePassword,
      name: reseller.name,
      email: reseller.email
    };
    this.write(STORAGE_KEYS.resellerCreds, creds);

    return { reseller, oneTimePassword };
  }

  approveOnboardingRequest(
    reqId: string,
    reviewerEmail: string,
    note: string
  ): { reseller: ResellerRecord; oneTimePassword: string } | null {
    const target = this.onboardingRequests().find((r) => r.id === reqId && r.status === 'pending');
    if (!target) return null;

    const created = this.createResellerDirect(
      {
        name: target.name,
        phone: target.phone,
        email: target.email,
        instagramHandle: target.instagramHandle,
        address: target.address,
        upiNumber: target.upiNumber,
        upiQrDataUrl: target.upiQrDataUrl,
        onboardedOn: target.onboardedOn,
        acceptOrders: true
      },
      target.submittedBy,
      reviewerEmail
    );

    const next = this.onboardingRequests().map((r) =>
      r.id === reqId
        ? {
            ...r,
            status: 'approved' as const,
            reviewedBy: reviewerEmail,
            reviewedAt: new Date().toISOString(),
            reviewNote: note.trim() || 'Approved by admin.',
            createdSellerRef: created.reseller.sellerRef
          }
        : r
    );
    this.onboardingRequests.set(next);
    this.write(STORAGE_KEYS.requests, next);
    return created;
  }

  rejectOnboardingRequest(reqId: string, reviewerEmail: string, note: string): void {
    const next = this.onboardingRequests().map((r) =>
      r.id === reqId
        ? {
            ...r,
            status: 'rejected' as const,
            reviewedBy: reviewerEmail,
            reviewedAt: new Date().toISOString(),
            reviewNote: note.trim() || 'Rejected — incomplete verification details.'
          }
        : r
    );
    this.onboardingRequests.set(next);
    this.write(STORAGE_KEYS.requests, next);
  }

  toggleDeleteReseller(id: string, deleted: boolean): void {
    const next = this.resellers().map((r) =>
      r.id === id ? { ...r, deleted, acceptOrders: deleted ? false : true } : r
    );
    this.resellers.set(next);
    this.write(STORAGE_KEYS.resellers, next);
  }

  updateReseller(id: string, patch: Partial<ResellerRecord>): void {
    const next = this.resellers().map((r) => (r.id === id ? { ...r, ...patch } : r));
    this.resellers.set(next);
    this.write(STORAGE_KEYS.resellers, next);
  }

  saveCheckoutSettings(cfg: CheckoutSettings): void {
    this.checkoutSettings.set({ ...cfg });
    this.write(STORAGE_KEYS.checkout, cfg);
  }

  getDynamicResellerCreds(): Record<string, { password: string; name: string; email: string }> {
    return this.read(STORAGE_KEYS.resellerCreds, {});
  }

  private titleCase(s: string): string {
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
}
