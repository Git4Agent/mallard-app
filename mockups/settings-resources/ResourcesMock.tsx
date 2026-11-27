// @ts-nocheck
/*
 * The proposed Settings › Resources group (docs/DESIGN_SETTINGS_RESOURCES.md),
 * mock-only. Layout A is drawn with the Settings page's own row classes, as
 * the shipped group would be; layout B is the Raft-style link list, whose few
 * rules live in resources.css. Feedback opens the Feedback page
 * (FeedbackMock.tsx, docs/DESIGN_IN_APP_FEEDBACK.md). The words stay here, in
 * both languages, until the design is approved; the version line and the
 * updater's verbs are the app's own strings.
 */
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  IconArrowUpRight,
  IconBook,
  IconChevronRight,
  IconFileText,
  IconInfoCircle,
  IconMessageReport,
} from "@tabler/icons-react";
import Icon from "../../src/components/Icons";
import { appVersionLine } from "../../src/components/project-sync/SettingsPage";
import { RELEASES_PAGE_URL } from "../../src/components/AppUpdater";
import { openExternalUrl } from "../../src/components/project-sync/externalLink";
import { t, uiLanguage } from "../../src/i18n";
import { openFeedback, openTicket, useUnreadTickets } from "./FeedbackMock";

export const DOCS_URL = "https://mallard-ai.com/docs";

const WORDS = {
  en: {
    resources: "Resources",
    help: "Help",
    about: "About Mallard",
    docs: "Documentation",
    docsHint: "Guides to storages, projects, and Push and Pull.",
    docsOpen: "Open docs",
    docsTitle: "Open mallard-ai.com/docs in your browser",
    feedback: "Feedback",
    feedbackHint: "Ideas and bug reports go straight to the Mallard team.",
    write: "Write feedback",
    writeDetail: "Idea or bug",
    repliedHint: "The Mallard team replied to your feedback.",
    readReply: (tickets) => (tickets === 1 ? "Read reply" : "Read replies"),
    newReplies: (n) => (n === 1 ? "1 new reply" : `${n} new replies`),
    releaseNotes: "Release notes",
    releaseNotesHint: "What changed in each version, on GitHub.",
    releaseOpen: "View releases",
    releaseTitle: "Open Mallard’s releases on GitHub",
    newest: "newest",
    ready: (version) => `${version} ready`,
  },
  zh: {
    resources: "资源",
    help: "帮助",
    about: "关于 Mallard",
    docs: "使用文档",
    docsHint: "存储、项目，以及上传和下载的使用指南。",
    docsOpen: "打开文档",
    docsTitle: "在浏览器中打开 mallard-ai.com/docs",
    feedback: "反馈",
    feedbackHint: "建议和问题会直接送到 Mallard 团队。",
    write: "写反馈",
    writeDetail: "建议或问题",
    repliedHint: "Mallard 团队回复了你的反馈。",
    readReply: () => "查看回复",
    newReplies: (n) => `${n} 条新回复`,
    releaseNotes: "更新日志",
    releaseNotesHint: "在 GitHub 上查看每个版本的更新内容。",
    releaseOpen: "查看更新日志",
    releaseTitle: "在 GitHub 上打开 Mallard 的版本发布页",
    newest: "已是最新",
    ready: (version) => `${version} 可安装`,
  },
};

/** The section glyph: a lifebuoy in SettingsSectionIcon's 20 px stroke set. */
function SectionIcon() {
  return (
    <svg aria-hidden="true" focusable="false" className="settings-section-icon" width={20} height={20} viewBox="0 0 20 20"
      fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0Z" />
      <path d="M13.5 10a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0Z" />
      <path d="M12.5 7.5l3.2-3.2M7.5 7.5 4.3 4.3M7.5 12.5l-3.2 3.2M12.5 12.5l3.2 3.2" />
    </svg>
  );
}

/** SettingsRow's markup, as SettingsPage.tsx draws it. */
function Row({ label, children, control }) {
  return (
    <div className="sync-settings-row">
      <div className="sync-settings-copy">
        <strong>{label}</strong>
        <p>{children}</p>
      </div>
      <div className="sync-settings-control">{control}</div>
    </div>
  );
}

/** The mock's stand-in for the shell's updater: newest or ready. */
function useMockUpdates(update: "newest" | "ready") {
  const [lastCheckedAt, setLastCheckedAt] = useState(() => Date.now() - 5 * 60_000);
  const [checking, setChecking] = useState(false);
  const [restarting, setRestarting] = useState(false);
  return {
    readyVersion: update === "ready" ? "1.0.11" : null,
    lastCheckedAt,
    checking,
    restarting,
    checkNow: () => {
      setChecking(true);
      window.setTimeout(() => {
        setChecking(false);
        setLastCheckedAt(Date.now());
      }, 1_200);
    },
    restart: () => setRestarting(true),
  };
}

/** The About row's one button, word for word the App version row's today. */
function UpdateButton({ updates }) {
  if (updates.readyVersion) {
    return (
      <button type="button" className="btn btn-primary" disabled={updates.restarting} onClick={updates.restart}>
        <Icon name="refresh" size={14} />
        {updates.restarting ? t("settings:version.restarting") : t("settings:version.restart")}
      </button>
    );
  }
  return (
    <button type="button" className="btn" disabled={updates.checking} onClick={updates.checkNow} title={t("settings:version.checkTitle")}>
      {updates.checking ? t("settings:version.checking") : t("settings:version.check")}
    </button>
  );
}

function ResourcesGroup({ variant, heading, update }) {
  const lang = uiLanguage() === "zh-CN" ? "zh" : "en";
  const w = WORDS[lang];
  const updates = useMockUpdates(update);
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    void import("@tauri-apps/api/app").then(({ getVersion }) => getVersion()).then(setVersion, () => setVersion(null));
  }, []);

  /* Layer 2: a reply not yet read turns the row into the way to it. One
     ticket opens straight to its thread; several open the list. */
  const unread = useUnreadTickets();
  const unreadReplies = unread.reduce((sum, thread) => sum + thread.unread, 0);
  const openReplies = () => (unread.length === 1 ? openTicket(unread[0].ticket_id) : openFeedback());
  const unreadMark = unreadReplies > 0 && (
    <span className="feedback-unread"><i aria-hidden="true" />{w.newReplies(unreadReplies)}</span>
  );
  const openDocs = () => void openExternalUrl(DOCS_URL);
  const openReleases = () => void openExternalUrl(RELEASES_PAGE_URL);
  const title = heading === "help" ? w.help : w.resources;

  const head = (
    <h2 className="settings-section-title" id="settings-resources">
      <SectionIcon /> {title}
    </h2>
  );

  if (variant === "b") {
    const readout = updates.readyVersion ? w.ready(updates.readyVersion) : version ? `${version} · ${w.newest}` : "…";
    return (
      <section className="sync-settings-group" aria-labelledby="settings-resources">
        {head}
        <div className="sync-settings-card settings-link-list">
          <div className="settings-link-row settings-link-static" title={appVersionLine(version, updates)}>
            <IconInfoCircle className="settings-link-icon" size={18} stroke={1.8} aria-hidden="true" />
            <span className="settings-link-label">{w.about}</span>
            <span className="settings-link-detail sync-settings-readout">{readout}</span>
            <UpdateButton updates={updates} />
          </div>
          <button type="button" className="settings-link-row" onClick={openDocs} title={w.docsTitle}>
            <IconBook className="settings-link-icon" size={18} stroke={1.8} aria-hidden="true" />
            <span className="settings-link-label">{w.docs}</span>
            <span className="settings-link-detail">mallard-ai.com/docs</span>
            <IconArrowUpRight className="settings-link-trail" size={16} stroke={1.8} aria-hidden="true" />
          </button>
          <button type="button" className="settings-link-row" onClick={unreadReplies > 0 ? openReplies : openFeedback}>
            <IconMessageReport className="settings-link-icon" size={18} stroke={1.8} aria-hidden="true" />
            <span className="settings-link-label">{w.feedback}</span>
            <span className="settings-link-detail">{unreadMark || w.writeDetail}</span>
            <IconChevronRight className="settings-link-trail" size={16} stroke={1.8} aria-hidden="true" />
          </button>
          <button type="button" className="settings-link-row" onClick={openReleases} title={w.releaseTitle}>
            <IconFileText className="settings-link-icon" size={18} stroke={1.8} aria-hidden="true" />
            <span className="settings-link-label">{w.releaseNotes}</span>
            <span className="settings-link-detail">GitHub</span>
            <IconArrowUpRight className="settings-link-trail" size={16} stroke={1.8} aria-hidden="true" />
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="sync-settings-group" aria-labelledby="settings-resources">
      {head}
      <div className="sync-settings-card">
        <Row label={w.about} control={<UpdateButton updates={updates} />}>
          {appVersionLine(version, updates)}
        </Row>
        <Row
          label={w.docs}
          control={(
            <button type="button" className="btn" onClick={openDocs} title={w.docsTitle}>
              <Icon name="external-link" size={13} /> {w.docsOpen}
            </button>
          )}
        >
          {w.docsHint}
        </Row>
        <Row
          label={<>{w.feedback}{unreadMark}</>}
          control={unreadReplies > 0 ? (
            <button type="button" className="btn btn-primary" onClick={openReplies}>
              <Icon name="message" size={13} /> {w.readReply(unread.length)}
            </button>
          ) : (
            <button type="button" className="btn" onClick={openFeedback}>
              <Icon name="message" size={13} /> {w.write}
            </button>
          )}
        >
          {unreadReplies > 0 ? w.repliedHint : w.feedbackHint}
        </Row>
        <Row
          label={w.releaseNotes}
          control={(
            <button type="button" className="btn" onClick={openReleases} title={w.releaseTitle}>
              <Icon name="external-link" size={13} /> {w.releaseOpen}
            </button>
          )}
        >
          {w.releaseNotesHint}
        </Row>
      </div>
    </section>
  );
}

/** A browser link left the app: name the page it would open. Mock chrome only. */
function OpenedToast() {
  const [opened, setOpened] = useState<string | null>(null);
  useEffect(() => {
    const listener = (event: CustomEvent<string>) => setOpened(event.detail);
    window.addEventListener("mock-open-url", listener);
    return () => window.removeEventListener("mock-open-url", listener);
  }, []);
  useEffect(() => {
    if (!opened) return undefined;
    const timer = window.setTimeout(() => setOpened(null), 3_500);
    return () => window.clearTimeout(timer);
  }, [opened]);
  if (!opened) return null;
  return (
    <div className="mock-opened-toast" role="status">
      <span className="mock-tag">mock</span> Opens in your browser: <code>{opened}</code>
    </div>
  );
}

/** Mounts the group after the page's last real group, and the toast on top. */
export function mountResources(host: HTMLElement, options: { variant: "a" | "b"; heading: string; update: "newest" | "ready" }): void {
  const slot = document.createElement("div");
  slot.className = "mock-resources-slot";
  host.append(slot);
  createRoot(slot).render(<ResourcesGroup {...options} />);
  const toast = document.createElement("div");
  document.body.append(toast);
  createRoot(toast).render(<OpenedToast />);
}
