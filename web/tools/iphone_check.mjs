// Walks through the app in WebKit (Safari's engine) at iPhone size: example → finished notes → Ask → reload → typing → delete and undo → a shared link.
// CI runs it on every push. By hand: npm i --no-save playwright && npx playwright install webkit && node web/tools/iphone_check.mjs [chromium]
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as playwright from "playwright";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), OUT = process.env.SHOTS;
const TYPES = { ".js": "text/javascript", ".mjs": "text/javascript", ".html": "text/html", ".css": "text/css", ".json": "application/json", ".webmanifest": "application/manifest+json", ".svg": "image/svg+xml", ".png": "image/png", ".wasm": "application/wasm" };
const server = http.createServer((q, s) => {
  const f = path.join(ROOT, path.normalize(decodeURIComponent(q.url.split(/[?#]/)[0])).replace(/\/$/, "/index.html"));
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { s.statusCode = 404; return s.end(); }
  s.setHeader("content-type", TYPES[path.extname(f)] || "application/octet-stream"); fs.createReadStream(f).pipe(s);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const kind = process.argv[2] || "webkit";
const browser = await playwright[kind].launch({ timeout: 60000 });
let failed = 0;
const check = (ok, what) => { console.log(ok ? "ok  " : "FAIL", what); if (!ok) failed++; };
try {
  const context = await browser.newContext({ ...playwright.devices["iPhone 14"], defaultBrowserType: undefined });
  context.setDefaultTimeout(20000);
  const page = await context.newPage(), errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(e.message));
  // The screenshot tool adds its own style, which our content policy refuses. That message is the tool's, not the app's.
  const shot = async (name) => { if (!OUT) return; const n = errors.length; await page.screenshot({ path: path.join(OUT, `${name}.png`) }); await page.waitForTimeout(200); errors.length = n; };
  const fits = async (where) => check(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${where}: nothing sticks out sideways`);
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  check(await page.locator("#btn-new").isVisible(), "home opens with New note");
  await fits("home"); await shot("home");
  await page.click("#btn-sample"); await page.click('[data-sample="launch"]');
  await page.click("#btn-skip");
  await page.locator("#enhanced").getByText("January 20th").first().waitFor();
  check(true, "an example's finished notes open"); await fits("notes"); await shot("notes");
  await page.fill("#ask-input", "What did we decide about pricing?"); await page.press("#ask-input", "Enter");
  await page.locator("#chat").getByText(/still open/i).first().waitFor();
  check(true, "Ask says pricing is still open"); await fits("answer"); await shot("ask");
  await page.waitForTimeout(800); await page.reload();
  await page.locator("#enhanced").getByText("January 20th").first().waitFor();
  check(true, "the note is still there after a reload");
  const line = page.locator("#enhanced .nl-text", { hasText: "survey closes" }).first(), close = page.locator("#btn-panel-close");
  if (await close.isVisible()) await close.tap();
  await line.scrollIntoViewIfNeeded(); await line.tap();
  await page.evaluate(() => getSelection().collapse(document.activeElement.firstChild, document.activeElement.textContent.length));
  await page.keyboard.type(" at noon"); await page.keyboard.press("Enter"); await page.keyboard.type("Ask who sends it");
  await shot("typing"); await page.evaluate(() => document.activeElement.blur());
  const now = await page.evaluate(() => window.__app.meeting.enhanced.lines.filter((l) => l.edited).map((l) => l.body));
  check(/at noon$/.test(now[0]) && now[1] === "Ask who sends it", `typing in the full notes changes a line and adds one (${now.join(" / ")})`); await fits("typing");
  await page.locator('summary[aria-label="More"]').tap(); await page.locator("#btn-delete").tap();
  await page.locator("#toast button").tap();
  await page.locator("#library-list button.t").first().waitFor();
  check(true, "a deleted note comes back with Undo");
  await page.locator("#library-list button.t").first().tap();
  await page.locator('summary[aria-label="Share"]').tap(); await page.locator("#btn-share-send").tap();
  await page.locator("#share-link:enabled").waitFor(); await fits("sending"); await shot("send");
  const link = await page.evaluate(async () => { let copied; navigator.clipboard.writeText = async (t) => { copied = t; }; document.getElementById("share-link").click(); await new Promise((r) => setTimeout(r, 200)); return copied; });
  await page.goto(link); await page.locator("#shared-body").getByText("January 20th").first().waitFor();
  check(true, `a shared link (${link.length} characters) opens the note`); await fits("shared note"); await shot("shared");
  await page.locator("#shared-save").tap(); await page.locator("#enhanced").getByText("January 20th").first().waitFor();
  check(true, "and can be saved to your own notes");
  check(!errors.length, `no errors in the console${errors.length ? `: ${errors.join(" | ")}` : ""}`);
} catch (e) { check(false, e.message.split("\n").slice(0, 4).join(" ")); }
await browser.close(); server.close();
process.exit(failed ? 1 : 0);
