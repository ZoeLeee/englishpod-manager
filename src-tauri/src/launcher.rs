use std::path::{Path, PathBuf};
use std::process::Command;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone)]
pub struct ResolvedPlayer {
    pub exe_path: Option<PathBuf>,
    pub working_dir: Option<PathBuf>,
}

fn hidden_command(program: &str) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    cmd
}

/// Resolves a `.lnk` Windows shortcut (including MSI advertised shortcuts whose `TargetPath`
/// points into `AppData\Roaming\Microsoft\Installer`) to the real `.exe` and `WorkingDirectory`.
pub fn resolve_player_path(player_path: &str) -> Result<ResolvedPlayer, String> {
    let p = PathBuf::from(player_path.trim());
    if !p.exists() {
        return Err(format!("播放器路径不存在: {}", player_path));
    }

    let ext = p
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();

    if ext == "exe" {
        return Ok(ResolvedPlayer {
            working_dir: p.parent().map(|d| d.to_path_buf()),
            exe_path: Some(p),
        });
    }

    if ext != "lnk" {
        return Ok(ResolvedPlayer {
            exe_path: None,
            working_dir: p.parent().map(|d| d.to_path_buf()),
        });
    }

    let escaped = player_path.replace('\'', "''");
    let ps_script = format!(
        "$s = (New-Object -ComObject WScript.Shell).CreateShortcut('{}'); \
         Write-Output $s.TargetPath; \
         Write-Output $s.WorkingDirectory",
        escaped
    );

    let output = hidden_command("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", &ps_script])
        .output()
        .map_err(|e| format!("解析快捷方式失败: {}", e))?;

    if !output.status.success() {
        return Ok(ResolvedPlayer {
            exe_path: None,
            working_dir: None,
        });
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let mut lines = stdout.lines();
    let target_raw = lines.next().unwrap_or("").trim().to_string();
    let workdir_raw = lines.next().unwrap_or("").trim().to_string();

    let working_dir = if !workdir_raw.is_empty() && Path::new(&workdir_raw).is_dir() {
        Some(PathBuf::from(&workdir_raw))
    } else {
        None
    };

    let target_path = if !target_raw.is_empty() {
        Some(PathBuf::from(&target_raw))
    } else {
        None
    };

    // Detect MSI advertised shortcut stub (e.g. AppData\Roaming\Microsoft\Installer\...\_XXXX.exe)
    let is_msi_stub = target_path
        .as_ref()
        .map(|tp| {
            let s = tp.to_string_lossy().to_lowercase();
            let fname = tp
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_default();
            s.contains("\\microsoft\\installer\\") || fname.starts_with('_') || !tp.exists()
        })
        .unwrap_or(true);

    if !is_msi_stub {
        if let Some(tp) = target_path {
            return Ok(ResolvedPlayer {
                exe_path: Some(tp),
                working_dir,
            });
        }
    }

    // Fallback: look inside WorkingDirectory for `<shortcut_stem>.exe` or first `.exe`
    if let Some(ref wd) = working_dir {
        if let Some(stem) = p.file_stem() {
            let candidate = wd.join(format!("{}.exe", stem.to_string_lossy()));
            if candidate.exists() {
                return Ok(ResolvedPlayer {
                    exe_path: Some(candidate),
                    working_dir,
                });
            }
        }
        if let Ok(entries) = std::fs::read_dir(wd) {
            for entry in entries.flatten() {
                let ep = entry.path();
                if ep
                    .extension()
                    .map(|e| e.to_string_lossy().eq_ignore_ascii_case("exe"))
                    .unwrap_or(false)
                {
                    return Ok(ResolvedPlayer {
                        exe_path: Some(ep),
                        working_dir,
                    });
                }
            }
        }
    }

    Ok(ResolvedPlayer {
        exe_path: None,
        working_dir,
    })
}

pub fn play_media_with_player(media_path: &str, player_path: &str) -> Result<String, String> {
    let media = Path::new(media_path);
    if !media.exists() {
        return Err(format!("音视频文件不存在: {}", media_path));
    }

    let resolved = resolve_player_path(player_path)?;

    if let Some(exe) = resolved.exe_path {
        let mut cmd = Command::new(&exe);
        cmd.arg(media_path);
        if let Some(wd) = resolved.working_dir {
            cmd.current_dir(wd);
        }
        cmd.spawn()
            .map_err(|e| format!("启动播放器失败 ({}): {}", exe.display(), e))?;
        return Ok(format!("已使用 {} 打开", exe.display()));
    }

    // Fallback: launch via ShellExecute / cmd start on the .lnk directly
    let escaped_player = player_path.replace('\'', "''");
    let escaped_media = media_path.replace('\'', "''");
    let ps_cmd = format!(
        "Start-Process -FilePath '{}' -ArgumentList '\"{}\"'",
        escaped_player, escaped_media
    );
    hidden_command("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", &ps_cmd])
        .spawn()
        .map_err(|e| format!("通过快捷方式启动失败: {}", e))?;

    Ok(format!("已通过快捷方式 {} 启动", player_path))
}

pub fn open_with_default_app(file_path: &str) -> Result<(), String> {
    let p = Path::new(file_path);
    if !p.exists() {
        return Err(format!("文件不存在: {}", file_path));
    }

    let escaped = file_path.replace('\'', "''");
    let ps_cmd = format!("Start-Process -FilePath '{}'", escaped);
    hidden_command("powershell")
        .args(["-NoProfile", "-NonInteractive", "-Command", &ps_cmd])
        .spawn()
        .map_err(|e| format!("打开文件失败: {}", e))?;

    Ok(())
}

pub fn reveal_in_explorer(file_path: &str) -> Result<(), String> {
    let p = Path::new(file_path);
    if !p.exists() {
        return Err(format!("路径不存在: {}", file_path));
    }

    if p.is_dir() {
        Command::new("explorer")
            .arg(file_path)
            .spawn()
            .map_err(|e| format!("打开文件夹失败: {}", e))?;
    } else {
        Command::new("explorer")
            .arg(format!("/select,{}", file_path))
            .spawn()
            .map_err(|e| format!("定位文件失败: {}", e))?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolve_workaudiobook_shortcut() {
        let lnk = r"C:\Users\lizhou\Desktop\WorkAudioBook.lnk";
        if !Path::new(lnk).exists() {
            return;
        }
        let resolved = resolve_player_path(lnk).expect("resolve shortcut should succeed");
        println!("Resolved WorkAudioBook: {:?}", resolved.exe_path);
        let exe = resolved.exe_path.expect("should resolve to WorkAudioBook.exe");
        assert!(exe.exists());
        assert!(exe
            .file_name()
            .unwrap()
            .to_string_lossy()
            .eq_ignore_ascii_case("WorkAudioBook.exe"));
    }
}
