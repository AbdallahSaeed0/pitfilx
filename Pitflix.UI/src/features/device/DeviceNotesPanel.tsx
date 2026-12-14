// My Device → Notes. Free-form notes kept in localStorage, with a separate list per mode (same
// pattern as My Favorite / History): notes written in Private Mode never show in Normal mode and
// vice versa. Autosaves while typing; nothing leaves the machine.
import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Search, StickyNote, Trash2, X } from "lucide-react";
import { pitflixConfirm } from "../../utils/pitflixDialog";

const NOTES_KEY_NORMAL = "pitflix.device.notes.v1";
const NOTES_KEY_PRIVATE = "pitflix.device.privateNotes.v1";

export type DeviceNote = { id: string; title: string; body: string; createdAt: number; updatedAt: number };

function notesKey(privateMode: boolean): string {
  return privateMode ? NOTES_KEY_PRIVATE : NOTES_KEY_NORMAL;
}

export function loadNotes(privateMode: boolean): DeviceNote[] {
  try {
    const raw = localStorage.getItem(notesKey(privateMode));
    if (!raw) return [];
    const list = JSON.parse(raw) as unknown;
    if (!Array.isArray(list)) return [];
    return list.filter(
      (n): n is DeviceNote =>
        !!n && typeof n === "object" && typeof (n as DeviceNote).id === "string" && typeof (n as DeviceNote).body === "string",
    );
  } catch {
    return [];
  }
}

function saveNotes(privateMode: boolean, list: DeviceNote[]): void {
  try {
    localStorage.setItem(notesKey(privateMode), JSON.stringify(list));
  } catch { /* ignore (quota) */ }
}

function newId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function displayTitle(n: DeviceNote): string {
  const t = n.title.trim();
  if (t) return t;
  const firstLine = n.body.split(/\r?\n/).find((l) => l.trim())?.trim();
  return firstLine ? firstLine.slice(0, 60) : "Untitled note";
}

function formatWhen(ts: number): string {
  const d = new Date(ts);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) {
    return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  }
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" });
}

export function DeviceNotesPanel({ privateMode }: { privateMode: boolean }) {
  const [notes, setNotes] = useState<DeviceNote[]>(() => loadNotes(privateMode));
  const [selectedId, setSelectedId] = useState<string | null>(() => loadNotes(privateMode)[0]?.id ?? null);
  const [query, setQuery] = useState("");
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);
  const focusBodyNext = useRef(false);

  // Switching mode swaps to that mode's own list.
  const modeRef = useRef(privateMode);
  useEffect(() => {
    if (modeRef.current === privateMode) return;
    modeRef.current = privateMode;
    const list = loadNotes(privateMode);
    setNotes(list);
    setSelectedId(list[0]?.id ?? null);
    setQuery("");
  }, [privateMode]);

  // Autosave (debounced) — and flush on unmount so the last keystrokes are never lost.
  const latest = useRef({ privateMode, notes });
  latest.current = { privateMode, notes };
  const dirty = useRef(false);
  useEffect(() => {
    if (!dirty.current) return;
    const t = setTimeout(() => { saveNotes(privateMode, notes); dirty.current = false; }, 300);
    return () => clearTimeout(t);
  }, [notes, privateMode]);
  useEffect(() => () => {
    if (dirty.current) saveNotes(latest.current.privateMode, latest.current.notes);
  }, []);

  const update = (next: DeviceNote[]) => { dirty.current = true; setNotes(next); };

  const sorted = useMemo(() => [...notes].sort((a, b) => b.updatedAt - a.updatedAt), [notes]);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sorted;
    return sorted.filter((n) => n.title.toLowerCase().includes(q) || n.body.toLowerCase().includes(q));
  }, [sorted, query]);
  const selected = notes.find((n) => n.id === selectedId) ?? null;

  const addNote = () => {
    const now = Date.now();
    const note: DeviceNote = { id: newId(), title: "", body: "", createdAt: now, updatedAt: now };
    update([note, ...notes]);
    setSelectedId(note.id);
    setQuery("");
    focusBodyNext.current = true;
  };

  useEffect(() => {
    if (focusBodyNext.current && bodyRef.current) {
      focusBodyNext.current = false;
      bodyRef.current.focus();
    }
  }, [selectedId]);

  const editSelected = (patch: Partial<Pick<DeviceNote, "title" | "body">>) => {
    if (!selected) return;
    update(notes.map((n) => (n.id === selected.id ? { ...n, ...patch, updatedAt: Date.now() } : n)));
  };

  const deleteNote = async (id: string) => {
    const target = notes.find((n) => n.id === id);
    if (!target) return;
    if (target.title.trim() || target.body.trim()) {
      const ok = await pitflixConfirm(`Delete "${displayTitle(target)}"? This can't be undone.`);
      if (!ok) return;
    }
    const remaining = notes.filter((n) => n.id !== id);
    dirty.current = true;
    saveNotes(privateMode, remaining);
    setNotes(remaining);
    if (selectedId === id) {
      const nextSorted = [...remaining].sort((a, b) => b.updatedAt - a.updatedAt);
      setSelectedId(nextSorted[0]?.id ?? null);
    }
  };

  // Keep Escape inside the editor from bubbling to the page (it would exit Private Mode).
  const swallowEscape = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      (e.currentTarget as HTMLElement).blur();
    }
  };

  const accent = privateMode ? "#c4b5fd" : "#a78bfa";

  return (
    <div style={{ display: "flex", height: "100%", minHeight: 0 }}>
      {/* List */}
      <div style={{ width: 260, flexShrink: 0, borderRight: "1px solid rgba(255,255,255,0.07)", display: "flex", flexDirection: "column", minHeight: 0 }}>
        <div style={{ padding: "18px 16px 12px", display: "flex", alignItems: "center", gap: 8 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: "#e0e0f0", letterSpacing: "-0.02em" }}>
              {privateMode ? "Private Notes" : "Notes"}
            </div>
            <div style={{ fontSize: 10.5, color: "rgba(180,180,220,0.55)", marginTop: 2 }}>
              {notes.length} {notes.length === 1 ? "note" : "notes"} · {privateMode ? "only in Private Mode" : "only in Normal mode"}
            </div>
          </div>
          <button
            type="button"
            onClick={addNote}
            title="New note"
            style={{ width: 30, height: 30, borderRadius: 8, border: "none", cursor: "pointer", background: "linear-gradient(135deg,#7c3aed,#4f1da3)", color: "white", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}
          >
            <Plus style={{ width: 15, height: 15 }} />
          </button>
        </div>
        <div style={{ padding: "0 12px 10px" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 7, background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.07)", borderRadius: 8, padding: "6px 9px" }}>
            <Search style={{ width: 12, height: 12, color: "rgba(180,180,220,0.45)", flexShrink: 0 }} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Escape" && query) { e.preventDefault(); setQuery(""); } swallowEscape(e); }}
              placeholder="Search notes…"
              style={{ flex: 1, minWidth: 0, background: "transparent", border: "none", outline: "none", color: "#e0e0f0", fontSize: 12, fontFamily: "inherit" }}
            />
            {query ? (
              <button type="button" onClick={() => setQuery("")} aria-label="Clear search" style={{ background: "transparent", border: "none", color: "rgba(200,200,235,0.55)", cursor: "pointer", display: "flex", padding: 0 }}>
                <X style={{ width: 12, height: 12 }} />
              </button>
            ) : null}
          </div>
        </div>
        <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "0 8px 12px" }}>
          {visible.length === 0 ? (
            <div style={{ padding: "24px 12px", fontSize: 12, color: "rgba(180,180,220,0.4)", textAlign: "center" }}>
              {query ? `No notes match "${query}"` : "No notes yet."}
            </div>
          ) : visible.map((n) => {
            const active = n.id === selectedId;
            const preview = n.title.trim() ? n.body.trim().split(/\r?\n/)[0] : n.body.trim().split(/\r?\n/).slice(1).find((l) => l.trim());
            return (
              <div
                key={n.id}
                onClick={() => setSelectedId(n.id)}
                className="group"
                style={{ padding: "9px 10px", borderRadius: 8, cursor: "pointer", marginBottom: 2, background: active ? "rgba(124,58,237,0.12)" : "transparent", display: "flex", gap: 8, alignItems: "flex-start" }}
                onMouseEnter={(e) => { if (!active) (e.currentTarget as HTMLDivElement).style.background = "rgba(255,255,255,0.04)"; }}
                onMouseLeave={(e) => { if (!active) (e.currentTarget as HTMLDivElement).style.background = "transparent"; }}
              >
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 12.5, fontWeight: 600, color: active ? accent : "rgba(225,225,245,0.9)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {displayTitle(n)}
                  </div>
                  <div style={{ fontSize: 10.5, color: "rgba(180,180,220,0.5)", marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                    {formatWhen(n.updatedAt)}{preview ? ` · ${preview}` : ""}
                  </div>
                </div>
                <button
                  type="button"
                  title="Delete note"
                  onClick={(e) => { e.stopPropagation(); void deleteNote(n.id); }}
                  style={{ width: 20, height: 20, display: "flex", alignItems: "center", justifyContent: "center", borderRadius: 4, background: "transparent", border: "none", cursor: "pointer", color: "rgba(200,200,235,0.4)", padding: 0, flexShrink: 0 }}
                  onMouseEnter={(e) => { (e.currentTarget as HTMLButtonElement).style.color = "#f87171"; (e.currentTarget as HTMLButtonElement).style.background = "rgba(239,68,68,0.1)"; }}
                  onMouseLeave={(e) => { (e.currentTarget as HTMLButtonElement).style.color = "rgba(200,200,235,0.4)"; (e.currentTarget as HTMLButtonElement).style.background = "transparent"; }}
                >
                  <Trash2 style={{ width: 11, height: 11 }} />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {/* Editor */}
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", minHeight: 0 }}>
        {selected ? (
          <>
            <div style={{ padding: "18px 28px 6px", display: "flex", alignItems: "center", gap: 12 }}>
              <input
                type="text"
                value={selected.title}
                onChange={(e) => editSelected({ title: e.target.value })}
                onKeyDown={(e) => {
                  if (e.key === "Enter") { e.preventDefault(); bodyRef.current?.focus(); }
                  swallowEscape(e);
                }}
                placeholder="Title"
                style={{ flex: 1, minWidth: 0, background: "transparent", border: "none", outline: "none", color: "#f0f0ff", fontSize: 20, fontWeight: 700, letterSpacing: "-0.02em", fontFamily: "inherit" }}
              />
              <div style={{ fontSize: 10.5, color: "rgba(180,180,220,0.45)", flexShrink: 0 }}>
                Edited {formatWhen(selected.updatedAt)}
              </div>
            </div>
            <textarea
              ref={bodyRef}
              value={selected.body}
              onChange={(e) => editSelected({ body: e.target.value })}
              onKeyDown={swallowEscape}
              placeholder="Write something…"
              spellCheck
              style={{ flex: 1, minHeight: 0, resize: "none", margin: "0 28px 24px", padding: "10px 0", background: "transparent", border: "none", borderTop: "1px solid rgba(255,255,255,0.06)", outline: "none", color: "rgba(230,230,250,0.92)", fontSize: 13.5, lineHeight: 1.65, fontFamily: "inherit" }}
            />
          </>
        ) : (
          <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 14, color: "rgba(180,180,220,0.4)", textAlign: "center", padding: "0 40px" }}>
            <StickyNote style={{ width: 40, height: 40, color: "rgba(124,58,237,0.35)" }} />
            <div style={{ fontSize: 13.5, fontWeight: 600, color: "rgba(180,180,220,0.5)" }}>
              {privateMode ? "Notes here stay in Private Mode" : "Jot down anything"}
            </div>
            <button
              type="button"
              onClick={addNote}
              style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 14px", borderRadius: 8, border: "1px solid rgba(124,58,237,0.4)", background: "rgba(124,58,237,0.12)", color: accent, fontSize: 12.5, fontWeight: 600, cursor: "pointer" }}
            >
              <Plus style={{ width: 13, height: 13 }} /> New note
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
