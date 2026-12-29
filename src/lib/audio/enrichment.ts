import { readServerConfig } from "../server-config";

const MB_USER_AGENT = "featMusic/2.0 (https://featmusic.local; local-pwa)";

let lastMbCallAt = 0;
let mbChain: Promise<void> = Promise.resolve();

function throttleMusicBrainz(): Promise<void> {
  const next = mbChain.then(async () => {
    const elapsed = Date.now() - lastMbCallAt;
    if (elapsed < 1050) {
      await new Promise((resolve) => setTimeout(resolve, 1050 - elapsed));
    }
    lastMbCallAt = Date.now();
  });
  mbChain = next.catch(() => {});
  return next;
}

export interface SimilarSeed {
  artist: string;
  title: string;
  tags: string[];
}

interface MbRecordingDto {
  title?: string;
  tags?: Array<{ name?: string; count?: number }>;
  "artist-credit"?: Array<{ name?: string }>;
}

/**
 * Получает теги настроения и похожие записи из MusicBrainz (без ключа, лимит ~1 req/s).
 */
export async function fetchMusicBrainzTagsAndSeeds(
  artist: string,
  title: string
): Promise<{ tags: string[]; seeds: SimilarSeed[] }> {
  try {
    await throttleMusicBrainz();
    const query = `recording:"${title.replace(/"/g, "")}" AND artist:"${artist.replace(/"/g, "")}"`;
    const url = `https://musicbrainz.org/ws/2/recording/?query=${encodeURIComponent(query)}&fmt=json&limit=5`;

    const res = await fetch(url, {
      headers: {
        "User-Agent": MB_USER_AGENT,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(6500),
      cache: "no-store",
    });
    if (!res.ok) return { tags: [], seeds: [] };

    const json = (await res.json()) as { recordings?: MbRecordingDto[] };
    const recordings = json.recordings || [];

    const tagCounts = new Map<string, number>();
    for (const rec of recordings) {
      for (const t of rec.tags || []) {
        if (!t.name) continue;
        const name = t.name.toLowerCase().trim();
        tagCounts.set(name, (tagCounts.get(name) || 0) + (t.count || 1));
      }
    }

    const topTags = Array.from(tagCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([name]) => name)
      .slice(0, 6);

    if (topTags.length === 0) return { tags: [], seeds: [] };

    await throttleMusicBrainz();
    const tagQuery = `tag:"${topTags[0].replace(/"/g, "")}"`;
    const simUrl = `https://musicbrainz.org/ws/2/recording/?query=${encodeURIComponent(tagQuery)}&fmt=json&limit=8`;
    const simRes = await fetch(simUrl, {
      headers: {
        "User-Agent": MB_USER_AGENT,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(6500),
      cache: "no-store",
    });

    if (!simRes.ok) return { tags: topTags, seeds: [] };
    const simJson = (await simRes.json()) as { recordings?: MbRecordingDto[] };
    const seeds: SimilarSeed[] = (simJson.recordings || [])
      .map((rec) => ({
        artist: rec["artist-credit"]?.[0]?.name || "",
        title: rec.title || "",
        tags: (rec.tags || []).map((t) => t.name || "").filter(Boolean).slice(0, 3),
      }))
      .filter(
        (s) =>
          s.artist &&
          s.title &&
          !(s.artist.toLowerCase() === artist.toLowerCase() && s.title.toLowerCase() === title.toLowerCase())
      )
      .slice(0, 6);

    return { tags: topTags, seeds };
  } catch {
    return { tags: [], seeds: [] };
  }
}

/**
 * Опциональное обогащение Last.fm (track.getSimilar + track.getTopTags), если задан LASTFM_API_KEY.
 */
export async function fetchLastFmSimilar(
  artist: string,
  title: string,
  limit = 6
): Promise<{ tags: string[]; seeds: SimilarSeed[] }> {
  const apiKey = readServerConfig().lastfmApiKey || undefined;
  if (!apiKey) return { tags: [], seeds: [] };

  try {
    const simUrl =
      `https://ws.audioscrobbler.com/2.0/?method=track.getsimilar&artist=${encodeURIComponent(artist)}` +
      `&track=${encodeURIComponent(title)}&limit=${limit}&api_key=${encodeURIComponent(apiKey)}&format=json`;
    const tagUrl =
      `https://ws.audioscrobbler.com/2.0/?method=track.gettoptags&artist=${encodeURIComponent(artist)}` +
      `&track=${encodeURIComponent(title)}&api_key=${encodeURIComponent(apiKey)}&format=json`;

    const [simRes, tagRes] = await Promise.all([
      fetch(simUrl, { signal: AbortSignal.timeout(5500), cache: "no-store" }),
      fetch(tagUrl, { signal: AbortSignal.timeout(5500), cache: "no-store" }),
    ]);

    const seeds: SimilarSeed[] = [];
    if (simRes.ok) {
      const simJson = (await simRes.json()) as {
        similartracks?: { track?: Array<{ name?: string; artist?: { name?: string } }> };
      };
      for (const item of simJson.similartracks?.track || []) {
        if (item.name && item.artist?.name) {
          seeds.push({ artist: item.artist.name, title: item.name, tags: [] });
        }
      }
    }

    const tags: string[] = [];
    if (tagRes.ok) {
      const tagJson = (await tagRes.json()) as {
        toptags?: { tag?: Array<{ name?: string }> };
      };
      for (const t of tagJson.toptags?.tag || []) {
        if (t.name) tags.push(t.name.toLowerCase());
      }
    }

    return { tags: tags.slice(0, 6), seeds: seeds.slice(0, limit) };
  } catch {
    return { tags: [], seeds: [] };
  }
}
