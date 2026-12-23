import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  OnInit,
  ViewChild,
  computed,
  inject,
  signal
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { environment } from '../../../environments/environment';
import { FIXED_SHADE_POOLS } from '../../core/pbn/master-palette';
import { computePhysicalSheetLayout } from '../../core/pbn/pbn-core';
import { SAMPLE_PHOTOS, SamplePhoto } from '../../core/pbn/sample-images';
import { AuthService } from '../../core/services/auth.service';
import { PbnEngineService } from '../../core/services/pbn-engine.service';
import {
  CANVAS_PRESETS,
  COLOUR_TIERS,
  StudioStoreService
} from '../../core/services/studio-store.service';
import { ToastService } from '../../core/services/toast.service';
import type {
  CanvasPreset,
  DifficultyPreset,
  FitMode,
  FixedShadePool,
  ImageTrimRect,
  OrderRecord,
  Orientation,
  PaymentMethod,
  PaletteMode,
  PbnPreviewOutput,
  PbnSettings,
  QualityPreset,
  SavedPreviewRecord
} from '../../core/models/studio.models';

type DesktopLeftTab = 'setup' | 'adjust' | 'guide';
type MobileTab = 'photo' | 'canvas' | 'frame' | 'tune' | 'guide';
type ViewMode = 'original' | 'preview';
type InspectLayer = 'colour' | 'outline';
type RecipeId = 'portrait' | 'landscape' | 'pet' | 'easy';

@Component({
  selector: 'app-studio',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  templateUrl: './studio.component.html',
  styleUrl: './studio.component.css'
})
export class StudioComponent implements OnInit, AfterViewInit, OnDestroy {
  readonly store = inject(StudioStoreService);
  readonly auth = inject(AuthService);
  private readonly engine = inject(PbnEngineService);
  private readonly toast = inject(ToastService);
  private readonly route = inject(ActivatedRoute);

  @ViewChild('stageWrap') stageWrapRef?: ElementRef<HTMLDivElement>;
  @ViewChild('compareStage') compareStageRef?: ElementRef<HTMLDivElement>;

  readonly brandName = environment.brandName;
  readonly colourTiers = COLOUR_TIERS;
  readonly tintSteps: number[] = [12, 18, 26];
  readonly fixedShadePools = FIXED_SHADE_POOLS;
  readonly allPresets = CANVAS_PRESETS;
  readonly samples: SamplePhoto[] = SAMPLE_PHOTOS;
  readonly sampleThumbs = signal<Record<string, string>>({});

  // Exact fitted frame dimensions inside the center gallery stage (zero distortion)
  readonly stageWidth = signal<number | null>(null);
  readonly stageHeight = signal<number | null>(null);
  private resizeObserver: ResizeObserver | null = null;

  // Panel switchers (keep 100% of controls inside viewport with zero scroll)
  readonly leftTab = signal<DesktopLeftTab>('setup');
  readonly mobileTab = signal<MobileTab>('photo');

  // Popovers & helper modals
  readonly tintHintOpen = signal<boolean>(false);
  readonly downloadMenuOpen = signal<boolean>(false);
  readonly guideModalOpen = signal<boolean>(false);

  // Customer & image state
  readonly customerName = signal('');
  readonly activeSourceLabel = signal('Misty Peak Sunrise (Sample)');
  readonly originalFramedUrl = signal<string>('');
  readonly detectedTrim = signal<ImageTrimRect | null>(null);
  readonly isDragOver = signal(false);
  private loadedImage: HTMLImageElement | ImageBitmap | null = null;

  // Settings signal (portrait-friendly defaults + optimal 18% translucent canvas tint)
  readonly settings = signal<PbnSettings>({
    colours: 24,
    paletteMode: 'dynamic',
    fixedShadePool: 72,
    orientation: 'portrait',
    widthCm: 22,
    heightCm: 30,
    difficulty: 'medium',
    quality: 'high',
    fitMode: 'cover',
    autoTrimBorders: true,
    showColourBorders: false,
    tintedCanvas: true,
    outlineTintPercent: 18,
    colourMerge: 5,
    minNumberSizePx: 4,
    thinLineMergePx: 1,
    backgroundBlur: 0,
    subjectFocusBlur: true,
    contrast: 100,
    saturation: 105,
    zoom: 100,
    panX: 0,
    panY: 0,
    seed: 202612
  });

  // Preview output & UX states
  readonly preview = signal<PbnPreviewOutput | null>(null);
  readonly currentOrderSeq = signal<number>(this.store.nextOrderSeq());
  readonly currentRefCode = computed<string>(() => {
    const s = this.settings();
    return this.store.formatOutputId(this.currentOrderSeq(), s.widthCm, s.heightCm);
  });
  readonly hasUnappliedChanges = signal<boolean>(false);
  readonly isProcessing = signal<boolean>(false);
  readonly viewMode = signal<ViewMode>('preview');
  readonly isPeekingOriginal = signal<boolean>(false);
  readonly splitPercent = signal<number>(52);
  readonly autoUpdateCleanup = signal<boolean>(true);

  // Fullscreen vector inspect lightbox
  readonly inspectOpen = signal<boolean>(false);
  readonly inspectLayer = signal<InspectLayer>('outline');
  readonly inspectZoom = signal<number>(1.5);

  // Modals
  readonly checkoutOpen = signal<boolean>(false);
  readonly checkoutStep = signal<'review' | 'pay' | 'confirmed'>('review');
  readonly selectedPayment = signal<PaymentMethod>('shopify');
  readonly checkoutEmail = signal<string>('');
  readonly checkoutPhone = signal<string>('');
  readonly confirmedOrder = signal<OrderRecord | null>(null);
  readonly isSimulatingPay = signal<boolean>(false);

  readonly lookupOpen = signal<boolean>(false);
  readonly lookupQuery = signal<string>('');
  readonly lookupResult = signal<OrderRecord | null>(null);
  readonly lookupNotFound = signal<boolean>(false);

  // Pointer drag state for panning or split slider
  private draggingSlider = false;
  private draggingPan = false;
  private panStartX = 0;
  private panStartY = 0;
  private panOriginX = 0;
  private panOriginY = 0;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly onWindowResize = (): void => this.recomputeStageSize();

  /** Active numbered outline image URL (switches instantly between 18% soft tint and classic B&W). */
  readonly activeOutlineUrl = computed(() => {
    const out = this.preview();
    if (!out) return '';
    return this.settings().tintedCanvas ? out.tintedOutlineDataUrl : out.plainOutlineDataUrl;
  });

  readonly paletteMode = computed<PaletteMode>(() => this.settings().paletteMode ?? 'dynamic');

  readonly fixedShadePool = computed<FixedShadePool>(() => this.settings().fixedShadePool ?? 72);

  // Filtered canvas presets for current orientation
  readonly visiblePresets = computed<
    Array<CanvasPreset & { dispW: number; dispH: number; dispInnerW: number; dispInnerH: number; key: string }>
  >(() => {
    const orient = this.settings().orientation;
    const enabled = this.store.enabledCanvasIds();
    return this.allPresets
      .filter((p) => enabled.includes(p.id))
      .filter((p) => (orient === 'square' ? p.widthCm === p.heightCm : p.widthCm !== p.heightCm))
      .map((p) => {
        const dispW = orient === 'landscape' ? Math.max(p.widthCm, p.heightCm) : Math.min(p.widthCm, p.heightCm);
        const dispH = orient === 'landscape' ? Math.min(p.widthCm, p.heightCm) : Math.max(p.widthCm, p.heightCm);
        const layout = computePhysicalSheetLayout(dispW, dispH);
        return {
          ...p,
          dispW,
          dispH,
          dispInnerW: layout.innerWidthCm,
          dispInnerH: layout.innerHeightCm,
          key: `${dispW}x${dispH}`
        };
      });
  });

  readonly hasRectPresets = computed<boolean>(() => {
    const enabled = this.store.enabledCanvasIds();
    return this.allPresets.some((p) => enabled.includes(p.id) && p.widthCm !== p.heightCm);
  });

  readonly hasSquarePresets = computed<boolean>(() => {
    const enabled = this.store.enabledCanvasIds();
    return this.allPresets.some((p) => enabled.includes(p.id) && p.widthCm === p.heightCm);
  });

  readonly selectedSizeKey = computed(() => {
    const s = this.settings();
    return `${s.widthCm}x${s.heightCm}`;
  });

  /** Base kit price from Admin pricing matrix (before optional 10% plain-white canvas discount). */
  readonly baseKitPriceInr = computed(() => {
    const s = this.settings();
    return this.store.getKitPrice(s.widthCm, s.heightCm, s.colours);
  });

  /** 10% challenge discount when user disables the light colour canvas tint. */
  readonly potentialDiscountInr = computed(() => Math.round(this.baseKitPriceInr() * 0.1));

  readonly plainCanvasDiscountInr = computed(() =>
    this.settings().tintedCanvas ? 0 : this.potentialDiscountInr()
  );

  /** Final net kit subtotal (ex-GST). */
  readonly currentPriceInr = computed(
    () => this.baseKitPriceInr() - this.plainCanvasDiscountInr()
  );

  readonly currentGstInr = computed(() => Math.round(this.currentPriceInr() * 0.12));
  readonly currentShippingInr = computed(() => (this.currentPriceInr() >= 2200 ? 0 : 99));
  readonly currentGrossInr = computed(
    () => this.currentPriceInr() + this.currentGstInr() + this.currentShippingInr()
  );

  readonly pathLimit = computed(() => {
    const s = this.settings();
    return this.store.getPathLimit(s.widthCm, s.heightCm);
  });

  readonly pathRatioPercent = computed(() => {
    const p = this.preview();
    if (!p) return 0;
    return Math.min(100, Math.round((p.pathCount / Math.max(1, this.pathLimit())) * 100));
  });

  readonly exceedsPathLimit = computed(() => {
    const p = this.preview();
    return p !== null && p.pathCount > this.pathLimit();
  });

  /** Exact physical outer & inner painted canvas layout for current selection. */
  readonly activeSheetLayout = computed(() => {
    const s = this.settings();
    return computePhysicalSheetLayout(s.widthCm, s.heightCm);
  });

  /** True physical mm conversion normalized to the 500px reference inner canvas grid. */
  readonly mmPerRefPx = computed(() => {
    const layout = this.activeSheetLayout();
    const { width } = this.engine.getWorkingDimensions(layout.innerWidthCm, layout.innerHeightCm, 500);
    return layout.innerWidthMm / Math.max(1, width);
  });

  readonly minNumberMm = computed(() => (this.settings().minNumberSizePx * this.mmPerRefPx()).toFixed(1));
  readonly thinLineMm = computed(() => (this.settings().thinLineMergePx * this.mmPerRefPx()).toFixed(1));

  readonly canvasAspectRatio = computed(() => {
    const layout = this.activeSheetLayout();
    return `${layout.outerWidthMm} / ${layout.outerHeightMm}`;
  });

  /** Exact proportional border, tick, and compact footer geometry for the live canvas visualizer. */
  readonly sheetVisualizer = computed(() => {
    const l = this.activeSheetLayout();
    const ow = l.outerWidthMm;
    const oh = l.outerHeightMm;
    const minSide = Math.min(l.leftMm, l.rightMm, l.topMm);
    const outerInset = Math.round(minSide * 0.28 * 10) / 10;
    const matInset = Math.round(minSide * 0.14 * 10) / 10;
    const tick = Math.round(minSide * 0.36 * 10) / 10;
    const divOffset = Math.round((matInset + Math.max(1.0, l.bottomMm * 0.1)) * 10) / 10;
    const divY = Math.round((l.topMm + l.innerHeightMm + divOffset) * 10) / 10;
    const bottomTick = Math.round(Math.max(0.8, Math.min(tick, divOffset - matInset - 0.6)) * 10) / 10;
    const sw = this.stageWidth() ?? 420;
    const footerPx = ((oh - outerInset - divY) / oh) * (this.stageHeight() ?? (sw * oh) / ow);

    return {
      viewBox: `0 0 ${ow} ${oh}`,
      ow,
      oh,
      padL: l.leftMm,
      padR: l.rightMm,
      padT: l.topMm,
      aw: l.innerWidthMm,
      ah: l.innerHeightMm,
      outerInset,
      outerW: Math.round((ow - outerInset * 2) * 10) / 10,
      outerH: Math.round((oh - outerInset * 2) * 10) / 10,
      matX: Math.round((l.leftMm - matInset) * 10) / 10,
      matY: Math.round((l.topMm - matInset) * 10) / 10,
      matW: Math.round((l.innerWidthMm + matInset * 2) * 10) / 10,
      matH: Math.round((l.innerHeightMm + matInset * 2) * 10) / 10,
      matInset,
      tick,
      bottomTick,
      divY,
      thinSw: Math.max(0.22, Math.round((Math.max(ow, oh) / 1150) * 100) / 100),
      leftPct: (l.leftMm / ow) * 100,
      rightPct: (l.rightMm / ow) * 100,
      topPct: (l.topMm / oh) * 100,
      bottomPct: (l.bottomMm / oh) * 100,
      footerTopPct: (divY / oh) * 100,
      footerBottomPct: (outerInset / oh) * 100,
      idFontPx: Math.max(7, Math.min(11, Math.round(footerPx * 0.34)))
    };
  });

  readonly activeStep = computed<1 | 2 | 3>(() => {
    if (this.confirmedOrder()) return 3;
    if (this.preview() || this.checkoutOpen()) return 2;
    return 1;
  });

  readonly whatsappUrl = computed(() => {
    const s = this.settings();
    const name = this.customerName().trim() || 'there';
    const mode = s.tintedCanvas ? `Tinted ${s.outlineTintPercent}%` : 'Classic B&W (−10%)';
    const text = encodeURIComponent(
      `Hi ${this.brandName}! I created custom PBN preview ${this.currentRefCode()} (${s.widthCm}x${s.heightCm} cm, ${s.colours} colours, ${mode}, ₹${this.currentPriceInr()}). Name: ${name}.`
    );
    return `https://wa.me/${environment.whatsappNumber}?text=${text}`;
  });

  ngOnInit(): void {
    this.route.queryParamMap.subscribe((params) => {
      const ref = params.get('ref');
      if (ref) {
        this.store.setActiveReferral(ref);
        if (this.store.activeReferral()) {
          this.toast.show(`Partner referral ${this.store.activeReferral()} applied.`);
          requestAnimationFrame(() => this.recomputeStageSize());
        }
      }
    });

    const thumbs: Record<string, string> = {};
    for (const s of this.samples) {
      thumbs[s.id] = s.buildDataUrl();
    }
    this.sampleThumbs.set(thumbs);

    void this.loadSample(this.samples[0], true);
  }

  ngAfterViewInit(): void {
    const el = this.stageWrapRef?.nativeElement;
    if (el && typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.recomputeStageSize());
      this.resizeObserver.observe(el);
    }
    window.addEventListener('resize', this.onWindowResize, { passive: true });
    requestAnimationFrame(() => this.recomputeStageSize());
  }

  ngOnDestroy(): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.resizeObserver?.disconnect();
    window.removeEventListener('resize', this.onWindowResize);
    this.releaseBitmap();
  }

  /** Maximizes canvas preview inside `.stage-wrap` while locking exact physical aspect ratio. */
  private recomputeStageSize(): void {
    const wrap = this.stageWrapRef?.nativeElement;
    if (!wrap) return;
    const style = getComputedStyle(wrap);
    const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
    const padY = (parseFloat(style.paddingTop) || 0) + (parseFloat(style.paddingBottom) || 0);
    const availW = Math.max(120, wrap.clientWidth - padX);
    const availH = Math.max(120, wrap.clientHeight - padY);

    const layout = this.activeSheetLayout();
    const aspect = layout.outerWidthMm / Math.max(1, layout.outerHeightMm);

    let w: number;
    let h: number;
    if (availW / availH > aspect) {
      h = availH;
      w = h * aspect;
    } else {
      w = availW;
      h = w / aspect;
    }

    this.stageWidth.set(Math.floor(w));
    this.stageHeight.set(Math.floor(h));
  }

  private releaseBitmap(): void {
    if (this.loadedImage && 'close' in this.loadedImage) {
      this.loadedImage.close();
    }
    this.loadedImage = null;
  }

  /** Picks the best enabled canvas preset matching the requested orientation. */
  private pickEnabledCanvas(preferredOrient: Orientation): {
    orientation: Orientation;
    widthCm: number;
    heightCm: number;
  } {
    const enabled = this.store.enabledCanvasIds();
    const pool = this.allPresets.filter((p) => enabled.includes(p.id));
    const activePool = pool.length > 0 ? pool : [this.allPresets[0]];
    const matching = activePool.filter((p) =>
      preferredOrient === 'square' ? p.widthCm === p.heightCm : p.widthCm !== p.heightCm
    );
    const chosen = matching[0] ?? activePool[0];
    if (chosen.widthCm === chosen.heightCm) {
      return { orientation: 'square', widthCm: chosen.widthCm, heightCm: chosen.heightCm };
    }
    const orient: Orientation = preferredOrient === 'landscape' ? 'landscape' : 'portrait';
    return {
      orientation: orient,
      widthCm: orient === 'landscape' ? Math.max(chosen.widthCm, chosen.heightCm) : Math.min(chosen.widthCm, chosen.heightCm),
      heightCm: orient === 'landscape' ? Math.min(chosen.widthCm, chosen.heightCm) : Math.max(chosen.widthCm, chosen.heightCm)
    };
  }

  openTipsFromHeader(): void {
    this.tintHintOpen.set(false);
    this.downloadMenuOpen.set(false);
    if (typeof window !== 'undefined' && window.innerWidth <= 960) {
      this.guideModalOpen.set(true);
    } else {
      this.leftTab.set('guide');
    }
  }

  /** Instant switch between soft translucent colour-tinted canvas and classic plain B&W (−10% price). */
  disableTintedCanvas(): void {
    if (this.settings().tintedCanvas) {
      this.toggleTintedCanvas();
    }
  }

  toggleTintedCanvas(): void {
    const next = !this.settings().tintedCanvas;
    this.settings.update((s) => ({ ...s, tintedCanvas: next }));
    if (next) {
      this.toast.show(
        `Coloured guide tint (${this.settings().outlineTintPercent}%) enabled — easier shade matching.`
      );
    } else {
      const saved = Math.round(this.baseKitPriceInr() * 0.1);
      this.toast.show(
        `Plain white B&W challenge canvas enabled — 10% off (save ₹${saved.toLocaleString('en-IN')})!`
      );
    }
  }

  /** Instantaneous (< 1 ms) opacity update between 10% and 30% without re-running K-means. */
  setOutlineTintPercent(pct: number): void {
    const clean = Math.max(10, Math.min(30, Math.round(Number(pct))));
    this.settings.update((s) => ({ ...s, outlineTintPercent: clean, tintedCanvas: true }));
    const cur = this.preview();
    if (cur) {
      this.preview.set(this.engine.reTintPreview(cur, clean));
    }
  }

  toggleTintHint(event: Event): void {
    event.stopPropagation();
    this.downloadMenuOpen.set(false);
    this.tintHintOpen.update((v) => !v);
  }

  toggleDownloadMenu(event: Event): void {
    event.stopPropagation();
    this.tintHintOpen.set(false);
    this.downloadMenuOpen.update((v) => !v);
  }

  closeFloatingPopovers(): void {
    this.tintHintOpen.set(false);
    this.downloadMenuOpen.set(false);
  }

  /** One-click smart presets inside the Photo & Output Guide tab. */
  applySmartRecipe(recipe: RecipeId): void {
    const presets: Record<
      RecipeId,
      { label: string; patch: Partial<PbnSettings> }
    > = {
      portrait: {
        label: 'Portrait / Couple preset',
        patch: {
          colours: 30,
          difficulty: 'hard',
          quality: 'high',
          colourMerge: 4,
          minNumberSizePx: 3,
          thinLineMergePx: 1,
          backgroundBlur: 25,
          subjectFocusBlur: true,
          contrast: 105,
          saturation: 105
        }
      },
      landscape: {
        label: 'Scenic Landscape preset',
        patch: {
          colours: 24,
          difficulty: 'medium',
          quality: 'high',
          colourMerge: 6,
          minNumberSizePx: 4,
          thinLineMergePx: 1,
          backgroundBlur: 0,
          contrast: 105,
          saturation: 112
        }
      },
      pet: {
        label: 'Pet / Fine Fur preset',
        patch: {
          colours: 36,
          difficulty: 'hard',
          quality: 'ultra',
          colourMerge: 3,
          minNumberSizePx: 3,
          thinLineMergePx: 1,
          backgroundBlur: 30,
          subjectFocusBlur: true,
          contrast: 108,
          saturation: 105
        }
      },
      easy: {
        label: 'Bold & Relaxing preset',
        patch: {
          colours: 18,
          difficulty: 'easy',
          quality: 'high',
          colourMerge: 12,
          minNumberSizePx: 7,
          thinLineMergePx: 3,
          backgroundBlur: 15,
          subjectFocusBlur: true,
          contrast: 102,
          saturation: 110
        }
      }
    };

    const chosen = presets[recipe];
    this.settings.update((s) => ({ ...s, ...chosen.patch }));
    this.refreshOriginalFrame();
    this.guideModalOpen.set(false);
    this.toast.show(`Applied ${chosen.label} — updating preview…`);
    void this.createPreview(false);
  }

  toggleLeftTab(): void {
    this.leftTab.update((t) => (t === 'setup' ? 'adjust' : 'setup'));
  }

  async loadSample(sample: SamplePhoto, autoGenerate = true): Promise<void> {
    const url = this.sampleThumbs()[sample.id] || sample.buildDataUrl();
    const img = await this.decodeImageUrl(url);
    this.releaseBitmap();
    this.loadedImage = img;
    this.detectedTrim.set(null);
    this.activeSourceLabel.set(`${sample.label} (Sample)`);
    this.currentOrderSeq.set(this.store.nextOrderSeq());
    const picked = this.pickEnabledCanvas(img.width > img.height ? 'landscape' : 'portrait');
    this.settings.update((s) => ({
      ...s,
      panX: 0,
      panY: 0,
      zoom: 100,
      fitMode: 'cover',
      orientation: picked.orientation,
      widthCm: picked.widthCm,
      heightCm: picked.heightCm
    }));
    this.recomputeStageSize();
    this.refreshOriginalFrame();
    if (autoGenerate) {
      await this.createPreview(false);
    } else {
      this.hasUnappliedChanges.set(true);
    }
  }

  onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) {
      void this.handleUploadedFile(file);
    }
    input.value = '';
  }

  onDragOver(event: DragEvent): void {
    event.preventDefault();
    this.isDragOver.set(true);
  }

  onDragLeave(): void {
    this.isDragOver.set(false);
  }

  onDrop(event: DragEvent): void {
    event.preventDefault();
    this.isDragOver.set(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) {
      void this.handleUploadedFile(file);
    }
  }

  private async handleUploadedFile(file: File): Promise<void> {
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.type)) {
      this.toast.show('Please upload a JPG, PNG, or WebP photograph.');
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      this.toast.show('File exceeds the 15 MB limit. Please pick a smaller image.');
      return;
    }

    try {
      let decoded: HTMLImageElement | ImageBitmap;
      if (typeof createImageBitmap !== 'undefined') {
        decoded = await createImageBitmap(file, { imageOrientation: 'from-image' });
      } else {
        const url = URL.createObjectURL(file);
        decoded = await this.decodeImageUrl(url);
        URL.revokeObjectURL(url);
      }

      this.releaseBitmap();
      this.loadedImage = decoded;
      this.activeSourceLabel.set(file.name);
      this.currentOrderSeq.set(this.store.nextOrderSeq());

      const trim = this.engine.detectSolidBorders(decoded);
      this.detectedTrim.set(trim.trimmed ? trim : null);

      const effW = trim.trimmed ? trim.sw : decoded.width;
      const effH = trim.trimmed ? trim.sh : decoded.height;
      const ratio = effW / Math.max(1, effH);

      const preferredOrient: Orientation =
        ratio > 1.15 ? 'landscape' : ratio >= 0.88 && ratio <= 1.15 ? 'square' : 'portrait';
      const picked = this.pickEnabledCanvas(preferredOrient);

      this.settings.update((s) => ({
        ...s,
        orientation: picked.orientation,
        widthCm: picked.widthCm,
        heightCm: picked.heightCm,
        panX: 0,
        panY: 0,
        zoom: 100,
        fitMode: 'cover',
        autoTrimBorders: true
      }));
      this.preview.set(null);
      this.viewMode.set('original');
      this.hasUnappliedChanges.set(true);
      this.recomputeStageSize();
      this.refreshOriginalFrame();

      if (trim.trimmed) {
        this.toast.show(`Loaded & auto-trimmed ${trim.borderPct}% empty borders. Tap "Create my preview"!`, 3800);
      } else {
        this.toast.show('Photo loaded in browser. Drag to frame, then click "Create my preview".');
      }
    } catch {
      this.toast.show('Could not read that image. Try another JPG, PNG, or WebP file.');
    }
  }

  private decodeImageUrl(url: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = url;
    });
  }

  private refreshOriginalFrame(): void {
    if (!this.loadedImage) return;
    const s = this.settings();
    const layout = this.activeSheetLayout();
    const { width, height } = this.engine.getWorkingDimensions(layout.innerWidthCm, layout.innerHeightCm, 960);
    const canvas = this.engine.renderFramedSource(
      this.loadedImage,
      s,
      width,
      height,
      this.detectedTrim()
    );
    this.originalFramedUrl.set(canvas.toDataURL('image/jpeg', 0.92));
  }

  // Configuration updates
  setColours(count: number): void {
    this.settings.update((s) => ({ ...s, colours: count }));
    this.onCleanupOrPaletteChanged();
  }

  setPaletteMode(mode: PaletteMode): void {
    if (this.paletteMode() === mode) return;
    this.settings.update((s) => ({ ...s, paletteMode: mode }));
    this.onCleanupOrPaletteChanged();
  }

  setFixedShadePool(pool: number | string): void {
    const clean = Number(pool) as FixedShadePool;
    if (!this.fixedShadePools.includes(clean) || this.fixedShadePool() === clean) return;
    this.settings.update((s) => ({ ...s, fixedShadePool: clean }));
    if (this.paletteMode() !== 'dynamic') {
      this.onCleanupOrPaletteChanged();
    }
  }

  setQuality(quality: QualityPreset): void {
    if (this.settings().quality === quality) return;
    this.settings.update((s) => ({ ...s, quality }));
    this.onCleanupOrPaletteChanged();
  }

  setFitMode(fitMode: FitMode): void {
    if (this.settings().fitMode === fitMode) return;
    this.settings.update((s) => ({ ...s, fitMode, panX: 0, panY: 0, zoom: 100 }));
    this.refreshOriginalFrame();
    this.hasUnappliedChanges.set(true);
    if (this.preview() && this.autoUpdateCleanup()) {
      this.scheduleAutoPreview();
    }
  }

  toggleAutoTrim(checked: boolean): void {
    this.settings.update((s) => ({ ...s, autoTrimBorders: checked, panX: 0, panY: 0 }));
    this.refreshOriginalFrame();
    this.hasUnappliedChanges.set(true);
    if (this.preview() && this.autoUpdateCleanup()) {
      this.scheduleAutoPreview();
    }
  }

  toggleColourBorders(checked: boolean): void {
    this.settings.update((s) => ({ ...s, showColourBorders: checked }));
    this.onCleanupOrPaletteChanged();
  }

  setOrientation(orient: Orientation): void {
    const current = this.settings();
    if (current.orientation === orient) return;
    const enabled = this.store.enabledCanvasIds();
    const curMin = Math.min(current.widthCm, current.heightCm);
    const curMax = Math.max(current.widthCm, current.heightCm);
    const curId = `${curMin}x${curMax}`;
    let nextOrient = orient;
    let widthCm = current.widthCm;
    let heightCm = current.heightCm;

    if (orient !== 'square' && curMin !== curMax && enabled.includes(curId)) {
      widthCm = orient === 'landscape' ? curMax : curMin;
      heightCm = orient === 'landscape' ? curMin : curMax;
    } else {
      const picked = this.pickEnabledCanvas(orient);
      nextOrient = picked.orientation;
      widthCm = picked.widthCm;
      heightCm = picked.heightCm;
    }
    this.settings.update((s) => ({ ...s, orientation: nextOrient, widthCm, heightCm, panX: 0, panY: 0 }));
    this.recomputeStageSize();
    this.refreshOriginalFrame();
    this.hasUnappliedChanges.set(true);
    if (this.preview() && this.autoUpdateCleanup()) {
      this.scheduleAutoPreview();
    }
  }

  onCanvasSelectChange(sizeKey: string): void {
    const parts = sizeKey.split('x');
    if (parts.length !== 2) return;
    const dispW = Number(parts[0]);
    const dispH = Number(parts[1]);
    if (!Number.isFinite(dispW) || !Number.isFinite(dispH)) return;
    this.settings.update((s) => ({ ...s, widthCm: dispW, heightCm: dispH }));
    this.recomputeStageSize();
    this.refreshOriginalFrame();
    this.hasUnappliedChanges.set(true);
    if (this.preview() && this.autoUpdateCleanup()) {
      this.scheduleAutoPreview();
    }
  }

  setDifficulty(preset: DifficultyPreset): void {
    const map: Record<DifficultyPreset, { colourMerge: number; minNumberSizePx: number; thinLineMergePx: number }> = {
      easy: { colourMerge: 12, minNumberSizePx: 7, thinLineMergePx: 3 },
      medium: { colourMerge: 5, minNumberSizePx: 4, thinLineMergePx: 1 },
      hard: { colourMerge: 0, minNumberSizePx: 3, thinLineMergePx: 1 }
    };
    this.settings.update((s) => ({ ...s, difficulty: preset, ...map[preset] }));
    this.onCleanupOrPaletteChanged();
  }

  updateNumberSetting(
    key: 'colourMerge' | 'minNumberSizePx' | 'thinLineMergePx' | 'backgroundBlur' | 'contrast' | 'saturation' | 'zoom',
    value: number
  ): void {
    this.settings.update((s) => ({ ...s, [key]: Number(value) }));
    if (key === 'backgroundBlur' || key === 'contrast' || key === 'saturation' || key === 'zoom') {
      this.refreshOriginalFrame();
      this.hasUnappliedChanges.set(true);
      if (this.viewMode() === 'preview' && this.autoUpdateCleanup()) {
        this.scheduleAutoPreview();
      }
    } else {
      this.onCleanupOrPaletteChanged();
    }
  }

  toggleSubjectFocusBlur(checked: boolean): void {
    this.settings.update((s) => ({ ...s, subjectFocusBlur: checked }));
    this.refreshOriginalFrame();
    this.hasUnappliedChanges.set(true);
    if (this.preview() && this.autoUpdateCleanup()) {
      this.scheduleAutoPreview();
    }
  }

  nudgePan(dx: number, dy: number): void {
    this.settings.update((s) => ({
      ...s,
      panX: Math.max(-1, Math.min(1, s.panX + dx)),
      panY: Math.max(-1, Math.min(1, s.panY + dy))
    }));
    this.refreshOriginalFrame();
    this.hasUnappliedChanges.set(true);
    if (this.viewMode() === 'preview' && this.autoUpdateCleanup()) {
      this.scheduleAutoPreview();
    }
  }

  resetPosition(): void {
    this.settings.update((s) => ({ ...s, panX: 0, panY: 0, zoom: 100 }));
    this.refreshOriginalFrame();
    this.hasUnappliedChanges.set(true);
    if (this.viewMode() === 'preview' && this.autoUpdateCleanup()) {
      this.scheduleAutoPreview();
    }
  }

  resetPhotoAdjustments(): void {
    this.settings.update((s) => ({
      ...s,
      contrast: 100,
      saturation: 105,
      zoom: 100,
      backgroundBlur: 0,
      fitMode: 'cover',
      panX: 0,
      panY: 0
    }));
    this.refreshOriginalFrame();
    this.hasUnappliedChanges.set(true);
    if (this.preview() && this.autoUpdateCleanup()) {
      this.scheduleAutoPreview();
    }
  }

  private onCleanupOrPaletteChanged(): void {
    this.hasUnappliedChanges.set(true);
    if (this.preview() && this.autoUpdateCleanup()) {
      this.scheduleAutoPreview();
    }
  }

  private scheduleAutoPreview(): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = setTimeout(() => {
      void this.createPreview(false);
    }, 320);
  }

  async createPreview(persistToStudio = true): Promise<void> {
    if (!this.loadedImage) {
      this.toast.show('Upload a photo or pick a sample first.');
      return;
    }
    this.isProcessing.set(true);
    try {
      const s = this.settings();
      const result = await this.engine.generatePreview(this.loadedImage, s, this.detectedTrim());
      if (!this.engine.isLatestJob(result.jobId)) {
        return;
      }
      this.preview.set(result);
      this.viewMode.set('preview');
      this.hasUnappliedChanges.set(false);
      if (persistToStudio) {
        await this.persistCurrentPreview('draft');
        this.toast.show(
          `Preview ${this.currentRefCode()} ready (${(result.elapsedMs / 1000).toFixed(2)}s · ${result.pathCount.toLocaleString('en-IN')} paths).`
        );
      }
    } catch {
      this.toast.show('Could not generate preview. Try switching quality to Fast.');
    } finally {
      this.isProcessing.set(false);
    }
  }

  private async persistCurrentPreview(
    status: SavedPreviewRecord['status']
  ): Promise<SavedPreviewRecord | null> {
    const out = this.preview();
    if (!out) return null;
    const s = this.settings();
    await this.engine.ensureLogoAsset();

    // Build framed print-ready SVG (awaits brand logo so old placeholder can never appear)
    const activeInnerSvg = s.tintedCanvas ? out.tintedSvgString : out.plainSvgString;
    const framedPrintSvg = await this.engine.buildFramedSvgAsync({
      innerSvg: activeInnerSvg,
      artWidth: out.width,
      artHeight: out.height,
      brandName: this.brandName,
      refCode: this.currentRefCode(),
      customerName: this.customerName(),
      widthCm: s.widthCm,
      heightCm: s.heightCm,
      colours: out.palette.length,
      pathCount: out.pathCount,
      tintedCanvas: s.tintedCanvas,
      outlineTintPercent: s.outlineTintPercent
    });

    const plainFramedSvg = s.tintedCanvas
      ? await this.engine.buildFramedSvgAsync({
          innerSvg: out.plainSvgString,
          artWidth: out.width,
          artHeight: out.height,
          brandName: this.brandName,
          refCode: this.currentRefCode(),
          customerName: this.customerName(),
          widthCm: s.widthCm,
          heightCm: s.heightCm,
          colours: out.palette.length,
          pathCount: out.pathCount,
          tintedCanvas: false,
          outlineTintPercent: 0
        })
      : framedPrintSvg;

    // Framed colour thumbnail JPEG (unwatermarked for Admin Studio print reference)
    const colourThumbUrl = await this.engine.buildBrandedPreviewJpeg({
      innerSvgString: out.colourSvgString,
      srcWidth: out.width,
      srcHeight: out.height,
      brandName: this.brandName,
      customerName: this.customerName(),
      refCode: this.currentRefCode(),
      widthCm: s.widthCm,
      heightCm: s.heightCm,
      colours: out.palette.length,
      pathCount: out.pathCount,
      priceInr: this.currentPriceInr(),
      basePriceInr: this.baseKitPriceInr(),
      tintedCanvas: s.tintedCanvas,
      outlineTintPercent: s.outlineTintPercent,
      isColourGuide: true,
      watermark: false
    });

    const record: SavedPreviewRecord = {
      refCode: this.currentRefCode(),
      customerName: this.customerName().trim() || 'Guest Painter',
      createdAt: new Date().toISOString(),
      widthCm: s.widthCm,
      heightCm: s.heightCm,
      orientation: s.orientation,
      colours: out.palette.length,
      pathCount: out.pathCount,
      pathLimit: this.pathLimit(),
      basePriceInr: this.baseKitPriceInr(),
      discountInr: this.plainCanvasDiscountInr(),
      priceInr: this.currentPriceInr(),
      tintedCanvas: s.tintedCanvas,
      outlineTintPercent: s.outlineTintPercent,
      sellerRef: this.store.activeReferral(),
      colourThumbUrl,
      outlineThumbUrl: colourThumbUrl,
      svgString: framedPrintSvg,
      plainFramedSvgString: plainFramedSvg,
      palette: out.palette,
      settings: { ...s },
      status
    };
    this.store.savePreview(record);
    return record;
  }

  onStageWheel(event: WheelEvent): void {
    if (this.viewMode() !== 'original' || !this.loadedImage) return;
    event.preventDefault();
    const delta = event.deltaY < 0 ? 10 : -10;
    const nextZoom = Math.max(100, Math.min(350, this.settings().zoom + delta));
    if (nextZoom !== this.settings().zoom) {
      this.updateNumberSetting('zoom', nextZoom);
    }
  }

  onSliderPointerDown(event: PointerEvent): void {
    event.preventDefault();
    event.stopPropagation();
    this.draggingSlider = true;
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    this.updateSplitFromClientX(event.clientX);
  }

  onStagePointerDown(event: PointerEvent): void {
    this.closeFloatingPopovers();
    if (this.viewMode() === 'original') {
      event.preventDefault();
      this.draggingPan = true;
      this.panStartX = event.clientX;
      this.panStartY = event.clientY;
      this.panOriginX = this.settings().panX;
      this.panOriginY = this.settings().panY;
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    } else if (this.viewMode() === 'preview' && this.preview()) {
      this.draggingSlider = true;
      (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
      this.updateSplitFromClientX(event.clientX);
    }
  }

  onStagePointerMove(event: PointerEvent): void {
    if (this.draggingSlider) {
      this.updateSplitFromClientX(event.clientX);
    } else if (this.draggingPan && this.loadedImage) {
      const stageEl = this.compareStageRef?.nativeElement;
      const stageW = stageEl?.clientWidth || 400;
      const stageH = stageEl?.clientHeight || 500;
      const { maxOffsetX, maxOffsetY } = this.engine.getPanScaleFactor(
        this.loadedImage,
        this.settings(),
        stageW,
        stageH,
        this.detectedTrim()
      );
      const dxPx = event.clientX - this.panStartX;
      const dyPx = event.clientY - this.panStartY;
      const nextX = maxOffsetX > 1 ? Math.max(-1, Math.min(1, this.panOriginX + dxPx / maxOffsetX)) : 0;
      const nextY = maxOffsetY > 1 ? Math.max(-1, Math.min(1, this.panOriginY + dyPx / maxOffsetY)) : 0;
      this.settings.update((s) => ({ ...s, panX: nextX, panY: nextY }));
      this.refreshOriginalFrame();
      this.hasUnappliedChanges.set(true);
    }
  }

  onStagePointerUp(): void {
    this.draggingSlider = false;
    this.draggingPan = false;
  }

  private updateSplitFromClientX(clientX: number): void {
    const el = this.compareStageRef?.nativeElement;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pct = ((clientX - rect.left) / Math.max(1, rect.width)) * 100;
    this.splitPercent.set(Math.max(2, Math.min(98, pct)));
  }

  openInspect(layer: InspectLayer = 'outline'): void {
    if (!this.preview()) return;
    this.closeFloatingPopovers();
    this.inspectLayer.set(layer);
    this.inspectZoom.set(1.5);
    this.inspectOpen.set(true);
  }

  /** Downloads a crisp framed JPEG output (either Colour Reference or Tinted/B&W PBN Outline) with border frame + logo. */
  async downloadPreviewJpeg(mode: 'colour' | 'outline' = 'colour'): Promise<void> {
    this.downloadMenuOpen.set(false);
    const out = this.preview();
    if (!out) {
      this.toast.show('Generate your PBN preview first.');
      return;
    }
    await this.persistCurrentPreview('draft');
    const s = this.settings();
    const innerSvg =
      mode === 'colour'
        ? out.colourSvgString
        : s.tintedCanvas
        ? out.tintedSvgString
        : out.plainSvgString;

    const dataUrl = await this.engine.buildBrandedPreviewJpeg({
      innerSvgString: innerSvg,
      srcWidth: out.width,
      srcHeight: out.height,
      brandName: this.brandName,
      customerName: this.customerName(),
      refCode: this.currentRefCode(),
      widthCm: s.widthCm,
      heightCm: s.heightCm,
      colours: out.palette.length,
      pathCount: out.pathCount,
      priceInr: this.currentPriceInr(),
      basePriceInr: this.baseKitPriceInr(),
      tintedCanvas: s.tintedCanvas,
      outlineTintPercent: s.outlineTintPercent,
      isColourGuide: mode === 'colour',
      watermark: true
    });

    const a = document.createElement('a');
    a.href = dataUrl;
    const suffix =
      mode === 'colour'
        ? 'colour-preview'
        : s.tintedCanvas
        ? `pbn-tinted-${s.outlineTintPercent}pct`
        : 'pbn-classic-bw';
    a.download = `varnajaalam-${this.currentRefCode()}-${suffix}.jpg`;
    a.click();
    this.toast.show(
      mode === 'colour'
        ? 'Framed colour preview (with border & logo) downloaded!'
        : 'Framed PBN outline preview (with border & logo) downloaded!'
    );
  }

  async openCheckout(): Promise<void> {
    this.closeFloatingPopovers();
    if (!this.preview() || this.hasUnappliedChanges()) {
      await this.createPreview(true);
    } else {
      await this.persistCurrentPreview('draft');
    }
    this.confirmedOrder.set(null);
    this.checkoutStep.set('review');
    this.checkoutOpen.set(true);
  }

  closeCheckout(): void {
    this.checkoutOpen.set(false);
  }

  async applyEasyCleanupAndRetry(): Promise<void> {
    this.setDifficulty('easy');
    await this.createPreview(true);
  }

  proceedToPayment(): void {
    if (this.exceedsPathLimit()) {
      this.toast.show('Reduce detail or choose a larger canvas before paying.');
      return;
    }
    this.checkoutStep.set('pay');
  }

  async completeDemoPayment(): Promise<void> {
    const saved = await this.persistCurrentPreview('confirmed');
    if (!saved) return;
    this.isSimulatingPay.set(true);
    setTimeout(() => {
      const order = this.store.createOrder({
        preview: saved,
        customerName: this.customerName() || 'Guest Painter',
        customerEmail: this.checkoutEmail() || 'customer@example.com',
        customerPhone: this.checkoutPhone() || '9800000000',
        paymentMethod: this.selectedPayment()
      });
      this.currentOrderSeq.set(this.store.nextOrderSeq());
      this.confirmedOrder.set(order);
      this.checkoutStep.set('confirmed');
      this.isSimulatingPay.set(false);
      this.toast.show(`Order ${order.orderRef} recorded in studio ledger!`);
    }, 650);
  }

  openOrderLookup(): void {
    this.closeFloatingPopovers();
    this.lookupOpen.set(true);
    this.lookupNotFound.set(false);
  }

  runOrderLookup(): void {
    const found = this.store.findOrder(this.lookupQuery());
    if (found) {
      this.lookupResult.set(found);
      this.lookupNotFound.set(false);
    } else {
      this.lookupResult.set(null);
      this.lookupNotFound.set(true);
    }
  }

  clearReferral(): void {
    this.store.setActiveReferral(null);
    this.toast.show('Referral link cleared.');
    requestAnimationFrame(() => this.recomputeStageSize());
  }

  formatInr(amount: number): string {
    return `₹${amount.toLocaleString('en-IN')}`;
  }
}
