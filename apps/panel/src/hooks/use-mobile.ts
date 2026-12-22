import { useSyncExternalStore } from "react";

/** Whether a media query matches, followed as it changes. No browser: no match. */
function mediaHook(query: string): () => boolean {
  const subscribe = (onChange: () => void): (() => void) => {
    if (typeof window.matchMedia !== "function") return () => {};
    const mql = window.matchMedia(query);
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  };
  const snapshot = () => (typeof window.matchMedia === "function" ? window.matchMedia(query).matches : false);
  return () => useSyncExternalStore(subscribe, snapshot, () => false);
}

/** Below Tailwind's `md` breakpoint. */
export const useIsMobile = mediaHook("(max-width: 767px)");

/** They asked for less motion. */
export const useReducedMotion = mediaHook("(prefers-reduced-motion: reduce)");

/** Too narrow for the rail beside the page (`Page`, 1180 px): it comes after the page's content. */
export const useRailBelow = mediaHook("(max-width: 1179.98px)");
