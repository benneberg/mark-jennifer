import { lintCampaignOutput } from '../campaign/honestyLint';
import type { AdVariantItem } from '../campaign/schemas';
import type {
  AdFormatId,
  BusinessProfile,
  CampaignIntake,
  CreativeSpec,
  Guardrails,
  HonestyLintIssue,
  ImageAsset,
  TextLayer,
} from '../types';
import { nowIso } from '../utils/dates';
import { generateId } from '../utils/id';
import { AD_FORMATS, getAdFormatDefinition } from './formats';

export const BRAND_DNA_SWATCHES = [
  '#181817', // Obsidian
  '#F4EFE4', // Cream
  '#F3EBD8', // Sand
  '#EBEE2C', // Lime
  '#F27D42', // Tangerine
  '#6B665C', // Warm muted slate
] as const;

export const FONT_STACKS: Record<TextLayer['fontFamily'], string> = {
  sans: 'system-ui, "Segoe UI", Roboto, Arial, sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  display: '"Plus Jakarta Sans", system-ui, "Segoe UI", Roboto, Arial, sans-serif',
};

export interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function clamp(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.min(max, Math.max(min, val));
}

export function clampCropRect(crop: CropRect): CropRect {
  const w = clamp(crop.w, 0.05, 1);
  const h = clamp(crop.h, 0.05, 1);
  const x = clamp(crop.x, 0, Math.max(0, 1 - w));
  const y = clamp(crop.y, 0, Math.max(0, 1 - h));
  return { x, y, w, h };
}

export function computeCoverCrop(
  imgW: number,
  imgH: number,
  targetW: number,
  targetH: number
): CropRect {
  if (imgW <= 0 || imgH <= 0 || targetW <= 0 || targetH <= 0) {
    return { x: 0, y: 0, w: 1, h: 1 };
  }
  const imgAspect = imgW / imgH;
  const targetAspect = targetW / targetH;

  if (Math.abs(imgAspect - targetAspect) < 0.001) {
    return { x: 0, y: 0, w: 1, h: 1 };
  }

  if (imgAspect > targetAspect) {
    // Source is wider -> trim horizontally
    const w = clamp(targetAspect / imgAspect, 0.05, 1);
    return clampCropRect({
      x: (1 - w) / 2,
      y: 0,
      w,
      h: 1,
    });
  }

  // Source is taller -> trim vertically
  const h = clamp(imgAspect / targetAspect, 0.05, 1);
  return clampCropRect({
    x: 0,
    y: (1 - h) / 2,
    w: 1,
    h,
  });
}

export function computeZoomedCrop(
  baseCover: CropRect,
  currentCrop: CropRect,
  zoom: number
): CropRect {
  const clampedZoom = clamp(zoom, 1, 4);
  const newW = clamp(baseCover.w / clampedZoom, 0.05, 1);
  const newH = clamp(baseCover.h / clampedZoom, 0.05, 1);
  const centerX = currentCrop.x + currentCrop.w / 2;
  const centerY = currentCrop.y + currentCrop.h / 2;
  return clampCropRect({
    x: centerX - newW / 2,
    y: centerY - newH / 2,
    w: newW,
    h: newH,
  });
}

export function computeContainRect(
  imgW: number,
  imgH: number,
  targetW: number,
  targetH: number
): { dx: number; dy: number; dw: number; dh: number } {
  if (imgW <= 0 || imgH <= 0 || targetW <= 0 || targetH <= 0) {
    return { dx: 0, dy: 0, dw: targetW, dh: targetH };
  }
  const scale = Math.min(targetW / imgW, targetH / imgH);
  const dw = imgW * scale;
  const dh = imgH * scale;
  return {
    dx: (targetW - dw) / 2,
    dy: (targetH - dh) / 2,
    dw,
    dh,
  };
}

/**
 * Pure word-wrapping helper decoupled from CanvasRenderingContext2D so wrapping
 * behavior can be unit-tested deterministically with any measureText callback.
 */
export function wrapTextLines(
  text: string,
  maxWidthPx: number,
  measureWidth: (str: string) => number
): string[] {
  const cleaned = text.replace(/\r\n/g, '\n');
  if (!cleaned.trim()) return [];
  const effectiveMax = Math.max(20, maxWidthPx);
  const paragraphs = cleaned.split('\n');
  const lines: string[] = [];

  for (const para of paragraphs) {
    const trimmedPara = para.trim();
    if (!trimmedPara) {
      lines.push('');
      continue;
    }

    const words = trimmedPara.split(/\s+/);
    let currentLine = '';

    for (const word of words) {
      if (!currentLine) {
        if (measureWidth(word) <= effectiveMax) {
          currentLine = word;
        } else {
          // Break single oversized token character-by-character
          let chunk = '';
          for (const ch of word) {
            if (chunk && measureWidth(chunk + ch) > effectiveMax) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          currentLine = chunk;
        }
        continue;
      }

      const candidate = `${currentLine} ${word}`;
      if (measureWidth(candidate) <= effectiveMax) {
        currentLine = candidate;
      } else {
        lines.push(currentLine);
        if (measureWidth(word) <= effectiveMax) {
          currentLine = word;
        } else {
          let chunk = '';
          for (const ch of word) {
            if (chunk && measureWidth(chunk + ch) > effectiveMax) {
              lines.push(chunk);
              chunk = ch;
            } else {
              chunk += ch;
            }
          }
          currentLine = chunk;
        }
      }
    }

    if (currentLine) {
      lines.push(currentLine);
    }
  }

  return lines;
}

export function lintCreativeTextLayers(
  spec: Pick<CreativeSpec, 'textLayers' | 'assetId'>,
  intake: Pick<
    CampaignIntake,
    | 'priceAnchor'
    | 'budgetCeiling'
    | 'budgetSek'
    | 'coreOffer'
    | 'notes'
    | 'referencePhoto'
    | 'dateWindow'
    | 'startDate'
    | 'endDate'
  >,
  businessProfile?: BusinessProfile,
  guardrails?: Guardrails
): HonestyLintIssue[] {
  const combinedText = spec.textLayers.map((l) => l.text.trim()).filter(Boolean).join('\n');
  if (!combinedText) return [];

  const svLines = spec.textLayers
    .filter((l) => l.lang === 'sv')
    .map((l) => l.text.trim())
    .filter(Boolean);
  const enLines = spec.textLayers
    .filter((l) => l.lang === 'en')
    .map((l) => l.text.trim())
    .filter(Boolean);

  return lintCampaignOutput({
    kind: 'ad',
    markdown: combinedText,
    structured: {
      variants: [
        {
          angle: 'Creative overlay',
          headlineSv: svLines[0] ?? '',
          headlineEn: enLines[0] ?? '',
          primaryTextSv: svLines.join(' '),
          primaryTextEn: enLines.join(' '),
          cta: '',
          visualDirection: '',
        },
      ],
    },
    intake: {
      ...intake,
      // When the owner attached an uploaded photo asset to the creative, mark reference as supplied
      referencePhoto: spec.assetId ? 'attached-asset' : intake.referencePhoto,
    },
    businessProfile,
    guardrails,
  });
}

export function createDefaultTextLayersForVariant(params: {
  variant?: AdVariantItem;
  variantIndex: number;
  lang: 'sv' | 'en';
  format: AdFormatId;
}): TextLayer[] {
  const { variant, variantIndex, lang, format } = params;
  const fmt = getAdFormatDefinition(format);
  const isTall = fmt.height > fmt.width * 1.4;
  const headline =
    lang === 'sv'
      ? variant?.headlineSv ?? 'Stillhet vid sjön'
      : variant?.headlineEn ?? 'Quiet nights by the lake';
  const cta = variant?.cta ?? (lang === 'sv' ? 'Se lediga datum' : 'View open dates');

  const headlineSize = Math.round(fmt.width * 0.068);
  const ctaSize = Math.round(fmt.width * 0.036);

  return [
    {
      id: generateId(),
      text: headline,
      lang,
      source: { variantIndex, field: 'headline' },
      fontFamily: 'display',
      fontSize: headlineSize,
      fontWeight: 700,
      color: '#F4EFE4',
      align: 'left',
      x: 0.08,
      y: isTall ? 0.56 : 0.48,
      maxWidth: 0.84,
      shadow: true,
    },
    {
      id: generateId(),
      text: cta,
      lang,
      source: { variantIndex, field: 'cta' },
      fontFamily: 'sans',
      fontSize: ctaSize,
      fontWeight: 600,
      color: '#181817',
      align: 'left',
      x: 0.08,
      y: isTall ? 0.72 : 0.74,
      maxWidth: 0.72,
      shadow: false,
      backgroundScrim: { color: '#EBEE2C', opacity: 0.94 },
    },
  ];
}

export function syncCreativeLayersFromAdVariant(
  spec: CreativeSpec,
  variant: AdVariantItem,
  lang: 'sv' | 'en'
): CreativeSpec {
  const updatedLayers = spec.textLayers.map((layer) => {
    if (!layer.source || layer.source.field === 'custom') return layer;
    if (layer.source.field === 'headline') {
      return {
        ...layer,
        lang,
        text: lang === 'sv' ? variant.headlineSv : variant.headlineEn,
      };
    }
    if (layer.source.field === 'primary') {
      return {
        ...layer,
        lang,
        text: lang === 'sv' ? variant.primaryTextSv : variant.primaryTextEn,
      };
    }
    if (layer.source.field === 'cta') {
      return {
        ...layer,
        lang,
        text: variant.cta,
      };
    }
    return layer;
  });

  return {
    ...spec,
    textLayers: updatedLayers,
    updatedAt: nowIso(),
  };
}

export function createDefaultCreativeSpec(params: {
  packageId: string;
  adDeliverableId: string;
  variantIndex: number;
  format: AdFormatId;
  variant?: AdVariantItem;
  lang: 'sv' | 'en';
  asset?: ImageAsset;
  intake?: CampaignIntake;
  businessProfile?: BusinessProfile;
  guardrails?: Guardrails;
}): CreativeSpec {
  const fmt = getAdFormatDefinition(params.format);
  const crop = params.asset
    ? computeCoverCrop(params.asset.width, params.asset.height, fmt.width, fmt.height)
    : { x: 0, y: 0, w: 1, h: 1 };

  const textLayers = createDefaultTextLayersForVariant({
    variant: params.variant,
    variantIndex: params.variantIndex,
    lang: params.lang,
    format: params.format,
  });

  const base: CreativeSpec = {
    id: `${params.adDeliverableId}-v${params.variantIndex}-${params.format}`,
    packageId: params.packageId,
    adDeliverableId: params.adDeliverableId,
    variantIndex: params.variantIndex,
    format: params.format,
    ...(params.asset ? { assetId: params.asset.id } : {}),
    crop,
    fitMode: 'fill',
    textLayers,
    overlayScrimOpacity: 0.25,
    lintIssues: [],
    updatedAt: nowIso(),
  };

  if (params.intake) {
    base.lintIssues = lintCreativeTextLayers(
      base,
      params.intake,
      params.businessProfile,
      params.guardrails
    );
  }
  return base;
}

function hexToRgba(hex: string, opacity: number): string {
  const clean = hex.replace('#', '');
  const safeHex =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '0').slice(0, 6);
  const r = parseInt(safeHex.slice(0, 2), 16) || 0;
  const g = parseInt(safeHex.slice(2, 4), 16) || 0;
  const b = parseInt(safeHex.slice(4, 6), 16) || 0;
  return `rgba(${r}, ${g}, ${b}, ${clamp(opacity, 0, 1)})`;
}

async function ensureFontsLoaded(layers: TextLayer[]): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts?.load) return;
  const specs = new Set<string>();
  for (const layer of layers) {
    const stack = FONT_STACKS[layer.fontFamily] ?? FONT_STACKS.sans;
    specs.add(`${layer.fontWeight} 32px ${stack}`);
  }
  await Promise.all(
    Array.from(specs).map((spec) => document.fonts.load(spec).catch(() => []))
  );
}

export interface RenderCreativeOptions {
  logoAsset?: ImageAsset | null;
  showSafeZone?: boolean;
  mime?: 'image/jpeg' | 'image/png';
  quality?: number;
}

export async function renderCreativeToCanvas(
  canvas: HTMLCanvasElement,
  spec: CreativeSpec,
  asset: ImageAsset | null | undefined,
  format: AdFormatId | { width: number; height: number; safeZone?: { topPct: number; bottomPct: number; sidePct: number } },
  options?: RenderCreativeOptions
): Promise<void> {
  const fmt =
    typeof format === 'string'
      ? getAdFormatDefinition(format)
      : format;
  const W = Math.max(1, Math.round(fmt.width));
  const H = Math.max(1, Math.round(fmt.height));

  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== H) canvas.height = H;

  await ensureFontsLoaded(spec.textLayers);

  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize Canvas 2D context.');

  // Base background
  ctx.fillStyle = '#181817';
  ctx.fillRect(0, 0, W, H);

  // 1. Photo layer
  if (asset?.blob) {
    const bitmap = await createImageBitmap(asset.blob);
    try {
      if (spec.fitMode === 'fit') {
        const dest = computeContainRect(bitmap.width, bitmap.height, W, H);
        ctx.drawImage(bitmap, dest.dx, dest.dy, dest.dw, dest.dh);
      } else {
        const crop = clampCropRect(spec.crop);
        const sx = crop.x * bitmap.width;
        const sy = crop.y * bitmap.height;
        const sw = crop.w * bitmap.width;
        const sh = crop.h * bitmap.height;
        ctx.drawImage(bitmap, sx, sy, sw, sh, 0, 0, W, H);
      }
    } finally {
      bitmap.close();
    }
  } else {
    // Subtle neutral atmosphere placeholder grid when no photo selected yet
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, '#262523');
    grad.addColorStop(1, '#141413');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
  }

  // 2. Global scrim for legibility
  const scrimOpacity = clamp(spec.overlayScrimOpacity ?? 0, 0, 0.85);
  if (scrimOpacity > 0) {
    ctx.fillStyle = `rgba(24, 24, 23, ${scrimOpacity})`;
    ctx.fillRect(0, 0, W, H);
  }

  // 3. Logo overlay (if enabled & available)
  if (spec.logoOverlay && options?.logoAsset?.blob) {
    const logoBitmap = await createImageBitmap(options.logoAsset.blob);
    try {
      const logoW = clamp(spec.logoOverlay.widthPct, 0.05, 0.6) * W;
      const ratio = logoBitmap.height / Math.max(1, logoBitmap.width);
      const logoH = logoW * ratio;
      const lx = clamp(spec.logoOverlay.x, 0, 0.95) * W;
      const ly = clamp(spec.logoOverlay.y, 0, 0.95) * H;
      ctx.save();
      ctx.globalAlpha = clamp(spec.logoOverlay.opacity, 0.05, 1);
      ctx.drawImage(logoBitmap, lx, ly, logoW, logoH);
      ctx.restore();
    } finally {
      logoBitmap.close();
    }
  }

  // 4. Text layers
  for (const layer of spec.textLayers) {
    if (!layer.text.trim()) continue;
    const fontSize = clamp(layer.fontSize, 12, 240);
    const stack = FONT_STACKS[layer.fontFamily] ?? FONT_STACKS.sans;
    ctx.font = `${layer.fontWeight} ${fontSize}px ${stack}`;
    ctx.textBaseline = 'top';

    const boxMaxWidth = clamp(layer.maxWidth, 0.1, 1) * W;
    const lines = wrapTextLines(layer.text, boxMaxWidth, (s) => ctx.measureText(s).width);
    if (lines.length === 0) continue;

    const lineHeight = fontSize * 1.24;
    const boxLeft = clamp(layer.x, 0, 0.95) * W;
    const boxTop = clamp(layer.y, 0, 0.95) * H;

    if (layer.backgroundScrim && layer.backgroundScrim.opacity > 0) {
      const padX = Math.round(fontSize * 0.45);
      const padY = Math.round(fontSize * 0.28);
      const maxLineWidth = Math.max(...lines.map((l) => ctx.measureText(l).width));
      const rectW = Math.min(boxMaxWidth, maxLineWidth) + padX * 2;
      const rectH = lines.length * lineHeight + padY * 2;
      let rectX = boxLeft - padX;
      if (layer.align === 'center') {
        rectX = boxLeft + (boxMaxWidth - rectW) / 2;
      } else if (layer.align === 'right') {
        rectX = boxLeft + boxMaxWidth - rectW + padX;
      }
      ctx.fillStyle = hexToRgba(layer.backgroundScrim.color, layer.backgroundScrim.opacity);
      ctx.beginPath();
      const radius = Math.min(18, Math.round(fontSize * 0.35));
      if (typeof ctx.roundRect === 'function') {
        ctx.roundRect(rectX, boxTop - padY, rectW, rectH, radius);
      } else {
        ctx.rect(rectX, boxTop - padY, rectW, rectH);
      }
      ctx.fill();
    }

    ctx.save();
    if (layer.shadow) {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
      ctx.shadowBlur = Math.max(4, Math.round(fontSize * 0.25));
      ctx.shadowOffsetY = Math.max(2, Math.round(fontSize * 0.06));
    }
    ctx.fillStyle = layer.color;
    ctx.textAlign = layer.align;

    lines.forEach((line, idx) => {
      let drawX = boxLeft;
      if (layer.align === 'center') {
        drawX = boxLeft + boxMaxWidth / 2;
      } else if (layer.align === 'right') {
        drawX = boxLeft + boxMaxWidth;
      }
      ctx.fillText(line, drawX, boxTop + idx * lineHeight);
    });
    ctx.restore();
  }

  // 5. Optional Safe Zone preview overlay (NEVER rendered into downloads)
  if (options?.showSafeZone && fmt.safeZone) {
    const topPx = (fmt.safeZone.topPct / 100) * H;
    const bottomPx = (fmt.safeZone.bottomPct / 100) * H;
    const sidePx = (fmt.safeZone.sidePct / 100) * W;

    ctx.save();
    ctx.fillStyle = 'rgba(242, 125, 66, 0.22)';
    ctx.fillRect(0, 0, W, topPx);
    ctx.fillRect(0, H - bottomPx, W, bottomPx);
    ctx.fillRect(0, topPx, sidePx, H - topPx - bottomPx);
    ctx.fillRect(W - sidePx, topPx, sidePx, H - topPx - bottomPx);

    ctx.strokeStyle = 'rgba(242, 125, 66, 0.9)';
    ctx.lineWidth = Math.max(3, Math.round(W * 0.003));
    ctx.setLineDash([14, 10]);
    ctx.strokeRect(sidePx, topPx, W - sidePx * 2, H - topPx - bottomPx);
    ctx.restore();
  }
}

export async function renderCreative(
  spec: CreativeSpec,
  asset: ImageAsset | null | undefined,
  format: AdFormatId | { width: number; height: number; safeZone?: { topPct: number; bottomPct: number; sidePct: number } },
  options?: RenderCreativeOptions
): Promise<Blob> {
  const fmt =
    typeof format === 'string'
      ? getAdFormatDefinition(format)
      : format;

  const canvas = document.createElement('canvas');
  canvas.width = fmt.width;
  canvas.height = fmt.height;

  await renderCreativeToCanvas(canvas, spec, asset, fmt, options);

  const mime = options?.mime ?? 'image/jpeg';
  const quality = mime === 'image/jpeg' ? options?.quality ?? 0.92 : undefined;

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Failed to export creative image blob.'));
      },
      mime,
      quality
    );
  });
}

export async function buildVariantCreativesZip(params: {
  formats: AdFormatId[];
  resolveSpec: (fmt: AdFormatId) => CreativeSpec;
  assetsById: Map<string, ImageAsset>;
  variantIndex: number;
  baseFilename?: string;
}): Promise<{ filename: string; bytes: Uint8Array }> {
  const { createZipBytes } = await import('../campaign/exportPackage');
  const entries: Array<{ name: string; content: string | Uint8Array }> = [];

  for (const fmt of params.formats) {
    const spec = params.resolveSpec(fmt);
    const asset = spec.assetId ? params.assetsById.get(spec.assetId) : undefined;
    const logoAsset = spec.logoOverlay?.assetId
      ? params.assetsById.get(spec.logoOverlay.assetId)
      : undefined;
    const blob = await renderCreative(spec, asset, AD_FORMATS[fmt], {
      logoAsset,
      showSafeZone: false,
      mime: 'image/jpeg',
      quality: 0.92,
    });
    const bytes = new Uint8Array(await blob.arrayBuffer());
    entries.push({
      name: `variant-${params.variantIndex + 1}-${fmt}-${AD_FORMATS[fmt].width}x${AD_FORMATS[fmt].height}.jpg`,
      content: bytes,
    });
  }

  const slug =
    (params.baseFilename ?? 'ad-creatives')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'ad-creatives';

  return {
    filename: `${slug}-variant-${params.variantIndex + 1}-creatives.zip`,
    bytes: createZipBytes(entries),
  };
}
