import { invoke, isTauri } from "@tauri-apps/api/core";
import {
  getCurrentWindow,
  currentMonitor,
  availableMonitors,
  PhysicalPosition,
  PhysicalSize,
} from "@tauri-apps/api/window";
import { listen } from "@tauri-apps/api/event";

export const desktop = isTauri();
export async function setupWindow(focus: () => void) {
  const orb = document.querySelector<HTMLButtonElement>("#orb")!;
  const panel = document.querySelector<HTMLElement>("#panel")!;
  if (!desktop) {
    document.querySelector<HTMLElement>("#fold")!.hidden = true;
    return async () => {};
  }
  document.documentElement.classList.add("desktop");
  const win = getCurrentWindow();
  let collapsed = false;
  let anchor = JSON.parse(localStorage.getItem("anchor") || "null") as {
    x: number;
    y: number;
  } | null;
  let buttonOrb: { x: number; y: number } | null = null;
  async function placement(collapsedSize: boolean, fromOrb = false) {
    const monitors = anchor ? await availableMonitors() : [];
    const monitor =
      monitors.find(
        (m) =>
          anchor &&
          anchor.x >= m.position.x &&
          anchor.x < m.position.x + m.size.width &&
          anchor.y >= m.position.y &&
          anchor.y < m.position.y + m.size.height,
      ) ?? (await currentMonitor());
    if (!monitor) return;
    const { position: p, size: s } = monitor.workArea,
      scale = monitor.scaleFactor;
    const center = anchor ?? { x: p.x + s.width - 1, y: p.y + s.height / 2 };
    const docked = !buttonOrb && Math.min(center.x - p.x, p.x + s.width - center.x) < 32 * scale;
    document.body.classList.toggle("docked", docked);
    function bounds({ x, y }: typeof center, w: number, h: number) {
      const width = Math.min(s.width, Math.round(w * scale));
      const height = Math.min(s.height, Math.round(h * scale));
      return {
        width, height,
        x: Math.round(Math.max(p.x, Math.min(p.x + s.width - width, x - width / 2))),
        y: Math.round(Math.max(p.y, Math.min(p.y + s.height - height, y - height / 2))),
      };
    }
    const small = bounds(buttonOrb ?? center, docked ? 16 : 48, 48);
    const full = bounds(center, 416, 552);
    if (fromOrb) {
      const left = small.x + small.width - full.width;
      full.x = Math.max(p.x, left);
      full.y = Math.min(small.y, p.y + s.height - full.height);
      originOffset = `translate(${(left - full.x) / scale}px, ${(small.y - full.y) / scale}px)`;
      inset = `0px 0px ${(full.height - small.height) / scale}px ${(full.width - small.width) / scale}px`;
      return full;
    } else if (collapsedSize && !panel.hidden) {
      // Folding targets the actual open panel, including a corner-anchored panel.
      const [position, size] = await Promise.all([
        win.outerPosition(),
        win.outerSize(),
      ]);
      Object.assign(full, {
        x: position.x,
        y: position.y,
        width: size.width,
        height: size.height,
      });
    }
    originOffset = "translate(0px, 0px)";
    inset = [
      small.y - full.y,
      full.x + full.width - small.x - small.width,
      full.y + full.height - small.y - small.height,
      small.x - full.x,
    ]
      .map((n) => n / scale + "px")
      .join(" ");
    return collapsedSize ? small : full;
  }
  let inset = "0px";
  let originOffset = "translate(0px, 0px)";
  async function place(box: Awaited<ReturnType<typeof placement>>) {
    if (!box) return;
    await win.setSize(new PhysicalSize(box.width, box.height));
    await win.setPosition(new PhysicalPosition(box.x, box.y));
  }
  let revision = 0;
  let motion: Animation | undefined;
  async function morph(opening: boolean, keyboard: boolean) {
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const from = reduced
      ? { opacity: 0 }
      : {
          clipPath: "inset(" + inset + " round 24px)",
          transform: originOffset,
        };
    const to = reduced
      ? { opacity: 1 }
      : { clipPath: "inset(0px round 24px)", transform: "translate(0px, 0px)" };
    const current = motion && {
      clipPath: getComputedStyle(panel).clipPath,
      opacity: getComputedStyle(panel).opacity,
      transform: getComputedStyle(panel).transform,
    };
    motion?.cancel();
    const animation = panel.animate(
      [current || (opening ? from : to), opening ? to : from],
      {
        duration: reduced ? 150 : keyboard ? 160 : 260,
        easing: "cubic-bezier(.32,.72,0,1)",
        fill: "both",
      },
    );
    motion = animation;
    await animation.finished.catch(() => {});
  }
  async function open(keyboard = false) {
    const id = ++revision;
    const opening = collapsed || !!motion;
    collapsed = false;
    await invoke("remember");
    if (id !== revision) return;
    if (opening) {
      orb.style.visibility = "hidden";
      if (!orb.hidden) await place(await placement(false, true));
      orb.style.visibility = "";
    }
    if (id !== revision) return;
    orb.hidden = true;
    panel.hidden = false;
    const finished = opening ? morph(true, keyboard) : undefined;
    await win.setFocusable(true);
    await win.setFocus();
    if (id !== revision) return;
    focus();
    await finished;
    if (id === revision) {
      motion?.cancel();
      motion = undefined;
    }
  }
  async function fold(atButton = false) {
    if (collapsed) return;
    const id = ++revision;
    collapsed = true;
    if (atButton) {
      const rect = document.getElementById("fold")!.getBoundingClientRect();
      const [position, scale] = await Promise.all([
        win.outerPosition(),
        win.scaleFactor(),
      ]);
      if (id !== revision) return;
      buttonOrb = {
        x: position.x + (rect.left + rect.width / 2) * scale,
        y: position.y + (rect.top + rect.height / 2) * scale,
      };
    }
    const box = await placement(true);
    if (id !== revision) return;
    await morph(
      false,
      document.activeElement?.matches(":focus-visible") ?? false,
    );
    if (id !== revision) return;
    await win.setFocusable(false);
    if (id !== revision) return;
    await place(box);
    if (id !== revision) return;
    panel.hidden = true;
    orb.hidden = false;
    motion?.cancel();
    motion = undefined;
    await invoke("restore");
  }
  function drag(e: PointerEvent) {
    if (
      e.button !== 0 ||
      (e.currentTarget !== orb &&
        e.target instanceof Element &&
        e.target.closest("button, .tools"))
    )
      return;
    const source = e.currentTarget as HTMLElement;
    let dragged = false;
    source.setPointerCapture(e.pointerId);
    const release = () => {
      source.onpointermove = null;
      source.onpointerup = null;
    };
    if (source === orb) {
      // A non-activating WebView can lose pointer capture before pointerup.
      void invoke("wait_for_drop").then(() => {
        release();
        if (!dragged && collapsed) void open();
      });
    } else source.onpointerup = release;
    source.onpointermove = async (move) => {
      if (!(move.buttons & 1)) return;
      if (Math.hypot(move.screenX - e.screenX, move.screenY - e.screenY) < 4)
        return;
      dragged = true;
      release();
      await win.startDragging();
      await invoke("wait_for_drop");
      const [p, s, m] = await Promise.all([win.outerPosition(), win.outerSize(), currentMonitor()]);
      let x = p.x + s.width / 2;
      if (m && p.x <= m.workArea.position.x + 16 * m.scaleFactor)
        x = m.workArea.position.x;
      else if (
        m &&
        p.x + s.width >=
          m.workArea.position.x + m.workArea.size.width - 16 * m.scaleFactor
      )
        x = m.workArea.position.x + m.workArea.size.width - 1;
      buttonOrb = null;
      anchor = { x, y: p.y + s.height / 2 };
      localStorage.setItem("anchor", JSON.stringify(anchor));
      await place(await placement(collapsed));
    };
  }
  orb.onpointerdown = drag;
  orb.onclick = (e) => {
    if (e.detail === 0) void open();
  };
  for (const handle of document.querySelectorAll<HTMLElement>("[data-window-drag]")) {
    handle.onpointerdown = drag;
  }
  document.querySelector<HTMLButtonElement>("#fold")!.onclick = () =>
    fold(true);
  await listen("open-panel", () => open(true));
  await place(await placement(false));
  return fold;
}
