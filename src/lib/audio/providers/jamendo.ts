import type { AudioProvider, SearchOptions } from "../types";
import type { StreamResolution, Track } from "../../types";
import { inferAudioFeatures } from "../features";
import { readServerConfig } from "../../server-config";

interface JamendoTrackDto {
  id: string;
  name: string;
  artist_name: string;
  album_name?: string;
  duration?: number;
  image?: string;
  album_image?: string;
  audio?: string;
  audiodownload_allowed?: boolean;
  musicinfo?: {
    vocalinstrumental?: "vocal" | "instrumental";
    tags?: {
      genres?: string[];
      vartags?: string[];
    };
  };
}

export class JamendoProvider implements AudioProvider {
  readonly id = "jamendo" as const;
  readonly name = "Jamendo CC Catalog";

  private getClientId(): string | undefined {
    return readServerConfig().jamendoClientId || undefined;
  }

  async searchTracks(query: string, options?: SearchOptions): Promise<Track[]> {
    const clientId = this.getClientId();
    if (!clientId) return [];

    const limit = Math.min(options?.limit ?? 12, 25);
    const url =
      `https://api.jamendo.com/v3.0/tracks/?client_id=${encodeURIComponent(clientId)}` +
      `&format=json&limit=${limit}&audioformat=mp32&include=musicinfo&search=${encodeURIComponent(query)}`;

    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(7000),
        cache: "no-store",
      });
      if (!res.ok) return [];
      const json = (await res.json()) as { results?: JamendoTrackDto[] };
      const list = json.results || [];

      return list
        .filter((item) => item.id && item.audio)
        .map((item) => {
          const tags = [
            ...(item.musicinfo?.tags?.genres || []),
            ...(item.musicinfo?.tags?.vartags || []),
          ].slice(0, 6);

          const features = inferAudioFeatures({
            id: `jamendo_${item.id}`,
            title: item.name,
            genre: tags[0],
            tags,
          });

          const vocalMode = item.musicinfo?.vocalinstrumental;
          const instrumentalness =
            vocalMode === "instrumental"
              ? Math.max(features.instrumentalness, 0.88)
              : vocalMode === "vocal"
              ? Math.min(features.instrumentalness, 0.25)
              : features.instrumentalness;

          return {
            id: `jamendo_${item.id}`,
            source: "jamendo" as const,
            sourceId: item.id,
            title: item.name,
            artist: item.artist_name || "Jamendo Artist",
            album: item.album_name,
            duration: item.duration || 180,
            coverUrl: item.image || item.album_image,
            genre: tags[0],
            tags,
            bpm: features.bpm,
            energy: features.energy,
            valence: features.valence,
            instrumentalness,
            streamUrl: item.audio,
            isFullStream: true,
            popularity: 0.35,
          };
        });
    } catch {
      return [];
    }
  }

  async getStreamUrl(track: Track): Promise<StreamResolution> {
    if (!track.streamUrl) throw new Error("Jamendo streamUrl отсутствует");
    return {
      url: track.streamUrl,
      kind: "jamendo",
      mimeType: "audio/mpeg",
      isPreview: false,
      canAnalyzeCors: true,
    };
  }

  async getSimilar(track: Track, limit = 8): Promise<Track[]> {
    const query = track.tags[0] || track.genre || track.artist;
    const found = await this.searchTracks(query, { limit: limit + 4 });
    return found.filter((t) => t.id !== track.id).slice(0, limit);
  }
}
