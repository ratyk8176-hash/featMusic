export function clamp(value: number, min = 0, max = 1): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

export function round2(value: number): number {
  return Math.round(clamp(value, 0, 1) * 100) / 100;
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00";
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function formatTrackIndex(index: number): string {
  return String(index + 1).padStart(2, "0");
}

export function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/[\u00eb\u0451]/g, "е")
    .replace(/[\u2019'`"]/g, "")
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function trackFingerprint(artist: string, title: string): string {
  const cleanTitle = normalizeText(title)
    .replace(/(?<![\p{L}\p{N}])(?:official|audio|video|remaster(?:ed)?|radio edit|feat|ft|lyrics?)(?![\p{L}\p{N}])/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  const cleanArtist = normalizeText(
    artist.split(/,|&|(?<![\p{L}\p{N}])(?:feat|ft)\.?(?![\p{L}\p{N}])/iu)[0] || artist
  );
  return `${cleanArtist}::${cleanTitle}`;
}

export function hashString(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function seededUnit(seed: string): number {
  return (hashString(seed) % 10000) / 10000;
}

export function createId(prefix = "fm"): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}_${rand}`;
}

/**
 * Приглушённый тёплый цвет из строки (fallback для 10–14% фоновой дымки,
 * если обложка недоступна или заблокирована CORS).
 */
export function fallbackTintRgb(seed: string): [number, number, number] {
  const palette: Array<[number, number, number]> = [
    [255, 90, 31],   // сигнальный оранжевый
    [196, 128, 72],  // тёплая охра
    [168, 92, 68],   // терракота
    [118, 134, 112], // пыльный шалфей
    [122, 116, 102], // тёплый сланец
    [176, 146, 106], // старый винил
    [142, 102, 88],  // умбра
  ];
  return palette[hashString(seed) % palette.length];
}

export function safeJsonParse<T>(raw: string): T | null {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 MB";
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}
