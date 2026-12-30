"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Globe, ShieldCheck, SlidersHorizontal, Download, Upload, Palette, Cpu } from "lucide-react";
import { COUNTRIES, type CountryCode } from "@/lib/countries";
import { exportLibraryBackup, importLibraryBackup, type LibraryBackup } from "@/lib/db";
import type { AppSettings, RuntimeStatus, ThemeIntensity } from "@/lib/types";

interface SettingsViewProps {
  settings: AppSettings;
  runtimeStatus: RuntimeStatus;
  liveAccentHex?: string;
  onUpdateSettings: (next: AppSettings) => void;
  onRefreshStatus: () => void;
  onTrimMemory?: () => void;
  onDataImported?: () => void;
}

export function SettingsView({
  settings,
  runtimeStatus,
  liveAccentHex = "#FF5A1F",
  onUpdateSettings,
  onRefreshStatus,
  onTrimMemory,
  onDataImported,
}: SettingsViewProps) {
  const [proxyInput, setProxyInput] = useState(runtimeStatus.ytDlpProxy || "");
  const [jamendoInput, setJamendoInput] = useState("");
  const [lastfmInput, setLastfmInput] = useState("");
  const [saving, setSaving] = useState(false);
  const [probeMsg, setProbeMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [backupMsg, setBackupMsg] = useState<string | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setProxyInput(runtimeStatus.ytDlpProxy || "");
  }, [runtimeStatus.ytDlpProxy]);

  const handleSaveServerConfig = async (testYtDlp: boolean) => {
    setSaving(true);
    setProbeMsg(null);
    try {
      const payload: Record<string, unknown> = {
        ytDlpProxy: proxyInput,
        testYtDlp,
      };
      if (jamendoInput.trim()) payload.jamendoClientId = jamendoInput.trim();
      if (lastfmInput.trim()) payload.lastfmApiKey = lastfmInput.trim();

      const res = await fetch("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        probe?: { ok: boolean; detail: string } | null;
      };

      if (!data.ok) {
        setProbeMsg({ ok: false, text: data.error || "Ошибка сохранения" });
      } else if (data.probe) {
        setProbeMsg({ ok: data.probe.ok, text: data.probe.detail });
      } else {
        setProbeMsg({ ok: true, text: "Настройки сохранены" });
      }
      setJamendoInput("");
      setLastfmInput("");
      onRefreshStatus();
    } catch {
      setProbeMsg({ ok: false, text: "Нет связи с локальным сервером" });
    } finally {
      setSaving(false);
    }
  };

  const handleExport = async () => {
    const data = await exportLibraryBackup();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `featmusic-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setBackupMsg(`Экспортировано: ${data.likes.length} лайков, ${data.playlists.length} плейлистов`);
  };

  const handleImport = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<LibraryBackup>;
      const res = await importLibraryBackup(parsed);
      setBackupMsg(`Импортировано: +${res.likesAdded} лайков, +${res.playlistsAdded} плейлистов`);
      onDataImported?.();
    } catch {
      setBackupMsg("Ошибка чтения файла бэкапа");
    }
  };

  return (
    <div className="max-w-3xl space-y-6 pb-12">
      <div>
        <h1 className="text-[28px] font-semibold tracking-[-0.03em] text-ink">Настройки</h1>
        <p className="mt-1 text-[14px] text-ink-muted">
          Выбор страны для рекомендаций и чартов, источники полных треков, звук и бэкап.
        </p>
      </div>

      {/* Выбор страны */}
      <section className="rounded-md bg-surface p-5 hairline-box space-y-4">
        <div className="flex items-center gap-2.5">
          <Globe className="h-4 w-4 text-accent" />
          <div>
            <h2 className="text-[15px] font-medium text-ink">
              Преимущественно какой страны вы хотите видеть песни?
            </h2>
            <p className="text-[12px] text-ink-muted">
              Мгновенно обновляет топ-чарт, рекомендации на главной и приоритет в поиске.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-2">
          {COUNTRIES.map((country) => {
            const active = settings.country === country.code;
            return (
              <button
                key={country.code}
                type="button"
                onClick={() => onUpdateSettings({ ...settings, country: country.code as CountryCode })}
                className={`flex items-center justify-between gap-2 rounded-sm px-3 py-2.5 text-left hairline-box transition-colors ${
                  active
                    ? "bg-accent/15 border-accent/60 text-ink"
                    : "bg-bg text-ink-muted hover:text-ink hover:border-hairline-strong"
                }`}
              >
                <div className="min-w-0">
                  <div className="font-mono text-[10px] tracking-[0.12em] opacity-75">
                    {country.shortLabel}
                  </div>
                  <div className="truncate text-[13px] font-medium">{country.label}</div>
                </div>
                {active && <Check className="h-3.5 w-3.5 shrink-0 text-accent" />}
              </button>
            );
          })}
        </div>
      </section>

      {/* Полные треки и прокси */}
      <section className="rounded-md bg-surface p-5 hairline-box space-y-4">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-4 w-4 text-accent" />
          <div>
            <h2 className="text-[15px] font-medium text-ink">Полные треки и источники аудио</h2>
            <p className="text-[12px] text-ink-muted">
              Полные MP3-версии песен загружаются через встроенный серверный поток (Local → Full MP3 / yt-dlp → Archive.org → Audius → Jamendo).
            </p>
          </div>
        </div>

        <div className="space-y-3 pt-1">
          <label className="flex items-center justify-between gap-4 rounded-sm bg-bg px-3.5 py-3 hairline-box cursor-pointer">
            <div>
              <div className="text-[13.5px] font-medium text-ink">Приоритет полных треков</div>
              <div className="text-[12px] text-ink-muted">
                Всегда сначала резолвить полную версию песни с EQ и перемоткой Range 206.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.prioritizeFullTracks}
              onChange={(e) =>
                onUpdateSettings({ ...settings, prioritizeFullTracks: e.target.checked })
              }
              className="h-4 w-4 accent-[var(--accent)]"
            />
          </label>

          <label className="flex items-center justify-between gap-4 rounded-sm bg-bg px-3.5 py-3 hairline-box cursor-pointer">
            <div>
              <div className="text-[13.5px] font-medium text-ink">
                В поиске показывать только полные треки
              </div>
              <div className="text-[12px] text-ink-muted">
                Скрывает позиции, у которых нет подтверждённого полного потока.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.onlyFullTracks}
              onChange={(e) =>
                onUpdateSettings({ ...settings, onlyFullTracks: e.target.checked })
              }
              className="h-4 w-4 accent-[var(--accent)]"
            />
          </label>

          <label className="flex items-center justify-between gap-4 rounded-sm bg-bg px-3.5 py-3 hairline-box cursor-pointer">
            <div>
              <div className="text-[13.5px] font-medium text-ink">
                Автопропуск недоступных треков
              </div>
              <div className="text-[12px] text-ink-muted">
                При ошибке сети или 404 автоматически переключать на следующий трек очереди.
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.autoSkipErrors}
              onChange={(e) =>
                onUpdateSettings({ ...settings, autoSkipErrors: e.target.checked })
              }
              className="h-4 w-4 accent-[var(--accent)]"
            />
          </label>
        </div>

        <div className="space-y-2 pt-2">
          <label className="block text-[13px] font-medium text-ink">
            Прокси для yt-dlp / YouTube Music (опционально)
          </label>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={proxyInput}
              onChange={(e) => setProxyInput(e.target.value)}
              placeholder="http://127.0.0.1:7890 или socks5://127.0.0.1:10808"
              className="flex-1 rounded-sm bg-bg px-3.5 py-2 text-[13px] font-mono text-ink placeholder:text-ink-muted/60 hairline-box focus:outline-none focus:border-hairline-strong"
            />
            <button
              type="button"
              onClick={() => void handleSaveServerConfig(true)}
              disabled={saving}
              className="rounded-sm bg-accent px-4 py-2 text-[13px] font-medium text-ink transition-opacity hover:opacity-90 disabled:opacity-40 whitespace-nowrap"
            >
              {saving ? "Проверка..." : "Сохранить и проверить"}
            </button>
          </div>
          {probeMsg && (
            <div
              className={`rounded-sm px-3 py-2 font-mono text-[11px] hairline-box ${
                probeMsg.ok ? "bg-accent/10 text-ink border-accent/40" : "bg-bg text-ink-muted"
              }`}
            >
              {probeMsg.text}
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
          <div className="space-y-1.5">
            <label className="block text-[12px] text-ink-muted">
              Jamendo Client ID {runtimeStatus.jamendo ? "(задан)" : "(опционально)"}
            </label>
            <input
              type="text"
              value={jamendoInput}
              onChange={(e) => setJamendoInput(e.target.value)}
              placeholder="Оставь пустым, чтобы не менять"
              className="w-full rounded-sm bg-bg px-3 py-2 text-[12px] font-mono text-ink placeholder:text-ink-muted/50 hairline-box focus:outline-none"
            />
          </div>
          <div className="space-y-1.5">
            <label className="block text-[12px] text-ink-muted">
              Last.fm API Key {runtimeStatus.lastfm ? "(задан)" : "(опционально)"}
            </label>
            <input
              type="text"
              value={lastfmInput}
              onChange={(e) => setLastfmInput(e.target.value)}
              placeholder="Оставь пустым, чтобы не менять"
              className="w-full rounded-sm bg-bg px-3 py-2 text-[12px] font-mono text-ink placeholder:text-ink-muted/50 hairline-box focus:outline-none"
            />
          </div>
        </div>
        <button
          type="button"
          onClick={() => void handleSaveServerConfig(false)}
          disabled={saving}
          className="rounded-sm bg-surface-elevated px-3.5 py-1.5 text-[12px] text-ink hairline-box hover:border-hairline-strong disabled:opacity-40"
        >
          Сохранить ключи
        </button>
      </section>

      {/* Внешний вид под обложку и память */}
      <section className="rounded-md bg-surface p-5 hairline-box space-y-4">
        <div className="flex items-center justify-between gap-2.5 flex-wrap">
          <div className="flex items-center gap-2.5">
            <Palette className="h-4 w-4 text-accent" />
            <div>
              <h2 className="text-[15px] font-medium text-ink">
                Интерфейс под обложку и производительность
              </h2>
              <p className="text-[12px] text-ink-muted">
                Живая палитра (fast-average-color + colord), плавный переход режимов скорости и Эко-ОЗУ.
              </p>
            </div>
          </div>
          <div className="inline-flex items-center gap-2 rounded-sm bg-bg px-2.5 py-1 font-mono text-[10.5px] hairline-box">
            <span className="h-3 w-3 rounded-full ring-1 ring-white/15" style={{ backgroundColor: liveAccentHex }} />
            <span className="text-ink">{liveAccentHex}</span>
            {settings.lockedAccentHex && (
              <button
                type="button"
                onClick={() => onUpdateSettings({ ...settings, lockedAccentHex: undefined })}
                className="text-accent hover:underline"
              >
                сброс
              </button>
            )}
          </div>
        </div>

        <label className="flex items-center justify-between gap-4 rounded-sm bg-bg px-3.5 py-3 hairline-box cursor-pointer">
          <div>
            <div className="text-[13.5px] font-medium text-ink">Смена интерфейса под обложку играющего трека</div>
            <div className="text-[12px] text-ink-muted">
              Плавно перекрашивает акценты, прогресс, эквалайзер и свечение в цвет текущего релиза.
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.coverTheme}
            onChange={(e) => onUpdateSettings({ ...settings, coverTheme: e.target.checked })}
            className="h-4 w-4 accent-[var(--accent)]"
          />
        </label>

        {settings.coverTheme && (
          <div className="flex items-center justify-between gap-4 flex-wrap">
            <span className="text-[13px] text-ink-muted">Интенсивность цвета обложки</span>
            <div className="flex items-center gap-1.5">
              {(
                [
                  { id: "soft", label: "Мягко" },
                  { id: "balanced", label: "Баланс" },
                  { id: "vivid", label: "Ярко" },
                ] as Array<{ id: ThemeIntensity; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() =>
                    onUpdateSettings({ ...settings, coverThemeIntensity: opt.id, lockedAccentHex: undefined })
                  }
                  className={`rounded-sm px-2.5 py-1 font-mono text-[11px] hairline-box transition-colors ${
                    settings.coverThemeIntensity === opt.id
                      ? "bg-accent text-[#121210] border-accent font-semibold"
                      : "bg-bg text-ink-muted hover:text-ink"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-4 flex-wrap pt-1">
          <span className="text-[13px] text-ink-muted">Плавный переход Sped Up ↔ Обычная ↔ Slowed+</span>
          <div className="flex items-center gap-1.5">
            {[
              { ms: 0, label: "Выкл" },
              { ms: 500, label: "0.5с" },
              { ms: 780, label: "0.8с" },
              { ms: 1200, label: "1.2с" },
            ].map((opt) => (
              <button
                key={opt.ms}
                type="button"
                onClick={() => onUpdateSettings({ ...settings, fxTransitionMs: opt.ms })}
                className={`rounded-sm px-2.5 py-1 font-mono text-[11px] hairline-box transition-colors ${
                  settings.fxTransitionMs === opt.ms
                    ? "bg-accent text-[#121210] border-accent font-semibold"
                    : "bg-bg text-ink-muted hover:text-ink"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <label className="flex items-center justify-between gap-4 rounded-sm bg-bg px-3.5 py-3 hairline-box cursor-pointer">
          <div className="flex items-start gap-2.5">
            <Cpu className="h-4 w-4 text-accent mt-0.5 shrink-0" />
            <div>
              <div className="text-[13.5px] font-medium text-ink">Режим «Эко-память» (меньше ОЗУ и GPU)</div>
              <div className="text-[12px] text-ink-muted">
                Отключает тяжёлые blur-слои и фоновые анимации, сжимает предзагрузку и очищает лишние кеши.
              </div>
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.ecoMode}
            onChange={(e) => {
              onUpdateSettings({ ...settings, ecoMode: e.target.checked });
              if (e.target.checked) onTrimMemory?.();
            }}
            className="h-4 w-4 accent-[var(--accent)]"
          />
        </label>

        <label className="flex items-center justify-between gap-4 rounded-sm bg-bg px-3.5 py-3 hairline-box cursor-pointer">
          <div>
            <div className="text-[13.5px] font-medium text-ink">Компактная плотность списков</div>
            <div className="text-[12px] text-ink-muted">
              Меньше отступов в таблицах — больше треков на одном экране.
            </div>
          </div>
          <input
            type="checkbox"
            checked={settings.compactUi}
            onChange={(e) => onUpdateSettings({ ...settings, compactUi: e.target.checked })}
            className="h-4 w-4 accent-[var(--accent)]"
          />
        </label>

        {onTrimMemory && (
          <button
            type="button"
            onClick={onTrimMemory}
            className="rounded-sm bg-bg px-3.5 py-1.5 font-mono text-[11px] text-ink-muted hairline-box hover:text-ink hover:border-hairline-strong"
          >
            Освободить кеш памяти сейчас
          </button>
        )}
      </section>

      {/* Воспроизведение и статус */}
      <section className="rounded-md bg-surface p-5 hairline-box space-y-4">
        <div className="flex items-center gap-2.5">
          <SlidersHorizontal className="h-4 w-4 text-accent" />
          <h2 className="text-[15px] font-medium text-ink">Воспроизведение и статус источников</h2>
        </div>

        <div className="flex items-center justify-between gap-4">
          <span className="text-[13px] text-ink-muted">Crossfade между треками</span>
          <div className="flex items-center gap-1.5">
            {[0, 3, 6, 8].map((sec) => (
              <button
                key={sec}
                type="button"
                onClick={() => onUpdateSettings({ ...settings, crossfadeSeconds: sec })}
                className={`rounded-sm px-2.5 py-1 font-mono text-[11px] hairline-box transition-colors ${
                  settings.crossfadeSeconds === sec
                    ? "bg-accent text-ink border-accent"
                    : "bg-bg text-ink-muted hover:text-ink"
                }`}
              >
                {sec === 0 ? "Выкл" : `${sec}с`}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 pt-2 font-mono text-[11px]">
          {[
            { name: "Full MP3 (Hitmo)", ok: runtimeStatus.hitmo },
            { name: "Full MP3 (Muzofond)", ok: runtimeStatus.muzofond },
            { name: "yt-dlp", ok: runtimeStatus.ytDlp },
            { name: "Archive.org (FULL)", ok: runtimeStatus.archive },
            { name: "Yandex Music Charts", ok: true },
            { name: "Deezer Ranking", ok: runtimeStatus.deezer },
            { name: "iTunes Charts", ok: runtimeStatus.itunes },
            { name: "Local IndexedDB", ok: true },
          ].map((src) => (
            <div
              key={src.name}
              className="flex items-center gap-2 rounded-sm bg-bg px-3 py-2 hairline-box text-ink-muted"
            >
              <span
                className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                  src.ok ? "bg-accent" : "bg-ink-muted/35"
                }`}
              />
              <span className="truncate">{src.name}</span>
            </div>
          ))}
        </div>
      </section>

      {/* Бэкап */}
      <section className="rounded-md bg-surface p-5 hairline-box space-y-3">
        <h2 className="text-[15px] font-medium text-ink">Резервная копия медиатеки</h2>
        <p className="text-[12px] text-ink-muted">
          Сохрани или восстанови любимые треки, плейлисты, настройки, эквалайзер и историю поиска в одном JSON-файле.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void handleExport()}
            className="inline-flex items-center gap-2 rounded-sm bg-bg px-3.5 py-2 text-[12.5px] text-ink hairline-box hover:border-hairline-strong"
          >
            <Download className="h-3.5 w-3.5 text-accent" />
            Экспорт JSON
          </button>
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-sm bg-bg px-3.5 py-2 text-[12.5px] text-ink hairline-box hover:border-hairline-strong"
          >
            <Upload className="h-3.5 w-3.5 text-ink-muted" />
            Импорт JSON
          </button>
          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleImport(f);
              e.target.value = "";
            }}
          />
        </div>
        {backupMsg && <div className="font-mono text-[11px] text-accent">{backupMsg}</div>}
      </section>
    </div>
  );
}
