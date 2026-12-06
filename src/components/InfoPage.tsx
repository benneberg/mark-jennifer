import { useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Compass,
  FolderArchive,
  HelpCircle,
  Layers,
  Lightbulb,
  MessageSquareText,
  PlayCircle,
  Search,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import {
  buildFaqCategories,
  buildInfoOverview,
  buildManualSections,
} from '../data/onboarding-and-info';
import type { InfoTabId, ManualVisualId } from '../types';

interface InfoPageProps {
  businessName: string;
  onStartOnboarding: () => void;
  onGoToChat: () => void;
  onGoToCampaigns: () => void;
}

const TABS: Array<{ id: InfoTabId; label: string; icon: typeof Compass }> = [
  { id: 'overview', label: 'Overview', icon: Compass },
  { id: 'manual', label: 'Detailed Manual', icon: BookOpen },
  { id: 'faq', label: 'FAQ', icon: HelpCircle },
];

function ManualVisualDiagram({ visualId }: { visualId: ManualVisualId }) {
  switch (visualId) {
    case 'workspace_map':
      return (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-muted)] p-3.5 space-y-2 text-xs">
          <div className="text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--text-muted)]">
            Studio Workspace Map
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2.5">
              <div className="font-semibold text-[var(--text)]">Chat</div>
              <div className="text-[11px] text-[var(--text-muted)]">Strategy, Plans &amp; Revisions</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2.5">
              <div className="font-semibold text-[var(--text)]">Campaigns</div>
              <div className="text-[11px] text-[var(--text-muted)]">Review, Ads, Emails, ZIP</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2.5">
              <div className="font-semibold text-[var(--text)]">Modules</div>
              <div className="text-[11px] text-[var(--text-muted)]">Single-task generators</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2.5">
              <div className="font-semibold text-[var(--text)]">Right Drawers</div>
              <div className="text-[11px] text-[var(--text-muted)]">DNA, Library, Settings</div>
            </div>
          </div>
        </div>
      );
    case 'ai_privacy':
      return (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-muted)] p-3.5 space-y-2 text-xs">
          <div className="text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--text-muted)]">
            Direct Browser-to-Provider Path
          </div>
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 text-[11px] font-mono-tabular">
            <div className="flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[var(--text)]">
              Browser (IndexedDB + AES-GCM Key)
            </div>
            <ArrowRight className="w-4 h-4 text-[var(--tangerine)] hidden sm:block shrink-0" />
            <div className="flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[var(--text)]">
              Groq / OpenRouter / OpenAI API (or Offline Demo)
            </div>
          </div>
        </div>
      );
    case 'brand_dna_gate':
      return (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-muted)] p-3.5 space-y-2 text-xs">
          <div className="text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--text-muted)]">
            Truthfulness Gate Pipeline
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2.5">
              <div className="font-semibold text-[var(--text)]">1. Profile &amp; DNA</div>
              <div className="text-[var(--text-muted)]">Capacity, rates, tone, avoid list</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2.5">
              <div className="font-semibold text-[var(--text)]">2. Honesty Lint</div>
              <div className="text-[var(--text-muted)]">Detects unverified deals &amp; weather claims</div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2.5">
              <div className="font-semibold text-[var(--text)]">3. Verified Approval</div>
              <div className="text-[var(--text-muted)]">Unlocks Verified ZIP export</div>
            </div>
          </div>
        </div>
      );
    case 'plan_card_flow':
      return (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-muted)] p-3.5 space-y-2 text-xs">
          <div className="text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--text-muted)]">
            Chat -&gt; Plan Card -&gt; Package Execution
          </div>
          <div className="grid grid-cols-3 gap-2 text-[11px] font-mono-tabular">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2.5 text-[var(--text)]">
              Draft Prompt
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2.5 text-[var(--text)]">
              Edit Plan Card
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2.5 text-[var(--text)]">
              Build Package
            </div>
          </div>
        </div>
      );
    case 'creative_canvas':
      return (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-muted)] p-3.5 space-y-2 text-xs">
          <div className="text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--text-muted)]">
            Ad Canvas Composition Layers
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2">
              Real Photo (EXIF stripped)
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2">
              Contrast Scrim Overlay
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2">
              Safe-Zone Headline &amp; CTA
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2">
              Optional Brand Logo Layer
            </div>
          </div>
        </div>
      );
    case 'outreach_wordpress':
      return (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-muted)] p-3.5 space-y-2 text-xs">
          <div className="text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--text-muted)]">
            Channel Export Guarantees
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2.5">
              <div className="font-semibold text-[var(--text)]">Plain-Text Emails</div>
              <div className="text-[var(--text-muted)]">
                Subject/preview length counters + manual opt-in outreach confirmation
              </div>
            </div>
            <div className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2.5">
              <div className="font-semibold text-[var(--text)]">WordPress Landing</div>
              <div className="text-[var(--text-muted)]">
                Scoped .ht-landing Gutenberg blocks + sandboxed 375px / desktop preview
              </div>
            </div>
          </div>
        </div>
      );
    case 'zip_package_tree':
      return (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-muted)] p-3.5 text-[11px] font-mono-tabular text-[var(--text-muted)] space-y-1">
          <div className="text-[var(--text)] font-semibold">Verified ZIP Folder Tree</div>
          <div>README.md · plan.md · strategy.md · publishing-calendar.ics · manifest.json</div>
          <div>ads/copy.md · ads/*.jpg · emails/*.txt · landing/* · video/* · images/prompts.md</div>
        </div>
      );
    case 'followup_lineage':
      return (
        <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-muted)] p-3.5 space-y-2 text-xs">
          <div className="text-[11px] font-mono-tabular uppercase tracking-wider text-[var(--text-muted)]">
            Post-Generation Revision &amp; Lineage Loop
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-tabular text-[var(--text)]">
            <span className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5">
              Package v1
            </span>
            <ArrowRight className="w-3.5 h-3.5 text-[var(--tangerine)]" />
            <span className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5">
              Chat Diff Card (Apply / Dismiss)
            </span>
            <ArrowRight className="w-3.5 h-3.5 text-[var(--tangerine)]" />
            <span className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5">
              Related Sequel Campaign (v2)
            </span>
          </div>
        </div>
      );
  }
}

export function InfoPage({
  businessName,
  onStartOnboarding,
  onGoToChat,
  onGoToCampaigns,
}: InfoPageProps) {
  const [activeTab, setActiveTab] = useState<InfoTabId>('overview');
  const [faqQuery, setFaqQuery] = useState('');
  const [openFaqIds, setOpenFaqIds] = useState<Record<string, boolean>>({
    'faq-no-key': true,
    'faq-honesty-lint': true,
  });

  const tabRefs = useRef<Record<InfoTabId, HTMLButtonElement | null>>({
    overview: null,
    manual: null,
    faq: null,
  });
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const overview = useMemo(() => buildInfoOverview(businessName), [businessName]);
  const manualSections = useMemo(() => buildManualSections(businessName), [businessName]);
  const faqCategories = useMemo(() => buildFaqCategories(businessName), [businessName]);

  const filteredFaqCategories = useMemo(() => {
    const q = faqQuery.trim().toLowerCase();
    if (!q) return faqCategories;
    return faqCategories
      .map((cat) => ({
        ...cat,
        items: cat.items.filter(
          (item) =>
            item.question.toLowerCase().includes(q) ||
            item.answer.toLowerCase().includes(q) ||
            cat.title.toLowerCase().includes(q)
        ),
      }))
      .filter((cat) => cat.items.length > 0);
  }, [faqCategories, faqQuery]);

  const totalFaqCount = useMemo(
    () => faqCategories.reduce((acc, c) => acc + c.items.length, 0),
    [faqCategories]
  );

  const matchedFaqCount = useMemo(
    () => filteredFaqCategories.reduce((acc, c) => acc + c.items.length, 0),
    [filteredFaqCategories]
  );

  const handleTabKeyDown = (e: React.KeyboardEvent, idx: number) => {
    let nextIdx = idx;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + TABS.length) % TABS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = TABS.length - 1;
    else return;

    e.preventDefault();
    const target = TABS[nextIdx];
    setActiveTab(target.id);
    tabRefs.current[target.id]?.focus();
  };

  const toggleFaq = (id: string) => {
    setOpenFaqIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const expandAllFaqs = () => {
    const next: Record<string, boolean> = {};
    for (const cat of filteredFaqCategories) {
      for (const item of cat.items) {
        next[item.id] = true;
      }
    }
    setOpenFaqIds((prev) => ({ ...prev, ...next }));
  };

  const collapseAllFaqs = () => {
    setOpenFaqIds({});
  };

  const jumpToManualSection = (sectionId: string) => {
    const el = document.getElementById(`manual-${sectionId}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  return (
    <div ref={scrollContainerRef} className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
      <div className="max-w-5xl mx-auto space-y-6 pb-12">
        {/* Page Header */}
        <section className="rounded-[28px] glass-surface border border-[var(--border)] shadow-[var(--shadow)] p-5 sm:p-7 flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="space-y-2 max-w-2xl">
            <div className="text-xs font-mono-tabular uppercase tracking-wider text-[var(--tangerine)]">
              Studio Guide &amp; Documentation
            </div>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-[-0.02em] text-[var(--text)]">
              About, Manual &amp; FAQ
            </h1>
            <p className="text-sm text-[var(--text-muted)] leading-relaxed">
              Learn how the studio plans honest campaigns, protects your Brand DNA, builds visuals
              and WordPress blocks, and exports verified campaign ZIPs.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onStartOnboarding}
              className="min-h-[44px] px-4 py-2 text-xs sm:text-sm font-semibold rounded-full bg-[var(--lime)] hover:bg-[var(--lime-hover)] text-[#181817] shadow-[var(--shadow)] transition-colors inline-flex items-center gap-2 whitespace-nowrap"
            >
              <PlayCircle className="w-4 h-4" />
              <span>Start Guided Tour</span>
            </button>
            <button
              type="button"
              onClick={onGoToChat}
              className="min-h-[44px] px-4 py-2 text-xs sm:text-sm font-semibold rounded-full border border-[var(--border-strong)] bg-[var(--surface-muted)] hover:bg-[var(--surface)] text-[var(--text)] transition-colors inline-flex items-center gap-1.5 whitespace-nowrap"
            >
              <MessageSquareText className="w-4 h-4" />
              <span>Open Chat</span>
            </button>
          </div>
        </section>

        {/* 3-Tab Switcher */}
        <div
          role="tablist"
          aria-label="Studio information sections"
          className="grid grid-cols-3 gap-1.5 p-1.5 rounded-full glass-surface border border-[var(--border)] shadow-[var(--shadow)] max-w-xl"
        >
          {TABS.map((tab, idx) => {
            const Icon = tab.icon;
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabRefs.current[tab.id] = el;
                }}
                type="button"
                role="tab"
                id={`info-tab-${tab.id}`}
                aria-selected={selected}
                aria-controls={`info-panel-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                onKeyDown={(e) => handleTabKeyDown(e, idx)}
                className={`min-h-[44px] px-3 py-2 rounded-full text-xs sm:text-sm font-semibold transition-all inline-flex items-center justify-center gap-2 whitespace-nowrap ${
                  selected
                    ? 'bg-[var(--lime)] text-[#181817] shadow-sm'
                    : 'text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* TAB 1: OVERVIEW */}
        {activeTab === 'overview' && (
          <div
            role="tabpanel"
            id="info-panel-overview"
            aria-labelledby="info-tab-overview"
            className="space-y-6"
          >
            <section className="rounded-[24px] glass-surface border border-[var(--border)] p-5 sm:p-6 space-y-2">
              <h2 className="text-lg sm:text-xl font-semibold tracking-[-0.015em] text-[var(--text)]">
                {overview.headline}
              </h2>
              <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                {overview.subheadline}
              </p>
            </section>

            {/* What it is & Problem solved */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              <section className="rounded-[24px] glass-surface border border-[var(--border)] p-5 sm:p-6 space-y-3">
                <div className="flex items-center gap-2.5">
                  <Sparkles className="w-5 h-5 text-[var(--tangerine)]" />
                  <h3 className="text-base font-semibold text-[var(--text)]">
                    What the application is
                  </h3>
                </div>
                <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                  {overview.whatItIs}
                </p>
              </section>

              <section className="rounded-[24px] glass-surface border border-[var(--border)] p-5 sm:p-6 space-y-3">
                <div className="flex items-center gap-2.5">
                  <ShieldCheck className="w-5 h-5 text-[var(--tangerine)]" />
                  <h3 className="text-base font-semibold text-[var(--text)]">
                    The problem it solves
                  </h3>
                </div>
                <p className="text-sm text-[var(--text-muted)] leading-relaxed">
                  {overview.problemItSolves}
                </p>
              </section>
            </div>

            {/* Target Users */}
            <section className="rounded-[24px] glass-surface border border-[var(--border)] p-5 sm:p-6 space-y-4">
              <div className="flex items-center gap-2.5">
                <Users className="w-5 h-5 text-[var(--tangerine)]" />
                <h3 className="text-base font-semibold text-[var(--text)]">Who it is built for</h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {overview.targetUsers.map((user) => (
                  <div
                    key={user}
                    className="flex items-start gap-2.5 rounded-2xl border border-[var(--border)] bg-[var(--surface-muted)] p-3.5 text-sm text-[var(--text)]"
                  >
                    <CheckCircle2 className="w-4 h-4 text-[var(--tangerine)] shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{user}</span>
                  </div>
                ))}
              </div>
            </section>

            {/* How Users Interact With It */}
            <section className="rounded-[24px] glass-surface border border-[var(--border)] p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-3 flex-wrap">
                <div className="flex items-center gap-2.5">
                  <Layers className="w-5 h-5 text-[var(--tangerine)]" />
                  <h3 className="text-base font-semibold text-[var(--text)]">
                    How you interact with the studio
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('manual')}
                  className="text-xs font-semibold text-[var(--tangerine)] hover:underline underline-offset-4"
                >
                  Read step-by-step manual -&gt;
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                {overview.howItWorks.map((item) => (
                  <div
                    key={item.step}
                    className="rounded-2xl border border-[var(--border)] bg-[var(--surface-muted)] p-4 space-y-2"
                  >
                    <div className="text-xs font-mono-tabular font-semibold text-[var(--tangerine)]">
                      {item.step}
                    </div>
                    <h4 className="text-sm font-semibold text-[var(--text)]">{item.title}</h4>
                    <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                      {item.detail}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            {/* Why It Is Valuable */}
            <section className="space-y-3">
              <h3 className="text-base font-semibold text-[var(--text)] px-1">
                Why teams rely on it
              </h3>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {overview.whyValuable.map((card) => (
                  <div
                    key={card.id}
                    className="rounded-[22px] glass-surface border border-[var(--border)] p-5 space-y-3"
                  >
                    <h4 className="text-sm font-semibold text-[var(--text)]">{card.title}</h4>
                    <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                      {card.summary}
                    </p>
                    <ul className="space-y-1.5 pt-1 border-t border-[var(--border)]">
                      {card.points.map((pt) => (
                        <li
                          key={pt}
                          className="text-xs text-[var(--text)] flex items-start gap-2 leading-relaxed"
                        >
                          <span className="text-[var(--tangerine)] font-bold">·</span>
                          <span>{pt}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </section>

            {/* Footer CTA strip */}
            <div className="rounded-[22px] border border-[var(--border)] bg-[var(--surface-muted)] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 text-sm text-[var(--text)]">
                <FolderArchive className="w-4 h-4 text-[var(--tangerine)] shrink-0" />
                <span>Ready to inspect or build a campaign?</span>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={onGoToCampaigns}
                  className="min-h-[42px] px-4 py-2 rounded-full border border-[var(--border-strong)] bg-[var(--surface)] text-xs font-semibold text-[var(--text)] hover:border-[var(--text)] transition-colors"
                >
                  View Campaigns
                </button>
                <button
                  type="button"
                  onClick={onStartOnboarding}
                  className="min-h-[42px] px-4 py-2 rounded-full bg-[var(--lime)] hover:bg-[var(--lime-hover)] text-xs font-semibold text-[#181817] transition-colors"
                >
                  Replay Onboarding Tour
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: DETAILED MANUAL */}
        {activeTab === 'manual' && (
          <div
            role="tabpanel"
            id="info-panel-manual"
            aria-labelledby="info-tab-manual"
            className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
          >
            {/* Table of Contents */}
            <aside className="lg:col-span-4 lg:sticky lg:top-6 rounded-[22px] glass-surface border border-[var(--border)] p-4 space-y-2.5">
              <div className="text-xs font-mono-tabular uppercase tracking-wider text-[var(--text-muted)] px-1">
                Manual Contents
              </div>
              <nav aria-label="Manual sections" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-1">
                {manualSections.map((sec) => (
                  <button
                    key={sec.id}
                    type="button"
                    onClick={() => jumpToManualSection(sec.id)}
                    className="min-h-[40px] px-3 py-2 text-left text-xs font-medium rounded-xl text-[var(--text-muted)] hover:text-[var(--text)] hover:bg-[var(--surface-muted)] transition-colors"
                  >
                    {sec.title}
                  </button>
                ))}
              </nav>
            </aside>

            {/* Sections */}
            <div className="lg:col-span-8 space-y-5">
              {manualSections.map((sec) => (
                <article
                  key={sec.id}
                  id={`manual-${sec.id}`}
                  className="rounded-[24px] glass-surface border border-[var(--border)] p-5 sm:p-6 space-y-4 scroll-mt-6"
                >
                  <div className="space-y-1.5">
                    <h2 className="text-lg font-semibold tracking-[-0.015em] text-[var(--text)]">
                      {sec.title}
                    </h2>
                    <p className="text-sm text-[var(--text-muted)] leading-relaxed">{sec.summary}</p>
                  </div>

                  <ManualVisualDiagram visualId={sec.visualId} />

                  <div className="space-y-2">
                    <h3 className="text-xs font-mono-tabular uppercase tracking-wider text-[var(--text-muted)]">
                      Step-by-step workflow
                    </h3>
                    <ol className="space-y-2">
                      {sec.steps.map((step, i) => (
                        <li
                          key={step}
                          className="flex items-start gap-2.5 text-sm text-[var(--text)] leading-relaxed"
                        >
                          <span className="font-mono-tabular text-xs font-semibold text-[var(--tangerine)] mt-1 shrink-0">
                            0{i + 1}
                          </span>
                          <span>{step}</span>
                        </li>
                      ))}
                    </ol>
                  </div>

                  {sec.examples.length > 0 && (
                    <div className="space-y-2">
                      <h3 className="text-xs font-mono-tabular uppercase tracking-wider text-[var(--text-muted)]">
                        Example
                      </h3>
                      {sec.examples.map((ex) => (
                        <div
                          key={ex.label}
                          className="rounded-2xl border border-[var(--border)] bg-[var(--surface-muted)] p-3.5 space-y-1.5 text-xs"
                        >
                          <div className="font-semibold text-[var(--text)]">{ex.label}</div>
                          <div className="font-mono-tabular text-[var(--text)] bg-[var(--surface)] rounded-xl px-3 py-2 border border-[var(--border)]">
                            {ex.promptOrValue}
                          </div>
                          <div className="text-[var(--text-muted)] leading-relaxed">
                            <span className="font-semibold text-[var(--text)]">Result: </span>
                            {ex.outcome}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-muted)] p-3.5 space-y-1.5">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                        <CheckCircle2 className="w-3.5 h-3.5 text-[var(--tangerine)]" />
                        <span>Best practices</span>
                      </div>
                      {sec.bestPractices.map((bp) => (
                        <p key={bp} className="text-xs text-[var(--text-muted)] leading-relaxed">
                          {bp}
                        </p>
                      ))}
                    </div>

                    <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-muted)] p-3.5 space-y-1.5">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--text)]">
                        <Lightbulb className="w-3.5 h-3.5 text-[var(--tangerine)]" />
                        <span>Pro tip</span>
                      </div>
                      {sec.tips.map((tip) => (
                        <p key={tip} className="text-xs text-[var(--text-muted)] leading-relaxed">
                          {tip}
                        </p>
                      ))}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </div>
        )}

        {/* TAB 3: FAQ ACCORDION */}
        {activeTab === 'faq' && (
          <div
            role="tabpanel"
            id="info-panel-faq"
            aria-labelledby="info-tab-faq"
            className="space-y-5"
          >
            {/* Search & Accordion Controls */}
            <section className="rounded-[22px] glass-surface border border-[var(--border)] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={faqQuery}
                  onChange={(e) => setFaqQuery(e.target.value)}
                  placeholder="Filter FAQ questions, troubleshooting, or features…"
                  aria-label="Search FAQ"
                  className="w-full min-h-[44px] pl-10 pr-9 py-2 text-sm rounded-full bg-[var(--surface-muted)] border border-[var(--border)] text-[var(--text)] focus:border-[var(--text)] focus:outline-none"
                />
                {faqQuery && (
                  <button
                    type="button"
                    onClick={() => setFaqQuery('')}
                    aria-label="Clear FAQ search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 w-7 h-7 rounded-full flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text)]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between sm:justify-end gap-2 shrink-0">
                <span className="text-xs font-mono-tabular text-[var(--text-muted)] mr-1">
                  {matchedFaqCount} / {totalFaqCount}
                </span>
                <button
                  type="button"
                  onClick={expandAllFaqs}
                  className="min-h-[40px] px-3.5 py-1.5 text-xs font-semibold rounded-full border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)] hover:border-[var(--border-strong)] whitespace-nowrap"
                >
                  Expand all
                </button>
                <button
                  type="button"
                  onClick={collapseAllFaqs}
                  className="min-h-[40px] px-3.5 py-1.5 text-xs font-semibold rounded-full border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)] hover:border-[var(--border-strong)] whitespace-nowrap"
                >
                  Collapse all
                </button>
              </div>
            </section>

            {filteredFaqCategories.length === 0 ? (
              <div className="rounded-[24px] glass-surface border border-[var(--border)] p-8 text-center space-y-3">
                <p className="text-sm text-[var(--text-muted)]">
                  No FAQ entries match &ldquo;{faqQuery}&rdquo;.
                </p>
                <button
                  type="button"
                  onClick={() => setFaqQuery('')}
                  className="min-h-[42px] px-4 py-2 text-xs font-semibold rounded-full bg-[var(--lime)] text-[#181817]"
                >
                  Show all questions
                </button>
              </div>
            ) : (
              <div className="space-y-5">
                {filteredFaqCategories.map((category) => (
                  <section
                    key={category.id}
                    className="rounded-[24px] glass-surface border border-[var(--border)] p-5 sm:p-6 space-y-3.5"
                  >
                    <div className="space-y-1">
                      <h2 className="text-base sm:text-lg font-semibold text-[var(--text)]">
                        {category.title}
                      </h2>
                      <p className="text-xs text-[var(--text-muted)]">{category.description}</p>
                    </div>

                    <div className="divide-y divide-[var(--border)] border-t border-[var(--border)]">
                      {category.items.map((item) => {
                        const isOpen = Boolean(openFaqIds[item.id]);
                        const panelId = `faq-answer-${item.id}`;
                        return (
                          <div key={item.id} className="py-1">
                            <button
                              type="button"
                              aria-expanded={isOpen}
                              aria-controls={panelId}
                              onClick={() => toggleFaq(item.id)}
                              className="w-full min-h-[48px] py-3 flex items-center justify-between gap-4 text-left text-sm font-semibold text-[var(--text)] hover:text-[var(--tangerine)] transition-colors"
                            >
                              <span>{item.question}</span>
                              <ChevronDown
                                className={`w-4 h-4 shrink-0 text-[var(--text-muted)] transition-transform duration-200 motion-reduce:transition-none ${
                                  isOpen ? 'rotate-180 text-[var(--tangerine)]' : ''
                                }`}
                              />
                            </button>

                            <div
                              id={panelId}
                              className={`grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none ${
                                isOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'
                              }`}
                            >
                              <div className="overflow-hidden">
                                <p className="pb-3.5 pr-6 text-sm text-[var(--text-muted)] leading-relaxed">
                                  {item.answer}
                                </p>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
