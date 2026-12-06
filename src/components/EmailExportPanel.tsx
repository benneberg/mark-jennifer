import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  ExternalLink,
  Mail,
} from 'lucide-react';
import {
  emailExportFilename,
  renderEmailBundle,
  resolveEmailAudience,
} from '../campaign/renderEmail';
import type { EmailDeliverableData } from '../campaign/schemas';
import { STRINGS } from '../i18n/strings';
import type {
  BusinessProfile,
  CampaignDeliverable,
  LanguagePref,
} from '../types';
import { SafeMarkdown } from '../utils/markdown';

interface EmailExportPanelProps {
  pkgId: string;
  deliverable: CampaignDeliverable;
  data: Partial<EmailDeliverableData>;
  businessProfile: BusinessProfile;
  defaultLanguage: LanguagePref;
  onToggleOutreachConfirmed: (
    pkgId: string,
    deliverableId: string,
    confirmed: boolean
  ) => Promise<void>;
  onCopy: (text: string) => void;
  onDownloadTxt: (filename: string, content: string) => void;
}

type EmailViewMode = 'copy_block' | 'plain_text' | 'markdown';

export function EmailExportPanel({
  pkgId,
  deliverable,
  data,
  businessProfile,
  defaultLanguage,
  onToggleOutreachConfirmed,
  onCopy,
  onDownloadTxt,
}: EmailExportPanelProps) {
  const [lang, setLang] = useState<'sv' | 'en'>(defaultLanguage === 'en' ? 'en' : 'sv');
  const [viewMode, setViewMode] = useState<EmailViewMode>('copy_block');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [savingConsent, setSavingConsent] = useState(false);

  const normalizedData: EmailDeliverableData = useMemo(
    () => ({
      audience: resolveEmailAudience(data, deliverable.audience),
      subjectSv: data.subjectSv ?? '',
      subjectEn: data.subjectEn ?? '',
      previewText: data.previewText ?? '',
      bodySv: data.bodySv ?? '',
      bodyEn: data.bodyEn ?? '',
      ctaSv: data.ctaSv ?? '',
      ctaEn: data.ctaEn ?? '',
      sendNotes: data.sendNotes ?? '',
    }),
    [data, deliverable.audience]
  );

  const bundle = useMemo(
    () => renderEmailBundle(normalizedData, businessProfile, { lang }),
    [normalizedData, businessProfile, lang]
  );

  const exportBlocked = bundle.requiresOutreachConsent && !Boolean(deliverable.outreachConfirmed);

  const handleLocalCopy = (key: string, value: string) => {
    if (exportBlocked) return;
    onCopy(value);
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((prev) => (prev === key ? null : prev));
    }, 1500);
  };

  return (
    <div className="space-y-3">
      {/* Controls bar: Language + View mode */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          role="group"
          aria-label={STRINGS.email.languageToggle}
          className="inline-flex rounded-full p-0.5 bg-[var(--surface-muted)] border border-[var(--border)]"
        >
          {(['sv', 'en'] as const).map((code) => {
            const active = lang === code;
            return (
              <button
                key={code}
                type="button"
                onClick={() => setLang(code)}
                aria-pressed={active}
                className={`min-h-[36px] px-3 py-1 text-xs font-semibold rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--text)] ${
                  active
                    ? 'bg-[var(--lime)] text-[#181817]'
                    : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                {code === 'sv' ? STRINGS.email.svLabel : STRINGS.email.enLabel}
              </button>
            );
          })}
        </div>

        <div
          role="group"
          aria-label={STRINGS.email.viewModeLabel}
          className="inline-flex rounded-full p-0.5 bg-[var(--surface-muted)] border border-[var(--border)]"
        >
          {(
            [
              { id: 'copy_block', label: STRINGS.email.copyBlockTab },
              { id: 'plain_text', label: STRINGS.email.plainTextTab },
              { id: 'markdown', label: STRINGS.email.markdownTab },
            ] as const
          ).map((tab) => {
            const active = viewMode === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setViewMode(tab.id)}
                aria-pressed={active}
                className={`min-h-[36px] px-3 py-1 text-xs font-medium rounded-full transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--text)] ${
                  active
                    ? 'bg-[var(--surface)] text-[var(--text)] border border-[var(--border)] shadow-sm'
                    : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Audience note + Length metrics */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="text-[var(--text-muted)]">
          <strong className="text-[var(--text)]">
            {STRINGS.plan.audiences[bundle.audience]}:
          </strong>{' '}
          {STRINGS.email.audienceNotes[bundle.audience]}
        </span>
        <div className="flex flex-wrap items-center gap-2 font-mono-tabular">
          <span
            className={
              bundle.metrics.subjectOverLimit
                ? 'text-[var(--danger)] font-semibold'
                : 'text-[var(--text-faint)]'
            }
          >
            {bundle.metrics.subjectOverLimit
              ? STRINGS.email.subjectOverLimit(
                  bundle.metrics.subjectLength,
                  bundle.metrics.subjectMaxLength
                )
              : STRINGS.email.subjectLimitOk(
                  bundle.metrics.subjectLength,
                  bundle.metrics.subjectMaxLength
                )}
          </span>
          <span aria-hidden="true" className="text-[var(--text-faint)]">
            ·
          </span>
          <span
            className={
              bundle.metrics.previewOverLimit || bundle.metrics.previewEmpty
                ? 'text-[var(--tangerine)] font-semibold'
                : 'text-[var(--text-faint)]'
            }
          >
            {bundle.metrics.previewOverLimit
              ? STRINGS.email.previewOverLimit(
                  bundle.metrics.previewLength,
                  bundle.metrics.previewRecommendedMax
                )
              : STRINGS.email.previewLimitOk(
                  bundle.metrics.previewLength,
                  bundle.metrics.previewRecommendedMax
                )}
          </span>
        </div>
      </div>

      {/* Outreach consent warning + mandatory gate for b2b_partners */}
      {bundle.requiresOutreachConsent && (
        <div className="p-3.5 rounded-[16px] bg-[var(--surface-muted)] border border-[var(--tangerine)] space-y-2.5">
          <div className="flex items-start gap-2 text-xs text-[var(--text)] leading-relaxed">
            <AlertTriangle className="w-4 h-4 text-[var(--tangerine)] shrink-0 mt-0.5" />
            <p>{STRINGS.email.outreachLegalWarning}</p>
          </div>
          <label className="min-h-[44px] flex items-center gap-2.5 px-2.5 py-2 rounded-[12px] bg-[var(--bg)] border border-[var(--border)] cursor-pointer select-none">
            <input
              type="checkbox"
              checked={Boolean(deliverable.outreachConfirmed)}
              disabled={savingConsent}
              onChange={async (e) => {
                setSavingConsent(true);
                try {
                  await onToggleOutreachConfirmed(
                    pkgId,
                    deliverable.id,
                    e.target.checked
                  );
                } finally {
                  setSavingConsent(false);
                }
              }}
              className="w-4 h-4 accent-[#181817] dark:accent-[#EBEE2C] shrink-0"
            />
            <span className="text-xs font-medium text-[var(--text)]">
              {STRINGS.email.outreachConfirmCheckbox}
            </span>
          </label>
        </div>
      )}

      {/* Main Content View */}
      {viewMode === 'copy_block' && (
        <div className="p-3.5 rounded-[16px] bg-[var(--surface-muted)] border border-[var(--border)] space-y-3">
          <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-[var(--border)]">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-faint)]">
                {STRINGS.email.subjectLabel}
              </div>
              <div className="text-sm font-medium text-[var(--text)] break-words">
                {bundle.subject}
              </div>
            </div>
            <button
              type="button"
              disabled={exportBlocked}
              onClick={() => handleLocalCopy('subject', bundle.subject)}
              className="min-h-[40px] inline-flex items-center gap-1 px-3 py-1 text-xs font-medium rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
            >
              {copiedKey === 'subject' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[var(--success)]" />
                  <span>{STRINGS.email.copied}</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>{STRINGS.email.copySubject}</span>
                </>
              )}
            </button>
          </div>

          <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-[var(--border)]">
            <div className="min-w-0">
              <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-faint)]">
                {STRINGS.email.previewLabel}
              </div>
              <div className="text-xs text-[var(--text-muted)] break-words">
                {bundle.previewText}
              </div>
            </div>
            <button
              type="button"
              disabled={exportBlocked}
              onClick={() => handleLocalCopy('preview', bundle.previewText)}
              className="min-h-[40px] inline-flex items-center gap-1 px-3 py-1 text-xs font-medium rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
            >
              {copiedKey === 'preview' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[var(--success)]" />
                  <span>{STRINGS.email.copied}</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>{STRINGS.email.copyPreview}</span>
                </>
              )}
            </button>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--text-faint)]">
                {STRINGS.email.bodyLabel}
              </div>
              <button
                type="button"
                disabled={exportBlocked}
                onClick={() => handleLocalCopy('body', bundle.body)}
                className="min-h-[36px] inline-flex items-center gap-1 px-3 py-1 text-xs font-medium rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {copiedKey === 'body' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[var(--success)]" />
                    <span>{STRINGS.email.copied}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>{STRINGS.email.copyBody}</span>
                  </>
                )}
              </button>
            </div>
            <div className="text-sm text-[var(--text)] whitespace-pre-wrap leading-relaxed">
              {bundle.body}
            </div>
          </div>

          <div className="pt-2.5 border-t border-[var(--border)] flex flex-wrap items-center justify-between gap-2 text-xs">
            <div>
              <span className="font-semibold text-[var(--text)]">
                {STRINGS.email.ctaLabel}:{' '}
              </span>
              <span className="text-[var(--text)]">{bundle.ctaLabel}</span>
            </div>
            {bundle.bookingUrl && (
              <a
                href={bundle.bookingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[var(--text-muted)] hover:text-[var(--text)] underline underline-offset-2 break-all"
              >
                <span>{bundle.bookingUrl}</span>
                <ExternalLink className="w-3 h-3 shrink-0" />
              </a>
            )}
          </div>

          {bundle.sendNotes && (
            <div className="pt-2 border-t border-[var(--border)] text-[11px] text-[var(--text-muted)]">
              <strong className="text-[var(--text)]">
                {STRINGS.email.sendNotesLabel}:{' '}
              </strong>
              {bundle.sendNotes}
            </div>
          )}
        </div>
      )}

      {viewMode === 'plain_text' && (
        <pre className="p-3.5 rounded-[16px] bg-[var(--surface-muted)] border border-[var(--border)] text-xs font-mono-tabular text-[var(--text)] whitespace-pre-wrap break-words overflow-x-auto leading-relaxed">
          {bundle.plainText}
        </pre>
      )}

      {viewMode === 'markdown' && deliverable.markdown && (
        <div className="p-3.5 rounded-[16px] bg-[var(--surface-muted)] border border-[var(--border)]">
          <SafeMarkdown content={deliverable.markdown} />
        </div>
      )}

      {/* Action Footer */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <p className="text-[11px] text-[var(--text-faint)] max-w-xl">
          {exportBlocked ? STRINGS.email.outreachBlockedHint : STRINGS.email.plainEmailNote}
        </p>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={exportBlocked}
            onClick={() => handleLocalCopy('all', bundle.plainText)}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-full border border-[var(--border)] text-[var(--text)] hover:border-[var(--border-strong)] disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {copiedKey === 'all' ? (
              <>
                <Check className="w-3.5 h-3.5 text-[var(--success)]" />
                <span>{STRINGS.email.copied}</span>
              </>
            ) : (
              <>
                <Mail className="w-3.5 h-3.5" />
                <span>{STRINGS.email.copyAll}</span>
              </>
            )}
          </button>

          <button
            type="button"
            disabled={exportBlocked}
            onClick={() =>
              onDownloadTxt(
                emailExportFilename(bundle.audience, lang),
                bundle.plainText
              )
            }
            className="min-h-[44px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-full bg-[var(--lime)] hover:bg-[var(--lime-hover)] text-[#181817] disabled:opacity-40 disabled:cursor-not-allowed"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{STRINGS.email.downloadTxt}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
