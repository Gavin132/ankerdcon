/**
 * Does the app ever stay a white page? Builds it against a fake server, makes single requests hang or fail, reloads and
 * says what is on screen after a while. `npm run white-page [-- part-of-a-name]`; AT=3,10,45 sets the moments (seconds).
 * Needs Playwright's Chromium (`npx playwright install chromium`). docs/local-development.md#white-page.
 */
import { execSync } from "node:child_process";
import fs, { existsSync, readdirSync } from "node:fs";
import http from "node:http";
import os, { homedir } from "node:os";
import path, { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const FRONTEND = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = fs.mkdtempSync(path.join(os.tmpdir(), "ankerd-white-page-"));
const PORT = 4599;
const TYPES = { ".js": "text/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json", ".webp": "image/webp", ".png": "image/png" };

execSync(`npx vite build --logLevel warn --outDir "${DIST}" --emptyOutDir`, {
  cwd: FRONTEND,
  stdio: "inherit",
  env: { ...process.env, VITE_SUPABASE_URL: `http://localhost:${PORT}/sb`, VITE_SUPABASE_PUBLISHABLE_KEY: "test-key" },
});

// A fault is [regex on the path, "hang" | "fail" | status, how many times].
let faults = [];
const ME = { id: "u1", name: "Test", is_admin: false, onboarding_completed: true, aliases: [] };
const server = http.createServer((req, res) => {
  const url = req.url.split("?")[0];
  const fault = faults.find((f) => f[2] > 0 && f[0].test(url));
  if (fault) {
    fault[2]--;
    if (fault[1] === "hang") return;
    if (fault[1] === "fail") return req.socket.destroy();
    res.writeHead(fault[1]); return res.end("x");
  }
  const json = (body) => { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify(body)); };
  if (url.startsWith("/sb/")) return json(url.includes("/token") ? session(3600) : session(3600).user);
  if (url === "/api/health") return json({ ok: true });
  if (url === "/api/users/me") return json(ME);
  if (url.startsWith("/api/")) return json([]);
  let file = path.join(DIST, url);
  if (!file.startsWith(DIST) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    if (url.startsWith("/assets/")) { res.writeHead(404); return res.end(); }
    file = path.join(DIST, "index.html");
  }
  res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream", "cache-control": "no-store" });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(PORT, r));

function session(seconds) {
  const exp = Math.floor(Date.now() / 1000) + seconds;
  const b = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return { access_token: `${b({ alg: "HS256" })}.${b({ sub: "u1", exp })}.x`, refresh_token: "r", token_type: "bearer", expires_in: seconds, expires_at: exp,
    user: { id: "u1", aud: "authenticated", email: "t@example.test", app_metadata: {}, user_metadata: {} } };
}

function installedBrowser() {
  const root = process.env.PLAYWRIGHT_BROWSERS_PATH
    ?? (process.platform === "win32" ? join(process.env.LOCALAPPDATA ?? homedir(), "ms-playwright")
      : process.platform === "darwin" ? join(homedir(), "Library/Caches/ms-playwright") : join(homedir(), ".cache/ms-playwright"));
  if (!existsSync(root)) return null;
  const exe = process.platform === "win32" ? "chrome-headless-shell.exe" : "chrome-headless-shell";
  const folder = process.platform === "win32" ? "chrome-headless-shell-win64" : process.platform === "darwin" ? "chrome-headless-shell-mac-arm64" : "chrome-headless-shell-linux64";
  const found = readdirSync(root).filter((d) => d.startsWith("chromium_headless_shell-")).sort().reverse()
    .map((d) => join(root, d, folder, exe)).find((p) => existsSync(p));
  return found ?? null;
}

const browser = await chromium.launch().catch((e) => {
  // The browser this Playwright expects is not installed: an older downloaded one does as well.
  const fallback = installedBrowser();
  if (!fallback) throw e;
  return chromium.launch({ executablePath: fallback });
});
const BASE = `http://localhost:${PORT}`;

/** What is on screen: a flat page is a tiny PNG. */
async function look(page) {
  try {
    const png = await page.screenshot({ timeout: 2000 });
    if (png.length < 6000) return "BLANK";
    const text = await page.evaluate(() => (document.querySelector("[role=alert] h1") ? "[kan-niet-starten message]" : document.querySelector("[data-boot]") ? "[logo]" : document.body.innerText.replace(/\s+/g, " ").slice(0, 44) || "[no text]"));
    return text;
  } catch { return "no-paint"; }
}

async function run(name, { setup, during = [], session: sec = 3600, at = (process.env.AT ?? "3,10,45").split(",").map(Number) }) {
  faults = [];
  const context = await browser.newContext({ viewport: { width: 390, height: 780 } });
  const page = await context.newPage();
  await page.goto(`${BASE}/manifest.json`);
  await page.evaluate((s) => localStorage.setItem("sb-localhost-auth-token", JSON.stringify(s)), session(3600));
  await page.goto(BASE);
  await page.waitForTimeout(4500); // app up, service worker installed, assets cached
  await page.reload(); await page.waitForTimeout(3500);
  if (sec !== 3600) await page.evaluate((s) => localStorage.setItem("sb-localhost-auth-token", JSON.stringify(s)), session(sec));
  await page.evaluate(() => sessionStorage.removeItem("ankerd-splash-shown"));
  if (setup) await setup(page, context);
  faults = during.map(([re, how, n]) => [re, how, n ?? 999]);
  const start = Date.now();
  page.reload({ timeout: 60000 }).catch(() => {});
  const seen = [];
  for (const t of at) {
    await page.waitForTimeout(Math.max(0, t * 1000 - (Date.now() - start)));
    seen.push(`${t}s: ${await look(page)}`);
  }
  console.log(`\n## ${name}\n   ${seen.join("\n   ")}`);
  faults = [];
  await context.close();
}

/** Drop matching files from the service worker's caches, as a trimmed or cleared cache would. */
const uncache = (re) => (page) => page.evaluate(async (source) => {
  const match = new RegExp(source);
  for (const name of await caches.keys()) { const c = await caches.open(name); for (const k of await c.keys()) if (match.test(new URL(k.url).pathname)) await c.delete(k); }
}, re.source);

const CSS = /\/assets\/index-\w+\.css$/, JS = /\/assets\/index-\w+\.js$/, HUB = /\/assets\/HubPage-\w+\.js$/, GUARD = /\/boot-guard\.js$/;
const scenarios = {
  control: {},
  "css hangs once, not cached": { setup: uncache(CSS), during: [[CSS, "hang", 1]] },
  "css hangs, not cached": { setup: uncache(CSS), during: [[CSS, "hang"]] },
  "css fails, not cached": { setup: uncache(CSS), during: [[CSS, "fail"]] },
  "app script fails, not cached": { setup: uncache(JS), during: [[JS, "fail"]] },
  "page chunk fails, not cached": { setup: uncache(HUB), during: [[HUB, "fail", 2]] },
  "boot-guard hangs, not cached": { setup: uncache(GUARD), during: [[GUARD, "hang"]] },
  "session expired, login server hangs": { session: -60, during: [[/^\/sb\//, "hang"]] },
  "session expired, login server down": { session: -60, during: [[/^\/sb\//, "fail"]] },
  "session expired, login server 500": { session: -60, during: [[/^\/sb\//, 500]] },
  "api hangs": { during: [[/^\/api\//, "hang"]] },
  "api 401 and login server hangs": { during: [[/^\/api\//, 401], [/^\/sb\//, "hang"]] },
  "server does not answer at all": { during: [[/./, "hang"]] },
  "server gone": { during: [[/./, "fail"]] },
  "another tab holds the login lock": { setup: async (page, context) => {
    const other = await context.newPage(); await other.goto(`${BASE}/manifest.json`);
    await other.evaluate(() => { navigator.locks.request("lock:sb-localhost-auth-token", () => new Promise(() => {})); });
    await page.bringToFront();
  } },
};
const only = process.argv.slice(2);
for (const [name, s] of Object.entries(scenarios)) if (!only.length || only.some((o) => name.includes(o))) await run(name, s);
await browser.close();
server.closeAllConnections();
server.close();
fs.rmSync(DIST, { recursive: true, force: true });
