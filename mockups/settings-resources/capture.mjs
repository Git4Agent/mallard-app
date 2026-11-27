// Captures the Settings › Resources and Feedback mocks, and the website's
// feedback inbox harness, through headless Chrome at 2x into out/. Adapted
// from mockups/readme-shots/capture.mjs.
//
//   node mockups/settings-resources/capture.mjs [shot ...]
//
// The app shots need the mock's Vite server on :1447 (`npx vite --port 1447
// --strictPort`, or "mallard-mockups" in .claude/launch.json); the admin shots
// need the website's on :5173 ("managed-cloud-web", which serves
// mallardInternal/cloudflare/managed-cloud/web). Each shot runs in a fresh
// Chrome profile under SHOTS_TMP (default: the OS temp folder) and waits for
// <html data-shot-ready="1">. `click` is a selector pressed before the
// capture, `then` a script run after it.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const BASE = "http://localhost:1447/mockups/settings-resources/live.html";
const ADMIN = "http://localhost:5173/feedback-admin-harness.html";
const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, "out");
mkdirSync(outDir, { recursive: true });
const scratch = process.env.SHOTS_TMP ?? tmpdir();

const closeInspector = "document.querySelector('.mock-inspector .btn')?.click()";
const all = [
  { name: "a-light-en", query: { variant: "a", theme: "light", lang: "en" } },
  { name: "b-light-en", query: { variant: "b", theme: "light", lang: "en" } },
  { name: "a-dark-zh-update-ready", query: { variant: "a", theme: "dark", lang: "zh", update: "ready" } },
  { name: "b-dark-zh-help", query: { variant: "b", theme: "dark", lang: "zh", heading: "help" } },
  { name: "privacy-after-move-light-en", query: { variant: "a", theme: "light", lang: "en", scroll: "privacy" } },
  { name: "feedback-light-en-bug-draft", query: { view: "feedback", draft: "bug", theme: "light", lang: "en" } },
  { name: "feedback-light-en-sent", query: { view: "feedback", draft: "bug", theme: "light", lang: "en" }, click: ".feedback-send" },
  { name: "feedback-dark-zh-limit", query: { view: "feedback", draft: "idea", theme: "dark", lang: "zh", send: "limit" }, click: ".feedback-send", then: closeInspector },
  { name: "admin-inbox-light", url: `${ADMIN}?theme=light`, width: 1280, height: 860 },
  { name: "admin-ticket-light", url: `${ADMIN}?theme=light&path=/super-admin/feedback/fbt_7k2m9q`, width: 1280, height: 860 },
  { name: "admin-inbox-dark", url: `${ADMIN}?theme=dark`, width: 1280, height: 860 },
  { name: "admin-super-admin-light", url: `${ADMIN}?theme=light&path=/super-admin`, width: 1280, height: 520 },
  // Layer 2: replies in the ticket.
  { name: "replies-settings-light-en", query: { variant: "a", theme: "light", lang: "en", layer: "2" } },
  { name: "replies-list-light-en", query: { view: "feedback", theme: "light", lang: "en", layer: "2" }, then: "document.querySelector('main.feedback-page').scrollTop = 99999" },
  { name: "replies-thread-light-en", query: { view: "feedback", theme: "light", lang: "en", layer: "2", ticket: "fbt_q7k2m9" } },
  { name: "replies-thread-dark-zh", query: { view: "feedback", theme: "dark", lang: "zh", layer: "2", ticket: "fbt_q7k2m9" } },
  { name: "admin-thread-light", url: `${ADMIN}?theme=light&path=/super-admin/feedback/fbt_9w3n5r&reply=${encodeURIComponent("好的，侧边栏也会一起显示置顶的会话。")}`, width: 1280, height: 1080 },
];
const wanted = process.argv.slice(2);
const shots = wanted.length ? all.filter(({ name }) => wanted.includes(name)) : all;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function devtoolsPort(profile) {
  const file = join(profile, "DevToolsActivePort");
  for (let i = 0; i < 200; i += 1) {
    if (existsSync(file)) {
      const [port] = readFileSync(file, "utf8").split("\n");
      if (port) return Number(port);
    }
    await sleep(100);
  }
  throw new Error("Chrome did not report a DevTools port");
}

function connect(url) {
  const socket = new WebSocket(url);
  let nextId = 1;
  const pending = new Map();
  const listeners = [];
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message));
      else resolve(message.result);
    } else if (message.method) {
      listeners.forEach((listener) => listener(message));
    }
  });
  const opened = new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  return {
    opened,
    send(method, params = {}) {
      const id = nextId++;
      socket.send(JSON.stringify({ id, method, params }));
      return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
    },
    on(listener) { listeners.push(listener); },
    close() { socket.close(); },
  };
}

async function shoot({ name, query, url, click, then, width = 1200, height = 784 }) {
  const lang = query?.lang === "zh" ? "zh-CN" : "en-US";
  const profile = mkdtempSync(join(scratch, "resources-shot-"));
  const chrome = spawn(CHROME, [
    "--headless=new",
    "--disable-gpu",
    "--hide-scrollbars",
    "--no-first-run",
    "--no-default-browser-check",
    `--user-data-dir=${profile}`,
    "--remote-debugging-port=0",
    `--lang=${lang}`,
    "--force-device-scale-factor=2",
    `--window-size=${width},${height}`,
    "about:blank",
  ], { stdio: "ignore" });
  const problems = [];
  try {
    const port = await devtoolsPort(profile);
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const page = targets.find((target) => target.type === "page");
    const cdp = connect(page.webSocketDebuggerUrl);
    await cdp.opened;
    cdp.on((message) => {
      if (message.method === "Runtime.exceptionThrown") {
        problems.push(`exception: ${message.params.exceptionDetails?.exception?.description ?? message.params.exceptionDetails?.text}`);
      }
      if (message.method === "Runtime.consoleAPICalled" && ["error", "warning"].includes(message.params.type)) {
        problems.push(`${message.params.type}: ${message.params.args.map((arg) => arg.value ?? arg.description ?? "").join(" ").slice(0, 300)}`);
      }
    });
    await cdp.send("Runtime.enable");
    await cdp.send("Page.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: false });
    await cdp.send("Page.navigate", { url: url ?? `${BASE}?${new URLSearchParams(query)}` });
    let state = null;
    for (let i = 0; i < 300; i += 1) {
      const { result } = await cdp.send("Runtime.evaluate", {
        expression: "document.documentElement.dataset.shotReady ?? null",
        returnByValue: true,
      });
      state = result.value;
      if (state) break;
      await sleep(100);
    }
    if (state !== "1") throw new Error(`harness never became ready (${state})`);
    if (click) {
      const { result } = await cdp.send("Runtime.evaluate", {
        expression: `(() => { const node = document.querySelector(${JSON.stringify(click)}); node?.click(); return Boolean(node); })()`,
        returnByValue: true,
      });
      if (!result.value) throw new Error(`nothing matches ${click}`);
      await sleep(1_200);
    }
    if (then) {
      await cdp.send("Runtime.evaluate", { expression: then });
      await sleep(400);
    }
    // Images and the settle after the ready mark.
    await sleep(500);
    const { result: audit } = await cdp.send("Runtime.evaluate", {
      expression: `({
        unhandled: [...(window.__settingsResourcesUnhandled ?? [])],
        leaks: [...new Set([...document.body.outerHTML.matchAll(/\\/Users\\/(?!demo\\b)[A-Za-z0-9._-]+/g)].map((m) => m[0]))],
        lang: document.documentElement.lang,
        theme: document.documentElement.dataset.theme ?? null,
      })`,
      returnByValue: true,
    });
    const shot = await cdp.send("Page.captureScreenshot", { format: "png" });
    writeFileSync(join(outDir, `${name}.png`), Buffer.from(shot.data, "base64"));
    cdp.close();
    console.log(`${name}.png`, JSON.stringify(audit.value), problems.length ? `\n  ${problems.join("\n  ")}` : "");
  } finally {
    chrome.kill("SIGKILL");
    await sleep(300);
    rmSync(profile, { recursive: true, force: true });
  }
}

for (const shot of shots) {
  await shoot(shot);
}
