import { NextRequest, NextResponse } from "next/server";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { readServerConfig, writeServerConfig } from "@/lib/server-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function getYtDlpBinary(): string {
  const envPath = process.env.YT_DLP_PATH?.trim();
  if (envPath && envPath !== "yt-dlp") return envPath;
  const localWin = path.join(process.cwd(), "bin", "yt-dlp.exe");
  if (fs.existsSync(localWin)) return localWin;
  const localNix = path.join(process.cwd(), "bin", "yt-dlp");
  if (fs.existsSync(localNix)) return localNix;
  return "yt-dlp";
}

function testYtDlp(proxy: string): Promise<{ ok: boolean; detail: string }> {
  return new Promise((resolve) => {
    const args = ["--no-playlist", "--no-warnings", "--quiet", "--socket-timeout", "6", "--retries", "1"];
    if (proxy) args.push("--proxy", proxy);
    args.push("-f", "bestaudio", "-g", "ytsearch1:Daft Punk One More Time audio");

    let out = "";
    let err = "";
    let done = false;
    const finish = (res: { ok: boolean; detail: string }) => {
      if (done) return;
      done = true;
      resolve(res);
    };

    try {
      const proc = spawn(getYtDlpBinary(), args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
      const timer = setTimeout(() => {
        proc.kill();
        finish({ ok: false, detail: "Таймаут (YouTube недоступен напрямую — укажи прокси)" });
      }, 10_000);
      proc.stdout.on("data", (c: Buffer) => (out += c.toString("utf8")));
      proc.stderr.on("data", (c: Buffer) => (err += c.toString("utf8")));
      proc.on("error", () => {
        clearTimeout(timer);
        finish({ ok: false, detail: "yt-dlp не найден" });
      });
      proc.on("close", (code) => {
        clearTimeout(timer);
        if (code === 0 && out.includes("http")) {
          finish({ ok: true, detail: "Подключение работает — доступны полные треки из YouTube Music!" });
        } else {
          const shortErr = err.trim().split(/\r?\n/)[0]?.slice(0, 120) || "Ошибка соединения";
          finish({ ok: false, detail: shortErr });
        }
      });
    } catch {
      finish({ ok: false, detail: "Не удалось запустить yt-dlp" });
    }
  });
}

export async function GET() {
  const cfg = readServerConfig();
  return NextResponse.json({
    ytDlpProxy: cfg.ytDlpProxy || "",
    hasJamendoKey: Boolean(cfg.jamendoClientId),
    hasLastfmKey: Boolean(cfg.lastfmApiKey),
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      ytDlpProxy?: string;
      jamendoClientId?: string;
      lastfmApiKey?: string;
      testYtDlp?: boolean;
    };

    const next = writeServerConfig({
      ytDlpProxy: body.ytDlpProxy,
      jamendoClientId: body.jamendoClientId,
      lastfmApiKey: body.lastfmApiKey,
    });

    const probe = body.testYtDlp ? await testYtDlp(next.ytDlpProxy || "") : null;

    return NextResponse.json({
      ok: true,
      ytDlpProxy: next.ytDlpProxy || "",
      hasJamendoKey: Boolean(next.jamendoClientId),
      hasLastfmKey: Boolean(next.lastfmApiKey),
      probe,
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Ошибка сохранения" },
      { status: 400 }
    );
  }
}
