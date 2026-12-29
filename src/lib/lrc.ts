import type { LrcLine } from "./types";

const TIMESTAMP_REGEX = /\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g;
const OFFSET_REGEX = /^\[offset:\s*([+-]?\d+)\s*\]$/i;

/**
 * Парсит стандартный LRC-формат ([01:23.45] Строка) с учётом тега [offset:+/-ms].
 * Положительный [offset:+500] сдвигает строки раньше на 500 мс по стандарту LRC.
 */
export function parseLrc(raw: string | null | undefined): LrcLine[] {
  if (!raw) return [];
  const rawLines = raw.split(/\r?\n/);

  let offsetSec = 0;
  for (const rl of rawLines) {
    const om = rl.trim().match(OFFSET_REGEX);
    if (om) {
      const ms = parseInt(om[1], 10);
      if (Number.isFinite(ms)) {
        offsetSec = Math.max(-30, Math.min(30, -ms / 1000));
      }
      break;
    }
  }

  const lines: LrcLine[] = [];
  for (const rawLine of rawLines) {
    const matches = [...rawLine.matchAll(TIMESTAMP_REGEX)];
    if (matches.length === 0) continue;

    const text = rawLine.replace(TIMESTAMP_REGEX, "").trim();
    if (!text) continue;

    for (const match of matches) {
      const minutes = parseInt(match[1], 10);
      const seconds = parseInt(match[2], 10);
      const fracRaw = match[3] || "0";
      const frac =
        fracRaw.length === 3
          ? parseInt(fracRaw, 10) / 1000
          : fracRaw.length === 2
          ? parseInt(fracRaw, 10) / 100
          : parseInt(fracRaw, 10) / 10;

      const time = Math.max(0, minutes * 60 + seconds + frac + offsetSec);
      if (Number.isFinite(time)) {
        lines.push({ time, text });
      }
    }
  }

  return lines.sort((a, b) => a.time - b.time);
}

/**
 * Возвращает индекс активной строки для текущего таймкода (бинарный поиск с 140мс упреждением).
 */
export function findActiveLrcIndex(lines: LrcLine[], currentTime: number): number {
  if (lines.length === 0) return -1;
  const lookaheadTime = currentTime + 0.14;
  if (lookaheadTime < lines[0].time) return -1;

  let lo = 0;
  let hi = lines.length - 1;
  let answer = 0;

  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].time <= lookaheadTime) {
      answer = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  return answer;
}
