"use client";

import { useEffect } from "react";

interface ShortcutHandlers {
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeekBy: (delta: number) => void;
  onVolumeBy: (delta: number) => void;
  onToggleMute: () => void;
  onToggleLike: () => void;
  onToggleLyrics: () => void;
  onToggleShuffle: () => void;
  onFocusSearch: () => void;
  onToggleNowPlaying: () => void;
  onToggleHelp: () => void;
}

export function useKeyboardShortcuts(handlers: ShortcutHandlers) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Ctrl+K работает даже из поля ввода
      if ((event.ctrlKey || event.metaKey) && event.code === "KeyK") {
        event.preventDefault();
        handlers.onFocusSearch();
        return;
      }

      const target = event.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);

      if (isEditable) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      const code = event.code;
      if (event.key === "?" || (event.shiftKey && code === "Slash")) {
        event.preventDefault();
        handlers.onToggleHelp();
      } else if (code === "Slash") {
        event.preventDefault();
        handlers.onFocusSearch();
      } else if (code === "Space") {
        event.preventDefault();
        handlers.onTogglePlay();
      } else if (code === "ArrowRight") {
        event.preventDefault();
        if (event.shiftKey) handlers.onNext();
        else handlers.onSeekBy(5);
      } else if (code === "ArrowLeft") {
        event.preventDefault();
        if (event.shiftKey) handlers.onPrev();
        else handlers.onSeekBy(-5);
      } else if (code === "ArrowUp") {
        event.preventDefault();
        handlers.onVolumeBy(0.05);
      } else if (code === "ArrowDown") {
        event.preventDefault();
        handlers.onVolumeBy(-0.05);
      } else if (code === "KeyM") {
        handlers.onToggleMute();
      } else if (code === "KeyL") {
        handlers.onToggleLike();
      } else if (code === "KeyY") {
        handlers.onToggleLyrics();
      } else if (code === "KeyS") {
        handlers.onToggleShuffle();
      } else if (code === "KeyF") {
        handlers.onToggleNowPlaying();
      } else if (code === "KeyN") {
        handlers.onNext();
      } else if (code === "KeyP") {
        handlers.onPrev();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [handlers]);
}
