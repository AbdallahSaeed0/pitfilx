import { invoke, isTauri } from "@tauri-apps/api/core";
import axios from "axios";

/**
 * Server origin only (scheme + host + optional port). No path, no `/api` suffix.
 * `VITE_API_ORIGIN` is often mis-set to `http://127.0.0.1:5280/api`; we strip a trailing `/api`
 * so axios `baseURL` stays `.../5280/api` and paths like `/home/trailers/latest` resolve to
 * `/api/home/trailers/latest` (not `/api/api/...` → 404).
 */
function normalizePitflixApiOrigin(raw: string | undefined): string {
  let s = (raw ?? "").trim();
  if (!s) s = "http://127.0.0.1:5280";
  s = s.replace(/\/+$/, "");
  if (/\/api$/i.test(s)) s = s.replace(/\/api$/i, "");
  return s;
}

/**
 * Origin for JSON API and `/images/*` (no trailing slash, no `/api`). In the desktop app the shell
 * picks the API's port at launch (5280, or a free fallback when 5280 is taken) and main.tsx stores
 * it on `window` before this module loads.
 */
export const API_ORIGIN = normalizePitflixApiOrigin(
  (typeof window !== "undefined" ? window.__PITFLIX_API_ORIGIN__ : undefined) ??
    (typeof import.meta !== "undefined" ? (import.meta.env.VITE_API_ORIGIN as string | undefined) : undefined),
);

const api = axios.create({
  baseURL: `${API_ORIGIN}/api`,
  timeout: 30000,
});

/** Only a local API (the bundled sidecar, on whatever port it got) is started by the desktop shell. */
const IS_BUNDLED_API = /^https?:\/\/(127\.0\.0\.1|localhost):\d+$/i.test(API_ORIGIN);

let apiReadyPromise: Promise<void> | null = null;

/**
 * Resolves once the bundled API is accepting connections (or after a 60s give-up, so real
 * failures still surface as errors). Asks Rust, which polls the port every ~150ms — a WebView
 * fetch to a not-yet-listening port takes ~2s to fail on Windows, so polling from here was slow.
 *
 * Why this exists: the react-query cache is restored from the previous session (see
 * queryCachePersistence.ts), including `settings`, so on relaunch the App skips its boot spinner
 * and mounts every page instantly — and every page fired its requests at an API that was still
 * starting. Those failed ("Network Error") until the user manually refreshed. Now every request
 * simply waits here first: pages paint from the cached data and fill in as soon as the API is up.
 */
export function waitForApiReady(): Promise<void> {
  if (!apiReadyPromise) {
    apiReadyPromise = (async () => {
      if (!IS_BUNDLED_API || !isTauri()) return;
      try {
        await invoke<boolean>("wait_for_api_ready", { timeoutMs: 60_000 });
      } catch {
        // Older shell without the command, or invoke failed — fall back to per-query retries.
      }
    })();
  }
  return apiReadyPromise;
}

api.interceptors.request.use(async (config) => {
  await waitForApiReady();
  return config;
});

export default api;

/**
 * React Query options for anything fired from Home on first mount (trailers, coming soon, up
 * next, next episodes, ...). The global default (`retry: 1`, ~1s backoff — see main.tsx) gives up
 * before the bundled API sidecar finishes its cold start (~2.1-2.5s, same window the `settings`
 * query in App.tsx polls through with retry:25/retryDelay:200). Home only mounts after `settings`
 * has already succeeded once, but that just proves Kestrel is accepting connections — these
 * heavier, DB/TMDB-backed endpoints can still refuse connections for a bit longer while the rest
 * of the host finishes warming up, so they need the same forgiving retry budget or every cold
 * launch shows "Network Error" until the user manually refreshes.
 */
export const HOME_COLD_START_RETRY = {
  retry: 15,
  retryDelay: 300,
} as const;
