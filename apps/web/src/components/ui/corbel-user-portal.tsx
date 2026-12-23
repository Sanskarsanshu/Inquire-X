'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AnimatePresence, MotionConfig, motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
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
  Loader2,
  Lock,
  LogOut,
  MessageSquare,
  Paperclip,
  Pause,
  Pin,
  Play,
  Plus,
  RotateCcw,
  Scale,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Square,
  SquarePen,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  Users,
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
  InitialsAvatar,
  type BjorkPalette,
} from '@/components/ui/app-dashboard-shell-utils/app-block-kit';
import {
  CorbelSheet,
  CorbelSwitch,
  EXPO,
  Segmented,
  type CorbelTheme,
} from './corbel-shell';
import { AIChatInput } from '@/components/ui/interactive-ai-chat-input-with-micro-interactions';
import { MatterCallOverlay } from '@/components/realtime/MatterCallOverlay';
import { LiveUserMessagesWorkspace } from '@/components/realtime/LiveUserMessagesWorkspace';
import { UserAdvocatesView } from '@/components/user/UserAdvocatesView';
import { UserAdvocateDetailView } from '@/components/user/UserAdvocateDetailView';
import { ConversationalVoiceOverlay } from '@/components/user/ConversationalVoiceOverlay';
import { AccountLifecycleSection } from '@/components/auth/AccountLifecycleSection';
import { clearAuthGuardCache } from '@/components/auth/AuthGuard';
import { useVoiceInput } from '@/hooks/useVoiceInput';
import { useSarvamTts } from '@/hooks/useSarvamTts';
import { STORAGE_LANG_KEY, UI_TEXT } from '@/lib/i18n';
import {
  ApiClientError,
  authApi,
  ragApi,
  usersApi,
  type AuthUser,
  type CallSessionDTO,
  type PrivateRagDocument,
  type SessionInfo,
} from '@/lib/api';
import {
  INITIAL_MATTERS,
  LEGAL_GLOSSARY,
  MATTER_FLOW,
  MATTER_STATUS_LABEL,
  STARTER_PROMPTS,
  buildPreviewAssistantReply,
  type ChatConversation,
  type ChatMessage,
  type LegalCitation,
  type MatterStatus,
  type ResponseStyle,
  type UserLang,
  type UserMatter,
} from '@/components/user/userPortalData';

export type UserPortalView =
  | 'assistant'
  | 'advocates'
  | 'advocate-detail'
  | 'matters'
  | 'consultations'
  | 'messages'
  | 'saved'
  | 'appearance'
  | 'profile'
  | 'settings';

export interface CorbelUserPortalProps {
  authUser?: AuthUser;
  userName?: string;
  initialView?: UserPortalView | 'documents';
  initialAdvocateId?: string;
  palette?: BjorkPalette;
  theme?: CorbelTheme;
}

const STORAGE_THEME_KEY = 'inquirex_user_theme';
const STORAGE_PALETTE_KEY = 'inquirex_user_palette';

const NOTICES_BY_LANG = {
  en: [
    {
      id: 'un1',
      title: 'Private Document RAG Ready',
      body: 'Attach PDFs, DOCX, TXT, or photos directly inside the AI Assistant for strictly user-isolated RAG answers.',
      time: 'Live',
    },
    {
      id: 'un2',
      title: 'Real-Time Messaging & Calls Active',
      body: 'Open Advocates or Messages & Calls to chat, audio call, or video call verified advocates.',
      time: 'Live',
    },
    {
      id: 'un3',
      title: 'Auto-Detect Bilingual AI',
      body: 'Write in English, Hindi, or Hinglish anytime — the AI automatically replies in your message’s language while UI language controls the interface only.',
      time: 'Tip',
    },
  ],
  hi: [
    {
      id: 'un1',
      title: 'निजी दस्तावेज़ RAG तैयार है',
      body: 'केवल आपके खाते तक सीमित RAG उत्तरों के लिए एआई सहायक में सीधे PDF, DOCX, TXT या फ़ोटो संलग्न करें।',
      time: 'लाइव',
    },
    {
      id: 'un2',
      title: 'रीयल-टाइम संदेश और कॉल सक्रिय',
      body: 'सत्यापित अधिवक्ताओं के साथ चैट, ऑडियो या वीडियो कॉल के लिए अधिवक्ता या संदेश और कॉल खोलें।',
      time: 'लाइव',
    },
    {
      id: 'un3',
      title: 'स्वतः भाषा पहचान वाला एआई',
      body: 'अंग्रेज़ी, हिन्दी या हिंग्लिश में पूछें — एआई स्वतः आपके प्रश्न की भाषा में उत्तर देता है, और भाषा टॉगल केवल इंटरफ़ेस बदलता है।',
      time: 'सुझाव',
    },
  ],
} as const;

export default function CorbelUserPortal({
  authUser,
  userName: userProp,
  initialView = 'assistant',
  initialAdvocateId,
  palette: paletteProp = 'bjork',
  theme: themeProp = 'light',
}: CorbelUserPortalProps) {
  const router = useRouter();
  const reduce = useReducedMotion();
  const chatEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const chatAbortRef = useRef<boolean>(false);

  // Theme & Palette (persisted so Settings -> Appearance -> Palette sticks everywhere)
  const [theme, setTheme] = useState<CorbelTheme>(themeProp);
  const [palette, setPalette] = useState<BjorkPalette>(paletteProp);
  const [view, setView] = useState<UserPortalView>(
    initialView === 'documents' ? 'assistant' : initialView,
  );
  const [selectedAdvocateId, setSelectedAdvocateId] = useState<string | null>(
    initialAdvocateId ?? null,
  );
  const [lang, setLang] = useState<UserLang>(
    authUser?.preferredLanguage === 'hi' ? 'hi' : 'en',
  );
  const t = UI_TEXT[lang];
  const notices = NOTICES_BY_LANG[lang];
  const [userName, setUserName] = useState(
    authUser?.displayName || userProp || 'Inquire-X User',
  );
  const [userEmail] = useState(authUser?.email || 'user@inquirex.local');
  const [profileSaving, setProfileSaving] = useState(false);
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [revokingOthers, setRevokingOthers] = useState(false);
  const [resendingEmail, setResendingEmail] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPassword, setChangingPassword] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [outgoingCall, setOutgoingCall] = useState<CallSessionDTO | null>(null);
  const [initialMessageConvId, setInitialMessageConvId] = useState<string | null>(null);
  const [initialMessageCallType, setInitialMessageCallType] = useState<'AUDIO' | 'VIDEO' | null>(
    null,
  );

  const [bellOpen, setBellOpen] = useState(false);
  const [unreadIds, setUnreadIds] = useState<Set<string>>(() => new Set(['un1', 'un2']));
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([]);

  // AI Assistant + Private RAG Vault state (persisted locally + integrated in main sidebar!)
  const [responseStyle, setResponseStyle] = useState<ResponseStyle>('SIMPLE');
  const [conversations, setConversations] = useState<ChatConversation[]>(() => [
    {
      id: 'conv-welcome',
      title: 'New Legal Question',
      language: 'en',
      updatedAt: 'Now',
      pinned: false,
      messages: [],
    },
  ]);
  const [activeConvId, setActiveConvId] = useState<string>('conv-welcome');
  const [sidebarSearch, setSidebarSearch] = useState('');
  const [pinnedOpen, setPinnedOpen] = useState(true);
  const [vaultOpen, setVaultOpen] = useState(true);
  const [recentsOpen, setRecentsOpen] = useState(true);
  const [chatDraft, setChatDraft] = useState('');
  const [chatAsking, setChatAsking] = useState(false);
  const [voiceAutoSend, setVoiceAutoSend] = useState(true);
  const [voiceModeOpen, setVoiceModeOpen] = useState(false);
  const [voiceGenderFilter, setVoiceGenderFilter] = useState<'all' | 'female' | 'male'>('all');
  const [inspectedCitation, setInspectedCitation] = useState<LegalCitation | null>(null);
  const [privateDocs, setPrivateDocs] = useState<PrivateRagDocument[]>([]);
  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [uploadingFile, setUploadingFile] = useState(false);
  const [dragOverChat, setDragOverChat] = useState(false);

  // Matters state
  const [matters, setMatters] = useState<UserMatter[]>(INITIAL_MATTERS);
  const [matterFilter, setMatterFilter] = useState<'ALL' | MatterStatus>('ALL');
  const [matterQuery, setMatterQuery] = useState('');
  const [selectedMatterId, setSelectedMatterId] = useState<string | null>(null);
  const [newMatterOpen, setNewMatterOpen] = useState(false);
  const [newMatterTitle, setNewMatterTitle] = useState('');
  const [newMatterCategory, setNewMatterCategory] = useState('Property / Tenancy');
  const [newMatterDesc, setNewMatterDesc] = useState('');

  // Glossary filter
  const [glossaryQuery, setGlossaryQuery] = useState('');

  // Settings notifications
  const [notifyPrefs, setNotifyPrefs] = useState({
    matterReminders: true,
    documentProcessing: true,
    securityAlerts: true,
  });

  // Restore saved Theme, Palette, Chat History & optional ?view= deep link
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const qView = params.get('view');
      if (
        qView === 'assistant' ||
        qView === 'advocates' ||
        qView === 'messages' ||
        qView === 'matters' ||
        qView === 'saved' ||
        qView === 'consultations' ||
        qView === 'appearance' ||
        qView === 'profile' ||
        qView === 'settings'
      ) {
        setView(qView);
      }
      const qConv = params.get('conv');
      if (qConv) {
        setInitialMessageConvId(qConv);
      }
      const qCall = params.get('call');
      if (qCall === 'AUDIO' || qCall === 'VIDEO') {
        setInitialMessageCallType(qCall);
      }
      const savedTheme = window.localStorage.getItem(STORAGE_THEME_KEY);
      if (savedTheme === 'light' || savedTheme === 'dark') setTheme(savedTheme);
      const savedLang = window.localStorage.getItem(STORAGE_LANG_KEY);
      if (savedLang === 'en' || savedLang === 'hi') setLang(savedLang);
      const savedPalette = window.localStorage.getItem(STORAGE_PALETTE_KEY);
      if (
        savedPalette === 'bjork' ||
        savedPalette === 'mono' ||
        savedPalette === 'pastel' ||
        savedPalette === 'ocean' ||
        savedPalette === 'sage'
      ) {
        setPalette(savedPalette);
      }
      const chatKey = `inquirex_chats_${authUser?.id || 'guest'}`;
      const rawChats = window.localStorage.getItem(chatKey);
      if (rawChats) {
        const parsed = JSON.parse(rawChats) as ChatConversation[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          // Backfill per-chat documentIds, discard blank drafts, and ensure every chat has a unique ID
          const seenIds = new Set<string>();
          const realChats = parsed
            .filter((c) => c.messages.length > 0 || (c.documentIds?.length ?? 0) > 0)
            .map((conv, idx) => {
              let uniqueId = conv.id;
              if (!uniqueId || seenIds.has(uniqueId)) {
                uniqueId = `conv-${Date.now()}-${idx}-${Math.random().toString(36).slice(2, 6)}`;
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
            id: `conv-draft-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            title: 'New Legal Question',
            language: 'en',
            updatedAt: 'Now',
            pinned: false,
            documentIds: [],
            messages: [],
          };
          setConversations([freshDraft, ...realChats]);
          setActiveConvId(freshDraft.id);
        }
      }
      const matterKey = `inquirex_matters_${authUser?.id || 'guest'}`;
      const rawMatters = window.localStorage.getItem(matterKey);
      if (rawMatters) {
        const parsedMatters = JSON.parse(rawMatters) as UserMatter[];
        if (Array.isArray(parsedMatters)) {
          setMatters(parsedMatters.filter((m) => !m.id.startsWith('mat-demo-')));
        }
      }
    } catch {
      // ignore storage restrictions
    }
  }, [authUser?.id]);

  // Persist real user-created matters locally per account
  useEffect(() => {
    try {
      const matterKey = `inquirex_matters_${authUser?.id || 'guest'}`;
      window.localStorage.setItem(matterKey, JSON.stringify(matters));
    } catch {
      // ignore quota errors
    }
  }, [matters, authUser?.id]);

  // Persist ONLY real (non-empty) AI chats locally per account
  useEffect(() => {
    try {
      const chatKey = `inquirex_chats_${authUser?.id || 'guest'}`;
      const nonEmpty = conversations.filter(
        (c) => c.messages.length > 0 || (c.documentIds?.length ?? 0) > 0,
      );
      window.localStorage.setItem(chatKey, JSON.stringify(nonEmpty.slice(0, 40)));
    } catch {
      // ignore quota errors
    }
  }, [conversations, authUser?.id]);

  const updateTheme = useCallback((next: CorbelTheme) => {
    setTheme(next);
    try {
      window.localStorage.setItem(STORAGE_THEME_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const updateLang = useCallback((next: UserLang) => {
    setLang(next);
    try {
      window.localStorage.setItem(STORAGE_LANG_KEY, next);
      document.documentElement.lang = next;
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    try {
      document.documentElement.lang = lang;
    } catch {
      // ignore
    }
  }, [lang]);

  const updatePalette = useCallback((next: BjorkPalette) => {
    setPalette(next);
    try {
      window.localStorage.setItem(STORAGE_PALETTE_KEY, next);
    } catch {
      // ignore
    }
  }, []);

  const toast = useCallback((text: string) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-2), { id, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3000);
  }, []);

  // Load user's real private RAG documents
  const loadPrivateDocs = useCallback(async () => {
    if (!authUser) return;
    try {
      const list = await ragApi.listDocuments();
      setPrivateDocs(list);
    } catch {
      // ignore
    }
  }, [authUser]);

  useEffect(() => {
    void loadPrivateDocs();
  }, [loadPrivateDocs]);

  const loadSessions = useCallback(async () => {
    if (!authUser) return;
    setSessionsLoading(true);
    try {
      const list = await authApi.sessions();
      setSessions(list);
    } catch {
      // ignore
    } finally {
      setSessionsLoading(false);
    }
  }, [authUser]);

  useEffect(() => {
    if ((view === 'profile' || view === 'settings') && authUser) {
      void loadSessions();
    }
  }, [view, authUser, loadSessions]);

  useEffect(() => {
    if (!bellOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setBellOpen(false);
    };
    const onDown = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest('[data-bjork-bell]')) setBellOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [bellOpen]);

  const activeConv = conversations.find((c) => c.id === activeConvId) ?? conversations[0];

  // Files strictly scoped to the currently active chat conversation only
  const activeChatDocIds = useMemo(
    () => activeConv?.documentIds ?? [],
    [activeConv],
  );
  const activeChatDocs = useMemo(
    () => privateDocs.filter((d) => activeChatDocIds.includes(d.id)),
    [privateDocs, activeChatDocIds],
  );

  const savedMessages = useMemo(
    () =>
      conversations.flatMap((c) =>
        c.messages
          .filter((m) => m.role === 'assistant' && m.saved)
          .map((m) => ({ convTitle: c.title, message: m })),
      ),
    [conversations],
  );

  const selectedMatter = matters.find((m) => m.id === selectedMatterId) ?? null;

  const filteredMatters = useMemo(() => {
    const q = matterQuery.trim().toLowerCase();
    return matters.filter(
      (m) =>
        (matterFilter === 'ALL' || m.status === matterFilter) &&
        (!q ||
          m.title.toLowerCase().includes(q) ||
          m.category.toLowerCase().includes(q) ||
          m.referenceCode.toLowerCase().includes(q)),
    );
  }, [matters, matterFilter, matterQuery]);

  const filteredGlossary = useMemo(() => {
    const q = glossaryQuery.trim().toLowerCase();
    if (!q) return LEGAL_GLOSSARY;
    return LEGAL_GLOSSARY.filter(
      (g) =>
        g.term.toLowerCase().includes(q) ||
        g.hindi.toLowerCase().includes(q) ||
        g.explanation.toLowerCase().includes(q),
    );
  }, [glossaryQuery]);

  const handleUploadPrivateFiles = async (files: FileList | File[]) => {
    const arr = Array.from(files);
    if (arr.length === 0 || uploadingFile || !activeConv) return;
    const targetConvId = activeConv.id;
    setUploadingFile(true);
    try {
      const uploadedIds: string[] = [];
      for (const file of arr) {
        const uploaded = await ragApi.uploadDocument(file);
        uploadedIds.push(uploaded.id);
        setPrivateDocs((prev) => [uploaded, ...prev.filter((d) => d.id !== uploaded.id)]);
        toast(
          uploaded.status === 'INDEXED'
            ? `Added "${uploaded.fileName}" to this chat (${uploaded.chunkCount} chunks)`
            : `Uploaded "${uploaded.fileName}" (${uploaded.status})`,
        );
      }
      if (uploadedIds.length > 0) {
        setConversations((prev) =>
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
      toast(err instanceof ApiClientError ? err.message : 'File upload failed.');
    } finally {
      setUploadingFile(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleDeletePrivateDoc = async (docId: string, fileName: string) => {
    try {
      await ragApi.deleteDocument(docId);
      setPrivateDocs((prev) => prev.filter((d) => d.id !== docId));
      setSelectedDocIds((prev) => prev.filter((id) => id !== docId));
      setConversations((prev) =>
        prev.map((c) => ({
          ...c,
          documentIds: (c.documentIds ?? []).filter((id) => id !== docId),
        })),
      );
      toast(`Deleted "${fileName}" from this chat`);
    } catch (err) {
      toast(err instanceof ApiClientError ? err.message : 'Could not delete document.');
    }
  };

  const detachDocFromActiveChat = (docId: string) => {
    if (!activeConv) return;
    const targetConvId = activeConv.id;
    setConversations((prev) =>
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

  const sendQuestion = async (
    rawText: string,
    attachedFiles: File[] = [],
    spokenLanguage?: 'en' | 'hi' | 'mixed',
  ): Promise<{ messageId: string; text: string; language?: 'en' | 'hi' | 'mixed' } | null> => {
    const trimmed = rawText.trim();
    if ((!trimmed && attachedFiles.length === 0) || !activeConv || chatAsking) return null;

    chatAbortRef.current = false;
    const convId = activeConv.id;
    const nowLabel = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

    const newlyUploadedDocs: PrivateRagDocument[] = [];
    if (attachedFiles.length > 0 && authUser) {
      setUploadingFile(true);
      try {
        for (const f of attachedFiles) {
          const uploaded = await ragApi.uploadDocument(f);
          newlyUploadedDocs.push(uploaded);
          setPrivateDocs((prev) => [uploaded, ...prev.filter((d) => d.id !== uploaded.id)]);
        }
        toast(
          `Attached ${newlyUploadedDocs.length} private file${newlyUploadedDocs.length > 1 ? 's' : ''} to this chat`,
        );
      } catch (err) {
        toast(err instanceof ApiClientError ? err.message : 'File upload failed.');
        setUploadingFile(false);
        return null;
      } finally {
        setUploadingFile(false);
      }
    }

    const effectiveQuestion =
      trimmed ||
      (lang === 'hi'
        ? 'इस अपलोड किए गए दस्तावेज़ का सारांश बताएं और मुख्य तिथियाँ, राशियाँ और शर्तें निकालें।'
        : 'Summarize this uploaded document and extract key dates, amounts, and clauses.');

    // STRICT PER-CHAT ISOLATION: Only documents attached to THIS chat (activeConv) are ever queried!
    const chatDocIdsAfterUpload = Array.from(
      new Set([...newlyUploadedDocs.map((d) => d.id), ...(activeConv.documentIds ?? [])]),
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
          : /[\u0900-\u097F]/.test(effectiveQuestion)
            ? 'hi'
            : 'en';

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: effectiveQuestion,
      language: detectedInputLang,
      timestamp: nowLabel,
    };

    setConversations((prev) =>
      prev.map((c) =>
        c.id === convId
          ? {
              ...c,
              title: c.messages.length === 0 ? effectiveQuestion.slice(0, 44) : c.title,
              updatedAt: nowLabel,
              documentIds: chatDocIdsAfterUpload,
              messages: [...c.messages, userMsg],
            }
          : c,
      ),
    );
    setChatDraft('');
    window.setTimeout(() => {
      chatEndRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' });
    }, 30);

    // Route BOTH private-document RAG queries AND general legal queries through backend
    // with language: 'auto' so the AI detects each user message's language independently of UI language.
    if (authUser) {
      setChatAsking(true);
      try {
        const apiStyle: 'SIMPLE' | 'STANDARD' | 'DETAILED' =
          responseStyle === 'DETAILED'
            ? 'DETAILED'
            : responseStyle === 'STEP_BY_STEP'
              ? 'STANDARD'
              : 'SIMPLE';

        const ragRes = await ragApi.chat({
          message: effectiveQuestion,
          language: spokenLanguage ?? 'auto',
          responseStyle: apiStyle,
          documentIds: effectiveDocIdsForThisChat,
        });

        if (chatAbortRef.current) return null;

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

        setConversations((prev) =>
          prev.map((c) => (c.id === convId ? { ...c, messages: [...c.messages, botMsg] } : c)),
        );
        return { messageId: botMsg.id, text: botMsg.text, language: botMsg.language };
      } catch (err) {
        if (!chatAbortRef.current) {
          if (effectiveDocIdsForThisChat.length > 0) {
            toast(
              err instanceof ApiClientError
                ? err.message
                : 'Unable to query your private RAG vault.',
            );
            return null;
          }
          // For general questions without files, gracefully fall back to built-in bilingual preview
        } else {
          return null;
        }
      } finally {
        setChatAsking(false);
        window.setTimeout(() => {
          chatEndRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' });
        }, 40);
      }
    }

    const reply = buildPreviewAssistantReply(effectiveQuestion, detectedInputLang, responseStyle);
    const botMsg: ChatMessage = {
      id: `a-${Date.now() + 1}`,
      role: 'assistant',
      ...reply,
      timestamp: nowLabel,
    };

    setConversations((prev) =>
      prev.map((c) => (c.id === convId ? { ...c, messages: [...c.messages, botMsg] } : c)),
    );
    window.setTimeout(() => {
      chatEndRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' });
    }, 40);
    return { messageId: botMsg.id, text: botMsg.text, language: botMsg.language };
  };

  const handleStopGenerating = () => {
    chatAbortRef.current = true;
    setChatAsking(false);
    toast('Stopped response');
  };

  const voice = useVoiceInput({
    language: lang,
    useAutoStt: Boolean(authUser),
    onTranscriptChange: (spoken) => setChatDraft(spoken),
    onFinalTranscript: (spoken, detectedLang) => {
      if (voiceAutoSend && spoken.trim()) {
        void sendQuestion(spoken, [], detectedLang);
      }
    },
    onError: (msg) => toast(msg),
  });

  const tts = useSarvamTts(Boolean(authUser));

  // Stop any playing TTS audio when switching conversations or leaving the AI assistant view
  useEffect(() => {
    tts.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeConvId, view]);

  const isEmptyDraftChat = (c: ChatConversation) =>
    c.messages.length === 0 && (c.documentIds?.length ?? 0) === 0;

  const conversationsRef = useRef<ChatConversation[]>(conversations);
  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);

  const createNewConversation = useCallback(() => {
    // ChatGPT behavior: reuse the single existing empty draft instead of stacking blank chats
    const existingEmpty = conversationsRef.current.find(isEmptyDraftChat);
    if (existingEmpty) {
      setActiveConvId(existingEmpty.id);
      setSelectedDocIds([]);
      setChatDraft('');
      setView('assistant');
      return;
    }

    const id = `conv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const fresh: ChatConversation = {
      id,
      title: lang === 'hi' ? 'नया कानूनी प्रश्न' : 'New Legal Question',
      language: lang,
      updatedAt: 'Now',
      pinned: false,
      documentIds: [],
      messages: [],
    };
    setConversations((prev) => [fresh, ...prev]);
    setSelectedDocIds([]);
    setChatDraft('');
    setActiveConvId(id);
    setView('assistant');
  }, [lang]);

  const togglePinConversation = (id: string) => {
    setConversations((prev) =>
      prev.map((c) => (c.id === id ? { ...c, pinned: !c.pinned } : c)),
    );
  };

  // Only show chats that have at least one message or attached file in sidebar history
  const visibleConversations = useMemo(() => {
    const started = conversations.filter((c) => !isEmptyDraftChat(c));
    const q = sidebarSearch.trim().toLowerCase();
    if (!q) return started;
    return started.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        c.messages.some((m) => m.text.toLowerCase().includes(q)),
    );
  }, [conversations, sidebarSearch]);

  const pinnedConversations = useMemo(
    () => visibleConversations.filter((c) => c.pinned),
    [visibleConversations],
  );
  const recentConversations = useMemo(
    () => visibleConversations.filter((c) => !c.pinned),
    [visibleConversations],
  );

  const deleteConversation = (id: string) => {
    const target = conversations.find((c) => c.id === id);
    const otherDocIds = new Set(
      conversations.filter((c) => c.id !== id).flatMap((c) => c.documentIds ?? []),
    );
    const orphanDocIds = (target?.documentIds ?? []).filter((docId) => !otherDocIds.has(docId));
    if (orphanDocIds.length > 0 && authUser) {
      for (const docId of orphanDocIds) {
        void ragApi.deleteDocument(docId).catch(() => {});
      }
      setPrivateDocs((prev) => prev.filter((d) => !orphanDocIds.includes(d.id)));
      setSelectedDocIds((prev) => prev.filter((docId) => !orphanDocIds.includes(docId)));
    }

    setConversations((prev) => {
      const remaining = prev.filter((c) => c.id !== id);
      if (remaining.length === 0) {
        const fresh: ChatConversation = {
          id: `conv-${Date.now()}`,
          title: 'New Legal Question',
          language: lang,
          updatedAt: 'Now',
          documentIds: [],
          messages: [],
        };
        setActiveConvId(fresh.id);
        return [fresh];
      }
      if (activeConvId === id) setActiveConvId(remaining[0].id);
      return remaining;
    });
  };

  const toggleSaveMessage = (convId: string, msgId: string) => {
    setConversations((prev) =>
      prev.map((c) =>
        c.id !== convId
          ? c
          : {
              ...c,
              messages: c.messages.map((m) => (m.id === msgId ? { ...m, saved: !m.saved } : m)),
            },
      ),
    );
    toast('Updated Saved Research');
  };

  const setMessageFeedback = (
    convId: string,
    msgId: string,
    fb: 'HELPFUL' | 'NOT_HELPFUL' | 'REPORTED',
  ) => {
    setConversations((prev) =>
      prev.map((c) =>
        c.id !== convId
          ? c
          : {
              ...c,
              messages: c.messages.map((m) => (m.id === msgId ? { ...m, feedback: fb } : m)),
            },
      ),
    );
    toast(fb === 'REPORTED' ? 'Issue reported for review' : 'Thanks for your feedback');
  };

  const handleCreateMatter = (e: FormEvent) => {
    e.preventDefault();
    if (!newMatterTitle.trim()) return;
    const nextCode = `IX-2026-00${matters.length + 13}`;
    const created: UserMatter = {
      id: `mat-${Date.now()}`,
      referenceCode: nextCode,
      title: newMatterTitle.trim(),
      category: newMatterCategory,
      status: 'NEW',
      updatedAt: 'Just now',
      description: newMatterDesc.trim() || 'Personal legal matter created in Inquire-X.',
      notes: newMatterDesc.trim(),
      documentCount: 0,
      checklist: [
        { id: `ck-${Date.now()}-1`, label: 'Attach supporting PDFs or photos in AI Assistant', done: false },
        { id: `ck-${Date.now()}-2`, label: 'Note key dates and communication timeline', done: false },
      ],
      prepQuestions: [
        'What immediate deadline or statutory limitation applies to this matter?',
        'Which supporting documents should be verified before taking next steps?',
      ],
    };
    setMatters((prev) => [created, ...prev]);
    setNewMatterTitle('');
    setNewMatterDesc('');
    setNewMatterOpen(false);
    setSelectedMatterId(created.id);
    toast(`Created matter ${nextCode}`);
  };

  const advanceMatterStatus = (matterId: string) => {
    setMatters((prev) =>
      prev.map((m) => {
        if (m.id !== matterId) return m;
        const idx = MATTER_FLOW.indexOf(m.status);
        if (idx < 0 || idx >= MATTER_FLOW.length - 1) return m;
        const nextStatus = MATTER_FLOW[idx + 1];
        toast(`${m.referenceCode} moved to ${MATTER_STATUS_LABEL[nextStatus]}`);
        return { ...m, status: nextStatus, updatedAt: 'Just now' };
      }),
    );
  };

  const toggleChecklistItem = (matterId: string, itemId: string) => {
    setMatters((prev) =>
      prev.map((m) =>
        m.id === matterId
          ? {
              ...m,
              checklist: m.checklist.map((c) =>
                c.id === itemId ? { ...c, done: !c.done } : c,
              ),
            }
          : m,
      ),
    );
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!authUser) {
      toast('Profile updated locally');
      return;
    }
    setProfileSaving(true);
    try {
      const updated = await usersApi.updateMe({
        displayName: userName.trim(),
        preferredLanguage: lang,
      });
      setUserName(updated.displayName);
      toast('Profile saved to your account');
    } catch (err) {
      toast(err instanceof ApiClientError ? err.message : 'Could not update profile.');
    } finally {
      setProfileSaving(false);
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    try {
      await authApi.revokeSession(sessionId);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      toast(lang === 'hi' ? 'सत्र रद्द किया गया' : 'Session revoked');
    } catch (err) {
      toast(err instanceof ApiClientError ? err.message : 'Could not revoke session.');
    }
  };

  const handleRevokeOtherSessions = async () => {
    setRevokingOthers(true);
    try {
      const res = await authApi.revokeOtherSessions();
      await loadSessions();
      toast(
        res.revokedCount > 0
          ? lang === 'hi'
            ? `${res.revokedCount} अन्य सक्रिय सत्र लॉग आउट किए गए`
            : `Signed out ${res.revokedCount} other active session${res.revokedCount > 1 ? 's' : ''}`
          : lang === 'hi'
            ? 'कोई अन्य सक्रिय सत्र नहीं मिला'
            : 'No other active sessions found',
      );
    } catch (err) {
      toast(err instanceof ApiClientError ? err.message : 'Could not revoke other sessions.');
    } finally {
      setRevokingOthers(false);
    }
  };

  const handleChangePassword = async (e: FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 8) {
      toast(
        lang === 'hi'
          ? 'नया पासवर्ड कम से कम 8 अक्षरों का होना चाहिए।'
          : 'New password must be at least 8 characters.',
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      toast(
        lang === 'hi'
          ? 'नया पासवर्ड और पुष्टि मेल नहीं खाते।'
          : 'New password and confirmation do not match.',
      );
      return;
    }
    setChangingPassword(true);
    try {
      const res = await authApi.changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      await loadSessions();
      toast(
        lang === 'hi'
          ? 'पासवर्ड सुरक्षित रूप से अपडेट किया गया।'
          : `Password updated securely.${res.revokedOtherSessions > 0 ? ` Signed out ${res.revokedOtherSessions} other session(s).` : ''}`,
      );
    } catch (err) {
      toast(err instanceof ApiClientError ? err.message : 'Unable to update password.');
    } finally {
      setChangingPassword(false);
    }
  };

  const handleResendVerification = async () => {
    setResendingEmail(true);
    try {
      const res = await authApi.resendVerification();
      toast(
        res.alreadyVerified
          ? lang === 'hi'
            ? 'आपका ईमेल पहले से सत्यापित है।'
            : 'Your email is already verified.'
          : res.sent
            ? lang === 'hi'
              ? 'सत्यापन लिंक आपके ईमेल पर भेजा गया।'
              : 'Verification link sent to your email.'
            : lang === 'hi'
              ? 'सत्यापन टोकन तैयार है।'
              : 'Verification link generated.',
      );
    } catch (err) {
      toast(err instanceof ApiClientError ? err.message : 'Unable to resend verification email.');
    } finally {
      setResendingEmail(false);
    }
  };

  const navigateToView = useCallback((nextView: UserPortalView) => {
    setView(nextView);
    try {
      const targetUrl =
        nextView === 'advocates'
          ? '/user/advocates'
          : nextView === 'matters'
            ? '/user/matters'
            : nextView === 'assistant'
              ? '/user/dashboard'
              : `/user/dashboard?view=${nextView}`;
      if (window.location.pathname + window.location.search !== targetUrl) {
        window.history.replaceState({}, '', targetUrl);
      }
    } catch {
      // ignore history errors
    }
  }, []);

  const openAdvocateDetail = useCallback((advocateId: string) => {
    setSelectedAdvocateId(advocateId);
    setView('advocate-detail');
    try {
      const targetUrl = `/user/advocates/${encodeURIComponent(advocateId)}`;
      if (window.location.pathname !== targetUrl) {
        window.history.replaceState({}, '', targetUrl);
      }
    } catch {
      // ignore history errors
    }
  }, []);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await authApi.logout();
    } catch {
      // ignore
    } finally {
      clearAuthGuardCache();
      router.replace('/auth/login');
    }
  };

  // Sticky Top Items (stay permanently visible when scrolling chat history — matching Refrence.mp4)
  const pinnedNav: DashboardNavItem[] = useMemo(
    () => [
      {
        id: 'new-chat',
        label: t.nav.newChat,
        icon: SquarePen,
        onClick: () => {
          createNewConversation();
          navigateToView('assistant');
        },
      },
      {
        id: 'advocates',
        label: t.nav.advocates,
        icon: Users,
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [t.nav.newChat, t.nav.advocates, createNewConversation, navigateToView],
  );

  // Secondary Nav Items (scroll smoothly up out of sight as you scroll down through chat history)
  const navGroups: DashboardNavGroup[] = useMemo(
    () => [
      {
        items: [
          { id: 'messages', label: t.nav.messages, icon: MessageSquare },
          {
            id: 'matters',
            label: t.nav.matters,
            icon: FolderKanban,
            badge: String(matters.length),
          },
          {
            id: 'saved',
            label: t.nav.saved,
            icon: Bookmark,
            badge: savedMessages.length > 0 ? String(savedMessages.length) : undefined,
          },
          { id: 'consultations', label: t.nav.consultations, icon: Scale },
        ],
      },
    ],
    [t.nav.messages, t.nav.matters, t.nav.saved, t.nav.consultations, matters.length, savedMessages.length],
  );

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
    const blocks = rawText.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
    return (
      <div className="space-y-3 text-[15.5px] leading-[1.75] text-[color:var(--bjork-text)]">
        {blocks.map((block, bIdx) => {
          const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
          const allBullets = lines.every((l) => /^[-•*]\s+/.test(l));
          const allNumbered = lines.every((l) => /^\d+\.\s+/.test(l));

          if (allBullets) {
            return (
              <ul key={bIdx} className="list-disc space-y-2 pl-5 marker:text-[color:var(--bjork-text-soft)]">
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
              <ol key={bIdx} className="list-decimal space-y-2 pl-5 marker:font-medium marker:text-[color:var(--bjork-text-muted)]">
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

  // Integrated Sidebar Chat History (Pinned + Chat Files + Recents, directly inside main sidebar!)
  const renderSidebarChatRow = (conv: ChatConversation) => {
    const isActive = view === 'assistant' && conv.id === activeConv?.id;
    return (
      <div
        key={conv.id}
        className={`group relative flex items-center gap-1 rounded-[10px] px-3 py-1.5 text-[13px] transition-colors ${
          isActive
            ? 'bg-[var(--bjork-accent-soft)] font-semibold text-[color:var(--bjork-text)] ring-1 ring-inset ring-[color:var(--bjork-accent-muted)]'
            : 'bg-transparent text-[color:var(--bjork-text-muted)] hover:bg-[var(--bjork-surface-hover)] hover:text-[color:var(--bjork-text)]'
        }`}
      >
        {isActive && (
          <span
            aria-hidden="true"
            className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-[var(--bjork-accent)]"
          />
        )}
        <button
          type="button"
          onClick={() => {
            setActiveConvId(conv.id);
            navigateToView('assistant');
          }}
          className="min-w-0 flex-1 truncate py-0.5 text-left"
          title={conv.title}
        >
          {conv.title}
        </button>
        <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
          <button
            type="button"
            onClick={() => togglePinConversation(conv.id)}
            aria-label={conv.pinned ? t.sidebar.unpinChat : t.sidebar.pinChat}
            title={conv.pinned ? t.sidebar.unpinChat : t.sidebar.pinChat}
            className={`rounded-md p-1 hover:bg-[var(--bjork-surface)] ${
              conv.pinned ? 'text-[color:var(--blk-accent-ink)]' : 'text-[color:var(--bjork-text-soft)]'
            }`}
          >
            <Pin size={12} className={conv.pinned ? 'fill-current' : ''} />
          </button>
          <button
            type="button"
            onClick={() => deleteConversation(conv.id)}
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
    <div className="space-y-4">
      {/* PINNED CHATS */}
      {pinnedConversations.length > 0 && (
        <div>
          <button
            type="button"
            onClick={() => setPinnedOpen((v) => !v)}
            className="mb-1 flex w-full items-center gap-1 px-2.5 text-[11.5px] font-medium text-[color:var(--bjork-text-soft)] hover:text-[color:var(--bjork-text-medium)]"
          >
            <span>{t.sidebar.pinned}</span>
            {pinnedOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </button>
          {pinnedOpen && (
            <div className="space-y-0.5">{pinnedConversations.map(renderSidebarChatRow)}</div>
          )}
        </div>
      )}

      {/* PRIVATE FILES FOR THIS CHAT ONLY */}
      <div>
        <div className="mb-1 flex items-center justify-between px-2.5">
          <button
            type="button"
            onClick={() => setVaultOpen((v) => !v)}
            className="flex items-center gap-1 text-[11.5px] font-medium text-[color:var(--bjork-text-soft)] hover:text-[color:var(--bjork-text-medium)]"
          >
            <Lock size={11} aria-hidden="true" />
            <span>{t.sidebar.chatFiles}</span>
            {activeChatDocs.length > 0 && (
              <span className="font-mono text-[10.5px]">({activeChatDocs.length})</span>
            )}
            {vaultOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </button>
          <button
            type="button"
            disabled={uploadingFile}
            onClick={() => fileInputRef.current?.click()}
            title={t.sidebar.uploadToChat}
            aria-label={t.sidebar.uploadToChat}
            className="rounded-md p-1 text-[color:var(--bjork-text-soft)] hover:bg-[var(--bjork-surface-hover)] hover:text-[color:var(--bjork-text)]"
          >
            <Plus size={13} />
          </button>
        </div>

        {vaultOpen &&
          (activeChatDocs.length === 0 ? (
            <p className="px-2.5 py-1 text-[12px] text-[color:var(--bjork-text-soft)]">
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
                    className={`group flex items-center gap-1.5 rounded-[9px] px-2.5 py-1.5 text-[12.5px] transition-colors ${
                      checked
                        ? 'bg-[var(--bjork-accent-soft)] text-[color:var(--blk-accent-ink)]'
                        : 'text-[color:var(--bjork-text-medium)] hover:bg-[var(--bjork-surface-hover)]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        toggleDocScope(doc.id);
                        setView('assistant');
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2 text-left"
                      title={`${doc.fileName} (${doc.chunkCount} chunks · Scoped strictly to this chat)`}
                    >
                      {isImg ? (
                        <ImageIcon size={13} className="shrink-0 opacity-75" />
                      ) : (
                        <FileText size={13} className="shrink-0 opacity-75" />
                      )}
                      <span className="truncate">{doc.fileName}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeletePrivateDoc(doc.id, doc.fileName)}
                      aria-label={`Delete ${doc.fileName}`}
                      className="rounded p-1 opacity-0 transition-opacity hover:text-[color:var(--blk-error)] group-hover:opacity-100"
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                );
              })}
            </div>
          ))}
      </div>

      {/* RECENTS CHATS (mirrors Recents ▾ in Refrence.mp4) */}
      <div>
        <div className="mb-1 flex items-center justify-between px-2.5">
          <button
            type="button"
            onClick={() => setRecentsOpen((v) => !v)}
            className="flex items-center gap-1 text-[11.5px] font-medium text-[color:var(--bjork-text-soft)] hover:text-[color:var(--bjork-text-medium)]"
          >
            <span>{t.sidebar.recents}</span>
            {recentsOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </button>
          <button
            type="button"
            onClick={createNewConversation}
            title={t.sidebar.startNewChat}
            aria-label={t.sidebar.startNewChat}
            className="rounded-md p-1 text-[color:var(--bjork-text-soft)] hover:bg-[var(--bjork-surface-hover)] hover:text-[color:var(--bjork-text)]"
          >
            <SquarePen size={12} />
          </button>
        </div>

        {recentsOpen && (
          <div className="space-y-0.5">
            {recentConversations.length === 0 ? (
              <p className="px-2.5 py-1 text-[12px] text-[color:var(--bjork-text-soft)]">
                {sidebarSearch.trim() ? t.sidebar.noMatchingChats : t.sidebar.noChatsYet}
              </p>
            ) : (
              recentConversations.map(renderSidebarChatRow)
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
        className="min-w-[88px] justify-center"
        onClick={() => {
          const next = lang === 'en' ? 'hi' : 'en';
          updateLang(next);
          toast(next === 'hi' ? 'भाषा हिन्दी में बदली गई' : 'Language switched to English');
        }}
      >
        <Languages aria-hidden="true" />
        <span>{lang === 'en' ? 'हिन्दी' : 'English'}</span>
      </BlockButton>

      <div className="relative" data-bjork-bell="">
        <IconButton
          label={t.notifications.title}
          onClick={() => setBellOpen((b) => !b)}
          aria-expanded={bellOpen}
          className="relative"
        >
          <Bell />
          {unreadIds.size > 0 && (
            <span
              aria-hidden="true"
              className="absolute right-2 top-2 size-1.5 rounded-full bg-[var(--bjork-accent)] ring-2 ring-[color:var(--bjork-bg)]"
            />
          )}
        </IconButton>

        {bellOpen && (
          <div
            role="dialog"
            aria-label={t.notifications.title}
            className="absolute right-0 top-[calc(100%+8px)] z-50 w-[min(340px,calc(100vw-24px))] overflow-hidden rounded-[14px] border border-[color:var(--bjork-border)] bg-[var(--bjork-menu)] shadow-[var(--bjork-shadow-menu)] backdrop-blur-xl"
          >
            <div className="flex items-center justify-between border-b border-[color:var(--bjork-border)] px-4 py-2.5">
              <span className="text-[13px] font-semibold">{t.notifications.title}</span>
              <button
                type="button"
                onClick={() => setUnreadIds(new Set())}
                className="text-[11.5px] font-medium text-[color:var(--blk-accent-ink)] hover:underline"
              >
                {t.notifications.markAllRead}
              </button>
            </div>
            <ul className="divide-y divide-[color:var(--bjork-border)]">
              {notices.map((n) => (
                <li
                  key={n.id}
                  className={`px-4 py-3 text-xs ${
                    unreadIds.has(n.id) ? 'bg-[var(--bjork-accent-soft)]' : ''
                  }`}
                >
                  <p className="font-semibold">{n.title}</p>
                  <p className="mt-0.5 text-[color:var(--bjork-text-muted)] leading-relaxed">
                    {n.body}
                  </p>
                  <p className="mt-1 font-mono text-[10.5px] text-[color:var(--bjork-text-soft)]">
                    {n.time}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <MotionConfig reducedMotion="user">
      <AppDashboardShell
        workspace={{ name: 'Inquire-X', plan: t.workspacePlan }}
        user={{ name: userName, email: userEmail }}
        lang={lang}
        pinnedNav={pinnedNav}
        nav={navGroups}
        sidebarScrollContent={sidebarScrollContent}
        activeId={view === 'advocate-detail' ? 'advocates' : view}
        onNavigate={(id) => {
          navigateToView(id as UserPortalView);
        }}
        theme={theme}
        onToggleTheme={() => updateTheme(theme === 'dark' ? 'light' : 'dark')}
        palette={palette}
        sidebarSearchQuery={sidebarSearch}
        onSidebarSearchChange={setSidebarSearch}
        sidebarSearchPlaceholder={t.sidebar.searchChats}
        searchQuery={view === 'matters' ? matterQuery : view === 'saved' ? glossaryQuery : undefined}
        onSearchChange={
          view === 'matters'
            ? setMatterQuery
            : view === 'saved'
              ? setGlossaryQuery
              : undefined
        }
        searchPlaceholder={
          view === 'matters' ? t.matters.searchPlaceholder : t.saved.glossarySearch
        }
        headerRight={headerRight}
        onSignOut={() => void handleSignOut()}
        onAccountClick={() => navigateToView('profile')}
        onOpenSettings={() => navigateToView('settings')}
        onOpenAppearance={() => navigateToView('appearance')}
        onOpenHelp={() => navigateToView('consultations')}
      >
        <motion.div
          key={view}
          initial={reduce ? false : { opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.16, ease: EXPO }}
          className={
            view === 'assistant' || view === 'messages'
              ? 'flex h-full flex-col'
              : 'mx-auto flex w-full max-w-[1320px] flex-col gap-5 px-4 pb-10 pt-5 md:px-6 md:pt-6'
          }
        >
          {/* ==================== 1. FULL-CANVAS AI LEGAL ASSISTANT (CHAT HISTORY LIVES IN MAIN SIDEBAR) ==================== */}
          {view === 'assistant' && (
            <section
              aria-label="AI Legal Assistant Chat"
              onDragOver={(e) => {
                e.preventDefault();
                setDragOverChat(true);
              }}
              onDragLeave={() => setDragOverChat(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOverChat(false);
                if (e.dataTransfer.files?.length) {
                  void handleUploadPrivateFiles(e.dataTransfer.files);
                }
              }}
              className={`relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--bjork-bg)] ${
                dragOverChat ? 'ring-2 ring-inset ring-[color:var(--bjork-accent)]' : ''
              }`}
            >
              {dragOverChat && (
                <div className="pointer-events-none absolute inset-0 z-20 grid place-items-center bg-[var(--bjork-bg)]/85 backdrop-blur-sm">
                  <div className="rounded-2xl border-2 border-dashed border-[color:var(--bjork-accent)] bg-[var(--bjork-surface)] px-8 py-6 text-center shadow-lg">
                    <Paperclip className="mx-auto size-8 text-[color:var(--bjork-accent)]" />
                    <p className="mt-2 text-sm font-semibold">{t.chat.dropBanner}</p>
                  </div>
                </div>
              )}

              {/* Floating, compact top-right response-style overlay (takes zero layout height) */}
              <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex justify-end bg-gradient-to-b from-[var(--bjork-bg)] via-[var(--bjork-bg)]/75 to-transparent px-3 pb-4 pt-2.5 sm:px-5">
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

                {/* Messages Feed — Full-height Open Canvas with safe top clearance */}
                <div className="bjork-scroll flex-1 overflow-y-auto scroll-pt-14 px-4 pb-6 pt-12 sm:px-6 xl:pt-7">
                  {activeConv && activeConv.messages.length === 0 ? (
                    <div className="mx-auto flex h-full max-w-2xl flex-col items-center justify-center py-8 text-center">
                      <div className="mx-auto mb-5 grid size-11 place-items-center rounded-2xl border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] shadow-[var(--bjork-shadow-soft)]">
                        <Sparkles className="size-5 text-[color:var(--blk-accent-ink)]" />
                      </div>
                      <h2 className="text-2xl font-semibold tracking-tight sm:text-3xl">
                        {t.chat.heading}
                      </h2>
                      <p className="mt-2 max-w-md text-[13.5px] text-[color:var(--bjork-text-muted)]">
                        {t.chat.subtitle}
                      </p>

                      <div className="mt-7 flex flex-wrap justify-center gap-2">
                        {STARTER_PROMPTS[lang].map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => setChatDraft(item.prompt)}
                            className="rounded-full border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] px-4 py-2 text-[13px] text-[color:var(--bjork-text-medium)] transition-colors hover:bg-[var(--bjork-surface-hover)] hover:text-[color:var(--bjork-text)]"
                          >
                            {item.prompt}
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="mx-auto max-w-3xl space-y-7 pb-4">
                      {activeConv?.messages.map((msg) => (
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
                              {/* Prominent, clean, borderless AI answer directly on the canvas — never mutated on UI language toggle */}
                              <div className="flex items-start gap-3">
                                <span className="mt-1 grid size-6 shrink-0 place-items-center rounded-full bg-[var(--bjork-accent-soft)] text-[color:var(--blk-accent-ink)]">
                                  <Scale size={12} aria-hidden="true" />
                                </span>
                                <div className="min-w-0 flex-1 space-y-2.5">
                                  {renderProminentAnswer(msg.text)}

                                  <div className="flex flex-wrap items-center gap-0.5 pt-1 opacity-80 transition-opacity hover:opacity-100">
                                    {tts.prefs.enabled && (() => {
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
                                                { code: 'en-IN', label: 'English', nativeLabel: 'English', primary: true, shortCode: 'en' },
                                                { code: 'hi-IN', label: 'Hindi', nativeLabel: 'हिन्दी', primary: true, shortCode: 'hi' },
                                                { code: 'kn-IN', label: 'Kannada', nativeLabel: 'ಕನ್ನಡ', primary: true, shortCode: 'kn' },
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
                                      onClick={() => toggleSaveMessage(activeConv.id, msg.id)}
                                    >
                                      {msg.saved ? <BookmarkCheck /> : <Bookmark />}
                                      <span>{msg.saved ? t.chat.saved : t.chat.save}</span>
                                    </BlockButton>
                                    <IconButton
                                      label={t.chat.helpful}
                                      size="sm"
                                      onClick={() =>
                                        setMessageFeedback(activeConv.id, msg.id, 'HELPFUL')
                                      }
                                    >
                                      <ThumbsUp />
                                    </IconButton>
                                    <IconButton
                                      label={t.chat.notHelpful}
                                      size="sm"
                                      onClick={() =>
                                        setMessageFeedback(activeConv.id, msg.id, 'NOT_HELPFUL')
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
                      {chatAsking && (
                        <p className="pl-8 text-[13.5px] text-[color:var(--bjork-text-muted)]">
                          {activeChatDocs.length > 0 ? t.chat.searchingDocs : t.chat.thinking}
                        </p>
                      )}
                      <div ref={chatEndRef} />
                    </div>
                  )}
                </div>

                {/* Free-Floating Bottom AIChatInput (No Footer Box / No Horizontal Border Line!) */}
                <div className="bg-gradient-to-t from-[var(--bjork-bg)] via-[var(--bjork-bg)] to-transparent px-4 pb-4 pt-2 sm:px-6">
                  {voice.listening && (
                    <div className="mx-auto mb-2.5 flex max-w-3xl flex-wrap items-center justify-between gap-2 rounded-[12px] border border-[color:var(--blk-error)]/30 bg-[var(--blk-error-soft)] px-3.5 py-2 text-xs">
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <span className="size-2 shrink-0 rounded-full bg-[var(--blk-error)] animate-pulse" />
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
                      {activeChatDocs.map((doc) => (
                        <span
                          key={doc.id}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] px-2.5 py-0.5 text-[11px] font-medium"
                        >
                          {doc.mimeType.startsWith('image/') ? (
                            <ImageIcon size={11} />
                          ) : (
                            <FileText size={11} />
                          )}
                          <span className="max-w-[140px] truncate">{doc.fileName}</span>
                          <button
                            type="button"
                            onClick={() => detachDocFromActiveChat(doc.id)}
                            aria-label={`Remove ${doc.fileName} from this chat`}
                            title="Detach from this chat"
                          >
                            <X size={11} />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="mx-auto max-w-3xl">
                    <AIChatInput
                      value={chatDraft}
                      onChange={setChatDraft}
                      onSubmit={(text, pickedFiles) => void sendQuestion(text, pickedFiles)}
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
                      isLoading={chatAsking || uploadingFile}
                      isListening={voice.listening}
                      accept=".pdf,.docx,.txt,.md,.csv,.json,.png,.jpg,.jpeg,.webp,.bmp"
                      placeholder={
                        activeChatDocs.length > 0
                          ? t.chat.placeholderWithFiles
                          : t.chat.placeholderDefault
                      }
                      hint={t.chat.hint}
                    />
                  </div>
                </div>
              </section>
          )}

          {/* ==================== 1B. ADVOCATES DIRECTORY (0ms IN-SHELL) ==================== */}
          {view === 'advocates' && (
            <UserAdvocatesView
              lang={lang}
              onViewAdvocate={openAdvocateDetail}
              onOpenConversation={(convId, callType) => {
                setInitialMessageConvId(convId);
                if (callType) setInitialMessageCallType(callType);
                navigateToView('messages');
              }}
              onToast={toast}
            />
          )}

          {/* ==================== 1C. DEDICATED ADVOCATE PROFILE & CERTIFICATE PAGE ==================== */}
          {view === 'advocate-detail' && selectedAdvocateId && (
            <UserAdvocateDetailView
              advocateId={selectedAdvocateId}
              lang={lang}
              onBack={() => navigateToView('advocates')}
              onOpenConversation={(convId, callType) => {
                setInitialMessageConvId(convId);
                if (callType) setInitialMessageCallType(callType);
                navigateToView('messages');
              }}
              onToast={toast}
            />
          )}

          {/* ==================== 2. MESSAGES, AUDIO & VIDEO CALLS ==================== */}
          {view === 'messages' && authUser && (
            <LiveUserMessagesWorkspace
              authUser={authUser}
              lang={lang}
              initialConversationId={initialMessageConvId}
              initialCallType={initialMessageCallType}
              onConsumedInitialCall={() => {
                setInitialMessageCallType(null);
                try {
                  const url = new URL(window.location.href);
                  url.searchParams.delete('call');
                  window.history.replaceState({}, '', url.pathname + url.search);
                } catch {
                  // ignore
                }
              }}
              onOpenAdvocates={() => navigateToView('advocates')}
              onStartOutgoingCall={(call) => setOutgoingCall(call)}
              onToast={toast}
            />
          )}

          {/* ==================== 3. MY MATTERS (BJORK TABLE) ==================== */}
          {view === 'matters' && (
            <div className="flex flex-col gap-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="text-[24px] font-bold leading-[1.25] tracking-[-0.02em]">
                    {t.matters.title}
                  </h1>
                  <p className="mt-2 text-[13px] text-[color:var(--bjork-text-muted)]">
                    {t.matters.subtitle}
                  </p>
                </div>
                <BlockButton onClick={() => setNewMatterOpen(true)}>
                  <Plus aria-hidden="true" />
                  <span>{t.matters.newMatter}</span>
                </BlockButton>
              </div>

              {/* Bjork KPI Row */}
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {[
                  { label: t.matters.totalMatters, value: matters.length },
                  {
                    label: t.matters.activePreparing,
                    value: matters.filter((m) => m.status !== 'RESOLVED' && m.status !== 'ARCHIVED')
                      .length,
                  },
                  {
                    label: t.matters.checklistDone,
                    value: matters.reduce(
                      (acc, m) => acc + m.checklist.filter((c) => c.done).length,
                      0,
                    ),
                  },
                  {
                    label: t.matters.resolved,
                    value: matters.filter((m) => m.status === 'RESOLVED').length,
                  },
                ].map((k) => (
                  <article
                    key={k.label}
                    className="rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-4 shadow-[var(--bjork-shadow-surface)]"
                  >
                    <h3 className="text-[12.5px] font-medium text-[color:var(--bjork-text-muted)]">
                      {k.label}
                    </h3>
                    <p className="mt-2.5 font-mono text-[26px] font-semibold leading-none tabular-nums">
                      {k.value}
                    </p>
                  </article>
                ))}
              </div>

              {/* Bjork Matters Table */}
              <section className="overflow-hidden rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] shadow-[var(--bjork-shadow-surface)]">
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5">
                  <div className="flex items-baseline gap-2">
                    <h2 className="text-[13.5px] font-semibold">{t.matters.title}</h2>
                    <span className="font-mono text-[11.5px] tabular-nums text-[color:var(--bjork-text-soft)]">
                      {filteredMatters.length}
                    </span>
                  </div>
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
                        {st === 'ALL' ? t.matters.all : MATTER_STATUS_LABEL[st]}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-[13px]">
                    <thead>
                      <tr className="border-y border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] text-left font-mono text-[11px] uppercase tracking-[0.06em] text-[color:var(--bjork-text-soft)]">
                        <th className="px-4 py-2.5 font-medium">ID</th>
                        <th className="px-3 py-2.5 font-medium">{t.matters.matterCol}</th>
                        <th className="hidden px-3 py-2.5 font-medium md:table-cell">{t.matters.categoryCol}</th>
                        <th className="px-3 py-2.5 font-medium">{t.matters.checklistCol}</th>
                        <th className="px-4 py-2.5 font-medium">{t.matters.statusCol}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredMatters.map((m) => {
                        const doneCount = m.checklist.filter((c) => c.done).length;
                        return (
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
                            <td className="hidden px-3 py-3 text-[color:var(--bjork-text-medium)] md:table-cell">
                              {m.category}
                            </td>
                            <td className="px-3 py-3 font-mono text-[12px]">
                              {doneCount}/{m.checklist.length}
                            </td>
                            <td className="px-4 py-3">
                              <span className="inline-flex rounded-full bg-[var(--bjork-accent-soft)] px-2.5 py-0.5 text-[11.5px] font-medium text-[color:var(--blk-accent-ink)]">
                                {MATTER_STATUS_LABEL[m.status]}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* ==================== 4. FREE LEGAL AID & ADVOCATES ==================== */}
          {view === 'consultations' && (
            <div className="flex flex-col gap-5">
              <div>
                <h1 className="text-[24px] font-bold leading-[1.25] tracking-[-0.02em]">
                  {t.legalAid.title}
                </h1>
                <p className="mt-2 text-[13px] text-[color:var(--bjork-text-muted)]">
                  {t.legalAid.subtitle}
                </p>
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <section className="space-y-3 rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-6 shadow-[var(--bjork-shadow-surface)]">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bjork-accent-soft)] px-3 py-1 text-xs font-medium text-[color:var(--blk-accent-ink)]">
                    <Users size={13} />
                    <span>{t.advocates.title}</span>
                  </span>
                  <h2 className="text-lg font-semibold">{t.legalAid.connectAdvocateTitle}</h2>
                  <p className="text-[13.5px] leading-relaxed text-[color:var(--bjork-text-muted)]">
                    {t.legalAid.connectAdvocateSub}
                  </p>
                  <div className="pt-1">
                    <BlockButton onClick={() => navigateToView('advocates')}>
                      <span>{t.legalAid.openDirectory}</span>
                      <ArrowUpRight size={14} />
                    </BlockButton>
                  </div>
                </section>

                <section className="space-y-3 rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] p-6 shadow-[var(--bjork-shadow-surface)]">
                  <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-[color:var(--blk-accent-ink)]">
                    NALSA · India Code
                  </p>
                  <h2 className="text-lg font-semibold">{t.legalAid.title}</h2>
                  <p className="text-[13.5px] leading-relaxed text-[color:var(--bjork-text-muted)]">
                    {t.legalAid.subtitle}
                  </p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <a
                      href="https://nalsa.gov.in/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-8 items-center gap-1.5 rounded-[9px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] px-3 text-xs font-medium"
                    >
                      <span>NALSA · {t.legalAid.openPortal}</span>
                      <ArrowUpRight size={13} />
                    </a>
                    <a
                      href="https://www.indiacode.nic.in/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-8 items-center gap-1.5 rounded-[9px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] px-3 text-xs font-medium"
                    >
                      <span>India Code</span>
                      <ArrowUpRight size={13} />
                    </a>
                  </div>
                </section>
              </div>
            </div>
          )}

          {/* ==================== 5. SAVED & LEGAL GLOSSARY ==================== */}
          {view === 'saved' && (
            <div className="flex flex-col gap-5">
              <div>
                <h1 className="text-[24px] font-bold leading-[1.25] tracking-[-0.02em]">
                  {t.saved.title}
                </h1>
                <p className="mt-2 text-[13px] text-[color:var(--bjork-text-muted)]">
                  {t.saved.subtitle}
                </p>
              </div>

              <section className="rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-5 shadow-[var(--bjork-shadow-surface)]">
                <h2 className="text-[13.5px] font-semibold">
                  {t.saved.savedAnswers} ({savedMessages.length})
                </h2>
                {savedMessages.length === 0 ? (
                  <p className="mt-2 text-[13px] text-[color:var(--bjork-text-muted)]">
                    {t.saved.noSaved}
                  </p>
                ) : (
                  <div className="mt-3 space-y-3">
                    {savedMessages.map(({ convTitle, message }) => (
                      <div
                        key={message.id}
                        className="rounded-[12px] border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] p-4"
                      >
                        <p className="font-mono text-[11px] text-[color:var(--bjork-text-soft)]">
                          {convTitle}
                        </p>
                        <p className="mt-1.5 whitespace-pre-wrap text-[13.5px] leading-relaxed">
                          {message.text}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="space-y-4 rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-5 shadow-[var(--bjork-shadow-surface)]">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-[13.5px] font-semibold">{t.saved.glossaryTitle}</h2>
                  <label className="relative min-w-[200px] sm:w-64">
                    <span className="sr-only">{t.saved.glossarySearch}</span>
                    <Search
                      size={14}
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[color:var(--bjork-text-soft)]"
                    />
                    <input
                      className="cb-input h-9 pl-8 text-xs"
                      placeholder={t.saved.glossarySearch}
                      value={glossaryQuery}
                      onChange={(e) => setGlossaryQuery(e.target.value)}
                    />
                  </label>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredGlossary.map((g) => (
                    <div
                      key={g.term}
                      className="rounded-[12px] border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] p-4"
                    >
                      <p className="text-[13.5px] font-semibold">{g.term}</p>
                      <p className="mt-0.5 text-xs font-medium text-[color:var(--blk-accent-ink)]">
                        {g.hindi}
                      </p>
                      <p className="mt-2 text-xs leading-relaxed text-[color:var(--bjork-text-muted)]">
                        {g.explanation}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          )}

          {/* ==================== 6A. DEDICATED APPEARANCE & PALETTE PAGE ==================== */}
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
                  <BlockButton variant="secondary" size="sm" onClick={() => navigateToView('profile')}>
                    <span>{t.sidebar.profile}</span>
                  </BlockButton>
                  <BlockButton variant="secondary" size="sm" onClick={() => navigateToView('settings')}>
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
                        ? 'केवल ऐप इंटरफ़ेस की भाषा बदलें। पुरानी चैट अपनी मूल भाषा में रहती हैं और एआई स्वतः आपके प्रश्न की भाषा में उत्तर देता है।'
                        : 'Switch the application interface between English and Hindi. Existing chats stay in their original language, and the AI automatically replies in the language of each message.'}
                    </p>
                  </div>
                  <Segmented<UserLang>
                    label={t.settings.interfaceLanguage}
                    value={lang}
                    onChange={(next) => {
                      updateLang(next);
                      toast(next === 'hi' ? 'भाषा हिन्दी में बदली गई' : 'Language switched to English');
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
                  <Segmented<CorbelTheme>
                    label={t.settings.theme}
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

              {/* Live Surface Preview Card */}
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
                      ? 'आपकी चुनी हुई थीम और रंग पैलेट पूरे एआई सहायक, अधिवक्ता और संदेश कार्यक्षेत्र में तुरंत लागू होती है।'
                      : 'Your selected theme and palette apply instantaneously across AI Assistant, Advocates, Messages & Calls, and Matters.'}
                  </p>
                </div>
                <BlockButton size="sm" onClick={() => navigateToView('assistant')}>
                  <Sparkles size={13.5} />
                  <span>{lang === 'hi' ? 'एआई सहायक पर जाएँ' : 'Back to AI Assistant'}</span>
                </BlockButton>
              </section>
            </div>
          )}

          {/* ==================== 6B. DEDICATED PROFILE & ACCOUNT SECURITY PAGE ==================== */}
          {view === 'profile' && (
            <div className="flex max-w-4xl flex-col gap-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="text-[24px] font-bold leading-[1.25] tracking-[-0.02em]">
                    {t.sidebar.profile}
                  </h1>
                  <p className="mt-1.5 text-[13px] text-[color:var(--bjork-text-muted)]">
                    {lang === 'hi'
                      ? 'अपनी खाता पहचान, पासवर्ड और सक्रिय लॉग-इन सत्र प्रबंधित करें।'
                      : 'Manage your personal identity, password, email verification, and active sessions.'}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <BlockButton
                    variant="secondary"
                    size="sm"
                    onClick={() => navigateToView('appearance')}
                  >
                    <span>{t.sidebar.appearancePalette}</span>
                  </BlockButton>
                  <BlockButton variant="secondary" size="sm" onClick={() => navigateToView('settings')}>
                    <span>{t.sidebar.settings}</span>
                  </BlockButton>
                </div>
              </div>

              {/* Account Identity Banner */}
              <section className="flex flex-wrap items-center justify-between gap-4 rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] p-5 shadow-[var(--bjork-shadow-surface)]">
                <div className="flex items-center gap-3.5">
                  <InitialsAvatar name={userName} size={52} />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="truncate text-[17px] font-semibold">{userName}</h2>
                      {authUser && (
                        <span
                          className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                          style={{
                            background: authUser.emailVerified
                              ? 'var(--blk-success-soft)'
                              : 'var(--blk-warning-soft)',
                            color: authUser.emailVerified
                              ? 'var(--blk-success)'
                              : 'var(--blk-warning)',
                          }}
                        >
                          <ShieldCheck size={12} />
                          {authUser.emailVerified
                            ? lang === 'hi'
                              ? 'ईमेल सत्यापित'
                              : 'Email Verified'
                            : lang === 'hi'
                              ? 'ईमेल सत्यापन लंबित'
                              : 'Email Pending'}
                        </span>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-[color:var(--bjork-text-muted)]">
                      {userEmail} · {t.workspacePlan}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {authUser && !authUser.emailVerified && (
                    <BlockButton
                      variant="secondary"
                      size="sm"
                      disabled={resendingEmail}
                      onClick={() => void handleResendVerification()}
                    >
                      {resendingEmail
                        ? lang === 'hi'
                          ? 'भेज रहे हैं…'
                          : 'Sending…'
                        : lang === 'hi'
                          ? 'सत्यापन ईमेल पुनः भेजें'
                          : 'Resend Verification'}
                    </BlockButton>
                  )}
                  <BlockButton
                    variant="secondary"
                    size="sm"
                    onClick={() => void handleSignOut()}
                    disabled={signingOut}
                  >
                    <LogOut />
                    <span>{signingOut ? t.settings.signingOut : t.settings.signOut}</span>
                  </BlockButton>
                </div>
              </section>

              {/* Edit Personal Details */}
              <section className="space-y-4 rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-5 shadow-[var(--bjork-shadow-surface)]">
                <div>
                  <h2 className="text-[15px] font-semibold">{t.settings.profileTitle}</h2>
                  <p className="mt-0.5 text-xs text-[color:var(--bjork-text-muted)]">
                    {lang === 'hi'
                      ? 'यह नाम आपके कार्यक्षेत्र और अधिवक्ता बातचीत में दिखाई देता है।'
                      : 'This display name appears across your workspace and private advocate threads.'}
                  </p>
                </div>
                <form onSubmit={handleSaveProfile} className="space-y-3">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <label className="grid gap-1.5">
                      <span className="text-xs font-medium text-[color:var(--bjork-text-muted)]">
                        {t.settings.displayName}
                      </span>
                      <input
                        className="cb-input"
                        value={userName}
                        onChange={(e) => setUserName(e.target.value)}
                        required
                        minLength={2}
                      />
                    </label>
                    <label className="grid gap-1.5">
                      <span className="text-xs font-medium text-[color:var(--bjork-text-muted)]">
                        {t.settings.email}
                      </span>
                      <input className="cb-input opacity-75" value={userEmail} readOnly />
                    </label>
                  </div>
                  <div className="pt-1">
                    <BlockButton type="submit" disabled={profileSaving}>
                      {profileSaving ? t.settings.saving : t.settings.saveProfile}
                    </BlockButton>
                  </div>
                </form>
              </section>

              {/* Update Password */}
              {authUser && (
                <section className="space-y-4 rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-5 shadow-[var(--bjork-shadow-surface)]">
                  <div>
                    <h2 className="text-[15px] font-semibold">
                      {lang === 'hi' ? 'पासवर्ड और खाता सुरक्षा' : 'Password & Security'}
                    </h2>
                    <p className="mt-0.5 text-xs text-[color:var(--bjork-text-muted)]">
                      {lang === 'hi'
                        ? 'पासवर्ड बदलने पर अन्य सभी डिवाइस के सत्र सुरक्षित रूप से लॉग आउट हो जाते हैं।'
                        : 'Updating your password automatically revokes other active browser sessions.'}
                    </p>
                  </div>
                  <form onSubmit={handleChangePassword} className="space-y-3">
                    <div className="grid gap-3 sm:grid-cols-3">
                      <label className="grid gap-1.5">
                        <span className="text-xs font-medium text-[color:var(--bjork-text-muted)]">
                          {lang === 'hi' ? 'वर्तमान पासवर्ड' : 'Current Password'}
                        </span>
                        <input
                          type="password"
                          className="cb-input"
                          value={currentPassword}
                          onChange={(e) => setCurrentPassword(e.target.value)}
                          required
                        />
                      </label>
                      <label className="grid gap-1.5">
                        <span className="text-xs font-medium text-[color:var(--bjork-text-muted)]">
                          {lang === 'hi' ? 'नया पासवर्ड' : 'New Password'}
                        </span>
                        <input
                          type="password"
                          className="cb-input"
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          required
                          minLength={8}
                        />
                      </label>
                      <label className="grid gap-1.5">
                        <span className="text-xs font-medium text-[color:var(--bjork-text-muted)]">
                          {lang === 'hi' ? 'पासवर्ड की पुष्टि करें' : 'Confirm Password'}
                        </span>
                        <input
                          type="password"
                          className="cb-input"
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          required
                          minLength={8}
                        />
                      </label>
                    </div>
                    <BlockButton type="submit" variant="secondary" disabled={changingPassword}>
                      {changingPassword
                        ? lang === 'hi'
                          ? 'अपडेट हो रहा है…'
                          : 'Updating…'
                        : lang === 'hi'
                          ? 'पासवर्ड अपडेट करें'
                          : 'Update Password'}
                    </BlockButton>
                  </form>
                </section>
              )}

              {/* Active Sessions */}
              {authUser && (
                <section className="space-y-3 rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-5 shadow-[var(--bjork-shadow-surface)]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 className="text-[15px] font-semibold">{t.settings.activeSessions}</h2>
                      <p className="text-xs text-[color:var(--bjork-text-muted)]">
                        {t.settings.activeSessionsSub}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {sessions.filter((s) => !s.isCurrent).length > 0 && (
                        <BlockButton
                          variant="secondary"
                          size="sm"
                          disabled={revokingOthers}
                          onClick={() => void handleRevokeOtherSessions()}
                        >
                          {revokingOthers
                            ? lang === 'hi'
                              ? 'हटा रहे हैं…'
                              : 'Revoking…'
                            : lang === 'hi'
                              ? 'अन्य सभी लॉग आउट करें'
                              : 'Sign Out Others'}
                        </BlockButton>
                      )}
                      <BlockButton variant="secondary" size="sm" onClick={() => void loadSessions()}>
                        {t.settings.refresh}
                      </BlockButton>
                    </div>
                  </div>
                  {sessionsLoading ? (
                    <p className="text-xs text-[color:var(--bjork-text-muted)]">
                      {lang === 'hi' ? 'सक्रिय सत्र लोड हो रहे हैं…' : 'Loading active sessions…'}
                    </p>
                  ) : sessions.length === 0 ? (
                    <p className="text-xs text-[color:var(--bjork-text-muted)]">
                      {lang === 'hi'
                        ? 'कोई सक्रिय सत्र नहीं मिला।'
                        : 'No active session records found.'}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {sessions.map((s) => (
                        <div
                          key={s.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] px-4 py-3 text-xs"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium">
                              {s.userAgentSummary || 'Browser Session'}{' '}
                              {s.isCurrent && (
                                <span
                                  className="ml-1.5 rounded-full px-2 py-0.5 text-[10px] font-semibold"
                                  style={{
                                    background: 'var(--blk-success-soft)',
                                    color: 'var(--blk-success)',
                                  }}
                                >
                                  {t.settings.current}
                                </span>
                              )}
                            </p>
                            <p className="mt-0.5 font-mono text-[11px] text-[color:var(--bjork-text-soft)]">
                              {new Date(s.createdAt).toLocaleString()} ·{' '}
                              {new Date(s.expiresAt).toLocaleDateString()}
                            </p>
                          </div>
                          {!s.isCurrent && (
                            <BlockButton
                              variant="secondary"
                              size="sm"
                              onClick={() => void handleRevokeSession(s.id)}
                            >
                              {t.settings.revoke}
                            </BlockButton>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {/* DEACTIVATE OR PERMANENTLY DELETE ACCOUNT */}
              {authUser && (
                <AccountLifecycleSection
                  portal="user"
                  lang={lang}
                  onToast={toast}
                  onAccountEnded={() => {
                    try {
                      window.localStorage.removeItem(`inquirex_chats_${authUser.id}`);
                    } catch {
                      // ignore
                    }
                    clearAuthGuardCache();
                    router.replace('/auth/login');
                  }}
                />
              )}
            </div>
          )}

          {/* ==================== 6C. DEDICATED SETTINGS PAGE (VOICE, NOTIFICATIONS & PRIVACY) ==================== */}
          {view === 'settings' && (
            <div className="flex max-w-4xl flex-col gap-5">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h1 className="text-[24px] font-bold leading-[1.25] tracking-[-0.02em]">
                    {t.settings.title}
                  </h1>
                  <p className="mt-1.5 text-[13px] text-[color:var(--bjork-text-muted)]">
                    {lang === 'hi'
                      ? 'एआई वॉइस चेंजर, सूचनाएँ और DPDP गोपनीयता प्राथमिकताएँ नियंत्रित करें।'
                      : 'Configure AI voice & Read Aloud, workspace notifications, and DPDP privacy preferences.'}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  <BlockButton
                    variant="secondary"
                    size="sm"
                    onClick={() => navigateToView('appearance')}
                  >
                    <span>{t.sidebar.appearancePalette}</span>
                  </BlockButton>
                  <BlockButton variant="secondary" size="sm" onClick={() => navigateToView('profile')}>
                    <span>{t.sidebar.profile}</span>
                  </BlockButton>
                </div>
              </div>

              {/* VOICE & READ ALOUD (SARVAM AI MULTILINGUAL TTS) */}
              <section className="space-y-4 rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-5 shadow-[var(--bjork-shadow-surface)]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-[15px] font-semibold">{t.settings.voiceTitle}</h2>
                    <p className="mt-0.5 text-xs text-[color:var(--bjork-text-muted)]">
                      Sarvam AI ({tts.config?.model || 'bulbul:v4-flash'})
                    </p>
                  </div>
                  <span
                    className="inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                    style={{
                      background: tts.config?.configured
                        ? 'var(--blk-success-soft)'
                        : 'var(--blk-warning-soft)',
                      color: tts.config?.configured
                        ? 'var(--blk-success)'
                        : 'var(--blk-warning)',
                    }}
                  >
                    <Volume2 size={12} />
                    <span>
                      {tts.config?.configured ? t.settings.voiceReady : t.settings.voiceNotConfigured}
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

                {/* INTERACTIVE VOICE CHANGER (FEMALE / MALE PERSONAS WITH LIVE PREVIEW) */}
                <div className="space-y-3 border-t border-[color:var(--bjork-border)] pt-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-[13.5px] font-medium">
                        {lang === 'hi' ? 'वॉइस चेंजर (आवाज़ बदलें)' : 'Voice Changer'}
                      </p>
                      <p className="text-xs text-[color:var(--bjork-text-muted)]">
                        {lang === 'hi'
                          ? 'चैटबॉट और वॉइस मोड के लिए अपनी पसंदीदा आवाज़ चुनें और तुरंत सुनकर देखें।'
                          : 'Pick your preferred TTS voice for Read Aloud & Live Voice Mode, and preview any voice live.'}
                      </p>
                    </div>
                    <Segmented<'all' | 'female' | 'male'>
                      compact
                      label={lang === 'hi' ? 'आवाज़ फ़िल्टर' : 'Filter voices'}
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
                      .filter((s) => voiceGenderFilter === 'all' || s.gender === voiceGenderFilter)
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
                                toast(
                                  lang === 'hi'
                                    ? `आवाज़ "${s.label}" चुनी गई`
                                    : `TTS voice changed to ${s.label}`,
                                );
                              }
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                tts.stop();
                                tts.updatePrefs({ speaker: s.id });
                                toast(
                                  lang === 'hi'
                                    ? `आवाज़ "${s.label}" चुनी गई`
                                    : `TTS voice changed to ${s.label}`,
                                );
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
                                {s.gender === 'female'
                                  ? lang === 'hi'
                                    ? 'महिला'
                                    : 'Female'
                                  : lang === 'hi'
                                    ? 'पुरुष'
                                    : 'Male'}{' '}
                                · {s.style}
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
                                  ? lang === 'hi'
                                    ? 'लोड…'
                                    : 'Loading'
                                  : isPreviewPlaying
                                    ? lang === 'hi'
                                      ? 'रोकें'
                                      : 'Stop'
                                    : lang === 'hi'
                                      ? 'सुनें'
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
                          { code: 'en-IN', label: 'English (India)', nativeLabel: 'English', primary: true, shortCode: 'en' },
                          { code: 'hi-IN', label: 'Hindi', nativeLabel: 'हिन्दी', primary: true, shortCode: 'hi' },
                          { code: 'kn-IN', label: 'Kannada', nativeLabel: 'ಕನ್ನಡ', primary: true, shortCode: 'kn' },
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
                      small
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

              {/* NOTIFICATIONS */}
              <section className="space-y-2 rounded-[16px] border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-5 shadow-[var(--bjork-shadow-surface)]">
                <h2 className="text-[15px] font-semibold">{t.settings.notifications}</h2>
                {(
                  [
                    [
                      'matterReminders',
                      lang === 'hi'
                        ? 'मामले की जाँच सूची और तिथि अनुस्मारक'
                        : 'Matter checklist & date reminders',
                    ],
                    [
                      'documentProcessing',
                      lang === 'hi'
                        ? 'निजी RAG दस्तावेज़ और OCR पूर्णता सूचना'
                        : 'Private RAG document & OCR completion',
                    ],
                    [
                      'securityAlerts',
                      lang === 'hi'
                        ? 'खाता सुरक्षा और साइन-इन अलर्ट (आवश्यक)'
                        : 'Account security & sign-in alerts (required)',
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

              {/* DPDP PRIVACY */}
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
            </div>
          )}
        </motion.div>

        {/* Hidden global file upload input (works even from sidebar + button across all views) */}
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept=".pdf,.docx,.txt,.md,.csv,.json,.png,.jpg,.jpeg,.webp,.bmp"
          className="sr-only"
          onChange={(e) => {
            if (e.target.files?.length) {
              setView('assistant');
              void handleUploadPrivateFiles(e.target.files);
            }
          }}
        />

        {/* FLOATING SOURCE CITATION INSPECTOR SHEET */}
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
                <span>{t.legalAid.openPortal}</span>
                <ArrowUpRight size={14} />
              </a>
            ) : inspectedCitation?.documentType === 'KNOWLEDGE_BASE' ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[color:var(--bjork-text-muted)]">
                <Scale size={13} />
                <span>
                  {lang === 'hi'
                    ? 'Inquire-X प्रकाशित कानूनी ज्ञान आधार (Knowledge Base)'
                    : 'Inquire-X Published Legal Knowledge Base'}
                </span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[color:var(--bjork-text-muted)]">
                <Lock size={13} />
                <span>
                  {lang === 'hi'
                    ? 'निजी दस्तावेज़ वॉल्ट · केवल आपको दृश्यमान'
                    : 'Private User Vault · Strictly visible only to you'}
                </span>
              </span>
            )
          }
        >
          {inspectedCitation && (
            <>
              <div className="rounded-[12px] border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] p-4 space-y-1.5">
                <p className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[color:var(--bjork-text-soft)]">
                  {inspectedCitation.documentType}
                </p>
                <p className="text-base font-semibold">{inspectedCitation.title}</p>
                <p className="text-xs text-[color:var(--bjork-text-muted)]">
                  {inspectedCitation.authority} · {inspectedCitation.section} ·{' '}
                  {lang === 'hi' ? 'पृष्ठ' : 'Page'} {inspectedCitation.page}
                </p>
              </div>
              <div className="space-y-1.5">
                <h3 className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[color:var(--bjork-text-soft)]">
                  {lang === 'hi' ? 'प्राप्त अंश' : 'Retrieved Passage'}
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

        {/* MATTER DETAIL SHEET */}
        <CorbelSheet
          open={Boolean(selectedMatter)}
          onClose={() => setSelectedMatterId(null)}
          title={selectedMatter ? selectedMatter.referenceCode : 'Matter'}
          footer={
            selectedMatter &&
            MATTER_FLOW.indexOf(selectedMatter.status) < MATTER_FLOW.length - 1 ? (
              <BlockButton onClick={() => advanceMatterStatus(selectedMatter.id)}>
                Move to{' '}
                {MATTER_STATUS_LABEL[MATTER_FLOW[MATTER_FLOW.indexOf(selectedMatter.status) + 1]]}
              </BlockButton>
            ) : (
              <BlockButton onClick={() => setSelectedMatterId(null)}>Done</BlockButton>
            )
          }
        >
          {selectedMatter && (
            <>
              <div>
                <h3 className="text-base font-semibold">{selectedMatter.title}</h3>
                <p className="mt-1 text-xs leading-relaxed text-[color:var(--bjork-text-muted)]">
                  {selectedMatter.description}
                </p>
              </div>
              <div>
                <p className="mb-2 font-mono text-[10.5px] uppercase tracking-wider text-[color:var(--bjork-text-soft)]">
                  Inquire-X Workflow Stage (Not an Official Court Status)
                </p>
                <div className="grid grid-cols-3 gap-1.5">
                  {MATTER_FLOW.map((step, idx) => {
                    const reach = MATTER_FLOW.indexOf(selectedMatter.status);
                    const done = idx <= reach;
                    return (
                      <div
                        key={step}
                        className={`rounded-[9px] px-2.5 py-2 text-center text-[11px] font-semibold ${
                          done
                            ? 'bg-[var(--blk-accent-fill)] text-[color:var(--blk-accent-fill-ink)]'
                            : 'bg-[var(--bjork-panel)] text-[color:var(--bjork-text-soft)]'
                        }`}
                      >
                        {MATTER_STATUS_LABEL[step]}
                      </div>
                    );
                  })}
                </div>
              </div>
              <div>
                <h4 className="font-mono text-[10.5px] uppercase tracking-wider text-[color:var(--bjork-text-soft)]">
                  Document Preparation Checklist
                </h4>
                <div className="mt-2 space-y-2">
                  {selectedMatter.checklist.map((item) => (
                    <label
                      key={item.id}
                      className="flex cursor-pointer items-start gap-2.5 rounded-[10px] border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] px-3 py-2.5 text-xs"
                    >
                      <input
                        type="checkbox"
                        checked={item.done}
                        onChange={() => toggleChecklistItem(selectedMatter.id, item.id)}
                        className="mt-0.5 size-4"
                      />
                      <span className={item.done ? 'line-through opacity-60' : ''}>
                        {item.label}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
              <div>
                <h4 className="font-mono text-[10.5px] uppercase tracking-wider text-[color:var(--bjork-text-soft)]">
                  Questions to Ask an Advocate
                </h4>
                <ul className="mt-2 list-disc space-y-1.5 pl-5 text-xs text-[color:var(--bjork-text-muted)]">
                  {selectedMatter.prepQuestions.map((q) => (
                    <li key={q}>{q}</li>
                  ))}
                </ul>
              </div>
            </>
          )}
        </CorbelSheet>

        {/* NEW MATTER SHEET */}
        <CorbelSheet
          open={newMatterOpen}
          onClose={() => setNewMatterOpen(false)}
          title="Create Personal Matter"
        >
          <form onSubmit={handleCreateMatter} className="space-y-4">
            <label className="grid gap-1.5">
              <span className="text-xs font-medium text-[color:var(--bjork-text-muted)]">
                Matter title
              </span>
              <input
                className="cb-input"
                placeholder="e.g., Security deposit refund follow-up"
                value={newMatterTitle}
                onChange={(e) => setNewMatterTitle(e.target.value)}
                required
              />
            </label>
            <label className="grid gap-1.5">
              <span className="text-xs font-medium text-[color:var(--bjork-text-muted)]">
                Category
              </span>
              <select
                className="cb-input"
                value={newMatterCategory}
                onChange={(e) => setNewMatterCategory(e.target.value)}
              >
                <option>Property / Tenancy</option>
                <option>Labour / Employment</option>
                <option>Consumer</option>
                <option>Family</option>
                <option>Civil / Contract</option>
                <option>Other</option>
              </select>
            </label>
            <label className="grid gap-1.5">
              <span className="text-xs font-medium text-[color:var(--bjork-text-muted)]">
                Private notes
              </span>
              <textarea
                rows={4}
                className="cb-input h-auto py-2.5"
                placeholder="Summarize key facts or dates (stored privately)."
                value={newMatterDesc}
                onChange={(e) => setNewMatterDesc(e.target.value)}
              />
            </label>
            <BlockButton type="submit" className="w-full">
              Create Matter
            </BlockButton>
          </form>
        </CorbelSheet>

        {/* CHATGPT-STYLE LIVE CONVERSATIONAL VOICE MODE OVERLAY */}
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
          onAskQuestion={(spoken, detectedLang) => sendQuestion(spoken, [], detectedLang)}
          onSpeakReply={(messageId, text, langCode, onAudioStart) =>
            tts.play(messageId, text, langCode, tts.prefs.speaker, {
              fastFirstChunk: true,
              onAudioStart,
            })
          }
          onStopSpeaking={tts.stop}
        />

        {/* REAL-TIME AUDIO & VIDEO CALL OVERLAY ACROSS ENTIRE USER PORTAL */}
        {authUser && (
          <MatterCallOverlay
            currentUserId={authUser.id}
            outgoingCall={outgoingCall}
            onClearOutgoing={() => setOutgoingCall(null)}
            onNotice={toast}
          />
        )}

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
