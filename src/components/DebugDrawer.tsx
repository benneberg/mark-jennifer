import { useState } from 'react';
import { Check, Copy, X } from 'lucide-react';
import type { CampaignRunStepLog, DebugEntry } from '../types';
import { formatTime } from '../utils/dates';

interface DebugDrawerProps {
  open: boolean;
  entries: DebugEntry[];
  onClose: () => void;
  onClear: () => void;
}

function isRunLogArray(details: unknown): details is { runLog: CampaignRunStepLog[] } {
  return (
    Boolean(details) &&
    typeof details === 'object' &&
    Array.isArray((details as { runLog?: unknown }).runLog)
  );
}

function formatDetailPreview(details: unknown): string | null {
  if (details === undefined || details === null || isRunLogArray(details)) return null;
  if (typeof details === 'string') return details;
  try {
    return JSON.stringify(details, null, 2);
  } catch {
    return String(details);
  }
}

export function DebugDrawer({ open, entries, onClose, onClear }: DebugDrawerProps) {
  const [copied, setCopied] = useState(false);

  if (!open) return null;

  const handleCopyJson = async () => {
    try {
      await navigator.clipboard.writeText(JSON.stringify(entries, null, 2));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard failure in unsupported headless/sandbox views
    }
  };

  return (
    <div className="fixed bottom-4 left-4 right-4 md:left-auto md:right-6 md:w-[460px] z-40 rounded-[24px] glass-surface border border-[var(--border-strong)] shadow-[var(--shadow-md)] p-4 text-xs text-[var(--text)] max-h-[55vh] flex flex-col">
      <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[var(--border)]">
        <span className="font-semibold">Diagnostics (?debug=1)</span>
        <div className="flex items-center gap-2">
          {entries.length > 0 && (
            <button
              type="button"
              onClick={handleCopyJson}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"
            >
              {copied ? <Check className="w-3 h-3 text-[var(--success)]" /> : <Copy className="w-3 h-3" />}
              <span>{copied ? 'Copied' : 'Copy JSON'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onClear}
            className="px-3 py-1 rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close diagnostics"
            className="p-1.5 rounded-full text-[var(--text-muted)] hover:text-[var(--text)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="mt-2.5 flex-1 overflow-y-auto space-y-2">
        {entries.length === 0 ? (
          <p className="text-[var(--text-muted)] py-3">No orchestration events recorded yet.</p>
        ) : (
          entries.map((entry) => {
            const detailPreview = formatDetailPreview(entry.details);
            return (
              <div
                key={entry.id}
                className="p-3 rounded-[16px] bg-[var(--surface-muted)] border border-[var(--border)] space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2 font-mono-tabular text-[11px] text-[var(--text-muted)]">
                  <span>{entry.type}</span>
                  <span>{formatTime(entry.timestamp)}</span>
                </div>
                <p className="text-[var(--text)]">{entry.summary}</p>
                {(entry.callCount !== undefined ||
                  entry.durationMs !== undefined ||
                  entry.usage !== undefined) && (
                  <p className="font-mono-tabular text-[11px] text-[var(--text-faint)]">
                    {entry.callCount !== undefined ? `Calls: ${entry.callCount}` : ''}
                    {entry.callCount !== undefined && entry.durationMs !== undefined ? ' · ' : ''}
                    {entry.durationMs !== undefined ? `Duration: ${entry.durationMs}ms` : ''}
                    {entry.usage
                      ? `${
                          entry.callCount !== undefined || entry.durationMs !== undefined ? ' · ' : ''
                        }Tokens: ${entry.usage.promptTokens}/${entry.usage.completionTokens} (${entry.usage.totalTokens})`
                      : ''}
                  </p>
                )}
                {isRunLogArray(entry.details) && entry.details.runLog.length > 0 && (
                  <div className="pt-1.5 mt-1 border-t border-[var(--border)] space-y-1 font-mono-tabular text-[10px] text-[var(--text-muted)]">
                    {entry.details.runLog.map((step, idx) => (
                      <div key={`${step.step}-${idx}`} className="flex items-center justify-between gap-2">
                        <span>
                          {step.step} · {step.status} · {step.attempts}x
                          {step.firstPassValid ? ' (1st pass)' : ''}
                        </span>
                        <span>
                          {step.durationMs}ms
                          {step.completionTokens ? ` · ${step.completionTokens}tok` : ''}
                          {step.lintCodes.length ? ` · [${step.lintCodes.join(',')}]` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
                {detailPreview && (
                  <details className="pt-1 border-t border-[var(--border)]">
                    <summary className="cursor-pointer text-[10px] font-mono-tabular text-[var(--text-muted)] hover:text-[var(--text)]">
                      Inspect details
                    </summary>
                    <pre className="mt-1 p-2 rounded-lg bg-[var(--surface)] border border-[var(--border)] overflow-x-auto text-[10px] font-mono-tabular text-[var(--text-muted)] whitespace-pre-wrap break-all">
                      {detailPreview}
                    </pre>
                  </details>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
