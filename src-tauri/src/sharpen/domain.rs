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
        assert_eq!(
            require_text("    {{text}}\n", "empty"),
            Ok("    {{text}}\n")
        );
        assert_eq!(require_text(" \n", "empty"), Err("empty".into()));
    }
}
