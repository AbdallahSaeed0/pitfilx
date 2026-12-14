import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

/**
 * Grid roulette shared by Home's RouletteModal and My Device's DeviceRouletteModal.
 *
 * Every candidate sits in a grid that is sized to FIT the space it's given (no scrolling), and one
 * glowing frame glides tile-to-tile along a snake path (left→right, then right→left on the next
 * row…) — always to a neighbouring tile, so the eye can follow it — fast at first, then easing
 * down onto the winner. The chase runs on a single requestAnimationFrame loop that writes styles
 * directly; React does not re-render per hop.
 */

export type RouletteTile = {
  key: string;
  label: string;
  render: () => React.ReactNode;
  /** Image to warm up before the spin starts, so tiles don't pop in mid-chase. */
  preloadUrl?: string | null;
};

type Props = {
  tiles: RouletteTile[];
  /** Index into `tiles` the chase must land on. */
  winnerPos: number;
  /** Change it to start a new spin. */
  spinId: number;
  /** Poster box aspect, width / height (2/3 for posters, 1 for square thumbs). */
  aspect: number;
  onSettled: () => void;
  /** How many tiles actually fit on screen (≤ tiles.length). */
  onShownCount?: (n: number) => void;
};

/**
 * Most candidates handed to the grid. Every one of them is drawn: when they fit in the space they
 * are sized to fit (big screen = no scrolling); when they don't, tiles stay at TARGET_TILE_W and the
 * wall scrolls, following the chase frame.
 */
export const ROULETTE_GRID_MAX = 1500;

const MAX_TILE_W = 150;
/** Smallest tile size before the wall switches to scrolling instead of shrinking further. */
const TARGET_TILE_W = 58;
/** Titles under the tiles only when the tiles are big enough to read them. */
const LABEL_MIN_TILE_W = 92;
const LABEL_H = 20;
const CHASE_MS = 4200;
/** Higher = a longer, more dramatic slow-down at the end. */
const EASE_POWER = 2.6;
const SETTLE_DELAY_MS = 380;

/**
 * Picks what the grid shows: the whole pool when it fits, otherwise a random sample that always
 * contains the winner. Shuffled either way so the winner's position gives nothing away.
 */
export function sampleForGrid<T>(items: T[], winnerIndex: number, max = ROULETTE_GRID_MAX): { shown: T[]; winnerPos: number } {
  const picked: number[] = [winnerIndex];
  if (items.length <= max) {
    for (let i = 0; i < items.length; i++) if (i !== winnerIndex) picked.push(i);
  } else {
    const others = items.map((_, i) => i).filter((i) => i !== winnerIndex);
    for (let n = 0; n < max - 1; n++) {
      const j = n + Math.floor(Math.random() * (others.length - n));
      [others[n], others[j]] = [others[j]!, others[n]!];
      picked.push(others[n]!);
    }
  }
  for (let i = picked.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [picked[i], picked[j]] = [picked[j]!, picked[i]!];
  }
  return { shown: picked.map((i) => items[i]!), winnerPos: picked.indexOf(winnerIndex) };
}

type Layout = { cols: number; tileW: number; gap: number; labels: boolean; count: number; scroll: boolean };

/** Largest tile that lets `count` tiles fit inside w × h (with or without titles under them). */
function fitCount(count: number, w: number, h: number, aspect: number, labels: boolean): Layout {
  const gap = count > 60 ? 6 : count > 30 ? 8 : 12;
  const labelH = labels ? LABEL_H : 0;
  let best: Layout = { cols: Math.min(count, 4), tileW: 0, gap, labels, count, scroll: false };
  for (let cols = 1; cols <= Math.min(count, 64); cols++) {
    const rows = Math.ceil(count / cols);
    const byWidth = (w - gap * (cols - 1)) / cols;
    const byHeight = ((h - gap * (rows - 1)) / rows - labelH) * aspect;
    const tileW = Math.min(byWidth, byHeight, MAX_TILE_W);
    if (tileW > best.tileW) best = { cols, tileW, gap, labels, count, scroll: false };
  }
  return { ...best, tileW: Math.floor(best.tileW) };
}

/**
 * All `count` tiles, as big as fits without scrolling — or, when that would make them smaller than
 * TARGET_TILE_W, a full-width wall of TARGET_TILE_W-ish tiles that scrolls.
 */
function fitLayout(count: number, w: number, h: number, aspect: number): Layout {
  const withLabels = fitCount(count, w, h, aspect, true);
  if (withLabels.tileW >= LABEL_MIN_TILE_W) return withLabels;
  const bare = fitCount(count, w, h, aspect, false);
  if (bare.tileW >= TARGET_TILE_W) return bare;
  const gap = 6;
  const cols = Math.max(1, Math.min(count, Math.floor((w + gap) / (TARGET_TILE_W + gap))));
  const tileW = Math.min(MAX_TILE_W, Math.floor((w - gap * (cols - 1)) / cols));
  return { cols, tileW, gap, labels: false, count, scroll: true };
}

/** Snake order through the grid: every step moves to a neighbouring tile. */
function snakePath(count: number, cols: number): number[] {
  const path: number[] = [];
  const rows = Math.ceil(count / cols);
  for (let r = 0; r < rows; r++) {
    const row: number[] = [];
    for (let c = 0; c < cols; c++) {
      const i = r * cols + c;
      if (i < count) row.push(i);
    }
    if (r % 2 === 1) row.reverse();
    path.push(...row);
  }
  return path;
}

function preload(urls: string[], timeoutMs: number): Promise<void> {
  if (urls.length === 0) return Promise.resolve();
  const all = Promise.all(
    urls.map(
      (src) =>
        new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = img.onerror = () => resolve();
          img.src = src;
        }),
    ),
  ).then(() => undefined);
  return Promise.race([all, new Promise<void>((r) => window.setTimeout(r, timeoutMs))]);
}

export function RouletteGrid({ tiles: allTiles, winnerPos: allWinnerPos, spinId, aspect, onSettled, onShownCount }: Props) {
  const areaRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const cursorRef = useRef<HTMLDivElement>(null);
  const tileRefs = useRef<(HTMLDivElement | null)[]>([]);
  const posterRefs = useRef<(HTMLDivElement | null)[]>([]);
  const litRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);
  /** True while a scrolling-wall chase glides the scroll position itself (see tick). */
  const followingRef = useRef(false);
  const settleTimerRef = useRef<number | null>(null);
  const onSettledRef = useRef(onSettled);
  onSettledRef.current = onSettled;

  const [layout, setLayout] = useState<Layout | null>(null);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  const available = allTiles.length;

  // Size tiles to the area (and re-fit on window resize).
  useLayoutEffect(() => {
    const area = areaRef.current;
    if (!area || available === 0) return;
    const measure = () => {
      const next = fitLayout(available, area.clientWidth, area.clientHeight, aspect);
      setLayout((prev) =>
        prev &&
        prev.cols === next.cols &&
        prev.tileW === next.tileW &&
        prev.count === next.count &&
        prev.labels === next.labels &&
        prev.scroll === next.scroll
          ? prev
          : next,
      );
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(area);
    return () => ro.disconnect();
  }, [available, aspect]);

  // The tiles actually drawn: the winner plus the first others (already shuffled) that fit.
  const fitCountNow = layout?.count ?? 0;
  const { tiles, winnerPos } = useMemo(() => {
    if (fitCountNow <= 0 || fitCountNow >= allTiles.length) return { tiles: allTiles, winnerPos: allWinnerPos };
    const keep: number[] = [];
    for (let i = 0; i < allTiles.length && keep.length < fitCountNow; i++) {
      if (i === allWinnerPos) continue;
      if (keep.length < fitCountNow - 1) keep.push(i);
    }
    // Put the winner back at its relative spot so its position stays random.
    const at = Math.min(keep.length, keep.filter((i) => i < allWinnerPos).length);
    keep.splice(at, 0, allWinnerPos);
    return { tiles: keep.map((i) => allTiles[i]!), winnerPos: at };
  }, [allTiles, allWinnerPos, fitCountNow]);

  const count = layout ? tiles.length : 0;
  const onShownCountRef = useRef(onShownCount);
  onShownCountRef.current = onShownCount;
  useEffect(() => {
    if (count > 0) onShownCountRef.current?.(count);
  }, [count]);

  /** Puts the frame on tile `i` (and lights it). `ms` = glide duration; 0 = jump. */
  const placeCursor = useCallback((i: number, ms: number) => {
    const cursor = cursorRef.current;
    const grid = gridRef.current;
    const poster = posterRefs.current[i];
    if (!cursor || !grid || !poster) return;
    const g = grid.getBoundingClientRect();
    const p = poster.getBoundingClientRect();
    cursor.style.transition = ms > 0
      ? `transform ${ms}ms cubic-bezier(0.25,0.8,0.25,1), width ${ms}ms ease, height ${ms}ms ease, opacity 200ms`
      : "opacity 200ms";
    cursor.style.width = `${p.width}px`;
    cursor.style.height = `${p.height}px`;
    cursor.style.transform = `translate(${p.left - g.left}px, ${p.top - g.top}px)`;
    cursor.style.opacity = "1";

    // Scrolling wall: keep the frame's row in view (centred), smoothly once the chase has slowed.
    const area = areaRef.current;
    if (area && layoutRef.current?.scroll && !followingRef.current) {
      const a = area.getBoundingClientRect();
      const top = p.top - a.top + area.scrollTop;
      const margin = p.height;
      if (top < area.scrollTop + margin || top + p.height > area.scrollTop + area.clientHeight - margin) {
        area.scrollTo({ top: top - (area.clientHeight - p.height) / 2, behavior: ms >= 120 ? "smooth" : "auto" });
      }
    }

    const prev = litRef.current;
    if (prev != null && prev !== i) {
      const el = tileRefs.current[prev];
      if (el) el.style.opacity = "0.5";
    }
    const el = tileRefs.current[i];
    if (el) el.style.opacity = "1";
    litRef.current = i;
  }, []);

  const stop = useCallback(() => {
    if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
    if (settleTimerRef.current != null) window.clearTimeout(settleTimerRef.current);
    rafRef.current = null;
    settleTimerRef.current = null;
  }, []);

  // Run a spin whenever spinId changes (once the grid has been laid out).
  const layoutReady = layout != null;
  useEffect(() => {
    if (!layoutReady || count === 0) return;
    let cancelled = false;
    stop();

    // Reset every tile to the "in play" look.
    tileRefs.current.forEach((el) => {
      if (!el) return;
      el.style.transition = "opacity 180ms ease, transform 420ms cubic-bezier(0.2,0.9,0.3,1.3), filter 420ms ease";
      el.style.opacity = "0.5";
      el.style.transform = "none";
      el.style.filter = "none";
    });
    litRef.current = null;
    if (cursorRef.current) {
      cursorRef.current.style.opacity = "0";
      cursorRef.current.dataset.settled = "false";
    }

    const settle = () => {
      tileRefs.current.forEach((el, i) => {
        if (!el) return;
        el.style.opacity = i === winnerPos ? "1" : "0.28";
        el.style.filter = i === winnerPos ? "none" : "grayscale(0.6)";
        el.style.transform = i === winnerPos ? "scale(1.07)" : "scale(0.97)";
      });
      if (cursorRef.current) cursorRef.current.dataset.settled = "true";
      // The winner grew — keep the frame hugging it.
      window.setTimeout(() => !cancelled && placeCursor(winnerPos, 250), 440);
      onSettledRef.current();
    };

    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const path = snakePath(count, layoutRef.current?.cols ?? count);
    const winnerStep = path.indexOf(winnerPos);

    void preload(
      tiles.map((t) => t.preloadUrl).filter((u): u is string => Boolean(u)),
      900,
    ).then(() => {
      if (cancelled) return;
      if (count === 1 || reduceMotion) {
        placeCursor(winnerPos, 0);
        settleTimerRef.current = window.setTimeout(settle, 150);
        return;
      }
      const lay = layoutRef.current;
      const area = areaRef.current;
      const scrolling = Boolean(lay?.scroll && area);

      // Where the chase runs, as a step k = 0…totalSteps → tile index.
      let totalSteps: number;
      let tileAt: (k: number) => number;
      let chaseMs: number;
      let maxHop: number;
      if (scrolling) {
        // Scrolling wall: one steady run in ONE direction (no wrapping back to the top), about
        // seven rows long, ending on the winner — so the page glides calmly down (or up) to it.
        const want = Math.min(count - 1, (lay!.cols || 1) * 7);
        const down = winnerStep >= want || winnerStep >= count - 1 - winnerStep;
        const dist = down ? Math.min(want, winnerStep) : Math.min(want, count - 1 - winnerStep);
        const startStep = down ? winnerStep - dist : winnerStep + dist;
        totalSteps = dist;
        tileAt = (k) => path[down ? startStep + k : startStep - k]!;
        chaseMs = CHASE_MS + 1800;
        maxHop = 1;
      } else {
        // Start somewhere random; go round the snake enough laps to land exactly on the winner.
        const startStep = Math.floor(Math.random() * count);
        // Small walls go round a few times; a big wall is one long sweep.
        const laps = count >= 48 ? 1 : Math.max(2, Math.ceil(40 / count));
        totalSteps = laps * count + ((winnerStep - startStep + count) % count);
        tileAt = (k) => path[(startStep + k) % count]!;
        chaseMs = count > 150 ? CHASE_MS + 1200 : count > 80 ? CHASE_MS + 600 : CHASE_MS;
        // On big walls one-tile-per-frame would take ~count/60 seconds, so allow a few tiles per frame there.
        maxHop = Math.max(1, Math.ceil(count / 120));
      }

      /** Scroll position that centres tile i's row in the area. */
      const scrollTargetFor = (i: number) => {
        const poster = posterRefs.current[i];
        if (!area || !poster) return 0;
        const a = area.getBoundingClientRect();
        const p = poster.getBoundingClientRect();
        const top = p.top - a.top + area.scrollTop;
        const max = area.scrollHeight - area.clientHeight;
        return Math.max(0, Math.min(max, top - (area.clientHeight - p.height) / 2));
      };

      followingRef.current = scrolling;
      if (scrolling) area!.scrollTop = scrollTargetFor(tileAt(0));
      placeCursor(tileAt(0), 0);

      const t0 = performance.now();
      let shown = 0;
      let lastHopAt = t0;
      let lastFrame = t0;
      const tick = (now: number) => {
        if (cancelled) return;
        const t = Math.min(1, (now - t0) / chaseMs);
        // At full speed the curve can advance >1 tile per frame; never skip more than maxHop —
        // trail by a frame or two instead and catch up once it slows down.
        const target = Math.floor((1 - Math.pow(1 - t, EASE_POWER)) * totalSteps);
        const step = Math.min(target, shown + maxHop);
        if (step !== shown) {
          const interval = now - lastHopAt;
          lastHopAt = now;
          shown = step;
          placeCursor(tileAt(step), Math.max(40, Math.min(300, interval * 0.9)));
        }
        if (scrolling) {
          // Ease the scroll toward the frame's row every frame — a glide, never a jump.
          const dt = Math.min(64, now - lastFrame);
          const goal = scrollTargetFor(tileAt(shown));
          area!.scrollTop += (goal - area!.scrollTop) * (1 - Math.pow(0.9, dt / 16.7));
        }
        lastFrame = now;
        if (t < 1 || shown < totalSteps) {
          rafRef.current = requestAnimationFrame(tick);
        } else {
          followingRef.current = false;
          placeCursor(winnerPos, 200);
          settleTimerRef.current = window.setTimeout(settle, SETTLE_DELAY_MS);
        }
      };
      rafRef.current = requestAnimationFrame(tick);
    });

    return () => {
      cancelled = true;
      followingRef.current = false;
      stop();
    };
    // tiles/winnerPos are fixed for a given spinId.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spinId, layoutReady, count]);

  // Keep the frame on its tile when the window (and so the tiles) resize.
  useEffect(() => {
    if (litRef.current != null) placeCursor(litRef.current, 0);
  }, [layout, placeCursor]);

  return (
    <div
      ref={areaRef}
      className={
        layout?.scroll
          ? "relative flex min-h-0 flex-1 justify-center overflow-y-auto overflow-x-hidden [scrollbar-gutter:stable]"
          : "relative flex min-h-0 flex-1 items-center justify-center overflow-hidden"
      }
    >
      {layout ? (
        <div
          ref={gridRef}
          className="relative grid h-max"
          style={{ gap: layout.gap, gridTemplateColumns: `repeat(${layout.cols}, ${layout.tileW}px)` }}
        >
          {tiles.map((tile, i) => (
            <div
              key={`${tile.key}-${i}`}
              ref={(el) => {
                tileRefs.current[i] = el;
              }}
              className="min-w-0"
              style={{ opacity: 0.5, willChange: "opacity, transform" }}
            >
              <div
                ref={(el) => {
                  posterRefs.current[i] = el;
                }}
                className="overflow-hidden rounded-md bg-white/[0.04] ring-1 ring-white/10"
                title={layout.labels ? undefined : tile.label}
                style={{ width: layout.tileW, height: Math.round(layout.tileW / aspect) }}
              >
                {tile.render()}
              </div>
              {layout.labels ? (
                <p className="mt-1.5 truncate text-[11px] leading-tight text-white/70" style={{ height: LABEL_H - 6 }}>
                  {tile.label}
                </p>
              ) : null}
            </div>
          ))}
          {/* The moving frame. */}
          <div
            ref={cursorRef}
            aria-hidden
            className="pointer-events-none absolute left-0 top-0 rounded-lg ring-[3px] ring-pitflix-primary data-[settled=true]:animate-pulse"
            style={{
              opacity: 0,
              boxShadow: "0 0 26px 4px rgba(139,92,246,0.55), inset 0 0 18px rgba(139,92,246,0.25)",
              willChange: "transform, width, height",
            }}
          />
        </div>
      ) : null}
    </div>
  );
}
