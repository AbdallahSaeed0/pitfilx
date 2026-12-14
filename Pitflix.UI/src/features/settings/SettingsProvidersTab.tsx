import { useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, HelpCircle, Key } from "lucide-react";
import { useState } from "react";
import {
  saveSettings,
  verifyFanartKey,
  verifyMdblistKey,
  verifyOmdbKey,
  verifyOpenSubtitlesKey,
  verifySubDlKey,
  verifySubSourceKey,
  verifyTmdbKey,
  verifyTvdbKey,
  verifyStremioAddonManifest,
} from "../../api/settings";
import type { SettingsPageModel } from "./useSettingsPageModel";
import { SettingsLetterboxdWatchlistSection } from "./SettingsLetterboxdWatchlistSection";

type Props = { model: SettingsPageModel };

export function SettingsProvidersTab({ model }: Props) {
  const queryClient = useQueryClient();
  const [stremioManifestInput, setStremioManifestInput] = useState("");
  const [stremioManifestBusy, setStremioManifestBusy] = useState(false);
  const [stremioManifestMsg, setStremioManifestMsg] = useState<string | null>(null);
  const [cometManifestInput, setCometManifestInput] = useState("");
  const [cometManifestBusy, setCometManifestBusy] = useState(false);
  const [cometManifestMsg, setCometManifestMsg] = useState<string | null>(null);
  const [mediaFusionManifestInput, setMediaFusionManifestInput] = useState("");
  const [mediaFusionManifestBusy, setMediaFusionManifestBusy] = useState(false);
  const [mediaFusionManifestMsg, setMediaFusionManifestMsg] = useState<string | null>(null);
  const [magnetioManifestInput, setMagnetioManifestInput] = useState("");
  const [magnetioManifestBusy, setMagnetioManifestBusy] = useState(false);
  const [magnetioManifestMsg, setMagnetioManifestMsg] = useState<string | null>(null);
  const [meteorManifestInput, setMeteorManifestInput] = useState("");
  const [meteorManifestBusy, setMeteorManifestBusy] = useState(false);
  const [meteorManifestMsg, setMeteorManifestMsg] = useState<string | null>(null);
  const {
    data,
    setApiKeyGuide,
    tmdbKeyInput,
    setTmdbKeyInput,
    showTmdbKey,
    setShowTmdbKey,
    tmdbVerifyBusy,
    setTmdbVerifyBusy,
    setApiKeyMsg,
    osKeyInput,
    setOsKeyInput,
    showOsKey,
    setShowOsKey,
    osVerifyBusy,
    setOsVerifyBusy,
    sdlKeyInput,
    setSdlKeyInput,
    showSdlKey,
    setShowSdlKey,
    sdlVerifyBusy,
    setSdlVerifyBusy,
    ssKeyInput,
    setSsKeyInput,
    showSsKey,
    setShowSsKey,
    ssVerifyBusy,
    setSsVerifyBusy,
    apiKeyBusy,
    setApiKeyBusy,
    apiKeyMsg,
    refetchSettings,
    addlSourcesOpen,
    setAddlSourcesOpen,
    mdblistKeyInput,
    setMdblistKeyInput,
    showMdblistKey,
    setShowMdblistKey,
    mdblistVerifyBusy,
    setMdblistVerifyBusy,
    omdbKeyInput,
    setOmdbKeyInput,
    showOmdbKey,
    setShowOmdbKey,
    omdbVerifyBusy,
    setOmdbVerifyBusy,
    setAddlSourcesMsg,
    tvdbKeyInput,
    setTvdbKeyInput,
    showTvdbKey,
    setShowTvdbKey,
    tvdbVerifyBusy,
    setTvdbVerifyBusy,
    fanartKeyInput,
    setFanartKeyInput,
    showFanartKey,
    setShowFanartKey,
    fanartVerifyBusy,
    setFanartVerifyBusy,
    addlSourcesMsg,
  } = model;

  return (
    <>
<section
            id="settings-providers"
            className="rounded-2xl border border-white/[0.09] bg-pitflix-surface/50 p-6 shadow-xl shadow-black/30 backdrop-blur-sm"
          >
            <h2 className="mb-4 flex items-center gap-2 border-b border-white/[0.09] pb-4 text-[15px] font-bold tracking-tight text-white">
              <Key className="h-4 w-4 text-amber-400" strokeWidth={2} />
              API keys
            </h2>
            <p className="mb-4 text-[10px] text-pitflix-subtle">
              Stored in your Pitflix database for this Windows user — not in appsettings files.
            </p>
            <div className="space-y-4">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5">
                    <span className="text-[11px] font-medium text-pitflix-muted">TMDB API key</span>
                    <button
                      type="button"
                      aria-label="How to get a TMDB API key"
                      title="How to get this key"
                      className="text-pitflix-subtle transition-colors hover:text-pitflix-primary"
                      onClick={() => setApiKeyGuide("tmdb")}
                    >
                      <HelpCircle className="h-3.5 w-3.5" />
                    </button>
                  </span>
                  <span className="truncate text-[10px] text-pitflix-subtle" title={data?.tmdbApiKey ?? ""}>
                    {data?.tmdbApiKey ? `Saved: ${data.tmdbApiKey}` : "Not set"}
                  </span>
                </div>
                <div className="mt-1 flex gap-2">
                  <input
                    type={showTmdbKey ? "text" : "password"}
                    value={tmdbKeyInput}
                    onChange={(e) => setTmdbKeyInput(e.target.value)}
                    placeholder="Enter new key to replace…"
                    autoComplete="off"
                    className="min-w-0 flex-1 rounded-lg border border-pitflix-card bg-pitflix-bg px-2.5 py-2 text-xs text-white placeholder:text-pitflix-subtle focus:border-pitflix-primary/70 focus:outline-none focus:ring-2 focus:ring-pitflix-primary/15"
                  />
                  <button
                    type="button"
                    className="shrink-0 rounded-xl border border-white/10 px-2.5 py-2 text-pitflix-muted transition-colors hover:border-white/20 hover:text-white"
                    aria-label={showTmdbKey ? "Hide key" : "Show key"}
                    onClick={() => setShowTmdbKey((v) => !v)}
                  >
                    {showTmdbKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={tmdbVerifyBusy}
                    className="rounded-xl border border-white/10 px-3.5 py-1.5 text-[11px] text-white transition-all hover:border-pitflix-primary/50 hover:bg-pitflix-primary/10 disabled:opacity-50"
                    onClick={() => {
                      setApiKeyMsg(null);
                      const k = tmdbKeyInput.trim();
                      if (!k) {
                        setApiKeyMsg("Type a key above to verify.");
                        return;
                      }
                      setTmdbVerifyBusy(true);
                      void verifyTmdbKey(k)
                        .then((r) =>
                          setApiKeyMsg(r.valid ? "TMDB: key is valid." : `TMDB: ${r.error ?? "invalid"}`),
                        )
                        .catch(() => setApiKeyMsg("TMDB verify failed."))
                        .finally(() => setTmdbVerifyBusy(false));
                    }}
                  >
                    {tmdbVerifyBusy ? "Verifying…" : "Verify"}
                  </button>
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5">
                    <span className="text-[11px] font-medium text-pitflix-muted">OpenSubtitles API key</span>
                    <button
                      type="button"
                      aria-label="How to get an OpenSubtitles API key"
                      title="How to get this key"
                      className="text-pitflix-subtle transition-colors hover:text-pitflix-primary"
                      onClick={() => setApiKeyGuide("opensubtitles")}
                    >
                      <HelpCircle className="h-3.5 w-3.5" />
                    </button>
                  </span>
                  <span
                    className="truncate text-[10px] text-pitflix-subtle"
                    title={data?.openSubtitlesApiKey ?? ""}
                  >
                    {data?.openSubtitlesApiKey ? `Saved: ${data.openSubtitlesApiKey}` : "Not set"}
                  </span>
                </div>
                <div className="mt-1 flex gap-2">
                  <input
                    type={showOsKey ? "text" : "password"}
                    value={osKeyInput}
                    onChange={(e) => setOsKeyInput(e.target.value)}
                    placeholder="Enter new key to replace…"
                    autoComplete="off"
                    className="min-w-0 flex-1 rounded-lg border border-pitflix-card bg-pitflix-bg px-2.5 py-2 text-xs text-white placeholder:text-pitflix-subtle focus:border-pitflix-primary/70 focus:outline-none focus:ring-2 focus:ring-pitflix-primary/15"
                  />
                  <button
                    type="button"
                    className="shrink-0 rounded-xl border border-white/10 px-2.5 py-2 text-pitflix-muted transition-colors hover:border-white/20 hover:text-white"
                    aria-label={showOsKey ? "Hide key" : "Show key"}
                    onClick={() => setShowOsKey((v) => !v)}
                  >
                    {showOsKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={osVerifyBusy}
                    className="rounded-xl border border-white/10 px-3.5 py-1.5 text-[11px] text-white transition-all hover:border-pitflix-primary/50 hover:bg-pitflix-primary/10 disabled:opacity-50"
                    onClick={() => {
                      setApiKeyMsg(null);
                      const k = osKeyInput.trim();
                      if (!k) {
                        setApiKeyMsg("Type an OpenSubtitles key to verify.");
                        return;
                      }
                      setOsVerifyBusy(true);
                      void verifyOpenSubtitlesKey(k)
                        .then((r) =>
                          setApiKeyMsg(
                            r.valid ? "OpenSubtitles: key is valid." : `OpenSubtitles: ${r.error ?? "invalid"}`,
                          ),
                        )
                        .catch(() => setApiKeyMsg("OpenSubtitles verify failed."))
                        .finally(() => setOsVerifyBusy(false));
                    }}
                  >
                    {osVerifyBusy ? "Verifying…" : "Verify"}
                  </button>
                </div>
              </div>
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5">
                    <span className="text-[11px] font-medium text-pitflix-muted">SubDL API key</span>
                    <button
                      type="button"
                      aria-label="How to get a SubDL API key"
                      title="How to get this key"
                      className="text-pitflix-subtle transition-colors hover:text-pitflix-primary"
                      onClick={() => setApiKeyGuide("subdl")}
                    >
                      <HelpCircle className="h-3.5 w-3.5" />
                    </button>
                  </span>
                  <span
                    className="truncate text-[10px] text-pitflix-subtle"
                    title={data?.subDlApiKey ?? ""}
                  >
                    {data?.subDlApiKey ? `Saved: ${data.subDlApiKey}` : "Not set"}
                  </span>
                </div>
                <div className="mt-1 flex gap-2">
                  <input
                    type={showSdlKey ? "text" : "password"}
                    value={sdlKeyInput}
                    onChange={(e) => setSdlKeyInput(e.target.value)}
                    placeholder="Enter SubDL API key…"
                    autoComplete="off"
                    className="min-w-0 flex-1 rounded-lg border border-pitflix-card bg-pitflix-bg px-2.5 py-2 text-xs text-white placeholder:text-pitflix-subtle focus:border-pitflix-primary/70 focus:outline-none focus:ring-2 focus:ring-pitflix-primary/15"
                  />
                  <button
                    type="button"
                    className="shrink-0 rounded-xl border border-white/10 px-2.5 py-2 text-pitflix-muted transition-colors hover:border-white/20 hover:text-white"
                    aria-label={showSdlKey ? "Hide key" : "Show key"}
                    onClick={() => setShowSdlKey((v) => !v)}
                  >
                    {showSdlKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={sdlVerifyBusy}
                    className="rounded-xl border border-white/10 px-3.5 py-1.5 text-[11px] text-white transition-all hover:border-pitflix-primary/50 hover:bg-pitflix-primary/10 disabled:opacity-50"
                    onClick={() => {
                      setApiKeyMsg(null);
                      const k = sdlKeyInput.trim();
                      if (!k) {
                        setApiKeyMsg("Type a SubDL key to verify.");
                        return;
                      }
                      setSdlVerifyBusy(true);
                      void verifySubDlKey(k)
                        .then((r) =>
                          setApiKeyMsg(
                            r.valid ? "SubDL: key is valid." : `SubDL: ${r.error ?? "invalid"}`,
                          ),
                        )
                        .catch(() => setApiKeyMsg("SubDL verify failed."))
                        .finally(() => setSdlVerifyBusy(false));
                    }}
                  >
                    {sdlVerifyBusy ? "Verifying…" : "Verify"}
                  </button>
                </div>
                <p className="mt-1 text-[10px] text-pitflix-subtle">
                  Get a free key at subdl.com — enables SubDL subtitle search.
                </p>
              </div>
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5">
                    <span className="text-[11px] font-medium text-pitflix-muted">SubSource API key</span>
                    <button
                      type="button"
                      aria-label="How to get a SubSource API key"
                      title="How to get this key"
                      className="text-pitflix-subtle transition-colors hover:text-pitflix-primary"
                      onClick={() => setApiKeyGuide("subsource")}
                    >
                      <HelpCircle className="h-3.5 w-3.5" />
                    </button>
                  </span>
                  <span
                    className="truncate text-[10px] text-pitflix-subtle"
                    title={data?.subSourceApiKey ?? ""}
                  >
                    {data?.subSourceApiKey ? `Saved: ${data.subSourceApiKey}` : "Not set"}
                  </span>
                </div>
                <div className="mt-1 flex gap-2">
                  <input
                    type={showSsKey ? "text" : "password"}
                    value={ssKeyInput}
                    onChange={(e) => setSsKeyInput(e.target.value)}
                    placeholder="Enter SubSource API key…"
                    autoComplete="off"
                    className="min-w-0 flex-1 rounded-lg border border-pitflix-card bg-pitflix-bg px-2.5 py-2 text-xs text-white placeholder:text-pitflix-subtle focus:border-pitflix-primary/70 focus:outline-none focus:ring-2 focus:ring-pitflix-primary/15"
                  />
                  <button
                    type="button"
                    className="shrink-0 rounded-xl border border-white/10 px-2.5 py-2 text-pitflix-muted transition-colors hover:border-white/20 hover:text-white"
                    aria-label={showSsKey ? "Hide key" : "Show key"}
                    onClick={() => setShowSsKey((v) => !v)}
                  >
                    {showSsKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={ssVerifyBusy}
                    className="rounded-xl border border-white/10 px-3.5 py-1.5 text-[11px] text-white transition-all hover:border-pitflix-primary/50 hover:bg-pitflix-primary/10 disabled:opacity-50"
                    onClick={() => {
                      setApiKeyMsg(null);
                      const k = ssKeyInput.trim();
                      if (!k) {
                        setApiKeyMsg("Type a SubSource key to verify.");
                        return;
                      }
                      setSsVerifyBusy(true);
                      void verifySubSourceKey(k)
                        .then((r) =>
                          setApiKeyMsg(
                            r.valid ? "SubSource: key is valid." : `SubSource: ${r.error ?? "invalid"}`,
                          ),
                        )
                        .catch(() => setApiKeyMsg("SubSource verify failed."))
                        .finally(() => setSsVerifyBusy(false));
                    }}
                  >
                    {ssVerifyBusy ? "Verifying…" : "Verify"}
                  </button>
                </div>
                <p className="mt-1 text-[10px] text-pitflix-subtle">
                  Get a free key at subsource.net — enables SubSource subtitle search.
                </p>
              </div>

              <button
                type="button"
                disabled={apiKeyBusy}
                className="w-full rounded-xl bg-pitflix-primary py-2.5 text-xs font-semibold text-white shadow-sm shadow-pitflix-primary/25 transition-all hover:bg-pitflix-light hover:shadow-pitflix-primary/40 disabled:opacity-50"
                onClick={() => {
                  setApiKeyMsg(null);
                  if (!tmdbKeyInput.trim() && !osKeyInput.trim() && !sdlKeyInput.trim() && !ssKeyInput.trim()) {
                    setApiKeyMsg("Enter at least one key to save, or use Verify only.");
                    return;
                  }
                  setApiKeyBusy(true);
                  void saveSettings({
                    ...(tmdbKeyInput.trim() ? { tmdbApiKey: tmdbKeyInput.trim() } : {}),
                    ...(osKeyInput.trim() ? { openSubtitlesApiKey: osKeyInput.trim() } : {}),
                    ...(sdlKeyInput.trim() ? { subDlApiKey: sdlKeyInput.trim() } : {}),
                    ...(ssKeyInput.trim() ? { subSourceApiKey: ssKeyInput.trim() } : {}),
                  })
                    .then(() => {
                      setApiKeyMsg("Saved.");
                      setTmdbKeyInput("");
                      setOsKeyInput("");
                      setSdlKeyInput("");
                      setSsKeyInput("");
                      refetchSettings();
                    })
                    .catch(() => setApiKeyMsg("Save failed."))
                    .finally(() => setApiKeyBusy(false));
                }}
              >
                {apiKeyBusy ? "Saving…" : "Save keys"}
              </button>
              {apiKeyMsg ? <p className="text-[11px] text-pitflix-muted">{apiKeyMsg}</p> : null}
            </div>
          </section>

          {/* ── Additional Sources ────────────────────────────────── */}
          <section className="rounded-2xl border border-orange-500/15 bg-pitflix-surface/50 p-6 shadow-xl shadow-black/30 backdrop-blur-sm">
            <h2 className="mb-2 text-[15px] font-bold tracking-tight text-white">Torrent stream addons</h2>
            <p className="mb-4 text-[10px] text-pitflix-subtle">
              Configure Torrentio, Comet, MediaFusion, Magnetio, and Meteor independently. They use the open Stremio addon
              protocol and appear as separate tabs in the download picker.
            </p>
            <h3 className="mb-1 text-xs font-semibold text-orange-300">Torrentio</h3>
            <p className="mb-2 truncate text-[10px] text-pitflix-subtle" title={data?.stremioAddonManifestUrl ?? ""}>
              Active: {data?.stremioAddonManifestUrl ?? "https://torrentio.strem.fun/manifest.json"}
            </p>
            <input
              value={stremioManifestInput}
              onChange={(event) => setStremioManifestInput(event.target.value)}
              placeholder={data?.stremioAddonManifestUrl ?? "https://…/manifest.json"}
              className="w-full rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-xs text-white outline-none placeholder:text-white/25 focus:border-orange-400/50"
            />
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                disabled={stremioManifestBusy || !stremioManifestInput.trim()}
                className="rounded-lg border border-white/10 px-3 py-2 text-[11px] text-white hover:bg-white/5 disabled:opacity-40"
                onClick={() => {
                  const manifestUrl = stremioManifestInput.trim();
                  if (!manifestUrl) return;
                  setStremioManifestBusy(true);
                  setStremioManifestMsg(null);
                  void verifyStremioAddonManifest(manifestUrl)
                    .then((result) =>
                      setStremioManifestMsg(
                        result.valid ? `${result.name ?? "Addon"} is compatible.` : result.error ?? "Invalid manifest.",
                      ),
                    )
                    .catch((error: { response?: { data?: { error?: string } } }) =>
                      setStremioManifestMsg(error.response?.data?.error ?? "Could not verify the addon."),
                    )
                    .finally(() => setStremioManifestBusy(false));
                }}
              >
                Verify
              </button>
              <button
                type="button"
                disabled={stremioManifestBusy || !stremioManifestInput.trim()}
                className="rounded-lg bg-orange-500 px-3 py-2 text-[11px] font-semibold text-black hover:bg-orange-400 disabled:opacity-40"
                onClick={() => {
                  const stremioAddonManifestUrl = stremioManifestInput.trim();
                  if (!stremioAddonManifestUrl) return;
                  setStremioManifestBusy(true);
                  setStremioManifestMsg(null);
                  void verifyStremioAddonManifest(stremioAddonManifestUrl)
                    .then(() => saveSettings({ stremioAddonManifestUrl }))
                    .then(() => {
                      setStremioManifestMsg("Addon saved.");
                      setStremioManifestInput("");
                      refetchSettings();
                    })
                    .catch((error: { response?: { data?: { error?: string } } }) =>
                      setStremioManifestMsg(error.response?.data?.error ?? "Could not save the addon."),
                    )
                    .finally(() => setStremioManifestBusy(false));
                }}
              >
                {stremioManifestBusy ? "Checking…" : "Verify & save"}
              </button>
            </div>
            {stremioManifestMsg ? <p className="mt-2 text-[11px] text-pitflix-muted">{stremioManifestMsg}</p> : null}

            <div className="my-5 border-t border-white/[0.07]" />
            <h3 className="mb-1 text-xs font-semibold text-cyan-300">Comet</h3>
            <p className="mb-2 text-[10px] text-pitflix-subtle">
              The default public manifest uses Comet's direct-torrent mode. Paste a configured manifest here for
              another instance, custom filters, or a debrid account.
            </p>
            <p className="mb-2 truncate text-[10px] text-pitflix-subtle" title={data?.cometAddonManifestUrl ?? ""}>
              Active: {data?.cometAddonManifestUrl ?? "https://comet.feels.legal/manifest.json"}
            </p>
            <input
              value={cometManifestInput}
              onChange={(event) => setCometManifestInput(event.target.value)}
              placeholder={data?.cometAddonManifestUrl ?? "https://comet.feels.legal/manifest.json"}
              className="w-full rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-xs text-white outline-none placeholder:text-white/25 focus:border-cyan-400/50"
            />
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                disabled={cometManifestBusy || !cometManifestInput.trim()}
                className="rounded-lg border border-white/10 px-3 py-2 text-[11px] text-white hover:bg-white/5 disabled:opacity-40"
                onClick={() => {
                  const manifestUrl = cometManifestInput.trim();
                  if (!manifestUrl) return;
                  setCometManifestBusy(true);
                  setCometManifestMsg(null);
                  void verifyStremioAddonManifest(manifestUrl)
                    .then((result) =>
                      setCometManifestMsg(
                        result.valid ? `${result.name ?? "Comet"} is compatible.` : result.error ?? "Invalid manifest.",
                      ),
                    )
                    .catch((error: { response?: { data?: { error?: string } } }) =>
                      setCometManifestMsg(error.response?.data?.error ?? "Could not verify Comet."),
                    )
                    .finally(() => setCometManifestBusy(false));
                }}
              >
                Verify
              </button>
              <button
                type="button"
                disabled={cometManifestBusy || !cometManifestInput.trim()}
                className="rounded-lg bg-cyan-500 px-3 py-2 text-[11px] font-semibold text-black hover:bg-cyan-400 disabled:opacity-40"
                onClick={() => {
                  const cometAddonManifestUrl = cometManifestInput.trim();
                  if (!cometAddonManifestUrl) return;
                  setCometManifestBusy(true);
                  setCometManifestMsg(null);
                  void verifyStremioAddonManifest(cometAddonManifestUrl)
                    .then(() => saveSettings({ cometAddonManifestUrl }))
                    .then(() => {
                      setCometManifestMsg("Comet saved.");
                      setCometManifestInput("");
                      refetchSettings();
                    })
                    .catch((error: { response?: { data?: { error?: string } } }) =>
                      setCometManifestMsg(error.response?.data?.error ?? "Could not save Comet."),
                    )
                    .finally(() => setCometManifestBusy(false));
                }}
              >
                {cometManifestBusy ? "Checking…" : "Verify & save"}
              </button>
            </div>
            {cometManifestMsg ? <p className="mt-2 text-[11px] text-pitflix-muted">{cometManifestMsg}</p> : null}

            <div className="my-5 border-t border-white/[0.07]" />
            <h3 className="mb-1 text-xs font-semibold text-fuchsia-300">MediaFusion</h3>
            <p className="mb-2 text-[10px] text-pitflix-subtle">
              The default Midnight community instance returns direct P2P torrent hashes. You can generate a custom
              manifest at{" "}
              <a
                href="https://mediafusionfortheweebs.midnightignite.me/configure"
                target="_blank"
                rel="noreferrer"
                className="text-fuchsia-300 hover:underline"
              >
                MediaFusion Configure
              </a>
              .
            </p>
            <p className="mb-2 truncate text-[10px] text-pitflix-subtle" title={data?.mediaFusionAddonManifestUrl ?? ""}>
              Active: {data?.mediaFusionAddonManifestUrl ?? "https://mediafusionfortheweebs.midnightignite.me/manifest.json"}
            </p>
            <input
              value={mediaFusionManifestInput}
              onChange={(event) => setMediaFusionManifestInput(event.target.value)}
              placeholder={data?.mediaFusionAddonManifestUrl ?? "https://…/manifest.json"}
              className="w-full rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-xs text-white outline-none placeholder:text-white/25 focus:border-fuchsia-400/50"
            />
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                disabled={mediaFusionManifestBusy || !mediaFusionManifestInput.trim()}
                className="rounded-lg border border-white/10 px-3 py-2 text-[11px] text-white hover:bg-white/5 disabled:opacity-40"
                onClick={() => {
                  const manifestUrl = mediaFusionManifestInput.trim();
                  if (!manifestUrl) return;
                  setMediaFusionManifestBusy(true);
                  setMediaFusionManifestMsg(null);
                  void verifyStremioAddonManifest(manifestUrl)
                    .then((result) => setMediaFusionManifestMsg(`${result.name ?? "MediaFusion"} is compatible.`))
                    .catch((error: { response?: { data?: { error?: string } } }) =>
                      setMediaFusionManifestMsg(error.response?.data?.error ?? "Could not verify MediaFusion."),
                    )
                    .finally(() => setMediaFusionManifestBusy(false));
                }}
              >
                Verify
              </button>
              <button
                type="button"
                disabled={mediaFusionManifestBusy || !mediaFusionManifestInput.trim()}
                className="rounded-lg bg-fuchsia-500 px-3 py-2 text-[11px] font-semibold text-black hover:bg-fuchsia-400 disabled:opacity-40"
                onClick={() => {
                  const mediaFusionAddonManifestUrl = mediaFusionManifestInput.trim();
                  if (!mediaFusionAddonManifestUrl) return;
                  setMediaFusionManifestBusy(true);
                  setMediaFusionManifestMsg(null);
                  void verifyStremioAddonManifest(mediaFusionAddonManifestUrl)
                    .then(() => saveSettings({ mediaFusionAddonManifestUrl }))
                    .then(() => {
                      setMediaFusionManifestMsg("MediaFusion saved.");
                      setMediaFusionManifestInput("");
                      refetchSettings();
                    })
                    .catch((error: { response?: { data?: { error?: string } } }) =>
                      setMediaFusionManifestMsg(error.response?.data?.error ?? "Could not save MediaFusion."),
                    )
                    .finally(() => setMediaFusionManifestBusy(false));
                }}
              >
                {mediaFusionManifestBusy ? "Checking…" : "Verify & save"}
              </button>
            </div>
            {mediaFusionManifestMsg ? <p className="mt-2 text-[11px] text-pitflix-muted">{mediaFusionManifestMsg}</p> : null}

            <div className="my-5 border-t border-white/[0.07]" />
            <h3 className="mb-1 text-xs font-semibold text-emerald-300">Magnetio</h3>
            <p className="mb-2 text-[10px] text-pitflix-subtle">
              Magnetio searches many public torrent indexers and returns P2P hashes. Its public service can be
              intermittent; generate another manifest at{" "}
              <a
                href="https://magnetio.peterdsp.dev/configure"
                target="_blank"
                rel="noreferrer"
                className="text-emerald-300 hover:underline"
              >
                Magnetio Configure
              </a>
              .
            </p>
            <p className="mb-2 truncate text-[10px] text-pitflix-subtle" title={data?.magnetioAddonManifestUrl ?? ""}>
              Active: {data?.magnetioAddonManifestUrl ?? "Default Magnetio P2P manifest"}
            </p>
            <input
              value={magnetioManifestInput}
              onChange={(event) => setMagnetioManifestInput(event.target.value)}
              placeholder={data?.magnetioAddonManifestUrl ?? "https://…/manifest.json"}
              className="w-full rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-xs text-white outline-none placeholder:text-white/25 focus:border-emerald-400/50"
            />
            <div className="mt-3 flex gap-2">
              <button
                type="button"
                disabled={magnetioManifestBusy || !magnetioManifestInput.trim()}
                className="rounded-lg border border-white/10 px-3 py-2 text-[11px] text-white hover:bg-white/5 disabled:opacity-40"
                onClick={() => {
                  const manifestUrl = magnetioManifestInput.trim();
                  if (!manifestUrl) return;
                  setMagnetioManifestBusy(true);
                  setMagnetioManifestMsg(null);
                  void verifyStremioAddonManifest(manifestUrl)
                    .then((result) => setMagnetioManifestMsg(`${result.name ?? "Magnetio"} is compatible.`))
                    .catch((error: { response?: { data?: { error?: string } } }) =>
                      setMagnetioManifestMsg(error.response?.data?.error ?? "Could not verify Magnetio."),
                    )
                    .finally(() => setMagnetioManifestBusy(false));
                }}
              >
                Verify
              </button>
              <button
                type="button"
                disabled={magnetioManifestBusy || !magnetioManifestInput.trim()}
                className="rounded-lg bg-emerald-500 px-3 py-2 text-[11px] font-semibold text-black hover:bg-emerald-400 disabled:opacity-40"
                onClick={() => {
                  const magnetioAddonManifestUrl = magnetioManifestInput.trim();
                  if (!magnetioAddonManifestUrl) return;
                  setMagnetioManifestBusy(true);
                  setMagnetioManifestMsg(null);
                  void verifyStremioAddonManifest(magnetioAddonManifestUrl)
                    .then(() => saveSettings({ magnetioAddonManifestUrl }))
                    .then(() => {
                      setMagnetioManifestMsg("Magnetio saved.");
                      setMagnetioManifestInput("");
                      refetchSettings();
                    })
                    .catch((error: { response?: { data?: { error?: string } } }) =>
                      setMagnetioManifestMsg(error.response?.data?.error ?? "Could not save Magnetio."),
                    )
                    .finally(() => setMagnetioManifestBusy(false));
                }}
              >
                {magnetioManifestBusy ? "Checking…" : "Verify & save"}
              </button>
            </div>
            {magnetioManifestMsg ? <p className="mt-2 text-[11px] text-pitflix-muted">{magnetioManifestMsg}</p> : null}

            <div className="my-5 border-t border-white/[0.07]" />
            <h3 className="mb-1 text-xs font-semibold text-sky-300">Meteor</h3>
            <p className="mb-2 text-[10px] text-pitflix-subtle">
              Defaults to P2P files up to 3 GiB, excluding samples and junk.{" "}
              <a href="https://meteorfortheweebs.midnightignite.me/stremio/configure"
                target="_blank" rel="noreferrer" className="underline">Configure Meteor</a>
            </p>
            <p className="mb-2 truncate text-[10px] text-pitflix-subtle">
              Active: {data?.meteorAddonManifestUrl?.split("/")[2] ?? "Default Meteor P2P manifest"}
            </p>
            <input
              aria-label="Meteor manifest URL"
              value={meteorManifestInput}
              onChange={(event) => setMeteorManifestInput(event.target.value)}
              placeholder="https://…/manifest.json"
              className="w-full rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-xs text-white outline-none placeholder:text-white/25 focus:border-sky-400/50"
            />
            <div className="mt-3 flex gap-2">
              {(["Verify", "Verify & save", "Reset to default"] as const).map((action) => (
                <button
                  key={action}
                  type="button"
                  disabled={meteorManifestBusy || (action !== "Reset to default" && !meteorManifestInput.trim())}
                  className="rounded-lg border border-white/10 px-3 py-2 text-[11px] text-white hover:bg-white/5 disabled:opacity-40"
                  onClick={async () => {
                    const url = action === "Reset to default" ? "" : meteorManifestInput.trim();
                    setMeteorManifestBusy(true);
                    setMeteorManifestMsg(null);
                    try {
                      if (url) {
                        const result = await verifyStremioAddonManifest(url);
                        if (action === "Verify") {
                          setMeteorManifestMsg((result.name ?? "Meteor") + " is compatible.");
                          return;
                        }
                      }
                      await saveSettings({ meteorAddonManifestUrl: url });
                      setMeteorManifestInput("");
                      setMeteorManifestMsg(url ? "Meteor saved." : "Meteor reset to default.");
                      void refetchSettings();
                      void queryClient.invalidateQueries({ queryKey: ["stremio-addon", "meteor"] });
                    } catch {
                      setMeteorManifestMsg("Could not " + action.toLowerCase() + ". Check the Meteor manifest and try again.");
                    } finally {
                      setMeteorManifestBusy(false);
                    }
                  }}
                >{action}</button>
              ))}
            </div>
            {meteorManifestMsg ? <p className="mt-2 text-[11px] text-pitflix-muted">{meteorManifestMsg}</p> : null}
          </section>

          <section className="rounded-2xl border border-white/[0.09] bg-pitflix-surface/50 shadow-xl shadow-black/30 backdrop-blur-sm overflow-hidden">
            <button
              type="button"
              className="flex w-full items-center justify-between gap-3 px-6 py-4 text-left"
              onClick={() => setAddlSourcesOpen((o) => !o)}
            >
              <span className="flex items-center gap-2 text-[15px] font-bold tracking-tight text-white">
                <span className="text-pitflix-primary">⊕</span>
                Additional Sources
              </span>
              <span className="text-[11px] text-white/30">{addlSourcesOpen ? "▲ Collapse" : "▼ Expand"}</span>
            </button>
            {addlSourcesOpen && (
              <div className="border-t border-white/[0.06] px-6 pb-6 pt-4">
                <p className="mb-4 text-[11px] text-pitflix-subtle">
                  Optional enrichment sources. MDBList adds aggregated ratings (RT, Metacritic, Letterboxd). TVDB adds
                  artwork and character data.
                </p>
                <div className="space-y-5">
                  {/* MDBList */}
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5">
                        <span className="text-[11px] font-medium text-pitflix-muted">MDBList API key</span>
                        <button
                          type="button"
                          aria-label="How to get an MDBList API key"
                          title="How to get this key"
                          className="text-pitflix-subtle transition-colors hover:text-pitflix-primary"
                          onClick={() => setApiKeyGuide("mdblist")}
                        >
                          <HelpCircle className="h-3.5 w-3.5" />
                        </button>
                      </span>
                      <span className="truncate text-[10px] text-pitflix-subtle">
                        {(data as { mdblistApiKey?: string } | undefined)?.mdblistApiKey
                          ? `Saved: ${(data as { mdblistApiKey?: string }).mdblistApiKey}`
                          : "Not set"}
                      </span>
                    </div>
                    <div className="mt-1 flex gap-2">
                      <input
                        type={showMdblistKey ? "text" : "password"}
                        value={mdblistKeyInput}
                        onChange={(e) => setMdblistKeyInput(e.target.value)}
                        placeholder="Enter MDBList API key…"
                        autoComplete="off"
                        className="min-w-0 flex-1 rounded-lg border border-pitflix-card bg-pitflix-bg px-2.5 py-2 text-xs text-white placeholder:text-pitflix-subtle focus:border-pitflix-primary/70 focus:outline-none focus:ring-2 focus:ring-pitflix-primary/15"
                      />
                      <button
                        type="button"
                        className="shrink-0 rounded-xl border border-white/10 px-2.5 py-2 text-pitflix-muted transition-colors hover:border-white/20 hover:text-white"
                        aria-label={showMdblistKey ? "Hide key" : "Show key"}
                        onClick={() => setShowMdblistKey((v) => !v)}
                      >
                        {showMdblistKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={mdblistVerifyBusy}
                        className="rounded-xl border border-white/10 px-3.5 py-1.5 text-[11px] text-white transition-all hover:border-pitflix-primary/50 hover:bg-pitflix-primary/10 disabled:opacity-50"
                        onClick={() => {
                          setAddlSourcesMsg(null);
                          const k = mdblistKeyInput.trim();
                          if (!k) { setAddlSourcesMsg("Type a key to save & test."); return; }
                          setMdblistVerifyBusy(true);
                          // Save first, then verify — so the key is always persisted before use
                          void saveSettings({ mdblistApiKey: k })
                            .then(() => refetchSettings())
                            .then(() => verifyMdblistKey(k))
                            .then((r) =>
                              setAddlSourcesMsg(
                                r.valid
                                  ? `Saved. MDBList connected — Shawshank IMDb: ${r.imdbScore ?? "n/a"}`
                                  : `Saved, but key test failed: ${r.error ?? "invalid"}`,
                              ),
                            )
                            .catch(() => setAddlSourcesMsg("Save or test failed."))
                            .finally(() => { setMdblistVerifyBusy(false); setMdblistKeyInput(""); });
                        }}
                      >
                        {mdblistVerifyBusy ? "Saving…" : "Save & Test"}
                      </button>
                    </div>
                    <p className="mt-1 text-[10px] text-pitflix-subtle">
                      Free at{" "}
                      <a href="https://mdblist.com" target="_blank" rel="noreferrer" className="text-pitflix-primary hover:underline">
                        mdblist.com
                      </a>{" "}
                      — 1 000 req/day on the free tier.
                    </p>
                  </div>

                  {/* OMDb */}
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5">
                        <span className="text-[11px] font-medium text-pitflix-muted">OMDb API key</span>
                        <button
                          type="button"
                          aria-label="How to get an OMDb API key"
                          title="How to get this key"
                          className="text-pitflix-subtle transition-colors hover:text-pitflix-primary"
                          onClick={() => setApiKeyGuide("omdb")}
                        >
                          <HelpCircle className="h-3.5 w-3.5" />
                        </button>
                      </span>
                      <span className="truncate text-[10px] text-pitflix-subtle">
                        {(data as { omdbApiKey?: string } | undefined)?.omdbApiKey
                          ? `Saved: ${(data as { omdbApiKey?: string }).omdbApiKey}`
                          : "Not set"}
                      </span>
                    </div>
                    <p className="mt-1 text-[10px] text-pitflix-subtle">
                      Powers per-episode IMDb ratings on season pages — MDBList's free tier only gives show-level scores.
                    </p>
                    <div className="mt-1 flex gap-2">
                      <input
                        type={showOmdbKey ? "text" : "password"}
                        value={omdbKeyInput}
                        onChange={(e) => setOmdbKeyInput(e.target.value)}
                        placeholder="Enter OMDb API key…"
                        autoComplete="off"
                        className="min-w-0 flex-1 rounded-lg border border-pitflix-card bg-pitflix-bg px-2.5 py-2 text-xs text-white placeholder:text-pitflix-subtle focus:border-pitflix-primary/70 focus:outline-none focus:ring-2 focus:ring-pitflix-primary/15"
                      />
                      <button
                        type="button"
                        className="shrink-0 rounded-xl border border-white/10 px-2.5 py-2 text-pitflix-muted transition-colors hover:border-white/20 hover:text-white"
                        aria-label={showOmdbKey ? "Hide key" : "Show key"}
                        onClick={() => setShowOmdbKey((v) => !v)}
                      >
                        {showOmdbKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={omdbVerifyBusy}
                        className="rounded-xl border border-white/10 px-3.5 py-1.5 text-[11px] text-white transition-all hover:border-pitflix-primary/50 hover:bg-pitflix-primary/10 disabled:opacity-50"
                        onClick={() => {
                          setAddlSourcesMsg(null);
                          const k = omdbKeyInput.trim();
                          if (!k) { setAddlSourcesMsg("Type a key to save & test."); return; }
                          setOmdbVerifyBusy(true);
                          void saveSettings({ omdbApiKey: k })
                            .then(() => refetchSettings())
                            .then(() => verifyOmdbKey(k))
                            .then((r) =>
                              setAddlSourcesMsg(
                                r.valid
                                  ? `Saved. OMDb connected — Shawshank IMDb: ${r.imdbRating ?? "n/a"}`
                                  : `Saved, but key test failed: ${r.error ?? "invalid"}`,
                              ),
                            )
                            .catch(() => setAddlSourcesMsg("Save or test failed."))
                            .finally(() => { setOmdbVerifyBusy(false); setOmdbKeyInput(""); });
                        }}
                      >
                        {omdbVerifyBusy ? "Saving…" : "Save & Test"}
                      </button>
                    </div>
                    <p className="mt-1 text-[10px] text-pitflix-subtle">
                      Free at{" "}
                      <a href="https://www.omdbapi.com/apikey.aspx" target="_blank" rel="noreferrer" className="text-pitflix-primary hover:underline">
                        omdbapi.com/apikey.aspx
                      </a>{" "}
                      — 1 000 req/day on the free tier.
                    </p>
                  </div>

                  {/* TVDB */}
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5">
                        <span className="text-[11px] font-medium text-pitflix-muted">TVDB API key</span>
                        <button
                          type="button"
                          aria-label="How to get a TVDB API key"
                          title="How to get this key"
                          className="text-pitflix-subtle transition-colors hover:text-pitflix-primary"
                          onClick={() => setApiKeyGuide("tvdb")}
                        >
                          <HelpCircle className="h-3.5 w-3.5" />
                        </button>
                      </span>
                      <span className="truncate text-[10px] text-pitflix-subtle">
                        {(data as { tvdbApiKey?: string } | undefined)?.tvdbApiKey
                          ? `Saved: ${(data as { tvdbApiKey?: string }).tvdbApiKey}`
                          : "Not set"}
                      </span>
                    </div>
                    <div className="mt-1 flex gap-2">
                      <input
                        type={showTvdbKey ? "text" : "password"}
                        value={tvdbKeyInput}
                        onChange={(e) => setTvdbKeyInput(e.target.value)}
                        placeholder="Enter TVDB v4 API key…"
                        autoComplete="off"
                        className="min-w-0 flex-1 rounded-lg border border-pitflix-card bg-pitflix-bg px-2.5 py-2 text-xs text-white placeholder:text-pitflix-subtle focus:border-pitflix-primary/70 focus:outline-none focus:ring-2 focus:ring-pitflix-primary/15"
                      />
                      <button
                        type="button"
                        className="shrink-0 rounded-xl border border-white/10 px-2.5 py-2 text-pitflix-muted transition-colors hover:border-white/20 hover:text-white"
                        aria-label={showTvdbKey ? "Hide key" : "Show key"}
                        onClick={() => setShowTvdbKey((v) => !v)}
                      >
                        {showTvdbKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={tvdbVerifyBusy}
                        className="rounded-xl border border-white/10 px-3.5 py-1.5 text-[11px] text-white transition-all hover:border-pitflix-primary/50 hover:bg-pitflix-primary/10 disabled:opacity-50"
                        onClick={() => {
                          setAddlSourcesMsg(null);
                          const k = tvdbKeyInput.trim();
                          if (!k) { setAddlSourcesMsg("Type a key to save & test."); return; }
                          setTvdbVerifyBusy(true);
                          void saveSettings({ tvdbApiKey: k })
                            .then(() => refetchSettings())
                            .then(() => verifyTvdbKey(k))
                            .then((r) =>
                              setAddlSourcesMsg(
                                r.valid ? "Saved. TVDB connected — token obtained." : `Saved, but key test failed: ${r.error ?? "invalid"}`,
                              ),
                            )
                            .catch(() => setAddlSourcesMsg("Save or test failed."))
                            .finally(() => { setTvdbVerifyBusy(false); setTvdbKeyInput(""); });
                        }}
                      >
                        {tvdbVerifyBusy ? "Saving…" : "Save & Test"}
                      </button>
                    </div>
                    <p className="mt-1 text-[10px] text-pitflix-subtle">
                      Free at{" "}
                      <a href="https://thetvdb.com/api-information" target="_blank" rel="noreferrer" className="text-pitflix-primary hover:underline">
                        thetvdb.com/api-information
                      </a>
                    </p>
                  </div>

                  {/* Fanart.tv */}
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5">
                        <span className="text-[11px] font-medium text-pitflix-muted">Fanart.tv API key</span>
                        <button
                          type="button"
                          aria-label="How to get a Fanart.tv API key"
                          title="How to get this key"
                          className="text-pitflix-subtle transition-colors hover:text-pitflix-primary"
                          onClick={() => setApiKeyGuide("fanart")}
                        >
                          <HelpCircle className="h-3.5 w-3.5" />
                        </button>
                      </span>
                      <span className="truncate text-[10px] text-pitflix-subtle">
                        {(data as { fanartApiKey?: string } | undefined)?.fanartApiKey
                          ? `Saved: ${(data as { fanartApiKey?: string }).fanartApiKey}`
                          : "Not set"}
                      </span>
                    </div>
                    <div className="mt-1 flex gap-2">
                      <input
                        type={showFanartKey ? "text" : "password"}
                        value={fanartKeyInput}
                        onChange={(e) => setFanartKeyInput(e.target.value)}
                        placeholder="Enter Fanart.tv API key…"
                        autoComplete="off"
                        className="min-w-0 flex-1 rounded-lg border border-pitflix-card bg-pitflix-bg px-2.5 py-2 text-xs text-white placeholder:text-pitflix-subtle focus:border-pitflix-primary/70 focus:outline-none focus:ring-2 focus:ring-pitflix-primary/15"
                      />
                      <button
                        type="button"
                        className="shrink-0 rounded-xl border border-white/10 px-2.5 py-2 text-pitflix-muted transition-colors hover:border-white/20 hover:text-white"
                        aria-label={showFanartKey ? "Hide key" : "Show key"}
                        onClick={() => setShowFanartKey((v) => !v)}
                      >
                        {showFanartKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={fanartVerifyBusy}
                        className="rounded-xl border border-white/10 px-3.5 py-1.5 text-[11px] text-white transition-all hover:border-pitflix-primary/50 hover:bg-pitflix-primary/10 disabled:opacity-50"
                        onClick={() => {
                          setAddlSourcesMsg(null);
                          const k = fanartKeyInput.trim();
                          if (!k) { setAddlSourcesMsg("Type a key to save & test."); return; }
                          setFanartVerifyBusy(true);
                          void saveSettings({ fanartApiKey: k })
                            .then(() => refetchSettings())
                            .then(() => verifyFanartKey(k))
                            .then((r) =>
                              setAddlSourcesMsg(
                                r.valid ? "Saved. Fanart.tv connected." : `Saved, but key test failed: ${r.error ?? "invalid"}`,
                              ),
                            )
                            .catch(() => setAddlSourcesMsg("Save or test failed."))
                            .finally(() => { setFanartVerifyBusy(false); setFanartKeyInput(""); });
                        }}
                      >
                        {fanartVerifyBusy ? "Saving…" : "Save & Test"}
                      </button>
                    </div>
                    <p className="mt-1 text-[10px] text-pitflix-subtle">
                      Free at{" "}
                      <a href="https://fanart.tv/get-an-api-key" target="_blank" rel="noreferrer" className="text-pitflix-primary hover:underline">
                        fanart.tv/get-an-api-key
                      </a>{" "}
                      — adds clearlogos, character art & backgrounds. TV lookups also need a TVDB key above.
                    </p>
                  </div>

                  {addlSourcesMsg ? <p className="text-[11px] text-pitflix-muted">{addlSourcesMsg}</p> : null}
                </div>
              </div>
            )}
          </section>

          <div className="mt-4">
            <SettingsLetterboxdWatchlistSection />
          </div>

    </>
  );
}
