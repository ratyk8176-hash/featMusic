import type {
  AppSettings,
  AudioFxSettings,
  CustomEqPreset,
  EqPresetId,
  EqSettings,
  HistoryEntry,
  LocalAudioRecord,
  Playlist,
  Track,
} from "./types";
import { DEFAULT_COUNTRY, getCountryOption } from "./countries";

const DB_NAME = "featmusic-db";
const DB_VERSION = 2;

const STORES = {
  PLAYLISTS: "playlists",
  LIKES: "likes",
  HISTORY: "history",
  LOCAL_FILES: "local_files",
} as const;

const LS_PLAYLISTS_KEY = "featmusic_playlists_v2";
const LS_LIKES_KEY = "featmusic_likes_v1";
const LS_HISTORY_KEY = "featmusic_history_v1";
const LS_SETTINGS_KEY = "featmusic_settings_v2";
const LS_EQ_KEY = "featmusic_eq_v1";
const LS_EQ_CUSTOM_KEY = "featmusic_eq_custom_v1";
const LS_LRC_OFFSETS_KEY = "featmusic_lrc_offsets_v1";
const LS_AUDIO_FX_KEY = "featmusic_audio_fx_v1";
const LS_RECENT_SEARCHES_KEY = "featmusic_recent_searches_v1";
const LS_PLAYER_KEY = "featmusic_player_v1";

let dbPromise: Promise<IDBDatabase> | null = null;

function isBrowser(): boolean {
  return typeof window !== "undefined" && typeof indexedDB !== "undefined";
}

function stripEphemeralUrls(track: Track): Track {
  if (!track.coverUrl?.startsWith("blob:")) return track;
  return { ...track, coverUrl: undefined };
}

function openDB(): Promise<IDBDatabase> {
  if (!isBrowser()) {
    return Promise.reject(new Error("IndexedDB недоступен вне браузера"));
  }
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORES.PLAYLISTS)) {
        db.createObjectStore(STORES.PLAYLISTS, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORES.LIKES)) {
        db.createObjectStore(STORES.LIKES, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORES.HISTORY)) {
        db.createObjectStore(STORES.HISTORY, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORES.LOCAL_FILES)) {
        db.createObjectStore(STORES.LOCAL_FILES, { keyPath: "id" });
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error || new Error("Ошибка открытия IndexedDB"));
    };
  });

  return dbPromise;
}

function readAll<T>(storeName: string): Promise<T[]> {
  return openDB().then(
    (db) =>
      new Promise<T[]>((resolve, reject) => {
        const tx = db.transaction(storeName, "readonly");
        const req = tx.objectStore(storeName).getAll();
        req.onsuccess = () => resolve((req.result as T[]) || []);
        req.onerror = () => reject(req.error);
      })
  );
}

function putOne<T>(storeName: string, value: T): Promise<void> {
  return openDB().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(storeName, "readwrite");
        tx.objectStore(storeName).put(value);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      })
  );
}

function getOne<T>(storeName: string, key: string): Promise<T | undefined> {
  return openDB().then(
    (db) =>
      new Promise<T | undefined>((resolve, reject) => {
        const tx = db.transaction(storeName, "readonly");
        const req = tx.objectStore(storeName).get(key);
        req.onsuccess = () => resolve(req.result as T | undefined);
        req.onerror = () => reject(req.error);
      })
  );
}

function deleteOne(storeName: string, key: string): Promise<void> {
  return openDB().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(storeName, "readwrite");
        tx.objectStore(storeName).delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      })
  );
}

function mirrorToLocalStorage(key: string, data: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch {
    // ignore quota errors
  }
}

function readFromLocalStorage<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T[]) : [];
  } catch {
    return [];
  }
}

/* ---------- НАСТРОЙКИ ---------- */

export const DEFAULT_SETTINGS: AppSettings = {
  country: DEFAULT_COUNTRY,
  prioritizeFullTracks: true,
  onlyFullTracks: false,
  crossfadeSeconds: 3,
  autoSkipErrors: false,
  coverTheme: true,
  coverThemeIntensity: "balanced",
  fxTransitionMs: 780,
  ecoMode: false,
  compactUi: false,
};

export function loadSettings(): AppSettings {
  if (!isBrowser()) return DEFAULT_SETTINGS;
  try {
    const raw = localStorage.getItem(LS_SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const intensity =
      parsed.coverThemeIntensity === "soft" ||
      parsed.coverThemeIntensity === "balanced" ||
      parsed.coverThemeIntensity === "vivid"
        ? parsed.coverThemeIntensity
        : "balanced";
    const fxMs =
      typeof parsed.fxTransitionMs === "number" && Number.isFinite(parsed.fxTransitionMs)
        ? Math.max(0, Math.min(2000, Math.round(parsed.fxTransitionMs)))
        : 780;
    return {
      country: getCountryOption(parsed.country).code,
      prioritizeFullTracks:
        typeof parsed.prioritizeFullTracks === "boolean" ? parsed.prioritizeFullTracks : true,
      onlyFullTracks: Boolean(parsed.onlyFullTracks),
      crossfadeSeconds:
        typeof parsed.crossfadeSeconds === "number" && Number.isFinite(parsed.crossfadeSeconds)
          ? Math.max(0, Math.min(12, Math.round(parsed.crossfadeSeconds)))
          : 3,
      autoSkipErrors:
        typeof parsed.autoSkipErrors === "boolean" ? parsed.autoSkipErrors : false,
      coverTheme: typeof parsed.coverTheme === "boolean" ? parsed.coverTheme : true,
      coverThemeIntensity: intensity,
      fxTransitionMs: fxMs,
      ecoMode: Boolean(parsed.ecoMode),
      compactUi: Boolean(parsed.compactUi),
      lockedAccentHex:
        typeof parsed.lockedAccentHex === "string" && /^#[0-9a-fA-F]{6}$/.test(parsed.lockedAccentHex)
          ? parsed.lockedAccentHex
          : undefined,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: AppSettings): void {
  if (!isBrowser()) return;
  mirrorToLocalStorage(LS_SETTINGS_KEY, settings);
}

/* ---------- ЭКВАЛАЙЗЕР ---------- */

export const EQ_PRESETS: Record<
  EqPresetId,
  { label: string; preamp: number; gains: EqSettings["gains"] }
> = {
  flat: { label: "Ровный", preamp: 0, gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  hardtekk: { label: "Hardtekk / Bass", preamp: -3.5, gains: [10, 9, 5.5, 1, -1.5, 0, 1.5, 3, 4, 2.5] },
  bass: { label: "Бас+", preamp: -2, gains: [8, 7, 5, 2, 0, 0, 0.5, 1, 1.5, 1] },
  harman: { label: "Harman Hi-Fi", preamp: -1.5, gains: [4.5, 4, 2, 0, -0.5, 0, 1.5, 3, 2, 1.5] },
  hiphop: { label: "Хип-хоп / 808", preamp: -2, gains: [7.5, 6.5, 3.5, 0.5, -1, -0.5, 1, 2.5, 3, 2] },
  vocal: { label: "Вокал", preamp: -1, gains: [-2.5, -2, -1, 0.5, 2.5, 4, 4.5, 3, 1.5, 0.5] },
  electronic: { label: "Электроника", preamp: -2, gains: [6.5, 5.5, 2.5, 0, -1.5, 0, 1.5, 3.5, 5, 4] },
  rock: { label: "Рок", preamp: -1.5, gains: [5, 4, 2.5, 0.5, -1.5, -0.5, 2, 3.5, 4.5, 3] },
  club: { label: "Клуб", preamp: -2.5, gains: [7, 6, 4, 1.5, 0, 1, 2.5, 3.5, 4.5, 3.5] },
  bright: { label: "Яркий", preamp: -1, gains: [-1, -0.5, 0, 0, 0.5, 1.5, 3, 4.5, 6, 5.5] },
  night: { label: "Ночь", preamp: -1, gains: [-3.5, -2.5, -1, 0.5, 1.5, 1.5, 0.5, -1, -2.5, -4] },
};

export const DEFAULT_EQ: EqSettings = {
  preset: "flat",
  preamp: 0,
  gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  bypass: false,
  autoPreamp: true,
  loudness: false,
  subCut: false,
  stereoWidth: 1,
};

function normalizeEqGains(raw: unknown): EqSettings["gains"] {
  const clampDb = (v: unknown) => {
    const n = Number(v);
    return Number.isFinite(n) ? Math.max(-15, Math.min(15, n)) : 0;
  };
  if (!Array.isArray(raw)) return [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  if (raw.length === 10) {
    return raw.map(clampDb) as EqSettings["gains"];
  }
  if (raw.length === 5) {
    // Плавная миграция старых 5-полосных настроек (60, 230, 910, 3.6k, 14k) в 10-полосный ISO
    const [b0, b1, b2, b3, b4] = raw.map(clampDb);
    return [
      b0,
      b0,
      Number(((b0 + b1) / 2).toFixed(1)),
      b1,
      Number(((b1 + b2) / 2).toFixed(1)),
      b2,
      Number(((b2 + b3) / 2).toFixed(1)),
      b3,
      Number(((b3 + b4) / 2).toFixed(1)),
      b4,
    ];
  }
  return [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
}

export function loadEqSettings(): EqSettings {
  if (!isBrowser()) return DEFAULT_EQ;
  try {
    const raw = localStorage.getItem(LS_EQ_KEY);
    if (!raw) return DEFAULT_EQ;
    const parsed = JSON.parse(raw) as Partial<EqSettings>;
    const validPreset =
      typeof parsed.preset === "string" && parsed.preset.trim().length > 0
        ? parsed.preset
        : "flat";
    const preampRaw = Number(parsed.preamp);
    const preamp = Number.isFinite(preampRaw) ? Math.max(-12, Math.min(12, preampRaw)) : 0;
    const widthRaw = Number(parsed.stereoWidth);
    const stereoWidth = Number.isFinite(widthRaw) ? Math.max(0, Math.min(2, widthRaw)) : 1;
    return {
      preset: validPreset,
      preamp,
      gains: normalizeEqGains(parsed.gains),
      bypass: Boolean(parsed.bypass),
      autoPreamp: typeof parsed.autoPreamp === "boolean" ? parsed.autoPreamp : true,
      loudness: Boolean(parsed.loudness),
      subCut: Boolean(parsed.subCut),
      stereoWidth,
    };
  } catch {
    return DEFAULT_EQ;
  }
}

export function saveEqSettings(eq: EqSettings): void {
  if (!isBrowser()) return;
  mirrorToLocalStorage(LS_EQ_KEY, eq);
}

export function loadCustomEqPresets(): CustomEqPreset[] {
  if (!isBrowser()) return [];
  const raw = readFromLocalStorage<CustomEqPreset>(LS_EQ_CUSTOM_KEY);
  return raw
    .filter(
      (p) =>
        p &&
        typeof p.id === "string" &&
        p.id.length > 0 &&
        typeof p.label === "string" &&
        p.label.trim().length > 0 &&
        Array.isArray(p.gains) &&
        p.gains.length === 10
    )
    .slice(0, 24)
    .map((p) => ({
      id: p.id,
      label: p.label.trim().slice(0, 32),
      preamp: Number.isFinite(Number(p.preamp)) ? Math.max(-12, Math.min(12, Number(p.preamp))) : 0,
      gains: normalizeEqGains(p.gains),
      stereoWidth:
        typeof p.stereoWidth === "number" && Number.isFinite(p.stereoWidth)
          ? Math.max(0, Math.min(2, p.stereoWidth))
          : 1,
      loudness: Boolean(p.loudness),
    }));
}

export function saveCustomEqPresets(list: CustomEqPreset[]): void {
  if (!isBrowser()) return;
  mirrorToLocalStorage(LS_EQ_CUSTOM_KEY, list.slice(0, 24));
}

/* ---------- СМЕЩЕНИЕ ТЕКСТА (LRCLIB PER-TRACK OFFSET) ---------- */

export function loadLyricsOffset(trackId: string): number {
  if (!isBrowser() || !trackId) return 0;
  try {
    const raw = localStorage.getItem(LS_LRC_OFFSETS_KEY);
    if (!raw) return 0;
    const map = JSON.parse(raw) as Record<string, number>;
    const v = Number(map?.[trackId]);
    return Number.isFinite(v) ? Math.max(-30, Math.min(30, v)) : 0;
  } catch {
    return 0;
  }
}

export function saveLyricsOffset(trackId: string, sec: number): void {
  if (!isBrowser() || !trackId) return;
  try {
    const raw = localStorage.getItem(LS_LRC_OFFSETS_KEY);
    const map: Record<string, number> = raw ? (JSON.parse(raw) as Record<string, number>) : {};
    const clamped = Math.max(-30, Math.min(30, Number(sec.toFixed(1))));
    if (Math.abs(clamped) < 0.05) {
      delete map[trackId];
    } else {
      map[trackId] = clamped;
    }
    const keys = Object.keys(map);
    if (keys.length > 200) {
      for (const k of keys.slice(0, keys.length - 200)) delete map[k];
    }
    localStorage.setItem(LS_LRC_OFFSETS_KEY, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}

/* ---------- ЭФФЕКТЫ: SPED UP / SLOWED + REVERB / NIGHTCORE ---------- */

export const DEFAULT_AUDIO_FX: AudioFxSettings = {
  mode: "normal",
  pitchLinked: true,
  reverb: 0,
};

export function loadAudioFxSettings(): AudioFxSettings {
  if (!isBrowser()) return DEFAULT_AUDIO_FX;
  try {
    const raw = localStorage.getItem(LS_AUDIO_FX_KEY);
    if (!raw) return DEFAULT_AUDIO_FX;
    const p = JSON.parse(raw) as Partial<AudioFxSettings>;
    const validModes = ["normal", "sped-up", "slowed", "nightcore"];
    const mode = p.mode && validModes.includes(p.mode) ? p.mode : "normal";
    const reverb = typeof p.reverb === "number" && Number.isFinite(p.reverb) ? Math.max(0, Math.min(1, p.reverb)) : 0;
    return {
      mode,
      pitchLinked: typeof p.pitchLinked === "boolean" ? p.pitchLinked : true,
      reverb,
    };
  } catch {
    return DEFAULT_AUDIO_FX;
  }
}

export function saveAudioFxSettings(next: AudioFxSettings): void {
  if (!isBrowser()) return;
  mirrorToLocalStorage(LS_AUDIO_FX_KEY, next);
}

/* ---------- НЕДАВНИЕ ПОИСКИ ---------- */

export function loadRecentSearches(): string[] {
  return isBrowser() ? readFromLocalStorage<string>(LS_RECENT_SEARCHES_KEY).slice(0, 12) : [];
}

export function pushRecentSearch(query: string): string[] {
  const cleaned = query.trim();
  if (!isBrowser() || cleaned.length < 2) return loadRecentSearches();
  const prev = loadRecentSearches().filter((q) => q.toLowerCase() !== cleaned.toLowerCase());
  const next = [cleaned, ...prev].slice(0, 12);
  mirrorToLocalStorage(LS_RECENT_SEARCHES_KEY, next);
  return next;
}

export function removeRecentSearch(query: string): string[] {
  if (!isBrowser()) return [];
  const next = loadRecentSearches().filter((q) => q !== query);
  mirrorToLocalStorage(LS_RECENT_SEARCHES_KEY, next);
  return next;
}

export function clearRecentSearches(): void {
  if (!isBrowser()) return;
  mirrorToLocalStorage(LS_RECENT_SEARCHES_KEY, []);
}

/* ---------- СОСТОЯНИЕ ПЛЕЕРА ---------- */

export interface PersistedPlayerState {
  volume: number;
  playbackRate: number;
  lastTrack?: Track | null;
}

function isValidTrack(t: unknown): t is Track {
  if (!t || typeof t !== "object") return false;
  const x = t as Record<string, unknown>;
  return (
    typeof x.id === "string" &&
    x.id.length > 0 &&
    typeof x.title === "string" &&
    x.title.length > 0 &&
    typeof x.artist === "string" &&
    x.artist.length > 0
  );
}

export function loadPlayerState(): PersistedPlayerState {
  if (!isBrowser()) return { volume: 0.82, playbackRate: 1 };
  try {
    const raw = localStorage.getItem(LS_PLAYER_KEY);
    if (!raw) return { volume: 0.82, playbackRate: 1 };
    const p = JSON.parse(raw) as Partial<PersistedPlayerState>;
    return {
      volume:
        typeof p.volume === "number" && Number.isFinite(p.volume)
          ? Math.max(0, Math.min(1, p.volume))
          : 0.82,
      playbackRate:
        typeof p.playbackRate === "number" &&
        Number.isFinite(p.playbackRate) &&
        p.playbackRate >= 0.5 &&
        p.playbackRate <= 2
          ? p.playbackRate
          : 1,
      lastTrack: isValidTrack(p.lastTrack) ? stripEphemeralUrls(p.lastTrack) : null,
    };
  } catch {
    return { volume: 0.82, playbackRate: 1 };
  }
}

export function savePlayerState(state: PersistedPlayerState): void {
  if (!isBrowser()) return;
  const clean: PersistedPlayerState = {
    ...state,
    lastTrack: state.lastTrack ? stripEphemeralUrls(state.lastTrack) : null,
  };
  mirrorToLocalStorage(LS_PLAYER_KEY, clean);
}

/* ---------- БЭКАП / ИМПОРТ МЕДИАТЕКИ ---------- */

export interface LibraryBackup {
  version: number;
  exportedAt: string;
  settings: AppSettings;
  eq: EqSettings;
  customEqPresets?: CustomEqPreset[];
  likes: Track[];
  playlists: Playlist[];
  recentSearches: string[];
}

export async function exportLibraryBackup(): Promise<LibraryBackup> {
  const [likes, playlists] = await Promise.all([listLikes(), listPlaylists()]);
  return {
    version: 3,
    exportedAt: new Date().toISOString(),
    settings: loadSettings(),
    eq: loadEqSettings(),
    customEqPresets: loadCustomEqPresets(),
    likes: likes.map(stripEphemeralUrls),
    playlists: playlists.map((p) => ({ ...p, tracks: p.tracks.map(stripEphemeralUrls) })),
    recentSearches: loadRecentSearches(),
  };
}

export async function importLibraryBackup(backup: Partial<LibraryBackup>): Promise<{
  likesAdded: number;
  playlistsAdded: number;
}> {
  let likesAdded = 0;
  let playlistsAdded = 0;

  if (backup.settings && typeof backup.settings === "object") {
    const s = backup.settings;
    const intensity =
      s.coverThemeIntensity === "soft" ||
      s.coverThemeIntensity === "balanced" ||
      s.coverThemeIntensity === "vivid"
        ? s.coverThemeIntensity
        : DEFAULT_SETTINGS.coverThemeIntensity;
    saveSettings({
      country: getCountryOption(s.country).code,
      prioritizeFullTracks:
        typeof s.prioritizeFullTracks === "boolean"
          ? s.prioritizeFullTracks
          : DEFAULT_SETTINGS.prioritizeFullTracks,
      onlyFullTracks: Boolean(s.onlyFullTracks),
      crossfadeSeconds:
        typeof s.crossfadeSeconds === "number" && Number.isFinite(s.crossfadeSeconds)
          ? Math.max(0, Math.min(12, Math.round(s.crossfadeSeconds)))
          : DEFAULT_SETTINGS.crossfadeSeconds,
      autoSkipErrors:
        typeof s.autoSkipErrors === "boolean"
          ? s.autoSkipErrors
          : DEFAULT_SETTINGS.autoSkipErrors,
      coverTheme: typeof s.coverTheme === "boolean" ? s.coverTheme : DEFAULT_SETTINGS.coverTheme,
      coverThemeIntensity: intensity,
      fxTransitionMs:
        typeof s.fxTransitionMs === "number" && Number.isFinite(s.fxTransitionMs)
          ? Math.max(0, Math.min(2000, Math.round(s.fxTransitionMs)))
          : DEFAULT_SETTINGS.fxTransitionMs,
      ecoMode: typeof s.ecoMode === "boolean" ? s.ecoMode : DEFAULT_SETTINGS.ecoMode,
      compactUi: typeof s.compactUi === "boolean" ? s.compactUi : DEFAULT_SETTINGS.compactUi,
      lockedAccentHex:
        typeof s.lockedAccentHex === "string" && /^#[0-9a-fA-F]{6}$/.test(s.lockedAccentHex)
          ? s.lockedAccentHex
          : undefined,
    });
  }
  if (
    backup.eq &&
    typeof backup.eq === "object" &&
    Array.isArray(backup.eq.gains) &&
    ((backup.eq.gains as unknown[]).length === 5 || (backup.eq.gains as unknown[]).length === 10)
  ) {
    const eqPartial = backup.eq as Partial<EqSettings>;
    const presetRaw = eqPartial.preset;
    const validPreset =
      typeof presetRaw === "string" && presetRaw.trim().length > 0 ? presetRaw : "flat";
    const preampRaw = Number(eqPartial.preamp);
    const widthRaw = Number(eqPartial.stereoWidth);
    saveEqSettings({
      preset: validPreset,
      preamp: Number.isFinite(preampRaw) ? Math.max(-12, Math.min(12, preampRaw)) : 0,
      gains: normalizeEqGains(eqPartial.gains),
      bypass: Boolean(eqPartial.bypass),
      autoPreamp: typeof eqPartial.autoPreamp === "boolean" ? eqPartial.autoPreamp : true,
      loudness: Boolean(eqPartial.loudness),
      stereoWidth: Number.isFinite(widthRaw) ? Math.max(0, Math.min(2, widthRaw)) : 1,
    });
  }
  if (Array.isArray(backup.customEqPresets)) {
    const validCustom = backup.customEqPresets
      .filter(
        (p): p is CustomEqPreset =>
          Boolean(
            p &&
              typeof p.id === "string" &&
              p.id.length > 0 &&
              typeof p.label === "string" &&
              p.label.trim().length > 0 &&
              Array.isArray(p.gains) &&
              p.gains.length === 10
          )
      )
      .slice(0, 24)
      .map((p) => ({
        id: p.id,
        label: p.label.trim().slice(0, 32),
        preamp: Number.isFinite(Number(p.preamp)) ? Math.max(-12, Math.min(12, Number(p.preamp))) : 0,
        gains: normalizeEqGains(p.gains),
        stereoWidth:
          typeof p.stereoWidth === "number" && Number.isFinite(p.stereoWidth)
            ? Math.max(0, Math.min(2, p.stereoWidth))
            : 1,
        loudness: Boolean(p.loudness),
      }));
    if (validCustom.length > 0) saveCustomEqPresets(validCustom);
  }
  if (Array.isArray(backup.recentSearches)) {
    const validQueries = backup.recentSearches
      .filter((q): q is string => typeof q === "string" && q.trim().length >= 2)
      .map((q) => q.trim().slice(0, 120))
      .slice(0, 12);
    mirrorToLocalStorage(LS_RECENT_SEARCHES_KEY, validQueries);
  }
  if (Array.isArray(backup.likes)) {
    const existing = await listLikes();
    const seen = new Set(existing.map((t) => t.id));
    for (const t of backup.likes.slice(0, 500)) {
      if (isValidTrack(t) && !seen.has(t.id)) {
        seen.add(t.id);
        await putOne(STORES.LIKES, { ...stripEphemeralUrls(t), isLiked: true });
        likesAdded++;
      }
    }
    const merged = await listLikes();
    mirrorToLocalStorage(LS_LIKES_KEY, merged.slice(0, 300));
  }
  if (Array.isArray(backup.playlists)) {
    for (const pl of backup.playlists.slice(0, 60)) {
      if (
        pl &&
        typeof pl.id === "string" &&
        pl.id.length > 0 &&
        typeof pl.name === "string" &&
        pl.name.trim().length > 0 &&
        Array.isArray(pl.tracks)
      ) {
        const cleanTracks = pl.tracks.filter(isValidTrack).slice(0, 500);
        await savePlaylist({
          id: pl.id,
          name: pl.name.trim().slice(0, 60),
          description:
            typeof pl.description === "string" ? pl.description.trim().slice(0, 200) : undefined,
          color:
            typeof pl.color === "string" && /^#[0-9a-fA-F]{6}$/.test(pl.color)
              ? pl.color
              : undefined,
          pinned: Boolean(pl.pinned),
          tracks: cleanTracks,
          createdAt: typeof pl.createdAt === "number" && Number.isFinite(pl.createdAt) ? pl.createdAt : Date.now(),
          updatedAt: Date.now(),
        });
        playlistsAdded++;
      }
    }
  }
  return { likesAdded, playlistsAdded };
}

/* ---------- ПЛЕЙЛИСТЫ ---------- */

export async function listPlaylists(): Promise<Playlist[]> {
  if (!isBrowser()) return [];
  const sortList = (arr: Playlist[]) =>
    arr.sort((a, b) => {
      if (Boolean(a.pinned) !== Boolean(b.pinned)) return a.pinned ? -1 : 1;
      return b.updatedAt - a.updatedAt;
    });
  try {
    const all = await readAll<Playlist>(STORES.PLAYLISTS);
    return sortList(all);
  } catch {
    return sortList(readFromLocalStorage<Playlist>(LS_PLAYLISTS_KEY));
  }
}

export async function savePlaylist(playlist: Playlist): Promise<void> {
  if (!isBrowser()) return;
  const clean: Playlist = {
    ...playlist,
    tracks: playlist.tracks.map(stripEphemeralUrls),
  };
  try {
    await putOne(STORES.PLAYLISTS, clean);
    const all = await listPlaylists();
    mirrorToLocalStorage(LS_PLAYLISTS_KEY, all.slice(0, 40));
  } catch {
    const cur = readFromLocalStorage<Playlist>(LS_PLAYLISTS_KEY).filter((p) => p.id !== clean.id);
    mirrorToLocalStorage(LS_PLAYLISTS_KEY, [clean, ...cur].slice(0, 40));
  }
}

export async function removePlaylist(id: string): Promise<void> {
  if (!isBrowser()) return;
  try {
    await deleteOne(STORES.PLAYLISTS, id);
    const all = await listPlaylists();
    mirrorToLocalStorage(LS_PLAYLISTS_KEY, all.slice(0, 40));
  } catch {
    const cur = readFromLocalStorage<Playlist>(LS_PLAYLISTS_KEY).filter((p) => p.id !== id);
    mirrorToLocalStorage(LS_PLAYLISTS_KEY, cur);
  }
}

/* ---------- ЛАЙКИ ---------- */

export async function listLikes(): Promise<Track[]> {
  if (!isBrowser()) return [];
  try {
    const all = await readAll<Track>(STORES.LIKES);
    return all.sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
  } catch {
    return readFromLocalStorage<Track>(LS_LIKES_KEY);
  }
}

export async function toggleLikeInDb(track: Track): Promise<boolean> {
  if (!isBrowser()) return false;
  const likes = await listLikes();
  const exists = likes.some((t) => t.id === track.id);
  if (exists) {
    try {
      await deleteOne(STORES.LIKES, track.id);
    } catch {
      // ignore
    }
    mirrorToLocalStorage(LS_LIKES_KEY, likes.filter((t) => t.id !== track.id));
    return false;
  } else {
    const enriched: Track = { ...stripEphemeralUrls(track), isLiked: true, addedAt: Date.now() };
    try {
      await putOne(STORES.LIKES, enriched);
    } catch {
      // ignore
    }
    mirrorToLocalStorage(LS_LIKES_KEY, [enriched, ...likes].slice(0, 300));
    return true;
  }
}

/* ---------- ИСТОРИЯ ---------- */

interface StoredHistoryEntry extends HistoryEntry {
  id: string;
}

export async function listHistory(): Promise<HistoryEntry[]> {
  if (!isBrowser()) return [];
  try {
    const all = await readAll<StoredHistoryEntry>(STORES.HISTORY);
    return all
      .sort((a, b) => b.playedAt - a.playedAt)
      .slice(0, 120)
      .map(({ track, playedAt, playCount }) => ({ track, playedAt, playCount }));
  } catch {
    return readFromLocalStorage<HistoryEntry>(LS_HISTORY_KEY);
  }
}

export async function recordHistory(track: Track): Promise<void> {
  if (!isBrowser()) return;
  try {
    const prev = await getOne<StoredHistoryEntry>(STORES.HISTORY, track.id);
    const entry: StoredHistoryEntry = {
      id: track.id,
      track: stripEphemeralUrls(track),
      playedAt: Date.now(),
      playCount: (prev?.playCount || 0) + 1,
    };
    await putOne(STORES.HISTORY, entry);
    const latest = await listHistory();
    mirrorToLocalStorage(LS_HISTORY_KEY, latest.slice(0, 60));
  } catch {
    const cur = readFromLocalStorage<HistoryEntry>(LS_HISTORY_KEY);
    const existing = cur.find((h) => h.track.id === track.id);
    const entry: HistoryEntry = {
      track: stripEphemeralUrls(track),
      playedAt: Date.now(),
      playCount: (existing?.playCount || 0) + 1,
    };
    mirrorToLocalStorage(
      LS_HISTORY_KEY,
      [entry, ...cur.filter((h) => h.track.id !== track.id)].slice(0, 60)
    );
  }
}

/* ---------- ЛОКАЛЬНАЯ МЕДИАТЕКА ---------- */

export async function saveLocalAudio(record: LocalAudioRecord): Promise<void> {
  if (!isBrowser()) return;
  await putOne(STORES.LOCAL_FILES, record);
}

export async function listLocalAudio(): Promise<LocalAudioRecord[]> {
  if (!isBrowser()) return [];
  try {
    const all = await readAll<LocalAudioRecord>(STORES.LOCAL_FILES);
    return all.sort((a, b) => b.createdAt - a.createdAt);
  } catch {
    return [];
  }
}

export async function getLocalAudio(id: string): Promise<LocalAudioRecord | undefined> {
  if (!isBrowser()) return undefined;
  try {
    return await getOne<LocalAudioRecord>(STORES.LOCAL_FILES, id);
  } catch {
    return undefined;
  }
}

export async function deleteLocalAudio(id: string): Promise<void> {
  if (!isBrowser()) return;
  await deleteOne(STORES.LOCAL_FILES, id);
}
