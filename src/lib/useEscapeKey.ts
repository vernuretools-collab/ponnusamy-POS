"use client";

import { useEffect, useRef } from "react";

/**
 * Stack of currently-active Escape handlers. Only the most recently opened
 * dialog responds to Escape, so a Manager PIN popup over a Bill modal closes
 * on its own without also dismissing the modal underneath.
 */
const stack: number[] = [];
let nextId = 1;

export function useEscapeKey(active: boolean, onEscape: () => void) {
  const handlerRef = useRef(onEscape);

  useEffect(() => {
    handlerRef.current = onEscape;
  });

  useEffect(() => {
    if (!active) return;
    const id = nextId++;
    stack.push(id);

    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (stack[stack.length - 1] !== id) return;
      e.preventDefault();
      handlerRef.current();
    }

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      const idx = stack.indexOf(id);
      if (idx !== -1) stack.splice(idx, 1);
    };
  }, [active]);
}

/** Standard overlay classes so every POS popup looks and animates the same. */
export const OVERLAY_CLASS =
  "fixed inset-0 z-50 bg-zinc-950/70 dark:bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 pos-backdrop-in";
