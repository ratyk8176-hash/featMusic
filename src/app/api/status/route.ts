import { NextRequest, NextResponse } from "next/server";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { readServerConfig } from "@/lib/server-config";
import type { RuntimeStatus } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PROBE_TTL_MS = 15 * 60 * 1000;
let cachedYtDlp: { ok: boolean; checkedAt: number } | null = null;
let probeInFlight = false;

function getYtDlpBinary(): string {
  const envPath = process.env.YT_DLP_PATH?.trim();
  if (envPath && envPath !== "yt-dlp") return envPath;
  const localWin = path.join(process.cwd(), "bin", "yt-dlp.exe");
  if (fs.existsSync(localWin)) return localWin;
  const localNix = path.join(process.cwd(), "bin", "yt-dlp");
  if (fs.existsSync(localNix)) return localNix;
  return "yt-dlp";
}

function binaryExistsFast(): boolean {
  const bin = getYtDlpBinary();
  return bin === "yt-dlp" ? false : fs.existsSync(bin);
}

function refreshYtDlpProbeInBackground(): void {
  if (probeInFlight) return;
  probeInFlight = true;
  const bin = getYtDlpBinary();
  try {
    const proc = spawn(bin, ["--version"], {
      windowsHide: true,
      stdio: ["ignore", "ignore", "ignore"],
    });
    const timer = setTimeout(() => {
      try {
        proc.kill();
      } catch {}
      cachedYtDlp = { ok: false, checkedAt: Date.now() };
      probeInFlight = false;
    }, 2500);
    proc.on("error", () => {
      clearTimeout(timer);
      cachedYtDlp = { ok: false, checkedAt: Date.now() };
      probeInFlight = false;
    });
    proc.on("close", (code) => {
      clearTimeout(timer);
      cachedYtDlp = { ok: code === 0, checkedAt: Date.now() };
      probeInFlight = false;
    });
  } catch {
    cachedYtDlp = { ok: false, checkedAt: Date.now() };
    probeInFlight = false;
  }
}

export async function GET(req: NextRequest) {
  const fast = req.nextUrl.searchParams.get("fast") === "1";
  const cfg = readServerConfig();

  // Мгновенный ответ (<5 мс) для лаунчера featMusic.exe и старта приложения!
  // Раньше спавн 23MB yt-dlp.exe блокировал /api/status на 2.3s, из-за чего лаунчер таймаутился на 25 секунд!
  let ytDlp = cachedYtDlp ? cachedYtDlp.ok : binaryExistsFast();
  if (!fast && (!cachedYtDlp || Date.now() - cachedYtDlp.checkedAt > PROBE_TTL_MS)) {
    refreshYtDlpProbeInBackground();
  }

  return NextResponse.json<RuntimeStatus>(
    {
      ytDlp,
      ytDlpProxy: cfg.ytDlpProxy || "",
      ytDlpReachable: null,
      hitmo: true,
      muzofond: true,
      archive: true,
      audius: true,
      itunes: true,
      deezer: true,
      jamendo: Boolean(cfg.jamendoClientId),
      lastfm: Boolean(cfg.lastfmApiKey),
    },
    {
      headers: {
        "Access-Control-Allow-Origin": "*",
        "Cache-Control": "no-store",
      },
    }
  );
}
