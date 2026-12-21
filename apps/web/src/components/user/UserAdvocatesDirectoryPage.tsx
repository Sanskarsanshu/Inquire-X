'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  AlertTriangle,
  BadgeCheck,
  Bookmark,
  Briefcase,
  Check,
  FolderKanban,
  Globe,
  Info,
  MapPin,
  MessageSquare,
  PhoneCall,
  RefreshCw,
  Scale,
  Search,
  Send,
  SquarePen,
  Users,
  Video,
  X,
} from 'lucide-react';
import {
  AppDashboardShell,
  type DashboardNavGroup,
  type DashboardNavItem,
} from '@/components/ui/app-dashboard-shell';
import {
  BlockButton,
  IconButton,
  type BjorkPalette,
} from '@/components/ui/app-dashboard-shell-utils/app-block-kit';
import {
  CorbelAvatar,
  CorbelSheet,
  EXPO,
  Segmented,
  initialsOf,
  type CorbelTheme,
} from '@/components/ui/corbel-shell';
import {
  ApiClientError,
  advocatesApi,
  authApi,
  callsApi,
  conversationsApi,
  type AuthUser,
  type CallSessionDTO,
  type ConversationCallItem,
  type ConversationMessageItem,
  type ConversationSummary,
  type PublicAdvocate,
} from '@/lib/api';
import { connectInquireSocket } from '@/lib/socket';
import { MatterCallOverlay } from '@/components/realtime/MatterCallOverlay';

type DirectoryViewFilter = 'ALL' | 'AVAILABLE' | 'CHATTED';

const PRACTICE_AREAS = [
  'ALL',
  'Property / Tenancy',
  'Family',
  'Consumer',
  'Labour / Employment',
  'Civil / Contract',
  'Criminal Defense',
  'Corporate',
  'Cyber & Privacy',
];

const LANGUAGES = [
  'ALL',
  'English',
  'Hindi',
  'Marathi',
  'Kannada',
  'Tamil',
  'Bengali',
  'Malayalam',
];

function hueFromText(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) {
    h = (h * 31 + text.charCodeAt(i)) % 360;
  }
  return h;
}

function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.max(0, Math.floor(diffMs / 60000));
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString();
}

export function UserAdvocatesDirectoryPage({ authUser }: { authUser: AuthUser }) {
  const router = useRouter();
  const chatEndRef = useRef<HTMLDivElement>(null);

  // Synced Bjork Theme & Palette
  const [theme, setTheme] = useState<CorbelTheme>('light');
  const [palette, setPalette] = useState<BjorkPalette>('bjork');
  const [signingOut, setSigningOut] = useState(false);

  useEffect(() => {
    try {
      const t = window.localStorage.getItem('inquirex_user_theme');
      if (t === 'light' || t === 'dark') setTheme(t);
      const p = window.localStorage.getItem('inquirex_user_palette');
      if (p === 'bjork' || p === 'mono' || p === 'pastel' || p === 'ocean' || p === 'sage') {
        setPalette(p);
      }
    } catch {
      // ignore
    }
  }, []);

  const toggleTheme = () => {
    const next: CorbelTheme = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    try {
      window.localStorage.setItem('inquirex_user_theme', next);
    } catch {
      // ignore
    }
  };

  // Live data state
  const [advocates, setAdvocates] = useState<PublicAdvocate[]>([]);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [directoryDisabled, setDirectoryDisabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  // Clean inline filters
  const [searchQuery, setSearchQuery] = useState('');
  const [practiceArea, setPracticeArea] = useState('ALL');
  const [language, setLanguage] = useState('ALL');
  const [viewFilter, setViewFilter] = useState<DirectoryViewFilter>('ALL');

  // Advocate Profile & Custom Inquiry Sheet
  const [selectedAdvocate, setSelectedAdvocate] = useState<PublicAdvocate | null>(null);
  const [matterTitle, setMatterTitle] = useState('');
  const [matterCategory, setMatterCategory] = useState('Property / Tenancy');
  const [initialMessage, setInitialMessage] = useState('');
  const [startingChat, setStartingChat] = useState(false);

  // Live Matter-Linked Chat Drawer + Real-time Calling
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [chatHeader, setChatHeader] = useState<{
    id: string;
    status: 'ACTIVE' | 'COMPLETED' | 'ARCHIVED';
    peerUserId: string;
    peerOnline: boolean;
    matter: { id: string; referenceCode: string; title: string; category: string };
    advocate: {
      id: string;
      publicDisplayName: string;
      officeCity: string | null;
      practiceAreas: string[];
      isDemoProfile: boolean;
    };
  } | null>(null);
  const [chatMessages, setChatMessages] = useState<ConversationMessageItem[]>([]);
  const [chatCalls, setChatCalls] = useState<ConversationCallItem[]>([]);
  const [chatLoading, setChatLoading] = useState(false);
  const [messageDraft, setMessageDraft] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);
  const [peerTyping, setPeerTyping] = useState(false);
  const [outgoingCall, setOutgoingCall] = useState<CallSessionDTO | null>(null);
  const [startingCall, setStartingCall] = useState(false);
  const typingTimerRef = useRef<number | null>(null);
  const activeConvRef = useRef<string | null>(null);

  useEffect(() => {
    activeConvRef.current = activeConversationId;
  }, [activeConversationId]);

  // Toasts
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([]);
  const toast = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-2), { id, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3000);
  }, []);

  const loadData = useCallback(async (isSilent = false) => {
    if (isSilent) setRefreshing(true);
    else setLoading(true);

    try {
      const [convResult, advResult] = await Promise.allSettled([
        conversationsApi.list(),
        advocatesApi.list(),
      ]);

      if (convResult.status === 'fulfilled') {
        setConversations(convResult.value);
      }

      if (advResult.status === 'fulfilled') {
        setAdvocates(advResult.value.advocates);
        setDirectoryDisabled(false);
      } else {
        const err = advResult.reason;
        if (err instanceof ApiClientError && err.code === 'FEATURE_DISABLED') {
          setDirectoryDisabled(true);
          setAdvocates([]);
        }
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  // Real-time Socket.IO listener for instant messages, typing, presence & read receipts
  useEffect(() => {
    const socket = connectInquireSocket();

    const onMessage = (msg: {
      id: string;
      conversationId: string;
      senderUserId: string;
      senderName: string;
      senderRole: string;
      body: string;
      readAt?: string | null;
      createdAt: string;
    }) => {
      void loadData(true);
      if (activeConvRef.current === msg.conversationId) {
        setPeerTyping(false);
        setChatMessages((prev) => {
          if (prev.some((m) => m.id === msg.id)) return prev;
          return [
            ...prev,
            {
              ...msg,
              isMine: msg.senderUserId === authUser.id,
            },
          ];
        });
      }
    };

    const onTyping = (ev: { conversationId: string; userId: string; isTyping: boolean }) => {
      if (ev.conversationId === activeConvRef.current && ev.userId !== authUser.id) {
        setPeerTyping(ev.isTyping);
      }
    };

    const onRead = (ev: { conversationId: string; readAt: string }) => {
      if (ev.conversationId === activeConvRef.current) {
        setChatMessages((prev) =>
          prev.map((m) => (m.isMine && !m.readAt ? { ...m, readAt: ev.readAt } : m)),
        );
      }
    };

    const onPresence = (ev: { userId: string; isOnline: boolean }) => {
      setConversations((prev) =>
        prev.map((c) => (c.peerUserId === ev.userId ? { ...c, peerOnline: ev.isOnline } : c)),
      );
      setChatHeader((prev) =>
        prev && prev.peerUserId === ev.userId ? { ...prev, peerOnline: ev.isOnline } : prev,
      );
    };

    socket.on('chat:message', onMessage);
    socket.on('chat:typing', onTyping);
    socket.on('chat:read', onRead);
    socket.on('presence:update', onPresence);

    return () => {
      socket.off('chat:message', onMessage);
      socket.off('chat:typing', onTyping);
      socket.off('chat:read', onRead);
      socket.off('presence:update', onPresence);
    };
  }, [authUser.id, loadData]);

  // Quick lookup of conversation metadata per advocateId
  const convByAdvocateId = useMemo(() => {
    const map = new Map<string, ConversationSummary>();
    for (const c of conversations) {
      const existing = map.get(c.advocate.id);
      if (!existing || (c.status === 'ACTIVE' && existing.status !== 'ACTIVE')) {
        map.set(c.advocate.id, c);
      }
    }
    return map;
  }, [conversations]);

  const totalUnread = useMemo(
    () => conversations.reduce((sum, c) => sum + c.unreadCount, 0),
    [conversations],
  );

  const chattedCount = useMemo(
    () => advocates.filter((a) => Boolean(a.existingConversation || convByAdvocateId.has(a.id))).length,
    [advocates, convByAdvocateId],
  );

  // Instant filtering across verified advocates
  const filteredAdvocates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return advocates.filter((a) => {
      if (viewFilter === 'AVAILABLE' && a.availabilityStatus !== 'AVAILABLE') {
        return false;
      }
      if (viewFilter === 'CHATTED' && !a.existingConversation && !convByAdvocateId.has(a.id)) {
        return false;
      }
      if (practiceArea !== 'ALL') {
        const match = a.practiceAreas.some((p) =>
          p.toLowerCase().includes(practiceArea.toLowerCase()),
        );
        if (!match) return false;
      }
      if (language !== 'ALL') {
        const match = a.languages.some((l) => l.toLowerCase() === language.toLowerCase());
        if (!match) return false;
      }
      if (q) {
        const hay = [
          a.publicDisplayName,
          a.professionalBio ?? '',
          a.officeCity ?? '',
          a.officeStateCode ?? '',
          ...a.practiceAreas,
          ...a.courtsOfPractice,
          ...a.languages,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [advocates, convByAdvocateId, searchQuery, practiceArea, language, viewFilter]);

  const hasActiveFilters =
    searchQuery.trim().length > 0 ||
    practiceArea !== 'ALL' ||
    language !== 'ALL' ||
    viewFilter !== 'ALL';

  const openConversation = useCallback(
    async (conversationId: string) => {
      setActiveConversationId(conversationId);
      setPeerTyping(false);
      setChatLoading(true);
      try {
        const [res, callHistory] = await Promise.all([
          conversationsApi.messages(conversationId),
          callsApi.listForConversation(conversationId).catch(() => [] as ConversationCallItem[]),
        ]);
        setChatHeader(res.conversation);
        setChatMessages(res.messages);
        setChatCalls(callHistory);
        void loadData(true);
      } catch (err) {
        const msg = err instanceof ApiClientError ? err.message : 'Unable to open conversation.';
        toast(msg);
        setActiveConversationId(null);
      } finally {
        setChatLoading(false);
      }
    },
    [loadData, toast],
  );

  const handleStartCallForConversation = async (
    conversationId: string,
    callType: 'AUDIO' | 'VIDEO',
  ) => {
    if (startingCall) return;
    setStartingCall(true);
    try {
      const { call, peerOnline } = await callsApi.start(conversationId, callType);
      setOutgoingCall(call);
      if (!peerOnline) {
        toast(
          `${call.callee.displayName} is currently offline — ringing for 45s in case they come online.`,
        );
      }
    } catch (err) {
      toast(err instanceof ApiClientError ? err.message : 'Could not start call.');
    } finally {
      setStartingCall(false);
    }
  };

  const handleStartCall = async (callType: 'AUDIO' | 'VIDEO') => {
    if (!activeConversationId) return;
    await handleStartCallForConversation(activeConversationId, callType);
  };

  const handleQuickAdvocateAction = async (
    adv: PublicAdvocate,
    mode: 'CHAT' | 'AUDIO' | 'VIDEO',
  ) => {
    if (startingCall || startingChat) return;

    const existingConvId =
      adv.existingConversation?.conversationId ?? convByAdvocateId.get(adv.id)?.id;

    if (existingConvId) {
      const callParam = mode === 'CHAT' ? '' : `&call=${mode}`;
      router.push(`/user/dashboard?view=messages&conv=${existingConvId}${callParam}`);
      return;
    }

    setStartingCall(true);
    try {
      const res = await advocatesApi.startConversation(adv.id, {
        matterTitle: `Consultation with ${adv.publicDisplayName}`,
        category: adv.practiceAreas[0] || 'Civil / Contract',
      });
      const callParam = mode === 'CHAT' ? '' : `&call=${mode}`;
      router.push(`/user/dashboard?view=messages&conv=${res.conversationId}${callParam}`);
    } catch (err) {
      toast(err instanceof ApiClientError ? err.message : 'Could not connect with advocate.');
    } finally {
      setStartingCall(false);
    }
  };

  const handleDraftChange = (value: string) => {
    setMessageDraft(value);
    if (!activeConversationId) return;
    const socket = connectInquireSocket();
    socket.emit('chat:typing', {
      conversationId: activeConversationId,
      isTyping: value.trim().length > 0,
    });
    if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    typingTimerRef.current = window.setTimeout(() => {
      socket.emit('chat:typing', {
        conversationId: activeConversationId,
        isTyping: false,
      });
    }, 1800);
  };

  useEffect(() => {
    if (chatMessages.length > 0) {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [chatMessages.length]);

  const handleOpenAdvocateSheet = (adv: PublicAdvocate) => {
    setSelectedAdvocate(adv);
    setMatterTitle('');
    setMatterCategory(adv.practiceAreas[0] || 'Civil / Contract');
    setInitialMessage('');
  };

  const handleStartConversation = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedAdvocate || startingChat) return;
    if (!matterTitle.trim() || !initialMessage.trim()) return;

    setStartingChat(true);
    try {
      const res = await advocatesApi.startConversation(selectedAdvocate.id, {
        matterTitle: matterTitle.trim(),
        category: matterCategory,
        initialMessage: initialMessage.trim(),
      });
      setSelectedAdvocate(null);
      router.push(`/user/dashboard?view=messages&conv=${res.conversationId}`);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Could not start conversation.';
      toast(msg);
    } finally {
      setStartingChat(false);
    }
  };

  const handleSendMessage = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeConversationId || !messageDraft.trim() || sendingMsg) return;
    setSendingMsg(true);
    try {
      const sent = await conversationsApi.send(activeConversationId, messageDraft.trim());
      setChatMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
      setMessageDraft('');
      connectInquireSocket().emit('chat:typing', {
        conversationId: activeConversationId,
        isTyping: false,
      });
      setChatHeader((prev) => (prev ? { ...prev, status: 'ACTIVE' } : prev));
      void loadData(true);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Could not send message.';
      toast(msg);
    } finally {
      setSendingMsg(false);
    }
  };

  const handleToggleConversationStatus = async (
    conversationId: string,
    nextStatus: 'ACTIVE' | 'COMPLETED',
  ) => {
    try {
      await conversationsApi.updateStatus(conversationId, nextStatus);
      setChatHeader((prev) =>
        prev && prev.id === conversationId ? { ...prev, status: nextStatus } : prev,
      );
      toast(nextStatus === 'COMPLETED' ? 'Marked conversation as completed' : 'Reopened conversation');
      await loadData(true);
    } catch (err) {
      const msg = err instanceof ApiClientError ? err.message : 'Could not update status.';
      toast(msg);
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await authApi.logout();
    } catch {
      // ignore
    } finally {
      router.replace('/auth/login');
    }
  };

  const pinnedNav: DashboardNavItem[] = [
    { id: 'assistant', label: 'New chat', icon: SquarePen, href: '/user/dashboard' },
    {
      id: 'advocates',
      label: 'Advocates',
      icon: Users,
      badge: totalUnread > 0 ? String(totalUnread) : undefined,
    },
  ];

  const navGroups: DashboardNavGroup[] = [
    {
      items: [
        { id: 'messages', label: 'Messages & Calls', icon: MessageSquare, href: '/user/dashboard?view=messages' },
        { id: 'matters', label: 'My Matters', icon: FolderKanban, href: '/user/matters' },
        { id: 'saved', label: 'Saved & Glossary', icon: Bookmark, href: '/user/dashboard?view=saved' },
        { id: 'consultations', label: 'Free Legal Aid', icon: Scale, href: '/user/dashboard?view=consultations' },
      ],
    },
  ];

  return (
    <MotionConfig reducedMotion="user">
      <AppDashboardShell
        workspace={{ name: 'Inquire-X', plan: 'User Workspace' }}
        user={{ name: authUser.displayName, email: authUser.email }}
        pinnedNav={pinnedNav}
        nav={navGroups}
        activeId="advocates"
        onNavigate={(id) => {
          if (id === 'matters') router.push('/user/matters');
          else if (id === 'messages') router.push('/user/dashboard?view=messages');
          else if (id === 'saved') router.push('/user/dashboard?view=saved');
          else if (id === 'consultations') router.push('/user/dashboard?view=consultations');
          else if (id === 'settings') router.push('/user/dashboard?view=settings');
          else if (id !== 'advocates') router.push('/user/dashboard');
        }}
        theme={theme}
        onToggleTheme={toggleTheme}
        palette={palette}
        onSignOut={() => void handleSignOut()}
        onAccountClick={() => router.push('/user/dashboard?view=settings&tab=profile')}
        onOpenAppearance={() => router.push('/user/dashboard?view=settings&tab=appearance')}
        onOpenHelp={() => router.push('/user/dashboard?view=consultations')}
        headerRight={
          <IconButton
            label="Refresh advocates"
            disabled={refreshing}
            onClick={() => void loadData(true)}
          >
            <RefreshCw className={refreshing ? 'animate-spin' : ''} />
          </IconButton>
        }
      >
        <div className="mx-auto flex w-full max-w-[1240px] flex-col gap-6 px-4 pb-14 pt-6 md:px-7">
          {/* CLEAN, FOCUSED PAGE HEADER */}
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="text-[24px] font-semibold tracking-[-0.025em] text-[color:var(--bjork-text)] sm:text-[26px]">
                Advocates
              </h1>
              <p className="mt-1 text-[13.5px] text-[color:var(--bjork-text-muted)]">
                Verified advocates across India — message, call, or start a video consultation
                directly.
              </p>
            </div>

            <div className="rounded-full border border-[color:var(--bjork-border)] bg-[var(--bjork-surface-muted)] p-0.5">
              <Segmented<DirectoryViewFilter>
                compact
                label="Filter advocates"
                value={viewFilter}
                onChange={setViewFilter}
                items={[
                  { id: 'ALL', label: `All (${advocates.length})` },
                  { id: 'AVAILABLE', label: 'Available' },
                  {
                    id: 'CHATTED',
                    label: chattedCount > 0 ? `My Chats (${chattedCount})` : 'My Chats',
                  },
                ]}
              />
            </div>
          </div>

          {directoryDisabled ? (
            <div className="rounded-2xl border border-[color:var(--blk-warning)]/25 bg-[var(--blk-warning-soft)] p-5 text-[color:var(--blk-warning)]">
              <p className="flex items-center gap-2 text-sm font-semibold">
                <AlertTriangle size={16} aria-hidden="true" />
                <span>Public Advocate Directory is currently disabled</span>
              </p>
              <p className="mt-1 text-xs leading-relaxed opacity-90">
                An administrator can re-enable <code>PUBLIC_ADVOCATE_DIRECTORY_ENABLED</code> in the
                Admin portal. Any existing conversations remain available under Messages &amp;
                Calls.
              </p>
            </div>
          ) : (
            <>
              {/* SINGLE SLEEK SEARCH + FILTER BAR */}
              <div className="space-y-3">
                <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
                  <label className="relative flex-1">
                    <span className="sr-only">Search advocates</span>
                    <Search
                      size={15}
                      className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[color:var(--bjork-text-soft)]"
                      aria-hidden="true"
                    />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search by name, city, court, or specialty…"
                      className="h-10 w-full rounded-xl border border-[color:var(--bjork-border)] bg-[var(--bjork-field)] pl-10 pr-9 text-[13.5px] text-[color:var(--bjork-text)] outline-none transition-colors placeholder:text-[color:var(--bjork-text-soft)] focus:border-[color:var(--bjork-accent)]"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => setSearchQuery('')}
                        aria-label="Clear search"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-[color:var(--bjork-text-soft)] hover:bg-[var(--bjork-surface-hover)] hover:text-[color:var(--bjork-text)]"
                      >
                        <X size={14} />
                      </button>
                    )}
                  </label>

                  <select
                    aria-label="Filter by language"
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                    className="h-10 rounded-xl border border-[color:var(--bjork-border)] bg-[var(--bjork-field)] px-3.5 text-[13px] font-medium text-[color:var(--bjork-text)] outline-none transition-colors focus:border-[color:var(--bjork-accent)] sm:w-[175px]"
                  >
                    {LANGUAGES.map((l) => (
                      <option key={l} value={l}>
                        {l === 'ALL' ? 'All Languages' : l}
                      </option>
                    ))}
                  </select>
                </div>

                {/* PRACTICE AREA CHIPS */}
                <div className="flex flex-wrap items-center gap-1.5">
                  {PRACTICE_AREAS.map((area) => {
                    const active = practiceArea === area;
                    return (
                      <button
                        key={area}
                        type="button"
                        onClick={() => setPracticeArea(area)}
                        className={`rounded-full px-3 py-1.5 text-[12px] font-medium transition-colors ${
                          active
                            ? 'bg-[var(--bjork-text)] text-[color:var(--bjork-surface)]'
                            : 'border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] text-[color:var(--bjork-text-medium)] hover:bg-[var(--bjork-surface-hover)] hover:text-[color:var(--bjork-text)]'
                        }`}
                      >
                        {area === 'ALL' ? 'All Areas' : area}
                      </button>
                    );
                  })}

                  {hasActiveFilters && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setPracticeArea('ALL');
                        setLanguage('ALL');
                        setViewFilter('ALL');
                      }}
                      className="ml-1 text-[12px] font-medium text-[color:var(--bjork-text-muted)] underline underline-offset-4 hover:text-[color:var(--bjork-text)]"
                    >
                      Reset
                    </button>
                  )}
                </div>
              </div>

              {/* ADVOCATES DIRECTORY GRID */}
              {loading ? (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {[0, 1, 2, 3, 4, 5].map((i) => (
                    <div
                      key={i}
                      className="h-[250px] animate-pulse rounded-2xl border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)]"
                    />
                  ))}
                </div>
              ) : filteredAdvocates.length === 0 ? (
                <div className="rounded-2xl border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] px-6 py-12 text-center">
                  <p className="text-[15px] font-semibold text-[color:var(--bjork-text)]">
                    {viewFilter === 'CHATTED'
                      ? 'No advocate conversations yet'
                      : 'No advocates match these filters'}
                  </p>
                  <p className="mx-auto mt-1 max-w-sm text-[13px] text-[color:var(--bjork-text-muted)]">
                    {viewFilter === 'CHATTED'
                      ? 'Start a message, audio call, or video call with any advocate to see them here.'
                      : 'Try clearing a filter or searching by another city, court, or specialty.'}
                  </p>
                  <div className="mt-4">
                    <BlockButton
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setSearchQuery('');
                        setPracticeArea('ALL');
                        setLanguage('ALL');
                        setViewFilter('ALL');
                      }}
                    >
                      Show all advocates
                    </BlockButton>
                  </div>
                </div>
              ) : (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {filteredAdvocates.map((adv) => {
                    const summary = convByAdvocateId.get(adv.id);
                    const conv = adv.existingConversation;
                    const hasChat = Boolean(conv || summary);
                    const isOnline = Boolean(summary?.peerOnline);
                    const unread = summary?.unreadCount ?? 0;

                    return (
                      <article
                        key={adv.id}
                        className="group flex flex-col justify-between gap-4 rounded-2xl border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-5 shadow-[var(--bjork-shadow-soft)] transition-all hover:border-[color:var(--bjork-border-strong)]"
                      >
                        <div className="space-y-3.5">
                          {/* TOP IDENTITY ROW */}
                          <div className="flex items-start gap-3">
                            <button
                              type="button"
                              onClick={() => handleOpenAdvocateSheet(adv)}
                              className="relative shrink-0 rounded-full focus:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--bjork-accent)]"
                              aria-label={`View ${adv.publicDisplayName}'s profile`}
                            >
                              <CorbelAvatar
                                initials={initialsOf(adv.publicDisplayName)}
                                hue={hueFromText(adv.publicDisplayName)}
                                size={44}
                              />
                              <span
                                className={`absolute bottom-0 right-0 size-2.5 rounded-full ring-2 ring-[color:var(--bjork-surface)] ${
                                  isOnline
                                    ? 'bg-[var(--blk-success)]'
                                    : adv.availabilityStatus === 'AVAILABLE'
                                      ? 'bg-[var(--blk-success)]/65'
                                      : 'bg-[var(--bjork-text-faint)]'
                                }`}
                                title={
                                  isOnline
                                    ? 'Online now'
                                    : adv.availabilityStatus === 'AVAILABLE'
                                      ? 'Available'
                                      : 'By appointment'
                                }
                              />
                            </button>

                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleOpenAdvocateSheet(adv)}
                                  className="truncate text-left text-[15px] font-semibold text-[color:var(--bjork-text)] hover:underline"
                                >
                                  {adv.publicDisplayName}
                                </button>
                                <BadgeCheck
                                  size={15}
                                  className="shrink-0 text-[color:var(--blk-success)]"
                                  aria-label="Verified Advocate"
                                />
                              </div>

                              <p className="mt-0.5 flex items-center gap-1 truncate text-[12.5px] text-[color:var(--bjork-text-muted)]">
                                <MapPin size={12} className="shrink-0 opacity-70" />
                                <span className="truncate">
                                  {adv.officeCity || 'India'}
                                  {adv.officeStateCode ? `, ${adv.officeStateCode}` : ''}
                                  {adv.yearsOfExperience ? ` · ${adv.yearsOfExperience} yrs` : ''}
                                </span>
                              </p>
                            </div>

                            <div className="flex shrink-0 items-center gap-1">
                              {unread > 0 ? (
                                <span className="rounded-full bg-[var(--blk-error)] px-2 py-0.5 text-[10.5px] font-semibold text-white">
                                  {unread} new
                                </span>
                              ) : (
                                <span
                                  className="rounded-full px-2 py-0.5 text-[11px] font-medium"
                                  style={
                                    adv.availabilityStatus === 'AVAILABLE'
                                      ? {
                                          background: 'var(--blk-success-soft)',
                                          color: 'var(--blk-success)',
                                        }
                                      : {
                                          background: 'var(--bjork-surface-active)',
                                          color: 'var(--bjork-text-muted)',
                                        }
                                  }
                                >
                                  {adv.availabilityStatus === 'AVAILABLE' ? 'Available' : 'By Appt'}
                                </span>
                              )}
                            </div>
                          </div>

                          {/* BIO */}
                          {adv.professionalBio && (
                            <p className="line-clamp-2 text-[13px] leading-relaxed text-[color:var(--bjork-text-medium)]">
                              {adv.professionalBio}
                            </p>
                          )}

                          {/* SPECIALTY CHIPS */}
                          <div className="flex flex-wrap gap-1.5">
                            {adv.practiceAreas.slice(0, 3).map((area) => (
                              <span
                                key={area}
                                className="rounded-full bg-[var(--bjork-surface-active)] px-2.5 py-0.5 text-[11.5px] font-medium text-[color:var(--bjork-text-medium)]"
                              >
                                {area}
                              </span>
                            ))}
                          </div>

                          {/* COMPACT COURTS + LANGUAGES */}
                          <div className="space-y-1 text-[12px] text-[color:var(--bjork-text-muted)]">
                            {adv.courtsOfPractice.length > 0 && (
                              <p className="flex items-center gap-1.5 truncate">
                                <Briefcase size={12} className="shrink-0 opacity-70" />
                                <span className="truncate">
                                  {adv.courtsOfPractice.slice(0, 2).join(' · ')}
                                </span>
                              </p>
                            )}
                            {adv.languages.length > 0 && (
                              <p className="flex items-center gap-1.5 truncate">
                                <Globe size={12} className="shrink-0 opacity-70" />
                                <span className="truncate">{adv.languages.join(', ')}</span>
                              </p>
                            )}
                          </div>
                        </div>

                        {/* SLEEK DIRECT ACTION BAR */}
                        <div className="flex items-center gap-1.5 border-t border-[color:var(--bjork-border-muted)] pt-3.5">
                          <BlockButton
                            variant="secondary"
                            size="sm"
                            disabled={startingCall}
                            onClick={() => void handleQuickAdvocateAction(adv, 'CHAT')}
                            className="flex-1"
                          >
                            <MessageSquare />
                            <span>{hasChat ? 'Chat' : 'Message'}</span>
                          </BlockButton>

                          <BlockButton
                            variant="secondary"
                            size="sm"
                            disabled={startingCall}
                            onClick={() => void handleQuickAdvocateAction(adv, 'AUDIO')}
                            title="Start audio call"
                          >
                            <PhoneCall />
                            <span>Audio</span>
                          </BlockButton>

                          <BlockButton
                            variant="primary"
                            size="sm"
                            disabled={startingCall}
                            onClick={() => void handleQuickAdvocateAction(adv, 'VIDEO')}
                            title="Start video call"
                          >
                            <Video />
                            <span>Video</span>
                          </BlockButton>

                          <IconButton
                            label={`Full profile for ${adv.publicDisplayName}`}
                            size="sm"
                            onClick={() => handleOpenAdvocateSheet(adv)}
                          >
                            <Info />
                          </IconButton>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>

        {/* ADVOCATE PROFILE & CUSTOM MATTER SHEET */}
        <CorbelSheet
          open={Boolean(selectedAdvocate)}
          onClose={() => setSelectedAdvocate(null)}
          title={selectedAdvocate?.publicDisplayName || 'Advocate Profile'}
        >
          {selectedAdvocate && (
            <div className="space-y-5">
              <div className="flex items-center gap-3 rounded-2xl bg-[var(--cb-well)] p-4">
                <CorbelAvatar
                  initials={initialsOf(selectedAdvocate.publicDisplayName)}
                  hue={hueFromText(selectedAdvocate.publicDisplayName)}
                  size={48}
                />
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="truncate text-sm font-bold">
                      {selectedAdvocate.publicDisplayName}
                    </p>
                    <BadgeCheck size={15} className="shrink-0 text-[var(--cb-up)]" />
                  </div>
                  <p className="cb-muted text-xs">
                    {selectedAdvocate.officeCity || 'India'}
                    {selectedAdvocate.officeStateCode
                      ? `, ${selectedAdvocate.officeStateCode}`
                      : ''}
                    {selectedAdvocate.yearsOfExperience
                      ? ` · ${selectedAdvocate.yearsOfExperience} years experience`
                      : ''}
                  </p>
                </div>
              </div>

              {selectedAdvocate.professionalBio && (
                <div>
                  <h3 className="cb-faint text-xs font-bold uppercase tracking-wider">
                    Practice Overview
                  </h3>
                  <p className="mt-1.5 text-sm leading-relaxed">
                    {selectedAdvocate.professionalBio}
                  </p>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl bg-[var(--cb-well)] p-3">
                  <p className="cb-faint text-[11px] font-bold uppercase">Languages</p>
                  <p className="mt-1 text-xs font-semibold">
                    {selectedAdvocate.languages.join(', ') || 'English'}
                  </p>
                </div>
                <div className="rounded-xl bg-[var(--cb-well)] p-3">
                  <p className="cb-faint text-[11px] font-bold uppercase">Courts of Practice</p>
                  <p className="mt-1 text-xs font-semibold">
                    {selectedAdvocate.courtsOfPractice.join(', ') || 'Indian Courts'}
                  </p>
                </div>
              </div>

              <form
                onSubmit={handleStartConversation}
                className="space-y-3 border-t border-[var(--cb-line)] pt-4"
              >
                <h3 className="text-sm font-bold">Start Private Matter Inquiry</h3>
                <p className="cb-muted text-xs">
                  Your message opens a private matter-linked thread directly with this advocate.
                </p>

                <label className="grid gap-1.5">
                  <span className="cb-muted text-xs font-semibold">Matter Title</span>
                  <input
                    className="cb-input"
                    placeholder="e.g., Security deposit refund legal notice"
                    value={matterTitle}
                    onChange={(e) => setMatterTitle(e.target.value)}
                    required
                    minLength={3}
                  />
                </label>

                <label className="grid gap-1.5">
                  <span className="cb-muted text-xs font-semibold">Category</span>
                  <select
                    className="cb-input"
                    value={matterCategory}
                    onChange={(e) => setMatterCategory(e.target.value)}
                  >
                    {PRACTICE_AREAS.filter((p) => p !== 'ALL').map((area) => (
                      <option key={area} value={area}>
                        {area}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="grid gap-1.5">
                  <span className="cb-muted text-xs font-semibold">Your First Message</span>
                  <textarea
                    rows={4}
                    className="cb-input h-auto py-3"
                    placeholder="Briefly describe your situation, key dates, and what guidance you are looking for…"
                    value={initialMessage}
                    onChange={(e) => setInitialMessage(e.target.value)}
                    required
                  />
                </label>

                <button
                  type="submit"
                  disabled={startingChat}
                  className="cb-btn cb-btn-ink w-full"
                >
                  <Send size={14} aria-hidden="true" />
                  <span>{startingChat ? 'Starting Conversation…' : 'Send Message'}</span>
                </button>
              </form>
            </div>
          )}
        </CorbelSheet>

        {/* LIVE MATTER-LINKED CHAT DRAWER */}
        <CorbelSheet
          open={Boolean(activeConversationId)}
          onClose={() => {
            setActiveConversationId(null);
            setChatHeader(null);
            setChatMessages([]);
          }}
          title={chatHeader?.advocate.publicDisplayName || 'Matter Conversation'}
        >
          {chatLoading ? (
            <p className="cb-muted py-6 text-center text-sm">Loading conversation…</p>
          ) : (
            chatHeader && (
              <div className="flex h-full flex-col gap-4">
                <div className="space-y-2 rounded-2xl bg-[var(--cb-well)] p-3.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-[var(--cb-primary-ink)]">
                        {chatHeader.matter.referenceCode}
                      </span>
                      <span className="cb-muted inline-flex items-center gap-1 text-[11px]">
                        <span
                          className={`h-2 w-2 rounded-full ${
                            chatHeader.peerOnline ? 'bg-[var(--cb-up)]' : 'bg-[var(--cb-line-2)]'
                          }`}
                        />
                        {chatHeader.peerOnline ? 'Online' : 'Offline'}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void handleToggleConversationStatus(
                          chatHeader.id,
                          chatHeader.status === 'ACTIVE' ? 'COMPLETED' : 'ACTIVE',
                        )
                      }
                      className="font-semibold underline"
                    >
                      {chatHeader.status === 'ACTIVE' ? 'Mark Done' : 'Reopen'}
                    </button>
                  </div>
                  <p className="text-sm font-semibold">{chatHeader.matter.title}</p>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      disabled={startingCall}
                      onClick={() => void handleStartCall('AUDIO')}
                      className="cb-btn cb-btn-sm"
                    >
                      <PhoneCall size={13} aria-hidden="true" />
                      <span>Audio Call</span>
                    </button>
                    <button
                      type="button"
                      disabled={startingCall}
                      onClick={() => void handleStartCall('VIDEO')}
                      className="cb-btn cb-btn-ink cb-btn-sm"
                    >
                      <Video size={13} aria-hidden="true" />
                      <span>Video Call</span>
                    </button>
                  </div>
                  {chatCalls.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 border-t border-[var(--cb-line)] pt-2">
                      {chatCalls.slice(0, 3).map((call) => (
                        <span
                          key={call.id}
                          className="cb-muted inline-flex items-center gap-1 rounded-full bg-[var(--cb-glass-2)] px-2.5 py-0.5 text-[10.5px]"
                        >
                          {call.callType === 'VIDEO' ? <Video size={10} /> : <PhoneCall size={10} />}
                          <span>
                            {call.status.toLowerCase()}
                            {call.durationSeconds ? ` · ${call.durationSeconds}s` : ''}
                          </span>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Messages Timeline */}
                <div className="min-h-[260px] max-h-[46vh] flex-1 space-y-3 overflow-y-auto pr-1">
                  {chatMessages.length === 0 ? (
                    <p className="cb-muted py-6 text-center text-xs">No messages yet.</p>
                  ) : (
                    chatMessages.map((m) => (
                      <div
                        key={m.id}
                        className={`flex flex-col ${m.isMine ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                            m.isMine
                              ? 'bg-[var(--cb-pill)] text-[var(--cb-on-pill)]'
                              : 'bg-[var(--cb-well)]'
                          }`}
                        >
                          <p className="whitespace-pre-wrap">{m.body}</p>
                        </div>
                        <span className="cb-faint mt-1 px-1 text-[10.5px]">
                          {m.isMine ? 'You' : m.senderName} · {formatRelativeTime(m.createdAt)}
                          {m.isMine ? (m.readAt ? ' · ✓✓ Seen' : ' · ✓ Sent') : ''}
                        </span>
                      </div>
                    ))
                  )}
                  {peerTyping && (
                    <p className="cb-muted px-2 text-xs italic">
                      {chatHeader.advocate.publicDisplayName} is typing…
                    </p>
                  )}
                  <div ref={chatEndRef} />
                </div>

                {/* Live Composer */}
                <form
                  onSubmit={handleSendMessage}
                  className="flex items-center gap-2 border-t border-[var(--cb-line)] pt-3"
                >
                  <input
                    type="text"
                    className="cb-input rounded-full text-sm"
                    placeholder="Write a message…"
                    value={messageDraft}
                    onChange={(e) => handleDraftChange(e.target.value)}
                    disabled={sendingMsg}
                  />
                  <button
                    type="submit"
                    disabled={sendingMsg || !messageDraft.trim()}
                    className="cb-btn cb-btn-ink shrink-0"
                  >
                    <Send size={14} aria-hidden="true" />
                    <span>{sendingMsg ? 'Sending…' : 'Send'}</span>
                  </button>
                </form>
              </div>
            )
          )}
        </CorbelSheet>

        {/* REAL-TIME AUDIO & VIDEO CALL OVERLAY */}
        <MatterCallOverlay
          currentUserId={authUser.id}
          outgoingCall={outgoingCall}
          onClearOutgoing={() => setOutgoingCall(null)}
          onCallEnded={(convId) => {
            if (activeConvRef.current === convId) {
              void callsApi
                .listForConversation(convId)
                .then(setChatCalls)
                .catch(() => {});
            }
          }}
          onNotice={toast}
        />

        {/* TOASTS */}
        <div
          className="pointer-events-none fixed inset-x-3 bottom-5 z-[90] grid justify-items-center gap-2"
          role="status"
          aria-live="polite"
        >
          <AnimatePresence>
            {toasts.map((t) => (
              <motion.div
                key={t.id}
                className="pointer-events-auto flex items-center gap-2 rounded-full border border-[color:var(--bjork-border-strong)] bg-[var(--bjork-text)] py-2 pl-2.5 pr-4 text-xs font-medium text-[color:var(--bjork-surface)] shadow-xl"
                initial={{ opacity: 0, y: 12, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 6, transition: { duration: 0.16 } }}
                transition={{ duration: 0.24, ease: EXPO }}
              >
                <span className="grid size-5 place-items-center rounded-full bg-[var(--blk-accent-fill)] text-[color:var(--blk-accent-fill-ink)]">
                  <Check size={12} strokeWidth={2.8} aria-hidden="true" />
                </span>
                <span>{t.text}</span>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      </AppDashboardShell>
    </MotionConfig>
  );
}
