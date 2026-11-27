// @ts-nocheck
/*
 * Settings › Resources and Settings › Feedback mock
 * (docs/DESIGN_SETTINGS_RESOURCES.md, docs/DESIGN_IN_APP_FEEDBACK.md): the
 * real Mallard app on mock IPC with the README demo data, opened on Settings
 * the way a user opens it, with the proposed group mounted after Local data
 * and the Feedback page beside the Settings page.
 *
 *   /mockups/settings-resources/live.html?variant=a|b&theme=light|dark&lang=en|zh
 *        &heading=resources|help&update=newest|ready&scroll=resources|privacy|top
 *        &view=settings|feedback&draft=bug|idea&send=ok|offline|limit|expired|badimage
 *        &layer=1|2&ticket=fbt_q7k2m9|fbt_w3n5r9|fbt_6n2w7j   (2: replies; ticket opens a thread)
 *
 * Nothing leaves: a web link names the page it would open, and Send decodes
 * the raw multipart body `send_feedback` received and answers as `send`
 * says. <html data-shot-ready="1"> is set once it settles.
 */
import { mockIPC, mockWindows } from "@tauri-apps/api/mocks";
import * as demo from "../readme-shots/fixtures";
import "./resources.css";

const params = new URLSearchParams(window.location.search);
const variant = params.get("variant") === "b" ? "b" : "a";
const theme = params.get("theme") === "dark" ? "dark" : "light";
const language = params.get("lang") === "zh" ? "zh-CN" : "en";
const heading = params.get("heading") === "help" ? "help" : "resources";
const update = params.get("update") === "ready" ? "ready" : "newest";
const scroll = params.get("scroll") ?? "resources";
const view = params.get("view") === "feedback" ? "feedback" : "settings";
const draft = params.get("draft") === "bug" ? "bug" : params.get("draft") === "idea" ? "idea" : null;
const sendMode = ["offline", "limit", "expired", "badimage"].includes(params.get("send") ?? "") ? params.get("send") : "ok";
const VERSION = "1.0.10";
const ORIGIN = "https://mallard-ai.com";
const layer = params.get("layer") === "2" ? 2 : 1;
const ticketParam = params.get("ticket");

/* Layer 2: the tickets this machine sent, as its receipts and the service's
   threads would give them. `read_through` is the receipt's own record of
   what the reporter has seen. */
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const zh = language === "zh-CN";
const BUG_SHOTS = ["/mockups/review-footer/bug-light.png", "/mockups/review-footer/after-a.png"];
const local = {
  fbt_q7k2m9: {
    reference: "Q7K2M9", kind: "bug", status: "seen", read_through: Date.now() - 2 * DAY,
    messages: [
      {
        id: "fbm_1", author: "reporter", created_at: Date.now() - 2 * DAY, images: BUG_SHOTS,
        body: zh
          ? "下载一直停在“正在从 Mallard Cloud 读取最新版本”，不会结束。重命名项目文件夹之后开始出现，重启 Mallard 也没有用。\n\n日志里能看到下载开始了，之后十分钟没有任何动静。"
          : "Pull stops at “Reading the latest version from Mallard Cloud” and never finishes. It started after I renamed the project folder. Restarting Mallard didn’t help.\n\nThe Logs drawer shows the Pull starting, then nothing for ten minutes.",
      },
      {
        id: "fbm_2", author: "team", team_login: "ada", created_at: Date.now() - 3 * HOUR,
        body: zh
          ? "谢谢你的截图！这是下载在匹配重命名后的项目文件夹时的一个问题，已在 1.0.11 修复，Mallard 会在一两天内提示更新。\n\n在那之前，把文件夹改回原来的名字就能完成下载。说明在这里：https://mallard-ai.com/docs/push-and-pull"
          : "Thanks for the screenshots! This is a bug in how Pull matches a renamed project folder. It’s fixed in 1.0.11, which Mallard will offer as an update in a day or two.\n\nUntil then, renaming the folder back lets Pull finish. More on Pull here: https://mallard-ai.com/docs/push-and-pull",
      },
    ],
  },
  fbt_w3n5r9: {
    reference: "W3N5R9", kind: "idea", status: "seen", read_through: Date.now() - 6 * DAY,
    messages: [{
      id: "fbm_3", author: "reporter", created_at: Date.now() - 6 * DAY, images: [],
      body: zh ? "希望可以把某个会话置顶，这样我常用的那个会话总在最上面。" : "Let me pin a session to the top of the list, so the one I keep coming back to is always first.",
    }],
  },
  fbt_6n2w7j: {
    reference: "6N2W7J", kind: "bug", status: "closed", read_through: Date.now() - 19 * DAY,
    messages: [
      { id: "fbm_4", author: "reporter", created_at: Date.now() - 21 * DAY, images: [], body: zh ? "重置 Mallard 之后窗口一直是白的，退出再打开才恢复。" : "Reset Mallard left the window white until I quit and opened it again." },
      { id: "fbm_5", author: "team", team_login: "ada", created_at: Date.now() - 19 * DAY, body: zh ? "已在 1.0.7 修复，谢谢反馈！这条先关闭，如果再出现，直接在这里回复。" : "Fixed in 1.0.7, thanks for the report! Closing this one; reply here if it comes back." },
    ],
  },
};
const summary = (ticket_id: string) => {
  const ticket = local[ticket_id];
  const last = ticket.messages.at(-1);
  return {
    ticket_id, reference: ticket.reference, kind: ticket.kind, status: ticket.status,
    first_message: ticket.messages[0].body,
    last_message_at: last.created_at,
    last_author: last.author,
    team_replies: ticket.messages.filter((message) => message.author === "team").length,
    seen: ticket.status !== "new",
    unread: ticket.messages.filter((message) => message.author === "team" && message.created_at > ticket.read_through).length,
  };
};

try {
  for (const key of Object.keys(window.localStorage)) {
    if (key.startsWith("mallard.")) window.localStorage.removeItem(key);
  }
  window.localStorage.setItem("mallard.theme", theme);
  window.localStorage.setItem("mallard.language", language);
} catch {
  /* Rendering still works; the app falls back to System. */
}

const unhandled = new Set<string>();

const handlers: Record<string, (args: any) => unknown> = {
  // Shell start-up.
  get_host_identity_status: () => demo.hostIdentity,
  get_project_sync_config: () => demo.config,
  recover_startup_state: () => null,
  list_local_projects: () => [demo.registration],
  list_setup_drafts: () => ({ drafts: [], warnings: [] }),
  list_storage_setup_drafts: () => ({ drafts: [], warnings: [] }),
  list_project_repository_kinds: () => ({ [demo.PROJECT_ID]: true }),
  list_agent_providers: () => demo.agentProviders,
  list_storage_providers: () => demo.storageProviders,
  list_provider_profiles: () => demo.profiles,
  list_project_bindings: () => [demo.binding],
  // The README fixture predates the file limit; the defaults read truer here.
  get_app_settings: () => ({
    ...demo.appSettings,
    update_check_enabled: true,
    project_file_limit_bytes: 512 * 1024 * 1024,
  }),
  set_ui_language: () => null,
  take_app_link: () => null,
  prepare_app_update: () => ({ current_version: VERSION, ready_version: update === "ready" ? "1.0.11" : null }),
  "plugin:app|version": () => VERSION,
  "plugin:app|name": () => "Mallard",
  "plugin:app|tauri_version": () => "2.8.5",
  "plugin:path|resolve_directory": () => "/Users/demo",

  // Library (empty).
  list_catalog_scopes: () => [],
  list_catalog_capabilities: () => [],
  list_catalog_resource_profiles: () => [],
  list_catalog_storage_repositories: () => [],

  // Project page behind Settings.
  get_project: () => demo.projectDetail,
  get_bundle_inventory: () => demo.inventory(),
  get_sibling_bundle_status: () => ({ state: "none" }),
  refresh_project_activity: () => null,
  get_project_activity: () => demo.activity(),
  watch_project_git: () => null,
  unwatch_project_git: () => null,
  list_remote_bundle_snapshots: () => [],

  // Settings.
  get_activity_log_stats: () => ({
    total_bytes: 48_213,
    file_count: 3,
    oldest_ts: demo.NOW - 9 * 86_400,
    newest_ts: demo.NOW - 3_600,
    policy: { schema: 1, retention_days: 30, max_total_bytes: 100 * 1024 * 1024 },
  }),
  query_activity_logs: () => ({ entries: [], next_cursor: null }),
  get_local_state_summary: () => ({
    root_path: "/Users/demo/.mallard",
    file_count: 214,
    total_bytes: 18_400_000,
    backups_bytes: 3_100_000,
  }),
  inspect_provider_cli: (args) => ({
    provider: args?.provider ?? "codex",
    selected_path: null,
    launcher: `/opt/homebrew/bin/${args?.provider ?? "codex"}`,
    executable: `/opt/homebrew/bin/${args?.provider ?? "codex"}`,
    source: "shell_path",
    error: null,
  }),

  // What would leave the app.
  "plugin:opener|open_url": (args) => {
    window.dispatchEvent(new CustomEvent("mock-open-url", { detail: String(args?.url ?? "") }));
    return null;
  },
  send_feedback: (body) => answerFeedback(body),
  list_feedback_threads: () => {
    window.dispatchEvent(new CustomEvent("mock-feedback-checked"));
    return Object.keys(local).map(summary).sort((a, b) => b.last_message_at - a.last_message_at);
  },
  get_feedback_thread: (args) => {
    const ticket = local[args?.ticketId];
    // A copy, as the IPC's serialization would hand back.
    return ticket ? { ...summary(args.ticketId), reference: ticket.reference, messages: ticket.messages.map((message) => ({ ...message })) } : Promise.reject(new Error("not_found"));
  },
  mark_feedback_read: (args) => {
    const ticket = local[args?.ticketId];
    if (ticket) ticket.read_through = Date.now();
    return null;
  },
  send_feedback_reply: (body) => answerReply(body),
};

const formatSize = (bytes: number) => (bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`);

/**
 * Where Rust would stand: the raw multipart body arrives without its
 * headers (the IPC mock drops them), so the boundary is read from the
 * body's first line. Shows what would go on to the service, then answers
 * as `send` says.
 */
async function answerFeedback(body) {
  const bytes = body instanceof Uint8Array ? body : new Uint8Array(body);
  const boundary = new TextDecoder().decode(bytes.slice(0, 200)).split("\r\n")[0].replace(/^--/, "");
  const form = await new Response(bytes, { headers: { "content-type": `multipart/form-data; boundary=${boundary}` } }).formData();
  const parts = [...form.entries()].map(([name, value]) => (typeof value === "string"
    ? { name, value: value.length > 120 ? `${value.slice(0, 120)}…` : value }
    : { name, file: `${value.name} · ${value.type} · ${formatSize(value.size)}` }));
  const sendAs = window.__mockFeedbackSendAs;
  const refused = sendMode === "limit" ? "429 feedback_limit_reached"
    : sendMode === "expired" && sendAs ? "401 authentication_required"
      : sendMode === "badimage" ? "400 invalid_request"
        : sendMode === "offline" ? "no answer: Mallard Cloud unreachable"
          : null;
  window.dispatchEvent(new CustomEvent("mock-feedback-sent", {
    detail: {
      url: `${ORIGIN}/v1/feedback`,
      headers: [
        ["Content-Type", `multipart/form-data; boundary=${boundary.slice(0, 16)}…`],
        ["Content-Length", formatSize(bytes.length)],
        ["X-Mallard-Client", `Mallard/${VERSION} (macos; aarch64)`],
        ...(sendAs ? [["Authorization", `Bearer •••••• (@${sendAs})`]] : []),
      ],
      parts,
      answer: refused ?? "201 Created",
    },
  }));
  await new Promise((resolve) => setTimeout(resolve, 700));
  if (refused) {
    throw new Error(sendMode === "limit" ? "feedback_limit_reached"
      : sendMode === "expired" ? "authentication_required"
        : sendMode === "badimage" ? "invalid_request"
          : "unreachable");
  }
  const reference = Math.random().toString(36).slice(2, 8).toUpperCase().padEnd(6, "X");
  const ticket_id = `fbt_${reference.toLowerCase()}`;
  local[ticket_id] = {
    reference, kind: String(form.get("kind")), status: "new", read_through: Date.now(),
    messages: [{
      id: `fbm_${reference}`, author: "reporter", created_at: Date.now(), body: String(form.get("body")),
      images: form.getAll("image").map((file) => URL.createObjectURL(file as File)),
    }],
  };
  return { ticket_id, reference, sent_at: Date.now() };
}

window.isTauri = true;
mockWindows("main");
mockIPC((command, args) => {
  const handler = handlers[command];
  if (handler) return handler(args);
  if (command.startsWith("plugin:")) return null;
  if (!unhandled.has(command)) {
    unhandled.add(command);
    console.warn(`[settings-resources] unhandled command: ${command}`, args);
  }
  return null;
}, { shouldMockEvents: true });
window.__settingsResourcesUnhandled = unhandled;

/** Layer 2's reply: the raw multipart body again, sent with the ticket's own key. */
async function answerReply(body) {
  const bytes = body instanceof Uint8Array ? body : new Uint8Array(body);
  const boundary = new TextDecoder().decode(bytes.slice(0, 200)).split("\r\n")[0].replace(/^--/, "");
  const form = await new Response(bytes, { headers: { "content-type": `multipart/form-data; boundary=${boundary}` } }).formData();
  const ticketId = window.__mockFeedbackTicket;
  const ticket = local[ticketId];
  const parts = [...form.entries()].map(([name, value]) => (typeof value === "string"
    ? { name, value: value.length > 120 ? `${value.slice(0, 120)}…` : value }
    : { name, file: `${value.name} · ${value.type} · ${formatSize(value.size)}` }));
  const refused = sendMode === "limit" ? "429 feedback_limit_reached" : sendMode === "offline" ? "no answer: Mallard Cloud unreachable" : null;
  window.dispatchEvent(new CustomEvent("mock-feedback-sent", {
    detail: {
      url: `${ORIGIN}/v1/feedback/${ticketId}/messages`,
      headers: [
        ["Content-Type", `multipart/form-data; boundary=${boundary.slice(0, 16)}…`],
        ["Content-Length", formatSize(bytes.length)],
        ["X-Mallard-Client", `Mallard/${VERSION} (macos; aarch64)`],
        ["X-Mallard-Feedback-Key", "•••••• (this Mac’s receipt)"],
      ],
      parts,
      answer: refused ?? (ticket?.status === "closed" ? "201 Created · ticket reopened" : "201 Created"),
    },
  }));
  await new Promise((resolve) => setTimeout(resolve, 600));
  if (refused) throw new Error(sendMode === "limit" ? "feedback_limit_reached" : "unreachable");
  const message = {
    id: `fbm_${Date.now()}`, author: "reporter", created_at: Date.now(), body: String(form.get("body")),
    images: form.getAll("image").map((file) => URL.createObjectURL(file as File)),
  };
  ticket.messages.push(message);
  if (ticket.status === "closed") ticket.status = "new";
  ticket.read_through = Date.now();
  return message;
}

/* Mount exactly as src/main.tsx does, after the mocks exist. */
const React = await import("react");
const ReactDOM = await import("react-dom/client");
const { applyUiLanguage } = await import("../../src/i18n");
const { applyPlatform } = await import("../../src/platform");
const { applyThemeChoice, getThemeChoice } = await import("../../src/preferences");
const { default: App } = await import("../../src/App");
const { mountResources } = await import("./ResourcesMock");
const { mountFeedback, openFeedback, openTicket, sampleDraft, subscribeUnread } = await import("./FeedbackMock");

applyPlatform();
applyThemeChoice(getThemeChoice());
applyUiLanguage();
ReactDOM.createRoot(document.getElementById("root")).render(
  React.createElement(React.StrictMode, null, React.createElement(App)),
);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function until(label: string, test: () => unknown, timeoutMs = 15_000) {
  const started = performance.now();
  for (;;) {
    const value = test();
    if (value) return value;
    if (performance.now() - started > timeoutMs) throw new Error(`timed out waiting for ${label}`);
    await sleep(50);
  }
}

async function settle() {
  await document.fonts.ready;
  await Promise.race([
    Promise.all(document.getAnimations()
      .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
      .map((animation) => animation.finished.catch(() => null))),
    sleep(1_500),
  ]);
  document.getAnimations().forEach((animation) => {
    if (animation.effect?.getTiming().iterations !== Infinity) animation.finish();
  });
  await sleep(300);
}

// The sidebar's Settings tab, as a user opens it.
const settingsTab = () => document.querySelectorAll(".sidebar-root-tabs button")[3] as HTMLButtonElement | undefined;
await until("shell", () => settingsTab() && !settingsTab().disabled && !document.querySelector(".sync-startup-screen"));
settingsTab().click();
const section = await until("settings page", () => document.querySelector(".sync-settings-page > .profile-links-section"));
await until("local data readout", () => !document.querySelector(".sync-settings-page .loading-bone, .sync-settings-page [class*='bone']"));

document.documentElement.dataset.mockMoveVersion = "1";
mountResources(section, { variant, heading, update });
await until("resources group", () => document.getElementById("settings-resources"));
await mountFeedback(section.parentElement as HTMLElement, await sampleDraft(draft), layer === 2);
/* Layer 2: an unread reply also marks the sidebar's Settings tab. */
const markSettingsTab = (count: number) => settingsTab()?.toggleAttribute("data-mock-unread", count > 0);
subscribeUnread(markSettingsTab);
markSettingsTab(Object.keys(local).map(summary).reduce((sum, ticket) => sum + (layer === 2 ? ticket.unread : 0), 0));
if (view === "feedback" && ticketParam && local[ticketParam]) {
  openTicket(ticketParam);
  await until("thread", () => document.querySelector(".feedback-msg"));
} else if (view === "feedback") {
  openFeedback();
  await until("feedback page", () => document.getElementById("feedback-title"));
  await until("sample images", () => !draft || document.querySelectorAll(".feedback-thumbs img").length > 0, 5_000).catch(() => null);
}
await settle();

/* Scroll the page's own pane, not with scrollIntoView: inside the specimen's
   frames that would scroll the specimen too. */
if (scroll !== "top" && view === "settings") {
  const scroller = document.querySelector(".sync-settings-page") as HTMLElement;
  const group = document.getElementById(scroll === "privacy" ? "settings-privacy" : "settings-resources")?.closest("section");
  if (scroller && group) {
    const top = group.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop;
    scroller.scrollTop = scroll === "privacy"
      ? top - 16
      : top - Math.max(16, (scroller.clientHeight - group.offsetHeight) / 2);
  }
}
document.documentElement.dataset.shotReady = "1";
