"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import {
  ChevronLeft,
  ChevronRight,
  Search,
  Globe,
  Settings,
  Menu,
  Heart,
  Clock,
  FolderDown,
  Disc3,
  Play,
  Pause,
  SkipForward,
  X,
  Users,
  Keyboard,
  RefreshCw,
  LayoutGrid,
  Waves,
} from "lucide-react";
import type {
  AlbumSummary,
  AppSettings,
  ArtistSummary,
  AuthUser,
  HistoryEntry,
  HomeFeedData,
  LocalAudioRecord,
  Playlist,
  RepeatMode,
  RuntimeStatus,
  SearchResponse,
  Track,
} from "@/lib/types";
import { GENRES, HARDTEKK_CHIPS, QUICK_SEARCH_TAGS, getCountryOption } from "@/lib/countries";
import { getCoverObjectUrl } from "@/lib/audio/providers/local";
import { saveTrackOffline } from "@/lib/audio/offline";
import {
  DEFAULT_SETTINGS,
  clearRecentSearches,
  listHistory,
  listLikes,
  listLocalAudio,
  listPlaylists,
  loadAudioFxSettings,
  loadEqSettings,
  loadRecentSearches,
  loadSettings,
  pushRecentSearch,
  recordHistory,
  removePlaylist,
  removeRecentSearch,
  savePlaylist,
  saveSettings,
  toggleLikeInDb,
} from "@/lib/db";
import { useAudioEngine } from "@/hooks/useAudioEngine";
import { useKeyboardShortcuts } from "@/hooks/useKeyboardShortcuts";
import { createId, trackFingerprint } from "@/lib/utils";
import { Sidebar, type AppView } from "./Sidebar";
import { MediaCard } from "./MediaCard";
import { SpotifyTrackTable } from "./SpotifyTrackTable";
import { SettingsView } from "./SettingsView";
import { LocalLibraryPanel } from "./LocalLibraryPanel";
import { PlayerBar } from "./PlayerBar";
import { Drawer } from "./Drawer";
import { LyricsPanel, prefetchLyrics } from "./LyricsPanel";
import { QueuePanel } from "./QueuePanel";
import { ArtistView } from "./ArtistView";
import { AlbumView } from "./AlbumView";
import { NowPlayingOverlay } from "./NowPlayingOverlay";
import { ShortcutsModal } from "./ShortcutsModal";
import { PlaylistsView, PLAYLIST_COLORS } from "./PlaylistsView";
import { PlaylistDetailView } from "./PlaylistDetailView";
import { AuthGate, clearAuthSession, loadActiveAuthUser } from "./AuthGate";
import {
  DEFAULT_ACCENT,
  applyThemePalette,
  extractCoverPalette,
  paletteFromHex,
  trimPaletteCache,
} from "@/lib/theme/cover-palette";

const SKIPS_KEY = "featmusic_skips_v1";

function loadSkippedArtists(): Record<string, number> {
  if (typeof window === "undefined") return {};
  try {
    const raw = localStorage.getItem(SKIPS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function saveSkippedArtists(map: Record<string, number>): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(SKIPS_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

type RightPanel = null | "lyrics" | "queue";
type SearchTab = "all" | "tracks" | "artists" | "albums" | "full" | "local";

function getGreeting(): string {
  const h = new Date().getHours();
  if (h >= 5 && h < 12) return "Доброе утро";
  if (h >= 12 && h < 18) return "Добрый день";
  if (h >= 18 && h < 23) return "Добрый вечер";
  return "Доброй ночи";
}

interface ToastState {
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}

export function FeatMusicApp() {
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [skippedArtists, setSkippedArtists] = useState<Record<string, number>>({});
  const skippedRef = useRef<Record<string, number>>({});
  skippedRef.current = skippedArtists;

  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [liveAccentHex, setLiveAccentHex] = useState(DEFAULT_ACCENT.hex);

  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatus>({
    ytDlp: false,
    ytDlpProxy: "",
    ytDlpReachable: null,
    hitmo: true,
    muzofond: true,
    archive: true,
    audius: true,
    itunes: true,
    deezer: true,
    jamendo: false,
    lastfm: false,
  });

  // Атомарная навигация (назад/вперёд как в Spotify — исключает рассинхрон stack/index!)
  const [nav, setNav] = useState<{ stack: AppView[]; index: number }>({
    stack: [{ type: "home" }],
    index: 0,
  });
  const view = nav.stack[nav.index] || { type: "home" };
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Пользовательские данные
  const [likes, setLikes] = useState<Track[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [localRecords, setLocalRecords] = useState<LocalAudioRecord[]>([]);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [libraryLoaded, setLibraryLoaded] = useState(false);

  // Редактирование / умный микс плейлистов
  const [smartMixLoading, setSmartMixLoading] = useState(false);

  // Главная и поиск
  const [homeFeed, setHomeFeed] = useState<HomeFeedData | null>(null);
  const [homeLoading, setHomeLoading] = useState(true);
  const [chartExpanded, setChartExpanded] = useState(false);
  const [recExpanded, setRecExpanded] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [searchTab, setSearchTab] = useState<SearchTab>("all");
  const [searchData, setSearchData] = useState<SearchResponse>({
    tracks: [],
    similarTracks: [],
    similarSeed: null,
    artists: [],
    albums: [],
    topResult: null,
  });
  const [searchLoading, setSearchLoading] = useState(false);

  // Плеер, оверлеи, уведомления
  const [queue, setQueue] = useState<Track[]>([]);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<RepeatMode>("off");
  const [autoplayLoading, setAutoplayLoading] = useState(false);
  const [rightPanel, setRightPanel] = useState<RightPanel>(null);
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [toast, setToast] = useState<ToastState | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setIsOnline(navigator.onLine);
    const goOn = () => setIsOnline(true);
    const goOff = () => setIsOnline(false);
    window.addEventListener("online", goOn);
    window.addEventListener("offline", goOff);
    return () => {
      window.removeEventListener("online", goOn);
      window.removeEventListener("offline", goOff);
    };
  }, []);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const searchSeqRef = useRef(0);
  const searchAbortRef = useRef<AbortController | null>(null);
  const searchCacheRef = useRef<Map<string, { data: SearchResponse; expiresAt: number }>>(new Map());
  const queueRef = useRef<Track[]>([]);
  const currentTrackIdRef = useRef<string | null>(null);
  const shuffleRef = useRef(shuffle);
  const repeatRef = useRef(repeat);
  const autoplayInFlightRef = useRef(false);
  const autoplayLastSeedRef = useRef<string | null>(null);
  const tasteSeqRef = useRef(0);
  const playedSessionIdsRef = useRef<Set<string>>(new Set());
  const likesRef = useRef<Track[]>([]);
  const historyRef = useRef<HistoryEntry[]>([]);
  const playlistsRef = useRef<Playlist[]>([]);

  shuffleRef.current = shuffle;
  repeatRef.current = repeat;
  likesRef.current = likes;
  historyRef.current = history;
  playlistsRef.current = playlists;

  const showToast = useCallback((message: string, actionLabel?: string, onAction?: () => void) => {
    setToast({ message, actionLabel, onAction });
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(
      () => {
        setToast(null);
        toastTimerRef.current = null;
      },
      actionLabel ? 4200 : 2500
    );
  }, []);

  const refreshStatus = useCallback(() => {
    fetch("/api/status")
      .then((r) => r.json())
      .then((st: RuntimeStatus) => setRuntimeStatus(st))
      .catch(() => {});
  }, []);

  const refreshPersistence = useCallback(async () => {
    const [l, h, p, loc] = await Promise.all([
      listLikes(),
      listHistory(),
      listPlaylists(),
      listLocalAudio(),
    ]);
    setLikes(l);
    setHistory(h);
    setPlaylists(p);
    setLocalRecords(loc);
    setRecentSearches(loadRecentSearches());
    setLibraryLoaded(true);
  }, []);

  useEffect(() => {
    setAuthUser(loadActiveAuthUser());
    setAuthReady(true);
    setSkippedArtists(loadSkippedArtists());
    setSettings(loadSettings());
    setSettingsLoaded(true);
    void refreshPersistence();
    refreshStatus();
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, [refreshPersistence, refreshStatus]);

  const localCoverMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const rec of localRecords) {
      const url = getCoverObjectUrl(rec);
      if (url) map.set(rec.id, url);
    }
    return map;
  }, [localRecords]);

  const hydrateTrack = useCallback(
    (track: Track): Track => {
      if (track.source !== "local") return track;
      const liveUrl = localCoverMap.get(track.id);
      if (liveUrl) return { ...track, coverUrl: liveUrl, hasFullLocalBlob: true };
      if (track.coverUrl?.startsWith("blob:")) return { ...track, coverUrl: undefined };
      return track;
    },
    [localCoverMap]
  );

  const hydratedLikes = useMemo(() => likes.map(hydrateTrack), [likes, hydrateTrack]);
  const hydratedHistory = useMemo(
    () => history.map((h) => ({ ...h, track: hydrateTrack(h.track) })),
    [history, hydrateTrack]
  );
  const localTracks = useMemo<Track[]>(
    () =>
      localRecords.map((rec) => ({
        ...rec.track,
        coverUrl: localCoverMap.get(rec.id),
        hasFullLocalBlob: true,
        isFullStream: true,
      })),
    [localRecords, localCoverMap]
  );
  const likedIds = useMemo(() => new Set(likes.map((t) => t.id)), [likes]);

  const computeUserTaste = useCallback(() => {
    const score = new Map<string, { display: string; weight: number }>();
    const skipNames = new Set([
      "локальный файл",
      "unknown artist",
      "неизвестный артист",
      "various artists",
    ]);

    const addOne = (rawName: string | undefined, weight: number) => {
      if (!rawName) return;
      const cleaned = rawName.trim();
      if (cleaned.length < 2) return;
      const key = cleaned.toLowerCase();
      if (skipNames.has(key)) return;
      const prev = score.get(key);
      if (prev) {
        prev.weight += weight;
      } else {
        score.set(key, { display: cleaned, weight });
      }
    };

    const addTrackArtists = (raw: string | undefined, weight: number) => {
      if (!raw) return;
      const parts = raw
        .split(/\s*(?:,|&|\bfeat\.?|\bft\.?)\s*/i)
        .map((s) => s.trim())
        .filter((s) => s.length >= 2);
      if (parts.length === 0) return;
      addOne(parts[0], weight);
      for (const co of parts.slice(1, 3)) {
        addOne(co, weight * 0.5);
      }
    };

    // 1. Лайки — наивысший вес
    likes.slice(0, 40).forEach((t, i) => {
      addTrackArtists(t.artist, 5.0 - Math.min(2.2, i * 0.06));
    });

    // 2. Все плейлисты — сильный сигнал вкуса (с лимитом на артиста внутри плейлиста)
    for (const pl of playlists.slice(0, 20)) {
      const perArtistCount = new Map<string, number>();
      for (const t of pl.tracks.slice(0, 80)) {
        const leadKey = t.artist.split(",")[0].split("&")[0].trim().toLowerCase();
        const cnt = perArtistCount.get(leadKey) || 0;
        if (cnt >= 5) continue;
        perArtistCount.set(leadKey, cnt + 1);
        addTrackArtists(t.artist, pl.pinned ? 3.8 : 3.2);
      }
    }

    // 3. Недавние прослушивания (частота + свежесть)
    history.slice(0, 45).forEach((h, i) => {
      const cnt = Math.min(6, h.playCount || 1);
      addTrackArtists(h.track.artist, 1.6 + cnt * 0.7 - Math.min(1.1, i * 0.025));
    });

    const sorted = Array.from(score.values()).sort((a, b) => b.weight - a.weight);
    const seeds = sorted.map((x) => x.display).slice(0, 8);
    const basis = seeds.slice(0, 4);

    const playlistFps = playlists.flatMap((pl) =>
      pl.tracks.slice(0, 25).map((t) => trackFingerprint(t.artist, t.title))
    );

    const exclude = Array.from(
      new Set([
        ...likes.slice(0, 35).map((t) => trackFingerprint(t.artist, t.title)),
        ...playlistFps.slice(0, 35),
        ...history.slice(0, 35).map((h) => trackFingerprint(h.track.artist, h.track.title)),
      ])
    )
      .filter((x) => x.length >= 3)
      .slice(0, 95);

    const penalize = Object.entries(skippedRef.current)
      .filter(([, count]) => count >= 2)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
      .map(([name]) => name);

    return { seeds, exclude, basis, penalize };
  }, [likes, playlists, history]);

  const loadHome = useCallback(
    async (
      countryCode: AppSettings["country"],
      seedArtists: string[],
      excludeFps: string[] = [],
      refresh = false,
      penalizeArtists: string[] = []
    ) => {
      const cacheKey = `featmusic_home_cache_v1_${countryCode}`;
      let showedCache = false;
      if (!refresh && typeof window !== "undefined") {
        try {
          const raw = localStorage.getItem(cacheKey);
          if (raw) {
            const parsed = JSON.parse(raw) as HomeFeedData;
            if (parsed?.chart?.length || parsed?.recommended?.length) {
              setHomeFeed(parsed);
              setHomeLoading(false);
              showedCache = true;
            }
          }
        } catch {
          // ignore corrupted cache
        }
      }
      if (!showedCache) setHomeLoading(true);
      try {
        const params = new URLSearchParams({ country: countryCode });
        if (seedArtists.length > 0) params.set("seeds", seedArtists.join("|"));
        if (excludeFps.length > 0) params.set("exclude", excludeFps.join("|"));
        if (penalizeArtists.length > 0) params.set("penalize", penalizeArtists.join("|"));
        if (refresh) params.set("refresh", "1");
        const res = await fetch(`/api/home?${params.toString()}`);
        if (res.ok) {
          const fresh = (await res.json()) as HomeFeedData;
          setHomeFeed(fresh);
          if (typeof window !== "undefined") {
            try {
              localStorage.setItem(cacheKey, JSON.stringify(fresh));
            } catch {
              // ignore quota errors
            }
          }
        }
      } catch {
        if (!showedCache) showToast("Не удалось загрузить ленту");
      } finally {
        setHomeLoading(false);
      }
    },
    [showToast]
  );

  // Ждём загрузки лайков/плейлистов/истории из IndexedDB, чтобы НЕ забивать рекомендации дефолтными сидами
  const initialHomeLoadedRef = useRef<{ country: string; sig: string } | null>(null);
  useEffect(() => {
    if (!settingsLoaded || !libraryLoaded || !authUser) return;
    const { seeds, exclude, penalize } = computeUserTaste();
    const sig = `${settings.country}::${seeds.join("|").toLowerCase()}`;
    const prev = initialHomeLoadedRef.current;
    if (prev && prev.sig === sig) return;
    const tasteChangedSameCountry = Boolean(prev && prev.country === settings.country);
    initialHomeLoadedRef.current = { country: settings.country, sig };
    void loadHome(settings.country, seeds, exclude, tasteChangedSameCountry, penalize);
  }, [settingsLoaded, libraryLoaded, authUser, settings.country, computeUserTaste, loadHome]);

  const runSearch = useCallback(
    async (query: string, tab: SearchTab, commitHistory = false) => {
      const cleaned = query.trim();
      if (!cleaned) {
        searchAbortRef.current?.abort();
        setSearchData({
          tracks: [],
          similarTracks: [],
          similarSeed: null,
          didYouMean: null,
          artists: [],
          albums: [],
          topResult: null,
        });
        setSearchLoading(false);
        return;
      }

      if (commitHistory && cleaned.length >= 2) {
        setRecentSearches(pushRecentSearch(cleaned));
      }

      if (tab === "local") {
        searchAbortRef.current?.abort();
        const q = cleaned.toLowerCase();
        const matches = localTracks.filter((t) =>
          `${t.title} ${t.artist} ${t.album || ""}`.toLowerCase().includes(q)
        );
        setSearchData({
          tracks: matches,
          similarTracks: [],
          similarSeed: null,
          didYouMean: null,
          artists: [],
          albums: [],
          topResult: matches[0] ? { kind: "track", item: matches[0] } : null,
        });
        setSearchLoading(false);
        return;
      }

      const onlyFull = tab === "full" || settings.onlyFullTracks;
      const cacheKey = `${settings.country}:${onlyFull ? 1 : 0}:${cleaned.toLowerCase()}`;
      const cached = searchCacheRef.current.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        searchAbortRef.current?.abort();
        setSearchData(cached.data);
        setSearchLoading(false);
        return;
      }

      searchAbortRef.current?.abort();
      const ctrl = new AbortController();
      searchAbortRef.current = ctrl;
      const seq = ++searchSeqRef.current;
      setSearchLoading(true);
      try {
        const params = new URLSearchParams({
          q: cleaned,
          country: settings.country,
          limit: "20",
          meta: "1",
        });
        if (onlyFull) params.set("full", "1");

        const res = await fetch(`/api/search?${params.toString()}`, { signal: ctrl.signal });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as SearchResponse;
        if (seq !== searchSeqRef.current || ctrl.signal.aborted) return;

        const qLower = cleaned.toLowerCase();
        const matchingLocal = localTracks.filter((t) =>
          `${t.title} ${t.artist}`.toLowerCase().includes(qLower)
        );
        const mergedTracks = [...matchingLocal, ...(data.tracks || [])].slice(0, 10);
        const normalized: SearchResponse = {
          tracks: mergedTracks,
          similarTracks: data.similarTracks || [],
          similarSeed: data.similarSeed || (mergedTracks[0] ? { title: mergedTracks[0].title, artist: mergedTracks[0].artist } : null),
          didYouMean: data.didYouMean || null,
          artists: data.artists || [],
          albums: data.albums || [],
          topResult: data.topResult || (mergedTracks[0] ? { kind: "track", item: mergedTracks[0] } : null),
        };
        if (searchCacheRef.current.size >= 40) {
          const oldest = searchCacheRef.current.keys().next().value;
          if (oldest !== undefined) searchCacheRef.current.delete(oldest);
        }
        searchCacheRef.current.set(cacheKey, {
          data: normalized,
          expiresAt: Date.now() + 5 * 60 * 1000,
        });
        setSearchData(normalized);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        if (seq === searchSeqRef.current) showToast("Ошибка поиска");
      } finally {
        if (seq === searchSeqRef.current && !ctrl.signal.aborted) setSearchLoading(false);
      }
    },
    [localTracks, settings.country, settings.onlyFullTracks, showToast]
  );

  useEffect(() => {
    if (view.type !== "search") return;
    const timer = window.setTimeout(() => {
      void runSearch(searchQuery, searchTab, false);
    }, 150);
    return () => window.clearTimeout(timer);
  }, [searchQuery, searchTab, view.type, runSearch]);

  const navigate = useCallback((next: AppView) => {
    setNav((prev) => {
      const cur = prev.stack[prev.index];
      if (
        cur &&
        cur.type === next.type &&
        ((cur.type === "playlist" && next.type === "playlist" && cur.id === next.id) ||
          (cur.type === "artist" && next.type === "artist" && cur.id === next.id) ||
          (cur.type === "album" && next.type === "album" && cur.id === next.id) ||
          (cur.type === "library" && next.type === "library" && cur.section === next.section) ||
          cur.type === "home" ||
          cur.type === "search" ||
          cur.type === "genres" ||
          cur.type === "playlists" ||
          cur.type === "settings")
      ) {
        return prev;
      }
      const nextStack = [...prev.stack.slice(0, prev.index + 1), next].slice(-40);
      return { stack: nextStack, index: nextStack.length - 1 };
    });
  }, []);

  const goBack = () => {
    setNav((prev) => (prev.index > 0 ? { ...prev, index: prev.index - 1 } : prev));
  };

  const goForward = () => {
    setNav((prev) =>
      prev.index < prev.stack.length - 1 ? { ...prev, index: prev.index + 1 } : prev
    );
  };

  const playNextRef = useRef<(fromEnd?: boolean) => void>(() => {});
  const playPrevRef = useRef<() => void>(() => {});

  const fetchAutoplayBatch = useCallback(
    async (seedTrack: Track, existingQueue: Track[]): Promise<Track[]> => {
      if (autoplayInFlightRef.current) return [];
      autoplayInFlightRef.current = true;
      setAutoplayLoading(true);
      try {
        const { seeds: tasteSeedsRaw, penalize } = computeUserTaste();
        const tasteSeeds = tasteSeedsRaw.slice(0, 5);
        const existingIds = new Set(existingQueue.map((t) => t.id));
        const existingFps = new Set(
          existingQueue.map((t) => trackFingerprint(t.artist, t.title))
        );
        const excludeList = Array.from(
          new Set([
            ...existingQueue.slice(-50).map((t) => t.id),
            ...existingQueue.slice(-50).map((t) => trackFingerprint(t.artist, t.title)),
            ...historyRef.current.slice(0, 30).map((h) => trackFingerprint(h.track.artist, h.track.title)),
            ...likesRef.current.slice(0, 15).map((t) => trackFingerprint(t.artist, t.title)),
            seedTrack.id,
            trackFingerprint(seedTrack.artist, seedTrack.title),
          ])
        )
          .filter((x) => x.length >= 3)
          .slice(0, 150);

        const params = new URLSearchParams({
          mode: "autoplay",
          artist: seedTrack.artist,
          title: seedTrack.title,
          limit: "16",
        });
        if (seedTrack.artistId) params.set("artistId", seedTrack.artistId);
        if (tasteSeeds.length > 0) params.set("seeds", tasteSeeds.join("|"));
        if (excludeList.length > 0) params.set("exclude", excludeList.join("|"));
        if (penalize.length > 0) params.set("penalize", penalize.join("|"));

        const res = await fetch(`/api/radio?${params.toString()}`, {
          signal: AbortSignal.timeout(10_000),
        });
        if (!res.ok) return [];
        const data = (await res.json()) as { tracks?: Track[] };
        const fresh = (data.tracks || []).filter((t) => {
          if (existingIds.has(t.id)) return false;
          const fp = trackFingerprint(t.artist, t.title);
          if (existingFps.has(fp)) return false;
          return true;
        });
        return fresh;
      } catch {
        return [];
      } finally {
        autoplayInFlightRef.current = false;
        setAutoplayLoading(false);
      }
    },
    [computeUserTaste]
  );

  const fetchAutoplayRef = useRef(fetchAutoplayBatch);
  fetchAutoplayRef.current = fetchAutoplayBatch;

  const ensureAutoplayRefill = useCallback((seedTrack: Track, list: Track[]) => {
    if (repeatRef.current !== "off") return;
    if (!seedTrack || seedTrack.source === "local") return;
    const idx = list.findIndex((t) => t.id === seedTrack.id);
    if (idx < 0) return;
    const remaining = list.length - 1 - idx;
    if (remaining > 4) return;
    const seedKey = `${seedTrack.id}::${list.length}`;
    if (autoplayLastSeedRef.current === seedKey) return;
    autoplayLastSeedRef.current = seedKey;

    void fetchAutoplayRef.current(seedTrack, list).then((fresh) => {
      if (fresh.length === 0) return;
      setQueue((prev) => {
        const ids = new Set(prev.map((t) => t.id));
        const fps = new Set(prev.map((t) => trackFingerprint(t.artist, t.title)));
        const add = fresh.filter(
          (t) => !ids.has(t.id) && !fps.has(trackFingerprint(t.artist, t.title))
        );
        if (add.length === 0) return prev;
        // Не раздуваем очередь бесконечно в памяти — держим до 80 последних треков
        return [...prev, ...add].slice(-80);
      });
    });
  }, []);

  const ensureAutoplayRefillRef = useRef(ensureAutoplayRefill);
  ensureAutoplayRefillRef.current = ensureAutoplayRefill;

  const engine = useAudioEngine({
    crossfadeSeconds: settings.crossfadeSeconds,
    fxTransitionMs: settings.fxTransitionMs,
    ecoMode: settings.ecoMode,
    prioritizeFullTracks: settings.prioritizeFullTracks,
    autoSkipErrors: settings.autoSkipErrors,
    onTrackStarted: (track) => {
      playedSessionIdsRef.current.add(track.id);
      if (playedSessionIdsRef.current.size > 120) {
        const first = playedSessionIdsRef.current.values().next().value;
        if (first) playedSessionIdsRef.current.delete(first);
      }
      void recordHistory(track).then(() => {
        void listHistory().then(setHistory);
      });
      // Мгновенная предзагрузка текста + аудио следующих 2 треков (0 мс открытие «Текста» и бесшовный фон!)
      prefetchLyrics(track);
      const list = queueRef.current;
      ensureAutoplayRefillRef.current(track, list);
      const idx = list.findIndex((t) => t.id === track.id);
      if (idx >= 0) {
        if (idx + 1 < list.length) {
          enginePrewarmRef.current(list[idx + 1]);
          prefetchLyrics(list[idx + 1]);
        }
        if (idx + 2 < list.length) enginePrewarmRef.current(list[idx + 2]);
      }
    },
    onTrackEnded: () => playNextRef.current(true),
    onPrevRequest: () => playPrevRef.current(),
    onNextRequest: () => playNextRef.current(false),
    onError: (msg) => showToast(msg),
  });

  const enginePrewarmRef = useRef(engine.prewarmTrack);
  enginePrewarmRef.current = engine.prewarmTrack;

  useEffect(() => {
    engine.setCrossfadeSeconds(settings.crossfadeSeconds);
  }, [settings.crossfadeSeconds]); // eslint-disable-line react-hooks/exhaustive-deps

  // Eco-RAM & Compact UI body classes
  useEffect(() => {
    if (typeof document === "undefined") return;
    document.body.classList.toggle("eco-ram", Boolean(settings.ecoMode));
    document.body.classList.toggle("compact-ui", Boolean(settings.compactUi));
    if (settings.ecoMode) {
      trimPaletteCache();
      engine.trimMemory();
    }
  }, [settings.ecoMode, settings.compactUi]); // eslint-disable-line react-hooks/exhaustive-deps

  // Dynamic adaptive UI color theme extracted from playing track cover art
  useEffect(() => {
    if (!settingsLoaded) return;
    if (!settings.coverTheme) {
      applyThemePalette(DEFAULT_ACCENT, settings.coverThemeIntensity, 420);
      setLiveAccentHex(DEFAULT_ACCENT.hex);
      return;
    }
    if (settings.lockedAccentHex) {
      const locked = paletteFromHex(settings.lockedAccentHex);
      applyThemePalette(locked, settings.coverThemeIntensity, 420);
      setLiveAccentHex(locked.hex);
      return;
    }
    const coverUrl = engine.currentTrack?.coverUrl;
    if (!coverUrl) {
      applyThemePalette(DEFAULT_ACCENT, settings.coverThemeIntensity, 460);
      setLiveAccentHex(DEFAULT_ACCENT.hex);
      return;
    }
    let cancelled = false;
    void extractCoverPalette(coverUrl, settings.coverThemeIntensity).then((pal) => {
      if (cancelled) return;
      applyThemePalette(pal, settings.coverThemeIntensity, settings.ecoMode ? 0 : 540);
      setLiveAccentHex(pal.hex);
    });
    return () => {
      cancelled = true;
    };
  }, [
    settingsLoaded,
    settings.coverTheme,
    settings.coverThemeIntensity,
    settings.lockedAccentHex,
    settings.ecoMode,
    engine.currentTrack?.coverUrl,
  ]);

  const handleTrimMemory = useCallback(() => {
    trimPaletteCache();
    searchCacheRef.current.clear();
    engine.trimMemory();
    showToast("Кеши памяти очищены");
  }, [engine, showToast]);

  currentTrackIdRef.current = engine.currentTrack?.id || null;
  queueRef.current = queue;

  // При любом расширении очереди сразу прогреваем следующие 2 трека для бесшовного автоперехода в фоне
  useEffect(() => {
    const curId = engine.currentTrack?.id;
    if (!curId || queue.length < 2) return;
    const idx = queue.findIndex((t) => t.id === curId);
    if (idx < 0) return;
    if (idx + 1 < queue.length) {
      enginePrewarmRef.current(queue[idx + 1]);
      prefetchLyrics(queue[idx + 1]);
    }
    if (idx + 2 < queue.length) enginePrewarmRef.current(queue[idx + 2]);
  }, [queue, engine.currentTrack?.id]);

  const playFromList = useCallback(
    (track: Track, list: Track[]) => {
      if (engine.currentTrack?.id === track.id) {
        if (queueRef.current.length === 0 && list.length > 0) setQueue(list);
        void engine.togglePlay();
        return;
      }
      tasteSeqRef.current++;
      autoplayLastSeedRef.current = null;
      setQueue(list);
      void engine.playTrack(track, true);
    },
    [engine]
  );

  // Клик по треку из «Рекомендации для тебя» / «Моя волна»:
  // следующая музыка строится по недавним + плейлистам + лайкам + выбранному треку, а НЕ из остального грида.
  const playFromTaste = useCallback(
    (track: Track) => {
      if (engine.currentTrack?.id === track.id) {
        void engine.togglePlay();
        return;
      }
      const seq = ++tasteSeqRef.current;
      autoplayLastSeedRef.current = null;
      setQueue([track]);
      void engine.playTrack(track, true);

      const { seeds, penalize } = computeUserTaste();
      const excludeList = Array.from(
        new Set([
          track.id,
          trackFingerprint(track.artist, track.title),
          ...historyRef.current.slice(0, 25).map((h) => trackFingerprint(h.track.artist, h.track.title)),
          ...likesRef.current.slice(0, 15).map((t) => trackFingerprint(t.artist, t.title)),
        ])
      )
        .filter((x) => x.length >= 3)
        .slice(0, 120);

      const params = new URLSearchParams({
        mode: "taste",
        artist: track.artist,
        title: track.title,
        limit: "18",
      });
      if (track.artistId) params.set("artistId", track.artistId);
      if (seeds.length > 0) params.set("seeds", seeds.join("|"));
      if (excludeList.length > 0) params.set("exclude", excludeList.join("|"));
      if (penalize.length > 0) params.set("penalize", penalize.join("|"));

      setAutoplayLoading(true);
      void fetch(`/api/radio?${params.toString()}`, {
        signal: AbortSignal.timeout(12_000),
      })
        .then((r) => (r.ok ? (r.json() as Promise<{ tracks?: Track[] }>) : { tracks: [] }))
        .then((data) => {
          if (seq !== tasteSeqRef.current) return;
          const clickedFp = trackFingerprint(track.artist, track.title);
          const fresh = (data.tracks || []).filter(
            (t) => t.id !== track.id && trackFingerprint(t.artist, t.title) !== clickedFp
          );
          if (fresh.length === 0) return;
          setQueue((prev) => {
            const ids = new Set(prev.map((t) => t.id));
            const fps = new Set(prev.map((t) => trackFingerprint(t.artist, t.title)));
            const add = fresh.filter(
              (t) => !ids.has(t.id) && !fps.has(trackFingerprint(t.artist, t.title))
            );
            return add.length > 0 ? [...prev, ...add].slice(-80) : prev;
          });
          if (fresh[0]) enginePrewarmRef.current(fresh[0]);
          if (fresh[1]) enginePrewarmRef.current(fresh[1]);
        })
        .catch(() => {})
        .finally(() => {
          if (seq === tasteSeqRef.current) setAutoplayLoading(false);
        });
    },
    [computeUserTaste, engine]
  );

  const playNext = useCallback((fromEnd = false) => {
    const list = queueRef.current;
    if (list.length === 0) return;
    const curId = currentTrackIdRef.current;
    const idx = curId ? list.findIndex((t) => t.id === curId) : -1;
    const curTrack = idx >= 0 ? list[idx] : engine.currentTrack;

    // Учитываем ручной ранний скип (< 12s), чтобы улучшить рекомендации
    if (
      !fromEnd &&
      curTrack &&
      curTrack.source !== "local" &&
      engine.currentTime >= 0.8 &&
      engine.currentTime < 12 &&
      engine.duration > 30
    ) {
      const lead = (curTrack.artist.split(",")[0] || curTrack.artist).trim().toLowerCase();
      if (lead.length >= 2) {
        const nextMap = { ...skippedRef.current, [lead]: (skippedRef.current[lead] || 0) + 1 };
        setSkippedArtists(nextMap);
        saveSkippedArtists(nextMap);
      }
    }

    if (repeatRef.current === "one" && idx >= 0) {
      void engine.playTrack(list[idx], false);
      return;
    }

    if (shuffleRef.current && list.length > 1) {
      const unplayed = list.filter(
        (t) => t.id !== curId && !playedSessionIdsRef.current.has(t.id)
      );
      if (unplayed.length > 0) {
        const pick = unplayed[Math.floor(Math.random() * unplayed.length)];
        if (unplayed.length <= 3 && curTrack) ensureAutoplayRefill(curTrack, list);
        void engine.playTrack(pick, true);
        return;
      }
      // Все текущие треки уже проиграны — в бесконечном режиме подгружаем свежую волну!
      if (repeatRef.current === "off" && curTrack && curTrack.source !== "local") {
        void fetchAutoplayRef.current(curTrack, list).then((fresh) => {
          if (fresh.length > 0) {
            setQueue((prev) => [...prev, ...fresh].slice(-80));
            void engine.playTrack(fresh[0], true);
          } else {
            const pick = list[Math.floor(Math.random() * list.length)];
            void engine.playTrack(pick, true);
          }
        });
        return;
      }
      let nextIdx = idx;
      while (nextIdx === idx) nextIdx = Math.floor(Math.random() * list.length);
      void engine.playTrack(list[nextIdx], true);
      return;
    }

    const nextIdx = idx + 1;
    if (nextIdx >= list.length) {
      if (repeatRef.current === "all") {
        void engine.playTrack(list[0], true);
        return;
      }
      // Бесконечная очередь: НЕ зацикливаем, а подгружаем свежие похожие треки
      if (curTrack && curTrack.source !== "local") {
        showToast("Подбираем следующий трек…");
        void fetchAutoplayRef.current(curTrack, list).then((fresh) => {
          if (fresh.length > 0) {
            setQueue((prev) => {
              const ids = new Set(prev.map((t) => t.id));
              const add = fresh.filter((t) => !ids.has(t.id));
              return [...prev, ...add].slice(-80);
            });
            void engine.playTrack(fresh[0], true);
          } else {
            showToast("Новые похожие треки не найдены");
          }
        });
      }
      return;
    }

    if (list.length - 1 - nextIdx <= 2 && curTrack) {
      ensureAutoplayRefill(curTrack, list);
    }
    void engine.playTrack(list[nextIdx], true);
  }, [engine, ensureAutoplayRefill, showToast]);

  const playPrev = useCallback(() => {
    const list = queueRef.current;
    if (list.length === 0) return;
    if (engine.currentTime > 4) {
      engine.seek(0);
      return;
    }
    const curId = currentTrackIdRef.current;
    const idx = curId ? list.findIndex((t) => t.id === curId) : 0;
    const prevIdx = idx <= 0 ? list.length - 1 : idx - 1;
    void engine.playTrack(list[prevIdx], false);
  }, [engine]);

  playNextRef.current = playNext;
  playPrevRef.current = playPrev;

  const handlePlayNextInQueue = useCallback(
    (track: Track) => {
      setQueue((prev) => {
        if (prev.length === 0) return [track];
        const curIdx = currentTrackIdRef.current
          ? prev.findIndex((t) => t.id === currentTrackIdRef.current)
          : -1;
        const filtered = prev.filter((t) => t.id !== track.id);
        const insertAt = curIdx >= 0 ? Math.min(curIdx + 1, filtered.length) : 0;
        return [...filtered.slice(0, insertAt), track, ...filtered.slice(insertAt)];
      });
      showToast(`Следующим: ${track.title}`);
    },
    [showToast]
  );

  const handleAddToQueue = useCallback(
    (track: Track) => {
      setQueue((prev) => (prev.some((t) => t.id === track.id) ? prev : [...prev, track]));
      showToast(`В очереди: ${track.title}`);
    },
    [showToast]
  );

  const handleRemoveFromQueue = useCallback((trackId: string) => {
    setQueue((prev) => prev.filter((t) => t.id !== trackId));
  }, []);

  const handleMoveInQueue = useCallback((index: number, delta: -1 | 1) => {
    setQueue((prev) => {
      const nextIdx = index + delta;
      if (nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  }, []);

  const handleClearQueue = useCallback(() => {
    autoplayLastSeedRef.current = null;
    setQueue((prev) => {
      const cur = prev.find((t) => t.id === currentTrackIdRef.current);
      return cur ? [cur] : [];
    });
    showToast("Очередь очищена");
  }, [showToast]);

  const handleShuffleQueue = useCallback(() => {
    setQueue((prev) => {
      if (prev.length < 3) return prev;
      const curId = currentTrackIdRef.current;
      const curIdx = prev.findIndex((t) => t.id === curId);
      const head = curIdx >= 0 ? [prev[curIdx]] : [];
      const rest = curIdx >= 0 ? [...prev.slice(0, curIdx), ...prev.slice(curIdx + 1)] : [...prev];
      for (let i = rest.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        const tmp = rest[i];
        rest[i] = rest[j];
        rest[j] = tmp;
      }
      return [...head, ...rest];
    });
    showToast("Очередь перемешана");
  }, [showToast]);

  const handleSearchArtist = useCallback(
    (artistName: string) => {
      const clean = artistName.trim();
      if (!clean) return;
      setSearchQuery(clean);
      setSearchTab("all");
      setNowPlayingOpen(false);
      setRecentSearches(pushRecentSearch(clean));
      navigate({ type: "search" });
    },
    [navigate]
  );

  const handleStartRadioByArtist = useCallback(
    async (artistId: string, name: string) => {
      showToast(`Запуск радио: ${name}…`);
      try {
        const res = await fetch(`/api/radio?artistId=${encodeURIComponent(artistId)}`);
        const data = (await res.json()) as { tracks?: Track[] };
        if (data.tracks && data.tracks.length > 0) {
          setQueue(data.tracks);
          void engine.playTrack(data.tracks[0], true);
          showToast(`Радио «${name}» · ${data.tracks.length} треков`);
        } else {
          showToast("Не удалось собрать радио");
        }
      } catch {
        showToast("Ошибка радио");
      }
    },
    [engine, showToast]
  );

  const handleSaveOffline = useCallback(
    async (track: Track) => {
      const exists = localRecords.some(
        (r) =>
          r.track.title.toLowerCase() === track.title.toLowerCase() &&
          r.track.artist.toLowerCase() === track.artist.toLowerCase()
      );
      if (exists) {
        showToast("Уже сохранено в Локальные файлы");
        return;
      }
      showToast(`Сохраняем офлайн: ${track.title}…`);
      try {
        await saveTrackOffline(track);
        setLocalRecords(await listLocalAudio());
        showToast(`Сохранено в Локальные файлы: ${track.title}`);
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Ошибка сохранения");
      }
    },
    [localRecords, showToast]
  );

  const handleDownloadMp3 = useCallback(
    (track: Track) => {
      if (track.source === "local") return;
      let url: string;
      if ((track.source === "archive" || track.source === "audius" || track.source === "jamendo") && track.streamUrl) {
        url = track.streamUrl;
      } else {
        const params = new URLSearchParams({
          mode: "download",
          artist: track.artist.replace(/,\s*/g, " "),
          title: track.title,
          duration: String(Math.round(track.duration || 0)),
        });
        url = `/api/stream?${params.toString()}`;
      }
      const a = document.createElement("a");
      a.href = url;
      a.rel = "noopener";
      a.target = "_blank";
      a.click();
      showToast(`Скачивание: ${track.title}…`);
    },
    [showToast]
  );

  const handleLogout = useCallback(() => {
    engine.pause();
    clearAuthSession();
    setAuthUser(null);
    showToast("Ты вышел из аккаунта");
  }, [engine, showToast]);

  const handleToggleLike = useCallback(
    async (track: Track) => {
      const nowLiked = await toggleLikeInDb(track);
      if (nowLiked) {
        const lead = (track.artist.split(",")[0] || track.artist).trim().toLowerCase();
        if (lead && skippedRef.current[lead]) {
          const nextMap = { ...skippedRef.current };
          delete nextMap[lead];
          setSkippedArtists(nextMap);
          saveSkippedArtists(nextMap);
        }
      }
      setLikes(await listLikes());
      showToast(nowLiked ? "Добавлено в любимые" : "Убрано из любимых");
    },
    [showToast]
  );

  const handleCreatePlaylist = useCallback(
    async (input?: {
      name: string;
      description?: string;
      color?: string;
      pinned?: boolean;
      tracks?: Track[];
    }) => {
      const nextColor =
        input?.color || PLAYLIST_COLORS[playlistsRef.current.length % PLAYLIST_COLORS.length].hex;
      const name = (input?.name || `Плейлист #${playlistsRef.current.length + 1}`).trim().slice(0, 60);
      const now = Date.now();
      const pl: Playlist = {
        id: createId("pl"),
        name,
        description: input?.description?.trim().slice(0, 200) || undefined,
        color: nextColor,
        pinned: Boolean(input?.pinned),
        tracks: input?.tracks || [],
        createdAt: now,
        updatedAt: now,
      };
      await savePlaylist(pl);
      setPlaylists(await listPlaylists());
      navigate({ type: "playlist", id: pl.id });
      showToast(`Создан плейлист «${name}»`);
    },
    [navigate, showToast]
  );

  const handleUpdatePlaylist = useCallback(
    async (next: Playlist) => {
      await savePlaylist({ ...next, updatedAt: Date.now() });
      setPlaylists(await listPlaylists());
      showToast(`Сохранено: «${next.name}»`);
    },
    [showToast]
  );

  const handleTogglePinPlaylist = useCallback(
    async (pl: Playlist) => {
      const nextPinned = !pl.pinned;
      await savePlaylist({ ...pl, pinned: nextPinned, updatedAt: Date.now() });
      setPlaylists(await listPlaylists());
      showToast(nextPinned ? `Закреплён: «${pl.name}»` : `Откреплён: «${pl.name}»`);
    },
    [showToast]
  );

  const handleDuplicatePlaylist = useCallback(
    async (pl: Playlist) => {
      const now = Date.now();
      const copy: Playlist = {
        ...pl,
        id: createId("pl"),
        name: `${pl.name.slice(0, 50)} (копия)`,
        pinned: false,
        tracks: [...pl.tracks],
        createdAt: now,
        updatedAt: now,
      };
      await savePlaylist(copy);
      setPlaylists(await listPlaylists());
      showToast(`Создана копия: «${copy.name}»`);
    },
    [showToast]
  );

  const triggerDownload = useCallback((filename: string, content: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1500);
  }, []);

  const sanitizeFilename = (name: string) =>
    name.replace(/[^\p{L}\p{N}\s_-]+/gu, "").trim().replace(/\s+/g, "_") || "playlist";

  const handleExportPlaylistJson = useCallback(
    (pl: Playlist) => {
      const payload = { format: "featmusic-playlist", version: 1, playlist: pl };
      triggerDownload(
        `${sanitizeFilename(pl.name)}.featmusic.json`,
        JSON.stringify(payload, null, 2),
        "application/json;charset=utf-8"
      );
      showToast(`Экспортировано: «${pl.name}» (JSON)`);
    },
    [showToast, triggerDownload]
  );

  const handleExportPlaylistM3u = useCallback(
    (pl: Playlist) => {
      const lines = ["#EXTM3U", `#PLAYLIST:${pl.name}`];
      const origin = typeof window !== "undefined" ? window.location.origin : "";
      for (const t of pl.tracks) {
        const dur = Math.round(t.duration || 0);
        lines.push(`#EXTINF:${dur},${t.artist} - ${t.title}`);
        if (t.streamUrl) {
          lines.push(t.streamUrl);
        } else if (t.source !== "local" && origin) {
          const p = new URLSearchParams({
            artist: t.artist.replace(/,\s*/g, " "),
            title: t.title,
            duration: String(dur),
          });
          lines.push(`${origin}/api/stream?${p.toString()}`);
        } else if (t.previewUrl) {
          lines.push(t.previewUrl);
        } else {
          lines.push(`featmusic://local/${t.id}`);
        }
      }
      triggerDownload(
        `${sanitizeFilename(pl.name)}.m3u8`,
        lines.join("\n"),
        "audio/x-mpegurl;charset=utf-8"
      );
      showToast(`Экспортировано: «${pl.name}» (.m3u8)`);
    },
    [showToast, triggerDownload]
  );

  const handleImportPlaylistJson = useCallback(
    async (file: File) => {
      try {
        const raw = await file.text();
        const parsed = JSON.parse(raw) as
          | { playlist?: Partial<Playlist>; playlists?: Partial<Playlist>[] }
          | Partial<Playlist>;
        const incoming: Partial<Playlist>[] = Array.isArray((parsed as { playlists?: unknown }).playlists)
          ? ((parsed as { playlists: Partial<Playlist>[] }).playlists || [])
          : (parsed as { playlist?: Partial<Playlist> }).playlist
          ? [(parsed as { playlist: Partial<Playlist> }).playlist]
          : [parsed as Partial<Playlist>];

        let importedCount = 0;
        let lastId: string | null = null;
        for (const item of incoming.slice(0, 20)) {
          if (!item || typeof item.name !== "string" || !item.name.trim() || !Array.isArray(item.tracks)) {
            continue;
          }
          const validTracks = item.tracks.filter(
            (t): t is Track =>
              Boolean(
                t &&
                  typeof t.id === "string" &&
                  typeof t.title === "string" &&
                  typeof t.artist === "string"
              )
          );
          const now = Date.now();
          const newPl: Playlist = {
            id: createId("pl"),
            name: item.name.trim().slice(0, 60),
            description:
              typeof item.description === "string"
                ? item.description.trim().slice(0, 200) || undefined
                : undefined,
            color:
              typeof item.color === "string" && /^#[0-9a-fA-F]{6}$/.test(item.color)
                ? item.color
                : PLAYLIST_COLORS[importedCount % PLAYLIST_COLORS.length].hex,
            pinned: Boolean(item.pinned),
            tracks: validTracks.slice(0, 500),
            createdAt: now,
            updatedAt: now,
          };
          await savePlaylist(newPl);
          lastId = newPl.id;
          importedCount++;
        }
        if (importedCount === 0) {
          showToast("Файл не содержит корректный плейлист");
          return;
        }
        setPlaylists(await listPlaylists());
        if (lastId) navigate({ type: "playlist", id: lastId });
        showToast(`Импортировано плейлистов: ${importedCount}`);
      } catch {
        showToast("Ошибка чтения JSON-файла");
      }
    },
    [navigate, showToast]
  );

  const handleCreateSmartPlaylist = useCallback(async () => {
    const { seeds } = computeUserTaste();
    const seedTrack = likes[0] || playlists[0]?.tracks[0] || history[0]?.track || homeFeed?.chart[0];
    if (!seedTrack && seeds.length === 0) {
      showToast("Послушай или лайкни пару треков для умного микса");
      return;
    }
    setSmartMixLoading(true);
    try {
      const params = new URLSearchParams({
        mode: "taste",
        artist: seedTrack?.artist || seeds[0] || "",
        title: seedTrack?.title || "",
        limit: "20",
      });
      if (seedTrack?.artistId) params.set("artistId", seedTrack.artistId);
      if (seeds.length > 0) params.set("seeds", seeds.join("|"));
      const res = await fetch(`/api/radio?${params.toString()}`);
      const data = (await res.json()) as { tracks?: Track[] };
      const fresh = data.tracks || [];
      if (fresh.length === 0) {
        showToast("Не удалось подобрать треки для микса");
        return;
      }
      const dateStr = new Intl.DateTimeFormat("ru-RU", {
        day: "numeric",
        month: "short",
      }).format(new Date());
      const basisLabel = seeds.slice(0, 3).join(", ");
      const now = Date.now();
      const pl: Playlist = {
        id: createId("pl"),
        name: `Умный микс · ${dateStr}`,
        description: basisLabel ? `На основе: ${basisLabel}` : "Персональная подборка",
        color: "#FF5A1F",
        pinned: false,
        tracks: fresh.slice(0, 20),
        createdAt: now,
        updatedAt: now,
      };
      await savePlaylist(pl);
      setPlaylists(await listPlaylists());
      navigate({ type: "playlist", id: pl.id });
      showToast(`Собран микс: ${pl.tracks.length} треков`);
    } catch {
      showToast("Ошибка генерации микса");
    } finally {
      setSmartMixLoading(false);
    }
  }, [computeUserTaste, likes, playlists, history, homeFeed, navigate, showToast]);

  const handleSaveQueueAsPlaylist = useCallback(async () => {
    const currentQ = queueRef.current;
    if (currentQ.length === 0) return;
    const timeStr = new Intl.DateTimeFormat("ru-RU", {
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date());
    const now = Date.now();
    const pl: Playlist = {
      id: createId("pl"),
      name: `Очередь · ${timeStr}`,
      description: `Сохранено из текущей очереди (${currentQ.length} треков)`,
      color: "#C7A15A",
      pinned: false,
      tracks: [...currentQ],
      createdAt: now,
      updatedAt: now,
    };
    await savePlaylist(pl);
    setPlaylists(await listPlaylists());
    showToast(`Сохранено в «${pl.name}»`, "Открыть", () => navigate({ type: "playlist", id: pl.id }));
  }, [navigate, showToast]);

  const handlePlayPlaylist = useCallback(
    (pl: Playlist, withShuffle = false) => {
      if (pl.tracks.length === 0) return;
      const hydrated = pl.tracks.map(hydrateTrack);
      if (withShuffle) {
        const copy = [...hydrated];
        for (let i = copy.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [copy[i], copy[j]] = [copy[j], copy[i]];
        }
        setShuffle(false);
        playFromList(copy[0], copy);
      } else {
        playFromList(hydrated[0], hydrated);
      }
    },
    [hydrateTrack, playFromList]
  );

  const handleAddToPlaylist = useCallback(
    async (playlistId: string, track: Track) => {
      const target = playlists.find((p) => p.id === playlistId);
      if (!target) return;
      if (target.tracks.some((t) => t.id === track.id)) {
        showToast("Трек уже в этом плейлисте");
        return;
      }
      await savePlaylist({
        ...target,
        tracks: [...target.tracks, track],
        updatedAt: Date.now(),
      });
      setPlaylists(await listPlaylists());
      showToast(`Добавлено в «${target.name}»`);
    },
    [playlists, showToast]
  );

  const handleRemoveFromPlaylist = useCallback(
    async (pl: Playlist, track: Track) => {
      const backupTracks = [...pl.tracks];
      await savePlaylist({
        ...pl,
        tracks: pl.tracks.filter((t) => t.id !== track.id),
        updatedAt: Date.now(),
      });
      setPlaylists(await listPlaylists());
      showToast(`Удалено: ${track.title}`, "Отменить", () => {
        void savePlaylist({ ...pl, tracks: backupTracks, updatedAt: Date.now() }).then(async () => {
          setPlaylists(await listPlaylists());
        });
      });
    },
    [showToast]
  );

  const handleMoveTrackInPlaylist = useCallback(
    async (pl: Playlist, index: number, delta: -1 | 1) => {
      const nextIdx = index + delta;
      if (nextIdx < 0 || nextIdx >= pl.tracks.length) return;
      const copy = [...pl.tracks];
      const [item] = copy.splice(index, 1);
      copy.splice(nextIdx, 0, item);
      await savePlaylist({ ...pl, tracks: copy, updatedAt: Date.now() });
      setPlaylists(await listPlaylists());
    },
    []
  );

  const handleDeletePlaylist = useCallback(
    async (playlistId: string) => {
      await removePlaylist(playlistId);
      setPlaylists(await listPlaylists());
      navigate({ type: "playlists" });
      showToast("Плейлист удалён");
    },
    [navigate, showToast]
  );

  const handleUpdateSettings = useCallback(
    (next: AppSettings) => {
      const countryChanged = next.country !== settings.country;
      setSettings(next);
      saveSettings(next);
      if (countryChanged) {
        showToast(`Регион рекомендаций: ${getCountryOption(next.country).label}`);
      }
    },
    [settings.country, showToast]
  );

  const openArtist = useCallback((id: string) => navigate({ type: "artist", id }), [navigate]);
  const openAlbum = useCallback((id: string) => navigate({ type: "album", id }), [navigate]);

  useKeyboardShortcuts({
    onTogglePlay: () => void engine.togglePlay(),
    onNext: playNext,
    onPrev: playPrev,
    onSeekBy: (d) => engine.seek(engine.currentTime + d),
    onVolumeBy: (d) => engine.setVolume(engine.volume + d),
    onToggleMute: engine.toggleMute,
    onToggleLike: () => {
      if (engine.currentTrack) void handleToggleLike(engine.currentTrack);
    },
    onToggleLyrics: () => setRightPanel((p) => (p === "lyrics" ? null : "lyrics")),
    onToggleQueue: () => setRightPanel((p) => (p === "queue" ? null : "queue")),
    onToggleShuffle: () => setShuffle((s) => !s),
    onSpeedBy: (delta) => {
      const next = Math.max(0.6, Math.min(1.6, Number((engine.playbackRate + delta).toFixed(2))));
      engine.setPlaybackRate(next);
      showToast(`Скорость: ${next.toFixed(2)}x`);
    },
    onResetSpeed: () => {
      engine.applyVibeMode("normal");
      showToast("Скорость: 1.00x (обычная)");
    },
    onFocusSearch: () => {
      setNowPlayingOpen(false);
      setShortcutsOpen(false);
      if (view.type !== "search") navigate({ type: "search" });
      window.setTimeout(() => searchInputRef.current?.focus(), 40);
    },
    onToggleNowPlaying: () => {
      if (engine.currentTrack) setNowPlayingOpen((o) => !o);
    },
    onToggleHelp: () => setShortcutsOpen((o) => !o),
  });

  const activeCountry = getCountryOption(settings.country);
  const currentPlaylist =
    view.type === "playlist" ? playlists.find((p) => p.id === view.id) || null : null;

  const sharedTableProps = {
    currentTrackId: engine.currentTrack?.id || null,
    isPlaying: engine.isPlaying,
    likedIds,
    playlists,
    onToggleLike: (t: Track) => void handleToggleLike(t),
    onAddToPlaylist: (pid: string, t: Track) => void handleAddToPlaylist(pid, t),
    onOpenArtist: openArtist,
    onOpenAlbum: openAlbum,
    onStartRadio: (t: Track) => t.artistId && void handleStartRadioByArtist(t.artistId, t.artist),
    onSaveOffline: (t: Track) => void handleSaveOffline(t),
    onDownloadMp3: handleDownloadMp3,
    onPlayNextInQueue: handlePlayNextInQueue,
    onAddToQueue: handleAddToQueue,
    onSearchArtist: handleSearchArtist,
    onCopied: (t: Track) => showToast(`Скопировано: ${t.artist} — ${t.title}`),
  };

  const viewKey =
    view.type === "artist" || view.type === "album" || view.type === "playlist"
      ? `${view.type}-${view.id}`
      : view.type === "library"
      ? `library-${view.section}`
      : view.type;

  const playFromSearch = useCallback(
    (track: Track) => {
      const clickedTitle = track.title.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
      const similarClean = (searchData.similarTracks || []).filter((t) => {
        if (t.id === track.id) return false;
        const tTitle = t.title.trim().toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
        return !clickedTitle || tTitle !== clickedTitle;
      });
      // НЕ суём в очередь дубликаты/каверы с тем же названием из Top 5 поиска (Vespee / Гараж Говна / etc.)!
      // Сразу ставим выбранный трек + популярные похожие по стилю, а дальше подтянется ∞ автоподбор.
      playFromList(track, [track, ...similarClean]);
    },
    [playFromList, searchData.similarTracks]
  );

  const spotlightTrack = engine.currentTrack || homeFeed?.chart?.[0] || null;
  const spotlightIsCurrent = Boolean(
    spotlightTrack && engine.currentTrack?.id === spotlightTrack.id
  );
  const spotlightDur = spotlightIsCurrent
    ? engine.duration > 0
      ? engine.duration
      : spotlightTrack?.duration || 0
    : spotlightTrack?.duration || 0;
  const spotlightPct =
    spotlightIsCurrent && spotlightDur > 0
      ? Math.min(100, (engine.currentTime / spotlightDur) * 100)
      : 0;

  if (!authReady) {
    return <div className="min-h-screen w-full bg-bg" />;
  }

  if (!authUser) {
    return (
      <MotionConfig reducedMotion="user">
        <AuthGate
          onAuthenticated={(user) => {
            setAuthUser(user);
            showToast(`Добро пожаловать, ${user.name}!`);
          }}
        />
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
    <div className="relative min-h-screen bg-bg text-ink overflow-x-clip">
      {/* Лёгкий тёплый атмосферный градиент без тяжёлых full-screen GPU blur-текстур (экономит ~80–120 MB VRAM/RAM) */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0"
        style={{
          background:
            "radial-gradient(58% 42% at 86% 4%, var(--cover-bg-a) 0%, transparent 72%), radial-gradient(46% 36% at 24% 0%, var(--cover-bg-b) 0%, transparent 70%), linear-gradient(180deg, rgba(18,18,16,0.92) 0%, #121210 55%)",
        }}
      />

      <Sidebar
        view={view}
        isPlaying={engine.isPlaying}
        currentTrack={engine.currentTrack}
        likesCount={likes.length}
        historyCount={history.length}
        localCount={localRecords.length}
        playlists={playlists}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        onNavigate={navigate}
        onCreatePlaylist={() => void handleCreatePlaylist()}
        onExpandNowPlaying={() => engine.currentTrack && setNowPlayingOpen(true)}
        authUser={authUser}
        onLogout={handleLogout}
        onSwitchAccount={handleLogout}
      />

      <div className="relative z-10 md:pl-[240px] pb-[96px] min-h-screen flex flex-col">
        {/* Верхняя панель (glass + мягкий blur) */}
        <header className="fixed top-0 left-0 md:left-[240px] right-0 z-20 flex h-[64px] items-center justify-between gap-3 px-4 sm:px-6 bg-bg/72 backdrop-blur-xl hairline-b">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="flex md:hidden h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-surface hairline-box text-ink-muted hover:text-ink"
              aria-label="Меню"
            >
              <Menu className="h-4 w-4" />
            </button>

            <div className="hidden sm:flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={goBack}
                disabled={nav.index <= 0}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-surface hairline-box text-ink-muted hover:text-ink disabled:opacity-30"
                aria-label="Назад"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={goForward}
                disabled={nav.index >= nav.stack.length - 1}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-surface hairline-box text-ink-muted hover:text-ink disabled:opacity-30"
                aria-label="Вперёд"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (searchQuery.trim()) {
                  if (view.type !== "search") navigate({ type: "search" });
                  void runSearch(searchQuery, searchTab, true);
                }
              }}
              className="relative flex-1 max-w-[460px]"
            >
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-muted" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onClick={() => {
                  if (view.type !== "search") navigate({ type: "search" });
                }}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  if (view.type !== "search") navigate({ type: "search" });
                }}
                placeholder="Поиск треков, артистов, альбомов (Ctrl+K)"
                className="w-full rounded-full bg-surface py-2 pl-9 pr-9 text-[13.5px] text-ink placeholder:text-ink-muted hairline-box focus:outline-none focus:border-hairline-strong"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink"
                  aria-label="Очистить"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </form>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {!isOnline && (
              <span
                className="inline-flex items-center gap-1.5 rounded-full bg-surface px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.08em] text-accent hairline-box border-accent/40"
                title="Нет соединения с интернетом — доступны локальные файлы и кеш"
              >
                <span className="h-1.5 w-1.5 rounded-full bg-accent" />
                Offline
              </span>
            )}
            <button
              type="button"
              onClick={() => setShortcutsOpen(true)}
              className="hidden lg:flex h-8 w-8 items-center justify-center rounded-full bg-surface text-ink-muted hairline-box hover:text-ink"
              title="Горячие клавиши (?)"
              aria-label="Горячие клавиши"
            >
              <Keyboard className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={() => navigate({ type: "settings" })}
              className="inline-flex items-center gap-1.5 rounded-full bg-surface px-3 py-1.5 text-[12px] text-ink-muted hairline-box hover:text-ink hover:border-hairline-strong transition-colors"
              title="Изменить страну рекомендаций"
            >
              <Globe className="h-3.5 w-3.5 text-accent" />
              <span className="font-mono text-[11px]">{activeCountry.shortLabel}</span>
              <span className="hidden sm:inline">{activeCountry.label}</span>
            </button>

            <button
              type="button"
              onClick={() => navigate({ type: "settings" })}
              className={`flex h-8 w-8 items-center justify-center rounded-full hairline-box transition-colors ${
                view.type === "settings"
                  ? "bg-surface-elevated text-accent border-hairline-strong"
                  : "bg-surface text-ink-muted hover:text-ink"
              }`}
              title="Настройки"
              aria-label="Настройки"
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-6 pt-[88px] max-w-[1380px] w-full min-w-0">
          <AnimatePresence mode="wait">
          <motion.div
            key={viewKey}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
          >
          {/* ГЛАВНАЯ */}
          {view.type === "home" && (
            <div className="space-y-9">
              {/* Живой Hero-баннер с интерактивной виниловой карточкой */}
              <div className="relative grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_390px] gap-5 items-center overflow-hidden rounded-xl bg-gradient-to-br from-surface-elevated/90 via-surface/80 to-bg/90 p-5 sm:p-7 hairline-box shadow-[0_24px_56px_-28px_rgba(0,0,0,0.88)]">
                {/* Мягкое тёплое пятно света позади Hero (чистый CSS-градиент без тяжёлого blur-слоя) */}
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0"
                  style={{
                    background:
                      "radial-gradient(52% 85% at 12% 10%, var(--cover-bg-a) 0%, transparent 72%), radial-gradient(45% 80% at 90% 50%, var(--cover-bg-b) 0%, transparent 70%)",
                  }}
                />
                <div className="relative space-y-3 min-w-0">
                  <div className="inline-flex items-center gap-2 rounded-full bg-bg/75 backdrop-blur-md px-3 py-1 font-mono text-[10px] uppercase tracking-[0.14em] text-ink hairline-box border-accent/35">
                    <span className={`h-1.5 w-1.5 rounded-full bg-accent ${engine.isPlaying ? "pulse-dot" : ""}`} />
                    <span>
                      {activeCountry.label} · {homeFeed?.chart.length || 0} хитов
                    </span>
                  </div>
                  <h1 className="text-[32px] sm:text-[42px] font-semibold leading-[1.06] tracking-[-0.035em] text-ink">
                    {getGreeting()}
                  </h1>
                  <p className="max-w-md text-[14px] text-ink-muted leading-relaxed">
                    Свежий чарт, бесконечная очередь под твой вкус и полные треки в 320 kbps без рекламы.
                  </p>
                  <div className="flex flex-wrap items-center gap-2.5 pt-1">
                    {homeFeed?.chart?.[0] && (
                      <motion.button
                        type="button"
                        whileHover={{ scale: 1.03, y: -1 }}
                        whileTap={{ scale: 0.96 }}
                        onClick={() => playFromList(homeFeed.chart[0], homeFeed.chart)}
                        className="inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2.5 text-[13px] font-semibold text-ink shadow-[0_12px_28px_-8px_rgba(var(--tint-rgb),0.72)] hover:brightness-110 transition-all"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        Включить топ-чарт
                      </motion.button>
                    )}
                    <motion.button
                      type="button"
                      whileHover={{ scale: 1.03, y: -1 }}
                      whileTap={{ scale: 0.96 }}
                      onClick={() => {
                        const seed =
                          hydratedLikes[0] ||
                          (playlists[0]?.tracks[0] ? hydrateTrack(playlists[0].tracks[0]) : null) ||
                          hydratedHistory[0]?.track ||
                          homeFeed?.chart?.[0];
                        if (seed) {
                          playFromTaste(seed);
                          showToast("Моя волна по твоему вкусу");
                        }
                      }}
                      className="inline-flex items-center gap-2 rounded-full bg-bg/80 backdrop-blur-md px-4 py-2.5 text-[13px] font-medium text-ink hairline-box hover:border-accent/55 hover:text-accent transition-colors"
                    >
                      <Waves className="h-3.5 w-3.5 text-accent" />
                      Моя волна
                    </motion.button>
                    <motion.button
                      type="button"
                      whileHover={{ scale: 1.03, y: -1 }}
                      whileTap={{ scale: 0.96 }}
                      onClick={() => navigate({ type: "genres" })}
                      className="inline-flex items-center gap-2 rounded-full bg-bg/70 backdrop-blur-md px-4 py-2.5 text-[13px] font-medium text-ink hairline-box hover:border-hairline-strong transition-colors"
                    >
                      <LayoutGrid className="h-3.5 w-3.5 text-accent" />
                      Жанры
                    </motion.button>
                  </div>
                </div>

                {/* Живой Spotlight-плеер с вращающимся винилом */}
                {spotlightTrack && (
                  <motion.div
                    initial={{ opacity: 0, x: 16 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                    onClick={() =>
                      spotlightIsCurrent
                        ? setNowPlayingOpen(true)
                        : playFromList(
                            spotlightTrack,
                            homeFeed?.chart || [spotlightTrack]
                          )
                    }
                    className="group relative flex items-center gap-4 overflow-hidden rounded-lg bg-bg/75 backdrop-blur-lg p-3.5 hairline-box border-ink/[0.12] hover:border-accent/45 cursor-pointer transition-colors"
                  >
                    <div className="relative h-20 w-24 shrink-0">
                      <div
                        aria-hidden="true"
                        className={`pointer-events-none absolute top-[6%] bottom-[6%] right-0 aspect-square rounded-full vinyl-disc transition-transform duration-700 ${
                          spotlightIsCurrent && engine.isPlaying
                            ? "vinyl-spin translate-x-0"
                            : "vinyl-spin-paused -translate-x-2 opacity-80"
                        }`}
                      />
                      <div className="relative z-10 h-20 w-20 overflow-hidden rounded-md bg-surface hairline-box shadow-[0_12px_24px_-8px_rgba(0,0,0,0.85)]">
                        {spotlightTrack.coverUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={spotlightTrack.coverUrl}
                            alt={spotlightTrack.title}
                            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center font-mono text-[10px] text-ink-muted">
                            LP
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="font-mono text-[9.5px] uppercase tracking-[0.12em] text-accent flex items-center gap-1.5">
                        {spotlightIsCurrent && engine.isPlaying && (
                          <span className="inline-flex h-2.5 items-end gap-[1.5px]">
                            <span className="w-[2px] bg-accent animate-[eqBounce_0.7s_ease-in-out_infinite] h-[65%]" />
                            <span className="w-[2px] bg-accent animate-[eqBounce_0.5s_ease-in-out_0.15s_infinite] h-full" />
                            <span className="w-[2px] bg-accent animate-[eqBounce_0.85s_ease-in-out_0.3s_infinite] h-[45%]" />
                          </span>
                        )}
                        <span>
                          {spotlightIsCurrent
                            ? engine.isPlaying
                              ? "Сейчас играет"
                              : "На паузе"
                            : "#1 в чарте"}
                        </span>
                      </div>
                      <div className="truncate text-[15px] font-semibold text-ink">
                        {spotlightTrack.title}
                      </div>
                      <div className="truncate text-[12px] text-ink-muted">
                        {spotlightTrack.artist}
                      </div>
                      <div className="h-[3px] w-full overflow-hidden rounded-full bg-ink/[0.1] mt-1">
                        <div
                          className="h-full rounded-full bg-accent transition-[width] duration-200"
                          style={{ width: `${spotlightIsCurrent ? spotlightPct : 0}%` }}
                        />
                      </div>
                    </div>

                    <div
                      className="flex flex-col items-center gap-1.5 shrink-0"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <motion.button
                        type="button"
                        whileHover={{ scale: 1.1 }}
                        whileTap={{ scale: 0.88 }}
                        onClick={() => {
                          if (spotlightIsCurrent) {
                            void engine.togglePlay();
                          } else {
                            playFromList(
                              spotlightTrack,
                              homeFeed?.chart || [spotlightTrack]
                            );
                          }
                        }}
                        className="flex h-9 w-9 items-center justify-center rounded-full bg-accent text-ink shadow-[0_6px_18px_-4px_rgba(var(--tint-rgb),0.75)]"
                        aria-label={spotlightIsCurrent && engine.isPlaying ? "Пауза" : "Играть"}
                      >
                        {spotlightIsCurrent && engine.isPlaying ? (
                          <Pause className="h-3.5 w-3.5 fill-current" />
                        ) : (
                          <Play className="h-3.5 w-3.5 fill-current translate-x-[1px]" />
                        )}
                      </motion.button>
                      {spotlightIsCurrent && (
                        <button
                          type="button"
                          onClick={() => playNext(false)}
                          className="flex h-6 w-6 items-center justify-center rounded-full text-ink-muted hover:text-ink hover:bg-ink/10"
                          title="Скипнуть"
                          aria-label="Скипнуть"
                        >
                          <SkipForward className="h-3 w-3 fill-current" />
                        </button>
                      )}
                    </div>
                  </motion.div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {[
                  {
                    label: "Любимые треки",
                    meta: `${likes.length} треков`,
                    tint: "from-accent/25 to-accent/5 border-accent/25",
                    icon: <Heart className="h-5 w-5 text-accent fill-current" />,
                    onClick: () => navigate({ type: "library", section: "likes" }),
                  },
                  {
                    label: `Топ чарт · ${activeCountry.label}`,
                    meta: `${homeFeed?.chart.length || 0} треков`,
                    tint: "from-[#D97742]/25 to-transparent border-[#D97742]/25",
                    icon: <Disc3 className="h-5 w-5 text-[#F09A6A]" />,
                    onClick: () => homeFeed?.chart[0] && playFromList(homeFeed.chart[0], homeFeed.chart),
                  },
                  {
                    label: "Полные треки · Open Audio",
                    meta: `${homeFeed?.fullTracks.length || 0} MP3`,
                    tint: "from-[#5A9A84]/25 to-transparent border-[#5A9A84]/25",
                    icon: <Play className="h-5 w-5 text-[#7DC4AA] fill-current" />,
                    onClick: () =>
                      homeFeed?.fullTracks[0] &&
                      playFromList(homeFeed.fullTracks[0], homeFeed.fullTracks),
                  },
                  {
                    label: "Недавние",
                    meta: `${history.length} треков`,
                    tint: "from-[#C7A15A]/22 to-transparent border-[#C7A15A]/25",
                    icon: <Clock className="h-5 w-5 text-[#DFBE7B]" />,
                    onClick: () => navigate({ type: "library", section: "history" }),
                  },
                  {
                    label: "Локальные файлы",
                    meta: `${localRecords.length} файлов`,
                    tint: "from-[#6F82A6]/25 to-transparent border-[#6F82A6]/25",
                    icon: <FolderDown className="h-5 w-5 text-[#98AFD6]" />,
                    onClick: () => navigate({ type: "library", section: "local" }),
                  },
                  {
                    label: "Жанры и подборки",
                    meta: `${GENRES.length} направлений`,
                    tint: "from-accent/25 to-transparent border-accent/25",
                    icon: <LayoutGrid className="h-5 w-5 text-accent" />,
                    onClick: () => navigate({ type: "genres" }),
                  },
                ].map((tile, idx) => (
                  <motion.button
                    key={tile.label}
                    type="button"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.32, delay: idx * 0.035, ease: [0.22, 1, 0.36, 1] }}
                    whileHover={{ y: -3 }}
                    whileTap={{ scale: 0.98 }}
                    onClick={tile.onClick}
                    className="sheen-hover group flex items-center gap-3.5 overflow-hidden rounded-lg bg-surface/90 hairline-box p-2 pr-4 text-left liquid-card hover:bg-surface-elevated"
                  >
                    <div
                      className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-md bg-gradient-to-br ${tile.tint} hairline-box transition-transform duration-300 group-hover:scale-105`}
                    >
                      {tile.icon}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[14px] font-medium text-ink">{tile.label}</div>
                      <div className="truncate font-mono text-[10px] text-ink-muted">{tile.meta}</div>
                    </div>
                    <ChevronRight className="h-4 w-4 shrink-0 text-ink-muted/40 transition-all duration-300 group-hover:translate-x-1 group-hover:text-accent" />
                  </motion.button>
                ))}
              </div>

              {/* Топ чарт страны */}
              <section className="space-y-3.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-ink">
                    Топ чарт · {activeCountry.label}
                  </h2>
                  {homeFeed && homeFeed.chart.length > 6 && (
                    <button
                      type="button"
                      onClick={() => setChartExpanded((v) => !v)}
                      className="font-mono text-[11px] uppercase tracking-[0.08em] text-ink-muted hover:text-ink"
                    >
                      {chartExpanded ? "Карточки" : "Списком"}
                    </button>
                  )}
                </div>

                {homeLoading && !homeFeed ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                    {Array.from({ length: 6 }).map((_, i) => (
                      <div key={i} className="rounded-md bg-surface p-3 hairline-box">
                        <div className="aspect-square rounded-sm skeleton-shimmer mb-3" />
                        <div className="h-3.5 w-3/4 rounded-sm skeleton-shimmer mb-1.5" />
                        <div className="h-3 w-1/2 rounded-sm skeleton-shimmer" />
                      </div>
                    ))}
                  </div>
                ) : chartExpanded && homeFeed ? (
                  <SpotifyTrackTable
                    tracks={homeFeed.chart}
                    {...sharedTableProps}
                    onPlayTrack={(t) => playFromList(t, homeFeed.chart)}
                  />
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5">
                    {(homeFeed?.chart || []).slice(0, 6).map((track, idx) => (
                      <MediaCard
                        key={track.id}
                        track={track}
                        index={idx}
                        rank={idx + 1}
                        isActive={engine.currentTrack?.id === track.id}
                        isPlaying={engine.isPlaying}
                        onPlay={() => playFromList(track, homeFeed?.chart || [])}
                        onOpenArtist={openArtist}
                        onSearchArtist={handleSearchArtist}
                      />
                    ))}
                  </div>
                )}
              </section>

              {/* Рекомендации */}
              <section className="space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-ink">
                      Рекомендации для тебя
                    </h2>
                    {homeFeed?.recommendedBasis && homeFeed.recommendedBasis.length > 0 && (
                      <p className="text-[11.5px] text-ink-muted">
                        На основе: {homeFeed.recommendedBasis.join(", ")}
                      </p>
                    )}
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      disabled={homeLoading}
                      onClick={() => {
                        const { seeds, exclude, penalize } = computeUserTaste();
                        void loadHome(settings.country, seeds, exclude, true, penalize);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-sm bg-surface px-2.5 py-1 font-mono text-[10px] uppercase tracking-[0.08em] text-ink-muted hairline-box hover:text-ink disabled:opacity-50"
                      title="Пересобрать рекомендации"
                    >
                      <RefreshCw className={`h-3 w-3 ${homeLoading ? "animate-spin" : ""}`} />
                      Обновить
                    </button>
                    {homeFeed && homeFeed.recommended.length > 12 && (
                      <button
                        type="button"
                        onClick={() => setRecExpanded((v) => !v)}
                        className="font-mono text-[11px] uppercase tracking-[0.08em] text-ink-muted hover:text-ink"
                      >
                        {recExpanded ? "Свернуть" : `Показать все (${homeFeed.recommended.length})`}
                      </button>
                    )}
                  </div>
                </div>
                {homeLoading && !homeFeed ? (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                    {Array.from({ length: 6 }).map((_, i) => (
                      <div key={i} className="rounded-md bg-surface p-3 hairline-box">
                        <div className="aspect-square rounded-sm skeleton-shimmer mb-3" />
                        <div className="h-3.5 w-3/4 rounded-sm skeleton-shimmer mb-1.5" />
                        <div className="h-3 w-1/2 rounded-sm skeleton-shimmer" />
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                    {(homeFeed?.recommended || [])
                      .slice(0, recExpanded ? 18 : 12)
                      .map((track, idx) => (
                        <MediaCard
                          key={track.id}
                          track={track}
                          index={idx}
                          isActive={engine.currentTrack?.id === track.id}
                          isPlaying={engine.isPlaying}
                          onPlay={() => playFromTaste(track)}
                          onOpenArtist={openArtist}
                          onSearchArtist={handleSearchArtist}
                        />
                      ))}
                  </div>
                )}
              </section>

              {/* Полные треки Open Audio */}
              {homeFeed && homeFeed.fullTracks.length > 0 && (
                <section className="space-y-3.5">
                  <div className="flex items-baseline justify-between gap-2">
                    <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-ink">
                      Полные треки · Open Audio
                    </h2>
                    <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-ink-muted">
                      Archive.org · 100% длительность
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                    {homeFeed.fullTracks.slice(0, 6).map((track, idx) => (
                      <MediaCard
                        key={track.id}
                        track={track}
                        index={idx}
                        isActive={engine.currentTrack?.id === track.id}
                        isPlaying={engine.isPlaying}
                        onPlay={() => playFromList(track, homeFeed.fullTracks)}
                        onOpenArtist={openArtist}
                      />
                    ))}
                  </div>
                </section>
              )}

            </div>
          )}

          {/* ЖАНРЫ (отдельный раздел) */}
          {view.type === "genres" && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-muted">
                    Раздел
                  </div>
                  <h1 className="mt-1 text-[28px] sm:text-[34px] font-semibold tracking-[-0.03em] text-ink">
                    Жанры
                  </h1>
                  <p className="mt-1 text-[13.5px] text-ink-muted">
                    Выбери направление — откроем популярные треки, артистов и альбомы.
                  </p>
                </div>
                <span className="font-mono text-[10.5px] text-ink-muted hairline-box rounded-sm bg-surface px-2.5 py-1">
                  {GENRES.length} направлений · {activeCountry.label}
                </span>
              </div>

              {/* Быстрая подборка Hardtekk / Bass */}
              <div className="rounded-xl bg-surface/85 p-4 sm:p-5 hairline-box space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-accent">
                      Hardtekk · Bass Boost · Jumpstyle
                    </div>
                    <h2 className="mt-0.5 text-[18px] font-semibold tracking-[-0.02em] text-ink">
                      Навалить басс — популярные подборки
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      engine.setEq({
                        ...engine.eq,
                        preset: "hardtekk",
                        bypass: false,
                        gains: [10, 9, 5.5, 1, -1.5, 0, 1.5, 3, 4, 2.5],
                        preamp: -3.5,
                      });
                      showToast("Эквалайзер: Hardtekk / Bass (+10 dB саб-бас)");
                    }}
                    className="rounded-sm bg-accent/15 border border-accent/45 px-3 py-1.5 font-mono text-[10.5px] uppercase tracking-[0.06em] text-accent hover:bg-accent hover:text-ink transition-colors"
                  >
                    EQ: Hardtekk Bass
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {HARDTEKK_CHIPS.map((chip) => (
                    <button
                      key={chip.query}
                      type="button"
                      onClick={() => {
                        setSearchQuery(chip.query);
                        setSearchTab("all");
                        setRecentSearches(pushRecentSearch(chip.query));
                        navigate({ type: "search" });
                      }}
                      className="rounded-full bg-bg px-3.5 py-1.5 text-[12.5px] text-ink hairline-box hover:border-accent/55 hover:text-accent transition-colors"
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {GENRES.map((genre, idx) => (
                  <motion.button
                    key={genre.id}
                    type="button"
                    initial={{ opacity: 0, y: 14, scale: 0.96 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ duration: 0.34, delay: idx * 0.04, ease: [0.22, 1, 0.36, 1] }}
                    whileHover={{ y: -5, scale: 1.015 }}
                    whileTap={{ scale: 0.97 }}
                    onClick={() => {
                      setSearchQuery(genre.query);
                      setSearchTab("all");
                      setRecentSearches(pushRecentSearch(genre.query));
                      navigate({ type: "search" });
                    }}
                    className="sheen-hover group relative flex h-44 flex-col justify-between overflow-hidden rounded-xl p-5 text-left hairline-box shadow-[0_14px_34px_-20px_rgba(0,0,0,0.85)]"
                    style={{
                      background: `radial-gradient(110% 110% at 88% 18%, ${genre.accent}66 0%, ${genre.accent}18 48%, #161614 92%)`,
                    }}
                  >
                    {/* Декоративные геометрические акценты (винил / волны / эквалайзер) */}
                    {idx % 3 === 0 && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -right-10 -bottom-10 h-36 w-36 rounded-full border-[18px] opacity-25 transition-transform duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.15] group-hover:rotate-45"
                        style={{ borderColor: genre.accent }}
                      />
                    )}
                    {idx % 3 === 1 && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute right-5 bottom-4 flex items-end gap-1.5 opacity-35 transition-transform duration-500 group-hover:scale-110"
                      >
                        {[26, 48, 34, 62, 42].map((h, bi) => (
                          <span
                            key={bi}
                            className="w-2 rounded-full transition-all duration-500 group-hover:translate-y-[-3px]"
                            style={{ height: h, backgroundColor: genre.accent }}
                          />
                        ))}
                      </div>
                    )}
                    {idx % 3 === 2 && (
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute -right-6 -bottom-6 h-32 w-32 rounded-full opacity-30 transition-transform duration-700 group-hover:scale-125 group-hover:-rotate-12"
                        style={{
                          background: `repeating-radial-gradient(circle, ${genre.accent} 0 2px, transparent 2px 10px)`,
                        }}
                      />
                    )}

                    <div className="relative flex items-center justify-between">
                      <span className="rounded-sm bg-bg/55 backdrop-blur-sm px-2 py-0.5 font-mono text-[9.5px] uppercase tracking-[0.14em] text-ink hairline-box">
                        {String(idx + 1).padStart(2, "0")}
                      </span>
                      <span
                        className="h-2.5 w-2.5 rounded-full shadow-[0_0_12px_currentColor] transition-transform duration-300 group-hover:scale-150"
                        style={{ backgroundColor: genre.accent, color: genre.accent }}
                      />
                    </div>
                    <div className="relative">
                      <div className="text-[23px] font-semibold tracking-[-0.025em] text-ink">
                        {genre.label}
                      </div>
                      <div className="mt-1 inline-flex items-center gap-1 font-mono text-[10px] text-ink/70">
                        <span>{genre.query}</span>
                        <ChevronRight className="h-3 w-3 transition-transform duration-300 group-hover:translate-x-1" />
                      </div>
                    </div>
                  </motion.button>
                ))}
              </div>
            </div>
          )}

          {/* ПОИСК */}
          {view.type === "search" && (
            <div className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <h1 className="text-[26px] font-semibold tracking-[-0.03em] text-ink">
                    {searchQuery.trim() ? `Результаты: «${searchQuery.trim()}»` : "Поиск"}
                  </h1>
                  {searchQuery.trim() && searchData.didYouMean && (
                    <p className="mt-0.5 text-[12px] text-ink-muted">
                      Показан популярный результат:{" "}
                      <span className="text-accent font-medium">{searchData.didYouMean}</span>
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap gap-1 rounded-full bg-surface p-0.5 hairline-box">
                  {(
                    [
                      { id: "all", label: "Все" },
                      { id: "tracks", label: "Треки" },
                      { id: "artists", label: "Артисты" },
                      { id: "albums", label: "Альбомы" },
                      { id: "full", label: "Полные" },
                      { id: "local", label: "Локальные" },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setSearchTab(tab.id)}
                      className={`relative rounded-full px-3 py-1 text-[12px] transition-colors ${
                        searchTab === tab.id ? "text-ink font-medium" : "text-ink-muted hover:text-ink"
                      }`}
                    >
                      {searchTab === tab.id && (
                        <motion.span
                          layoutId="searchTabPill"
                          transition={{ type: "spring", stiffness: 380, damping: 32 }}
                          className="absolute inset-0 rounded-full bg-surface-elevated hairline-box"
                        />
                      )}
                      <span className="relative z-10">{tab.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {!searchQuery.trim() ? (
                <div className="space-y-6">
                  {recentSearches.length > 0 && (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
                          Недавние запросы
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            clearRecentSearches();
                            setRecentSearches([]);
                          }}
                          className="font-mono text-[10px] uppercase text-ink-muted hover:text-ink"
                        >
                          Очистить
                        </button>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {recentSearches.map((q) => (
                          <div
                            key={q}
                            className="inline-flex items-center gap-1 rounded-full bg-surface px-3 py-1.5 text-[12.5px] hairline-box"
                          >
                            <button
                              type="button"
                              onClick={() => setSearchQuery(q)}
                              className="text-ink hover:text-accent"
                            >
                              {q}
                            </button>
                            <button
                              type="button"
                              onClick={() => setRecentSearches(removeRecentSearch(q))}
                              className="text-ink-muted hover:text-ink ml-1"
                              aria-label="Удалить запрос"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="space-y-2.5">
                    <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-muted">
                      Популярные запросы
                    </span>
                    <div className="flex flex-wrap gap-2">
                      {QUICK_SEARCH_TAGS.map((tag) => (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => {
                            setSearchQuery(tag);
                            setSearchTab("all");
                            setRecentSearches(pushRecentSearch(tag));
                          }}
                          className="rounded-full bg-surface px-3.5 py-1.5 text-[12.5px] text-ink hairline-box hover:border-accent/55 hover:text-accent transition-colors"
                        >
                          {tag}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => navigate({ type: "genres" })}
                      className="inline-flex items-center gap-2 rounded-sm bg-surface px-4 py-2.5 text-[13px] font-medium text-ink hairline-box hover:bg-surface-elevated hover:border-hairline-strong transition-colors"
                    >
                      <LayoutGrid className="h-4 w-4 text-accent" />
                      Открыть раздел «Жанры» ({GENRES.length})
                    </button>
                  </div>
                </div>
              ) : searchLoading ? (
                <div className="rounded-md bg-surface/60 hairline-box p-10 text-center font-mono text-[12px] text-ink-muted">
                  Поиск по каталогам…
                </div>
              ) : searchTab === "artists" ? (
                searchData.artists.length === 0 ? (
                  <div className="rounded-md bg-surface/60 hairline-box px-6 py-12 text-center text-[13.5px] text-ink-muted">
                    Исполнители не найдены.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
                    {searchData.artists.map((a: ArtistSummary) => (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => openArtist(a.id)}
                        className="group flex flex-col items-center rounded-md bg-surface p-4 hairline-box text-center hover:bg-surface-elevated"
                      >
                        <div className="aspect-square w-full max-w-[128px] rounded-full overflow-hidden bg-bg mb-3 hairline-box">
                          {a.pictureUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={a.pictureUrl} alt={a.name} className="h-full w-full object-cover" />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-ink-muted">
                              <Users className="h-6 w-6" />
                            </div>
                          )}
                        </div>
                        <div className="truncate w-full text-[14px] font-medium text-ink">{a.name}</div>
                        <div className="text-[11px] text-ink-muted">Исполнитель</div>
                      </button>
                    ))}
                  </div>
                )
              ) : searchTab === "albums" ? (
                searchData.albums.length === 0 ? (
                  <div className="rounded-md bg-surface/60 hairline-box px-6 py-12 text-center text-[13.5px] text-ink-muted">
                    Альбомы не найдены.
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
                    {searchData.albums.map((alb: AlbumSummary) => (
                      <button
                        key={alb.id}
                        type="button"
                        onClick={() => openAlbum(alb.id)}
                        className="group flex flex-col rounded-md bg-surface p-3 hairline-box text-left hover:bg-surface-elevated"
                      >
                        <div className="aspect-square w-full rounded-sm overflow-hidden bg-bg mb-2.5">
                          {alb.coverUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={alb.coverUrl} alt={alb.title} className="h-full w-full object-cover" />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-ink-muted">
                              <Disc3 className="h-6 w-6" />
                            </div>
                          )}
                        </div>
                        <div className="truncate w-full text-[13.5px] font-medium text-ink">{alb.title}</div>
                        <div className="truncate w-full text-[11.5px] text-ink-muted">{alb.artist}</div>
                      </button>
                    ))}
                  </div>
                )
              ) : (
                <div className="space-y-8">
                  {/* Spotify-блок: Лучший результат + топ 4 трека */}
                  {searchTab === "all" && searchData.topResult && (
                    <div className="grid grid-cols-1 lg:grid-cols-[minmax(270px,330px)_minmax(0,1fr)] gap-5">
                      <div className="space-y-2.5 min-w-0">
                        <h2 className="text-[18px] font-semibold text-ink">Лучший результат</h2>
                        {searchData.topResult.kind === "artist" ? (
                          <div
                            onClick={() =>
                              searchData.topResult?.kind === "artist" &&
                              openArtist(searchData.topResult.item.id)
                            }
                            className="group relative rounded-md bg-surface p-5 hairline-box cursor-pointer hover:bg-surface-elevated transition-colors space-y-4"
                          >
                            <div className="h-24 w-24 rounded-full overflow-hidden bg-bg hairline-box">
                              {searchData.topResult.item.pictureUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={searchData.topResult.item.pictureUrl}
                                  alt={searchData.topResult.item.name}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center text-ink-muted">
                                  <Users className="h-8 w-8" />
                                </div>
                              )}
                            </div>
                            <div>
                              <div className="text-[24px] font-semibold text-ink truncate">
                                {searchData.topResult.item.name}
                              </div>
                              <span className="mt-1 inline-block rounded-full bg-bg px-2.5 py-0.5 font-mono text-[10px] uppercase text-ink-muted hairline-box">
                                Исполнитель
                              </span>
                            </div>
                          </div>
                        ) : (
                          <div
                            onClick={() => {
                                if (searchData.topResult?.kind === "track") {
                                  setRecentSearches(pushRecentSearch(searchQuery));
                                  playFromSearch(searchData.topResult.item);
                                }
                              }}
                            className="group relative rounded-md bg-surface p-5 hairline-box cursor-pointer liquid-card hover:bg-surface-elevated space-y-4"
                          >
                            <div className="h-24 w-24 rounded-md overflow-hidden bg-bg hairline-box">
                              {searchData.topResult.item.coverUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={searchData.topResult.item.coverUrl}
                                  alt={searchData.topResult.item.title}
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center font-mono text-ink-muted">
                                  LP
                                </div>
                              )}
                            </div>
                            <div className="pr-14 min-w-0">
                              <div className="text-[22px] font-semibold text-ink truncate">
                                {searchData.topResult.item.title}
                              </div>
                              <div className="mt-1 text-[13px] text-ink-muted truncate">
                                {searchData.topResult.item.artistId ? (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (searchData.topResult?.kind === "track" && searchData.topResult.item.artistId) {
                                        openArtist(searchData.topResult.item.artistId);
                                      }
                                    }}
                                    className="hover:text-ink hover:underline text-left truncate max-w-full"
                                  >
                                    {searchData.topResult.item.artist}
                                  </button>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      if (searchData.topResult?.kind === "track") {
                                        handleSearchArtist(searchData.topResult.item.artist.split(",")[0]);
                                      }
                                    }}
                                    className="hover:text-ink hover:underline text-left truncate max-w-full"
                                  >
                                    {searchData.topResult.item.artist}
                                  </button>
                                )}
                              </div>
                            </div>
                            <span className="absolute bottom-5 right-5 flex h-11 w-11 items-center justify-center rounded-full bg-accent text-ink opacity-95 group-hover:scale-105 transition-transform">
                              <Play className="h-4 w-4 fill-current translate-x-[1px]" />
                            </span>
                          </div>
                        )}
                      </div>

                      <div className="space-y-2.5 min-w-0">
                        <div className="flex items-baseline justify-between gap-2">
                          <h2 className="text-[18px] font-semibold text-ink">Топ 10 по запросу</h2>
                          <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-ink-muted">
                            Лучшие совпадения
                          </span>
                        </div>
                        <SpotifyTrackTable
                          compact
                          tracks={searchData.tracks.slice(0, 10)}
                          {...sharedTableProps}
                          onPlayTrack={(t) => {
                            setRecentSearches(pushRecentSearch(searchQuery));
                            playFromSearch(t);
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Для вкладки «Треки» / «Полные» / «Локальные» показываем лучшие совпадения */}
                  {searchTab !== "all" && (
                    <section className="space-y-3">
                      <SpotifyTrackTable
                        tracks={searchData.tracks}
                        {...sharedTableProps}
                        onPlayTrack={(t) => {
                          setRecentSearches(pushRecentSearch(searchQuery));
                          playFromSearch(t);
                        }}
                        emptyText="Ничего не найдено."
                      />
                    </section>
                  )}

                  {/* Популярные похожие песни по #1 результату (без мусорных каверов) */}
                  {(searchTab === "all" || searchTab === "tracks") &&
                    (searchData.similarTracks?.length || 0) > 0 && (
                      <section className="space-y-3">
                        <div className="flex flex-wrap items-baseline justify-between gap-2">
                          <h2 className="text-[18px] font-semibold text-ink">
                            {searchData.similarSeed
                              ? `Похожие на «${searchData.similarSeed.title}»`
                              : "Похожие популярные треки"}
                          </h2>
                          <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-ink-muted">
                            Подбор по #1 результату · {searchData.similarTracks?.length || 0} треков
                          </span>
                        </div>
                        <SpotifyTrackTable
                          tracks={searchData.similarTracks || []}
                          {...sharedTableProps}
                          onPlayTrack={(t) => {
                            setRecentSearches(pushRecentSearch(searchQuery));
                            const list = searchData.similarTracks || [];
                            playFromList(t, list.length > 0 ? list : [t]);
                          }}
                        />
                      </section>
                    )}

                  {/* Исполнители и альбомы в выдаче «Все» */}
                  {searchTab === "all" && searchData.artists.length > 0 && (
                    <section className="space-y-3">
                      <h2 className="text-[18px] font-semibold text-ink">Исполнители</h2>
                      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
                        {searchData.artists.slice(0, 6).map((a) => (
                          <button
                            key={a.id}
                            type="button"
                            onClick={() => openArtist(a.id)}
                            className="flex flex-col items-center rounded-md bg-surface p-3 hairline-box text-center hover:bg-surface-elevated"
                          >
                            <div className="aspect-square w-full max-w-[110px] rounded-full overflow-hidden bg-bg mb-2.5 hairline-box">
                              {a.pictureUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={a.pictureUrl} alt={a.name} className="h-full w-full object-cover" />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center text-ink-muted">
                                  <Users className="h-5 w-5" />
                                </div>
                              )}
                            </div>
                            <div className="truncate w-full text-[13px] font-medium text-ink">{a.name}</div>
                          </button>
                        ))}
                      </div>
                    </section>
                  )}

                  {searchTab === "all" && searchData.albums.length > 0 && (
                    <section className="space-y-3">
                      <h2 className="text-[18px] font-semibold text-ink">Альбомы</h2>
                      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3">
                        {searchData.albums.slice(0, 6).map((alb) => (
                          <button
                            key={alb.id}
                            type="button"
                            onClick={() => openAlbum(alb.id)}
                            className="flex flex-col rounded-md bg-surface p-3 hairline-box text-left hover:bg-surface-elevated"
                          >
                            <div className="aspect-square w-full rounded-sm overflow-hidden bg-bg mb-2.5">
                              {alb.coverUrl ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img src={alb.coverUrl} alt={alb.title} className="h-full w-full object-cover" />
                              ) : (
                                <div className="flex h-full w-full items-center justify-center text-ink-muted">
                                  <Disc3 className="h-5 w-5" />
                                </div>
                              )}
                            </div>
                            <div className="truncate w-full text-[13px] font-medium text-ink">{alb.title}</div>
                            <div className="truncate w-full text-[11px] text-ink-muted">{alb.artist}</div>
                          </button>
                        ))}
                      </div>
                    </section>
                  )}
                </div>
              )}
            </div>
          )}

          {/* АРТИСТ */}
          {view.type === "artist" && (
            <ArtistView
              artistId={view.id}
              currentTrackId={engine.currentTrack?.id || null}
              isPlaying={engine.isPlaying}
              likedIds={likedIds}
              playlists={playlists}
              onPlayTrack={(t, list) => playFromList(t, list)}
              onStartRadio={(aid, name) => void handleStartRadioByArtist(aid, name)}
              onToggleLike={(t) => void handleToggleLike(t)}
              onAddToPlaylist={(pid, t) => void handleAddToPlaylist(pid, t)}
              onOpenAlbum={openAlbum}
              onOpenArtist={openArtist}
              onSaveOffline={(t) => void handleSaveOffline(t)}
              onDownloadMp3={handleDownloadMp3}
              onPlayNextInQueue={handlePlayNextInQueue}
              onAddToQueue={handleAddToQueue}
            />
          )}

          {/* АЛЬБОМ */}
          {view.type === "album" && (
            <AlbumView
              albumId={view.id}
              currentTrackId={engine.currentTrack?.id || null}
              isPlaying={engine.isPlaying}
              likedIds={likedIds}
              playlists={playlists}
              onPlayTrack={(t, list) => playFromList(t, list)}
              onToggleLike={(t) => void handleToggleLike(t)}
              onAddToPlaylist={(pid, t) => void handleAddToPlaylist(pid, t)}
              onOpenArtist={openArtist}
              onStartRadio={(aid, name) => void handleStartRadioByArtist(aid, name)}
              onSaveOffline={(t) => void handleSaveOffline(t)}
              onDownloadMp3={handleDownloadMp3}
              onPlayNextInQueue={handlePlayNextInQueue}
              onAddToQueue={handleAddToQueue}
            />
          )}

          {/* МЕДИАТЕКА */}
          {view.type === "library" && view.section === "likes" && (
            <div className="space-y-6">
              <div className="flex items-end gap-5">
                <div className="flex h-28 w-28 sm:h-36 sm:w-36 shrink-0 items-center justify-center rounded-md bg-surface hairline-box">
                  <Heart className="h-12 w-12 text-accent fill-current" />
                </div>
                <div className="space-y-2">
                  <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-muted">
                    Плейлист
                  </div>
                  <h1 className="text-[32px] sm:text-[42px] font-semibold leading-none tracking-[-0.03em] text-ink">
                    Любимые треки
                  </h1>
                  <div className="flex items-center gap-3 pt-1">
                    {hydratedLikes.length > 0 && (
                      <button
                        type="button"
                        onClick={() => playFromList(hydratedLikes[0], hydratedLikes)}
                        className="inline-flex items-center gap-2 rounded-full bg-accent px-5 py-2 text-[13px] font-medium text-ink hover:opacity-90"
                      >
                        <Play className="h-3.5 w-3.5 fill-current" />
                        Слушать
                      </button>
                    )}
                    <span className="font-mono text-[11px] text-ink-muted">
                      {hydratedLikes.length} треков
                    </span>
                  </div>
                </div>
              </div>
              <SpotifyTrackTable
                tracks={hydratedLikes}
                {...sharedTableProps}
                onPlayTrack={(t) => playFromList(t, hydratedLikes)}
                emptyText="Нажимай на сердце рядом с любым треком — он появится здесь."
              />
            </div>
          )}

          {view.type === "library" && view.section === "history" && (
            <div className="space-y-5">
              <h1 className="text-[28px] font-semibold tracking-[-0.03em] text-ink">Недавние</h1>
              <SpotifyTrackTable
                tracks={hydratedHistory.map((h) => h.track)}
                {...sharedTableProps}
                onPlayTrack={(t) =>
                  playFromList(
                    t,
                    hydratedHistory.map((h) => h.track)
                  )
                }
                emptyText="История прослушиваний пока пуста."
              />
            </div>
          )}

          {view.type === "library" && view.section === "local" && (
            <div className="max-w-3xl space-y-5">
              <div>
                <h1 className="text-[28px] font-semibold tracking-[-0.03em] text-ink">
                  Локальные файлы
                </h1>
                <p className="mt-1 text-[13.5px] text-ink-muted">
                  Свои MP3, FLAC, WAV и OGG + треки, сохранённые офлайн через меню «…».
                </p>
              </div>
              <LocalLibraryPanel
                records={localRecords}
                currentTrackId={engine.currentTrack?.id || null}
                onDeletedCurrent={() => engine.pause()}
                onRefresh={refreshPersistence}
                onPlayTrack={playFromList}
              />
            </div>
          )}

          {/* ВСЕ ПЛЕЙЛИСТЫ */}
          {view.type === "playlists" && (
            <PlaylistsView
              playlists={playlists}
              smartMixLoading={smartMixLoading}
              hydrateTrack={hydrateTrack}
              onOpenPlaylist={(id) => navigate({ type: "playlist", id })}
              onCreatePlaylist={handleCreatePlaylist}
              onCreateSmartMix={handleCreateSmartPlaylist}
              onPlayPlaylist={handlePlayPlaylist}
              onTogglePin={(pl) => void handleTogglePinPlaylist(pl)}
              onDuplicate={(pl) => void handleDuplicatePlaylist(pl)}
              onExportJson={handleExportPlaylistJson}
              onImportJson={(file) => void handleImportPlaylistJson(file)}
              onDelete={(id) => void handleDeletePlaylist(id)}
            />
          )}

          {/* ПЛЕЙЛИСТ */}
          {view.type === "playlist" && currentPlaylist && (
            <PlaylistDetailView
              playlist={currentPlaylist}
              userTasteSeeds={computeUserTaste().seeds}
              country={settings.country}
              currentTrackId={engine.currentTrack?.id || null}
              isPlaying={engine.isPlaying}
              likedIds={likedIds}
              playlists={playlists}
              hydrateTrack={hydrateTrack}
              onBackToAll={() => navigate({ type: "playlists" })}
              onUpdatePlaylist={handleUpdatePlaylist}
              onAddTrack={handleAddToPlaylist}
              onRemoveTrack={(pl, t) => void handleRemoveFromPlaylist(pl, t)}
              onMoveTrack={(pl, idx, delta) => void handleMoveTrackInPlaylist(pl, idx, delta)}
              onDuplicate={(pl) => void handleDuplicatePlaylist(pl)}
              onExportJson={handleExportPlaylistJson}
              onExportM3u={handleExportPlaylistM3u}
              onDelete={(id) => void handleDeletePlaylist(id)}
              onPlayList={playFromList}
              onPlayShuffle={(pl) => handlePlayPlaylist(pl, true)}
              onToggleLike={(t) => void handleToggleLike(t)}
              onAddToPlaylist={(pid, t) => void handleAddToPlaylist(pid, t)}
              onOpenArtist={openArtist}
              onOpenAlbum={openAlbum}
              onStartRadio={(t) => t.artistId && void handleStartRadioByArtist(t.artistId, t.artist)}
              onSaveOffline={(t) => void handleSaveOffline(t)}
              onDownloadMp3={handleDownloadMp3}
              onPlayNextInQueue={handlePlayNextInQueue}
              onAddToQueue={handleAddToQueue}
              onSearchArtist={handleSearchArtist}
              onCopied={(t) => showToast(`Скопировано: ${t.artist} — ${t.title}`)}
            />
          )}

          {/* НАСТРОЙКИ */}
          {view.type === "settings" && (
            <SettingsView
              settings={settings}
              runtimeStatus={runtimeStatus}
              liveAccentHex={liveAccentHex}
              onUpdateSettings={handleUpdateSettings}
              onRefreshStatus={refreshStatus}
              onTrimMemory={handleTrimMemory}
              onDataImported={() => {
                setSettings(loadSettings());
                engine.setEq(loadEqSettings());
                engine.setAudioFx(loadAudioFxSettings());
                void refreshPersistence();
              }}
            />
          )}
          </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* Тост с поддержкой кнопки «Отменить» */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            transition={{ duration: 0.2 }}
            className="fixed bottom-[94px] left-1/2 z-50 -translate-x-1/2 inline-flex items-center gap-3 rounded-sm bg-surface-elevated hairline-box px-4 py-2 font-mono text-[11px] text-ink"
          >
            <span>{toast.message}</span>
            {toast.actionLabel && toast.onAction && (
              <button
                type="button"
                onClick={() => {
                  toast.onAction?.();
                  setToast(null);
                }}
                className="text-accent underline hover:opacity-80"
              >
                {toast.actionLabel}
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Правая панель: Текст / Очередь */}
      <Drawer
        open={rightPanel !== null}
        title={rightPanel === "lyrics" ? engine.currentTrack?.title || "Текст трека" : "Очередь"}
        subtitle={
          rightPanel === "lyrics"
            ? engine.currentTrack?.artist || "LRCLIB Synced Lyrics"
            : `${queue.length} треков`
        }
        onClose={() => setRightPanel(null)}
      >
        {rightPanel === "lyrics" ? (
          <LyricsPanel
            track={engine.currentTrack}
            currentTime={engine.currentTime}
            isPlaying={engine.isPlaying}
            getCurrentTime={engine.getCurrentTime}
            onSeek={engine.seek}
            layoutScope="drawer-lyrics"
          />
        ) : (
          <QueuePanel
            queue={queue}
            currentTrackId={engine.currentTrack?.id || null}
            isPlaying={engine.isPlaying}
            infiniteMode={repeat === "off"}
            autoplayLoading={autoplayLoading}
            onPlayTrack={(t) => playFromList(t, queue)}
            onSkipCurrent={() => playNext(false)}
            onRemoveTrack={handleRemoveFromQueue}
            onMoveTrack={handleMoveInQueue}
            onShuffleQueue={handleShuffleQueue}
            onClearQueue={handleClearQueue}
            onSaveAsPlaylist={() => void handleSaveQueueAsPlaylist()}
            onOpenArtist={(aid) => {
              openArtist(aid);
              setRightPanel(null);
            }}
          />
        )}
      </Drawer>

      {/* Полноэкранный плеер (Now Playing + EQ + Lyrics) */}
      <NowPlayingOverlay
        open={nowPlayingOpen}
        track={engine.currentTrack}
        queue={queue}
        streamKind={engine.streamKind}
        isPreview={engine.isPreview}
        isRealSpectrum={engine.isRealSpectrum}
        isPlaying={engine.isPlaying}
        isLoading={engine.isLoading}
        currentTime={engine.currentTime}
        getCurrentTime={engine.getCurrentTime}
        duration={engine.duration}
        volume={engine.volume}
        muted={engine.muted}
        autoplayLoading={autoplayLoading}
        playbackRate={engine.playbackRate}
        shuffle={shuffle}
        repeat={repeat}
        isLiked={Boolean(engine.currentTrack && likedIds.has(engine.currentTrack.id))}
        eq={engine.eq}
        audioFx={engine.audioFx}
        isRampingFx={engine.isRampingFx}
        fxTransitionMs={settings.fxTransitionMs}
        liveAccentHex={liveAccentHex}
        accentLocked={Boolean(settings.lockedAccentHex)}
        coverThemeEnabled={settings.coverTheme}
        onFxTransitionChange={(ms) => handleUpdateSettings({ ...settings, fxTransitionMs: ms })}
        onToggleLockAccent={() => {
          const nextHex = settings.lockedAccentHex ? undefined : liveAccentHex;
          handleUpdateSettings({ ...settings, lockedAccentHex: nextHex });
          showToast(nextHex ? `Цвет закреплён: ${nextHex}` : "Свободная адаптация под обложку");
        }}
        loopA={engine.loopA}
        loopB={engine.loopB}
        sleepMode={engine.sleepMode}
        sleepRemainingSec={engine.sleepRemainingSec}
        onClose={() => setNowPlayingOpen(false)}
        onTogglePlay={() => void engine.togglePlay()}
        onPrev={playPrev}
        onNext={() => playNext(false)}
        onSeek={engine.seek}
        onToggleShuffle={() => setShuffle((s) => !s)}
        onCycleRepeat={() =>
          setRepeat((r) => (r === "off" ? "all" : r === "all" ? "one" : "off"))
        }
        onToggleLike={() => engine.currentTrack && void handleToggleLike(engine.currentTrack)}
        onPlaybackRateChange={engine.setPlaybackRate}
        onEqChange={engine.setEq}
        onAudioFxChange={engine.setAudioFx}
        onApplyVibeMode={engine.applyVibeMode}
        onSetLoopA={() => engine.setLoopPointA()}
        onSetLoopB={() => engine.setLoopPointB()}
        onClearLoop={engine.clearLoop}
        onSleepChange={engine.setSleepMode}
        onSaveOffline={(t) => void handleSaveOffline(t)}
        onPlayQueueTrack={(t) => playFromList(t, queue)}
        onRemoveQueueTrack={handleRemoveFromQueue}
        onMoveQueueTrack={handleMoveInQueue}
        onShuffleQueue={handleShuffleQueue}
        onClearQueue={handleClearQueue}
        onSaveQueueAsPlaylist={() => void handleSaveQueueAsPlaylist()}
        onOpenArtist={openArtist}
        onOpenAlbum={openAlbum}
        onStartRadio={(t) => t.artistId && void handleStartRadioByArtist(t.artistId, t.artist)}
      />

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      {/* Нижняя полоса плеера */}
      <PlayerBar
        track={engine.currentTrack}
        streamKind={engine.streamKind}
        isPreview={engine.isPreview}
        isPlaying={engine.isPlaying}
        isLoading={engine.isLoading}
        currentTime={engine.currentTime}
        duration={engine.duration}
        volume={engine.volume}
        muted={engine.muted}
        shuffle={shuffle}
        repeat={repeat}
        sleepRemainingSec={engine.sleepRemainingSec}
        vibeLabel={
          engine.audioFx.mode === "sped-up"
            ? "SPED UP"
            : engine.audioFx.mode === "slowed"
            ? "SLOWED+"
            : engine.audioFx.mode === "nightcore"
            ? "NIGHTCORE"
            : null
        }
        isLiked={Boolean(engine.currentTrack && likedIds.has(engine.currentTrack.id))}
        lyricsOpen={rightPanel === "lyrics"}
        queueOpen={rightPanel === "queue"}
        error={engine.error}
        analyserRef={engine.analyserRef}
        isRealSpectrum={engine.isRealSpectrum}
        onTogglePlay={() => void engine.togglePlay()}
        onPrev={playPrev}
        onNext={() => playNext(false)}
        onSeek={engine.seek}
        onVolumeChange={engine.setVolume}
        onToggleMute={engine.toggleMute}
        onToggleShuffle={() => setShuffle((s) => !s)}
        onCycleRepeat={() =>
          setRepeat((r) => (r === "off" ? "all" : r === "all" ? "one" : "off"))
        }
        onToggleLike={() => engine.currentTrack && void handleToggleLike(engine.currentTrack)}
        onToggleLyrics={() => setRightPanel((p) => (p === "lyrics" ? null : "lyrics"))}
        onToggleQueue={() => setRightPanel((p) => (p === "queue" ? null : "queue"))}
        onExpandNowPlaying={() => engine.currentTrack && setNowPlayingOpen(true)}
        onOpenArtist={openArtist}
        onSearchArtist={handleSearchArtist}
      />
    </div>
    </MotionConfig>
  );
}
