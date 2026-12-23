"use client";

import {
  useEffect,
  useRef,
  useState,
  type ComponentType,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type SVGProps,
} from "react";
import {
  HelpCircle,
  LogOut,
  Menu,
  Moon,
  Palette,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  Sun,
  User as UserIcon,
  X,
} from "lucide-react";
import {
  BJORK_SHELL_CSS,
  BlockDrawer,
  IconButton,
  InitialsAvatar,
  Kbd,
  blockRoot,
  focusRing,
  useAnnouncer,
  useAppBlockTheme,
  useElementWidth,
  type AppBlockTheme,
  type BjorkPalette,
} from "@/components/ui/app-dashboard-shell-utils/app-block-kit";
import { cn } from "@/lib/utils";
import { UI_TEXT, type AppLang } from "@/lib/i18n";

export interface DashboardNavItem {
  id: string;
  label: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  badge?: string;
  href?: string;
  onClick?: () => void;
}

export interface DashboardNavGroup {
  label?: string;
  items: DashboardNavItem[];
}

export interface AppDashboardShellProps {
  workspace: { name: string; plan: string };
  user: { name: string; email: string };
  /** Items pinned sticky at the top of the sidebar (e.g. New chat, Advocates). Stay visible on scroll. */
  pinnedNav?: DashboardNavItem[];
  /** Standard nav groups that scroll naturally with the sidebar body. */
  nav: DashboardNavGroup[];
  /** Extra scrollable sidebar sections rendered right below `nav` (e.g. Pinned chats, Private Files, Recents). */
  sidebarScrollContent?: ReactNode;
  activeId: string;
  onNavigate: (id: string) => void;
  theme?: AppBlockTheme;
  onToggleTheme?: () => void;
  palette?: BjorkPalette;
  defaultCollapsed?: boolean;
  /** Optional sidebar quick search (triggered by the Search icon in sidebar top row). */
  sidebarSearchQuery?: string;
  onSidebarSearchChange?: (q: string) => void;
  sidebarSearchPlaceholder?: string;
  /** Top header search bar (for tables/directories). */
  searchQuery?: string;
  onSearchChange?: (q: string) => void;
  searchPlaceholder?: string;
  headerRight?: ReactNode;
  sidebarFooterCard?: ReactNode;
  onSignOut?: () => void;
  onAccountClick?: () => void;
  onOpenSettings?: () => void;
  onOpenAppearance?: () => void;
  onOpenHelp?: () => void;
  lang?: AppLang;
  className?: string;
  children: ReactNode;
}

const DRAWER_BELOW = 900;

export function AppDashboardShell({
  workspace,
  user,
  pinnedNav,
  nav,
  sidebarScrollContent,
  activeId,
  onNavigate,
  theme = "light",
  onToggleTheme,
  palette = "bjork",
  defaultCollapsed = false,
  sidebarSearchQuery,
  onSidebarSearchChange,
  sidebarSearchPlaceholder = "Search chats…",
  searchQuery,
  onSearchChange,
  searchPlaceholder = "Search workspace…",
  headerRight,
  sidebarFooterCard,
  onSignOut,
  onAccountClick,
  onOpenSettings,
  onOpenAppearance,
  onOpenHelp,
  lang = "en",
  className,
  children,
}: AppDashboardShellProps) {
  const t = UI_TEXT[lang];
  const { resolved } = useAppBlockTheme(theme);
  const rootRef = useRef<HTMLDivElement>(null);
  const width = useElementWidth(rootRef);
  const narrow = width > 0 && width < DRAWER_BELOW;

  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [sidebarScrolled, setSidebarScrolled] = useState(false);
  const [sidebarSearchOpen, setSidebarSearchOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);

  const searchRef = useRef<HTMLInputElement>(null);
  const sidebarSearchRef = useRef<HTMLInputElement>(null);
  const { region } = useAnnouncer();

  const allNavItems = [...(pinnedNav ?? []), ...nav.flatMap((g) => g.items)];
  const activeLabel =
    allNavItems.find((i) => i.id === activeId)?.label ??
    (activeId === "assistant"
      ? t.nav.assistant
      : activeId === "appearance"
        ? t.sidebar.appearancePalette
        : activeId === "profile"
          ? t.sidebar.profile
          : activeId === "verification"
            ? lang === "hi"
              ? "सत्यापन और प्रोफ़ाइल"
              : "Verification & Profile"
            : activeId === "settings"
              ? t.nav.settings
              : t.workspacePlan);

  useEffect(() => {
    if (!accountMenuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setAccountMenuOpen(false);
    };
    const onDown = (e: PointerEvent) => {
      if (!(e.target as HTMLElement).closest("[data-bjork-account-menu]")) {
        setAccountMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [accountMenuOpen]);

  useEffect(() => {
    if (sidebarSearchOpen) {
      window.setTimeout(() => sidebarSearchRef.current?.focus(), 30);
    }
  }, [sidebarSearchOpen]);

  const handleNav = (item: DashboardNavItem) => {
    if (item.onClick) {
      item.onClick();
      setDrawerOpen(false);
      return;
    }
    onNavigate(item.id);
    setDrawerOpen(false);
  };

  // "/" focuses search from anywhere unless already typing
  const onRootKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target as HTMLElement;
    if (target.closest("input, textarea, select, [contenteditable=true]")) return;
    if (searchRef.current) {
      event.preventDefault();
      searchRef.current.focus();
    } else if (onSidebarSearchChange && !collapsed) {
      event.preventDefault();
      setSidebarSearchOpen(true);
    }
  };

  const renderNavRow = (item: DashboardNavItem, isCollapsed: boolean, isPinned = false) => {
    const isActive = item.id === activeId && !item.onClick;
    const Icon = item.icon;
    return (
      <li key={item.id}>
        <a
          href={item.href ?? `#${item.id}`}
          onClick={(e) => {
            if (!item.href || item.onClick) {
              e.preventDefault();
              handleNav(item);
            } else {
              setDrawerOpen(false);
            }
          }}
          aria-current={isActive ? "page" : undefined}
          title={isCollapsed ? item.label : undefined}
          className={cn(
            "group relative flex h-9 items-center gap-2.5 rounded-[10px] text-[13.5px] transition-colors duration-150",
            isCollapsed ? "justify-center px-0" : "px-2.5",
            isActive
              ? "bg-[var(--bjork-surface)] font-medium text-[color:var(--bjork-text)] shadow-[var(--bjork-shadow-soft),0_0_0_1px_var(--bjork-border)]"
              : isPinned
                ? "font-medium text-[color:var(--bjork-text-strong)] hover:bg-[var(--bjork-surface-hover)] hover:text-[color:var(--bjork-text)]"
                : "text-[color:var(--bjork-text-medium)] hover:bg-[var(--bjork-surface-hover)] hover:text-[color:var(--bjork-text)]",
            focusRing,
          )}
        >
          {isActive && (
            <span
              aria-hidden="true"
              className="absolute -left-2.5 top-2 h-5 w-[3px] rounded-r-full bg-[var(--bjork-accent)]"
            />
          )}
          <Icon
            aria-hidden="true"
            className={cn(
              "size-[17px] shrink-0",
              isActive
                ? "text-[color:var(--blk-accent-ink)]"
                : "text-[color:var(--bjork-text-muted)] group-hover:text-[color:var(--bjork-text)]",
            )}
          />
          {isCollapsed ? (
            <span className="sr-only">{item.label}</span>
          ) : (
            <>
              <span className="min-w-0 flex-1 truncate">{item.label}</span>
              {item.badge && (
                <span
                  className={cn(
                    "rounded-[6px] px-1.5 py-px font-mono text-[11px] tabular-nums",
                    item.badge === "Live" || item.badge === "New"
                      ? "bg-[var(--bjork-accent-soft)] text-[color:var(--blk-accent-ink)]"
                      : "bg-[var(--bjork-surface-active)] text-[color:var(--bjork-text-muted)]",
                  )}
                >
                  {item.badge}
                </span>
              )}
            </>
          )}
          {isCollapsed && item.badge && (
            <span
              aria-hidden="true"
              className="absolute right-1.5 top-1.5 size-1.5 rounded-full bg-[var(--bjork-accent)]"
            />
          )}
        </a>
      </li>
    );
  };

  const renderSidebar = (mode: "rail" | "drawer") => {
    const isCollapsed = mode === "rail" && collapsed;

    return (
      <>
        {/* 1. FIXED SIDEBAR TOP BAR (Brand + Search + Collapse, matching Refrence.mp4) */}
        <div
          className={cn(
            "flex h-14 shrink-0 items-center gap-1.5 border-b border-[color:var(--bjork-border)]",
            isCollapsed ? "justify-center px-2" : "px-3",
          )}
        >
          <button
            type="button"
            onClick={() => onNavigate("assistant")}
            className={cn(
              "flex min-w-0 flex-1 items-center gap-2.5 rounded-[10px] p-1 text-left transition-colors duration-150 hover:bg-[var(--bjork-surface-hover)]",
              isCollapsed && "flex-none",
              focusRing,
            )}
            title={isCollapsed ? workspace.name : undefined}
          >
            <WorkspaceMark />
            {!isCollapsed && (
              <span className="min-w-0 flex-1 truncate text-[14.5px] font-semibold tracking-[-0.015em]">
                {workspace.name}
              </span>
            )}
          </button>

          {!isCollapsed && onSidebarSearchChange && (
            <IconButton
              label="Search chat history"
              size="sm"
              pressed={sidebarSearchOpen}
              onClick={() => {
                setSidebarSearchOpen((open) => {
                  if (open) onSidebarSearchChange("");
                  return !open;
                });
              }}
            >
              <Search />
            </IconButton>
          )}

          {mode === "rail" && !isCollapsed && (
            <IconButton
              label="Collapse sidebar"
              size="sm"
              onClick={() => setCollapsed(true)}
              aria-expanded={true}
            >
              <PanelLeftClose />
            </IconButton>
          )}

          {mode === "drawer" && (
            <IconButton label="Close navigation" size="sm" onClick={() => setDrawerOpen(false)}>
              <X />
            </IconButton>
          )}
        </div>

        {/* Optional expandable sidebar search box */}
        {!isCollapsed && sidebarSearchOpen && onSidebarSearchChange && (
          <div className="shrink-0 border-b border-[color:var(--bjork-border)] px-2.5 py-2">
            <label className="relative flex items-center">
              <span className="sr-only">{sidebarSearchPlaceholder}</span>
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-2.5 size-3.5 text-[color:var(--bjork-text-soft)]"
              />
              <input
                ref={sidebarSearchRef}
                type="search"
                value={sidebarSearchQuery ?? ""}
                onChange={(e) => onSidebarSearchChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    onSidebarSearchChange("");
                    setSidebarSearchOpen(false);
                  }
                }}
                placeholder={sidebarSearchPlaceholder}
                className="h-8 w-full rounded-[8px] border border-[color:var(--bjork-border)] bg-[var(--bjork-field)] pl-8 pr-2.5 text-[12.5px] text-[color:var(--bjork-text)] outline-none placeholder:text-[color:var(--bjork-text-soft)] focus-visible:border-[color:var(--bjork-accent)]"
              />
            </label>
          </div>
        )}

        {/* 2. UNIFIED SCROLLABLE SIDEBAR BODY:
               - Sticky top pinned actions (e.g. New chat + Advocates) stay visible as you scroll!
               - Secondary nav items scroll naturally underneath!
               - Pinned chats, Private Files, and Recents live directly below in the same scroll area! */}
        <div
          onScroll={(e) => {
            const top = e.currentTarget.scrollTop;
            setSidebarScrolled((prev) => (prev !== top > 8 ? top > 8 : prev));
          }}
          className="bjork-scroll relative flex-1 overflow-y-auto overscroll-contain"
        >
          {/* Sticky Pinned Top Items (always visible when scrolling chat history) */}
          {pinnedNav && pinnedNav.length > 0 && (
            <div
              className={cn(
                "sticky top-0 z-10 bg-[var(--bjork-panel)] pb-1.5 pt-2.5 transition-shadow duration-150",
                isCollapsed ? "px-2" : "px-2.5",
                sidebarScrolled &&
                  "border-b border-[color:var(--bjork-border)] shadow-[0_8px_16px_-10px_rgba(0,0,0,0.22)]",
              )}
            >
              <ul className="flex flex-col gap-0.5">
                {pinnedNav.map((item) => renderNavRow(item, isCollapsed, true))}
              </ul>
            </div>
          )}

          {/* Secondary Nav Items (scroll naturally out of view as chat history scrolls up) */}
          <nav
            aria-label="Workspace sections"
            className={cn(
              isCollapsed ? "px-2 py-1.5" : "px-2.5 pb-2 pt-0.5",
              (!pinnedNav || pinnedNav.length === 0) && "pt-2.5",
            )}
          >
            {nav.map((group, gi) => (
              <div key={group.label ?? gi} className={cn(gi > 0 && "mt-3.5")}>
                {group.label &&
                  (isCollapsed ? (
                    <div
                      aria-hidden="true"
                      className="mx-auto mb-2 h-px w-6 bg-[var(--bjork-border)]"
                    />
                  ) : (
                    <h2 className="mb-1 px-2.5 font-mono text-[10.5px] uppercase tracking-[0.1em] text-[color:var(--bjork-text-soft)]">
                      {group.label}
                    </h2>
                  ))}
                <ul className="flex flex-col gap-0.5">
                  {group.items.map((item) => renderNavRow(item, isCollapsed, false))}
                </ul>
              </div>
            ))}
          </nav>

          {/* Integrated Chat History & Private Vault (hidden only when collapsed to 64px icon rail) */}
          {!isCollapsed && sidebarScrollContent && (
            <div className="px-2.5 pb-4 pt-2">{sidebarScrollContent}</div>
          )}
        </div>

        {/* 3. FIXED SIDEBAR FOOTER WITH FLOATING PROFILE POPOVER (matching Refrence.mp4 00:14) */}
        <div
          data-bjork-account-menu=""
          className={cn(
            "relative shrink-0 border-t border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] p-2.5",
            isCollapsed && "px-2",
          )}
        >
          {!isCollapsed && sidebarFooterCard && <div className="mb-2">{sidebarFooterCard}</div>}

          {/* Floating Account Popover Menu */}
          {accountMenuOpen && (
            <div
              role="menu"
              aria-label="Account menu"
              className={cn(
                "absolute bottom-[calc(100%+8px)] z-50 w-[236px] overflow-hidden rounded-[16px] border border-[color:var(--bjork-border-strong)] bg-[var(--bjork-menu)] p-1.5 shadow-[var(--bjork-shadow-menu)] backdrop-blur-xl",
                isCollapsed ? "left-2" : "inset-x-2.5 w-auto",
              )}
            >
              <div className="flex items-center gap-2.5 rounded-[10px] px-2.5 py-2">
                <InitialsAvatar name={user.name} size={30} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13px] font-semibold leading-tight">{user.name}</p>
                  <p className="truncate text-[11px] text-[color:var(--bjork-text-muted)]">
                    {user.email}
                  </p>
                </div>
              </div>

              <div className="my-1 h-px bg-[var(--bjork-border)]" />

              {onOpenAppearance && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    setDrawerOpen(false);
                    onOpenAppearance();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-left text-[13px] text-[color:var(--bjork-text)] hover:bg-[var(--bjork-surface-hover)]"
                >
                  <Palette className="size-4 text-[color:var(--bjork-text-muted)]" />
                  <span>{t.sidebar.appearancePalette}</span>
                </button>
              )}

              {onAccountClick && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    setDrawerOpen(false);
                    onAccountClick();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-left text-[13px] text-[color:var(--bjork-text)] hover:bg-[var(--bjork-surface-hover)]"
                >
                  <UserIcon className="size-4 text-[color:var(--bjork-text-muted)]" />
                  <span>{t.sidebar.profile}</span>
                </button>
              )}

              {(onOpenSettings || onAccountClick) && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    setDrawerOpen(false);
                    (onOpenSettings ?? onAccountClick)?.();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-left text-[13px] text-[color:var(--bjork-text)] hover:bg-[var(--bjork-surface-hover)]"
                >
                  <Settings className="size-4 text-[color:var(--bjork-text-muted)]" />
                  <span>{t.sidebar.settings}</span>
                </button>
              )}

              {onOpenHelp && (
                <>
                  <div className="my-1 h-px bg-[var(--bjork-border)]" />
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      setDrawerOpen(false);
                      onOpenHelp();
                    }}
                    className="flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-left text-[13px] text-[color:var(--bjork-text)] hover:bg-[var(--bjork-surface-hover)]"
                  >
                    <HelpCircle className="size-4 text-[color:var(--bjork-text-muted)]" />
                    <span>{t.sidebar.helpLegalAid}</span>
                  </button>
                </>
              )}

              {onSignOut && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setAccountMenuOpen(false);
                    onSignOut();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-left text-[13px] text-[color:var(--blk-error)] hover:bg-[var(--blk-error-soft)]"
                >
                  <LogOut className="size-4" />
                  <span>{t.sidebar.logOut}</span>
                </button>
              )}
            </div>
          )}

          <div className={cn("flex items-center gap-1", isCollapsed ? "flex-col" : "")}>
            <button
              type="button"
              onClick={() => setAccountMenuOpen((o) => !o)}
              aria-expanded={accountMenuOpen}
              aria-haspopup="menu"
              className={cn(
                "flex min-w-0 items-center gap-2.5 rounded-[10px] p-1.5 text-left transition-colors duration-150 hover:bg-[var(--bjork-surface-hover)]",
                isCollapsed ? "flex-none" : "flex-1",
                focusRing,
              )}
              aria-label={`Account menu: ${user.name}`}
            >
              <InitialsAvatar name={user.name} size={30} />
              {!isCollapsed && (
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium leading-snug">
                    {user.name}
                  </span>
                  <span className="block truncate text-[11px] leading-snug text-[color:var(--bjork-text-muted)]">
                    {workspace.plan}
                  </span>
                </span>
              )}
            </button>

            {mode === "rail" && isCollapsed && (
              <IconButton
                label="Expand sidebar"
                size="sm"
                onClick={() => setCollapsed(false)}
                aria-expanded={false}
              >
                <PanelLeftOpen />
              </IconButton>
            )}
          </div>
        </div>
      </>
    );
  };

  return (
    <div
      ref={rootRef}
      data-theme={resolved}
      data-palette={palette}
      className={cn(blockRoot, "h-[100dvh]", className)}
      onKeyDown={onRootKeyDown}
    >
      <style>{BJORK_SHELL_CSS}</style>

      {!narrow && (
        <aside
          aria-label="Primary"
          className={cn(
            "relative z-20 flex h-full shrink-0 flex-col border-r border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] transition-[width] duration-[240ms] ease-[cubic-bezier(0.32,0.72,0,1)] motion-reduce:transition-none",
            collapsed ? "w-[64px]" : "w-[262px]",
          )}
        >
          {renderSidebar("rail")}
        </aside>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-[color:var(--bjork-border)] bg-[var(--bjork-bg)] px-3 md:px-5">
          {narrow && (
            <IconButton
              label="Open navigation"
              onClick={() => setDrawerOpen(true)}
              aria-expanded={drawerOpen}
            >
              <Menu />
            </IconButton>
          )}
          <nav aria-label="Breadcrumb" className="min-w-0">
            <ol className="flex min-w-0 items-center gap-1.5 text-[13px]">
              <li className="hidden truncate text-[color:var(--bjork-text-muted)] sm:block">
                {workspace.name}
              </li>
              <li
                aria-hidden="true"
                className="hidden text-[color:var(--bjork-text-faint)] sm:block"
              >
                /
              </li>
              <li
                aria-current="page"
                className="truncate font-medium text-[color:var(--bjork-text)]"
              >
                {activeLabel}
              </li>
            </ol>
          </nav>

          <div className="ml-auto flex items-center gap-1.5">
            {onSearchChange && (
              <label className="group relative hidden items-center md:flex">
                <span className="sr-only">{searchPlaceholder}</span>
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-2.5 size-[15px] text-[color:var(--bjork-text-soft)]"
                />
                <input
                  ref={searchRef}
                  type="search"
                  value={searchQuery ?? ""}
                  onChange={(e) => onSearchChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape" && searchQuery) {
                      e.stopPropagation();
                      onSearchChange("");
                    }
                  }}
                  placeholder={searchPlaceholder}
                  className="h-8 w-[200px] rounded-[9px] border border-[color:var(--bjork-border)] bg-[var(--bjork-field)] pl-8 pr-8 text-[13px] text-[color:var(--bjork-text)] shadow-[var(--bjork-shadow-soft)] outline-none transition-[border-color,box-shadow,width] duration-200 ease-out placeholder:text-[color:var(--bjork-text-soft)] focus:w-[250px] focus-visible:border-[color:var(--bjork-accent)] focus-visible:ring-[3px] focus-visible:ring-[color:var(--bjork-accent-soft)] [&::-webkit-search-cancel-button]:hidden"
                />
                <Kbd className="pointer-events-none absolute right-2 group-focus-within:opacity-0">
                  /
                </Kbd>
              </label>
            )}

            {headerRight}

            {onToggleTheme && (
              <IconButton
                label={resolved === "dark" ? "Switch to light mode" : "Switch to dark mode"}
                onClick={onToggleTheme}
              >
                {resolved === "dark" ? <Sun /> : <Moon />}
              </IconButton>
            )}
          </div>
        </header>

        <main className="bjork-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {children}
        </main>
      </div>

      {narrow && (
        <BlockDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} label="Navigation">
          {renderSidebar("drawer")}
        </BlockDrawer>
      )}
      {region}
    </div>
  );
}

function WorkspaceMark() {
  return (
    <span
      aria-hidden="true"
      className="relative grid size-7 shrink-0 place-items-center overflow-hidden rounded-[8px] bg-[var(--blk-accent-fill)] shadow-[inset_0_1px_0_rgba(255,255,255,0.28),0_1px_2px_rgba(0,0,0,0.2)]"
    >
      <svg viewBox="0 0 24 24" className="size-[15px]" fill="none">
        <path
          d="M6 4h3.5v16H6V4zm5.2 8c2.6-.9 4.5-3.4 5.3-8H19c-.9 4.4-2.5 7-5.1 8 2.6 1 4.2 3.6 5.1 8h-2.5c-.8-4.6-2.7-7.1-5.3-8z"
          fill="var(--blk-accent-fill-ink)"
        />
      </svg>
    </span>
  );
}

export default AppDashboardShell;
