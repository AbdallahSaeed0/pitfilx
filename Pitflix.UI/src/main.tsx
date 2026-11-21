import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ReactQueryDevtools } from "@tanstack/react-query-devtools";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import React from "react";
import ReactDOM from "react-dom/client";
import { restoreQueryCache, startQueryCachePersistence } from "./api/queryCachePersistence";
import "./index.css";

declare global {
  interface Window {
    /** The API origin for this run, set before the app's modules load (see api/client.ts). */
    __PITFLIX_API_ORIGIN__?: string;
  }
}

/**
 * The desktop shell picks the API's port at launch — 5280 normally, another free port when 5280 is
 * taken — so ask it before loading anything that builds API URLs. App (and through it api/client.ts)
 * is imported only after this, which is why it's a dynamic import.
 */
async function resolveApiOrigin(): Promise<void> {
  if (!isTauri()) return;
  try {
    window.__PITFLIX_API_ORIGIN__ = await invoke<string>("api_origin");
    // If the API had to move to another port while we're open, reload onto the new one.
    void listen<string>("api-origin-changed", () => window.location.reload());
  } catch {
    // Older shell without the command — api/client.ts falls back to the default origin.
  }
}

async function boot() {
  await resolveApiOrigin();
  const [{ default: App }, { API_ORIGIN }] = await Promise.all([import("./App"), import("./api/client")]);

  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 5 * 60_000, // 5 min — avoids re-fetch on every navigation
        gcTime: 15 * 60_000, // 15 min — keep unused data in memory
        retry: 1,
        refetchOnWindowFocus: false,
      },
    },
  });

  // Seed from the previous session before the first render so pages paint with real data instead of
  // skeletons, then keep the snapshot current. Without this every launch is a fully cold cache.
  // Keyed to the API origin: a snapshot from a run on another port holds image URLs that no longer work.
  restoreQueryCache(queryClient, API_ORIGIN);
  startQueryCachePersistence(queryClient, API_ORIGIN);

  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <QueryClientProvider client={queryClient}>
        <App />
        {import.meta.env.DEV ? <ReactQueryDevtools initialIsOpen={false} buttonPosition="bottom-left" /> : null}
      </QueryClientProvider>
    </React.StrictMode>,
  );

  // Hand off from the static splash in index.html (which covered the transparent window while the
  // bundle loaded) to React's own UI. rAF fires after the first commit has painted, so there's no
  // flash of an empty window between the two.
  requestAnimationFrame(dismissBootSplash);
}

const dismissBootSplash = () => document.getElementById("boot-splash")?.remove();

void boot();

// Backstop: rAF is paused while the window is hidden or minimised (same trap PageTransition
// documents), and a splash that never clears would sit on top of the whole app. Idempotent.
setTimeout(dismissBootSplash, 4000);
