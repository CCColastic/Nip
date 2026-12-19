const reduced = matchMedia("(prefers-reduced-motion: reduce)");
const easing = "cubic-bezier(.32,.72,0,1)";

export function setupTabs(select: (view: string) => void) {
  const tabs = document.querySelector<HTMLElement>(".tabs")!;
  const line = document.getElementById("underline")!;
  const buttons = tabs.querySelectorAll("button");
  function align() {
    const active = tabs.querySelector<HTMLElement>('[aria-pressed="true"]')!;
    if (!active.offsetWidth) return;
    line.style.transform = `translateX(${active.offsetLeft}px) scaleX(${active.offsetWidth})`;
  }
  const observer = new ResizeObserver(align);
  for (const tab of buttons) {
    observer.observe(tab);
    tab.onclick = () => {
      for (const other of buttons) other.ariaPressed = String(tab === other);
      align();
      select(tab.id);
    };
  }
  align();
}

export function anchorMenu(trigger: HTMLButtonElement, menu: HTMLElement) {
  trigger.popoverTargetElement = menu;
  menu.addEventListener("toggle", () => {
    if (menu.matches(":popover-open") && trigger.matches(":focus-visible")) {
      menu.querySelector("button")?.focus({ preventScroll: true });
    }
  });
  menu.addEventListener("beforetoggle", (event) => {
    if (event.newState !== "open") return;
    const r = trigger.getBoundingClientRect();
    const above = r.bottom + 176 > innerHeight && r.top > innerHeight - r.bottom;
    const space = above ? r.top : innerHeight - r.bottom;
    menu.style.maxHeight = Math.max(48, space - 16) + "px";
    menu.style.top = above ? "auto" : r.bottom + 4 + "px";
    menu.style.bottom = above ? innerHeight - r.top + 4 + "px" : "auto";
    menu.style.right = innerWidth - Math.max(Math.min(innerWidth - 12, 232), r.right) + "px";
    menu.style.transformOrigin = `right ${above ? "bottom" : "top"}`;
  });
  menu.onkeydown = (event) => {
    if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const choices = [...menu.querySelectorAll("button")];
    const i = choices.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? choices.length - 1 :
      (i + (event.key === "ArrowDown" ? 1 : -1) + choices.length) % choices.length;
    choices[next]?.focus();
  };
}

// Measure only the mounted cards and never add a frame of latency to typing.
export function rearrange(grid: HTMLElement, update: () => void) {
  if (reduced.matches || grid.closest("[inert], [hidden]")) return update();
  const rect = grid.getBoundingClientRect();
  const before = new Map<string, DOMRect>();
  for (const card of grid.querySelectorAll<HTMLElement>(".card")) {
    const box = card.getBoundingClientRect();
    if (box.bottom > rect.top && box.top < rect.bottom) before.set(card.dataset.id!, box);
  }
  update();
  const cards = [...grid.querySelectorAll<HTMLElement>(".card")];
  const after = cards.map(card => card.getBoundingClientRect());
  cards.forEach((card, i) => {
    const box = after[i];
    if (box.bottom <= rect.top || box.top >= rect.bottom) return;
    const start = before.get(card.dataset.id!);
    const x = start ? start.left - box.left : 0;
    const y = start ? start.top - box.top : 0;
    if (start && !x && !y) return;
    const from = !start || (x && y)
      ? { opacity: 0.4, transform: "translateY(5px)" }
      : { transform: `translate(${x}px, ${y}px)` };
    card.animate([from, { opacity: 1, transform: "none" }], { duration: 180, easing });
  });
}

let reveal: Animation | undefined;
export function revealEditor(editor: HTMLElement, card: HTMLElement | null, opening: boolean) {
  const current = reveal && getComputedStyle(editor).clipPath;
  reveal?.cancel();
  reveal = undefined;
  editor.inert = !opening;
  editor.hidden = false;
  if (reduced.matches) {
    editor.hidden = !opening;
    return;
  }
  const box = editor.getBoundingClientRect();
  const r = card?.getBoundingClientRect() ?? {
    top: box.top, left: box.right - 32, bottom: box.top + 32, right: box.right,
  };
  const inset = [r.top - box.top, box.right - r.right, box.bottom - r.bottom, r.left - box.left]
    .map(n => Math.max(0, n) + "px").join(" ");
  const small = `inset(${inset} round 16px)`;
  const full = "inset(0px 0px 0px 0px round 12px)";
  const from = current && current !== "none" ? current : opening ? small : full;
  const animation = editor.animate(
    [{ clipPath: from }, { clipPath: opening ? full : small }],
    { duration: opening ? 240 : 180, easing },
  );
  reveal = animation;
  animation.onfinish = () => {
    if (reveal !== animation) return;
    editor.hidden = !opening;
    reveal = undefined;
  };
}
