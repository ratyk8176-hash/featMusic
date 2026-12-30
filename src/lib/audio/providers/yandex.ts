import type { CountryCode } from "../../countries";
import type { Track } from "../../types";
import { inferAudioFeatures } from "../features";

interface YandexArtistDto {
  id?: number;
  name?: string;
}

interface YandexTrackDto {
  id?: string | number;
  title?: string;
  artists?: YandexArtistDto[];
  albums?: Array<{ id?: number; title?: string; genre?: string }>;
  coverUri?: string;
  durationMs?: number;
}

interface YandexChartEntryDto {
  chart?: { position?: number };
  track?: YandexTrackDto;
}

const REGION_SLUG: Partial<Record<CountryCode, string>> = {
  RU: "russia",
  KZ: "kazakhstan",
  GLOBAL: "world",
};

const YM_CACHE = new Map<string, { tracks: Track[]; expiresAt: number }>();
const YM_SEARCH_CACHE = new Map<string, { tracks: Track[]; expiresAt: number }>();
const YM_TTL_MS = 10 * 60 * 1000;

function mapYandexTrack(t: YandexTrackDto, rawRank: number, popularity: number): Track | null {
  if (!t?.id || !t?.title) return null;
  const artist = (t.artists || [])
    .map((a) => a.name?.trim() || "")
    .filter(Boolean)
    .join(", ");
  if (!artist) return null;

  const id = `yandex_${t.id}`;
  const genre = t.albums?.[0]?.genre || "";
  const features = inferAudioFeatures({
    id,
    title: t.title,
    genre,
    tags: genre ? [genre.toLowerCase()] : [],
  });

  return {
    id,
    source: "yandex",
    sourceId: String(t.id),
    title: t.title.trim(),
    artist,
    album: t.albums?.[0]?.title,
    duration:
      typeof t.durationMs === "number" && t.durationMs > 1000
        ? Math.round(t.durationMs / 1000)
        : 180,
    coverUrl: toCoverUrl(t.coverUri),
    genre: genre || undefined,
    tags: genre ? [genre.toLowerCase()] : [],
    bpm: features.bpm,
    energy: features.energy,
    valence: features.valence,
    instrumentalness: features.instrumentalness,
    isFullStream: true,
    popularity,
    rawRank,
  };
}

function toCoverUrl(coverUri?: string): string | undefined {
  if (!coverUri) return undefined;
  const clean = coverUri.replace(/^https?:\/\//, "").replace("%%", "400x400");
  return `https://${clean}`;
}

export class YandexChartProvider {
  async getTopChart(countryCode: CountryCode, limit = 24): Promise<Track[]> {
    const slug = REGION_SLUG[countryCode];
    if (!slug) return [];

    const cacheKey = `${slug}:${limit}`;
    const cached = YM_CACHE.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.tracks;
    }

    try {
      const res = await fetch(`https://api.music.yandex.net/landing3/chart/${slug}`, {
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(5500),
        cache: "no-store",
      });
      if (!res.ok) return [];

      const json = (await res.json()) as {
        result?: { chart?: { tracks?: YandexChartEntryDto[] } };
      };
      const raw = json?.result?.chart?.tracks || [];
      const tracks: Track[] = [];

      for (let i = 0; i < raw.length && tracks.length < limit; i++) {
        const t = raw[i]?.track;
        if (!t) continue;
        const pos = raw[i]?.chart?.position || i + 1;
        const rawRank = Math.max(150_000, 950_000 - (pos - 1) * 8_000);
        const mapped = mapYandexTrack(t, rawRank, Math.max(0.45, Math.min(1, 1 - (pos - 1) * 0.015)));
        if (mapped) tracks.push(mapped);
      }

      if (tracks.length > 0) {
        YM_CACHE.set(cacheKey, { tracks, expiresAt: Date.now() + YM_TTL_MS });
      }
      return tracks;
    } catch {
      return [];
    }
  }

  /**
   * Поиск через Yandex Music — понимает русскую морфологию и опечатки
   * (например «люблю обнимать» -> «Любить Обнимать» от Scally Milano, урал гайсин).
   */
  async searchTracks(query: string, limit = 14): Promise<Track[]> {
    const cleaned = query.trim();
    if (cleaned.length < 2) return [];
    const cacheKey = `${cleaned.toLowerCase()}:${limit}`;
    const cached = YM_SEARCH_CACHE.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.tracks;
    }

    try {
      const res = await fetch(
        `https://api.music.yandex.net/search?type=track&text=${encodeURIComponent(cleaned)}&page=0`,
        {
          headers: {
            "User-Agent": "Yandex-Music-API",
            Accept: "application/json",
          },
          signal: AbortSignal.timeout(2800),
          cache: "no-store",
        }
      );
      if (!res.ok) return [];
      const json = (await res.json()) as {
        result?: { tracks?: { results?: YandexTrackDto[] } };
      };
      const raw = json?.result?.tracks?.results || [];
      const tracks: Track[] = [];
      for (let i = 0; i < raw.length && tracks.length < limit; i++) {
        // Позиция Yandex имеет высокий вес популярности и морфологической точности
        const rawRank = Math.max(120_000, 340_000 - i * 28_000);
        const mapped = mapYandexTrack(raw[i], rawRank, Math.max(0.35, 0.9 - i * 0.06));
        if (mapped) tracks.push(mapped);
      }
      if (tracks.length > 0) {
        if (YM_SEARCH_CACHE.size >= 140) {
          const first = YM_SEARCH_CACHE.keys().next().value;
          if (first !== undefined) YM_SEARCH_CACHE.delete(first);
        }
        YM_SEARCH_CACHE.set(cacheKey, { tracks, expiresAt: Date.now() + YM_TTL_MS });
      }
      return tracks;
    } catch {
      return [];
    }
  }
}

export const yandexChartProvider = new YandexChartProvider();
