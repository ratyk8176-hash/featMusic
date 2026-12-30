import { NextRequest, NextResponse } from "next/server";
import { parseLrc } from "@/lib/lrc";
import { normalizeText } from "@/lib/utils";
import type { LyricsResult } from "@/lib/types";

export const dynamic = "force-dynamic";

const LRCLIB_HEADERS = {
  "User-Agent": "featMusic/1.0.0 (https://github.com/ratyk8176-hash/featMusic)",
  Accept: "application/json",
};

const LYRICS_CACHE = new Map<string, { value: LyricsResult; expiresAt: number }>();
const LYRICS_CACHE_MAX = 220;
const HIT_TTL = 12 * 60 * 60 * 1000;
const MISS_TTL = 20 * 1000;

interface LrcLibItem {
  id?: number;
  trackName?: string;
  artistName?: string;
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  duration?: number;
}

interface MegalobizResultItem {
  id?: number;
  title?: string;
  artist?: string;
  duration?: number;
  lrc_url?: string;
}

function writeLyricsCache(key: string, value: LyricsResult): void {
  if (LYRICS_CACHE.size >= LYRICS_CACHE_MAX) {
    const first = LYRICS_CACHE.keys().next().value;
    if (first !== undefined) LYRICS_CACHE.delete(first);
  }
  LYRICS_CACHE.set(key, {
    value,
    expiresAt: Date.now() + (value.source !== "none" ? HIT_TTL : MISS_TTL),
  });
}

function stripParens(s: string): string {
  return s.replace(/\([^)]*\)/g, " ").replace(/\[[^\]]*\]/g, " ").replace(/\s+/g, " ").trim();
}

function scorePair(
  candTitle: string,
  candArtist: string,
  candDuration: number | undefined,
  hasSynced: boolean,
  hasPlain: boolean,
  targetArtist: string,
  targetTitle: string,
  duration: number
): number {
  const normTargetTitle = normalizeText(stripParens(targetTitle));
  const normCandTitle = normalizeText(stripParens(candTitle));
  if (!normTargetTitle || !normCandTitle) return -1;

  let score = 0;
  if (normCandTitle === normTargetTitle) score += 2.6;
  else if (
    normTargetTitle.length >= 3 &&
    normCandTitle.length >= 3 &&
    (normCandTitle.includes(normTargetTitle) || normTargetTitle.includes(normCandTitle))
  ) {
    score += 1.05;
  } else {
    return -1;
  }

  const artistTokens = normalizeText(targetArtist)
    .split(" ")
    .filter((w) => w.length >= 2 && !["feat", "ft", "and", "the", "и"].includes(w));
  const normCandArtist = normalizeText(candArtist);
  if (artistTokens.length > 0) {
    if (!normCandArtist) {
      if (
        normCandTitle === normTargetTitle &&
        duration > 20 &&
        typeof candDuration === "number" &&
        Math.abs(candDuration - duration) <= 3.5
      ) {
        score += 0.9;
      } else {
        return -0.5;
      }
    } else {
      const candWords = new Set(normCandArtist.split(" ").filter(Boolean));
      let hits = 0;
      for (const tok of artistTokens) {
        if (candWords.has(tok) || (tok.length >= 4 && normCandArtist.includes(tok))) hits++;
      }
      if (hits === 0) return -0.5;
      score += (hits / artistTokens.length) * 2.2;
    }
  }

  if (duration > 20 && typeof candDuration === "number" && candDuration > 20) {
    const diff = Math.abs(candDuration - duration);
    if (diff <= 2) score += 1.4;
    else if (diff <= 5) score += 0.9;
    else if (diff <= 12) score += 0.35;
    else if (diff > 30) score -= 1.5;
  }

  if (hasSynced) score += 0.5;
  else if (hasPlain) score += 0.1;

  return score;
}

function scoreLyricsItem(
  item: LrcLibItem,
  targetArtist: string,
  targetTitle: string,
  duration: number
): { score: number; swapped: boolean } {
  const hasSynced = Boolean(item.syncedLyrics && item.syncedLyrics.length > 10);
  const hasPlain = Boolean(item.plainLyrics && item.plainLyrics.trim().length > 10);
  const straight = scorePair(
    item.trackName || "",
    item.artistName || "",
    item.duration,
    hasSynced,
    hasPlain,
    targetArtist,
    targetTitle,
    duration
  );
  const swapped = scorePair(
    item.artistName || "",
    item.trackName || "",
    item.duration,
    hasSynced,
    hasPlain,
    targetArtist,
    targetTitle,
    duration
  );
  if (swapped > straight + 0.1) return { score: swapped - 0.15, swapped: true };
  return { score: straight, swapped: false };
}

function pickBest(
  items: LrcLibItem[],
  source: "lrclib" | "karalyr",
  targetArtist: string,
  targetTitle: string,
  duration: number
): LyricsResult | null {
  const scored = items
    .filter(
      (it) =>
        (it.syncedLyrics && it.syncedLyrics.length > 10) ||
        (it.plainLyrics && it.plainLyrics.trim().length > 10)
    )
    .map((it) => {
      const { score, swapped } = scoreLyricsItem(it, targetArtist, targetTitle, duration);
      return { it, score, swapped };
    })
    .filter((x) => x.score >= 1.65)
    .sort((a, b) => b.score - a.score);

  if (scored.length === 0) return null;
  const best = scored[0];
  return {
    synced: parseLrc(best.it.syncedLyrics),
    plain: best.it.plainLyrics?.trim() || null,
    source,
    trackName: best.swapped ? best.it.artistName : best.it.trackName,
    artistName: best.swapped ? best.it.trackName : best.it.artistName,
    duration: typeof best.it.duration === "number" ? Math.round(best.it.duration) : undefined,
  };
}

async function fetchLrcLibGet(
  baseUrl: string,
  source: "lrclib" | "karalyr",
  artist: string,
  targetArtistFull: string,
  title: string,
  duration: number,
  timeoutMs: number,
  includeDuration = false
): Promise<LyricsResult | null> {
  if (!artist) return null;
  try {
    const getParams = new URLSearchParams({ track_name: title, artist_name: artist });
    // Без duration /api/get бьёт напрямую в SQLite-индекс LRCLIB (~200–480 мс) и не теряет треки из-за расхождения на 1–2с
    if (includeDuration && duration > 15) getParams.set("duration", String(Math.round(duration)));
    const res = await fetch(`${baseUrl}/get?${getParams.toString()}`, {
      headers: LRCLIB_HEADERS,
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const item = (await res.json()) as LrcLibItem;
    return item ? pickBest([item], source, targetArtistFull, title, duration) : null;
  } catch {
    return null;
  }
}

async function fetchLrcLibSearch(
  baseUrl: string,
  source: "lrclib" | "karalyr",
  artist: string,
  targetArtistFull: string,
  title: string,
  duration: number,
  timeoutMs: number
): Promise<LyricsResult | null> {
  try {
    const q = `${artist} ${title}`.trim();
    const res = await fetch(`${baseUrl}/search?q=${encodeURIComponent(q)}`, {
      headers: LRCLIB_HEADERS,
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
    if (!res.ok) return null;
    const list = (await res.json()) as LrcLibItem[];
    return Array.isArray(list) ? pickBest(list.slice(0, 10), source, targetArtistFull, title, duration) : null;
  } catch {
    return null;
  }
}

async function fetchOvh(artist: string, title: string, timeoutMs = 3400): Promise<LyricsResult | null> {
  if (!artist || !title) return null;
  try {
    const res = await fetch(
      `https://api.lyrics.ovh/v1/${encodeURIComponent(artist)}/${encodeURIComponent(title)}`,
      { signal: AbortSignal.timeout(timeoutMs), cache: "no-store" }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as { lyrics?: string };
    const plain = (json?.lyrics || "").trim();
    if (plain.length < 30) return null;
    return {
      synced: [],
      plain,
      source: "ovh",
      trackName: title,
      artistName: artist,
    };
  } catch {
    return null;
  }
}

async function fetchMegalobiz(artist: string, title: string, duration: number): Promise<LyricsResult | null> {
  try {
    const q = `${artist} ${title}`.trim();
    const res = await fetch(
      `https://api.megalobiz.com/api/public/v1/search?q=${encodeURIComponent(q)}&limit=5`,
      { signal: AbortSignal.timeout(3000), cache: "no-store" }
    );
    if (!res.ok) return null;
    const json = (await res.json()) as { results?: MegalobizResultItem[] };
    const items = Array.isArray(json?.results) ? json.results : [];
    const scored = items
      .filter((it) => typeof it.lrc_url === "string" && it.lrc_url.startsWith("https://api.megalobiz.com/"))
      .map((it) => ({
        it,
        score: scorePair(it.title || "", it.artist || "", it.duration, true, false, artist, title, duration),
      }))
      .filter((x) => x.score >= 2.6)
      .sort((a, b) => b.score - a.score);

    const best = scored[0]?.it;
    if (!best?.lrc_url) return null;

    const lrcRes = await fetch(best.lrc_url, {
      signal: AbortSignal.timeout(2600),
      cache: "no-store",
    });
    if (!lrcRes.ok) return null;
    const lrcText = await lrcRes.text();
    const synced = parseLrc(lrcText);
    if (synced.length < 3) return null;
    return {
      synced,
      plain: synced.map((l) => l.text).join("\n"),
      source: "megalobiz",
      trackName: best.title || title,
      artistName: best.artist || artist,
      duration: typeof best.duration === "number" ? Math.round(best.duration) : undefined,
    };
  } catch {
    return null;
  }
}

/**
 * Гонка провайдеров: возвращаем ПЕРВЫЙ найденный СИНХРОННЫЙ текст мгновенно,
 * не дожидаясь медленных источников (ускорение с 6–15с до 0.2–2.2с!).
 */
function raceFastestSynced(
  jobs: Array<Promise<LyricsResult | null>>,
  softDeadlineMs = 4500
): Promise<{
  synced: LyricsResult | null;
  bestPlain: LyricsResult | null;
}> {
  return new Promise((resolve) => {
    let remaining = jobs.length;
    let settled = false;
    let bestPlain: LyricsResult | null = null;
    const finish = (synced: LyricsResult | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ synced, bestPlain: synced || bestPlain });
    };

    if (remaining === 0) {
      resolve({ synced: null, bestPlain: null });
      return;
    }

    const timer = setTimeout(() => finish(null), softDeadlineMs);

    for (const job of jobs) {
      job
        .then((res) => {
          if (settled) return;
          if (res && res.synced.length > 0) {
            finish(res);
            return;
          }
          if (res && res.plain && !bestPlain) {
            bestPlain = res;
          }
        })
        .catch(() => {})
        .finally(() => {
          remaining--;
          if (!settled && remaining <= 0) {
            finish(null);
          }
        });
    }
  });
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const titleRaw = (searchParams.get("title")?.trim() || "").slice(0, 200);
  const artistRaw = (searchParams.get("artist")?.trim() || "").slice(0, 200);
  const rawDur = Number(searchParams.get("duration") || 0);
  const duration = Number.isFinite(rawDur) ? rawDur : 0;

  if (!titleRaw) {
    return NextResponse.json<LyricsResult>({ synced: [], plain: null, source: "none" });
  }

  const titleClean = stripParens(titleRaw) || titleRaw;
  const cacheKey = `${artistRaw.toLowerCase()}::${titleClean.toLowerCase()}::${Math.round(duration / 3)}`;
  const cached = LYRICS_CACHE.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return NextResponse.json(cached.value);
  }

  const artistParts = Array.from(
    new Set(
      artistRaw
        .split(/\s*(?:,|&|\bfeat\.?|\bft\.?)\s*/i)
        .map((s) => s.trim())
        .filter((s) => s.length >= 2)
    )
  ).slice(0, 3);
  const leadArtist = artistParts[0] || artistRaw;
  const secondArtist = artistParts[1] || "";

  const artistNoSpace = artistRaw.replace(/\s*,\s*/g, ",");
  const artistCandidates = Array.from(
    new Set([leadArtist, artistNoSpace, artistRaw, secondArtist].map((s) => s.trim()).filter((s) => s.length >= 2))
  );

  // Двухэтапная стратегия без само-троттлинга LRCLIB:
  // Этап 1 (обычно 200–500 мс): прямой индекс /api/get БЕЗ duration (lead + точный фит без пробелов "FORTUNA 812,elox1m") + OVH.
  const tier1Jobs: Array<Promise<LyricsResult | null>> = [
    fetchLrcLibGet("https://lrclib.net/api", "lrclib", leadArtist, artistRaw, titleClean, duration, 3600, false),
    fetchOvh(leadArtist, titleClean, 2800),
  ];
  if (artistNoSpace && artistNoSpace !== leadArtist) {
    tier1Jobs.push(
      fetchLrcLibGet("https://lrclib.net/api", "lrclib", artistNoSpace, artistRaw, titleClean, duration, 3600, false)
    );
  }
  if (secondArtist && secondArtist !== leadArtist && secondArtist !== artistNoSpace) {
    tier1Jobs.push(
      fetchLrcLibGet("https://lrclib.net/api", "lrclib", secondArtist, artistRaw, titleClean, duration, 3600, false)
    );
  }
  const tier1 = await raceFastestSynced(tier1Jobs, 3800);
  if (tier1.synced) {
    writeLyricsCache(cacheKey, tier1.synced);
    return NextResponse.json<LyricsResult>(tier1.synced);
  }

  // Этап 2 (только если /api/get не дал synced): короткий дедлайн, чтобы НИКОГДА не вешать UI на 12с!
  const tier2Timeout = tier1.bestPlain ? 2400 : 3800;
  const tier2Jobs: Array<Promise<LyricsResult | null>> = [
    fetchLrcLibSearch("https://lrclib.net/api", "lrclib", leadArtist, artistRaw, titleClean, duration, tier2Timeout),
    fetchMegalobiz(leadArtist, titleClean, duration),
  ];
  if (artistCandidates.length > 1 && secondArtist) {
    tier2Jobs.push(
      fetchLrcLibSearch("https://lrclib.net/api", "lrclib", secondArtist, artistRaw, titleClean, duration, tier2Timeout),
      fetchOvh(secondArtist, titleClean, 2400)
    );
  }
  const tier2 = await raceFastestSynced(tier2Jobs, tier2Timeout + 200);
  const result: LyricsResult =
    tier2.synced ||
    tier1.bestPlain ||
    tier2.bestPlain || { synced: [], plain: null, source: "none" };
  writeLyricsCache(cacheKey, result);
  return NextResponse.json<LyricsResult>(result);
}
