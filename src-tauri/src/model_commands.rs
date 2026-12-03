use crate::{
    model_adapter::{credential, DirectModel, StreamMetrics, StreamingModel},
    model_config::{PromptFile, Settings},
    sharpen::{self, ports::TextModel},
};
use serde::Serialize;
use std::{
    fs::OpenOptions,
    io::Write,
    path::PathBuf,
    sync::Mutex,
    time::{Instant, SystemTime, UNIX_EPOCH},
};
use tauri::State;
use tokio::sync::oneshot;
pub struct Models {
    pub dir: PathBuf,
    pub namespace: String,
    pub prompt: PromptFile,
    pub connect: fn(&Settings, &str) -> Result<DirectModel, String>,
    pub active: Mutex<Option<(String, oneshot::Sender<()>)>>,
}
impl Models {
    fn model(&self, settings: &Settings, key: &str) -> Result<DirectModel, String> {
        let stored = if key.trim().is_empty() {
            match credential(&self.namespace, &settings.url()?)?.get_password() {
                Ok(value) => value,
                Err(keyring::Error::NoEntry) => String::new(),
                Err(_) => {
                    return Err("Could not read the key from Windows Credential Manager.".into())
                }
            }
        } else {
            key.trim().to_owned()
        };
        (self.connect)(settings, &stored)
    }
}
#[derive(Serialize)]
pub struct ModelInfo {
    settings: Option<Settings>,
    path: String,
}
#[tauri::command]
pub fn model_info(state: State<Models>) -> Result<ModelInfo, String> {
    Ok(ModelInfo {
        settings: Settings::load(&state.dir)?,
        path: state.prompt.0.display().to_string(),
    })
}
#[tauri::command]
pub fn save_model(state: State<Models>, settings: Settings, key: String) -> Result<(), String> {
    state.model(&settings, &key)?;
    if !key.trim().is_empty() {
        credential(&state.namespace, &settings.url()?)?
            .set_password(key.trim())
            .map_err(|_| "Could not store the key in Windows Credential Manager.")?
    }
    settings.save(&state.dir)
}
#[tauri::command]
pub async fn test_model(
    state: State<'_, Models>,
    settings: Settings,
    key: String,
) -> Result<(), String> {
    let reply = state
        .model(&settings, &key)?
        .generate("Reply with OK.", "Connection test")
        .await?;
    sharpen::domain::require_text(&reply, "The model returned no text.")?;
    Ok(())
}
#[tauri::command]
pub async fn sharpen_prompt(
    state: State<'_, Models>,
    id: String,
    text: String,
    chunks: tauri::ipc::Channel<String>,
) -> Result<String, String> {
    let started = Instant::now();
    let timestamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis();
    let metrics = Mutex::new(StreamMetrics::default());
    let settings = Settings::load(&state.dir);
    let (tx, rx) = oneshot::channel();
    *state.active.lock().unwrap() = Some((id.clone(), tx));
    let run = async {
        let settings = settings
            .as_ref()
            .map_err(String::clone)?
            .as_ref()
            .ok_or("Choose a model in Model settings first.")?;
        let model = StreamingModel {
            model: state.model(settings, "")?,
            chunks,
            metrics: &metrics,
        };
        sharpen::run(&text, &state.prompt, &model).await
    };
    let result = tokio::select! {
        result=run=>result,
        _=rx=>Err("Request cancelled.".into())
    };
    let elapsed = started.elapsed().as_millis();
    let mut active = state.active.lock().unwrap();
    if active.as_ref().is_some_and(|(current, _)| current == &id) {
        active.take();
    }
    let settings = settings.as_ref().ok().and_then(Option::as_ref);
    let status = match &result {
        Ok(_) => "ok",
        Err(msg) if msg == "Request cancelled." => "cancelled",
        Err(_) => "error",
    };
    let metrics = metrics.into_inner().unwrap();
    let record = serde_json::json!({
        "timestamp_unix_ms": timestamp, "request_id": id, "status": status,
        "provider": settings.map(|s| s.provider), "model": settings.map(|s| &s.model),
        "total_ms": elapsed, "ttft_ms": metrics.ttft_ms, "first_text_ms": metrics.first_text_ms,
        "usage": metrics.usage,
    });
    let line = format!("{record}\n");
    if let Err(error) = OpenOptions::new()
        .create(true)
        .append(true)
        .open(state.dir.join("sharpen-calls.jsonl"))
        .and_then(|mut f| f.write_all(line.as_bytes()))
    {
        eprintln!("Could not append Sharpen call log: {error}");
    }
    result
}
#[tauri::command]
pub fn cancel_sharpen(state: State<Models>, id: String) {
    let mut active = state.active.lock().unwrap();
    if active.as_ref().is_some_and(|(current, _)| current == &id) {
        active.take();
    }
}
