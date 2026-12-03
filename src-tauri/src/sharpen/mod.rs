pub mod domain;
pub mod ports;
use domain::require_text;
use ports::{Instructions, TextModel};

pub async fn run(
    text: &str,
    instructions: &impl Instructions,
    model: &impl TextModel,
) -> Result<String, String> {
    require_text(text, "Enter a prompt first.")?;
    let template = instructions.read()?;
    let user = template.render_user(text);
    let draft = model.generate(&template.system, &user).await?;
    require_text(&draft, "The model returned an empty draft.")?;
    Ok(draft)
}
