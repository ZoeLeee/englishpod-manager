use std::path::Path;
use std::process::Command;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[cfg(target_os = "windows")]
fn hidden_command(program: &str) -> Command {
    let mut cmd = Command::new(program);
    cmd.creation_flags(CREATE_NO_WINDOW);
    cmd
}

pub fn play_media_default(media_path: &str) -> Result<String, String> {
    open_with_default_app(media_path)?;
    Ok("已使用系统默认播放器打开".to_string())
}

pub fn open_with_default_app(file_path: &str) -> Result<(), String> {
    let p = Path::new(file_path);
    if !p.exists() {
        return Err(format!("文件不存在: {}", file_path));
    }

    #[cfg(target_os = "windows")]
    {
        let escaped = file_path.replace('\'', "''");
        let ps_cmd = format!("Start-Process -FilePath '{}'", escaped);
        hidden_command("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", &ps_cmd])
            .spawn()
            .map_err(|e| format!("打开文件失败: {}", e))?;
    }

    #[cfg(target_os = "macos")]
    {
        Command::new("open")
            .arg(file_path)
            .spawn()
            .map_err(|e| format!("打开文件失败: {}", e))?;
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        Command::new("xdg-open")
            .arg(file_path)
            .spawn()
            .map_err(|e| format!("打开文件失败: {}", e))?;
    }

    Ok(())
}

#[cfg(target_os = "windows")]
fn format_explorer_select_arg(file_path: &str) -> String {
    let normalized = file_path.replace('/', "\\");
    format!("/select,\"{}\"", normalized)
}

pub fn reveal_in_explorer(file_path: &str) -> Result<(), String> {
    let p = Path::new(file_path);
    if !p.exists() {
        return Err(format!("路径不存在: {}", file_path));
    }

    #[cfg(target_os = "windows")]
    {
        let normalized = file_path.replace('/', "\\");
        if p.is_dir() {
            Command::new("explorer")
                .arg(&normalized)
                .spawn()
                .map_err(|e| format!("打开文件夹失败: {}", e))?;
        } else {
            // explorer.exe fails to parse "/select,C:\path with spaces" as a single quoted arg;
            // raw_arg passes /select,"C:\path with spaces" in the exact format Explorer expects.
            Command::new("explorer")
                .raw_arg(format_explorer_select_arg(&normalized))
                .spawn()
                .map_err(|e| format!("定位文件失败: {}", e))?;
        }
    }

    #[cfg(target_os = "macos")]
    {
        if p.is_dir() {
            Command::new("open")
                .arg(file_path)
                .spawn()
                .map_err(|e| format!("打开文件夹失败: {}", e))?;
        } else {
            Command::new("open")
                .arg("-R")
                .arg(file_path)
                .spawn()
                .map_err(|e| format!("在 Finder 中定位失败: {}", e))?;
        }
    }

    #[cfg(all(unix, not(target_os = "macos")))]
    {
        let target = if p.is_dir() {
            p
        } else {
            p.parent().unwrap_or(p)
        };
        Command::new("xdg-open")
            .arg(target)
            .spawn()
            .map_err(|e| format!("打开目录失败: {}", e))?;
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[cfg(target_os = "windows")]
    #[test]
    fn explorer_select_arg_quotes_only_path() {
        let arg = format_explorer_select_arg(
            r"H:\Learn\EnglishPod\01、Englishpod博客 001~030\001-030\0001\englishpod_B0001pb.mp3",
        );
        assert_eq!(
            arg,
            r#"/select,"H:\Learn\EnglishPod\01、Englishpod博客 001~030\001-030\0001\englishpod_B0001pb.mp3""#
        );
    }
}
