import type { AudioProvider, SearchOptions } from "../types";
import type { StreamResolution, Track } from "../../types";
import { inferAudioFeatures } from "../features";
import { getCountryOption, type CountryCode } from "../../countries";

interface ItunesItemDto {
  trackId: number;
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  primaryGenreName?: string;
  artworkUrl100?: string;
  previewUrl?: string;
  trackTimeMillis?: number;
  kind?: string;
}

interface ItunesRssEntryDto {
  id?: { attributes?: { "im:id"?: string } };
  "im:name"?: { label?: string };
  "im:artist"?: { label?: string };
  "im:collection"?: { "im:name"?: { label?: string } };
  "im:image"?: Array<{ label?: string }>;
  category?: { attributes?: { label?: string; term?: string } };
  link?: Array<{ attributes?: { rel?: string; href?: string; type?: string } }>;
}

function upgradeArtwork(url?: string): string | undefined {
  if (!url) return undefined;
  return url.replace(/\/\d+x\d+bb\.(jpg|jpeg|png)$/i, "/600x600bb.$1");
}

function mapItunesTrack(item: ItunesItemDto, index: number, total: number): Track {
  const id = `itunes_${item.trackId}`;
  const genre = item.primaryGenreName || "";
  const tags = genre ? [genre.toLowerCase()] : [];
  const features = inferAudioFeatures({
    id,
    title: item.trackName || "Untitled",
    genre,
    tags,
  });

  // У iTunes Search нет реального счётчика прослушиваний — даём скромный вес,
  // чтобы случайные совпадения (например, каверы) не перебивали реальный Deezer rank.
  const popularity = Math.max(0.08, Math.min(0.32, 0.3 - (index / Math.max(total, 1)) * 0.2));

  return {
    id,
    source: "itunes",
    sourceId: String(item.trackId),
    title: item.trackName || "Untitled",
    artist: item.artistName || "Unknown Artist",
    album: item.collectionName,
    duration: item.trackTimeMillis ? Math.round(item.trackTimeMillis / 1000) : 180,
    coverUrl: upgradeArtwork(item.artworkUrl100),
    genre,
    tags,
    bpm: features.bpm,
    energy: features.energy,
    valence: features.valence,
    instrumentalness: features.instrumentalness,
    previewUrl: item.previewUrl,
    isFullStream: false,
    popularity,
  };
}

function mapRssEntry(entry: ItunesRssEntryDto, index: number, total: number): Track | null {
  const trackId = entry.id?.attributes?.["im:id"];
  const title = entry["im:name"]?.label;
  if (!trackId || !title) return null;

  const images = entry["im:image"] || [];
  const rawImg = images[images.length - 1]?.label;
  const enclosure = (entry.link || []).find((l) => l.attributes?.rel === "enclosure");
  const genre = entry.category?.attributes?.label || entry.category?.attributes?.term || "";
  const id = `itunes_${trackId}`;

  const features = inferAudioFeatures({
    id,
    title,
    genre,
    tags: genre ? [genre.toLowerCase()] : [],
  });

  return {
    id,
    source: "itunes",
    sourceId: trackId,
    title,
    artist: entry["im:artist"]?.label || "Unknown Artist",
    album: entry["im:collection"]?.["im:name"]?.label,
    duration: 195,
    coverUrl: upgradeArtwork(rawImg),
    genre,
    tags: genre ? [genre.toLowerCase()] : [],
    bpm: features.bpm,
    energy: features.energy,
    valence: features.valence,
    instrumentalness: features.instrumentalness,
    previewUrl: enclosure?.attributes?.href,
    isFullStream: false,
    popularity: Math.max(0.35, 0.98 - (index / Math.max(total, 1)) * 0.45),
  };
}

const ITUNES_CHART_CACHE = new Map<string, { tracks: Track[]; expiresAt: number }>();
const ITUNES_SEARCH_CACHE = new Map<string, { tracks: Track[]; expiresAt: number }>();
const CHART_TTL_MS = 10 * 60 * 1000;
const SEARCH_TTL_MS = 8 * 60 * 1000;

export class ITunesProvider implements AudioProvider {
  readonly id = "itunes" as const;
  readonly name = "iTunes Search Catalog";

  async getTopChart(countryCode: CountryCode, limit = 24): Promise<Track[]> {
    const store = getCountryOption(countryCode).itunesStore;
    const capped = Math.min(limit, 50);
    const cacheKey = `${store}:${capped}`;
    const cached = ITUNES_CHART_CACHE.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.tracks;
    }

    const url = `https://itunes.apple.com/${store}/rss/topsongs/limit=${capped}/json`;
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(7000),
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      if (!res.ok) return [];
      const json = (await res.json()) as { feed?: { entry?: ItunesRssEntryDto[] | ItunesRssEntryDto } };
      const raw = json.feed?.entry;
      const entries = Array.isArray(raw) ? raw : raw ? [raw] : [];
      const mapped = entries
        .map((e, idx) => mapRssEntry(e, idx, entries.length))
        .filter((t): t is Track => t !== null);
      if (mapped.length > 0) {
        ITUNES_CHART_CACHE.set(cacheKey, { tracks: mapped, expiresAt: Date.now() + CHART_TTL_MS });
      }
      return mapped;
    } catch {
      return [];
    }
  }

  async searchTracks(query: string, options?: SearchOptions): Promise<Track[]> {
    const limit = Math.min(options?.limit ?? 18, 30);
    const store = getCountryOption(options?.country).itunesStore;
    const ck = `${store}:${limit}:${query.toLowerCase().trim()}`;
    const cached = ITUNES_SEARCH_CACHE.get(ck);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.tracks;
    }
    const url = `https://itunes.apple.com/search?term=${encodeURIComponent(query)}&country=${store}&media=music&entity=song&limit=${limit}`;

    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(7000),
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      if (!res.ok) return [];
      const json = (await res.json()) as { results?: ItunesItemDto[] };
      const list = (json.results || []).filter(
        (item) => item.kind === "song" && item.trackId && item.trackName
      );
      const mapped = list.map((item, idx) => mapItunesTrack(item, idx, list.length));
      if (mapped.length > 0) {
        if (ITUNES_SEARCH_CACHE.size >= 200) {
          const oldest = ITUNES_SEARCH_CACHE.keys().next().value;
          if (oldest !== undefined) ITUNES_SEARCH_CACHE.delete(oldest);
        }
        ITUNES_SEARCH_CACHE.set(ck, { tracks: mapped, expiresAt: Date.now() + SEARCH_TTL_MS });
      }
      return mapped;
    } catch {
      return [];
    }
  }

  async getStreamUrl(track: Track): Promise<StreamResolution> {
    if (track.previewUrl) {
      return {
        url: track.previewUrl,
        kind: "itunes-preview",
        mimeType: "audio/mp4",
        isPreview: true,
        canAnalyzeCors: false,
      };
    }
    throw new Error("У этого трека iTunes нет прямого previewUrl");
  }

  async getSimilar(track: Track, limit = 8): Promise<Track[]> {
    const query = track.genre ? `${track.artist} ${track.genre}` : track.artist;
    const found = await this.searchTracks(query, { limit: limit + 6 });
    return found
      .filter((t) => t.id !== track.id && t.title.toLowerCase() !== track.title.toLowerCase())
      .slice(0, limit);
  }
}

export const itunesProvider = new ITunesProvider();
