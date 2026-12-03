import frame from "../../template/modal.html?raw";

export function mountModal(id: string, headingId: string, title: string, form: string) {
  const template = document.createElement("template");
  template.innerHTML = frame;
  const dialog = template.content.querySelector("dialog")!;
  dialog.id = id;
  dialog.setAttribute("aria-labelledby", headingId);
  const heading = dialog.querySelector("h2")!;
  heading.id = headingId;
  heading.textContent = title;
  dialog.insertAdjacentHTML("beforeend", form);
  document.getElementById("panel")!.append(dialog);
  return dialog;
}
