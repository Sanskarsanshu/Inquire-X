'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  MessageSquare,
  PhoneCall,
  Search,
  Trash2,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  BlockButton,
  IconButton,
} from '@/components/ui/app-dashboard-shell-utils/app-block-kit';
import { CorbelAvatar, initialsOf } from '@/components/ui/corbel-shell';
import { CallEventCard } from '@/components/realtime/CallEventCard';
import { ChatMessageBubble } from '@/components/realtime/ChatMessageBubble';
import { RichChatComposer } from '@/components/realtime/RichChatComposer';
import {
  ApiClientError,
  callsApi,
  conversationsApi,
  type AuthUser,
  type CallSessionDTO,
  type ConversationAttachment,
  type ConversationCallItem,
  type ConversationMessageItem,
  type ConversationSummary,
} from '@/lib/api';
import { connectInquireSocket } from '@/lib/socket';
import { UI_TEXT, type AppLang } from '@/lib/i18n';

function hueOf(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return h;
}

function relTime(iso: string): string {
  const mins = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d`;
  return new Date(iso).toLocaleDateString();
}

// In-memory cache so revisiting Messages & Calls renders instantaneously on frame 1
let cachedMessagesConversations: ConversationSummary[] | null = null;

export interface LiveUserMessagesWorkspaceProps {
  authUser: AuthUser;
  lang?: AppLang;
  initialConversationId?: string | null;
  initialCallType?: 'AUDIO' | 'VIDEO' | null;
  onConsumedInitialCall?: () => void;
  onOpenAdvocates?: () => void;
  onStartOutgoingCall: (call: CallSessionDTO) => void;
  onToast: (text: string) => void;
}

export function LiveUserMessagesWorkspace({
  authUser,
  lang = 'en',
  initialConversationId,
  initialCallType,
  onConsumedInitialCall,
  onOpenAdvocates,
  onStartOutgoingCall,
  onToast,
}: LiveUserMessagesWorkspaceProps) {
  const t = UI_TEXT[lang].messages;
  const [conversations, setConversations] = useState<ConversationSummary[]>(
    () => cachedMessagesConversations ?? [],
  );
  const [selectedConvId, setSelectedConvId] = useState<string | null>(
    initialConversationId ?? cachedMessagesConversations?.[0]?.id ?? null,
  );
  const [mobileShowThread, setMobileShowThread] = useState<boolean>(
    Boolean(initialConversationId),
  );
  const [messages, setMessages] = useState<ConversationMessageItem[]>([]);
  const [callHistory, setCallHistory] = useState<ConversationCallItem[]>([]);
  const [loading, setLoading] = useState<boolean>(() => cachedMessagesConversations === null);
  const [loadingThread, setLoadingThread] = useState(false);
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [startingAction, setStartingAction] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [peerTyping, setPeerTyping] = useState(false);

  const selectedConvRef = useRef<string | null>(selectedConvId);
  const autoCallFiredRef = useRef<boolean>(false);
  const typingTimerRef = useRef<number | null>(null);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    selectedConvRef.current = selectedConvId;
  }, [selectedConvId]);

  useEffect(() => {
    if (initialConversationId) {
      setSelectedConvId(initialConversationId);
      setMobileShowThread(true);
    }
  }, [initialConversationId]);

  const loadConversations = useCallback(
    async (selectFirst = false) => {
      try {
        const list = await conversationsApi.list();
        cachedMessagesConversations = list;
        setConversations(list);
        if (selectFirst && list.length > 0) {
          setSelectedConvId((prev) => {
            if (prev && list.some((c) => c.id === prev)) return prev;
            if (initialConversationId && list.some((c) => c.id === initialConversationId)) {
              return initialConversationId;
            }
            return list[0].id;
          });
        }
      } finally {
        setLoading(false);
      }
    },
    [initialConversationId],
  );

  useEffect(() => {
    void loadConversations(true);
  }, [loadConversations]);

  // If user arrived from [Advocates] by clicking Audio or Video, initiate that call automatically once
  useEffect(() => {
    if (
      !initialCallType ||
      !initialConversationId ||
      autoCallFiredRef.current ||
      loading
    ) {
      return;
    }
    autoCallFiredRef.current = true;
    onConsumedInitialCall?.();

    void (async () => {
      setStartingAction(true);
      try {
        const { call, peerOnline } = await callsApi.start(
          initialConversationId,
          initialCallType,
        );
        onStartOutgoingCall(call);
        if (!peerOnline) {
          onToast(`${call.callee.displayName} is currently offline — ringing for 45s.`);
        }
      } catch (err) {
        onToast(err instanceof ApiClientError ? err.message : 'Could not start call.');
      } finally {
        setStartingAction(false);
      }
    })();
  }, [
    initialCallType,
    initialConversationId,
    loading,
    onConsumedInitialCall,
    onStartOutgoingCall,
    onToast,
  ]);

  const loadThread = useCallback(
    async (convId: string) => {
      setLoadingThread(true);
      setPeerTyping(false);
      try {
        const [msgRes, callRes] = await Promise.all([
          conversationsApi.messages(convId),
          callsApi.listForConversation(convId).catch(() => [] as ConversationCallItem[]),
        ]);
        setMessages(msgRes.messages);
        setCallHistory(callRes);
      } catch (err) {
        onToast(err instanceof ApiClientError ? err.message : 'Unable to load conversation.');
      } finally {
        setLoadingThread(false);
      }
    },
    [onToast],
  );

  useEffect(() => {
    if (selectedConvId) {
      void loadThread(selectedConvId);
    } else {
      setMessages([]);
      setCallHistory([]);
    }
  }, [selectedConvId, loadThread]);

  // Unified chronological timeline merging text messages + WhatsApp-style call records
  const timeline = useMemo(() => {
    const items: (
      | { kind: 'message'; id: string; createdAt: string; msg: ConversationMessageItem }
      | { kind: 'call'; id: string; createdAt: string; call: ConversationCallItem }
    )[] = [
      ...messages.map((msg) => ({
        kind: 'message' as const,
        id: `m-${msg.id}`,
        createdAt: msg.createdAt,
        msg,
      })),
      ...callHistory.map((call) => ({
        kind: 'call' as const,
        id: `c-${call.id}`,
        createdAt: call.createdAt,
        call,
      })),
    ];
    items.sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
    );
    return items;
  }, [messages, callHistory]);

  useEffect(() => {
    if (timeline.length > 0) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [timeline.length]);

  // Real-time Socket.IO subscription
  useEffect(() => {
    const socket = connectInquireSocket();

    const onMsg = (msg: {
      id: string;
      conversationId: string;
      senderUserId: string;
      senderName: string;
      senderRole: string;
      body: string;
      attachment?: ConversationAttachment | null;
      readAt?: string | null;
      createdAt: string;
    }) => {
      void loadConversations(false);
      if (selectedConvRef.current === msg.conversationId) {
        setPeerTyping(false);
        setMessages((prev) => {
          if (prev.some((m) => m.id === msg.id)) return prev;
          return [...prev, { ...msg, isMine: msg.senderUserId === authUser.id }];
        });
      }
    };

    const onTyping = (ev: { conversationId: string; userId: string; isTyping: boolean }) => {
      if (ev.conversationId === selectedConvRef.current && ev.userId !== authUser.id) {
        setPeerTyping(ev.isTyping);
      }
    };

    const onRead = (ev: { conversationId: string; readAt: string }) => {
      if (ev.conversationId === selectedConvRef.current) {
        setMessages((prev) =>
          prev.map((m) => (m.isMine && !m.readAt ? { ...m, readAt: ev.readAt } : m)),
        );
      }
    };

    const onPresence = (ev: { userId: string; isOnline: boolean }) => {
      setConversations((prev) =>
        prev.map((c) => (c.peerUserId === ev.userId ? { ...c, peerOnline: ev.isOnline } : c)),
      );
    };

    const syncCallUpdate = (payload: { call?: CallSessionDTO }) => {
      const updated = payload?.call;
      void loadConversations(false);
      if (!updated) return;
      if (updated.conversationId === selectedConvRef.current) {
        setCallHistory((prev) => {
          const item: ConversationCallItem = {
            id: updated.id,
            callType: updated.callType,
            status: updated.status,
            caller: updated.caller,
            callee: updated.callee,
            startedAt: updated.startedAt,
            endedAt: updated.endedAt,
            durationSeconds: updated.durationSeconds,
            createdAt: updated.createdAt,
          };
          const exists = prev.some((c) => c.id === item.id);
          return exists ? prev.map((c) => (c.id === item.id ? item : c)) : [...prev, item];
        });
      }
    };

    socket.on('chat:message', onMsg);
    socket.on('chat:typing', onTyping);
    socket.on('chat:read', onRead);
    socket.on('presence:update', onPresence);
    socket.on('call:incoming', syncCallUpdate);
    socket.on('call:accepted', syncCallUpdate);
    socket.on('call:declined', syncCallUpdate);
    socket.on('call:cancelled', syncCallUpdate);
    socket.on('call:ended', syncCallUpdate);

    return () => {
      socket.off('chat:message', onMsg);
      socket.off('chat:typing', onTyping);
      socket.off('chat:read', onRead);
      socket.off('presence:update', onPresence);
      socket.off('call:incoming', syncCallUpdate);
      socket.off('call:accepted', syncCallUpdate);
      socket.off('call:declined', syncCallUpdate);
      socket.off('call:cancelled', syncCallUpdate);
      socket.off('call:ended', syncCallUpdate);
    };
  }, [authUser.id, loadConversations]);

  const activeConv = useMemo(
    () => conversations.find((c) => c.id === selectedConvId) ?? null,
    [conversations, selectedConvId],
  );

  const filteredConversations = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return conversations;
    return conversations.filter(
      (c) =>
        c.advocate.publicDisplayName.toLowerCase().includes(q) ||
        c.matter.title.toLowerCase().includes(q) ||
        c.matter.referenceCode.toLowerCase().includes(q),
    );
  }, [conversations, search]);

  const handleStartCall = async (callType: 'AUDIO' | 'VIDEO') => {
    if (!selectedConvId || startingAction) return;
    setStartingAction(true);
    try {
      const { call, peerOnline } = await callsApi.start(selectedConvId, callType);
      setCallHistory((prev) =>
        prev.some((c) => c.id === call.id)
          ? prev
          : [
              ...prev,
              {
                id: call.id,
                callType: call.callType,
                status: call.status,
                caller: call.caller,
                callee: call.callee,
                startedAt: call.startedAt,
                endedAt: call.endedAt,
                durationSeconds: call.durationSeconds,
                createdAt: call.createdAt,
              },
            ],
      );
      onStartOutgoingCall(call);
      if (!peerOnline) {
        onToast(`${call.callee.displayName} is currently offline — ringing for 45s.`);
      }
    } catch (err) {
      onToast(err instanceof ApiClientError ? err.message : 'Could not start call.');
    } finally {
      setStartingAction(false);
    }
  };

  const handleSendText = async (text: string) => {
    if (!selectedConvId || !text.trim() || sending) return;
    setSending(true);
    try {
      const sent = await conversationsApi.send(selectedConvId, text.trim());
      setMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
      setDraft('');
      connectInquireSocket().emit('chat:typing', {
        conversationId: selectedConvId,
        isTyping: false,
      });
      void loadConversations(false);
    } catch (err) {
      onToast(err instanceof ApiClientError ? err.message : 'Failed to send message.');
    } finally {
      setSending(false);
    }
  };

  const handleSendFile = async (file: File, caption: string) => {
    if (!selectedConvId || sending) return;
    setSending(true);
    try {
      const sent = await conversationsApi.sendAttachment(selectedConvId, file, {
        body: caption || undefined,
        kind: file.type.startsWith('image/') ? 'IMAGE' : 'FILE',
      });
      setMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
      setDraft('');
      void loadConversations(false);
    } catch (err) {
      onToast(err instanceof ApiClientError ? err.message : 'Failed to send attachment.');
    } finally {
      setSending(false);
    }
  };

  const handleSendVoice = async (blob: Blob, durationSeconds: number, mimeType: string) => {
    if (!selectedConvId || sending) return;
    setSending(true);
    try {
      const ext = mimeType.includes('ogg') ? 'ogg' : mimeType.includes('mp4') ? 'm4a' : 'webm';
      const sent = await conversationsApi.sendAttachment(selectedConvId, blob, {
        fileName: `voice-message.${ext}`,
        kind: 'VOICE',
        durationSeconds,
      });
      setMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
      void loadConversations(false);
    } catch (err) {
      onToast(err instanceof ApiClientError ? err.message : 'Failed to send voice message.');
    } finally {
      setSending(false);
    }
  };

  const handleDraftChange = (val: string) => {
    setDraft(val);
    if (!selectedConvId) return;
    const socket = connectInquireSocket();
    socket.emit('chat:typing', {
      conversationId: selectedConvId,
      isTyping: val.trim().length > 0,
    });
    if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    typingTimerRef.current = window.setTimeout(() => {
      socket.emit('chat:typing', { conversationId: selectedConvId, isTyping: false });
    }, 1800);
  };

  const handleToggleDone = async (conv: ConversationSummary) => {
    const next = conv.status === 'ACTIVE' ? 'COMPLETED' : 'ACTIVE';
    try {
      await conversationsApi.updateStatus(conv.id, next);
      await loadConversations(false);
      onToast(
        next === 'COMPLETED' ? 'Marked conversation as completed' : 'Reopened conversation',
      );
    } catch {
      onToast('Could not update conversation status.');
    }
  };

  const handleDeleteConversation = async (conv: ConversationSummary) => {
    if (deletingId) return;
    setDeletingId(conv.id);
    try {
      await conversationsApi.remove(conv.id);
      setConversations((prev) => {
        const next = prev.filter((c) => c.id !== conv.id);
        cachedMessagesConversations = next;
        if (selectedConvRef.current === conv.id) {
          setSelectedConvId(next[0]?.id ?? null);
          if (next.length === 0) setMobileShowThread(false);
        }
        return next;
      });
      onToast(`Removed conversation with ${conv.advocate.publicDisplayName}`);
    } catch (err) {
      onToast(err instanceof ApiClientError ? err.message : 'Could not delete conversation.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden bg-[var(--bjork-bg)]">
      {/* LEFT RAIL: SINGLE UNIFIED CONVERSATIONS LIST */}
      <aside
        className={`${
          mobileShowThread ? 'hidden md:flex' : 'flex'
        } w-full shrink-0 flex-col border-r border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] md:w-[310px] lg:w-[330px]`}
      >
        {/* Rail Header */}
        <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-3.5">
          <h2 className="text-[14px] font-semibold tracking-[-0.01em] text-[color:var(--bjork-text)]">
            {t.title}
          </h2>
          {onOpenAdvocates ? (
            <button
              type="button"
              onClick={onOpenAdvocates}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] font-medium text-[color:var(--bjork-text-muted)] transition-colors hover:bg-[var(--bjork-surface-hover)] hover:text-[color:var(--bjork-text)]"
            >
              <Users size={13} aria-hidden="true" />
              <span>{t.advocatesLink}</span>
              <ArrowUpRight size={12} aria-hidden="true" />
            </button>
          ) : (
            <Link
              href="/user/advocates"
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[12px] font-medium text-[color:var(--bjork-text-muted)] transition-colors hover:bg-[var(--bjork-surface-hover)] hover:text-[color:var(--bjork-text)]"
            >
              <Users size={13} aria-hidden="true" />
              <span>{t.advocatesLink}</span>
              <ArrowUpRight size={12} aria-hidden="true" />
            </Link>
          )}
        </div>

        {/* Clean Search Input */}
        <div className="px-3 pb-3">
          <label className="relative block">
            <span className="sr-only">{t.searchPlaceholder}</span>
            <Search
              size={14}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[color:var(--bjork-text-soft)]"
              aria-hidden="true"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t.searchPlaceholder}
              className="h-9 w-full rounded-xl border border-[color:var(--bjork-border)] bg-[var(--bjork-field)] pl-9 pr-8 text-[13px] text-[color:var(--bjork-text)] outline-none transition-colors placeholder:text-[color:var(--bjork-text-soft)] focus:border-[color:var(--bjork-accent)]"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1 text-[color:var(--bjork-text-soft)] hover:bg-[var(--bjork-surface-hover)] hover:text-[color:var(--bjork-text)]"
              >
                <X size={13} />
              </button>
            )}
          </label>
        </div>

        {/* Single Unified Conversations List */}
        <div className="bjork-scroll min-h-0 flex-1 overflow-y-auto px-2.5 pb-4">
          {loading ? (
            <div className="space-y-1.5 px-1">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="h-14 animate-pulse rounded-xl bg-[var(--bjork-surface-hover)]"
                />
              ))}
            </div>
          ) : filteredConversations.length === 0 ? (
            <div className="px-3 py-8 text-center">
              <p className="text-[13px] font-medium text-[color:var(--bjork-text)]">
                {search.trim() ? t.noMatching : t.noConversations}
              </p>
              <p className="mt-1 text-[12px] leading-relaxed text-[color:var(--bjork-text-muted)]">
                {search.trim() ? t.emptyHintSearch : t.emptyHintBrowse}
              </p>
              {!search.trim() &&
                (onOpenAdvocates ? (
                  <button
                    type="button"
                    onClick={onOpenAdvocates}
                    className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[var(--blk-accent-fill)] px-4 py-2 text-[12.5px] font-medium text-[color:var(--blk-accent-fill-ink)] transition-opacity hover:opacity-90"
                  >
                    <span>{t.browseAdvocates}</span>
                    <ArrowUpRight size={13} aria-hidden="true" />
                  </button>
                ) : (
                  <Link
                    href="/user/advocates"
                    className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[var(--blk-accent-fill)] px-4 py-2 text-[12.5px] font-medium text-[color:var(--blk-accent-fill-ink)] transition-opacity hover:opacity-90"
                  >
                    <span>{t.browseAdvocates}</span>
                    <ArrowUpRight size={13} aria-hidden="true" />
                  </Link>
                ))}
            </div>
          ) : (
            <div className="space-y-0.5">
              {filteredConversations.map((c) => {
                const active = c.id === selectedConvId;
                return (
                  <div
                    key={c.id}
                    className={`group relative flex items-center gap-2 rounded-xl px-2.5 py-2.5 transition-colors ${
                      active
                        ? 'bg-[var(--bjork-surface-active)] text-[color:var(--bjork-text)] shadow-[inset_0_0_0_1px_var(--bjork-border)]'
                        : 'text-[color:var(--bjork-text-medium)] hover:bg-[var(--bjork-surface-hover)] hover:text-[color:var(--bjork-text)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedConvId(c.id);
                        setMobileShowThread(true);
                      }}
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                    >
                      <div className="relative shrink-0">
                        <CorbelAvatar
                          initials={initialsOf(c.advocate.publicDisplayName)}
                          hue={hueOf(c.advocate.publicDisplayName)}
                          size={38}
                        />
                        <span
                          className={`absolute bottom-0 right-0 size-2.5 rounded-full ring-2 ring-[color:var(--bjork-panel)] ${
                            c.peerOnline
                              ? 'bg-[var(--blk-success)]'
                              : 'bg-[var(--bjork-text-faint)]'
                          }`}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <p className="truncate text-[13.5px] font-semibold text-[color:var(--bjork-text)]">
                            {c.advocate.publicDisplayName}
                          </p>
                          <span className="shrink-0 text-[11px] text-[color:var(--bjork-text-soft)] group-hover:hidden">
                            {relTime(c.lastMessageAt)}
                          </span>
                        </div>
                        <div className="mt-0.5 flex items-center justify-between gap-2">
                          <p className="truncate text-[12px] text-[color:var(--bjork-text-muted)]">
                            {c.lastMessagePreview || t.readyToChat}
                          </p>
                          {c.unreadCount > 0 && (
                            <span className="shrink-0 rounded-full bg-[var(--blk-accent-fill)] px-1.5 py-0.5 text-[10px] font-semibold text-[color:var(--blk-accent-fill-ink)]">
                              {c.unreadCount}
                            </span>
                          )}
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      disabled={deletingId === c.id}
                      onClick={() => void handleDeleteConversation(c)}
                      aria-label={`Delete conversation with ${c.advocate.publicDisplayName}`}
                      title="Delete conversation"
                      className="hidden shrink-0 rounded-lg p-1.5 text-[color:var(--bjork-text-soft)] transition-colors hover:bg-[var(--bjork-surface)] hover:text-[color:var(--blk-error)] group-hover:inline-flex focus:inline-flex"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </aside>

      {/* RIGHT CANVAS: OPEN, FULL-HEIGHT ACTIVE CHAT & CALL ROOM */}
      <section
        className={`${
          mobileShowThread ? 'flex' : 'hidden md:flex'
        } min-w-0 flex-1 flex-col bg-[var(--bjork-bg)]`}
      >
        {!activeConv ? (
          <div className="grid flex-1 place-items-center p-8 text-center">
            <div className="max-w-sm space-y-3">
              <div className="mx-auto flex items-center justify-center gap-2 text-[color:var(--bjork-text-muted)]">
                <span className="grid size-10 place-items-center rounded-2xl border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)]">
                  <MessageSquare size={18} />
                </span>
                <span className="grid size-10 place-items-center rounded-2xl border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)]">
                  <PhoneCall size={18} />
                </span>
                <span className="grid size-10 place-items-center rounded-2xl border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)]">
                  <Video size={18} />
                </span>
              </div>
              <h2 className="text-[17px] font-semibold text-[color:var(--bjork-text)]">
                {t.emptyRightTitle}
              </h2>
              <p className="text-[13px] leading-relaxed text-[color:var(--bjork-text-muted)]">
                {t.emptyRightSub}
              </p>
              <div className="pt-1">
                {onOpenAdvocates ? (
                  <button
                    type="button"
                    onClick={onOpenAdvocates}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--blk-accent-fill)] px-4 py-2 text-[13px] font-medium text-[color:var(--blk-accent-fill-ink)] transition-opacity hover:opacity-90"
                  >
                    <span>{t.browseAdvocates}</span>
                    <ArrowUpRight size={14} aria-hidden="true" />
                  </button>
                ) : (
                  <Link
                    href="/user/advocates"
                    className="inline-flex items-center gap-1.5 rounded-full bg-[var(--blk-accent-fill)] px-4 py-2 text-[13px] font-medium text-[color:var(--blk-accent-fill-ink)] transition-opacity hover:opacity-90"
                  >
                    <span>{t.browseAdvocates}</span>
                    <ArrowUpRight size={14} aria-hidden="true" />
                  </Link>
                )}
              </div>
            </div>
          </div>
        ) : (
          <>
            {/* Sleek Chat Header */}
            <header className="flex h-16 shrink-0 items-center justify-between gap-3 border-b border-[color:var(--bjork-border)] px-4 sm:px-6">
              <div className="flex min-w-0 items-center gap-3">
                <IconButton
                  label="Back to conversations"
                  size="sm"
                  className="md:hidden"
                  onClick={() => setMobileShowThread(false)}
                >
                  <ArrowLeft />
                </IconButton>

                <div className="relative shrink-0">
                  <CorbelAvatar
                    initials={initialsOf(activeConv.advocate.publicDisplayName)}
                    hue={hueOf(activeConv.advocate.publicDisplayName)}
                    size={38}
                  />
                  <span
                    className={`absolute bottom-0 right-0 size-2.5 rounded-full ring-2 ring-[color:var(--bjork-bg)] ${
                      activeConv.peerOnline
                        ? 'bg-[var(--blk-success)]'
                        : 'bg-[var(--bjork-text-faint)]'
                    }`}
                  />
                </div>

                <div className="min-w-0">
                  <p className="truncate text-[14.5px] font-semibold text-[color:var(--bjork-text)]">
                    {activeConv.advocate.publicDisplayName}
                  </p>
                  <p className="flex items-center gap-1.5 truncate text-[12px] text-[color:var(--bjork-text-muted)]">
                    <span>{activeConv.peerOnline ? t.online : t.offline}</span>
                    <span className="opacity-50">·</span>
                    <span className="font-mono text-[11.5px]">
                      {activeConv.matter.referenceCode}
                    </span>
                  </p>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <BlockButton
                  variant="secondary"
                  size="sm"
                  disabled={startingAction}
                  onClick={() => void handleStartCall('AUDIO')}
                >
                  <PhoneCall aria-hidden="true" />
                  <span className="hidden sm:inline">{t.audio}</span>
                </BlockButton>
                <BlockButton
                  variant="primary"
                  size="sm"
                  disabled={startingAction}
                  onClick={() => void handleStartCall('VIDEO')}
                >
                  <Video aria-hidden="true" />
                  <span className="hidden sm:inline">{t.video}</span>
                </BlockButton>
                <BlockButton
                  variant="ghost"
                  size="sm"
                  onClick={() => void handleToggleDone(activeConv)}
                  title={
                    activeConv.status === 'ACTIVE'
                      ? 'Mark conversation completed'
                      : 'Reopen conversation'
                  }
                >
                  <CheckCircle2 aria-hidden="true" />
                  <span className="hidden lg:inline">
                    {activeConv.status === 'ACTIVE' ? t.done : t.reopen}
                  </span>
                </BlockButton>
                <IconButton
                  label="Delete conversation"
                  size="sm"
                  disabled={deletingId === activeConv.id}
                  onClick={() => void handleDeleteConversation(activeConv)}
                >
                  <Trash2 />
                </IconButton>
              </div>
            </header>

            {/* Open, Spacious Unified Messages + WhatsApp-Style Call Timeline */}
            <div className="bjork-scroll min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-6">
              <div className="mx-auto flex max-w-3xl flex-col gap-3">
                {loadingThread ? (
                  <p className="py-10 text-center text-[13px] text-[color:var(--bjork-text-muted)]">
                    {t.loadingConversation}
                  </p>
                ) : timeline.length === 0 ? (
                  <p className="py-10 text-center text-[13px] text-[color:var(--bjork-text-muted)]">
                    {t.noMessagesYet}
                  </p>
                ) : (
                  timeline.map((item) =>
                    item.kind === 'call' ? (
                      <CallEventCard
                        key={item.id}
                        call={item.call}
                        currentUserId={authUser.id}
                        disabled={startingAction}
                        lang={lang}
                        onCallBack={(type) => void handleStartCall(type)}
                      />
                    ) : (
                      <ChatMessageBubble
                        key={item.id}
                        message={item.msg}
                        variant="bjork"
                        lang={lang}
                      />
                    ),
                  )
                )}
                {peerTyping && (
                  <p className="px-1 text-[12.5px] italic text-[color:var(--bjork-text-muted)]">
                    {activeConv.advocate.publicDisplayName} {t.typingSuffix}
                  </p>
                )}
                <div ref={bottomRef} />
              </div>
            </div>

            {/* Rich Multi-Line Composer (Shift+Enter newline, Photos/Files, Voice Messages) */}
            <div className="bg-gradient-to-t from-[var(--bjork-bg)] via-[var(--bjork-bg)] to-transparent px-4 pb-4 pt-2 sm:px-6">
              <div className="mx-auto max-w-3xl">
                <RichChatComposer
                  value={draft}
                  onChange={handleDraftChange}
                  onSendText={handleSendText}
                  onSendFile={handleSendFile}
                  onSendVoice={handleSendVoice}
                  onError={onToast}
                  sending={sending}
                  lang={lang}
                  placeholder={`${t.composerPlaceholderPrefix} ${activeConv.advocate.publicDisplayName}…`}
                  variant="bjork"
                />
                <p className="mt-1.5 hidden text-center text-[11px] text-[color:var(--bjork-text-soft)] sm:block">
                  {t.composerHint}
                </p>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
