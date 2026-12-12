import { execFileSync } from "node:child_process";
import { chromium } from "playwright-core";
import { preview } from "vite";

const outDir = process.argv[2] ?? "dist";
const server = await preview({ build: { outDir }, preview: { host: "127.0.0.1", port: 0 } });
const browser = await chromium.launch({ channel: "msedge" });
try {
  const page = await browser.newPage({ viewport: { width: 416, height: 552 } });
  const client = await page.context().newCDPSession(page);
  await page.addInitScript(() => {
    document.startViewTransition = undefined;
    const cards = Array.from({ length: 2000 }, (_, i) => ({
      id: String(i), title: "Prompt " + i, labels: ["Label " + i % 8],
      body: "Example " + i + " " + "Make this clear and concise. ".repeat(16),
      favorite: i % 2, pinned: 0, used: 0, updated: 2000 - i,
    }));
    localStorage.setItem("prompts", JSON.stringify(cards));
  });
  await page.goto(server.resolvedUrls.local[0]);
  await page.waitForSelector(".card");
  await page.evaluate(() => document.fonts.ready);
  await client.send("HeapProfiler.collectGarbage");
  const heap = await client.send("Runtime.getHeapUsage");
  const cdp = await browser.newBrowserCDPSession();
  const { processInfo } = await cdp.send("SystemInfo.getProcessInfo");
  const ids = processInfo.filter(p => p.type === "renderer").map(p => Number(p.id));
  const workingSet = Number(execFileSync("powershell.exe", [
    "-NoProfile", "-Command",
    "(Get-Process -Id " + ids.join(",") + " | Measure-Object WorkingSet64 -Sum).Sum",
  ]));
  const timings = await page.evaluate(() => {
    const search = document.getElementById("search");
    const cards = document.getElementById("cards");
    const time = action => {
      const start = performance.now();
      action();
      void cards.scrollHeight;
      return performance.now() - start;
    };
    const arrows = [], broad = [], changing = [];
    for (let i = 0; i < 5; i++) {
      arrows.push(time(() => search.dispatchEvent(new KeyboardEvent("keydown", {
        key: "ArrowDown", bubbles: true,
      }))));
      broad.push(time(() => {
        search.value = i % 2 ? "example" : "exam";
        search.dispatchEvent(new Event("input"));
      }));
    }
    for (const term of ["example 1", "example", "example 2", "example", "example 1"]) {
      changing.push(time(() => {
        search.value = term;
        search.dispatchEvent(new Event("input"));
      }));
    }
    return { arrows, broad, changing };
  });
  console.log({ outDir, renderers: ids.length, workingSet, heap, timings });
} finally {
  await browser.close();
  server.httpServer.close();
}
