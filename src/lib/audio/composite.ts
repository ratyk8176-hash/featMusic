import { AudiusProvider } from "./providers/audius";
import { ITunesProvider } from "./providers/itunes";
import { JamendoProvider } from "./providers/jamendo";
import { ArchiveOrgProvider } from "./providers/archive";
import { DeezerProvider } from "./providers/deezer";
import { searchMuzofondTracks } from "./providers/muzofond";
import { searchHitmoTracks } from "./providers/hitmo";
import { yandexChartProvider } from "./providers/yandex";
import { fetchLastFmSimilar, fetchMusicBrainzTagsAndSeeds } from "./enrichment";
import type { AudioProvider, SearchOptions } from "./types";
import type {
  AlbumSummary,
  ArtistSummary,
  HomeFeedData,
  SearchResponse,
  StreamResolution,
  Track,
} from "../types";
import { getCountryOption, type CountryCode } from "../countries";
import { expandSearchQueries } from "../search-normalize";
import { normalizeText, trackFingerprint } from "../utils";

const DERIVATIVE_REGEX =
  /(?<![\p{L}\p{N}])(?:slowed|reverb|sped up|speed up|nightcore|8d|karaoke|tribute|cover|instrumental|lofi version|acoustic version|remix|flip|mashup|snippet|bootleg|type beat|bass boosted|сниппет|ремикс|минус|караоке|кавер|замедл\p{L}*|ускорен\p{L}*|бассбуст|тайп бит)(?![\p{L}\p{N}])/iu;

const QUERY_STYLE_ALLOW_REGEX =
  /(?<![\p{L}\p{N}])(?:hardtekk|hardtrekk|hardstyle|jumpstyle|bass|boosted|phonk|remix|slowed|reverb|sped up|speed up|nightcore|edit|mix|хардтек\p{L}*|хардтрек\p{L}*|басс\p{L}*|джампстайл|ремикс|замедл\p{L}*|ускорен\p{L}*)(?![\p{L}\p{N}])/iu;

const RU_SCENE_LATIN = new Set([
  "madk1d",
  "villian",
  "fortuna 812",
  "kai angel",
  "9mice",
  "heronwater",
  "cupsize",
  "tewiq",
  "greyrock",
  "og buda",
  "big baby tape",
  "scally milano",
  "saluki",
  "pharaoh",
  "obladaet",
  "mayot",
  "soda luv",
  "bushido zho",
  "kizaru",
  "macan",
  "xcho",
  "navai",
  "jakone",
  "a.v.g",
  "face",
  "oxxxymiron",
  "miyagi",
  "andy panda",
  "skryptonite",
  "aarne",
  "lovv66",
  "friendly thug 52 ngg",
  "alblak 52",
  "icegergert",
  "onda andar",
  "rizza",
  "5mewmet",
  "dabbackwood",
  "aquakey",
  "voskresenskii",
  "nkeeei",
  "uniqe",
  "white gallows",
  "ulukmanapo",
  "boulevard depo",
  "gone.fludd",
  "morgenshtern",
  "instasamka",
  "baby melo",
]);

function isRuSceneArtist(name: string): boolean {
  if (/[\u0400-\u04FF]/.test(name)) return true;
  const n = normalizeText(name);
  return RU_SCENE_LATIN.has(n);
}

function ruStem(word: string): string {
  if (word.length < 4) return word;
  const stripped = word.replace(
    /(?:ешь|ет|ем|ете|ут|ют|ить|ать|ять|еть|ыть|овать|евать|ого|его|ому|ему|ими|ыми|ая|яя|ое|ее|ие|ые|ой|ей|ом|ем|ию|ия|ть|ью|лю|ю|у|ы|и|а|я|о|е)$/u,
    ""
  );
  return stripped.length >= 3 ? stripped : word.slice(0, Math.max(3, word.length - 1));
}

function editDistance(a: string, b: string): number {
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 2) return 99;
  const prev = new Array<number>(lb + 1);
  const curr = new Array<number>(lb + 1);
  for (let j = 0; j <= lb; j++) prev[j] = j;
  for (let i = 1; i <= la; i++) {
    curr[0] = i;
    for (let j = 1; j <= lb; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= lb; j++) prev[j] = curr[j];
  }
  return prev[lb];
}

function fuzzyTokenHit(token: string, haystack: string, words: string[]): "exact" | "fuzzy" | "none" {
  if (haystack.includes(token)) return "exact";
  if (token.length < 4) return "none";
  const tStem = ruStem(token);
  const maxDist = token.length >= 7 ? 2 : 1;
  for (const w of words) {
    if (w.length < 3) continue;
    const wStem = ruStem(w);
    if (tStem.length >= 3 && wStem.length >= 3 && (w.startsWith(tStem) || token.startsWith(wStem))) {
      return "fuzzy";
    }
    if (Math.abs(token.length - w.length) <= maxDist && editDistance(token, w) <= maxDist) {
      return "fuzzy";
    }
  }
  return "none";
}

function splitArtistNames(raw: string): string[] {
  return raw
    .split(/\s*(?:,|&|\bfeat\.?|\bft\.?)\s*/i)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);
}

const HOME_CACHE = new Map<string, { data: HomeFeedData; expiresAt: number }>();
const HOME_CACHE_TTL = 5 * 60 * 1000;
const HOME_CACHE_MAX = 16;

const SEARCH_RESPONSE_CACHE = new Map<string, { data: SearchResponse; expiresAt: number }>();
const SEARCH_CACHE_TTL = 5 * 60 * 1000;
const SEARCH_CACHE_MAX = 120;

function scoreTrackForQuery(
  track: Track,
  rawQuery: string,
  primaryQuery: string,
  expandedTokens: string[],
  queryAsksDerivative: boolean,
  coreTokens: string[] = [],
  styleModifiers: string[] = []
): number {
  const normQuery = normalizeText(rawQuery);
  const normPrimary = normalizeText(primaryQuery);
  const isAliasQuery = normPrimary !== normQuery && expandedTokens.length > 0;
  const normTitle = normalizeText(track.title);
  const normArtist = normalizeText(track.artist);

  let score = 0;

  // 1. Точность совпадения названия и артиста
  const hasRealRank = (track.rawRank || 0) >= 120_000;
  const isMz = track.id.startsWith("mz_") || track.id.startsWith("hm_");
  const matchesAliasArtist = isAliasQuery && normArtist.includes(normPrimary);
  if (matchesAliasArtist) {
    score += 1.45;
  }
  const corePhrase = coreTokens.join(" ");
  const exactArtistMatch = splitArtistNames(track.artist).some(
    (a) => normalizeText(a) === normQuery || normalizeText(a) === normPrimary
  );
  if (exactArtistMatch) {
    // Точное совпадение артиста («macan» -> MACAN, а не «BakaPrase — Macan»!)
    score += hasRealRank ? 3.2 : 2.1;
  }
  if (normTitle === normQuery || normTitle === normPrimary) {
    // Если запрос был RU→EN алиасом артиста («мэдкид» -> «madk1d», «фортуна» -> «fortuna 812»),
    // не даём одноимённой песне постороннего артиста (Cano — Фортуна) обогнать хиты самого артиста!
    if (isAliasQuery && !matchesAliasArtist) {
      score += 0.45;
    } else {
      // Точное совпадение названия («COPS ATTACK», «say no mo») ВСЕГДА выше ремиксов/Slowed!
      score += hasRealRank ? 3.0 : isMz ? 2.85 : 2.35;
    }
  } else if (
    styleModifiers.length >= 1 &&
    coreTokens.length >= 2 &&
    (normTitle === corePhrase ||
      normTitle.startsWith(`${corePhrase} `) ||
      normTitle.startsWith(`${corePhrase}(`))
  ) {
    // «sorry jack hardtekk» -> точно ставим «Sorry Jack» и «Sorry Jack (Bass Boosted)» выше «Outkast — Ms. Jackson»!
    score += hasRealRank ? 2.65 : isMz ? 2.55 : 2.2;
  } else if (normTitle.startsWith(normQuery) && normQuery.length >= 3) {
    const isExactWordPrefix = normTitle.startsWith(`${normQuery} `) || normTitle.startsWith(`${normQuery}(`);
    score += isExactWordPrefix ? (hasRealRank ? 1.25 : 0.72) : 0.0;
  } else if (normTitle.includes(normQuery) && normQuery.length >= 3) {
    score += 0.65;
  }

  // Штраф за перезаливы / мэшапы вроде «dj nurush — Урал Гайсин — Ты в моих мыслях»
  if (track.title.includes(" — ") && !rawQuery.includes("—")) {
    score -= 0.9;
  }

  // Токены с учётом RU→EN алиасов + нечёткого совпадения/стемминга («люблю обнимать» -> «Любить Обнимать»)
  const titleWords = normTitle.split(" ").filter(Boolean);
  const artistWords = normArtist.split(" ").filter(Boolean);

  // Строгая проверка ядра для запросов «название + жанр/стиль» («sorry jack hardtekk»):
  // если пропущено хотя бы одно слово ядра (напр. «sorry» или «jack» в Ms. Jackson) — жёсткий штраф!
  if (styleModifiers.length >= 1 && coreTokens.length >= 2) {
    let coreHits = 0;
    for (const ct of coreTokens) {
      const th = fuzzyTokenHit(ct, normTitle, titleWords);
      const ah = fuzzyTokenHit(ct, normArtist, artistWords);
      if (th !== "none" || ah !== "none") coreHits++;
    }
    if (coreHits < coreTokens.length) {
      score -= 4.5 * (coreTokens.length - coreHits);
    } else {
      score += 1.6;
      const hasStyleTag =
        styleModifiers.some((m) => normTitle.includes(m) || normArtist.includes(m)) ||
        /(?:bass boosted|hardtekk|hardstyle|jumpstyle|remix|edit|phonk|slowed|sped up)/i.test(track.title);
      if (hasStyleTag) score += 1.15;
    }
  }

  if (expandedTokens.length > 0) {
    let matchedWeight = 0;
    let exactMatched = 0;
    let titleWordHits = 0;
    let artistWordHits = 0;
    for (const tok of expandedTokens) {
      const tHit = fuzzyTokenHit(tok, normTitle, titleWords);
      const aHit = fuzzyTokenHit(tok, normArtist, artistWords);
      const isExact = tHit === "exact" || aHit === "exact";
      const isAny = tHit !== "none" || aHit !== "none";
      if (isExact) {
        matchedWeight += 1;
        exactMatched++;
      } else if (isAny) {
        matchedWeight += 0.88;
      }
      if (tHit !== "none") titleWordHits += tHit === "exact" ? 1 : 0.85;
      if (aHit !== "none") artistWordHits += aHit === "exact" ? 1 : 0.85;
    }
    // Ни одно слово запроса не совпало даже нечётко — отсекаем случайный шлак
    if (matchedWeight === 0) return -10;
    const coverage = matchedWeight / expandedTokens.length;
    score += coverage * 1.45;
    // Полное попадание всех слов запроса (в т.ч. через морфологию/опечатку!)
    if (expandedTokens.length >= 2 && coverage >= 0.87) {
      score += exactMatched === expandedTokens.length ? 2.25 : 1.75;
    }
    if (titleWordHits > 0) score += Math.min(1.0, titleWordHits * 0.56);
    if (artistWordHits > 0 && (hasRealRank || coverage >= 0.87)) {
      score += Math.min(0.95, artistWordHits * 0.45);
    }
  }

  // 2. РЕАЛЬНАЯ популярность (Deezer streaming rank) — главный фактор, как в Spotify!
  const rawRank = track.rawRank || 0;
  if (rawRank > 0) {
    // Например: 484356 (villian, madk1d - ДИНАСТИЯ) -> +1.4; 274709 (FORTUNA 812, madk1d - Простужен) -> +0.8; 32545 (кавер) -> +0.09
    score += Math.min(2.4, (rawRank / 340_000) * 1.15);
  } else if (track.source === "deezer") {
    score += 0.05;
  } else if (track.source === "itunes") {
    // Без подтверждённого стриминг-ранга — минимальный вес, чтобы каверы не обгоняли реальные релизы
    score += (track.popularity || 0.1) * 0.25;
  } else if (track.source === "archive") {
    score -= 0.55;
  }

  // 3. Штраф за Slowed / Reverb / Remix / Cover / Karaoke, если пользователь не просил их явно
  if (!queryAsksDerivative && DERIVATIVE_REGEX.test(track.title)) {
    score -= 0.6;
  }

  // 4. Небольшой бонус за официальный каталог с нормальной обложкой
  if (track.coverUrl && (track.source === "deezer" || track.source === "itunes")) {
    score += 0.12;
  }

  return score;
}

export class CompositeAudioProvider implements AudioProvider {
  readonly id = "itunes" as const;
  readonly name = "featMusic Composite Catalog";

  private itunes = new ITunesProvider();
  private deezer = new DeezerProvider();
  private archive = new ArchiveOrgProvider();
  private audius = new AudiusProvider();
  private jamendo = new JamendoProvider();

  async searchTracks(query: string, options?: SearchOptions): Promise<Track[]> {
    const limit = options?.limit ?? 24;
    const country = options?.country || "RU";
    const { primary, variants, expandedTokens, coreTokens, styleModifiers } = expandSearchQueries(query);
    const queryAsksDerivative = DERIVATIVE_REGEX.test(query) || QUERY_STYLE_ALLOW_REGEX.test(query);
    const needsBassMirrors =
      country === "RU" ||
      country === "KZ" ||
      country === "UA" ||
      /(?:hardtekk|hardstyle|jumpstyle|cops attack|sorry jack|bass boosted|o my god)/i.test(primary);

    const jobs: Array<Promise<Track[]>> = [];

    if (!options?.onlyFullTracks) {
      // Основной быстрый ранжированный поиск (НЕ тормозим медленными Audius/Jamendo на обычном поиске!)
      for (const variant of variants) {
        jobs.push(this.deezer.searchTracks(variant, { limit: 16 }));
      }
      jobs.push(this.itunes.searchTracks(primary, { limit: 12, country }));
      if (primary !== query.trim()) {
        jobs.push(this.itunes.searchTracks(query.trim(), { limit: 6, country }));
      }
      // Для RU/KZ/UA или hardtekk/bass/вирусных запросов подключаем быстрый muzofond + eu.hitmotop + Yandex Music
      if (needsBassMirrors) {
        jobs.push(searchMuzofondTracks(primary, 8, queryAsksDerivative));
        jobs.push(searchHitmoTracks(primary, 8, queryAsksDerivative));
        if (styleModifiers.length >= 1 && coreTokens.length >= 2) {
          jobs.push(searchHitmoTracks(coreTokens.join(" "), 8, queryAsksDerivative));
          jobs.push(searchMuzofondTracks(coreTokens.join(" "), 6, queryAsksDerivative));
        }
        jobs.push(yandexChartProvider.searchTracks(primary, 14));
        if (primary !== query.trim()) {
          jobs.push(yandexChartProvider.searchTracks(query.trim(), 8));
        }
      }
    } else {
      // Полные открытые потоки — только для вкладки «Полные»
      jobs.push(this.audius.searchTracks(primary, { limit: 10 }));
      jobs.push(this.jamendo.searchTracks(primary, { limit: 6 }));
      jobs.push(this.archive.searchTracks(primary, { limit: 8 }));
    }

    const settled = await Promise.allSettled(jobs);
    const all: Track[] = [];
    for (const r of settled) {
      if (r.status === "fulfilled") all.push(...r.value);
    }

    // Если основные каталоги дали мало (< 3), добираем Audius
    if (!options?.onlyFullTracks && all.length < 3) {
      const fb = await this.audius.searchTracks(primary, { limit: 6 }).catch(() => []);
      all.push(...fb);
    }

    const deduped = this.deduplicate(all);
    const filtered = options?.onlyFullTracks
      ? deduped.filter((t) => t.isFullStream || t.source === "local")
      : deduped;

    // Ранжируем строго по релевантности + реальной популярности (отбрасываем 0-совпадений!)
    const ranked = filtered
      .map((track) => ({
        track,
        score: scoreTrackForQuery(
          track,
          query,
          primary,
          expandedTokens,
          queryAsksDerivative,
          coreTokens,
          styleModifiers
        ),
      }))
      .filter((entry) => entry.score > -2.5)
      .sort((a, b) => b.score - a.score)
      .map((entry) => entry.track);

    return ranked.slice(0, limit);
  }

  async searchAll(query: string, options?: SearchOptions): Promise<SearchResponse> {
    const country = options?.country || "RU";
    const respKey = `${country}:${options?.onlyFullTracks ? 1 : 0}:${options?.limit ?? 20}:${query.trim().toLowerCase()}`;
    const cachedResp = SEARCH_RESPONSE_CACHE.get(respKey);
    if (cachedResp && cachedResp.expiresAt > Date.now()) {
      return cachedResp.data;
    }

    const { primary, expandedTokens } = expandSearchQueries(query);
    let [tracks, artists, albums, ymTopHits] = await Promise.all([
      this.searchTracks(query, options),
      this.deezer.searchArtists(primary, 6),
      this.deezer.searchAlbums(primary, 6),
      !options?.onlyFullTracks && (country === "RU" || country === "KZ" || country === "UA")
        ? yandexChartProvider.searchTracks(query.trim(), 4)
        : Promise.resolve([] as Track[]),
    ]);

    // Автоисправление опечаток и словоформ (напр. «люблю обнимать» -> «Любить Обнимать» от Scally Milano, урал гайсин)
    let didYouMean: string | null = null;
    const ymTop = ymTopHits[0];
    if (ymTop && !options?.onlyFullTracks) {
      const qWordsRaw = normalizeText(query).split(" ").filter((w) => w.length >= 2);
      const ymTitleNorm = normalizeText(ymTop.title);
      const ymArtistNorm = normalizeText(ymTop.artist);
      const ymWords = `${ymTitleNorm} ${ymArtistNorm}`.split(" ").filter(Boolean);
      const hitsCount = qWordsRaw.filter((qw) => fuzzyTokenHit(qw, `${ymTitleNorm} ${ymArtistNorm}`, ymWords) !== "none").length;
      const fuzzyValid = qWordsRaw.length > 0 && hitsCount / qWordsRaw.length >= 0.5;
      const differsFromRaw = ymTitleNorm !== normalizeText(query) && ymArtistNorm !== normalizeText(query);

      if (fuzzyValid && differsFromRaw) {
        const ymLead = splitArtistNames(ymTop.artist)[0] || ymTop.artist;
        const alreadyTop =
          tracks[0] &&
          normalizeText(tracks[0].title) === ymTitleNorm &&
          splitArtistNames(tracks[0].artist).some((a) => ymArtistNorm.includes(normalizeText(a)));
        if (!alreadyTop) {
          const dzUpgraded = await this.deezer.searchTracks(`${ymTop.title} ${ymLead}`, { limit: 6 });
          const exactDz = dzUpgraded.find((t) => normalizeText(t.title) === ymTitleNorm);
          const correctedTrack: Track = exactDz
            ? {
                ...exactDz,
                artist: exactDz.artist.includes(",") ? exactDz.artist : ymTop.artist,
                coverUrl: exactDz.coverUrl || ymTop.coverUrl,
                rawRank: Math.max(exactDz.rawRank || 0, ymTop.rawRank || 0),
              }
            : ymTop;
          const correctedFp = trackFingerprint(correctedTrack.artist, correctedTrack.title);
          tracks = [
            correctedTrack,
            ...tracks.filter(
              (t) =>
                t.id !== correctedTrack.id &&
                trackFingerprint(t.artist, t.title) !== correctedFp
            ),
          ];
          didYouMean = `${correctedTrack.title} — ${correctedTrack.artist}`;
        } else if (tracks[0] && ymTitleNorm !== normalizeText(query)) {
          didYouMean = `${tracks[0].title} — ${tracks[0].artist}`;
        }
      }
    }

    // Если введён запрос «Артист + трек» ИЛИ «Трек + артист» (напр. «урал гайсин say no mo» или «say no mo урал гайсин»),
    // проверяем именно #1 результат: если он не покрывает все слова запроса — сканируем дискографию артиста (из кеша ~2 мс)!
    const qWords = normalizeText(primary).split(" ").filter((w) => w.length >= 2);
    const topZeroExact =
      tracks[0] &&
      qWords.length >= 2 &&
      qWords.every(
        (w) => normalizeText(tracks[0].artist).includes(w) || normalizeText(tracks[0].title).includes(w)
      );
    if (!topZeroExact && qWords.length >= 2) {
      const candidates = Array.from(
        new Set(
          [
            qWords.slice(0, 2).join(" "),
            qWords.slice(-2).join(" "),
            qWords[0],
            qWords[qWords.length - 1],
          ].filter((s) => s && s.length >= 3)
        )
      );
      for (const candName of candidates) {
        const foundArtists = await this.deezer.searchArtists(candName, 3);
        const exactArt = foundArtists.find((a) => {
          const an = normalizeText(a.name);
          return an === candName || (candName.length >= 5 && an.includes(candName));
        });
        if (!exactArt) continue;
        const details = await this.deezer.getArtistDetails(exactArt.id);
        if (!details) continue;
        const artWords = new Set(normalizeText(exactArt.name).split(" ").filter(Boolean));
        const restWords = qWords.filter((w) => !artWords.has(w));
        const discoHits = details.topTracks.filter((t) => {
          const nt = normalizeText(t.title);
          return restWords.length > 0 && restWords.every((rw) => nt.includes(rw));
        });
        if (discoHits.length > 0) {
          const seenIds = new Set(discoHits.map((t) => t.id));
          tracks = [...discoHits, ...tracks.filter((t) => !seenIds.has(t.id))];
          artists = [exactArt, ...foundArtists.filter((a) => a.id !== exactArt.id)];
          if (albums.length === 0) albums = details.albums.slice(0, 6);
          break;
        }
      }
    }

    // Если пользователь ввёл «Артист + название трека» (напр. «викенд blinding lights»),
    // Deezer /search/artist и /search/album возвращают 0 — добираем по главному артисту #1 трека!
    if (tracks.length > 0 && (artists.length === 0 || albums.length === 0)) {
      const leadArtist = tracks[0].artist.split(",")[0].split("&")[0].trim();
      if (leadArtist && leadArtist.toLowerCase() !== primary.toLowerCase()) {
        const [fbArtists, fbAlbums] = await Promise.all([
          artists.length === 0 ? this.deezer.searchArtists(leadArtist, 4) : Promise.resolve(artists),
          albums.length === 0 ? this.deezer.searchAlbums(leadArtist, 4) : Promise.resolve(albums),
        ]);
        artists = fbArtists;
        albums = fbAlbums;
      }
    }

    let topResult: SearchResponse["topResult"] = null;
    const normPrimary = normalizeText(primary);
    const exactArtist = artists.find(
      (a) =>
        normalizeText(a.name) === normPrimary ||
        expandedTokens.length === 1 && normalizeText(a.name).includes(expandedTokens[0])
    );

    if (exactArtist && tracks.length > 0) {
      const topTrackByExact = splitArtistNames(tracks[0].artist).some(
        (a) => normalizeText(a) === normalizeText(exactArtist.name)
      );
      const topTrackExact = normalizeText(tracks[0].title) === normPrimary;
      topResult =
        topTrackExact && topTrackByExact
          ? { kind: "track", item: tracks[0] }
          : { kind: "artist", item: exactArtist };
    } else if (tracks.length > 0) {
      topResult = { kind: "track", item: tracks[0] };
    } else if (artists.length > 0) {
      topResult = { kind: "artist", item: artists[0] };
    }

    // Берём до 10 лучших совпадений по запросу; обложки/artistId добираем не более чем для 3 уникальных артистов
    // с жёстким лимитом 900мс, чтобы поиск всегда отвечал быстро!
    const topTracksRaw = tracks.slice(0, 10);
    const missingLeads = Array.from(
      new Set(
        topTracksRaw
          .filter((t) => !t.coverUrl || !t.artistId)
          .map((t) => t.artist.split(",")[0].split("&")[0].trim())
          .filter((lead) => lead && lead !== "Unknown Artist")
      )
    ).slice(0, 3);
    const leadMap = new Map<string, ArtistSummary>();
    if (missingLeads.length > 0) {
      await Promise.race([
        Promise.allSettled(
          missingLeads.map(async (lead) => {
            const found = await this.deezer.searchArtists(lead, 1);
            if (found[0]) leadMap.set(lead.toLowerCase(), found[0]);
          })
        ),
        new Promise<void>((resolve) => setTimeout(resolve, 900)),
      ]);
    }
    const topTracks = topTracksRaw.map((t) => {
      if (t.coverUrl && t.artistId) return t;
      const lead = t.artist.split(",")[0].split("&")[0].trim().toLowerCase();
      const match = leadMap.get(lead);
      if (!match) return t;
      return {
        ...t,
        coverUrl: t.coverUrl || match.pictureUrl,
        artistId: t.artistId || match.id,
      };
    });
    const seedTrack = topTracks[0] || null;
    let similarTracks: Track[] = [];
    let similarSeed: SearchResponse["similarSeed"] = null;

    if (seedTrack && !options?.onlyFullTracks) {
      similarSeed = { title: seedTrack.title, artist: seedTrack.artist };
      const topIds = new Set(topTracks.map((t) => t.id));
      const topFps = new Set(topTracks.map((t) => trackFingerprint(t.artist, t.title)));
      const seedTitleNorm = normalizeText(seedTrack.title);

      let rawSimilar: Track[] = [];
      if (seedTrack.artistId) {
        rawSimilar = await this.deezer.getArtistRadio(seedTrack.artistId, 24);
      }
      if (rawSimilar.length < 10 && artists[0]?.id && artists[0].id !== seedTrack.artistId) {
        const extraRadio = await this.deezer.getArtistRadio(artists[0].id, 18);
        rawSimilar = [...rawSimilar, ...extraRadio];
      }
      if (rawSimilar.length < 8) {
        const leadArtist = seedTrack.artist.split(",")[0].split("&")[0].trim();
        if (leadArtist) {
          const byArtist = await this.deezer.searchTracks(leadArtist, { limit: 16 });
          rawSimilar = [...rawSimilar, ...byArtist];
        }
      }

      similarTracks = this.deduplicate(rawSimilar)
        .filter((t) => {
          if (topIds.has(t.id)) return false;
          const fp = trackFingerprint(t.artist, t.title);
          if (topFps.has(fp)) return false;
          // Не засоряем похожие каверами с тем же названием, что и #1 трек
          if (seedTitleNorm.length >= 3 && normalizeText(t.title) === seedTitleNorm) return false;
          return true;
        })
        .sort((a, b) => (b.rawRank || 0) - (a.rawRank || 0))
        .slice(0, 18);
    }

    const response: SearchResponse = {
      tracks: topTracks,
      similarTracks,
      similarSeed,
      didYouMean,
      artists: artists as ArtistSummary[],
      albums: albums as AlbumSummary[],
      topResult,
    };
    if (topTracks.length > 0 || artists.length > 0 || albums.length > 0) {
      if (SEARCH_RESPONSE_CACHE.size >= SEARCH_CACHE_MAX) {
        const firstKey = SEARCH_RESPONSE_CACHE.keys().next().value;
        if (firstKey !== undefined) SEARCH_RESPONSE_CACHE.delete(firstKey);
      }
      SEARCH_RESPONSE_CACHE.set(respKey, {
        data: response,
        expiresAt: Date.now() + SEARCH_CACHE_TTL,
      });
    }
    return response;
  }

  async getHomeFeed(
    countryCode: CountryCode,
    seedArtists: string[] = [],
    options?: { exclude?: string[]; penalizedArtists?: string[]; refresh?: boolean }
  ): Promise<HomeFeedData> {
    const country = getCountryOption(countryCode);
    const cleanedSeeds = Array.from(
      new Set(seedArtists.map((s) => s.trim()).filter((s) => s.length >= 2))
    ).slice(0, 6);
    const isPersonalized = cleanedSeeds.length > 0;
    const activeSeeds = isPersonalized ? cleanedSeeds.slice(0, 5) : country.seedArtists.slice(0, 4);
    const seedNorms = activeSeeds.map((s) => normalizeText(s)).filter(Boolean);
    const excludeSet = new Set((options?.exclude || []).map((x) => normalizeText(x)));
    const penalizedSet = new Set(
      (options?.penalizedArtists || []).map((x) => normalizeText(x)).filter(Boolean)
    );
    const ruSeedsCount = activeSeeds.filter(isRuSceneArtist).length;
    const useYandexExpand =
      country.code === "RU" ||
      country.code === "KZ" ||
      ruSeedsCount * 2 >= Math.max(1, activeSeeds.length);
    const cacheKey = `${country.code}::${activeSeeds.join("|").toLowerCase()}::${options?.exclude?.slice(0, 8).join(",") || ""}::${options?.penalizedArtists?.slice(0, 6).join(",") || ""}`;
    if (!options?.refresh) {
      const cached = HOME_CACHE.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return cached.data;
      }
    }

    const chartPromise =
      country.code === "RU" || country.code === "KZ"
        ? yandexChartProvider.getTopChart(country.code, 25).then(async (list) => {
            if (list.length >= 10) return list;
            const fb = await this.itunes.getTopChart(country.code, 20);
            return fb.length >= 6 ? fb : this.deezer.getChart(20);
          })
        : country.code === "GLOBAL"
        ? Promise.allSettled([
            this.deezer.getChart(20),
            this.itunes.getTopChart("US", 20),
          ]).then((res) =>
            this.deduplicate(
              res.flatMap((r) => (r.status === "fulfilled" ? r.value : []))
            )
              .sort((a, b) => (b.rawRank || 0) - (a.rawRank || 0))
              .slice(0, 24)
          )
        : this.itunes.getTopChart(country.code, 20).then(async (list) => {
            if (list.length >= 6) return list;
            return this.deezer.getChart(20);
          });

    // Умные рекомендации: Deezer Artist Radio + Yandex Music RU-коллабы (2-hop граф соавторов!),
    // отсеиваем каверы/slowed/ремиксы, скипнутых артистов и чередуем исполнителей (макс 2 на артиста).
    const recJobs = activeSeeds.map(async (seedName) => {
      const batch: Track[] = [];
      const [dzRes, ymRes] = await Promise.allSettled([
        (async () => {
          try {
            const found = await this.deezer.searchArtists(seedName, 1);
            if (found[0]?.id) {
              const radio = await this.deezer.getArtistRadio(found[0].id, 14, { maxRelated: 3 });
              if (radio.length >= 4) return radio;
            }
          } catch {
            // fallback below
          }
          const [dz, it] = await Promise.allSettled([
            this.deezer.searchTracks(seedName, { limit: 8 }),
            this.itunes.searchTracks(seedName, { limit: 4, country: country.code }),
          ]);
          return [
            ...(dz.status === "fulfilled" ? dz.value : []),
            ...(it.status === "fulfilled" ? it.value : []),
          ];
        })(),
        useYandexExpand
          ? yandexChartProvider.searchTracks(seedName, 10)
          : Promise.resolve([] as Track[]),
      ]);
      if (dzRes.status === "fulfilled") batch.push(...dzRes.value);
      if (ymRes.status === "fulfilled") batch.push(...ymRes.value);
      return this.deduplicate(batch).sort((a, b) => (b.rawRank || 0) - (a.rawRank || 0));
    });

    // Ограничиваем необязательный блок Open Audio по времени (2s), чтобы он НИКОГДА не тормозил старт главной
    const fullTracksPromise = Promise.race([
      Promise.allSettled([
        this.archive.getFeaturedFullTracks(12),
        this.audius.searchTracks(country.seedArtists[0] || "electronic", { limit: 8 }),
        this.jamendo.searchTracks("indie", { limit: 6 }),
      ]).then((res) =>
        this.deduplicate(
          res.flatMap((r) => (r.status === "fulfilled" ? r.value : []))
        ).slice(0, 14)
      ),
      new Promise<Track[]>((resolve) => setTimeout(() => resolve([]), 2600)),
    ]);

    const [chart, recSettled, fullTracks] = await Promise.all([
      chartPromise,
      Promise.allSettled(recJobs),
      fullTracksPromise,
    ]);

    const chartFps = new Set(chart.map((t) => trackFingerprint(t.artist, t.title)));
    const recRaw: Track[] = [];
    const coArtistFreq = new Map<string, number>();
    const discoveredCollabs = new Set<string>();
    for (const r of recSettled) {
      if (r.status !== "fulfilled") continue;
      recRaw.push(...r.value);
      const seenInSeed = new Set<string>();
      for (const t of r.value) {
        const parts = splitArtistNames(t.artist);
        const leadKey = normalizeText(parts[0] || t.artist);
        if (leadKey && !seenInSeed.has(leadKey)) {
          seenInSeed.add(leadKey);
          coArtistFreq.set(leadKey, (coArtistFreq.get(leadKey) || 0) + 1);
        }
        // 2-hop: если в треке сида есть соавтор (напр. FORTUNA 812, elox1m) — бустим elox1m!
        const hasSeed = parts.some((p) => {
          const pn = normalizeText(p);
          return seedNorms.some((s) => s.length >= 2 && (pn === s || pn.includes(s)));
        });
        if (hasSeed && parts.length >= 2) {
          for (const co of parts.slice(1, 3)) {
            const cn = normalizeText(co);
            if (cn.length >= 2 && !seedNorms.includes(cn) && !penalizedSet.has(cn)) {
              discoveredCollabs.add(cn);
            }
          }
        }
      }
    }

    const cleanRec = this.deduplicate(recRaw)
      .filter((t) => {
        if (DERIVATIVE_REGEX.test(t.title)) return false;
        if (t.title.includes(" — ")) return false;
        if (t.duration > 0 && (t.duration < 65 || t.duration > 540)) return false;
        // Отсеиваем гигантские сборные миксы / сайферы из 5+ артистов, чтобы они не ломали вкус
        if (t.artist.split(",").length >= 5) return false;
        const fp = trackFingerprint(t.artist, t.title);
        if (chartFps.has(fp)) return false;
        return true;
      })
      .map((t) => {
        const normArt = normalizeText(t.artist);
        const parts = splitArtistNames(t.artist);
        const leadKey = normalizeText(parts[0] || t.artist);
        const matchesSeed = seedNorms.some((s) => s.length >= 2 && normArt.includes(s));
        const matchesCollab = parts.some((p) => discoveredCollabs.has(normalizeText(p)));
        const consensus = 1 + Math.min(2, (coArtistFreq.get(leadKey) || 1) - 1) * 0.34;
        const isPenalized =
          penalizedSet.size > 0 &&
          parts.some((p) => penalizedSet.has(normalizeText(p)));
        const baseRank = Math.max(45_000, t.rawRank || 0);
        const tasteMult = matchesSeed ? 1.38 : matchesCollab ? 1.24 : 1.0;
        const penaltyMult = isPenalized ? 0.18 : 1.0;
        return { t, rankScore: baseRank * consensus * tasteMult * penaltyMult };
      })
      .sort((a, b) => b.rankScore - a.rankScore)
      .map((x) => x.t);

    // Сначала полностью убираем скипнутых артистов (<12с), чтобы их высокий Deezer rank не пробивался в ленту
    const notPenalizedRec =
      penalizedSet.size > 0
        ? cleanRec.filter((t) => {
            const parts = splitArtistNames(t.artist);
            return !parts.some((p) => penalizedSet.has(normalizeText(p)));
          })
        : cleanRec;
    const filteredPenalized = notPenalizedRec.length >= 8 ? notPenalizedRec : cleanRec;

    // Отсеиваем откровенно непопулярные перезаливы, если хватает подтверждённых релизов
    const highQualityRec = filteredPenalized.filter((t) => (t.rawRank || 0) >= 80_000);
    const qualityRec = highQualityRec.length >= 12 ? highQualityRec : filteredPenalized;

    // Исключаем уже прослушанные/лайкнутые треки, если остаётся достаточно свежих находок
    const freshRec =
      excludeSet.size > 0
        ? qualityRec.filter((t) => {
            const fp = trackFingerprint(t.artist, t.title);
            return !excludeSet.has(normalizeText(t.id)) && !excludeSet.has(normalizeText(fp));
          })
        : qualityRec;

    const pool = freshRec.length >= 10 ? freshRec : qualityRec;
    // При обновлении слегка тасуем порядок внутри топ-групп, чтобы подборка чувствовалась живой
    const orderedPool = options?.refresh
      ? pool
          .map((t, i) => ({ t, k: (t.rawRank || 0) * (0.72 + Math.random() * 0.56) - i * 250 }))
          .sort((a, b) => b.k - a.k)
          .map((x) => x.t)
      : pool;

    // Не даём одному артисту заполнить всю ленту (максимум 2 трека на главного артиста)
    const artistCounts = new Map<string, number>();
    const diverseRec = this.interleaveByArtist(orderedPool).filter((t) => {
      const lead = (t.artist.split(",")[0] || t.artist).trim().toLowerCase();
      const count = artistCounts.get(lead) || 0;
      if (count >= 2) return false;
      artistCounts.set(lead, count + 1);
      return true;
    });

    const recommended = (diverseRec.length >= 6 ? diverseRec : this.interleaveByArtist(orderedPool)).slice(0, 18);

    const feed: HomeFeedData = {
      country: country.code,
      countryLabel: country.label,
      chart,
      recommended: recommended.length > 0 ? recommended : chart.slice(0, 12),
      recommendedBasis: activeSeeds,
      fullTracks,
    };

    if ((chart.length > 0 || recommended.length > 0) && !options?.refresh) {
      if (HOME_CACHE.size >= HOME_CACHE_MAX) {
        const firstKey = HOME_CACHE.keys().next().value;
        if (firstKey !== undefined) HOME_CACHE.delete(firstKey);
      }
      HOME_CACHE.set(cacheKey, { data: feed, expiresAt: Date.now() + HOME_CACHE_TTL });
    }
    return feed;
  }

  private async findVerifiedDeezerArtist(rawName: string): Promise<ArtistSummary | null> {
    const cleaned = rawName.trim();
    if (cleaned.length < 2) return null;
    const expanded = expandSearchQueries(cleaned).primary;
    const normSeed = normalizeText(expanded);
    const normRaw = normalizeText(cleaned);
    const candidates = await this.deezer.searchArtists(expanded, 4);
    if (candidates.length === 0) return null;

    const exact = candidates.find((a) => {
      const n = normalizeText(a.name);
      return n === normSeed || n === normRaw;
    });
    if (exact) return exact;

    const strong = candidates.find((a) => {
      const n = normalizeText(a.name);
      if (!n || !normSeed) return false;
      const minLen = Math.min(n.length, normSeed.length);
      const maxLen = Math.max(n.length, normSeed.length);
      return minLen >= 4 && minLen / maxLen >= 0.65 && (n.includes(normSeed) || normSeed.includes(n));
    });
    return strong || null;
  }

  async getAutoplayTracks(params: {
    artist: string;
    artistId?: string;
    title: string;
    seedArtists?: string[];
    exclude?: string[];
    penalizedArtists?: string[];
    limit?: number;
    prioritizeUserTaste?: boolean;
    playlistOnly?: boolean;
  }): Promise<Track[]> {
    const limit = Math.min(Math.max(params.limit ?? 14, 4), 24);
    const excludeSet = new Set((params.exclude || []).map((x) => normalizeText(x)));
    const penalizedSet = new Set(
      (params.penalizedArtists || []).map((x) => normalizeText(x)).filter(Boolean)
    );
    if (params.artist && params.title) {
      excludeSet.add(normalizeText(trackFingerprint(params.artist, params.title)));
    }

    const trackArtists = splitArtistNames(params.artist)
      .filter((s) => s !== "Локальный файл" && s !== "Unknown Artist" && s !== "Неизвестный артист")
      .slice(0, 2);
    const lead = trackArtists[0] || "";
    const userSeeds = (params.seedArtists || [])
      .map((s) => splitArtistNames(s)[0] || s.trim())
      .filter(
        (s) =>
          s.length >= 2 &&
          s !== "Локальный файл" &&
          s !== "Unknown Artist" &&
          s !== "Неизвестный артист" &&
          !trackArtists.some((ta) => ta.toLowerCase() === s.toLowerCase())
      )
      .slice(0, 6);
    const allTasteNorms = Array.from(
      new Set([...trackArtists, ...userSeeds].map((s) => normalizeText(s)).filter(Boolean))
    );
    const ruSceneSeeds = [...trackArtists, ...userSeeds].filter(isRuSceneArtist).length;
    const totalSeedsCount = Math.max(1, trackArtists.length + userSeeds.length);
    const isMostlyRuScene = ruSceneSeeds / totalSeedsCount >= 0.5;

    const radioIds: string[] = [];
    // В режиме playlist строго следуем составу плейлиста; в режиме taste приоритет у общего вкуса пользователя
    const orderedNames = params.playlistOnly
      ? Array.from(new Set([...userSeeds, ...trackArtists])).slice(0, 5)
      : params.prioritizeUserTaste
      ? [...userSeeds.slice(0, 4), ...trackArtists.slice(0, 1)]
      : [...trackArtists, ...userSeeds.slice(0, 3)];

    if (!params.prioritizeUserTaste && !params.playlistOnly && params.artistId && /^\d+$/.test(params.artistId)) {
      radioIds.push(params.artistId);
    }

    const verifiedArtists = await Promise.allSettled(
      orderedNames.map((name) => this.findVerifiedDeezerArtist(name))
    );
    for (const r of verifiedArtists) {
      if (r.status === "fulfilled" && r.value?.id && !radioIds.includes(r.value.id)) {
        radioIds.push(r.value.id);
      }
    }
    if (
      (params.prioritizeUserTaste || params.playlistOnly) &&
      params.artistId &&
      /^\d+$/.test(params.artistId) &&
      !radioIds.includes(params.artistId) &&
      radioIds.length < 5
    ) {
      radioIds.push(params.artistId);
    }

    // Считаем сколько РАЗНЫХ сидов привели к одному и тому же артисту + 2-hop коллабы из Yandex Music RU!
    const poolRaw: Track[] = [];
    const artistCoOccurrence = new Map<string, number>();
    const discoveredCollabs = new Set<string>();
    const targetIds = radioIds.slice(0, 5);
    const [radios, ymExp] = await Promise.all([
      Promise.allSettled(
        targetIds.map((id, idx) =>
          this.deezer.getArtistRadio(id, idx < 2 ? 20 : 14, { maxRelated: idx < 2 ? 5 : 4 })
        )
      ),
      isMostlyRuScene
        ? Promise.allSettled(
            orderedNames.slice(0, 4).map((name) => yandexChartProvider.searchTracks(name, 10))
          )
        : Promise.resolve([] as PromiseSettledResult<Track[]>[]),
    ]);
    for (const r of [...radios, ...ymExp]) {
      if (r.status !== "fulfilled") continue;
      poolRaw.push(...r.value);
      const seenInSeed = new Set<string>();
      for (const t of r.value) {
        const parts = splitArtistNames(t.artist);
        const key = normalizeText(parts[0] || t.artist);
        if (key && !seenInSeed.has(key)) {
          seenInSeed.add(key);
          artistCoOccurrence.set(key, (artistCoOccurrence.get(key) || 0) + 1);
        }
        const hasSeed = parts.some((p) => {
          const pn = normalizeText(p);
          return allTasteNorms.some((s) => s.length >= 2 && (pn === s || pn.includes(s)));
        });
        if (hasSeed && parts.length >= 2) {
          for (const co of parts.slice(1, 3)) {
            const cn = normalizeText(co);
            if (cn.length >= 2 && !allTasteNorms.includes(cn) && !penalizedSet.has(cn)) {
              discoveredCollabs.add(cn);
            }
          }
        }
      }
    }

    const clean = this.deduplicate(poolRaw)
      .filter((t) => {
        if (DERIVATIVE_REGEX.test(t.title)) return false;
        if (t.title.includes(" — ")) return false;
        if (splitArtistNames(t.artist).length >= 5) return false;
        if (t.duration > 0 && (t.duration < 65 || t.duration > 540)) return false;
        if (excludeSet.has(normalizeText(t.id))) return false;
        const fp = normalizeText(trackFingerprint(t.artist, t.title));
        if (excludeSet.has(fp)) return false;
        return true;
      });

    // Фильтруем случайный иностранный/детский дрифт (напр. Bibi & Tina), если сиды русскоязычные/RU-сцены
    const sceneFiltered = isMostlyRuScene
      ? clean.filter((t) => {
          const leadName = splitArtistNames(t.artist)[0] || t.artist;
          const leadKey = normalizeText(leadName);
          const co = artistCoOccurrence.get(leadKey) || 1;
          const matchesSeed = allTasteNorms.some((s) => s.length >= 2 && normalizeText(t.artist).includes(s));
          return matchesSeed || isRuSceneArtist(leadName) || /[\u0400-\u04FF]/.test(t.title) || co >= 2;
        })
      : clean;

    const candidatePool = sceneFiltered.length >= 6 ? sceneFiltered : clean;
    const withoutPenalizedAuto =
      penalizedSet.size > 0
        ? candidatePool.filter((t) => !splitArtistNames(t.artist).some((p) => penalizedSet.has(normalizeText(p))))
        : candidatePool;
    const sortedClean = (withoutPenalizedAuto.length >= 6 ? withoutPenalizedAuto : candidatePool).sort(
      (a, b) => (b.rawRank || 0) - (a.rawRank || 0)
    );

    const topHits = sortedClean.filter((t) => (t.rawRank || 0) >= 110_000);
    const midHits = sortedClean.filter((t) => (t.rawRank || 0) >= 55_000);
    const basePool = topHits.length >= 10 ? topHits : midHits.length >= 6 ? midHits : sortedClean;

    const weighted = basePool
      .map((t) => {
        const normArt = normalizeText(t.artist);
        const parts = splitArtistNames(t.artist);
        const leadKey = normalizeText(parts[0] || t.artist);
        const co = artistCoOccurrence.get(leadKey) || 1;
        const consensusBoost = 1 + Math.min(2, co - 1) * 0.45;
        const matchesUserTaste = allTasteNorms.some((s) => s.length >= 2 && normArt.includes(s));
        const matchesCollab = parts.some((p) => discoveredCollabs.has(normalizeText(p)));
        const isCurrentLead = lead.length >= 2 && normArt.includes(normalizeText(lead));
        const isPenalized =
          penalizedSet.size > 0 && parts.some((p) => penalizedSet.has(normalizeText(p)));
        const rankScore = Math.max(40_000, t.rawRank || 0);
        const jitter = params.playlistOnly ? 0.9 + Math.random() * 0.2 : 0.84 + Math.random() * 0.32;
        const tasteBoost = params.playlistOnly
          ? matchesUserTaste
            ? 1.4
            : matchesCollab
            ? 1.24
            : 1.0
          : params.prioritizeUserTaste
          ? matchesUserTaste
            ? 1.38
            : matchesCollab
            ? 1.26
            : 1.0
          : isCurrentLead
          ? 1.15
          : matchesUserTaste
          ? 1.25
          : matchesCollab
          ? 1.22
          : 1.0;
        const penaltyMult = isPenalized ? 0.16 : 1.0;
        return { t, score: rankScore * consensusBoost * tasteBoost * penaltyMult * jitter };
      })
      .sort((a, b) => b.score - a.score)
      .map((x) => x.t);

    const counts = new Map<string, number>();
    const diverse = this.interleaveByArtist(weighted).filter((t) => {
      const k = (splitArtistNames(t.artist)[0] || t.artist).trim().toLowerCase();
      const c = counts.get(k) || 0;
      if (c >= 2) return false;
      counts.set(k, c + 1);
      return true;
    });

    return (diverse.length >= 4 ? diverse : weighted).slice(0, limit);
  }

  async getStreamUrl(track: Track): Promise<StreamResolution> {
    if (track.source === "archive") return this.archive.getStreamUrl(track);
    if (track.source === "audius") return this.audius.getStreamUrl(track);
    if (track.source === "jamendo") return this.jamendo.getStreamUrl(track);
    if (track.source === "deezer") return this.deezer.getStreamUrl(track);
    return this.itunes.getStreamUrl(track);
  }

  async getSimilar(track: Track, limit = 10): Promise<Track[]> {
    const lastFm = await fetchLastFmSimilar(track.artist, track.title, 6);
    const meta =
      lastFm.seeds.length > 0
        ? lastFm
        : await fetchMusicBrainzTagsAndSeeds(track.artist, track.title);

    const queries = meta.seeds.slice(0, 4).map((s) => `${s.artist} ${s.title}`);
    if (queries.length === 0) {
      const fallback = await this.searchTracks(track.artist.split(",")[0] || track.artist, {
        limit: limit + 4,
      });
      return fallback
        .filter((t) => trackFingerprint(t.artist, t.title) !== trackFingerprint(track.artist, track.title))
        .slice(0, limit);
    }

    const resolved = await Promise.allSettled(
      queries.map((q) => this.searchTracks(q, { limit: 3 }))
    );
    const collected: Track[] = [];
    for (const r of resolved) {
      if (r.status === "fulfilled") collected.push(...r.value);
    }

    const originFp = trackFingerprint(track.artist, track.title);
    return this.deduplicate(collected)
      .filter((t) => trackFingerprint(t.artist, t.title) !== originFp)
      .slice(0, limit);
  }

  private interleaveByArtist(tracks: Track[]): Track[] {
    const buckets = new Map<string, Track[]>();
    for (const t of tracks) {
      const key = (t.artist.split(",")[0] || t.artist).trim().toLowerCase();
      const arr = buckets.get(key) || [];
      arr.push(t);
      buckets.set(key, arr);
    }
    const result: Track[] = [];
    const queues = Array.from(buckets.values());
    let round = 0;
    let added = true;
    while (added) {
      added = false;
      for (const q of queues) {
        if (round < q.length) {
          result.push(q[round]);
          added = true;
        }
      }
      round++;
    }
    return result;
  }

  private deduplicate(tracks: Track[]): Track[] {
    const map = new Map<string, Track>();
    const titleBuckets = new Map<string, Array<{ fp: string; artists: Set<string>; duration: number }>>();
    for (const track of tracks) {
      let fp = trackFingerprint(track.artist, track.title);
      const tNorm = normalizeText(track.title.replace(/\([^)]*\)/g, ""));
      const tArtists = new Set(splitArtistNames(track.artist).map((a) => normalizeText(a)).filter((a) => a.length >= 2));

      // Схлопываем фит-дубли вроде «Юпи — Ангел» и «mermiledim, Юпи — Ангел»
      if (!map.has(fp) && tNorm.length >= 2 && tArtists.size > 0) {
        const bucket = titleBuckets.get(tNorm);
        if (bucket) {
          const hit = bucket.find((b) => {
            const durOk =
              !track.duration || !b.duration || Math.abs(track.duration - b.duration) <= 8;
            if (!durOk) return false;
            for (const a of tArtists) {
              if (b.artists.has(a)) return true;
            }
            return false;
          });
          if (hit) fp = hit.fp;
        }
      }

      const existing = map.get(fp);
      if (!existing) {
        map.set(fp, track);
        if (tNorm.length >= 2 && tArtists.size > 0) {
          const b = titleBuckets.get(tNorm) || [];
          b.push({ fp, artists: tArtists, duration: track.duration || 0 });
          titleBuckets.set(tNorm, b);
        }
        continue;
      }

      const bestRawRank = Math.max(existing.rawRank || 0, track.rawRank || 0);
      const bestArtist =
        track.artist.includes(",") && !existing.artist.includes(",")
          ? track.artist
          : existing.artist;

      if (!existing.isFullStream && track.isFullStream) {
        map.set(fp, {
          ...track,
          artist: bestArtist,
          artistId: track.artistId || existing.artistId,
          albumId: track.albumId || existing.albumId,
          coverUrl: track.coverUrl || existing.coverUrl,
          album: track.album || existing.album,
          previewUrl: track.previewUrl || existing.previewUrl,
          rawRank: bestRawRank,
        });
      } else if (
        (track.rawRank || 0) > (existing.rawRank || 0) ||
        ((existing.id.startsWith("mz_") ||
          existing.id.startsWith("hm_") ||
          existing.id.startsWith("yandex_")) &&
          !track.id.startsWith("mz_") &&
          !track.id.startsWith("hm_") &&
          !track.id.startsWith("yandex_"))
      ) {
        map.set(fp, {
          ...track,
          artist: bestArtist,
          artistId: track.artistId || existing.artistId,
          albumId: track.albumId || existing.albumId,
          coverUrl: track.coverUrl || existing.coverUrl,
          album: track.album || existing.album,
          previewUrl: track.previewUrl || existing.previewUrl,
          rawRank: bestRawRank,
        });
      } else {
        map.set(fp, {
          ...existing,
          artist: bestArtist,
          artistId: existing.artistId || track.artistId,
          albumId: existing.albumId || track.albumId,
          coverUrl: existing.coverUrl || track.coverUrl,
          previewUrl: existing.previewUrl || track.previewUrl,
          rawRank: bestRawRank,
        });
      }
    }
    return Array.from(map.values());
  }
}

export const compositeCatalog = new CompositeAudioProvider();
