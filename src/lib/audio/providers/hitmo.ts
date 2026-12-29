import { expandSearchQueries } from "../../search-normalize";
import { normalizeText } from "../../utils";

export interface HitmoCandidate {
  id: string;
  artist: string;
  title: string;
  url: string;
  downloadUrl?: string;
  duration: number;
  coverUrl?: string;
}

const DERIVATIVE_REGEX =
  /(?<![\p{L}\p{N}])(?:slowed|reverb|sped up|speed up|nightcore|8d|karaoke|tribute|cover|instrumental|acoustic version|remix|flip|mashup|snippet|сниппет|ремикс|минус|караоке|кавер)(?![\p{L}\p{N}])/iu;

const HITMO_CACHE = new Map<string, { value: ResolvedHitmoStream | null; expiresAt: number }>();
const HITMO_CACHE_MAX = 160;
const HITMO_HIT_TTL = 20 * 60 * 1000;
const HITMO_MISS_TTL = 90 * 1000;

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

function parseMmSs(raw?: string): number {
  if (!raw) return 0;
  const parts = raw.trim().split(":").map((n) => parseInt(n, 10));
  if (parts.length === 2 && parts.every(Number.isFinite)) return parts[0] * 60 + parts[1];
  if (parts.length === 3 && parts.every(Number.isFinite)) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

function toAbsHitmoUrl(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (trimmed.startsWith("https://rus.hitmotop.com/") || trimmed.startsWith("http://rus.hitmotop.com/")) {
    return trimmed.replace(/^http:\/\//, "https://");
  }
  if (trimmed.startsWith("/")) {
    return `https://rus.hitmotop.com${trimmed}`;
  }
  return undefined;
}

function parseHitmoHtml(html: string): HitmoCandidate[] {
  const results: HitmoCandidate[] = [];
  const blockRe = /<li[^>]*class="[^"]*tracks__item[^"]*"[\s\S]*?<\/li>/gi;
  let m: RegExpExecArray | null;

  while ((m = blockRe.exec(html)) !== null) {
    const block = m[0];
    const metaMatch = block.match(/data-musmeta='([^']+)'/);
    if (!metaMatch) continue;

    try {
      const meta = JSON.parse(decodeEntities(metaMatch[1])) as {
        id?: string;
        artist?: string;
        title?: string;
        url?: string;
        img?: string;
      };
      const streamUrl = toAbsHitmoUrl(meta.url);
      if (!streamUrl || !meta.title) continue;

      const durMatch = block.match(/class="track__fulltime">([^<]+)</);
      const dlMatch = block.match(/href="(\/get\/music\/[^"]+\.mp3)"/i);
      const downloadUrl = toAbsHitmoUrl(dlMatch?.[1]);

      results.push({
        id: meta.id || String(results.length),
        artist: (meta.artist || "").trim(),
        title: meta.title.trim(),
        url: streamUrl,
        downloadUrl,
        duration: parseMmSs(durMatch?.[1]),
        coverUrl: meta.img,
      });
    } catch {
      // skip malformed item
    }
  }

  return results;
}

async function fetchHitmoCandidates(
  query: string
): Promise<{ ok: boolean; candidates: HitmoCandidate[] }> {
  try {
    const res = await fetch(
      `https://rus.hitmotop.com/search?q=${encodeURIComponent(query)}`,
      {
        headers: { "User-Agent": UA, Accept: "text/html" },
        signal: AbortSignal.timeout(5500),
      }
    );
    if (!res.ok) return { ok: false, candidates: [] };
    const html = await res.text();
    if (/cf-challenge|g-recaptcha|h-captcha|<title>[^<]*captcha/i.test(html)) {
      return { ok: false, candidates: [] };
    }
    return { ok: true, candidates: parseHitmoHtml(html) };
  } catch {
    return { ok: false, candidates: [] };
  }
}

function scoreCandidate(
  cand: HitmoCandidate,
  targetArtist: string,
  targetTitle: string,
  expectedDuration: number
): number {
  const normTargetTitle = normalizeText(targetTitle);
  const normCandTitle = normalizeText(cand.title);
  const normCandArtist = normalizeText(cand.artist);

  // Базовое название без скобок для сравнения (Marmalade (feat. Mav-d) → marmalade)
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
    // Без совпадения названия — слабый кандидат
    return -1;
  }

  // Сверяем артистов (учитываем фиты через запятую / & / feat., защищаемся от ложных совпадений коротких токенов)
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
    const ratio = hits / artistTokens.length;
    if (hits === 0) return -0.5;
    score += ratio * 2.0;
  }

  // Сверяем длительность с метаданными Deezer/iTunes (идеально отсекает 30s сниппеты и чужие ремиксы!)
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

  // Предпочитаем полные оригиналы без slowed/reverb/remix/cover
  const userAskedDerivative = DERIVATIVE_REGEX.test(targetTitle);
  if (!userAskedDerivative && DERIVATIVE_REGEX.test(cand.title)) {
    score -= 1.3;
  }

  // Предпочитаем оригинальную ссылку /get/music/... (обычно выше битрейт)
  if (cand.downloadUrl) score += 0.15;

  return score;
}

export interface ResolvedHitmoStream {
  url: string;
  mimeType: string;
  duration: number;
  artist: string;
  title: string;
  sourceUrl: string;
}

/**
 * Ищет точную ПОЛНУЮ MP3-версию трека на rus.hitmotop.com (работает без VPN/прокси,
 * поддерживает HTTP 206 Range-перемотку и даёт реальные 2–4 минуты 128–320kbps аудио).
 */
export async function resolveHitmoFullTrack(
  artist: string,
  title: string,
  expectedDuration = 0
): Promise<ResolvedHitmoStream | null> {
  const cleanArtist = artist
    .replace(/,\s*/g, " ")
    .replace(/&/g, " ")
    .replace(/(?<![\p{L}\p{N}])(?:feat|ft)\.?(?![\p{L}\p{N}])/giu, " ")
    .replace(/\s+/g, " ")
    .trim();
  const cleanTitle = stripEditionNoise(title) || title.replace(/\s*\((?:feat|ft)\.?[^)]*\)/gi, "").trim();
  if (!cleanTitle) return null;

  const cacheKey = `${cleanArtist.toLowerCase()}::${cleanTitle.toLowerCase()}::${Math.round(expectedDuration / 5)}`;
  const cached = HITMO_CACHE.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const expanded = expandSearchQueries(`${cleanArtist} ${cleanTitle}`);

  const first = await fetchHitmoCandidates(expanded.primary);
  let allOk = first.ok;
  let pool = first.candidates;

  // Запасной запрос делаем только если первый завершился ответом 200 OK с пустой выдачей
  if (first.ok && pool.length === 0 && cleanArtist) {
    const fallback = await fetchHitmoCandidates(`${cleanArtist.split(" ")[0] || ""} ${cleanTitle}`.trim());
    allOk = fallback.ok;
    pool = fallback.candidates;
  }

  let resolved: ResolvedHitmoStream | null = null;
  if (pool.length > 0) {
    const best = pool
      .map((c) => ({ cand: c, score: scoreCandidate(c, cleanArtist, cleanTitle, expectedDuration) }))
      .sort((a, b) => b.score - a.score)[0];

    if (best && best.score >= 1.8) {
      const chosenUrl = best.cand.downloadUrl || best.cand.url;
      resolved = {
        url: chosenUrl,
        mimeType: "audio/mpeg",
        duration: best.cand.duration || expectedDuration || 180,
        artist: best.cand.artist,
        title: best.cand.title,
        sourceUrl: best.cand.url,
      };
    }
  }

  // Не кешируем промах при сетевом таймауте/ошибке, чтобы не отключать трек на 2 минуты!
  if (resolved || allOk) {
    if (HITMO_CACHE.size >= HITMO_CACHE_MAX) {
      const firstKey = HITMO_CACHE.keys().next().value;
      if (firstKey !== undefined) HITMO_CACHE.delete(firstKey);
    }
    HITMO_CACHE.set(cacheKey, {
      value: resolved,
      expiresAt: Date.now() + (resolved ? HITMO_HIT_TTL : HITMO_MISS_TTL),
    });
  }

  return resolved;
}
