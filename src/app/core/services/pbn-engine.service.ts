import { Injectable, OnDestroy } from '@angular/core';
import {
  buildFramedPrintSvg,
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
  private pending = new Map<
    number,
    { resolve: (v: PbnPreviewOutput) => void; reject: (e: unknown) => void }
  >();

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
    const { width, height } = this.getWorkingDimensions(settings.widthCm, settings.heightCm, maxEdge);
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
      canvasAreaCm2: settings.widthCm * settings.heightCm,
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
      customerName: params.customerName,
      widthCm: params.widthCm,
      heightCm: params.heightCm,
      colours: params.colours,
      pathCount: params.pathCount,
      modeLabel,
      includeTintDisclaimer: !params.isColourGuide && params.tintedCanvas,
      watermarkText: params.watermarkText
    });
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
   * Builds a crisp 1,600px-wide branded JPEG output file with double border outline frame,
   * corner crop marks, geometric 4-dot Varnajaalam logo, and kit metadata.
   * Supports both full Colour preview and Tinted/Classic B&W numbered PBN outline preview.
   */
  async buildBrandedPreviewJpeg(params: {
    innerSvgString: string;
    srcWidth: number;
    srcHeight: number;
    brandName: string;
    customerName: string;
    refCode: string;
    widthCm: number;
    heightCm: number;
    colours: number;
    pathCount: number;
    priceInr: number;
    basePriceInr?: number;
    tintedCanvas: boolean;
    outlineTintPercent: number;
    isColourGuide: boolean;
    watermark?: boolean;
  }): Promise<string> {
    const blob = new Blob([params.innerSvgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    try {
      const img = await this.loadImage(url);
      const pad = 74;
      const footerH = 152;
      const targetW = 1500;
      const innerW = targetW - pad * 2;
      const imgH = Math.round((params.srcHeight / Math.max(1, params.srcWidth)) * innerW);
      const targetH = imgH + pad * 2 + footerH;

      const c = document.createElement('canvas');
      c.width = targetW;
      c.height = targetH;
      const ctx = c.getContext('2d');
      if (!ctx) return '';

      // Warm paper background
      ctx.fillStyle = '#F6F5F0';
      ctx.fillRect(0, 0, targetW, targetH);

      // Outer border outline frame
      const outer = 24;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(outer, outer, targetW - outer * 2, targetH - outer * 2);
      ctx.strokeStyle = '#B7B4A8';
      ctx.lineWidth = 2;
      ctx.strokeRect(outer, outer, targetW - outer * 2, targetH - outer * 2);

      // Double mat outline around artwork
      const mat = 10;
      ctx.fillStyle = '#FCFBF8';
      ctx.fillRect(pad - mat, pad - mat, innerW + mat * 2, imgH + mat * 2);
      ctx.strokeStyle = '#9AA19D';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(pad - mat, pad - mat, innerW + mat * 2, imgH + mat * 2);

      // Top crop-header line
      ctx.fillStyle = '#76827C';
      ctx.font = '600 15px "Plus Jakarta Sans", Arial, sans-serif';
      ctx.textAlign = 'left';
      const headerLabel = params.isColourGuide
        ? 'COLOUR REFERENCE PREVIEW'
        : params.tintedCanvas
        ? `NUMBERED PBN GUIDE · ${params.outlineTintPercent}% LIGHT TINT`
        : 'CLASSIC B&W NUMBERED PBN GUIDE (−10%)';
      ctx.fillText(`${headerLabel} · ${params.widthCm} × ${params.heightCm} CM`, pad, pad - 24);
      ctx.textAlign = 'right';
      ctx.font = '600 15px ui-monospace, Menlo, monospace';
      ctx.fillText(params.refCode, targetW - pad, pad - 24);

      // Draw crisp vector artwork
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, pad, pad, innerW, imgH);

      // Primary crisp black outline border frame on canvas edge
      ctx.strokeStyle = '#1B2420';
      ctx.lineWidth = 3;
      ctx.strokeRect(pad, pad, innerW, imgH);

      // Four forest-green corner alignment crop ticks
      const tick = 22;
      ctx.strokeStyle = '#1E5643';
      ctx.lineWidth = 2;
      const drawTick = (x1: number, y1: number, x2: number, y2: number): void => {
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      };
      drawTick(pad - mat - tick, pad, pad - mat - 3, pad);
      drawTick(pad, pad - mat - tick, pad, pad - mat - 3);
      drawTick(pad + innerW + mat + 3, pad, pad + innerW + mat + tick, pad);
      drawTick(pad + innerW, pad - mat - tick, pad + innerW, pad - mat - 3);
      drawTick(pad - mat - tick, pad + imgH, pad - mat - 3, pad + imgH);
      drawTick(pad, pad + imgH + mat + 3, pad, pad + imgH + mat + tick);
      drawTick(pad + innerW + mat + 3, pad + imgH, pad + innerW + mat + tick, pad + imgH);
      drawTick(pad + innerW, pad + imgH + mat + 3, pad + innerW, pad + imgH + mat + tick);

      // Optional subtle watermark for customer downloads
      if (params.watermark !== false) {
        ctx.save();
        ctx.fillStyle = params.isColourGuide ? 'rgba(255,255,255,0.48)' : 'rgba(27,36,32,0.22)';
        ctx.font = '700 24px "Plus Jakarta Sans", Arial, sans-serif';
        ctx.textAlign = 'right';
        ctx.fillText(`PREVIEW · ${params.refCode}`, pad + innerW - 20, pad + imgH - 20);
        ctx.restore();
      }

      // Footer divider
      const divY = pad + imgH + 30;
      ctx.strokeStyle = '#E2E0D6';
      ctx.lineWidth = 1.5;
      drawTick(pad, divY, pad + innerW, divY);

      // Geometric 4-dot Varnajaalam brand logo mark
      const lx = pad;
      const ly = divY + 22;
      const ls = 62;
      const lr = 16;
      ctx.fillStyle = '#1E5643';
      ctx.beginPath();
      ctx.moveTo(lx + lr, ly);
      ctx.arcTo(lx + ls, ly, lx + ls, ly + ls, lr);
      ctx.arcTo(lx + ls, ly + ls, lx, ly + ls, lr);
      ctx.arcTo(lx, ly + ls, lx, ly, lr);
      ctx.arcTo(lx, ly, lx + ls, ly, lr);
      ctx.closePath();
      ctx.fill();

      const drawDot = (cx: number, cy: number, col: string): void => {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.arc(lx + cx, ly + cy, 9, 0, Math.PI * 2);
        ctx.fill();
      };
      drawDot(21, 21, '#E79B74');
      drawDot(41, 21, '#F2CC82');
      drawDot(21, 41, '#8CBCA7');
      drawDot(41, 41, '#F6F5F0');

      // Brand wordmark & subtitle
      const tx = lx + ls + 22;
      ctx.textAlign = 'left';
      ctx.fillStyle = '#1B2420';
      ctx.font = '600 32px Georgia, serif';
      ctx.fillText(params.brandName, tx, ly + 30);

      ctx.fillStyle = '#525E58';
      ctx.font = '500 18px "Plus Jakarta Sans", Arial, sans-serif';
      const who = params.customerName.trim() ? `Prepared for ${params.customerName.trim()}  ·  ` : '';
      const canvasType = params.tintedCanvas
        ? `Tinted canvas (${params.outlineTintPercent}% wash)`
        : 'Classic B&W canvas (−10% off)';
      ctx.fillText(`${who}${canvasType}  ·  ${params.colours} colours`, tx, ly + 58);

      // Right-aligned price & path count
      ctx.textAlign = 'right';
      ctx.fillStyle = '#1E5643';
      ctx.font = '700 32px "Plus Jakarta Sans", Arial, sans-serif';
      ctx.fillText(`₹${params.priceInr.toLocaleString('en-IN')}`, targetW - pad, ly + 30);
      ctx.fillStyle = '#76827C';
      ctx.font = '500 17px "Plus Jakarta Sans", Arial, sans-serif';
      const savingsNote =
        !params.tintedCanvas && params.basePriceInr && params.basePriceInr > params.priceInr
          ? `Was ₹${params.basePriceInr.toLocaleString('en-IN')} · `
          : '';
      ctx.fillText(
        `${savingsNote}${params.widthCm} × ${params.heightCm} cm · ${params.pathCount.toLocaleString('en-IN')} paths`,
        targetW - pad,
        ly + 58
      );

      // Bottom disclaimer inside outer border
      ctx.textAlign = 'center';
      ctx.fillStyle = '#76827C';
      ctx.font = '400 13px "Plus Jakarta Sans", Arial, sans-serif';
      const footNote = params.tintedCanvas
        ? 'Note: Faint canvas guide tints are approximate visual cues and may vary slightly from dried acrylic paint shades — always match pots by number. Paint formula locked to Admin Studio.'
        : 'Rolled cotton canvas kit · Classic monochrome challenge edition (10% discount applied) · Production paint formula locked to Admin Studio.';
      ctx.fillText(footNote, targetW / 2, targetH - outer - 18);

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
