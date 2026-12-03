import { mountModal } from "../../shell/modal";
import formMarkup from "./model-dialog.html?raw";
import { invoke } from "@tauri-apps/api/core";
import { Settings as Gear } from "reicon";
import { desktop } from "../../shell/window";

type Settings = { provider: string; model: string; endpoint: string };
type Info = { settings: Settings | null; path: string };
const dialog = mountModal("model-dialog", "model-heading", "Model settings", formMarkup);
const form = document.querySelector<HTMLFormElement>("#model-form")!;
const provider = document.querySelector<HTMLSelectElement>("#provider")!;
const model = document.querySelector<HTMLInputElement>("#model-name")!;
const endpoint = document.querySelector<HTMLInputElement>("#model-endpoint")!;
const key = document.querySelector<HTMLInputElement>("#model-key")!;
const feedback = document.querySelector<HTMLElement>("#settings-state")!;
const test = document.querySelector<HTMLButtonElement>("#model-test")!;
const save = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
let generation = 0;
function providerFields() {
  const local = provider.value === "ollama",
    custom = provider.value === "compatible";
  document.querySelector<HTMLElement>("#endpoint-label")!.hidden = !(
    local || custom
  );
  endpoint.required = custom;
  endpoint.placeholder = local
    ? "http://localhost:11434/"
    : "https://host.example/v1/";
}
provider.onchange = () => {
  generation++;
  model.value = "";
  endpoint.value = "";
  key.value = "";
  feedback.textContent = "";
  test.disabled = false;
  save.disabled = false;
  providerFields();
};
export async function openSettings() {
  const info = await invoke<Info>("model_info");
  provider.value = info.settings?.provider ?? "openai";
  model.value = info.settings?.model ?? "";
  endpoint.value = info.settings?.endpoint ?? "";
  key.value = "";
  document.querySelector<HTMLElement>("#prompt-path")!.textContent = info.path;
  feedback.textContent = "";
  test.disabled = false;
  save.disabled = false;
  providerFields();
  dialog.showModal();
}
const gear = document.querySelector<HTMLButtonElement>("#model-settings")!;
gear.append(Gear({ size: 18 }));
gear.hidden = !desktop;
gear.onclick = openSettings;
document.querySelector<HTMLButtonElement>("#model-close")!.onclick = () =>
  dialog.close();
dialog.onclose = () => {
  generation++;
  key.value = "";
};
form.oninput = () => {
  generation++;
  feedback.textContent = "";
  test.disabled = false;
  save.disabled = false;
};
async function submit(testing: boolean) {
  if (!form.reportValidity()) return;
  const token = ++generation;
  const settings: Settings = {
    provider: provider.value,
    model: model.value.trim(),
    endpoint: endpoint.value.trim(),
  };
  test.disabled = true;
  save.disabled = true;
  feedback.textContent = testing ? "Testing…" : "Saving…";
  try {
    await invoke(testing ? "test_model" : "save_model", {
      settings,
      key: key.value,
    });
    if (token !== generation) return;
    if (testing) feedback.textContent = "Connection successful.";
    else dialog.close();
  } catch (error) {
    if (token === generation) feedback.textContent = String(error);
  } finally {
    if (token === generation) {
      test.disabled = false;
      save.disabled = false;
    }
  }
}
test.onclick = () => submit(true);
form.onsubmit = (e) => {
  e.preventDefault();
  void submit(false);
};
