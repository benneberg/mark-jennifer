import type { BusinessProfile } from '../types';
import { escapeHtml, sanitizeBookingUrl } from '../utils/html';
import type { LandingDeliverableData } from './schemas';

export type LandingRenderMode = 'html_block' | 'gutenberg_blocks';

export interface LandingImageSlot {
  src: string;
  alt: string;
}

export interface LandingRenderOptions {
  lang: 'sv' | 'en';
  mode: LandingRenderMode;
  images?: {
    hero?: LandingImageSlot;
    sections?: Record<number, LandingImageSlot>;
  };
  bookingUrl?: string;
  embedImages?: 'placeholders' | 'base64';
  facts?: {
    openNightsOrCapacity?: string;
    priceAnchor?: string;
    dateWindow?: string;
  };
}

export const LANDING_PALETTE = {
  bg: '#F4EFE4',
  surface: '#FFFFFF',
  card: '#FAF7F0',
  text: '#181817',
  muted: '#57534A',
  accent: '#EBEE2C',
  accentHover: '#E0E322',
  border: '#DDD5C4',
} as const;

export const LANDING_BASE64_WARNING_BYTES = 300 * 1024; // 300 kB

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = Number.parseInt(full, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function linearizeChannel(channel8Bit: number): number {
  const c = channel8Bit / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex);
  return (
    0.2126 * linearizeChannel(r) +
    0.7152 * linearizeChannel(g) +
    0.0722 * linearizeChannel(b)
  );
}

export function computeContrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

export function getLandingContrastAudit(): Array<{
  pair: string;
  fg: string;
  bg: string;
  ratio: number;
}> {
  const pairs: Array<[string, string, string]> = [
    ['Primary text on Cream background', LANDING_PALETTE.text, LANDING_PALETTE.bg],
    ['Primary text on Card surface', LANDING_PALETTE.text, LANDING_PALETTE.card],
    ['Primary text on White surface', LANDING_PALETTE.text, LANDING_PALETTE.surface],
    ['Button text on Lime CTA', LANDING_PALETTE.text, LANDING_PALETTE.accent],
    ['Muted text on Cream background', LANDING_PALETTE.muted, LANDING_PALETTE.bg],
    ['Muted text on Card surface', LANDING_PALETTE.muted, LANDING_PALETTE.card],
  ];
  return pairs.map(([pair, fg, bg]) => ({
    pair,
    fg,
    bg,
    ratio: Number(computeContrastRatio(fg, bg).toFixed(2)),
  }));
}

export function sanitizeLandingImageSrc(
  rawSrc: string | undefined,
  fallback = '{{HERO_IMAGE_URL}}'
): string {
  const trimmed = rawSrc?.trim();
  if (!trimmed) return fallback;
  if (/^\{\{[A-Z0-9_]+\}\}$/.test(trimmed)) {
    return trimmed;
  }
  if (/^data:image\/(?:jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    return trimmed;
  }
  return fallback;
}

function splitCleanParagraphs(text: string): string[] {
  return text
    .split(/\r?\n+/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
}

function cleanSingleLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function buildFactItems(
  profile: Pick<BusinessProfile, 'location'>,
  facts?: LandingRenderOptions['facts'],
  lang: 'sv' | 'en' = 'en'
): string[] {
  const items: string[] = [];
  if (profile.location?.trim()) {
    items.push(cleanSingleLine(profile.location));
  }
  if (facts?.dateWindow?.trim()) {
    items.push(cleanSingleLine(facts.dateWindow));
  }
  if (facts?.openNightsOrCapacity?.trim()) {
    items.push(cleanSingleLine(facts.openNightsOrCapacity));
  }
  if (facts?.priceAnchor?.trim()) {
    items.push(cleanSingleLine(facts.priceAnchor));
  }
  if (items.length === 0) {
    items.push(lang === 'sv' ? 'Begränsat antal datum' : 'Limited seasonal availability');
  }
  return items;
}

const SCOPED_LANDING_CSS = [
  `.ht-landing{--ht-bg:${LANDING_PALETTE.bg};--ht-surface:${LANDING_PALETTE.surface};--ht-card:${LANDING_PALETTE.card};--ht-text:${LANDING_PALETTE.text};--ht-muted:${LANDING_PALETTE.muted};--ht-accent:${LANDING_PALETTE.accent};--ht-accent-hover:${LANDING_PALETTE.accentHover};--ht-border:${LANDING_PALETTE.border};background:var(--ht-bg);color:var(--ht-text);font-family:system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;line-height:1.55;padding:clamp(24px,4vw,56px) clamp(16px,4vw,32px);border-radius:18px}`,
  `.ht-landing *,.ht-landing *::before,.ht-landing *::after{box-sizing:border-box}`,
  `.ht-landing .ht-inner{max-width:960px;margin:0 auto;display:grid;gap:clamp(20px,3vw,36px)}`,
  `.ht-landing .ht-hero{background:var(--ht-card);border:1px solid var(--ht-border);border-radius:18px;padding:clamp(20px,4vw,44px);display:grid;gap:18px}`,
  `.ht-landing .ht-eyebrow{font-size:12px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:var(--ht-muted);margin:0}`,
  `.ht-landing .ht-title{font-size:clamp(1.75rem,4vw,2.75rem);line-height:1.15;letter-spacing:-0.02em;font-weight:600;margin:0;color:var(--ht-text)}`,
  `.ht-landing .ht-subtitle{font-size:clamp(1rem,2vw,1.2rem);color:var(--ht-muted);margin:0;max-width:62ch}`,
  `.ht-landing .ht-hero-media{margin:0;border-radius:14px;overflow:hidden;border:1px solid var(--ht-border);background:var(--ht-surface)}`,
  `.ht-landing .ht-hero-img{display:block;width:100%;height:auto;max-height:480px;object-fit:cover}`,
  `.ht-landing .ht-actions{display:flex;flex-wrap:wrap;gap:12px;align-items:center}`,
  `.ht-landing .ht-btn{display:inline-flex;align-items:center;justify-content:center;min-height:46px;padding:12px 24px;border-radius:999px;background:var(--ht-accent);color:var(--ht-text);font-weight:700;font-size:15px;text-decoration:none;border:1px solid rgba(24,24,23,0.14)}`,
  `.ht-landing .ht-btn:hover,.ht-landing .ht-btn:focus-visible{background:var(--ht-accent-hover);outline:2px solid var(--ht-text);outline-offset:2px}`,
  `.ht-landing .ht-video-slot{background:var(--ht-surface);border:1px dashed var(--ht-muted);border-radius:16px;padding:20px;display:grid;gap:6px}`,
  `.ht-landing .ht-video-title{margin:0;font-size:15px;font-weight:700;color:var(--ht-text)}`,
  `.ht-landing .ht-video-note{margin:0;font-size:14px;color:var(--ht-muted)}`,
  `.ht-landing .ht-grid{display:grid;grid-template-columns:1fr;gap:16px}`,
  `.ht-landing .ht-card{background:var(--ht-surface);border:1px solid var(--ht-border);border-radius:16px;padding:20px;display:grid;gap:10px;align-content:start}`,
  `.ht-landing .ht-card-title{margin:0;font-size:clamp(1.1rem,2vw,1.3rem);font-weight:600;color:var(--ht-text)}`,
  `.ht-landing .ht-card-body{margin:0;font-size:15px;color:var(--ht-muted)}`,
  `.ht-landing .ht-section-media{margin:4px 0 0;border-radius:12px;overflow:hidden;border:1px solid var(--ht-border)}`,
  `.ht-landing .ht-section-img{display:block;width:100%;height:auto;object-fit:cover}`,
  `.ht-landing .ht-footer-cta{background:var(--ht-card);border:1px solid var(--ht-border);border-radius:18px;padding:clamp(20px,3vw,32px);display:flex;flex-direction:column;gap:14px;align-items:flex-start}`,
  `.ht-landing .ht-facts{margin:0;font-size:14px;color:var(--ht-muted);font-weight:500}`,
  `@media (min-width:680px){.ht-landing .ht-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.ht-landing .ht-footer-cta{flex-direction:row;align-items:center;justify-content:space-between}}`,
].join('');

function renderCustomHtmlBlock(
  data: LandingDeliverableData,
  profile: Pick<BusinessProfile, 'businessName' | 'location' | 'bookingUrl' | 'website'>,
  opts: LandingRenderOptions
): string {
  const { lang } = opts;
  const heroHeadline = cleanSingleLine(lang === 'sv' ? data.heroHeadlineSv : data.heroHeadlineEn);
  const subheadline = cleanSingleLine(lang === 'sv' ? data.subheadlineSv : data.subheadlineEn);
  const cta = cleanSingleLine(lang === 'sv' ? data.ctaSv : data.ctaEn);
  const bookingHref = escapeHtml(
    sanitizeBookingUrl(opts.bookingUrl ?? profile.bookingUrl ?? profile.website, '#book')
  );

  const heroSrc = escapeHtml(
    sanitizeLandingImageSrc(
      opts.embedImages === 'base64' ? opts.images?.hero?.src : opts.images?.hero?.src,
      '{{HERO_IMAGE_URL}}'
    )
  );
  const defaultHeroAlt =
    lang === 'sv'
      ? `Atmosfärbild för ${profile.businessName}`
      : `Seasonal atmosphere photo for ${profile.businessName}`;
  const heroAlt = escapeHtml(cleanSingleLine(opts.images?.hero?.alt || defaultHeroAlt));

  const videoHeading =
    lang === 'sv' ? 'Kort videoklipp (lägg till här)' : 'Short video clip (add your video here)';
  const videoHelp =
    lang === 'sv'
      ? 'Ersätt denna ruta i WordPress med ditt korta videoblock (6–15 s stilla natur- eller bastuatmosfär).'
      : 'Replace this box in WordPress with a Video block showing your short atmospheric clip (no auto-embed).';

  const sectionCards = (data.sections ?? [])
    .map((sec, idx) => {
      const title = escapeHtml(cleanSingleLine(sec.title));
      const rawBody = lang === 'sv' ? sec.bodySv : sec.bodyEn;
      const paragraphs = splitCleanParagraphs(rawBody)
        .map((p) => `<p class="ht-card-body">${escapeHtml(p)}</p>`)
        .join('');
      const secImg = opts.images?.sections?.[idx];
      const secMedia = secImg
        ? `<figure class="ht-section-media"><img class="ht-section-img" src="${escapeHtml(
            sanitizeLandingImageSrc(secImg.src, `{{SECTION_${idx + 1}_IMAGE_URL}}`)
          )}" alt="${escapeHtml(cleanSingleLine(secImg.alt || sec.title))}" loading="lazy"/></figure>`
        : '';
      return `<article class="ht-card"><h2 class="ht-card-title">${title}</h2>${paragraphs}${secMedia}</article>`;
    })
    .join('');

  const factLine = escapeHtml(buildFactItems(profile, opts.facts, lang).join(' · '));

  return [
    `<div class="ht-landing">`,
    `<style>${SCOPED_LANDING_CSS}</style>`,
    `<div class="ht-inner">`,
    `<header class="ht-hero">`,
    `<p class="ht-eyebrow">${escapeHtml(cleanSingleLine(profile.businessName))}</p>`,
    `<h1 class="ht-title">${escapeHtml(heroHeadline)}</h1>`,
    `<p class="ht-subtitle">${escapeHtml(subheadline)}</p>`,
    `<div class="ht-actions"><a class="ht-btn" href="${bookingHref}">${escapeHtml(cta)}</a></div>`,
    `<figure class="ht-hero-media"><img class="ht-hero-img" src="${heroSrc}" alt="${heroAlt}"/></figure>`,
    `</header>`,
    `<section class="ht-video-slot" aria-label="${escapeHtml(videoHeading)}">`,
    `<h2 class="ht-video-title">${escapeHtml(videoHeading)}</h2>`,
    `<p class="ht-video-note">${escapeHtml(videoHelp)}</p>`,
    `</section>`,
    `<section class="ht-grid">${sectionCards}</section>`,
    `<footer class="ht-footer-cta">`,
    `<p class="ht-facts">${factLine}</p>`,
    `<a class="ht-btn" href="${bookingHref}">${escapeHtml(cta)}</a>`,
    `</footer>`,
    `</div>`,
    `</div>`,
  ].join('');
}

function renderGutenbergBlocks(
  data: LandingDeliverableData,
  profile: Pick<BusinessProfile, 'businessName' | 'location' | 'bookingUrl' | 'website'>,
  opts: LandingRenderOptions
): string {
  const { lang } = opts;
  const heroHeadline = cleanSingleLine(lang === 'sv' ? data.heroHeadlineSv : data.heroHeadlineEn);
  const subheadline = cleanSingleLine(lang === 'sv' ? data.subheadlineSv : data.subheadlineEn);
  const cta = cleanSingleLine(lang === 'sv' ? data.ctaSv : data.ctaEn);
  const bookingHref = escapeHtml(
    sanitizeBookingUrl(opts.bookingUrl ?? profile.bookingUrl ?? profile.website, '#book')
  );

  const heroSrc = escapeHtml(
    sanitizeLandingImageSrc(opts.images?.hero?.src, '{{HERO_IMAGE_URL}}')
  );
  const defaultHeroAlt =
    lang === 'sv'
      ? `Atmosfärbild för ${profile.businessName}`
      : `Seasonal atmosphere photo for ${profile.businessName}`;
  const heroAlt = escapeHtml(cleanSingleLine(opts.images?.hero?.alt || defaultHeroAlt));

  const videoHeading =
    lang === 'sv' ? 'Kort videoklipp (lägg till här)' : 'Short video clip (add your video here)';
  const videoHelp =
    lang === 'sv'
      ? 'Lägg in ett WordPress-videoblock här med ert korta atmosfärsklipp.'
      : 'Replace this placeholder with a WordPress Video block for your short atmospheric clip.';

  const sectionBlocks = (data.sections ?? [])
    .map((sec, idx) => {
      const headingBlock = `<!-- wp:heading {"level":2} --><h2>${escapeHtml(
        cleanSingleLine(sec.title)
      )}</h2><!-- /wp:heading -->`;
      const rawBody = lang === 'sv' ? sec.bodySv : sec.bodyEn;
      const bodyBlocks = splitCleanParagraphs(rawBody)
        .map((p) => `<!-- wp:paragraph --><p>${escapeHtml(p)}</p><!-- /wp:paragraph -->`)
        .join('\n');
      const secImg = opts.images?.sections?.[idx];
      const imgBlock = secImg
        ? `\n<!-- wp:image --><figure class="wp-block-image"><img src="${escapeHtml(
            sanitizeLandingImageSrc(secImg.src, `{{SECTION_${idx + 1}_IMAGE_URL}}`)
          )}" alt="${escapeHtml(cleanSingleLine(secImg.alt || sec.title))}"/></figure><!-- /wp:image -->`
        : '';
      return `${headingBlock}\n${bodyBlocks}${imgBlock}`;
    })
    .join('\n');

  const factLine = escapeHtml(buildFactItems(profile, opts.facts, lang).join(' · '));

  const ctaButtonsBlock = [
    `<!-- wp:buttons --><div class="wp-block-buttons">`,
    `<!-- wp:button --><div class="wp-block-button"><a class="wp-block-button__link wp-element-button" href="${bookingHref}">${escapeHtml(
      cta
    )}</a></div><!-- /wp:button -->`,
    `</div><!-- /wp:buttons -->`,
  ].join('');

  return [
    `<!-- wp:group {"className":"ht-landing"} --><div class="wp-block-group ht-landing">`,
    `<!-- wp:paragraph --><p><strong>${escapeHtml(cleanSingleLine(profile.businessName))}</strong></p><!-- /wp:paragraph -->`,
    `<!-- wp:heading {"level":1} --><h1>${escapeHtml(heroHeadline)}</h1><!-- /wp:heading -->`,
    `<!-- wp:paragraph --><p>${escapeHtml(subheadline)}</p><!-- /wp:paragraph -->`,
    ctaButtonsBlock,
    `<!-- wp:image --><figure class="wp-block-image"><img src="${heroSrc}" alt="${heroAlt}"/></figure><!-- /wp:image -->`,
    `<!-- wp:group {"className":"ht-video-slot"} --><div class="wp-block-group ht-video-slot">`,
    `<!-- wp:heading {"level":2} --><h2>${escapeHtml(videoHeading)}</h2><!-- /wp:heading -->`,
    `<!-- wp:paragraph --><p>${escapeHtml(videoHelp)}</p><!-- /wp:paragraph -->`,
    `</div><!-- /wp:group -->`,
    sectionBlocks,
    `<!-- wp:paragraph --><p><em>${factLine}</em></p><!-- /wp:paragraph -->`,
    ctaButtonsBlock,
    `</div><!-- /wp:group -->`,
  ]
    .filter(Boolean)
    .join('\n');
}

export function renderLandingHtml(
  data: LandingDeliverableData,
  profile: Pick<BusinessProfile, 'businessName' | 'location' | 'bookingUrl' | 'website'>,
  opts: LandingRenderOptions
): string {
  const output =
    opts.mode === 'gutenberg_blocks'
      ? renderGutenbergBlocks(data, profile, opts)
      : renderCustomHtmlBlock(data, profile, opts);
  // Guarantee no accidental double newlines so WordPress wpautop never injects stray <p>/<br>
  return output.replace(/\n{2,}/g, '\n');
}

/**
 * Wraps the generated WordPress landing fragment in a self-contained HTML document
 * for display inside a sandboxed <iframe sandbox="" srcDoc={...}> preview.
 */
export function renderLandingPreviewDocument(
  fragment: string,
  mode: LandingRenderMode
): string {
  const gutenbergThemePreviewCss =
    mode === 'gutenberg_blocks'
      ? `body{margin:0;padding:24px;background:${LANDING_PALETTE.bg};color:${LANDING_PALETTE.text};font-family:system-ui,-apple-system,"Segoe UI",Roboto,Arial,sans-serif;line-height:1.6}` +
        `.ht-landing{max-width:860px;margin:0 auto}` +
        `.ht-landing h1{font-size:clamp(1.75rem,4vw,2.5rem);line-height:1.15;margin:0 0 12px}` +
        `.ht-landing h2{font-size:1.25rem;margin:24px 0 8px}` +
        `.ht-landing p{margin:0 0 12px;color:${LANDING_PALETTE.muted}}` +
        `.wp-block-buttons{margin:16px 0}` +
        `.wp-block-button__link{display:inline-block;padding:12px 24px;border-radius:999px;background:${LANDING_PALETTE.accent};color:${LANDING_PALETTE.text};font-weight:700;text-decoration:none}` +
        `.wp-block-image{margin:18px 0}.wp-block-image img{max-width:100%;height:auto;border-radius:12px;border:1px solid ${LANDING_PALETTE.border};display:block}` +
        `.ht-video-slot{border:1px dashed ${LANDING_PALETTE.muted};border-radius:14px;padding:16px;margin:20px 0;background:${LANDING_PALETTE.surface}}`
      : `body{margin:0;padding:16px;background:${LANDING_PALETTE.bg};font-family:system-ui,sans-serif}`;

  return `<!doctype html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><style>${gutenbergThemePreviewCss}</style></head><body>${fragment}</body></html>`;
}

export function landingExportFilename(mode: LandingRenderMode, lang: 'sv' | 'en'): string {
  return mode === 'gutenberg_blocks' ? `landing-blocks-${lang}.txt` : `landing-${lang}.html`;
}
