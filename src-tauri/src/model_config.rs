use crate::sharpen::{domain::PromptTemplate, ports::Instructions};
use serde::{Deserialize, Serialize};
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
};

pub struct PromptFile(pub PathBuf);
impl PromptFile {
    pub fn initialize(&self) -> std::io::Result<()> {
        match fs::OpenOptions::new()
            .create_new(true)
            .write(true)
            .open(&self.0)
        {
            Ok(mut file) => file.write_all(include_bytes!("../../sharpen.json")),
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => self.upgrade_stock_prompt(),
            Err(e) => Err(e),
        }
    }

    fn upgrade_stock_prompt(&self) -> std::io::Result<()> {
        #[derive(Deserialize)]
        #[serde(deny_unknown_fields, rename_all = "camelCase")]
        struct StockPrompt {
            system_prompt: String,
        }
        let data = fs::read(&self.0)?;
        let Ok(StockPrompt { system_prompt }) = serde_json::from_slice(&data) else {
            return Ok(());
        };
        let bundled = include_bytes!("../../sharpen.json");
        let config: PromptConfig = serde_json::from_slice(bundled)?;
        if config
            .user_prompt_template
            .as_deref()
            .and_then(|t| t.strip_suffix("\n\nUser input:\n{request}"))
            == Some(system_prompt.as_str())
        {
            let mut temp = tempfile::NamedTempFile::new_in(self.0.parent().unwrap())?;
            temp.write_all(bundled)?;
            temp.persist(&self.0)?;
        }
        Ok(())
    }
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PromptConfig {
    system_prompt: SystemPrompt,
    user_prompt_template: Option<String>,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum SystemPrompt {
    Structured { role: String, instruction: String },
    Legacy(String),
}

impl Instructions for PromptFile {
    fn read(&self) -> Result<PromptTemplate, String> {
        let error = |message: &str| format!("{}: {message}", self.0.display());
        let data = fs::read(&self.0).map_err(|e| error(&e.to_string()))?;
        let config: PromptConfig =
            serde_json::from_slice(&data).map_err(|e| error(&e.to_string()))?;

        let (system, user) = match config.system_prompt {
            SystemPrompt::Structured { role, instruction } => {
                if role.trim().is_empty() || instruction.trim().is_empty() {
                    return Err(error(
                        "systemPrompt.role and instruction must contain text.",
                    ));
                }
                let user = config
                    .user_prompt_template
                    .ok_or_else(|| error("Missing userPromptTemplate."))?;
                (format!("Role: {role}\nInstruction: {instruction}"), user)
            }
            SystemPrompt::Legacy(system) => {
                if system.trim().is_empty() {
                    return Err(error("systemPrompt is empty."));
                }
                (
                    system,
                    config
                        .user_prompt_template
                        .unwrap_or_else(|| "{request}".into()),
                )
            }
        };
        if user.matches("{request}").count() != 1 {
            return Err(error(
                "userPromptTemplate must contain exactly one {request}.",
            ));
        }
        Ok(PromptTemplate { system, user })
    }
}

#[derive(Clone, Copy, Deserialize, Serialize, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Provider {
    Openai,
    Anthropic,
    Gemini,
    Deepseek,
    Qwen,
    Moonshot,
    Bigmodel,
    Xai,
    Mistral,
    Groq,
    Fireworks,
    Ollama,
    Compatible,
}

#[derive(Clone, Deserialize, Serialize)]
pub struct Settings {
    pub provider: Provider,
    pub model: String,
    pub endpoint: String,
}
impl Settings {
    pub fn url(&self) -> Result<String, String> {
        if self.model.trim().is_empty() {
            return Err("Enter a model name.".into());
        }
        let url = match self.provider {
            Provider::Openai => "https://api.openai.com/v1/",
            Provider::Anthropic => "https://api.anthropic.com/v1/",
            Provider::Gemini => "https://generativelanguage.googleapis.com/v1beta/",
            Provider::Deepseek => "https://api.deepseek.com/",
            Provider::Qwen => "https://dashscope.aliyuncs.com/compatible-mode/v1/",
            Provider::Moonshot => "https://api.moonshot.cn/v1/",
            Provider::Bigmodel => "https://open.bigmodel.cn/api/paas/v4/",
            Provider::Xai => "https://api.x.ai/v1/",
            Provider::Mistral => "https://api.mistral.ai/v1/",
            Provider::Groq => "https://api.groq.com/openai/v1/",
            Provider::Fireworks => "https://api.fireworks.ai/inference/v1/",
            Provider::Ollama if self.endpoint.trim().is_empty() => "http://localhost:11434/",
            _ => self.endpoint.trim(),
        };
        let parsed = tauri::Url::parse(url).map_err(|_| "Enter a valid base URL.")?;
        let local = matches!(parsed.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"));
        if !(parsed.scheme() == "https" || parsed.scheme() == "http" && local)
            || parsed.host().is_none()
            || !parsed.username().is_empty()
            || parsed.password().is_some()
            || parsed.query().is_some()
            || parsed.fragment().is_some()
        {
            return Err("Use an HTTPS base URL or a local HTTP endpoint, without credentials, query or fragment.".into());
        }
        Ok(format!("{}/", parsed.as_str().trim_end_matches('/')))
    }
    pub fn load(dir: &Path) -> Result<Option<Self>, String> {
        match fs::read(dir.join("model.json")) {
            Ok(bytes) => serde_json::from_slice(&bytes)
                .map(Some)
                .map_err(|e| format!("Invalid model.json: {e}")),
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(e) => Err(e.to_string()),
        }
    }
    pub fn save(&self, dir: &Path) -> Result<(), String> {
        let mut tmp = tempfile::NamedTempFile::new_in(dir).map_err(|e| e.to_string())?;
        serde_json::to_writer_pretty(&mut tmp, self).map_err(|e| e.to_string())?;
        tmp.persist(dir.join("model.json"))
            .map_err(|e| e.to_string())?;
        Ok(())
    }
}

#[cfg(test)]
mod prompt_tests {
    use super::*;
    use crate::sharpen::{ports::TextModel, run};

    struct CheckMessages(String);
    impl TextModel for CheckMessages {
        async fn generate(&self, system: &str, user: &str) -> Result<String, String> {
            assert_eq!(system, "Role: Editor\nInstruction: Rewrite only.");
            assert_eq!(user, format!("Rewrite this.\n\nUser input:\n{}", self.0));
            Ok("Rewritten prompt".into())
        }
    }

    #[tokio::test]
    async fn sends_separate_roles_with_literal_request() {
        let dir = tempfile::tempdir().unwrap();
        let file = PromptFile(dir.path().join("sharpen.json"));
        fs::write(
            &file.0,
            serde_json::to_vec(&serde_json::json!({
                "systemPrompt": {"role":"Editor","instruction":"Rewrite only."},
                "userPromptTemplate":"Rewrite this.\n\nUser input:\n{request}"
            }))
            .unwrap(),
        )
        .unwrap();
        for prefix in ["", "    ", "\t", "\r\n"] {
            for token in ["{request}", "{{name}}", "中文", "🖋", "\0", "a\nb"] {
                for suffix in ["", "\n", "  ", "{request}"] {
                    let request = format!("{prefix}{token}{suffix}");
                    let model = CheckMessages(request.clone());
                    assert_eq!(
                        run(&request, &file, &model).await.unwrap(),
                        "Rewritten prompt"
                    );
                }
            }
        }
    }

    #[test]
    fn endpoint_normalization_is_idempotent_and_restricts_http() {
        for host in [
            "localhost",
            "127.0.0.1",
            "[::1]",
            "example.org",
            "localhost.example.org",
        ] {
            for scheme in ["http", "https", "ftp"] {
                for path in ["", "/", "/v1///", "/a/../b", "?q", "#frag"] {
                    let mut settings = Settings {
                        provider: Provider::Compatible,
                        model: "m".into(),
                        endpoint: format!("{scheme}://{host}{path}"),
                    };
                    let local = matches!(host, "localhost" | "127.0.0.1" | "[::1]");
                    let valid = (scheme == "https" || scheme == "http" && local)
                        && !path.contains(['?', '#']);
                    assert_eq!(settings.url().is_ok(), valid, "{}", settings.endpoint);
                    if valid {
                        settings.endpoint = settings.url().unwrap();
                        assert_eq!(settings.url().unwrap(), settings.endpoint);
                    }
                }
            }
        }
    }

    #[test]
    fn migrates_stock_but_preserves_custom_system_instructions() {
        let dir = tempfile::tempdir().unwrap();
        let file = PromptFile(dir.path().join("sharpen.json"));
        file.initialize().unwrap();
        let default = file.read().unwrap();
        let previous = default
            .user
            .strip_suffix("\n\nUser input:\n{request}")
            .unwrap();
        fs::write(
            &file.0,
            serde_json::json!({"systemPrompt":previous}).to_string(),
        )
        .unwrap();
        file.initialize().unwrap();
        assert_eq!(file.read().unwrap().system, default.system);
        for count in 0..=4 {
            let template = "{request}".repeat(count);
            let original = serde_json::json!({
                "systemPrompt": previous,
                "userPromptTemplate": template,
            });
            fs::write(&file.0, original.to_string()).unwrap();
            file.initialize().unwrap();
            assert_eq!(file.read().is_ok(), count == 1);
            assert_eq!(fs::read_to_string(&file.0).unwrap(), original.to_string());
        }
        for extra in ["notes", "version", "userPromptTemplate"] {
            let original = serde_json::json!({"systemPrompt":previous, (extra):null}).to_string();
            fs::write(&file.0, &original).unwrap();
            file.initialize().unwrap();
            assert_eq!(fs::read_to_string(&file.0).unwrap(), original);
        }
        let custom = r#"{"systemPrompt":"Use my own rubric."}"#;
        fs::write(&file.0, custom).unwrap();
        file.initialize().unwrap();
        assert_eq!(fs::read_to_string(&file.0).unwrap(), custom);
        assert_eq!(file.read().unwrap().render_user("original"), "original");
    }
}
