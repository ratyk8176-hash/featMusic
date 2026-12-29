import fs from "node:fs";
import path from "node:path";

export interface LocalServerConfig {
  ytDlpProxy?: string;
  jamendoClientId?: string;
  lastfmApiKey?: string;
}

const CONFIG_PATH = path.join(process.cwd(), ".featmusic-config.json");

function isValidProxyUrl(raw: string): boolean {
  if (!raw) return true;
  try {
    const u = new URL(raw);
    return u.protocol === "http:" || u.protocol === "https:" || u.protocol === "socks5:" || u.protocol === "socks5h:";
  } catch {
    return false;
  }
}

export function readServerConfig(): LocalServerConfig {
  let fileCfg: LocalServerConfig = {};
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const raw = fs.readFileSync(CONFIG_PATH, "utf8");
      const parsed = JSON.parse(raw) as LocalServerConfig;
      if (parsed && typeof parsed === "object") fileCfg = parsed;
    }
  } catch {
    // ignore corrupt config
  }

  return {
    ytDlpProxy:
      (fileCfg.ytDlpProxy?.trim()) ||
      process.env.YT_DLP_PROXY?.trim() ||
      process.env.HTTPS_PROXY?.trim() ||
      process.env.HTTP_PROXY?.trim() ||
      "",
    jamendoClientId: fileCfg.jamendoClientId?.trim() || process.env.JAMENDO_CLIENT_ID?.trim() || "",
    lastfmApiKey: fileCfg.lastfmApiKey?.trim() || process.env.LASTFM_API_KEY?.trim() || "",
  };
}

export function writeServerConfig(patch: Partial<LocalServerConfig>): LocalServerConfig {
  const current = readServerConfig();
  const next: LocalServerConfig = { ...current };

  if (typeof patch.ytDlpProxy === "string") {
    const cleaned = patch.ytDlpProxy.trim();
    if (!isValidProxyUrl(cleaned)) {
      throw new Error("Некорректный адрес прокси. Пример: http://127.0.0.1:7890 или socks5://127.0.0.1:10808");
    }
    next.ytDlpProxy = cleaned;
  }
  if (typeof patch.jamendoClientId === "string") {
    next.jamendoClientId = patch.jamendoClientId.trim().slice(0, 80);
  }
  if (typeof patch.lastfmApiKey === "string") {
    next.lastfmApiKey = patch.lastfmApiKey.trim().slice(0, 80);
  }

  fs.writeFileSync(CONFIG_PATH, JSON.stringify(next, null, 2), "utf8");
  return next;
}
