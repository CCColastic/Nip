import { Channel, invoke } from "@tauri-apps/api/core";
import { openSettings } from "./features/model-settings";
import "./style.css";
import Add from "reicon/icons/Add";
import Minus from "reicon/icons/Minus";
import Star from "reicon/icons/Star";
import Trash2 from "reicon/icons/Trash2";
import Copy from "reicon/icons/Copy";
import Thumbtack from "reicon/icons/Thumbtack";
import Xmark from "reicon/icons/Xmark";
import Search3 from "reicon/icons/Search3";
import Tag from "reicon/icons/Tag";
import ChevronLeft from "reicon/icons/ChevronLeft";
import Floppy from "reicon/icons/Floppy";
import Database from "@tauri-apps/plugin-sql";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { desktop, setupWindow } from "./shell/window";
type Card = {
  id: string;
  title: string;
  body: string;
  labels: string[];
  favorite: number;
  pinned: number;
  used: number;
  updated: number;
};
const el = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T;
const search = el<HTMLInputElement>("search");
const colors = new Map<string, string>();
const defaultColor = "#90a89a";
const color = el<HTMLInputElement>("color");
let filter = "";
function labelDot(name: string, value = colors.get(name) ?? defaultColor) {
  const dot = document.createElement("span");
  dot.className = "dot";
  dot.style.backgroundColor = value;
  return dot;
}
const presets = [
  ["Sage", defaultColor],
  ["Sky", "#8faec9"],
  ["Lavender", "#b09bce"],
  ["Rose", "#c890a4"],
  ["Coral", "#d29680"],
  ["Honey", "#c8ae77"],
  ["Teal", "#7faeac"],
  ["Slate", "#9ea6b4"],
];
let assigned = new Map<string, string>();
let pendingColor = defaultColor;
let paletteLabel: string | null = null;
let paletteTrigger: HTMLElement;
function refreshLabels() {
  el("pick-color").replaceChildren(labelDot("", pendingColor));
  const chips = el("assigned");
  chips.replaceChildren();
  for (const [name, value] of assigned) {
    const chip = document.createElement("span");
    chip.className = "chip";
    const editColor = button("Change color for " + name, name, () =>
      openPalette(editColor, name),
    );
    editColor.prepend(labelDot(name, value));
    const remove = button("Remove " + name, Xmark({ size: 12 }), () => {
      assigned.delete(name);
      refreshLabels();
      tag.focus();
    });
    chip.append(editColor, remove);
    chips.append(chip);
  }
}
function openPalette(source: HTMLElement, name: string | null) {
  paletteLabel = name;
  paletteTrigger = source;
  color.value = name === null ? pendingColor : assigned.get(name)!;
  const palette = el("palette");
  palette.showPopover();
  const box = source.getBoundingClientRect();
  palette.style.left =
    Math.max(4, Math.min(box.left, innerWidth - palette.offsetWidth - 4)) +
    "px";
  palette.style.top =
    (box.bottom + palette.offsetHeight + 4 > innerHeight
      ? box.top - palette.offsetHeight - 4
      : box.bottom + 4) + "px";
  for (const swatch of el("swatches").querySelectorAll<HTMLElement>("button"))
    swatch.ariaPressed = String(swatch.dataset.color === color.value);
}
function applyColor(value: string) {
  if (paletteLabel === null) pendingColor = value;
  else assigned.set(paletteLabel, value);
  el("palette").hidePopover();
  refreshLabels();
  if (paletteLabel === null) paletteTrigger.focus();
  else
    Array.from(el("assigned").querySelectorAll("button"))
      .find((b) => b.title === "Change color for " + paletteLabel)
      ?.focus();
}
function addLabel() {
  const name = tag.value.trim();
  if (!name) return;
  assigned.set(name, pendingColor);
  tag.value = "";
  el("tag-options").hidden = true;
  pendingColor = defaultColor;
  refreshLabels();
  tag.focus();
}
let transition: ViewTransition | undefined;
function changeView(update: () => void) {
  if (!document.startViewTransition) {
    update();
    return;
  }
  transition?.skipTransition();
  transition = document.startViewTransition(update);
}

const title = el<HTMLInputElement>("title"),
  body = el<HTMLTextAreaElement>("body"),
  tag = el<HTMLInputElement>("tag");
const editor = el<HTMLFormElement>("editor"),
  cards = el("cards"),
  status = el("status");
let rows: Card[] = [],
  visible: Card[] = [],
  selected = 0,
  onlyFavorites = false,
  editing: Card | null = null;
let db: Database | null = null;
let fold = async () => {};
let noticeTimer = 0;
function notify(message: string) {
  clearTimeout(noticeTimer);
  status.textContent = message;
  noticeTimer = window.setTimeout(() => {
    if (status.textContent === message) status.textContent = "";
  }, 1800);
}
function button(
  label: string,
  symbol: string | Node,
  run: () => void,
  cls = "",
) {
  const b = document.createElement("button");
  b.type = "button";
  b.title = label;
  b.ariaLabel = label;
  b.append(symbol);
  b.onclick = run;
  b.className = cls;
  return b;
}
function compareCards(a: Card, b: Card) {
  return (b.pinned || 0) - (a.pinned || 0) || b.used - a.used || b.updated - a.updated;
}
async function persist(card: Card, change?: "favorite" | "pinned" | "used" | "delete") {
  if (change === "delete") {
    if (db) await db.execute("DELETE FROM prompts WHERE id=$1", [card.id]);
  } else if (change) {
    if (db)
      await db.execute(`UPDATE prompts SET ${change}=$1 WHERE id=$2`, [card[change], card.id]);
    const current = rows.find(r => r.id === card.id);
    if (!current) return;
    card = { ...current, [change]: card[change] };
  } else if (db) {
    await db.execute(
      "INSERT OR REPLACE INTO prompts(id,title,body,category,favorite,pinned,used,updated,labels_json) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
      [card.id, card.title, card.body, card.labels[0] ?? "", card.favorite,
       card.pinned, card.used, card.updated, JSON.stringify(card.labels)],
    );
  }
  const next = rows.filter((r) => r.id !== card.id);
  if (change !== "delete") next.push(card);
  if (!db) localStorage.setItem("prompts", JSON.stringify(next));
  rows = next.sort(compareCards);
  render();
}
async function copy(card: Card) {
  rememberSearch();
  historyPanel.hidden = true;
  if (desktop) await writeText(card.body);
  else await navigator.clipboard.writeText(card.body);
  await persist({ ...card, used: Date.now() }, "used");
  notify("Copied");
  await fold();
}
function showFilters() {
  const categories = [
    ...new Set([...colors.keys(), ...rows.flatMap((r) => r.labels)]),
  ].sort();
  const filters = el("filters");
  filters.replaceChildren();
  for (const name of ["", ...categories]) {
    const item = button(name || "All labels", name || "All labels", () => {
      filter = name;
      filters.hidePopover();
      changeView(resetResults);
      search.focus();
    });
    if (name) item.prepend(labelDot(name));
    item.ariaPressed = String(filter === name);
    filters.append(item);
  }
}

const groupSize = 12;
const stars = [Star({ size: 14 }), Star({ size: 14, weight: "Filled" })];
const pins = [Thumbtack({ size: 14 }), Thumbtack({ size: 14, weight: "Filled" })];
const trash = Trash2({ size: 14 });
const clipboard = Copy({ size: 14 });
const observer = new IntersectionObserver((entries) => {
  for (const { target, isIntersecting } of entries) {
    const group = target as HTMLElement;
    if (!group.isConnected || !editor.hidden || el("panel").hidden) continue;
    if (isIntersecting) mount(group);
    else if (group.childElementCount && !group.matches(":focus-within")) {
      group.style.height = group.getBoundingClientRect().height + "px";
      group.replaceChildren();
    }
  }
}, { root: cards, rootMargin: "200px" });

function mount(group: HTMLElement) {
  if (group.childElementCount) return;
  group.style.height = "auto";
  const start = Number(group.dataset.start);
  for (let i = start; i < Math.min(start + groupSize, visible.length); i++) {
    const c = visible[i];
    const card = document.createElement("article");
    card.dataset.id = c.id;
    card.style.viewTransitionName = "card-" + CSS.escape(c.id);
    card.className = "card" + (i === selected ? " active" : "");
    const name = c.title || c.body.trimStart().split("\n", 1)[0];
    const open = button("Edit " + name, "", () => openEditor(c, card), "open");
    const heading = document.createElement("strong"),
      excerpt = document.createElement("span");
    heading.textContent = name;
    excerpt.className = "excerpt";
    excerpt.textContent = c.body;
    open.append(heading, excerpt);
    const actions = document.createElement("div");
    actions.className = "actions";
    actions.append(
      button(
        c.favorite ? "Remove from favorites" : "Add to favorites",
        stars[c.favorite ? 1 : 0].cloneNode(true),
        () => persist({ ...c, favorite: c.favorite ? 0 : 1 }, "favorite"),
      ),
      button(
        c.pinned ? "Unpin" : "Pin",
        pins[c.pinned ? 1 : 0].cloneNode(true),
        () => persist({ ...c, pinned: c.pinned ? 0 : 1 }, "pinned"),
        c.pinned ? "" : "del",
      ),
      button(
        "Delete",
        trash.cloneNode(true),
        async () => {
          await persist(c, "delete");
          status.replaceChildren(
            "Deleted ",
            button("Undo delete", "Undo", async () => {
              await persist(c);
              notify("Restored");
            }),
          );
        },
        "del",
      ),
      button("Copy prompt", clipboard.cloneNode(true), () => copy(c), "copy"),
    );
    card.append(open);
    if (c.labels.length) {
      const labels = document.createElement("div");
      labels.className = "card-labels";
      for (const name of c.labels) {
        const label = document.createElement("span");
        label.className = "card-label";
        label.title = name;
        label.append(labelDot(name), name);
        labels.append(label);
      }
      card.append(labels);
    }
    card.append(actions);
    group.append(card);
  }
}

function cardAt(index: number) {
  const group = cards.children[Math.floor(index / groupSize)] as HTMLElement;
  mount(group);
  return group.children[index % groupSize] as HTMLElement;
}

function resetResults() {
  selected = 0;
  cards.scrollTop = 0;
  render(true);
}

function render(reset = false) {
  const filterButton = el("filter");
  filterButton.replaceChildren(filter ? labelDot(filter) : Tag({ size: 18 }));
  if (filter) filterButton.append(filter);
  filterButton.title = filter || "Filter by label";
  const query = search.value.trim().toLowerCase();
  const matches = rows.filter((r) =>
    (!onlyFavorites || r.favorite) &&
    (!filter || r.labels.includes(filter)) &&
    (!query || r.title.toLowerCase().includes(query) ||
      r.body.toLowerCase().includes(query) ||
      r.labels.some((v) => v.toLowerCase().includes(query)))
  );
  if (
    reset && matches.length && matches.length === visible.length &&
    matches.every((card, i) => card === visible[i])
  ) {
    cards.querySelector(".active")?.classList.remove("active");
    cardAt(0).classList.add("active");
    return;
  }
  visible = matches;
  selected = Math.min(selected, Math.max(0, visible.length - 1));
  observer.disconnect();
  const groups = document.createDocumentFragment();
  for (let i = 0; i < visible.length; i += groupSize) {
    const group = document.createElement("div");
    group.dataset.start = String(i);
    // Estimate until mounted. Wrapped labels can make a row taller.
    const lines = Math.ceil(Math.min(groupSize, visible.length - i) / 2);
    group.style.height = lines * 188 - 12 + "px";
    groups.append(group);
    observer.observe(group);
  }
  if (groups.firstElementChild) mount(groups.firstElementChild as HTMLElement);
  cards.replaceChildren(groups);
  const empty = el("empty");
  empty.hidden = visible.length > 0;
  empty.textContent = rows.length
    ? "No matching prompts"
    : "Your library is empty";
  if (!rows.length)
    empty.append(button("New prompt", "Create a prompt", () => edit(null)));
}
function openEditor(c: Card, card: HTMLElement) {
  card.style.viewTransitionName = "editing-surface";
  card.querySelector<HTMLElement>("strong")!.style.viewTransitionName =
    "editing-title";
  changeView(() => edit(c));
}
function edit(c: Card | null) {
  finishSharpen();
  editing = c;
  title.value = c?.title ?? "";
  body.value = c?.body ?? "";
  tag.value = "";
  assigned = new Map(
    (c?.labels ?? []).map((name) => [name, colors.get(name) ?? defaultColor]),
  );
  pendingColor = defaultColor;
  refreshLabels();
  el("library").hidden = true;
  el("add").hidden = true;
  el("cancel").hidden = false;
  editor.hidden = false;
  el("heading").textContent = c ? "Edit prompt" : "New prompt";
  rendered.hidden = true;
  body.hidden = false;
  el("preview").textContent = "Preview";
  status.textContent = "";
  body.focus();
}
function back() {
  finishSharpen();
  const origin = editing;
  changeView(() => {
    const index = origin ? visible.findIndex(c => c.id === origin.id) : -1;
    const target = index < 0 ? null : cardAt(index);
    if (target) {
      target.style.viewTransitionName = "editing-surface";
      target.querySelector<HTMLElement>("strong")!.style.viewTransitionName =
        "editing-title";
    }
    editor.hidden = true;
    rendered.replaceChildren();
    body.value = "";
    el("library").hidden = false;
    target?.scrollIntoView({ block: "nearest" });
    el("add").hidden = false;
    el("cancel").hidden = true;
    el("heading").textContent = "Nib";
    (
      target?.querySelector<HTMLButtonElement>(".open") ??
      (editing ? search : el("add"))
    ).focus({ preventScroll: true });
    void transition?.finished.then(() => {
      if (!target || !editor.hidden) return;
      target.style.viewTransitionName =
        "card-" + CSS.escape(target.dataset.id!);
      target.querySelector<HTMLElement>("strong")!.style.viewTransitionName =
        "";
    });
  });
}
const discardDialog = el<HTMLDialogElement>("discard-dialog");
discardDialog.addEventListener("close", async () => {
  if (discardDialog.returnValue === "save" && await saveEditor()) back();
  if (discardDialog.returnValue === "discard") back();
});
function cancel() {
  if (
    draftReady ||
    title.value !== (editing?.title ?? "") ||
    body.value !== (editing?.body ?? "") ||
    tag.value.trim() ||
    JSON.stringify([...assigned.keys()]) !==
      JSON.stringify(editing?.labels ?? []) ||
    [...assigned].some(
      ([name, value]) => value !== (colors.get(name) ?? defaultColor),
    )
  ) {
    discardDialog.returnValue = "keep";
    discardDialog.showModal();
    return;
  }
  back();
}
const rendered = el("rendered");
el("preview").onclick = async () => {
  body.hidden = !body.hidden;
  rendered.hidden = !body.hidden;
  el("preview").textContent = body.hidden ? "Edit" : "Preview";
  if (!body.hidden) return rendered.replaceChildren();
  const { preview } = await import("./features/editor/preview");
  if (!rendered.hidden && !editor.hidden) rendered.innerHTML = preview(body.value);
};
const sharpenButton = el<HTMLButtonElement>("sharpen");
sharpenButton.hidden = !desktop;
let request: string | undefined;
const draftText = el<HTMLTextAreaElement>("draft-text");
let draftReady = false;

function finishSharpen() {
  if (!request && !draftReady) return;
  if (request) void invoke("cancel_sharpen", { id: request }).catch(() => {});
  request = undefined;
  draftReady = false;
  draftText.hidden = true;
  draftText.value = "";
  el("draft-actions").hidden = true;
  el<HTMLButtonElement>("preview").disabled = false;
  sharpenButton.disabled = false;
  body.hidden = false;
  rendered.hidden = true;
  el("preview").textContent = "Preview";
}
body.addEventListener("input", finishSharpen);
el("draft-cancel").onclick = () => {
  finishSharpen();
  body.focus();
};
el("draft-apply").onclick = () => {
  if (!draftReady) return;
  body.value = draftText.value;
  finishSharpen();
  body.focus();
};
sharpenButton.onclick = async () => {
  const original = body.value;
  if (!original.trim()) {
    body.focus();
    return;
  }
  const id = crypto.randomUUID();
  request = id;
  draftText.value = "";
  draftText.readOnly = true;
  sharpenButton.disabled = true;
  el<HTMLButtonElement>("preview").disabled = true;
  body.hidden = false;
  rendered.hidden = true;
  el("draft-actions").hidden = false;
  el("draft-apply").hidden = true;
  el("draft-state").textContent = "Sharpening...";
  status.textContent = "";
  try {
    const { settings } = await invoke<{ settings: unknown }>("model_info");
    if (request !== id) return;
    if (!settings) {
      finishSharpen();
      await openSettings();
      return;
    }
    const chunks = new Channel<string>();
    let draft = "";
    let frame = 0;
    chunks.onmessage = (chunk) => {
      if (request !== id) return;
      draft += chunk;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (request !== id) return;
        body.hidden = true;
        draftText.hidden = false;
        draftText.value = draft;
      });
    };
    const result = await invoke<string>("sharpen_prompt", {
      id,
      text: original,
      chunks,
    });
    if (request !== id) return;
    request = undefined;
    draftReady = true;
    draftText.value = result;
    draftText.readOnly = false;
    draftText.hidden = false;
    body.hidden = true;
    el("draft-state").textContent = "Draft";
    el("draft-apply").hidden = false;
    if (!discardDialog.open) draftText.focus();
  } catch (error) {
    if (request !== id) return;
    finishSharpen();
    status.textContent = String(error);
    body.focus();
  }
};
el("add").replaceChildren(Add({ size: 18 }));
el("fold").replaceChildren(Minus({ size: 18 }));
el("add").onclick = () => edit(null);
el("cancel").replaceChildren(ChevronLeft({ size: 18 }));
el("cancel").onclick = cancel;
el("save").replaceChildren(Floppy({ size: 18 }));
editor.onsubmit = async (e) => {
  e.preventDefault();
  await saveEditor();
};
async function saveEditor() {
  if (request) {
    status.textContent = "Wait for Sharpen to finish or cancel it before saving.";
    return false;
  }
  const content = draftReady ? draftText.value : body.value;
  if (!content.trim()) {
    status.textContent = "Enter a prompt first.";
    (draftReady ? draftText : body).focus();
    return false;
  }
  const save = el<HTMLButtonElement>("save");
  if (save.disabled) return false;
  save.disabled = true;
  try {
    addLabel();
    for (const [name, value] of assigned) {
      if (colors.get(name) === value) continue;
      if (db)
        await db.execute(
          "INSERT OR REPLACE INTO labels(name,color) VALUES ($1,$2)",
          [name, value],
        );
      colors.set(name, value);
    }
    if (!db) localStorage.setItem("labelColors", JSON.stringify([...colors]));
    const saved: Card = {
      id: editing?.id ?? crypto.randomUUID(),
      title: title.value.trim(),
      labels: [...assigned.keys()],
      body: content,
      favorite: editing?.favorite ?? 0,
      pinned: editing?.pinned ?? 0,
      used: editing?.used ?? 0,
      updated: Date.now(),
    };
    await persist(saved);
    editing = saved;
    title.value = saved.title;
    el("heading").textContent = "Edit prompt";
    if (draftReady && draftText.value === content) {
      body.value = content;
      finishSharpen();
    }
    notify("Saved");
    return true;
  } catch (error) {
    status.textContent = String(error);
    return false;
  } finally {
    save.disabled = false;
  }
}
el("search-icon").append(Search3({ size: 18 }));
el("favorites").append(Star({ size: 18 }));
el("favorites").onclick = () => {
  onlyFavorites = !onlyFavorites;
  el("favorites").ariaPressed = String(onlyFavorites);
  el("favorites").replaceChildren(
    Star({ size: 18, weight: onlyFavorites ? "Filled" : "Outline" }),
  );
  changeView(resetResults);
};
el("filters").addEventListener("beforetoggle", (event) => {
  if (event.newState === "closed") return el("filters").replaceChildren();
  showFilters();
  const rect = el("filter").getBoundingClientRect();
  el("filters").style.right = innerWidth - rect.right + "px";
  el("filters").style.top = rect.bottom + 4 + "px";
});
el("add-label").append(Add({ size: 16 }));
el("add-label").onclick = addLabel;
el("pick-color").onclick = () => openPalette(el("pick-color"), null);
for (const [name, value] of presets) {
  const swatch = button(name, labelDot(name, value), () => applyColor(value));
  swatch.dataset.color = value;
  el("swatches").append(swatch);
}
color.onchange = () => applyColor(color.value);
tag.onkeydown = (e) => {
  if (e.key === "Enter" && !e.ctrlKey && !e.isComposing && e.keyCode !== 229) {
    e.preventDefault();
    addLabel();
  }
};
tag.oninput = () => {
  const name = tag.value.trim();
  const saved = assigned.get(name) ?? colors.get(name);
  if (saved) pendingColor = saved;
  el("pick-color").replaceChildren(labelDot("", pendingColor));
};
function dismissOutside(field: HTMLInputElement, options: HTMLElement) {
  const hide = () => {
    options.hidden = true;
    options.replaceChildren();
  };
  for (const event of ["pointerdown", "focusin"])
    document.addEventListener(event, (e) => {
      if (e.target !== field && !options.contains(e.target as Node)) hide();
    });
  window.addEventListener("blur", hide);
}
const historyPanel = el("search-history");
dismissOutside(search, historyPanel);
for (const field of [title, tag]) {
  const options = el(field.id + "-options");
  const shell = options.parentElement!;
  const show = () => {
    const names =
      field === title
        ? rows.map((r) => r.title)
        : [...colors.keys(), ...rows.flatMap((r) => r.labels)].filter(
            (name) => !assigned.has(name),
          );
    const query = field.value.trim().toLowerCase();
    options.replaceChildren();
    for (const name of new Set(names)) {
      if (!name || !name.toLowerCase().includes(query)) continue;
      const option = button(name, name, () => {
        field.value = name;
        if (field === tag) {
          pendingColor = colors.get(name) ?? defaultColor;
          addLabel();
        }
        options.hidden = true;
        field.focus();
      });
      if (field === tag) option.prepend(labelDot(name));
      options.append(option);
    }
    options.hidden = !options.childElementCount;
  };
  field.addEventListener("input", show);
  field.addEventListener("click", show);
  shell.addEventListener("keydown", (e) => {
    if (e.isComposing) return;
    if (e.key === "ArrowDown" && e.target === field) {
      e.preventDefault();
      show();
      options.querySelector("button")?.focus();
    } else if (e.key === "Escape" && !options.hidden) {
      e.preventDefault();
      e.stopPropagation();
      options.hidden = true;
      field.focus();
    }
  });
  dismissOutside(field, options);
}
let recentSearches: string[] = JSON.parse(
  localStorage.getItem("recentSearches") ?? "[]",
);
function rememberSearch() {
  const query = search.value.trim();
  if (!query) return;
  recentSearches = [
    query,
    ...recentSearches.filter((term) => term !== query),
  ].slice(0, 8);
  localStorage.setItem("recentSearches", JSON.stringify(recentSearches));
}
function showHistory() {
  const query = search.value.trim().toLowerCase();
  historyPanel.replaceChildren();
  for (const term of recentSearches.filter((t) =>
    t.toLowerCase().includes(query),
  )) {
    const row = document.createElement("div");
    const choose = button(term, term, () => {
      search.value = term;
      resetResults();
      search.focus();
      historyPanel.hidden = true;
    });
    const remove = button("Remove search: " + term, Xmark({ size: 14 }), () => {
      recentSearches = recentSearches.filter((t) => t !== term);
      localStorage.setItem("recentSearches", JSON.stringify(recentSearches));
      search.focus();
      showHistory();
    });
    row.append(choose, remove);
    historyPanel.append(row);
  }
  historyPanel.hidden = !historyPanel.childElementCount;
}
search.onclick = showHistory;
search.onchange = rememberSearch;
search.oninput = () => {
  showHistory();
  resetResults();
};
document.onkeydown = async (e) => {
  if (document.querySelector("dialog[open]")) return;
  if (e.isComposing || e.keyCode === 229) return;
  if (e.altKey && e.key === "ArrowDown" && document.activeElement === search) {
    e.preventDefault();
    showHistory();
    historyPanel.querySelector("button")?.focus();
    return;
  }
  if (!historyPanel.hidden && e.key === "Escape") {
    e.preventDefault();
    historyPanel.hidden = true;
    search.focus();
    return;
  }
  if (e.key === "Escape" && document.querySelector(":popover-open")) return;
  if (e.key === "Escape") {
    e.preventDefault();
    if (editor.hidden) void fold();
    else cancel();
    return;
  }
  if (!editor.hidden && e.ctrlKey && e.key === "Enter") {
    e.preventDefault();
    editor.requestSubmit();
    return;
  }
  if (document.activeElement !== search) return;
  if (e.key === "Enter") {
    transition?.skipTransition();
    if (transition) await transition.updateCallbackDone;
    if (visible[selected]) void copy(visible[selected]);
    else {
      rememberSearch();
      historyPanel.hidden = true;
    }
    return;
  }
  const delta = { ArrowDown: 2, ArrowUp: -2, ArrowRight: 1, ArrowLeft: -1 }[e.key];
  if (typeof delta === "number") {
    historyPanel.hidden = true;
    e.preventDefault();
    if (!visible.length) return;
    selected = Math.min(visible.length - 1, Math.max(0, selected + delta));
    cards.querySelector(".active")?.classList.remove("active");
    const active = cardAt(selected);
    active.classList.add("active");
    active.scrollIntoView({ block: "nearest" });
  }
};
window.onunhandledrejection = (e) => {
  status.textContent = "Action failed: " + String(e.reason);
};
async function start() {
  if (desktop) {
    db = await Database.load("sqlite:prompts.db");
    await db.execute(
      "CREATE TABLE IF NOT EXISTS prompts(id TEXT PRIMARY KEY,title TEXT NOT NULL,body TEXT NOT NULL,category TEXT NOT NULL,favorite INTEGER NOT NULL,pinned INTEGER NOT NULL DEFAULT 0,used INTEGER NOT NULL,updated INTEGER NOT NULL)",
    );
    await db.execute(
      "CREATE TABLE IF NOT EXISTS labels(name TEXT PRIMARY KEY, color TEXT NOT NULL)",
    );
    for (const label of await db.select<{ name: string; color: string }[]>(
      "SELECT name,color FROM labels",
    ))
      colors.set(label.name, label.color);
    const columns = await db.select<{ name: string }[]>(
      "PRAGMA table_info(prompts)",
    );
    if (!columns.some((column) => column.name === "labels_json"))
      await db.execute("ALTER TABLE prompts ADD COLUMN labels_json TEXT");
    const stored = await db.select<
      (Omit<Card, "labels"> & {
        category: string;
        labels_json: string | null;
      })[]
    >("SELECT * FROM prompts");
    rows = stored.map(({ category, labels_json, ...card }) => ({
      ...card,
      labels: labels_json
        ? JSON.parse(labels_json)
        : category
          ? [category]
          : [],
    }));
  } else {
    for (const [name, value] of JSON.parse(
      localStorage.getItem("labelColors") || "[]",
    ))
      colors.set(name, value);
    const stored: (Omit<Card, "labels"> & {
      labels?: string[];
      category?: string;
    })[] = JSON.parse(localStorage.getItem("prompts") || "[]");
    rows = stored.map(({ category, labels, ...card }) => ({
      ...card,
      labels: labels ?? (category ? [category] : []),
    }));
  }
  rows.sort(compareCards);
  render();
  fold = await setupWindow(() => {
    if (editor.hidden) {
      search.focus();
      search.select();
    } else body.focus();
  });
  search.focus();
}
void start();
