"use client";

import { useEffect, useRef } from "react";

interface ShortcutHandlers {
  onTogglePlay: () => void;
  onNext: () => void;
  onPrev: () => void;
  onSeekBy: (delta: number) => void;
  onVolumeBy: (delta: number) => void;
  onToggleMute: () => void;
  onToggleLike: () => void;
  onToggleLyrics: () => void;
  onToggleQueue?: () => void;
  onToggleShuffle: () => void;
  onFocusSearch: () => void;
  onToggleNowPlaying: () => void;
  onSpeedBy?: (delta: number) => void;
  onResetSpeed?: () => void;
  onToggleHelp: () => void;
}

export function useKeyboardShortcuts(handlers: ShortcutHandlers) {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const h = handlersRef.current;
      // Ctrl+K работает даже из поля ввода
      if ((event.ctrlKey || event.metaKey) && event.code === "KeyK") {
        event.preventDefault();
        h.onFocusSearch();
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
        h.onToggleHelp();
      } else if (code === "Slash") {
        event.preventDefault();
        h.onFocusSearch();
      } else if (code === "Space") {
        event.preventDefault();
        h.onTogglePlay();
      } else if (code === "ArrowRight") {
        event.preventDefault();
        if (event.shiftKey) h.onNext();
        else h.onSeekBy(5);
      } else if (code === "ArrowLeft") {
        event.preventDefault();
        if (event.shiftKey) h.onPrev();
        else h.onSeekBy(-5);
      } else if (code === "ArrowUp") {
        event.preventDefault();
        h.onVolumeBy(0.05);
      } else if (code === "ArrowDown") {
        event.preventDefault();
        h.onVolumeBy(-0.05);
      } else if (code === "KeyM") {
        h.onToggleMute();
      } else if (code === "KeyL") {
        h.onToggleLike();
      } else if (code === "KeyY") {
        h.onToggleLyrics();
      } else if (code === "KeyQ" && h.onToggleQueue) {
        h.onToggleQueue();
      } else if (code === "KeyS") {
        h.onToggleShuffle();
      } else if (code === "KeyF") {
        h.onToggleNowPlaying();
      } else if (code === "KeyN") {
        h.onNext();
      } else if (code === "KeyP") {
        h.onPrev();
      } else if (code === "BracketLeft" && h.onSpeedBy) {
        event.preventDefault();
        h.onSpeedBy(-0.05);
      } else if (code === "BracketRight" && h.onSpeedBy) {
        event.preventDefault();
        h.onSpeedBy(0.05);
      } else if (code === "Backslash" && h.onResetSpeed) {
        event.preventDefault();
        h.onResetSpeed();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
