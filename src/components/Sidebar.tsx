"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  Home,
  Search,
  Library,
  Settings,
  Heart,
  Clock,
  FolderDown,
  Plus,
  ListMusic,
  LayoutGrid,
  Pin,
  X,
  LogOut,
  Users,
} from "lucide-react";
import type { AuthUser, Playlist, Track } from "@/lib/types";
import { BrandLogo } from "./BrandLogo";

export type AppView =
  | { type: "home" }
  | { type: "search" }
  | { type: "genres" }
  | { type: "settings" }
  | { type: "playlists" }
  | { type: "library"; section: "likes" | "history" | "local" }
  | { type: "playlist"; id: string }
  | { type: "artist"; id: string }
  | { type: "album"; id: string };

interface SidebarProps {
  view: AppView;
  isPlaying: boolean;
  currentTrack?: Track | null;
  likesCount: number;
  historyCount: number;
  localCount: number;
  playlists: Playlist[];
  mobileOpen: boolean;
  onCloseMobile: () => void;
  onNavigate: (view: AppView) => void;
  onCreatePlaylist: () => void;
  onExpandNowPlaying?: () => void;
  authUser?: AuthUser | null;
  onLogout?: () => void;
  onSwitchAccount?: () => void;
}

export function Sidebar({
  view,
  isPlaying,
  currentTrack = null,
  likesCount,
  historyCount,
  localCount,
  playlists,
  mobileOpen,
  onCloseMobile,
  onNavigate,
  onCreatePlaylist,
  onExpandNowPlaying,
  authUser = null,
  onLogout,
  onSwitchAccount,
}: SidebarProps) {
  const go = (next: AppView) => {
    onNavigate(next);
    onCloseMobile();
  };

  const navBtnClass = (active: boolean) =>
    `group relative flex w-full items-center gap-3 rounded-md px-3 py-2 text-[13.5px] font-medium transition-all duration-200 ${
      active ? "text-ink" : "text-ink-muted hover:bg-ink/[0.045] hover:text-ink hover:translate-x-[2px]"
    }`;

  const renderContent = (scope: string) => {
    const activePill = (
      <motion.span
        layoutId={`sidebarActivePill-${scope}`}
        transition={{ type: "spring", stiffness: 380, damping: 32 }}
        className="absolute inset-0 rounded-md bg-gradient-to-r from-accent/[0.18] via-surface-elevated to-surface-elevated hairline-box border-accent/25"
      >
        <span className="absolute left-0 top-2 bottom-2 w-[2.5px] rounded-full bg-accent shadow-[0_0_10px_rgba(var(--tint-rgb),0.75)]" />
      </motion.span>
    );

    return (
      <aside className="flex h-full w-[240px] flex-col bg-[#161614]/95 backdrop-blur-lg hairline-r select-none">
      {/* Логотип */}
      <div className="flex h-[64px] items-center justify-between px-5 shrink-0">
        <BrandLogo isPlaying={isPlaying} onClick={() => go({ type: "home" })} />
        <button
          type="button"
          onClick={onCloseMobile}
          className="flex md:hidden h-8 w-8 items-center justify-center rounded-sm text-ink-muted hover:text-ink"
          aria-label="Закрыть меню"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Основная навигация */}
      <nav className="px-3 space-y-0.5">
        <button
          type="button"
          onClick={() => go({ type: "home" })}
          className={navBtnClass(view.type === "home")}
        >
          {view.type === "home" && activePill}
          <Home className="relative z-10 h-4 w-4 shrink-0" />
          <span className="relative z-10">Главная</span>
        </button>
        <button
          type="button"
          onClick={() => go({ type: "search" })}
          className={navBtnClass(view.type === "search")}
        >
          {view.type === "search" && activePill}
          <Search className="relative z-10 h-4 w-4 shrink-0" />
          <span className="relative z-10">Поиск</span>
        </button>
        <button
          type="button"
          onClick={() => go({ type: "genres" })}
          className={navBtnClass(view.type === "genres")}
        >
          {view.type === "genres" && activePill}
          <LayoutGrid className="relative z-10 h-4 w-4 shrink-0" />
          <span className="relative z-10">Жанры</span>
        </button>
        <button
          type="button"
          onClick={() => go({ type: "settings" })}
          className={navBtnClass(view.type === "settings")}
        >
          {view.type === "settings" && activePill}
          <Settings className="relative z-10 h-4 w-4 shrink-0" />
          <span className="relative z-10">Настройки</span>
        </button>
      </nav>

      <div className="my-4 mx-4 hairline-t" />

      {/* Медиатека */}
      <div className="flex items-center justify-between px-5 mb-2">
        <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
          <Library className="h-3.5 w-3.5" />
          <span>Медиатека</span>
        </div>
        <button
          type="button"
          onClick={onCreatePlaylist}
          className="flex h-6 w-6 items-center justify-center rounded-sm text-ink-muted hover:bg-ink/5 hover:text-ink transition-colors"
          title="Создать плейлист"
          aria-label="Создать плейлист"
        >
          <Plus className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-3 pb-4 space-y-0.5">
        <button
          type="button"
          onClick={() => go({ type: "library", section: "likes" })}
          className={navBtnClass(view.type === "library" && view.section === "likes")}
        >
          {view.type === "library" && view.section === "likes" && activePill}
          <Heart className="relative z-10 h-4 w-4 shrink-0 text-accent" />
          <span className="relative z-10 flex-1 truncate text-left">Любимые треки</span>
          <span className="relative z-10 font-mono text-[10px] text-ink-muted">{likesCount}</span>
        </button>

        <button
          type="button"
          onClick={() => go({ type: "library", section: "history" })}
          className={navBtnClass(view.type === "library" && view.section === "history")}
        >
          {view.type === "library" && view.section === "history" && activePill}
          <Clock className="relative z-10 h-4 w-4 shrink-0" />
          <span className="relative z-10 flex-1 truncate text-left">Недавние</span>
          <span className="relative z-10 font-mono text-[10px] text-ink-muted">{historyCount}</span>
        </button>

        <button
          type="button"
          onClick={() => go({ type: "library", section: "local" })}
          className={navBtnClass(view.type === "library" && view.section === "local")}
        >
          {view.type === "library" && view.section === "local" && activePill}
          <FolderDown className="relative z-10 h-4 w-4 shrink-0" />
          <span className="relative z-10 flex-1 truncate text-left">Локальные файлы</span>
          <span className="relative z-10 font-mono text-[10px] text-ink-muted">{localCount}</span>
        </button>

        <button
          type="button"
          onClick={() => go({ type: "playlists" })}
          className={navBtnClass(view.type === "playlists")}
        >
          {view.type === "playlists" && activePill}
          <ListMusic className="relative z-10 h-4 w-4 shrink-0" />
          <span className="relative z-10 flex-1 truncate text-left">Плейлисты</span>
          <span className="relative z-10 font-mono text-[10px] text-ink-muted">{playlists.length}</span>
        </button>

        {playlists.length > 0 && (
          <>
            <div className="pt-4 pb-1 px-2 flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted/70">
                Мои плейлисты
              </span>
              <button
                type="button"
                onClick={() => go({ type: "playlists" })}
                className="font-mono text-[9.5px] uppercase tracking-[0.08em] text-ink-muted/60 hover:text-accent transition-colors"
              >
                Все
              </button>
            </div>
            {playlists.map((pl) => {
              const active = view.type === "playlist" && view.id === pl.id;
              return (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => go({ type: "playlist", id: pl.id })}
                  className={navBtnClass(active)}
                >
                  {active && activePill}
                  <span
                    className="relative z-10 h-2.5 w-2.5 shrink-0 rounded-[3px] ring-1 ring-white/10"
                    style={{ backgroundColor: pl.color || "#FF5A1F" }}
                    aria-hidden="true"
                  />
                  <span className="relative z-10 flex-1 truncate text-left">{pl.name}</span>
                  {pl.pinned && (
                    <Pin className="relative z-10 h-3 w-3 shrink-0 text-accent/80 rotate-45" />
                  )}
                  <span className="relative z-10 font-mono text-[10px] text-ink-muted">{pl.tracks.length}</span>
                </button>
              );
            })}
          </>
        )}
      </div>

      {/* Живая мини-карточка «Сейчас играет» внизу сайдбара */}
      <AnimatePresence>
        {currentTrack && (
          <motion.button
            type="button"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 12 }}
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.98 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            onClick={() => {
              onExpandNowPlaying?.();
              onCloseMobile();
            }}
            className="mx-3 mb-2.5 flex items-center gap-2.5 overflow-hidden rounded-lg bg-gradient-to-r from-accent/[0.14] via-surface to-surface p-2 text-left hairline-box border-accent/25 hover:border-accent/55 transition-colors shrink-0"
          >
            <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-md bg-bg hairline-box">
              {currentTrack.coverUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={currentTrack.coverUrl} alt="" className="h-full w-full object-cover" />
              ) : (
                <div className="h-full w-full bg-surface-elevated" />
              )}
              {isPlaying && (
                <span className="absolute inset-0 flex items-end justify-center gap-[1.5px] bg-black/45 p-1.5">
                  <span className="w-[2px] rounded-full bg-accent animate-[eqBounce_0.72s_ease-in-out_infinite] h-[65%]" />
                  <span className="w-[2px] rounded-full bg-accent animate-[eqBounce_0.52s_ease-in-out_0.15s_infinite] h-[95%]" />
                  <span className="w-[2px] rounded-full bg-accent animate-[eqBounce_0.82s_ease-in-out_0.3s_infinite] h-[45%]" />
                </span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[11.5px] font-medium text-ink">
                {currentTrack.title}
              </div>
              <div className="truncate font-mono text-[9px] uppercase tracking-[0.08em] text-accent">
                {isPlaying ? "Сейчас играет" : "На паузе"}
              </div>
            </div>
          </motion.button>
        )}
      </AnimatePresence>

      {/* Профиль Gmail */}
      {authUser && (
        <div className="mx-3 mb-3 flex items-center gap-2 rounded-md bg-surface/80 p-2 hairline-box shrink-0">
          {authUser.picture ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={authUser.picture}
              alt={authUser.name}
              className="h-8 w-8 shrink-0 rounded-full object-cover hairline-box"
            />
          ) : (
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent/20 font-mono text-[11px] font-bold text-accent ring-1 ring-accent/35">
              {(authUser.name || authUser.email).slice(0, 1).toUpperCase()}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <div className="truncate text-[11.5px] font-medium text-ink">{authUser.name}</div>
            <div className="truncate font-mono text-[9px] text-ink-muted">{authUser.email}</div>
          </div>
          {onSwitchAccount && (
            <button
              type="button"
              onClick={() => {
                onCloseMobile();
                onSwitchAccount();
              }}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm text-ink-muted hover:bg-ink/5 hover:text-ink"
              title="Сменить аккаунт"
              aria-label="Сменить аккаунт"
            >
              <Users className="h-3.5 w-3.5" />
            </button>
          )}
          {onLogout && (
            <button
              type="button"
              onClick={() => {
                onCloseMobile();
                onLogout();
              }}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-sm text-ink-muted hover:bg-ink/5 hover:text-accent"
              title="Выйти"
              aria-label="Выйти"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}
    </aside>
    );
  };

  return (
    <>
      {/* Desktop */}
      <div className="hidden md:block fixed left-0 top-0 bottom-[80px] z-20">{renderContent("desk")}</div>

      {/* Mobile drawer */}
      <AnimatePresence>
        {mobileOpen && (
          <div className="fixed inset-0 z-50 md:hidden">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="absolute inset-0 bg-black/60 backdrop-blur-[2px]"
              onClick={onCloseMobile}
            />
            <motion.div
              initial={{ x: -248 }}
              animate={{ x: 0 }}
              exit={{ x: -248 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className="relative h-full w-[240px]"
            >
              {renderContent("mob")}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
