import { useCallback, useRef, useState } from 'react';
import { runJenniferTurn } from '../orchestration/jennifer';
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
  CampaignPackage,
  Chat,
  ChatMessage,
  DebugEntry,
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

      const controller = new AbortController();
      abortRef.current = controller;
      streamBufferRef.current = '';
      handoffTextRef.current = null;
      delegatedExpertsRef.current = [];

      const assistantMsgId = generateId();
      const assistantTs = nowIso();
      let lastDbPersistAt = 0;
      let hasPersistedStreaming = false;

      setStreamingState({
        active: true,
        status: 'Jennifer is thinking…',
        handoffText: null,
        expertLabel: null,
        buffer: '',
      });

      try {
        const activePkgForChat =
          packages.find((p) => p.id === activePackageId) ?? packages[0] ?? null;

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
      } finally {
        isGeneratingRef.current = false;
        abortRef.current = null;
        setStreamingState({
          active: false,
          status: null,
          handoffText: null,
          expertLabel: null,
          buffer: '',
        });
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
      packages,
      pushToast,
      referencePhoto,
      settings,
      streamingState.active,
    ]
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
  };
}
