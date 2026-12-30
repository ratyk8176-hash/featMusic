import { expandSearchQueries } from "../../search-normalize";
import { inferAudioFeatures } from "../features";
import type { Track } from "../../types";
import { normalizeText } from "../../utils";

export interface MuzofondCandidate {
  id: string;
  artist: string;
  title: string;
  url: string;
  duration: number;
}

const DERIVATIVE_REGEX =
  /(?<![\p{L}\p{N}])(?:slowed|reverb|sped up|speed up|nightcore|8d|karaoke|tribute|cover|instrumental|acoustic version|remix|flip|mashup|snippet|bass boosted|сниппет|ремикс|минус|караоке|кавер|бассбуст)(?![\p{L}\p{N}])/iu;

const MZ_CACHE = new Map<string, { value: ResolvedMuzofondStream | null; expiresAt: number }>();
const MZ_CACHE_MAX = 160;
const MZ_HIT_TTL = 20 * 60 * 1000;
const MZ_MISS_TTL = 90 * 1000;

function stripEditionNoise(title: string): string {
  return title
    .replace(/\s*\((?:feat|ft)\.?[^)]*\)/gi, "")
    .replace(/\s*[\[(][^\]\)]*(?:remaster|edited|explicit|clean|bonus|deluxe|soundtrack|from\s+|radio edit|album version|original mix|mono|stereo|anniversary|version)[^\]\)]*[\])]/gi, "")
    .replace(/\s*[-–—]\s*(?:remaster(?:ed)?|explicit|single version|radio edit|bonus track).*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

function decodeEntities(raw: string): string {
  return raw
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/&#0*39;|&#x0*27;|&apos;/gi, "'")
    .replace(/&laquo;|&raquo;/g, '"')
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff ? String.fromCodePoint(code) : "";
    });
}

function parseMuzofondHtml(html: string): MuzofondCandidate[] {
  const results: MuzofondCandidate[] = [];
  const parts = html.split(/<li\s+class="item"/i).slice(1);

  for (const part of parts) {
    const id = (part.match(/data-id="(\d+)"/) || [])[1] || String(results.length);
    const durRaw = (part.match(/data-duration="(\d+)"/) || [])[1];
    const url = (part.match(/data-url="(https:\/\/dl[^"]+\.muzofond\.fm\/[^"]+)"/i) || [])[1];
    const artistRaw = (part.match(/class="artist"[^>]*>([\s\S]*?)<\/span>/i) || [])[1];
    const trackRaw = (part.match(/class="track"[^>]*>([\s\S]*?)<\/span>/i) || [])[1];

    if (!url || !trackRaw) continue;
    const artist = artistRaw ? decodeEntities(artistRaw.replace(/<[^>]+>/g, "").trim()) : "";
    const title = decodeEntities(trackRaw.replace(/<[^>]+>/g, "").trim());
    if (!title) continue;

    results.push({
      id,
      artist,
      title,
      url,
      duration: durRaw ? parseInt(durRaw, 10) || 0 : 0,
    });
  }

  return results;
}

async function fetchMuzofondCandidates(
  query: string
): Promise<{ ok: boolean; candidates: MuzofondCandidate[] }> {
  // Очищаем ?, !, кавычки (иначе muzofond отдаёт 404 на "валкер? Её Ноги"!)
  const cleanQ = query
    .replace(/[^\p{L}\p{N}\s'-]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (cleanQ.length < 2) return { ok: true, candidates: [] };
  try {
    const res = await fetch(`https://muzofond.fm/search/${encodeURIComponent(cleanQ)}`, {
      headers: { "User-Agent": UA, Accept: "text/html" },
      signal: AbortSignal.timeout(5000),
    });
    if (res.status === 404) return { ok: true, candidates: [] };
    if (!res.ok) return { ok: false, candidates: [] };
    const html = await res.text();
    if (/cf-challenge|g-recaptcha|h-captcha|<title>[^<]*captcha/i.test(html)) {
      return { ok: false, candidates: [] };
    }
    return { ok: true, candidates: parseMuzofondHtml(html) };
  } catch {
    return { ok: false, candidates: [] };
  }
}

function scoreCandidate(
  cand: MuzofondCandidate,
  targetArtist: string,
  targetTitle: string,
  expectedDuration: number
): number {
  const normTargetTitle = normalizeText(targetTitle);
  const normCandTitle = normalizeText(cand.title);
  const normCandArtist = normalizeText(cand.artist);

  const coreTargetTitle = normalizeText(targetTitle.replace(/\([^)]*\)/g, ""));
  const coreCandTitle = normalizeText(cand.title.replace(/\([^)]*\)/g, ""));

  let score = 0;

  if (normCandTitle === normTargetTitle || (coreTargetTitle.length >= 2 && coreCandTitle === coreTargetTitle)) {
    score += 2.2;
  } else if (
    coreTargetTitle.length >= 3 &&
    coreCandTitle.length >= 3 &&
    (coreCandTitle.includes(coreTargetTitle) || coreTargetTitle.includes(coreCandTitle))
  ) {
    score += 1.2;
  } else {
    return -1;
  }

  const artistTokens = normalizeText(targetArtist)
    .split(" ")
    .filter((w) => w.length >= 2 && !["feat", "ft", "and", "the"].includes(w));

  if (artistTokens.length > 0) {
    const candArtistWords = new Set(normCandArtist.split(" ").filter(Boolean));
    const candTitleWords = new Set(normCandTitle.split(" ").filter(Boolean));
    let hits = 0;
    for (const tok of artistTokens) {
      const exactWord = candArtistWords.has(tok) || candTitleWords.has(tok);
      const subMatch = tok.length >= 4 && (normCandArtist.includes(tok) || normCandTitle.includes(tok));
      if (exactWord || subMatch) hits++;
    }
    if (hits === 0) return -0.5;
    score += (hits / artistTokens.length) * 2.0;
  }

  // Жёстко блокируем 30-45с сниппеты, когда известная длина трека >= 70с
  if (expectedDuration >= 70 && cand.duration > 0 && cand.duration <= 45) {
    return -10;
  }
  if (expectedDuration >= 30 && cand.duration >= 30) {
    const diff = Math.abs(cand.duration - expectedDuration);
    if (diff <= 4) score += 1.2;
    else if (diff <= 10) score += 0.65;
    else if (diff <= 20) score += 0.2;
    else if (diff > 45) score -= 1.0;
  }

  const userAskedDerivative = DERIVATIVE_REGEX.test(targetTitle);
  if (!userAskedDerivative && DERIVATIVE_REGEX.test(cand.title)) {
    score -= 1.3;
  }

  return score;
}

export interface ResolvedMuzofondStream {
  url: string;
  mimeType: string;
  duration: number;
  artist: string;
  title: string;
}

/**
 * Поиск и резолв ПОЛНЫХ 320 kbps MP3 через muzofond.fm (HTTP 206 Range, без VPN/прокси).
 * Закрывает андеграунд и RU-артистов (напр. Урал Гайсин — say no mo), которых нет на hitmotop.
 */
export async function resolveMuzofondFullTrack(
  artist: string,
  title: string,
  expectedDuration = 0
): Promise<ResolvedMuzofondStream | null> {
  const cleanArtist = artist
    .replace(/,\s*/g, " ")
    .replace(/&/g, " ")
    .replace(/(?<![\p{L}\p{N}])(?:feat|ft)\.?(?![\p{L}\p{N}])/giu, " ")
    .replace(/\s+/g, " ")
    .trim();
  const cleanTitle = stripEditionNoise(title) || title.replace(/\s*\((?:feat|ft)\.?[^)]*\)/gi, "").trim();
  if (!cleanTitle) return null;

  const cacheKey = `${cleanArtist.toLowerCase()}::${cleanTitle.toLowerCase()}::${Math.round(expectedDuration / 5)}`;
  const cached = MZ_CACHE.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const expanded = expandSearchQueries(`${cleanArtist} ${cleanTitle}`);
  const first = await fetchMuzofondCandidates(expanded.primary);
  let allOk = first.ok;
  let pool = first.candidates;

  if (first.ok && pool.length === 0 && cleanArtist) {
    const fallback = await fetchMuzofondCandidates(`${cleanArtist.split(" ")[0] || ""} ${cleanTitle}`.trim());
    allOk = fallback.ok;
    pool = fallback.candidates;
  }

  let resolved: ResolvedMuzofondStream | null = null;
  if (pool.length > 0) {
    const best = pool
      .map((c) => ({ cand: c, score: scoreCandidate(c, cleanArtist, cleanTitle, expectedDuration) }))
      .sort((a, b) => b.score - a.score)[0];

    if (best && best.score >= 1.8) {
      resolved = {
        url: best.cand.url,
        mimeType: "audio/mpeg",
        duration: best.cand.duration || expectedDuration || 180,
        artist: best.cand.artist,
        title: best.cand.title,
      };
    }
  }

  if (resolved || allOk) {
    if (MZ_CACHE.size >= MZ_CACHE_MAX) {
      const oldest = MZ_CACHE.keys().next().value;
      if (oldest !== undefined) MZ_CACHE.delete(oldest);
    }
    MZ_CACHE.set(cacheKey, {
      value: resolved,
      expiresAt: Date.now() + (resolved ? MZ_HIT_TTL : MZ_MISS_TTL),
    });
  }

  return resolved;
}

/**
 * Быстрый поиск треков на muzofond.fm для каталога RU/CIS (андеграунд, SoundCloud-релизы,
 * например «Урал Гайсин — say no mo» или «Kizaru — Say No Mo», которых нет в глобальном поиске Deezer).
 */
export async function searchMuzofondTracks(
  query: string,
  limit = 6,
  allowDerivative = false
): Promise<Track[]> {
  const cleaned = query.trim();
  if (cleaned.length < 2) return [];
  const res = await fetchMuzofondCandidates(cleaned);
  if (!res.ok || res.candidates.length === 0) return [];

  const normQ = normalizeText(cleaned);
  const queryAsksDerivative =
    allowDerivative ||
    DERIVATIVE_REGEX.test(cleaned) ||
    /(?:hardtekk|hardstyle|jumpstyle|bass|хардтек|хардтрек|басс)/i.test(cleaned);
  const out: Track[] = [];
  const seen = new Set<string>();

  for (const c of res.candidates) {
    if (c.duration > 0 && c.duration < 45) continue;
    // Убираем суффиксы альбома вроде "(Say No Mo 2019)" в конце названия на muzofond
    const cleanTitle = c.title
      .replace(/\s*\([^)]*\b(?:19|20)\d{2}\s*\)\s*$/i, "")
      .trim();
    if (!cleanTitle) continue;
    if (!queryAsksDerivative && DERIVATIVE_REGEX.test(cleanTitle)) continue;
    const artist = c.artist || "Unknown Artist";
    const normT = normalizeText(cleanTitle);
    const normA = normalizeText(artist);
    if (!normT.includes(normQ) && !normA.includes(normQ) && !normQ.split(" ").every((w) => w.length < 2 || normT.includes(w) || normA.includes(w))) {
      continue;
    }
    const key = `${normA}::${normT}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const id = `mz_${c.id}`;
    const features = inferAudioFeatures({ id, title: cleanTitle, tags: [] });
    out.push({
      id,
      source: "itunes", // Маршрутизируется через /api/stream (HTTP 206 + 10-band EQ)
      sourceId: id,
      title: cleanTitle,
      artist,
      duration: c.duration || 180,
      tags: [],
      bpm: features.bpm,
      energy: features.energy,
      valence: features.valence,
      instrumentalness: features.instrumentalness,
      isFullStream: true,
      popularity: 0.45,
      rawRank: 0,
    });
    if (out.length >= limit) break;
  }

  return out;
}
