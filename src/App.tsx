import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { Menu, Moon, PanelRightClose, PanelRightOpen, Sun, X } from 'lucide-react';
import { planToIntake } from './campaign/plan';
import { buildWinterBookingsPreset } from './campaign/presets';
import { BusinessProfileEditor } from './components/BusinessProfileEditor';
import { ChatsPanel } from './components/ChatsPanel';
import { ChatList } from './components/ChatList';
import { Composer } from './components/Composer';
import { DebugDrawer } from './components/DebugDrawer';
import { ExpertEditor } from './components/ExpertEditor';
import { EyeEmblem, useGlobalEyeTracker } from './components/EyeEmblem';
import { GuardrailsEditor } from './components/GuardrailsEditor';
import { LibraryPanel } from './components/LibraryPanel';
import { SettingsPanel } from './components/SettingsPanel';
import { ToastContainer } from './components/ToastContainer';
import { DEMO_MODEL_ID, LS_KEYS } from './constants';
import { MODEL_METADATA } from './data/model-metadata';
import { createSeedGuardrails } from './data/seed-guardrails';
import { useCampaigns } from './hooks/useCampaigns';
import { useChat } from './hooks/useChat';
import { createProvider, fetchAndCacheModels } from './providers';
import { hasApiKey, saveApiKey } from './storage/crypto';
import {
  loadOnboardingState,
  markOnboardingCompleted,
  markOnboardingSkipped,
  resetOnboardingState,
  shouldAutoShowOnboarding,
} from './storage/onboarding';
import {
  clearAllStudioData,
  DEFAULT_SETTINGS,
  deleteLibraryItem,
  ensureSeedData,
  getDefaultBusinessProfile,
  getOrCreateActiveChat,
  loadAllChats,
  loadAssets,
  loadBusinessProfile,
  loadExperts,
  loadGuardrails,
  loadLibrary,
  loadMessagesForChat,
  loadPackages,
  loadSettings,
  removeExpert,
  resetBusinessProfile,
  saveBusinessProfile,
  saveExpert,
  saveGuardrails,
  saveLibraryItem,
  saveSettings,
} from './storage/entities';
import type {
  ActivePanel,
  AppSettings,
  BusinessProfile,
  CampaignDeliverable,
  CampaignIntake,
  DebugEntry,
  Expert,
  Guardrails,
  LibraryItem,
  LibraryItemType,
  ModelInfo,
  OnboardingActionId,
  ProviderId,
  ToastItem,
  WorkspaceView,
} from './types';
import { nowIso } from './utils/dates';
import { generateId } from './utils/id';

const PackageView = lazy(() =>
  import('./components/PackageView').then((m) => ({ default: m.PackageView }))
);
const ModulesView = lazy(() =>
  import('./components/ModulesView').then((m) => ({ default: m.ModulesView }))
);
const Wizard = lazy(() =>
  import('./components/Wizard').then((m) => ({ default: m.Wizard }))
);
const ImportExportModal = lazy(() =>
  import('./components/ImportExportModal').then((m) => ({ default: m.ImportExportModal }))
);
const InfoPage = lazy(() =>
  import('./components/InfoPage').then((m) => ({ default: m.InfoPage }))
);
const OnboardingStepper = lazy(() =>
  import('./components/OnboardingStepper').then((m) => ({ default: m.OnboardingStepper }))
);

function ViewFallback() {
  return (
    <div className="flex-1 flex items-center justify-center p-8 text-xs font-mono-tabular text-[var(--text-muted)]">
      Loading studio module…
    </div>
  );
}

export default function App() {
  const [ready, setReady] = useState(false);
  const [loadingChat, setLoadingChat] = useState(true);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [hasKey, setHasKey] = useState(false);
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [modelsFetchedAt, setModelsFetchedAt] = useState<string | null>(null);
  const [experts, setExperts] = useState<Expert[]>([]);
  const [guardrails, setGuardrails] = useState<Guardrails>(() => createSeedGuardrails());
  const [businessProfile, setBusinessProfile] = useState<BusinessProfile>(() =>
    getDefaultBusinessProfile()
  );
  const [workspaceView, setWorkspaceView] = useState<WorkspaceView>('chat');
  const [library, setLibrary] = useState<LibraryItem[]>([]);
  const [activePanel, setActivePanel] = useState<ActivePanel>(null);
  const [railPinned, setRailPinned] = useState<boolean>(
    () => localStorage.getItem(LS_KEYS.RAIL_PINNED) === 'true'
  );
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardDraft, setWizardDraft] = useState<Partial<CampaignIntake> | null>(null);
  const [importExportOpen, setImportExportOpen] = useState(false);
  const [onboardingOpen, setOnboardingOpen] = useState(false);
  const [onboardingInitialStep, setOnboardingInitialStep] = useState(0);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [debugOpen, setDebugOpen] = useState(
    () =>
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('debug') === '1'
  );
  const [debugEntries, setDebugEntries] = useState<DebugEntry[]>([]);

  useGlobalEyeTracker('studioEyeBadge');

  const pushToast = useCallback(
    (message: string, variant: ToastItem['variant'] = 'info') => {
      const id = generateId();
      setToasts((prev) => [{ id, message, variant }, ...prev].slice(0, 3));
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4000);
    },
    []
  );

  const addDebugEntry = useCallback((entry: Omit<DebugEntry, 'id' | 'timestamp'>) => {
    setDebugEntries((prev) =>
      [{ id: generateId(), timestamp: nowIso(), ...entry }, ...prev].slice(0, 40)
    );
  }, []);

  const isConfigured = useMemo(() => {
    if (settings.provider === 'mock') return true;
    return hasKey && settings.model.trim().length > 0;
  }, [settings.provider, settings.model, hasKey]);

  const handleUpdateSettings = useCallback(
    async (patch: Partial<AppSettings>) => {
      const prev = settings;
      const next: AppSettings = { ...settings, ...patch, strictMode: true };
      setSettings(next);
      try {
        await saveSettings(next);
        const keyPresent = await hasApiKey(next.provider);
        setHasKey(keyPresent);
        if (patch.provider && patch.provider !== prev.provider) {
          if (next.provider === 'mock') {
            const demoModels = await fetchAndCacheModels('mock');
            setModels(demoModels.models);
            setModelsFetchedAt(demoModels.fetchedAt);
          } else if (keyPresent) {
            try {
              const res = await fetchAndCacheModels(next.provider);
              setModels(res.models);
              setModelsFetchedAt(res.fetchedAt);
            } catch {
              setModels([]);
            }
          } else {
            setModels([]);
            setModelsFetchedAt(null);
          }
        }
      } catch {
        setSettings(prev);
        pushToast('Failed to save settings to IndexedDB.', 'danger');
      }
    },
    [settings, pushToast]
  );

  const campaigns = useCampaigns({
    settings,
    guardrails,
    businessProfile,
    isConfigured,
    onRequireSetup: () => setActivePanel('settings'),
    pushToast,
    addDebugEntry,
    onPackageReadyToView: () => {
      setWizardOpen(false);
      setWizardDraft(null);
      setWorkspaceView('campaigns');
    },
  });

  const chat = useChat({
    settings,
    guardrails,
    experts,
    businessProfile,
    packages: campaigns.packages,
    activePackageId: campaigns.activePackageId,
    isConfigured,
    onUpdateSettings: handleUpdateSettings,
    onOpenSettingsPanel: () => setActivePanel('settings'),
    onCloseMobilePanel: setActivePanel,
    onAddLibraryItem: (item) => setLibrary((prev) => [item, ...prev]),
    onProposePlan: campaigns.proposePlanPackage,
    onEditPlan: campaigns.editProposedPlan,
    onConfirmPlan: campaigns.confirmAndGeneratePlan,
    onProposeDeliverableEdit: campaigns.proposeDeliverableEdit,
    onApplyDeliverableEdit: campaigns.applyDeliverableEditProposal,
    onCreateRevisionPackage: campaigns.createRevisionPackage,
    pushToast,
    addDebugEntry,
  });

  // Destructure stable callbacks & values for hook dependencies
  const {
    setPackages,
    assets,
    setAssets,
    setActivePackageId,
    packages,
    activePackageId,
    pkgGenerating,
    pkgProgressLabel,
    regeneratingDeliverableId,
    generatingImagePromptsPkgId,
    generatePackage,
    editProposedPlan,
    confirmAndGeneratePlan,
    retryFailed,
    regenerateDeliverable,
    undoDeliverableRevision,
    addDeliverableComment,
    toggleCommentResolved,
    toggleChecklistTask,
    toggleDeliverableApprove,
    toggleOutreachConfirmed,
    removePackageById,
    uploadAssets,
    updateAsset,
    removeAsset,
    saveCreativeSpec,
    generateImagePromptsForPackage,
    cancelOperation,
  } = campaigns;

  const {
    chats,
    setChats,
    activeChat,
    setActiveChat,
    messages,
    setMessages,
    draft,
    setDraft,
    referencePhoto,
    setReferencePhoto,
    streamingState,
    composerInputRef,
    handleSend,
    handleStop,
    handleSaveToLibrary,
    handleNewChat,
    handleSelectChat,
    handleDeleteChat,
    handleContinueMessage,
    handleErrorAction,
    handleApplyEditProposal,
    handleDismissEditProposal,
  } = chat;

  // Sync theme to <html> and mobile theme-color meta
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', settings.theme);
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    const metaTheme = document.getElementById('themeColor');
    if (metaTheme) {
      metaTheme.setAttribute('content', settings.theme === 'dark' ? '#111110' : '#F4EFE4');
    }
  }, [settings.theme]);

  const bootstrapStudio = useCallback(async () => {
    setLoadingChat(true);
    try {
      const { skippedCount } = await ensureSeedData();
      const [
        loadedSettings,
        expRes,
        loadedGuardrails,
        loadedProfile,
        loadedPackages,
        loadedAssets,
        libRes,
        initialChat,
        allChats,
      ] = await Promise.all([
        loadSettings(),
        loadExperts(),
        loadGuardrails(),
        loadBusinessProfile(),
        loadPackages(),
        loadAssets(),
        loadLibrary(),
        getOrCreateActiveChat(),
        loadAllChats(),
      ]);

      const msgs = await loadMessagesForChat(initialChat.id);
      const keyPresent = await hasApiKey(loadedSettings.provider);

      setSettings(loadedSettings);
      setExperts(expRes.experts);
      setGuardrails(loadedGuardrails);
      setBusinessProfile(loadedProfile);
      setPackages(loadedPackages);
      setAssets(loadedAssets);
      setActivePackageId(
        (curr) =>
          curr ??
          loadedPackages.find((p) => p.status !== 'draft')?.id ??
          loadedPackages[0]?.id ??
          null
      );
      setLibrary(libRes.items);
      setChats(allChats.length > 0 ? allChats : [initialChat]);
      setActiveChat(initialChat);
      setMessages(msgs);
      setHasKey(keyPresent);

      const hasUserMessages = msgs.some((m) => m.role === 'user') || allChats.length > 1;
      const hasPackages = loadedPackages.length > 0;
      if (shouldAutoShowOnboarding({ hasUserMessages, hasPackages })) {
        const savedOnboarding = loadOnboardingState();
        setOnboardingInitialStep(savedOnboarding?.lastStepIndex ?? 0);
        setOnboardingOpen(true);
      }

      if (skippedCount > 0 || expRes.skipped > 0 || libRes.skipped > 0) {
        pushToast(
          'One item could not be loaded and was skipped. Export your data to back up what is readable.',
          'danger'
        );
      }

      if (keyPresent) {
        try {
          const cached = await fetchAndCacheModels(loadedSettings.provider);
          setModels(cached.models);
          setModelsFetchedAt(cached.fetchedAt);
        } catch {
          // Non-fatal on boot
        }
      }
    } finally {
      setLoadingChat(false);
      setReady(true);
    }
  }, [pushToast, setActiveChat, setActivePackageId, setAssets, setChats, setMessages, setPackages]);

  useEffect(() => {
    bootstrapStudio();
  }, [bootstrapStudio]);

  useEffect(() => {
    if (railPinned && activePanel === null && window.innerWidth >= 1100) {
      setActivePanel('library');
    }
  }, [railPinned, activePanel]);

  const handleToggleTheme = useCallback(() => {
    const nextTheme = settings.theme === 'dark' ? 'light' : 'dark';
    handleUpdateSettings({ theme: nextTheme });
  }, [handleUpdateSettings, settings.theme]);

  const handleEnableDemoMode = useCallback(async () => {
    await handleUpdateSettings({
      provider: 'mock',
      model: DEMO_MODEL_ID,
    });
    const demoModels = await fetchAndCacheModels('mock');
    setModels(demoModels.models);
    setModelsFetchedAt(demoModels.fetchedAt);
    setHasKey(true);
    localStorage.setItem(LS_KEYS.ONBOARDED, 'true');
    pushToast('Demo Mode active — try asking Jennifer anything.', 'success');
  }, [handleUpdateSettings, pushToast]);

  const handleValidateAndLoadModels = useCallback(
    async (providerId: ProviderId, rawKey: string) => {
      const provider = await createProvider(providerId, rawKey);
      await provider.validateKey();
      const res = await fetchAndCacheModels(providerId, { forceRefresh: true, explicitKey: rawKey });
      setModels(res.models);
      setModelsFetchedAt(res.fetchedAt);
      setHasKey(true);
      if (!settings.model && res.models.length > 0) {
        const preferred =
          res.models.find((m) => m.id === 'llama-3.3-70b-versatile') ??
          res.models.find((m) => m.free) ??
          res.models[0];
        if (preferred) {
          await handleUpdateSettings({ model: preferred.id });
        }
      }
      localStorage.setItem(LS_KEYS.ONBOARDED, 'true');
      pushToast(`Loaded ${res.models.length} models.`, 'success');
    },
    [handleUpdateSettings, pushToast, settings.model]
  );

  const handleRefreshModels = useCallback(async () => {
    try {
      const res = await fetchAndCacheModels(settings.provider, { forceRefresh: true });
      setModels(res.models);
      setModelsFetchedAt(res.fetchedAt);
      pushToast(`Refreshed ${res.models.length} models.`, 'success');
    } catch (err) {
      pushToast(err instanceof Error ? err.message : 'Could not refresh models.', 'danger');
    }
  }, [pushToast, settings.provider]);

  const altModelId = useMemo(() => {
    const preferredOrder = Object.keys(MODEL_METADATA[settings.provider] ?? {});
    const candidates = models.filter(
      (m) =>
        m.id !== settings.model &&
        (settings.provider === 'openai' || m.free) &&
        !m.id.toLowerCase().includes('allam')
    );
    const curated = preferredOrder.find((id) => candidates.some((c) => c.id === id));
    return curated ?? candidates[0]?.id;
  }, [models, settings.model, settings.provider]);

  const openWinterBookingsWizard = useCallback(() => {
    setWizardDraft(buildWinterBookingsPreset(businessProfile, settings.language));
    setWizardOpen(true);
  }, [businessProfile, settings.language]);

  const handleRestartOnboarding = useCallback(() => {
    resetOnboardingState();
    setOnboardingInitialStep(0);
    setActivePanel(null);
    setMobileMenuOpen(false);
    setOnboardingOpen(true);
  }, []);

  const handleCompleteOnboarding = useCallback(
    (lastStepIndex: number) => {
      markOnboardingCompleted(lastStepIndex);
      setOnboardingOpen(false);
      pushToast('Onboarding completed. Open Guide anytime from the top bar.', 'success');
    },
    [pushToast]
  );

  const handleSkipOnboarding = useCallback((lastStepIndex: number) => {
    markOnboardingSkipped(lastStepIndex);
    setOnboardingOpen(false);
  }, []);

  const handleOnboardingAction = useCallback(
    (action: OnboardingActionId) => {
      switch (action) {
        case 'demo_mode':
          void handleEnableDemoMode();
          break;
        case 'open_settings':
          setActivePanel('settings');
          break;
        case 'open_profile':
          setActivePanel('profile');
          break;
        case 'open_guardrails':
          setActivePanel('guardrails');
          break;
        case 'open_winter_wizard':
          openWinterBookingsWizard();
          break;
        case 'open_info':
          setActivePanel(null);
          setWorkspaceView('info');
          break;
        case 'focus_chat':
          setActivePanel(null);
          setWorkspaceView('chat');
          composerInputRef.current?.focus();
          break;
      }
    },
    [composerInputRef, handleEnableDemoMode, openWinterBookingsWizard]
  );

  // Desktop keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (streamingState.active) {
          handleStop();
        } else if (activePanel) {
          setActivePanel(null);
        } else if (mobileMenuOpen) {
          setMobileMenuOpen(false);
        }
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        composerInputRef.current?.focus();
      } else if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        setActivePanel((p) => (p === 'library' ? null : 'library'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activePanel, composerInputRef, handleStop, mobileMenuOpen, streamingState.active]);

  const handleCopyText = useCallback(
    async (text: string) => {
      try {
        await navigator.clipboard.writeText(text);
        pushToast('Copied to clipboard.', 'success');
      } catch {
        pushToast('Could not access clipboard.', 'danger');
      }
    },
    [pushToast]
  );

  const handleSaveDeliverableToLibrary = useCallback(
    async (
      pkgName: string | null,
      deliverable: CampaignDeliverable,
      type: LibraryItemType
    ) => {
      const brandTag =
        businessProfile.businessName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '') || 'studio';
      const item: LibraryItem = {
        id: generateId(),
        title: pkgName ? `${pkgName} — ${deliverable.title}` : deliverable.title,
        content: deliverable.markdown,
        type,
        tags: [brandTag, deliverable.kind],
        createdAt: nowIso(),
      };
      await saveLibraryItem(item);
      setLibrary((prev) => [item, ...prev]);
      pushToast('Saved deliverable to Content Library.', 'success');
    },
    [businessProfile.businessName, pushToast]
  );

  const brandDisplayName = businessProfile.businessName || 'Studio';

  const panelTitles: Record<Exclude<ActivePanel, null>, string> = {
    chats: `Chats (${chats.length})`,
    settings: 'Settings',
    library: `Content Library (${library.length})`,
    experts: 'Specialist Experts',
    guardrails: 'Brand DNA Guardrails',
    profile: 'Business Profile',
  };

  if (!ready) {
    return (
      <div className="relative z-[1] min-h-dvh flex flex-col items-center justify-center gap-3 text-[var(--text-muted)] text-sm">
        <EyeEmblem size="lg" />
        <span>Opening {brandDisplayName} Studio…</span>
      </div>
    );
  }

  return (
    <div className="relative z-[1] min-h-dvh h-dvh flex flex-col text-[var(--text)] overflow-hidden">
      {/* Top Bar */}
      <header className="sticky top-0 z-30 shrink-0 h-16 pt-[env(safe-area-inset-top)] glass-surface border-b border-[var(--border)] px-3 sm:px-6 flex items-center justify-between gap-4 md:gap-8">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open menu"
            className="md:hidden min-h-[44px] min-w-[44px] -ml-1 flex items-center justify-center rounded-full text-[var(--text)] hover:bg-[var(--surface-muted)] transition-colors"
          >
            <Menu className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setWorkspaceView('chat');
              setActivePanel(null);
              composerInputRef.current?.focus();
            }}
            className="flex items-center gap-2.5 min-w-0 text-left rounded-full pr-1 focus-visible:outline-none"
            title="Return to chat"
          >
            <EyeEmblem size="sm" badgeId="studioEyeBadge" />
            <span className="text-[17px] font-semibold tracking-[-0.02em] text-[var(--text)] whitespace-nowrap shrink-0">
              {brandDisplayName}
            </span>
          </button>
        </div>

        <nav className="hidden md:flex items-center gap-5 lg:gap-6 text-sm font-medium text-[var(--text-muted)]">
          <button
            type="button"
            onClick={() => setWorkspaceView('chat')}
            className={`hover:text-[var(--text)] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 ${
              workspaceView === 'chat' && !activePanel ? 'text-[var(--text)] underline' : ''
            }`}
          >
            Chat
          </button>
          <button
            type="button"
            onClick={() => setWorkspaceView('campaigns')}
            className={`hover:text-[var(--text)] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 ${
              workspaceView === 'campaigns' ? 'text-[var(--text)] underline' : ''
            }`}
          >
            Campaigns{packages.length > 0 ? ` (${packages.length})` : ''}
          </button>
          <button
            type="button"
            onClick={() => setWorkspaceView('modules')}
            className={`hover:text-[var(--text)] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 ${
              workspaceView === 'modules' ? 'text-[var(--text)] underline' : ''
            }`}
          >
            Modules
          </button>
          <button
            type="button"
            onClick={() => {
              setWorkspaceView('info');
              setActivePanel(null);
            }}
            className={`hover:text-[var(--text)] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 ${
              workspaceView === 'info' && !activePanel ? 'text-[var(--text)] underline' : ''
            }`}
          >
            Guide
          </button>
          <button
            type="button"
            onClick={() => setActivePanel((p) => (p === 'guardrails' ? null : 'guardrails'))}
            className={`hover:text-[var(--text)] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 ${
              activePanel === 'guardrails' ? 'text-[var(--text)] underline' : ''
            }`}
          >
            Brand DNA
          </button>
          <button
            type="button"
            onClick={() => setActivePanel((p) => (p === 'library' ? null : 'library'))}
            className={`hover:text-[var(--text)] hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 ${
              activePanel === 'library' ? 'text-[var(--text)] underline' : ''
            }`}
          >
            Library
          </button>
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleToggleTheme}
            aria-label={settings.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            title={settings.theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
            className="w-10 h-10 rounded-full glass-surface border border-[var(--border)] hover:border-[var(--border-strong)] flex items-center justify-center text-[var(--text)] transition-transform hover:scale-[1.04] active:scale-[0.96]"
          >
            {settings.theme === 'dark' ? (
              <Sun className="w-[18px] h-[18px]" />
            ) : (
              <Moon className="w-[18px] h-[18px]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setActivePanel((p) => (p === 'library' ? null : 'library'))}
            className="md:hidden min-h-[40px] px-3.5 py-1.5 text-xs font-semibold rounded-full glass-surface border border-[var(--border)] text-[var(--text)] whitespace-nowrap shrink-0"
          >
            Library
          </button>

          <button
            type="button"
            onClick={() => setActivePanel((p) => (p === 'settings' ? null : 'settings'))}
            className={`min-h-[40px] px-4 py-1.5 text-xs sm:text-sm font-semibold rounded-full transition-all whitespace-nowrap shrink-0 ${
              activePanel === 'settings'
                ? 'bg-[var(--obsidian)] text-[#F4EFE4] dark:bg-[var(--sand)] dark:text-[#181817]'
                : 'bg-[var(--lime)] hover:bg-[var(--lime-hover)] text-[#181817] shadow-[var(--shadow)]'
            }`}
          >
            Settings
          </button>
        </div>
      </header>

      {/* Main Workspace */}
      <div className="flex-1 min-h-0 flex relative">
        <main className="flex-1 min-w-0 flex flex-col">
          {workspaceView === 'chat' && (
            <>
              <div className="px-4 sm:px-6 py-2 border-b border-[var(--border)] flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={handleNewChat}
                    className="font-medium hover:text-[var(--text)] transition-colors"
                  >
                    + New chat
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivePanel((p) => (p === 'chats' ? null : 'chats'))}
                    className="font-medium hover:text-[var(--text)] transition-colors"
                  >
                    Chats ({chats.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivePanel((p) => (p === 'profile' ? null : 'profile'))}
                    className="hidden sm:inline font-medium hover:text-[var(--text)] transition-colors"
                  >
                    Business Profile
                  </button>
                </div>

                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={openWinterBookingsWizard}
                    className="font-semibold text-[var(--tangerine)] hover:underline underline-offset-4 transition-colors"
                  >
                    Winter Bookings Package →
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setWizardDraft(null);
                      setWizardOpen(true);
                    }}
                    className="hidden sm:inline font-semibold text-[var(--text)] hover:text-[var(--tangerine)] transition-colors"
                  >
                    Custom Campaign →
                  </button>
                </div>
              </div>

              <ChatList
                messages={messages}
                packages={packages}
                pkgGenerating={pkgGenerating}
                loading={loadingChat}
                isConfigured={isConfigured}
                streamingState={streamingState}
                altModelId={altModelId}
                businessProfile={businessProfile}
                onSelectSuggestion={(text) => {
                  setDraft(text);
                  composerInputRef.current?.focus();
                }}
                onOpenSettings={() => setActivePanel('settings')}
                onEnableDemoMode={handleEnableDemoMode}
                onOpenCampaignBuilder={(prefill) => {
                  setWizardDraft(prefill);
                  setWizardOpen(true);
                }}
                onEditPlan={(pkgId, cmd) => {
                  void editProposedPlan(pkgId, cmd);
                }}
                onConfirmPlan={(pkgId) => {
                  void confirmAndGeneratePlan(pkgId, activeChat?.id);
                }}
                onOpenPackage={(pkgId) => {
                  setActivePackageId(pkgId);
                  setWorkspaceView('campaigns');
                }}
                onOpenPlanAdvanced={(plan) => {
                  const linked = packages.find((p) => p.id === plan.id);
                  setWizardDraft(
                    planToIntake(plan, businessProfile, settings.language, linked?.intake)
                  );
                  setWizardOpen(true);
                }}
                onApplyEditProposal={(msg) => {
                  void handleApplyEditProposal(msg);
                }}
                onDismissEditProposal={(msg) => {
                  void handleDismissEditProposal(msg);
                }}
                onSaveToLibrary={handleSaveToLibrary}
                onErrorAction={handleErrorAction}
                onContinue={handleContinueMessage}
                onCopy={handleCopyText}
              />

              <Composer
                draft={draft}
                onDraftChange={setDraft}
                referencePhoto={referencePhoto}
                onReferencePhotoChange={setReferencePhoto}
                onSend={handleSend}
                onStop={handleStop}
                onOpenWizard={openWinterBookingsWizard}
                onOpenSettings={() => setActivePanel('settings')}
                onEnableDemoMode={handleEnableDemoMode}
                isStreaming={streamingState.active}
                isConfigured={isConfigured}
                inputRef={composerInputRef}
              />
            </>
          )}

          {workspaceView === 'campaigns' && (
            <Suspense fallback={<ViewFallback />}>
              <PackageView
                packages={packages}
                assets={assets}
                activePackageId={activePackageId}
                businessProfile={businessProfile}
                guardrails={guardrails}
                defaultLanguage={settings.language}
                pkgGenerating={pkgGenerating}
                pkgProgressLabel={pkgProgressLabel}
                regeneratingDeliverableId={regeneratingDeliverableId}
                generatingImagePromptsPkgId={generatingImagePromptsPkgId}
                onSelectPackage={setActivePackageId}
                onNewPackage={() => {
                  setWizardDraft(null);
                  setWizardOpen(true);
                }}
                onNewWinterPackage={openWinterBookingsWizard}
                onGenerateDraftPlan={(pkgId) => {
                  void confirmAndGeneratePlan(pkgId, activeChat?.id);
                }}
                onRetryFailed={retryFailed}
                onToggleChecklistTask={toggleChecklistTask}
                onToggleDeliverableApprove={toggleDeliverableApprove}
                onToggleOutreachConfirmed={toggleOutreachConfirmed}
                onRegenerateDeliverable={(pkg, d, instruction, resolvedCommentId) =>
                  regenerateDeliverable(pkg, d, instruction, resolvedCommentId)
                }
                onAddDeliverableComment={addDeliverableComment}
                onToggleCommentResolved={toggleCommentResolved}
                onCancelRegenerate={cancelOperation}
                onUndoDeliverable={undoDeliverableRevision}
                onSaveDeliverableToLibrary={(pkg, d, type) =>
                  handleSaveDeliverableToLibrary(pkg.name, d, type)
                }
                onAskJenniferRevise={(pkg) => {
                  setActivePackageId(pkg.id);
                  setWorkspaceView('chat');
                  setDraft(`For our active campaign "${pkg.name}", please help revise: `);
                  window.setTimeout(() => composerInputRef.current?.focus(), 50);
                }}
                onDeletePackage={removePackageById}
                onUploadAssets={uploadAssets}
                onUpdateAsset={updateAsset}
                onRemoveAsset={removeAsset}
                onSaveCreativeSpec={saveCreativeSpec}
                onGenerateImagePrompts={generateImagePromptsForPackage}
                onCopy={handleCopyText}
                onNotify={pushToast}
              />
            </Suspense>
          )}

          {workspaceView === 'modules' && (
            <Suspense fallback={<ViewFallback />}>
              <ModulesView
                settings={settings}
                guardrails={guardrails}
                businessProfile={businessProfile}
                packages={packages}
                isConfigured={isConfigured}
                onOpenSettings={() => setActivePanel('settings')}
                onEnableDemoMode={handleEnableDemoMode}
                onSaveToLibrary={(deliverable, type) =>
                  handleSaveDeliverableToLibrary(null, deliverable, type)
                }
                onCopy={handleCopyText}
                onNotify={pushToast}
                onDebugEntry={addDebugEntry}
              />
            </Suspense>
          )}

          {workspaceView === 'info' && (
            <Suspense fallback={<ViewFallback />}>
              <InfoPage
                businessName={brandDisplayName}
                onStartOnboarding={handleRestartOnboarding}
                onGoToChat={() => {
                  setWorkspaceView('chat');
                  setActivePanel(null);
                  composerInputRef.current?.focus();
                }}
                onGoToCampaigns={() => {
                  setWorkspaceView('campaigns');
                  setActivePanel(null);
                }}
              />
            </Suspense>
          )}
        </main>

        {/* Drawer / Right Rail */}
        {activePanel && (
          <aside
            aria-label={panelTitles[activePanel]}
            className="fixed inset-0 z-40 md:static md:inset-auto md:z-20 md:w-[390px] xl:w-[420px] shrink-0 bg-[var(--bg)] md:bg-[var(--surface)] md:backdrop-blur-xl md:border-l border-[var(--border)] flex flex-col shadow-[var(--shadow-drawer)] md:shadow-none"
          >
            <div className="h-16 px-5 glass-surface md:bg-transparent border-b border-[var(--border)] flex items-center justify-between gap-2 shrink-0">
              <h2 className="text-lg font-light tracking-[-0.015em] text-[var(--text)] truncate">
                {panelTitles[activePanel]}
              </h2>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    const next = !railPinned;
                    setRailPinned(next);
                    localStorage.setItem(LS_KEYS.RAIL_PINNED, String(next));
                  }}
                  title={railPinned ? 'Unpin panel' : 'Pin panel on desktop'}
                  aria-label={railPinned ? 'Unpin panel' : 'Pin panel'}
                  className="hidden xl:flex min-h-[38px] min-w-[38px] items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--border-strong)] transition-colors"
                >
                  {railPinned ? (
                    <PanelRightClose className="w-4 h-4" />
                  ) : (
                    <PanelRightOpen className="w-4 h-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setActivePanel(null)}
                  aria-label="Close panel"
                  className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-full border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)] hover:border-[var(--border-strong)] transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 sm:p-5">
              {activePanel === 'chats' && (
                <ChatsPanel
                  chats={chats}
                  activeChatId={activeChat?.id ?? null}
                  disabled={streamingState.active}
                  onSelectChat={handleSelectChat}
                  onNewChat={handleNewChat}
                  onDeleteChat={handleDeleteChat}
                />
              )}

              {activePanel === 'settings' && (
                <SettingsPanel
                  settings={settings}
                  models={models}
                  modelsFetchedAt={modelsFetchedAt}
                  onUpdateSettings={handleUpdateSettings}
                  onValidateAndLoadModels={handleValidateAndLoadModels}
                  onRefreshModels={handleRefreshModels}
                  onOpenExperts={() => setActivePanel('experts')}
                  onOpenGuardrails={() => setActivePanel('guardrails')}
                  onOpenProfile={() => setActivePanel('profile')}
                  onOpenImportExport={() => setImportExportOpen(true)}
                  onRestartOnboarding={handleRestartOnboarding}
                  onOpenInfo={() => {
                    setWorkspaceView('info');
                    setActivePanel(null);
                  }}
                  onClearAllData={async () => {
                    await clearAllStudioData();
                    await saveApiKey('groq', '', false);
                    setActivePanel(null);
                    await bootstrapStudio();
                    pushToast('All studio data cleared.', 'info');
                  }}
                  onUnlockDebug={() => {
                    setDebugOpen(true);
                    pushToast('Diagnostics enabled.', 'info');
                  }}
                />
              )}

              {activePanel === 'library' && (
                <LibraryPanel
                  items={library}
                  onDeleteItem={async (id) => {
                    await deleteLibraryItem(id);
                    setLibrary((prev) => prev.filter((it) => it.id !== id));
                    pushToast('Removed from library.', 'info');
                  }}
                  onBulkDelete={async (ids) => {
                    for (const id of ids) {
                      await deleteLibraryItem(id);
                    }
                    setLibrary((prev) => prev.filter((it) => !ids.includes(it.id)));
                    pushToast(`Deleted ${ids.length} item(s).`, 'info');
                  }}
                  onCopy={handleCopyText}
                  onNotify={pushToast}
                />
              )}

              {activePanel === 'experts' && (
                <ExpertEditor
                  experts={experts}
                  onSaveExpert={async (exp) => {
                    await saveExpert(exp);
                    const res = await loadExperts();
                    setExperts(res.experts);
                  }}
                  onDeleteExpert={async (id) => {
                    await removeExpert(id);
                    const res = await loadExperts();
                    setExperts(res.experts);
                  }}
                  onImportExperts={async (incoming) => {
                    for (const exp of incoming) {
                      await saveExpert(exp);
                    }
                    const res = await loadExperts();
                    setExperts(res.experts);
                  }}
                  onNotify={pushToast}
                />
              )}

              {activePanel === 'guardrails' && (
                <GuardrailsEditor
                  guardrails={guardrails}
                  onSaveGuardrails={async (next) => {
                    const saved = await saveGuardrails(next);
                    setGuardrails(saved);
                  }}
                  onNotify={pushToast}
                />
              )}

              {activePanel === 'profile' && (
                <BusinessProfileEditor
                  profile={businessProfile}
                  onSaveProfile={async (next) => {
                    const saved = await saveBusinessProfile(next);
                    setBusinessProfile(saved);
                  }}
                  onResetProfile={async () => {
                    const restored = await resetBusinessProfile();
                    setBusinessProfile(restored);
                  }}
                  onNotify={pushToast}
                />
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Mobile Navigation Sheet */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 md:hidden bg-[rgba(24,24,23,0.5)] backdrop-blur-[4px] flex flex-col justify-end"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileMenuOpen(false);
          }}
        >
          <div className="bg-[var(--bg)] border-t border-[var(--border)] rounded-t-[32px] px-4 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] space-y-2 shadow-[var(--shadow-md)]">
            <div className="w-10 h-1 rounded-full bg-[var(--border-strong)] mx-auto mb-2" />
            <div className="flex items-center justify-between pb-2.5 border-b border-[var(--border)]">
              <div className="flex items-center gap-2.5">
                <EyeEmblem size="sm" />
                <span className="text-sm font-semibold">{brandDisplayName} Studio</span>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close menu"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--surface-muted)]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setWorkspaceView('chat');
              }}
              className="w-full min-h-[48px] px-4 text-left text-sm font-medium rounded-2xl hover:bg-[var(--surface)] transition-colors"
            >
              Chat
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setWorkspaceView('campaigns');
              }}
              className="w-full min-h-[48px] px-4 text-left text-sm font-medium rounded-2xl hover:bg-[var(--surface)] transition-colors"
            >
              Campaign Packages ({packages.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                openWinterBookingsWizard();
              }}
              className="w-full min-h-[48px] px-4 text-left text-sm font-semibold text-[var(--tangerine)] rounded-2xl hover:bg-[var(--surface)] transition-colors"
            >
              + Winter Bookings Package
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setWorkspaceView('modules');
              }}
              className="w-full min-h-[48px] px-4 text-left text-sm font-medium rounded-2xl hover:bg-[var(--surface)] transition-colors"
            >
              Studio Modules
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setActivePanel(null);
                setWorkspaceView('info');
              }}
              className="w-full min-h-[48px] px-4 text-left text-sm font-medium rounded-2xl hover:bg-[var(--surface)] transition-colors"
            >
              Guide, Manual &amp; FAQ
            </button>
            <button
              type="button"
              onClick={handleRestartOnboarding}
              className="w-full min-h-[48px] px-4 text-left text-sm font-medium rounded-2xl hover:bg-[var(--surface)] transition-colors"
            >
              Start Onboarding Tour
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setWorkspaceView('chat');
                handleNewChat();
              }}
              className="w-full min-h-[48px] px-4 text-left text-sm font-medium rounded-2xl hover:bg-[var(--surface)] transition-colors"
            >
              New chat
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setActivePanel('chats');
              }}
              className="w-full min-h-[48px] px-4 text-left text-sm font-medium rounded-2xl hover:bg-[var(--surface)] transition-colors"
            >
              Chats ({chats.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setActivePanel('profile');
              }}
              className="w-full min-h-[48px] px-4 text-left text-sm font-medium rounded-2xl hover:bg-[var(--surface)] transition-colors"
            >
              Business Profile
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setActivePanel('guardrails');
              }}
              className="w-full min-h-[48px] px-4 text-left text-sm font-medium rounded-2xl hover:bg-[var(--surface)] transition-colors"
            >
              Brand DNA Guardrails
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setActivePanel('library');
              }}
              className="w-full min-h-[48px] px-4 text-left text-sm font-medium rounded-2xl hover:bg-[var(--surface)] transition-colors"
            >
              Content Library ({library.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setActivePanel('settings');
              }}
              className="w-full min-h-[48px] px-4 text-left text-sm font-medium rounded-2xl hover:bg-[var(--surface)] transition-colors"
            >
              Settings
            </button>
          </div>
        </div>
      )}

      {wizardOpen && (
        <Suspense fallback={null}>
          <Wizard
            guardrails={guardrails}
            businessProfile={businessProfile}
            defaultLanguage={settings.language}
            initialDraft={wizardDraft}
            isGenerating={pkgGenerating}
            progressLabel={pkgProgressLabel}
            onCancel={() => {
              if (!pkgGenerating) {
                setWizardOpen(false);
                setWizardDraft(null);
              }
            }}
            onStop={() => cancelOperation('__build__')}
            onGeneratePackage={(intake) => generatePackage(intake, activeChat?.id)}
          />
        </Suspense>
      )}

      {importExportOpen && (
        <Suspense fallback={null}>
          <ImportExportModal
            open={importExportOpen}
            onClose={() => setImportExportOpen(false)}
            onImportComplete={bootstrapStudio}
            onNotify={pushToast}
          />
        </Suspense>
      )}

      {onboardingOpen && (
        <Suspense fallback={null}>
          <OnboardingStepper
            open={onboardingOpen}
            initialStepIndex={onboardingInitialStep}
            businessName={brandDisplayName}
            isConfigured={isConfigured}
            provider={settings.provider}
            onComplete={handleCompleteOnboarding}
            onSkip={handleSkipOnboarding}
            onRunAction={handleOnboardingAction}
          />
        </Suspense>
      )}

      <DebugDrawer
        open={debugOpen}
        entries={debugEntries}
        onClose={() => setDebugOpen(false)}
        onClear={() => setDebugEntries([])}
      />

      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}