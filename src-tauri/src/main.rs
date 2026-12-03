#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]
use std::sync::atomic::{AtomicIsize, Ordering};
mod model_adapter;
mod model_commands;
mod model_config;
mod sharpen;
use model_commands::{cancel_sharpen, model_info, save_model, sharpen_prompt, test_model};
use tauri::{
    menu::{Menu, MenuItem},
    tray::TrayIconBuilder,
    Emitter, Manager,
};
use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
use windows_sys::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, SetForegroundWindow};

static PREVIOUS: AtomicIsize = AtomicIsize::new(0);

#[tauri::command]
async fn wait_for_drop() -> Result<(), String> {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_LBUTTON};
    tauri::async_runtime::spawn_blocking(|| {
        while unsafe { GetAsyncKeyState(VK_LBUTTON as i32) } < 0 {
            std::thread::sleep(std::time::Duration::from_millis(16));
        }
    })
    .await
    .map_err(|error| error.to_string())
}

#[tauri::command]
fn remember(window: tauri::WebviewWindow) {
    let foreground = unsafe { GetForegroundWindow() };
    if window.hwnd().is_ok_and(|h| h.0 != foreground) {
        PREVIOUS.store(foreground as isize, Ordering::Relaxed);
    }
}
#[tauri::command]
fn restore() {
    let previous = PREVIOUS.swap(0, Ordering::Relaxed);
    if previous != 0 {
        unsafe {
            SetForegroundWindow(previous as _);
        }
    }
}
fn activate(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        remember(window.clone());
        let _ = window.emit("open-panel", ());
    }
}
fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            activate(app)
        }))
        .plugin(tauri_plugin_sql::Builder::default().build())
        .plugin(tauri_plugin_clipboard_manager::init())
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _, event| {
                    if event.state() == ShortcutState::Pressed {
                        activate(app);
                    }
                })
                .build(),
        )
        .invoke_handler(tauri::generate_handler![
            remember,
            restore,
            wait_for_drop,
            model_info,
            save_model,
            test_model,
            sharpen_prompt,
            cancel_sharpen
        ])
        .setup(|app| {
            let dir = app.path().app_config_dir()?;
            std::fs::create_dir_all(&dir)?;
            let prompt = model_config::PromptFile(dir.join("sharpen.json"));
            prompt.initialize()?;
            app.manage(model_commands::Models {
                dir,
                namespace: app.config().identifier.clone(),
                prompt,
                connect: model_adapter::DirectModel::connect,
                active: Default::default(),
            });
            let shortcut = app.global_shortcut().register("Ctrl+Alt+Space").is_ok();
            let open = MenuItem::with_id(
                app,
                "open",
                if shortcut {
                    "Open Nib  Ctrl+Alt+Space"
                } else {
                    "Open Nib (shortcut unavailable)"
                },
                true,
                None::<&str>,
            )?;
            let quit = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&open, &quit])?;
            TrayIconBuilder::new()
                .icon(app.default_window_icon().unwrap().clone())
                .tooltip("Nib")
                .menu(&menu)
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "open" => activate(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .build(app)?;
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("Could not start Nib");
}
