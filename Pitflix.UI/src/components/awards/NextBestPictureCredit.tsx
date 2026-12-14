import { isTauri } from "@tauri-apps/api/core";
import { openUrl } from "@tauri-apps/plugin-opener";
import { ExternalLink } from "lucide-react";
import { cn } from "../../utils/cn";

/** Award ids served from Next Best Picture's Awards Database (see NextBestPictureAwardsSource.cs). */
export const NBP_AWARD_PREFIX = "nbp-";
export const NBP_SITE_URL = "https://awards.nextbestpicture.com/";

export function isNextBestPictureAward(awardId: string | null | undefined): boolean {
  return !!awardId && awardId.startsWith(NBP_AWARD_PREFIX);
}

async function openSite() {
  try {
    if (isTauri()) await openUrl(NBP_SITE_URL);
    else window.open(NBP_SITE_URL, "_blank", "noopener,noreferrer");
  } catch {
    window.open(NBP_SITE_URL, "_blank", "noopener,noreferrer");
  }
}

/** Visible credit + link back — their terms ask that their compiled records not be presented as ours. */
export function NextBestPictureCredit({ className, compact = false }: { className?: string; compact?: boolean }) {
  return (
    <button
      type="button"
      onClick={() => void openSite()}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-black/25 px-2.5 py-1 font-semibold text-pitflix-muted backdrop-blur-sm transition-colors hover:border-white/20 hover:text-white",
        compact ? "text-[10px] uppercase tracking-wider" : "text-xs",
        className,
      )}
      title={NBP_SITE_URL}
    >
      Data · Awards Database by Next Best Picture
      <ExternalLink className="h-3 w-3" />
    </button>
  );
}
