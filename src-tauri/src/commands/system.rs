use std::ffi::OsStr;
use std::process::Command;

use serde::Serialize;

use crate::commands::sinth::which;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct NodeInfo {
    pub available: bool,
    pub version: Option<String>,
    pub path: Option<String>,
    /// True when Sinth IDE can install Node.js itself with the system's package manager.
    pub can_install: bool,
}

/// A command that never opens a console window of its own.
pub fn quiet(program: impl AsRef<OsStr>) -> Command {
    #[allow(unused_mut)]
    let mut cmd = Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    cmd
}

/// Adds the entries of `latest` that `current` lacks, so tools installed while the IDE runs are found.
#[cfg(any(windows, test))]
fn merge_paths(current: &str, latest: &[String], separator: char) -> String {
    let key = |p: &str| p.trim_end_matches(['\\', '/']).to_lowercase();
    let mut entries: Vec<String> = current.split(separator).filter(|p| !p.is_empty()).map(str::to_string).collect();
    for entry in latest.iter().flat_map(|p| p.split(separator)).filter(|p| !p.is_empty()) {
        if !entries.iter().any(|e| key(e) == key(entry)) {
            entries.push(entry.to_string());
        }
    }
    entries.join(&separator.to_string())
}

#[cfg(windows)]
fn expand_variables(value: &str) -> String {
    let mut out = String::new();
    let mut rest = value;
    while let Some(start) = rest.find('%') {
        let Some(len) = rest[start + 1..].find('%') else { break };
        let name = &rest[start + 1..start + 1 + len];
        out.push_str(&rest[..start]);
        match std::env::var(name) {
            Ok(v) if !name.is_empty() => out.push_str(&v),
            _ => out.push_str(&rest[start..start + len + 2]),
        }
        rest = &rest[start + len + 2..];
    }
    out + rest
}

#[cfg(windows)]
pub fn refresh_path() {
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
    use winreg::RegKey;
    let latest: Vec<String> = [
        (HKEY_LOCAL_MACHINE, r"SYSTEM\CurrentControlSet\Control\Session Manager\Environment"),
        (HKEY_CURRENT_USER, "Environment"),
    ]
    .into_iter()
    .filter_map(|(root, key)| RegKey::predef(root).open_subkey(key).ok()?.get_value::<String, _>("Path").ok())
    .map(|p| expand_variables(&p))
    .collect();
    let current = std::env::var("PATH").unwrap_or_default();
    std::env::set_var("PATH", merge_paths(&current, &latest, ';'));
}

#[cfg(unix)]
pub fn refresh_path() {
    crate::inherit_login_shell_path();
}

fn node_info() -> NodeInfo {
    let path = which("node");
    let version = path
        .as_ref()
        .and_then(|p| quiet(p).arg("--version").output().ok())
        .filter(|out| out.status.success())
        .map(|out| String::from_utf8_lossy(&out.stdout).trim().to_string());
    NodeInfo {
        available: version.is_some(),
        version,
        path: path.map(|p| p.to_string_lossy().into_owned()),
        can_install: cfg!(windows) && which("winget").is_some(),
    }
}

async fn blocking<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work).await.map_err(|e| format!("join: {e}"))
}

#[tauri::command]
pub async fn check_node_runtime(refresh: Option<bool>) -> Result<NodeInfo, String> {
    blocking(move || {
        if refresh.unwrap_or(false) {
            refresh_path();
        }
        node_info()
    })
    .await
}

/// The last line of a command's output that says something, without progress bars.
pub fn last_message(bytes: &[u8]) -> Option<String> {
    let text = String::from_utf8_lossy(bytes).into_owned();
    text.split(['\r', '\n'])
        .rev()
        .map(str::trim)
        .find(|l| l.chars().filter(|c| c.is_alphabetic()).count() > 3)
        .map(str::to_string)
}

#[tauri::command]
pub async fn install_node() -> Result<NodeInfo, String> {
    blocking(|| {
        let winget = which("winget").filter(|_| cfg!(windows)).ok_or("Download Node.js from nodejs.org instead.")?;
        let out = quiet(winget)
            .args(["install", "--id", "OpenJS.NodeJS.LTS", "--exact", "--source", "winget", "--silent", "--disable-interactivity"])
            .output()
            .map_err(|e| format!("Could not start the installer: {e}"))?;
        refresh_path();
        let info = node_info();
        if info.available || out.status.success() {
            return Ok(info);
        }
        Err(last_message(&out.stdout).or_else(|| last_message(&out.stderr)).unwrap_or_else(|| "The installer stopped without a reason.".into()))
    })
    .await?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn adds_only_new_path_entries() {
        let latest = [r"C:\Windows;C:\Program Files\nodejs\".to_string(), r"c:\windows\;C:\Users\me\bin".to_string()];
        assert_eq!(merge_paths(r"C:\Windows;D:\tools", &latest, ';'), r"C:\Windows;D:\tools;C:\Program Files\nodejs\;C:\Users\me\bin");
        assert_eq!(merge_paths("", &[], ';'), "");
    }

    #[cfg(windows)]
    #[test]
    fn expands_variables_in_path_entries() {
        let root = std::env::var("SystemRoot").unwrap();
        assert_eq!(expand_variables(r"%SystemRoot%\system32;%SINTH_NOT_SET%;100%"), format!(r"{root}\system32;%SINTH_NOT_SET%;100%"));
    }

    #[test]
    fn finds_the_last_meaningful_line() {
        assert_eq!(last_message("Downloading\r\n  ██████  100%\r\nNo package found\r\n\r\n".as_bytes()).as_deref(), Some("No package found"));
        assert_eq!(last_message(b"  \n"), None);
    }
}
