import type { AudioProvider, SearchOptions } from "../types";
import type { StreamResolution, Track } from "../../types";
import { inferAudioFeatures } from "../features";

interface ArchiveDocDto {
  identifier?: string;
  title?: string;
  creator?: string | string[];
  downloads?: number;
}

interface ArchiveFileDto {
  name?: string;
  title?: string;
  creator?: string;
  length?: string;
  format?: string;
}

function parseLength(raw?: string): number {
  if (!raw) return 210;
  if (raw.includes(":")) {
    const parts = raw.split(":").map((n) => parseFloat(n));
    if (parts.length === 2 && parts.every(Number.isFinite)) return Math.round(parts[0] * 60 + parts[1]);
    if (parts.length === 3 && parts.every(Number.isFinite)) return Math.round(parts[0] * 3600 + parts[1] * 60 + parts[2]);
  }
  const num = parseFloat(raw);
  return Number.isFinite(num) && num > 10 ? Math.round(num) : 210;
}

const ARCHIVE_CURATED_ITEMS: Array<{ id: string; fallbackGenre: string }> = [
  { id: "Hiphop-Farwest_-_Headz_Of_Tomorrow", fallbackGenre: "Hip-Hop" },
  { id: "jamendo-001001", fallbackGenre: "Electronic" },
  { id: "DWK055", fallbackGenre: "Ambient" },
  { id: "mt028", fallbackGenre: "Electronic" },
];

const ARCHIVE_ITEM_CACHE = new Map<string, { tracks: Track[]; expiresAt: number }>();
const ITEM_TTL_MS = 30 * 60 * 1000;

/**
 * Бесплатный легальный каталог Internet Archive (archive.org).
 * Отдаёт ПОЛНЫЕ MP3-треки напрямую в браузер без API-ключа и без прокси.
 */
export class ArchiveOrgProvider implements AudioProvider {
  readonly id = "archive" as const;
  readonly name = "Internet Archive (полные MP3)";

  private async fetchItemTracks(
    identifier: string,
    fallbackArtist: string,
    fallbackGenre: string,
    maxPerItem = 2
  ): Promise<Track[]> {
    const cacheKey = `${identifier}:${maxPerItem}`;
    const cached = ARCHIVE_ITEM_CACHE.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.tracks;
    }

    try {
      const res = await fetch(`https://archive.org/metadata/${encodeURIComponent(identifier)}`, {
        signal: AbortSignal.timeout(5500),
        headers: { "User-Agent": "featMusic/2.0 (https://featmusic.local)" },
        cache: "no-store",
      });
      if (!res.ok) return [];
      const json = (await res.json()) as {
        metadata?: { title?: string; creator?: string | string[] };
        files?: ArchiveFileDto[];
      };

      const itemArtist = Array.isArray(json.metadata?.creator)
        ? json.metadata?.creator[0]
        : json.metadata?.creator || fallbackArtist;
      const albumTitle = json.metadata?.title || identifier;
      const coverUrl = `https://archive.org/services/img/${encodeURIComponent(identifier)}`;

      const mp3s = (json.files || []).filter((f) => {
        const name = (f.name || "").toLowerCase();
        if (!name.endsWith(".mp3")) return false;
        const len = parseLength(f.length);
        return len >= 75 && len <= 720;
      });

      const mapped = mp3s.slice(0, maxPerItem).map((f) => {
        const fileName = f.name || "track.mp3";
        const cleanTitle = (f.title || fileName.replace(/\.mp3$/i, "").replace(/^\d+[\s._-]+/, ""))
          .replace(/_/g, " ")
          .trim();
        const artist = f.creator || itemArtist || "Archive Artist";
        const id = `archive_${identifier}_${encodeURIComponent(fileName).slice(0, 32)}`;
        const features = inferAudioFeatures({
          id,
          title: cleanTitle,
          genre: fallbackGenre,
          tags: [fallbackGenre.toLowerCase(), "full"],
        });

        return {
          id,
          source: "archive" as const,
          sourceId: `${identifier}/${fileName}`,
          title: cleanTitle || albumTitle,
          artist,
          album: albumTitle,
          duration: parseLength(f.length),
          coverUrl,
          genre: fallbackGenre,
          tags: [fallbackGenre.toLowerCase(), "archive", "full"],
          bpm: features.bpm,
          energy: features.energy,
          valence: features.valence,
          instrumentalness: features.instrumentalness,
          streamUrl: `https://archive.org/download/${encodeURIComponent(identifier)}/${fileName
            .split("/")
            .map(encodeURIComponent)
            .join("/")}`,
          isFullStream: true,
          popularity: 0.45,
        };
      });
      if (mapped.length > 0) {
        if (ARCHIVE_ITEM_CACHE.size >= 80) {
          const oldest = ARCHIVE_ITEM_CACHE.keys().next().value;
          if (oldest !== undefined) ARCHIVE_ITEM_CACHE.delete(oldest);
        }
        ARCHIVE_ITEM_CACHE.set(cacheKey, { tracks: mapped, expiresAt: Date.now() + ITEM_TTL_MS });
      }
      return mapped;
    } catch {
      return [];
    }
  }

  async getFeaturedFullTracks(limit = 12): Promise<Track[]> {
    const jobs = ARCHIVE_CURATED_ITEMS.map((item) =>
      this.fetchItemTracks(item.id, "Archive Artist", item.fallbackGenre, 3)
    );
    const settled = await Promise.allSettled(jobs);
    const out: Track[] = [];
    for (const r of settled) {
      if (r.status === "fulfilled") out.push(...r.value);
    }
    return out.slice(0, limit);
  }

  async searchTracks(query: string, options?: SearchOptions): Promise<Track[]> {
    const limit = Math.min(options?.limit ?? 8, 12);
    const clean = query.replace(/[^\p{L}\p{N}\s-]+/gu, " ").trim();
    if (!clean) return this.getFeaturedFullTracks(limit);

    try {
      const lucene = `mediatype:audio AND (${clean}) AND format:"VBR MP3" AND downloads:[10 TO 500000]`;
      const url =
        `https://archive.org/advancedsearch.php?q=${encodeURIComponent(lucene)}` +
        `&fl[]=identifier,title,creator,downloads&sort[]=downloads+desc&rows=5&output=json`;

      const res = await fetch(url, {
        signal: AbortSignal.timeout(5500),
        headers: { "User-Agent": "featMusic/2.0 (https://featmusic.local)" },
        cache: "no-store",
      });
      if (!res.ok) return [];
      const json = (await res.json()) as { response?: { docs?: ArchiveDocDto[] } };
      const docs = (json.response?.docs || []).filter((d) => d.identifier);
      if (docs.length === 0) return [];

      const jobs = docs.slice(0, 4).map((d) => {
        const artist = Array.isArray(d.creator) ? d.creator[0] : d.creator || "Archive Artist";
        return this.fetchItemTracks(d.identifier!, artist, "Open Audio", 2);
      });
      const settled = await Promise.allSettled(jobs);
      const tracks: Track[] = [];
      for (const r of settled) {
        if (r.status === "fulfilled") tracks.push(...r.value);
      }
      return tracks.slice(0, limit);
    } catch {
      return [];
    }
  }

  async getStreamUrl(track: Track): Promise<StreamResolution> {
    if (!track.streamUrl) throw new Error("Archive.org streamUrl отсутствует");
    return {
      url: track.streamUrl,
      kind: "archive",
      mimeType: "audio/mpeg",
      isPreview: false,
      canAnalyzeCors: false,
    };
  }

  async getSimilar(track: Track, limit = 6): Promise<Track[]> {
    return this.searchTracks(track.genre || track.artist, { limit });
  }
}

export const archiveProvider = new ArchiveOrgProvider();
