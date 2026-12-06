import { useCallback, useRef, useState } from 'react';
import { detectFollowUpIntent, resolveEditTarget } from '../campaign/followUp';
import { type PlanEditCommand } from '../campaign/plan';
import { parsePlanIntent } from '../campaign/planIntent';
import { STRINGS } from '../i18n/strings';
import { runJenniferTurn } from '../orchestration/jennifer';
import { detectCampaignIntent } from '../orchestration/router';
import { AIError } from '../providers/errors';
import {
  createNewChat,
  deleteChat,
  deleteMessage,
  loadMessagesForChat,
  saveLibraryItem,
  saveMessage,
  updateChat,
} from '../storage/entities';
import type {
  ActivePanel,
  AppSettings,
  BusinessProfile,
  CampaignDeliverable,
  CampaignIntake,
  CampaignPackage,
  CampaignPlan,
  Chat,
  ChatMessage,
  DebugEntry,
  DeliverableEditProposal,
  Expert,
  Guardrails,
  LibraryItem,
  LibraryItemType,
  ToastItem,
} from '../types';
import { nowIso } from '../utils/dates';
import { generateId } from '../utils/id';

interface UseChatParams {
  settings: AppSettings;
  guardrails: Guardrails;
  experts: Expert[];
  businessProfile: BusinessProfile;
  packages: CampaignPackage[];
  activePackageId: string | null;
  isConfigured: boolean;
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  onOpenSettingsPanel: () => void;
  onCloseMobilePanel: (panel: ActivePanel) => void;
  onAddLibraryItem: (item: LibraryItem) => void;
  onProposePlan?: (
    plan: CampaignPlan,
    sourceChatId?: string,
    prefill?: Partial<CampaignIntake>,
    lineage?: {
      parentPackageId?: string;
      revisionOf?: number;
      relation?: 'revision' | 'new_related';
    }
  ) => Promise<CampaignPackage>;
  onEditPlan?: (pkgId: string, commands: PlanEditCommand | PlanEditCommand[]) => Promise<void>;
  onConfirmPlan?: (pkgId: string, sourceChatId?: string) => Promise<void>;
  onProposeDeliverableEdit?: (
    pkg: CampaignPackage,
    deliverable: CampaignDeliverable,
    instruction: string,
    signal?: AbortSignal
  ) => Promise<DeliverableEditProposal | null>;
  onApplyDeliverableEdit?: (
    proposal: DeliverableEditProposal
  ) => Promise<CampaignPackage | null>;
  onCreateRevisionPackage?: (
    sourcePkg: CampaignPackage,
    additionNote: string,
    sourceChatId?: string
  ) => Promise<CampaignPackage>;
  pushToast: (message: string, variant?: ToastItem['variant']) => void;
  addDebugEntry: (entry: Omit<DebugEntry, 'id' | 'timestamp'>) => void;
}

export function useChat({
  settings,
  guardrails,
  experts,
  businessProfile,
  packages,
  activePackageId,
  isConfigured,
  onUpdateSettings,
  onOpenSettingsPanel,
  onCloseMobilePanel,
  onAddLibraryItem,
  onProposePlan,
  onEditPlan,
  onConfirmPlan,
  onProposeDeliverableEdit,
  onApplyDeliverableEdit,
  onCreateRevisionPackage,
  pushToast,
  addDebugEntry,
}: UseChatParams) {
  const [chats, setChats] = useState<Chat[]>([]);
  const [activeChat, setActiveChat] = useState<Chat | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [referencePhoto, setReferencePhoto] = useState('');
  const [streamingState, setStreamingState] = useState<{
    active: boolean;
    status: string | null;
    handoffText: string | null;
    expertLabel: string | null;
    buffer: string;
  }>({
    active: false,
    status: null,
    handoffText: null,
    expertLabel: null,
    buffer: '',
  });

  const isGeneratingRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const streamBufferRef = useRef('');
  const handoffTextRef = useRef<string | null>(null);
  const delegatedExpertsRef = useRef<string[]>([]);
  const composerInputRef = useRef<HTMLTextAreaElement | null>(null);

  const executeTurn = useCallback(
    async (userText: string, overrideSettings?: AppSettings, retryErrorMsgId?: string) => {
      const trimmed = userText.trim();
      if (!trimmed || !activeChat || isGeneratingRef.current || streamingState.active) return;

      isGeneratingRef.current = true;
      const activeSettings = overrideSettings ?? settings;
      const turnId = generateId();
      let currentChat: Chat = activeChat;
      let startedStreaming = false;

      try {
        let baseMessages = messages;
        if (retryErrorMsgId) {
          await deleteMessage(retryErrorMsgId);
          baseMessages = messages.filter((m) => m.id !== retryErrorMsgId);
        }

        const lastMsg = baseMessages[baseMessages.length - 1];
        const reuseExistingUserMsg =
          Boolean(retryErrorMsgId) &&
          lastMsg?.role === 'user' &&
          lastMsg.content.trim() === trimmed;

        const prevHistory = reuseExistingUserMsg ? baseMessages.slice(0, -1) : baseMessages;
        if (reuseExistingUserMsg) {
          setMessages(baseMessages);
        } else {
          const userMsg: ChatMessage = {
            id: generateId(),
            chatId: currentChat.id,
            role: 'user',
            content: trimmed,
            timestamp: nowIso(),
            status: 'complete',
            turnId,
          };
          const updatedMessages = [...baseMessages, userMsg];
          setMessages(updatedMessages);
          await saveMessage(userMsg);
        }

        if (prevHistory.filter((m) => m.role === 'user').length === 0) {
          const nextTitle = trimmed.slice(0, 60);
          currentChat = { ...currentChat, title: nextTitle, updatedAt: nowIso() };
          setActiveChat(currentChat);
          setChats((prev) => [currentChat, ...prev.filter((c) => c.id !== currentChat.id)]);
          await updateChat(currentChat);
        }

        // Check for an active proposed campaign plan in this chat
        const latestPlanMsg = [...prevHistory]
          .reverse()
          .find((m) => m.kind === 'plan' && m.planId);
        const activeChatPlan = latestPlanMsg?.planId
          ? packages.find((p) => p.id === latestPlanMsg.planId)?.plan ?? null
          : null;

        if (!retryErrorMsgId && activeChatPlan && activeChatPlan.status === 'proposed') {
          const intent = parsePlanIntent(trimmed, activeChatPlan);
          if (intent.type === 'confirm') {
            const isSvConfirm = /\b(ja|japp|jadå|kör|ser\s+bra|toppen|utmärkt|starta|skapa)\b/i.test(
              trimmed
            );
            const confirmMsg: ChatMessage = {
              id: generateId(),
              chatId: currentChat.id,
              role: 'jennifer',
              content: isSvConfirm
                ? STRINGS.plan.confirmGeneratingReplySv
                : STRINGS.plan.confirmGeneratingReply,
              timestamp: nowIso(),
              status: 'complete',
              savedToLibrary: false,
              turnId,
            };
            await saveMessage(confirmMsg);
            setMessages((curr) => [...curr, confirmMsg]);
            const touchedChat = { ...currentChat, updatedAt: nowIso() };
            setActiveChat(touchedChat);
            setChats((prev) => [touchedChat, ...prev.filter((c) => c.id !== touchedChat.id)]);
            await updateChat(touchedChat);
            addDebugEntry({
              type: 'turn',
              summary: `Confirmed campaign plan (${activeChatPlan.title})`,
              callCount: 0,
              durationMs: 0,
            });
            void onConfirmPlan?.(activeChatPlan.id, currentChat.id);
            return;
          }

          if (intent.type === 'edit') {
            if (onEditPlan && intent.commands.length > 0) {
              await onEditPlan(activeChatPlan.id, intent.commands);
            }
            const editMsg: ChatMessage = {
              id: generateId(),
              chatId: currentChat.id,
              role: 'jennifer',
              content: intent.reply,
              timestamp: nowIso(),
              status: 'complete',
              savedToLibrary: false,
              turnId,
            };
            await saveMessage(editMsg);
            setMessages((curr) => [...curr, editMsg]);
            const touchedChat = { ...currentChat, updatedAt: nowIso() };
            setActiveChat(touchedChat);
            setChats((prev) => [touchedChat, ...prev.filter((c) => c.id !== touchedChat.id)]);
            await updateChat(touchedChat);
            addDebugEntry({
              type: 'turn',
              summary: `Updated campaign plan (${intent.commands.length} edit${intent.commands.length === 1 ? '' : 's'})`,
              callCount: 0,
              durationMs: 0,
            });
            return;
          }
        }

        // Resolve the active non-draft campaign package for follow-ups & chat context
        const confirmedPackages = packages.filter((p) => p.status !== 'draft');
        const activePkgForChat =
          confirmedPackages.find((p) => p.id === activePackageId) ??
          confirmedPackages[0] ??
          null;

        // If Jennifer just asked an edit-target clarification question, handle a short reply ("2" or audience)
        const lastAssistantMsg = [...prevHistory]
          .reverse()
          .find((m) => m.role === 'jennifer');
        const isAmbiguityFollowUp =
          !retryErrorMsgId &&
          Boolean(
            activePkgForChat &&
              onProposeDeliverableEdit &&
              lastAssistantMsg?.content.startsWith(STRINGS.followUp.ambiguousTargetPrefix)
          );

        if (isAmbiguityFollowUp && activePkgForChat && onProposeDeliverableEdit) {
          const priorUserRequest = [...prevHistory]
            .reverse()
            .find((m) => m.role === 'user')?.content;
          const combinedQuery = priorUserRequest ? `${priorUserRequest} ${trimmed}` : trimmed;
          const resolvedFollowUp = resolveEditTarget(combinedQuery, activePkgForChat.deliverables);
          if (resolvedFollowUp.type === 'match') {
            const controller = new AbortController();
            abortRef.current = controller;
            startedStreaming = true;
            setStreamingState({
              active: true,
              status: `Drafting edit for ${resolvedFollowUp.deliverable.title}…`,
              handoffText: null,
              expertLabel: null,
              buffer: '',
            });
            const proposal = await onProposeDeliverableEdit(
              activePkgForChat,
              resolvedFollowUp.deliverable,
              resolvedFollowUp.instruction,
              controller.signal
            );
            if (proposal) {
              const proposalMsg: ChatMessage = {
                id: generateId(),
                chatId: currentChat.id,
                role: 'jennifer',
                kind: 'edit_proposal',
                editProposal: proposal,
                content: `Proposed change for ${proposal.deliverableTitle}: ${proposal.instruction}`,
                timestamp: nowIso(),
                status: 'complete',
                savedToLibrary: false,
                turnId,
              };
              await saveMessage(proposalMsg);
              setMessages((curr) => [...curr, proposalMsg]);
              const touchedChat = { ...currentChat, updatedAt: nowIso() };
              setActiveChat(touchedChat);
              setChats((prev) => [touchedChat, ...prev.filter((c) => c.id !== touchedChat.id)]);
              await updateChat(touchedChat);
            }
            return;
          }
        }

        // Phase 6: deterministic follow-up intents (continue campaign, new related campaign, edit part with confirmation card)
        if (!retryErrorMsgId && (!activeChatPlan || activeChatPlan.status !== 'proposed')) {
          const followUp = detectFollowUpIntent(
            trimmed,
            activePkgForChat,
            packages,
            businessProfile
          );

          if (followUp?.type === 'continue_campaign' && activePkgForChat && onCreateRevisionPackage) {
            const childPkg = await onCreateRevisionPackage(
              activePkgForChat,
              followUp.additionNote,
              currentChat.id
            );
            const planMsg: ChatMessage = {
              id: generateId(),
              chatId: currentChat.id,
              role: 'jennifer',
              kind: 'plan',
              planId: childPkg.id,
              content: childPkg.plan?.summary || STRINGS.plan.intro,
              timestamp: nowIso(),
              status: 'complete',
              savedToLibrary: false,
              turnId,
            };
            await saveMessage(planMsg);
            setMessages((curr) => [...curr, planMsg]);
            const touchedChat = { ...currentChat, updatedAt: nowIso() };
            setActiveChat(touchedChat);
            setChats((prev) => [touchedChat, ...prev.filter((c) => c.id !== touchedChat.id)]);
            await updateChat(touchedChat);
            addDebugEntry({
              type: 'turn',
              summary: `Created v${childPkg.revisionOf ?? 2} continuation plan (${childPkg.name})`,
              callCount: 0,
              durationMs: 0,
            });
            return;
          }

          if (followUp?.type === 'new_campaign' && onProposePlan) {
            const { routeSuggestion, reuseFromPackage } = followUp;
            await onProposePlan(
              routeSuggestion.plan,
              currentChat.id,
              routeSuggestion.prefill,
              reuseFromPackage
                ? {
                    parentPackageId: reuseFromPackage.id,
                    revisionOf: 1,
                    relation: 'new_related',
                  }
                : undefined
            );
            const planMsg: ChatMessage = {
              id: generateId(),
              chatId: currentChat.id,
              role: 'jennifer',
              kind: 'plan',
              planId: routeSuggestion.plan.id,
              content: reuseFromPackage
                ? `Starting a new campaign reusing the tone and offer from "${reuseFromPackage.name}". Here is what I propose:`
                : STRINGS.plan.intro,
              timestamp: nowIso(),
              status: 'complete',
              savedToLibrary: false,
              turnId,
            };
            await saveMessage(planMsg);
            setMessages((curr) => [...curr, planMsg]);
            const touchedChat = { ...currentChat, updatedAt: nowIso() };
            setActiveChat(touchedChat);
            setChats((prev) => [touchedChat, ...prev.filter((c) => c.id !== touchedChat.id)]);
            await updateChat(touchedChat);
            addDebugEntry({
              type: 'turn',
              summary: `Proposed new campaign plan (${routeSuggestion.plan.title})`,
              callCount: 0,
              durationMs: 0,
            });
            return;
          }

          if (followUp?.type === 'edit_part' && activePkgForChat) {
            if (followUp.resolution.type === 'ambiguous') {
              const clarifyMsg: ChatMessage = {
                id: generateId(),
                chatId: currentChat.id,
                role: 'jennifer',
                content: followUp.resolution.clarifyMessage,
                timestamp: nowIso(),
                status: 'complete',
                savedToLibrary: false,
                turnId,
              };
              await saveMessage(clarifyMsg);
              setMessages((curr) => [...curr, clarifyMsg]);
              const touchedChat = { ...currentChat, updatedAt: nowIso() };
              setActiveChat(touchedChat);
              setChats((prev) => [touchedChat, ...prev.filter((c) => c.id !== touchedChat.id)]);
              await updateChat(touchedChat);
              return;
            }

            if (followUp.resolution.type === 'match' && onProposeDeliverableEdit) {
              const controller = new AbortController();
              abortRef.current = controller;
              startedStreaming = true;
              setStreamingState({
                active: true,
                status: `Drafting change for ${followUp.resolution.deliverable.title}…`,
                handoffText: null,
                expertLabel: null,
                buffer: '',
              });
              const proposal = await onProposeDeliverableEdit(
                activePkgForChat,
                followUp.resolution.deliverable,
                followUp.resolution.instruction,
                controller.signal
              );
              if (proposal) {
                const proposalMsg: ChatMessage = {
                  id: generateId(),
                  chatId: currentChat.id,
                  role: 'jennifer',
                  kind: 'edit_proposal',
                  editProposal: proposal,
                  content: `Proposed change for ${proposal.deliverableTitle}: ${proposal.instruction}`,
                  timestamp: nowIso(),
                  status: 'complete',
                  savedToLibrary: false,
                  turnId,
                };
                await saveMessage(proposalMsg);
                setMessages((curr) => [...curr, proposalMsg]);
                const touchedChat = { ...currentChat, updatedAt: nowIso() };
                setActiveChat(touchedChat);
                setChats((prev) => [touchedChat, ...prev.filter((c) => c.id !== touchedChat.id)]);
                await updateChat(touchedChat);
              }
              return;
            }
          }

          // Propose an inline Plan Card without calling an LLM on initial booking/campaign requests
          const proposal = onProposePlan
            ? detectCampaignIntent(trimmed, businessProfile)
            : null;
          if (proposal && onProposePlan) {
            await onProposePlan(proposal.plan, currentChat.id, proposal.prefill);
            const planMsg: ChatMessage = {
              id: generateId(),
              chatId: currentChat.id,
              role: 'jennifer',
              kind: 'plan',
              planId: proposal.plan.id,
              content: STRINGS.plan.intro,
              timestamp: nowIso(),
              status: 'complete',
              savedToLibrary: false,
              turnId,
            };
            await saveMessage(planMsg);
            setMessages((curr) => [...curr, planMsg]);
            const touchedChat = { ...currentChat, updatedAt: nowIso() };
            setActiveChat(touchedChat);
            setChats((prev) => [touchedChat, ...prev.filter((c) => c.id !== touchedChat.id)]);
            await updateChat(touchedChat);
            addDebugEntry({
              type: 'turn',
              summary: `Proposed campaign plan (${proposal.plan.title})`,
              callCount: 0,
              durationMs: 0,
            });
            return;
          }
        }

        const controller = new AbortController();
        abortRef.current = controller;
        streamBufferRef.current = '';
        handoffTextRef.current = null;
        delegatedExpertsRef.current = [];

        const assistantMsgId = generateId();
        const assistantTs = nowIso();
        let lastDbPersistAt = 0;
        let hasPersistedStreaming = false;

        startedStreaming = true;
        setStreamingState({
          active: true,
          status: 'Jennifer is thinking…',
          handoffText: null,
          expertLabel: null,
          buffer: '',
        });

        try {

          const result = await runJenniferTurn({
            userMessage: trimmed,
            history: prevHistory,
            sessionFacts: currentChat.sessionFacts,
            referencePhoto: referencePhoto.trim(),
            settings: activeSettings,
            guardrails,
            experts,
            businessProfile,
            activePackage: activePkgForChat,
            activePlan: activeChatPlan?.status === 'proposed' ? activeChatPlan : null,
            signal: controller.signal,
            callbacks: {
              onStatus: (status) => {
                setStreamingState((s) => ({ ...s, status }));
              },
              onHandoff: (handoffText, expertNames) => {
                handoffTextRef.current = handoffText;
                delegatedExpertsRef.current = expertNames;
                setStreamingState((s) => ({ ...s, handoffText }));
              },
              onExpertActive: (expertName) => {
                setStreamingState((s) => ({ ...s, expertLabel: expertName }));
              },
              onToken: (delta) => {
                streamBufferRef.current += delta;
                const nextBuf = streamBufferRef.current;
                setStreamingState((s) => ({ ...s, buffer: nextBuf }));

                const nowMs = Date.now();
                if (nextBuf.trim() && nowMs - lastDbPersistAt >= 650) {
                  lastDbPersistAt = nowMs;
                  hasPersistedStreaming = true;
                  saveMessage({
                    id: assistantMsgId,
                    chatId: currentChat.id,
                    role: 'jennifer',
                    content: nextBuf,
                    handoffText: handoffTextRef.current ?? undefined,
                    delegatedExperts: delegatedExpertsRef.current,
                    timestamp: assistantTs,
                    status: 'streaming',
                    savedToLibrary: false,
                    turnId,
                  }).catch(() => {});
                }
              },
              onParseWarn: (raw) => {
                addDebugEntry({
                  type: 'parse_warn',
                  summary: 'Jennifer planner returned prose instead of XML; degraded safely.',
                  details: raw.slice(0, 400),
                });
              },
            },
          });

          const finalText = (result.content || streamBufferRef.current).trim() || 'Done.';
          const jenniferMsg: ChatMessage = {
            id: assistantMsgId,
            chatId: currentChat.id,
            role: 'jennifer',
            content: finalText,
            handoffText: result.handoffText,
            delegatedExperts: result.delegatedExperts,
            timestamp: assistantTs,
            status: 'complete',
            savedToLibrary: false,
            turnId,
          };

          await saveMessage(jenniferMsg);
          setMessages((curr) => [...curr.filter((m) => m.id !== assistantMsgId), jenniferMsg]);
          const updatedChat: Chat = {
            ...currentChat,
            sessionFacts: result.updatedFacts,
            updatedAt: nowIso(),
          };
          setActiveChat(updatedChat);
          setChats((prev) => [updatedChat, ...prev.filter((c) => c.id !== updatedChat.id)]);
          await updateChat(updatedChat);

          addDebugEntry({
            type: 'turn',
            summary:
              result.delegatedExperts.length > 0
                ? `Delegated to ${result.delegatedExperts.join(', ')}${
                    result.truncatedDelegates ? ` (+${result.truncatedDelegates} capped)` : ''
                  }`
                : 'Direct Jennifer reply',
            callCount: result.callCount,
            durationMs: result.durationMs,
            ...(result.usage ? { usage: result.usage } : {}),
          });
        } catch (err) {
          const isAborted =
            controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError');
          const errPartial = err instanceof AIError ? err.partialContent ?? '' : '';
          const partial = (streamBufferRef.current || errPartial).trim();

          if (partial) {
            const stoppedMsg: ChatMessage = {
              id: assistantMsgId,
              chatId: currentChat.id,
              role: 'jennifer',
              content: partial,
              handoffText: handoffTextRef.current ?? undefined,
              delegatedExperts: delegatedExpertsRef.current,
              timestamp: assistantTs,
              status: 'stopped',
              savedToLibrary: false,
              turnId,
            };
            await saveMessage(stoppedMsg);
            setMessages((curr) => [...curr.filter((m) => m.id !== assistantMsgId), stoppedMsg]);
          } else if (hasPersistedStreaming) {
            await deleteMessage(assistantMsgId).catch(() => {});
          }

          if (isAborted) {
            pushToast(partial ? 'Stopped. Partial response saved.' : 'Stopped.', 'info');
          } else {
            const aiErr =
              err instanceof AIError
                ? err
                : new AIError({
                    code: 'UNKNOWN',
                    message: err instanceof Error ? err.message : 'Unexpected error',
                    provider: activeSettings.provider,
                    raw: err,
                  });

            const errMsg: ChatMessage = {
              id: generateId(),
              chatId: currentChat.id,
              role: 'jennifer',
              content: aiErr.message,
              timestamp: nowIso(),
              status: 'error',
              turnId,
              errorData: {
                code: aiErr.code,
                provider: aiErr.provider,
                status: aiErr.status,
                retryAfterMs: aiErr.retryAfterMs,
                modelId: activeSettings.model,
                lastUserMessage: trimmed,
              },
            };
            await saveMessage(errMsg);
            setMessages((curr) => [...curr, errMsg]);
            addDebugEntry({
              type: 'error',
              summary: `${aiErr.code}: ${aiErr.message}`,
              details: {
                code: aiErr.code,
                provider: aiErr.provider,
                status: aiErr.status,
                retryAfterMs: aiErr.retryAfterMs,
                modelId: activeSettings.model,
                hasPartialContent: Boolean(aiErr.partialContent),
              },
            });
          }
        }
      } finally {
        isGeneratingRef.current = false;
        abortRef.current = null;
        if (startedStreaming) {
          setStreamingState({
            active: false,
            status: null,
            handoffText: null,
            expertLabel: null,
            buffer: '',
          });
        }
      }
    },
    [
      activeChat,
      activePackageId,
      addDebugEntry,
      businessProfile,
      experts,
      guardrails,
      messages,
      onApplyDeliverableEdit,
      onConfirmPlan,
      onCreateRevisionPackage,
      onEditPlan,
      onProposeDeliverableEdit,
      onProposePlan,
      packages,
      pushToast,
      referencePhoto,
      settings,
      streamingState.active,
    ]
  );

  const handleApplyEditProposal = useCallback(
    async (msg: ChatMessage) => {
      if (!msg.editProposal || msg.editProposal.status !== 'pending' || !onApplyDeliverableEdit) {
        return;
      }
      const updatedPkg = await onApplyDeliverableEdit(msg.editProposal);
      if (!updatedPkg) return;
      const updatedMsg: ChatMessage = {
        ...msg,
        editProposal: { ...msg.editProposal, status: 'applied' },
      };
      await saveMessage(updatedMsg);
      setMessages((curr) => curr.map((m) => (m.id === msg.id ? updatedMsg : m)));
    },
    [onApplyDeliverableEdit]
  );

  const handleDismissEditProposal = useCallback(
    async (msg: ChatMessage) => {
      if (!msg.editProposal || msg.editProposal.status !== 'pending') return;
      const updatedMsg: ChatMessage = {
        ...msg,
        editProposal: { ...msg.editProposal, status: 'dismissed' },
      };
      await saveMessage(updatedMsg);
      setMessages((curr) => curr.map((m) => (m.id === msg.id ? updatedMsg : m)));
      pushToast('Proposed edit dismissed — deliverable left unchanged.', 'info');
    },
    [pushToast]
  );

  const handleSend = useCallback(() => {
    const text = draft;
    if (!text.trim() || !isConfigured || isGeneratingRef.current || streamingState.active) return;
    setDraft('');
    executeTurn(text);
  }, [draft, executeTurn, isConfigured, streamingState.active]);

  const handleStop = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const handleSaveToLibrary = useCallback(
    async (
      msg: ChatMessage,
      payload: { title: string; type: LibraryItemType; tags: string[] }
    ) => {
      const item: LibraryItem = {
        id: generateId(),
        title: payload.title,
        content: msg.content,
        type: payload.type,
        tags: payload.tags,
        sourceChatId: msg.chatId,
        sourceMessageId: msg.id,
        createdAt: nowIso(),
      };
      await saveLibraryItem(item);
      onAddLibraryItem(item);

      const updatedMsg: ChatMessage = { ...msg, savedToLibrary: true };
      await saveMessage(updatedMsg);
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? updatedMsg : m)));
      pushToast('Saved to Content Library.', 'success');
    },
    [onAddLibraryItem, pushToast]
  );

  const handleNewChat = useCallback(async () => {
    if (isGeneratingRef.current || streamingState.active) return;
    if (activeChat && messages.length === 0) {
      onCloseMobilePanel(null);
      composerInputRef.current?.focus();
      return;
    }
    const fresh = await createNewChat();
    setChats((prev) => [fresh, ...prev]);
    setActiveChat(fresh);
    setMessages([]);
    setReferencePhoto('');
    onCloseMobilePanel(null);
    composerInputRef.current?.focus();
    pushToast('Started a new chat. Previous chats remain saved under Chats.', 'info');
  }, [activeChat, messages.length, onCloseMobilePanel, pushToast, streamingState.active]);

  const handleSelectChat = useCallback(
    async (chatId: string) => {
      if (isGeneratingRef.current || streamingState.active) return;
      const target = chats.find((c) => c.id === chatId);
      if (!target) return;
      const loadedMsgs = await loadMessagesForChat(chatId);
      setActiveChat(target);
      setMessages(loadedMsgs);
      setReferencePhoto(target.sessionFacts?.referencePhoto ?? '');
      if (typeof window !== 'undefined' && window.innerWidth < 768) {
        onCloseMobilePanel(null);
      }
    },
    [chats, onCloseMobilePanel, streamingState.active]
  );

  const handleDeleteChat = useCallback(
    async (chatId: string) => {
      if (isGeneratingRef.current || streamingState.active) return;
      await deleteChat(chatId);
      const remaining = chats.filter((c) => c.id !== chatId);
      if (activeChat?.id === chatId) {
        if (remaining.length > 0) {
          const next = remaining[0];
          const nextMsgs = await loadMessagesForChat(next.id);
          setChats(remaining);
          setActiveChat(next);
          setMessages(nextMsgs);
          setReferencePhoto(next.sessionFacts?.referencePhoto ?? '');
        } else {
          const fresh = await createNewChat();
          setChats([fresh]);
          setActiveChat(fresh);
          setMessages([]);
          setReferencePhoto('');
        }
      } else {
        setChats(remaining);
      }
      pushToast('Chat deleted.', 'info');
    },
    [activeChat?.id, chats, pushToast, streamingState.active]
  );

  const handleContinueMessage = useCallback(
    (msg: ChatMessage) => {
      if (!isConfigured || isGeneratingRef.current || streamingState.active) return;
      void msg;
      executeTurn(
        'Please continue from exactly where your previous message left off without repeating what you already wrote.'
      );
    },
    [executeTurn, isConfigured, streamingState.active]
  );

  const handleErrorAction = useCallback(
    async (
      action: 'open_settings' | 'retry' | 'try_alt_model' | 'new_chat',
      msg: ChatMessage,
      altModel?: string
    ) => {
      if (action === 'open_settings') {
        onOpenSettingsPanel();
        return;
      }
      if (action === 'new_chat') {
        await handleNewChat();
        return;
      }
      const promptToRetry = msg.errorData?.lastUserMessage;
      if (!promptToRetry) return;

      if (action === 'try_alt_model' && altModel) {
        const nextSettings = { ...settings, model: altModel };
        await onUpdateSettings({ model: altModel });
        await executeTurn(promptToRetry, nextSettings, msg.id);
        return;
      }
      if (action === 'retry') {
        await executeTurn(promptToRetry, undefined, msg.id);
      }
    },
    [executeTurn, handleNewChat, onOpenSettingsPanel, onUpdateSettings, settings]
  );

  return {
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
  };
}
