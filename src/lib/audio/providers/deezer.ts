import type { AudioProvider, SearchOptions } from "../types";
import type {
  AlbumDetails,
  AlbumSummary,
  ArtistDetails,
  ArtistSummary,
  StreamResolution,
  Track,
} from "../../types";
import { inferAudioFeatures } from "../features";

interface DeezerContributorDto {
  id?: number;
  name?: string;
}

interface DeezerArtistDto {
  id: number;
  name?: string;
  picture_big?: string;
  picture_medium?: string;
  picture_xl?: string;
  nb_fan?: number;
}

interface DeezerAlbumDto {
  id: number;
  title?: string;
  cover_big?: string;
  cover_medium?: string;
  cover_xl?: string;
  release_date?: string;
  record_type?: string;
  artist?: { id?: number; name?: string };
  genres?: { data?: Array<{ name?: string }> };
  tracks?: { data?: DeezerTrackDto[] };
}

interface DeezerTrackDto {
  id: number;
  title?: string;
  duration?: number;
  preview?: string;
  artist?: { id?: number; name?: string };
  contributors?: DeezerContributorDto[];
  album?: { id?: number; title?: string; cover_big?: string; cover_medium?: string };
  rank?: number;
}

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const CONTRIB_CACHE = new Map<number, CacheEntry<string[]>>();
const ARTIST_CACHE = new Map<string, CacheEntry<ArtistDetails>>();
const ALBUM_CACHE = new Map<string, CacheEntry<AlbumDetails>>();
const RADIO_CACHE = new Map<string, CacheEntry<Track[]>>();
const SEARCH_CACHE = new Map<string, CacheEntry<unknown>>();
const CACHE_TTL = 15 * 60 * 1000;
const SEARCH_CACHE_TTL = 10 * 60 * 1000;

// Лёгкий ограничитель запросов к Deezer (макс 3 параллельных, интервал 110 мс),
// чтобы не ловить error.code=4 и retry-паузы по 650–1800 мс на каждом поиске и старте!
let dzActive = 0;
let dzLastStart = 0;
const dzQueue: Array<() => void> = [];

async function acquireDeezerSlot(): Promise<void> {
  if (dzActive >= 3) {
    await new Promise<void>((resolve) => dzQueue.push(resolve));
  }
  dzActive++;
  const wait = Math.max(0, 110 - (Date.now() - dzLastStart));
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  dzLastStart = Date.now();
}

function releaseDeezerSlot(): void {
  dzActive = Math.max(0, dzActive - 1);
  const next = dzQueue.shift();
  if (next) next();
}

function readCache<T>(map: Map<string | number, CacheEntry<T>>, key: string | number): T | null {
  const entry = map.get(key);
  if (!entry) return null;
  if (entry.expiresAt < Date.now()) {
    map.delete(key);
    return null;
  }
  return entry.value;
}

function writeCache<T>(
  map: Map<string | number, CacheEntry<T>>,
  key: string | number,
  value: T,
  max = 200,
  ttl = CACHE_TTL
): void {
  if (map.size >= max) {
    const firstKey = map.keys().next().value;
    if (firstKey !== undefined) map.delete(firstKey);
  }
  map.set(key, { value, expiresAt: Date.now() + ttl });
}

/**
 * Fetch с глобальным pacing (без burst rate-limit) и retry при лимите Deezer (error.code === 4).
 */
async function deezerFetch<T extends { error?: { code?: number } }>(
  url: string,
  timeoutMs = 5500
): Promise<T | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    let retryDelay = 0;
    await acquireDeezerSlot();
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(timeoutMs),
        cache: "no-store",
      });
      if (!res.ok) return null;
      const json = (await res.json()) as T;
      if (json && json.error?.code === 4 && attempt < 2) {
        retryDelay = 450 + attempt * 400;
      } else {
        if (json && json.error) return null;
        return json;
      }
    } catch {
      if (attempt < 2) {
        retryDelay = 250 + attempt * 300;
      } else {
        return null;
      }
    } finally {
      releaseDeezerSlot();
    }
    if (retryDelay > 0) {
      await new Promise((r) => setTimeout(r, retryDelay));
    }
  }
  return null;
}

function normalizeDeezerRank(rank?: number): number {
  if (typeof rank !== "number" || rank <= 0) return 0.1;
  if (rank === 100_000) return 0.18;
  return Math.max(0.05, Math.min(1, rank / 1_000_000));
}

function mapDeezerTrack(
  item: DeezerTrackDto,
  fullContributors?: string[],
  fallbackAlbum?: { id?: number; title?: string; coverUrl?: string }
): Track {
  const id = `deezer_${item.id}`;
  const artist =
    fullContributors && fullContributors.length > 0
      ? fullContributors.join(", ")
      : item.artist?.name || "Unknown Artist";

  const features = inferAudioFeatures({
    id,
    title: item.title || "Untitled",
    tags: [],
  });

  return {
    id,
    source: "deezer",
    sourceId: String(item.id),
    title: item.title || "Untitled",
    artist,
    artistId: item.artist?.id ? String(item.artist.id) : undefined,
    album: item.album?.title || fallbackAlbum?.title,
    albumId: item.album?.id
      ? String(item.album.id)
      : fallbackAlbum?.id
      ? String(fallbackAlbum.id)
      : undefined,
    duration: item.duration || 180,
    coverUrl: item.album?.cover_big || item.album?.cover_medium || fallbackAlbum?.coverUrl,
    tags: [],
    bpm: features.bpm,
    energy: features.energy,
    valence: features.valence,
    instrumentalness: features.instrumentalness,
    previewUrl: item.preview,
    isFullStream: true,
    popularity: normalizeDeezerRank(item.rank),
    rawRank: item.rank === 100_000 ? 0 : item.rank || 0,
  };
}

function mapArtist(dto: DeezerArtistDto): ArtistSummary {
  return {
    id: String(dto.id),
    name: dto.name || "Unknown Artist",
    pictureUrl: dto.picture_big || dto.picture_xl || dto.picture_medium,
    fans: dto.nb_fan,
  };
}

function mapAlbum(dto: DeezerAlbumDto): AlbumSummary {
  return {
    id: String(dto.id),
    title: dto.title || "Untitled Album",
    artist: dto.artist?.name || "Unknown Artist",
    artistId: dto.artist?.id ? String(dto.artist.id) : undefined,
    coverUrl: dto.cover_big || dto.cover_xl || dto.cover_medium,
    releaseDate: dto.release_date,
    recordType: dto.record_type,
  };
}

function matchesArtistName(trackArtist: string, targetArtist: string): boolean {
  const normTarget = targetArtist.toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, " ").replace(/\s+/g, " ").trim();
  const normTrack = trackArtist.toLowerCase().replace(/[^\p{L}\p{N}\s]+/gu, " ").replace(/\s+/g, " ").trim();
  if (!normTarget || !normTrack) return false;
  if (normTrack.includes(normTarget) || normTarget.includes(normTrack)) return true;
  const targetTokens = normTarget.split(" ").filter((t) => t.length >= 2);
  if (targetTokens.length === 0) return false;
  return targetTokens.every((tok) => normTrack.includes(tok));
}

export class DeezerProvider implements AudioProvider {
  readonly id = "deezer" as const;
  readonly name = "Deezer Catalog";

  private async fetchContributors(trackId: number): Promise<string[]> {
    const cached = readCache(CONTRIB_CACHE, trackId);
    if (cached) return cached;
    const data = await deezerFetch<{ contributors?: DeezerContributorDto[]; error?: { code?: number } }>(
      `https://api.deezer.com/track/${trackId}`,
      3000
    );
    if (!data) return [];
    const names = Array.from(
      new Set((data.contributors || []).map((c) => c.name?.trim() || "").filter(Boolean))
    );
    writeCache(CONTRIB_CACHE, trackId, names, 400);
    return names;
  }

  async getChart(limit = 20): Promise<Track[]> {
    const json = await deezerFetch<{ data?: DeezerTrackDto[]; error?: { code?: number } }>(
      `https://api.deezer.com/chart/0/tracks?limit=${limit}`,
      6000
    );
    return (json?.data || []).filter((d) => d.id && d.title).map((d) => mapDeezerTrack(d));
  }

  async searchArtists(query: string, limit = 8): Promise<ArtistSummary[]> {
    const ck = `art:${limit}:${query.toLowerCase().trim()}`;
    const hit = readCache(SEARCH_CACHE, ck) as ArtistSummary[] | null;
    if (hit) return hit;
    const json = await deezerFetch<{ data?: DeezerArtistDto[]; error?: { code?: number } }>(
      `https://api.deezer.com/search/artist?q=${encodeURIComponent(query)}&limit=${limit}&order=RANKING`,
      4500
    );
    const out = (json?.data || []).filter((a) => a.id && a.name).map(mapArtist);
    if (out.length > 0) writeCache(SEARCH_CACHE, ck, out, 250, SEARCH_CACHE_TTL);
    return out;
  }

  async searchAlbums(query: string, limit = 8): Promise<AlbumSummary[]> {
    const ck = `alb:${limit}:${query.toLowerCase().trim()}`;
    const hit = readCache(SEARCH_CACHE, ck) as AlbumSummary[] | null;
    if (hit) return hit;
    const json = await deezerFetch<{ data?: DeezerAlbumDto[]; error?: { code?: number } }>(
      `https://api.deezer.com/search/album?q=${encodeURIComponent(query)}&limit=${limit}&order=RANKING`,
      4500
    );
    const out = (json?.data || []).filter((a) => a.id && a.title).map(mapAlbum);
    if (out.length > 0) writeCache(SEARCH_CACHE, ck, out, 250, SEARCH_CACHE_TTL);
    return out;
  }

  async getArtistDetails(
    artistId: string,
    options?: { includeAlbums?: boolean }
  ): Promise<ArtistDetails | null> {
    const includeAlbums = options?.includeAlbums !== false;
    const cacheKey = `${artistId}:${includeAlbums ? "full" : "fast"}`;
    const cached = readCache(ARTIST_CACHE, cacheKey) || (includeAlbums ? null : readCache(ARTIST_CACHE, `${artistId}:full`));
    if (cached) return cached;

    const encId = encodeURIComponent(artistId);
    // Выполняем двумя небольшими парами с retry, чтобы не триггерить Deezer rate-limit
    const [info, topJson] = await Promise.all([
      deezerFetch<DeezerArtistDto & { error?: { code?: number } }>(`https://api.deezer.com/artist/${encId}`),
      deezerFetch<{ data?: DeezerTrackDto[]; error?: { code?: number } }>(
        `https://api.deezer.com/artist/${encId}/top?limit=20`
      ),
    ]);

    if (!info?.id) return null;

    const [albJson, relJson] = await Promise.all([
      deezerFetch<{ data?: DeezerAlbumDto[]; error?: { code?: number } }>(
        `https://api.deezer.com/artist/${encId}/albums?limit=30`
      ),
      deezerFetch<{ data?: DeezerArtistDto[]; error?: { code?: number } }>(
        `https://api.deezer.com/artist/${encId}/related?limit=10`
      ),
    ]);

    const topTracksRaw = (topJson?.data || []).filter((d) => d.id && d.title);
    const contribRes = await Promise.allSettled(
      topTracksRaw.slice(0, 4).map((d) => this.fetchContributors(d.id))
    );
    let topTracks = topTracksRaw.map((d, i) => {
      const cr = i < contribRes.length ? contribRes[i] : null;
      const contribs = cr && cr.status === "fulfilled" && cr.value.length > 0 ? cr.value : undefined;
      return mapDeezerTrack(d, contribs);
    });

    const albumsList = (albJson?.data || []).filter((a) => a.id && a.title).map(mapAlbum);
    const artistName = info.name || "Unknown Artist";
    const byId = new Set(topTracks.map((t) => t.id));
    const normTitleKey = (s: string) =>
      s
        .toLowerCase()
        .replace(/[\u00eb\u0451]/g, "е")
        .replace(/[\u00cb\u0401]/g, "е")
        .trim();
    const byTitle = new Set(topTracks.map((t) => normTitleKey(t.title)));

    const pushUnique = (list: Track[]) => {
      for (const t of list) {
        const tk = normTitleKey(t.title);
        if (byId.has(t.id) || byTitle.has(tk)) continue;
        byId.add(t.id);
        byTitle.add(tk);
        topTracks.push(t);
      }
    };

    // Deezer /artist/{id}/top часто отдаёт лишь 0–1 трек для RU-артистов (madk1d, урал гайсин) —
    // догружаем из RANKING-поиска И из всех альбомов/EP/синглов дискографии (например «саундклауд пак» -> say no mo!).
    if (topTracks.length < 10 && artistName !== "Unknown Artist") {
      const searched = await this.searchTracks(artistName, { limit: 24 });
      const extra = searched
        .filter((t) => matchesArtistName(t.artist, artistName))
        .sort((a, b) => (b.rawRank || 0) - (a.rawRank || 0));
      pushUnique(extra);
    }

    // Догружаем треки напрямую из альбомов и EP только для полной страницы артиста (или прямого поиска),
    // чтобы не тормозить подбор «Похожие» внутри быстрого поиска!
    if (includeAlbums) {
      const albumsToScan = albumsList
        .slice()
        .sort((a, b) => {
          const w = (rt?: string) => (rt === "album" ? 0 : rt === "ep" ? 1 : 2);
          return w(a.recordType) - w(b.recordType);
        })
        .slice(0, 12);

      for (let i = 0; i < albumsToScan.length && topTracks.length < 40; i += 3) {
        const batch = albumsToScan.slice(i, i + 3);
        const settled = await Promise.allSettled(batch.map((alb) => this.getAlbumDetails(alb.id)));
        for (const r of settled) {
          if (r.status === "fulfilled" && r.value) {
            pushUnique(r.value.tracks);
          }
        }
      }
    }

    topTracks = topTracks.slice(0, 40);

    const details: ArtistDetails = {
      id: String(info.id),
      name: artistName,
      pictureUrl: info.picture_xl || info.picture_big || info.picture_medium,
      fans: info.nb_fan,
      topTracks,
      albums: albumsList,
      related: (relJson?.data || []).filter((a) => a.id && a.name).map(mapArtist),
    };

    // Кешируем только полноценный ответ (с альбомами/треками)
    if (details.albums.length > 0 || details.topTracks.length > 1) {
      writeCache(ARTIST_CACHE, cacheKey, details);
    }
    return details;
  }

  async getAlbumDetails(albumId: string): Promise<AlbumDetails | null> {
    const cached = readCache(ALBUM_CACHE, albumId);
    if (cached) return cached;

    const alb = await deezerFetch<DeezerAlbumDto & { error?: { code?: number } }>(
      `https://api.deezer.com/album/${encodeURIComponent(albumId)}`
    );
    if (!alb?.id) return null;

    const coverUrl = alb.cover_big || alb.cover_xl || alb.cover_medium;
    const tracks = (alb.tracks?.data || [])
      .filter((d) => d.id && d.title)
      .map((d) => mapDeezerTrack(d, undefined, { id: alb.id, title: alb.title, coverUrl }));

    const details: AlbumDetails = {
      id: String(alb.id),
      title: alb.title || "Untitled Album",
      artist: alb.artist?.name || "Unknown Artist",
      artistId: alb.artist?.id ? String(alb.artist.id) : undefined,
      coverUrl,
      releaseDate: alb.release_date,
      genre: alb.genres?.data?.[0]?.name,
      tracks,
    };

    if (tracks.length > 0) writeCache(ALBUM_CACHE, albumId, details);
    return details;
  }

  async getArtistRadio(
    artistId: string,
    limit = 24,
    options?: { maxRelated?: number }
  ): Promise<Track[]> {
    const cached = readCache(RADIO_CACHE, artistId);
    if (cached && cached.length > 0) return cached.slice(0, limit);

    const details = await this.getArtistDetails(artistId, { includeAlbums: false });
    if (!details) return [];

    const buckets: Track[][] = [];
    if (details.topTracks.length > 0) buckets.push(details.topTracks.slice(0, 8));

    // Для похожих артистов берём /top параллельными пачками по 3 без лишних /track/{id} contributor-запросов
    const maxRel = Math.min(Math.max(options?.maxRelated ?? 6, 1), 6);
    const relatedSlice = details.related.slice(0, maxRel);
    for (let i = 0; i < relatedSlice.length; i += 3) {
      const batch = relatedSlice.slice(i, i + 3);
      const settled = await Promise.allSettled(
        batch.map(async (rel) => {
          const json = await deezerFetch<{ data?: DeezerTrackDto[]; error?: { code?: number } }>(
            `https://api.deezer.com/artist/${encodeURIComponent(rel.id)}/top?limit=6`,
            4000
          );
          let tracks = (json?.data || []).filter((d) => d.id && d.title).map((d) => mapDeezerTrack(d));
          if (tracks.length < 3 && rel.name) {
            const searched = await this.searchTracks(rel.name, { limit: 8 }, true);
            const existingIds = new Set(tracks.map((t) => t.id));
            const extra = searched
              .filter((t) => !existingIds.has(t.id) && matchesArtistName(t.artist, rel.name))
              .sort((a, b) => (b.rawRank || 0) - (a.rawRank || 0));
            tracks = [...tracks, ...extra].slice(0, 6);
          }
          return tracks;
        })
      );
      for (const r of settled) {
        if (r.status === "fulfilled" && r.value.length > 0) buckets.push(r.value);
      }
    }

    const out: Track[] = [];
    const seen = new Set<string>();
    const seenTitles = new Set<string>();
    let round = 0;
    let added = true;
    while (added && out.length < limit) {
      added = false;
      for (const b of buckets) {
        if (round < b.length) {
          const t = b[round];
          const titleKey = `${t.artist.split(",")[0].toLowerCase().trim()}::${t.title.toLowerCase().trim()}`;
          if (!seen.has(t.id) && !seenTitles.has(titleKey)) {
            seen.add(t.id);
            seenTitles.add(titleKey);
            out.push(t);
          }
          added = true;
          if (out.length >= limit) break;
        }
      }
      round++;
    }

    // Если радио всё ещё короткое — добираем треки из первых альбомов самого артиста
    if (out.length < Math.min(limit, 12) && details.albums.length > 0) {
      for (const alb of details.albums.slice(0, 2)) {
        const albDetails = await this.getAlbumDetails(alb.id);
        if (!albDetails) continue;
        for (const t of albDetails.tracks) {
          const titleKey = `${t.artist.split(",")[0].toLowerCase().trim()}::${t.title.toLowerCase().trim()}`;
          if (!seen.has(t.id) && !seenTitles.has(titleKey)) {
            seen.add(t.id);
            seenTitles.add(titleKey);
            out.push(t);
            if (out.length >= limit) break;
          }
        }
        if (out.length >= limit) break;
      }
    }

    if (out.length >= 6) writeCache(RADIO_CACHE, artistId, out);
    return out;
  }

  async searchTracks(
    query: string,
    options?: SearchOptions,
    skipContributors = false
  ): Promise<Track[]> {
    const limit = Math.min(options?.limit ?? 18, 25);
    const ck = `trk:${limit}:${skipContributors ? "nc" : "c"}:${query.toLowerCase().trim()}`;
    const hit = readCache(SEARCH_CACHE, ck) as Track[] | null;
    if (hit) return hit;

    const json = await deezerFetch<{ data?: DeezerTrackDto[]; error?: { code?: number } }>(
      `https://api.deezer.com/search?q=${encodeURIComponent(query)}&limit=${limit}&order=RANKING`,
      5500
    );
    const items = (json?.data || []).filter((d) => d.id && d.title);

    const contribMap = new Map<number, string[]>();
    if (!skipContributors) {
      // Обогащаем топ-4 результата соавторами (villian, madk1d / FORTUNA 812, madk1d) — без превышения лимита Deezer!
      const topIds = items.slice(0, 4).map((d) => d.id);
      const contribResults = await Promise.allSettled(
        topIds.map((id) => this.fetchContributors(id))
      );
      for (let i = 0; i < topIds.length; i++) {
        const r = contribResults[i];
        if (r.status === "fulfilled" && r.value.length > 0) {
          contribMap.set(topIds[i], r.value);
        }
      }
    }

    const out = items.map((item) => mapDeezerTrack(item, contribMap.get(item.id)));
    if (out.length > 0) writeCache(SEARCH_CACHE, ck, out, 250, SEARCH_CACHE_TTL);
    return out;
  }

  async getStreamUrl(track: Track): Promise<StreamResolution> {
    if (!track.previewUrl) throw new Error("Deezer previewUrl отсутствует");
    return {
      url: track.previewUrl,
      kind: "deezer-preview",
      mimeType: "audio/mpeg",
      isPreview: true,
      canAnalyzeCors: false,
    };
  }

  async getSimilar(track: Track, limit = 8): Promise<Track[]> {
    if (track.artistId) {
      const radio = await this.getArtistRadio(track.artistId, limit + 4);
      const filtered = radio.filter((t) => t.id !== track.id).slice(0, limit);
      if (filtered.length > 0) return filtered;
    }
    const found = await this.searchTracks(track.artist.split(",")[0] || track.artist, {
      limit: limit + 4,
    });
    return found.filter((t) => t.id !== track.id).slice(0, limit);
  }
}

export const deezerProvider = new DeezerProvider();
