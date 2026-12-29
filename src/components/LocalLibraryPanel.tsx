"use client";

import { useMemo, useRef, useState } from "react";
import { Upload, Play, Trash2, Disc3, Download, Search, X } from "lucide-react";
import type { LocalAudioRecord, Track } from "@/lib/types";
import { extractAudioMeta, probeAudioDuration } from "@/lib/id3";
import { inferAudioFeatures } from "@/lib/audio/features";
import { deleteLocalAudio, saveLocalAudio } from "@/lib/db";
import { getCoverObjectUrl, revokeLocalUrls } from "@/lib/audio/providers/local";
import { createId, formatBytes, formatTime } from "@/lib/utils";

interface LocalLibraryPanelProps {
  records: LocalAudioRecord[];
  currentTrackId?: string | null;
  onDeletedCurrent?: () => void;
  onRefresh: () => Promise<void>;
  onPlayTrack: (track: Track, list: Track[]) => void;
}

const ACCEPTED_EXT = /\.(mp3|flac|wav|ogg|m4a|aac|opus)$/i;

export function LocalLibraryPanel({
  records,
  currentTrackId,
  onDeletedCurrent,
  onRefresh,
  onPlayTrack,
}: LocalLibraryPanelProps) {
  const [dragging, setDragging] = useState(false);
  const [importing, setImporting] = useState(false);
  const [progressMsg, setProgressMsg] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const importFiles = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList).filter(
      (f) => f.type.startsWith("audio/") || ACCEPTED_EXT.test(f.name)
    );
    if (files.length === 0) return;

    setImporting(true);
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      setProgressMsg(`Импорт ${i + 1}/${files.length}: ${file.name}`);
      try {
        const [meta, duration] = await Promise.all([
          extractAudioMeta(file),
          probeAudioDuration(file),
        ]);
        const id = createId("loc");
        const title = meta.title || file.name.replace(/\.[^.]+$/, "");
        const artist = meta.artist || "Локальный файл";
        const tags = meta.genre ? [meta.genre.toLowerCase(), "local"] : ["local"];
        const features = inferAudioFeatures({
          id,
          title,
          genre: meta.genre,
          tags,
        });

        const track: Track = {
          id,
          source: "local",
          sourceId: id,
          title,
          artist,
          album: meta.album,
          genre: meta.genre,
          duration,
          tags,
          bpm: features.bpm,
          energy: features.energy,
          valence: features.valence,
          instrumentalness: features.instrumentalness,
          hasFullLocalBlob: true,
          addedAt: Date.now(),
        };

        await saveLocalAudio({
          id,
          track,
          mimeType: file.type || "audio/mpeg",
          size: file.size,
          blob: file,
          coverBlob: meta.coverBlob,
          createdAt: Date.now(),
        });
      } catch {
        // Продолжаем со следующими файлами
      }
    }

    setImporting(false);
    setProgressMsg(null);
    await onRefresh();
  };

  const handleDelete = async (id: string) => {
    if (currentTrackId === id) {
      onDeletedCurrent?.();
    }
    revokeLocalUrls(id);
    await deleteLocalAudio(id);
    await onRefresh();
  };

  const handleExportFile = (rec: LocalAudioRecord) => {
    const ext = rec.mimeType.includes("flac")
      ? "flac"
      : rec.mimeType.includes("wav")
      ? "wav"
      : rec.mimeType.includes("ogg")
      ? "ogg"
      : rec.mimeType.includes("mp4") || rec.mimeType.includes("m4a")
      ? "m4a"
      : "mp3";
    const safeName = `${rec.track.artist} - ${rec.track.title}`
      .replace(/[\\/:*?"<>|]+/g, "")
      .trim()
      .slice(0, 100) || "track";
    const url = URL.createObjectURL(rec.blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${safeName}.${ext}`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const trackList: Track[] = useMemo(
    () =>
      records.map((rec) => ({
        ...rec.track,
        coverUrl: getCoverObjectUrl(rec),
        hasFullLocalBlob: true,
      })),
    [records]
  );

  const filteredItems = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return records
      .map((rec, idx) => ({ rec, track: trackList[idx] }))
      .filter(({ track }) =>
        !q ? true : `${track.title} ${track.artist} ${track.album || ""}`.toLowerCase().includes(q)
      );
  }, [records, trackList, filter]);

  const totalBytes = records.reduce((sum, r) => sum + (r.size || 0), 0);

  return (
    <div className="space-y-4">
      {/* Drag-and-drop зона */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          if (e.dataTransfer.files.length > 0) {
            void importFiles(e.dataTransfer.files);
          }
        }}
        onClick={() => fileInputRef.current?.click()}
        className={`cursor-pointer rounded-md border border-dashed p-7 text-center transition-colors ${
          dragging
            ? "border-accent bg-accent/[0.07]"
            : "border-ink/20 bg-bg/60 hover:border-ink/35"
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".mp3,.flac,.wav,.ogg,.m4a,.aac,.opus,audio/*"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files) void importFiles(e.target.files);
            e.target.value = "";
          }}
        />
        <Upload className="mx-auto mb-3 h-5 w-5 text-accent" />
        <p className="text-[13.5px] font-medium text-ink">
          {importing ? progressMsg || "Импорт..." : "Перетащи MP3 / FLAC / WAV сюда"}
        </p>
        <p className="mt-1 font-mono text-[10px] uppercase tracking-[0.12em] text-ink-muted">
          Хранится локально в IndexedDB · Без загрузки на сервер
        </p>
      </div>

      {/* Поиск и статистика */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        {records.length > 0 ? (
          <div className="relative flex-1 min-w-[180px] max-w-[300px]">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-ink-muted" />
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Фильтр по локальной медиатеке"
              className="w-full rounded-sm bg-bg py-1.5 pl-8 pr-7 text-[12px] text-ink placeholder:text-ink-muted/70 hairline-box focus:outline-none focus:border-hairline-strong"
            />
            {filter && (
              <button
                type="button"
                onClick={() => setFilter("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink"
                aria-label="Сбросить фильтр"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        ) : (
          <span />
        )}
        <div className="flex items-center gap-3 font-mono text-[10px] uppercase tracking-[0.12em] text-ink-muted">
          <span>
            {filter.trim() ? `${filteredItems.length} / ${records.length}` : `${records.length}`} файлов
          </span>
          <span>{formatBytes(totalBytes)}</span>
        </div>
      </div>

      {/* Список */}
      <div className="divide-y divide-[rgba(242,239,233,0.08)] rounded-sm bg-bg/50 hairline-box">
        {records.length === 0 ? (
          <div className="p-6 text-center text-[13px] text-ink-muted">
            Твоя личная фонотека пуста. Добавь любимые FLAC или MP3 — они будут играть офлайн с реальным FFT-визуализатором.
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="p-6 text-center text-[13px] text-ink-muted">
            По запросу «{filter.trim()}» ничего не найдено.
          </div>
        ) : (
          filteredItems.map(({ rec, track }) => (
              <div
                key={rec.id}
                onClick={() => onPlayTrack(track, filteredItems.map((i) => i.track))}
                className="flex items-center gap-3 px-3 py-2.5 cursor-pointer hover:bg-ink/[0.03]"
              >
                <div className="h-9 w-9 shrink-0 overflow-hidden rounded-sm bg-surface hairline-box flex items-center justify-center">
                  {track.coverUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={track.coverUrl} alt={track.title} className="h-full w-full object-cover" />
                  ) : (
                    <Disc3 className="h-4 w-4 text-ink-muted/60" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-medium text-ink">{track.title}</div>
                  <div className="truncate text-[11px] text-ink-muted">
                    {track.artist} · {formatBytes(rec.size)}
                  </div>
                </div>
                <span className="font-mono text-[10px] tabular-mono text-ink-muted hidden sm:inline">
                  {formatTime(track.duration)}
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onPlayTrack(track, filteredItems.map((i) => i.track));
                  }}
                  className="flex h-7 w-7 items-center justify-center text-ink-muted hover:text-ink"
                  aria-label="Играть"
                >
                  <Play className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleExportFile(rec);
                  }}
                  className="flex h-7 w-7 items-center justify-center text-ink-muted hover:text-ink"
                  title="Скачать файл на компьютер"
                  aria-label="Скачать файл"
                >
                  <Download className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleDelete(rec.id);
                  }}
                  className="flex h-7 w-7 items-center justify-center text-ink-muted/60 hover:text-accent"
                  aria-label="Удалить файл"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
          ))
        )}
      </div>
    </div>
  );
}
