# Nib

[English](README.md) · **简体中文**

Nib 是一个 Windows 桌面提示词库。把常用提示词存成卡片，用标签或关键词找到它，再一键复制到正在使用的应用。收起时，Nib 会变成一枚可以拖到屏幕边缘的笔尖悬浮球。

## 演示视频

<a href="docs/media/nib-demo.mp4"><img src="docs/media/nib-library.png" alt="Nib 的 Tiles 卡片库，显示四张卡片和全部、置顶、收藏三个选项卡" width="300"></a>

[观看 MP4 演示](docs/media/nib-demo.mp4) · 在桌面窗口中按标签筛选、搜索提示词，再到编辑器中预览正文。

## 功能

| 用途 | 操作 |
| --- | --- |
| 随时取用 | 点击笔尖或按 `Ctrl+Alt+Space` 展开小窗，点击卡片上的复制图标取用正文。置顶卡片优先，其余按最近使用时间排列。 |
| 整理提示词 | 打开卡片的 **…** 菜单即可置顶、收藏、编辑或删除提示词。在编辑器中可添加多个彩色标签。 |
| 键盘操作 | 在搜索框中用方向键选择卡片，按 `Enter` 复制，按 `Ctrl+Enter` 编辑。在编辑器中按 `Ctrl+Enter` 保存。 |
| 编辑与预览 | 编写 Markdown，点击 **Preview** 查看排版。**Save** 保存后停留在编辑器。卡片保存在本机 SQLite 数据库中。 |
| Sharpen 改写 | 在编辑器点击 **Sharpen**，模型会流式返回改写后的提示词。生成结束即可直接编辑草稿，然后保存；点击 **Cancel** 可回到原文。 |

保存、搜索和复制均可离线使用。使用云端 Sharpen 时，Nib 将当前提示词和改写指令直接发给所选供应商。API key 保存在 Windows 凭据管理器中。

## 支持哪些模型？

在齿轮菜单 **Model settings** 中选择供应商，输入该供应商提供的 **Model ID** 和 API key，点击 **Test connection** 后保存。模型可用性取决于账号权限，以及该模型是否支持对应端点的流式文本对话。

| 接入方式 | 供应商或模型系列 |
| --- | --- |
| 云端直连 | OpenAI（GPT）、Anthropic（Claude）、Google（Gemini）、DeepSeek、xAI（Grok）、Mistral AI |
| 中国区预设 | 阿里云（Qwen）、Moonshot AI（Kimi）、智谱 AI（GLM） |
| 模型托管平台 | Groq、Fireworks AI，使用平台提供的模型 ID |
| 本地或自定义 | Ollama 支持本机已安装的对话模型；**OpenAI compatible** 支持自定义兼容端点和模型 ID |

例如，使用 DeepSeek 时可以选择 **DeepSeek**，填写 `deepseek-flash`。Nib 在 DeepSeek 官方端点上为 Sharpen 关闭 thinking。改写指令和用户消息模板可在设置中的 **System prompt file** 查到路径，编辑 JSON 后下次调用即生效。

## 下载与安装

**Windows x64 · 0.6.0**

- [精简安装包](https://github.com/CCColastic/Nip/releases/download/v0.6.0/Nib_0.6.0_x64-setup.exe) · 推荐大多数用户使用。仅在系统缺少 WebView2 时联网下载运行时。
- [离线安装包](https://github.com/CCColastic/Nip/releases/download/v0.6.0/Nib_0.6.0_x64-offline-setup.exe) · 内含 WebView2，无需联网即可安装。
- [免安装版 Nib.exe](https://github.com/CCColastic/Nip/releases/download/v0.6.0/Nib.exe) · 已安装 Microsoft Edge WebView2 Runtime 的电脑可直接运行。

[版本说明与文件校验值](https://github.com/CCColastic/Nip/releases/tag/v0.6.0)

安装后按 Windows 键，搜索 **Nib**，右键点击应用，选择**固定到“开始”屏幕**。

0.6.0 版引入了 Tiles 卡片库。可以在 **All**（全部）、**Pinned**（置顶）和 **Favorites**（收藏）之间切换，再按标签或关键词筛选。每张卡片最多预览四行正文，并高亮显示 `{{draft}}` 等占位符。

### 从源码运行

在 Windows 上安装 Node.js 22.12 或更高版本、Rust stable（MSVC 工具链）、Visual Studio C++ Build Tools（含 Windows SDK）以及 WebView2 Runtime。可参考 [Tauri Windows 环境配置](https://v2.tauri.app/start/prerequisites/#windows)。

在项目根目录运行：

```powershell
npm ci
npm run tauri -- dev
```

生成 Windows 安装包：

```powershell
npm run tauri -- build
```

从源码构建的默认安装包仅在系统缺少 WebView2 时联网下载运行时。如需离线安装包，请运行 `npm run tauri -- build --config src-tauri/offline.json`。两种安装包的文件名相同。默认安装包输出到 `src-tauri/target/release/bundle/nsis/`。如果配置了 `CARGO_TARGET_DIR`，则在该目录的 `release/bundle/nsis/` 下。

## 许可证

[MIT 许可证](LICENSE) · Copyright (c) 2026 CCColastic
