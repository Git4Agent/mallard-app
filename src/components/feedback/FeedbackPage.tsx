import { useEffect, useRef, useState } from "react";
import type { FeedbackContext, FeedbackFailureCode } from "../../types";
import Icon from "../Icons";
import SyncPathBar, { type PathBarMenuGroup } from "../sync-review/SyncPathBar";
import { NoticeZone, type NoticeItem } from "../notice/Notice";
import { projectSyncApi } from "../project-sync/api";
import { uiLanguage, useTranslation } from "../../i18n";
import { isMacOS } from "../../platform";
import {
  admitImages,
  EMPTY_FEEDBACK_DRAFT,
  encodeFeedback,
  feedbackFailureCode,
  feedbackForm,
  FEEDBACK_IMAGE_TYPES,
  MAX_FEEDBACK_CHARS,
  MAX_FEEDBACK_IMAGES,
  osName,
  processorKey,
  type FeedbackDraft,
  type FeedbackKind,
  type ImageRefusal,
} from "./feedbackModel";

/**
 * Settings › Feedback: an idea or a bug report, with up to three images,
 * sent to the Mallard team (docs/DESIGN_IN_APP_FEEDBACK.md). The page builds
 * the multipart body itself and hands it to `send_feedback` as raw bytes:
 * the webview never reaches the network, and Rust adds the client line and,
 * with Send as on, the account's sign-in. The draft belongs to the Settings
 * page, so going back to Settings and returning keeps it.
 */

interface Props {
  /** Theme and app-wide commands, as on the Settings bar. */
  appActions: PathBarMenuGroup[];
  draft: FeedbackDraft;
  onDraft: (draft: FeedbackDraft) => void;
  /** Back to the Settings groups. */
  onBack: () => void;
  /** Leaves Settings. */
  onDone: () => void;
  /** Where Done lands — the open project, or the Projects landing. */
  doneTarget: string;
}

type Outcome =
  | { kind: "sent"; reference: string }
  | { kind: "failed"; code: FeedbackFailureCode };

const FAILURE_KEYS = {
  feedback_unreachable: "feedbackPage.unreachable",
  feedback_limit_reached: "feedbackPage.limit",
  feedback_sign_in_expired: "feedbackPage.signInExpired",
  feedback_refused: "feedbackPage.refused",
  feedback_too_large: "feedbackPage.tooLarge",
  feedback_account_unavailable: "feedbackPage.signInExpired",
  feedback_failed: "feedbackPage.failed",
} as const satisfies Record<FeedbackFailureCode, string>;

let nextImageId = 1;

export default function FeedbackPage({ appActions, draft, onDraft, onBack, onDone, doneTarget }: Props) {
  const { t } = useTranslation(["settings", "common"]);
  const [context, setContext] = useState<FeedbackContext | null>(null);
  const [sendAs, setSendAs] = useState(true);
  const [sending, setSending] = useState(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [refusal, setRefusal] = useState<ImageRefusal | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let live = true;
    projectSyncApi.getFeedbackContext().then(
      (loaded) => { if (live) setContext(loaded); },
      // Without the context the page still sends: Rust builds the client
      // line itself. Only Send as and the line under it wait for it.
      () => undefined,
    );
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (!refusal) return undefined;
    const timer = window.setTimeout(() => setRefusal(null), 4_000);
    return () => window.clearTimeout(timer);
  }, [refusal]);

  const addFiles = (files: readonly File[]) => {
    const { accepted, refusal: refused } = admitImages(draft.images.length, files);
    setRefusal(refused);
    if (accepted.length === 0) return;
    setOutcome(null);
    onDraft({
      ...draft,
      images: [...draft.images, ...accepted.map((file) => ({ id: nextImageId++, file, url: URL.createObjectURL(file) }))],
    });
  };

  const removeImage = (id: number) => {
    const image = draft.images.find((entry) => entry.id === id);
    if (image) URL.revokeObjectURL(image.url);
    onDraft({ ...draft, images: draft.images.filter((entry) => entry.id !== id) });
  };

  const account = context?.account ?? null;
  const canSend = draft.text.trim().length > 0 && !sending;

  const send = async () => {
    if (!canSend) return;
    setSending(true);
    setOutcome(null);
    try {
      const { body, contentType } = await encodeFeedback(
        feedbackForm(draft.kind, draft.text.trim(), uiLanguage(), draft.images.map((image) => image.file)),
      );
      const sent = await projectSyncApi.sendFeedback(body, contentType, sendAs && account ? account.storage_id : null);
      draft.images.forEach((image) => URL.revokeObjectURL(image.url));
      onDraft({ ...EMPTY_FEEDBACK_DRAFT, kind: draft.kind });
      setOutcome({ kind: "sent", reference: sent.reference });
    } catch (reason) {
      setOutcome({ kind: "failed", code: feedbackFailureCode(reason) });
    } finally {
      setSending(false);
    }
  };

  const refusalText = refusal === null ? null
    : refusal.reason === "too_many" ? t("feedbackPage.tooMany")
      : refusal.reason === "too_big" ? t("feedbackPage.tooBig", { name: refusal.name })
        : t("feedbackPage.wrongType", { name: refusal.name });

  const notices: NoticeItem[] = outcome === null ? [] : outcome.kind === "sent"
    ? [{ key: "feedback-sent", severity: "success", message: t("feedbackPage.sent", { reference: outcome.reference }) }]
    : [{
      key: "feedback-failed",
      severity: "danger",
      message: t(FAILURE_KEYS[outcome.code]),
      action: outcome.code === "feedback_unreachable"
        ? <button type="button" className="btn" disabled={sending} onClick={() => void send()}>{t("feedbackPage.retry")}</button>
        : undefined,
    }];

  const kinds: Array<{ kind: FeedbackKind; icon: "lightbulb" | "bug"; label: string }> = [
    { kind: "idea", icon: "lightbulb", label: t("feedbackPage.idea") },
    { kind: "bug", icon: "bug", label: t("feedbackPage.bug") },
  ];

  return (
    <>
      <SyncPathBar
        crumbs={[
          { id: "settings", label: t("common:settings"), icon: "settings", tone: "root", onActivate: onBack, title: t("common:settings") },
          { id: "feedback", label: t("feedbackPage.crumb"), icon: "message" },
        ]}
        actions={(
          <button type="button" className="sync-path-sync" onClick={onDone} title={t("page.doneTitle", { target: doneTarget })}>
            {t("page.done")}
          </button>
        )}
        overflow={appActions}
        overflowLabel={t("page.appActions")}
        ariaLabel={t("page.path")}
      />
      <main className="sync-main sync-project-links-page sync-settings-page feedback-page">
        <section className="profile-links-section" aria-labelledby="feedback-title">
          <header className="feedback-head">
            <h1 className="settings-section-title" id="feedback-title">{t("feedbackPage.title")}</h1>
          </header>

          <div className="sync-settings-segment feedback-type" role="radiogroup" aria-label={t("feedbackPage.type")}>
            {kinds.map((choice) => (
              <button
                key={choice.kind}
                type="button"
                role="radio"
                aria-checked={draft.kind === choice.kind}
                className={draft.kind === choice.kind ? "active" : undefined}
                disabled={sending}
                onClick={() => onDraft({ ...draft, kind: choice.kind })}
              >
                <Icon name={choice.icon} size={15} /> {choice.label}
              </button>
            ))}
          </div>

          <div className={`feedback-composer${sending ? " sending" : ""}`}>
            <textarea
              aria-label={t("feedbackPage.message")}
              placeholder={draft.kind === "bug" ? t("feedbackPage.placeholderBug") : t("feedbackPage.placeholderIdea")}
              value={draft.text}
              maxLength={MAX_FEEDBACK_CHARS}
              readOnly={sending}
              onChange={(event) => { onDraft({ ...draft, text: event.target.value }); setOutcome(null); }}
              onPaste={(event) => {
                const files = [...event.clipboardData.files].filter((file) => file.type.startsWith("image/"));
                if (files.length === 0) return;
                event.preventDefault();
                addFiles(files);
              }}
              onKeyDown={(event) => {
                if (event.key !== "Enter" || !(event.metaKey || event.ctrlKey)) return;
                event.preventDefault();
                void send();
              }}
            />
            {draft.images.length > 0 && (
              <ul className="feedback-thumbs">
                {draft.images.map((image, index) => (
                  <li key={image.id}>
                    <img src={image.url} alt="" />
                    <button
                      type="button"
                      className="feedback-thumb-remove"
                      aria-label={t("feedbackPage.removeImage", { number: index + 1 })}
                      title={t("feedbackPage.removeImage", { number: index + 1 })}
                      disabled={sending}
                      onClick={() => removeImage(image.id)}
                    >
                      <Icon name="x" size={12} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <div className="feedback-composer-bar">
              <button
                type="button"
                className="feedback-tool"
                aria-label={t("feedbackPage.addImage")}
                title={t("feedbackPage.addImage")}
                disabled={sending || draft.images.length >= MAX_FEEDBACK_IMAGES}
                onClick={() => fileInput.current?.click()}
              >
                <Icon name="photo-plus" size={19} />
              </button>
              <input
                ref={fileInput}
                type="file"
                accept={FEEDBACK_IMAGE_TYPES.join(",")}
                multiple
                hidden
                onChange={(event) => {
                  addFiles([...(event.target.files ?? [])]);
                  event.target.value = "";
                }}
              />
              <span className="feedback-count" aria-hidden="true">
                {draft.images.length > 0 ? `${draft.images.length}/${MAX_FEEDBACK_IMAGES}` : ""}
              </span>
              <button
                type="button"
                className="btn btn-primary feedback-send"
                disabled={!canSend}
                onClick={() => void send()}
                title={t("feedbackPage.sendTitle", { shortcut: isMacOS ? "⌘↩" : "Ctrl+Enter" })}
              >
                <Icon name="send" size={14} /> {sending ? t("feedbackPage.sending") : t("feedbackPage.send")}
              </button>
            </div>
          </div>
          {refusalText && <p className="feedback-refusal" role="status">{refusalText}</p>}
          <p className="feedback-hint">{t("feedbackPage.limits")}</p>

          {account && (
            <div className="feedback-from">
              <span className="feedback-label">{t("feedbackPage.sendAs")}</span>
              <label className="sync-settings-toggle">
                <input
                  type="checkbox"
                  role="switch"
                  className="sync-settings-switch"
                  checked={sendAs}
                  disabled={sending}
                  onChange={(event) => setSendAs(event.target.checked)}
                  aria-label={t("feedbackPage.sendAs")}
                />
                <span className="feedback-from-who">{sendAs ? `@${account.login}` : t("feedbackPage.anonymous")}</span>
              </label>
            </div>
          )}
          {context && (
            <p className="feedback-client">
              {t("feedbackPage.client", {
                version: context.app_version,
                os: osName(context.os),
                arch: t(`feedbackPage.${processorKey(context)}`),
              })}
            </p>
          )}

          <NoticeZone
            items={notices}
            subject={t("feedbackPage.subject")}
            timing={outcome?.kind === "failed" ? "blocking" : "progress"}
          />
        </section>
      </main>
    </>
  );
}
