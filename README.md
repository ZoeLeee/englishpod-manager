# EnglishPod Manager

EnglishPod Manager 是一个基于 Tauri、React 和 Rust 的 Windows 桌面应用，用于整理本地 EnglishPod 学习资料。应用会扫描指定目录中的课程音频、视频和 PDF，并提供课程搜索、分类筛选、学习状态与收藏管理。

## 功能

- 扫描课程目录并读取音频元数据，按课程整理音轨和 PDF。
- 浏览独立音视频与 PDF 文件，并按关键词搜索、按难度筛选。
- 标记已学课程、收藏课程，并记录最近播放的课程。
- 使用 WorkAudioBook 播放音视频，使用系统默认应用打开 PDF。
- 在文件资源管理器中定位文件。
- 缓存扫描结果，并在应用设置中更换资源目录和播放器路径。

## 环境要求

- Windows
- Node.js 和 pnpm
- Rust 工具链
- Tauri 所需的 Windows C++ 构建工具和 WebView2 Runtime
- WorkAudioBook（需要从应用内播放音视频时）

## 开发

安装前端依赖：

```powershell
pnpm install
```

启动桌面开发版本：

```powershell
pnpm tauri dev
```

仅构建前端：

```powershell
pnpm build
```

构建 Windows 桌面安装包：

```powershell
pnpm tauri build
```

## 首次使用

首次启动后，打开“设置”并选择 EnglishPod 资源根目录，以及 WorkAudioBook 的 `.lnk` 快捷方式或 `.exe` 文件。保存设置后应用会重新扫描资源目录。

应用在目录中查找音频、视频和 PDF。支持的音频格式包括 MP3、M4A、WAV、FLAC、OGG、AAC 和 WMA；支持的视频格式包括 MP4、MKV、AVI、MOV、WebM、WMV、FLV 和 M4V。

课程音频文件名应符合 `EnglishPod_[可选字母]课程编号类型` 的格式，例如 `EnglishPod_001pb.mp3`、`EnglishPod_001dg.mp3` 和 `EnglishPod_001rv.mp3`。课程 PDF 可使用 `EnglishPod_001.pdf` 格式。无法匹配到课程编号的媒体和 PDF 会作为独立文件显示。

## 技术栈

- 前端：React、TypeScript、Vite、Tailwind CSS
- 桌面及本地能力：Tauri 2、Rust
- 包管理器：pnpm
