import type { AwardEdition, AwardNominee } from "../api/awards";

/** Nominee titles come as "Film", "Person — Film" or "“Song” — Film". Split them for display. */
export function splitNomineeTitle(title: string): { primary: string; film: string | null } {
  const parts = title.split(/\s+[—–]\s+/);
  if (parts.length < 2) return { primary: title.trim(), film: null };
  const film = parts.slice(1).join(" — ").trim();
  return { primary: parts[0]!.trim(), film: film || null };
}

function norm(s: string) {
  return s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** The film (or show) a nominee entry belongs to, without context: the part after the dash. */
export function nomineeFilm(n: AwardNominee): string {
  const { primary, film } = splitNomineeTitle(n.title);
  return film ?? primary;
}

export type NomineeParts = { film: string; credit: string | null };
export type FilmResolver = (n: AwardNominee) => NomineeParts;

/**
 * Editions mix "Person — Film" and "Film — Person" (screenplay, craft categories). Decide which side is the
 * film by what else the ceremony lists: a side that appears as a plain (dash-less) entry or recurs across
 * categories is the film; people rarely recur as often.
 */
export function filmResolver(edition: AwardEdition): FilmResolver {
  const plain = new Set<string>();
  const sideCount = new Map<string, number>();
  for (const c of edition.categories) {
    for (const n of c.nominees) {
      const parts = n.title.split(/\s+[—–]\s+/).map((x) => x.trim());
      if (parts.length < 2) {
        plain.add(norm(parts[0]!));
        continue;
      }
      for (const p of [parts[0]!, parts.slice(1).join(" — ")]) {
        const k = norm(p);
        sideCount.set(k, (sideCount.get(k) ?? 0) + 1);
      }
    }
  }
  return (n) => {
    const parts = n.title.split(/\s+[—–]\s+/).map((x) => x.trim());
    if (parts.length < 2) return { film: n.title.trim(), credit: null };
    const a = parts[0]!;
    const b = parts.slice(1).join(" — ");
    const aPlain = plain.has(norm(a));
    const bPlain = plain.has(norm(b));
    let filmFirst: boolean;
    if (aPlain !== bPlain) filmFirst = aPlain;
    else filmFirst = (sideCount.get(norm(a)) ?? 0) > (sideCount.get(norm(b)) ?? 0);
    return filmFirst ? { film: a, credit: b } : { film: b, credit: a };
  };
}

export type FilmWins = { film: string; wins: number };

/** Films ranked by number of categories won at this ceremony (ties keep first-seen order). */
export function mostWins(edition: AwardEdition, limit = 5): FilmWins[] {
  const resolve = filmResolver(edition);
  const counts = new Map<string, FilmWins>();
  for (const c of edition.categories) {
    const seen = new Set<string>();
    for (const n of c.nominees) {
      if (!n.winner) continue;
      const film = resolve(n).film;
      // Group by film name: the same film can appear with and without a TMDB id across categories.
      const key = norm(film);
      if (seen.has(key)) continue;
      seen.add(key);
      const row = counts.get(key) ?? { film, wins: 0 };
      row.wins += 1;
      counts.set(key, row);
    }
  }
  return [...counts.values()]
    .filter((r) => r.wins > 0)
    .sort((a, b) => b.wins - a.wins)
    .slice(0, limit);
}

/** The headline category's winners (first category with a winner, usually Best Picture). */
export function headlineWinner(edition: AwardEdition): { category: string; winner: string } | null {
  const resolve = filmResolver(edition);
  for (const c of edition.categories) {
    const w = c.nominees.find((n) => n.winner);
    if (w) return { category: c.name, winner: resolve(w).film };
  }
  return null;
}

/** "98th Academy Awards (2026)" → "98th Academy Awards". */
export function stripYearSuffix(label: string): string {
  return label.replace(/\s*\(\d{4}\)\s*$/, "");
}
