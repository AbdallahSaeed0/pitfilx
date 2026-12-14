import { useEffect, useRef, useState } from "react";
import type { AwardCategory, AwardNominee } from "../../api/awards";
import type { LibraryTmdbIndex } from "../../hooks/useLibraryTmdbIndex";
import type { FilmResolver } from "../../utils/awardStats";
import { AwardNomineeCard } from "./AwardNomineeCard";

export type AwardCategorySectionProps = {
  category: AwardCategory;
  /** The nominees to show (already filtered); defaults to all of them. */
  nominees?: AwardNominee[];
  ceremonyYear: number;
  libraryIndex?: LibraryTmdbIndex | null;
  /** DOM id so the category list can scroll to it. */
  anchorId?: string;
  resolveFilm?: FilmResolver;
};

/** Mount the poster grid only near the viewport: a ceremony has 100+ nominees and each card looks up its poster. */
function useNearViewport<T extends Element>() {
  const ref = useRef<T | null>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || near) return;
    if (typeof IntersectionObserver === "undefined") {
      setNear(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) setNear(true);
      },
      { rootMargin: "800px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [near]);
  return [ref, near] as const;
}

export function AwardCategorySection({
  category,
  nominees,
  ceremonyYear,
  libraryIndex,
  anchorId,
  resolveFilm,
}: AwardCategorySectionProps) {
  const list = nominees ?? category.nominees;
  const winnersFirst = [...list].sort((a, b) => Number(b.winner) - Number(a.winner));
  const [ref, near] = useNearViewport<HTMLElement>();

  return (
    <section ref={ref} id={anchorId} className="scroll-mt-6 space-y-4">
      <header className="flex flex-wrap items-baseline justify-between gap-3 border-b border-white/[0.06] pb-2.5">
        <h2 className="text-xl font-bold tracking-tight text-white sm:text-2xl">{category.name}</h2>
        <div className="flex flex-wrap items-center gap-2 text-xs text-pitflix-subtle">
          <span>
            {category.nominees.length} {category.nominees.length === 1 ? "nominee" : "nominees"}
          </span>
          {category.completeness === "winner_only" ? (
            <span className="rounded-md border border-sky-400/25 bg-sky-500/10 px-2 py-0.5 font-semibold text-sky-100/90">
              Winner only
            </span>
          ) : null}
          {category.completeness === "incomplete" ? (
            <span className="rounded-md border border-rose-400/25 bg-rose-500/10 px-2 py-0.5 font-semibold text-rose-100/90">
              Incomplete data
            </span>
          ) : null}
        </div>
      </header>

      <ul className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-[18px]">
        {winnersFirst.map((n, i) => (
          <li key={`${category.id}-${n.title}-${i}`}>
            {near ? (
              <AwardNomineeCard
                nominee={n}
                listIndex={i}
                ceremonyYear={ceremonyYear}
                libraryIndex={libraryIndex}
                parts={resolveFilm?.(n)}
              />
            ) : (
              <div className="flex flex-col gap-2">
                <div className="aspect-[2/3] rounded-[14px] border border-white/[0.06] bg-white/[0.03]" />
                <div className="h-4 w-3/4 rounded bg-white/[0.04]" />
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
