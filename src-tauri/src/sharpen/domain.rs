pub struct PromptTemplate {
    pub system: String,
    pub user: String,
}

impl PromptTemplate {
    pub fn render_user(&self, request: &str) -> String {
        self.user.replacen("{request}", request, 1)
    }
}

pub fn require_text<'a>(text: &'a str, message: &str) -> Result<&'a str, String> {
    if text.trim().is_empty() {
        Err(message.into())
    } else {
        Ok(text)
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn preserves_markdown_whitespace() {
        for left in ["", "\n", "    ", "\t", "\u{3000}"] {
            for right in ["", "\r\n", "\t", "  "] {
                for token in ["", "{{text}}", "0", "\0", "🖋"] {
                    let text = format!("{left}{token}{right}");
                    let result = require_text(&text, "empty");
                    if token.is_empty() {
                        assert_eq!(result, Err("empty".into()));
                    } else {
                        assert_eq!(result, Ok(text.as_str()));
                    }
                }
            }
        }
    }
}
