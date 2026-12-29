"use client";

import type { Track } from "../types";
import { saveLocalAudio } from "../db";
import { createId } from "../utils";

/**
 * Скачивает полную MP3-версию трека и сохраняет прямо в IndexedDB (Локальная медиатека),
 * чтобы он играл 100% офлайн с реальным FFT и 10-полосным ISO эквалайзером.
 */
export async function saveTrackOffline(track: Track): Promise<Track> {
  if (track.source === "local") {
    throw new Error("Трек уже в локальной медиатеке");
  }

  let downloadUrl: string;
  if (track.source === "archive" || track.source === "audius" || track.source === "jamendo") {
    if (!track.streamUrl) throw new Error("Нет ссылки для сохранения");
    downloadUrl = track.streamUrl;
  } else {
    const params = new URLSearchParams({
      mode: "download",
      artist: track.artist.replace(/,\s*/g, " "),
      title: track.title,
      duration: String(Math.round(track.duration || 0)),
    });
    downloadUrl = `/api/stream?${params.toString()}`;
  }

  const res = await fetch(downloadUrl);
  if (!res.ok) {
    throw new Error("Не удалось скачать полную версию трека");
  }

  const blob = await res.blob();
  if (blob.size < 20_000) {
    throw new Error("Файл слишком мал или повреждён");
  }

  let coverBlob: Blob | undefined;
  if (track.coverUrl && !track.coverUrl.startsWith("blob:")) {
    try {
      const cRes = await fetch(track.coverUrl);
      if (cRes.ok) coverBlob = await cRes.blob();
    } catch {
      // без обложки не критично
    }
  }

  const id = createId("loc");
  const localTrack: Track = {
    ...track,
    id,
    source: "local",
    sourceId: id,
    coverUrl: undefined,
    isFullStream: true,
    hasFullLocalBlob: true,
    addedAt: Date.now(),
  };

  await saveLocalAudio({
    id,
    track: localTrack,
    mimeType: blob.type || "audio/mpeg",
    size: blob.size,
    blob,
    coverBlob,
    createdAt: Date.now(),
  });

  return localTrack;
}
