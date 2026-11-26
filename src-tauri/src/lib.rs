use base64::Engine as _;
use serde::Serialize;
use std::fs;
use std::io::{BufRead, BufReader, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, RunEvent, State};

struct EngineState {
    port: u16,
    child: Mutex<Option<Child>>,
    engine_dir: PathBuf,
    sidecar_exe: Option<PathBuf>,
}

#[derive(Serialize)]
struct RecoveryEntry {
    project_id: String,
    path: String,
    updated_ms: u64,
}

fn find_free_port() -> u16 {
    TcpListener::bind("127.0.0.1:0")
        .and_then(|listener| listener.local_addr())
        .map(|addr| addr.port())
        .unwrap_or(8765)
}

fn resolve_sidecar_exe(app: &AppHandle) -> Option<PathBuf> {
    let sidecar_name = if cfg!(target_os = "windows") {
        "graphora-engine.exe"
    } else {
        "graphora-engine"
    };
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let direct = dir.join(sidecar_name);
            if direct.is_file() {
                return Some(direct);
            }
        }
    }
    if let Ok(resource_dir) = app.path().resource_dir() {
        for candidate in [
            resource_dir.join(sidecar_name),
            resource_dir.join("sidecar").join(sidecar_name),
        ] {
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

fn resolve_engine_dir(app: &AppHandle) -> PathBuf {
    if let Ok(resource_dir) = app.path().resource_dir() {
        for candidate in [
            resource_dir.join("engine"),
            resource_dir.join("_up_").join("engine"),
        ] {
            if candidate.join("graphora_engine").exists() {
                return candidate;
            }
        }
    }
    if let Ok(exe) = std::env::current_exe() {
        for anc in exe.ancestors().take(6) {
            let candidate = anc.join("engine");
            if candidate.join("graphora_engine").exists() {
                return candidate;
            }
        }
    }
    let cwd_engine = PathBuf::from("engine");
    if cwd_engine.exists() {
        return cwd_engine;
    }
    PathBuf::from("../engine")
}

fn find_executable_in_path(names: &[&str]) -> Option<PathBuf> {
    let path_var = std::env::var_os("PATH")?;
    for dir in std::env::split_paths(&path_var) {
        for name in names {
            let candidate = dir.join(name);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    None
}

fn resolve_python_bin() -> PathBuf {
    if let Some(explicit) = std::env::var_os("GRAPHORA_PYTHON").filter(|v| !v.is_empty()) {
        return PathBuf::from(explicit);
    }
    #[cfg(target_os = "windows")]
    {
        if let Some(found) = find_executable_in_path(&["python.exe", "python3.exe"]) {
            return found;
        }
        PathBuf::from("python")
    }
    #[cfg(not(target_os = "windows"))]
    {
        if let Some(found) = find_executable_in_path(&["python3", "python"]) {
            return found;
        }
        for fallback in [
            "/opt/homebrew/bin/python3",
            "/usr/local/bin/python3",
            "/Library/Frameworks/Python.framework/Versions/Current/bin/python3",
            "/usr/bin/python3",
        ] {
            let path = PathBuf::from(fallback);
            if path.is_file() {
                return path;
            }
        }
        PathBuf::from("python3")
    }
}

fn build_engine_command(sidecar_exe: Option<&Path>, engine_dir: &Path, args: &[&str]) -> Command {
    let mut cmd = if let Some(sidecar) = sidecar_exe {
        let mut proc_cmd = Command::new(sidecar);
        proc_cmd.args(args);
        proc_cmd
    } else {
        let mut proc_cmd = Command::new(resolve_python_bin());
        proc_cmd
            .arg("-B")
            .arg("-m")
            .arg("graphora_engine.server")
            .args(args)
            .env("PYTHONPATH", engine_dir)
            .env("PYTHONDONTWRITEBYTECODE", "1");
        proc_cmd
    };

    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x08000000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }

    cmd
}

fn spawn_engine_server(sidecar_exe: Option<&Path>, engine_dir: &Path, port: u16) -> Option<Child> {
    let port_str = port.to_string();
    let mut cmd = build_engine_command(sidecar_exe, engine_dir, &["--port", &port_str]);
    cmd.stdout(Stdio::null()).stderr(Stdio::null());
    cmd.spawn().ok()
}

fn recovery_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let base = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("Unable to resolve app data directory: {e}"))?;
    let dir = base.join("recovery");
    fs::create_dir_all(&dir).map_err(|e| format!("Failed creating recovery dir: {e}"))?;
    Ok(dir)
}

#[tauri::command]
fn get_engine_port(state: State<EngineState>) -> u16 {
    state.port
}

#[tauri::command]
fn save_project_file(path: String, contents: String) -> Result<(), String> {
    let target = PathBuf::from(&path);
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed creating directory: {e}"))?;
    }
    let tmp_path = target.with_extension("graphora.tmp");
    fs::write(&tmp_path, contents.as_bytes()).map_err(|e| format!("Failed writing temp file: {e}"))?;
    if target.exists() {
        let backup = target.with_extension("graphora.bak");
        let _ = fs::copy(&target, &backup);
    }
    fs::rename(&tmp_path, &target).map_err(|e| format!("Failed finalizing project save: {e}"))
}

#[tauri::command]
fn load_project_file(path: String) -> Result<String, String> {
    fs::read_to_string(&path).map_err(|e| format!("Failed reading project file '{path}': {e}"))
}

#[tauri::command]
fn write_binary_file(path: String, base64_data: String) -> Result<(), String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(base64_data.as_bytes())
        .map_err(|e| format!("Invalid base64 payload: {e}"))?;
    let target = PathBuf::from(&path);
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent).map_err(|e| format!("Failed creating directory: {e}"))?;
    }
    fs::write(&target, &bytes).map_err(|e| format!("Failed writing file '{path}': {e}"))
}

#[tauri::command]
fn read_file_base64(path: String) -> Result<String, String> {
    let bytes = fs::read(&path).map_err(|e| format!("Failed reading file '{path}': {e}"))?;
    Ok(base64::engine::general_purpose::STANDARD.encode(bytes))
}

#[tauri::command]
fn write_recovery_snapshot(app: AppHandle, project_id: String, contents: String) -> Result<(), String> {
    let dir = recovery_dir(&app)?;
    let safe_id: String = project_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    let target = dir.join(format!("{safe_id}.recovery.json"));
    fs::write(target, contents.as_bytes()).map_err(|e| format!("Autosave failed: {e}"))
}

#[tauri::command]
fn list_recovery_snapshots(app: AppHandle) -> Result<Vec<RecoveryEntry>, String> {
    let dir = recovery_dir(&app)?;
    let mut entries = Vec::new();
    for entry in fs::read_dir(&dir).map_err(|e| format!("Read recovery dir failed: {e}"))? {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
            if let Some(id) = name.strip_suffix(".recovery.json") {
                let updated_ms = entry
                    .metadata()
                    .and_then(|m| m.modified())
                    .ok()
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    .map(|d| d.as_millis() as u64)
                    .unwrap_or(0);
                entries.push(RecoveryEntry {
                    project_id: id.to_string(),
                    path: path.to_string_lossy().to_string(),
                    updated_ms,
                });
            }
        }
    }
    Ok(entries)
}

#[tauri::command]
fn clear_recovery_snapshot(app: AppHandle, project_id: String) -> Result<(), String> {
    let dir = recovery_dir(&app)?;
    let safe_id: String = project_id
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
        .collect();
    let target = dir.join(format!("{safe_id}.recovery.json"));
    if target.exists() {
        fs::remove_file(target).map_err(|e| format!("Failed clearing snapshot: {e}"))?;
    }
    Ok(())
}

#[tauri::command]
fn call_engine_stdio(
    state: State<EngineState>,
    route: String,
    payload_json: String,
) -> Result<String, String> {
    let payload_val: serde_json::Value =
        serde_json::from_str(&payload_json).map_err(|e| format!("Invalid payload JSON: {e}"))?;
    let req = serde_json::json!({
        "id": 1,
        "route": route,
        "payload": payload_val
    });

    let mut cmd = build_engine_command(
        state.sidecar_exe.as_deref(),
        &state.engine_dir,
        &["--stdio"],
    );
    cmd.stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Failed spawning Python scientific kernel: {e}"))?;

    if let Some(mut stdin) = child.stdin.take() {
        let line = format!("{req}\n");
        stdin
            .write_all(line.as_bytes())
            .map_err(|e| format!("Failed writing stdin: {e}"))?;
    }

    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Missing stdout from kernel".to_string())?;
    let mut reader = BufReader::new(stdout);
    let mut resp_line = String::new();
    reader
        .read_line(&mut resp_line)
        .map_err(|e| format!("Failed reading kernel response: {e}"))?;
    let _ = child.wait();
    Ok(resp_line)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let external_port = std::env::var("GRAPHORA_EXTERNAL_KERNEL_PORT")
        .ok()
        .and_then(|raw| raw.trim().parse::<u16>().ok())
        .filter(|&p| p > 0);
    let port = external_port.unwrap_or_else(find_free_port);

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(move |app| {
            let engine_dir = resolve_engine_dir(app.handle());
            let sidecar_exe = resolve_sidecar_exe(app.handle());
            let child = if external_port.is_some() {
                None
            } else {
                spawn_engine_server(sidecar_exe.as_deref(), &engine_dir, port)
            };
            app.manage(EngineState {
                port,
                child: Mutex::new(child),
                engine_dir,
                sidecar_exe,
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_engine_port,
            save_project_file,
            load_project_file,
            write_binary_file,
            read_file_base64,
            write_recovery_snapshot,
            list_recovery_snapshots,
            clear_recovery_snapshot,
            call_engine_stdio
        ])
        .build(tauri::generate_context!())
        .expect("error while building GRAPHORA STUDIO desktop shell");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            if let Some(state) = app_handle.try_state::<EngineState>() {
                if let Ok(mut guard) = state.child.lock() {
                    if let Some(mut child) = guard.take() {
                        let _ = child.kill();
                    }
                }
            }
        }
    });
}
