import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQuery } from "@tanstack/react-query";
import { open, save } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { ArrowDown, ArrowUp, Check, ChevronLeft, ChevronRight, Download, FileDown, HardDrive, Info, Magnet, Play, Users, X } from "lucide-react";
import { getEpisodeEztvTorrents, getSeasonEztvTorrents } from "../api/eztv";
import { getEpisodePsaTorrents, getMoviePsaTorrents, getSeasonPsaTorrents } from "../api/psa";
import { getEpisodeTpbTorrents, getMovieTpbTorrents, getSeasonTpbTorrents } from "../api/tpb";
import { downloadWsmTorrent, getEpisodeWsmTorrents, getMovieWsmTorrents, getSeasonWsmTorrents, saveTorrentFile, type WsmTorrent } from "../api/wsm";
import { getMovieYtsTorrents } from "../api/yts";
import { type StremioAddonProvider, getEpisodeStremioAddonStreams, getMovieStremioAddonStreams } from "../api/stremioAddon";
import { Spinner } from "./ui/Spinner";
import { usePlayback } from "../hooks/usePlayback";
import { TorrentStreamProgress } from "./TorrentStreamProgress";
import { DownloadFilterBar, EMPTY_FILTERS, matchesFilters, useDownloadFilters } from "./DownloadFilterBar";

interface WsmDownloadModalProps {
  isOpen: boolean;
  onClose: () => void;
  mode: "movie" | "episode" | "season";
  tmdbId: number;
  /** WatchSoMuch's internal id is exactly the numeric part of this IMDb id — required to resolve the title. */
  imdbId?: string | null;
  title: string;
  season?: number;
  episode?: number;
  episodeLabel?: string;
  /** Required for movie mode — the release year must be exact, or the title page 404s. */
  year?: number | null;
}

type ProviderTab = "stremio" | "comet" | "mediafusion" | "magnetio" | "meteor" | "wsm" | "yts" | "tpb" | "psa" | "eztv";
type RowState = "idle" | "loading" | "ok" | "err";
type RowAction = "magnet" | "torrent" | "stream";
type SortColumn = "best" | "quality" | "size" | "seeds";

const MOVIE_PROVIDERS: ProviderTab[] = ["stremio", "comet", "mediafusion", "magnetio", "meteor", "wsm", "yts", "tpb", "psa"];
// EZTV has no movie catalog — TV only.
const SERIES_PROVIDERS: ProviderTab[] = ["stremio", "comet", "mediafusion", "magnetio", "meteor", "wsm", "tpb", "psa", "eztv"];
const SEASON_PROVIDERS: ProviderTab[] = ["wsm", "tpb", "psa", "eztv"];

function isBroadAddonProvider(provider: ProviderTab): provider is "comet" | "mediafusion" | "magnetio" | "meteor" {
  return provider === "comet" || provider === "mediafusion" || provider === "magnetio" || provider === "meteor";
}

function torrentDefaultName(title: string): string {
  const name = title.replace(/[<>:"/\\|?*]/g, " ").replace(/\s+/g, " ").trim();
  return `${name || "download"}.torrent`;
}

/** Keyed by the torrent itself, not its row position — filtering/sorting moves rows around, and a
 * position key would show one row's "Copied"/spinner state on whichever row slid into its place. */
function rowActionKey(provider: ProviderTab, row: WsmTorrent, action: RowAction): string {
  const id = row.infoHash?.trim() || row.magnetLink?.trim() || row.torrentFileUrl?.trim() || row.directUrl?.trim() || row.title;
  return `${provider}-${id}-${row.fileIndex ?? ""}-${action}`;
}

function isSeedBadge(badge: string): boolean {
  return /\d+\s*seeds?/i.test(badge);
}

const QUALITY_RANK: Record<string, number> = { "4K": 4, "1080p": 3, "720p": 2, "480p": 1, Unknown: 0 };

function scoreEntry(torrent: WsmTorrent): number {
  let score = 0;
  const t = torrent.title.toLowerCase();
  const badges = torrent.badges.map((b) => b.toLowerCase());
  const quality = torrent.quality.toLowerCase();

  // Codec
  if (badges.includes("hevc") || t.includes("x265") || t.includes("h.265")) score += 3;
  else if (t.includes("x264") || t.includes("h.264")) score -= 1;

  // Bit depth
  if (badges.includes("10bit") || t.includes("10bit") || t.includes("10-bit")) score += 2;

  // Source
  if (badges.includes("remux") || t.includes("remux")) score += 4;
  else if (badges.includes("web-dl") || t.includes("web-dl")) score += 2;
  else if (badges.includes("webrip") || t.includes("webrip")) score += 1;
  else if (t.includes("telesync") || t.includes("ts ") || t.includes("cam") || t.includes("screener")) score -= 3;

  // Resolution
  if (quality === "4k") score += 3;
  else if (quality === "1080p") score += 2;
  else if (quality === "720p") score += 1;

  // Audio
  if (badges.includes("dolby") || t.includes("atmos") || t.includes("truehd")) score += 1;
  if (badges.includes("5.1ch") || badges.includes("7.1ch") || t.includes("dd5.1") || t.includes("ddp5.1")) score += 1;

  // Trusted rippers
  const trustedRippers = ["psa", "utr", "neonoir", "tigole", "megusta", "galaxy", "ion10", "qman"];
  if (trustedRippers.some((r) => t.includes(r))) score += 2;

  // HDR
  if (badges.includes("hdr10+") || badges.includes("hdr") || t.includes("hdr")) score += 1;

  return score;
}

function getTier(score: number): {
  label: string;
  color: string;
  textColor: string;
  icon: string;
} {
  if (score >= 10) return { label: "Excellent", color: "bg-yellow-500/20", textColor: "text-yellow-400", icon: "✦" };
  if (score >= 7) return { label: "Recommended", color: "bg-green-500/20", textColor: "text-green-400", icon: "✦" };
  if (score >= 4) return { label: "Good", color: "bg-gray-500/20", textColor: "text-gray-300", icon: "·" };
  if (score >= 1) return { label: "Average", color: "bg-gray-500/10", textColor: "text-gray-500", icon: "·" };
  return { label: "Low Quality", color: "bg-red-500/10", textColor: "text-red-400", icon: "✗" };
}

/** Torrentio-style titles carry stats after the name ("Name\n👤 38 💾 2.64 GB ⚙️ EXT"). Split them out. */
function parseRelease(row: WsmTorrent): { name: string; seeds: number | null; origin: string | null } {
  const raw = row.title ?? "";
  const cut = raw.search(/\n|👤|💾|⚙️/u);
  const name = (cut > 0 ? raw.slice(0, cut) : raw).trim() || raw.trim();
  let seeds: number | null = null;
  const m = raw.match(/👤\s*(\d+)/u);
  if (m) seeds = parseInt(m[1]!, 10);
  else {
    for (const b of row.badges) {
      const bm = b.match(/(\d+)\s*seeds?/i);
      if (bm) {
        seeds = parseInt(bm[1]!, 10);
        break;
      }
    }
  }
  const o = raw.match(/⚙️\s*([^\s👤💾]+)/u);
  return { name, seeds, origin: o ? o[1]! : null };
}

function parseSizeGb(size: string): number {
  const match = size.match(/([\d.]+)\s*(GB|MB)/i);
  if (!match) return 0;
  const value = parseFloat(match[1]);
  return match[2].toUpperCase() === "MB" ? value / 1024 : value;
}

const COMET_JUNK_RESULT =
  /\b(trailer|teaser|featurette|interview|review|behind[\s._-]*the[\s._-]*scenes|promo|tv[\s._-]*spot|surveillance|classroom|lecture|reaction|explained|reveals?|clip)\b/i;
const TITLE_STOP_WORDS = new Set(["a", "an", "and", "at", "for", "in", "of", "on", "the", "to"]);

function normalizedWords(value: string): string[] {
  return value
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function isRelevantBroadAddonResult(
  torrent: WsmTorrent,
  context: {
    mode: WsmDownloadModalProps["mode"];
    title: string;
    year: number | null;
    season?: number;
    episode?: number;
  },
): boolean {
  const resultText = torrent.title;
  const resultWords = new Set(normalizedWords(resultText));
  const titleWords = normalizedWords(context.title).filter(
    (word) => word.length > 1 && !TITLE_STOP_WORDS.has(word),
  );

  if (titleWords.length > 0 && !titleWords.every((word) => resultWords.has(word))) return false;
  if (COMET_JUNK_RESULT.test(resultText) || /\binternet[\s._-]*archive\b/i.test(resultText)) return false;

  const sizeGb = parseSizeGb(torrent.size);
  const minimumSizeGb = context.mode === "movie" ? 0.2 : 0.04;
  if (sizeGb > 0 && sizeGb < minimumSizeGb) return false;

  if (context.mode === "movie" && context.year) {
    const resultYears = Array.from(resultText.matchAll(/\b(?:19|20)\d{2}\b/g), (match) => Number(match[0]));
    if (resultYears.length > 0 && !resultYears.includes(context.year)) return false;
  }

  if (context.mode === "episode" && context.season != null && context.episode != null) {
    const episodeMarkers = Array.from(resultText.matchAll(/\bS(\d{1,2})E(\d{1,3})\b/gi));
    if (
      episodeMarkers.length > 0 &&
      !episodeMarkers.some(
        (match) => Number(match[1]) === context.season && Number(match[2]) === context.episode,
      )
    )
      return false;
  }

  return true;
}

function filterBroadAddonResults(
  items: WsmTorrent[],
  context: Parameters<typeof isRelevantBroadAddonResult>[1],
  limitResults: boolean,
): WsmTorrent[] {
  const perQualityLimit: Record<string, number> = {
    "4K": 30,
    "1080p": 30,
    "720p": 25,
    "480p": 15,
    Unknown: 10,
  };
  const qualityCounts = new Map<string, number>();
  const relevant = items.filter((item) => isRelevantBroadAddonResult(item, context));
  if (!limitResults) return relevant;
  return relevant
    .filter((item) => {
      const count = qualityCounts.get(item.quality) ?? 0;
      const limit = perQualityLimit[item.quality] ?? 15;
      if (count >= limit) return false;
      qualityCounts.set(item.quality, count + 1);
      return true;
    })
    .slice(0, 110);
}

function badgeClass(badge: string): string {
  switch (badge) {
    case "HEVC":
    case "x264":
      return "bg-teal-500/20 text-teal-300";
    case "Dolby":
      return "bg-blue-900/40 text-blue-300";
    case "5.1Ch":
    case "7.1Ch":
      return "bg-gray-500/20 text-gray-300";
    case "HDR":
    case "HDR10+":
      return "bg-orange-500/20 text-orange-300";
    case "10bit":
      return "bg-slate-500/20 text-slate-300";
    case "Remux":
      return "bg-amber-500/20 text-amber-300";
    case "WEBRip":
    case "WEB-DL":
    case "WEB":
      return "bg-gray-500/20 text-gray-300";
    case "Bluray":
      return "bg-indigo-500/20 text-indigo-300";
    case "HDTV":
      return "bg-gray-500/20 text-gray-300";
    case "PSA":
      return "bg-violet-500/20 text-violet-300";
    default:
      return "bg-gray-500/20 text-gray-300";
  }
}

function providerLabel(tab: ProviderTab): string {
  switch (tab) {
    case "stremio":
      return "Torrentio";
    case "comet":
      return "Comet";
    case "mediafusion":
      return "MediaFusion";
    case "magnetio":
      return "Magnetio";
    case "meteor":
      return "Meteor";
    case "wsm":
      return "WatchSoMuch";
    case "yts":
      return "YTS";
    case "tpb":
      return "Pirate Bay";
    case "psa":
      return "PSA";
    case "eztv":
      return "EZTV";
  }
}

/** Strip placeholder / subtitle suffixes so indexer searches use the core show name. */
function normalizeSearchTitle(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "…") return "";
  const base = trimmed.split(":")[0]?.trim() ?? trimmed;
  return base;
}

function providerDot(tab: ProviderTab): string {
  switch (tab) {
    case "stremio":
      return "bg-orange-400";
    case "comet":
      return "bg-cyan-400";
    case "mediafusion":
      return "bg-fuchsia-400";
    case "magnetio":
      return "bg-emerald-400";
    case "meteor":
      return "bg-sky-400";
    case "wsm":
      return "bg-amber-400";
    case "yts":
      return "bg-green-400";
    case "tpb":
      return "bg-sky-400";
    case "psa":
      return "bg-violet-400";
    case "eztv":
      return "bg-rose-400";
  }
}

function qualityTileClass(quality: string): string {
  switch (quality) {
    case "4K":
      return "border-violet-400/30 bg-violet-500/[0.12] text-violet-200";
    case "1080p":
      return "border-sky-400/25 bg-sky-500/[0.1] text-sky-200";
    case "720p":
      return "border-emerald-400/25 bg-emerald-500/[0.08] text-emerald-200";
    default:
      return "border-white/10 bg-white/[0.04] text-zinc-300";
  }
}

function tierDot(score: number): string {
  if (score >= 10) return "bg-amber-400";
  if (score >= 7) return "bg-emerald-400";
  if (score >= 4) return "bg-sky-400";
  if (score >= 1) return "bg-zinc-400";
  return "bg-rose-400";
}

export function WsmDownloadModal({
  isOpen,
  onClose,
  mode,
  tmdbId,
  imdbId,
  title,
  season,
  episode,
  episodeLabel,
  year,
}: WsmDownloadModalProps) {
  const { play } = usePlayback();
  const [provider, setProvider] = useState<ProviderTab>("wsm");
  const [rowState, setRowState] = useState<Record<string, RowState>>({});
  const [rowError, setRowError] = useState<Record<string, string>>({});
  const [sortColumn, setSortColumn] = useState<SortColumn | null>(null);
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [showInfo, setShowInfo] = useState(false);
  const [showUnfilteredAddon, setShowUnfilteredAddon] = useState(false);
  const [filters, setFilters] = useDownloadFilters();
  const [streamPreparation, setStreamPreparation] = useState<{
    infoHash: string;
    label: string;
    rowKey: string;
    error?: string;
  } | null>(null);
  const cancelledStreamsRef = useRef(new Set<string>());

  const providerTabs = mode === "movie" ? MOVIE_PROVIDERS : mode === "season" ? SEASON_PROVIDERS : SERIES_PROVIDERS;
  const activeProvider = providerTabs.includes(provider) ? provider : "wsm";

  const searchTitle = normalizeSearchTitle(title);
  const validYear = typeof year === "number" && Number.isFinite(year) && year > 1900 ? year : null;

  const hasWsmData = mode === "movie" ? !!imdbId && !!validYear : !!imdbId;
  const hasYtsData = mode === "movie" && !!searchTitle && !!validYear;
  const hasTpbData = mode === "movie" ? !!searchTitle && !!validYear : !!searchTitle;
  const hasPsaData = hasTpbData;
  // EZTV is ID-exact like WSM, not title-search like TPB/PSA — and TV-only.
  const hasEztvData = mode !== "movie" && !!imdbId;
  const hasStremioData = mode !== "season" && !!imdbId;

  useEffect(() => {
    if (isOpen) {
      setProvider(mode === "season" ? "wsm" : "stremio");
      setShowUnfilteredAddon(false);
    }
  }, [isOpen, tmdbId, mode, season, episode]);

  const wsmQuery = useQuery({
    queryKey: ["wsm", mode, tmdbId, season, episode, imdbId, title, validYear],
    queryFn: () => {
      if (mode === "movie") return getMovieWsmTorrents(tmdbId, imdbId!, title, validYear!);
      if (mode === "season") return getSeasonWsmTorrents(tmdbId, season ?? 0, imdbId!);
      return getEpisodeWsmTorrents(tmdbId, season ?? 0, episode ?? 0, imdbId!);
    },
    enabled: isOpen && hasWsmData,
    staleTime: 30 * 60 * 1000,
  });

  const ytsQuery = useQuery({
    queryKey: ["yts", "movie", tmdbId, imdbId, title, validYear],
    queryFn: () => getMovieYtsTorrents(tmdbId, imdbId, title, validYear!),
    enabled: isOpen && hasYtsData,
    staleTime: 30 * 60 * 1000,
  });

  const tpbQuery = useQuery({
    queryKey: ["tpb", mode, tmdbId, season, episode, title, validYear, imdbId],
    queryFn: () => {
      if (mode === "movie") return getMovieTpbTorrents(tmdbId, title, validYear!, imdbId);
      if (mode === "season") return getSeasonTpbTorrents(tmdbId, season ?? 0, title);
      return getEpisodeTpbTorrents(tmdbId, season ?? 0, episode ?? 0, title);
    },
    enabled: isOpen && hasTpbData,
    staleTime: 30 * 60 * 1000,
  });

  const psaQuery = useQuery({
    queryKey: ["psa", "v4", mode, tmdbId, season, episode, searchTitle, validYear],
    queryFn: () => {
      if (mode === "movie") return getMoviePsaTorrents(tmdbId, searchTitle, validYear!);
      if (mode === "season") return getSeasonPsaTorrents(tmdbId, season ?? 0, searchTitle);
      return getEpisodePsaTorrents(tmdbId, season ?? 0, episode ?? 0, searchTitle);
    },
    enabled: isOpen && hasPsaData,
    // PSA's scrape is the most expensive of the four (multi-query, multi-site cascade — see
    // PsaScraperService), and the backend now caches its results server-side too. Match WSM/TPB's
    // staleTime/refetch behavior instead of forcing a fresh network round-trip on every tab
    // switch/remount — that combo (2 min + refetchOnMount:"always") previously meant re-opening the
    // PSA tab almost always re-ran the whole cascade.
    staleTime: 30 * 60 * 1000,
  });

  const eztvQuery = useQuery({
    queryKey: ["eztv", mode, tmdbId, season, episode, imdbId],
    queryFn: () => {
      if (mode === "season") return getSeasonEztvTorrents(tmdbId, season ?? 0, imdbId!);
      return getEpisodeEztvTorrents(tmdbId, season ?? 0, episode ?? 0, imdbId!);
    },
    enabled: isOpen && hasEztvData,
    staleTime: 30 * 60 * 1000,
  });

  const addonOptions = (provider: StremioAddonProvider) => ({
    queryKey: ["stremio-addon", provider, mode, tmdbId, season, episode, imdbId],
    queryFn: () => mode === "movie"
      ? getMovieStremioAddonStreams(tmdbId, imdbId!, provider)
      : getEpisodeStremioAddonStreams(tmdbId, season ?? 0, episode ?? 0, imdbId!, provider),
    enabled: isOpen && hasStremioData,
    staleTime: 15 * 60 * 1000,
  });
  const stremioQuery = useQuery(addonOptions("torrentio"));
  const cometQuery = useQuery(addonOptions("comet"));
  const mediaFusionQuery = useQuery(addonOptions("mediafusion"));
  const magnetioQuery = useQuery(addonOptions("magnetio"));
  const meteorQuery = useQuery(addonOptions("meteor"));

  const activeQuery = {
    stremio: stremioQuery, comet: cometQuery, mediafusion: mediaFusionQuery,
    magnetio: magnetioQuery, meteor: meteorQuery, yts: ytsQuery, tpb: tpbQuery,
    psa: psaQuery, eztv: eztvQuery, wsm: wsmQuery,
  }[activeProvider];
  const hasRequiredData =
    activeProvider === "stremio" || isBroadAddonProvider(activeProvider)
      ? hasStremioData
      : activeProvider === "yts"
      ? hasYtsData
      : activeProvider === "tpb"
        ? hasTpbData
        : activeProvider === "psa"
          ? hasPsaData
          : activeProvider === "eztv"
            ? hasEztvData
            : hasWsmData;

  const activeQueryLoading =
    hasRequiredData &&
    (activeQuery.isFetching ||
      (activeQuery.isPending && activeQuery.fetchStatus !== "idle" && !activeQuery.isFetched));

  /**
   * Per-tab progress, so a slow provider (EZTV in particular can take many seconds when its
   * upstream is struggling) doesn't hide the fact that other tabs already have results. All the
   * provider queries run in parallel from the moment the modal opens, so this is just surfacing
   * state we already have.
   */
  const providerStatus = useMemo(() => {
    const entry = (
      q: { isFetching: boolean; data?: { items?: unknown[] } | undefined; isFetched: boolean },
      available: boolean,
    ) => ({
      available,
      loading: available && q.isFetching,
      count: (q.data?.items ?? []).length,
      done: available && q.isFetched && !q.isFetching,
    });
    return {
      wsm: entry(wsmQuery, hasWsmData),
      yts: entry(ytsQuery, hasYtsData),
      tpb: entry(tpbQuery, hasTpbData),
      psa: entry(psaQuery, hasPsaData),
      eztv: entry(eztvQuery, hasEztvData),
      stremio: entry(stremioQuery, hasStremioData),
      comet: entry(cometQuery, hasStremioData),
      mediafusion: entry(mediaFusionQuery, hasStremioData),
      magnetio: entry(magnetioQuery, hasStremioData),
      meteor: entry(meteorQuery, hasStremioData),
    } as Record<ProviderTab, { available: boolean; loading: boolean; count: number; done: boolean }>;
  }, [
    wsmQuery, ytsQuery, tpbQuery, psaQuery, eztvQuery, stremioQuery, cometQuery, mediaFusionQuery, magnetioQuery, meteorQuery,
    hasWsmData, hasYtsData, hasTpbData, hasPsaData, hasEztvData, hasStremioData,
  ]);

  const broadAddonItems = isBroadAddonProvider(activeProvider) ? activeQuery.data?.items ?? [] : [];
  const relevantBroadAddonItems = useMemo(
    () =>
      filterBroadAddonResults(broadAddonItems, {
        mode,
        title: searchTitle,
        year: validYear,
        season,
        episode,
      }, activeProvider !== "meteor"),
    [broadAddonItems, mode, searchTitle, validYear, season, episode, activeProvider],
  );
  const broadAddonHiddenCount = Math.max(0, broadAddonItems.length - relevantBroadAddonItems.length);

  /** The active tab's results before the user's filter chips. */
  const baseItems = useMemo(
    () =>
      isBroadAddonProvider(activeProvider) && !showUnfilteredAddon
        ? relevantBroadAddonItems
        : activeQuery.data?.items ?? [],
    [activeProvider, activeQuery.data, relevantBroadAddonItems, showUnfilteredAddon],
  );

  const rows = useMemo(() => {
    const items = baseItems.filter((t) => matchesFilters(t, filters));
    const sorted = [...items];
    const col = sortColumn ?? "best";
    const dir = sortColumn ? sortDir : "desc";
    const value = (t: WsmTorrent) =>
      col === "quality"
        ? QUALITY_RANK[t.quality] ?? 0
        : col === "size"
          ? parseSizeGb(t.size)
          : col === "seeds"
            ? parseRelease(t).seeds ?? -1
            : scoreEntry(t);
    sorted.sort((a, b) => {
      if (activeProvider === "meteor" && col === "best") {
        const seededHD = (row: WsmTorrent) =>
          (row.quality === "1080p" || row.quality === "720p") && (parseRelease(row).seeds ?? 0) > 0;
        const priority = Number(seededHD(b)) - Number(seededHD(a));
        if (priority) return priority;
      }
      const d = dir === "asc" ? value(a) - value(b) : value(b) - value(a);
      if (d !== 0 || col !== "best") return d;
      return (parseRelease(b).seeds ?? -1) - (parseRelease(a).seeds ?? -1);
    });
    return sorted;
  }, [baseItems, filters, sortColumn, sortDir, activeProvider]);

  const toggleSort = (column: SortColumn) => {
    if (column === "best") {
      setSortColumn(null);
      setSortDir("desc");
      return;
    }
    if (sortColumn === column) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortColumn(column);
      setSortDir("desc");
    }
  };

  const handleMagnet = async (row: WsmTorrent) => {
    if (!isTauri()) return;
    if (!row.magnetLink?.trim()) return;

    const rowKey = rowActionKey(activeProvider, row, "magnet");
    setRowState((p) => ({ ...p, [rowKey]: "loading" }));
    setRowError((p) => {
      const next = { ...p };
      delete next[rowKey];
      return next;
    });

    const pickSavePath = async () => {
      const selected = await open({ directory: true, multiple: false, title: "Choose a save folder" });
      return typeof selected === "string" ? selected : Array.isArray(selected) ? selected[0] : null;
    };

    try {
      let result = await downloadWsmTorrent({ magnetLink: row.magnetLink, fileIndex: row.fileIndex });
      if (result.action === "open_magnet") {
        await openUrl(row.magnetLink);
      }
      setRowState((p) => ({ ...p, [rowKey]: "ok" }));
    } catch (e) {
      const axiosError = (e as { response?: { data?: { error?: string } } })?.response?.data?.error;
      const needsFolder =
        typeof axiosError === "string" && axiosError.toLowerCase().includes("save folder");

      if (needsFolder) {
        try {
          const savePath = await pickSavePath();
          if (!savePath) {
            setRowState((p) => ({ ...p, [rowKey]: "idle" }));
            return;
          }
          const result = await downloadWsmTorrent({
            magnetLink: row.magnetLink,
            savePath,
            fileIndex: row.fileIndex,
          });
          if (result.action === "open_magnet") {
            await openUrl(row.magnetLink);
          }
          setRowState((p) => ({ ...p, [rowKey]: "ok" }));
          return;
        } catch (retryErr) {
          const retryAxios = (retryErr as { response?: { data?: { error?: string } } })?.response?.data?.error;
          const retryMessage =
            retryErr instanceof Error ? retryErr.message : typeof retryErr === "string" ? retryErr : null;
          setRowError((p) => ({ ...p, [rowKey]: retryAxios ?? retryMessage ?? "Download failed." }));
          setRowState((p) => ({ ...p, [rowKey]: "err" }));
          return;
        }
      }

      const plainMessage = e instanceof Error ? e.message : typeof e === "string" ? e : null;
      setRowError((p) => ({ ...p, [rowKey]: axiosError ?? plainMessage ?? "Download failed." }));
      setRowState((p) => ({ ...p, [rowKey]: "err" }));
    }
  };

  const handleTorrentFile = async (row: WsmTorrent) => {
    if (!isTauri()) return;
    if (!row.torrentFileUrl?.trim()) return;

    const rowKey = rowActionKey(activeProvider, row, "torrent");
    setRowState((p) => ({ ...p, [rowKey]: "loading" }));
    setRowError((p) => {
      const next = { ...p };
      delete next[rowKey];
      return next;
    });

    try {
      const dest = await save({
        defaultPath: torrentDefaultName(row.title),
        filters: [{ name: "Torrent", extensions: ["torrent"] }],
        title: "Save torrent file",
      });
      if (!dest) {
        setRowState((p) => ({ ...p, [rowKey]: "idle" }));
        return;
      }

      await saveTorrentFile({
        torrentFileUrl: row.torrentFileUrl,
        savePath: dest,
        title: row.title,
      });
      setRowState((p) => ({ ...p, [rowKey]: "ok" }));
    } catch (e) {
      const axiosError = (e as { response?: { data?: { error?: string } } })?.response?.data?.error;
      const plainMessage = e instanceof Error ? e.message : typeof e === "string" ? e : null;
      setRowError((p) => ({ ...p, [rowKey]: axiosError ?? plainMessage ?? "Could not save torrent file." }));
      setRowState((p) => ({ ...p, [rowKey]: "err" }));
    }
  };

  const handleStream = async (row: WsmTorrent) => {
    if (!isTauri()) return;
    if (!row.directUrl && !row.infoHash) return;

    const rowKey = rowActionKey(activeProvider, row, "stream");
    setRowState((previous) => ({ ...previous, [rowKey]: "loading" }));
    setRowError((previous) => {
      const next = { ...previous };
      delete next[rowKey];
      return next;
    });

    try {
      let streamUrl = row.directUrl?.trim() ?? "";
      let torrentInfoHash: string | undefined;
      if (!streamUrl) {
        cancelledStreamsRef.current.delete(row.infoHash!);
        setStreamPreparation({ infoHash: row.infoHash!, label: row.title, rowKey });
        const trackers = row.magnetLink?.trim()
          ? Array.from(new URL(row.magnetLink).searchParams.getAll("tr"))
          : [];
        const result = await invoke<{
          url: string;
          infoHash: string;
          fileIndex: number;
          filename: string;
          size: number;
        }>("torrent_stream_start", {
          infoHash: row.infoHash,
          fileIndex: row.fileIndex ?? null,
          trackers,
        });
        streamUrl = result.url;
        torrentInfoHash = result.infoHash;
        if (cancelledStreamsRef.current.has(result.infoHash)) {
          cancelledStreamsRef.current.delete(result.infoHash);
          await invoke("torrent_stream_stop", { infoHash: result.infoHash, deleteFiles: true }).catch(() => {});
          setRowState((previous) => ({ ...previous, [rowKey]: "idle" }));
          return;
        }
      }

      setRowState((previous) => ({ ...previous, [rowKey]: "ok" }));
      setStreamPreparation(null);
      setShowInfo(false);
      onClose();
      await play(
        streamUrl,
        title,
        null,
        mode === "movie" ? "Movie" : "Episode",
        0,
        {
          season,
          episodeNumber: episode,
          suppressContinueWatching: true,
          torrentInfoHash,
        },
        0,
      );
    } catch (error) {
      if (row.infoHash && cancelledStreamsRef.current.has(row.infoHash)) {
        cancelledStreamsRef.current.delete(row.infoHash);
        setRowState((previous) => ({ ...previous, [rowKey]: "idle" }));
        return;
      }
      const message = error instanceof Error ? error.message : String(error);
      if (row.infoHash) {
        setStreamPreparation({
          infoHash: row.infoHash,
          label: row.title,
          rowKey,
          error: message || "This torrent is not ready to stream.",
        });
      }
      setRowError((previous) => ({ ...previous, [rowKey]: message || "Could not start stream." }));
      setRowState((previous) => ({ ...previous, [rowKey]: "err" }));
    }
  };

  const handleCancelStream = () => {
    const preparation = streamPreparation;
    if (!preparation) return;
    cancelledStreamsRef.current.add(preparation.infoHash);
    setStreamPreparation(null);
    setRowState((previous) => ({ ...previous, [preparation.rowKey]: "idle" }));
    setRowError((previous) => {
      const next = { ...previous };
      delete next[preparation.rowKey];
      return next;
    });
    void invoke("torrent_stream_stop", {
      infoHash: preparation.infoHash,
      deleteFiles: true,
    }).catch(() => {});
  };

  const handleClose = () => {
    if (streamPreparation && !streamPreparation.error) {
      cancelledStreamsRef.current.add(streamPreparation.infoHash);
      void invoke("torrent_stream_stop", {
        infoHash: streamPreparation.infoHash,
        deleteFiles: true,
      }).catch(() => {});
    }
    setShowInfo(false);
    setStreamPreparation(null);
    onClose();
  };

  const handleProviderChange = (tab: ProviderTab) => {
    setProvider(tab);
    setShowUnfilteredAddon(false);
    setSortColumn(null);
    setSortDir("desc");
  };

  // ── Source tabs: they overflow on narrow windows, so scroll with the wheel, arrows, and keep the active one in view.
  // A callback ref (state), so the listeners attach whenever the strip mounts — it lives inside AnimatePresence.
  const [tabsEl, setTabsEl] = useState<HTMLDivElement | null>(null);
  const [tabsOverflow, setTabsOverflow] = useState({ left: false, right: false });
  useEffect(() => {
    const el = tabsEl;
    if (!el) return;
    const update = () => {
      const max = el.scrollWidth - el.clientWidth;
      setTabsOverflow((prev) => {
        const next = { left: el.scrollLeft > 2, right: el.scrollLeft < max - 2 };
        return prev.left === next.left && prev.right === next.right ? prev : next;
      });
    };
    // A vertical mouse wheel scrolls the strip sideways (needs a non-passive listener to preventDefault).
    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth) return;
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (!delta) return;
      e.preventDefault();
      el.scrollBy({ left: delta, behavior: "auto" });
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    el.addEventListener("wheel", onWheel, { passive: false });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      el.removeEventListener("wheel", onWheel);
      ro.disconnect();
    };
  }, [tabsEl, providerTabs.length]);
  useEffect(() => {
    const active = tabsEl?.querySelector<HTMLElement>("[data-active]");
    active?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "smooth" });
  }, [activeProvider, tabsEl]);
  const scrollTabs = (dir: 1 | -1) => {
    const el = tabsEl;
    if (el) el.scrollBy({ left: dir * Math.max(160, el.clientWidth * 0.6), behavior: "smooth" });
  };

  const sortOptions: { id: SortColumn; label: string }[] = [
    { id: "best", label: "Best match" },
    { id: "quality", label: "Quality" },
    { id: "size", label: "Size" },
    { id: "seeds", label: "Seeders" },
  ];
  const activeSort: SortColumn = sortColumn ?? "best";
  const showResults =
    hasRequiredData && !activeQueryLoading && !activeQuery.isError && rows.length > 0;
  const rowsHaveSeeds = rows.some((r) => parseRelease(r).seeds !== null);

  // Portal to <body>: rendered inside <main>, the dialog shares its stacking context and the sidebar covers its left edge.
  return createPortal(
    <AnimatePresence>
      {isOpen ? (
        <motion.div
          role="presentation"
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={handleClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={`Download ${title}`}
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.98 }}
            transition={{ type: "tween", duration: 0.2, ease: "easeOut" }}
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[86vh] w-full max-w-[1000px] flex-col overflow-hidden rounded-3xl border border-white/[0.08] bg-[#0f0f12] shadow-[0_30px_90px_rgba(0,0,0,0.7)]"
          >
            {/* ── Header ───────────────────────────────────────────── */}
            <div className="flex shrink-0 items-center gap-4 px-6 pb-4 pt-5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-pitflix-primary/15 text-violet-300 ring-1 ring-pitflix-primary/30">
                <Download className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-pitflix-subtle">
                  {mode === "season" ? "Download season" : mode === "episode" ? "Download episode" : "Download"}
                </p>
                <h2 className="truncate text-lg font-bold leading-tight text-white">
                  {title}
                  {mode !== "movie" && episodeLabel ? (
                    <span className="ml-2 font-semibold text-pitflix-muted">{episodeLabel}</span>
                  ) : null}
                  {mode === "movie" && validYear ? (
                    <span className="ml-2 font-semibold text-pitflix-muted">{validYear}</span>
                  ) : null}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowInfo((prev) => !prev)}
                aria-pressed={showInfo}
                className={`flex h-9 items-center gap-1.5 rounded-xl border px-3 text-xs font-semibold transition-colors ${
                  showInfo
                    ? "border-pitflix-primary/50 bg-pitflix-primary/15 text-white"
                    : "border-white/10 text-pitflix-muted hover:border-white/20 hover:text-white"
                }`}
              >
                <Info className="h-3.5 w-3.5" />
                Scores
              </button>
              <button
                type="button"
                onClick={handleClose}
                className="flex h-9 w-9 items-center justify-center rounded-xl text-pitflix-muted transition-colors hover:bg-white/[0.06] hover:text-white"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* ── Sources ──────────────────────────────────────────── */}
            {/* shrink-0: an overflow-x-auto flex child has min-height 0, so without it the tall filter
                bar squeezes this strip to just its scrollbar once results load. */}
            <div className="relative shrink-0 px-6 pb-3">
              <div
                ref={setTabsEl}
                role="tablist"
                aria-label="Sources"
                className="flex gap-1 overflow-x-auto scroll-smooth rounded-2xl bg-white/[0.03] p-1 ring-1 ring-white/[0.06] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
              >
                {providerTabs.map((tab) => {
                  const status = providerStatus[tab];
                  const active = activeProvider === tab;
                  const empty = status?.done && status.count === 0;
                  return (
                    <button
                      key={tab}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      data-active={active || undefined}
                      onClick={() => handleProviderChange(tab)}
                      className={`flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-[13px] font-semibold transition-colors ${
                        active
                          ? "bg-white/[0.09] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]"
                          : empty
                            ? "text-white/30 hover:text-white/60"
                            : "text-pitflix-muted hover:bg-white/[0.04] hover:text-white"
                      }`}
                    >
                      <span className={`h-2 w-2 rounded-full ${providerDot(tab)} ${active ? "" : "opacity-60"}`} />
                      {providerLabel(tab)}
                      {status?.loading ? (
                        <Spinner className="h-3 w-3 opacity-70" />
                      ) : status?.done ? (
                        <span
                          className={`min-w-[1.25rem] rounded-full px-1.5 text-center text-[11px] leading-5 tabular-nums ${
                            active ? "bg-pitflix-primary text-white" : "bg-white/[0.07] text-white/60"
                          }`}
                        >
                          {status.count}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
              {tabsOverflow.left ? (
                <div className="pointer-events-none absolute inset-y-0 left-6 mb-3 flex items-center rounded-l-2xl bg-gradient-to-r from-[#0f0f12] via-[#0f0f12]/90 to-transparent pl-1 pr-8">
                  <button
                    type="button"
                    onClick={() => scrollTabs(-1)}
                    aria-label="Scroll sources left"
                    className="pointer-events-auto flex h-8 w-8 items-center justify-center rounded-lg bg-white/[0.08] text-white shadow hover:bg-white/[0.15]"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                </div>
              ) : null}
              {tabsOverflow.right ? (
                <div className="pointer-events-none absolute inset-y-0 right-6 mb-3 flex items-center justify-end rounded-r-2xl bg-gradient-to-l from-[#0f0f12] via-[#0f0f12]/90 to-transparent pl-8 pr-1">
                  <button
                    type="button"
                    onClick={() => scrollTabs(1)}
                    aria-label="Scroll sources right"
                    className="pointer-events-auto flex h-8 w-8 items-center justify-center rounded-lg bg-white/[0.08] text-white shadow hover:bg-white/[0.15]"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              ) : null}
            </div>

            {showInfo && (
              <div className="mx-6 mb-3 shrink-0 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 text-sm text-pitflix-muted">
                <p className="mb-3 text-sm text-white">
                  Every release is scored on codec, source, resolution, audio and who encoded it. Higher is better.
                </p>
                <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
                  {[
                    ["Excellent", "10+", "4K · Remux · Dolby · trusted encoder", "bg-amber-400"],
                    ["Recommended", "7–9", "HEVC · 10-bit · WEB-DL/WEBRip · PSA, UTR, NeoNoir", "bg-emerald-400"],
                    ["Good", "4–6", "1080p x264, or 720p HEVC", "bg-sky-400"],
                    ["Average", "1–3", "Standard YIFY/YTS encodes", "bg-zinc-400"],
                    ["Low quality", "≤ 0", "CAM · Screener · Telesync", "bg-rose-400"],
                  ].map(([label, range, desc, dot]) => (
                    <div key={label} className="flex items-start gap-2.5">
                      <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${dot}`} />
                      <p className="text-xs leading-relaxed">
                        <span className="font-semibold text-white">{label}</span>
                        <span className="text-pitflix-subtle"> · {range}</span>
                        <br />
                        {desc}
                      </p>
                    </div>
                  ))}
                </div>
                <p className="mt-3 text-[11px] text-pitflix-subtle">
                  HEVC +3 · 10-bit +2 · WEB-DL +2 · WEBRip +1 · Remux +4 · 4K +3 · 1080p +2 · 720p +1 · surround +1 · HDR +1 ·
                  trusted encoder +2 · x264 only −1 · CAM/Screener −3
                </p>
              </div>
            )}

            {streamPreparation ? (
              <TorrentStreamProgress
                infoHash={streamPreparation.infoHash}
                label={streamPreparation.label}
                error={streamPreparation.error}
                onCancel={handleCancelStream}
              />
            ) : null}

            {hasRequiredData && !activeQueryLoading && !activeQuery.isError && baseItems.length > 0 ? (
              <DownloadFilterBar items={baseItems} filters={filters} onChange={setFilters} shownCount={rows.length} />
            ) : null}

            {showResults ? (
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] px-6 py-2.5">
                <div role="group" aria-label="Sort" className="flex items-center gap-1">
                  <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-pitflix-subtle">Sort</span>
                  {sortOptions
                    .filter((o) => o.id !== "seeds" || rowsHaveSeeds)
                    .map((o) => {
                      const on = activeSort === o.id;
                      return (
                        <button
                          key={o.id}
                          type="button"
                          aria-pressed={on}
                          onClick={() => toggleSort(o.id)}
                          className={`flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-semibold transition-colors ${
                            on ? "bg-white/[0.09] text-white" : "text-pitflix-muted hover:text-white"
                          }`}
                        >
                          {o.label}
                          {on && o.id !== "best" ? (
                            sortDir === "asc" ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />
                          ) : null}
                        </button>
                      );
                    })}
                </div>
                {isBroadAddonProvider(activeProvider) && broadAddonHiddenCount > 0 ? (
                  <button
                    type="button"
                    onClick={() => setShowUnfilteredAddon((value) => !value)}
                    className="text-[11px] text-pitflix-subtle hover:text-white"
                    title={
                      showUnfilteredAddon
                        ? undefined
                        : "Likely trailers, clips, archive matches, tiny files, excess duplicates or wrong-year releases"
                    }
                  >
                    {showUnfilteredAddon
                      ? `Showing all ${broadAddonItems.length} · `
                      : `${broadAddonHiddenCount} junk results hidden · `}
                    <span className="font-semibold text-cyan-300">{showUnfilteredAddon ? "Use safe filter" : "Show all"}</span>
                  </button>
                ) : null}
              </div>
            ) : null}

            <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-6 pb-6 pt-1">
              {!hasRequiredData ? (
                <p className="py-14 text-center text-sm text-pitflix-muted">
                  {activeProvider === "stremio" || isBroadAddonProvider(activeProvider)
                    ? "Missing IMDb ID for this title — can't search the configured Stremio addon."
                    : activeProvider === "yts"
                    ? "Missing title or release year — can't search YTS."
                    : activeProvider === "tpb"
                      ? mode === "movie"
                        ? "Missing title or release year — can't search Pirate Bay."
                        : "Missing series title — can't search Pirate Bay."
                      : activeProvider === "psa"
                        ? mode === "movie"
                          ? "Missing title or release year — can't search PSA indexers."
                          : "Missing series title — can't search PSA indexers."
                        : mode === "movie"
                        ? "Missing IMDb ID or release year for this title — can't search WatchSoMuch."
                        : "Missing IMDb ID for this series — can't search WatchSoMuch."}
                </p>
              ) : activeQueryLoading ? (
                <div className="space-y-2 pt-2" aria-label={`Searching ${providerLabel(activeProvider)}`}>
                  {[0, 1, 2, 3, 4].map((i) => (
                    <div key={i} className="flex items-center gap-4 rounded-2xl border border-white/[0.05] bg-white/[0.02] p-4">
                      <div className="h-12 w-16 animate-pulse rounded-xl bg-white/[0.05]" />
                      <div className="flex-1 space-y-2">
                        <div className="h-3.5 w-3/4 animate-pulse rounded bg-white/[0.06]" />
                        <div className="h-3 w-1/3 animate-pulse rounded bg-white/[0.04]" />
                      </div>
                      <div className="h-10 w-28 animate-pulse rounded-xl bg-white/[0.05]" />
                    </div>
                  ))}
                  <p className="pt-2 text-center text-xs text-pitflix-subtle">Searching {providerLabel(activeProvider)}…</p>
                </div>
              ) : activeQuery.isError ? (
                <div className="flex flex-col items-center gap-3 py-14 text-center">
                  <p className="text-sm text-rose-300">Could not search {providerLabel(activeProvider)}.</p>
                  <button
                    type="button"
                    onClick={() => void activeQuery.refetch()}
                    className="h-9 rounded-xl border border-white/10 px-4 text-xs font-semibold text-white hover:border-white/25"
                  >
                    Retry
                  </button>
                </div>
              ) : rows.length === 0 && baseItems.length > 0 ? (
                <div className="flex flex-col items-center gap-3 py-14 text-center">
                  <p className="text-sm text-pitflix-muted">
                    None of the {baseItems.length} {providerLabel(activeProvider)} results match your filters.
                  </p>
                  <button
                    type="button"
                    onClick={() => setFilters(EMPTY_FILTERS)}
                    className="h-9 rounded-xl border border-white/10 px-4 text-xs font-semibold text-white hover:border-white/25"
                  >
                    Clear filters
                  </button>
                </div>
              ) : rows.length === 0 ? (
                <div className="flex flex-col items-center gap-3 py-14 text-center">
                  <p className="max-w-md text-sm text-pitflix-muted">
                    {activeProvider === "psa"
                      ? "No PSA releases found for this title. PSA may not have encoded it — try WatchSoMuch or Pirate Bay for other groups."
                      : isBroadAddonProvider(activeProvider) && broadAddonHiddenCount > 0
                        ? `${providerLabel(activeProvider)} returned ${broadAddonHiddenCount} results, but none passed the title, year, size, and video-release filters.`
                        : `No torrents found on ${providerLabel(activeProvider)} for this title.`}
                  </p>
                  {isBroadAddonProvider(activeProvider) && broadAddonHiddenCount > 0 ? (
                    <button
                      type="button"
                      onClick={() => setShowUnfilteredAddon(true)}
                      className="h-9 rounded-xl border border-white/10 px-4 text-xs font-semibold text-white hover:border-cyan-400/50"
                    >
                      Show unfiltered results
                    </button>
                  ) : null}
                </div>
              ) : (
                <ul className="space-y-2 pt-1">
                  {rows.map((row, idx) => {
                    const magnetKey = rowActionKey(activeProvider, row, "magnet");
                    const torrentKey = rowActionKey(activeProvider, row, "torrent");
                    const streamKey = rowActionKey(activeProvider, row, "stream");
                    const magnetState = rowState[magnetKey] ?? "idle";
                    const torrentState = rowState[torrentKey] ?? "idle";
                    const streamState = rowState[streamKey] ?? "idle";
                    const score = scoreEntry(row);
                    const tier = getTier(score);
                    const release = parseRelease(row);
                    const tags = row.badges.filter((b) => !isSeedBadge(b));
                    const hasTorrentFile = !!row.torrentFileUrl?.trim();
                    const hasMagnet = !!row.magnetLink?.trim();
                    const canStream = !!row.directUrl?.trim() || !!row.infoHash?.trim();
                    const rowErr = rowError[streamKey] ?? rowError[magnetKey] ?? rowError[torrentKey];
                    const topPick = idx === 0 && activeSort === "best" && score >= 7;

                    return (
                      <li
                        key={`${magnetKey}-${idx}`}
                        className={`group flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border p-3.5 transition-colors sm:flex-nowrap ${
                          topPick
                            ? "border-amber-400/30 bg-[linear-gradient(100deg,rgba(251,191,36,0.07),rgba(255,255,255,0.02)_45%)]"
                            : "border-white/[0.06] bg-white/[0.02] hover:border-white/[0.12] hover:bg-white/[0.035]"
                        }`}
                      >
                        {/* Quality + score */}
                        <div
                          className={`flex w-[84px] shrink-0 flex-col items-center justify-center gap-1 rounded-xl border py-2 ${qualityTileClass(row.quality)}`}
                          title={`${tier.label} · score ${score}`}
                        >
                          <span className="text-[15px] font-extrabold leading-none tracking-tight">{row.quality}</span>
                          <span className="flex items-center gap-1 text-[10px] font-semibold text-white/70">
                            <span className={`h-1.5 w-1.5 rounded-full ${tierDot(score)}`} />
                            {tier.label}
                          </span>
                        </div>

                        {/* Release */}
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start gap-2">
                            {topPick ? (
                              <span className="mt-px shrink-0 rounded-md bg-amber-400 px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-amber-950">
                                Top pick
                              </span>
                            ) : null}
                            <p
                              className="line-clamp-2 text-[13px] font-semibold leading-snug text-white [overflow-wrap:anywhere]"
                              title={release.name}
                            >
                              {release.name}
                            </p>
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-pitflix-muted">
                            {row.size ? (
                              <span className="flex items-center gap-1 font-semibold text-white/85">
                                <HardDrive className="h-3.5 w-3.5 text-pitflix-subtle" />
                                {row.size}
                              </span>
                            ) : null}
                            {release.seeds !== null ? (
                              <span
                                className={`flex items-center gap-1 font-semibold ${
                                  release.seeds >= 20 ? "text-emerald-300" : release.seeds > 0 ? "text-amber-300" : "text-rose-300"
                                }`}
                                title="Seeders"
                              >
                                <Users className="h-3.5 w-3.5" />
                                {release.seeds}
                              </span>
                            ) : null}
                            {row.format ? <span className="uppercase">{row.format}</span> : null}
                            {release.origin ? <span className="text-pitflix-subtle">via {release.origin}</span> : null}
                            {tags.length > 0 ? (
                              <span className="flex flex-wrap gap-1">
                                {tags.map((b) => (
                                  <span key={b} className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${badgeClass(b)}`}>
                                    {b}
                                  </span>
                                ))}
                              </span>
                            ) : null}
                          </div>
                          {rowErr ? <p className="mt-1.5 text-[11px] text-rose-300">{rowErr}</p> : null}
                        </div>

                        {/* Actions */}
                        <div className="ml-auto flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            disabled={!canStream || streamState === "loading"}
                            onClick={() => void handleStream(row)}
                            title={row.directUrl ? "Play direct stream" : "Stream torrent in Pitflix"}
                            className="flex h-10 items-center gap-1.5 rounded-xl bg-emerald-500 px-3.5 text-[13px] font-bold text-emerald-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-35"
                          >
                            {streamState === "loading" ? (
                              <Spinner className="h-3.5 w-3.5" />
                            ) : streamState === "ok" ? (
                              <Check className="h-4 w-4" />
                            ) : (
                              <Play className="h-3.5 w-3.5 fill-current" />
                            )}
                            Stream
                          </button>
                          <button
                            type="button"
                            disabled={!hasMagnet || magnetState === "loading"}
                            onClick={() => void handleMagnet(row)}
                            title={hasMagnet ? "Download with your torrent app (magnet)" : "No magnet link"}
                            aria-label="Download with magnet link"
                            className="flex h-10 w-10 items-center justify-center rounded-xl bg-pitflix-primary text-white transition-colors hover:bg-pitflix-light disabled:cursor-not-allowed disabled:opacity-35"
                          >
                            {magnetState === "loading" ? (
                              <Spinner className="h-3.5 w-3.5" />
                            ) : magnetState === "ok" ? (
                              <Check className="h-4 w-4" />
                            ) : (
                              <Magnet className="h-4 w-4" />
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={!hasTorrentFile || torrentState === "loading"}
                            onClick={() => void handleTorrentFile(row)}
                            title={hasTorrentFile ? "Save .torrent file" : "No .torrent file available"}
                            aria-label="Save torrent file"
                            className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-white transition-colors hover:bg-white/[0.09] disabled:cursor-not-allowed disabled:opacity-30"
                          >
                            {torrentState === "loading" ? (
                              <Spinner className="h-3.5 w-3.5" />
                            ) : torrentState === "ok" ? (
                              <Check className="h-4 w-4" />
                            ) : (
                              <FileDown className="h-4 w-4" />
                            )}
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}
