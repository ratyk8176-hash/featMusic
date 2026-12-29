import type { AudioProvider, SearchOptions } from "../types";
import type { StreamResolution, Track } from "../../types";
import { inferAudioFeatures } from "../features";
import { clamp, round2 } from "../../utils";

interface AudiusTrackDto {
  id: string;
  title: string;
  duration?: number;
  genre?: string;
  mood?: string;
  tags?: string;
  bpm?: number;
  play_count?: number;
  favorite_count?: number;
  user?: {
    name?: string;
    handle?: string;
  };
  artwork?: {
    "150x150"?: string;
    "480x480"?: string;
    "1000x1000"?: string;
  };
}

const AUDIUS_BASE = "https://api.audius.co/v1";
const APP_NAME = "featMusic";
let audiusCooldownUntil = 0;

function mapAudiusTrack(dto: AudiusTrackDto): Track {
  const tags = [
    dto.genre,
    dto.mood,
    ...(dto.tags ? dto.tags.split(",").map((s) => s.trim()) : []),
  ]
    .filter((t): t is string => Boolean(t && t.length > 1))
    .slice(0, 6);

  const plays = typeof dto.play_count === "number" ? dto.play_count : 0;
  const popularity = round2(clamp(Math.log10(plays + 10) / 6.2, 0.05, 0.98));

  const features = inferAudioFeatures({
    id: `audius_${dto.id}`,
    title: dto.title || "Untitled",
    genre: dto.genre,
    mood: dto.mood,
    tags,
    explicitBpm: dto.bpm,
  });

  return {
    id: `audius_${dto.id}`,
    source: "audius",
    sourceId: dto.id,
    title: dto.title || "Untitled",
    artist: dto.user?.name || dto.user?.handle || "Audius Artist",
    duration: typeof dto.duration === "number" && dto.duration > 0 ? dto.duration : 180,
    coverUrl:
      dto.artwork?.["480x480"] ||
      dto.artwork?.["1000x1000"] ||
      dto.artwork?.["150x150"],
    genre: dto.genre,
    tags,
    bpm: features.bpm,
    energy: features.energy,
    valence: features.valence,
    instrumentalness: features.instrumentalness,
    streamUrl: `${AUDIUS_BASE}/tracks/${encodeURIComponent(dto.id)}/stream?app_name=${APP_NAME}`,
    isFullStream: true,
    popularity,
  };
}

export class AudiusProvider implements AudioProvider {
  readonly id = "audius" as const;
  readonly name = "Audius Open Catalog";

  async searchTracks(query: string, options?: SearchOptions): Promise<Track[]> {
    if (audiusCooldownUntil > Date.now()) return [];
    const limit = options?.limit ?? 14;
    const url = `${AUDIUS_BASE}/tracks/search?query=${encodeURIComponent(query)}&limit=${limit}&app_name=${APP_NAME}`;

    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(4500),
        headers: { Accept: "application/json" },
        cache: "no-store",
      });
      if (!res.ok) {
        if (res.status === 403 || res.status === 429 || res.status >= 500) {
          audiusCooldownUntil = Date.now() + 60_000;
        }
        return [];
      }
      audiusCooldownUntil = 0;
      const json = (await res.json()) as { data?: AudiusTrackDto[] };
      const list = Array.isArray(json.data) ? json.data : [];
      const mapped = list
        .filter((item) => item?.id && item?.title && (item.duration || 0) >= 35)
        .map(mapAudiusTrack);

      return options?.obscureOnly ? mapped.filter((t) => (t.popularity ?? 1) < 0.55) : mapped;
    } catch {
      audiusCooldownUntil = Date.now() + 30_000;
      return [];
    }
  }

  async getStreamUrl(track: Track): Promise<StreamResolution> {
    return {
      url:
        track.streamUrl ||
        `${AUDIUS_BASE}/tracks/${encodeURIComponent(track.sourceId)}/stream?app_name=${APP_NAME}`,
      kind: "audius",
      mimeType: "audio/mpeg",
      isPreview: false,
      canAnalyzeCors: false,
    };
  }

  async getSimilar(track: Track, limit = 8): Promise<Track[]> {
    const seed = track.genre || track.tags[0] || track.artist;
    const results = await this.searchTracks(seed, { limit: limit + 4 });
    return results.filter((t) => t.id !== track.id).slice(0, limit);
  }
}
