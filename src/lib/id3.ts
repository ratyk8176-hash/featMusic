export interface ParsedAudioMeta {
  title?: string;
  artist?: string;
  album?: string;
  genre?: string;
  coverBlob?: Blob;
}

function readSynchsafeInt(view: DataView, offset: number): number {
  return (
    ((view.getUint8(offset) & 0x7f) << 21) |
    ((view.getUint8(offset + 1) & 0x7f) << 14) |
    ((view.getUint8(offset + 2) & 0x7f) << 7) |
    (view.getUint8(offset + 3) & 0x7f)
  );
}

function decodeTextFrame(bytes: Uint8Array): string {
  if (bytes.length === 0) return "";
  const encoding = bytes[0];
  const payload = bytes.slice(1);
  try {
    if (encoding === 1 || encoding === 2) {
      return new TextDecoder("utf-16").decode(payload).replace(/\0/g, "").trim();
    }
    if (encoding === 3) {
      return new TextDecoder("utf-8").decode(payload).replace(/\0/g, "").trim();
    }
    return new TextDecoder("iso-8859-1").decode(payload).replace(/\0/g, "").trim();
  } catch {
    return "";
  }
}

function parseApicFrame(bytes: Uint8Array): Blob | undefined {
  if (bytes.length < 4) return undefined;
  const encoding = bytes[0];
  let idx = 1;
  while (idx < bytes.length && bytes[idx] !== 0) idx++;
  const mime = new TextDecoder("iso-8859-1").decode(bytes.slice(1, idx)) || "image/jpeg";
  idx += 2; // пропускаем null-байт и picture type

  // пропускаем описание до null-терминатора
  if (encoding === 1 || encoding === 2) {
    while (idx + 1 < bytes.length && !(bytes[idx] === 0 && bytes[idx + 1] === 0)) {
      idx += 2;
    }
    idx += 2;
  } else {
    while (idx < bytes.length && bytes[idx] !== 0) idx++;
    idx += 1;
  }

  if (idx >= bytes.length) return undefined;
  const imageData = bytes.slice(idx);
  if (imageData.length < 64) return undefined;
  return new Blob([imageData], { type: mime.startsWith("image/") ? mime : "image/jpeg" });
}

/**
 * Быстрый браузерный парсер ID3v2.3/2.4 + fallback из имени файла «Артист - Название».
 */
export async function extractAudioMeta(file: File): Promise<ParsedAudioMeta> {
  const fallbackName = file.name.replace(/\.[^.]+$/, "").replace(/_/g, " ").trim();
  const dashParts = fallbackName.split(/\s+[-–—]\s+/);
  const meta: ParsedAudioMeta =
    dashParts.length >= 2
      ? { artist: dashParts[0].trim(), title: dashParts.slice(1).join(" - ").trim() }
      : { title: fallbackName, artist: "Локальный файл" };

  try {
    // Читаем первые 256 KB для тегов и обложки без загрузки всего FLAC в RAM
    const head = await file.slice(0, Math.min(file.size, 512 * 1024)).arrayBuffer();
    const view = new DataView(head);
    if (
      view.byteLength >= 10 &&
      view.getUint8(0) === 0x49 && // I
      view.getUint8(1) === 0x44 && // D
      view.getUint8(2) === 0x33    // 3
    ) {
      const version = view.getUint8(3);
      const flags = view.getUint8(5);
      const tagSize = Math.min(readSynchsafeInt(view, 6), view.byteLength - 10);
      let pos = 10;

      // Пропускаем Extended Header (флаг 0x40), если он присутствует в ID3v2.3/2.4
      if ((flags & 0x40) !== 0 && pos + 4 <= 10 + tagSize) {
        const extSize =
          version === 4 ? readSynchsafeInt(view, pos) : view.getUint32(pos, false) + 4;
        if (extSize > 0 && pos + extSize <= 10 + tagSize) {
          pos += extSize;
        }
      }

      while (pos + 10 <= 10 + tagSize) {
        const frameId = String.fromCharCode(
          view.getUint8(pos),
          view.getUint8(pos + 1),
          view.getUint8(pos + 2),
          view.getUint8(pos + 3)
        );
        if (!/^[A-Z0-9]{4}$/.test(frameId)) break;

        const frameSize =
          version === 4 ? readSynchsafeInt(view, pos + 4) : view.getUint32(pos + 4, false);
        pos += 10;
        if (frameSize <= 0 || pos + frameSize > view.byteLength) break;

        const bytes = new Uint8Array(head, pos, frameSize);
        if (frameId === "TIT2") {
          const val = decodeTextFrame(bytes);
          if (val) meta.title = val;
        } else if (frameId === "TPE1") {
          const val = decodeTextFrame(bytes);
          if (val) meta.artist = val;
        } else if (frameId === "TALB") {
          const val = decodeTextFrame(bytes);
          if (val) meta.album = val;
        } else if (frameId === "TCON") {
          const val = decodeTextFrame(bytes).replace(/^\(\d+\)/, "").trim();
          if (val) meta.genre = val;
        } else if (frameId === "APIC" && !meta.coverBlob) {
          meta.coverBlob = parseApicFrame(bytes);
        }

        pos += frameSize;
      }
    }
  } catch {
    // Без паники: вернём имя файла
  }

  return meta;
}

export function probeAudioDuration(file: File): Promise<number> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    audio.preload = "metadata";
    const cleanup = () => {
      audio.onloadedmetadata = null;
      audio.onerror = null;
      URL.revokeObjectURL(url);
      audio.src = "";
    };
    const timer = window.setTimeout(() => {
      cleanup();
      resolve(180);
    }, 3000);
    audio.onloadedmetadata = () => {
      window.clearTimeout(timer);
      const duration = Number.isFinite(audio.duration) ? Math.round(audio.duration) : 180;
      cleanup();
      resolve(duration);
    };
    audio.onerror = () => {
      window.clearTimeout(timer);
      cleanup();
      resolve(180);
    };
    audio.src = url;
  });
}
