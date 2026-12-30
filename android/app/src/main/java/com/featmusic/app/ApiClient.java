package com.featmusic.app;

import okhttp3.ConnectionPool;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;
import org.json.JSONArray;
import org.json.JSONObject;

import java.net.URLEncoder;
import java.util.concurrent.TimeUnit;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.CompletionService;
import java.util.concurrent.ExecutorCompletionService;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Автономный клиент музыкальных каталогов прямо на Android (без ПК и серверов).
 * Яндекс Музыка (чарт/автоисправление), Deezer (ранг/артисты/радио), iTunes,
 * Hitmo/Muzofond (полные MP3), LRCLIB/Megalobiz/lyrics.ovh (синхронные тексты).
 */
public final class ApiClient {
    private static final String UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    private static final String LRC_UA = "featMusic/1.0.0 (https://github.com/ratyk8176-hash/featMusic)";

    private static final Pattern DERIVATIVE_RE = Pattern.compile(
            "(?iu)(slowed|reverb|sped up|speed up|nightcore|8d|karaoke|tribute|cover|instrumental|remix|flip|mashup|snippet|сниппет|ремикс|минус|караоке|кавер)"
    );
    private static final Pattern MZ_SPLIT_RE = Pattern.compile("<li\\s+class=\"item\"", Pattern.CASE_INSENSITIVE);
    private static final Pattern MZ_ID_RE = Pattern.compile("data-id=\"(\\d+)\"");
    private static final Pattern MZ_URL_RE = Pattern.compile("data-url=\"(https://dl[^\"]+\\.muzofond\\.fm/[^\"]+)\"", Pattern.CASE_INSENSITIVE);
    private static final Pattern MZ_DUR_RE = Pattern.compile("data-duration=\"(\\d+)\"");
    private static final Pattern MZ_ARTIST_RE = Pattern.compile("class=\"artist\"[^>]*>([\\s\\S]*?)</span>", Pattern.CASE_INSENSITIVE);
    private static final Pattern MZ_TRACK_RE = Pattern.compile("class=\"track\"[^>]*>([\\s\\S]*?)</span>", Pattern.CASE_INSENSITIVE);
    private static final Pattern CAPTCHA_RE = Pattern.compile("(?i)cf-challenge|g-recaptcha|h-captcha|<title>[^<]*captcha");
    private static final Pattern NUM_ENTITY_RE = Pattern.compile("&#(\\d+);");
    private static final Pattern HEX_ENTITY_RE = Pattern.compile("(?i)&#x([0-9a-f]+);");
    private static final Pattern HITMO_LI_RE = Pattern.compile("<li[^>]*class=\"[^\"]*tracks__item[^\"]*\"[\\s\\S]*?</li>", Pattern.CASE_INSENSITIVE);
    private static final Pattern HITMO_META_RE = Pattern.compile("data-musmeta='([^']+)'");
    private static final Pattern HITMO_DUR_RE = Pattern.compile("class=\"track__fulltime\">([^<]+)<");
    private static final Pattern HITMO_DL_RE = Pattern.compile("href=\"(/get/music/[^\"]+\\.mp3)\"", Pattern.CASE_INSENSITIVE);

    private static final Map<String, String> ALIASES = new LinkedHashMap<>();
    static {
        ALIASES.put("мэдкид", "madk1d");
        ALIASES.put("медкид", "madk1d");
        ALIASES.put("мадкид", "madk1d");
        ALIASES.put("madkid", "madk1d");
        ALIASES.put("вильям", "villian");
        ALIASES.put("вилиан", "villian");
        ALIASES.put("виллиан", "villian");
        ALIASES.put("фортуна 812", "fortuna 812");
        ALIASES.put("фортуна812", "fortuna 812");
        ALIASES.put("фортуна", "fortuna 812");
        ALIASES.put("капсайз", "cupsize");
        ALIASES.put("кизару", "kizaru");
        ALIASES.put("моргенштерн", "morgenshtern");
        ALIASES.put("морген", "morgenshtern");
        ALIASES.put("мияги", "miyagi");
        ALIASES.put("скриптонит", "skryptonite");
        ALIASES.put("биг бейби тейп", "big baby tape");
        ALIASES.put("аарне", "aarne");
        ALIASES.put("фараон", "pharaoh");
        ALIASES.put("салуки", "saluki");
        ALIASES.put("обладает", "obladaet");
        ALIASES.put("майот", "mayot");
        ALIASES.put("сода лав", "soda luv");
        ALIASES.put("бушидо жо", "bushido zho");
        ALIASES.put("херонвотер", "heronwater");
        ALIASES.put("кай энджел", "kai angel");
        ALIASES.put("найн майс", "9mice");
        ALIASES.put("ог буда", "og buda");
        ALIASES.put("макан", "macan");
        ALIASES.put("викенд", "the weeknd");
        ALIASES.put("уикенд", "the weeknd");
        ALIASES.put("кендрик", "kendrick lamar");
        ALIASES.put("тревис скотт", "travis scott");
        ALIASES.put("травис скотт", "travis scott");
        ALIASES.put("канье вест", "kanye west");
        ALIASES.put("дрейк", "drake");
        ALIASES.put("плейбой карти", "playboi carti");
        ALIASES.put("билли айлиш", "billie eilish");
        ALIASES.put("эминем", "eminem");
        ALIASES.put("фейс", "face");
        ALIASES.put("оксимирон", "oxxxymiron");
        ALIASES.put("урал гайсин", "урал гайсин");
        ALIASES.put("темный принц", "тёмный принц");
        ALIASES.put("йит", "yeat");
        ALIASES.put("хардтрекк", "hardtekk");
        ALIASES.put("хардтекк", "hardtekk");
        ALIASES.put("хардтрек", "hardtekk");
        ALIASES.put("хардтек", "hardtekk");
        ALIASES.put("хрдтек", "hardtekk");
        ALIASES.put("hardtrekk", "hardtekk");
        ALIASES.put("hardtrek", "hardtekk");
        ALIASES.put("коппс аттак", "cops attack");
        ALIASES.put("коппс атак", "cops attack");
        ALIASES.put("копс аттак", "cops attack");
        ALIASES.put("копс атак", "cops attack");
        ALIASES.put("сорри джек", "sorry jack");
        ALIASES.put("сори джек", "sorry jack");
        ALIASES.put("сорри джэк", "sorry jack");
        ALIASES.put("сори джэк", "sorry jack");
        ALIASES.put("джампстайл", "jumpstyle");
        ALIASES.put("джамп стайл", "jumpstyle");
        ALIASES.put("хардстайл", "hardstyle");
        ALIASES.put("хард стайл", "hardstyle");
        ALIASES.put("бассбуст", "bass boosted");
        ALIASES.put("басбуст", "bass boosted");
        ALIASES.put("басс буст", "bass boosted");
        ALIASES.put("оу май гад", "o my god");
        ALIASES.put("навалить басс", "bass");
        ALIASES.put("наваливаем басс", "bass");
    }

    private static final Set<String> STYLE_MODS = new HashSet<>(Arrays.asList(
            "hardtekk", "hardstyle", "jumpstyle", "bass", "boosted", "bassboosted",
            "phonk", "remix", "edit", "flip", "mix", "slowed", "reverb", "sped", "speed", "nightcore"
    ));

    private static final Pattern STYLE_ALLOW_RE = Pattern.compile(
            "(?iu)(hardtekk|hardtrekk|hardstyle|jumpstyle|bass|boosted|phonk|remix|slowed|reverb|sped up|speed up|nightcore|edit|mix|хардтек|хардтрек|басс|джампстайл|ремикс)"
    );

    private static final Set<String> RU_LATIN = new HashSet<>(Arrays.asList(
            "madk1d", "villian", "fortuna 812", "kai angel", "9mice", "heronwater", "cupsize",
            "tewiq", "greyrock", "og buda", "big baby tape", "scally milano", "saluki", "pharaoh",
            "obladaet", "mayot", "soda luv", "bushido zho", "kizaru", "macan", "xcho", "navai",
            "jakone", "a.v.g", "face", "oxxxymiron", "miyagi", "andy panda", "skryptonite", "aarne",
            "lovv66", "friendly thug 52 ngg", "alblak 52", "icegergert", "onda andar", "rizza",
            "5mewmet", "dabbackwood", "aquakey", "voskresenskii", "nkeeei", "uniqe", "white gallows"
    ));

    private static final ExecutorService POOL = Executors.newCachedThreadPool();

    private static final OkHttpClient HTTP = new OkHttpClient.Builder()
            .connectionPool(new ConnectionPool(12, 60, TimeUnit.SECONDS))
            .followRedirects(true)
            .followSslRedirects(true)
            .retryOnConnectionFailure(true)
            .connectTimeout(6, TimeUnit.SECONDS)
            .readTimeout(9, TimeUnit.SECONDS)
            .build();

    public static OkHttpClient getSharedHttpClient() {
        return HTTP;
    }

    public static void trimCaches() {
        synchronized (LYRICS_CACHE) { LYRICS_CACHE.clear(); }
        synchronized (STREAM_CACHE) {
            if (STREAM_CACHE.size() > 16) {
                int toDrop = STREAM_CACHE.size() - 16;
                java.util.Iterator<String> it = STREAM_CACHE.keySet().iterator();
                while (it.hasNext() && toDrop-- > 0) { it.next(); it.remove(); }
            }
        }
    }

    private static final Map<String, CacheEntry> STREAM_CACHE = Collections.synchronizedMap(
            new LinkedHashMap<String, CacheEntry>(80, 0.75f, true) {
                @Override protected boolean removeEldestEntry(Map.Entry<String, CacheEntry> eldest) { return size() > 100; }
            }
    );
    private static final Map<String, String> LYRICS_CACHE = Collections.synchronizedMap(
            new LinkedHashMap<String, String>(80, 0.75f, true) {
                @Override protected boolean removeEldestEntry(Map.Entry<String, String> eldest) { return size() > 120; }
            }
    );

    public static final class ResolvedStream {
        public final String url;
        public final String kind;
        public final String referer;
        public final int duration;
        public ResolvedStream(String url, String kind, String referer, int duration) {
            this.url = url;
            this.kind = kind;
            this.referer = referer;
            this.duration = duration;
        }
    }

    private static final class CacheEntry {
        final ResolvedStream stream;
        final long expiresAt;
        CacheEntry(ResolvedStream stream, long ttlMs) {
            this.stream = stream;
            this.expiresAt = System.currentTimeMillis() + ttlMs;
        }
    }

    public static String httpGet(String urlStr, Map<String, String> headers, int timeoutMs) throws Exception {
        if (urlStr == null || (!urlStr.startsWith("https://") && !urlStr.startsWith("http://"))) {
            throw new IllegalArgumentException("bad scheme");
        }
        Request.Builder rb = new Request.Builder()
                .url(urlStr)
                .header("User-Agent", UA);
        if (headers != null) {
            for (Map.Entry<String, String> e : headers.entrySet()) {
                if (e.getKey() != null && e.getValue() != null) {
                    rb.header(e.getKey(), e.getValue());
                }
            }
        }
        OkHttpClient client = HTTP.newBuilder()
                .callTimeout(Math.max(1500, timeoutMs), TimeUnit.MILLISECONDS)
                .readTimeout(Math.max(1500, timeoutMs), TimeUnit.MILLISECONDS)
                .build();
        try (Response resp = client.newCall(rb.build()).execute()) {
            if (!resp.isSuccessful()) {
                throw new IllegalStateException("HTTP " + resp.code());
            }
            ResponseBody body = resp.body();
            if (body == null) return "";
            String text = body.string();
            return text.length() > 2 * 1024 * 1024 ? text.substring(0, 2 * 1024 * 1024) : text;
        }
    }

    private static String enc(String s) {
        try { return URLEncoder.encode(s, "UTF-8"); } catch (Exception e) { return s; }
    }

    private static String norm(String raw) {
        if (raw == null) return "";
        String s = raw.toLowerCase(Locale.ROOT).replace('ё', 'е').replace('ë', 'е');
        s = s.replaceAll("['`\"’]", "");
        s = s.replaceAll("[^\\p{L}\\p{N}\\s]+", " ");
        return s.replaceAll("\\s+", " ").trim();
    }

    private static String decodeEntities(String raw) {
        if (raw == null) return "";
        String s = raw.replace("&quot;", "\"")
                .replace("&amp;", "&")
                .replace("&#039;", "'").replace("&#39;", "'").replace("&apos;", "'")
                .replace("&laquo;", "\"").replace("&raquo;", "\"")
                .replace("&nbsp;", " ")
                .replace("&lt;", "<").replace("&gt;", ">");
        Matcher nm = NUM_ENTITY_RE.matcher(s);
        StringBuffer sb = new StringBuffer();
        while (nm.find()) {
            try {
                int cp = Integer.parseInt(nm.group(1));
                nm.appendReplacement(sb, cp > 0 && cp < 0x10ffff ? Matcher.quoteReplacement(new String(Character.toChars(cp))) : "");
            } catch (Exception e) {
                nm.appendReplacement(sb, "");
            }
        }
        nm.appendTail(sb);
        Matcher hm = HEX_ENTITY_RE.matcher(sb.toString());
        StringBuffer sb2 = new StringBuffer();
        while (hm.find()) {
            try {
                int cp = Integer.parseInt(hm.group(1), 16);
                hm.appendReplacement(sb2, cp > 0 && cp < 0x10ffff ? Matcher.quoteReplacement(new String(Character.toChars(cp))) : "");
            } catch (Exception e) {
                hm.appendReplacement(sb2, "");
            }
        }
        hm.appendTail(sb2);
        return sb2.toString();
    }

    private static String stripEditionNoise(String title) {
        if (title == null) return "";
        return title.replaceAll("(?i)\\s*\\((?:feat|ft)\\.?[^)]*\\)", "")
                .replaceAll("(?i)\\s*[\\[(][^\\])]+(?:remaster|edited|explicit|clean|bonus|deluxe|soundtrack|from\\s+|radio edit|album version|original mix|mono|stereo|anniversary|version)[^\\])]*[\\])]", "")
                .replaceAll("(?i)\\s*[-–—]\\s*(?:remaster(?:ed)?|explicit|single version|radio edit|bonus track).*$", "")
                .replaceAll("\\s+", " ").trim();
    }

    private static String stripParens(String title) {
        if (title == null) return "";
        return title.replaceAll("\\([^)]*\\)", " ").replaceAll("\\[[^\\]]*\\]", " ").replaceAll("\\s+", " ").trim();
    }

    private static final String[] HITMO_BASES = {"https://eu.hitmotop.com", "https://rus.hitmotop.com"};

    private static String sanitizeSearchToken(String q) {
        if (q == null) return "";
        return q.replaceAll("[^\\p{L}\\p{N}\\s'&.-]+", " ").replaceAll("\\s+", " ").trim();
    }

    private static String sanitizeMuzofondQuery(String q) {
        if (q == null) return "";
        return q.replaceAll("[^\\p{L}\\p{N}\\s'-]+", " ").replaceAll("\\s+", " ").trim();
    }

    private static String expandAliases(String raw) {
        String s = raw == null ? "" : raw.trim().toLowerCase(Locale.ROOT);
        for (Map.Entry<String, String> e : ALIASES.entrySet()) {
            if (s.contains(e.getKey())) {
                s = s.replace(e.getKey(), e.getValue());
            }
        }
        return s.trim();
    }

    private static String fingerprint(String artist, String title) {
        String lead = (artist == null ? "" : artist).split("[,&]")[0];
        return norm(lead) + "::" + norm(stripParens(title));
    }

    private static String ruStem(String w) {
        if (w.length() < 4) return w;
        String st = w.replaceAll("(ешь|ет|ем|ете|ут|ют|ить|ать|ять|еть|ыть|ого|его|ому|ему|ая|яя|ое|ее|ие|ые|ой|ей|ом|ем|ть|ью|лю|ю|у|ы|и|а|я|о|е)$", "");
        return st.length() >= 3 ? st : w.substring(0, Math.max(3, w.length() - 1));
    }

    private static boolean fuzzyHit(String token, String hay, String[] words) {
        if (hay.contains(token)) return true;
        if (token.length() < 4) return false;
        String ts = ruStem(token);
        for (String w : words) {
            if (w.length() < 3) continue;
            String ws = ruStem(w);
            if (ts.length() >= 3 && ws.length() >= 3 && (w.startsWith(ts) || token.startsWith(ws))) {
                return true;
            }
            if (Math.abs(token.length() - w.length()) <= 2 && editDist(token, w) <= (token.length() >= 7 ? 2 : 1)) {
                return true;
            }
        }
        return false;
    }

    private static int editDist(String a, String b) {
        int la = a.length(), lb = b.length();
        int[] prev = new int[lb + 1];
        int[] curr = new int[lb + 1];
        for (int j = 0; j <= lb; j++) prev[j] = j;
        for (int i = 1; i <= la; i++) {
            curr[0] = i;
            for (int j = 1; j <= lb; j++) {
                int cost = a.charAt(i - 1) == b.charAt(j - 1) ? 0 : 1;
                curr[j] = Math.min(Math.min(prev[j] + 1, curr[j - 1] + 1), prev[j - 1] + cost);
            }
            System.arraycopy(curr, 0, prev, 0, lb + 1);
        }
        return prev[lb];
    }

    private static boolean isRuArtist(String name) {
        if (name == null) return false;
        for (int i = 0; i < name.length(); i++) {
            char c = name.charAt(i);
            if (c >= '\u0400' && c <= '\u04FF') return true;
        }
        return RU_LATIN.contains(norm(name));
    }

    private static String toYandexCover(String uri) {
        if (uri == null || uri.isEmpty()) return "";
        String clean = uri.replaceFirst("^https?://", "").replace("%%", "400x400");
        return "https://" + clean;
    }

    private static JSONObject makeTrack(String id, String source, String title, String artist,
                                        String artistId, String album, int duration, String cover,
                                        String preview, int rawRank) throws Exception {
        JSONObject o = new JSONObject();
        o.put("id", id);
        o.put("source", source);
        o.put("title", title == null ? "Untitled" : title.trim());
        o.put("artist", artist == null ? "Unknown" : artist.trim());
        if (artistId != null && !artistId.isEmpty()) o.put("artistId", artistId);
        if (album != null && !album.isEmpty()) o.put("album", album);
        o.put("duration", Math.max(0, duration));
        if (cover != null && !cover.isEmpty()) o.put("coverUrl", cover);
        if (preview != null && !preview.isEmpty()) o.put("previewUrl", preview);
        o.put("rawRank", rawRank);
        o.put("isFullStream", true);
        return o;
    }

    // ---------- CHARTS & HOME ----------

    public static JSONObject getHomeFeed(String country, JSONArray seedsArr, JSONArray penalizeArr) {
        JSONObject result = new JSONObject();
        try {
            String cc = country == null || country.isEmpty() ? "RU" : country.toUpperCase(Locale.ROOT);
            result.put("country", cc);

            Future<List<JSONObject>> chartF = POOL.submit(() -> fetchChart(cc, 24));
            List<String> seeds = new ArrayList<>();
            if (seedsArr != null) {
                for (int i = 0; i < seedsArr.length() && seeds.size() < 5; i++) {
                    String s = seedsArr.optString(i, "").trim();
                    if (s.length() >= 2) seeds.add(s);
                }
            }
            Set<String> penalized = new HashSet<>();
            if (penalizeArr != null) {
                for (int i = 0; i < penalizeArr.length(); i++) {
                    String p = norm(penalizeArr.optString(i, ""));
                    if (p.length() >= 2) penalized.add(p);
                }
            }
            if (seeds.isEmpty()) {
                if ("RU".equals(cc) || "KZ".equals(cc)) {
                    seeds.addAll(Arrays.asList("MACAN", "madk1d", "Big Baby Tape", "FORTUNA 812"));
                } else {
                    seeds.addAll(Arrays.asList("The Weeknd", "Travis Scott", "Billie Eilish", "Drake"));
                }
            }

            List<String> finalSeeds = seeds;
            Future<List<JSONObject>> recF = POOL.submit(() -> buildRecommendations(finalSeeds, Collections.emptySet(), penalized, 18, false));

            List<JSONObject> chart = safeGet(chartF, new ArrayList<>());
            Set<String> chartFps = new HashSet<>();
            for (JSONObject t : chart) chartFps.add(fingerprint(t.optString("artist"), t.optString("title")));

            List<JSONObject> recsRaw = safeGet(recF, new ArrayList<>());
            List<JSONObject> recs = new ArrayList<>();
            for (JSONObject t : recsRaw) {
                if (!chartFps.contains(fingerprint(t.optString("artist"), t.optString("title")))) {
                    recs.add(t);
                }
            }

            result.put("chart", new JSONArray(chart));
            result.put("recommended", new JSONArray(recs.isEmpty() ? chart : recs));
            result.put("recommendedBasis", new JSONArray(seeds));
        } catch (Exception e) {
            try {
                result.put("error", e.getMessage());
                result.put("chart", new JSONArray());
                result.put("recommended", new JSONArray());
            } catch (Exception ignored) {}
        }
        return result;
    }

    private static List<JSONObject> fetchChart(String cc, int limit) {
        if ("RU".equals(cc) || "KZ".equals(cc)) {
            List<JSONObject> ym = fetchYandexChart("RU".equals(cc) ? "russia" : "kazakhstan", limit);
            if (ym.size() >= 8) return ym;
        }
        if ("US".equals(cc) || "GB".equals(cc)) {
            List<JSONObject> it = fetchItunesChart(cc, limit);
            if (it.size() >= 8) return it;
        }
        return fetchDeezerChart(limit);
    }

    private static List<JSONObject> fetchYandexChart(String slug, int limit) {
        List<JSONObject> out = new ArrayList<>();
        try {
            String raw = httpGet("https://api.music.yandex.net/landing3/chart/" + slug, null, 5000);
            JSONObject json = new JSONObject(raw);
            JSONArray tracks = json.getJSONObject("result").getJSONObject("chart").getJSONArray("tracks");
            for (int i = 0; i < tracks.length() && out.size() < limit; i++) {
                JSONObject tr = tracks.getJSONObject(i).optJSONObject("track");
                if (tr == null) continue;
                JSONArray artists = tr.optJSONArray("artists");
                StringBuilder ab = new StringBuilder();
                if (artists != null) {
                    for (int j = 0; j < artists.length(); j++) {
                        String n = artists.getJSONObject(j).optString("name", "").trim();
                        if (!n.isEmpty()) { if (ab.length() > 0) ab.append(", "); ab.append(n); }
                    }
                }
                if (ab.length() == 0) continue;
                JSONArray albs = tr.optJSONArray("albums");
                String albTitle = albs != null && albs.length() > 0 ? albs.getJSONObject(0).optString("title", "") : "";
                int dur = Math.max(0, tr.optInt("durationMs", 180000) / 1000);
                out.add(makeTrack(
                        "yandex_" + tr.optString("id"), "yandex", tr.optString("title"),
                        ab.toString(), "", albTitle, dur, toYandexCover(tr.optString("coverUri")),
                        "", Math.max(150000, 950000 - i * 8000)
                ));
            }
        } catch (Exception ignored) {}
        return out;
    }

    private static List<JSONObject> fetchDeezerChart(int limit) {
        List<JSONObject> out = new ArrayList<>();
        try {
            String raw = httpGet("https://api.deezer.com/chart/0/tracks?limit=" + limit, null, 5000);
            JSONArray data = new JSONObject(raw).optJSONArray("data");
            if (data != null) {
                for (int i = 0; i < data.length(); i++) {
                    JSONObject t = mapDeezerTrack(data.getJSONObject(i));
                    if (t != null) out.add(t);
                }
            }
        } catch (Exception ignored) {}
        return out;
    }

    private static List<JSONObject> fetchItunesChart(String cc, int limit) {
        List<JSONObject> out = new ArrayList<>();
        try {
            String raw = httpGet("https://itunes.apple.com/" + cc.toLowerCase(Locale.ROOT) + "/rss/topsongs/limit=" + limit + "/json", null, 5000);
            JSONArray entries = new JSONObject(raw).getJSONObject("feed").optJSONArray("entry");
            if (entries == null) return out;
            for (int i = 0; i < entries.length(); i++) {
                JSONObject e = entries.getJSONObject(i);
                String title = e.getJSONObject("im:name").optString("label");
                String artist = e.getJSONObject("im:artist").optString("label");
                String id = e.getJSONObject("id").getJSONObject("attributes").optString("im:id");
                JSONArray imgs = e.optJSONArray("im:image");
                String cover = imgs != null && imgs.length() > 0 ? imgs.getJSONObject(imgs.length() - 1).optString("label").replace("170x170", "500x500") : "";
                out.add(makeTrack("itunes_" + id, "itunes", title, artist, "", "", 180, cover, "", 900000 - i * 10000));
            }
        } catch (Exception ignored) {}
        return out;
    }

    private static JSONObject mapDeezerTrack(JSONObject d) {
        try {
            if (d == null || !d.has("id") || !d.has("title")) return null;
            JSONObject art = d.optJSONObject("artist");
            JSONObject alb = d.optJSONObject("album");
            int rank = d.optInt("rank", 0);
            if (rank == 100000) rank = 0;
            String cover = alb != null ? alb.optString("cover_big", alb.optString("cover_medium", "")) : "";
            return makeTrack(
                    "deezer_" + d.optString("id"), "deezer", d.optString("title"),
                    art != null ? art.optString("name", "Unknown") : "Unknown",
                    art != null ? art.optString("id", "") : "",
                    alb != null ? alb.optString("title", "") : "",
                    d.optInt("duration", 180), cover, d.optString("preview", ""), rank
            );
        } catch (Exception e) { return null; }
    }

    // ---------- SEARCH WITH YANDEX AUTOCORRECT ----------

    public static JSONObject searchAll(String rawQuery, String country) {
        JSONObject result = new JSONObject();
        try {
            String q = rawQuery == null ? "" : rawQuery.trim();
            if (q.isEmpty()) {
                result.put("tracks", new JSONArray());
                result.put("similarTracks", new JSONArray());
                result.put("didYouMean", JSONObject.NULL);
                return result;
            }
            String expanded = expandAliases(q);
            String cc = country == null ? "RU" : country.toUpperCase(Locale.ROOT);
            String[] allWords = norm(expanded).split(" ");
            List<String> coreList = new ArrayList<>();
            List<String> modList = new ArrayList<>();
            for (String w : allWords) {
                if (w.length() < 2) continue;
                if (STYLE_MODS.contains(w)) modList.add(w);
                else coreList.add(w);
            }
            String coreQuery = (!modList.isEmpty() && coreList.size() >= 2) ? String.join(" ", coreList) : "";
            boolean allowDeriv = !modList.isEmpty() || STYLE_ALLOW_RE.matcher(expanded).find();

            Future<List<JSONObject>> dzF = POOL.submit(() -> searchDeezer(expanded, 16));
            Future<List<JSONObject>> dzCoreF = !coreQuery.isEmpty()
                    ? POOL.submit(() -> searchDeezer(coreQuery, 10))
                    : null;
            boolean isCis = "RU".equals(cc) || "KZ".equals(cc) || "UA".equals(cc)
                    || expanded.toLowerCase(Locale.ROOT).matches(".*(hardtekk|hardstyle|jumpstyle|cops attack|sorry jack|bass boosted|o my god).*");
            Future<List<JSONObject>> ymF = isCis
                    ? POOL.submit(() -> searchYandex(q, 14))
                    : POOL.submit(() -> new ArrayList<JSONObject>());
            Future<List<JSONObject>> itF = POOL.submit(() -> searchItunes(expanded, cc, 10));
            Future<List<JSONObject>> mzF = isCis
                    ? POOL.submit(() -> searchMuzofondTracks(expanded, 8, allowDeriv))
                    : POOL.submit(() -> new ArrayList<JSONObject>());
            Future<List<JSONObject>> hmF = isCis
                    ? POOL.submit(() -> searchHitmoTracks(expanded, 8, allowDeriv))
                    : POOL.submit(() -> new ArrayList<JSONObject>());
            Future<List<JSONObject>> hmCoreF = (isCis && !coreQuery.isEmpty())
                    ? POOL.submit(() -> searchHitmoTracks(coreQuery, 8, allowDeriv))
                    : null;

            List<JSONObject> dz = safeGet(dzF, new ArrayList<>());
            List<JSONObject> dzCore = dzCoreF != null ? safeGet(dzCoreF, new ArrayList<>()) : new ArrayList<>();
            List<JSONObject> ym = safeGet(ymF, new ArrayList<>());
            List<JSONObject> it = safeGet(itF, new ArrayList<>());
            List<JSONObject> mz = safeGet(mzF, new ArrayList<>());
            List<JSONObject> hm = safeGet(hmF, new ArrayList<>());
            List<JSONObject> hmCore = hmCoreF != null ? safeGet(hmCoreF, new ArrayList<>()) : new ArrayList<>();

            Map<String, JSONObject> dedup = new LinkedHashMap<>();
            List<JSONObject> merged = new ArrayList<>();
            merged.addAll(dz);
            merged.addAll(dzCore);
            merged.addAll(ym);
            merged.addAll(it);
            merged.addAll(mz);
            merged.addAll(hm);
            merged.addAll(hmCore);
            for (JSONObject t : merged) {
                String fp = fingerprint(t.optString("artist"), t.optString("title"));
                JSONObject prev = dedup.get(fp);
                if (prev == null) {
                    dedup.put(fp, t);
                } else {
                    int prevRank = prev.optInt("rawRank", 0);
                    int nextRank = t.optInt("rawRank", 0);
                    boolean preferNext = (prev.optString("id").startsWith("yandex_") && t.optString("id").startsWith("deezer_"))
                            || nextRank > prevRank;
                    if (preferNext) {
                        if (t.optString("coverUrl").isEmpty()) t.put("coverUrl", prev.optString("coverUrl"));
                        if (nextRank < prevRank) t.put("rawRank", prevRank);
                        dedup.put(fp, t);
                    }
                }
            }

            String[] qToks = norm(expanded).split(" ");
            List<JSONObject> ranked = new ArrayList<>(dedup.values());
            final List<String> finalCore = coreList;
            final List<String> finalMods = modList;
            Collections.sort(ranked, (a, b) -> Double.compare(
                    scoreTrack(b, q, expanded, qToks, finalCore, finalMods),
                    scoreTrack(a, q, expanded, qToks, finalCore, finalMods)
            ));
            List<JSONObject> top = new ArrayList<>();
            for (JSONObject t : ranked) {
                if (scoreTrack(t, q, expanded, qToks, finalCore, finalMods) > -2.5) top.add(t);
                if (top.size() >= 12) break;
            }

            // DidYouMean autocorrect from Yandex #1 (e.g. "люблю обнимать" -> "Любить Обнимать")
            String didYouMean = null;
            if (!ym.isEmpty()) {
                JSONObject ymTop = ym.get(0);
                String yt = norm(ymTop.optString("title"));
                String qn = norm(q);
                if (!yt.isEmpty() && !yt.equals(qn) && !norm(ymTop.optString("artist")).equals(qn)) {
                    didYouMean = ymTop.optString("title") + " — " + ymTop.optString("artist");
                    String ymFp = fingerprint(ymTop.optString("artist"), ymTop.optString("title"));
                    JSONObject promote = dedup.get(ymFp);
                    if (promote != null) {
                        top.remove(promote);
                        top.add(0, promote);
                    }
                }
            }

            // Similar tracks from #1 hit
            List<JSONObject> similar = new ArrayList<>();
            if (!top.isEmpty()) {
                JSONObject seed = top.get(0);
                Set<String> topFps = new HashSet<>();
                for (int i = 0; i < Math.min(5, top.size()); i++) {
                    topFps.add(fingerprint(top.get(i).optString("artist"), top.get(i).optString("title")));
                }
                List<String> oneSeed = Collections.singletonList(seed.optString("artist").split("[,&]")[0].trim());
                similar = buildRecommendations(oneSeed, topFps, Collections.emptySet(), 14, false);
            }

            result.put("tracks", new JSONArray(top.subList(0, Math.min(12, top.size()))));
            result.put("similarTracks", new JSONArray(similar));
            result.put("didYouMean", didYouMean == null ? JSONObject.NULL : didYouMean);
        } catch (Exception e) {
            try {
                result.put("tracks", new JSONArray());
                result.put("similarTracks", new JSONArray());
                result.put("error", e.getMessage());
            } catch (Exception ignored) {}
        }
        return result;
    }

    private static double scoreTrack(JSONObject t, String rawQ, String expanded, String[] toks, List<String> coreList, List<String> modList) {
        String nt = norm(t.optString("title"));
        String na = norm(t.optString("artist"));
        String nq = norm(rawQ);
        String np = norm(expanded);
        String corePhrase = (!modList.isEmpty() && coreList.size() >= 2) ? String.join(" ", coreList) : "";
        double score = 0;
        boolean exactArt = false;
        for (String p : na.split("\\s*(?:,|&)\\s*")) {
            if (p.equals(nq) || p.equals(np)) { exactArt = true; break; }
        }
        if (exactArt) score += t.optInt("rawRank", 0) >= 120000 ? 3.2 : 2.1;
        if (nt.equals(nq) || nt.equals(np)) score += 3.0;
        else if (!corePhrase.isEmpty() && (nt.equals(corePhrase) || nt.startsWith(corePhrase + " ") || nt.startsWith(corePhrase + "("))) score += 2.6;
        else if (nt.startsWith(nq) && nq.length() >= 3) score += 1.1;
        else if (nt.contains(nq) && nq.length() >= 3) score += 0.6;

        String[] tw = nt.split(" ");
        String[] aw = na.split(" ");
        if (!corePhrase.isEmpty()) {
            int cHits = 0;
            for (String ct : coreList) {
                if (fuzzyHit(ct, nt, tw) || fuzzyHit(ct, na, aw)) cHits++;
            }
            if (cHits < coreList.size()) {
                score -= 4.5 * (coreList.size() - cHits);
            } else {
                score += 1.6;
                if (STYLE_ALLOW_RE.matcher(t.optString("title") + " " + t.optString("artist")).find()) score += 1.15;
            }
        }
        int matched = 0;
        int valid = 0;
        for (String tok : toks) {
            if (tok.length() < 2) continue;
            valid++;
            if (fuzzyHit(tok, nt, tw) || fuzzyHit(tok, na, aw)) matched++;
        }
        if (valid > 0 && matched == 0) return -10.0;
        if (valid > 0) {
            double cov = (double) matched / valid;
            score += cov * 1.5;
            if (valid >= 2 && cov >= 0.99) score += 2.0;
        }
        score += Math.min(2.2, (t.optInt("rawRank", 0) / 340000.0) * 1.1);
        boolean wantsDeriv = DERIVATIVE_RE.matcher(rawQ).find() || STYLE_ALLOW_RE.matcher(rawQ).find() || STYLE_ALLOW_RE.matcher(expanded).find();
        if (!wantsDeriv && DERIVATIVE_RE.matcher(t.optString("title")).find()) score -= 0.7;
        if (t.optString("title").contains(" — ")) score -= 0.9;
        return score;
    }

    private static List<JSONObject> searchDeezer(String q, int limit) {
        List<JSONObject> out = new ArrayList<>();
        try {
            String raw = httpGet("https://api.deezer.com/search?q=" + enc(q) + "&limit=" + limit + "&order=RANKING", null, 4500);
            JSONArray data = new JSONObject(raw).optJSONArray("data");
            if (data != null) {
                for (int i = 0; i < data.length(); i++) {
                    JSONObject t = mapDeezerTrack(data.getJSONObject(i));
                    if (t != null) out.add(t);
                }
            }
        } catch (Exception ignored) {}
        return out;
    }

    private static List<JSONObject> searchYandex(String q, int limit) {
        List<JSONObject> out = new ArrayList<>();
        try {
            Map<String, String> h = Collections.singletonMap("User-Agent", "Yandex-Music-API");
            String raw = httpGet("https://api.music.yandex.net/search?type=track&text=" + enc(q) + "&page=0", h, 3500);
            JSONArray arr = new JSONObject(raw).getJSONObject("result").getJSONObject("tracks").optJSONArray("results");
            if (arr == null) return out;
            for (int i = 0; i < arr.length() && out.size() < limit; i++) {
                JSONObject tr = arr.getJSONObject(i);
                JSONArray artists = tr.optJSONArray("artists");
                StringBuilder ab = new StringBuilder();
                if (artists != null) {
                    for (int j = 0; j < artists.length(); j++) {
                        String n = artists.getJSONObject(j).optString("name", "").trim();
                        if (!n.isEmpty()) { if (ab.length() > 0) ab.append(", "); ab.append(n); }
                    }
                }
                if (ab.length() == 0) continue;
                int dur = Math.max(0, tr.optInt("durationMs", 180000) / 1000);
                out.add(makeTrack(
                        "yandex_" + tr.optString("id"), "yandex", tr.optString("title"),
                        ab.toString(), "", "", dur, toYandexCover(tr.optString("coverUri")),
                        "", Math.max(120000, 340000 - i * 28000)
                ));
            }
        } catch (Exception ignored) {}
        return out;
    }

    private static List<JSONObject> searchItunes(String q, String cc, int limit) {
        List<JSONObject> out = new ArrayList<>();
        try {
            String raw = httpGet("https://itunes.apple.com/search?term=" + enc(q) + "&country=" + cc + "&entity=song&limit=" + limit, null, 4000);
            JSONArray arr = new JSONObject(raw).optJSONArray("results");
            if (arr == null) return out;
            for (int i = 0; i < arr.length(); i++) {
                JSONObject it = arr.getJSONObject(i);
                String title = it.optString("trackName");
                String artist = it.optString("artistName");
                if (title.isEmpty() || artist.isEmpty()) continue;
                String cover = it.optString("artworkUrl100", "").replace("100x100bb", "500x500bb");
                out.add(makeTrack(
                        "itunes_" + it.optString("trackId"), "itunes", title, artist,
                        "", it.optString("collectionName", ""), it.optInt("trackTimeMillis", 180000) / 1000,
                        cover, it.optString("previewUrl", ""), 0
                ));
            }
        } catch (Exception ignored) {}
        return out;
    }

    // ---------- RECOMMENDATIONS ----------

    public static JSONObject getRadio(JSONArray seedsArr, JSONArray excludeArr, int limit, boolean playlistOnly, JSONArray penalizeArr) {
        JSONObject res = new JSONObject();
        try {
            List<String> seeds = new ArrayList<>();
            if (seedsArr != null) {
                for (int i = 0; i < seedsArr.length() && seeds.size() < 6; i++) {
                    String s = seedsArr.optString(i, "").trim();
                    if (s.length() >= 2) seeds.add(s);
                }
            }
            Set<String> excl = new HashSet<>();
            if (excludeArr != null) {
                for (int i = 0; i < excludeArr.length(); i++) {
                    String x = norm(excludeArr.optString(i, ""));
                    if (!x.isEmpty()) excl.add(x);
                }
            }
            Set<String> penalized = new HashSet<>();
            if (penalizeArr != null) {
                for (int i = 0; i < penalizeArr.length(); i++) {
                    String p = norm(penalizeArr.optString(i, ""));
                    if (p.length() >= 2) penalized.add(p);
                }
            }
            List<JSONObject> tracks = buildRecommendations(seeds, excl, penalized, Math.min(20, Math.max(4, limit)), playlistOnly);
            res.put("tracks", new JSONArray(tracks));
        } catch (Exception e) {
            try { res.put("tracks", new JSONArray()); } catch (Exception ignored) {}
        }
        return res;
    }

    private static List<JSONObject> buildRecommendations(List<String> rawSeeds, Set<String> excludeFps, Set<String> penalized, int limit, boolean playlistOnly) {
        List<String> seedIds = new ArrayList<>();
        Set<String> seedNorms = new HashSet<>();
        int ruCount = 0;
        for (String s : rawSeeds) {
            String expanded = expandAliases(s);
            seedNorms.add(norm(expanded));
            if (isRuArtist(expanded)) ruCount++;
        }
        boolean mostlyRu = !rawSeeds.isEmpty() && ruCount * 2 >= rawSeeds.size();

        List<Future<String>> idFutures = new ArrayList<>();
        for (int i = 0; i < Math.min(4, rawSeeds.size()); i++) {
            String name = expandAliases(rawSeeds.get(i));
            idFutures.add(POOL.submit(() -> findDeezerArtistId(name)));
        }
        for (Future<String> f : idFutures) {
            String id = safeGet(f, "");
            if (!id.isEmpty() && !seedIds.contains(id)) seedIds.add(id);
        }

        Map<String, Integer> coOcc = new HashMap<>();
        Set<String> discoveredCollabs = new HashSet<>();
        Map<String, JSONObject> pool = new LinkedHashMap<>();
        List<Future<List<JSONObject>>> radFutures = new ArrayList<>();
        for (String aid : seedIds) {
            radFutures.add(POOL.submit(() -> fetchDeezerArtistRadio(aid, 16)));
        }
        if (mostlyRu) {
            for (int i = 0; i < Math.min(4, rawSeeds.size()); i++) {
                String sn = rawSeeds.get(i);
                radFutures.add(POOL.submit(() -> searchYandex(sn, 10)));
            }
        }
        for (Future<List<JSONObject>> f : radFutures) {
            List<JSONObject> batch = safeGet(f, new ArrayList<>());
            Set<String> seenArt = new HashSet<>();
            for (JSONObject t : batch) {
                String[] artParts = t.optString("artist").split("\\s*(?:,|&|\\bfeat\\.?|\\bft\\.?)\\s*");
                String lead = artParts.length > 0 ? norm(artParts[0]) : "";
                if (!lead.isEmpty() && seenArt.add(lead)) {
                    coOcc.put(lead, coOcc.getOrDefault(lead, 0) + 1);
                }
                boolean hasSeed = false;
                for (String p : artParts) {
                    String pn = norm(p);
                    if (pn.length() >= 2 && seedNorms.contains(pn)) { hasSeed = true; break; }
                }
                if (hasSeed && artParts.length >= 2) {
                    for (int k = 1; k < Math.min(3, artParts.length); k++) {
                        String cn = norm(artParts[k]);
                        if (cn.length() >= 2 && !seedNorms.contains(cn) && !penalized.contains(cn)) {
                            discoveredCollabs.add(cn);
                        }
                    }
                }
                String fp = fingerprint(t.optString("artist"), t.optString("title"));
                if (!pool.containsKey(fp)) {
                    // Collapse collab dupes like "Юпи - Ангел" vs "mermiledim, Юпи - Ангел"
                    String tn = norm(stripParens(t.optString("title")));
                    int td = t.optInt("duration", 0);
                    boolean dupFound = false;
                    if (tn.length() >= 2) {
                        for (JSONObject prev : pool.values()) {
                            if (!tn.equals(norm(stripParens(prev.optString("title"))))) continue;
                            int pd = prev.optInt("duration", 0);
                            if (td > 0 && pd > 0 && Math.abs(td - pd) > 8) continue;
                            String pna = norm(prev.optString("artist"));
                            for (String ap : artParts) {
                                String apn = norm(ap);
                                if (apn.length() >= 2 && pna.contains(apn)) { dupFound = true; break; }
                            }
                            if (dupFound) break;
                        }
                    }
                    if (!dupFound) pool.put(fp, t);
                }
            }
        }

        List<JSONObject> filtered = new ArrayList<>();
        for (Map.Entry<String, JSONObject> e : pool.entrySet()) {
            JSONObject t = e.getValue();
            if (excludeFps.contains(norm(e.getKey())) || excludeFps.contains(e.getKey()) || excludeFps.contains(norm(t.optString("id")))) continue;
            if (DERIVATIVE_RE.matcher(t.optString("title")).find()) continue;
            if (t.optString("title").contains(" — ")) continue;
            int dur = t.optInt("duration", 180);
            if (dur > 0 && (dur < 65 || dur > 540)) continue;
            if (t.optString("artist").split(",").length >= 5) continue;

            String lead = t.optString("artist").split("[,&]")[0].trim();
            String lk = norm(lead);
            int co = coOcc.getOrDefault(lk, 1);
            if (mostlyRu && !seedNorms.contains(lk) && !discoveredCollabs.contains(lk) && !isRuArtist(lead) && !t.optString("title").matches(".*[\\u0400-\\u04FF].*") && co < 2) {
                continue;
            }
            filtered.add(t);
        }

        List<JSONObject> withoutPenalized = new ArrayList<>();
        for (JSONObject t : filtered) {
            boolean skip = false;
            if (!penalized.isEmpty()) {
                for (String p : t.optString("artist").split("\\s*(?:,|&|\\bfeat\\.?|\\bft\\.?)\\s*")) {
                    if (penalized.contains(norm(p))) { skip = true; break; }
                }
            }
            if (!skip) withoutPenalized.add(t);
        }
        if (withoutPenalized.size() >= 6) filtered = withoutPenalized;

        Collections.sort(filtered, (a, b) -> {
            double sa = recScore(a, seedNorms, discoveredCollabs, penalized, coOcc, playlistOnly);
            double sb = recScore(b, seedNorms, discoveredCollabs, penalized, coOcc, playlistOnly);
            return Double.compare(sb, sa);
        });

        Map<String, Integer> artCounts = new HashMap<>();
        List<JSONObject> out = new ArrayList<>();
        for (JSONObject t : filtered) {
            String k = norm(t.optString("artist").split("[,&]")[0]);
            int c = artCounts.getOrDefault(k, 0);
            if (c >= 2) continue;
            artCounts.put(k, c + 1);
            out.add(t);
            if (out.size() >= limit) break;
        }
        return out;
    }

    private static double recScore(JSONObject t, Set<String> seedNorms, Set<String> collabs, Set<String> penalized, Map<String, Integer> coOcc, boolean playlistOnly) {
        String[] parts = t.optString("artist").split("\\s*(?:,|&|\\bfeat\\.?|\\bft\\.?)\\s*");
        String lk = parts.length > 0 ? norm(parts[0]) : "";
        int co = coOcc.getOrDefault(lk, 1);
        double rank = Math.max(45000, t.optInt("rawRank", 0));
        double boost = 1.0 + Math.min(2, co - 1) * 0.42;
        if (seedNorms.contains(lk)) boost *= (playlistOnly ? 1.38 : 1.34);
        else {
            for (String p : parts) {
                if (collabs.contains(norm(p))) { boost *= 1.25; break; }
            }
        }
        for (String p : parts) {
            if (penalized.contains(norm(p))) { boost *= 0.16; break; }
        }
        return rank * boost * (0.88 + Math.random() * 0.24);
    }

    private static String findDeezerArtistId(String name) {
        try {
            String raw = httpGet("https://api.deezer.com/search/artist?q=" + enc(name) + "&limit=4&order=RANKING", null, 3800);
            JSONArray data = new JSONObject(raw).optJSONArray("data");
            if (data == null || data.length() == 0) return "";
            String target = norm(name);
            for (int i = 0; i < data.length(); i++) {
                JSONObject a = data.getJSONObject(i);
                if (norm(a.optString("name")).equals(target)) return a.optString("id");
            }
            for (int i = 0; i < data.length(); i++) {
                JSONObject a = data.getJSONObject(i);
                String n = norm(a.optString("name"));
                int minL = Math.min(n.length(), target.length());
                int maxL = Math.max(n.length(), target.length());
                if (minL >= 4 && (double) minL / maxL >= 0.65 && (n.contains(target) || target.contains(n))) {
                    return a.optString("id");
                }
            }
        } catch (Exception ignored) {}
        return "";
    }

    private static List<JSONObject> fetchDeezerArtistRadio(String artistId, int limit) {
        List<JSONObject> out = new ArrayList<>();
        try {
            Future<String> topF = POOL.submit(() -> httpGet("https://api.deezer.com/artist/" + artistId + "/top?limit=8", null, 3800));
            Future<String> relF = POOL.submit(() -> httpGet("https://api.deezer.com/artist/" + artistId + "/related?limit=5", null, 3800));
            String topRaw = safeGet(topF, "");
            if (!topRaw.isEmpty()) {
                JSONArray d = new JSONObject(topRaw).optJSONArray("data");
                if (d != null) for (int i = 0; i < d.length(); i++) { JSONObject t = mapDeezerTrack(d.getJSONObject(i)); if (t != null) out.add(t); }
            }
            String relRaw = safeGet(relF, "");
            if (!relRaw.isEmpty()) {
                JSONArray rels = new JSONObject(relRaw).optJSONArray("data");
                if (rels != null) {
                    List<Future<String>> rf = new ArrayList<>();
                    for (int i = 0; i < Math.min(4, rels.length()); i++) {
                        String rid = rels.getJSONObject(i).optString("id");
                        rf.add(POOL.submit(() -> httpGet("https://api.deezer.com/artist/" + rid + "/top?limit=5", null, 3600)));
                    }
                    for (Future<String> f : rf) {
                        String rRaw = safeGet(f, "");
                        if (rRaw.isEmpty()) continue;
                        JSONArray d = new JSONObject(rRaw).optJSONArray("data");
                        if (d != null) for (int j = 0; j < d.length(); j++) { JSONObject t = mapDeezerTrack(d.getJSONObject(j)); if (t != null) out.add(t); }
                    }
                }
            }
        } catch (Exception ignored) {}
        return out.subList(0, Math.min(limit, out.size()));
    }

    // ---------- FULL MP3 STREAM RESOLVER (NO SERVER!) ----------

    public static ResolvedStream resolveFullStream(String artist, String title, int expectedDur, String excludeKind) {
        String cleanArt = artist == null ? "" : artist.replaceAll("[,&]", " ").replaceAll("(?i)\\b(?:feat|ft)\\.?", " ").replaceAll("\\s+", " ").trim();
        String cleanTitle = stripEditionNoise(title);
        if (cleanTitle.isEmpty()) return null;
        String ck = cleanArt.toLowerCase(Locale.ROOT) + "::" + cleanTitle.toLowerCase(Locale.ROOT) + "::" + (excludeKind == null ? "" : excludeKind);
        CacheEntry cached = STREAM_CACHE.get(ck);
        if (cached != null && cached.expiresAt > System.currentTimeMillis()) {
            return cached.stream;
        }

        CompletionService<ResolvedStream> ecs = new ExecutorCompletionService<>(POOL);
        int submitted = 0;
        if (!"muzofond".equals(excludeKind)) {
            ecs.submit(() -> searchMuzofondBest(cleanArt, cleanTitle, expectedDur));
            submitted++;
        }
        if (!"hitmo".equals(excludeKind)) {
            ecs.submit(() -> searchHitmoBest(cleanArt, cleanTitle, expectedDur));
            submitted++;
        }

        ResolvedStream winner = null;
        for (int i = 0; i < submitted; i++) {
            try {
                ResolvedStream r = ecs.take().get();
                if (r != null) {
                    winner = r;
                    break;
                }
            } catch (Exception ignored) {}
        }
        if (winner != null) {
            STREAM_CACHE.put(ck, new CacheEntry(winner, 20 * 60 * 1000L));
        }
        return winner;
    }

    private static String fetchMuzofondHtml(String rawQuery, int timeoutMs) {
        String cleaned = sanitizeMuzofondQuery(rawQuery);
        if (cleaned.length() < 2) return "";
        try {
            return httpGet("https://muzofond.fm/search/" + enc(cleaned), null, timeoutMs);
        } catch (Exception e) {
            return "";
        }
    }

    private static List<JSONObject> searchMuzofondTracks(String rawQuery, int limit, boolean allowDerivative) {
        List<JSONObject> out = new ArrayList<>();
        try {
            String cleaned = sanitizeMuzofondQuery(rawQuery);
            if (cleaned.length() < 2) return out;
            String html = fetchMuzofondHtml(cleaned, 4500);
            if (html.isEmpty() || CAPTCHA_RE.matcher(html).find()) return out;
            String[] parts = MZ_SPLIT_RE.split(html);
            String nq = norm(cleaned);
            String[] qWords = nq.split(" ");
            boolean wantsDeriv = allowDerivative || DERIVATIVE_RE.matcher(cleaned).find() || STYLE_ALLOW_RE.matcher(cleaned).find();
            Set<String> seen = new HashSet<>();
            for (int i = 1; i < parts.length && out.size() < limit; i++) {
                String block = parts[i];
                Matcher um = MZ_URL_RE.matcher(block);
                Matcher tm = MZ_TRACK_RE.matcher(block);
                if (!um.find() || !tm.find()) continue;
                Matcher dm = MZ_DUR_RE.matcher(block);
                int dur = dm.find() ? Integer.parseInt(dm.group(1)) : 0;
                if (dur > 0 && dur < 45) continue;
                String title = decodeEntities(tm.group(1).replaceAll("<[^>]+>", "").trim())
                        .replaceAll("(?i)\\s*\\([^)]*\\b(?:19|20)\\d{2}\\s*\\)\\s*$", "").trim();
                if (title.isEmpty()) continue;
                if (!wantsDeriv && DERIVATIVE_RE.matcher(title).find()) continue;
                Matcher am = MZ_ARTIST_RE.matcher(block);
                String artist = am.find() ? decodeEntities(am.group(1).replaceAll("<[^>]+>", "").trim()) : "Unknown";
                String nt = norm(title);
                String na = norm(artist);
                boolean allWords = true;
                for (String w : qWords) {
                    if (w.length() >= 2 && !nt.contains(w) && !na.contains(w)) { allWords = false; break; }
                }
                if (!nt.contains(nq) && !na.contains(nq) && !allWords) continue;
                String fp = na + "::" + nt;
                if (!seen.add(fp)) continue;
                Matcher idm = MZ_ID_RE.matcher(block);
                String id = idm.find() ? idm.group(1) : String.valueOf(i);
                out.add(makeTrack("mz_" + id, "muzofond", title, artist, "", "", dur > 0 ? dur : 180, "", "", 0));
            }
        } catch (Exception ignored) {}
        return out;
    }

    private static ResolvedStream searchMuzofondBest(String artist, String title, int expectedDur) {
        try {
            String q = expandAliases((artist + " " + title).trim());
            String html = fetchMuzofondHtml(q, 5000);
            if (!html.isEmpty() && CAPTCHA_RE.matcher(html).find()) return null;
            String[] parts = html.isEmpty() ? new String[0] : MZ_SPLIT_RE.split(html);
            if (parts.length <= 1 && !artist.isEmpty()) {
                String lead = artist.split(" ")[0];
                html = fetchMuzofondHtml((lead + " " + title).trim(), 4800);
                if (html.isEmpty() || CAPTCHA_RE.matcher(html).find()) return null;
                parts = MZ_SPLIT_RE.split(html);
            }
            double bestScore = -10;
            ResolvedStream best = null;
            for (int i = 1; i < parts.length; i++) {
                String block = parts[i];
                Matcher um = MZ_URL_RE.matcher(block);
                Matcher tm = MZ_TRACK_RE.matcher(block);
                if (!um.find() || !tm.find()) continue;
                String url = um.group(1);
                String candTitle = decodeEntities(tm.group(1).replaceAll("<[^>]+>", "").trim());
                Matcher am = MZ_ARTIST_RE.matcher(block);
                String candArt = am.find() ? decodeEntities(am.group(1).replaceAll("<[^>]+>", "").trim()) : "";
                Matcher dm = MZ_DUR_RE.matcher(block);
                int dur = dm.find() ? Integer.parseInt(dm.group(1)) : 0;
                double sc = scoreStreamCand(candArt, candTitle, dur, artist, title, expectedDur);
                if (sc > bestScore) {
                    bestScore = sc;
                    best = new ResolvedStream(url, "muzofond", "https://muzofond.fm/", dur > 0 ? dur : expectedDur);
                }
            }
            return bestScore >= 1.8 ? best : null;
        } catch (Exception e) { return null; }
    }

    private static String[] fetchHitmoWithBase(String rawQuery, int timeoutMs) {
        String cleanQ = sanitizeSearchToken(rawQuery);
        if (cleanQ.length() < 2) return null;
        for (String base : HITMO_BASES) {
            try {
                String html = httpGet(base + "/search?q=" + enc(cleanQ), null, timeoutMs);
                if (html != null && !html.isEmpty() && !CAPTCHA_RE.matcher(html).find()) {
                    return new String[]{base, html};
                }
            } catch (Exception ignored) {}
        }
        return null;
    }

    private static List<JSONObject> searchHitmoTracks(String rawQuery, int limit, boolean allowDerivative) {
        List<JSONObject> out = new ArrayList<>();
        try {
            String cleaned = sanitizeSearchToken(rawQuery);
            if (cleaned.length() < 2) return out;
            String[] pair = fetchHitmoWithBase(cleaned, 4500);
            if (pair == null) return out;
            String base = pair[0];
            Matcher m = HITMO_LI_RE.matcher(pair[1]);
            String nq = norm(cleaned);
            String[] qWords = nq.split(" ");
            boolean wantsDeriv = allowDerivative || DERIVATIVE_RE.matcher(cleaned).find() || STYLE_ALLOW_RE.matcher(cleaned).find();
            Set<String> seen = new HashSet<>();
            while (m.find() && out.size() < limit) {
                try {
                    String block = m.group(0);
                    Matcher mm = HITMO_META_RE.matcher(block);
                    if (!mm.find()) continue;
                    JSONObject meta = new JSONObject(decodeEntities(mm.group(1)));
                    String title = meta.optString("title", "").replaceAll("(?i)\\s*\\([^)]*\\b(?:19|20)\\d{2}\\s*\\)\\s*$", "").trim();
                    String artist = meta.optString("artist", "Unknown").trim();
                    if (title.isEmpty()) continue;
                    if (!wantsDeriv && DERIVATIVE_RE.matcher(title).find()) continue;
                    int dur = 0;
                    Matcher dm = HITMO_DUR_RE.matcher(block);
                    if (dm.find()) {
                        String[] p = dm.group(1).trim().split(":");
                        if (p.length == 2) dur = Integer.parseInt(p[0]) * 60 + Integer.parseInt(p[1]);
                    }
                    if (dur > 0 && dur < 45) continue;
                    String nt = norm(title);
                    String na = norm(artist);
                    boolean allWords = true;
                    for (String w : qWords) {
                        if (w.length() >= 2 && !nt.contains(w) && !na.contains(w)) { allWords = false; break; }
                    }
                    if (!nt.contains(nq) && !na.contains(nq) && !allWords) continue;
                    if (!seen.add(na + "::" + nt)) continue;
                    String img = meta.optString("img", "");
                    if (!img.startsWith("http")) img = img.startsWith("/") ? base + img : "";
                    out.add(makeTrack("hm_" + meta.optString("id", String.valueOf(out.size())), "hitmo", title, artist, "", "", dur > 0 ? dur : 180, img, "", 0));
                } catch (Exception ignored) {}
            }
        } catch (Exception ignored) {}
        return out;
    }

    private static ResolvedStream searchHitmoBest(String artist, String title, int expectedDur) {
        try {
            String q = expandAliases((artist + " " + title).trim());
            String[] pair = fetchHitmoWithBase(q, 4500);
            if (pair == null) return null;
            String base = pair[0];
            Matcher m = HITMO_LI_RE.matcher(pair[1]);
            if (!m.find() && !artist.isEmpty()) {
                String lead = artist.split(" ")[0];
                pair = fetchHitmoWithBase((lead + " " + title).trim(), 4500);
                if (pair == null) return null;
                base = pair[0];
                m = HITMO_LI_RE.matcher(pair[1]);
            } else {
                m.reset();
            }
            double bestScore = -10;
            ResolvedStream best = null;
            while (m.find()) {
                try {
                    String block = m.group(0);
                    Matcher mm = HITMO_META_RE.matcher(block);
                    if (!mm.find()) continue;
                    JSONObject meta = new JSONObject(decodeEntities(mm.group(1)));
                    String url = meta.optString("url", "");
                    Matcher dlm = HITMO_DL_RE.matcher(block);
                    if (dlm.find()) url = base + dlm.group(1);
                    else if (url.startsWith("/")) url = base + url;
                    if (!url.startsWith("http")) continue;
                    url = url.replaceFirst("^http://", "https://");
                    String candTitle = meta.optString("title", "");
                    String candArt = meta.optString("artist", "");
                    int dur = 0;
                    Matcher dm = HITMO_DUR_RE.matcher(block);
                    if (dm.find()) {
                        String[] p = dm.group(1).trim().split(":");
                        if (p.length == 2) dur = Integer.parseInt(p[0]) * 60 + Integer.parseInt(p[1]);
                    }
                    double sc = scoreStreamCand(candArt, candTitle, dur, artist, title, expectedDur);
                    if (sc > bestScore) {
                        bestScore = sc;
                        best = new ResolvedStream(url, "hitmo", base + "/", dur > 0 ? dur : expectedDur);
                    }
                } catch (Exception ignored) {}
            }
            return bestScore >= 1.8 ? best : null;
        } catch (Exception e) { return null; }
    }

    private static double scoreStreamCand(String ca, String ct, int dur, String ta, String tt, int expectedDur) {
        if (expectedDur >= 70 && dur > 0 && dur <= 45) return -10.0;
        String nct = norm(stripParens(ct));
        String ntt = norm(stripParens(tt));
        if (nct.isEmpty() || ntt.isEmpty()) return -10.0;
        double sc = 0;
        if (nct.equals(ntt)) sc += 2.2;
        else if (ntt.length() >= 3 && (nct.contains(ntt) || ntt.contains(nct))) sc += 1.2;
        else return -10.0;

        String nca = norm(ca);
        String[] toks = norm(ta).split(" ");
        int hits = 0, valid = 0;
        for (String tok : toks) {
            if (tok.length() < 2 || "feat".equals(tok) || "ft".equals(tok) || "the".equals(tok)) continue;
            valid++;
            if (nca.contains(tok) || nct.contains(tok)) hits++;
        }
        if (valid > 0) {
            if (hits == 0) return -10.0;
            sc += ((double) hits / valid) * 2.0;
        }
        if (expectedDur >= 30 && dur >= 30) {
            int diff = Math.abs(dur - expectedDur);
            if (diff <= 4) sc += 1.2;
            else if (diff <= 10) sc += 0.6;
            else if (diff > 45) sc -= 1.0;
        }
        if (!DERIVATIVE_RE.matcher(tt).find() && DERIVATIVE_RE.matcher(ct).find()) sc -= 1.3;
        return sc;
    }

    // ---------- LYRICS (LRCLIB + MEGALOBIZ + OVH) ----------

    public static String getLyricsJson(String artist, String title, int duration) {
        String cleanTitle = stripParens(title);
        if (cleanTitle.isEmpty()) cleanTitle = title == null ? "" : title.trim();
        String ck = (artist == null ? "" : artist.toLowerCase(Locale.ROOT)) + "::" + cleanTitle.toLowerCase(Locale.ROOT);
        String cached = LYRICS_CACHE.get(ck);
        if (cached != null) return cached;

        String[] parts = (artist == null ? "" : artist).split("\\s*(?:,|&|\\bfeat\\.?|\\bft\\.?)\\s*");
        String lead = parts.length > 0 ? parts[0].trim() : "";
        String second = parts.length > 1 ? parts[1].trim() : "";
        String artistNoSpace = artist == null ? "" : artist.replaceAll("\\s*,\\s*", ",").trim();

        // Двухэтапный поиск без само-троттлинга LRCLIB:
        // Этап 1 (~200–500 мс): прямой индекс /api/get БЕЗ duration (lead + second + noSpace "FORTUNA 812,elox1m") + OVH.
        final String ct = cleanTitle;
        JSONObject bestPlain = null;
        CompletionService<JSONObject> t1 = new ExecutorCompletionService<>(POOL);
        int n1 = 0;
        t1.submit(() -> fetchLrcLib(lead, artist, ct, duration, true)); n1++;
        if (!second.isEmpty()) { t1.submit(() -> fetchLrcLib(second, artist, ct, duration, true)); n1++; }
        if (!artistNoSpace.isEmpty() && !artistNoSpace.equals(lead) && artistNoSpace.contains(",")) {
            t1.submit(() -> fetchLrcLib(artistNoSpace, artist, ct, duration, true)); n1++;
        }
        t1.submit(() -> fetchOvh(lead, ct)); n1++;
        for (int i = 0; i < n1; i++) {
            try {
                JSONObject r = t1.take().get();
                if (r == null) continue;
                if (r.optString("syncedLyrics", "").length() > 10) {
                    String json = r.toString();
                    LYRICS_CACHE.put(ck, json);
                    return json;
                }
                if (bestPlain == null && r.optString("plainLyrics", "").length() > 20) bestPlain = r;
            } catch (Exception ignored) {}
        }

        // Этап 2 (только если /api/get не дал synced): короткий дедлайн, чтобы не вешать UI!
        int t2Ms = bestPlain != null ? 2400 : 4000;
        CompletionService<JSONObject> t2 = new ExecutorCompletionService<>(POOL);
        int n2 = 0;
        t2.submit(() -> fetchLrcLib(lead, artist, ct, duration, false, t2Ms)); n2++;
        if (!second.isEmpty()) {
            t2.submit(() -> fetchLrcLib(second, artist, ct, duration, false, t2Ms)); n2++;
            t2.submit(() -> fetchOvh(second, ct)); n2++;
        }
        long deadline = System.currentTimeMillis() + t2Ms + 250;
        for (int i = 0; i < n2; i++) {
            try {
                long rem = Math.max(50, deadline - System.currentTimeMillis());
                Future<JSONObject> f = t2.poll(rem, TimeUnit.MILLISECONDS);
                if (f == null) break;
                JSONObject r = f.get();
                if (r == null) continue;
                if (r.optString("syncedLyrics", "").length() > 10) {
                    String json = r.toString();
                    LYRICS_CACHE.put(ck, json);
                    return json;
                }
                if (bestPlain == null && r.optString("plainLyrics", "").length() > 20) bestPlain = r;
            } catch (Exception ignored) {}
        }
        String out = bestPlain != null ? bestPlain.toString() : "{\"source\":\"none\",\"syncedLyrics\":\"\",\"plainLyrics\":\"\"}";
        if (bestPlain != null) LYRICS_CACHE.put(ck, out);
        return out;
    }

    private static JSONObject fetchLrcLib(String queryArtist, String fullArtist, String title, int dur, boolean exactGet) {
        return fetchLrcLib(queryArtist, fullArtist, title, dur, exactGet, exactGet ? 3800 : 4000);
    }

    private static JSONObject fetchLrcLib(String queryArtist, String fullArtist, String title, int dur, boolean exactGet, int timeoutMs) {
        try {
            if (queryArtist.isEmpty() || title.isEmpty()) return null;
            Map<String, String> h = new HashMap<>();
            h.put("User-Agent", LRC_UA);
            h.put("Accept", "application/json");
            // БЕЗ &duration= /api/get попадает напрямую в SQLite-индекс LRCLIB (~200–480 мс)
            String url = exactGet
                    ? "https://lrclib.net/api/get?artist_name=" + enc(queryArtist) + "&track_name=" + enc(title)
                    : "https://lrclib.net/api/search?q=" + enc((queryArtist + " " + title).trim());
            String raw = httpGet(url, h, timeoutMs);
            JSONArray list = exactGet ? new JSONArray().put(new JSONObject(raw)) : new JSONArray(raw);
            double bestScore = 1.6;
            JSONObject best = null;
            for (int i = 0; i < Math.min(10, list.length()); i++) {
                JSONObject it = list.getJSONObject(i);
                String sy = it.optString("syncedLyrics", "");
                String pl = it.optString("plainLyrics", "");
                if ("null".equals(sy)) sy = "";
                if ("null".equals(pl)) pl = "";
                if (sy.length() < 10 && pl.length() < 10) continue;
                double s1 = scoreLyrics(it.optString("trackName"), it.optString("artistName"), it.optInt("duration", 0), !sy.isEmpty(), title, fullArtist, dur);
                double s2 = scoreLyrics(it.optString("artistName"), it.optString("trackName"), it.optInt("duration", 0), !sy.isEmpty(), title, fullArtist, dur) - 0.1;
                double s = Math.max(s1, s2);
                if (s > bestScore) {
                    bestScore = s;
                    best = new JSONObject();
                    best.put("source", "lrclib");
                    best.put("syncedLyrics", sy);
                    best.put("plainLyrics", pl);
                }
            }
            return best;
        } catch (Exception e) { return null; }
    }

    private static JSONObject fetchOvh(String artist, String title) {
        try {
            if (artist.isEmpty() || title.isEmpty()) return null;
            Map<String, String> h = Collections.singletonMap("Accept", "application/json");
            String raw = httpGet("https://api.lyrics.ovh/v1/" + enc(artist) + "/" + enc(title), h, 4500);
            String plain = new JSONObject(raw).optString("lyrics", "").trim();
            if (plain.length() < 30) return null;
            JSONObject o = new JSONObject();
            o.put("source", "lyrics.ovh");
            o.put("syncedLyrics", "");
            o.put("plainLyrics", plain);
            return o;
        } catch (Exception e) { return null; }
    }

    private static double scoreLyrics(String ct, String ca, int cd, boolean hasSynced, String tt, String ta, int td) {
        String nct = norm(stripParens(ct));
        String ntt = norm(stripParens(tt));
        if (nct.isEmpty() || ntt.isEmpty()) return -1;
        double sc = 0;
        if (nct.equals(ntt)) sc += 2.6;
        else if (ntt.length() >= 3 && (nct.contains(ntt) || ntt.contains(nct))) sc += 1.05;
        else return -1;
        String nca = norm(ca);
        String[] toks = norm(ta).split(" ");
        int hits = 0, valid = 0;
        for (String tok : toks) {
            if (tok.length() < 2 || "feat".equals(tok) || "ft".equals(tok)) continue;
            valid++;
            if (nca.contains(tok)) hits++;
        }
        if (valid > 0 && hits == 0) return -0.5;
        if (valid > 0) sc += ((double) hits / valid) * 2.2;
        if (td > 20 && cd > 20) {
            int diff = Math.abs(cd - td);
            if (diff <= 3) sc += 1.4;
            else if (diff <= 8) sc += 0.7;
            else if (diff > 30) sc -= 1.4;
        }
        if (hasSynced) sc += 0.5;
        return sc;
    }

    private static <T> T safeGet(Future<T> f, T fallback) {
        try { return f.get(); } catch (Exception e) { return fallback; }
    }
}
