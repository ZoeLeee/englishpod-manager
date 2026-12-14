# EnglishPod Manager

EnglishPod Manager 是一个基于 Tauri、React 和 Rust 的桌面应用（支持 Windows 和 macOS），用于整理本地 EnglishPod 学习资料。应用会扫描指定目录中的课程音频、视频和 PDF，并提供课程搜索、分类筛选、艾宾浩斯记忆复习、学习状态与收藏管理。

## 功能

- 扫描课程目录并读取音频元数据，按课程整理音轨和 PDF。
- 浏览独立音视频与 PDF 文件，并按关键词搜索、按难度筛选。
- 集成艾宾浩斯记忆法，支持今日待复习视图、未来 7 天日程查看、逾期顺延与复习轮次打卡。
- 使用系统默认播放器播放音视频，使用系统默认应用打开 PDF。
- 在文件资源管理器（Windows）或 Finder（macOS）中定位文件。
- 缓存扫描结果，并在应用设置中更换资源目录与艾宾浩斯节奏。

## 环境要求

- Windows 或 macOS
- Node.js 和 pnpm
- Rust 工具链
- Windows：C++ 构建工具和 WebView2 Runtime；macOS：Xcode Command Line Tools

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

构建桌面安装包（Windows 生成 `.msi` / `.exe`，macOS 生成 `.app` / `.dmg`）：

```powershell
pnpm tauri build
```

## 发布

在干净的工作区运行本地发布脚本，它会同步更新 `package.json`、Tauri 配置和 Rust crate 版本，提交版本变更，并推送当前分支和版本 tag。推送以 `v` 开头的语义化版本 tag 后，GitHub Actions 会自动构建 macOS `.dmg` 和 Windows `.msi` / `.exe` 安装包，并创建 GitHub Release。

```powershell
bash scripts/release.sh 0.2.0
```

也可以根据 `package.json` 中的当前版本自动递增并发布：

```powershell
pnpm major
pnpm minor
pnpm patch
```

例如当前版本为 `0.2.0` 时，三个命令分别发布 `1.0.0`、`0.3.0` 和 `0.2.1`。

本地补传某个版本到 Gitee 时，先在 `.env.local` 中填写 `GITEE_TOKEN`，然后下载该版本的 GitHub Release 附件并运行同步脚本。公开仓库读取 GitHub Release 无需 `GITHUB_TOKEN`：

```powershell
gh release download v0.2.2 --repo ZoeLeee/englishpod-manager --dir release-assets
node --env-file=.env.local scripts/sync-gitee-release.mjs
```

## 首次使用

首次启动后，打开“设置”并选择 EnglishPod 资源根目录，保存设置后应用会重新扫描资源目录。音视频与 PDF 均会调用系统默认关联程序打开。

应用在目录中查找音频、视频和 PDF。支持的音频格式包括 MP3、M4A、WAV、FLAC、OGG、AAC 和 WMA；支持的视频格式包括 MP4、MKV、AVI、MOV、WebM、WMV、FLV 和 M4V。

课程音频文件名应符合 `EnglishPod_[可选字母]课程编号类型` 的格式，例如 `EnglishPod_001pb.mp3`、`EnglishPod_001dg.mp3` 和 `EnglishPod_001rv.mp3`。课程 PDF 可使用 `EnglishPod_001.pdf` 格式。无法匹配到课程编号的媒体和 PDF 会作为独立文件显示。

## 技术栈

- 前端：React、TypeScript、Vite、Tailwind CSS
- 桌面及本地能力：Tauri 2、Rust
- 包管理器：pnpm
