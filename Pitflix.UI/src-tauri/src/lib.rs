use std::{
    net::TcpStream,
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::Mutex,
    time::Duration,
};

use serde::Serialize;
use tauri::{image::Image, App, Emitter, Manager, RunEvent};

mod browse;
mod cinemas;
mod device_media;
mod player;
mod remote_player;
mod stream_player;
mod torrent_stream;

use browse::{
    browse_close, browse_get_ad_block_stats, browse_get_detected_media, browse_navigate,
    browse_open, browse_resize, browse_set_ad_block_enabled, handle_download_protocol,
    BrowseWebviewState, NetworkState,
};
use stream_player::{
    stream_player_close, stream_player_navigate, stream_player_open, stream_player_resize,
    StreamPlayerWebviewState,
};

#[cfg(windows)]
use player::libmpv_session::{
    player2_libmpv_close, player2_libmpv_open, player2_libmpv_send, player2_libmpv_set_bounds,
    LibMpvHostState,
};
#[cfg(windows)]
use player::player_export::{player2_export_clip, player2_export_screenshot};
#[cfg(windows)]
use player::playlist_window::{
    install_main_window_follower, playlist_window_close, playlist_window_open,
    playlist_window_resync, PlaylistWindowState,
};
#[cfg(windows)]
use player::quality_enhancement::check_hdr_capability;
use player::tauri_commands::{
    append_player_debug_log, extract_subtitle, generate_arabic_subtitle, get_subtitle_tracks,
    playback_pol_cancel_next_countdown, playback_pol_get_snapshot, playback_pol_get_subtitle_pick,
    playback_pol_load_episode_context, playback_pol_persist_progress,
    playback_pol_resume_hints_for_key, playback_pol_set_extension_skip_intro,
    playback_pol_set_extension_thumbnails, playback_pol_set_final_position,
    playback_pol_set_next_autoplay, playback_pol_set_subtitle_pick,
    playback_pol_show_next_countdown, playback_pol_tick_next_countdown, player2_close,
    player2_debug_log, player2_get_last_mpv_exit_report, player2_get_state,
    player2_list_external_subtitle_files, player2_notify_dpi_changed, player2_open,
    player2_open_detached, player2_open_detached_no_wid, player2_pause, player2_recover,
    player2_recover_no_config, player2_resume, player2_send, player2_set_embedded_safe_mode,
    player2_set_video_bounds, player2_set_video_visible, player2_test_ipc_osd,
    player2_test_toggle_pause, player3_open, taskbar_set_playing, taskbar_set_progress,
    translate_srt_to_arabic,
};
#[cfg(windows)]
use player::thumbs::{
    clear_thumb_posters, device_thumbs_prewarm, file_prewarm, thumb_at, thumb_at_quick, thumb_note_current,
    thumb_note_next, thumb_poster,
};
use player::{playback_orchestrator, PlayerHost, PlayerHostState};
use remote_player::{remote_close, remote_open, remote_play_pause, remote_seek};

/// Holds the spawned Pitflix.API process so we can kill it on app exit.
pub struct ApiChild(pub Mutex<Option<Child>>);

/// Holds a video file path passed on cold-start argv (Explorer "Open with…" launching a fresh
/// process) until the frontend mounts and pulls it via `take_pending_open_file_path`. The
/// already-running-instance case (tauri-plugin-single-instance) instead emits `open-file-path`
/// directly, since the frontend is already mounted and listening by then.
pub struct PendingOpenFile(pub Mutex<Option<String>>);

const OPEN_FILE_VIDEO_EXTENSIONS: &[&str] = &["mp4", "mkv", "avi", "mov", "webm"];

/// Scans launch args (skipping argv[0], the exe path itself) for the first path that looks like
/// a video file we were asked to open — i.e. has a recognized extension and actually exists on
/// disk. Shared by both the cold-start argv scan and the single-instance re-launch handler.
fn extract_video_path_from_args(args: &[String]) -> Option<String> {
    args.iter().skip(1).find_map(|arg| {
        let path = PathBuf::from(arg);
        let ext_ok = path
            .extension()
            .and_then(|e| e.to_str())
            .map(|e| OPEN_FILE_VIDEO_EXTENSIONS.contains(&e.to_lowercase().as_str()))
            .unwrap_or(false);
        if ext_ok && path.is_file() {
            Some(arg.clone())
        } else {
            None
        }
    })
}

/// Called once by the frontend on mount to pick up a file path passed via cold-start argv
/// (Explorer "Open with" launching a brand-new process). Returns `None` on every subsequent
/// call — the value is consumed exactly once.
#[tauri::command]
fn take_pending_open_file_path(state: tauri::State<PendingOpenFile>) -> Option<String> {
    let taken = state.0.lock().ok().and_then(|mut g| g.take());
    append_player_debug_log(
        None,
        &format!("[open-with] take_pending_open_file_path -> {taken:?}"),
    );
    taken
}

// ── Explorer folder-context-menu actions ────────────────────────────────────
//
// "Scan this folder" / "Add this folder to My Device" — registered as right-click verbs on
// Directory items by the NSIS installer (src-tauri/nsis/installer-hooks.nsh), launching
// `pitflixui.exe --scan-folder "<path>"` / `pitflixui.exe --add-device-folder "<path>"`. Mirrors
// the PendingOpenFile / take_pending_open_file_path / single-instance pattern used for "Open with
// Pitflix" above — same cold-start-vs-already-running split, just carrying an action + a folder
// path instead of a bare file path.

#[derive(Clone, Copy, Serialize)]
#[serde(rename_all = "kebab-case")]
enum FolderAction {
    ScanFolder,
    AddDeviceFolder,
}

#[derive(Clone, Serialize)]
pub struct FolderActionPayload {
    action: FolderAction,
    path: String,
}

/// Holds a folder action passed on cold-start argv until the frontend mounts and pulls it via
/// `take_pending_folder_action`. See `PendingOpenFile` above for why cold start needs this
/// stash-and-pull instead of just emitting immediately.
pub struct PendingFolderAction(pub Mutex<Option<FolderActionPayload>>);

/// Scans launch args for `--scan-folder <path>` / `--add-device-folder <path>`, validating the
/// path is an existing directory. Shared by the cold-start argv scan and the single-instance
/// re-launch handler, same shape as `extract_video_path_from_args`.
fn extract_folder_action_from_args(args: &[String]) -> Option<FolderActionPayload> {
    let mut iter = args.iter().skip(1);
    while let Some(arg) = iter.next() {
        let action = match arg.as_str() {
            "--scan-folder" => FolderAction::ScanFolder,
            "--add-device-folder" => FolderAction::AddDeviceFolder,
            _ => continue,
        };
        let Some(path) = iter.next() else { continue };
        if PathBuf::from(path).is_dir() {
            return Some(FolderActionPayload {
                action,
                path: path.clone(),
            });
        }
    }
    None
}

/// Called once by the frontend on mount to pick up a folder action passed via cold-start argv.
/// Returns `None` on every subsequent call — the value is consumed exactly once.
#[tauri::command]
fn take_pending_folder_action(
    state: tauri::State<PendingFolderAction>,
) -> Option<FolderActionPayload> {
    let taken = state.0.lock().ok().and_then(|mut g| g.take());
    append_player_debug_log(
        None,
        &format!(
            "[folder-action] take_pending_folder_action -> {:?}",
            taken.as_ref().map(|p| &p.path)
        ),
    );
    taken
}

impl ApiChild {
    /// Stops the bundled Pitflix.API sidecar. Must run before an external installer runs:
    /// `std::process::exit(0)` skips `RunEvent::Exit`, so we cannot rely on exit handlers alone.
    pub(crate) fn shutdown(&self) {
        let Ok(mut guard) = self.0.lock() else {
            return;
        };
        if let Some(mut child) = guard.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

fn shutdown_for_external_installer(app: &tauri::AppHandle) {
    log_to_sidecar_file(
        "Pitflix: shutdown_for_external_installer — stopping bundled API before installer.",
    );
    app.state::<ApiChild>().shutdown();
    log_to_sidecar_file("Pitflix: shutdown_for_external_installer — stopping player (if running).");
    if let Ok(mut g) = app.state::<PlayerHostState>().0.lock() {
        if let Some(host) = g.take() {
            host.close();
        }
    }
    playback_orchestrator::notify_session_closed(app);
    #[cfg(windows)]
    std::thread::sleep(Duration::from_millis(450));
}

/// Legacy hook (e.g. scripts). GitHub release installs use `launch_downloaded_installer_and_exit` instead.
#[tauri::command]
fn prepare_update_exit(app: tauri::AppHandle) {
    shutdown_for_external_installer(&app);
}

/// Download an installer from `url` to `%TEMP%\\PitflixUpdates\\<file_name>` via the Rust backend
/// (avoids the CORS block that GitHub's CDN applies to webview `fetch` calls).
/// Emits `installer-download-progress` events with `number | null` payload (null = unknown size).
#[tauri::command]
async fn download_installer_with_progress(
    app: tauri::AppHandle,
    url: String,
    file_name: String,
) -> Result<String, String> {
    use futures_util::StreamExt;

    let safe_name = sanitize_installer_file_name(&file_name);
    let temp_dir = std::env::temp_dir().join("PitflixUpdates");
    std::fs::create_dir_all(&temp_dir).map_err(|e| format!("Cannot create update dir: {e}"))?;
    let dest = temp_dir.join(&safe_name);

    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::limited(10))
        .user_agent("PitflixApp")
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;

    let response = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Request failed: {e}"))?;

    if !response.status().is_success() {
        return Err(format!("Download failed ({})", response.status()));
    }

    let total = response.content_length();
    let mut file = std::fs::File::create(&dest).map_err(|e| format!("Cannot create file: {e}"))?;
    let mut received: u64 = 0;
    let mut stream = response.bytes_stream();

    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| format!("Stream error: {e}"))?;
        std::io::Write::write_all(&mut file, &chunk).map_err(|e| format!("Write error: {e}"))?;
        received += chunk.len() as u64;
        let percent: Option<u32> = total
            .filter(|&t| t > 0)
            .map(|t| ((received * 100) / t).min(100) as u32);
        let _ = app.emit("installer-download-progress", percent);
    }

    if received == 0 {
        return Err("Downloaded file is empty.".into());
    }

    Ok(dest.to_string_lossy().into_owned())
}

fn sanitize_installer_file_name(name: &str) -> String {
    let s: String = name
        .chars()
        .map(|c| {
            if matches!(c, '/' | '\\' | ':' | '?' | '*' | '"' | '<' | '>' | '|') {
                '_'
            } else {
                c
            }
        })
        .collect();
    let s = s.trim().to_string();
    if s.is_empty() {
        "Pitflix-setup.exe".into()
    } else {
        s
    }
}

/// Launch a downloaded NSIS installer from `%TEMP%\\PitflixUpdates\\` and exit so the installer can replace files.
#[tauri::command]
fn launch_downloaded_installer_and_exit(
    app: tauri::AppHandle,
    installer_path: String,
) -> Result<(), String> {
    let path = PathBuf::from(installer_path.trim());
    let abs = validate_pitflix_updates_installer(&path)?;
    shutdown_for_external_installer(&app);

    let path_str = abs.to_string_lossy().to_string();
    #[cfg(windows)]
    {
        Command::new("cmd")
            .args(["/C", "start", "", &path_str])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("Failed to start installer: {e}"))?;
    }
    #[cfg(not(windows))]
    {
        Command::new("xdg-open")
            .arg(&path_str)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("Failed to open installer: {e}"))?;
    }

    std::thread::sleep(Duration::from_millis(200));
    app.exit(0);
    Ok(())
}

fn validate_pitflix_updates_installer(path: &PathBuf) -> Result<PathBuf, String> {
    let meta = std::fs::metadata(path).map_err(|e| format!("Installer not found: {e}"))?;
    if meta.len() == 0 {
        return Err("Installer file is empty.".into());
    }
    let abs = std::fs::canonicalize(path).map_err(|e| format!("Invalid installer path: {e}"))?;
    let pitflix_dir = std::env::temp_dir().join("PitflixUpdates");
    let pitflix_dir = std::fs::canonicalize(&pitflix_dir).map_err(|_| {
        "Update folder %TEMP%\\PitflixUpdates not found. Finish download first.".to_string()
    })?;
    let parent = abs
        .parent()
        .ok_or_else(|| "Invalid installer path.".to_string())?;
    if parent != pitflix_dir.as_path() {
        return Err("Installer must be located under %TEMP%\\PitflixUpdates.".into());
    }
    Ok(abs)
}

fn skip_bundled_api() -> bool {
    std::env::var("PITFLIX_SKIP_BUNDLED_API")
        .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
        .unwrap_or(false)
}

/// No-op — log file removed per user request. Kept as a stub so call sites compile.
#[allow(dead_code)]
fn sidecar_log_path() -> Option<PathBuf> {
    None
}

/// No-op — log file removed per user request. Kept as a stub so call sites compile.
#[allow(unused_variables)]
fn log_to_sidecar_file(_msg: &str) {}

/// Tails a plain-text log file and re-prints new lines to this process's stderr
/// (prefixed with `tag`), so they show up in the `tauri dev` terminal instead of
/// needing a separate file open in a text editor. Waits (polling) for the first
/// existing candidate path if none exist yet, starts reading at end-of-file (never
/// replays history on launch), and handles truncation/rotation by restarting from 0.
fn spawn_log_tail(tag: &'static str, candidates: Vec<PathBuf>) {
    std::thread::spawn(move || {
        let path = loop {
            if let Some(p) = candidates.iter().find(|p| p.exists()) {
                break p.clone();
            }
            std::thread::sleep(Duration::from_secs(2));
        };

        eprintln!("[{tag}] tailing {}", path.display());

        let mut last_len: u64 = std::fs::metadata(&path).map(|m| m.len()).unwrap_or(0);
        loop {
            std::thread::sleep(Duration::from_millis(400));
            let Ok(meta) = std::fs::metadata(&path) else {
                continue;
            };
            let len = meta.len();
            if len < last_len {
                last_len = 0;
            }
            if len == last_len {
                continue;
            }

            if let Ok(mut file) = std::fs::File::open(&path) {
                use std::io::{Read, Seek, SeekFrom};
                if file.seek(SeekFrom::Start(last_len)).is_ok() {
                    let mut buf = String::new();
                    if file.read_to_string(&mut buf).is_ok() {
                        for line in buf.lines() {
                            if !line.trim().is_empty() {
                                eprintln!("[{tag}] {line}");
                            }
                        }
                    }
                }
            }
            last_len = len;
        }
    });
}

/// `PitflixPlayer.log` — the WPF companion's own plain-text debug log, written by
/// `App.Log` (PitflixPlayer/App.xaml.cs). Distinct tag from `[pitflix-player]`
/// (used by `player2_debug_log` for the React side) to keep the sources apparent.
/// `skip-debug.log` — Pitflix.API's dedicated, low-noise log for just the
/// intro/outro skip-detection services (SkipDebugFileLoggerProvider.cs); the main
/// API console is too drowned in EF Core SQL logging to spot anything in.
/// Dev-path resolution only — mirrors the candidate search in
/// `PlayerService.FindCompanionExe` on the .NET side, which also only
/// special-cases the dev build/Debug-or-Release-output layout.
fn spawn_dotnet_log_tails() {
    let Some(exe_dir) = std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|p| p.to_path_buf()))
    else {
        return;
    };
    let up4 = exe_dir.join("..").join("..").join("..").join("..");

    spawn_log_tail(
        "pitflixplayer.log",
        vec![
            exe_dir.join("PitflixPlayer.log"),
            up4.join("PitflixPlayer")
                .join("bin")
                .join("Debug")
                .join("net8.0-windows")
                .join("PitflixPlayer.log"),
            up4.join("PitflixPlayer")
                .join("bin")
                .join("Release")
                .join("net8.0-windows")
                .join("PitflixPlayer.log"),
        ],
    );

    spawn_log_tail(
        "skip.log",
        vec![
            up4.join("Pitflix.API")
                .join("bin")
                .join("Debug")
                .join("net8.0-windows")
                .join("skip-debug.log"),
            up4.join("Pitflix.API")
                .join("bin")
                .join("Release")
                .join("net8.0-windows")
                .join("skip-debug.log"),
        ],
    );
}

fn find_sidecar_exe(app: &App) -> Option<PathBuf> {
    let mut dirs: Vec<PathBuf> = Vec::new();

    // First try deterministic paths based on the build target triple.
    // This is the most reliable option in packaged builds.
    let target_triple = env!("TAURI_ENV_TARGET_TRIPLE");
    let expected_name = format!("pitflix-api-{}.exe", target_triple);
    let mut deterministic: Vec<PathBuf> = Vec::new();

    #[cfg(dev)]
    {
        let base = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("binaries");
        deterministic.push(base.join(&expected_name));
        deterministic.push(base.join("pitflix-api.exe"));
    }

    if let Ok(d) = app.path().resource_dir() {
        deterministic.push(d.join("binaries").join(&expected_name));
        deterministic.push(d.join(&expected_name));
        deterministic.push(d.join("binaries").join("pitflix-api.exe"));
    }

    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            deterministic.push(parent.join("binaries").join(&expected_name));
            deterministic.push(parent.join(&expected_name));
            deterministic.push(parent.join("binaries").join("pitflix-api.exe"));
        }
    }

    for p in deterministic {
        if p.is_file() {
            return Some(p);
        }
    }

    // `tauri dev` does not copy the sidecar next to the debug exe; it stays in src-tauri/binaries/.
    #[cfg(dev)]
    {
        let base = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("binaries");
        dirs.push(base.clone());
    }

    if let Ok(d) = app.path().resource_dir() {
        dirs.push(d.clone());
        dirs.push(d.join("binaries"));
    }
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            let parent = parent.to_path_buf();
            dirs.push(parent.clone());
            dirs.push(parent.join("binaries"));
        }
    }

    for dir in dirs {
        log_to_sidecar_file(&format!(
            "Pitflix: scanning for sidecar in dir: {}",
            dir.display()
        ));
        let Ok(read) = std::fs::read_dir(&dir) else {
            continue;
        };
        for ent in read.flatten() {
            let name = ent.file_name();
            let name = name.to_string_lossy();
            if !(name.starts_with("pitflix-api-") || name.eq_ignore_ascii_case("pitflix-api.exe")) {
                continue;
            }
            if name.ends_with(".pdb") {
                continue;
            }
            let p = ent.path();
            if p.is_file() {
                log_to_sidecar_file(&format!(
                    "Pitflix: sidecar candidate matched: {}",
                    p.display()
                ));
                return Some(p);
            }
        }
    }
    None
}

#[cfg(windows)]
fn spawn_api_process(exe: &std::path::Path) -> std::io::Result<Child> {
    use std::os::windows::process::CommandExt;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;

    let workdir = exe
        .parent()
        .map(PathBuf::from)
        .unwrap_or_else(|| exe.into());

    let mut cmd = Command::new(exe);
    // The single-file API extracts all its DLLs (IncludeAllContentForSelfExtract) under
    // %TEMP%\.net by default, where Storage Sense / temp cleaners delete them piecemeal. Lazily
    // loaded ones (e.g. HtmlAgilityPack for WatchSoMuch) then fail with FileNotFoundException.
    if let Some(local) = std::env::var_os("LOCALAPPDATA") {
        let extract_dir = PathBuf::from(local).join("Pitflix").join("runtime");
        if std::fs::create_dir_all(&extract_dir).is_ok() {
            cmd.env("DOTNET_BUNDLE_EXTRACT_BASE_DIR", extract_dir);
        }
    }

    let url = api_origin_string();
    cmd.current_dir(workdir)
        .env("ASPNETCORE_URLS", &url)
        // Read first by Program.cs, and inherited by PitflixPlayer (launched by the API), which
        // uses it to find the API on whatever port was picked.
        .env("PITFLIX_LISTEN_URLS", &url)
        .env("DOTNET_ENVIRONMENT", "Production")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
}

#[cfg(not(windows))]
fn spawn_api_process(exe: &std::path::Path) -> std::io::Result<Child> {
    let workdir = exe
        .parent()
        .map(PathBuf::from)
        .unwrap_or_else(|| exe.into());

    let url = api_origin_string();
    Command::new(exe)
        .current_dir(workdir)
        .env("ASPNETCORE_URLS", &url)
        .env("PITFLIX_LISTEN_URLS", &url)
        .env("DOTNET_ENVIRONMENT", "Production")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
}

/// The port the API prefers. Trakt's OAuth redirect is registered as localhost:5280, so it's always
/// tried first; any other port is only a fallback when 5280 can't be used.
const PREFERRED_API_PORT: u16 = 5280;

/// The port this run's API uses (0 = not chosen yet). Picked once, before the API starts, and
/// changed only if the API has to move (see `supervise_api_startup`).
static API_PORT: std::sync::atomic::AtomicU16 = std::sync::atomic::AtomicU16::new(0);

/// Can we listen on 127.0.0.1:`port` right now?
fn can_bind_loopback(port: u16) -> bool {
    std::net::TcpListener::bind(("127.0.0.1", port)).is_ok()
}

fn port_answers(port: u16, timeout: Duration) -> bool {
    let addr = std::net::SocketAddr::from(([127, 0, 0, 1], port));
    TcpStream::connect_timeout(&addr, timeout).is_ok()
}

/// A free port other than `avoid`: the next few after 5280 (easy to recognise), else any port
/// Windows hands out.
fn find_fallback_port(avoid: u16) -> u16 {
    for p in (PREFERRED_API_PORT + 1)..=(PREFERRED_API_PORT + 19) {
        if p != avoid && can_bind_loopback(p) {
            return p;
        }
    }
    std::net::TcpListener::bind(("127.0.0.1", 0))
        .and_then(|l| l.local_addr())
        .map(|a| a.port())
        .unwrap_or(PREFERRED_API_PORT)
}

/// Picks the API port: 5280 when it's free (or when a Pitflix API is already listening there, e.g.
/// a dev `dotnet run`), otherwise a free fallback. Any program can hold 5280 — on some PCs Windows
/// even hands it out as the source port of ordinary outgoing connections — so the port is never
/// assumed to be available.
fn choose_api_port() -> u16 {
    if skip_bundled_api()
        || port_answers(PREFERRED_API_PORT, Duration::from_millis(150))
        || can_bind_loopback(PREFERRED_API_PORT)
    {
        return PREFERRED_API_PORT;
    }
    let p = find_fallback_port(PREFERRED_API_PORT);
    log_to_sidecar_file(&format!("Pitflix: port {PREFERRED_API_PORT} is taken; using {p} for the API."));
    p
}

/// This run's API port, choosing it on first use (setup and the page may ask in either order).
fn api_port() -> u16 {
    use std::sync::atomic::Ordering;
    let current = API_PORT.load(Ordering::SeqCst);
    if current != 0 {
        return current;
    }
    let chosen = choose_api_port();
    match API_PORT.compare_exchange(0, chosen, Ordering::SeqCst, Ordering::SeqCst) {
        Ok(_) => chosen,
        Err(already) => already,
    }
}

fn api_origin_string() -> String {
    format!("http://127.0.0.1:{}", api_port())
}

/// "127.0.0.1:<port>" for the small raw-HTTP helpers that talk to the API.
pub(crate) fn api_authority() -> String {
    format!("127.0.0.1:{}", api_port())
}

/// The API's origin for the page (it builds every API/image URL from this).
#[tauri::command]
fn api_origin() -> String {
    api_origin_string()
}

/// Is the API accepting connections on its port?
///
/// Never use a plain `TcpStream::connect` for this on Windows: connecting to a closed loopback
/// port doesn't fail fast with "refused" — Windows retries the SYN and only gives up after ~2s.
/// That single check in `setup()` used to delay starting the API by 2s on every launch. A
/// listening loopback port accepts in well under a millisecond, so a short timeout is safe.
fn api_port_open(timeout: Duration) -> bool {
    port_answers(api_port(), timeout)
}

static MAIN_WINDOW_SHOWN: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// The main window is created hidden (`visible: false` in tauri.conf.json). It's transparent +
/// undecorated, so showing it before WebView2 has painted anything displays a see-through hole
/// onto the desktop for the whole WebView boot. Shown once: by the page as soon as its dark boot
/// splash is parsed (`boot_window_ready`), or by the fallback timer in `setup()`.
fn show_main_window_once(app: &tauri::AppHandle) {
    if MAIN_WINDOW_SHOWN.swap(true, std::sync::atomic::Ordering::SeqCst) {
        return;
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Called from index.html's inline script the moment the boot splash exists in the DOM.
#[tauri::command]
fn boot_window_ready(window: tauri::WebviewWindow) {
    if window.label() == "main" {
        show_main_window_once(window.app_handle());
    }
}

/// Why the bundled API isn't up, when we know (shown on the "Could not reach Pitflix" screen).
static API_STARTUP_PROBLEM: Mutex<Option<String>> = Mutex::new(None);

fn set_api_startup_problem(msg: Option<String>) {
    if let Ok(mut g) = API_STARTUP_PROBLEM.lock() {
        *g = msg;
    }
}

/// Which process currently holds local TCP `port` (listening OR using it as the source port of
/// an outgoing connection), as "name.exe (pid N)". Uses netstat/tasklist so it needs no extra deps.
#[cfg(windows)]
fn port_holder(port: u16) -> Option<String> {
    let suffix = format!(":{port}");
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let out = Command::new("netstat")
        .args(["-ano", "-p", "TCP"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    let text = String::from_utf8_lossy(&out.stdout);
    let pid = text.lines().find_map(|line| {
        let cols: Vec<&str> = line.split_whitespace().collect();
        // Proto  Local  Foreign  State  PID
        if cols.len() >= 5 && cols[1].ends_with(&suffix) {
            cols.last().and_then(|p| p.parse::<u32>().ok()).filter(|p| *p != 0)
        } else {
            None
        }
    })?;
    let name = Command::new("tasklist")
        .args(["/FI", &format!("PID eq {pid}"), "/FO", "CSV", "/NH"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()
        .and_then(|o| {
            String::from_utf8_lossy(&o.stdout)
                .split(',')
                .next()
                .map(|s| s.trim().trim_matches('"').to_string())
        })
        .filter(|s| !s.is_empty() && !s.starts_with("INFO"));
    Some(match name {
        Some(n) => format!("{n} (pid {pid})"),
        None => format!("pid {pid}"),
    })
}

#[cfg(not(windows))]
fn port_holder(_port: u16) -> Option<String> {
    None
}

/// Keeps (re)starting the bundled API until it is listening — on another free port if its port
/// was taken in the meantime.
///
/// The API exits immediately if its port is in use. On this user's PC Windows hands out
/// outgoing-connection ports from 1024 up (not the default 49152+), so after a reboot another app's
/// ordinary HTTPS connection (EA's background service) got 5280 and Pitflix was stuck on "Could not
/// reach Pitflix". The port is picked free at startup (`choose_api_port`); if it gets taken between
/// that check and the API binding it, the API moves to a fallback port and the page is told to
/// reload (`api-origin-changed`) so it follows.
fn supervise_api_startup(app: tauri::AppHandle, exe: PathBuf) {
    use std::sync::atomic::Ordering;
    let deadline = std::time::Instant::now() + Duration::from_secs(30 * 60);
    let mut restarts = 0u32;
    loop {
        if api_port_open(Duration::from_millis(150)) {
            set_api_startup_problem(None);
            log_to_sidecar_file(&format!("Pitflix: API ready on {} (restarts: {restarts}).", api_port()));
            return;
        }
        if std::time::Instant::now() >= deadline {
            log_to_sidecar_file("Pitflix: gave up restarting the API after 30 minutes.");
            return;
        }
        let exited = app
            .try_state::<ApiChild>()
            .and_then(|state| state.0.lock().ok().map(|mut g| match g.as_mut() {
                Some(child) => !matches!(child.try_wait(), Ok(None)),
                None => true,
            }))
            .unwrap_or(false);
        if exited {
            let port = api_port();
            let holder = port_holder(port);
            log_to_sidecar_file(&format!("Pitflix: API exited before listening on {port}; holder: {holder:?}."));
            if !can_bind_loopback(port) {
                // Port taken — move instead of waiting for the other program to let go.
                let next = find_fallback_port(port);
                API_PORT.store(next, Ordering::SeqCst);
                log_to_sidecar_file(&format!("Pitflix: moving the API from {port} to {next}."));
                set_api_startup_problem(Some(format!(
                    "Port {port} is being used by {}, so Pitflix's server is starting on port {next} instead…",
                    holder.as_deref().unwrap_or("another program")
                )));
                let _ = app.emit("api-origin-changed", api_origin_string());
            } else {
                set_api_startup_problem(Some(
                    "Pitflix's server stopped while starting. Retrying automatically…".to_string(),
                ));
                std::thread::sleep(Duration::from_secs(3));
                if api_port_open(Duration::from_millis(150)) {
                    continue;
                }
            }
            if let Ok(c) = spawn_api_process(&exe) {
                restarts += 1;
                if let Some(state) = app.try_state::<ApiChild>() {
                    if let Ok(mut g) = state.0.lock() {
                        *g = Some(c);
                    }
                }
            }
        }
        std::thread::sleep(Duration::from_millis(500));
    }
}

#[tauri::command]
fn api_startup_problem() -> Option<String> {
    API_STARTUP_PROBLEM.lock().ok().and_then(|g| g.clone())
}

/// Lets the frontend wait for the API instead of firing requests at a server that isn't up yet
/// (which showed "Network Error" on cold launch until a manual refresh). Polls the port every
/// ~150ms from Rust — much faster than a WebView fetch, which pays the same ~2s Windows
/// refused-connection penalty per attempt. Returns false if the API never came up in time.
#[tauri::command]
async fn wait_for_api_ready(timeout_ms: Option<u64>) -> bool {
    let timeout = Duration::from_millis(timeout_ms.unwrap_or(60_000).clamp(100, 180_000));
    tauri::async_runtime::spawn_blocking(move || {
        let deadline = std::time::Instant::now() + timeout;
        loop {
            if api_port_open(Duration::from_millis(100)) {
                return true;
            }
            if std::time::Instant::now() >= deadline {
                return false;
            }
            std::thread::sleep(Duration::from_millis(50));
        }
    })
    .await
    .unwrap_or(false)
}

/// Removes `HKCU\...\Run\Pitflix` when it points at dotnet/API/console (legacy API-based autostart).
#[cfg(windows)]
fn cleanup_broken_autostart_registry_entries() {
    use winreg::enums::{HKEY_CURRENT_USER, KEY_READ, KEY_WRITE};
    use winreg::RegKey;

    let hkcu = RegKey::predef(HKEY_CURRENT_USER);
    let Ok(run) = hkcu.open_subkey_with_flags(
        r"Software\Microsoft\Windows\CurrentVersion\Run",
        KEY_READ | KEY_WRITE,
    ) else {
        return;
    };
    let Ok(val) = run.get_value::<String, _>("Pitflix") else {
        return;
    };
    let lower = val.to_lowercase();
    let bad = lower.contains("dotnet")
        || lower.contains("pitflix.api")
        || lower.contains("pitflixapi")
        || lower.contains("cmd.exe")
        || lower.contains("powershell")
        || lower.ends_with(".dll\"")
        || lower.ends_with(".dll");
    if bad {
        let _ = run.delete_value("Pitflix");
    }
}

#[cfg(not(windows))]
fn cleanup_broken_autostart_registry_entries() {}

#[derive(serde::Serialize)]
pub struct DeviceFsEntry {
    pub name: String,
    pub path: String,
    pub is_directory: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub media_kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub size_bytes: Option<u64>,
    /// Milliseconds since epoch. Falls back to last-modified where the filesystem doesn't track a
    /// separate creation time — on Windows (this app's only real target) `created()` is reliable
    /// and reflects when the file landed on this disk (i.e. when it was downloaded/copied), not
    /// some earlier timestamp carried over from the source.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub created_at: Option<i64>,
}

#[tauri::command]
fn device_read_dir(path: String) -> Result<Vec<DeviceFsEntry>, String> {
    let p = PathBuf::from(path.trim());
    if !p.is_dir() {
        return Err("Not a directory".into());
    }

    let read = std::fs::read_dir(&p).map_err(|e| e.to_string())?;
    let mut out: Vec<DeviceFsEntry> = Vec::new();

    for ent in read.flatten() {
        let meta = ent.metadata().ok();
        let is_dir = meta.as_ref().map(|m| m.is_dir()).unwrap_or(false);
        let size_bytes = meta.as_ref().filter(|m| !m.is_dir()).map(|m| m.len());
        let created_at = meta.as_ref().and_then(|m| {
            m.created()
                .or_else(|_| m.modified())
                .ok()
                .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as i64)
        });
        let name = ent.file_name().to_string_lossy().into_owned();
        let full = ent.path();
        let media_kind = if is_dir { None } else { Some(device_media_kind(&full).into()) };

        out.push(DeviceFsEntry {
            name,
            path: full.to_string_lossy().into_owned(),
            is_directory: is_dir,
            media_kind,
            size_bytes,
            created_at,
        });
    }

    out.sort_by(|a, b| match (a.is_directory, b.is_directory) {
        (true, false) => std::cmp::Ordering::Less,
        (false, true) => std::cmp::Ordering::Greater,
        _ => a.name.to_lowercase().cmp(&b.name.to_lowercase()),
    });

    Ok(out)
}

/// "image" / "video" / "other" by file extension — shared by `device_read_dir` and the
/// cross-location search in `device_media.rs` so both classify files identically.
pub(crate) fn device_media_kind(path: &std::path::Path) -> &'static str {
    let ext = path
        .extension()
        .and_then(|x| x.to_str())
        .unwrap_or("")
        .to_lowercase();
    if matches!(
        ext.as_str(),
        "jpg" | "jpeg" | "png" | "gif" | "webp" | "bmp" | "avif" | "jfif"
    ) {
        "image"
    } else if matches!(
        ext.as_str(),
        "mp4" | "mkv" | "avi" | "mov" | "webm" | "m4v" | "wmv" | "mpg" | "mpeg"
    ) {
        "video"
    } else {
        "other"
    }
}

fn normalize_path_key(path: &str) -> String {
    path.trim().trim_end_matches(['/', '\\']).to_string()
}

fn path_sep_for(path: &str) -> char {
    if path.contains('\\') {
        '\\'
    } else {
        '/'
    }
}

fn is_path_inside(child: &str, parent: &str) -> bool {
    let child_key = normalize_path_key(child).to_lowercase();
    let parent_key = normalize_path_key(parent).to_lowercase();
    if child_key.is_empty() || parent_key.is_empty() {
        return false;
    }
    if child_key == parent_key {
        return true;
    }
    let sep = path_sep_for(parent);
    let prefix = format!("{parent_key}{sep}");
    child_key.starts_with(&prefix)
}

fn is_cross_device_move_error(err: &std::io::Error) -> bool {
    err.kind() == std::io::ErrorKind::CrossesDevices
        || err.raw_os_error() == Some(17) // Windows ERROR_NOT_SAME_DEVICE
        || err.raw_os_error() == Some(18) // EXDEV on Unix
}

/// Recursively sums file sizes under `paths` (used up front to know the denominator for a
/// move/copy progress bar — this is a cheap metadata-only walk, no file contents are read).
fn total_size_of_paths(paths: &[PathBuf]) -> u64 {
    fn dir_size(p: &std::path::Path) -> u64 {
        let mut total = 0u64;
        if let Ok(entries) = std::fs::read_dir(p) {
            for entry in entries.flatten() {
                let path = entry.path();
                match entry.metadata() {
                    Ok(meta) if meta.is_dir() => total += dir_size(&path),
                    Ok(meta) => total += meta.len(),
                    Err(_) => {}
                }
            }
        }
        total
    }
    paths
        .iter()
        .map(|p| {
            if p.is_dir() {
                dir_size(p)
            } else {
                std::fs::metadata(p).map(|m| m.len()).unwrap_or(0)
            }
        })
        .sum()
}

/// Shared, throttled progress emitter for a whole move/copy operation (spans multiple files).
/// Emits `device-transfer-progress` at most ~5x/second so large transfers don't flood the webview
/// with events, while still updating often enough to feel live.
struct TransferProgress {
    app: tauri::AppHandle,
    copied: std::sync::atomic::AtomicU64,
    total: u64,
    last_emit: Mutex<std::time::Instant>,
}

impl TransferProgress {
    fn new(app: tauri::AppHandle, total: u64) -> Self {
        Self {
            app,
            copied: std::sync::atomic::AtomicU64::new(0),
            total,
            last_emit: Mutex::new(std::time::Instant::now()),
        }
    }

    fn add(&self, n: u64) {
        if n == 0 {
            return;
        }
        let copied = self
            .copied
            .fetch_add(n, std::sync::atomic::Ordering::Relaxed)
            + n;
        let mut last = self.last_emit.lock().unwrap();
        if last.elapsed() >= Duration::from_millis(200) || copied >= self.total {
            *last = std::time::Instant::now();
            let _ = self.app.emit(
                "device-transfer-progress",
                serde_json::json!({ "copiedBytes": copied, "totalBytes": self.total }),
            );
        }
    }
}

fn copy_file_with_progress(
    src: &std::path::Path,
    dst: &std::path::Path,
    progress: &TransferProgress,
) -> Result<(), String> {
    use std::io::{Read, Write};
    let mut reader = std::fs::File::open(src).map_err(|e| e.to_string())?;
    let mut writer = std::fs::File::create(dst).map_err(|e| e.to_string())?;
    let mut buf = vec![0u8; 4 * 1024 * 1024];
    loop {
        let n = reader.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        writer.write_all(&buf[..n]).map_err(|e| e.to_string())?;
        progress.add(n as u64);
    }
    Ok(())
}

fn copy_path_recursively_with_progress(
    src: &std::path::Path,
    dst: &std::path::Path,
    progress: &TransferProgress,
) -> Result<(), String> {
    if src.is_dir() {
        std::fs::create_dir_all(dst).map_err(|e| e.to_string())?;
        for entry in std::fs::read_dir(src).map_err(|e| e.to_string())? {
            let entry = entry.map_err(|e| e.to_string())?;
            copy_path_recursively_with_progress(
                &entry.path(),
                &dst.join(entry.file_name()),
                progress,
            )?;
        }
        Ok(())
    } else {
        copy_file_with_progress(src, dst, progress)
    }
}

/// Proactively releases a lingering file handle from Pitflix's own players (embedded libmpv or the
/// external WPF companion) if one of `target_keys` is currently open. A file that was "just closed"
/// in the player can still hold an OS-level lock for a brief moment afterward — this is called
/// before both delete and move so that race resolves immediately instead of only via retry-with-delay.
fn release_any_player_lock_on_paths(app: tauri::AppHandle, target_keys: &[String]) {
    #[cfg(windows)]
    {
        let holds_target = {
            let state: tauri::State<'_, player::libmpv_session::LibMpvHostState> = app.state();
            let result = match state.0.lock() {
                Ok(g) => g.as_ref().is_some_and(|s| {
                    target_keys.contains(&normalize_path_key(&s.current_path).to_lowercase())
                }),
                Err(_) => false,
            };
            result
        };
        if holds_target {
            let _ = player::libmpv_session::close_session_blocking(&app, false);
        }
        // A close the frontend fired just before (now torn down on a worker thread) may still be
        // releasing the file — wait for it, as the old synchronous close implicitly did.
        drop(player::libmpv_session::TEARDOWN_GATE.lock());

        // "Pitflix Player" engine (external-mpv / Path B) — a detached mpv.exe managed by
        // WindowsPlayerHost, distinct from both the embedded libmpv session above and the WPF
        // companion below. close() itself now returns quickly (kill() without blocking on exit —
        // waiting there caused a real UI stall elsewhere), so explicitly wait for the exit here,
        // where blocking is actually fine (this runs on a background thread for the move/delete
        // command), to guarantee the file handle is released before this function returns.
        let path_b_target = {
            let state: tauri::State<'_, player::PlayerHostState> = app.state();
            state.0.lock().ok().and_then(|g| {
                g.as_ref().and_then(|host| {
                    host.current_path().filter(|p| {
                        target_keys.contains(&normalize_path_key(p).to_lowercase())
                    })
                })
            })
        };
        if path_b_target.is_some() {
            let state: tauri::State<'_, player::PlayerHostState> = app.state();
            let lock_result = state.0.lock();
            if let Ok(g) = lock_result {
                if let Some(host) = g.as_ref() {
                    host.close();
                }
            }
            player::windows_host::wait_for_pending_external_exit();
        }
    }

    // My Device playback can also go through the external WPF companion (PitflixPlayer.exe,
    // launched by player3_open) whose mpv.exe is a separate process the embedded-session check
    // above can't see or close. If the API reports it currently has one of the target files open,
    // ask it to stop — PlayerService.StopAsync blocks until mpv actually exits (or kills it after
    // a 3 s grace period) before returning, so the file is released by the time this call returns.
    if let Ok(body) =
        player::tauri_commands::player3_http_get(&api_authority(), "/api/player/session")
    {
        if let Ok(json) = serde_json::from_str::<serde_json::Value>(&body) {
            let session_path = json
                .get("filePath")
                .or_else(|| json.get("FilePath"))
                .and_then(|v| v.as_str());
            if let Some(p) = session_path {
                if target_keys.contains(&normalize_path_key(p).to_lowercase()) {
                    let _ = player::tauri_commands::player3_http_post(
                        &api_authority(),
                        "/api/player/stop",
                        "{}",
                    );
                }
            }
        }
    }
}

fn move_path_with_progress(
    src: &std::path::Path,
    target: &std::path::Path,
    progress: &TransferProgress,
) -> Result<(), String> {
    // Compute the item's size up front — a same-device rename below is instant (no bytes actually
    // move through this process), so without this the progress bar wouldn't advance for it at all.
    let item_size = total_size_of_paths(std::slice::from_ref(&src.to_path_buf()));

    // A file that was just playing can hold its OS-level handle open for a brief moment after the
    // player closes (same race as the Recycle Bin delete path) — release_any_player_lock_on_paths
    // handles the common case up front, but retry regardless in case the handle takes slightly
    // longer to release (e.g. antivirus scan, indexing, or the external WPF player's process
    // teardown lagging behind its own "stopped" response) so the user doesn't have to wait and
    // retry the move manually. 10 attempts x 300ms = up to ~2.7s, versus the previous ~1.2s budget
    // that was proving too short in practice (os error 32 / ERROR_SHARING_VIOLATION).
    let mut last_err: Option<std::io::Error> = None;
    for attempt in 0..10 {
        if attempt > 0 {
            std::thread::sleep(Duration::from_millis(300));
        }
        match std::fs::rename(src, target) {
            Ok(()) => {
                progress.add(item_size);
                return Ok(());
            }
            Err(err) if is_cross_device_move_error(&err) => {
                copy_path_recursively_with_progress(src, target, progress)?;
                if src.is_dir() {
                    std::fs::remove_dir_all(src)
                        .map_err(|e| format!("Copied but failed to remove source folder: {e}"))?;
                } else {
                    std::fs::remove_file(src)
                        .map_err(|e| format!("Copied but failed to remove source file: {e}"))?;
                }
                return Ok(());
            }
            Err(err) => last_err = Some(err),
        }
    }

    let err = last_err.expect("loop always sets last_err before exiting on non-success");
    Err(format!(
        "Failed to move: {err}\n\nThis usually means the file is still open — e.g. still playing, or the player was just closed. Close the player and try again."
    ))
}

#[tauri::command]
async fn device_move_entries(
    app: tauri::AppHandle,
    paths: Vec<String>,
    destination_dir: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        device_move_entries_sync(app, paths, destination_dir)
    })
    .await
    .map_err(|e| format!("Move interrupted: {e}"))?
}

fn device_move_entries_sync(
    app: tauri::AppHandle,
    paths: Vec<String>,
    destination_dir: String,
) -> Result<(), String> {
    let dest = PathBuf::from(destination_dir.trim());
    if !dest.is_dir() {
        return Err("Destination is not a directory".into());
    }

    let dest_key = normalize_path_key(&dest.to_string_lossy());
    let src_paths: Vec<PathBuf> = paths.iter().map(|p| PathBuf::from(p.trim())).collect();
    let total_bytes = total_size_of_paths(&src_paths);

    let target_keys: Vec<String> = src_paths
        .iter()
        .map(|p| normalize_path_key(&p.to_string_lossy()).to_lowercase())
        .collect();
    release_any_player_lock_on_paths(app.clone(), &target_keys);

    let progress = TransferProgress::new(app, total_bytes);

    for path_str in paths {
        let src = PathBuf::from(path_str.trim());
        if !src.exists() {
            return Err(format!("Path not found: {path_str}"));
        }

        let src_key = normalize_path_key(&src.to_string_lossy());
        if src_key == dest_key {
            return Err("Cannot move an item into itself".into());
        }
        if is_path_inside(&dest_key, &src_key) {
            return Err(format!(
                "Cannot move \"{}\" into one of its subfolders",
                src.file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_else(|| path_str.clone())
            ));
        }

        let file_name = src
            .file_name()
            .ok_or_else(|| format!("Invalid path: {path_str}"))?;
        let target = dest.join(file_name);
        if target.exists() {
            return Err(format!(
                "Already exists in destination: {}",
                file_name.to_string_lossy()
            ));
        }

        move_path_with_progress(&src, &target, &progress)
            .map_err(|e| format!("Failed to move \"{}\": {e}", file_name.to_string_lossy()))?;
    }

    Ok(())
}

#[tauri::command]
async fn device_delete_entries(app: tauri::AppHandle, paths: Vec<String>) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || device_delete_entries_sync(app, paths))
        .await
        .map_err(|e| format!("Delete interrupted: {e}"))?
}

fn device_delete_entries_sync(app: tauri::AppHandle, paths: Vec<String>) -> Result<(), String> {
    let mut targets: Vec<PathBuf> = Vec::with_capacity(paths.len());
    for path_str in &paths {
        let p = PathBuf::from(path_str.trim());
        if !p.exists() {
            return Err(format!("Path not found: {path_str}"));
        }
        targets.push(p);
    }

    let target_keys: Vec<String> = targets
        .iter()
        .map(|p| normalize_path_key(&p.to_string_lossy()).to_lowercase())
        .collect();

    // If a target file is currently open in one of Pitflix's own players (still playing, or just
    // closed and the frontend's fire-and-forget close hasn't landed yet), force it shut
    // synchronously here rather than hoping the retry loop below outlasts the release. This lets
    // "delete while it's still open in the player" work in one shot instead of erroring out.
    release_any_player_lock_on_paths(app.clone(), &target_keys);

    // Move to the Recycle Bin instead of permanently deleting, so device-page deletes are undoable.
    //
    // If a file was just playing (or is still playing) in the embedded player, the mpv process can hold
    // its handle open for a brief moment after the player page closes, which makes Windows' trash
    // operation report "Some operations were aborted". Retry a few times with a short delay before
    // giving up — this covers the just-closed-playback race without requiring the user to do anything.
    let mut last_err = None;
    for attempt in 0..4 {
        if attempt > 0 {
            std::thread::sleep(Duration::from_millis(400));
        }
        match trash::delete_all(&targets) {
            Ok(()) => return Ok(()),
            Err(e) => last_err = Some(e),
        }
    }

    let e = last_err.expect("loop always sets last_err before exiting");
    Err(format!(
        "Failed to move to Recycle Bin: {e}\n\nThis usually means the file is still open — e.g. still playing, or the player was just closed. Close the player and try again."
    ))
}

#[tauri::command]
async fn device_copy_entries(
    app: tauri::AppHandle,
    paths: Vec<String>,
    destination_dir: String,
) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        device_copy_entries_sync(app, paths, destination_dir)
    })
    .await
    .map_err(|e| format!("Copy interrupted: {e}"))?
}

fn device_copy_entries_sync(
    app: tauri::AppHandle,
    paths: Vec<String>,
    destination_dir: String,
) -> Result<(), String> {
    let dest = PathBuf::from(destination_dir.trim());
    if !dest.is_dir() {
        return Err("Destination is not a directory".into());
    }

    let dest_key = normalize_path_key(&dest.to_string_lossy());
    let total_bytes = total_size_of_paths(
        &paths
            .iter()
            .map(|p| PathBuf::from(p.trim()))
            .collect::<Vec<_>>(),
    );
    let progress = TransferProgress::new(app, total_bytes);

    for path_str in paths {
        let src = PathBuf::from(path_str.trim());
        if !src.exists() {
            return Err(format!("Path not found: {path_str}"));
        }

        let src_key = normalize_path_key(&src.to_string_lossy());
        if src_key == dest_key {
            return Err("Cannot copy an item into itself".into());
        }
        if is_path_inside(&dest_key, &src_key) {
            return Err(format!(
                "Cannot copy \"{}\" into one of its subfolders",
                src.file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_else(|| path_str.clone())
            ));
        }

        let file_name = src
            .file_name()
            .ok_or_else(|| format!("Invalid path: {path_str}"))?;
        let target = dest.join(file_name);
        if target.exists() {
            return Err(format!(
                "Already exists in destination: {}",
                file_name.to_string_lossy()
            ));
        }

        copy_path_recursively_with_progress(&src, &target, &progress)
            .map_err(|e| format!("Failed to copy \"{}\": {e}", file_name.to_string_lossy()))?;
    }

    Ok(())
}

#[tauri::command]
fn device_rename_entry(path: String, new_name: String) -> Result<String, String> {
    let src = PathBuf::from(path.trim());
    if !src.exists() {
        return Err("Path not found".into());
    }

    let name = new_name.trim();
    if name.is_empty() {
        return Err("Name cannot be empty".into());
    }
    if name.contains('/') || name.contains('\\') {
        return Err("Name cannot contain path separators".into());
    }

    let parent = src.parent().ok_or_else(|| "Invalid path".to_string())?;
    let dest = parent.join(name);
    if dest.exists() {
        return Err("A file or folder with that name already exists".into());
    }

    std::fs::rename(&src, &dest).map_err(|e| format!("Failed to rename: {e}"))?;
    Ok(dest.to_string_lossy().into_owned())
}

/// Writes text to a path the user picked via the save dialog (backup export). Not gated by the fs
/// plugin's scope allow-list since it's a plain Rust command, not an `fs:*` plugin invocation.
#[tauri::command]
fn backup_write_text_file(path: String, contents: String) -> Result<(), String> {
    std::fs::write(path.trim(), contents).map_err(|e| format!("Failed to write file: {e}"))
}

/// Reads text from a path the user picked via the open dialog (backup import).
#[tauri::command]
fn backup_read_text_file(path: String) -> Result<String, String> {
    std::fs::read_to_string(path.trim()).map_err(|e| format!("Failed to read file: {e}"))
}

#[tauri::command]
fn device_create_folder(parent_dir: String, name: String) -> Result<String, String> {
    let parent = PathBuf::from(parent_dir.trim());
    if !parent.is_dir() {
        return Err("Parent is not a directory".into());
    }

    let folder_name = name.trim();
    if folder_name.is_empty() {
        return Err("Name cannot be empty".into());
    }
    if folder_name.contains('/') || folder_name.contains('\\') {
        return Err("Name cannot contain path separators".into());
    }

    let target = parent.join(folder_name);
    if target.exists() {
        return Err("A file or folder with that name already exists".into());
    }

    std::fs::create_dir(&target).map_err(|e| format!("Failed to create folder: {e}"))?;
    Ok(target.to_string_lossy().into_owned())
}

#[derive(serde::Serialize)]
pub struct DeviceEntryDetails {
    pub name: String,
    pub path: String,
    pub is_directory: bool,
    pub size_bytes: Option<u64>,
    pub child_count: Option<u64>,
    pub modified_ms: Option<i64>,
    pub created_ms: Option<i64>,
    pub media_kind: Option<String>,
}

#[tauri::command]
fn device_entry_details(path: String) -> Result<DeviceEntryDetails, String> {
    let p = PathBuf::from(path.trim());
    if !p.exists() {
        return Err("Path not found".into());
    }

    let meta = p.metadata().map_err(|e| e.to_string())?;
    let is_directory = meta.is_dir();
    let name = p
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| path.clone());

    let ext = p
        .extension()
        .and_then(|x| x.to_str())
        .unwrap_or("")
        .to_lowercase();
    let media_kind = if is_directory {
        None
    } else if matches!(
        ext.as_str(),
        "jpg" | "jpeg" | "png" | "gif" | "webp" | "bmp" | "avif" | "jfif"
    ) {
        Some("image".into())
    } else if matches!(
        ext.as_str(),
        "mp4" | "mkv" | "avi" | "mov" | "webm" | "m4v" | "wmv" | "mpg" | "mpeg"
    ) {
        Some("video".into())
    } else {
        Some("other".into())
    };

    let modified_ms = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64);
    let created_ms = meta
        .created()
        .ok()
        .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64);

    let (size_bytes, child_count) = if is_directory {
        let count = std::fs::read_dir(&p)
            .map(|read| read.flatten().count() as u64)
            .unwrap_or(0);
        (None, Some(count))
    } else {
        (Some(meta.len()), None)
    };

    Ok(DeviceEntryDetails {
        name,
        path: p.to_string_lossy().into_owned(),
        is_directory,
        size_bytes,
        child_count,
        modified_ms,
        created_ms,
        media_kind,
    })
}

/// Cheap batched existence check — one round-trip for every path a caller cares about, instead of
/// one `device_entry_details` call per path (which also gathers size/media-kind/timestamps the
/// caller doesn't need just to know "does this still exist"). Used by My Videos to check every
/// video in a folder for a stale (moved/deleted) path without one IPC call per video.
#[tauri::command]
fn device_paths_exist(paths: Vec<String>) -> Vec<bool> {
    paths
        .iter()
        .map(|p| PathBuf::from(p.trim()).exists())
        .collect()
}

#[derive(serde::Serialize)]
pub struct DeviceFoundFile {
    pub file_name: String,
    pub path: String,
    pub size_bytes: u64,
}

/// Recursively searches under `root` ONCE for files matching any of `file_names` (case-insensitive)
/// — used to auto-relink "My Videos" entries whose stored paths went stale because their containing
/// folder was renamed/moved elsewhere under the same library root, without touching the files' own
/// names. Takes a whole batch of names per call (rather than one name per call) so relinking several
/// missing videos against the same root only walks that root's tree once, not once per video.
/// Bounded by MAX_VISITED so a huge/unexpected root can't hang the app; callers only trust a result
/// when a given name has exactly one match overall.
#[tauri::command]
fn device_find_files(root: String, file_names: Vec<String>) -> Result<Vec<DeviceFoundFile>, String> {
    let root_path = PathBuf::from(root.trim());
    if !root_path.is_dir() || file_names.is_empty() {
        return Ok(Vec::new());
    }
    let targets: std::collections::HashSet<String> =
        file_names.iter().map(|f| f.to_lowercase()).collect();
    let mut found = Vec::new();
    let mut stack = vec![root_path];
    let mut visited: usize = 0;
    const MAX_VISITED: usize = 200_000;

    while let Some(dir) = stack.pop() {
        let read = match std::fs::read_dir(&dir) {
            Ok(r) => r,
            Err(_) => continue,
        };
        for ent in read.flatten() {
            visited += 1;
            if visited > MAX_VISITED {
                return Ok(found);
            }
            let path = ent.path();
            let meta = match ent.metadata() {
                Ok(m) => m,
                Err(_) => continue,
            };
            if meta.is_dir() {
                stack.push(path);
            } else if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
                let lower = name.to_lowercase();
                if targets.contains(&lower) {
                    found.push(DeviceFoundFile {
                        file_name: name.to_string(),
                        path: path.to_string_lossy().into_owned(),
                        size_bytes: meta.len(),
                    });
                }
            }
        }
    }
    Ok(found)
}

const PITFLIX_BUILD_MARKER: &str = "0.4.3";

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            wait_for_api_ready,
            boot_window_ready,
            api_startup_problem,
            api_origin,
            device_read_dir,
            device_move_entries,
            device_delete_entries,
            device_copy_entries,
            device_rename_entry,
            device_entry_details,
            device_paths_exist,
            device_find_files,
            device_media::device_search_entries,
            device_media::device_video_durations,
            device_create_folder,
            backup_write_text_file,
            backup_read_text_file,
            take_pending_open_file_path,
            take_pending_folder_action,
            prepare_update_exit,
            download_installer_with_progress,
            launch_downloaded_installer_and_exit,
            player2_open,
            player2_send,
            player2_pause,
            player2_resume,
            player2_close,
            player2_set_video_bounds,
            player2_notify_dpi_changed,
            player2_set_video_visible,
            player2_debug_log,
            player2_get_state,
            player2_list_external_subtitle_files,
            player2_test_ipc_osd,
            player2_test_toggle_pause,
            player2_recover,
            player2_recover_no_config,
            player2_get_last_mpv_exit_report,
            player2_open_detached_no_wid,
            player2_set_embedded_safe_mode,
            player2_open_detached,
            taskbar_set_playing,
            taskbar_set_progress,
            playback_pol_load_episode_context,
            playback_pol_get_snapshot,
            playback_pol_resume_hints_for_key,
            playback_pol_set_next_autoplay,
            playback_pol_cancel_next_countdown,
            playback_pol_show_next_countdown,
            playback_pol_tick_next_countdown,
            playback_pol_persist_progress,
            playback_pol_set_final_position,
            playback_pol_set_extension_thumbnails,
            playback_pol_set_subtitle_pick,
            playback_pol_get_subtitle_pick,
            playback_pol_set_extension_skip_intro,
            get_subtitle_tracks,
            extract_subtitle,
            translate_srt_to_arabic,
            generate_arabic_subtitle,
            player3_open,
            player2_libmpv_open,
            player2_libmpv_send,
            player2_libmpv_set_bounds,
            player2_libmpv_close,
            check_hdr_capability,
            thumb_note_current,
            thumb_note_next,
            file_prewarm,
            device_thumbs_prewarm,
            player::cursor_refresh::player_refresh_cursor,
            thumb_at_quick,
            thumb_at,
            thumb_poster,
            clear_thumb_posters,
            player2_export_screenshot,
            player2_export_clip,
            playlist_window_open,
            playlist_window_close,
            playlist_window_resync,
            remote_open,
            remote_play_pause,
            remote_seek,
            remote_close,
            browse_open,
            browse_navigate,
            browse_resize,
            browse_close,
            browse_get_detected_media,
            browse_set_ad_block_enabled,
            browse_get_ad_block_stats,
            cinemas::vox::cinemas_fetch_vox,
            cinemas::premiere::cinemas_fetch_premiere,
            cinemas::premiere::cinemas_premiere_showtimes,
            stream_player_open,
            stream_player_navigate,
            stream_player_resize,
            stream_player_close,
            torrent_stream::torrent_stream_start,
            torrent_stream::torrent_stream_status,
            torrent_stream::torrent_stream_stop,
        ])
        .register_uri_scheme_protocol("pitflix-browse", handle_download_protocol)
        .register_uri_scheme_protocol("pitflix-cinemas", cinemas::handle_cinemas_protocol)
        // Must be the first plugin registered (Tauri requirement) so it can intercept a
        // second launch before anything else runs. Explorer "Open with Pitflix" on a file
        // while the app is already running re-invokes the exe with the path as an arg;
        // this callback fires in the FIRST (already-running) instance with that arg — the
        // second process just exits. We forward the resolved path to the frontend and
        // bring the existing window to the foreground instead of opening a new one.
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            append_player_debug_log(
                Some(app),
                &format!("[open-with] single-instance relaunch argv={argv:?}"),
            );
            let focus_main_window = |app: &tauri::AppHandle| {
                if let Some(window) = app.get_webview_window("main") {
                    let _ = window.unminimize();
                    let _ = window.show();
                    let _ = window.set_focus();
                }
            };
            if let Some(path) = extract_video_path_from_args(&argv) {
                append_player_debug_log(Some(app), &format!("[open-with] emitting open-file-path path={path}"));
                let _ = app.emit_to("main", "open-file-path", path);
                focus_main_window(app);
                return;
            }
            if let Some(payload) = extract_folder_action_from_args(&argv) {
                append_player_debug_log(
                    Some(app),
                    &format!("[folder-action] emitting folder-action path={}", payload.path),
                );
                let _ = app.emit_to("main", "folder-action", payload);
                focus_main_window(app);
            }
        }))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_process::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_notification::init())
        .plugin(
            tauri_plugin_autostart::Builder::new()
                .app_name("Pitflix")
                .build(),
        )
        // Disable WebView2's native context menu only — do NOT set Flags::CONTEXT_MENU,
        // which injects JS that preventDefault()s every contextmenu event and breaks the
        // embedded player's custom right-click (show controls) handlers.
        .plugin(
            tauri_plugin_prevent_default::Builder::new()
                .with_flags(tauri_plugin_prevent_default::Flags::empty())
                .platform(
                    tauri_plugin_prevent_default::PlatformOptions::new()
                        .default_context_menus(false),
                )
                .build(),
        )
        .setup(|app| {
            // Explorer "Open with Pitflix" when no instance is running yet: the file path
            // arrives as a launch arg on this very first process. The single-instance plugin
            // above only covers the ALREADY-running case (it can't fire on cold start — there's
            // no earlier instance to intercept into). Stash it for the frontend to pull once
            // mounted (see `take_pending_open_file_path`); emitting the event here would race
            // the frontend's listener registration, since the webview hasn't loaded yet.
            let cold_start_args: Vec<String> = std::env::args().collect();
            let cold_start_path = extract_video_path_from_args(&cold_start_args);
            append_player_debug_log(
                Some(app.handle()),
                &format!(
                    "[open-with] cold-start argv={cold_start_args:?} extracted={cold_start_path:?}"
                ),
            );
            app.manage(PendingOpenFile(Mutex::new(cold_start_path)));
            // Load the 118 MB libmpv in the background so the first Play doesn't pay for it.
            #[cfg(windows)]
            player::libmpv_session::prewarm_libmpv(app.handle().clone());
            let cold_start_folder_action = extract_folder_action_from_args(&cold_start_args);
            append_player_debug_log(
                Some(app.handle()),
                &format!(
                    "[folder-action] cold-start extracted={:?}",
                    cold_start_folder_action.as_ref().map(|p| &p.path)
                ),
            );
            app.manage(PendingFolderAction(Mutex::new(cold_start_folder_action)));
            // Fallback for the hidden-at-start main window: if the page never reports in (WebView2
            // hiccup, script error), show the window anyway so the app is never invisible.
            {
                let app_for_show = app.handle().clone();
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_millis(2500));
                    show_main_window_once(&app_for_show);
                });
            }
            cleanup_broken_autostart_registry_entries();
            spawn_dotnet_log_tails();
            let mut child: Option<Child> = None;
            if skip_bundled_api() {
                log_to_sidecar_file("Pitflix: PITFLIX_SKIP_BUNDLED_API=true, not starting bundled API.");
            }
            else if api_port_open(Duration::from_millis(150)) {
                log_to_sidecar_file(
                    "Pitflix: a Pitflix API already answers on 127.0.0.1:5280; using it instead of the bundled sidecar.",
                );
            }
            else {
                log_to_sidecar_file("Pitflix: skip_bundled_api=false, attempting start bundled API.");
                log_to_sidecar_file("Pitflix: attempting to start bundled API sidecar...");
                if let Some(exe) = find_sidecar_exe(app) {
                    match spawn_api_process(&exe) {
                        Ok(c) => {
                            log_to_sidecar_file(&format!("Pitflix: sidecar spawned. child started."));
                            // Readiness polling (up to 20s) used to run right here, blocking
                            // setup() — which keeps the window from painting/responding until
                            // the .NET API finishes its own cold start (host startup + sequential
                            // migration checks). Move it off the setup thread: the frontend's own
                            // getSettings() polling + loading spinner (App.tsx) already covers
                            // waiting for the API to come up, so the window can show immediately.
                            let handle_for_supervisor = app.handle().clone();
                            let exe_for_supervisor = exe.clone();
                            std::thread::spawn(move || supervise_api_startup(handle_for_supervisor, exe_for_supervisor));
                            child = Some(c);
                        }
                        Err(e) => {
                            log_to_sidecar_file(&format!("Pitflix: failed to start bundled API: {e}"));
                        }
                    }
                }
                else {
                    log_to_sidecar_file("Pitflix: did NOT find bundled sidecar exe.");
                }
            }
            app.manage(ApiChild(Mutex::new(child)));
            app.manage(BrowseWebviewState::default());
            app.manage(NetworkState::default());
            app.manage(cinemas::CinemaScrapeState::default());
            app.manage(StreamPlayerWebviewState::default());
            app.manage(playback_orchestrator::PlaybackOrchestratorState::default());
            if let Ok(mut pol) = app.state::<playback_orchestrator::PlaybackOrchestratorState>().0.lock() {
                pol.set_app_paths(app.handle());
            }
            app.manage(PlayerHostState(Mutex::new(Some(PlayerHost::new(app.handle().clone())))));
            #[cfg(windows)]
            app.manage(LibMpvHostState::default());
            #[cfg(windows)]
            app.manage(PlaylistWindowState::default());
            #[cfg(windows)]
            install_main_window_follower(app.handle());
            #[cfg(windows)]
            if let Some(main) = app.get_webview_window("main") {
                if let Ok(hwnd) = main.hwnd() {
                    // ThumbBarAddButtons silently no-ops if the shell hasn't
                    // associated a taskbar button with this HWND yet (i.e.
                    // called before the window is actually shown) — it
                    // returns S_OK but nothing ever renders. Poll for
                    // visibility instead of calling this at setup() time.
                    let app_for_taskbar = app.handle().clone();
                    let hwnd_raw = hwnd.0 as isize;
                    // Wait off the main thread (visibility polling only), then
                    // hop back onto it to actually call the Win32/COM taskbar
                    // APIs — ITaskbarList3/GDI calls need to run on the same
                    // thread that owns the window (STA), same as everywhere
                    // else in this codebase that touches its HWND. HWND isn't
                    // Send, so it's carried across threads as a raw isize and
                    // reconstructed on the main thread.
                    std::thread::spawn(move || {
                        for _ in 0..50 {
                            if main.is_visible().unwrap_or(false) {
                                break;
                            }
                            std::thread::sleep(std::time::Duration::from_millis(100));
                        }
                        let app_for_install = app_for_taskbar.clone();
                        let _ = app_for_taskbar.run_on_main_thread(move || {
                            let hwnd = windows::Win32::Foundation::HWND(hwnd_raw as *mut _);
                            player::taskbar_thumb_buttons::install(app_for_install, hwnd);
                        });
                    });
                }
            }

            let exe_path = std::env::current_exe()
                .map(|p| p.to_string_lossy().to_string())
                .unwrap_or_else(|e| format!("unknown ({e})"));
            let version = app.package_info().version.to_string();
            append_player_debug_log(
                Some(app.handle()),
                &format!(
                    "[pitflix-build] version={PITFLIX_BUILD_MARKER} app_version={version} exe={exe_path}"
                ),
            );
            append_player_debug_log(
                Some(app.handle()),
                "[playback-mode] normal_open=DETACHED",
            );

            // Frameless windows (`decorations: false`) often show a generic taskbar/Dock icon unless
            // the window icon is set explicitly. On Windows, prefer the `.ico` used for the exe.
            if let Some(window) = app.get_webview_window("main") {
                #[cfg(windows)]
                const WIN_ICON: &[u8] = include_bytes!("../icons/icon.ico");
                #[cfg(not(windows))]
                const WIN_ICON: &[u8] = include_bytes!("../icons/128x128.png");
                if let Ok(icon) = Image::from_bytes(WIN_ICON) {
                    let _ = window.set_icon(icon);
                }
            }

            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app_handle, event| {
        if matches!(event, RunEvent::Exit) {
            torrent_stream::stop();
            app_handle.state::<ApiChild>().shutdown();
            if let Ok(mut g) = app_handle.state::<PlayerHostState>().0.lock() {
                if let Some(host) = g.take() {
                    host.close();
                }
            }
            playback_orchestrator::notify_session_closed(&app_handle);
        }
    });
}

#[cfg(test)]
mod api_port_tests {
    use super::*;

    /// A port another program is using (listening, or as the source port of a connection) must be
    /// seen as unavailable, and a different free port must be found instead.
    #[test]
    fn taken_port_is_detected_and_a_free_fallback_is_found() {
        let held = std::net::TcpListener::bind(("127.0.0.1", 0)).expect("bind a test port");
        let taken = held.local_addr().unwrap().port();

        assert!(!can_bind_loopback(taken), "a held port must not look free");

        let fallback = find_fallback_port(taken);
        assert_ne!(fallback, taken);
        assert!(can_bind_loopback(fallback), "the fallback port must actually be free");
        drop(held);
    }

    #[test]
    fn port_answers_only_when_something_listens() {
        let held = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = held.local_addr().unwrap().port();
        assert!(port_answers(port, Duration::from_millis(300)));
        drop(held);
        assert!(!port_answers(port, Duration::from_millis(150)));
    }
}
