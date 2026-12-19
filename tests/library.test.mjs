import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { chromium } from "playwright-core";
import { preview } from "vite";

const server = await preview({ preview: { host: "127.0.0.1", port: 0 } });
after(() => server.httpServer.close());
const browser = await chromium.launch({ channel: "msedge" });
after(() => browser.close());
const url = server.resolvedUrls.local[0];
const viewport = { width: 416, height: 552 };

test("all localized release links use the renamed repository and the same tag", () => {
  const { version } = JSON.parse(readFileSync("package.json", "utf8"));
  const releases = "https://github.com/CCColastic/Nip/releases/";
  for (const path of ["README.md", "README.zh-CN.md"]) {
    const links = readFileSync(path, "utf8").match(/https:\/\/github\.com\/[^)\s]+\/releases\/[^)\s]+/g);
    assert.deepEqual(links?.sort(), [
      releases + "download/v" + version + "/Nib.exe",
      releases + "download/v" + version + "/Nib_" + version + "_x64-offline-setup.exe",
      releases + "download/v" + version + "/Nib_" + version + "_x64-setup.exe",
      releases + "tag/v" + version,
    ]);
  }
});

test("independent card actions commute on legacy SQLite rows", async t => {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`
    CREATE TABLE prompts(id TEXT PRIMARY KEY, title TEXT, body TEXT, category TEXT,
      favorite INTEGER, pinned INTEGER, used INTEGER, updated INTEGER);
    INSERT INTO prompts VALUES ('1','Title','Full prompt','Old',0,0,0,1)
  `);
  const page = await browser.newPage({ viewport });
  await page.exposeFunction("sql", (command, { query, values }) => {
    const stmt = db.prepare(query);
    if (command === "plugin:sql|select") return stmt.all();
    const args = Object.fromEntries(values.map((v, i) => ["$" + (i + 1), v]));
    return [stmt.run(args).changes, 0];
  });
  await page.addInitScript(() => {
    window.isTauri = true;
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" } },
      transformCallback: callback => callback,
      async invoke(command, args) {
        if (command === "plugin:sql|load") return args.db;
        if (command.startsWith("plugin:sql|")) return window.sql(command, args);
        if (command === "plugin:window|current_monitor") return null;
      },
    };
  });
  for (const reverse of [false, true]) {
    for (const initial of [0, 1]) {
      db.prepare("UPDATE prompts SET favorite=?, pinned=?").run(initial, initial);
      await page.goto(url);
      await page.locator(".actions").evaluate((el, reverse) => {
        const [star, pin] = el.children;
        for (const button of (reverse ? [pin, star] : [star, pin])) button.click();
      }, reverse);
      const labels = initial ? ["Add to favorites", "Pin"] : ["Remove from favorites", "Unpin"];
      await page.waitForFunction(names => names.every(name =>
        document.querySelector('[title="' + name + '"]')), labels, { timeout: 3000 });
      const row = db.prepare("SELECT * FROM prompts").get();
      assert.deepEqual([row.favorite, row.pinned], [1 - initial, 1 - initial]);
      assert.equal(row.body, "Full prompt");
      assert.equal(await page.textContent(".card-label"), "Old");
    }
  }
  await page.close();
});

test("filtering, ordering and navigation agree with a full list", async () => {
  const page = await browser.newPage({ viewport });
  await page.addInitScript(() => { document.startViewTransition = undefined; });
  await page.goto(url);
  for (const size of [0, 1, 11, 12, 13, 25, 101]) {
    const rows = Array.from({ length: size }, (_, i) => ({
      id: String(i), title: i % 2 ? "Foo " + i : "", body: "中文\n" + i,
      labels: ["Blue", "Red", "Long label", "🌱"].slice(0, i % 5),
      pinned: +(i % 5 === 1), favorite: i % 2, used: i % 3, updated: i,
    }));
    await page.evaluate(data => localStorage.setItem("prompts", JSON.stringify(data)), rows);
    await page.reload();
    const ordered = rows.sort((a, b) =>
      b.pinned - a.pinned || b.used - a.used || b.updated - a.updated);
    for (const favorites of [false, true]) {
      if (favorites) await page.click("#favorites");
      for (const term of ["  fOO ", "中文", "RED", "🌱", "missing", ""]) {
        const expected = ordered.filter(r => (!favorites || r.favorite) &&
          [r.title, r.body, ...r.labels].some(v =>
            v.toLowerCase().includes(term.trim().toLowerCase())));
        await page.fill("#search", term);
        const actual = await page.evaluate(count => {
          const ids = [];
          for (let i = 0; i <= count; i++) {
            ids.push(document.querySelector(".card.active")?.dataset.id ?? null);
            document.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight" }));
          }
          return ids;
        }, expected.length);
        assert.deepEqual(actual, [...expected.map(r => r.id), expected.at(-1)?.id ?? null]);
      }
    }
  }
  await page.close();
});

async function tilesPage(t, reducedMotion = "no-preference") {
  const page = await browser.newPage({ viewport, reducedMotion });
  t.after(() => page.close());
  await page.addInitScript(() => {
    const rows = ["First", "Second", "Third", "Fourth"].map((title, i) => ({
      id: String(i), title, body: "Review {{diff}} " + title + "\n".repeat(3) + "End",
      pinned: +(i < 2), favorite: i % 2, used: 0, updated: 4 - i,
      labels: [i === 1 ? "Work" : "Code", "More labels"],
    }));
    localStorage.setItem("prompts", JSON.stringify(rows));
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: async text => { window.copied = text; } },
    });
  });
  await page.goto(url);
  await page.waitForSelector(".card");
  return page;
}

test("Tiles combines pinned, favorites, search and label filters without delaying copy", async t => {
  const page = await tilesPage(t);
  const ids = () => page.locator(".card").evaluateAll(cards => cards.map(c => c.dataset.id));
  assert.deepEqual(await ids(), ["0", "1", "2", "3"]);
  assert.equal(await page.locator(".open svg").count(), 0);
  assert.equal(await page.locator(".variable").first().textContent(), "{{diff}}");
  assert.equal(await page.locator("#cards").evaluate(el => el.scrollHeight), await page.locator("#cards").evaluate(el => el.clientHeight));
  await page.click("#pinned");
  assert.deepEqual(await ids(), ["0", "1"]);
  await page.click("#filter");
  await page.click('#filters [title="Code"]');
  assert.deepEqual(await ids(), ["0"]);
  await page.click("#favorites");
  assert.deepEqual(await ids(), ["3"]);
  await page.keyboard.press("Enter");
  await page.waitForSelector(".copy.copied");
  assert.equal(await page.evaluate(() => window.copied), "Review {{diff}} Fourth\n\n\nEnd");
  await page.fill("#search", "second");
  assert.deepEqual(await ids(), []);
  await page.click("#empty button");
  assert.deepEqual(await ids(), ["0", "1", "3", "2"]);
  assert.equal(await page.locator('.tabs [aria-pressed="true"]').getAttribute("id"), "all");
});

test("Tiles accepts an immediate reversal and respects reduced motion", async t => {
  for (const mode of ["no-preference", "reduce"]) {
    const page = await tilesPage(t, mode);
    const animations = await page.evaluate(() => {
      const open = document.querySelector(".open");
      const back = document.querySelector("#cancel");
      open.click();
      back.click();
      open.click();
      return document.querySelector("#editor").getAnimations().length;
    });
    assert.equal(animations, mode === "reduce" ? 0 : 1);
    await page.waitForFunction(() => !document.querySelector("#editor").getAnimations().length);
    assert.equal(await page.evaluate(() => document.activeElement.id), "body");
    await page.keyboard.press("Escape");
    await page.waitForSelector("#editor", { state: "hidden" });
    assert.equal(await page.locator(".open:focus").count(), 1);
    await page.locator(".more").first().focus();
    await page.keyboard.press("Enter");
    await page.waitForSelector(".actions:popover-open button:focus");
    await page.keyboard.press("ArrowDown");
    assert.equal(await page.locator(".actions button:focus").getAttribute("title"), "Unpin");
    await page.keyboard.press("Escape");
    assert.equal(await page.locator(".more:focus").count(), 1);
  }
});

test("scrolling, editing, undo and reload preserve prompt identity and Markdown", async () => {
  const page = await browser.newPage({ viewport });
  await page.goto(url);
  await page.evaluate(() => localStorage.setItem("prompts", JSON.stringify(
    Array.from({ length: 601 }, (_, i) => ({
      id: String(i), title: "Card " + i, body: "Initial", category: "Legacy",
      pinned: 0, favorite: 0, used: 0, updated: 601 - i,
    })),
  )));
  await page.reload();
  await page.locator("#cards").evaluate(el => { el.scrollTop = el.scrollHeight; });
  await page.click('[data-id="600"] .open');
  await page.waitForSelector("#editor");
  assert.equal(await page.inputValue("#title"), "Card 600");
  assert.equal(await page.textContent("#assigned"), "Legacy");
  for (const text of ["  中文\n\n", "**bold**\n<img src=x>", "🖋 {request}"]) {
    await page.fill("#body", text);
    await page.click("#preview");
    await page.waitForSelector("#rendered:not(:empty)");
    assert.equal(await page.locator("#rendered img").count(), 0);
    await page.click("#preview");
    await page.click("#save");
    assert.equal(await page.inputValue("#body"), text);
    assert.equal(await page.isVisible("#editor"), true);
  }
  await page.fill("#body", "unsaved");
  await page.click("#cancel");
  await page.click('[value="keep"]');
  assert.equal(await page.inputValue("#body"), "unsaved");
  await page.click("#cancel");
  await page.click('[value="discard"]');
  await page.waitForSelector('[data-id="600"]');
  await page.click('[data-id="600"] .more');
  await page.click('[data-id="600"] [title="Delete"]');
  await page.click('[title="Undo delete"]');
  await page.reload();
  await page.click("#filter");
  await page.click('#filters [title="Legacy"]');
  await page.waitForSelector('#filter[title="Legacy"]');
  assert.equal(await page.locator(".card").first().getAttribute("data-id"), "600");
  assert.equal(await page.locator(".excerpt").first().textContent(), "🖋 {request}");
  assert.ok(await page.locator(".card").count() < 40);
  await page.close();
});

test("folding and opening stay on the work area, cancelled streams cannot replace a draft", async () => {
  const page = await browser.newPage({ viewport });
  await page.addInitScript(() => {
    if (!sessionStorage.monitor) return;
    const { position, size, scaleFactor, anchor } = JSON.parse(sessionStorage.monitor);
    const monitor = { position, size, scaleFactor, workArea: { position, size } };
    if (anchor) localStorage.anchor = JSON.stringify(anchor);
    window.requests = [];
    window.box = {};
    window.isTauri = true;
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" } },
      transformCallback: callback => callback,
      async invoke(command, args) {
        switch (command) {
          case "plugin:sql|load": return args.db;
          case "plugin:sql|execute": return [0, 0];
          case "plugin:sql|select": return [];
          case "plugin:window|available_monitors": return [monitor];
          case "plugin:window|outer_position":
          case "plugin:window|outer_size": return window.box;
          case "plugin:window|set_size": Object.assign(window.box, args.value.size); break;
          case "plugin:window|set_position": Object.assign(window.box, args.value.position); break;
          case "model_info": return { settings: {} };
          case "sharpen_prompt":
            return new Promise(resolve => window.requests.push({ resolve, chunks: args.chunks }));
        }
      },
    };
    Element.prototype.animate = () => ({ finished: Promise.resolve(), cancel() {} });
  });
  await page.goto(url);
  for (const scaleFactor of [1, 1.25, 2]) {
    for (const [width, height] of [[320, 240], [1920, 1080]]) {
      for (const [x, y] of [[-width, 0], [-1, height - 1], [-width / 2, height / 2]]) {
        await page.evaluate(m => { sessionStorage.monitor = JSON.stringify(m); }, {
          position: { x: -width, y: 0 }, size: { width, height }, scaleFactor, anchor: { x, y },
        });
        await page.goto(url);
        await page.waitForFunction(() => window.box.x !== undefined);
        await page.keyboard.press("Escape");
        await page.waitForSelector("#orb");
        const orb = await page.evaluate(() => window.box);
        await page.locator("#orb").evaluate(el => el.click());
        await page.waitForSelector("#panel");
        const panel = await page.evaluate(() => window.box);
        for (const rect of [orb, panel]) {
          assert.ok(rect.x >= -width && rect.y >= 0);
          assert.ok(rect.x + rect.width <= 0 && rect.y + rect.height <= height);
        }
        assert.equal(panel.x, Math.max(-width, orb.x + orb.width - panel.width));
        assert.equal(panel.y, Math.min(orb.y, height - panel.height));
      }
    }
  }
  await page.click("#add");
  await page.fill("#body", "original");
  for (const parts of [["one"], ["a", "b", "c"], ["🖋", "\n", "{request}"]]) {
    await page.click("#sharpen");
    await page.click("#draft-cancel");
    await page.click("#sharpen");
    await page.evaluate(chunks => {
      const [stale, active] = window.requests;
      stale.chunks.onmessage("stale");
      stale.resolve("stale");
      for (const part of chunks) active.chunks.onmessage(part);
    }, parts);
    await page.waitForSelector("#draft-text");
    assert.equal(await page.inputValue("#draft-text"), parts.join(""));
    await page.evaluate(() => {
      window.requests[1].resolve("finished");
      window.requests = [];
    });
    await page.waitForSelector("#draft-apply");
    assert.equal(await page.inputValue("#draft-text"), "finished");
    await page.click("#draft-cancel");
    assert.equal(await page.inputValue("#body"), "original");
  }
  await page.close();
});
