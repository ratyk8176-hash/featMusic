import type { AudioProvider, SearchOptions } from "../types";
import type { LocalAudioRecord, StreamResolution, Track } from "../../types";
import { getLocalAudio, listLocalAudio } from "../../db";
import { normalizeText } from "../../utils";

const objectUrlCache = new Map<string, string>();
const coverUrlCache = new Map<string, string>();

export function getCoverObjectUrl(record: LocalAudioRecord): string | undefined {
  if (!record.coverBlob) return undefined;
  const cached = coverUrlCache.get(record.id);
  if (cached) return cached;
  const url = URL.createObjectURL(record.coverBlob);
  coverUrlCache.set(record.id, url);
  return url;
}

export function revokeLocalUrls(id: string): void {
  const audioUrl = objectUrlCache.get(id);
  if (audioUrl) {
    URL.revokeObjectURL(audioUrl);
    objectUrlCache.delete(id);
  }
  const coverUrl = coverUrlCache.get(id);
  if (coverUrl) {
    URL.revokeObjectURL(coverUrl);
    coverUrlCache.delete(id);
  }
}

export class LocalLibraryProvider implements AudioProvider {
  readonly id = "local" as const;
  readonly name = "Локальная медиатека (IndexedDB)";

  async getAllTracks(): Promise<Track[]> {
    const records = await listLocalAudio();
    return records.map((rec) => ({
      ...rec.track,
      coverUrl: getCoverObjectUrl(rec) || rec.track.coverUrl,
      hasFullLocalBlob: true,
    }));
  }

  async searchTracks(query: string, options?: SearchOptions): Promise<Track[]> {
    const all = await this.getAllTracks();
    const q = normalizeText(query);
    if (!q) return all.slice(0, options?.limit ?? 50);
    const terms = q.split(" ").filter(Boolean);
    return all
      .filter((track) => {
        const hay = normalizeText(`${track.title} ${track.artist} ${track.album || ""} ${track.genre || ""} ${track.tags.join(" ")}`);
        return terms.some((t) => hay.includes(t));
      })
      .slice(0, options?.limit ?? 20);
  }

  async getStreamUrl(track: Track): Promise<StreamResolution> {
    const cached = objectUrlCache.get(track.id);
    if (cached) {
      return {
        url: cached,
        kind: "local",
        isPreview: false,
        canAnalyzeCors: true,
      };
    }

    const record = await getLocalAudio(track.id);
    if (!record) {
      throw new Error("Локальный файл не найден в IndexedDB");
    }

    const url = URL.createObjectURL(record.blob);
    objectUrlCache.set(track.id, url);
    return {
      url,
      kind: "local",
      mimeType: record.mimeType,
      isPreview: false,
      canAnalyzeCors: true,
    };
  }

  async getSimilar(track: Track, limit = 6): Promise<Track[]> {
    const all = await this.getAllTracks();
    return all
      .filter((t) => t.id !== track.id)
      .sort((a, b) => {
        const da = Math.abs(a.energy - track.energy) + Math.abs(a.valence - track.valence);
        const db = Math.abs(b.energy - track.energy) + Math.abs(b.valence - track.valence);
        return da - db;
      })
      .slice(0, limit);
  }
}

export const localProvider = new LocalLibraryProvider();
