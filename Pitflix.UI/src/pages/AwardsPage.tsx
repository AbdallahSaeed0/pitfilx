import { useMemo, useState } from "react";
import { PosterGridSkeleton } from "../components/ui/Skeleton";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Search, Settings } from "lucide-react";
import { Link } from "react-router-dom";
import { getAwardEdition, getAwardsCatalog, getAwardYears, type AwardCard } from "../api/awards";
import { MediaImage } from "../components/ui/MediaImage";
import { BackButton } from "../components/ui/BackButton";
import { cn } from "../utils/cn";
import { toPosterSrc } from "../utils/posterSrc";
import { isNextBestPictureAward, NextBestPictureCredit } from "../components/awards/NextBestPictureCredit";
import { headlineWinner, mostWins, stripYearSuffix } from "../utils/awardStats";
import {
  accentBg,
  awardAccent,
  awardShortLabel,
  getAwardBrandingFallbackSrc,
  getAwardBrandingImageSrc,
} from "../utils/awardBranding";

type GroupId = "all" | "ceremony" | "guild" | "critics";

const GROUPS: { id: GroupId; label: string }[] = [
  { id: "all", label: "All" },
  { id: "ceremony", label: "Ceremonies" },
  { id: "guild", label: "Guilds" },
  { id: "critics", label: "Critics" },
];

const CEREMONIES = new Set([
  "academy-awards",
  "primetime-emmys",
  "bafta",
  "golden-globes",
  "nbp-spirit",
  "nbp-gotham",
  "nbp-afi",
]);
const CRITICS = new Set(["nbp-critics-choice", "nbp-nyfcc", "nbp-lafca", "nbp-nsfc", "nbp-nbr"]);

function groupOf(id: string): Exclude<GroupId, "all"> {
  if (CEREMONIES.has(id)) return "ceremony";
  if (CRITICS.has(id)) return "critics";
  return isNextBestPictureAward(id) ? "guild" : "ceremony";
}

/** The award the hub's "latest ceremony" banner follows. */
const SPOTLIGHT_AWARD = "academy-awards";

function plainName(name: string) {
  return name.replace(/\s*\([^)]*\)\s*$/, "");
}

/** Back-of-card line: what the award covers. */
function metaLine(a: AwardCard): string {
  if (a.id === "primetime-emmys") return "Television";
  if (a.id === "golden-globes") return "Film & TV";
  if (a.id === "academy-awards" || a.id === "bafta") return "Film";
  const g = groupOf(a.id);
  return g === "guild" ? "Guild" : g === "critics" ? "Critics" : "Film";
}

function LatestCeremonyBanner({ award }: { award: AwardCard | undefined }) {
  const yearsQ = useQuery({
    queryKey: ["award-years", SPOTLIGHT_AWARD],
    queryFn: () => getAwardYears(SPOTLIGHT_AWARD),
    enabled: !!award,
    staleTime: 600_000,
    gcTime: 3_600_000,
  });
  const latest = yearsQ.data?.length ? Math.max(...yearsQ.data) : 0;
  const editionQ = useQuery({
    queryKey: ["award-edition", SPOTLIGHT_AWARD, latest],
    queryFn: () => getAwardEdition(SPOTLIGHT_AWARD, latest),
    enabled: latest > 0,
    staleTime: 600_000,
    gcTime: 3_600_000,
  });
  const edition = editionQ.data;
  const wins = useMemo(() => (edition ? mostWins(edition, 5) : []), [edition]);
  if (!award || !edition) return null;

  const headline = headlineWinner(edition);
  const nominees = edition.categories.reduce((n, c) => n + c.nominees.length, 0);
  const accent = awardAccent(award.id, award.accent);
  const ceremony = stripYearSuffix(edition.label ?? award.name);

  return (
    <section
      className="relative flex flex-wrap items-center gap-8 overflow-hidden rounded-3xl border border-white/[0.07] p-6 sm:p-8"
      style={{ background: `radial-gradient(90% 140% at 0% 0%, ${accentBg(accent, 0.16)} 0%, #141418 60%)` }}
    >
      <MediaImage
        src={toPosterSrc(getAwardBrandingImageSrc(award.id) ?? award.eventPosterUrl ?? undefined)}
        fallbackSrc={toPosterSrc(getAwardBrandingFallbackSrc(award.id))}
        alt={award.name}
        className="h-36 w-36 shrink-0 overflow-hidden rounded-2xl border border-white/10 bg-black sm:h-40 sm:w-40"
        imgClassName="h-full w-full object-contain"
        fallbackText={awardShortLabel(award)}
      />
      <div className="flex min-w-0 flex-[999_1_420px] flex-col gap-3">
        <span
          className="self-start rounded-full px-2.5 py-1 text-xs font-bold uppercase tracking-[0.08em]"
          style={{ background: accentBg(accent, 0.14), color: accent }}
        >
          Latest ceremony
        </span>
        <h2 className="text-2xl font-bold tracking-tight text-white sm:text-3xl">
          {headline ? `${headline.winner} wins ${headline.category}` : ceremony}
        </h2>
        <p className="text-sm text-pitflix-muted">
          {ceremony} · {edition.year} · {edition.categories.length} categories · {nominees} nominations
        </p>
        {wins.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="mr-1 text-xs text-pitflix-subtle">Most wins</span>
            {wins.map((w, i) => (
              <span
                key={`${w.film}-${i}`}
                className={cn(
                  "rounded-full border px-3 py-1.5 text-xs font-semibold",
                  i === 0 ? "text-amber-100" : "border-white/10 bg-white/[0.04] text-white/90",
                )}
                style={i === 0 ? { background: accentBg(accent, 0.14), borderColor: accentBg(accent, 0.4) } : undefined}
              >
                {w.film} · {w.wins}
              </span>
            ))}
          </div>
        ) : null}
      </div>
      <div className="flex flex-[1_1_200px] flex-col gap-2.5">
        <Link
          to={`/awards/${encodeURIComponent(award.id)}/${edition.year}`}
          className="flex h-12 items-center justify-center gap-2 rounded-xl bg-pitflix-primary px-5 text-[15px] font-semibold text-white transition-colors hover:bg-pitflix-light"
        >
          See all nominees
          <ChevronRight className="h-4 w-4" />
        </Link>
        <Link
          to={`/awards/${encodeURIComponent(award.id)}`}
          className="flex h-12 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] px-5 text-[15px] font-semibold text-white transition-colors hover:bg-white/[0.08]"
        >
          Past ceremonies
        </Link>
      </div>
    </section>
  );
}

export function AwardsPage() {
  const [group, setGroup] = useState<GroupId>("all");
  const [search, setSearch] = useState("");

  const q = useQuery({
    queryKey: ["awards-catalog"],
    queryFn: getAwardsCatalog,
    staleTime: 600_000,
    gcTime: 3_600_000,
  });

  if (q.isLoading) return <PosterGridSkeleton />;

  if (q.isError) return <p className="text-sm text-rose-200/90">Could not load awards catalog.</p>;

  const list = q.data ?? [];
  const needle = search.trim().toLowerCase();
  const shown = list.filter(
    (a) =>
      (group === "all" || groupOf(a.id) === group) &&
      (!needle ||
        a.name.toLowerCase().includes(needle) ||
        (a.subtitle ?? "").toLowerCase().includes(needle) ||
        awardShortLabel(a).toLowerCase().includes(needle)),
  );
  const spotlight = list.find((a) => a.id === SPOTLIGHT_AWARD);

  return (
    <div className="mx-auto w-full max-w-[1320px] space-y-9 pb-14">
      <BackButton className="mb-0" />

      {/* ── Header ──────────────────────────────────────────────────── */}
      <header className="flex flex-wrap items-center justify-between gap-5">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold uppercase tracking-[0.12em] text-violet-400">Pitflix · Awards</p>
          <h1 className="text-3xl font-bold tracking-tight text-white sm:text-[2.6rem] sm:leading-tight">
            Every trophy, one shelf
          </h1>
          <p className="text-sm text-pitflix-muted">
            {list.length > 0 ? `${list.length} ceremonies, guilds and critics' circles. ` : ""}Hover a card to flip it.
          </p>
        </div>
        {list.length > 0 ? (
          <label className="flex h-11 min-w-[280px] items-center gap-2.5 rounded-xl border border-white/10 bg-[#16161a] px-4 text-sm text-pitflix-muted focus-within:border-white/25">
            <Search className="h-4 w-4 shrink-0" aria-hidden />
            <span className="sr-only">Search awards</span>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search awards"
              className="min-w-0 flex-1 bg-transparent text-white outline-none placeholder:text-pitflix-subtle"
            />
          </label>
        ) : null}
      </header>

      {/* ── Empty state (no data downloaded yet) ─────────────────────── */}
      {list.length === 0 && (
        <div className="flex flex-col items-center gap-4 py-20 text-center">
          <span className="text-5xl">🏆</span>
          <p className="text-lg font-semibold text-white">Awards data not loaded yet</p>
          <p className="max-w-sm text-sm text-pitflix-subtle">
            Go to Settings → Maintenance and click "Update awards cache" to download nominees for Oscar, Emmy,
            BAFTA, and Golden Globe ceremonies.
          </p>
          <Link
            to="/settings"
            className="mt-2 inline-flex items-center gap-2 rounded-lg bg-pitflix-primary px-5 py-2.5 text-sm font-semibold text-white hover:bg-pitflix-light"
          >
            <Settings className="h-4 w-4" />
            Open Settings
          </Link>
        </div>
      )}

      {list.length > 0 ? <LatestCeremonyBanner award={spotlight} /> : null}

      {list.length > 0 ? (
        <section className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div role="tablist" aria-label="Award groups" className="flex flex-wrap gap-2">
              {GROUPS.map((g) => {
                const on = g.id === group;
                const count = g.id === "all" ? list.length : list.filter((a) => groupOf(a.id) === g.id).length;
                if (g.id !== "all" && count === 0) return null;
                return (
                  <button
                    key={g.id}
                    type="button"
                    role="tab"
                    aria-selected={on}
                    onClick={() => setGroup(g.id)}
                    className={cn(
                      "h-11 rounded-full border px-[18px] text-sm font-semibold transition-colors",
                      on
                        ? "border-pitflix-primary bg-pitflix-primary text-white"
                        : "border-white/10 bg-[#141418] text-white/80 hover:border-white/20 hover:text-white",
                    )}
                  >
                    {g.label} <span className="font-medium opacity-60">{count}</span>
                  </button>
                );
              })}
            </div>
            <p className="text-xs text-pitflix-subtle">
              Showing {shown.length} of {list.length}
            </p>
          </div>

          {shown.length === 0 ? (
            <p className="py-10 text-center text-sm text-pitflix-subtle">No awards match “{search.trim()}”.</p>
          ) : (
            <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-5">
              {shown.map((a) => {
                const accent = awardAccent(a.id, a.accent);
                const label = awardShortLabel(a);
                const logo = toPosterSrc(getAwardBrandingImageSrc(a.id) ?? a.eventPosterUrl ?? undefined);
                const logoFallback = toPosterSrc(getAwardBrandingFallbackSrc(a.id));
                return (
                  <Link
                    key={a.id}
                    to={`/awards/${encodeURIComponent(a.id)}`}
                    aria-label={a.name}
                    title={a.name}
                    className="group block rounded-2xl outline-none [perspective:900px] focus-visible:ring-2 focus-visible:ring-violet-300"
                  >
                    <div className="relative aspect-square w-full rounded-2xl transition-transform duration-[550ms] ease-[cubic-bezier(0.3,0.9,0.3,1.15)] [transform-style:preserve-3d] group-hover:[transform:rotateY(180deg)] group-focus-visible:[transform:rotateY(180deg)] motion-reduce:transition-none">
                      {/* Front — the logo */}
                      <div className="absolute inset-0 overflow-hidden rounded-2xl border border-white/[0.07] bg-black shadow-[0_8px_24px_rgba(0,0,0,0.5)] [backface-visibility:hidden]">
                        {logo ? (
                          <MediaImage
                            src={logo}
                            fallbackSrc={logoFallback}
                            alt=""
                            className="h-full w-full"
                            imgClassName="h-full w-full object-contain"
                            fallbackText={label}
                          />
                        ) : (
                          <span
                            className="flex h-full w-full items-center justify-center text-lg font-extrabold"
                            style={{ color: accent }}
                          >
                            {label}
                          </span>
                        )}
                      </div>
                      {/* Back — label, name, what it covers */}
                      <div
                        className="absolute inset-0 flex flex-col justify-between overflow-hidden rounded-2xl border p-4 [backface-visibility:hidden] [transform:rotateY(180deg)]"
                        style={{
                          borderColor: accentBg(accent, 0.35),
                          background: `radial-gradient(120% 90% at 0% 0%, ${accentBg(accent, 0.25)} 0%, #121215 68%)`,
                          boxShadow: `0 10px 30px ${accentBg(accent, 0.2)}`,
                        }}
                      >
                        <span className="text-xs font-extrabold uppercase tracking-[0.08em]" style={{ color: accent }}>
                          {label}
                        </span>
                        <span className="line-clamp-3 text-[15px] font-bold leading-snug text-white">
                          {plainName(a.name)}
                        </span>
                        <span className="flex items-center justify-between text-xs text-pitflix-muted">
                          <span>{metaLine(a)}</span>
                          <span className="flex items-center font-bold" style={{ color: accent }}>
                            Browse
                            <ChevronRight className="h-3.5 w-3.5" />
                          </span>
                        </span>
                      </div>
                    </div>
                    <p className="mx-0.5 mt-2.5 truncate text-[13px] font-semibold text-white/85">{label}</p>
                  </Link>
                );
              })}
            </div>
          )}
        </section>
      ) : null}

      {list.length > 0 ? (
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.06] pt-5 text-xs text-pitflix-subtle">
          <span>Oscars, Emmys, BAFTA and Golden Globes ship with Pitflix. Guild and critics data loads live.</span>
          {list.some((a) => isNextBestPictureAward(a.id)) ? <NextBestPictureCredit /> : null}
        </footer>
      ) : null}
    </div>
  );
}
