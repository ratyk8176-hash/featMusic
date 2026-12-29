import type { CountryCode } from "../countries";
import type { StreamResolution, Track, TrackSource } from "../types";

export interface SearchOptions {
  limit?: number;
  country?: CountryCode;
  obscureOnly?: boolean;
  tags?: string[];
  onlyFullTracks?: boolean;
}

/**
 * Единый модульный контракт источника музыки для featMusic.
 * Позволяет безболезненно подключать iTunes, Audius, Jamendo, yt-dlp и локальный IndexedDB.
 */
export interface AudioProvider {
  readonly id: TrackSource;
  readonly name: string;
  searchTracks(query: string, options?: SearchOptions): Promise<Track[]>;
  getStreamUrl(track: Track): Promise<StreamResolution>;
  getSimilar(track: Track, limit?: number): Promise<Track[]>;
}
