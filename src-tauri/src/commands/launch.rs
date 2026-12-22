use std::path::{Path, PathBuf};
use std::sync::Mutex;

use tauri::{AppHandle, Emitter, Manager, State};

const OPEN_EVENT: &str = "open-paths";

/// Paths handed to the app by the operating system before the window was ready to open them.
#[derive(Default)]
pub struct LaunchPaths {
    queue: Mutex<Vec<String>>,
}

/// Absolute paths of the files and folders in a command line; flags and missing paths are ignored.
pub fn paths_from_args<I: IntoIterator<Item = String>>(args: I, cwd: &Path) -> Vec<String> {
    args.into_iter()
        .skip(1)
        .filter(|a| !a.is_empty() && !a.starts_with('-'))
        .map(|a| {
            let p = PathBuf::from(a);
            if p.is_absolute() {
                p
            } else {
                cwd.join(p)
            }
        })
        .filter_map(|p| p.canonicalize().ok())
        .map(|p| super::fs::strip_verbatim(&p.to_string_lossy()))
        .collect()
}

pub fn request_open(app: &AppHandle, paths: Vec<String>) {
    if !paths.is_empty() {
        if let Ok(mut queue) = app.state::<LaunchPaths>().queue.lock() {
            queue.extend(paths);
        }
        let _ = app.emit(OPEN_EVENT, ());
    }
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// Hands over the queued paths once, so a file is never opened twice.
#[tauri::command]
pub async fn take_launch_paths(state: State<'_, LaunchPaths>) -> Result<Vec<String>, String> {
    let mut queue = state.queue.lock().map_err(|e| format!("lock: {e}"))?;
    Ok(std::mem::take(&mut *queue))
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenTarget {
    is_directory: bool,
    folder: Option<String>,
}

fn project_root(file: &Path) -> Option<PathBuf> {
    let parent = file.parent()?;
    parent
        .ancestors()
        .find(|d| d.join("sinth.config.json").is_file())
        .or_else(|| parent.ancestors().find(|d| d.join("package.json").is_file()))
        .or(Some(parent))
        .map(Path::to_path_buf)
}

/// Tells the window whether a path is a folder, or which project folder a file belongs to.
#[tauri::command]
pub async fn describe_path(path: String) -> Result<OpenTarget, String> {
    let p = PathBuf::from(&path);
    let meta = std::fs::metadata(&p).map_err(|e| format!("{path}: {e}"))?;
    if meta.is_dir() {
        return Ok(OpenTarget { is_directory: true, folder: Some(path) });
    }
    Ok(OpenTarget { is_directory: false, folder: project_root(&p).map(|r| r.to_string_lossy().into_owned()) })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("sinth-ide-launch-{name}-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("pages")).unwrap();
        std::fs::write(dir.join("pages/index.sinth"), "").unwrap();
        dir
    }

    #[test]
    fn keeps_existing_paths_and_drops_flags() {
        let dir = temp("args");
        let args = ["sinth-ide", "--flag", "pages/index.sinth", "missing.sinth"].map(String::from);
        let found = paths_from_args(args, &dir);
        assert_eq!(found.len(), 1);
        assert!(found[0].ends_with("index.sinth"));
        assert!(!found[0].starts_with(r"\\?\"));
        std::fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn finds_the_project_of_a_file() {
        let dir = temp("root");
        std::fs::write(dir.join("sinth.config.json"), "{}").unwrap();
        assert_eq!(project_root(&dir.join("pages/index.sinth")).unwrap(), dir);
        std::fs::remove_dir_all(&dir).ok();
    }
}
