'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bookmark,
  BookmarkCheck,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  FileText,
  FolderKanban,
  Image as ImageIcon,
  Languages,
  LayoutDashboard,
  Loader2,
  Lock,
  MessageSquare,
  Paperclip,
  Pause,
  Pin,
  Play,
  Plus,
  RotateCcw,
  Scale,
  Search,
  ShieldCheck,
  Sparkles,
  Square,
  SquarePen,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import {
  AppDashboardShell,
  type DashboardNavGroup,
  type DashboardNavItem,
} from '@/components/ui/app-dashboard-shell';
import {
  BjorkPalettePicker,
  BlockButton,
  IconButton,
  type AppBlockTheme,
  type BjorkPalette,
} from '@/components/ui/app-dashboard-shell-utils/app-block-kit';
import { CorbelSheet, CorbelSwitch, EXPO, Segmented } from '@/components/ui/corbel-shell';
import { AIChatInput } from '@/components/ui/interactive-ai-chat-input-with-micro-interactions';
import { LiveAdvocateMessagesWorkspace } from '@/components/realtime/LiveAdvocateMessagesWorkspace';
import { MatterCallOverlay } from '@/components/realtime/MatterCallOverlay';
import { ConversationalVoiceOverlay } from '@/components/user/ConversationalVoiceOverlay';
import { AccountSecurityPanel } from '@/components/auth/AccountSecurityPanel';
import { AccountLifecycleSection } from '@/components/auth/AccountLifecycleSection';
import { clearAuthGuardCache } from '@/components/auth/AuthGuard';
import { AdvocateOverviewAnalytics } from '@/components/advocate/AdvocateOverviewAnalytics';
import { AdvocateVerificationWorkspace } from '@/components/advocate/AdvocateVerificationWorkspace';
import { useVoiceInput } from '@/hooks/useVoiceInput';
import { useSarvamTts } from '@/hooks/useSarvamTts';
import { UI_TEXT, type AppLang } from '@/lib/i18n';
import {
  buildPreviewAssistantReply,
  type ChatConversation,
  type ChatMessage,
  type LegalCitation,
  type ResponseStyle,
} from '@/components/user/userPortalData';
import {
  ApiClientError,
  advocateSelfApi,
  authApi,
  conversationsApi,
  ragApi,
  type AuthUser,
  type CallSessionDTO,
  type ConversationSummary,
  type OwnAdvocateProfile,
  type PrivateRagDocument,
} from '@/lib/api';
import { connectInquireSocket } from '@/lib/socket';

type AdvocateView =
  | 'messages'
  | 'ai'
  | 'overview'
  | 'matters'
  | 'verification'
  | 'appearance'
  | 'settings';
type MatterStage = 'INTAKE' | 'REVIEW' | 'DRAFTING' | 'FILING' | 'RESOLVED';

const MATTER_FLOW: MatterStage[] = ['INTAKE', 'REVIEW', 'DRAFTING', 'FILING', 'RESOLVED'];
const MATTER_STAGE_LABEL: Record<MatterStage, string> = {
  INTAKE: 'Intake',
  REVIEW: 'Review',
  DRAFTING: 'Drafting',
  FILING: 'Filing',
  RESOLVED: 'Resolved',
};

interface AdvocateMatter {
  id: string;
  referenceCode: string;
  title: string;
  client: string;
  city: string;
  category: string;
  stage: MatterStage;
  updatedAt: string;
  docs: { name: string; pages: number }[];
  privateNote: string;
}

const INITIAL_MATTERS: AdvocateMatter[] = [
  {
    id: 'm-101',
    referenceCode: 'IX-M-101',
    title: 'Residential Sale Agreement & Milestone Dispute',
    client: 'Aarav Mehta',
    city: 'Bengaluru, KA',
    category: 'Property / Tenancy',
    stage: 'REVIEW',
    updatedAt: 'Today',
    docs: [
      { name: 'Sale_Agreement_Draft.pdf', pages: 18 },
      { name: 'Legal_Notice_Reply.pdf', pages: 5 },
    ],
    privateNote:
      'Cross-check payment milestone dates on page 7 vs reply notice page 3. Keep internal strategy private.',
  },
  {
    id: 'm-102',
    referenceCode: 'IX-M-102',
    title: 'Vendor Supply Contract & Indemnity Clause Review',
    client: 'Priya Subramanian',
    city: 'Mumbai, MH',
    category: 'Commercial / Contract',
    stage: 'DRAFTING',
    updatedAt: 'Yesterday',
    docs: [{ name: 'Master_Supply_Agreement.pdf', pages: 24 }],
    privateNote:
      'Clause 11.4 caps aggregate liability at 12 months fees; add consequential loss carve-out.',
  },
  {
    id: 'm-103',
    referenceCode: 'IX-M-103',
    title: 'Security Deposit Recovery & Tenancy Notice',
    client: 'Rohan Deshmukh',
    city: 'Pune, MH',
    category: 'Property / Tenancy',
    stage: 'INTAKE',
    updatedAt: '2 days ago',
    docs: [{ name: 'Leave_and_License_2025.pdf', pages: 11 }],
    privateNote: 'Verify notice period clause and bank transfer receipts before issuing demand notice.',
  },
  {
    id: 'm-104',
    referenceCode: 'IX-M-104',
    title: 'Consumer Forum Deficiency Complaint (E-Commerce)',
    client: 'Neha Verma',
    city: 'New Delhi, DL',
    category: 'Consumer',
    stage: 'FILING',
    updatedAt: '3 days ago',
    docs: [{ name: 'Invoice_and_Escalation_Log.pdf', pages: 9 }],
    privateNote: 'Ready for e-Daakhil filing under Consumer Protection Act, 2019.',
  },
];

const STORAGE_ADV_THEME = 'inquirex_advocate_bjork_theme';
const STORAGE_ADV_PALETTE = 'inquirex_advocate_bjork_palette';
const STORAGE_ADV_LANG = 'inquirex_advocate_ui_lang';

const ADVOCATE_AI_STARTERS: Record<AppLang, { id: string; prompt: string }[]> = {
  en: [
    {
      id: 'adv-s1',
      prompt: 'Summarize key obligations, dates, and termination clauses in my uploaded matter files.',
    },
    {
      id: 'adv-s2',
      prompt: 'Draft a checklist of documents required before issuing a tenancy legal notice in India.',
    },
    {
      id: 'adv-s3',
      prompt: 'Highlight any indemnity or limitation-of-liability gaps in the uploaded contract.',
    },
    {
      id: 'adv-s4',
      prompt: 'Explain limitation periods and filing steps under the Consumer Protection Act, 2019.',
    },
  ],
  hi: [
    {
      id: 'adv-s1-hi',
      prompt: 'मेरे अपलोड किए गए मामले की फ़ाइलों से मुख्य शर्तें, तिथियाँ और समाप्ति खंडों का सारांश दें।',
    },
    {
      id: 'adv-s2-hi',
      prompt: 'किरायेदारी कानूनी नोटिस भेजने से पहले आवश्यक दस्तावेज़ों की चेकलिस्ट तैयार करें।',
    },
    {
      id: 'adv-s3-hi',
      prompt: 'अपलोड किए गए अनुबंध में क्षतिपूर्ति या देयता सीमा की कमियों को उजागर करें।',
    },
    {
      id: 'adv-s4-hi',
      prompt: 'उपभोक्ता संरक्षण अधिनियम, 2019 के तहत समय-सीमा और फ़ाइलिंग चरण समझाएँ।',
    },
  ],
};

export function AdvocateWorkspace({ authUser }: { authUser?: AuthUser }) {
  const router = useRouter();
  const reduce = useReducedMotion();

  // Exact User-side Appearance & UI Language System (Light/Dark + 5 Bjork Palettes + EN/HI UI)
  const [theme, setTheme] = useState<AppBlockTheme>('light');
  const [palette, setPalette] = useState<BjorkPalette>('bjork');
  const [lang, setLang] = useState<AppLang>(authUser?.preferredLanguage === 'hi' ? 'hi' : 'en');
  const t = UI_TEXT[lang];
  const [view, setView] = useState<AdvocateView>('overview');
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([]);

  // Sidebar collapsible sections (exact ChatGPT-style integrated history matching User side)
  const [sidebarSearch, setSidebarSearch] = useState('');
  const [pinnedExpanded, setPinnedExpanded] = useState(true);
  const [vaultExpanded, setVaultExpanded] = useState(true);
  const [aiRecentsExpanded, setAiRecentsExpanded] = useState(true);

  // Live Advocate Profile & Bar Verification
  const [ownProfile, setOwnProfile] = useState<OwnAdvocateProfile | null>(null);
  const [profileDisplayName, setProfileDisplayName] = useState(authUser?.displayName || 'Advocate');
  const [profileBio, setProfileBio] = useState('');
  const [profileCity, setProfileCity] = useState('');
  const [profileAreas, setProfileAreas] = useState('Property / Tenancy, Civil / Contract, Consumer');

  // Live Client Conversations & Calls
  const [clientConvs, setClientConvs] = useState<ConversationSummary[]>([]);
  const [outgoingCall, setOutgoingCall] = useState<CallSessionDTO | null>(null);

  // Matters state (Bjork Table + CorbelSheet Drawer)
  const [matters, setMatters] = useState<AdvocateMatter[]>(INITIAL_MATTERS);
  const [matterFilter, setMatterFilter] = useState<'ALL' | MatterStage>('ALL');
  const [matterSearch, setMatterSearch] = useState('');
  const [selectedMatterId, setSelectedMatterId] = useState<string | null>(null);
  const [newMatterOpen, setNewMatterOpen] = useState(false);
  const [newMatterTitle, setNewMatterTitle] = useState('');
  const [newMatterClient, setNewMatterClient] = useState('');
  const [newMatterCategory, setNewMatterCategory] = useState('Property / Tenancy');
  const [newMatterNote, setNewMatterNote] = useState('');

  // Private Matter AI Workspace (Full User-Side AI Assistant parity + strict per-chat Private RAG)
  const [responseStyle, setResponseStyle] = useState<ResponseStyle>('DETAILED');
  const [aiConversations, setAiConversations] = useState<ChatConversation[]>(() => [
    {
      id: 'adv-conv-welcome',
      title: 'New Matter Chat',
      language: 'en',
      updatedAt: 'Now',
      pinned: false,
      documentIds: [],
      messages: [],
    },
  ]);
  const [activeAiConvId, setActiveAiConvId] = useState<string>('adv-conv-welcome');
  const [privateDocs, setPrivateDocs] = useState<PrivateRagDocument[]>([]);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [dragOverAi, setDragOverAi] = useState(false);
  const [aiDraft, setAiDraft] = useState('');
  const [aiAsking, setAiAsking] = useState(false);
  const [voiceAutoSend, setVoiceAutoSend] = useState(true);
  const [voiceModeOpen, setVoiceModeOpen] = useState(false);
  const [voiceGenderFilter, setVoiceGenderFilter] = useState<'all' | 'female' | 'male'>('all');
  const [inspectedCitation, setInspectedCitation] = useState<LegalCitation | null>(null);
  const [savedResearchOpen, setSavedResearchOpen] = useState(false);
  const [notifyPrefs, setNotifyPrefs] = useState({
    clientInquiries: true,
    documentProcessing: true,
    securityAlerts: true,
  });

  const fileInputRef = useRef<HTMLInputElement>(null);
  const aiEndRef = useRef<HTMLDivElement>(null);
  const aiAbortRef = useRef<boolean>(false);

  // Restore saved theme, palette, UI language & per-account private Matter AI chat history
  useEffect(() => {
    try {
      const savedTheme = window.localStorage.getItem(STORAGE_ADV_THEME);
      if (savedTheme === 'light' || savedTheme === 'dark') setTheme(savedTheme);
      const savedPalette = window.localStorage.getItem(STORAGE_ADV_PALETTE);
      if (
        savedPalette === 'bjork' ||
        savedPalette === 'mono' ||
        savedPalette === 'pastel' ||
        savedPalette === 'ocean' ||
        savedPalette === 'sage'
      ) {
        setPalette(savedPalette);
      }
      const savedLang = window.localStorage.getItem(STORAGE_ADV_LANG);
      if (savedLang === 'en' || savedLang === 'hi') setLang(savedLang);

      const chatKey = `inquirex_advocate_ai_chats_${authUser?.id || 'guest'}`;
      const rawChats = window.localStorage.getItem(chatKey);
      if (rawChats) {
        const parsed = JSON.parse(rawChats) as ChatConversation[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          const seenIds = new Set<string>();
          const realChats = parsed
            .filter((c) => c.messages.length > 0 || (c.documentIds?.length ?? 0) > 0)
            .map((conv, idx) => {
              let uniqueId = conv.id;
              if (!uniqueId || seenIds.has(uniqueId)) {
                uniqueId = `adv-conv-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
              }
              seenIds.add(uniqueId);
              if (Array.isArray(conv.documentIds)) return { ...conv, id: uniqueId };
              const citedDocIds = Array.from(
                new Set(
                  conv.messages
                    .flatMap((m) => m.citations ?? [])
                    .map((cit) => cit.documentId)
                    .filter((id): id is string => Boolean(id)),
                ),
              );
              return { ...conv, id: uniqueId, documentIds: citedDocIds };
            });

          const freshDraft: ChatConversation = {
            id: `adv-conv-draft-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            title: 'New Matter Chat',
            language: 'en',
            updatedAt: 'Now',
            pinned: false,
            documentIds: [],
            messages: [],
          };
          setAiConversations([freshDraft, ...realChats]);
          setActiveAiConvId(freshDraft.id);
        }
      }
    } catch {
      // ignore storage errors
    }
  }, [authUser?.id]);

  // Persist ONLY non-empty Matter AI chats locally per advocate account
  useEffect(() => {
    try {
      const chatKey = `inquirex_advocate_ai_chats_${authUser?.id || 'guest'}`;
      const nonEmpty = aiConversations.filter(
        (c) => c.messages.length > 0 || (c.documentIds?.length ?? 0) > 0,
      );
      window.localStorage.setItem(chatKey, JSON.stringify(nonEmpty.slice(0, 40)));
    } catch {
      // ignore quota errors
    }
  }, [aiConversations, authUser?.id]);

  const toast = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-2), { id, text }]);
    window.setTimeout(() => setToasts((prev) => prev.filter((x) => x.id !== id)), 3000);
  }, []);

  const updateTheme = (next: AppBlockTheme) => {
    setTheme(next);
    try {
      window.localStorage.setItem(STORAGE_ADV_THEME, next);
    } catch {
      // ignore
    }
  };

  const updatePalette = (next: BjorkPalette) => {
    setPalette(next);
    try {
      window.localStorage.setItem(STORAGE_ADV_PALETTE, next);
    } catch {
      // ignore
    }
  };

  const updateLang = useCallback((next: AppLang) => {
    setLang(next);
    try {
      window.localStorage.setItem(STORAGE_ADV_LANG, next);
      document.documentElement.lang = next;
    } catch {
      // ignore
    }
  }, []);

  // Load live Neon profile, conversations & advocate's own private RAG documents
  useEffect(() => {
    if (!authUser) return;
    advocateSelfApi
      .me()
      .then((p) => {
        setOwnProfile(p);
        setProfileDisplayName(p.publicDisplayName);
        setProfileBio(p.professionalBio || '');
        setProfileCity(p.officeCity || '');
        if (p.practiceAreas.length > 0) setProfileAreas(p.practiceAreas.join(', '));
      })
      .catch(() => {});

    conversationsApi
      .list()
      .then((list) => setClientConvs(list))
      .catch(() => {});

    ragApi
      .listDocuments()
      .then((docs) => {
        setPrivateDocs(docs);
      })
      .catch(() => {});
  }, [authUser]);

  // Keep conversation list & unread count live even when viewing another tab
  useEffect(() => {
    if (!authUser) return;
    const socket = connectInquireSocket();
    const refresh = () => {
      conversationsApi
        .list()
        .then((list) => setClientConvs(list))
        .catch(() => {});
    };
    socket.on('chat:message', refresh);
    socket.on('call:incoming', refresh);
    return () => {
      socket.off('chat:message', refresh);
      socket.off('call:incoming', refresh);
    };
  }, [authUser]);

  const handleSignOut = async () => {
    try {
      await authApi.logout();
    } catch {
      // ignore
    } finally {
      clearAuthGuardCache();
      router.replace('/advocate/login');
    }
  };

  const activeAiConv =
    aiConversations.find((c) => c.id === activeAiConvId) ?? aiConversations[0];

  // STRICT PER-CHAT PRIVACY: Only documents uploaded/attached to THIS specific chat are visible or queried!
  const activeChatDocIds = useMemo(
    () => activeAiConv?.documentIds ?? [],
    [activeAiConv],
  );
  const activeChatDocs = useMemo(
    () => privateDocs.filter((d) => activeChatDocIds.includes(d.id)),
    [privateDocs, activeChatDocIds],
  );

  const savedAiMessages = useMemo(
    () =>
      aiConversations.flatMap((c) =>
        c.messages
          .filter((m) => m.role === 'assistant' && m.saved)
          .map((m) => ({ convTitle: c.title, message: m })),
      ),
    [aiConversations],
  );

  const isEmptyAiDraft = (c: ChatConversation) =>
    c.messages.length === 0 && (c.documentIds?.length ?? 0) === 0;

  const aiConversationsRef = useRef<ChatConversation[]>(aiConversations);
  useEffect(() => {
    aiConversationsRef.current = aiConversations;
  }, [aiConversations]);

  const createNewMatterChat = useCallback(() => {
    const existingEmpty = aiConversationsRef.current.find(isEmptyAiDraft);
    if (existingEmpty) {
      setActiveAiConvId(existingEmpty.id);
      setSelectedDocIds([]);
      setAiDraft('');
      setView('ai');
      return;
    }
    const id = `adv-conv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const fresh: ChatConversation = {
      id,
      title: lang === 'hi' ? 'नई मैटर चैट' : 'New Matter Chat',
      language: lang,
      updatedAt: 'Now',
      pinned: false,
      documentIds: [],
      messages: [],
    };
    setAiConversations((prev) => [fresh, ...prev]);
    setSelectedDocIds([]);
    setAiDraft('');
    setActiveAiConvId(id);
    setView('ai');
  }, [lang]);

  const togglePinAiConv = (id: string) => {
    setAiConversations((prev) =>
      prev.map((c) => (c.id === id ? { ...c, pinned: !c.pinned } : c)),
    );
  };

  const deleteAiConv = (id: string) => {
    const target = aiConversations.find((c) => c.id === id);
    // Permanently purge orphaned private documents that belonged ONLY to this deleted chat
    const otherDocIds = new Set(
      aiConversations.filter((c) => c.id !== id).flatMap((c) => c.documentIds ?? []),
    );
    const orphanDocIds = (target?.documentIds ?? []).filter((docId) => !otherDocIds.has(docId));
    if (orphanDocIds.length > 0 && authUser) {
      for (const docId of orphanDocIds) {
        void ragApi.deleteDocument(docId).catch(() => {});
      }
      setPrivateDocs((prev) => prev.filter((d) => !orphanDocIds.includes(d.id)));
      setSelectedDocIds((prev) => prev.filter((docId) => !orphanDocIds.includes(docId)));
    }

    setAiConversations((prev) => {
      const remaining = prev.filter((c) => c.id !== id);
      if (remaining.length === 0) {
        const fresh: ChatConversation = {
          id: `adv-conv-${Date.now()}`,
          title: lang === 'hi' ? 'नई मैटर चैट' : 'New Matter Chat',
          language: lang,
          updatedAt: 'Now',
          pinned: false,
          documentIds: [],
          messages: [],
        };
        setActiveAiConvId(fresh.id);
        return [fresh];
      }
      if (activeAiConvId === id) setActiveAiConvId(remaining[0].id);
      return remaining;
    });
    toast(
      orphanDocIds.length > 0
        ? `Deleted chat and permanently purged ${orphanDocIds.length} private file${orphanDocIds.length > 1 ? 's' : ''}`
        : 'Deleted Matter AI chat',
    );
  };

  const toggleSaveAiMessage = (convId: string, msgId: string) => {
    setAiConversations((prev) =>
      prev.map((c) =>
        c.id !== convId
          ? c
          : {
              ...c,
              messages: c.messages.map((m) => (m.id === msgId ? { ...m, saved: !m.saved } : m)),
            },
      ),
    );
    toast('Updated Saved Legal Research');
  };

  const setAiMessageFeedback = (
    convId: string,
    msgId: string,
    fb: 'HELPFUL' | 'NOT_HELPFUL' | 'REPORTED',
  ) => {
    setAiConversations((prev) =>
      prev.map((c) =>
        c.id !== convId
          ? c
          : {
              ...c,
              messages: c.messages.map((m) => (m.id === msgId ? { ...m, feedback: fb } : m)),
            },
      ),
    );
    toast('Thanks for your feedback');
  };

  const visibleAiConvs = useMemo(() => {
    const started = aiConversations.filter((c) => !isEmptyAiDraft(c));
    const q = sidebarSearch.trim().toLowerCase();
    if (!q) return started;
    return started.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.messages.some((m) => m.text.toLowerCase().includes(q)),
    );
  }, [aiConversations, sidebarSearch]);

  const pinnedAiConvs = useMemo(
    () => visibleAiConvs.filter((c) => c.pinned),
    [visibleAiConvs],
  );
  const recentAiConvs = useMemo(
    () => visibleAiConvs.filter((c) => !c.pinned),
    [visibleAiConvs],
  );

  const handleUploadFiles = async (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (!arr.length || uploadingFile || !activeAiConv || !authUser) return;
    const targetConvId = activeAiConv.id;
    setUploadingFile(true);
    try {
      const uploadedIds: string[] = [];
      for (const f of arr) {
        const doc = await ragApi.uploadDocument(f);
        uploadedIds.push(doc.id);
        setPrivateDocs((prev) => [doc, ...prev.filter((d) => d.id !== doc.id)]);
        toast(
          doc.status === 'INDEXED'
            ? `Privately indexed "${doc.fileName}" for this chat (${doc.chunkCount} chunks)`
            : `Uploaded "${doc.fileName}" (${doc.status})`,
        );
      }
      if (uploadedIds.length > 0) {
        setAiConversations((prev) =>
          prev.map((c) =>
            c.id === targetConvId
              ? {
                  ...c,
                  documentIds: Array.from(new Set([...uploadedIds, ...(c.documentIds ?? [])])),
                }
              : c,
          ),
        );
        setSelectedDocIds((prev) => Array.from(new Set([...uploadedIds, ...prev])));
      }
    } catch (err) {
      toast(err instanceof ApiClientError ? err.message : 'Upload failed.');
    } finally {
      setUploadingFile(false);
    }
  };

  const handleDeletePrivateDoc = async (docId: string, fileName?: string) => {
    try {
      await ragApi.deleteDocument(docId);
      setPrivateDocs((prev) => prev.filter((d) => d.id !== docId));
      setSelectedDocIds((prev) => prev.filter((id) => id !== docId));
      setAiConversations((prev) =>
        prev.map((c) => ({
          ...c,
          documentIds: (c.documentIds ?? []).filter((id) => id !== docId),
        })),
      );
      toast(
        fileName
          ? `Permanently deleted "${fileName}" from private vault`
          : 'Permanently deleted private file from vault',
      );
    } catch {
      toast('Could not remove file.');
    }
  };

  const detachDocFromActiveChat = (docId: string) => {
    if (!activeAiConv) return;
    const targetConvId = activeAiConv.id;
    setAiConversations((prev) =>
      prev.map((c) =>
        c.id === targetConvId
          ? { ...c, documentIds: (c.documentIds ?? []).filter((id) => id !== docId) }
          : c,
      ),
    );
    setSelectedDocIds((prev) => prev.filter((id) => id !== docId));
  };

  const toggleDocScope = (docId: string) => {
    setSelectedDocIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId],
    );
  };

  const handleAskMatterAi = async (
    rawText: string,
    attachedFiles: File[] = [],
    spokenLanguage?: 'en' | 'hi' | 'mixed',
  ): Promise<{ messageId: string; text: string; language?: 'en' | 'hi' | 'mixed' } | null> => {
    const trimmed = rawText.trim();
    if ((!trimmed && attachedFiles.length === 0) || !activeAiConv || aiAsking) return null;

    aiAbortRef.current = false;
    const convId = activeAiConv.id;
    const nowLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    const newlyUploadedDocs: PrivateRagDocument[] = [];
    if (attachedFiles.length > 0 && authUser) {
      setUploadingFile(true);
      try {
        for (const f of attachedFiles) {
          const doc = await ragApi.uploadDocument(f);
          newlyUploadedDocs.push(doc);
          setPrivateDocs((prev) => [doc, ...prev.filter((d) => d.id !== doc.id)]);
        }
        toast(
          `Attached ${newlyUploadedDocs.length} private file${newlyUploadedDocs.length > 1 ? 's' : ''} strictly to this chat`,
        );
      } catch (err) {
        toast(err instanceof ApiClientError ? err.message : 'File upload failed.');
        setUploadingFile(false);
        return null;
      } finally {
        setUploadingFile(false);
      }
    }

    const question =
      trimmed ||
      (lang === 'hi'
        ? 'इस अपलोड किए गए दस्तावेज़ का सारांश बताएं और मुख्य तिथियाँ, राशियाँ और शर्तें निकालें।'
        : 'Summarize this uploaded matter document and extract key dates, obligations, amounts, and clauses.');

    // STRICT PER-CHAT ISOLATION: Only documents attached to THIS chat (activeAiConv) are ever queried!
    const chatDocIdsAfterUpload = Array.from(
      new Set([...newlyUploadedDocs.map((d) => d.id), ...(activeAiConv.documentIds ?? [])]),
    );
    const focusedWithinThisChat = selectedDocIds.filter((id) =>
      chatDocIdsAfterUpload.includes(id),
    );
    const effectiveDocIdsForThisChat =
      newlyUploadedDocs.length > 0
        ? Array.from(new Set([...newlyUploadedDocs.map((d) => d.id), ...chatDocIdsAfterUpload]))
        : focusedWithinThisChat.length > 0
          ? focusedWithinThisChat
          : chatDocIdsAfterUpload;

    const detectedInputLang: 'en' | 'hi' =
      spokenLanguage === 'hi' || spokenLanguage === 'mixed'
        ? 'hi'
        : spokenLanguage === 'en'
          ? 'en'
          : /[\u0900-\u097F]/.test(question)
            ? 'hi'
            : 'en';

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: question,
      language: detectedInputLang,
      timestamp: nowLabel,
    };

    setAiConversations((prev) =>
      prev.map((c) =>
        c.id === convId
          ? {
              ...c,
              title: c.messages.length === 0 ? question.slice(0, 44) : c.title,
              updatedAt: nowLabel,
              documentIds: chatDocIdsAfterUpload,
              messages: [...c.messages, userMsg],
            }
          : c,
      ),
    );
    setAiDraft('');
    window.setTimeout(() => {
      aiEndRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' });
    }, 30);

    if (authUser) {
      setAiAsking(true);
      try {
        const apiStyle: 'SIMPLE' | 'STANDARD' | 'DETAILED' =
          responseStyle === 'DETAILED'
            ? 'DETAILED'
            : responseStyle === 'STEP_BY_STEP'
              ? 'STANDARD'
              : 'SIMPLE';

        const ragRes = await ragApi.chat({
          message: question,
          language: spokenLanguage ?? 'auto',
          responseStyle: apiStyle,
          documentIds: effectiveDocIdsForThisChat,
        });

        if (aiAbortRef.current) return null;

        const botMsg: ChatMessage = {
          id: `a-${Date.now() + 1}`,
          role: 'assistant',
          text: ragRes.text,
          language: ragRes.language,
          status: ragRes.grounded ? 'ANSWERED' : 'INSUFFICIENT_EVIDENCE',
          citations: ragRes.citations,
          limitations: ragRes.disclaimer,
          timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        };

        setAiConversations((prev) =>
          prev.map((c) => (c.id === convId ? { ...c, messages: [...c.messages, botMsg] } : c)),
        );
        return { messageId: botMsg.id, text: botMsg.text, language: botMsg.language };
      } catch (err) {
        if (!aiAbortRef.current) {
          if (effectiveDocIdsForThisChat.length > 0) {
            toast(
              err instanceof ApiClientError
                ? err.message
                : 'Unable to query your private RAG vault.',
            );
            return null;
          }
        } else {
          return null;
        }
      } finally {
        setAiAsking(false);
        window.setTimeout(() => {
          aiEndRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' });
        }, 40);
      }
    }

    const reply = buildPreviewAssistantReply(question, detectedInputLang, responseStyle);
    const botMsg: ChatMessage = {
      id: `a-${Date.now() + 1}`,
      role: 'assistant',
      ...reply,
      timestamp: nowLabel,
    };
    setAiConversations((prev) =>
      prev.map((c) => (c.id === convId ? { ...c, messages: [...c.messages, botMsg] } : c)),
    );
    return { messageId: botMsg.id, text: botMsg.text, language: botMsg.language };
  };

  const handleStopGenerating = () => {
    aiAbortRef.current = true;
    setAiAsking(false);
    toast('Stopped response');
  };

  const voice = useVoiceInput({
    language: lang,
    useAutoStt: Boolean(authUser),
    onTranscriptChange: (spoken) => setAiDraft(spoken),
    onFinalTranscript: (spoken, detectedLang) => {
      if (voiceAutoSend && spoken.trim()) {
        void handleAskMatterAi(spoken, [], detectedLang);
      }
    },
    onError: (msg) => toast(msg),
  });

  const tts = useSarvamTts(Boolean(authUser));

  // Automatically stop TTS audio when switching Matter AI chats or changing views
  useEffect(() => {
    tts.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeAiConvId, view]);

  const renderInlineBold = (line: string) => {
    const parts = line.split(/(\*\*[^*]+\*\*)/g);
    return parts.map((part, idx) =>
      part.startsWith('**') && part.endsWith('**') ? (
        <strong key={idx} className="font-semibold text-[color:var(--bjork-text)]">
          {part.slice(2, -2)}
        </strong>
      ) : (
        <span key={idx}>{part}</span>
      ),
    );
  };

  const renderProminentAnswer = (rawText: string) => {
    const blocks = rawText
      .split(/\n{2,}/)
      .map((b) => b.trim())
      .filter(Boolean);
    return (
      <div className="space-y-3 text-[15.5px] leading-[1.75] text-[color:var(--bjork-text)]">
        {blocks.map((block, bIdx) => {
          const lines = block
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean);
          const allBullets = lines.every((l) => /^[-•*]\s+/.test(l));
          const allNumbered = lines.every((l) => /^\d+\.\s+/.test(l));

          if (allBullets) {
            return (
              <ul
                key={bIdx}
                className="list-disc space-y-2 pl-5 marker:text-[color:var(--bjork-text-soft)]"
              >
                {lines.map((l, i) => (
                  <li key={i} className="pl-0.5">
                    {renderInlineBold(l.replace(/^[-•*]\s+/, ''))}
                  </li>
                ))}
              </ul>
            );
          }

          if (allNumbered) {
            return (
              <ol
                key={bIdx}
                className="list-decimal space-y-2 pl-5 marker:font-medium marker:text-[color:var(--bjork-text-muted)]"
              >
                {lines.map((l, i) => (
                  <li key={i} className="pl-0.5">
                    {renderInlineBold(l.replace(/^\d+\.\s+/, ''))}
                  </li>
                ))}
              </ol>
            );
          }

          return (
            <p key={bIdx} className="whitespace-pre-wrap">
              {lines.map((l, i) => (
                <span key={i}>
                  {renderInlineBold(l.replace(/^#{1,3}\s+/, ''))}
                  {i < lines.length - 1 ? <br /> : null}
                </span>
              ))}
            </p>
          );
        })}
      </div>
    );
  };

  const handleCreateMatter = (e: FormEvent) => {
    e.preventDefault();
    if (!newMatterTitle.trim()) return;
    const created: AdvocateMatter = {
      id: `m-${Date.now()}`,
      referenceCode: `IX-M-${105 + matters.length}`,
      title: newMatterTitle.trim(),
      client: newMatterClient.trim() || 'Private Client',
      city: profileCity || 'India',
      category: newMatterCategory,
      stage: 'INTAKE',
      updatedAt: 'Just now',
      docs: [],
      privateNote: newMatterNote.trim() || 'Confidential advocate strategy notes.',
    };
    setMatters((prev) => [created, ...prev]);
    setNewMatterTitle('');
    setNewMatterClient('');
    setNewMatterNote('');
    setNewMatterOpen(false);
    toast(`Created matter ${created.referenceCode}`);
  };

  const handleAdvanceMatter = (matterId: string) => {
    setMatters((prev) =>
      prev.map((m) => {
        if (m.id !== matterId) return m;
        const next = MATTER_FLOW[MATTER_FLOW.indexOf(m.stage) + 1];
        if (!next) return m;
        toast(`Moved ${m.referenceCode} to ${MATTER_STAGE_LABEL[next]}`);
        return { ...m, stage: next, updatedAt: 'Just now' };
      }),
    );
  };

  const verificationStatus =
    ownProfile?.verificationStatus || authUser?.advocateVerificationStatus || 'NOT_SUBMITTED';
  const isVerified = verificationStatus === 'VERIFIED_FOR_PLATFORM_PROFILE';
  const unreadCount = clientConvs.reduce((acc, c) => acc + c.unreadCount, 0);
  const openMattersCount = matters.filter((m) => m.stage !== 'RESOLVED').length;

  const practiceAreasList = useMemo(
    () =>
      profileAreas
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    [profileAreas],
  );

  const profileScore = useMemo(() => {
    let score = 46;
    if (profileDisplayName.trim().length >= 3) score += 10;
    if (profileBio.trim().length >= 20) score += 10;
    if (profileCity.trim().length >= 2) score += 8;
    if (practiceAreasList.length >= 2) score += 6;
    if (isVerified) score += 20;
    else if (
      verificationStatus === 'SUBMITTED_PENDING_REVIEW' ||
      verificationStatus === 'UNDER_REVIEW'
    ) {
      score += 10;
    }
    return Math.min(100, score);
  }, [
    isVerified,
    practiceAreasList.length,
    profileBio,
    profileCity,
    profileDisplayName,
    verificationStatus,
  ]);

  const filteredMatters = useMemo(() => {
    const q = matterSearch.trim().toLowerCase();
    return matters.filter(
      (m) =>
        (matterFilter === 'ALL' || m.stage === matterFilter) &&
        (!q ||
          `${m.referenceCode} ${m.title} ${m.client} ${m.category}`.toLowerCase().includes(q)),
    );
  }, [matterFilter, matterSearch, matters]);

  const selectedMatter = matters.find((m) => m.id === selectedMatterId) ?? null;

  // Sidebar navigation (clean, matching User Portal: Profile & Settings live in bottom-left Profile menu)
  const pinnedNav: DashboardNavItem[] = [
    {
      id: 'overview',
      label: lang === 'hi' ? 'प्रैक्टिस डैशबोर्ड' : 'Practice Dashboard',
      icon: LayoutDashboard,
    },
    {
      id: 'ai',
      label: lang === 'hi' ? 'नई मैटर AI चैट' : 'New Matter AI',
      icon: SquarePen,
      onClick: () => {
        createNewMatterChat();
      },
    },
  ];

  const mainNav: DashboardNavGroup[] = [
    {
      items: [
        {
          id: 'messages',
          label: lang === 'hi' ? 'संदेश और कॉल' : 'Messages & Calls',
          icon: MessageSquare,
          badge:
            unreadCount > 0
              ? String(unreadCount)
              : clientConvs.length > 0
                ? String(clientConvs.length)
                : undefined,
        },
        {
          id: 'matters',
          label: lang === 'hi' ? 'क्लाइंट मामले' : 'Client Matters',
          icon: FolderKanban,
          badge: String(openMattersCount),
        },
      ],
    },
  ];

  const renderSidebarAiChatRow = (conv: ChatConversation) => {
    const isActive = view === 'ai' && conv.id === activeAiConv?.id;
    const chatFileCount = conv.documentIds?.length ?? 0;
    return (
      <div
        key={conv.id}
        className={`group relative flex items-center gap-1 rounded-[10px] px-3 py-1.5 text-[12.5px] transition-colors ${
          isActive
            ? 'bg-[var(--bjork-accent-soft)] font-semibold text-[color:var(--bjork-text)] ring-1 ring-inset ring-[color:var(--bjork-accent-muted)]'
            : 'bg-transparent text-[color:var(--bjork-text-muted)] hover:bg-[var(--bjork-surface-hover)] hover:text-[color:var(--bjork-text)]'
        }`}
      >
        {isActive && (
          <span
            aria-hidden="true"
            className="absolute bottom-1.5 left-0 top-1.5 w-[3px] rounded-r-full bg-[var(--bjork-accent)]"
          />
        )}
        <button
          type="button"
          onClick={() => {
            setActiveAiConvId(conv.id);
            setSelectedDocIds([]);
            setView('ai');
          }}
          className="flex min-w-0 flex-1 items-center gap-1.5 py-0.5 text-left"
          title={
            chatFileCount > 0
              ? `${conv.title} · ${chatFileCount} private file${chatFileCount > 1 ? 's' : ''} locked to this chat`
              : conv.title
          }
        >
          {chatFileCount > 0 && (
            <Lock size={11} className="shrink-0 text-[color:var(--blk-accent-ink)]" />
          )}
          <span className="truncate">{conv.title}</span>
        </button>
        <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <button
            type="button"
            onClick={() => togglePinAiConv(conv.id)}
            aria-label={conv.pinned ? t.sidebar.unpinChat : t.sidebar.pinChat}
            title={conv.pinned ? t.sidebar.unpinChat : t.sidebar.pinChat}
            className={`rounded-md p-1 hover:bg-[var(--bjork-surface)] ${
              conv.pinned
                ? 'text-[color:var(--blk-accent-ink)]'
                : 'text-[color:var(--bjork-text-soft)]'
            }`}
          >
            <Pin size={12} className={conv.pinned ? 'fill-current' : ''} />
          </button>
          <button
            type="button"
            onClick={() => deleteAiConv(conv.id)}
            aria-label={`${t.sidebar.deleteChat}: ${conv.title}`}
            title={t.sidebar.deleteChat}
            className="rounded-md p-1 text-[color:var(--bjork-text-soft)] hover:bg-[var(--bjork-surface)] hover:text-[color:var(--blk-error)]"
          >
            <Trash2 size={12} />
          </button>
        </div>
      </div>
    );
  };

  const sidebarScrollContent = (
    <div className="mt-2 space-y-4">
      {/* PINNED MATTER AI CHATS */}
      {pinnedAiConvs.length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setPinnedExpanded((v) => !v)}
            className="mb-1 flex w-full items-center gap-1 px-2.5 text-[11.5px] font-medium text-[color:var(--bjork-text-soft)] hover:text-[color:var(--bjork-text-medium)]"
          >
            <span>{t.sidebar.pinned}</span>
            {pinnedExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </button>
          {pinnedExpanded && (
            <div className="space-y-0.5">{pinnedAiConvs.map(renderSidebarAiChatRow)}</div>
          )}
        </div>
      )}

      {/* PRIVATE CHAT FILES (STRICTLY SCOPED TO THE ACTIVE MATTER AI CHAT ONLY) */}
      <div>
        <div className="mb-1 flex items-center justify-between px-2.5">
          <button
            type="button"
            onClick={() => setVaultExpanded((v) => !v)}
            className="flex items-center gap-1 text-[11.5px] font-medium text-[color:var(--bjork-text-soft)] hover:text-[color:var(--bjork-text-medium)]"
          >
            <Lock size={11} aria-hidden="true" />
            <span>{lang === 'hi' ? 'इस चैट की निजी फ़ाइलें' : 'Chat Files (Private)'}</span>
            {activeChatDocs.length > 0 && (
              <span className="font-mono text-[10.5px]">({activeChatDocs.length})</span>
            )}
            {vaultExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </button>
          <button
            type="button"
            disabled={uploadingFile}
            onClick={() => {
              setView('ai');
              fileInputRef.current?.click();
            }}
            title={t.sidebar.uploadToChat}
            aria-label={t.sidebar.uploadToChat}
            className="rounded-md p-1 text-[color:var(--bjork-text-soft)] hover:bg-[var(--bjork-surface-hover)] hover:text-[color:var(--bjork-text)]"
          >
            <Plus size={13} />
          </button>
        </div>

        {vaultExpanded &&
          (activeChatDocs.length === 0 ? (
            <p className="px-2.5 py-1 text-[11.5px] text-[color:var(--bjork-text-soft)]">
              {t.sidebar.noFilesInChat}
            </p>
          ) : (
            <div className="space-y-0.5">
              {activeChatDocs.map((doc) => {
                const checked = selectedDocIds.includes(doc.id);
                const isImg = doc.mimeType.startsWith('image/');
                return (
                  <div
                    key={doc.id}
                    className={`group flex items-center gap-1.5 rounded-[9px] px-2.5 py-1.5 text-[12px] transition-colors ${
                      checked
                        ? 'bg-[var(--bjork-accent-soft)] text-[color:var(--blk-accent-ink)]'
                        : 'text-[color:var(--bjork-text-medium)] hover:bg-[var(--bjork-surface-hover)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        toggleDocScope(doc.id);
                        setView('ai');
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      title={`${doc.fileName} (${doc.chunkCount} chunks · Private & isolated strictly to this chat)`}
                    >
                      {isImg ? (
                        <ImageIcon size={12.5} className="shrink-0 opacity-75" />
                      ) : (
                        <FileText size={12.5} className="shrink-0 opacity-75" />
                      )}
                      <span className="truncate">{doc.fileName}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeletePrivateDoc(doc.id, doc.fileName)}
                      aria-label={`Delete ${doc.fileName}`}
                      title="Permanently delete from private vault"
                      className="rounded p-1 opacity-0 transition-opacity hover:text-[color:var(--blk-error)] group-hover:opacity-100"
                    >
                      <Trash2 size={11.5} />
                    </button>
                  </div>
                );
              })}
            </div>
          ))}
      </div>

      {/* RECENT MATTER AI CHATS */}
      <div>
        <div className="mb-1 flex items-center justify-between px-2.5">
          <button
            type="button"
            onClick={() => setAiRecentsExpanded((v) => !v)}
            className="flex items-center gap-1 text-[11.5px] font-medium text-[color:var(--bjork-text-soft)] hover:text-[color:var(--bjork-text-medium)]"
          >
            <span>{lang === 'hi' ? 'हाल की मैटर AI चैट' : 'Matter AI Chats'}</span>
            {aiRecentsExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </button>
          <button
            type="button"
            onClick={createNewMatterChat}
            title={t.sidebar.startNewChat}
            aria-label={t.sidebar.startNewChat}
            className="rounded-md p-1 text-[color:var(--bjork-text-soft)] hover:bg-[var(--bjork-surface-hover)] hover:text-[color:var(--bjork-text)]"
          >
            <SquarePen size={12} />
          </button>
        </div>

        {aiRecentsExpanded && (
          <div className="space-y-0.5">
            {recentAiConvs.length === 0 ? (
              <p className="px-2.5 py-1 text-[11.5px] text-[color:var(--bjork-text-soft)]">
                {sidebarSearch.trim() ? t.sidebar.noMatchingChats : t.sidebar.noChatsYet}
              </p>
            ) : (
              recentAiConvs.map(renderSidebarAiChatRow)
            )}
          </div>
        )}
      </div>
    </div>
  );

  const headerRight = (
    <div className="flex items-center gap-1.5">
      <BlockButton
        variant="secondary"
        size="sm"
        className="min-w-[82px] justify-center"
        onClick={() => {
          const next = lang === 'en' ? 'hi' : 'en';
          updateLang(next);
          toast(next === 'hi' ? 'भाषा हिन्दी में बदली गई' : 'Language switched to English');
        }}
      >
        <Languages aria-hidden="true" />
        <span>{lang === 'en' ? 'हिन्दी' : 'English'}</span>
      </BlockButton>

      <button
        type="button"
        onClick={() => setView('verification')}
        className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] px-3 text-[12px] font-medium text-[color:var(--bjork-text-medium)] transition-colors hover:bg-[var(--bjork-surface-hover)] hover:text-[color:var(--bjork-text)]"
      >
        <ShieldCheck
          size={13.5}
          className={
            isVerified ? 'text-[color:var(--blk-success)]' : 'text-[color:var(--blk-accent-ink)]'
          }
        />
        <span className="hidden sm:inline">
          {isVerified ? 'Bar Verified' : 'Verify Enrollment'}
        </span>
      </button>
    </div>
  );

  const isFullBleed = view === 'messages' || view === 'ai';

  return (
    <MotionConfig reducedMotion="user">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="hidden"
        accept=".pdf,.docx,.txt,.md,.csv,.json,.png,.jpg,.jpeg,.webp,.bmp"
        onChange={(e) => {
          if (e.target.files?.length) {
            setView('ai');
            void handleUploadFiles(e.target.files);
          }
          e.target.value = '';
        }}
      />

      <AppDashboardShell
        workspace={{ name: 'Inquire-X', plan: 'Advocate Workspace' }}
        user={{
          name: profileDisplayName,
          email: authUser?.email || 'advocate@inquirex.local',
        }}
        lang={lang}
        pinnedNav={pinnedNav}
        nav={mainNav}
        sidebarScrollContent={sidebarScrollContent}
        activeId={view}
        onNavigate={(id) => setView(id as AdvocateView)}
        theme={theme}
        onToggleTheme={() => updateTheme(theme === 'dark' ? 'light' : 'dark')}
        palette={palette}
        sidebarSearchQuery={sidebarSearch}
        onSidebarSearchChange={setSidebarSearch}
        sidebarSearchPlaceholder={lang === 'hi' ? 'मैटर AI चैट खोजें…' : 'Search Matter AI chats…'}
        headerRight={headerRight}
        onSignOut={() => void handleSignOut()}
        onAccountClick={() => setView('verification')}
        onOpenSettings={() => setView('settings')}
        onOpenAppearance={() => setView('appearance')}
        onOpenHelp={() => setView('verification')}
      >
        <motion.div
          key={view}
          initial={reduce ? false : { opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16, ease: EXPO }}
          className={
            isFullBleed
              ? 'flex h-full flex-col'
              : 'mx-auto flex w-full max-w-[1320px] flex-col gap-5 px-4 pb-10 pt-5 md:px-6 md:pt-6'
          }
        >
          {/* ==================== 1. FULL-BLEED CLIENT MESSAGES & CALLS ==================== */}
          {view === 'messages' && authUser && (
            <LiveAdvocateMessagesWorkspace
              authUser={authUser}
              onConversationsChange={setClientConvs}
              onStartOutgoingCall={(call) => setOutgoingCall(call)}
              onToast={toast}
            />
          )}

          {/* ==================== 2. FULL-CANVAS PRIVATE MATTER AI (100% USER-SIDE FEATURE PARITY + STRICT PER-CHAT PRIVATE RAG) ==================== */}
          {view === 'ai' && (
            <section
              aria-label="Private Matter AI Workspace"
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverAi(true);
              }}
              onDragLeave={() => setDragOverAi(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOverAi(false);
                if (e.dataTransfer.files?.length) {
                  void handleUploadFiles(e.dataTransfer.files);
                }
              }}
              className={`relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--bjork-bg)] ${
                dragOverAi ? 'ring-2 ring-inset ring-[color:var(--bjork-accent)]' : ''
              }`}
            >
              {dragOverAi && (
                <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center bg-[var(--bjork-bg)]/85 backdrop-blur-sm">
                  <div className="rounded-2xl border-2 border-dashed border-[color:var(--bjork-accent)] bg-[var(--bjork-surface)] px-8 py-6 text-center shadow-lg">
                    <Paperclip className="mx-auto size-8 text-[color:var(--bjork-accent)]" />
                    <p className="mt-2 text-sm font-semibold">
                      {lang === 'hi'
                        ? 'केवल इस निजी चैट के लिए फ़ाइलें यहाँ छोड़ें'
                        : 'Drop confidential matter files — locked privately to this chat only'}
                    </p>
                  </div>
                </div>
              )}

              {/* Floating compact top bar (zero extra layout height, matching User side!) */}
              <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center justify-between gap-2 bg-gradient-to-b from-[var(--bjork-bg)] via-[var(--bjork-bg)]/75 to-transparent px-3 pb-4 pt-2.5 sm:px-5">
                <div className="pointer-events-auto flex items-center gap-1.5">
                  <span
                    title={
                      activeChatDocs.length > 0
                        ? 'Private RAG strictly scoped to this chat and your Advocate account — zero leakage to other chats or users.'
                        : 'Upload a confidential contract, notice, PDF, DOCX, TXT, or photo to lock private RAG to this chat.'
                    }
                    className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)]/90 px-3 py-1 text-[11.5px] font-medium text-[color:var(--bjork-text-muted)] backdrop-blur-md"
                  >
                    <Lock size={12} className="text-[color:var(--blk-accent-ink)]" />
                    <span>
                      {activeChatDocs.length > 0
                        ? lang === 'hi'
                          ? `निजी मैटर RAG · ${activeChatDocs.length} फ़ाइल (केवल यह चैट)`
                          : `Private Matter RAG · ${activeChatDocs.length} file${activeChatDocs.length === 1 ? '' : 's'} (This chat only)`
                        : lang === 'hi'
                          ? 'निजी मैटर AI · फ़ाइल जोड़ें'
                          : 'Private Matter AI'}
                    </span>
                  </span>

                  {savedAiMessages.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setSavedResearchOpen(true)}
                      className="inline-flex items-center gap-1 rounded-full border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)]/90 px-2.5 py-1 text-[11.5px] font-medium text-[color:var(--bjork-text-muted)] backdrop-blur-md transition-colors hover:bg-[var(--bjork-surface-hover)] hover:text-[color:var(--bjork-text)]"
                    >
                      <BookmarkCheck size={12} className="text-[color:var(--blk-accent-ink)]" />
                      <span>
                        {lang === 'hi' ? 'सहेजे गए' : 'Saved'} ({savedAiMessages.length})
                      </span>
                    </button>
                  )}
                </div>

                <div className="pointer-events-auto rounded-full border border-[color:var(--bjork-border)] bg-[var(--bjork-surface-muted)]/90 p-0.5 shadow-[var(--bjork-shadow-soft)] backdrop-blur-md">
                  <Segmented<ResponseStyle>
                    compact
                    label="Response style"
                    value={responseStyle}
                    onChange={setResponseStyle}
                    items={[
                      { id: 'SIMPLE', label: t.chat.styleSimple },
                      { id: 'DETAILED', label: t.chat.styleDetailed },
                      { id: 'STEP_BY_STEP', label: t.chat.styleSteps },
                    ]}
                  />
                </div>
              </div>

              {/* Open Canvas Messages Feed (Exact User-Side Full-Canvas Experience) */}
              <div className="bjork-scroll flex-1 overflow-y-auto scroll-pt-14 px-4 pb-6 pt-12 sm:px-6 xl:pt-9">
                {activeAiConv && activeAiConv.messages.length === 0 ? (
                  <div className="mx-auto flex h-full max-w-2xl flex-col items-center justify-center py-8 text-center">
                    <div className="mx-auto mb-5 grid size-11 place-items-center rounded-2xl border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] shadow-[var(--bjork-shadow-soft)]">
                      <Scale className="size-5 text-[color:var(--blk-accent-ink)]" />
                    </div>
                    <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                      {lang === 'hi' ? 'अधिवक्ता मैटर AI' : 'Advocate Matter AI'}
                    </h2>
                    <p className="mt-2 max-w-md text-[13.5px] text-[color:var(--bjork-text-muted)]">
                      {lang === 'hi'
                        ? 'गोपनीय क्लाइंट अनुबंध, नोटिस, PDF, DOCX या फ़ोटो अपलोड करें — प्रत्येक दस्तावेज़ केवल उसी निजी चैट में RAG के लिए सुरक्षित रहता है।'
                        : 'Upload confidential contracts, notices, PDFs, DOCX, TXT, or photos — every document stays strictly private and isolated to this chat’s RAG vault.'}
                    </p>

                    <div className="mt-7 flex flex-wrap justify-center gap-2">
                      {ADVOCATE_AI_STARTERS[lang].map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setAiDraft(item.prompt)}
                          className="rounded-full border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] px-4 py-2 text-left text-[12.5px] text-[color:var(--bjork-text-medium)] transition-colors hover:bg-[var(--bjork-surface-hover)] hover:text-[color:var(--bjork-text)]"
                        >
                          {item.prompt}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="mx-auto max-w-3xl space-y-7 pb-4">
                    {activeAiConv?.messages.map((msg) => (
                      <div
                        key={msg.id}
                        className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                      >
                        {msg.role === 'user' ? (
                          <div className="max-w-[80%] rounded-3xl bg-[var(--bjork-surface-active)] px-4 py-2.5 text-[15px] leading-relaxed text-[color:var(--bjork-text)]">
                            <p className="whitespace-pre-wrap">{msg.text}</p>
                          </div>
                        ) : (
                          <div className="w-full space-y-2.5">
                            <div className="flex items-start gap-3">
                              <span className="mt-1 grid size-6 shrink-0 place-items-center rounded-full bg-[var(--bjork-accent-soft)] text-[color:var(--blk-accent-ink)]">
                                <Scale size={12} aria-hidden="true" />
                              </span>
                              <div className="min-w-0 flex-1 space-y-2.5">
                                {msg.citations && msg.citations.length > 0 && (
                                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bjork-accent-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[color:var(--blk-accent-ink)]">
                                    {msg.citations.every((c) => c.documentType === 'KNOWLEDGE_BASE') ? (
                                      <Scale size={10.5} />
                                    ) : (
                                      <Lock size={10.5} />
                                    )}
                                    <span>
                                      {msg.citations.every((c) => c.documentType === 'KNOWLEDGE_BASE')
                                        ? 'Knowledge Base RAG'
                                        : 'Private Matter RAG'}{' '}
                                      · {msg.citations.length} cited source
                                      {msg.citations.length > 1 ? 's' : ''}
                                    </span>
                                  </span>
                                )}

                                {renderProminentAnswer(msg.text)}

                                {/* Complete Per-Message Action Bar (TTS + Language Override + Copy + Save + Feedback + Source Inspector) */}
                                <div className="flex flex-wrap items-center gap-0.5 pt-1 opacity-80 transition-opacity hover:opacity-100">
                                  {tts.prefs.enabled &&
                                    (() => {
                                      const isThisMsg = tts.activeMessageId === msg.id;
                                      const isLoading = isThisMsg && tts.status === 'loading';
                                      const isPlaying = isThisMsg && tts.status === 'playing';
                                      const isPaused = isThisMsg && tts.status === 'paused';
                                      const isError = isThisMsg && tts.status === 'error';

                                      return (
                                        <div className="flex flex-wrap items-center gap-0.5">
                                          {isLoading ? (
                                            <>
                                              <BlockButton variant="ghost" size="sm" disabled>
                                                <Loader2 className="animate-spin" />
                                                <span>{t.chat.generating}</span>
                                              </BlockButton>
                                              <IconButton
                                                label={t.chat.stop}
                                                size="sm"
                                                onClick={tts.stop}
                                              >
                                                <Square />
                                              </IconButton>
                                            </>
                                          ) : isPlaying ? (
                                            <>
                                              <BlockButton
                                                variant="ghost"
                                                size="sm"
                                                onClick={tts.pause}
                                              >
                                                <Pause />
                                                <span>{t.chat.pause}</span>
                                              </BlockButton>
                                              <BlockButton
                                                variant="ghost"
                                                size="sm"
                                                onClick={tts.stop}
                                              >
                                                <Square />
                                                <span>{t.chat.stop}</span>
                                              </BlockButton>
                                              {tts.activeLanguage && (
                                                <span className="rounded-full bg-[var(--bjork-accent-soft)] px-2 py-0.5 font-mono text-[10.5px] font-medium text-[color:var(--blk-accent-ink)]">
                                                  {tts.activeLanguage}
                                                </span>
                                              )}
                                            </>
                                          ) : isPaused ? (
                                            <>
                                              <BlockButton
                                                variant="ghost"
                                                size="sm"
                                                onClick={tts.resume}
                                              >
                                                <Play />
                                                <span>{t.chat.resume}</span>
                                              </BlockButton>
                                              <BlockButton
                                                variant="ghost"
                                                size="sm"
                                                onClick={tts.stop}
                                              >
                                                <Square />
                                                <span>{t.chat.stop}</span>
                                              </BlockButton>
                                            </>
                                          ) : isError ? (
                                            <BlockButton
                                              variant="ghost"
                                              size="sm"
                                              onClick={() => void tts.play(msg.id, msg.text)}
                                            >
                                              <RotateCcw />
                                              <span>{t.chat.retry}</span>
                                            </BlockButton>
                                          ) : (
                                            <BlockButton
                                              variant="ghost"
                                              size="sm"
                                              onClick={() => void tts.play(msg.id, msg.text)}
                                            >
                                              <Volume2 />
                                              <span>{t.chat.listen}</span>
                                            </BlockButton>
                                          )}

                                          <select
                                            aria-label="Speech language override"
                                            title="Speech language (Auto detects from response)"
                                            value={tts.prefs.language}
                                            onChange={(e) => {
                                              const nextLang = e.target.value;
                                              tts.updatePrefs({ language: nextLang });
                                              if (isPlaying || isPaused) {
                                                void tts.play(msg.id, msg.text, nextLang);
                                              }
                                            }}
                                            className="h-7 rounded-lg border border-transparent bg-transparent px-1.5 text-[11px] font-medium text-[color:var(--bjork-text-muted)] outline-none transition-colors hover:border-[color:var(--bjork-border)] hover:bg-[var(--bjork-surface-hover)] hover:text-[color:var(--bjork-text)]"
                                          >
                                            <option value="auto">{t.chat.autoLang}</option>
                                            {(
                                              tts.config?.languages ?? [
                                                {
                                                  code: 'en-IN',
                                                  label: 'English',
                                                  nativeLabel: 'English',
                                                  primary: true,
                                                  shortCode: 'en',
                                                },
                                                {
                                                  code: 'hi-IN',
                                                  label: 'Hindi',
                                                  nativeLabel: 'हिन्दी',
                                                  primary: true,
                                                  shortCode: 'hi',
                                                },
                                                {
                                                  code: 'kn-IN',
                                                  label: 'Kannada',
                                                  nativeLabel: 'ಕನ್ನಡ',
                                                  primary: true,
                                                  shortCode: 'kn',
                                                },
                                              ]
                                            ).map((l) => (
                                              <option key={l.code} value={l.code}>
                                                {l.shortCode.toUpperCase()} · {l.nativeLabel}
                                              </option>
                                            ))}
                                          </select>
                                        </div>
                                      );
                                    })()}

                                  <BlockButton
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => {
                                      void navigator.clipboard?.writeText(msg.text);
                                      toast(t.chat.copied);
                                    }}
                                  >
                                    <Copy />
                                    <span>{t.chat.copy}</span>
                                  </BlockButton>

                                  <BlockButton
                                    variant="ghost"
                                    size="sm"
                                    onClick={() => toggleSaveAiMessage(activeAiConv.id, msg.id)}
                                  >
                                    {msg.saved ? <BookmarkCheck /> : <Bookmark />}
                                    <span>{msg.saved ? t.chat.saved : t.chat.save}</span>
                                  </BlockButton>

                                  <IconButton
                                    label={t.chat.helpful}
                                    size="sm"
                                    onClick={() =>
                                      setAiMessageFeedback(activeAiConv.id, msg.id, 'HELPFUL')
                                    }
                                  >
                                    <ThumbsUp />
                                  </IconButton>

                                  <IconButton
                                    label={t.chat.notHelpful}
                                    size="sm"
                                    onClick={() =>
                                      setAiMessageFeedback(activeAiConv.id, msg.id, 'NOT_HELPFUL')
                                    }
                                  >
                                    <ThumbsDown />
                                  </IconButton>

                                  {msg.citations && msg.citations.length > 0 && (
                                    <BlockButton
                                      variant="ghost"
                                      size="sm"
                                      onClick={() => setInspectedCitation(msg.citations![0])}
                                      className="ml-auto"
                                    >
                                      <FileText />
                                      <span>{t.chat.source}</span>
                                    </BlockButton>
                                  )}
                                </div>

                                {tts.activeMessageId === msg.id &&
                                  tts.status === 'error' &&
                                  tts.errorMessage && (
                                    <p
                                      role="alert"
                                      className="flex items-center gap-1.5 text-[12px] text-[color:var(--blk-error)]"
                                    >
                                      <AlertTriangle size={13} aria-hidden="true" />
                                      <span>{tts.errorMessage}</span>
                                    </p>
                                  )}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                    {aiAsking && (
                      <p className="pl-8 text-[13.5px] text-[color:var(--bjork-text-muted)]">
                        {activeChatDocs.length > 0 ? t.chat.searchingDocs : t.chat.thinking}
                      </p>
                    )}
                    <div ref={aiEndRef} />
                  </div>
                )}
              </div>

              {/* Exact User-Side Floating Composer with Voice Dictation, Start Voice Mode & Per-Chat Private File Scope */}
              <div className="bg-gradient-to-t from-[var(--bjork-bg)] via-[var(--bjork-bg)] to-transparent px-4 pb-4 pt-2 sm:px-6">
                {voice.listening && (
                  <div className="mx-auto mb-2.5 flex max-w-3xl flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[color:var(--blk-error)] bg-[var(--blk-error-soft)] px-3.5 py-2 text-xs">
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <span className="size-2 shrink-0 animate-pulse rounded-full bg-[var(--blk-error)]" />
                      <span className="font-semibold text-[color:var(--blk-error)]">
                        {t.chat.listeningStatus}
                      </span>
                      {voice.interimText && (
                        <span className="truncate italic text-[color:var(--bjork-text-muted)]">
                          “{voice.interimText}”
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2">
                      <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-[color:var(--bjork-text-muted)]">
                        <input
                          type="checkbox"
                          checked={voiceAutoSend}
                          onChange={(e) => setVoiceAutoSend(e.target.checked)}
                        />
                        <span>{t.chat.autoSend}</span>
                      </label>
                      <BlockButton size="sm" onClick={voice.stopListening}>
                        {voiceAutoSend ? t.chat.stopAndSend : t.chat.done}
                      </BlockButton>
                      <BlockButton variant="ghost" size="sm" onClick={voice.cancelListening}>
                        {t.chat.cancel}
                      </BlockButton>
                    </div>
                  </div>
                )}

                {activeChatDocs.length > 0 && (
                  <div className="mx-auto mb-2.5 flex max-w-3xl flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 font-mono text-[10.5px] uppercase text-[color:var(--bjork-text-soft)]">
                      <Lock size={11} aria-hidden="true" />
                      <span>{t.chat.thisChat}</span>
                    </span>
                    {activeChatDocs.map((doc) => {
                      const focused = selectedDocIds.includes(doc.id);
                      return (
                        <span
                          key={doc.id}
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
                            focused
                              ? 'border-[color:var(--bjork-accent)] bg-[var(--bjork-accent-soft)] text-[color:var(--blk-accent-ink)]'
                              : 'border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] text-[color:var(--bjork-text)]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => toggleDocScope(doc.id)}
                            className="inline-flex items-center gap-1"
                            title={`${doc.fileName} (${doc.chunkCount} chunks · Private to this chat)`}
                          >
                            {doc.mimeType.startsWith('image/') ? (
                              <ImageIcon size={11} />
                            ) : (
                              <FileText size={11} />
                            )}
                            <span className="max-w-[140px] truncate">{doc.fileName}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => detachDocFromActiveChat(doc.id)}
                            aria-label={`Remove ${doc.fileName} from this chat`}
                            title="Detach from this chat"
                          >
                            <X size={11} />
                          </button>
                        </span>
                      );
                    })}
                  </div>
                )}

                <div className="mx-auto max-w-3xl">
                  <AIChatInput
                    value={aiDraft}
                    onChange={setAiDraft}
                    onSubmit={(val, files) => void handleAskMatterAi(val, files)}
                    onStop={handleStopGenerating}
                    onVoiceClick={() =>
                      voice.listening ? voice.stopListening() : voice.startListening()
                    }
                    onStartVoiceMode={() => {
                      voice.cancelListening();
                      tts.stop();
                      setVoiceModeOpen(true);
                    }}
                    voiceModeLabel={lang === 'hi' ? 'वॉइस मोड' : 'Start voice'}
                    isLoading={aiAsking || uploadingFile}
                    isListening={voice.listening}
                    accept=".pdf,.docx,.txt,.md,.csv,.json,.png,.jpg,.jpeg,.webp,.bmp"
                    placeholder={
                      activeChatDocs.length > 0
                        ? lang === 'hi'
                          ? 'इस चैट के निजी दस्तावेज़ों से कुछ भी पूछें…'
                          : 'Ask anything about the private files locked to this chat…'
                        : lang === 'hi'
                          ? 'कानूनी प्रश्न पूछें या निजी दस्तावेज़/फ़ोटो संलग्न करें…'
                          : 'Ask a legal question or attach confidential PDFs, DOCX, TXT, or photos…'
                    }
                    hint={
                      lang === 'hi'
                        ? 'भेजने के लिए Enter · नई पंक्ति के लिए Shift + Enter · अपलोड फ़ाइलें केवल इस निजी चैट तक सीमित रहती हैं'
                        : 'Enter to send · Shift + Enter for new line · Uploaded files remain strictly private and isolated to this chat'
                    }
                  />
                </div>
              </div>
            </section>
          )}

          {/* ==================== 3. PRACTICE DASHBOARD (RICH ANALYTICS IN BJORK STYLE) ==================== */}
          {view === 'overview' && (
            <AdvocateOverviewAnalytics
              displayName={profileDisplayName}
              clientConversationsCount={clientConvs.length}
              unreadCount={unreadCount}
              openMattersCount={openMattersCount}
              totalMattersCount={matters.length}
              privateDocsCount={privateDocs.length}
              isVerified={isVerified}
              verificationStatus={verificationStatus}
              profileScore={profileScore}
              practiceAreas={practiceAreasList}
              onNavigate={(next) => setView(next)}
              onToast={toast}
            />
          )}

          {/* ==================== 4. CLIENT MATTERS (EXACT USER-SIDE BJORK TABLE) ==================== */}
          {view === 'matters' && (
            <div className="flex flex-col gap-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="text-[24px] font-bold leading-[1.25] tracking-[-0.02em]">
                    Client Matters
                  </h1>
                  <p className="mt-1.5 text-[13px] text-[color:var(--bjork-text-muted)]">
                    Track client cases, indexed documents, and private advocate-only strategy notes.
                  </p>
                </div>
                <BlockButton onClick={() => setNewMatterOpen(true)}>
                  <Plus size={14} />
                  <span>New Matter</span>
                </BlockButton>
              </div>

              <section className="overflow-hidden rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] shadow-[var(--bjork-shadow-surface)]">
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
                  <div className="hide-scrollbar flex items-center gap-1 overflow-x-auto">
                    {(['ALL', ...MATTER_FLOW] as const).map((st) => (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setMatterFilter(st)}
                        className={`h-7 shrink-0 rounded-full border px-2.5 text-[12px] transition-colors ${
                          matterFilter === st
                            ? 'border-[color:var(--bjork-border-strong)] bg-[var(--bjork-surface-active)] font-medium text-[color:var(--bjork-text)]'
                            : 'border-transparent text-[color:var(--bjork-text-muted)] hover:bg-[var(--bjork-surface-hover)]'
                        }`}
                      >
                        {st === 'ALL' ? 'All' : MATTER_STAGE_LABEL[st]}
                      </button>
                    ))}
                  </div>

                  <label className="relative min-w-[200px] sm:w-64">
                    <span className="sr-only">Search matters</span>
                    <Search
                      size={14}
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[color:var(--bjork-text-soft)]"
                    />
                    <input
                      value={matterSearch}
                      onChange={(e) => setMatterSearch(e.target.value)}
                      placeholder="Search code, client, topic…"
                      className="h-8 w-full rounded-xl border border-[color:var(--bjork-border)] bg-[var(--bjork-field)] pl-8 pr-3 text-[12.5px] text-[color:var(--bjork-text)] outline-none focus:border-[color:var(--bjork-accent)]"
                    />
                  </label>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-[13px]">
                    <thead>
                      <tr className="border-y border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] text-left font-mono text-[11px] uppercase tracking-[0.06em] text-[color:var(--bjork-text-soft)]">
                        <th className="px-4 py-2.5 font-medium">Ref</th>
                        <th className="px-3 py-2.5 font-medium">Matter</th>
                        <th className="hidden px-3 py-2.5 font-medium sm:table-cell">Client</th>
                        <th className="hidden px-3 py-2.5 font-medium md:table-cell">Category</th>
                        <th className="px-4 py-2.5 font-medium">Stage</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredMatters.map((m) => (
                        <tr
                          key={m.id}
                          onClick={() => setSelectedMatterId(m.id)}
                          className="cursor-pointer border-b border-[color:var(--bjork-border)] transition-colors last:border-b-0 hover:bg-[var(--bjork-surface-hover)]"
                        >
                          <td className="px-4 py-3 font-mono text-[12px] text-[color:var(--bjork-text-muted)]">
                            {m.referenceCode}
                          </td>
                          <td className="px-3 py-3">
                            <p className="font-medium leading-tight">{m.title}</p>
                            <p className="mt-0.5 text-[11.5px] text-[color:var(--bjork-text-muted)]">
                              Updated {m.updatedAt}
                            </p>
                          </td>
                          <td className="hidden px-3 py-3 text-[color:var(--bjork-text-medium)] sm:table-cell">
                            {m.client}
                          </td>
                          <td className="hidden px-3 py-3 text-[color:var(--bjork-text-medium)] md:table-cell">
                            {m.category}
                          </td>
                          <td className="px-4 py-3">
                            <span className="inline-flex rounded-full bg-[var(--bjork-accent-soft)] px-2.5 py-0.5 text-[11.5px] font-medium text-[color:var(--blk-accent-ink)]">
                              {MATTER_STAGE_LABEL[m.stage]}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* ==================== 5. UPGRADED ADVOCATE VERIFICATION & PUBLIC PROFILE ==================== */}
          {view === 'verification' && (
            <AdvocateVerificationWorkspace
              profile={ownProfile}
              fallbackEmail={authUser?.email || 'advocate@inquirex.local'}
              fallbackName={authUser?.displayName || 'Advocate'}
              onProfileUpdated={(fresh) => {
                setOwnProfile(fresh);
                setProfileDisplayName(fresh.publicDisplayName);
                setProfileBio(fresh.professionalBio || '');
                setProfileCity(fresh.officeCity || '');
                if (fresh.practiceAreas.length > 0) setProfileAreas(fresh.practiceAreas.join(', '));
              }}
              onToast={toast}
            />
          )}

          {/* ==================== 6A. DEDICATED APPEARANCE & PALETTE PAGE (MATCHING USER SIDE) ==================== */}
          {view === 'appearance' && (
            <div className="flex max-w-4xl flex-col gap-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="text-[24px] font-bold leading-[1.25] tracking-[-0.02em]">
                    {t.sidebar.appearancePalette}
                  </h1>
                  <p className="mt-1.5 text-[13px] text-[color:var(--bjork-text-muted)]">
                    {t.settings.appearanceSub}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <BlockButton
                    variant="secondary"
                    size="sm"
                    onClick={() => setView('verification')}
                  >
                    <span>{lang === 'hi' ? 'प्रोफ़ाइल और सत्यापन' : 'Profile & Verification'}</span>
                  </BlockButton>
                  <BlockButton variant="secondary" size="sm" onClick={() => setView('settings')}>
                    <span>{t.sidebar.settings}</span>
                  </BlockButton>
                </div>
              </div>

              <section className="space-y-5 rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-5 shadow-[var(--bjork-shadow-surface)]">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <p className="text-[13.5px] font-medium">{t.settings.interfaceLanguage}</p>
                    <p className="text-xs text-[color:var(--bjork-text-muted)]">
                      {lang === 'hi'
                        ? 'केवल ऐप इंटरफ़ेस की भाषा बदलें; मैटर AI स्वतः आपके प्रश्न की भाषा में उत्तर देता है।'
                        : 'Switch app interface language; Matter AI automatically replies in the language of each question.'}
                    </p>
                  </div>
                  <Segmented<AppLang>
                    label="Interface language"
                    value={lang}
                    onChange={(next) => {
                      updateLang(next);
                      toast(
                        next === 'hi' ? 'भाषा हिन्दी में बदली गई' : 'Language switched to English',
                      );
                    }}
                    items={[
                      { id: 'en', label: 'English' },
                      { id: 'hi', label: 'हिन्दी' },
                    ]}
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[color:var(--bjork-border)] pt-4">
                  <div>
                    <p className="text-[13.5px] font-medium">{t.settings.theme}</p>
                    <p className="text-xs text-[color:var(--bjork-text-muted)]">
                      {t.settings.themeSub}
                    </p>
                  </div>
                  <Segmented<AppBlockTheme>
                    label="Theme"
                    value={theme}
                    onChange={(nextTheme) => {
                      updateTheme(nextTheme);
                      toast(`Switched theme to ${nextTheme}`);
                    }}
                    items={[
                      { id: 'light', label: t.settings.light },
                      { id: 'dark', label: t.settings.dark },
                    ]}
                  />
                </div>

                <div className="space-y-3 border-t border-[color:var(--bjork-border)] pt-4">
                  <div>
                    <p className="text-[13.5px] font-medium">{t.settings.palette}</p>
                    <p className="text-xs text-[color:var(--bjork-text-muted)]">
                      {t.settings.paletteSub}
                    </p>
                  </div>
                  <BjorkPalettePicker
                    value={palette}
                    onChange={(p) => {
                      updatePalette(p);
                      toast(`Applied ${p} palette`);
                    }}
                  />
                </div>
              </section>

              <section className="flex flex-wrap items-center justify-between gap-4 rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] p-5 shadow-[var(--bjork-shadow-surface)]">
                <div className="space-y-1">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bjork-accent-soft)] px-2.5 py-0.5 font-mono text-[11px] font-semibold uppercase text-[color:var(--blk-accent-ink)]">
                    {palette} · {theme}
                  </span>
                  <h2 className="text-[15px] font-semibold">
                    {lang === 'hi' ? 'लाइव थीम प्रीव्यू' : 'Live Workspace Preview'}
                  </h2>
                  <p className="text-xs text-[color:var(--bjork-text-muted)]">
                    {lang === 'hi'
                      ? 'यह थीम और पैलेट आपके डैशबोर्ड, क्लाइंट संदेश और मैटर AI में तुरंत लागू होती है।'
                      : 'Applies instantaneously across Practice Dashboard, Messages & Calls, Matter AI, and Client Matters.'}
                  </p>
                </div>
                <BlockButton size="sm" onClick={() => setView('overview')}>
                  <LayoutDashboard size={13.5} />
                  <span>{lang === 'hi' ? 'डैशबोर्ड पर लौटें' : 'Back to Dashboard'}</span>
                </BlockButton>
              </section>
            </div>
          )}

          {/* ==================== 6B. DEDICATED SETTINGS PAGE (VOICE, NOTIFICATIONS, SECURITY, PRIVACY & ACCOUNT LIFECYCLE) ==================== */}
          {view === 'settings' && (
            <div className="flex max-w-4xl flex-col gap-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="text-[24px] font-bold leading-[1.25] tracking-[-0.02em]">
                    {t.settings.title}
                  </h1>
                  <p className="mt-1.5 text-[13px] text-[color:var(--bjork-text-muted)]">
                    {lang === 'hi'
                      ? 'मैटर AI वॉइस, सूचनाएँ, खाता सुरक्षा, DPDP गोपनीयता और खाता प्रबंधन नियंत्रित करें।'
                      : 'Configure Matter AI voice & Read Aloud, practice notifications, security sessions, DPDP privacy, and account lifecycle.'}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <BlockButton
                    variant="secondary"
                    size="sm"
                    onClick={() => setView('appearance')}
                  >
                    <span>{t.sidebar.appearancePalette}</span>
                  </BlockButton>
                  <BlockButton
                    variant="secondary"
                    size="sm"
                    onClick={() => setView('verification')}
                  >
                    <span>{lang === 'hi' ? 'प्रोफ़ाइल और सत्यापन' : 'Profile & Verification'}</span>
                  </BlockButton>
                </div>
              </div>

              {/* VOICE & READ ALOUD (SARVAM AI MULTILINGUAL TTS + VOICE CHANGER) */}
              <section className="space-y-4 rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-5 shadow-[var(--bjork-shadow-surface)]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-[15px] font-semibold">{t.settings.voiceTitle}</h2>
                    <p className="mt-0.5 text-xs text-[color:var(--bjork-text-muted)]">
                      Sarvam AI ({tts.config?.model || 'bulbul:v4-flash'}) · Read Aloud &amp; Live
                      Voice Mode
                    </p>
                  </div>
                  <span
                    className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                    style={{
                      background: tts.config?.configured
                        ? 'var(--blk-success-soft)'
                        : 'var(--blk-warning-soft)',
                      color: tts.config?.configured ? 'var(--blk-success)' : 'var(--blk-warning)',
                    }}
                  >
                    <Volume2 size={12} />
                    <span>
                      {tts.config?.configured
                        ? t.settings.voiceReady
                        : t.settings.voiceNotConfigured}
                    </span>
                  </span>
                </div>

                <div className="flex items-center justify-between gap-4 border-t border-[color:var(--bjork-border)] pt-4">
                  <div>
                    <p className="text-[13.5px] font-medium">{t.settings.enableReadAloud}</p>
                    <p className="text-xs text-[color:var(--bjork-text-muted)]">
                      {t.settings.enableReadAloudSub}
                    </p>
                  </div>
                  <CorbelSwitch
                    on={tts.prefs.enabled}
                    label={t.settings.enableReadAloud}
                    onChange={(v) => {
                      if (!v) tts.stop();
                      tts.updatePrefs({ enabled: v });
                    }}
                  />
                </div>

                {/* VOICE CHANGER WITH LIVE PREVIEW */}
                <div className="space-y-3 border-t border-[color:var(--bjork-border)] pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[13.5px] font-medium">
                        {lang === 'hi' ? 'वॉइस चेंजर (आवाज़ बदलें)' : 'Voice Changer'}
                      </p>
                      <p className="text-xs text-[color:var(--bjork-text-muted)]">
                        {lang === 'hi'
                          ? 'मैटर AI और वॉइस मोड के लिए अपनी पसंदीदा आवाज़ चुनें और लाइव सुनें।'
                          : 'Choose your preferred TTS voice for Matter AI Read Aloud & Live Voice Mode.'}
                      </p>
                    </div>
                    <Segmented<'all' | 'female' | 'male'>
                      compact
                      label="Filter voices"
                      value={voiceGenderFilter}
                      onChange={setVoiceGenderFilter}
                      items={[
                        { id: 'all', label: lang === 'hi' ? 'सभी' : 'All' },
                        { id: 'female', label: lang === 'hi' ? 'महिला' : 'Female' },
                        { id: 'male', label: lang === 'hi' ? 'पुरुष' : 'Male' },
                      ]}
                    />
                  </div>

                  <div className="grid gap-2.5 sm:grid-cols-2">
                    {(
                      (tts.config?.speakers ?? []).length > 0
                        ? tts.config!.speakers
                        : [
                            {
                              id: 'simran_en_customer',
                              label: 'Simran (Assistant)',
                              gender: 'female' as const,
                              style: 'Clear, calm support voice',
                              model: 'bulbul:v4-flash',
                            },
                            {
                              id: 'shubh_hi_customer',
                              label: 'Shubh (Assistant)',
                              gender: 'male' as const,
                              style: 'Warm, conversational voice',
                              model: 'bulbul:v4-flash',
                            },
                          ]
                    )
                      .filter(
                        (s) => voiceGenderFilter === 'all' || s.gender === voiceGenderFilter,
                      )
                      .map((s) => {
                        const isSelected = tts.prefs.speaker === s.id;
                        const previewId = `preview-${s.id}`;
                        const isThisPreview = tts.activeMessageId === previewId;
                        const isPreviewLoading = isThisPreview && tts.status === 'loading';
                        const isPreviewPlaying = isThisPreview && tts.status === 'playing';

                        return (
                          <div
                            key={s.id}
                            role="button"
                            tabIndex={0}
                            onClick={() => {
                              if (!isSelected) {
                                tts.stop();
                                tts.updatePrefs({ speaker: s.id });
                                toast(`TTS voice changed to ${s.label}`);
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                tts.stop();
                                tts.updatePrefs({ speaker: s.id });
                                toast(`TTS voice changed to ${s.label}`);
                              }
                            }}
                            className={`flex cursor-pointer items-center justify-between gap-3 rounded-[12px] border p-3 transition-all ${
                              isSelected
                                ? 'border-[color:var(--bjork-accent)] bg-[var(--bjork-accent-soft)]'
                                : 'border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] hover:border-[color:var(--bjork-border-strong)] hover:bg-[var(--bjork-surface-hover)]'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <p className="truncate text-[13px] font-semibold text-[color:var(--bjork-text)]">
                                  {s.label}
                                </p>
                                {isSelected && (
                                  <span className="grid size-4 shrink-0 place-items-center rounded-full bg-[var(--bjork-accent)] text-white">
                                    <Check size={10} strokeWidth={3} />
                                  </span>
                                )}
                              </div>
                              <p className="mt-0.5 truncate text-[11.5px] text-[color:var(--bjork-text-muted)]">
                                {s.gender === 'female' ? 'Female' : 'Male'} · {s.style}
                              </p>
                            </div>

                            <BlockButton
                              variant={isPreviewPlaying ? 'primary' : 'secondary'}
                              size="sm"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (isPreviewPlaying || isPreviewLoading) {
                                  tts.stop();
                                } else {
                                  void tts.previewVoice(s.id, lang);
                                }
                              }}
                            >
                              {isPreviewLoading ? (
                                <Loader2 className="animate-spin" />
                              ) : isPreviewPlaying ? (
                                <Square />
                              ) : (
                                <Play />
                              )}
                              <span>
                                {isPreviewLoading
                                  ? 'Loading'
                                  : isPreviewPlaying
                                    ? 'Stop'
                                    : 'Preview'}
                              </span>
                            </BlockButton>
                          </div>
                        );
                      })}
                  </div>
                </div>

                <div className="grid gap-4 border-t border-[color:var(--bjork-border)] pt-4 sm:grid-cols-2">
                  <label className="grid gap-1.5">
                    <span className="text-xs font-medium text-[color:var(--bjork-text-muted)]">
                      {t.settings.speechLanguage}
                    </span>
                    <select
                      value={tts.prefs.language}
                      onChange={(e) => tts.updatePrefs({ language: e.target.value })}
                      className="h-9 rounded-[10px] border border-[color:var(--bjork-border)] bg-[var(--bjork-field)] px-3 text-[13px] text-[color:var(--bjork-text)] outline-none focus:border-[color:var(--bjork-accent)]"
                    >
                      <option value="auto">{t.settings.autoDetect}</option>
                      {(
                        tts.config?.languages ?? [
                          {
                            code: 'en-IN',
                            label: 'English (India)',
                            nativeLabel: 'English',
                            primary: true,
                            shortCode: 'en',
                          },
                          {
                            code: 'hi-IN',
                            label: 'Hindi',
                            nativeLabel: 'हिन्दी',
                            primary: true,
                            shortCode: 'hi',
                          },
                          {
                            code: 'kn-IN',
                            label: 'Kannada',
                            nativeLabel: 'ಕನ್ನಡ',
                            primary: true,
                            shortCode: 'kn',
                          },
                        ]
                      ).map((l) => (
                        <option key={l.code} value={l.code}>
                          {l.label} ({l.nativeLabel}) · {l.code}
                        </option>
                      ))}
                    </select>
                  </label>

                  <div className="flex flex-col justify-between gap-1.5">
                    <span className="text-xs font-medium text-[color:var(--bjork-text-muted)]">
                      {t.settings.speakingPace}
                    </span>
                    <Segmented<string>
                      compact
                      label={t.settings.speakingPace}
                      value={String(tts.prefs.pace)}
                      onChange={(val) => tts.updatePrefs({ pace: Number(val) })}
                      items={[
                        { id: '0.75', label: '0.75×' },
                        { id: '1', label: '1.0×' },
                        { id: '1.25', label: '1.25×' },
                        { id: '1.5', label: '1.5×' },
                      ]}
                    />
                  </div>
                </div>
              </section>

              {/* PRACTICE NOTIFICATIONS */}
              <section className="space-y-2 rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-5 shadow-[var(--bjork-shadow-surface)]">
                <h2 className="text-[15px] font-semibold">{t.settings.notifications}</h2>
                {(
                  [
                    [
                      'clientInquiries',
                      lang === 'hi'
                        ? 'नए क्लाइंट संदेश और ऑडियो/वीडियो कॉल अलर्ट'
                        : 'New client messages & incoming audio/video call alerts',
                    ],
                    [
                      'documentProcessing',
                      lang === 'hi'
                        ? 'निजी मैटर RAG दस्तावेज़ और OCR पूर्णता सूचना'
                        : 'Private Matter RAG document & OCR completion',
                    ],
                    [
                      'securityAlerts',
                      lang === 'hi'
                        ? 'बार सत्यापन और खाता सुरक्षा अलर्ट (आवश्यक)'
                        : 'Bar verification & account security alerts (required)',
                    ],
                  ] as const
                ).map(([key, label]) => (
                  <div
                    key={key}
                    className="flex items-center justify-between gap-4 border-b border-[color:var(--bjork-border)] py-2.5 last:border-b-0"
                  >
                    <span className="text-[13.5px] font-medium">{label}</span>
                    <CorbelSwitch
                      on={notifyPrefs[key]}
                      label={label}
                      onChange={(v) => setNotifyPrefs((prev) => ({ ...prev, [key]: v }))}
                    />
                  </div>
                ))}
              </section>

              {/* SECURITY, PASSWORD & ACTIVE SESSIONS */}
              {authUser && (
                <AccountSecurityPanel
                  authUser={authUser}
                  portal="advocate"
                  dark={theme === 'dark'}
                />
              )}

              {/* DPDP PRIVACY & LEGAL */}
              <section className="space-y-3 rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-5 shadow-[var(--bjork-shadow-surface)]">
                <h2 className="text-[15px] font-semibold">{t.settings.privacyTitle}</h2>
                <p className="text-xs leading-relaxed text-[color:var(--bjork-text-muted)]">
                  {t.settings.privacySub}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Link
                    href="/legal/privacy"
                    className="inline-flex h-8 items-center rounded-[9px] border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] px-3 text-xs font-medium"
                  >
                    {t.settings.privacyPolicy}
                  </Link>
                  <Link
                    href="/legal/ai-disclaimer"
                    className="inline-flex h-8 items-center rounded-[9px] border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] px-3 text-xs font-medium"
                  >
                    {t.settings.aiDisclaimer}
                  </Link>
                </div>
              </section>

              {/* DEACTIVATE / PERMANENTLY DELETE ACCOUNT */}
              {authUser && (
                <AccountLifecycleSection
                  portal="advocate"
                  lang={lang}
                  onToast={toast}
                  onAccountEnded={() => {
                    try {
                      window.localStorage.removeItem(
                        `inquirex_advocate_ai_chats_${authUser.id}`,
                      );
                    } catch {
                      // ignore
                    }
                    clearAuthGuardCache();
                    router.replace('/advocate/login');
                  }}
                />
              )}
            </div>
          )}
        </motion.div>

        {/* MATTER DETAIL DRAWER */}
        <CorbelSheet
          open={Boolean(selectedMatter)}
          onClose={() => setSelectedMatterId(null)}
          title={selectedMatter ? `${selectedMatter.referenceCode} · Matter` : 'Matter'}
          footer={
            selectedMatter &&
            (MATTER_FLOW[MATTER_FLOW.indexOf(selectedMatter.stage) + 1] ? (
              <BlockButton onClick={() => handleAdvanceMatter(selectedMatter.id)}>
                Move to{' '}
                {MATTER_STAGE_LABEL[MATTER_FLOW[MATTER_FLOW.indexOf(selectedMatter.stage) + 1]]}
              </BlockButton>
            ) : (
              <BlockButton onClick={() => setSelectedMatterId(null)}>Done</BlockButton>
            ))
          }
        >
          {selectedMatter && (
            <>
              <div>
                <p className="text-base font-semibold">{selectedMatter.title}</p>
                <p className="mt-1 text-xs text-[color:var(--bjork-text-muted)]">
                  {selectedMatter.client} · {selectedMatter.city} · {selectedMatter.category}
                </p>
              </div>
              <div>
                <h4 className="font-mono text-[10.5px] uppercase tracking-wider text-[color:var(--bjork-text-soft)]">
                  Advocate-Only Private Strategy Note
                </h4>
                <p className="mt-2 rounded-xl border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] p-3 text-xs leading-relaxed">
                  {selectedMatter.privateNote}
                </p>
              </div>
              <div>
                <h4 className="font-mono text-[10.5px] uppercase tracking-wider text-[color:var(--bjork-text-soft)]">
                  Indexed Documents ({selectedMatter.docs.length})
                </h4>
                <div className="mt-2 space-y-2">
                  {selectedMatter.docs.map((d) => (
                    <div
                      key={d.name}
                      className="flex items-center justify-between rounded-xl border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] px-3 py-2 text-xs"
                    >
                      <span className="font-medium truncate">{d.name}</span>
                      <span className="text-[color:var(--bjork-text-soft)]">{d.pages} pg</span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </CorbelSheet>

        {/* NEW MATTER DRAWER */}
        <CorbelSheet
          open={newMatterOpen}
          onClose={() => setNewMatterOpen(false)}
          title="Create Client Matter"
        >
          <form onSubmit={handleCreateMatter} className="space-y-4">
            <label className="grid gap-1.5">
              <span className="text-xs font-medium text-[color:var(--bjork-text-muted)]">
                Matter title
              </span>
              <input
                value={newMatterTitle}
                onChange={(e) => setNewMatterTitle(e.target.value)}
                placeholder="e.g. Tenancy security deposit recovery"
                className="h-9 rounded-xl border border-[color:var(--bjork-border)] bg-[var(--bjork-field)] px-3 text-[13px] outline-none"
                required
              />
            </label>
            <label className="grid gap-1.5">
              <span className="text-xs font-medium text-[color:var(--bjork-text-muted)]">
                Client name
              </span>
              <input
                value={newMatterClient}
                onChange={(e) => setNewMatterClient(e.target.value)}
                placeholder="Client full name"
                className="h-9 rounded-xl border border-[color:var(--bjork-border)] bg-[var(--bjork-field)] px-3 text-[13px] outline-none"
              />
            </label>
            <label className="grid gap-1.5">
              <span className="text-xs font-medium text-[color:var(--bjork-text-muted)]">
                Category
              </span>
              <select
                value={newMatterCategory}
                onChange={(e) => setNewMatterCategory(e.target.value)}
                className="h-9 rounded-xl border border-[color:var(--bjork-border)] bg-[var(--bjork-field)] px-3 text-[13px] outline-none"
              >
                <option>Property / Tenancy</option>
                <option>Commercial / Contract</option>
                <option>Consumer</option>
                <option>Family</option>
                <option>Labour / Employment</option>
                <option>Criminal Defense</option>
              </select>
            </label>
            <label className="grid gap-1.5">
              <span className="text-xs font-medium text-[color:var(--bjork-text-muted)]">
                Private strategy notes
              </span>
              <textarea
                rows={3}
                value={newMatterNote}
                onChange={(e) => setNewMatterNote(e.target.value)}
                placeholder="Confidential advocate notes (never visible to clients)…"
                className="rounded-xl border border-[color:var(--bjork-border)] bg-[var(--bjork-field)] p-3 text-[13px] outline-none"
              />
            </label>
            <BlockButton type="submit" className="w-full">
              Create Matter
            </BlockButton>
          </form>
        </CorbelSheet>

        {/* PRIVATE MATTER CITATION INSPECTOR SHEET */}
        <CorbelSheet
          open={Boolean(inspectedCitation)}
          onClose={() => setInspectedCitation(null)}
          title={lang === 'hi' ? 'स्रोत उद्धरण जाँच' : 'Cited Source Inspection'}
          footer={
            inspectedCitation &&
            inspectedCitation.sourceUrl &&
            inspectedCitation.sourceUrl !== '#private-document' &&
            inspectedCitation.sourceUrl !== '#knowledge-base' ? (
              <a
                href={inspectedCitation.sourceUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="cb-btn cb-btn-ink"
              >
                <span>Open Source</span>
                <ArrowUpRight size={14} />
              </a>
            ) : inspectedCitation?.documentType === 'KNOWLEDGE_BASE' ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[color:var(--bjork-text-muted)]">
                <Scale size={13} />
                <span>
                  {lang === 'hi'
                    ? 'Inquire-X प्रकाशित अधिवक्ता ज्ञान आधार (Knowledge Base)'
                    : 'Inquire-X Published Legal Knowledge Base'}
                </span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[color:var(--bjork-text-muted)]">
                <Lock size={13} />
                <span>
                  {lang === 'hi'
                    ? 'निजी अधिवक्ता वॉल्ट · केवल इस चैट और आपके खाते तक सीमित'
                    : 'Private Advocate Vault · Strictly isolated to this chat & your account'}
                </span>
              </span>
            )
          }
        >
          {inspectedCitation && (
            <>
              <div className="space-y-1.5 rounded-[12px] border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] p-4">
                <p className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[color:var(--bjork-text-soft)]">
                  {inspectedCitation.documentType}
                </p>
                <p className="text-base font-semibold">{inspectedCitation.title}</p>
                <p className="text-xs text-[color:var(--bjork-text-muted)]">
                  {inspectedCitation.authority} · {inspectedCitation.section} · Page{' '}
                  {inspectedCitation.page}
                </p>
              </div>
              <div className="space-y-1.5">
                <h3 className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[color:var(--bjork-text-soft)]">
                  Retrieved Verbatim Passage
                </h3>
                <p className="whitespace-pre-wrap text-sm leading-relaxed">
                  {inspectedCitation.excerpt}
                </p>
              </div>
              <p
                className="rounded-[10px] px-3.5 py-2.5 text-xs"
                style={{
                  background: 'var(--blk-warning-soft)',
                  color: 'var(--blk-warning)',
                }}
              >
                {inspectedCitation.statusNote}
              </p>
            </>
          )}
        </CorbelSheet>

        {/* SAVED LEGAL RESEARCH DRAWER */}
        <CorbelSheet
          open={savedResearchOpen}
          onClose={() => setSavedResearchOpen(false)}
          title={
            lang === 'hi'
              ? `सहेजे गए शोध (${savedAiMessages.length})`
              : `Saved Matter Research (${savedAiMessages.length})`
          }
        >
          {savedAiMessages.length === 0 ? (
            <p className="text-xs text-[color:var(--bjork-text-muted)]">
              Click Save on any Matter AI answer to bookmark clauses, checklists, or summaries here.
            </p>
          ) : (
            <div className="space-y-3">
              {savedAiMessages.map(({ convTitle, message }) => (
                <div
                  key={message.id}
                  className="rounded-[12px] border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] p-4"
                >
                  <p className="font-mono text-[11px] text-[color:var(--bjork-text-soft)]">
                    {convTitle}
                  </p>
                  <p className="mt-1.5 whitespace-pre-wrap text-[13px] leading-relaxed">
                    {message.text}
                  </p>
                </div>
              ))}
            </div>
          )}
        </CorbelSheet>

        {/* CHATGPT-STYLE LIVE CONVERSATIONAL VOICE MODE OVERLAY (WITH PARTICLE AGENT) */}
        <ConversationalVoiceOverlay
          open={voiceModeOpen}
          onClose={() => setVoiceModeOpen(false)}
          lang={lang}
          speakers={tts.config?.speakers ?? []}
          selectedSpeaker={tts.prefs.speaker}
          onSelectSpeaker={(speakerId) => {
            tts.stop();
            tts.updatePrefs({ speaker: speakerId });
          }}
          attachedFileCount={activeChatDocs.length}
          onAskQuestion={(spoken, detectedLang) => handleAskMatterAi(spoken, [], detectedLang)}
          onSpeakReply={(messageId, text, langCode, onAudioStart) =>
            tts.play(messageId, text, langCode, tts.prefs.speaker, {
              fastFirstChunk: true,
              onAudioStart,
            })
          }
          onStopSpeaking={tts.stop}
        />

        {/* REAL-TIME AUDIO & VIDEO CALL OVERLAY ACROSS ENTIRE ADVOCATE WORKSPACE */}
        {authUser && (
          <MatterCallOverlay
            currentUserId={authUser.id}
            outgoingCall={outgoingCall}
            onClearOutgoing={() => setOutgoingCall(null)}
            onNotice={toast}
          />
        )}

        {/* TOASTS (EXACT USER-SIDE TOAST PILLS) */}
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
