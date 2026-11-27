import { t } from "../../i18n";
import type { FeedbackContext, FeedbackFailureCode } from "../../types";

/**
 * The Feedback page's rules and the body it sends, kept apart from the page
 * so tests reach them without a renderer. The service checks every rule
 * again and decides an image's type from its bytes; these say no early, by
 * name, before anything leaves the machine.
 */

export type FeedbackKind = "idea" | "bug";

export const MAX_FEEDBACK_IMAGES = 3;
export const MAX_FEEDBACK_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_FEEDBACK_CHARS = 10_000;
export const FEEDBACK_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"] as const;
type FeedbackImageType = (typeof FEEDBACK_IMAGE_TYPES)[number];

const EXTENSIONS: Record<FeedbackImageType, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};

/** One picked or pasted image: the file, and the `blob:` URL its thumbnail draws. */
export interface FeedbackImage {
  id: number;
  file: File;
  url: string;
}

/** What the page holds until it sends. It outlives the page while Settings is open. */
export interface FeedbackDraft {
  kind: FeedbackKind;
  text: string;
  images: FeedbackImage[];
}

export const EMPTY_FEEDBACK_DRAFT: FeedbackDraft = { kind: "idea", text: "", images: [] };

export type ImageRefusal =
  | { reason: "too_many" }
  | { reason: "too_big" | "wrong_type"; name: string };

function isFeedbackImageType(type: string): type is FeedbackImageType {
  return (FEEDBACK_IMAGE_TYPES as readonly string[]).includes(type);
}

/**
 * The files a draft holding `held` images can take, in order, and the first
 * refusal to say. A fourth image stops the rest; a wrong type or an
 * oversized file is skipped and named.
 */
export function admitImages(held: number, files: readonly File[]): { accepted: File[]; refusal: ImageRefusal | null } {
  const accepted: File[] = [];
  let refusal: ImageRefusal | null = null;
  for (const file of files) {
    if (held + accepted.length >= MAX_FEEDBACK_IMAGES) {
      refusal ??= { reason: "too_many" };
      break;
    }
    if (!isFeedbackImageType(file.type)) {
      refusal ??= { reason: "wrong_type", name: file.name || "image" };
      continue;
    }
    if (file.size > MAX_FEEDBACK_IMAGE_BYTES) {
      refusal ??= { reason: "too_big", name: file.name || "image" };
      continue;
    }
    accepted.push(file);
  }
  return { accepted, refusal };
}

/**
 * The form the service reads: `kind`, `body`, `locale`, then each image
 * as `image-1.png`, `image-2.jpg`, and so on. A file's own name can say
 * more than its picture, so it stays on this machine.
 */
export function feedbackForm(kind: FeedbackKind, text: string, locale: string, images: readonly File[]): FormData {
  const form = new FormData();
  form.append("kind", kind);
  form.append("body", text);
  form.append("locale", locale);
  images.forEach((file, index) => {
    const extension = isFeedbackImageType(file.type) ? EXTENSIONS[file.type] : "bin";
    form.append("image", file, `image-${index + 1}.${extension}`);
  });
  return form;
}

/** The bytes and boundary Rust sends on, encoded by the browser itself. */
export async function encodeFeedback(form: FormData): Promise<{ body: Uint8Array; contentType: string }> {
  const encoded = new Response(form);
  const contentType = encoded.headers.get("content-type");
  if (!contentType?.startsWith("multipart/form-data")) {
    throw new Error(t("settings:feedbackPage.failed"));
  }
  return { body: new Uint8Array(await encoded.arrayBuffer()), contentType };
}

const FAILURE_CODES: ReadonlySet<string> = new Set<FeedbackFailureCode>([
  "feedback_unreachable",
  "feedback_limit_reached",
  "feedback_sign_in_expired",
  "feedback_refused",
  "feedback_too_large",
  "feedback_account_unavailable",
  "feedback_failed",
]);

/** The code `send_feedback` rejected with; anything else is a plain failure. */
export function feedbackFailureCode(reason: unknown): FeedbackFailureCode {
  const code = typeof reason === "object" && reason !== null ? (reason as { code?: unknown }).code : undefined;
  return typeof code === "string" && FAILURE_CODES.has(code) ? (code as FeedbackFailureCode) : "feedback_failed";
}

const OS_NAMES: Record<FeedbackContext["os"], string> = { macos: "macOS", windows: "Windows", linux: "Linux" };

export function osName(os: FeedbackContext["os"]): string {
  return OS_NAMES[os];
}

/** The processor in the words its platform uses: Apple silicon or Intel on a Mac. */
export function processorKey(context: Pick<FeedbackContext, "os" | "arch">): "appleSilicon" | "intel" | "x64" | "arm64" {
  if (context.os === "macos") return context.arch === "aarch64" ? "appleSilicon" : "intel";
  return context.arch === "aarch64" ? "arm64" : "x64";
}
