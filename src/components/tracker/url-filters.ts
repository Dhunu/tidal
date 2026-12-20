"use client";

import { useEffect, useRef } from "react";

/** One URL parameter per filter. Values are comma-separated; an empty value is left out of the address. */
export type UrlFilters = Record<string, string[] | string>;

/**
 * Keeps filter state in the address bar so a refresh or a shared link shows the same view.
 * Reads the address once after mount (so the server render and first client render match),
 * then writes every change back with replaceState, which does not add history entries.
 */
export function useUrlFilters(values: UrlFilters, apply: (read: (key: string) => string) => void) {
  const ready = useRef(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    apply((key) => params.get(key) ?? "");
    ready.current = true;
    // Runs once: the address is only read on load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const key = JSON.stringify(values);
  useEffect(() => {
    if (!ready.current) return;
    const params = new URLSearchParams(window.location.search);
    for (const [name, value] of Object.entries(JSON.parse(key) as UrlFilters)) {
      const text = Array.isArray(value) ? value.join(",") : value;
      if (text) params.set(name, text);
      else params.delete(name);
    }
    const query = params.toString();
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
  }, [key]);
}
