# Nib

**English** · [简体中文](README.zh-CN.md)

Nib is a floating prompt library for Windows. Keep each prompt on a card, find it by keyword or label, and copy it into the app you’re working in. Collapse the library to a small pen nib that you can drag to the edge of your screen.

## Demo

<a href="docs/media/nib-demo.mp4"><img src="docs/media/nib-library.png" alt="Four prompts in the Tiles library, with All, Pinned and Favorites tabs." width="300"></a>

[Watch the demo (MP4)](docs/media/nib-demo.mp4) to see how to filter by label, search for a prompt and preview it in the editor.

## Download and install

**Windows x64 · version 0.6.0**

- [Compact installer](https://github.com/CCColastic/Nip/releases/download/v0.6.0/Nib_0.6.0_x64-setup.exe) · Recommended for most PCs. Setup downloads WebView2 only if it is missing.
- [Offline installer](https://github.com/CCColastic/Nip/releases/download/v0.6.0/Nib_0.6.0_x64-offline-setup.exe) · Includes WebView2 so you can install without an internet connection.
- [Standalone executable](https://github.com/CCColastic/Nip/releases/download/v0.6.0/Nib.exe) · Run directly on a PC with the Microsoft Edge WebView2 Runtime installed.

[Release notes and file checksums](https://github.com/CCColastic/Nip/releases/tag/v0.6.0)

After installation, press the Windows key, search for **Nib**, right-click the app and select **Pin to Start**.

Version 0.6.0 introduces the Tiles library. Switch between **All**, **Pinned** and **Favorites**, then narrow the results by label or keyword. Each card shows up to four lines of text and highlights placeholders like `{{draft}}`.

## Using Nib

| Task | How it works |
| --- | --- |
| Recall a prompt | Click the nib or press `Ctrl+Alt+Space` to open the library. Click a card’s copy icon to copy the full prompt. Pinned cards appear first, followed by recently used cards. |
| Organize cards | Open the **…** menu to pin, favorite, edit or delete a prompt. Assign colored labels in the editor. |
| Use the keyboard | With search focused, use the arrow keys to move between cards. Press `Enter` to copy or `Ctrl+Enter` to edit. In the editor, `Ctrl+Enter` saves. |
| Edit Markdown | Write in the editor and select **Preview** to see the formatting. **Save** stores the card in your local SQLite database and keeps the editor open. |
| Rewrite with Sharpen | Select **Sharpen** to stream a revised prompt from your chosen model. Edit the finished draft directly and save it, or select **Cancel** to return to your original text. |

Saving, searching, and copying work offline. When you use Sharpen with a cloud model, Nib sends the current prompt and rewrite instructions directly to the selected provider. API keys are stored in Windows Credential Manager.

## Models and providers

Open **Model settings** from the gear icon. Choose a provider, enter its model ID and API key, then select **Test connection** and **Save**. Use a model available to your account that supports streaming text chat on the selected endpoint.

| Connection | Providers and model families |
| --- | --- |
| Cloud | OpenAI (GPT), Anthropic (Claude), Google (Gemini), DeepSeek, xAI (Grok), Mistral AI |
| China-region presets | Alibaba Cloud (Qwen), Moonshot AI (Kimi), Zhipu AI (GLM) |
| Hosted inference | Groq and Fireworks AI, using their platform-specific model IDs |
| Local or custom | Ollama for locally installed chat models, or **OpenAI compatible** for a custom endpoint and model ID |

For example, select **DeepSeek** and enter `deepseek-flash`. Sharpen disables thinking on DeepSeek’s official endpoint. To change the rewrite instructions or user-message template, open the JSON file listed under **System prompt file** in settings. Changes take effect on the next request.

## Run from source

On Windows, install Node.js 22.12 or later, stable Rust with the MSVC toolchain, Visual Studio C++ Build Tools with the Windows SDK, and the WebView2 Runtime. [Tauri’s Windows prerequisites](https://v2.tauri.app/start/prerequisites/#windows)

From the repository root, run:

```powershell
npm ci
npm run tauri -- dev
```

To build the Windows installer:

```powershell
npm run tauri -- build
```

Source builds download WebView2 during setup only if the runtime is missing. For an installer that works without a network connection, build with `npm run tauri -- build --config src-tauri/offline.json`. Both builds use the same filename. The installer is written to `src-tauri/target/release/bundle/nsis/` by default. If you set `CARGO_TARGET_DIR`, look under `release/bundle/nsis/` in that directory.

## License

[MIT License](LICENSE) · Copyright (c) 2026 CCColastic
