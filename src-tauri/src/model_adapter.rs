use crate::{
    model_config::{Provider, Settings},
    sharpen::ports::TextModel,
};
use futures_util::StreamExt;
use genai::{
    adapter::AdapterKind,
    chat::{ChatMessage, ChatOptions, ChatRequest, ChatStreamEvent, Usage},
    resolver::{AuthData, Endpoint},
    Client, ModelIden, ModelSpec, ServiceTarget,
};
use serde::Serialize;
use std::{
    sync::{LazyLock, Mutex},
    time::{Duration, Instant},
};
use tauri::ipc::Channel;

static HTTP: LazyLock<Result<reqwest::Client, reqwest::Error>> = LazyLock::new(|| {
    reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(90))
        .build()
});
pub struct DirectModel {
    client: Client,
    target: ServiceTarget,
    disable_deepseek_thinking: bool,
}
pub fn credential(namespace: &str, url: &str) -> Result<keyring::Entry, String> {
    keyring::Entry::new(namespace, url)
        .map_err(|_| "Windows Credential Manager is unavailable.".into())
}
impl DirectModel {
    pub fn connect(settings: &Settings, key: &str) -> Result<Self, String> {
        let url = settings.url()?;
        let kind = match settings.provider {
            Provider::Openai | Provider::Compatible => AdapterKind::OpenAI,
            Provider::Anthropic => AdapterKind::Anthropic,
            Provider::Gemini => AdapterKind::Gemini,
            Provider::Deepseek => AdapterKind::DeepSeek,
            Provider::Qwen => AdapterKind::Aliyun,
            Provider::Moonshot => AdapterKind::Moonshot,
            Provider::Bigmodel => AdapterKind::BigModel,
            Provider::Xai => AdapterKind::Xai,
            Provider::Mistral => AdapterKind::OpenAI,
            Provider::Groq => AdapterKind::Groq,
            Provider::Fireworks => AdapterKind::Fireworks,
            Provider::Ollama => AdapterKind::Ollama,
        };
        if !matches!(settings.provider, Provider::Compatible | Provider::Ollama) && key.is_empty() {
            return Err("Enter an API key in Model settings.".into());
        }
        let http = HTTP
            .as_ref()
            .map_err(|_| "Could not initialize the model connection.")?
            .clone();
        Ok(Self {
            client: Client::builder().with_reqwest(http).build(),
            disable_deepseek_thinking: tauri::Url::parse(&url)
                .is_ok_and(|endpoint| endpoint.host_str() == Some("api.deepseek.com")),
            target: ServiceTarget {
                model: ModelIden::new(kind, settings.model.trim().to_owned()),
                endpoint: Endpoint::from_owned(url),
                auth: AuthData::from_single(key),
            },
        })
    }
}
impl TextModel for DirectModel {
    async fn generate(&self, system: &str, text: &str) -> Result<String, String> {
        let req = ChatRequest::from_system(system).append_message(ChatMessage::user(text));
        let result = self
            .client
            .exec_chat(ModelSpec::Target(self.target.clone()), req, None)
            .await
            .map_err(model_error)?;
        Ok(result.content.into_joined_texts().unwrap_or_default())
    }
}

#[derive(Default, Serialize)]
pub struct StreamMetrics {
    pub ttft_ms: Option<u64>,
    pub first_text_ms: Option<u64>,
    pub usage: Option<Usage>,
}

pub struct StreamingModel<'a> {
    pub model: DirectModel,
    pub chunks: Channel<String>,
    pub metrics: &'a Mutex<StreamMetrics>,
}

impl TextModel for StreamingModel<'_> {
    async fn generate(&self, system: &str, text: &str) -> Result<String, String> {
        let request = ChatRequest::from_system(system).append_message(ChatMessage::user(text));
        let mut options = ChatOptions::default().with_capture_usage(true);
        if self.model.disable_deepseek_thinking {
            options =
                options.with_extra_body(serde_json::json!({"thinking": {"type": "disabled"}}));
        }
        let started = Instant::now();
        let response = self
            .model
            .client
            .exec_chat_stream(
                ModelSpec::Target(self.model.target.clone()),
                request,
                Some(&options),
            )
            .await
            .map_err(model_error)?;
        let mut stream = response.stream;
        let mut draft = String::new();
        while let Some(event) = stream.next().await {
            let elapsed = started.elapsed().as_millis() as u64;
            match event.map_err(model_error)? {
                ChatStreamEvent::ReasoningChunk(chunk) if !chunk.content.is_empty() => {
                    self.metrics.lock().unwrap().ttft_ms.get_or_insert(elapsed);
                }
                ChatStreamEvent::Chunk(chunk) if !chunk.content.is_empty() => {
                    let mut metrics = self.metrics.lock().unwrap();
                    metrics.ttft_ms.get_or_insert(elapsed);
                    metrics.first_text_ms.get_or_insert(elapsed);
                    drop(metrics);
                    draft.push_str(&chunk.content);
                    self.chunks
                        .send(chunk.content)
                        .map_err(|_| "Editor disconnected.")?;
                }
                ChatStreamEvent::End(end) => {
                    self.metrics.lock().unwrap().usage = end.captured_usage;
                    return Ok(draft);
                }
                _ => {}
            }
        }
        Err("Model stream ended before completion.".into())
    }
}

fn model_error(e: genai::Error) -> String {
    match e {
        genai::Error::HttpError { status, .. } => format!(
            "Model request failed (HTTP {}). Check your model, key and quota.",
            status.as_u16()
        ),
        _ => "Model request failed. Check the endpoint, model, credentials and network.".into(),
    }
}

#[cfg(test)]
mod provider_tests {
    use super::*;
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::TcpListener;

    #[tokio::test]
    async fn streams_from_each_cloud_preset() {
        for provider in [
            Provider::Openai,
            Provider::Anthropic,
            Provider::Gemini,
            Provider::Deepseek,
            Provider::Qwen,
            Provider::Moonshot,
            Provider::Bigmodel,
            Provider::Xai,
            Provider::Mistral,
            Provider::Groq,
            Provider::Fireworks,
        ] {
            let settings = Settings {
                provider,
                model: "test-model".into(),
                endpoint: String::new(),
            };
            assert!(DirectModel::connect(&settings, "").is_err());
            let mut model = DirectModel::connect(&settings, "test-key").unwrap();
            let endpoint = tauri::Url::parse(&settings.url().unwrap()).unwrap();
            let server = TcpListener::bind("127.0.0.1:0").unwrap();
            model.target.endpoint = Endpoint::from_owned(format!(
                "http://{}{}",
                server.local_addr().unwrap(),
                endpoint.path()
            ));
            let receiver = std::thread::spawn(move || {
                let (mut socket, _) = server.accept().unwrap();
                let mut input = BufReader::new(&socket);
                let mut headers = String::new();
                loop {
                    let mut line = String::new();
                    assert!(input.read_line(&mut line).unwrap() > 0);
                    if line == "\r\n" {
                        break;
                    }
                    headers.push_str(&line);
                }
                let headers = headers.to_lowercase();
                let size = headers
                    .lines()
                    .find_map(|line| line.strip_prefix("content-length: "))
                    .unwrap()
                    .parse()
                    .unwrap();
                let mut payload = vec![0; size];
                input.read_exact(&mut payload).unwrap();
                let payload: serde_json::Value = serde_json::from_slice(&payload).unwrap();
                let (route, auth, events) = match provider {
                    Provider::Gemini => ("models/test-model:streamgeneratecontent?alt=sse", "x-goog-api-key: test-key", "data: {\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"Draft\"}],\"role\":\"model\"},\"finishReason\":\"STOP\"}]}\n\n"),
                    Provider::Anthropic => ("messages", "x-api-key: test-key", "event: message_start\ndata: {\"type\":\"message_start\",\"message\":{\"usage\":{\"input_tokens\":1}}}\n\nevent: content_block_delta\ndata: {\"type\":\"content_block_delta\",\"index\":0,\"delta\":{\"type\":\"text_delta\",\"text\":\"Draft\"}}\n\nevent: message_stop\ndata: {\"type\":\"message_stop\"}\n\n"),
                    _ => ("chat/completions", "authorization: bearer test-key", "data: {\"choices\":[{\"index\":0,\"delta\":{\"content\":\"Draft\"}}]}\n\ndata: [DONE]\n\n"),
                };
                write!(socket, "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}", events.len(), events).unwrap();
                assert!(
                    headers.starts_with(&format!("post {}{} ", endpoint.path(), route)),
                    "{headers}"
                );
                assert!(headers.contains(auth), "{headers}");
                if provider == Provider::Deepseek {
                    assert_eq!(payload["thinking"]["type"], "disabled");
                }
            });
            let metrics = Mutex::new(StreamMetrics::default());
            let model = StreamingModel {
                model,
                chunks: Channel::new(|_| Ok(())),
                metrics: &metrics,
            };
            let draft = model.generate("System", "User").await;
            receiver.join().unwrap();
            assert_eq!(draft, Ok("Draft".into()), "{}", settings.url().unwrap());
        }
    }
}
