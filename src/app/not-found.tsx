import Link from "next/link";

export default function NotFound() {
  return (
    <div className="min-h-screen bg-bg text-ink flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-md bg-surface hairline-box p-7 text-center space-y-4">
        <div className="inline-flex items-center gap-2 font-sans font-semibold text-[16px]">
          <span className="h-2 w-2 rounded-full bg-accent" />
          featMusic
        </div>
        <div className="font-mono text-[11px] uppercase tracking-[0.16em] text-ink-muted">
          404 · Страница не найдена
        </div>
        <p className="text-[13.5px] text-ink-muted">
          Такого адреса нет — вернись на главную страницу плеера.
        </p>
        <div className="pt-2">
          <Link
            href="/"
            className="inline-flex rounded-full bg-accent px-5 py-2 text-[13px] font-medium text-ink hover:opacity-90"
          >
            Открыть featMusic
          </Link>
        </div>
      </div>
    </div>
  );
}
