import { Injectable, OnDestroy } from '@angular/core';
import {
  buildFramedPrintSvg,
  computePhysicalSheetLayout,
  extractInnerArtworkFromFramedSvg,
  hasLegacyLogoMarkup,
  processPbnImage,
  updateTintedSvgOpacity
} from '../pbn/pbn-core';
import type {
  ImageTrimRect,
  PbnPreviewOutput,
  PbnSettings,
  PbnWorkerRequest,
  PbnWorkerResponse,
  QualityPreset
} from '../models/studio.models';

@Injectable({ providedIn: 'root' })
export class PbnEngineService implements OnDestroy {
  private worker: Worker | null = null;
  private workerBroken = false;
  private latestJobId = 0;
  private activeBlobUrls: string[] = [];
  private cachedLogo: { img: HTMLImageElement; dataUrl: string; aspect: number; includesWordmark: boolean } | null = null;
  private logoLoadPromise: Promise<{ img: HTMLImageElement; dataUrl: string; aspect: number; includesWordmark: boolean } | null> | null = null;
  private pending = new Map<
    number,
    { resolve: (v: PbnPreviewOutput) => void; reject: (e: unknown) => void }
  >();

  constructor() {
    if (typeof window !== 'undefined' && typeof Image !== 'undefined') {
      void this.ensureLogoAsset();
    }
  }

  private blobToDataUrl(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error ?? new Error('FileReader failed'));
      reader.readAsDataURL(blob);
    });
  }

  /** Loads and caches the brand logo once (lossless fetch + data URI) for crisp JPEG & offline SVG exports. */
  ensureLogoAsset(): Promise<{ img: HTMLImageElement; dataUrl: string; aspect: number; includesWordmark: boolean } | null> {
    if (this.cachedLogo) return Promise.resolve(this.cachedLogo);
    if (this.logoLoadPromise) return this.logoLoadPromise;
    if (typeof document === 'undefined' || typeof Image === 'undefined') {
      return Promise.resolve(null);
    }
    const candidates: Array<{ url: string; includesWordmark: boolean; isSvg?: boolean }> = [
      { url: 'logo-side.png', includesWordmark: true },
      { url: 'varnajaalam_horizontal.svg', includesWordmark: true, isSvg: true },
      { url: 'logo-image.png', includesWordmark: false },
      { url: 'varnajaalam_emblem.svg', includesWordmark: false, isSvg: true }
    ];
    this.logoLoadPromise = (async () => {
      for (const cand of candidates) {
        const resolvedUrl = new URL(cand.url, document.baseURI).toString();
        try {
          if (typeof fetch !== 'undefined') {
            const resp = await fetch(resolvedUrl, { cache: 'no-cache' });
            if (resp.ok) {
              const contentType = (resp.headers.get('content-type') || '').toLowerCase();
              if (!contentType.includes('text/html')) {
                const blob = await resp.blob();
                const isSvgBlob = Boolean(cand.isSvg) || blob.type.includes('svg');
                const rawDataUrl = await this.blobToDataUrl(blob);
                const img = await this.loadImage(rawDataUrl);
                const nw = img.naturalWidth || img.width || 0;
                const nh = img.naturalHeight || img.height || 0;
                if (nw > 0 && nh > 0) {
                  const aspect = nw / nh;
                  let dataUrl = rawDataUrl;
                  // Keep embedded SVG data URI compact (<= 600px wide PNG) so localStorage never overflows
                  if (isSvgBlob || nw > 600 || rawDataUrl.length > 90000) {
                    try {
                      const outW = Math.min(Math.max(nw, isSvgBlob ? 600 : nw), 600);
                      const outH = Math.max(1, Math.round(outW / aspect));
                      const c = document.createElement('canvas');
                      c.width = outW;
                      c.height = outH;
                      const ctx = c.getContext('2d');
                      if (ctx) {
                        ctx.imageSmoothingEnabled = true;
                        ctx.imageSmoothingQuality = 'high';
                        ctx.drawImage(img, 0, 0, outW, outH);
                        dataUrl = c.toDataURL('image/png');
                      }
                    } catch {
                      // Keep original data URI if canvas rasterization is blocked
                    }
                  }
                  this.cachedLogo = { img, dataUrl, aspect, includesWordmark: cand.includesWordmark };
                  return this.cachedLogo;
                }
              }
            }
          }
        } catch {
          // Fall back to direct Image load below
        }
        try {
          const img = await this.loadImage(resolvedUrl);
          const nw = img.naturalWidth || img.width || 0;
          const nh = img.naturalHeight || img.height || 0;
          if (nw <= 0 || nh <= 0) continue;
          const aspect = nw / nh;
          const outW = Math.min(nw, 960);
          const outH = Math.max(1, Math.round(outW / aspect));
          const c = document.createElement('canvas');
          c.width = outW;
          c.height = outH;
          const ctx = c.getContext('2d');
          if (!ctx) continue;
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, outW, outH);
          const dataUrl = c.toDataURL('image/png');
          this.cachedLogo = { img, dataUrl, aspect, includesWordmark: cand.includesWordmark };
          return this.cachedLogo;
        } catch {
          // Try next logo candidate
        }
      }
      // Do not permanently cache null so subsequent exports can retry
      this.logoLoadPromise = null;
      return null;
    })();
    return this.logoLoadPromise;
  }

  private ensureWorker(): Worker | null {
    if (this.workerBroken || typeof Worker === 'undefined') {
      return null;
    }
    if (!this.worker) {
      try {
        this.worker = new Worker(new URL('../pbn/pbn.worker', import.meta.url), {
          type: 'module'
        });
        this.worker.onmessage = ({ data }: MessageEvent<PbnWorkerResponse>) => {
          const entry = this.pending.get(data.jobId);
          if (!entry) return;
          this.pending.delete(data.jobId);
          entry.resolve(this.materializeResponse(data));
        };
        this.worker.onerror = () => {
          this.workerBroken = true;
          this.worker?.terminate();
          this.worker = null;
        };
      } catch {
        this.workerBroken = true;
        return null;
      }
    }
    return this.worker;
  }

  /** Maps quality preset to mobile-safe working trace resolution (longest edge in px). */
  getMaxEdgeForQuality(quality: QualityPreset): number {
    const isNarrow = typeof window !== 'undefined' && window.innerWidth <= 768;
    switch (quality) {
      case 'fast':
        return isNarrow ? 440 : 540;
      case 'high':
        return isNarrow ? 600 : 780;
      case 'ultra':
        return isNarrow ? 760 : 1020;
    }
  }

  /** Computes working raster dimensions matching exact canvas aspect ratio. */
  getWorkingDimensions(
    widthCm: number,
    heightCm: number,
    maxEdge = 780
  ): { width: number; height: number } {
    const aspect = widthCm / Math.max(1, heightCm);
    if (aspect >= 1) {
      const width = maxEdge;
      const height = Math.max(160, Math.round(maxEdge / aspect));
      return { width, height };
    }
    const height = maxEdge;
    const width = Math.max(160, Math.round(maxEdge * aspect));
    return { width, height };
  }

  /**
   * Scans the 4 outer edges of an uploaded photo for solid uniform letterboxing /
   * pillarboxing bars (common on Instagram/WhatsApp downloads & screenshots).
   */
  detectSolidBorders(img: HTMLImageElement | ImageBitmap): ImageTrimRect {
    const srcW = img.width;
    const srcH = img.height;
    const full: ImageTrimRect = { sx: 0, sy: 0, sw: srcW, sh: srcH, trimmed: false, borderPct: 0 };
    if (srcW < 40 || srcH < 40) return full;

    const scanMax = 240;
    const scale = Math.min(1, scanMax / Math.max(srcW, srcH));
    const sw = Math.max(24, Math.round(srcW * scale));
    const sh = Math.max(24, Math.round(srcH * scale));

    const c = document.createElement('canvas');
    c.width = sw;
    c.height = sh;
    const ctx = c.getContext('2d');
    if (!ctx) return full;
    ctx.drawImage(img, 0, 0, sw, sh);
    const data = ctx.getImageData(0, 0, sw, sh).data;

    const pxAt = (x: number, y: number): [number, number, number] => {
      const o = (y * sw + x) * 4;
      return [data[o], data[o + 1], data[o + 2]];
    };

    const isNearWhiteOrBlack = (r: number, g: number, b: number): boolean =>
      (r >= 232 && g >= 232 && b >= 232) || (r <= 24 && g <= 24 && b <= 24);

    const rowIsSolidBorder = (y: number): boolean => {
      const [r0, g0, b0] = pxAt(0, y);
      if (!isNearWhiteOrBlack(r0, g0, b0)) return false;
      let matches = 0;
      for (let x = 0; x < sw; x++) {
        const [r, g, b] = pxAt(x, y);
        if (Math.abs(r - r0) + Math.abs(g - g0) + Math.abs(b - b0) <= 32) {
          matches++;
        }
      }
      return matches / sw >= 0.96;
    };

    const colIsSolidBorder = (x: number): boolean => {
      const [r0, g0, b0] = pxAt(x, 0);
      if (!isNearWhiteOrBlack(r0, g0, b0)) return false;
      let matches = 0;
      for (let y = 0; y < sh; y++) {
        const [r, g, b] = pxAt(x, y);
        if (Math.abs(r - r0) + Math.abs(g - g0) + Math.abs(b - b0) <= 32) {
          matches++;
        }
      }
      return matches / sh >= 0.96;
    };

    const maxTrimX = Math.floor(sw * 0.36);
    const maxTrimY = Math.floor(sh * 0.36);

    let left = 0;
    while (left < maxTrimX && colIsSolidBorder(left)) left++;
    let right = sw - 1;
    while (sw - 1 - right < maxTrimX && colIsSolidBorder(right)) right--;
    let top = 0;
    while (top < maxTrimY && rowIsSolidBorder(top)) top++;
    let bottom = sh - 1;
    while (sh - 1 - bottom < maxTrimY && rowIsSolidBorder(bottom)) bottom--;

    if (left > 0) left = Math.min(maxTrimX, left + 1);
    if (right < sw - 1) right = Math.max(sw - 1 - maxTrimX, right - 1);
    if (top > 0) top = Math.min(maxTrimY, top + 1);
    if (bottom < sh - 1) bottom = Math.max(sh - 1 - maxTrimY, bottom - 1);

    const cropW = right - left + 1;
    const cropH = bottom - top + 1;
    const keptRatio = (cropW * cropH) / (sw * sh);
    const borderPct = Math.round((1 - keptRatio) * 100);

    if (borderPct < 3 || cropW < sw * 0.35 || cropH < sh * 0.35) {
      return full;
    }

    return {
      sx: Math.round((left / sw) * srcW),
      sy: Math.round((top / sh) * srcH),
      sw: Math.max(16, Math.round((cropW / sw) * srcW)),
      sh: Math.max(16, Math.round((cropH / sh) * srcH)),
      trimmed: true,
      borderPct
    };
  }

  /**
   * Draws the framed, trimmed, panned, zoomed, blurred, and colour-adjusted source
   * image onto a target canvas matching the exact physical canvas aspect ratio.
   */
  renderFramedSource(
    img: HTMLImageElement | ImageBitmap,
    settings: PbnSettings,
    targetWidth: number,
    targetHeight: number,
    trimRect?: ImageTrimRect | null
  ): HTMLCanvasElement {
    const canvas = document.createElement('canvas');
    canvas.width = targetWidth;
    canvas.height = targetHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return canvas;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const useTrim = settings.autoTrimBorders && trimRect?.trimmed;
    const sx = useTrim && trimRect ? trimRect.sx : 0;
    const sy = useTrim && trimRect ? trimRect.sy : 0;
    const sw = useTrim && trimRect ? trimRect.sw : img.width;
    const sh = useTrim && trimRect ? trimRect.sh : img.height;

    const targetAspect = targetWidth / targetHeight;
    const srcAspect = sw / Math.max(1, sh);

    let baseW: number;
    let baseH: number;
    if (settings.fitMode === 'contain') {
      if (srcAspect > targetAspect) {
        baseW = targetWidth;
        baseH = baseW / srcAspect;
      } else {
        baseH = targetHeight;
        baseW = baseH * srcAspect;
      }
    } else if (srcAspect > targetAspect) {
      baseH = targetHeight;
      baseW = baseH * srcAspect;
    } else {
      baseW = targetWidth;
      baseH = baseW / srcAspect;
    }

    const zoomScale = settings.zoom / 100;
    const drawW = baseW * zoomScale;
    const drawH = baseH * zoomScale;

    const maxOffsetX = Math.max(0, (drawW - targetWidth) / 2);
    const maxOffsetY = Math.max(0, (drawH - targetHeight) / 2);
    const dx = (targetWidth - drawW) / 2 + settings.panX * maxOffsetX;
    const dy = (targetHeight - drawH) / 2 + settings.panY * maxOffsetY;

    const blurPx = (settings.backgroundBlur / 100) * (Math.max(targetWidth, targetHeight) * 0.024);
    const baseFilter = `contrast(${settings.contrast}%) saturate(${settings.saturation}%)`;

    ctx.fillStyle = '#FCFBF8';
    ctx.fillRect(0, 0, targetWidth, targetHeight);

    if (blurPx > 0.2 && settings.subjectFocusBlur) {
      ctx.save();
      ctx.filter = `${baseFilter} blur(${blurPx.toFixed(1)}px)`;
      ctx.drawImage(img, sx, sy, sw, sh, dx, dy, drawW, drawH);
      ctx.restore();

      const sharp = document.createElement('canvas');
      sharp.width = targetWidth;
      sharp.height = targetHeight;
      const sctx = sharp.getContext('2d');
      if (sctx) {
        sctx.imageSmoothingEnabled = true;
        sctx.imageSmoothingQuality = 'high';
        sctx.filter = baseFilter;
        sctx.drawImage(img, sx, sy, sw, sh, dx, dy, drawW, drawH);
        sctx.filter = 'none';
        sctx.globalCompositeOperation = 'destination-in';
        const cx = targetWidth * 0.5;
        const cy = targetHeight * 0.45;
        const rInner = Math.min(targetWidth, targetHeight) * 0.25;
        const rOuter = Math.max(targetWidth, targetHeight) * 0.52;
        const grad = sctx.createRadialGradient(cx, cy, rInner, cx, cy, rOuter);
        grad.addColorStop(0, 'rgba(0,0,0,1)');
        grad.addColorStop(0.58, 'rgba(0,0,0,0.94)');
        grad.addColorStop(1, 'rgba(0,0,0,0)');
        sctx.fillStyle = grad;
        sctx.fillRect(0, 0, targetWidth, targetHeight);
        ctx.drawImage(sharp, 0, 0);
      }
    } else {
      ctx.save();
      ctx.filter = blurPx > 0.2 ? `${baseFilter} blur(${blurPx.toFixed(1)}px)` : baseFilter;
      ctx.drawImage(img, sx, sy, sw, sh, dx, dy, drawW, drawH);
      ctx.restore();
    }

    return canvas;
  }

  /** Returns normalized pan headroom so pointer drags feel 1:1 with screen pixels. */
  getPanScaleFactor(
    img: HTMLImageElement | ImageBitmap,
    settings: PbnSettings,
    stageW: number,
    stageH: number,
    trimRect?: ImageTrimRect | null
  ): { maxOffsetX: number; maxOffsetY: number } {
    const useTrim = settings.autoTrimBorders && trimRect?.trimmed;
    const sw = useTrim && trimRect ? trimRect.sw : img.width;
    const sh = useTrim && trimRect ? trimRect.sh : img.height;
    const targetAspect = stageW / Math.max(1, stageH);
    const srcAspect = sw / Math.max(1, sh);

    let baseW: number;
    let baseH: number;
    if (settings.fitMode === 'contain') {
      if (srcAspect > targetAspect) {
        baseW = stageW;
        baseH = baseW / srcAspect;
      } else {
        baseH = stageH;
        baseW = baseH * srcAspect;
      }
    } else if (srcAspect > targetAspect) {
      baseH = stageH;
      baseW = baseH * srcAspect;
    } else {
      baseW = stageW;
      baseH = baseW / srcAspect;
    }

    const z = settings.zoom / 100;
    return {
      maxOffsetX: Math.max(0, (baseW * z - stageW) / 2),
      maxOffsetY: Math.max(0, (baseH * z - stageH) / 2)
    };
  }

  /** Run the deterministic vector PBN conversion inside a Web Worker. */
  async generatePreview(
    img: HTMLImageElement | ImageBitmap,
    settings: PbnSettings,
    trimRect?: ImageTrimRect | null
  ): Promise<PbnPreviewOutput> {
    const jobId = ++this.latestJobId;
    const maxEdge = this.getMaxEdgeForQuality(settings.quality);
    const layout = computePhysicalSheetLayout(settings.widthCm, settings.heightCm);
    const { width, height } = this.getWorkingDimensions(layout.innerWidthCm, layout.innerHeightCm, maxEdge);
    const framed = this.renderFramedSource(img, settings, width, height, trimRect);
    const ctx = framed.getContext('2d');
    if (!ctx) {
      throw new Error('Could not acquire 2D canvas context');
    }
    const imageData = ctx.getImageData(0, 0, width, height);

    const request: PbnWorkerRequest = {
      jobId,
      width,
      height,
      rgbaBuffer: imageData.data.buffer,
      colours: settings.colours,
      colourMerge: settings.colourMerge,
      minNumberSizePx: settings.minNumberSizePx,
      thinLineMergePx: settings.thinLineMergePx,
      showColourBorders: settings.showColourBorders,
      outlineTintPercent: settings.outlineTintPercent,
      seed: settings.seed,
      canvasAreaCm2: layout.innerWidthCm * layout.innerHeightCm,
      paletteMode: settings.paletteMode ?? 'dynamic',
      fixedShadePool: settings.fixedShadePool ?? 72
    };

    const worker = this.ensureWorker();
    if (worker) {
      return new Promise<PbnPreviewOutput>((resolve, reject) => {
        this.pending.set(jobId, { resolve, reject });
        worker.postMessage(request, [request.rgbaBuffer]);
      });
    }

    const result = await new Promise<PbnWorkerResponse>((resolve) => {
      setTimeout(() => resolve(processPbnImage(request)), 16);
    });
    return this.materializeResponse(result);
  }

  /** Updates the soft canvas tint opacity instantaneously without re-running K-means. */
  reTintPreview(current: PbnPreviewOutput, tintPercent: number): PbnPreviewOutput {
    const nextTintedSvg = updateTintedSvgOpacity(current.tintedSvgString, tintPercent);
    const nextBlob = new Blob([nextTintedSvg], { type: 'image/svg+xml;charset=utf-8' });
    const nextUrl = URL.createObjectURL(nextBlob);

    const oldUrl = current.tintedOutlineDataUrl;
    this.activeBlobUrls = this.activeBlobUrls.filter((u) => u !== oldUrl);
    this.activeBlobUrls.push(nextUrl);
    setTimeout(() => URL.revokeObjectURL(oldUrl), 3000);

    return {
      ...current,
      tintedSvgString: nextTintedSvg,
      tintedOutlineDataUrl: nextUrl
    };
  }

  isLatestJob(jobId: number): boolean {
    return jobId === this.latestJobId;
  }

  private materializeResponse(res: PbnWorkerResponse): PbnPreviewOutput {
    const colBlob = new Blob([res.colourSvgString], { type: 'image/svg+xml;charset=utf-8' });
    const plainBlob = new Blob([res.svgString], { type: 'image/svg+xml;charset=utf-8' });
    const tintedBlob = new Blob([res.tintedSvgString], { type: 'image/svg+xml;charset=utf-8' });
    const colourDataUrl = URL.createObjectURL(colBlob);
    const plainOutlineDataUrl = URL.createObjectURL(plainBlob);
    const tintedOutlineDataUrl = URL.createObjectURL(tintedBlob);

    if (res.jobId === this.latestJobId) {
      const stale = this.activeBlobUrls;
      this.activeBlobUrls = [colourDataUrl, plainOutlineDataUrl, tintedOutlineDataUrl];
      if (stale.length > 0) {
        setTimeout(() => stale.forEach((u) => URL.revokeObjectURL(u)), 4000);
      }
    } else {
      setTimeout(() => {
        URL.revokeObjectURL(colourDataUrl);
        URL.revokeObjectURL(plainOutlineDataUrl);
        URL.revokeObjectURL(tintedOutlineDataUrl);
      }, 2000);
    }

    return {
      jobId: res.jobId,
      width: res.width,
      height: res.height,
      colourDataUrl,
      plainOutlineDataUrl,
      tintedOutlineDataUrl,
      colourSvgString: res.colourSvgString,
      plainSvgString: res.svgString,
      tintedSvgString: res.tintedSvgString,
      palette: res.palette,
      labels: res.labels,
      pathCount: res.pathCount,
      regionCount: res.regionCount,
      elapsedMs: res.elapsedMs,
      paletteMatch: res.paletteMatch
    };
  }

  /** Builds a print-ready framed SVG containing the double border outline frame, crop marks, and logo. */
  buildFramedSvg(params: {
    innerSvg: string;
    artWidth: number;
    artHeight: number;
    brandName: string;
    refCode: string;
    customerName: string;
    widthCm: number;
    heightCm: number;
    colours: number;
    pathCount: number;
    tintedCanvas: boolean;
    outlineTintPercent: number;
    isColourGuide?: boolean;
    watermarkText?: string;
  }): string {
    const modeLabel = params.isColourGuide
      ? 'Colour Reference'
      : params.tintedCanvas
      ? `Tinted Guide (${params.outlineTintPercent}%)`
      : 'Classic B&W (−10%)';

    return buildFramedPrintSvg({
      innerSvg: params.innerSvg,
      artWidth: params.artWidth,
      artHeight: params.artHeight,
      brandName: params.brandName,
      refCode: params.refCode,
      logoDataUrl: this.cachedLogo?.dataUrl,
      logoAspectRatio: this.cachedLogo?.aspect,
      logoIncludesWordmark: this.cachedLogo?.includesWordmark,
      customerName: params.customerName,
      widthCm: params.widthCm,
      heightCm: params.heightCm,
      colours: params.colours,
      pathCount: params.pathCount,
      modeLabel
    });
  }

  /** Async wrapper that guarantees the latest brand logo is loaded before framing an SVG. */
  async buildFramedSvgAsync(params: Parameters<PbnEngineService['buildFramedSvg']>[0]): Promise<string> {
    await this.ensureLogoAsset();
    return this.buildFramedSvg(params);
  }

  /** Upgrades any legacy saved framed SVG to the latest logo & exact physical mm outer sheet layout. */
  async rebrandFramedSvg(
    svgString: string,
    refCode: string,
    brandName: string,
    widthCm?: number,
    heightCm?: number
  ): Promise<string> {
    if (!hasLegacyLogoMarkup(svgString)) {
      return svgString;
    }
    const logo = await this.ensureLogoAsset();
    const extracted = extractInnerArtworkFromFramedSvg(svgString);
    if (extracted) {
      return buildFramedPrintSvg({
        innerSvg: extracted.innerSvg,
        artWidth: extracted.artWidth,
        artHeight: extracted.artHeight,
        brandName,
        refCode,
        widthCm,
        heightCm,
        logoDataUrl: logo?.dataUrl,
        logoAspectRatio: logo?.aspect,
        logoIncludesWordmark: logo?.includesWordmark
      });
    }
    return svgString;
  }

  /**
   * Re-stamps a saved production colour JPEG with the latest Varnajaalam logo & compact physical footer
   * when downloading legacy previews saved in localStorage before the logo/sizing update.
   */
  async rebrandColourJpeg(
    dataUrl: string,
    widthCm: number,
    heightCm: number,
    refCode: string,
    brandName: string,
    svgHint?: string
  ): Promise<string> {
    if (svgHint && !hasLegacyLogoMarkup(svgHint)) {
      return dataUrl;
    }
    const logo = await this.ensureLogoAsset();
    try {
      const srcImg = await this.loadImage(dataUrl);
      const nw = srcImg.naturalWidth || srcImg.width;
      const nh = srcImg.naturalHeight || srcImg.height;
      const pad = 74;
      const innerW = nw - pad * 2;
      if (nw !== 1500 || innerW < 100 || nh < 320) {
        return dataUrl;
      }
      const expectedImgH = Math.round((heightCm / Math.max(1, widthCm)) * innerW);
      const footerTotal = nh - expectedImgH;
      // Legacy note JPEG overhead=300px, previous minimalist=266px, compact-v2=184px
      const overhead = footerTotal >= 283 ? 300 : footerTotal >= 225 ? 266 : 184;
      const imgH = nh - overhead;
      if (imgH < 80) {
        return dataUrl;
      }

      const cropCanvas = document.createElement('canvas');
      cropCanvas.width = innerW;
      cropCanvas.height = imgH;
      const cropCtx = cropCanvas.getContext('2d');
      if (!cropCtx) return dataUrl;
      cropCtx.imageSmoothingEnabled = true;
      cropCtx.imageSmoothingQuality = 'high';
      cropCtx.drawImage(srcImg, pad, pad, innerW, imgH, 0, 0, innerW, imgH);
      const cleanArtDataUrl = cropCanvas.toDataURL('image/png');
      const wrappedInnerSvg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${innerW} ${imgH}" width="${innerW}" height="${imgH}"><image width="${innerW}" height="${imgH}" href="${cleanArtDataUrl}" xlink:href="${cleanArtDataUrl}"/></svg>`;

      if (!logo) {
        return dataUrl;
      }
      return await this.buildBrandedPreviewJpeg({
        innerSvgString: wrappedInnerSvg,
        srcWidth: innerW,
        srcHeight: imgH,
        brandName,
        refCode,
        widthCm,
        heightCm
      });
    } catch {
      return dataUrl;
    }
  }

  /** Rasterizes an SVG string into a crisp data URL (for thumbnails & framed downloads). */
  async rasterizeSvg(
    svgString: string,
    srcWidth: number,
    srcHeight: number,
    maxEdge: number,
    mime: 'image/png' | 'image/jpeg' = 'image/jpeg',
    quality = 0.93
  ): Promise<string> {
    const scale = maxEdge / Math.max(1, Math.max(srcWidth, srcHeight));
    const outW = Math.max(64, Math.round(srcWidth * scale));
    const outH = Math.max(64, Math.round(srcHeight * scale));
    const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    try {
      const img = await this.loadImage(url);
      const c = document.createElement('canvas');
      c.width = outW;
      c.height = outH;
      const ctx = c.getContext('2d');
      if (!ctx) return '';
      ctx.fillStyle = '#F6F5F0';
      ctx.fillRect(0, 0, outW, outH);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, outW, outH);
      return c.toDataURL(mime, quality);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  /**
   * Builds a crisp branded JPEG output file with double border outline frame,
   * corner crop marks, Varnajaalam logo, brand name, and unique ID.
   * Supports both full Colour preview and Tinted/Classic B&W numbered PBN outline preview.
   */
  async buildBrandedPreviewJpeg(params: {
    innerSvgString: string;
    srcWidth: number;
    srcHeight: number;
    brandName: string;
    customerName?: string;
    refCode: string;
    widthCm?: number;
    heightCm?: number;
    colours?: number;
    pathCount?: number;
    priceInr?: number;
    basePriceInr?: number;
    tintedCanvas?: boolean;
    outlineTintPercent?: number;
    isColourGuide?: boolean;
    watermark?: boolean;
  }): Promise<string> {
    const blob = new Blob([params.innerSvgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    try {
      const [img, logo] = await Promise.all([this.loadImage(url), this.ensureLogoAsset()]);
      const targetW = 1500;
      const layout =
        params.widthCm && params.heightCm
          ? computePhysicalSheetLayout(params.widthCm, params.heightCm)
          : null;
      let padL: number;
      let padR: number;
      let padT: number;
      let bottomH: number;
      let innerW: number;
      let imgH: number;
      let targetH: number;

      if (layout) {
        const pxPerMm = targetW / layout.outerWidthMm;
        padL = Math.round(layout.leftMm * pxPerMm);
        padR = Math.round(layout.rightMm * pxPerMm);
        padT = Math.round(layout.topMm * pxPerMm);
        bottomH = Math.round(layout.bottomMm * pxPerMm);
        innerW = targetW - padL - padR;
        imgH = Math.round(layout.innerHeightMm * pxPerMm);
        targetH = padT + imgH + bottomH;
      } else {
        padL = 74;
        padR = 74;
        padT = 74;
        bottomH = 110;
        innerW = targetW - padL - padR;
        imgH = Math.round((params.srcHeight / Math.max(1, params.srcWidth)) * innerW);
        targetH = imgH + padT + bottomH;
      }

      const c = document.createElement('canvas');
      c.width = targetW;
      c.height = targetH;
      const ctx = c.getContext('2d');
      if (!ctx) return '';

      // Warm paper background
      ctx.fillStyle = '#F6F5F0';
      ctx.fillRect(0, 0, targetW, targetH);

      // Outer border outline frame
      const minPad = Math.min(padL, padR, padT);
      const outer = Math.max(8, Math.round(minPad * 0.28));
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(outer, outer, targetW - outer * 2, targetH - outer * 2);
      ctx.strokeStyle = '#B7B4A8';
      ctx.lineWidth = 2;
      ctx.strokeRect(outer, outer, targetW - outer * 2, targetH - outer * 2);

      // Double mat outline around artwork
      const mat = Math.max(4, Math.round(minPad * 0.14));
      ctx.fillStyle = '#FCFBF8';
      ctx.fillRect(padL - mat, padT - mat, innerW + mat * 2, imgH + mat * 2);
      ctx.strokeStyle = '#9AA19D';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(padL - mat, padT - mat, innerW + mat * 2, imgH + mat * 2);

      // Draw crisp vector artwork
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, padL, padT, innerW, imgH);

      // Primary crisp black outline border frame on canvas edge
      ctx.strokeStyle = '#1B2420';
      ctx.lineWidth = 3;
      ctx.strokeRect(padL, padT, innerW, imgH);

      // Four forest-green corner alignment crop ticks (bottom ticks stay above divider)
      const tick = Math.max(8, Math.round(minPad * 0.34));
      const divOffset = mat + Math.max(5, Math.round(bottomH * 0.1));
      const divY = padT + imgH + divOffset;
      const bottomTick = Math.max(3, Math.min(tick, divOffset - mat - 3));
      ctx.strokeStyle = '#1E5643';
      ctx.lineWidth = 2;
      const drawTick = (x1: number, y1: number, x2: number, y2: number): void => {
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      };
      drawTick(padL - mat - tick, padT, padL - mat - 3, padT);
      drawTick(padL, padT - mat - tick, padL, padT - mat - 3);
      drawTick(padL + innerW + mat + 3, padT, padL + innerW + mat + tick, padT);
      drawTick(padL + innerW, padT - mat - tick, padL + innerW, padT - mat - 3);
      drawTick(padL - mat - tick, padT + imgH, padL - mat - 3, padT + imgH);
      drawTick(padL, padT + imgH + mat + 3, padL, padT + imgH + mat + bottomTick);
      drawTick(padL + innerW + mat + 3, padT + imgH, padL + innerW + mat + tick, padT + imgH);
      drawTick(padL + innerW, padT + imgH + mat + 3, padL + innerW, padT + imgH + mat + bottomTick);

      // Footer divider
      ctx.strokeStyle = '#E2E0D6';
      ctx.lineWidth = 1.5;
      drawTick(padL, divY, padL + innerW, divY);

      // Compact brand logo (left) and unique order-frame ID (right) only — no note
      const footerBandH = Math.max(24, targetH - outer - divY);
      const midY = divY + Math.round(footerBandH / 2);
      const titlePx = Math.max(16, Math.round(footerBandH * 0.38));
      const idPx = Math.max(14, Math.round(footerBandH * 0.32));
      ctx.textBaseline = 'middle';
      if (logo) {
        const maxH = Math.max(16, Math.round(footerBandH * (logo.includesWordmark ? 0.62 : 0.56)));
        const maxW = Math.round(innerW * (logo.includesWordmark ? 0.34 : 0.11));
        let drawH = maxH;
        let drawW = Math.round(drawH * logo.aspect);
        if (drawW > maxW) {
          drawW = maxW;
          drawH = Math.max(14, Math.round(drawW / logo.aspect));
        }
        const ly = divY + Math.round((footerBandH - drawH) / 2);
        ctx.drawImage(logo.img, padL, ly, drawW, drawH);
        if (!logo.includesWordmark) {
          ctx.textAlign = 'left';
          ctx.fillStyle = '#1B2420';
          ctx.font = `700 ${titlePx}px "Cinzel Decorative", Georgia, serif`;
          ctx.fillText(params.brandName, padL + drawW + 12, midY);
        }
      } else {
        ctx.textAlign = 'left';
        ctx.fillStyle = '#1B2420';
        ctx.font = `700 ${titlePx}px "Cinzel Decorative", Georgia, serif`;
        ctx.fillText(params.brandName, padL, midY);
      }

      ctx.textAlign = 'right';
      ctx.fillStyle = '#1E5643';
      ctx.font = `700 ${idPx}px ui-monospace, Menlo, monospace`;
      ctx.fillText(params.refCode, targetW - padR, midY);

      return c.toDataURL('image/jpeg', 0.94);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  private loadImage(url: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = url;
    });
  }

  ngOnDestroy(): void {
    this.activeBlobUrls.forEach((u) => URL.revokeObjectURL(u));
    this.activeBlobUrls = [];
    this.worker?.terminate();
    this.worker = null;
  }
}
