import type {
  BusinessProfile,
  CampaignDeliverable,
  EmailAudience,
} from '../types';
import { sanitizeBookingUrl } from '../utils/html';
import type { EmailDeliverableData } from './schemas';

export const EMAIL_SUBJECT_MAX_CHARS = 60;
export const EMAIL_PREVIEW_RECOMMENDED_MAX_CHARS = 140;

export interface EmailRenderOptions {
  lang: 'sv' | 'en';
  bookingUrl?: string;
}

export interface EmailCopyMetrics {
  subjectLength: number;
  subjectMaxLength: number;
  subjectOverLimit: boolean;
  previewLength: number;
  previewRecommendedMax: number;
  previewEmpty: boolean;
  previewOverLimit: boolean;
}

export interface RenderedEmailBundle {
  lang: 'sv' | 'en';
  audience: EmailAudience;
  subject: string;
  previewText: string;
  body: string;
  ctaLabel: string;
  bookingUrl: string;
  sendNotes: string;
  plainText: string;
  copyBlock: string;
  metrics: EmailCopyMetrics;
  requiresOutreachConsent: boolean;
}

export function resolveEmailAudience(
  data?: Partial<EmailDeliverableData> | null,
  fallbackAudience?: EmailAudience
): EmailAudience {
  const aud = data?.audience ?? fallbackAudience;
  if (
    aud === 'past_guests' ||
    aud === 'warm_inquiries' ||
    aud === 'b2b_partners' ||
    aud === 'opted_in_list'
  ) {
    return aud;
  }
  return 'past_guests';
}

export function requiresOutreachConsentConfirmation(
  deliverableOrAudience: CampaignDeliverable | EmailAudience | undefined
): boolean {
  if (!deliverableOrAudience) return false;
  if (typeof deliverableOrAudience === 'string') {
    return deliverableOrAudience === 'b2b_partners';
  }
  if (deliverableOrAudience.kind !== 'email') return false;
  const structuredAud =
    deliverableOrAudience.structured && typeof deliverableOrAudience.structured === 'object'
      ? (deliverableOrAudience.structured as { audience?: EmailAudience }).audience
      : undefined;
  return resolveEmailAudience({ audience: structuredAud }, deliverableOrAudience.audience) === 'b2b_partners';
}

export function getUnconfirmedOutreachEmails(
  deliverables: CampaignDeliverable[]
): CampaignDeliverable[] {
  return deliverables.filter(
    (d) => requiresOutreachConsentConfirmation(d) && !Boolean(d.outreachConfirmed)
  );
}

export function checkEmailCopyMetrics(
  data: Partial<EmailDeliverableData>,
  lang: 'sv' | 'en'
): EmailCopyMetrics {
  const subject = (lang === 'sv' ? data.subjectSv : data.subjectEn)?.trim() ?? '';
  const previewText = data.previewText?.trim() ?? '';

  return {
    subjectLength: subject.length,
    subjectMaxLength: EMAIL_SUBJECT_MAX_CHARS,
    subjectOverLimit: subject.length > EMAIL_SUBJECT_MAX_CHARS || subject.length === 0,
    previewLength: previewText.length,
    previewRecommendedMax: EMAIL_PREVIEW_RECOMMENDED_MAX_CHARS,
    previewEmpty: previewText.length === 0,
    previewOverLimit: previewText.length > EMAIL_PREVIEW_RECOMMENDED_MAX_CHARS,
  };
}

export function resolveEmailBookingUrl(
  profile: Pick<BusinessProfile, 'bookingUrl' | 'website'>,
  overrideUrl?: string
): string {
  return sanitizeBookingUrl(overrideUrl ?? profile.bookingUrl ?? profile.website, '');
}

function buildOptOutFooter(
  lang: 'sv' | 'en',
  profile: Pick<BusinessProfile, 'businessName' | 'location'>
): string {
  const signature = [profile.businessName, profile.location].filter(Boolean).join(' · ');
  const optOut =
    lang === 'sv'
      ? `Vill du inte få fler utskick från ${profile.businessName}? Svara på detta mejl så tar vi bort dig direkt.`
      : `Prefer not to receive updates from ${profile.businessName}? Reply to this email and we will remove you right away.`;
  return `--\n${signature}\n${optOut}`;
}

export function renderPlainEmail(
  data: EmailDeliverableData,
  profile: Pick<BusinessProfile, 'businessName' | 'location' | 'bookingUrl' | 'website'>,
  options: EmailRenderOptions
): string {
  const { lang } = options;
  const subject = (lang === 'sv' ? data.subjectSv : data.subjectEn).trim();
  const preview = data.previewText.trim();
  const body = (lang === 'sv' ? data.bodySv : data.bodyEn).trim();
  const ctaLabel = (lang === 'sv' ? data.ctaSv : data.ctaEn).trim();
  const bookingUrl = resolveEmailBookingUrl(profile, options.bookingUrl);

  const ctaLine = bookingUrl ? `${ctaLabel}: ${bookingUrl}` : ctaLabel;

  return [
    `Subject: ${subject}`,
    preview ? `Preview: ${preview}` : '',
    '',
    body,
    '',
    ctaLine,
    '',
    buildOptOutFooter(lang, profile),
  ]
    .filter((line, idx, arr) => {
      if (line !== '') return true;
      // Avoid collapsing intentional blank lines, just skip empty optional Preview header
      return idx !== 1 || arr[1] !== '';
    })
    .join('\n');
}

export function renderEmailCopyBlock(
  data: EmailDeliverableData,
  profile: Pick<BusinessProfile, 'bookingUrl' | 'website'>,
  options: EmailRenderOptions
): string {
  const { lang } = options;
  const subject = (lang === 'sv' ? data.subjectSv : data.subjectEn).trim();
  const preview = data.previewText.trim();
  const body = (lang === 'sv' ? data.bodySv : data.bodyEn).trim();
  const ctaLabel = (lang === 'sv' ? data.ctaSv : data.ctaEn).trim();
  const bookingUrl = resolveEmailBookingUrl(profile, options.bookingUrl);

  return [
    `Subject: ${subject}`,
    `Preview text: ${preview}`,
    '',
    body,
    '',
    bookingUrl ? `${ctaLabel} — ${bookingUrl}` : ctaLabel,
  ].join('\n');
}

export function renderEmailBundle(
  data: EmailDeliverableData,
  profile: Pick<BusinessProfile, 'businessName' | 'location' | 'bookingUrl' | 'website'>,
  options: EmailRenderOptions
): RenderedEmailBundle {
  const { lang } = options;
  const audience = resolveEmailAudience(data);
  const subject = (lang === 'sv' ? data.subjectSv : data.subjectEn).trim();
  const previewText = data.previewText.trim();
  const body = (lang === 'sv' ? data.bodySv : data.bodyEn).trim();
  const ctaLabel = (lang === 'sv' ? data.ctaSv : data.ctaEn).trim();
  const bookingUrl = resolveEmailBookingUrl(profile, options.bookingUrl);

  return {
    lang,
    audience,
    subject,
    previewText,
    body,
    ctaLabel,
    bookingUrl,
    sendNotes: data.sendNotes.trim(),
    plainText: renderPlainEmail(data, profile, options),
    copyBlock: renderEmailCopyBlock(data, profile, options),
    metrics: checkEmailCopyMetrics(data, lang),
    requiresOutreachConsent: audience === 'b2b_partners',
  };
}

export function emailExportFilename(audience: EmailAudience, lang: 'sv' | 'en'): string {
  return `email-${audience.replace(/_/g, '-')}-${lang}.txt`;
}

export function emailZipPath(audience: EmailAudience, lang: 'sv' | 'en'): string {
  return `emails/${audience}_${lang}.txt`;
}
