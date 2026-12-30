import type { CountryCode } from "./countries";

export type TrackSource =
  | "audius"
  | "itunes"
  | "deezer"
  | "yandex"
  | "archive"
  | "jamendo"
  | "local"
  | "musicbrainz";

export type RepeatMode = "off" | "all" | "one";

export type EqPresetId =
  | "flat"
  | "hardtekk"
  | "bass"
  | "harman"
  | "hiphop"
  | "vocal"
  | "electronic"
  | "rock"
  | "club"
  | "bright"
  | "night";

export type VibeMode = "normal" | "sped-up" | "slowed" | "nightcore";

export interface AudioFxSettings {
  mode: VibeMode;
  pitchLinked: boolean; // true = виниловая связка скорости и тона (настоящий Sped Up / Slowed)
  reverb: number; // 0..1 (настоящая свёртка ConvolverNode на ПК / PresetReverb на Android)
}

export type EqGains10 = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];

export interface EqSettings {
  preset: EqPresetId | string;
  preamp: number; // dB -12..+12
  gains: EqGains10; // dB -15..+15 for 31.5, 63, 125, 250, 500, 1k, 2k, 4k, 8k, 16k Hz
  bypass?: boolean; // A/B сравнение без потери настроек
  autoPreamp?: boolean; // Авто-компенсация уровня (как в Wavelet)
  loudness?: boolean; // Тонкомпенсация ISO 226 (бас и верх на тихой громкости)
  subCut?: boolean; // Фильтр Sub-Cut 30 Гц (убирает гул/хрип на динамиках и наушниках)
  stereoWidth?: number; // 0..2 (1 = 100%, 0 = моно, 1.5..2 = расширение стереобазы как в Poweramp)
}

export interface CustomEqPreset {
  id: string;
  label: string;
  preamp: number;
  gains: EqGains10;
  stereoWidth?: number;
  loudness?: boolean;
  subCut?: boolean;
}

export interface Track {
  id: string;
  source: TrackSource;
  sourceId: string;
  title: string;
  artist: string;
  artistId?: string;
  album?: string;
  albumId?: string;
  duration: number;
  coverUrl?: string;
  genre?: string;
  tags: string[];
  bpm?: number;
  energy: number;
  valence: number;
  instrumentalness: number;
  previewUrl?: string;
  streamUrl?: string;
  isFullStream?: boolean;
  popularity?: number;
  rawRank?: number;
  isLiked?: boolean;
  hasFullLocalBlob?: boolean;
  addedAt?: number;
}

export interface ArtistSummary {
  id: string;
  name: string;
  pictureUrl?: string;
  fans?: number;
}

export interface AlbumSummary {
  id: string;
  title: string;
  artist: string;
  artistId?: string;
  coverUrl?: string;
  releaseDate?: string;
  recordType?: string;
}

export interface ArtistDetails {
  id: string;
  name: string;
  pictureUrl?: string;
  fans?: number;
  topTracks: Track[];
  albums: AlbumSummary[];
  related: ArtistSummary[];
}

export interface AlbumDetails {
  id: string;
  title: string;
  artist: string;
  artistId?: string;
  coverUrl?: string;
  releaseDate?: string;
  genre?: string;
  tracks: Track[];
}

export interface SearchResponse {
  tracks: Track[];
  similarTracks?: Track[];
  similarSeed?: { title: string; artist: string } | null;
  didYouMean?: string | null;
  artists: ArtistSummary[];
  albums: AlbumSummary[];
  topResult:
    | { kind: "artist"; item: ArtistSummary }
    | { kind: "track"; item: Track }
    | null;
}

export interface Playlist {
  id: string;
  name: string;
  description?: string;
  color?: string;
  pinned?: boolean;
  tracks: Track[];
  createdAt: number;
  updatedAt: number;
}

export interface HistoryEntry {
  track: Track;
  playedAt: number;
  playCount: number;
}

export interface LocalAudioRecord {
  id: string;
  track: Track;
  mimeType: string;
  size: number;
  blob: Blob;
  coverBlob?: Blob;
  createdAt: number;
}

export interface LrcLine {
  time: number;
  text: string;
}

export interface LyricsCandidate {
  id?: number;
  trackName?: string;
  artistName?: string;
  duration?: number;
  synced: LrcLine[];
  plain: string | null;
}

export interface LyricsResult {
  synced: LrcLine[];
  plain: string | null;
  source: "lrclib" | "ovh" | "megalobiz" | "karalyr" | "none";
  trackName?: string;
  artistName?: string;
  duration?: number;
  candidates?: LyricsCandidate[];
}

export interface StreamResolution {
  url: string;
  kind:
    | "yt-dlp"
    | "hitmo"
    | "muzofond"
    | "archive"
    | "audius"
    | "jamendo"
    | "itunes-preview"
    | "deezer-preview"
    | "local";
  mimeType?: string;
  isPreview?: boolean;
  canAnalyzeCors?: boolean;
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  picture?: string;
  authMethod: "google-oauth" | "local-gmail";
  createdAt: number;
}

export type ThemeIntensity = "soft" | "balanced" | "vivid";

export interface AppSettings {
  country: CountryCode;
  prioritizeFullTracks: boolean;
  onlyFullTracks: boolean;
  crossfadeSeconds: number;
  autoSkipErrors: boolean;
  coverTheme: boolean;
  coverThemeIntensity: ThemeIntensity;
  fxTransitionMs: number;
  ecoMode: boolean;
  compactUi: boolean;
  lockedAccentHex?: string;
}

export interface RuntimeStatus {
  ytDlp: boolean;
  ytDlpProxy: string;
  ytDlpReachable: boolean | null;
  hitmo: boolean;
  muzofond: boolean;
  archive: boolean;
  audius: boolean;
  itunes: boolean;
  deezer: boolean;
  jamendo: boolean;
  lastfm: boolean;
}

export interface HomeFeedData {
  country: CountryCode;
  countryLabel: string;
  chart: Track[];
  recommended: Track[];
  recommendedBasis?: string[];
  fullTracks: Track[];
}
