"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ChevronLeft,
  Play,
  Shuffle,
  Plus,
  Check,
  Pencil,
  Pin,
  Copy,
  Download,
  Trash2,
  Search,
  RefreshCw,
  X,
  FileText,
  Loader2,
} from "lucide-react";
import type { Playlist, SearchResponse, Track } from "@/lib/types";
import { formatTime, trackFingerprint } from "@/lib/utils";
import { PlaylistMosaic } from "./PlaylistMosaic";
import { SpotifyTrackTable } from "./SpotifyTrackTable";
import {
  PLAYLIST_COLORS,
  formatTotalDuration,
  pluralTracks,
} from "./PlaylistsView";

type TrackSortKey = "manual" | "title" | "artist" | "duration" | "newest";

interface PlaylistDetailViewProps {
  playlist: Playlist;
  userTasteSeeds: string[];
  country: string;
  currentTrackId: string | null;
  isPlaying: boolean;
  likedIds: Set<string>;
  playlists: Playlist[];
  hydrateTrack: (t: Track) => Track;
  onBackToAll: () => void;
  onUpdatePlaylist: (next: Playlist) => Promise<void> | void;
  onAddTrack: (playlistId: string, track: Track) => Promise<void> | void;
  onRemoveTrack: (pl: Playlist, track: Track) => void;
  onMoveTrack: (pl: Playlist, index: number, delta: -1 | 1) => void;
  onDuplicate: (pl: Playlist) => void;
  onExportJson: (pl: Playlist) => void;
  onExportM3u: (pl: Playlist) => void;
  onDelete: (playlistId: string) => void;
  onPlayList: (track: Track, list: Track[]) => void;
  onPlayShuffle: (pl: Playlist) => void;
  onToggleLike: (track: Track) => void;
  onAddToPlaylist: (playlistId: string, track: Track) => void;
  onOpenArtist: (artistId: string) => void;
  onOpenAlbum: (albumId: string) => void;
  onStartRadio: (track: Track) => void;
  onSaveOffline: (track: Track) => void;
  onDownloadMp3: (track: Track) => void;
  onPlayNextInQueue: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onSearchArtist: (artistName: string) => void;
  onCopied: (track: Track) => void;
}

function formatUpdatedDate(ts: number): string {
  try {
    return new Intl.DateTimeFormat("ru-RU", {
      day: "numeric",
      month: "short",
    }).format(new Date(ts));
  } catch {
    return "";
  }
}

export function PlaylistDetailView({
  playlist,
  userTasteSeeds,
  country,
  currentTrackId,
  isPlaying,
  likedIds,
  playlists,
  hydrateTrack,
  onBackToAll,
  onUpdatePlaylist,
  onAddTrack,
  onRemoveTrack,
  onMoveTrack,
  onDuplicate,
  onExportJson,
  onExportM3u,
  onDelete,
  onPlayList,
  onPlayShuffle,
  onToggleLike,
  onAddToPlaylist,
  onOpenArtist,
  onOpenAlbum,
  onStartRadio,
  onSaveOffline,
  onDownloadMp3,
  onPlayNextInQueue,
  onAddToQueue,
  onSearchArtist,
  onCopied,
}: PlaylistDetailViewProps) {
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState(playlist.name);
  const [editDesc, setEditDesc] = useState(playlist.description || "");
  const [editColor, setEditColor] = useState(playlist.color || PLAYLIST_COLORS[0].hex);
  const [editPinned, setEditPinned] = useState(Boolean(playlist.pinned));
  const [confirmDelete, setConfirmDelete] = useState(false);

  const [filter, setFilter] = useState("");
  const [sortBy, setSortBy] = useState<TrackSortKey>("manual");

  // Инлайн-поиск для добавления треков прямо внутрь плейлиста
  const [adderOpen, setAdderOpen] = useState(false);
  const [adderQuery, setAdderQuery] = useState("");
  const [adderLoading, setAdderLoading] = useState(false);
  const [adderResults, setAdderResults] = useState<Track[]>([]);

  // Рекомендации для этого плейлиста
  const [recs, setRecs] = useState<Track[]>([]);
  const [recsBasis, setRecsBasis] = useState<string[]>([]);
  const [recsLoading, setRecsLoading] = useState(false);
  const recsSeqRef = useRef(0);

  useEffect(() => {
    setEditName(playlist.name);
    setEditDesc(playlist.description || "");
    setEditColor(playlist.color || PLAYLIST_COLORS[0].hex);
    setEditPinned(Boolean(playlist.pinned));
    setEditing(false);
    setConfirmDelete(false);
  }, [playlist.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const accent = playlist.color || PLAYLIST_COLORS[0].hex;
  const hydratedTracks = useMemo(
    () => playlist.tracks.map(hydrateTrack),
    [playlist.tracks, hydrateTrack]
  );
  const inPlaylistIds = useMemo(
    () => new Set(playlist.tracks.map((t) => t.id)),
    [playlist.tracks]
  );
  const inPlaylistFps = useMemo(
    () => new Set(playlist.tracks.map((t) => trackFingerprint(t.artist, t.title))),
    [playlist.tracks]
  );

  const visibleTracks = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const base = q
      ? hydratedTracks.filter(
          (t) =>
            t.title.toLowerCase().includes(q) ||
            t.artist.toLowerCase().includes(q) ||
            (t.album || "").toLowerCase().includes(q)
        )
      : [...hydratedTracks];

    if (sortBy === "title") {
      base.sort((a, b) => a.title.localeCompare(b.title, "ru"));
    } else if (sortBy === "artist") {
      base.sort((a, b) => a.artist.localeCompare(b.artist, "ru"));
    } else if (sortBy === "duration") {
      base.sort((a, b) => (b.duration || 0) - (a.duration || 0));
    } else if (sortBy === "newest") {
      base.reverse();
    }
    return base;
  }, [hydratedTracks, filter, sortBy]);

  const canReorder = sortBy === "manual" && filter.trim().length === 0;

  // Дебаунс-поиск треков для добавления
  useEffect(() => {
    if (!adderOpen) return;
    const q = adderQuery.trim();
    if (q.length < 2) {
      setAdderResults([]);
      setAdderLoading(false);
      return;
    }
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => {
      setAdderLoading(true);
      const params = new URLSearchParams({
        q,
        country,
        limit: "10",
        meta: "1",
      });
      fetch(`/api/search?${params.toString()}`, { signal: ctrl.signal })
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
        .then((data: SearchResponse) => {
          setAdderResults((data.tracks || []).slice(0, 8));
        })
        .catch(() => {
          if (!ctrl.signal.aborted) setAdderResults([]);
        })
        .finally(() => {
          if (!ctrl.signal.aborted) setAdderLoading(false);
        });
    }, 260);
    return () => {
      ctrl.abort();
      window.clearTimeout(timer);
    };
  }, [adderOpen, adderQuery, country]);

  const fetchSuggestions = useCallback(async () => {
    const seq = ++recsSeqRef.current;
    // Взвешиваем артистов СТРОГО по частоте появления в этом плейлисте (lead +2, соавтор +1),
    // чтобы 1 случайный трек не ломал подборку!
    const score = new Map<string, { display: string; weight: number }>();
    const addArtist = (name: string, weight: number) => {
      const cleaned = name.trim();
      if (cleaned.length < 2) return;
      const key = cleaned.toLowerCase();
      if (key === "локальный файл" || key === "unknown artist" || key === "неизвестный артист") return;
      const prev = score.get(key);
      if (prev) prev.weight += weight;
      else score.set(key, { display: cleaned, weight });
    };

    for (const t of playlist.tracks) {
      const parts = t.artist
        .split(/\s*(?:,|&|\bfeat\.?|\bft\.?)\s*/i)
        .map((s) => s.trim())
        .filter((s) => s.length >= 2);
      if (parts[0]) addArtist(parts[0], 2);
      for (const co of parts.slice(1, 3)) addArtist(co, 1);
    }

    const playlistSeeds = Array.from(score.values())
      .sort((a, b) => b.weight - a.weight)
      .map((x) => x.display)
      .slice(0, 6);

    const hasPlaylistTracks = playlist.tracks.length > 0 && playlistSeeds.length > 0;
    const activeSeeds = hasPlaylistTracks ? playlistSeeds : userTasteSeeds.slice(0, 6);
    const topArtistNorm = activeSeeds[0]?.toLowerCase() || "";
    const seedTrack = hasPlaylistTracks
      ? playlist.tracks.find((t) => t.artist.toLowerCase().includes(topArtistNorm)) ||
        playlist.tracks[0]
      : undefined;

    if (!seedTrack && activeSeeds.length === 0) {
      setRecs([]);
      setRecsBasis([]);
      return;
    }

    setRecsBasis(activeSeeds.slice(0, 4));
    setRecsLoading(true);
    try {
      const excludeList = Array.from(
        new Set([
          ...playlist.tracks.map((t) => t.id),
          ...playlist.tracks.map((t) => trackFingerprint(t.artist, t.title)),
        ])
      )
        .filter((x) => x.length >= 3)
        .slice(0, 150);

      const params = new URLSearchParams({
        mode: hasPlaylistTracks ? "playlist" : "taste",
        artist: seedTrack?.artist || activeSeeds[0] || "",
        title: seedTrack?.title || "",
        limit: "12",
      });
      if (seedTrack?.artistId) params.set("artistId", seedTrack.artistId);
      if (activeSeeds.length > 0) params.set("seeds", activeSeeds.join("|"));
      if (excludeList.length > 0) params.set("exclude", excludeList.join("|"));

      const res = await fetch(`/api/radio?${params.toString()}`);
      if (!res.ok || seq !== recsSeqRef.current) return;
      const data = (await res.json()) as { tracks?: Track[] };
      if (seq !== recsSeqRef.current) return;
      const fresh = (data.tracks || []).filter(
        (t) =>
          !inPlaylistIds.has(t.id) &&
          !inPlaylistFps.has(trackFingerprint(t.artist, t.title))
      );
      setRecs(fresh.slice(0, 10));
    } catch {
      // ignore transient error
    } finally {
      if (seq === recsSeqRef.current) setRecsLoading(false);
    }
  }, [playlist.tracks, userTasteSeeds, inPlaylistIds, inPlaylistFps]);

  const tracksSig = useMemo(
    () => `${playlist.id}::${playlist.tracks.length}`,
    [playlist.id, playlist.tracks.length]
  );

  useEffect(() => {
    void fetchSuggestions();
  }, [tracksSig]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSaveMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = editName.trim().slice(0, 60) || playlist.name;
    await onUpdatePlaylist({
      ...playlist,
      name: cleanName,
      description: editDesc.trim().slice(0, 200) || undefined,
      color: editColor,
      pinned: editPinned,
      updatedAt: Date.now(),
    });
    setEditing(false);
  };

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={onBackToAll}
        className="inline-flex items-center gap-1.5 font-mono text-[10.5px] uppercase tracking-[0.12em] text-ink-muted hover:text-ink transition-colors"
      >
        <ChevronLeft className="h-3.5 w-3.5" />
        Все плейлисты
      </button>

      {/* Шапка плейлиста с тёплым акцентом */}
      <section
        className="relative overflow-hidden rounded-xl bg-surface p-5 sm:p-7 hairline-box shadow-[0_22px_54px_-30px_rgba(0,0,0,0.92)]"
        style={{
          backgroundImage: `radial-gradient(65% 110% at 88% 12%, ${accent}33 0%, ${accent}0D 52%, transparent 80%)`,
        }}
      >
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-[2px]"
          style={{ backgroundColor: accent }}
        />

        <div className="flex flex-col sm:flex-row sm:items-end gap-5">
          <PlaylistMosaic
            tracks={hydratedTracks}
            className="h-32 w-32 sm:h-40 sm:w-40 shadow-[0_14px_30px_-10px_rgba(0,0,0,0.85)]"
          />

          <div className="min-w-0 flex-1 space-y-2.5">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
              <span
                className="h-2 w-2 rounded-[2px]"
                style={{ backgroundColor: accent }}
              />
              <span>Плейлист</span>
              {playlist.pinned && (
                <span className="inline-flex items-center gap-1 rounded-sm bg-accent/[0.12] px-1.5 py-px text-[9px] text-accent hairline-box border-accent/30">
                  <Pin className="h-2.5 w-2.5 rotate-45" />
                  Закреплён
                </span>
              )}
              <span>· {pluralTracks(playlist.tracks.length)}</span>
              <span>· {formatTotalDuration(playlist.tracks)}</span>
              {playlist.updatedAt > 0 && (
                <span className="hidden sm:inline">
                  · Обновлён {formatUpdatedDate(playlist.updatedAt)}
                </span>
              )}
            </div>

            {editing ? (
              <form onSubmit={handleSaveMeta} className="space-y-3 pt-1">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <input
                    autoFocus
                    type="text"
                    maxLength={60}
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    placeholder="Название"
                    className="rounded-md bg-bg px-3 py-1.5 text-[18px] font-semibold text-ink hairline-box focus:outline-none focus:border-accent"
                  />
                  <input
                    type="text"
                    maxLength={200}
                    value={editDesc}
                    onChange={(e) => setEditDesc(e.target.value)}
                    placeholder="Описание (необязательно)"
                    className="rounded-md bg-bg px-3 py-1.5 text-[13px] text-ink placeholder:text-ink-muted/60 hairline-box focus:outline-none focus:border-accent"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {PLAYLIST_COLORS.map((c) => {
                      const active = editColor.toLowerCase() === c.hex.toLowerCase();
                      return (
                        <button
                          key={c.hex}
                          type="button"
                          onClick={() => setEditColor(c.hex)}
                          title={c.label}
                          className={`h-5 w-5 rounded-[5px] transition-transform ${
                            active
                              ? "ring-2 ring-ink ring-offset-2 ring-offset-surface scale-110"
                              : "opacity-75 hover:opacity-100"
                          }`}
                          style={{ backgroundColor: c.hex }}
                        />
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => setEditPinned((v) => !v)}
                      className={`ml-2 inline-flex items-center gap-1 rounded-sm px-2.5 py-1 text-[11px] hairline-box ${
                        editPinned
                          ? "bg-accent/[0.15] border-accent/45 text-accent"
                          : "bg-bg text-ink-muted hover:text-ink"
                      }`}
                    >
                      <Pin className="h-3 w-3 rotate-45" />
                      Закрепить
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setEditing(false)}
                      className="rounded-sm px-2.5 py-1 text-[12px] text-ink-muted hover:text-ink"
                    >
                      Отмена
                    </button>
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1 rounded-sm bg-accent px-3 py-1 text-[12px] font-semibold text-ink hover:brightness-110"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Сохранить
                    </button>
                  </div>
                </div>
              </form>
            ) : (
              <>
                <div className="flex items-center gap-2.5 min-w-0">
                  <h1 className="truncate text-[30px] sm:text-[40px] font-semibold leading-none tracking-[-0.03em] text-ink">
                    {playlist.name}
                  </h1>
                  <button
                    type="button"
                    onClick={() => setEditing(true)}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm text-ink-muted hover:text-ink hover:bg-ink/5"
                    title="Изменить название, описание и цвет"
                    aria-label="Редактировать плейлист"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                </div>
                {playlist.description && (
                  <p className="max-w-2xl text-[13.5px] text-ink-muted leading-snug">
                    {playlist.description}
                  </p>
                )}
              </>
            )}

            {/* Панель действий */}
            <div className="flex flex-wrap items-center gap-2 pt-2">
              {playlist.tracks.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => onPlayList(hydratedTracks[0], hydratedTracks)}
                    className="inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2 text-[13px] font-semibold text-ink shadow-[0_8px_22px_-8px_rgba(var(--tint-rgb),0.7)] hover:brightness-110"
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    Слушать
                  </button>
                  <button
                    type="button"
                    onClick={() => onPlayShuffle(playlist)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-bg/80 px-3.5 py-2 text-[12.5px] text-ink hairline-box hover:border-accent/50 hover:text-accent transition-colors"
                  >
                    <Shuffle className="h-3.5 w-3.5" />
                    Перемешать
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => setAdderOpen((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-[12.5px] hairline-box transition-colors ${
                  adderOpen
                    ? "bg-accent/[0.15] border-accent/50 text-accent"
                    : "bg-bg/80 text-ink hover:border-hairline-strong"
                }`}
              >
                {adderOpen ? <X className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                Добавить трек
              </button>

              <button
                type="button"
                onClick={() =>
                  void onUpdatePlaylist({
                    ...playlist,
                    pinned: !playlist.pinned,
                    updatedAt: Date.now(),
                  })
                }
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-[12px] hairline-box transition-colors ${
                  playlist.pinned
                    ? "bg-accent/[0.12] border-accent/40 text-accent"
                    : "bg-bg/70 text-ink-muted hover:text-ink"
                }`}
                title={playlist.pinned ? "Открепить" : "Закрепить"}
              >
                <Pin className="h-3.5 w-3.5 rotate-45" />
              </button>

              <button
                type="button"
                onClick={() => onDuplicate(playlist)}
                className="inline-flex items-center gap-1.5 rounded-full bg-bg/70 px-3 py-2 text-[12px] text-ink-muted hairline-box hover:text-ink"
                title="Дублировать плейлист"
              >
                <Copy className="h-3.5 w-3.5" />
              </button>

              <button
                type="button"
                onClick={() => onExportJson(playlist)}
                className="inline-flex items-center gap-1.5 rounded-full bg-bg/70 px-3 py-2 text-[12px] text-ink-muted hairline-box hover:text-ink"
                title="Экспорт JSON"
              >
                <Download className="h-3.5 w-3.5" />
                <span className="hidden md:inline font-mono text-[10px]">JSON</span>
              </button>

              <button
                type="button"
                onClick={() => onExportM3u(playlist)}
                className="inline-flex items-center gap-1.5 rounded-full bg-bg/70 px-3 py-2 text-[12px] text-ink-muted hairline-box hover:text-ink"
                title="Экспорт M3U8"
              >
                <FileText className="h-3.5 w-3.5" />
                <span className="hidden md:inline font-mono text-[10px]">M3U8</span>
              </button>

              {confirmDelete ? (
                <div className="inline-flex items-center gap-1.5 rounded-full bg-accent/15 px-3 py-1.5 hairline-box border-accent/40">
                  <span className="font-mono text-[10px] uppercase text-accent">Удалить?</span>
                  <button
                    type="button"
                    onClick={() => onDelete(playlist.id)}
                    className="font-mono text-[10px] uppercase font-semibold text-ink hover:text-accent px-1"
                  >
                    Да
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="font-mono text-[10px] uppercase text-ink-muted hover:text-ink px-1"
                  >
                    Нет
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-bg/70 px-3 py-2 text-[12px] text-ink-muted hairline-box hover:text-accent"
                  title="Удалить плейлист"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Инлайн-панель добавления треков через поиск */}
      <AnimatePresence initial={false}>
        {adderOpen && (
          <motion.section
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
            className="rounded-xl bg-surface p-4 sm:p-5 hairline-box space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[15px] font-semibold text-ink">Добавить треки из каталога</h2>
              <button
                type="button"
                onClick={() => setAdderOpen(false)}
                className="text-ink-muted hover:text-ink"
                aria-label="Закрыть поиск"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-muted" />
              <input
                autoFocus
                type="text"
                value={adderQuery}
                onChange={(e) => setAdderQuery(e.target.value)}
                placeholder="Введи название трека или артиста…"
                className="w-full rounded-md bg-bg py-2 pl-9 pr-9 text-[13.5px] text-ink placeholder:text-ink-muted hairline-box focus:outline-none focus:border-accent"
              />
              {adderLoading && (
                <Loader2 className="absolute right-3 top-1/2 -translate-y-1/2 h-4 w-4 animate-spin text-accent" />
              )}
            </div>

            {adderResults.length > 0 && (
              <div className="divide-y divide-[rgba(242,239,233,0.06)] max-h-[440px] overflow-y-auto">
                {adderResults.map((t) => {
                  const already =
                    inPlaylistIds.has(t.id) ||
                    inPlaylistFps.has(trackFingerprint(t.artist, t.title));
                  return (
                    <div
                      key={t.id}
                      className="flex items-center gap-3 py-2 px-1 hover:bg-ink/[0.03] rounded-sm"
                    >
                      <div className="h-9 w-9 shrink-0 overflow-hidden rounded-sm bg-bg hairline-box">
                        {t.coverUrl && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={t.coverUrl} alt="" className="h-full w-full object-cover" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13px] font-medium text-ink">{t.title}</div>
                        <div className="truncate text-[11.5px] text-ink-muted">{t.artist}</div>
                      </div>
                      <span className="hidden sm:inline font-mono text-[10px] text-ink-muted">
                        {formatTime(t.duration)}
                      </span>
                      <button
                        type="button"
                        disabled={already}
                        onClick={() => void onAddTrack(playlist.id, t)}
                        className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-mono text-[10px] uppercase tracking-[0.06em] hairline-box transition-colors ${
                          already
                            ? "bg-accent/[0.12] border-accent/30 text-accent cursor-default"
                            : "bg-bg text-ink hover:border-accent/55 hover:text-accent"
                        }`}
                      >
                        {already ? (
                          <>
                            <Check className="h-3 w-3" />
                            Добавлен
                          </>
                        ) : (
                          <>
                            <Plus className="h-3 w-3" />
                            Добавить
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </motion.section>
        )}
      </AnimatePresence>

      {/* Фильтр и сортировка треков внутри плейлиста */}
      {playlist.tracks.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-ink-muted" />
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Поиск в плейлисте…"
              className="w-full rounded-full bg-surface py-1.5 pl-9 pr-8 text-[12.5px] text-ink placeholder:text-ink-muted hairline-box focus:outline-none focus:border-hairline-strong"
            />
            {filter && (
              <button
                type="button"
                onClick={() => setFilter("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-full bg-surface p-0.5 hairline-box">
            {(
              [
                { id: "manual", label: "Вручную" },
                { id: "newest", label: "Новые" },
                { id: "title", label: "Название" },
                { id: "artist", label: "Артист" },
                { id: "duration", label: "Время" },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setSortBy(s.id)}
                className={`rounded-full px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.06em] transition-colors ${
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

      {/* Таблица треков плейлиста */}
      <SpotifyTrackTable
        tracks={visibleTracks}
        currentTrackId={currentTrackId}
        isPlaying={isPlaying}
        likedIds={likedIds}
        playlists={playlists}
        onPlayTrack={(t) => onPlayList(t, visibleTracks)}
        onToggleLike={onToggleLike}
        onAddToPlaylist={onAddToPlaylist}
        onRemoveFromList={(t) => onRemoveTrack(playlist, t)}
        onMoveTrack={canReorder ? (idx, delta) => onMoveTrack(playlist, idx, delta) : undefined}
        onOpenArtist={onOpenArtist}
        onOpenAlbum={onOpenAlbum}
        onStartRadio={onStartRadio}
        onSaveOffline={onSaveOffline}
        onDownloadMp3={onDownloadMp3}
        onPlayNextInQueue={onPlayNextInQueue}
        onAddToQueue={onAddToQueue}
        onSearchArtist={onSearchArtist}
        onCopied={onCopied}
        emptyText={
          filter.trim()
            ? `По запросу «${filter}» треки не найдены.`
            : "Плейлист пока пуст. Нажми «Добавить трек» выше или добавляй песни через «…»."
        }
      />

      {/* Рекомендации специально для этого плейлиста */}
      {(recs.length > 0 || recsLoading || playlist.tracks.length > 0 || userTasteSeeds.length > 0) && (
        <section className="space-y-3 pt-4 hairline-t">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-[18px] font-semibold tracking-[-0.02em] text-ink">
                Рекомендации для плейлиста
              </h2>
              <p className="text-[12px] text-ink-muted">
                {recsBasis.length > 0
                  ? `На основе: ${recsBasis.join(", ")}`
                  : "Подобрано по составу плейлиста и твоему вкусу."}
              </p>
            </div>
            <button
              type="button"
              disabled={recsLoading}
              onClick={() => void fetchSuggestions()}
              className="inline-flex items-center gap-1.5 rounded-sm bg-surface px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.08em] text-ink-muted hairline-box hover:text-ink disabled:opacity-50"
            >
              <RefreshCw className={`h-3 w-3 ${recsLoading ? "animate-spin" : ""}`} />
              Обновить
            </button>
          </div>

          {recsLoading && recs.length === 0 ? (
            <div className="rounded-lg bg-surface/60 p-6 text-center font-mono text-[11px] text-ink-muted hairline-box">
              Подбираем подходящие треки…
            </div>
          ) : (
            <div className="divide-y divide-[rgba(242,239,233,0.06)] rounded-xl bg-surface/65 hairline-box overflow-hidden">
              {recs.map((t) => {
                const already =
                  inPlaylistIds.has(t.id) ||
                  inPlaylistFps.has(trackFingerprint(t.artist, t.title));
                return (
                  <div
                    key={t.id}
                    className="group flex items-center gap-3 px-3.5 py-2.5 hover:bg-ink/[0.035] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => onPlayList(t, [t, ...recs.filter((x) => x.id !== t.id)])}
                      className="relative h-10 w-10 shrink-0 overflow-hidden rounded-sm bg-bg hairline-box"
                      title="Включить"
                    >
                      {t.coverUrl && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={t.coverUrl} alt="" className="h-full w-full object-cover" />
                      )}
                      <span className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity">
                        <Play className="h-3.5 w-3.5 fill-current text-ink" />
                      </span>
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13.5px] font-medium text-ink">{t.title}</div>
                      <div className="truncate text-[12px] text-ink-muted">{t.artist}</div>
                    </div>
                    <span className="hidden sm:inline font-mono text-[10px] text-ink-muted">
                      {formatTime(t.duration)}
                    </span>
                    <button
                      type="button"
                      disabled={already}
                      onClick={() => {
                        void onAddTrack(playlist.id, t);
                        setRecs((prev) => prev.filter((x) => x.id !== t.id));
                      }}
                      className={`inline-flex items-center gap-1 rounded-full px-3 py-1 font-mono text-[10px] uppercase tracking-[0.06em] hairline-box transition-colors ${
                        already
                          ? "bg-accent/[0.12] border-accent/30 text-accent"
                          : "bg-bg text-ink hover:border-accent/55 hover:text-accent"
                      }`}
                    >
                      {already ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                      {already ? "В списке" : "Добавить"}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
