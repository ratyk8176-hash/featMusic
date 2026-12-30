import { NextRequest, NextResponse } from "next/server";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { readServerConfig } from "@/lib/server-config";
import { resolveHitmoFullTrack } from "@/lib/audio/providers/hitmo";
import { resolveMuzofondFullTrack } from "@/lib/audio/providers/muzofond";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface CachedStream {
  url: string;
  mimeType: string;
  kind: "yt-dlp" | "hitmo" | "muzofond";
  duration?: number;
  expiresAt: number;
}

const STREAM_CACHE = new Map<string, CachedStream>();
const STREAM_CACHE_MAX = 120;
const CACHE_TTL_MS = 25 * 60 * 1000;

let ytDlpAvailableCache: { ok: boolean; checkedAt: number } | null = null;
let ytDlpCooldownUntil = 0;
let lastKnownProxy = "";

function setCachedStream(key: string, entry: CachedStream): void {
  if (STREAM_CACHE.size >= STREAM_CACHE_MAX) {
    const oldestKey = STREAM_CACHE.keys().next().value;
    if (oldestKey !== undefined) STREAM_CACHE.delete(oldestKey);
  }
  STREAM_CACHE.set(key, entry);
}

function getYtDlpBinary(): string {
  const envPath = process.env.YT_DLP_PATH?.trim();
  if (envPath && envPath !== "yt-dlp") return envPath;
  const localWin = path.join(process.cwd(), "bin", "yt-dlp.exe");
  if (fs.existsSync(localWin)) return localWin;
  const localNix = path.join(process.cwd(), "bin", "yt-dlp");
  if (fs.existsSync(localNix)) return localNix;
  return "yt-dlp";
}

function checkYtDlpInstalled(): Promise<boolean> {
  if (ytDlpAvailableCache && Date.now() - ytDlpAvailableCache.checkedAt < 60_000) {
    return Promise.resolve(ytDlpAvailableCache.ok);
  }
  return new Promise((resolve) => {
    try {
      const proc = spawn(getYtDlpBinary(), ["--version"], {
        windowsHide: true,
        stdio: ["ignore", "pipe", "ignore"],
      });
      const timer = setTimeout(() => {
        proc.kill();
        ytDlpAvailableCache = { ok: false, checkedAt: Date.now() };
        resolve(false);
      }, 2500);
      proc.on("error", () => {
        clearTimeout(timer);
        ytDlpAvailableCache = { ok: false, checkedAt: Date.now() };
        resolve(false);
      });
      proc.on("close", (code) => {
        clearTimeout(timer);
        const ok = code === 0;
        ytDlpAvailableCache = { ok, checkedAt: Date.now() };
        resolve(ok);
      });
    } catch {
      ytDlpAvailableCache = { ok: false, checkedAt: Date.now() };
      resolve(false);
    }
  });
}

function isPrivateHost(host: string): boolean {
  const h = host.toLowerCase().replace(/^\[|\]$/g, "");
  return (
    h === "localhost" ||
    h === "localhost." ||
    h.endsWith(".localhost") ||
    h === "0.0.0.0" ||
    h === "::" ||
    h === "::1" ||
    h.startsWith("::ffff:127.") ||
    h.startsWith("::ffff:10.") ||
    h.startsWith("::ffff:192.168.") ||
    h.startsWith("::ffff:169.254.") ||
    /^::ffff:172\.(1[6-9]|2\d|3[0-1])\./.test(h) ||
    h.startsWith("fc") && h.includes(":") ||
    h.startsWith("fd") && h.includes(":") ||
    h.startsWith("fe80:") ||
    h.startsWith("127.") ||
    h.startsWith("10.") ||
    h.startsWith("192.168.") ||
    h.startsWith("169.254.") ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(h) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(h)
  );
}

function isSafeAudioHost(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "https:" && u.protocol !== "http:") return false;
    if (isPrivateHost(u.hostname)) return false;
    return true;
  } catch {
    return false;
  }
}

function isAllowedYtHost(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (!isSafeAudioHost(rawUrl)) return false;
    const h = u.hostname.toLowerCase();
    return (
      h.endsWith(".googlevideo.com") ||
      h.endsWith(".youtube.com") ||
      h.endsWith(".youtu.be") ||
      h.endsWith(".audius.co")
    );
  } catch {
    return false;
  }
}

function resolveWithYtDlp(searchQuery: string, proxy: string): Promise<CachedStream | null> {
  const failCooldownMs = proxy ? 25_000 : 45_000;
  return new Promise((resolve) => {
    const args = ["--no-playlist", "--no-warnings", "--quiet", "--socket-timeout", "5", "--retries", "1"];
    if (proxy) args.push("--proxy", proxy);
    args.push("-f", "bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio", "-g", `ytsearch1:${searchQuery}`);

    let stdout = "";
    let settled = false;
    const finish = (value: CachedStream | null) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    try {
      const proc = spawn(getYtDlpBinary(), args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
      const timer = setTimeout(() => {
        proc.kill();
        ytDlpCooldownUntil = Date.now() + failCooldownMs;
        finish(null);
      }, 8_000);
      proc.stdout.on("data", (chunk: Buffer) => {
        stdout += chunk.toString("utf8");
      });
      proc.on("error", () => {
        clearTimeout(timer);
        ytDlpAvailableCache = { ok: false, checkedAt: Date.now() };
        finish(null);
      });
      proc.on("close", (code) => {
        clearTimeout(timer);
        if (code !== 0) {
          ytDlpCooldownUntil = Date.now() + failCooldownMs;
          finish(null);
          return;
        }
        const firstUrl = stdout
          .split(/\r?\n/)
          .map((l) => l.trim())
          .find((l) => l.startsWith("http"));
        if (!firstUrl || !isAllowedYtHost(firstUrl)) {
          ytDlpCooldownUntil = Date.now() + failCooldownMs;
          finish(null);
          return;
        }
        ytDlpCooldownUntil = 0;
        const isWebm = firstUrl.includes("mime=audio%2Fwebm") || firstUrl.includes("audio/webm");
        finish({
          url: firstUrl,
          mimeType: isWebm ? "audio/webm" : "audio/mp4",
          kind: "yt-dlp",
          expiresAt: Date.now() + CACHE_TTL_MS,
        });
      });
    } catch {
      ytDlpCooldownUntil = Date.now() + failCooldownMs;
      finish(null);
    }
  });
}

async function resolveBestFullStream(params: {
  query: string;
  artist: string;
  title: string;
  duration: number;
  proxy: string;
  exclude?: Set<string>;
}): Promise<CachedStream | null> {
  const { query, artist, title, duration, proxy, exclude } = params;
  const allowHitmo = !exclude?.has("hitmo");
  const allowMuzofond = !exclude?.has("muzofond");
  const allowYt = !exclude?.has("yt-dlp");

  // 1. Если пользователь задал прокси — сначала пробуем YouTube Music через yt-dlp
  if (proxy && allowYt && (await checkYtDlpInstalled()) && ytDlpCooldownUntil <= Date.now()) {
    const yt = await resolveWithYtDlp(query, proxy);
    if (yt) return yt;
  }

  // 2. БЫСТРАЯ ГОНКА ПОЛНЫХ MP3 без VPN/прокси (с защитой от 30s сниппетов и переключением провайдера)
  const jobs: Array<"hitmo" | "muzofond"> = [];
  if (artist && title) {
    if (allowHitmo) jobs.push("hitmo");
    if (allowMuzofond) jobs.push("muzofond");
  }

  if (jobs.length > 0) {
    const fastest = await new Promise<CachedStream | null>((resolve) => {
      let pending = jobs.length;
      let done = false;

      const handle = (
        kind: "hitmo" | "muzofond",
        val: { url: string; mimeType: string; duration: number } | null
      ) => {
        if (done) return;
        const isSnippet = duration >= 70 && val && val.duration > 0 && val.duration <= 45;
        if (val && !isSnippet && isSafeAudioHost(val.url)) {
          done = true;
          resolve({
            url: val.url,
            mimeType: val.mimeType,
            kind,
            duration: val.duration,
            expiresAt: Date.now() + CACHE_TTL_MS,
          });
          return;
        }
        pending--;
        if (pending <= 0) {
          done = true;
          resolve(null);
        }
      };

      if (allowHitmo) {
        resolveHitmoFullTrack(artist, title, duration)
          .then((res) => handle("hitmo", res))
          .catch(() => handle("hitmo", null));
      }
      if (allowMuzofond) {
        resolveMuzofondFullTrack(artist, title, duration)
          .then((res) => handle("muzofond", res))
          .catch(() => handle("muzofond", null));
      }
    });

    if (fastest) return fastest;
  }

  // 3. Fallback на yt-dlp без прокси (если YouTube доступен напрямую)
  if (!proxy && allowYt && (await checkYtDlpInstalled()) && ytDlpCooldownUntil <= Date.now()) {
    const yt = await resolveWithYtDlp(query, "");
    if (yt) return yt;
  }

  return null;
}

function safeFileName(artist: string, title: string): string {
  const base = `${artist} - ${title}`.replace(/[\\/:*?"<>|]+/g, "").trim() || "track";
  return base.slice(0, 100);
}

/**
 * Основной серверный same-origin аудиопоток featMusic (100% полные треки!).
 * Каскад: yt-dlp (если задан прокси) → rus.hitmotop.com (полные MP3, Range 206) → yt-dlp (прямой).
 * Same-origin прокси открывает реальный 10-полосный ISO Web Audio EQ, STFT-стемы, FFT-визуализатор и скачивание в офлайн.
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  let artist = searchParams.get("artist")?.trim() || "";
  let title = searchParams.get("title")?.trim() || "";
  const rawDur = Number(searchParams.get("duration") || 0);
  const duration = Number.isFinite(rawDur) && rawDur > 0 ? Math.min(rawDur, 7200) : 0;
  const qParam = searchParams.get("q")?.trim() || "";
  const mode = searchParams.get("mode") || "proxy";
  const forceRefresh = searchParams.get("refresh") === "1";
  const excludeKinds = new Set(
    (searchParams.get("exclude") || "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );

  if ((!artist || !title) && qParam) {
    const parts = qParam.split(/\s+[-–—]\s+/);
    if (parts.length >= 2) {
      if (!artist) artist = parts[0].trim();
      if (!title) title = parts.slice(1).join(" - ").replace(/\s+audio$/i, "").trim();
    }
  }

  const query = qParam || (artist && title ? `${artist} - ${title} audio` : artist || title).trim();
  if (!query || query.length > 220) {
    return NextResponse.json({ ok: false, reason: "invalid_query" }, { status: 400 });
  }

  const currentProxy = readServerConfig().ytDlpProxy || "";
  if (currentProxy !== lastKnownProxy) {
    lastKnownProxy = currentProxy;
    ytDlpCooldownUntil = 0;
  }

  const cacheKey = `${currentProxy}::${artist.toLowerCase()}::${title.toLowerCase()}::${query.toLowerCase()}`;
  const cachedEntry = !forceRefresh ? STREAM_CACHE.get(cacheKey) : undefined;
  let usedCache = Boolean(
    cachedEntry &&
      cachedEntry.expiresAt >= Date.now() &&
      !excludeKinds.has(cachedEntry.kind)
  );
  let resolved = usedCache ? cachedEntry : undefined;
  if (!resolved) {
    const fresh = await resolveBestFullStream({
      query,
      artist,
      title,
      duration,
      proxy: currentProxy,
      exclude: excludeKinds,
    });
    if (!fresh) {
      return NextResponse.json(
        { ok: false, reason: "full_stream_not_found", fallback: true },
        { status: 404 }
      );
    }
    resolved = fresh;
    if (excludeKinds.size === 0) setCachedStream(cacheKey, fresh);
  }

  if (mode === "meta") {
    return NextResponse.json({
      ok: true,
      kind: resolved.kind,
      mimeType: resolved.mimeType,
      duration: resolved.duration || duration || undefined,
    });
  }

  const fetchUpstream = async (target: CachedStream): Promise<Response> => {
    const baseHeaders: Record<string, string> = {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    };
    const rangeHeader = req.headers.get("range");
    if (rangeHeader && mode !== "download") {
      baseHeaders.Range = rangeHeader;
    }

    // Безопасно проходим редиректы вручную (макс 3), проверяя каждый хост ДО запроса (защита от SSRF)
    let curUrl = target.url;
    for (let hop = 0; hop < 4; hop++) {
      if (!isSafeAudioHost(curUrl)) {
        throw new Error("blocked_redirect");
      }
      if (target.kind === "hitmo") {
        try {
          baseHeaders.Referer = `${new URL(curUrl).origin}/`;
        } catch {
          baseHeaders.Referer = "https://eu.hitmotop.com/";
        }
      } else if (target.kind === "muzofond") {
        baseHeaders.Referer = "https://muzofond.fm/";
      }
      const res = await fetch(curUrl, {
        headers: baseHeaders,
        redirect: "manual",
        signal: req.signal,
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        if (!loc) return res;
        curUrl = new URL(loc, curUrl).toString();
        continue;
      }
      return res;
    }
    throw new Error("too_many_redirects");
  };

  try {
    let upstream = await fetchUpstream(resolved);

    // Если закешированная ссылка протухла (403/404) — один раз тихо перерезолвим
    if ((upstream.status === 403 || upstream.status === 404) && usedCache) {
      STREAM_CACHE.delete(cacheKey);
      const nextExclude = new Set(excludeKinds);
      nextExclude.add(resolved.kind);
      const fresh = await resolveBestFullStream({
        query,
        artist,
        title,
        duration,
        proxy: currentProxy,
        exclude: nextExclude,
      });
      if (fresh) {
        resolved = fresh;
        usedCache = false;
        setCachedStream(cacheKey, fresh);
        upstream = await fetchUpstream(fresh);
      }
    }

    if (upstream.url && !isSafeAudioHost(upstream.url)) {
      STREAM_CACHE.delete(cacheKey);
      return NextResponse.json({ ok: false, reason: "blocked_redirect" }, { status: 502 });
    }

    if (!upstream.ok && upstream.status !== 206) {
      STREAM_CACHE.delete(cacheKey);
      return NextResponse.json(
        { ok: false, reason: "upstream_failed", fallback: true },
        { status: 502 }
      );
    }

    const cType = upstream.headers.get("content-type") || resolved.mimeType;
    if (!cType.startsWith("audio/") && !cType.startsWith("application/octet-stream")) {
      STREAM_CACHE.delete(cacheKey);
      return NextResponse.json(
        { ok: false, reason: "non_audio_response", fallback: true },
        { status: 502 }
      );
    }

    const headers = new Headers();
    headers.set("Content-Type", cType.startsWith("audio/") ? cType : resolved.mimeType);
    headers.set("Accept-Ranges", "bytes");
    headers.set("Cache-Control", "no-store");
    headers.set("X-FeatMusic-Source", resolved.kind);

    const contentLength = upstream.headers.get("content-length");
    const contentRange = upstream.headers.get("content-range");
    if (contentRange) headers.set("Content-Range", contentRange);
    if (contentLength) {
      headers.set("Content-Length", contentLength);
    } else if (contentRange) {
      const m = contentRange.match(/bytes\s+(\d+)-(\d+)\/(\d+|\*)/i);
      if (m) {
        const len = Number(m[2]) - Number(m[1]) + 1;
        if (Number.isFinite(len) && len > 0) headers.set("Content-Length", String(len));
      }
    }

    if (mode === "download") {
      const ext = resolved.mimeType.includes("webm") ? "webm" : resolved.mimeType.includes("mp4") ? "m4a" : "mp3";
      const fname = safeFileName(artist, title);
      headers.set("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(`${fname}.${ext}`)}`);
    }

    return new NextResponse(upstream.body, {
      status: upstream.status,
      headers,
    });
  } catch {
    return NextResponse.json(
      { ok: false, reason: "stream_aborted", fallback: true },
      { status: 502 }
    );
  }
}
