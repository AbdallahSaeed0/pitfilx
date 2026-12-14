import { AnimatePresence, motion } from "framer-motion";
import { Dices, Film, Play, RotateCcw, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { RouletteGrid, sampleForGrid } from "../home/RouletteGrid";

/** One entry in the reel — generic so this same modal drives both the My Videos folder picker
 * (a plain imageUrl works fine) and My Device's "random video from this folder" version (which
 * needs the async LazyFolderThumb pipeline instead, via renderThumb). */
export type DeviceRouletteItem = {
  id: string;
  label: string;
  imageUrl?: string | null;
  /** Takes priority over imageUrl when given — e.g. LazyFolderThumb for a video file. */
  renderThumb?: () => React.ReactNode;
};

export type DeviceRouletteModalProps = {
  open: boolean;
  /** The pool to draw from — same list the Roulette button next to it draws from. */
  items: DeviceRouletteItem[];
  /** "actress", "category", or "video" — just for the subtitle copy. */
  kindLabel: string;
  onClose: () => void;
  onLanded: (id: string) => void;
};

// Same grid roulette as the Home page's (features/home/RouletteModal.tsx, shared <RouletteGrid>): a
// grid sized to fit, with a frame chasing round it until it eases onto the winner — just
// square folder tiles instead of poster art and no source-picking step (the pool here is already
// exactly "whatever tab you're on", so there's nothing to choose).
export function DeviceRouletteModal({ open, items, kindLabel, onClose, onLanded }: DeviceRouletteModalProps) {
  const [spinning, setSpinning] = useState(false);
  const [landedIndex, setLandedIndex] = useState<number | null>(null);
  const [gridItems, setGridItems] = useState<DeviceRouletteItem[]>([]);
  const [shownCount, setShownCount] = useState(0);
  const [gridWinnerPos, setGridWinnerPos] = useState(0);
  const [spinId, setSpinId] = useState(0);
  const pendingWinnerRef = useRef<number | null>(null);

  const runSpin = () => {
    if (items.length === 0) return;
    const winnerIndex = Math.floor(Math.random() * items.length);
    const { shown, winnerPos } = sampleForGrid(items, winnerIndex);
    pendingWinnerRef.current = winnerIndex;
    setGridItems(shown);
    setGridWinnerPos(winnerPos);
    setLandedIndex(null);
    setSpinning(true);
    setSpinId((n) => n + 1);
  };

  const onGridSettled = () => {
    setSpinning(false);
    setLandedIndex(pendingWinnerRef.current);
  };

  // Auto-starts the spin the moment the modal opens — there's no "choose sources" step to wait on
  // here (unlike Home's version), since the pool is already exactly "this tab's folders".
  useEffect(() => {
    if (open) runSpin();
    else pendingWinnerRef.current = null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !spinning) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, spinning]);

  const landed = useMemo(() => {
    if (spinning || landedIndex == null) return null;
    return items[landedIndex] ?? null;
  }, [spinning, landedIndex, items]);

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          style={{ position: "fixed", inset: 0, zIndex: 240, display: "flex", alignItems: "center", justifyContent: "center", background: "rgba(0,0,0,0.7)", backdropFilter: "blur(2px)", padding: 16 }}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          onClick={spinning ? undefined : onClose}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            initial={{ opacity: 0, scale: 0.97, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 6 }}
            transition={{ type: "spring", damping: 28, stiffness: 320 }}
            style={{ width: "100%", maxWidth: "calc(100vw - 32px)", height: "calc(100vh - 32px)", display: "flex", flexDirection: "column", borderRadius: 16, background: "#1C1C1C", border: "1px solid rgba(124,58,237,0.25)", boxShadow: "0 20px 60px rgba(0,0,0,0.7)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ padding: "20px 28px", borderBottom: "1px solid rgba(255,255,255,0.07)", display: "flex", alignItems: "flex-start", justifyContent: "space-between" }}>
              <div>
                <h2 style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 20, fontWeight: 700, color: "#e0e0f0", margin: 0 }}>
                  <Dices style={{ width: 22, height: 22, color: "#7c3aed" }} />
                  Roulette
                </h2>
                <p style={{ marginTop: 6, fontSize: 13, color: "rgba(180,180,220,0.5)" }}>
                  {spinning ? "Spinning…" : `Landed on a random ${kindLabel}.`}
                </p>
              </div>
              <button type="button" onClick={spinning ? undefined : onClose} disabled={spinning} style={{ background: "transparent", border: "none", color: "rgba(200,200,235,0.5)", cursor: spinning ? "default" : "pointer", opacity: spinning ? 0.4 : 1 }}>
                <X style={{ width: 17, height: 17 }} />
              </button>
            </div>

            <div style={{ display: "flex", flex: 1, minHeight: 0, flexDirection: "column", alignItems: "center", padding: "24px 28px" }}>
              {landed ? (
                <div style={{ marginBottom: 20, height: 94, flexShrink: 0, width: "100%", display: "flex", alignItems: "center", gap: 14, borderRadius: 12, padding: "14px 16px", border: "1px solid rgba(124,58,237,0.4)", background: "rgba(124,58,237,0.1)" }}>
                  <div style={{ width: 64, height: 64, flexShrink: 0, borderRadius: 10, overflow: "hidden", background: "rgba(255,255,255,0.06)", display: "flex", alignItems: "center", justifyContent: "center" }}>
                    {landed.renderThumb ? landed.renderThumb() : landed.imageUrl ? (
                      <img src={landed.imageUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "center top" }} />
                    ) : (
                      <Film style={{ width: 24, height: 24, color: "rgba(180,180,220,0.25)" }} />
                    )}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <p style={{ fontSize: 16, fontWeight: 700, color: "#e0e0f0", margin: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{landed.label}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => { onLanded(landed.id); onClose(); }}
                    style={{ flexShrink: 0, display: "flex", alignItems: "center", gap: 8, borderRadius: 8, padding: "10px 18px", fontSize: 13.5, fontWeight: 700, color: "white", background: "#7c3aed", border: "none", cursor: "pointer" }}
                  >
                    <Play style={{ width: 14, height: 14 }} fill="currentColor" />
                    Open
                  </button>
                </div>
              ) : (
                <div style={{ marginBottom: 20, height: 94, width: "100%", flexShrink: 0 }} />
              )}

              <p style={{ alignSelf: "flex-start", margin: "0 0 8px", height: 16, flexShrink: 0, fontSize: 12, color: "rgba(180,180,220,0.5)" }}>
                {items.length > (shownCount || gridItems.length) ? `Showing a random ${shownCount || gridItems.length} of ${items.length.toLocaleString()}` : ""}
              </p>
              <div style={{ display: "flex", flex: 1, minHeight: 0, width: "100%", borderRadius: 12, background: "rgba(0,0,0,0.3)", boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.1)", padding: 16 }}>
                <RouletteGrid
                  onShownCount={setShownCount}
                  tiles={gridItems.map((item) => ({
                    key: item.id,
                    label: item.label,
                    preloadUrl: item.renderThumb ? null : item.imageUrl,
                    render: () => (
                      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center" }}>
                        {item.renderThumb ? item.renderThumb() : item.imageUrl ? (
                          <img src={item.imageUrl} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition: "center top" }} />
                        ) : (
                          <Film style={{ width: 22, height: 22, color: "rgba(180,180,220,0.25)" }} />
                        )}
                      </div>
                    ),
                  }))}
                  winnerPos={gridWinnerPos}
                  spinId={spinId}
                  aspect={1}
                  onSettled={onGridSettled}
                />
              </div>
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 10, padding: "16px 28px", borderTop: "1px solid rgba(255,255,255,0.07)" }}>
              <button
                type="button"
                disabled={spinning}
                onClick={runSpin}
                style={{ display: "flex", alignItems: "center", gap: 8, borderRadius: 8, padding: "9px 16px", fontSize: 13, fontWeight: 600, color: "rgba(224,224,240,0.8)", background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)", cursor: spinning ? "not-allowed" : "pointer", opacity: spinning ? 0.5 : 1 }}
              >
                <RotateCcw style={{ width: 14, height: 14 }} />
                Spin again
              </button>
              <button
                type="button"
                disabled={spinning}
                onClick={onClose}
                style={{ borderRadius: 8, padding: "9px 18px", fontSize: 13, fontWeight: 600, color: "rgba(224,224,240,0.8)", background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)", cursor: spinning ? "not-allowed" : "pointer", opacity: spinning ? 0.5 : 1 }}
              >
                Close
              </button>
            </div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
