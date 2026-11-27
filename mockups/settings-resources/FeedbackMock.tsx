// @ts-nocheck
/*
 * The proposed Settings › Feedback page (docs/DESIGN_IN_APP_FEEDBACK.md),
 * mock-only. While it is open it stands in for SettingsPage: the real
 * Settings bar and page are hidden, and this view draws the real SyncPathBar
 * with the Settings crumb as the way back, and its page in a `main` of the
 * workspace's own, so the workspace's rules draw it as they draw Settings.
 *
 * Layer 1 is the composer: Send builds the multipart body the shipped page
 * would and hands it to `send_feedback` as a raw IPC body. Layer 2 adds the
 * replies: the tickets this machine sent (`list_feedback_threads`), a
 * ticket's thread (`get_feedback_thread`, `mark_feedback_read`), and an
 * answer to it (`send_feedback_reply`, raw multipart again). The harness
 * answers every command and shows what Rust would send on.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import { IconBug, IconBulb, IconChevronRight, IconPhotoPlus, IconSend, IconX } from "@tabler/icons-react";
import { invoke } from "@tauri-apps/api/core";
import SyncPathBar from "../../src/components/sync-review/SyncPathBar";
import { NoticeZone } from "../../src/components/notice/Notice";
import { openExternalUrl } from "../../src/components/project-sync/externalLink";
import { t, uiLanguage } from "../../src/i18n";
import { isMacOS } from "../../src/platform";

export const ACCOUNT_LOGIN = "mallard-demo";
const MAX_IMAGES = 3;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];
const EXTENSIONS = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };

const WORDS = {
  en: {
    feedback: "Feedback",
    title: "New feedback",
    type: "Type",
    idea: "Idea",
    bug: "Bug",
    placeholder: { idea: "Tell us your idea. What would it let you do?", bug: "What happened, and what did you expect?" },
    message: "Message",
    addImage: "Add an image",
    removeImage: (n) => `Remove image ${n}`,
    send: "Send",
    sending: "Sending…",
    sendTitle: "Send to the Mallard team (⌘↩)",
    limits: "Up to 3 images, 10 MB each. You can paste a screenshot. Images are sent as they are.",
    sendAs: "Send as",
    anonymous: "Anonymous",
    client: (version, os, arch) => `Sent with Mallard ${version} · ${os} · ${arch}`,
    sent: (reference) => `Sent. Reference ${reference}. Thank you!`,
    offline: "Couldn’t reach Mallard Cloud. Your message is still here.",
    limit: "You’ve sent a lot of feedback today. Try again tomorrow, or write to ask@mallard-ai.com.",
    expired: "Your Mallard Cloud sign-in has expired. Send without your account, or reconnect the storage.",
    badImage: "That image isn’t a PNG, JPEG, WebP, or GIF.",
    tooMany: "Up to 3 images.",
    tooBig: (name) => `${name} is over 10 MB.`,
    wrongType: (name) => `${name} isn’t a PNG, JPEG, WebP, or GIF.`,
    retry: "Retry",
    subject: "Feedback",
    done: "Done",
    doneTitle: "Close Settings",
    path: "Settings path",
    appleSilicon: "Apple silicon",
    yours: "Your feedback",
    waiting: "Waiting for the team",
    seen: "Seen by the team",
    replied: "The team replied",
    youReplied: "You replied",
    closed: "Closed",
    open: "Open",
    newReplies: (n) => (n === 1 ? "1 new reply" : `${n} new replies`),
    you: "You",
    team: (login) => `${login} · Mallard team`,
    reference: (reference) => `Reference ${reference}`,
    replyPlaceholder: "Reply to the team…",
    reply: "Reply",
    replyTitle: "Send this reply (⌘↩)",
    replyHint: "Your reply goes to the Mallard team with this ticket.",
    reopenHint: "This ticket is closed. Replying reopens it.",
    thread: "Conversation",
    loading: "Loading the conversation…",
    ago: (ms) => {
      const minutes = Math.round(ms / 60_000);
      if (minutes < 1) return "just now";
      if (minutes < 60) return `${minutes} min ago`;
      const hours = Math.round(minutes / 60);
      if (hours < 24) return `${hours} h ago`;
      const days = Math.round(hours / 24);
      return days < 14 ? `${days} d ago` : `${Math.round(days / 7)} weeks ago`;
    },
  },
  zh: {
    feedback: "反馈",
    title: "新反馈",
    type: "类型",
    idea: "建议",
    bug: "问题",
    placeholder: { idea: "说说你的想法：它能帮你做到什么？", bug: "发生了什么？你原本期望的是什么？" },
    message: "内容",
    addImage: "添加图片",
    removeImage: (n) => `移除图片 ${n}`,
    send: "发送",
    sending: "正在发送…",
    sendTitle: "发送给 Mallard 团队（⌘↩）",
    limits: "最多 3 张图片，每张不超过 10 MB。可以直接粘贴截图。图片按原样发送。",
    sendAs: "发送身份",
    anonymous: "匿名",
    client: (version, os, arch) => `随附 Mallard ${version} · ${os} · ${arch}`,
    sent: (reference) => `已发送。编号 ${reference}。谢谢！`,
    offline: "无法连接 Mallard Cloud。你的内容仍保留在这里。",
    limit: "你今天发送的反馈较多，请明天再试，或发送邮件至 ask@mallard-ai.com。",
    expired: "你的 Mallard Cloud 登录已过期。可以不附带账户发送，或重新连接该存储。",
    badImage: "该图片不是 PNG、JPEG、WebP 或 GIF。",
    tooMany: "最多 3 张图片。",
    tooBig: (name) => `${name} 超过 10 MB。`,
    wrongType: (name) => `${name} 不是 PNG、JPEG、WebP 或 GIF。`,
    retry: "重试",
    subject: "反馈",
    done: "完成",
    doneTitle: "关闭设置",
    path: "设置路径",
    appleSilicon: "Apple 芯片",
    yours: "你的反馈",
    waiting: "等待团队查看",
    seen: "团队已查看",
    replied: "团队已回复",
    youReplied: "你已回复",
    closed: "已关闭",
    open: "进行中",
    newReplies: (n) => `${n} 条新回复`,
    you: "你",
    team: (login) => `${login} · Mallard 团队`,
    reference: (reference) => `编号 ${reference}`,
    replyPlaceholder: "回复团队…",
    reply: "回复",
    replyTitle: "发送这条回复（⌘↩）",
    replyHint: "你的回复会随这条反馈一起发给 Mallard 团队。",
    reopenHint: "这条反馈已关闭，回复会重新打开它。",
    thread: "对话",
    loading: "正在载入对话…",
    ago: (ms) => {
      const minutes = Math.round(ms / 60_000);
      if (minutes < 1) return "刚刚";
      if (minutes < 60) return `${minutes} 分钟前`;
      const hours = Math.round(minutes / 60);
      if (hours < 24) return `${hours} 小时前`;
      const days = Math.round(hours / 24);
      return days < 14 ? `${days} 天前` : `${Math.round(days / 7)} 周前`;
    },
  },
};

const SAMPLES = {
  en: {
    bug: "Pull stops at “Reading the latest version from Mallard Cloud” and never finishes. It started after I renamed the project folder. Restarting Mallard didn’t help.",
    idea: "Let me pin a session to the top of the list, so the one I keep coming back to is always first.",
  },
  zh: {
    bug: "下载一直停在“正在从 Mallard Cloud 读取最新版本”，不会结束。重命名项目文件夹之后开始出现，重启 Mallard 也没有用。",
    idea: "希望可以把某个会话置顶，这样我常用的那个会话总在最上面。",
  },
};

const words = () => WORDS[uiLanguage() === "zh-CN" ? "zh" : "en"];

/* ── One store for the page, the list, and the unread count ─────────────── */

type Route = { open: boolean; ticket: string | null };
let route: Route = { open: false, ticket: null };
let replies = false;
let threads = [];
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => listeners.delete(listener); };
const notify = () => listeners.forEach((listener) => listener());
function go(next: Route) {
  route = next;
  document.documentElement.toggleAttribute("data-mock-feedback-open", next.open);
  notify();
}
export const openFeedback = () => go({ open: true, ticket: null });
export const openTicket = (ticket: string) => go({ open: true, ticket });
const backToSettings = () => go({ open: false, ticket: null });
const backToList = () => go({ open: true, ticket: null });
/** Done leaves Settings, as the real bar's Done does. */
function done() {
  backToSettings();
  (document.querySelector("main.sync-settings-page:not(.feedback-page)")?.previousElementSibling?.querySelector(".sync-path-sync") as HTMLButtonElement | null)?.click();
}
/** The tickets this machine sent, with each one's unread replies. Layer 2 only. */
export async function refreshThreads() {
  if (!replies) return;
  threads = await invoke("list_feedback_threads");
  notify();
}
const useRoute = () => useSyncExternalStore(subscribe, () => route);
const useThreads = () => useSyncExternalStore(subscribe, () => threads);
/** For the Resources row and the sidebar: the tickets with a reply not yet read. */
export const useUnreadTickets = () => useSyncExternalStore(subscribe, () => threads).filter((thread) => thread.unread > 0);
export function subscribeUnread(callback: (count: number) => void) {
  return subscribe(() => callback(threads.reduce((sum, thread) => sum + thread.unread, 0)));
}

type Draft = { kind: "idea" | "bug"; text: string; images: Array<{ id: number; file: File; url: string }> };
let nextImageId = 1;

function platformName(): string {
  if (isMacOS) return "macOS";
  return /Windows/.test(navigator.userAgent) ? "Windows" : "Linux";
}

/** A ticket's heading: its first sentence, at most 96 characters. */
function headingOf(body: string): string {
  const sentence = (body.split("\n")[0] ?? "").split(/(?<=[.!?。！？])\s*/)[0] ?? "";
  return sentence.length > 96 ? `${sentence.slice(0, 95)}…` : sentence;
}

/** Where a ticket stands, in the reporter's words. */
function stateOf(thread, w): string {
  if (thread.status === "closed") return w.closed;
  if (thread.last_author === "team") return w.replied;
  if (thread.team_replies > 0) return w.youReplied;
  return thread.seen ? w.seen : w.waiting;
}

/** The page's own rules, before anything is sent: count, size, type. */
function withFiles(images, files: File[], w, refuse: (text: string) => void) {
  let next = images;
  for (const file of files) {
    if (next.length >= MAX_IMAGES) { refuse(w.tooMany); break; }
    if (!IMAGE_TYPES.includes(file.type)) { refuse(w.wrongType(file.name || "image")); continue; }
    if (file.size > MAX_IMAGE_BYTES) { refuse(w.tooBig(file.name || "image")); continue; }
    next = [...next, { id: nextImageId++, file, url: URL.createObjectURL(file) }];
  }
  return next;
}

/** The body Rust sends on: the browser's own multipart encoding. */
async function multipart(fields: Array<[string, string]>, images) {
  const form = new FormData();
  for (const [name, value] of fields) form.append(name, value);
  images.forEach((image, index) => form.append("image", image.file, `image-${index + 1}.${EXTENSIONS[image.file.type]}`));
  const request = new Response(form);
  return { contentType: request.headers.get("content-type"), body: new Uint8Array(await request.arrayBuffer()) };
}

/** Message text with its web addresses as links that open in the browser. */
function Linked({ text }: { text: string }) {
  const parts = text.split(/(https:\/\/[^\s]+)/g);
  return parts.map((part, index) => (/^https:\/\//.test(part)
    ? <a key={index} href={part} onClick={(event) => { event.preventDefault(); void openExternalUrl(part); }}>{part}</a>
    : part));
}

/** The composer card, for new feedback and for a reply alike. */
function Composer({ w, label, placeholder, value, onChange, images, onImages, sending, sendLabel, sendTitle, onSend, refuse, minHeight }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const canSend = value.trim().length > 0 && !sending;
  const remove = (id: number) => {
    const image = images.find((entry) => entry.id === id);
    if (image) URL.revokeObjectURL(image.url);
    onImages(images.filter((entry) => entry.id !== id));
  };
  return (
    <div className={`feedback-composer${sending ? " sending" : ""}`}>
      <textarea
        aria-label={label}
        placeholder={placeholder}
        value={value}
        maxLength={10_000}
        readOnly={sending}
        style={minHeight ? { minHeight } : undefined}
        onChange={(event) => onChange(event.target.value)}
        onPaste={(event) => {
          const files = [...(event.clipboardData?.files ?? [])].filter((file) => file.type.startsWith("image/"));
          if (files.length === 0) return;
          event.preventDefault();
          onImages(withFiles(images, files, w, refuse));
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault();
            if (canSend) onSend();
          }
        }}
      />
      {images.length > 0 && (
        <ul className="feedback-thumbs">
          {images.map((image, index) => (
            <li key={image.id}>
              <img src={image.url} alt="" />
              <button type="button" className="feedback-thumb-remove" aria-label={w.removeImage(index + 1)} title={w.removeImage(index + 1)} disabled={sending} onClick={() => remove(image.id)}>
                <IconX size={12} stroke={2.4} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="feedback-composer-bar">
        <button type="button" className="feedback-tool" aria-label={w.addImage} title={w.addImage} disabled={sending || images.length >= MAX_IMAGES} onClick={() => fileInput.current?.click()}>
          <IconPhotoPlus size={19} stroke={1.8} aria-hidden="true" />
        </button>
        <input
          ref={fileInput}
          type="file"
          accept={IMAGE_TYPES.join(",")}
          multiple
          hidden
          onChange={(event) => { onImages(withFiles(images, [...(event.target.files ?? [])], w, refuse)); event.target.value = ""; }}
        />
        <span className="feedback-count" aria-hidden="true">{images.length > 0 ? `${images.length}/3` : ""}</span>
        <button type="button" className="btn btn-primary feedback-send" disabled={!canSend} onClick={onSend} title={sendTitle}>
          <IconSend size={14} stroke={2} aria-hidden="true" /> {sending ? w.sending : sendLabel}
        </button>
      </div>
    </div>
  );
}

function useRefusal() {
  const [refusal, setRefusal] = useState<string | null>(null);
  useEffect(() => {
    if (!refusal) return undefined;
    const timer = window.setTimeout(() => setRefusal(null), 4_000);
    return () => window.clearTimeout(timer);
  }, [refusal]);
  return [refusal, setRefusal] as const;
}

function errorNotice(reason, w) {
  const code = String(reason?.message ?? reason);
  return {
    severity: "danger" as const,
    message: code === "feedback_limit_reached" ? w.limit
      : code === "authentication_required" ? w.expired
        : code === "invalid_request" ? w.badImage
          : w.offline,
    retry: code === "unreachable",
  };
}

/** Layer 2: the tickets this machine sent, newest activity first. */
function TicketList({ w }) {
  const list = useThreads();
  if (!replies || list.length === 0) return null;
  const now = Date.now();
  return (
    <section className="feedback-tickets" aria-labelledby="feedback-tickets-title">
      <h2 className="settings-section-title feedback-tickets-title" id="feedback-tickets-title">{w.yours}</h2>
      <div className="sync-settings-card feedback-ticket-list">
        {list.map((thread) => {
          const KindIcon = thread.kind === "bug" ? IconBug : IconBulb;
          return (
            <button key={thread.ticket_id} type="button" className={`feedback-ticket-row${thread.unread > 0 ? " unread" : ""}`} onClick={() => openTicket(thread.ticket_id)}>
              <KindIcon className={`feedback-ticket-kind ${thread.kind}`} size={18} stroke={1.8} aria-hidden="true" />
              <span className="feedback-ticket-main">
                <strong>{headingOf(thread.first_message)}</strong>
                <span>{stateOf(thread, w)} · {w.ago(now - thread.last_message_at)}</span>
              </span>
              {thread.unread > 0 && <span className="feedback-unread"><i aria-hidden="true" />{w.newReplies(thread.unread)}</span>}
              {thread.status === "closed" && <span className="feedback-status closed">{w.closed}</span>}
              <IconChevronRight className="feedback-ticket-go" size={16} stroke={1.8} aria-hidden="true" />
            </button>
          );
        })}
      </div>
    </section>
  );
}

/** Layer 2: one ticket's conversation, read on opening, with the answer box under it. */
function ThreadView({ ticket, w }) {
  const [thread, setThread] = useState(null);
  const [text, setText] = useState("");
  const [images, setImages] = useState([]);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState(null);
  const [refusal, setRefusal] = useRefusal();
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let live = true;
    setThread(null);
    void invoke("get_feedback_thread", { ticketId: ticket }).then((loaded) => {
      if (!live) return;
      setThread(loaded);
      void invoke("mark_feedback_read", { ticketId: ticket }).then(() => refreshThreads());
    });
    return () => { live = false; };
  }, [ticket]);
  if (!thread) return <section className="profile-links-section"><p className="feedback-hint">{w.loading}</p></section>;
  const now = Date.now();
  const KindIcon = thread.kind === "bug" ? IconBug : IconBulb;
  const send = async () => {
    setSending(true);
    setNotice(null);
    const { contentType, body } = await multipart([["body", text.trim()]], images);
    window.__mockFeedbackTicket = ticket;
    try {
      const message = await invoke("send_feedback_reply", body, { headers: { "Content-Type": contentType, "Mallard-Feedback-Ticket": ticket } });
      setThread((current) => ({ ...current, status: current.status === "closed" ? "new" : current.status, messages: [...current.messages, message] }));
      setText("");
      setImages([]);
      void refreshThreads();
      window.requestAnimationFrame(() => end.current?.scrollIntoView({ block: "end", behavior: "smooth" }));
    } catch (reason) {
      setNotice(errorNotice(reason, w));
    } finally {
      setSending(false);
    }
  };
  const notices = notice ? [{ key: "reply-outcome", severity: notice.severity, message: notice.message }] : [];
  return (
    <section className="profile-links-section feedback-thread" aria-labelledby="feedback-thread-title">
      <header className="feedback-thread-head">
        <h1 className="settings-section-title feedback-thread-title" id="feedback-thread-title">
          <KindIcon className={`feedback-ticket-kind ${thread.kind}`} size={22} stroke={1.8} aria-hidden="true" />
          {headingOf(thread.messages[0].body)}
        </h1>
        <p className="feedback-thread-meta">
          <span className={`feedback-status ${thread.status === "closed" ? "closed" : "open"}`}>{thread.status === "closed" ? w.closed : w.open}</span>
          <span>{stateOf({ ...thread, last_author: thread.messages.at(-1).author, team_replies: thread.messages.filter((m) => m.author === "team").length }, w)}</span>
          <span aria-hidden="true">·</span>
          <span>{w.reference(thread.reference)}</span>
        </p>
      </header>
      <ol className="feedback-messages" aria-label={w.thread}>
        {thread.messages.map((message) => (
          <li key={message.id} className={`feedback-msg ${message.author}`}>
            <div className="feedback-msg-head">
              {message.author === "team" && <img className="feedback-msg-mark" src="/mallard-logo-duck.svg" alt="" />}
              <strong>{message.author === "team" ? w.team(message.team_login) : w.you}</strong>
              <time dateTime={new Date(message.created_at).toISOString()}>{w.ago(now - message.created_at)}</time>
            </div>
            <p className="feedback-msg-body"><Linked text={message.body} /></p>
            {message.images?.length > 0 && (
              <ul className="feedback-msg-images">
                {message.images.map((src, index) => <li key={index}><img src={src} alt="" /></li>)}
              </ul>
            )}
          </li>
        ))}
      </ol>
      <div ref={end} />
      <Composer
        w={w}
        label={w.reply}
        placeholder={w.replyPlaceholder}
        value={text}
        onChange={(value) => { setText(value); setNotice(null); }}
        images={images}
        onImages={setImages}
        sending={sending}
        sendLabel={w.reply}
        sendTitle={w.replyTitle}
        onSend={() => void send()}
        refuse={setRefusal}
        minHeight={96}
      />
      {refusal && <p className="feedback-refusal" role="status">{refusal}</p>}
      <p className="feedback-hint">{thread.status === "closed" ? w.reopenHint : w.replyHint}</p>
      <NoticeZone items={notices} subject={w.subject} timing="blocking" />
    </section>
  );
}

/** The page: the composer, and in Layer 2 the tickets under it, or one ticket's thread. */
function FeedbackView({ initial }: { initial: Draft | null }) {
  const current = useRoute();
  const w = words();
  const [draft, setDraft] = useState<Draft>(initial ?? { kind: "idea", text: "", images: [] });
  const [sendAs, setSendAs] = useState(true);
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<null | { severity: "success" | "danger"; message: string; retry?: boolean }>(null);
  const [refusal, setRefusal] = useRefusal();
  const [version, setVersion] = useState("…");

  useEffect(() => {
    void import("@tauri-apps/api/app").then(({ getVersion }) => getVersion()).then(setVersion, () => setVersion("…"));
  }, []);

  if (!current.open) return null;
  if (current.ticket) return <ThreadView ticket={current.ticket} w={w} />;

  const send = async () => {
    setSending(true);
    setNotice(null);
    const { contentType, body } = await multipart([["kind", draft.kind], ["body", draft.text.trim()], ["locale", uiLanguage()]], draft.images);
    window.__mockFeedbackSendAs = sendAs ? ACCOUNT_LOGIN : null;
    try {
      const sent = await invoke("send_feedback", body, {
        headers: { "Content-Type": contentType, ...(sendAs ? { "Mallard-Account-Storage": "storage-mallard-cloud" } : {}) },
      });
      draft.images.forEach((image) => URL.revokeObjectURL(image.url));
      setDraft({ kind: draft.kind, text: "", images: [] });
      setNotice({ severity: "success", message: w.sent(sent.reference) });
      void refreshThreads();
    } catch (reason) {
      setNotice(errorNotice(reason, w));
    } finally {
      setSending(false);
    }
  };

  const notices = notice ? [{
    key: "feedback-outcome",
    severity: notice.severity,
    message: notice.message,
    action: notice.retry ? <button type="button" className="btn" onClick={() => void send()}>{w.retry}</button> : undefined,
  }] : [];

  return (
    <section className="profile-links-section" aria-labelledby="feedback-title">
      <header className="feedback-head">
        <h1 className="settings-section-title" id="feedback-title">{w.title}</h1>
      </header>

      <div className="feedback-field">
        <div className="sync-settings-segment feedback-type" role="radiogroup" aria-label={w.type}>
          {(["idea", "bug"] as const).map((kind) => {
            const KindIcon = kind === "idea" ? IconBulb : IconBug;
            return (
              <button
                key={kind}
                type="button"
                role="radio"
                aria-checked={draft.kind === kind}
                className={draft.kind === kind ? "active" : undefined}
                disabled={sending}
                onClick={() => setDraft({ ...draft, kind })}
              >
                <KindIcon size={15} stroke={2} aria-hidden="true" /> {w[kind]}
              </button>
            );
          })}
        </div>
      </div>

      <Composer
        w={w}
        label={w.message}
        placeholder={w.placeholder[draft.kind]}
        value={draft.text}
        onChange={(value) => { setDraft({ ...draft, text: value }); setNotice(null); }}
        images={draft.images}
        onImages={(images) => { setDraft({ ...draft, images }); setNotice(null); }}
        sending={sending}
        sendLabel={w.send}
        sendTitle={w.sendTitle}
        onSend={() => void send()}
        refuse={setRefusal}
      />
      {refusal && <p className="feedback-refusal" role="status">{refusal}</p>}
      <p className="feedback-hint">{w.limits}</p>

      <div className="feedback-from">
        <span className="feedback-label">{w.sendAs}</span>
        <label className="sync-settings-toggle">
          <input type="checkbox" role="switch" className="sync-settings-switch" checked={sendAs} disabled={sending} onChange={(event) => setSendAs(event.target.checked)} aria-label={w.sendAs} />
          <span className="feedback-from-who">{sendAs ? `@${ACCOUNT_LOGIN}` : w.anonymous}</span>
        </label>
      </div>
      <p className="feedback-client">{w.client(version, platformName(), w.appleSilicon)}</p>

      <NoticeZone items={notices} subject={w.subject} timing={notice?.severity === "danger" ? "blocking" : "progress"} />
      <TicketList w={w} />
    </section>
  );
}

/** The bar while the page is open: Settings leads back, Feedback back to the list, Done leaves Settings. */
function FeedbackBar() {
  const current = useRoute();
  const list = useThreads();
  if (!current.open) return null;
  const w = words();
  const ticket = current.ticket ? list.find((thread) => thread.ticket_id === current.ticket) : null;
  const heading = ticket ? headingOf(ticket.first_message) : null;
  return (
    <SyncPathBar
      crumbs={[
        { id: "settings", label: t("common:settings"), icon: "settings", tone: "root", onActivate: backToSettings, title: t("common:settings") },
        current.ticket
          ? { id: "feedback", label: w.feedback, icon: "message", onActivate: backToList }
          : { id: "feedback", label: w.feedback, icon: "message" },
        ...(current.ticket ? [{ id: "ticket", label: heading && heading.length > 44 ? `${heading.slice(0, 43)}…` : (heading ?? "…") }] : []),
      ]}
      actions={<button type="button" className="sync-path-sync" onClick={done} title={w.doneTitle}>{w.done}</button>}
      overflow={[{ label: "Mallard", items: [{ id: "settings", label: t("common:settings"), icon: "settings", onSelect: backToSettings }] }]}
      ariaLabel={w.path}
    />
  );
}

/**
 * What left the app: the multipart parts the harness decoded from the raw
 * body, and the headers Rust would add. Mock chrome only.
 */
function SentInspector() {
  const [sent, setSent] = useState(null);
  useEffect(() => {
    const listener = (event) => setSent(event.detail);
    window.addEventListener("mock-feedback-sent", listener);
    return () => window.removeEventListener("mock-feedback-sent", listener);
  }, []);
  if (!sent) return null;
  return (
    <aside className="mock-inspector" aria-label="What was sent">
      <div className="mock-inspector-bar">
        <span className="mock-tag">mock</span>
        <span>What Rust sends on</span>
        <button type="button" className="btn btn-ghost" onClick={() => setSent(null)}>Close</button>
      </div>
      <code className="mock-inspector-line">{sent.method ?? "POST"} {sent.url}</code>
      <dl>
        {sent.headers.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
      </dl>
      {sent.parts.length > 0 && (
        <ul>
          {sent.parts.map((part, index) => (
            <li key={index}><b>{part.name}</b> {part.file ? <span>{part.file}</span> : <q>{part.value}</q>}</li>
          ))}
        </ul>
      )}
      <p>Answer: <b>{sent.answer}</b></p>
    </aside>
  );
}

/** A sample draft for screenshots: `?draft=bug|idea`, with real Mallard screenshots as its images. */
export async function sampleDraft(kind: "bug" | "idea" | null): Promise<Draft | null> {
  if (!kind) return null;
  const lang = uiLanguage() === "zh-CN" ? "zh" : "en";
  const sources = kind === "bug"
    ? ["/mockups/review-footer/bug-light.png", "/mockups/review-footer/after-a.png"]
    : ["/mockups/settings-resources/out/a-light-en.png"];
  const images = [];
  for (const [index, source] of sources.entries()) {
    try {
      const blob = await (await fetch(source)).blob();
      const file = new File([blob], `Screenshot ${index + 1}.png`, { type: blob.type || "image/png" });
      images.push({ id: nextImageId++, file, url: URL.createObjectURL(file) });
    } catch {
      /* A missing sample image leaves the draft with fewer. */
    }
  }
  return { kind, text: SAMPLES[lang][kind], images };
}

/**
 * Mounts the page beside Settings' own bar and page, closed until opened.
 * The page's `main` is a direct child of the workspace, as Settings' is.
 * `withReplies` turns on Layer 2: the ticket list, threads, and unread marks.
 */
export async function mountFeedback(main: HTMLElement, initial: Draft | null, withReplies: boolean): Promise<void> {
  replies = withReplies;
  await refreshThreads();
  const bar = main.previousElementSibling as HTMLElement | null;
  if (bar) bar.dataset.mockSettingsBar = "1";
  const barSlot = document.createElement("div");
  barSlot.className = "mock-feedback-slot";
  main.after(barSlot);
  const page = document.createElement("main");
  page.className = "sync-main sync-project-links-page sync-settings-page feedback-page";
  barSlot.after(page);
  createRoot(barSlot).render(<FeedbackBar />);
  createRoot(page).render(<FeedbackView initial={initial} />);
  const inspector = document.createElement("div");
  document.body.append(inspector);
  createRoot(inspector).render(<SentInspector />);
}
