"use client";

import { useEffect } from "react";

export default function AppError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    // keep visible only in dev console if needed
    void error;
  }, [error]);

  return (
    <div className="min-h-screen bg-bg text-ink flex items-center justify-center p-6">
      <div className="w-full max-w-md rounded-md bg-surface hairline-box p-7 text-center space-y-4">
        <div className="inline-flex items-center gap-2 font-sans font-semibold text-[16px]">
          <span className="h-2 w-2 rounded-full bg-accent" />
          featMusic
        </div>
        <h1 className="text-[20px] font-semibold tracking-[-0.02em]">
          Что-то пошло не так
        </h1>
        <p className="text-[13.5px] text-ink-muted leading-relaxed">
          Произошёл непредвиденный сбой интерфейса. Нажми «Повторить» или перезагрузи страницу.
        </p>
        <div className="flex items-center justify-center gap-2 pt-2">
          <button
            type="button"
            onClick={reset}
            className="rounded-full bg-accent px-5 py-2 text-[13px] font-medium text-ink hover:opacity-90"
          >
            Повторить
          </button>
          <a
            href="/"
            className="rounded-full bg-bg px-5 py-2 text-[13px] text-ink-muted hairline-box hover:text-ink"
          >
            На главную
          </a>
        </div>
      </div>
    </div>
  );
}
