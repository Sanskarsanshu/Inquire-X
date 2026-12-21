'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BadgeCheck,
  Briefcase,
  Globe,
  Info,
  MapPin,
  MessageSquare,
  PhoneCall,
  RefreshCw,
  Search,
  Video,
  X,
} from 'lucide-react';
import {
  BlockButton,
  IconButton,
} from '@/components/ui/app-dashboard-shell-utils/app-block-kit';
import {
  CorbelAvatar,
  Segmented,
  initialsOf,
} from '@/components/ui/corbel-shell';
import {
  ApiClientError,
  advocatesApi,
  conversationsApi,
  type ConversationSummary,
  type PublicAdvocate,
} from '@/lib/api';
import { connectInquireSocket } from '@/lib/socket';
import { UI_TEXT, type AppLang } from '@/lib/i18n';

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

// In-memory cache so switching to Advocates is 0ms instant with zero skeleton flash
let cachedAdvocatesList: PublicAdvocate[] | null = null;
let cachedConversationsList: ConversationSummary[] | null = null;

function hueFromText(text: string): number {
  let h = 0;
  for (let i = 0; i < text.length; i++) {
    h = (h * 31 + text.charCodeAt(i)) % 360;
  }
  return h;
}

export interface UserAdvocatesViewProps {
  lang?: AppLang;
  onViewAdvocate: (advocateId: string) => void;
  onOpenConversation: (conversationId: string, callType?: 'AUDIO' | 'VIDEO') => void;
  onToast: (text: string) => void;
}

export function UserAdvocatesView({
  lang = 'en',
  onViewAdvocate,
  onOpenConversation,
  onToast,
}: UserAdvocatesViewProps) {
  const t = UI_TEXT[lang].advocates;
  const [advocates, setAdvocates] = useState<PublicAdvocate[]>(() => cachedAdvocatesList ?? []);
  const [conversations, setConversations] = useState<ConversationSummary[]>(
    () => cachedConversationsList ?? [],
  );
  const [directoryDisabled, setDirectoryDisabled] = useState(false);
  const [loading, setLoading] = useState<boolean>(() => cachedAdvocatesList === null);
  const [refreshing, setRefreshing] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [practiceArea, setPracticeArea] = useState('ALL');
  const [language, setLanguage] = useState('ALL');
  const [viewFilter, setViewFilter] = useState<DirectoryViewFilter>('ALL');

  const [connectingId, setConnectingId] = useState<string | null>(null);

  const loadData = useCallback(async (isSilent = false) => {
    if (isSilent) setRefreshing(true);
    else if (cachedAdvocatesList === null) setLoading(true);

    try {
      const [convResult, advResult] = await Promise.allSettled([
        conversationsApi.list(),
        advocatesApi.list(),
      ]);

      if (convResult.status === 'fulfilled') {
        cachedConversationsList = convResult.value;
        setConversations(convResult.value);
      }

      if (advResult.status === 'fulfilled') {
        cachedAdvocatesList = advResult.value.advocates;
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
    void loadData(cachedAdvocatesList !== null);
  }, [loadData]);

  // Live online presence updates
  useEffect(() => {
    const socket = connectInquireSocket();
    const onPresence = (ev: { userId: string; isOnline: boolean }) => {
      setConversations((prev) => {
        const next = prev.map((c) =>
          c.peerUserId === ev.userId ? { ...c, peerOnline: ev.isOnline } : c,
        );
        cachedConversationsList = next;
        return next;
      });
    };
    socket.on('presence:update', onPresence);
    return () => {
      socket.off('presence:update', onPresence);
    };
  }, []);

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

  const chattedCount = useMemo(
    () => advocates.filter((a) => Boolean(a.existingConversation || convByAdvocateId.has(a.id))).length,
    [advocates, convByAdvocateId],
  );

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

  const handleQuickAdvocateAction = async (
    adv: PublicAdvocate,
    mode: 'CHAT' | 'AUDIO' | 'VIDEO',
  ) => {
    if (connectingId) return;

    const existingConvId =
      adv.existingConversation?.conversationId ?? convByAdvocateId.get(adv.id)?.id;

    if (existingConvId) {
      onOpenConversation(existingConvId, mode === 'CHAT' ? undefined : mode);
      return;
    }

    setConnectingId(adv.id);
    try {
      const res = await advocatesApi.startConversation(adv.id, {
        matterTitle: `Consultation with ${adv.publicDisplayName}`,
        category: adv.practiceAreas[0] || 'Civil / Contract',
      });
      // Refresh cache silently and jump instantly into Messages & Calls
      void loadData(true);
      onOpenConversation(res.conversationId, mode === 'CHAT' ? undefined : mode);
    } catch (err) {
      onToast(err instanceof ApiClientError ? err.message : 'Could not connect with advocate.');
    } finally {
      setConnectingId(null);
    }
  };

  const handleOpenAdvocatePage = (adv: PublicAdvocate) => {
    onViewAdvocate(adv.id);
  };

  return (
    <div className="flex flex-col gap-6">
      {/* CLEAN, FOCUSED HEADER */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-[-0.025em] text-[color:var(--bjork-text)] sm:text-[26px]">
            {t.title}
          </h1>
          <p className="mt-1 text-[13.5px] text-[color:var(--bjork-text-muted)]">
            {t.subtitle}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="rounded-full border border-[color:var(--bjork-border)] bg-[var(--bjork-surface-muted)] p-0.5">
            <Segmented<DirectoryViewFilter>
              compact
              label="Filter advocates"
              value={viewFilter}
              onChange={setViewFilter}
              items={[
                { id: 'ALL', label: `${t.filterAll} (${advocates.length})` },
                { id: 'AVAILABLE', label: t.filterAvailable },
                {
                  id: 'CHATTED',
                  label: chattedCount > 0 ? `${t.filterMyChats} (${chattedCount})` : t.filterMyChats,
                },
              ]}
            />
          </div>
          <IconButton
            label="Refresh advocates"
            disabled={refreshing}
            onClick={() => void loadData(true)}
          >
            <RefreshCw className={refreshing ? 'animate-spin' : ''} />
          </IconButton>
        </div>
      </div>

      {directoryDisabled ? (
        <div className="rounded-2xl border border-[color:var(--blk-warning)]/25 bg-[var(--blk-warning-soft)] p-5 text-[color:var(--blk-warning)]">
          <p className="flex items-center gap-2 text-sm font-semibold">
            <AlertTriangle size={16} aria-hidden="true" />
            <span>{t.disabledTitle}</span>
          </p>
          <p className="mt-1 text-xs leading-relaxed opacity-90">{t.disabledSub}</p>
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
                  placeholder={t.searchPlaceholder}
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
                    {l === 'ALL' ? t.allLanguages : l}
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
                    {area === 'ALL' ? t.allAreas : area}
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
                  {t.reset}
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
                {viewFilter === 'CHATTED' ? t.emptyChattedTitle : t.emptyFilterTitle}
              </p>
              <p className="mx-auto mt-1 max-w-sm text-[13px] text-[color:var(--bjork-text-muted)]">
                {viewFilter === 'CHATTED' ? t.emptyChattedSub : t.emptyFilterSub}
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
                  {t.showAll}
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
                const isBusy = connectingId === adv.id;

                return (
                  <article
                    key={adv.id}
                    className="group flex flex-col justify-between gap-4 rounded-2xl border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] p-5 shadow-[var(--bjork-shadow-soft)] transition-all hover:border-[color:var(--bjork-border-strong)]"
                  >
                    <div className="space-y-3.5">
                      <div className="flex items-start gap-3">
                        <button
                          type="button"
                          onClick={() => handleOpenAdvocatePage(adv)}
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
                          />
                        </button>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenAdvocatePage(adv)}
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
                              {adv.yearsOfExperience
                                ? ` · ${adv.yearsOfExperience} ${t.yrsSuffix}`
                                : ''}
                            </span>
                          </p>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          {unread > 0 ? (
                            <span className="rounded-full bg-[var(--blk-error)] px-2 py-0.5 text-[10.5px] font-semibold text-white">
                              {unread} {t.newSuffix}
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
                              {adv.availabilityStatus === 'AVAILABLE'
                                ? t.availableBadge
                                : t.byApptBadge}
                            </span>
                          )}
                        </div>
                      </div>

                      {adv.professionalBio && (
                        <p className="line-clamp-2 text-[13px] leading-relaxed text-[color:var(--bjork-text-medium)]">
                          {adv.professionalBio}
                        </p>
                      )}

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

                    <div className="flex items-center gap-1.5 border-t border-[color:var(--bjork-border-muted)] pt-3.5">
                      <BlockButton
                        variant="secondary"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => void handleQuickAdvocateAction(adv, 'CHAT')}
                        className="flex-1"
                      >
                        <MessageSquare />
                        <span>{hasChat ? t.chat : t.message}</span>
                      </BlockButton>

                      <BlockButton
                        variant="secondary"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => void handleQuickAdvocateAction(adv, 'AUDIO')}
                        title={t.audio}
                      >
                        <PhoneCall />
                        <span>{t.audio}</span>
                      </BlockButton>

                      <BlockButton
                        variant="primary"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => void handleQuickAdvocateAction(adv, 'VIDEO')}
                        title={t.video}
                      >
                        <Video />
                        <span>{t.video}</span>
                      </BlockButton>

                      <IconButton
                        label={`Full profile for ${adv.publicDisplayName}`}
                        size="sm"
                        onClick={() => handleOpenAdvocatePage(adv)}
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
  );
}
