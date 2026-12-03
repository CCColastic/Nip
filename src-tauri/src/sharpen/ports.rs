use super::domain::PromptTemplate;

pub trait Instructions {
    fn read(&self) -> Result<PromptTemplate, String>;
}
pub trait TextModel {
    async fn generate(&self, system: &str, text: &str) -> Result<String, String>;
}
