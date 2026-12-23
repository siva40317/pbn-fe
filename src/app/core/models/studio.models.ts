export type UserRole = 'admin' | 'staff' | 'reseller';

export type Orientation = 'portrait' | 'landscape' | 'square';

export type DifficultyPreset = 'easy' | 'medium' | 'hard';

export type FitMode = 'cover' | 'contain';

export type QualityPreset = 'fast' | 'high' | 'ultra';

export type PaletteMode = 'dynamic' | 'fixed' | 'hybrid';

export type FixedShadePool = 60 | 72 | 96 | 120 | 150;

export interface PaletteMatchSummary {
  mode: PaletteMode;
  poolSize: FixedShadePool | null;
  meanDeltaE: number;
  maxDeltaE: number;
  accuracyPct: number;
  highDriftCount: number;
  stockCount?: number;
  customMixCount?: number;
}

export type SalesPeriod = '7d' | '15d' | '30d' | '90d' | '365d' | 'all';

export type RequestStatus = 'pending' | 'approved' | 'rejected';

export type PaymentMethod = 'shopify' | 'razorpay' | 'upi_qr';

export type OrderStatus = 'paid' | 'pending_verification' | 'refunded';

export interface ImageTrimRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  trimmed: boolean;
  borderPct: number;
}

export interface UserSession {
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  sellerRef?: string;
}

export interface CanvasPreset {
  id: string;
  label?: string;
  widthCm: number;
  heightCm: number;
  innerWidthCm?: number;
  innerHeightCm?: number;
  piecesPerSheet?: number;
  sheetGrid?: string;
  sheetBufferLabel?: string;
  sheetUsedPct?: number;
  popular?: boolean;
  pathLimit: number;
  defaultEnabled?: boolean;
}

export interface PricingRow {
  id: string;
  widthCm: number;
  heightCm: number;
  colours: number;
  adjustmentInr: number;
}

export interface PricingCatalogue {
  basePriceInr: number;
  rows: PricingRow[];
  updatedAt: string;
}

export interface PbnSettings {
  colours: number;
  orientation: Orientation;
  widthCm: number;
  heightCm: number;
  difficulty: DifficultyPreset;
  quality: QualityPreset;
  fitMode: FitMode;
  autoTrimBorders: boolean;
  showColourBorders: boolean;
  /** When true, printed numbered canvas includes a soft translucent colour guide wash. When false, classic plain white B&W canvas (-10% price). */
  tintedCanvas: boolean;
  /** Translucent colour wash opacity percentage (10 - 30%, default 18% optimal print contrast). */
  outlineTintPercent: number;
  colourMerge: number;       // 0 - 100 (CIELAB Delta E scale)
  minNumberSizePx: number;   // 3 - 30 px (normalized to 500px reference canvas)
  thinLineMergePx: number;   // 1 - 20 px (normalized to 500px reference canvas)
  backgroundBlur: number;    // 0 - 100 %
  subjectFocusBlur: boolean; // keep center subject sharp when blurring
  contrast: number;          // 60 - 150 %
  saturation: number;        // 20 - 190 %
  zoom: number;              // 100 - 350 %
  panX: number;              // -1 to 1 normalized offset
  panY: number;              // -1 to 1 normalized offset
  seed: number;
  /** 'dynamic' = unconstrained; 'fixed' = 100% stock catalog; 'hybrid' = stock + auto-mix outliers. */
  paletteMode?: PaletteMode;
  /** Active master shade count when paletteMode is 'fixed' or 'hybrid' (60 / 72 / 96 / 120 / 150). */
  fixedShadePool?: FixedShadePool;
}

export interface PbnPaletteSwatch {
  index: number;             // 1-based paint number printed on canvas
  r: number;
  g: number;
  b: number;
  hex: string;
  shadeCode: string;         // Mapped studio stock code (e.g. VJ-104)
  shadeName: string;
  pixelCount: number;
  areaPercent: number;
  estimatedPots: number;     // 3ml pot estimate based on canvas area
  regionCount: number;
  matchDeltaE?: number;
  isCustomMix?: boolean;
}

export interface PbnLabelPoint {
  x: number;
  y: number;
  radius: number;
  colorIndex: number;        // 1-based
}

export interface PbnWorkerRequest {
  jobId: number;
  width: number;
  height: number;
  rgbaBuffer: ArrayBuffer;
  colours: number;
  colourMerge: number;
  minNumberSizePx: number;
  thinLineMergePx: number;
  showColourBorders: boolean;
  outlineTintPercent: number;
  seed: number;
  canvasAreaCm2: number;
  paletteMode?: PaletteMode;
  fixedShadePool?: FixedShadePool;
}

export interface PbnWorkerResponse {
  jobId: number;
  width: number;
  height: number;
  colourSvgString: string;
  /** Classic monochrome B&W numbered outline SVG (unframed for pixel-aligned split slider). */
  svgString: string;
  /** Soft translucent colour-tinted numbered outline SVG (unframed for pixel-aligned split slider). */
  tintedSvgString: string;
  palette: PbnPaletteSwatch[];
  labels: PbnLabelPoint[];
  pathCount: number;
  regionCount: number;
  elapsedMs: number;
  paletteMatch?: PaletteMatchSummary;
}

export interface PbnPreviewOutput {
  jobId: number;
  width: number;
  height: number;
  colourDataUrl: string;        // Infinite-DPI full colour SVG Blob URL
  plainOutlineDataUrl: string;  // Infinite-DPI classic B&W SVG Blob URL
  tintedOutlineDataUrl: string; // Infinite-DPI soft colour-tinted SVG Blob URL
  colourSvgString: string;
  plainSvgString: string;
  tintedSvgString: string;
  palette: PbnPaletteSwatch[];
  labels: PbnLabelPoint[];
  pathCount: number;
  regionCount: number;
  elapsedMs: number;
  paletteMatch?: PaletteMatchSummary;
}

export interface SavedPreviewRecord {
  refCode: string;
  customerName: string;
  createdAt: string;
  widthCm: number;
  heightCm: number;
  orientation: Orientation;
  colours: number;
  pathCount: number;
  pathLimit: number;
  basePriceInr?: number;
  discountInr?: number;
  priceInr: number;
  tintedCanvas?: boolean;
  outlineTintPercent?: number;
  sellerRef: string | null;
  colourThumbUrl: string;
  outlineThumbUrl: string;
  /** Framed print-ready SVG (includes double border outline frame, crop ticks, and brand logo). */
  svgString: string;
  /** Alternate un-tinted/classic B&W framed print SVG for Admin Studio convenience. */
  plainFramedSvgString?: string;
  palette: PbnPaletteSwatch[];
  settings: PbnSettings;
  status: 'draft' | 'confirmed' | 'paid';
}

export interface OrderRecord {
  orderRef: string;
  externalOrderId: string;
  previewRef: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
  canvasLabel: string;
  colours: number;
  tintedCanvas?: boolean;
  discountInr?: number;
  subtotalInr: number;       // Net kit price after any plain-canvas discount, pre-GST/shipping
  taxInr: number;
  shippingInr: number;
  totalInr: number;          // Gross paid total
  sellerRef: string | null;
  commissionRate: number;    // 0.20 = 20%
  paymentMethod: PaymentMethod;
  status: OrderStatus;
  paidAt: string;
  commissionPaidAt: string | null;
  adminComment: string;
  colourThumbUrl?: string;
}

export interface ResellerRecord {
  id: string;
  sellerRef: string;
  name: string;
  phone: string;
  email: string;
  instagramHandle: string;
  address: string;
  upiNumber: string;
  upiQrDataUrl: string | null;
  onboardedOn: string;
  performanceRating: number; // 1 - 5
  acceptOrders: boolean;
  deleted: boolean;
  createdBy: string;
  approvedBy: string;
  generatedPasswordHint?: string;
}

export interface ResellerOnboardingRequest {
  id: string;
  name: string;
  phone: string;
  email: string;
  instagramHandle: string;
  address: string;
  upiNumber: string;
  upiQrDataUrl: string | null;
  onboardedOn: string;
  submittedBy: string;
  submittedAt: string;
  status: RequestStatus;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string;
  createdSellerRef: string | null;
}

export interface CheckoutSettings {
  shopifyConnected: boolean;
  shopifyStoreDomain: string;
  shopifyClientId: string;
  shopifyScopes: string[];
  razorpayEnabled: boolean;
  razorpayKeyId: string;
  manualUpiEnabled: boolean;
  upiPayeeName: string;
  upiId: string;
  commissionBasis: 'net_subtotal' | 'gross_total';
  commissionPercent: number;
}
