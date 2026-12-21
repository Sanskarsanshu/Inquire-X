'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ApiClientError,
  advocateSelfApi,
  authApi,
  callsApi,
  conversationsApi,
  type AuthUser,
  type CallSessionDTO,
  type ConversationAttachment,
  type ConversationCallItem,
  type ConversationMessageItem,
  type ConversationSummary,
  type OwnAdvocateProfile,
} from '@/lib/api';
import { connectInquireSocket } from '@/lib/socket';
import { MatterCallOverlay } from '@/components/realtime/MatterCallOverlay';
import { CallEventCard } from '@/components/realtime/CallEventCard';
import { ChatMessageBubble } from '@/components/realtime/ChatMessageBubble';
import { RichChatComposer } from '@/components/realtime/RichChatComposer';
import {
  AlertTriangle,
  BadgeCheck,
  BookOpen,
  CalendarClock,
  FileText,
  FolderKanban,
  LayoutDashboard,
  Lock,
  LogOut,
  MessageSquare,
  Moon,
  PhoneCall,
  Scale,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Sun,
  Video,
} from 'lucide-react';

type AdvocateTab =
  | 'overview'
  | 'messages'
  | 'ai-workspace'
  | 'matters'
  | 'verification'
  | 'calendar';
type AiMode = 'PRIVATE_MATTER' | 'PUBLIC_RESEARCH';

interface DemoMatter {
  id: string;
  code: string;
  title: string;
  clientLabel: string;
  category: string;
  status: 'OPEN' | 'DRAFT' | 'ON_HOLD';
  docs: { name: string; pages: number; status: 'INDEXED' }[];
  privateNote: string;
  sampleFindings: {
    summary: string;
    citations: { doc: string; page: number; excerpt: string }[];
  };
}

const DEMO_MATTERS: DemoMatter[] = [
  {
    id: 'm-101',
    code: 'PX-DEMO-101',
    title: 'Residential Sale Agreement Dispute (Synthetic)',
    clientLabel: 'Client A (Authorized Member)',
    category: 'Property',
    status: 'OPEN',
    docs: [
      { name: 'Sale_Agreement_Draft_Demo.pdf', pages: 18, status: 'INDEXED' },
      { name: 'Legal_Notice_Reply_Demo.pdf', pages: 5, status: 'INDEXED' },
    ],
    privateNote:
      'Advocate-only strategy note: Cross-check payment milestone dates on page 7 vs reply notice page 3. Never exposed to client.',
    sampleFindings: {
      summary:
        'Matter PX-DEMO-101 (Synthetic) contains two indexed files. Payment schedule clauses specify three installment milestones and a 30-day cure period prior to termination.',
      citations: [
        {
          doc: 'Sale_Agreement_Draft_Demo.pdf',
          page: 7,
          excerpt: 'Clause 4.2 sets out the second tranche payment due within 45 days of execution.',
        },
        {
          doc: 'Legal_Notice_Reply_Demo.pdf',
          page: 3,
          excerpt: 'Paragraph 6 disputes receipt of written completion notice prior to demand.',
        },
      ],
    },
  },
  {
    id: 'm-102',
    code: 'PX-DEMO-102',
    title: 'Vendor Supply Contract Review (Synthetic)',
    clientLabel: 'Client B (Authorized Member)',
    category: 'Commercial / Contract',
    status: 'OPEN',
    docs: [{ name: 'Master_Supply_Agreement_Demo.pdf', pages: 24, status: 'INDEXED' }],
    privateNote:
      'Advocate-only note: Indemnity cap in Clause 11.4 omits consequential loss carve-out.',
    sampleFindings: {
      summary:
        'Matter PX-DEMO-102 (Synthetic) indexes Master_Supply_Agreement_Demo.pdf. Limitation of liability is capped at 12 months of fees with arbitration seated in Bengaluru.',
      citations: [
        {
          doc: 'Master_Supply_Agreement_Demo.pdf',
          page: 14,
          excerpt: 'Clause 11.4 caps aggregate liability at fees paid during the preceding 12 months.',
        },
        {
          doc: 'Master_Supply_Agreement_Demo.pdf',
          page: 21,
          excerpt: 'Clause 18.2 specifies domestic arbitration in Bengaluru under Indian law.',
        },
      ],
    },
  },
];

const NAV_ITEMS: { id: AdvocateTab; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'messages', label: 'Client Messages', icon: MessageSquare },
  { id: 'ai-workspace', label: 'Private Matter AI', icon: Sparkles },
  { id: 'matters', label: 'Matters & Clients', icon: FolderKanban },
  { id: 'verification', label: 'Verification & Profile', icon: BadgeCheck },
  { id: 'calendar', label: 'Calendar & Calls', icon: CalendarClock },
];

export function AdvocateWorkspace({ authUser }: { authUser?: AuthUser }) {
  const router = useRouter();
  const [tab, setTab] = useState<AdvocateTab>('overview');
  const [dark, setDark] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [aiMode, setAiMode] = useState<AiMode>('PRIVATE_MATTER');
  const [activeMatterId, setActiveMatterId] = useState<string>(DEMO_MATTERS[0].id);
  const [query, setQuery] = useState('');
  const [aiOutput, setAiOutput] = useState<{
    scopeLabel: string;
    question: string;
    answer: string;
    citations: { doc: string; page: number; excerpt: string }[];
  } | null>(null);

  // Live Neon advocate profile & client conversations
  const [ownProfile, setOwnProfile] = useState<OwnAdvocateProfile | null>(null);
  const [profileDisplayName, setProfileDisplayName] = useState(authUser?.displayName || '');
  const [profileBio, setProfileBio] = useState('');
  const [profileCity, setProfileCity] = useState('');
  const [profileState, setProfileState] = useState('');
  const [profileAreas, setProfileAreas] = useState('Property / Tenancy, Civil / Contract');
  const [profileLanguages, setProfileLanguages] = useState('English, Hindi');
  const [profileAvailability, setProfileAvailability] = useState<
    'AVAILABLE' | 'BY_APPOINTMENT' | 'UNAVAILABLE'
  >('AVAILABLE');
  const [barCouncil, setBarCouncil] = useState('');
  const [enrollmentNo, setEnrollmentNo] = useState('');
  const [enrollmentYear, setEnrollmentYear] = useState('2020');
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const [clientConvs, setClientConvs] = useState<ConversationSummary[]>([]);
  const [selectedConvId, setSelectedConvId] = useState<string | null>(null);
  const [convMessages, setConvMessages] = useState<ConversationMessageItem[]>([]);
  const [convCalls, setConvCalls] = useState<ConversationCallItem[]>([]);
  const [replyDraft, setReplyDraft] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [clientTyping, setClientTyping] = useState(false);
  const [outgoingCall, setOutgoingCall] = useState<CallSessionDTO | null>(null);
  const [callBannerNotice, setCallBannerNotice] = useState<string | null>(null);
  const selectedConvRef = useRef<string | null>(null);
  const typingTimerRef = useRef<number | null>(null);

  useEffect(() => {
    selectedConvRef.current = selectedConvId;
  }, [selectedConvId]);

  const verificationLabel =
    ownProfile?.verificationStatus || authUser?.advocateVerificationStatus || 'NOT_SUBMITTED';

  useEffect(() => {
    if (!authUser) return;
    advocateSelfApi
      .me()
      .then((p) => {
        setOwnProfile(p);
        setProfileDisplayName(p.publicDisplayName);
        setProfileBio(p.professionalBio || '');
        setProfileCity(p.officeCity || '');
        setProfileState(p.officeStateCode || '');
        if (p.practiceAreas.length > 0) setProfileAreas(p.practiceAreas.join(', '));
        if (p.languages.length > 0) setProfileLanguages(p.languages.join(', '));
        if (
          p.availabilityStatus === 'AVAILABLE' ||
          p.availabilityStatus === 'BY_APPOINTMENT' ||
          p.availabilityStatus === 'UNAVAILABLE'
        ) {
          setProfileAvailability(p.availabilityStatus);
        }
      })
      .catch(() => {});

    conversationsApi
      .list()
      .then((list) => {
        setClientConvs(list);
        if (list.length > 0) setSelectedConvId(list[0].id);
      })
      .catch(() => {});
  }, [authUser]);

  useEffect(() => {
    if (!selectedConvId) return;
    setClientTyping(false);
    Promise.all([
      conversationsApi.messages(selectedConvId),
      callsApi.listForConversation(selectedConvId).catch(() => [] as ConversationCallItem[]),
    ])
      .then(([res, calls]) => {
        setConvMessages(res.messages);
        setConvCalls(calls);
      })
      .catch(() => {});
  }, [selectedConvId]);

  const advocateTimeline = useMemo(() => {
    const items: (
      | { kind: 'message'; id: string; createdAt: string; msg: ConversationMessageItem }
      | { kind: 'call'; id: string; createdAt: string; call: ConversationCallItem }
    )[] = [
      ...convMessages.map((msg) => ({
        kind: 'message' as const,
        id: `m-${msg.id}`,
        createdAt: msg.createdAt,
        msg,
      })),
      ...convCalls.map((call) => ({
        kind: 'call' as const,
        id: `c-${call.id}`,
        createdAt: call.createdAt,
        call,
      })),
    ];
    items.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    return items;
  }, [convMessages, convCalls]);

  // Real-time Socket.IO listener for Advocate workspace (messages, typing, presence, read receipts)
  useEffect(() => {
    if (!authUser) return;
    const socket = connectInquireSocket();

    const onMessage = (msg: {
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
      conversationsApi
        .list()
        .then((list) => {
          setClientConvs(list);
          setSelectedConvId((prev) => prev || list[0]?.id || null);
        })
        .catch(() => {});

      if (selectedConvRef.current === msg.conversationId) {
        setClientTyping(false);
        setConvMessages((prev) => {
          if (prev.some((m) => m.id === msg.id)) return prev;
          return [...prev, { ...msg, isMine: msg.senderUserId === authUser.id }];
        });
      }
    };

    const onTyping = (ev: { conversationId: string; userId: string; isTyping: boolean }) => {
      if (ev.conversationId === selectedConvRef.current && ev.userId !== authUser.id) {
        setClientTyping(ev.isTyping);
      }
    };

    const onRead = (ev: { conversationId: string; readAt: string }) => {
      if (ev.conversationId === selectedConvRef.current) {
        setConvMessages((prev) =>
          prev.map((m) => (m.isMine && !m.readAt ? { ...m, readAt: ev.readAt } : m)),
        );
      }
    };

    const onPresence = (ev: { userId: string; isOnline: boolean }) => {
      setClientConvs((prev) =>
        prev.map((c) => (c.peerUserId === ev.userId ? { ...c, peerOnline: ev.isOnline } : c)),
      );
    };

    const syncCallEvent = (payload: { call?: CallSessionDTO }) => {
      const updated = payload?.call;
      conversationsApi
        .list()
        .then((list) => setClientConvs(list))
        .catch(() => {});
      if (!updated) return;
      if (updated.conversationId === selectedConvRef.current) {
        setConvCalls((prev) => {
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
          return prev.some((c) => c.id === item.id)
            ? prev.map((c) => (c.id === item.id ? item : c))
            : [...prev, item];
        });
      }
    };

    socket.on('chat:message', onMessage);
    socket.on('chat:typing', onTyping);
    socket.on('chat:read', onRead);
    socket.on('presence:update', onPresence);
    socket.on('call:incoming', syncCallEvent);
    socket.on('call:accepted', syncCallEvent);
    socket.on('call:declined', syncCallEvent);
    socket.on('call:cancelled', syncCallEvent);
    socket.on('call:ended', syncCallEvent);

    return () => {
      socket.off('chat:message', onMessage);
      socket.off('chat:typing', onTyping);
      socket.off('chat:read', onRead);
      socket.off('presence:update', onPresence);
      socket.off('call:incoming', syncCallEvent);
      socket.off('call:accepted', syncCallEvent);
      socket.off('call:declined', syncCallEvent);
      socket.off('call:cancelled', syncCallEvent);
      socket.off('call:ended', syncCallEvent);
    };
  }, [authUser]);

  const handleAdvocateStartCall = async (callType: 'AUDIO' | 'VIDEO') => {
    if (!selectedConvId) return;
    try {
      const { call, peerOnline } = await callsApi.start(selectedConvId, callType);
      setConvCalls((prev) =>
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
      setOutgoingCall(call);
      if (!peerOnline) {
        setCallBannerNotice(`${call.callee.displayName} is currently offline — ringing for 45s.`);
      }
    } catch (err) {
      setCallBannerNotice(err instanceof ApiClientError ? err.message : 'Unable to start call.');
    }
  };

  const handleReplyDraftChange = (val: string) => {
    setReplyDraft(val);
    if (!selectedConvId) return;
    const socket = connectInquireSocket();
    socket.emit('chat:typing', {
      conversationId: selectedConvId,
      isTyping: val.trim().length > 0,
    });
    if (typingTimerRef.current) window.clearTimeout(typingTimerRef.current);
    typingTimerRef.current = window.setTimeout(() => {
      socket.emit('chat:typing', {
        conversationId: selectedConvId,
        isTyping: false,
      });
    }, 1800);
  };

  const handleSendTextToClient = async (text: string) => {
    if (!selectedConvId || !text.trim() || sendingReply) return;
    setSendingReply(true);
    try {
      const sent = await conversationsApi.send(selectedConvId, text.trim());
      setConvMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
      setReplyDraft('');
      connectInquireSocket().emit('chat:typing', {
        conversationId: selectedConvId,
        isTyping: false,
      });
      const updatedList = await conversationsApi.list();
      setClientConvs(updatedList);
    } catch (err) {
      setCallBannerNotice(err instanceof ApiClientError ? err.message : 'Unable to send reply.');
    } finally {
      setSendingReply(false);
    }
  };

  const handleSendFileToClient = async (file: File, caption: string) => {
    if (!selectedConvId || sendingReply) return;
    setSendingReply(true);
    try {
      const sent = await conversationsApi.sendAttachment(selectedConvId, file, {
        body: caption || undefined,
        kind: file.type.startsWith('image/') ? 'IMAGE' : 'FILE',
      });
      setConvMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
      setReplyDraft('');
      const updatedList = await conversationsApi.list();
      setClientConvs(updatedList);
    } catch (err) {
      setCallBannerNotice(
        err instanceof ApiClientError ? err.message : 'Unable to send attachment.',
      );
    } finally {
      setSendingReply(false);
    }
  };

  const handleSendVoiceToClient = async (
    blob: Blob,
    durationSeconds: number,
    mimeType: string,
  ) => {
    if (!selectedConvId || sendingReply) return;
    setSendingReply(true);
    try {
      const ext = mimeType.includes('ogg') ? 'ogg' : mimeType.includes('mp4') ? 'm4a' : 'webm';
      const sent = await conversationsApi.sendAttachment(selectedConvId, blob, {
        fileName: `voice-message.${ext}`,
        kind: 'VOICE',
        durationSeconds,
      });
      setConvMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
      const updatedList = await conversationsApi.list();
      setClientConvs(updatedList);
    } catch (err) {
      setCallBannerNotice(
        err instanceof ApiClientError ? err.message : 'Unable to send voice message.',
      );
    } finally {
      setSendingReply(false);
    }
  };

  const handleSaveAdvocateProfile = async (e: FormEvent) => {
    e.preventDefault();
    setStatusNotice(null);
    try {
      const updated = await advocateSelfApi.updateProfile({
        publicDisplayName: profileDisplayName.trim(),
        professionalBio: profileBio.trim(),
        officeCity: profileCity.trim(),
        officeStateCode: profileState.trim(),
        practiceAreas: profileAreas
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        languages: profileLanguages
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        availabilityStatus: profileAvailability,
      });
      setOwnProfile((prev) => (prev ? { ...prev, ...updated } : updated));
      setStatusNotice('Public profile saved to Neon PostgreSQL.');
    } catch (err) {
      setStatusNotice(err instanceof ApiClientError ? err.message : 'Failed to save profile.');
    }
  };

  const handleSubmitVerification = async (e: FormEvent) => {
    e.preventDefault();
    setStatusNotice(null);
    try {
      const res = await advocateSelfApi.submitVerification({
        stateBarCouncil: barCouncil.trim(),
        enrollmentNumber: enrollmentNo.trim(),
        enrollmentYear: Number(enrollmentYear) || undefined,
      });
      setEnrollmentNo('');
      setStatusNotice(
        `Verification submitted (${res.enrollmentDisplayMask}). Now visible in Admin Verification Queue.`,
      );
      const fresh = await advocateSelfApi.me();
      setOwnProfile(fresh);
    } catch (err) {
      setStatusNotice(err instanceof ApiClientError ? err.message : 'Submission failed.');
    }
  };

  const handleReplyToClient = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedConvId || !replyDraft.trim() || sendingReply) return;
    setSendingReply(true);
    try {
      const sent = await conversationsApi.send(selectedConvId, replyDraft.trim());
      setConvMessages((prev) => (prev.some((m) => m.id === sent.id) ? prev : [...prev, sent]));
      setReplyDraft('');
      connectInquireSocket().emit('chat:typing', {
        conversationId: selectedConvId,
        isTyping: false,
      });
      const refreshed = await conversationsApi.list();
      setClientConvs(refreshed);
    } finally {
      setSendingReply(false);
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await authApi.logout();
    } catch {
      // Ignore already-expired session
    } finally {
      router.replace('/advocate/login');
    }
  };

  const activeMatter =
    DEMO_MATTERS.find((m) => m.id === activeMatterId) ?? DEMO_MATTERS[0];

  const handleAskWorkspace = (e: FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (!q) return;

    if (aiMode === 'PUBLIC_RESEARCH') {
      setAiOutput({
        scopeLabel: 'Mode A · Public Legal Research (Preview)',
        question: q,
        answer:
          'Public Legal Research retrieves exclusively from the curated Indian statutory & judgment corpus (Phase 3). It never queries private client matter documents. Always verify jurisdiction, court hierarchy, and subsequent treatment before citing.',
        citations: [
          {
            doc: 'Curated Public Legal Corpus (Phase 3 Ingestion)',
            page: 1,
            excerpt: 'Official India Code & Supreme Court / eCourts passages connect here once ingested.',
          },
        ],
      });
    } else {
      setAiOutput({
        scopeLabel: `Mode B · Isolated Matter ${activeMatter.code}`,
        question: q,
        answer: `${activeMatter.sampleFindings.summary} (Demo preview strictly scoped to ${activeMatter.code}; chunks from all other matters are excluded before retrieval.)`,
        citations: activeMatter.sampleFindings.citations,
      });
    }
    setQuery('');
  };

  return (
    <div
      className={`min-h-screen flex flex-col lg:flex-row transition-colors ${
        dark ? 'bg-[#0b131e] text-[#eef2f6]' : 'bg-[#f7f8fa] text-[#17212f]'
      }`}
    >
      {/* DEEP NAVY ADVOCATE SIDEBAR */}
      <aside className="flex flex-col bg-[#101c2c] text-[#f7f8fa] lg:w-64 lg:shrink-0 border-b lg:border-b-0 lg:border-r border-[#1f3149]">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/10">
          <Link href="/" className="inline-flex items-center gap-2.5">
            <span className="grid h-8 w-8 place-items-center rounded-lg bg-[#c7a66a] text-[#101c2c] font-bold">
              <Scale className="h-4 w-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm font-semibold tracking-tight">Inquire-X</p>
              <p className="text-[11px] text-[#c7a66a]">Advocate Workspace</p>
            </div>
          </Link>

          <button
            type="button"
            onClick={() => setDark((d) => !d)}
            aria-label={dark ? 'Switch to light workspace' : 'Switch to dark workspace'}
            className="rounded-lg p-2 text-slate-300 hover:bg-white/10 hover:text-white"
          >
            {dark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>

        <nav
          aria-label="Advocate workspace navigation"
          className="flex gap-1 overflow-x-auto px-3 py-3 lg:flex-1 lg:flex-col lg:overflow-visible"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`flex shrink-0 items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-left text-xs font-medium transition-colors ${
                  active
                    ? 'bg-[#315b91] text-white'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="hidden lg:block border-t border-white/10 p-4 space-y-3">
          <div className="rounded-xl bg-[#17263a] p-3 text-[11px] text-slate-300 space-y-0.5">
            <p className="font-semibold text-[#e8d5b0] truncate">
              {authUser?.displayName || 'Adv. Demo Practitioner'}
            </p>
            {authUser?.email && <p className="text-slate-400 truncate">{authUser.email}</p>}
            <p className="text-slate-400">Verification: {verificationLabel}</p>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            disabled={signingOut}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs text-slate-300 hover:bg-white/10 hover:text-white"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>{signingOut ? 'Signing out…' : 'Sign Out'}</span>
          </button>
        </div>
      </aside>

      {/* MAIN ADVOCATE CONTENT */}
      <main className="flex-1 min-w-0 p-5 sm:p-8 space-y-6">
        {/* Mandatory Demo Verification Banner */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-400/40 bg-amber-500/10 px-4 py-3 text-xs">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-amber-600 shrink-0" aria-hidden="true" />
            <span>
              <strong>DEMO / NOT LIVE VERIFIED:</strong> Synthetic advocate workspace preview.
              Verification badges and public listing remain server-controlled and BCI-gated.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setTab('verification')}
            className="font-semibold underline underline-offset-4"
          >
            View Verification Status
          </button>
        </div>

        {/* TAB 1: OVERVIEW */}
        {tab === 'overview' && (
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Practice Overview</h1>
              <p className="mt-1 text-sm opacity-75">
                Summary of your verification pipeline, authorized client matters, and isolated AI
                workspace (Demo Seed Data).
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              {[
                { label: 'Verification State', value: verificationLabel, sub: 'Server-controlled' },
                { label: 'Authorized Matters', value: String(DEMO_MATTERS.length), sub: 'Synthetic demo records' },
                { label: 'Indexed Matter Docs', value: '3 PDFs', sub: 'Isolated per matter' },
                { label: 'Public Discovery', value: 'Gated (Off)', sub: 'Pending BCI Rule 36 review' },
              ].map((kpi) => (
                <div
                  key={kpi.label}
                  className={`rounded-2xl border p-5 ${
                    dark ? 'border-white/10 bg-[#142032]' : 'border-slate-200 bg-white'
                  }`}
                >
                  <p className="text-xs font-medium opacity-70">{kpi.label}</p>
                  <p className="mt-2 text-2xl font-semibold">{kpi.value}</p>
                  <p className="mt-1 text-xs opacity-60">{kpi.sub}</p>
                </div>
              ))}
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div
                className={`rounded-2xl border p-6 space-y-3 ${
                  dark ? 'border-white/10 bg-[#142032]' : 'border-slate-200 bg-white'
                }`}
              >
                <h2 className="text-base font-semibold flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-[#315b91]" aria-hidden="true" />
                  <span>Personalized Private Matter RAG</span>
                </h2>
                <p className="text-sm opacity-75 leading-relaxed">
                  Query documents strictly inside one selected matter namespace. Cross-matter and
                  cross-advocate retrieval is blocked server-side before search.
                </p>
                <button
                  type="button"
                  onClick={() => setTab('ai-workspace')}
                  className="inline-flex items-center rounded-full bg-[#101c2c] px-4 py-2 text-xs font-semibold text-white"
                >
                  Open Private Matter AI
                </button>
              </div>

              <div
                className={`rounded-2xl border p-6 space-y-3 ${
                  dark ? 'border-white/10 bg-[#142032]' : 'border-slate-200 bg-white'
                }`}
              >
                <h2 className="text-base font-semibold flex items-center gap-2">
                  <BadgeCheck className="h-4 w-4 text-[#c7a66a]" aria-hidden="true" />
                  <span>Advocate Verification Pipeline</span>
                </h2>
                <p className="text-sm opacity-75 leading-relaxed">
                  Enrollment certificates and supporting evidence stay in private storage and are
                  reviewed by authorized Verification Admins with an immutable audit trail.
                </p>
                <button
                  type="button"
                  onClick={() => setTab('verification')}
                  className="inline-flex items-center rounded-full border border-current/25 px-4 py-2 text-xs font-semibold"
                >
                  Inspect Verification &amp; Profile Separation
                </button>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2A: LIVE CLIENT MESSAGES */}
        {tab === 'messages' && (
          <div className="space-y-5">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">
                Client Matter Conversations ({clientConvs.length})
              </h1>
              <p className="mt-1 text-sm opacity-75">
                Messages initiated by users from the Advocates Directory appear here, scoped to
                each matter.
              </p>
            </div>

            {clientConvs.length === 0 ? (
              <div
                className={`rounded-2xl border p-6 text-sm opacity-75 ${
                  dark ? 'border-white/10 bg-[#142032]' : 'border-slate-200 bg-white'
                }`}
              >
                No client conversations yet. Once your profile is verified and a user messages you
                from <code>/user/advocates</code>, it will appear here.
              </div>
            ) : (
              <div className="grid gap-5 lg:grid-cols-[300px_minmax(0,1fr)]">
                <div
                  className={`rounded-2xl border divide-y overflow-hidden ${
                    dark
                      ? 'border-white/10 bg-[#142032] divide-white/10'
                      : 'border-slate-200 bg-white divide-slate-200'
                  }`}
                >
                  {clientConvs.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedConvId(c.id)}
                      className={`w-full p-4 text-left text-xs transition-colors ${
                        selectedConvId === c.id ? 'bg-[#315b91]/15' : 'hover:bg-current/5'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <p className="flex items-center gap-1.5 font-semibold text-sm truncate">
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full ${
                              c.peerOnline ? 'bg-emerald-500' : 'bg-slate-400/50'
                            }`}
                          />
                          <span className="truncate">{c.client.displayName}</span>
                        </p>
                        {c.unreadCount > 0 && (
                          <span className="rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                            {c.unreadCount}
                          </span>
                        )}
                      </div>
                      <p className="font-mono text-[11px] text-[#315b91] mt-0.5">
                        {c.matter.referenceCode} · {c.matter.title}
                      </p>
                      <p className="mt-1 opacity-70 line-clamp-2">{c.lastMessagePreview}</p>
                    </button>
                  ))}
                </div>

                <div
                  className={`rounded-2xl border p-5 flex flex-col justify-between gap-4 min-h-[420px] ${
                    dark ? 'border-white/10 bg-[#142032]' : 'border-slate-200 bg-white'
                  }`}
                >
                  {selectedConvId && (
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-current/10 pb-3">
                      <div className="text-xs">
                        <p className="font-semibold text-sm">
                          {clientConvs.find((c) => c.id === selectedConvId)?.client.displayName}
                        </p>
                        <p className="opacity-70">
                          {clientConvs.find((c) => c.id === selectedConvId)?.matter.referenceCode} ·{' '}
                          {clientConvs.find((c) => c.id === selectedConvId)?.peerOnline
                            ? 'Online now'
                            : 'Offline'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void handleAdvocateStartCall('AUDIO')}
                          className="inline-flex items-center gap-1.5 rounded-full border border-current/20 px-3.5 py-1.5 text-xs font-semibold hover:bg-current/5"
                        >
                          <PhoneCall className="h-3.5 w-3.5" />
                          <span>Audio Call</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleAdvocateStartCall('VIDEO')}
                          className="inline-flex items-center gap-1.5 rounded-full bg-[#101c2c] px-3.5 py-1.5 text-xs font-semibold text-white"
                        >
                          <Video className="h-3.5 w-3.5" />
                          <span>Video Call</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {callBannerNotice && (
                    <p className="rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-amber-700">
                      {callBannerNotice}
                    </p>
                  )}

                  <div className="space-y-3 overflow-y-auto max-h-[380px] pr-1">
                    {advocateTimeline.map((item) =>
                      item.kind === 'call' ? (
                        <CallEventCard
                          key={item.id}
                          call={item.call}
                          currentUserId={authUser?.id || ''}
                          variant="advocate"
                          dark={dark}
                          onCallBack={(type) => void handleAdvocateStartCall(type)}
                        />
                      ) : (
                        <ChatMessageBubble
                          key={item.id}
                          message={item.msg}
                          variant="advocate"
                          dark={dark}
                        />
                      ),
                    )}
                    {clientTyping && (
                      <p className="text-xs italic opacity-65">Client is typing…</p>
                    )}
                  </div>

                  <div className="border-t border-current/10 pt-3">
                    <RichChatComposer
                      value={replyDraft}
                      onChange={handleReplyDraftChange}
                      onSendText={handleSendTextToClient}
                      onSendFile={handleSendFileToClient}
                      onSendVoice={handleSendVoiceToClient}
                      onError={(msg) => setCallBannerNotice(msg)}
                      sending={sendingReply}
                      placeholder="Reply to client… (Shift + Enter for new line)"
                      variant="advocate"
                      dark={dark}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 2: PRIVATE MATTER AI WORKSPACE */}
        {tab === 'ai-workspace' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="text-2xl font-semibold tracking-tight">
                  Inquire-X Legal Intelligence Workspace
                </h1>
                <p className="mt-1 text-sm opacity-75">
                  Switch between Mode A (Public Legal Research) and Mode B (Strictly Isolated
                  Private Matter Assistant).
                </p>
              </div>

              <div className="inline-flex rounded-full border border-current/15 p-1 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => {
                    setAiMode('PRIVATE_MATTER');
                    setAiOutput(null);
                  }}
                  className={`rounded-full px-3.5 py-1.5 ${
                    aiMode === 'PRIVATE_MATTER' ? 'bg-[#101c2c] text-white' : 'opacity-70'
                  }`}
                >
                  Mode B · Private Matter
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAiMode('PUBLIC_RESEARCH');
                    setAiOutput(null);
                  }}
                  className={`rounded-full px-3.5 py-1.5 ${
                    aiMode === 'PUBLIC_RESEARCH' ? 'bg-[#101c2c] text-white' : 'opacity-70'
                  }`}
                >
                  Mode A · Public Research
                </button>
              </div>
            </div>

            {/* Active Matter Isolation Bar (Mandatory UX rule from ROLE.md §9) */}
            {aiMode === 'PRIVATE_MATTER' && (
              <div
                className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 ${
                  dark
                    ? 'border-[#315b91]/50 bg-[#142032]'
                    : 'border-[#315b91]/30 bg-[#315b91]/5'
                }`}
              >
                <div className="flex items-center gap-2.5 text-xs">
                  <Lock className="h-4 w-4 text-[#315b91]" aria-hidden="true" />
                  <span>
                    <strong>Active Matter Scope:</strong>{' '}
                    <span className="font-mono">{activeMatter.code}</span> — Zero cross-matter
                    retrieval permitted.
                  </span>
                </div>
                <select
                  aria-label="Select active matter"
                  value={activeMatterId}
                  onChange={(e) => {
                    setActiveMatterId(e.target.value);
                    setAiOutput(null);
                  }}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-semibold ${
                    dark
                      ? 'border-white/15 bg-[#0b131e] text-white'
                      : 'border-slate-300 bg-white text-[#17212f]'
                  }`}
                >
                  {DEMO_MATTERS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.code} — {m.title}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
              {/* Authorized Documents in Scope */}
              <div
                className={`rounded-2xl border p-4 space-y-3 ${
                  dark ? 'border-white/10 bg-[#142032]' : 'border-slate-200 bg-white'
                }`}
              >
                <h2 className="text-xs font-bold uppercase tracking-wider opacity-70 flex items-center gap-1.5">
                  {aiMode === 'PRIVATE_MATTER' ? (
                    <>
                      <FileText className="h-3.5 w-3.5" />
                      <span>Indexed Matter Docs ({activeMatter.docs.length})</span>
                    </>
                  ) : (
                    <>
                      <BookOpen className="h-3.5 w-3.5" />
                      <span>Public Corpus Scope</span>
                    </>
                  )}
                </h2>

                {aiMode === 'PRIVATE_MATTER' ? (
                  <ul className="space-y-2">
                    {activeMatter.docs.map((doc) => (
                      <li
                        key={doc.name}
                        className={`rounded-xl border p-3 text-xs ${
                          dark ? 'border-white/10 bg-white/5' : 'border-slate-200 bg-slate-50'
                        }`}
                      >
                        <p className="font-semibold break-all">{doc.name}</p>
                        <p className="mt-1 opacity-70">
                          {doc.pages} pages · {doc.status}
                        </p>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs opacity-75 leading-relaxed">
                    Uses approved public Indian statutes, rules, notifications, and judgments only.
                    Private client documents are strictly excluded.
                  </p>
                )}

                <p className="text-[11px] opacity-60 leading-relaxed pt-2 border-t border-current/10">
                  Uploaded documents are treated strictly as untrusted data—prompt-injection
                  instructions inside PDFs cannot override authorization scope.
                </p>
              </div>

              {/* Query & Grounded Output */}
              <div
                className={`rounded-2xl border p-5 flex flex-col justify-between gap-5 ${
                  dark ? 'border-white/10 bg-[#142032]' : 'border-slate-200 bg-white'
                }`}
              >
                <div className="space-y-4">
                  {aiOutput ? (
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#315b91]">{aiOutput.scopeLabel}</span>
                        <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 font-semibold text-emerald-600">
                          Page-Grounded Preview
                        </span>
                      </div>
                      <p className="text-sm font-semibold">Q: {aiOutput.question}</p>
                      <p className="text-sm opacity-85 leading-relaxed">{aiOutput.answer}</p>
                      <div className="space-y-2">
                        <p className="text-[11px] font-bold uppercase tracking-wider opacity-65">
                          Supporting Passages
                        </p>
                        {aiOutput.citations.map((c, idx) => (
                          <div
                            key={idx}
                            className={`rounded-xl border p-3 text-xs ${
                              dark ? 'border-white/10 bg-white/5' : 'border-slate-200 bg-slate-50'
                            }`}
                          >
                            <p className="font-semibold">
                              {c.doc} · Page {c.page}
                            </p>
                            <p className="mt-1 opacity-75">{c.excerpt}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="py-6 text-center space-y-2">
                      <ShieldCheck className="mx-auto h-8 w-8 text-[#315b91]" aria-hidden="true" />
                      <p className="text-sm font-semibold">
                        Ask about{' '}
                        {aiMode === 'PRIVATE_MATTER'
                          ? `${activeMatter.code} (${activeMatter.title})`
                          : 'Indian Statutes & Judgments'}
                      </p>
                      <p className="text-xs opacity-70 max-w-md mx-auto">
                        Try: &ldquo;Identify payment obligations and key dates with page
                        citations.&rdquo; Advocates remain responsible for independently reviewing
                        all AI-assisted output.
                      </p>
                    </div>
                  )}
                </div>

                <form onSubmit={handleAskWorkspace} className="flex gap-2 pt-3 border-t border-current/10">
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder={
                      aiMode === 'PRIVATE_MATTER'
                        ? `Ask strictly within ${activeMatter.code}…`
                        : 'Search curated public Indian legal research…'
                    }
                    className={`flex-1 rounded-full border px-4 py-2.5 text-sm ${
                      dark
                        ? 'border-white/15 bg-[#0b131e] text-white placeholder:text-slate-400'
                        : 'border-slate-300 bg-[#f7f8fa] text-[#17212f]'
                    }`}
                  />
                  <button
                    type="submit"
                    disabled={!query.trim()}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#101c2c] px-5 py-2.5 text-xs font-semibold text-white disabled:opacity-45"
                  >
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Query</span>
                  </button>
                </form>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: MATTERS & CLIENTS */}
        {tab === 'matters' && (
          <div className="space-y-5">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Matters &amp; Clients</h1>
              <p className="mt-1 text-sm opacity-75">
                Every matter enforces explicit membership ACLs. Advocate-private notes are never
                visible to clients.
              </p>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              {DEMO_MATTERS.map((m) => (
                <div
                  key={m.id}
                  className={`rounded-2xl border p-5 space-y-3 ${
                    dark ? 'border-white/10 bg-[#142032]' : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-[#315b91]">{m.code}</span>
                    <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-600">
                      {m.status}
                    </span>
                  </div>
                  <h2 className="text-base font-semibold">{m.title}</h2>
                  <p className="text-xs opacity-70">
                    {m.clientLabel} · {m.category} · {m.docs.length} indexed doc(s)
                  </p>
                  <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 text-xs">
                    <p className="font-semibold flex items-center gap-1.5">
                      <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Advocate-Only Private Note</span>
                    </p>
                    <p className="mt-1 opacity-85">{m.privateNote}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveMatterId(m.id);
                      setAiMode('PRIVATE_MATTER');
                      setTab('ai-workspace');
                    }}
                    className="inline-flex items-center rounded-full bg-[#101c2c] px-4 py-2 text-xs font-semibold text-white"
                  >
                    Open in Private Matter AI
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 4: VERIFICATION & 3-ZONE PROFILE */}
        {tab === 'verification' && (
          <div className="space-y-6 max-w-4xl">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">
                Verification Status &amp; Profile Separation
              </h1>
              <p className="mt-1 text-sm opacity-75">
                Verification status is strictly backend-controlled ({verificationLabel}). Public
                profile fields are stored separately from encrypted Bar Council enrollment records.
              </p>
            </div>

            {statusNotice && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-xs font-medium text-emerald-700">
                {statusNotice}
              </div>
            )}

            <div className="grid gap-5 lg:grid-cols-2">
              <form
                onSubmit={handleSaveAdvocateProfile}
                className={`rounded-2xl border p-5 space-y-3 ${
                  dark ? 'border-white/10 bg-[#142032]' : 'border-slate-200 bg-white'
                }`}
              >
                <h2 className="text-sm font-semibold">Zone 1 · Public Professional Profile</h2>
                <label className="block space-y-1 text-xs">
                  <span className="opacity-75">Public Display Name</span>
                  <input
                    className={`w-full rounded-xl border px-3 py-2 ${
                      dark ? 'border-white/15 bg-[#0b131e]' : 'border-slate-300 bg-white'
                    }`}
                    value={profileDisplayName}
                    onChange={(e) => setProfileDisplayName(e.target.value)}
                    required
                  />
                </label>
                <label className="block space-y-1 text-xs">
                  <span className="opacity-75">Neutral Practice Summary</span>
                  <textarea
                    rows={3}
                    className={`w-full rounded-xl border px-3 py-2 ${
                      dark ? 'border-white/15 bg-[#0b131e]' : 'border-slate-300 bg-white'
                    }`}
                    value={profileBio}
                    onChange={(e) => setProfileBio(e.target.value)}
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1 text-xs">
                    <span className="opacity-75">Office City</span>
                    <input
                      className={`w-full rounded-xl border px-3 py-2 ${
                        dark ? 'border-white/15 bg-[#0b131e]' : 'border-slate-300 bg-white'
                      }`}
                      value={profileCity}
                      onChange={(e) => setProfileCity(e.target.value)}
                    />
                  </label>
                  <label className="block space-y-1 text-xs">
                    <span className="opacity-75">State Code</span>
                    <input
                      className={`w-full rounded-xl border px-3 py-2 ${
                        dark ? 'border-white/15 bg-[#0b131e]' : 'border-slate-300 bg-white'
                      }`}
                      value={profileState}
                      onChange={(e) => setProfileState(e.target.value)}
                    />
                  </label>
                </div>
                <label className="block space-y-1 text-xs">
                  <span className="opacity-75">Practice Areas (comma-separated)</span>
                  <input
                    className={`w-full rounded-xl border px-3 py-2 ${
                      dark ? 'border-white/15 bg-[#0b131e]' : 'border-slate-300 bg-white'
                    }`}
                    value={profileAreas}
                    onChange={(e) => setProfileAreas(e.target.value)}
                  />
                </label>
                <label className="block space-y-1 text-xs">
                  <span className="opacity-75">Languages (comma-separated)</span>
                  <input
                    className={`w-full rounded-xl border px-3 py-2 ${
                      dark ? 'border-white/15 bg-[#0b131e]' : 'border-slate-300 bg-white'
                    }`}
                    value={profileLanguages}
                    onChange={(e) => setProfileLanguages(e.target.value)}
                  />
                </label>
                <label className="block space-y-1 text-xs">
                  <span className="opacity-75">Availability Status</span>
                  <select
                    className={`w-full rounded-xl border px-3 py-2 ${
                      dark ? 'border-white/15 bg-[#0b131e]' : 'border-slate-300 bg-white'
                    }`}
                    value={profileAvailability}
                    onChange={(e) =>
                      setProfileAvailability(
                        e.target.value as 'AVAILABLE' | 'BY_APPOINTMENT' | 'UNAVAILABLE',
                      )
                    }
                  >
                    <option value="AVAILABLE">Available</option>
                    <option value="BY_APPOINTMENT">By Appointment</option>
                    <option value="UNAVAILABLE">Unavailable</option>
                  </select>
                </label>
                <button
                  type="submit"
                  className="inline-flex rounded-full bg-[#101c2c] px-4 py-2 text-xs font-semibold text-white"
                >
                  Save Public Profile
                </button>
              </form>

              <form
                onSubmit={handleSubmitVerification}
                className={`rounded-2xl border p-5 space-y-3 ${
                  dark ? 'border-white/10 bg-[#142032]' : 'border-slate-200 bg-white'
                }`}
              >
                <h2 className="text-sm font-semibold">
                  Zone 3 · Submit Bar Council Verification (Encrypted)
                </h2>
                <p className="text-xs opacity-75">
                  Enrollment numbers are encrypted with AES-256-GCM before storage and are never
                  exposed on public advocate profiles.
                </p>
                {ownProfile?.latestApplication && (
                  <div className="rounded-xl bg-[#315b91]/10 p-3 text-xs space-y-1">
                    <p>
                      <strong>Latest Submission:</strong> {ownProfile.latestApplication.status}
                    </p>
                    <p>
                      <strong>Council:</strong> {ownProfile.latestApplication.stateBarCouncil} (
                      {ownProfile.latestApplication.enrollmentDisplayMask})
                    </p>
                  </div>
                )}
                <label className="block space-y-1 text-xs">
                  <span className="opacity-75">State Bar Council</span>
                  <input
                    className={`w-full rounded-xl border px-3 py-2 ${
                      dark ? 'border-white/15 bg-[#0b131e]' : 'border-slate-300 bg-white'
                    }`}
                    placeholder="e.g., Bar Council of Delhi"
                    value={barCouncil}
                    onChange={(e) => setBarCouncil(e.target.value)}
                    required
                  />
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <label className="block space-y-1 text-xs">
                    <span className="opacity-75">Enrollment Number</span>
                    <input
                      className={`w-full rounded-xl border px-3 py-2 ${
                        dark ? 'border-white/15 bg-[#0b131e]' : 'border-slate-300 bg-white'
                      }`}
                      placeholder="e.g., D/1234/2020"
                      value={enrollmentNo}
                      onChange={(e) => setEnrollmentNo(e.target.value)}
                      required
                    />
                  </label>
                  <label className="block space-y-1 text-xs">
                    <span className="opacity-75">Enrollment Year</span>
                    <input
                      type="number"
                      min={1950}
                      max={2030}
                      className={`w-full rounded-xl border px-3 py-2 ${
                        dark ? 'border-white/15 bg-[#0b131e]' : 'border-slate-300 bg-white'
                      }`}
                      value={enrollmentYear}
                      onChange={(e) => setEnrollmentYear(e.target.value)}
                    />
                  </label>
                </div>
                <button
                  type="submit"
                  className="inline-flex rounded-full bg-[#315b91] px-4 py-2 text-xs font-semibold text-white"
                >
                  Submit for Admin Verification
                </button>
              </form>
            </div>
          </div>
        )}

        {/* TAB 5: CALENDAR & CALLS */}
        {tab === 'calendar' && (
          <div className="space-y-5 max-w-3xl">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">
                Calendar, Consultations &amp; LiveKit Audio/Video
              </h1>
              <p className="mt-1 text-sm opacity-75">
                Scheduling, consultation fee configuration, and LiveKit audio/video rooms remain
                feature-flagged until BCI Rule 36 legal review and Phase 5–6 integration.
              </p>
            </div>
            <div
              className={`rounded-2xl border p-6 space-y-3 ${
                dark ? 'border-white/10 bg-[#142032]' : 'border-slate-200 bg-white'
              }`}
            >
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-600">
                <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                <span>CONSULTATION_BOOKING_ENABLED = false · VIDEO_CONSULTATIONS_ENABLED = false</span>
              </div>
              <p className="text-sm opacity-80 leading-relaxed">
                When enabled in Phase 5, availability slots enforce PostgreSQL exclusion constraints
                against double-booking, and LiveKit rooms issue short-lived 10-minute server tokens
                adapted from Connectly (never recording calls by default).
              </p>
            </div>
          </div>
        )}
      </main>

      {authUser && (
        <MatterCallOverlay
          currentUserId={authUser.id}
          outgoingCall={outgoingCall}
          onClearOutgoing={() => setOutgoingCall(null)}
          onNotice={(msg) => setCallBannerNotice(msg)}
        />
      )}
    </div>
  );
}
