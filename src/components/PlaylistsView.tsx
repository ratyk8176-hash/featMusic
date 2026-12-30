"use client";

import { useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Play,
  Shuffle,
  Plus,
  Copy,
  Download,
  Trash2,
  Pin,
  Search,
  Upload,
  Waves,
  ListMusic,
  X,
  Check,
} from "lucide-react";
import type { Playlist, Track } from "@/lib/types";
import { PlaylistMosaic } from "./PlaylistMosaic";

export const PLAYLIST_COLORS: Array<{ hex: string; label: string }> = [
  { hex: "#FF5A1F", label: "Сигнальный" },
  { hex: "#D97742", label: "Терракота" },
  { hex: "#C7A15A", label: "Охра" },
  { hex: "#5A9A84", label: "Шалфей" },
  { hex: "#6F82A6", label: "Сланец" },
  { hex: "#9B5D6B", label: "Бордо" },
  { hex: "#6C605C", label: "Умбра" },
  { hex: "#F2EFE9", label: "Слоновая кость" },
];

export function formatTotalDuration(tracks: Track[]): string {
  const totalSec = tracks.reduce((acc, t) => acc + (Number.isFinite(t.duration) ? Math.max(0, t.duration) : 0), 0);
  if (totalSec <= 0) return "0 мин";
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  if (hours > 0) return `${hours} ч ${mins} мин`;
  if (mins > 0) return `${mins} мин`;
  return `${Math.floor(totalSec)} сек`;
}

export function pluralTracks(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} трек`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return `${n} трека`;
  return `${n} треков`;
}

function pluralPlaylists(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} плейлист`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return `${n} плейлиста`;
  return `${n} плейлистов`;
}

type SortKey = "pinned" | "updated" | "name" | "count";

interface PlaylistsViewProps {
  playlists: Playlist[];
  smartMixLoading?: boolean;
  hydrateTrack: (t: Track) => Track;
  onOpenPlaylist: (id: string) => void;
  onCreatePlaylist: (input: {
    name: string;
    description?: string;
    color?: string;
    pinned?: boolean;
  }) => Promise<void> | void;
  onCreateSmartMix: () => Promise<void> | void;
  onPlayPlaylist: (pl: Playlist, shuffle?: boolean) => void;
  onTogglePin: (pl: Playlist) => void;
  onDuplicate: (pl: Playlist) => void;
  onExportJson: (pl: Playlist) => void;
  onImportJson: (file: File) => void;
  onDelete: (playlistId: string) => void;
}

export function PlaylistsView({
  playlists,
  smartMixLoading = false,
  hydrateTrack,
  onOpenPlaylist,
  onCreatePlaylist,
  onCreateSmartMix,
  onPlayPlaylist,
  onTogglePin,
  onDuplicate,
  onExportJson,
  onImportJson,
  onDelete,
}: PlaylistsViewProps) {
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");
  const [newColor, setNewColor] = useState(PLAYLIST_COLORS[0].hex);
  const [newPinned, setNewPinned] = useState(false);
  const [filter, setFilter] = useState("");
  const [sortBy, setSortBy] = useState<SortKey>("pinned");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const totalTracks = useMemo(
    () => playlists.reduce((acc, p) => acc + p.tracks.length, 0),
    [playlists]
  );

  const filteredPlaylists = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = q
      ? playlists.filter(
          (p) =>
            p.name.toLowerCase().includes(q) ||
            (p.description || "").toLowerCase().includes(q) ||
            p.tracks.some(
              (t) =>
                t.title.toLowerCase().includes(q) || t.artist.toLowerCase().includes(q)
            )
        )
      : [...playlists];

    list.sort((a, b) => {
      if (sortBy === "pinned") {
        if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
        return b.updatedAt - a.updatedAt;
      }
      if (sortBy === "updated") return b.updatedAt - a.updatedAt;
      if (sortBy === "name") return a.name.localeCompare(b.name, "ru");
      return b.tracks.length - a.tracks.length;
    });

    return list;
  }, [playlists, filter, sortBy]);

  const handleSubmitCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newName.trim() || `Плейлист #${playlists.length + 1}`;
    await onCreatePlaylist({
      name: name.slice(0, 60),
      description: newDesc.trim().slice(0, 200) || undefined,
      color: newColor,
      pinned: newPinned,
    });
    setNewName("");
    setNewDesc("");
    setNewColor(PLAYLIST_COLORS[0].hex);
    setNewPinned(false);
    setCreateOpen(false);
  };

  return (
    <div className="space-y-6">
      {/* Заголовок раздела */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-muted">
            Медиатека
          </div>
          <h1 className="text-[28px] sm:text-[36px] font-semibold leading-none tracking-[-0.03em] text-ink">
            Плейлисты
          </h1>
          <p className="font-mono text-[11px] text-ink-muted pt-1">
            {pluralPlaylists(playlists.length)} · {pluralTracks(totalTracks)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <motion.button
            type="button"
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.97 }}
            onClick={() => setCreateOpen((v) => !v)}
            className="inline-flex items-center gap-2 rounded-full bg-accent px-4 py-2 text-[13px] font-semibold text-ink shadow-[0_8px_22px_-8px_rgba(var(--tint-rgb),0.65)] hover:brightness-110 transition-all"
          >
            {createOpen ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            {createOpen ? "Закрыть" : "Создать плейлист"}
          </motion.button>

          <motion.button
            type="button"
            disabled={smartMixLoading}
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.97 }}
            onClick={() => void onCreateSmartMix()}
            className="inline-flex items-center gap-2 rounded-full bg-surface px-4 py-2 text-[13px] font-medium text-ink hairline-box hover:bg-surface-elevated hover:border-accent/45 disabled:opacity-55 transition-colors"
            title="Соберёт новый плейлист из твоих лайков, недавних и плейлистов"
          >
            <Waves className={`h-3.5 w-3.5 text-accent ${smartMixLoading ? "animate-pulse" : ""}`} />
            {smartMixLoading ? "Собираем микс…" : "Умный микс"}
          </motion.button>

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-full bg-surface px-3.5 py-2 text-[12.5px] text-ink-muted hairline-box hover:text-ink hover:border-hairline-strong transition-colors"
            title="Импортировать плейлист из .json"
          >
            <Upload className="h-3.5 w-3.5" />
            Импорт
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) onImportJson(file);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      {/* Инлайн-форма создания плейлиста */}
      <AnimatePresence initial={false}>
        {createOpen && (
          <motion.form
            initial={{ opacity: 0, y: -10, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.99 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            onSubmit={handleSubmitCreate}
            className="rounded-xl bg-surface p-5 hairline-box space-y-4 shadow-[0_20px_48px_-28px_rgba(0,0,0,0.9)]"
            style={{
              backgroundImage: `radial-gradient(60% 100% at 100% 0%, ${newColor}22 0%, transparent 70%)`,
            }}
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="block font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
                  Название
                </label>
                <input
                  autoFocus
                  type="text"
                  maxLength={60}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Например: Ночная дорога"
                  className="w-full rounded-md bg-bg px-3.5 py-2 text-[14px] text-ink placeholder:text-ink-muted/60 hairline-box focus:outline-none focus:border-accent"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
                  Описание (необязательно)
                </label>
                <input
                  type="text"
                  maxLength={200}
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  placeholder="Настроение, повод или заметка"
                  className="w-full rounded-md bg-bg px-3.5 py-2 text-[14px] text-ink placeholder:text-ink-muted/60 hairline-box focus:outline-none focus:border-accent"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted mr-1">
                  Акцент
                </span>
                {PLAYLIST_COLORS.map((c) => {
                  const selected = newColor.toLowerCase() === c.hex.toLowerCase();
                  return (
                    <button
                      key={c.hex}
                      type="button"
                      onClick={() => setNewColor(c.hex)}
                      title={c.label}
                      aria-label={c.label}
                      className={`h-6 w-6 rounded-md transition-transform ${
                        selected ? "ring-2 ring-ink ring-offset-2 ring-offset-surface scale-110" : "opacity-75 hover:opacity-100"
                      }`}
                      style={{ backgroundColor: c.hex }}
                    />
                  );
                })}
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setNewPinned((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[12px] hairline-box transition-colors ${
                    newPinned
                      ? "bg-accent/[0.14] border-accent/45 text-accent"
                      : "bg-bg text-ink-muted hover:text-ink"
                  }`}
                >
                  <Pin className="h-3.5 w-3.5 rotate-45" />
                  Закрепить
                </button>
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="rounded-md px-3 py-1.5 text-[12.5px] text-ink-muted hover:text-ink"
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  className="inline-flex items-center gap-1.5 rounded-md bg-accent px-4 py-1.5 text-[13px] font-semibold text-ink hover:brightness-110"
                >
                  <Check className="h-3.5 w-3.5" />
                  Создать
                </button>
              </div>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      {/* Поиск и сортировка */}
      {playlists.length >= 2 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-ink-muted" />
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Фильтр по названию или треку…"
              className="w-full rounded-full bg-surface py-1.5 pl-9 pr-8 text-[12.5px] text-ink placeholder:text-ink-muted hairline-box focus:outline-none focus:border-hairline-strong"
            />
            {filter && (
              <button
                type="button"
                onClick={() => setFilter("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink"
                aria-label="Сбросить фильтр"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-full bg-surface p-0.5 hairline-box">
            {(
              [
                { id: "pinned", label: "Важные" },
                { id: "updated", label: "Недавние" },
                { id: "name", label: "А–Я" },
                { id: "count", label: "По трекам" },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSortBy(s.id)}
                className={`rounded-full px-3 py-1 font-mono text-[10px] uppercase tracking-[0.06em] transition-colors ${
                  sortBy === s.id
                    ? "bg-surface-elevated text-ink hairline-box"
                    : "text-ink-muted hover:text-ink"
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Сетка плейлистов */}
      {playlists.length === 0 ? (
        <div className="rounded-xl bg-surface/75 p-10 sm:p-14 hairline-box text-center space-y-4">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-lg bg-bg hairline-box text-accent">
            <ListMusic className="h-7 w-7" />
          </div>
          <div className="space-y-1">
            <h2 className="text-[19px] font-semibold text-ink">У тебя пока нет плейлистов</h2>
            <p className="mx-auto max-w-md text-[13.5px] text-ink-muted">
              Создай свою подборку вручную или собери «Умный микс» на основе любимых треков и истории прослушиваний.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2 text-[13px] font-semibold text-ink hover:brightness-110"
            >
              <Plus className="h-3.5 w-3.5" />
              Новый плейлист
            </button>
            <button
              type="button"
              disabled={smartMixLoading}
              onClick={() => void onCreateSmartMix()}
              className="inline-flex items-center gap-2 rounded-full bg-bg px-5 py-2 text-[13px] font-medium text-ink hairline-box hover:border-accent/50 disabled:opacity-50"
            >
              <Waves className="h-3.5 w-3.5 text-accent" />
              Собрать умный микс
            </button>
          </div>
        </div>
      ) : filteredPlaylists.length === 0 ? (
        <div className="rounded-lg bg-surface/60 p-10 text-center text-[13.5px] text-ink-muted hairline-box">
          По запросу «{filter}» плейлисты не найдены.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filteredPlaylists.map((pl, idx) => {
            const accent = pl.color || "#FF5A1F";
            const hydratedTracks = pl.tracks.map(hydrateTrack);
            const confirming = confirmDeleteId === pl.id;
            return (
              <motion.article
                key={pl.id}
                layout
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.28, delay: Math.min(idx * 0.03, 0.2), ease: [0.22, 1, 0.36, 1] }}
                onClick={() => onOpenPlaylist(pl.id)}
                className="group relative flex flex-col overflow-hidden rounded-xl bg-surface p-3.5 hairline-box cursor-pointer hover:bg-surface-elevated hover:border-hairline-strong transition-colors shadow-[0_14px_30px_-22px_rgba(0,0,0,0.85)]"
                style={{
                  backgroundImage: `radial-gradient(95% 55% at 50% 0%, ${accent}20 0%, transparent 72%)`,
                }}
              >
                {/* Верхний цветовой индикатор */}
                <div
                  aria-hidden="true"
                  className="absolute inset-x-0 top-0 h-[2px] opacity-80"
                  style={{ backgroundColor: accent }}
                />

                {/* Обложка-мозаика 2×2 */}
                <div className="relative mb-3 overflow-hidden rounded-lg">
                  <PlaylistMosaic tracks={hydratedTracks} className="w-full aspect-square" />

                  {pl.pinned && (
                    <span
                      className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-sm bg-bg/85 backdrop-blur-sm px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.08em] text-accent hairline-box"
                    >
                      <Pin className="h-2.5 w-2.5 rotate-45" />
                      Закреп
                    </span>
                  )}

                  {pl.tracks.length > 0 && (
                    <div
                      className="absolute right-2.5 bottom-2.5 flex items-center gap-1.5 opacity-0 translate-y-1.5 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-200"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        onClick={() => onPlayPlaylist(pl, true)}
                        className="flex h-9 w-9 items-center justify-center rounded-full bg-bg/90 text-ink hairline-box hover:border-accent/60 hover:text-accent"
                        title="Перемешать"
                        aria-label="Перемешать"
                      >
                        <Shuffle className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onPlayPlaylist(pl, false)}
                        className="flex h-10 w-10 items-center justify-center rounded-full bg-accent text-ink shadow-[0_8px_20px_-4px_rgba(var(--tint-rgb),0.8)] hover:scale-105 transition-transform"
                        title="Слушать"
                        aria-label="Слушать"
                      >
                        <Play className="h-4 w-4 fill-current translate-x-[1px]" />
                      </button>
                    </div>
                  )}
                </div>

                {/* Метаданные */}
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <span
                      className="h-2 w-2 shrink-0 rounded-[2px]"
                      style={{ backgroundColor: accent }}
                    />
                    <h3 className="truncate text-[15.5px] font-semibold text-ink">
                      {pl.name}
                    </h3>
                  </div>
                  {pl.description && (
                    <p className="line-clamp-2 text-[12px] leading-snug text-ink-muted">
                      {pl.description}
                    </p>
                  )}
                  <div className="font-mono text-[10px] text-ink-muted/90 pt-0.5">
                    {pluralTracks(pl.tracks.length)} · {formatTotalDuration(pl.tracks)}
                  </div>
                </div>

                {/* Быстрые действия */}
                <div
                  className="mt-3 pt-2.5 hairline-t flex items-center justify-between gap-1"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() => onTogglePin(pl)}
                      className={`flex h-7 w-7 items-center justify-center rounded-sm transition-colors ${
                        pl.pinned
                          ? "text-accent bg-accent/10"
                          : "text-ink-muted hover:text-ink hover:bg-ink/5"
                      }`}
                      title={pl.pinned ? "Открепить" : "Закрепить"}
                      aria-label={pl.pinned ? "Открепить" : "Закрепить"}
                    >
                      <Pin className="h-3.5 w-3.5 rotate-45" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDuplicate(pl)}
                      className="flex h-7 w-7 items-center justify-center rounded-sm text-ink-muted hover:text-ink hover:bg-ink/5"
                      title="Дублировать"
                      aria-label="Дублировать"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onExportJson(pl)}
                      className="flex h-7 w-7 items-center justify-center rounded-sm text-ink-muted hover:text-ink hover:bg-ink/5"
                      title="Экспорт JSON"
                      aria-label="Экспорт JSON"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {confirming ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmDeleteId(null);
                          onDelete(pl.id);
                        }}
                        className="rounded-sm bg-accent/20 px-2 py-1 font-mono text-[9.5px] uppercase text-accent hover:bg-accent/30"
                      >
                        Да
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="rounded-sm px-2 py-1 font-mono text-[9.5px] uppercase text-ink-muted hover:text-ink"
                      >
                        Нет
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(pl.id)}
                      className="flex h-7 w-7 items-center justify-center rounded-sm text-ink-muted/70 hover:text-accent hover:bg-accent/10"
                      title="Удалить плейлист"
                      aria-label="Удалить плейлист"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </motion.article>
            );
          })}
        </div>
      )}
    </div>
  );
}
