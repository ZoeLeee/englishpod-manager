use std::path::Path;
use std::process::Command;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn hidden_command(program: &str) -> Command {
    let mut cmd = Command::new(program);
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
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
