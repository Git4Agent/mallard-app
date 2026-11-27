# Design: In-app feedback

Date: 2026-11-26. Status: **Layer 1 is built in this repository** (the
Feedback page, `get_feedback_context` and `send_feedback`, the receipts
document, and the stub route; uncommitted as of 2026-11-27). The service half
is being built on its own branch in `mallardInternal`. Nothing ships until
the service is live (§7). Layer 2 is mocked only (§9). This replaces the
`mailto:` Feedback row in
[`DESIGN_SETTINGS_RESOURCES.md`](./DESIGN_SETTINGS_RESOURCES.md) §2.2.

Asked for: Feedback that works like Raft's, as a page in Settings with
Idea or Bug, a message, and up to 3 images of 10 MB each. Feedback is stored
in Mallard Cloud in its own bucket and its own database, and admins review
it there.

As in the earlier design docs, this one leads with the metadata the change
adds. Section 8 lists the decisions I need from you. Service paths are
relative to `mallardInternal/cloudflare/managed-cloud/`.

## 1. Metadata at a glance

| Where | What changes | New? |
| --- | --- | --- |
| Mallard Cloud: new D1 database `mallard-feedback` (plus `-staging`) | Tables `tickets`, `messages`, `images`, `tallies` (§5.2) | **Yes**, a new database |
| Mallard Cloud: new R2 bucket `mallard-feedback` (plus `-staging`) | Private image objects `tickets/{ticket}/{image}` | **Yes**, a new bucket |
| `wrangler.toml` (dev, staging, and production blocks) | Bindings `FEEDBACK_DB` (with `migrations_dir = "migrations-feedback"`) and `FEEDBACK_IMAGES` | Yes |
| Service API | `POST /v1/feedback`; five super-admin routes; in Layer 2, four reporter routes and a team-reply route (§5.3) | Yes |
| Service error codes (`src/errors.ts`) | `feedback_limit_reached` (429) | Yes, one code |
| Main D1 database (`DB`) | One table, `feedback_erasures` (`migrations/0007`): the account-deletion batch writes a row so the feedback step can be retried, and the step deletes it. Admins reuse `users.service_role = 'super_admin'`, and admin deletes go to `audit_events` as new actions | **Yes**, one table (as built, §5.6) |
| Website | `/super-admin/feedback` and `/super-admin/feedback/:ticket`; a New count in the top bar; a Feedback section on the Privacy page | Yes |
| Desktop: `~/.mallard/feedback.json` (schema 1) | One receipt per sent ticket (`service_origin`, `ticket_id`, `reply_key`, `sent_at`, and in Layer 2 `read_through`, the newest message the reporter has seen), newest 200 | **Yes**, a new document (D4) |
| Desktop: Tauri commands | `get_feedback_context` (version, OS, processor, and the account Send as offers) and `send_feedback`, which takes a raw multipart body. Layer 2 adds `list_feedback_threads`, `get_feedback_thread`, `get_feedback_image`, `mark_feedback_read`, and `send_feedback_reply` | Yes |
| Desktop: DTOs (Rust and `src/types.ts`) | `FeedbackContext`, `FeedbackAccount`, `FeedbackSent { ticket_id, reference, sent_at }`, and `FeedbackFailure { code }`. Layer 2 adds `FeedbackThreadSummary`, `FeedbackThread`, and `FeedbackMessage` | Yes |
| Desktop: `SERVICE_ERROR_CODES` in `client.rs` | `feedback_limit_reached` | Yes |
| Portable manifest, app settings, capabilities, dependencies | Nothing | No |

The reply key never reaches the webview. The webview cannot reach the
network itself: its CSP allows `connect-src 'self' ipc:` only. So the
page hands the body to Rust, and Rust sends it, the way every other Mallard
Cloud call is made.

## 2. What the user sees

### 2.1 The way in

The Feedback row in Settings › Resources (or Help) says *Ideas and bug
reports go straight to the Mallard team.* Its button, **Write feedback**,
opens the Feedback page inside Settings, as Raft does. The path bar reads
**Settings › Feedback**: the Settings crumb leads back, and Done still
leaves Settings.

### 2.2 The page

```
┌ ≡ Settings › Feedback ─────────────────────────────── Done  ⋯ ┐
│                                                                │
│  New feedback                                                  │
│                                                                │
│  [ 💡 Idea ] [ 🐞 Bug ]                                        │
│  ┌──────────────────────────────────────────────────────────┐ │
│  │ Tell us your idea, or what went wrong and what you        │ │
│  │ expected.                                                  │ │
│  │                                                            │ │
│  │ [▣ ×] [▣ ×]                                                │ │
│  │ 🖼+                                                  [ ➤ ] │ │
│  └──────────────────────────────────────────────────────────┘ │
│  Up to 3 images, 10 MB each. You can paste a screenshot.       │
│  Send as [✓] @octocat                                          │
│  Sent with Mallard 1.0.10 · macOS · Apple silicon              │
└────────────────────────────────────────────────────────────────┘
```

- **Idea or Bug** is the Settings page's segmented control, defaulting to
  Idea. It has no visible label; "Type" is its accessible name. The
  placeholder follows it: Bug asks *What happened, and what did you
  expect?*
- **The heading** is just *New feedback*, with no line beside it.
- **Images.** 🖼+ opens the system picker (`<input type="file">` for
  PNG, JPEG, WebP, or GIF), and pasting into the message adds a screenshot.
  Each image shows as a thumbnail (a `blob:` URL, which the CSP already
  allows) with × to remove it. A fourth image, a file over 10 MB, or another
  type is refused on the spot, by name.
- **Send** (➤, or ⌘/Ctrl+Enter) waits until the message holds text. While a
  send runs, the composer is locked.
- **Send as @login** appears only when this machine has a Mallard Cloud
  storage on the service feedback goes to. It defaults to on (D2). With it off,
  or with no account, the ticket is anonymous.
- The **Sent with** line is all the diagnostics there are: the version, the
  OS family, and the processor type. Nothing else about the machine leaves
  it (§2.4).

The draft lives as long as the Settings page: going back to Settings and
returning keeps it, and leaving Settings drops it.

### 2.3 After Send

- **Success:** the composer clears, and the page shows *Sent. Reference
  K7Q2M9.* Thanks. The reference is the ticket's last six characters, for
  quoting in an email.
- **Failure:** the message and images stay. One notice explains:
  - *Couldn't reach Mallard Cloud. Your message is still here.* (Retry)
  - *You've sent a lot of feedback today. Try again tomorrow, or write to
    ask@mallard-ai.com.* (429)
  - *Your Mallard Cloud sign-in has expired. Send without your account, or
    reconnect the storage.* (401 with the account on)
  - *That image isn't a PNG, JPEG, WebP, or GIF.* (the service's refusal)

### 2.4 What leaves the machine

| Sent | Source |
| --- | --- |
| Type, message, and images (renamed `image-1.png`, `image-2.jpg` and so on) | The page |
| Interface language (`en` or `zh-CN`) | The page |
| `X-Mallard-Client: Mallard/1.0.10 (macos; aarch64)` | Rust |
| The account's bearer token, only when Send as is on | Rust, from the storage's saved secret |

Never sent: file names or paths, project, storage or host names, logs,
settings, or the OS version.

Images go as they are, so a photo keeps whatever metadata it carries. The
hint under the composer says so, and stripping metadata is a later layer
(D7).

## 3. What admins see

Admins are the people the service already treats as super admins
(`users.service_role = 'super_admin'`, set by operator SQL; README
"super admin"). The check is `requireSuperAdmin`, and the pages follow
`/super-admin` (English only, exempt from the i18n guard). See D3.

### 3.1 The inbox, `/super-admin/feedback`

```
Feedback        [ Open · 12 ] [ Closed ] [ All ]      [ All ] [ Ideas ] [ Bugs ]
─────────────────────────────────────────────────────────────────────────────────
● 🐞  Pull stops at "Reading the latest version" after…   @sam       1.0.10 · macOS     🖼 2   2 h ago   New
  💡  Let me pin a session to the top of the list         Anonymous  1.0.9 · Windows           1 d ago   Seen
  🐞  The Codex CLI row says Detecting… forever            @mei       1.0.10 · macOS            3 d ago   Seen
                                         Load more
```

- The list is newest first, 50 at a time, with a cursor.
- **Open** means New and Seen.
- Each row's first line is the message's first line, bold with a dot while
  the ticket is New.
- The top bar's **Super Admin** item carries the count of New tickets, the
  way Reviews carries its count. The Super Admin page gets a Feedback panel
  (*3 new · 6 open*, **Open the inbox**) above its existing sections.

### 3.2 A ticket, `/super-admin/feedback/:ticket`

- **The heading** is the message's first sentence, at most 96 characters,
  because a ticket has no title of its own.
- **Under the heading:**
  - the type, status, and received time;
  - who sent it, as `@login` linking to the GitHub profile, or Anonymous;
  - `Mallard 1.0.10 · macOS · aarch64 · zh-CN`;
  - the reference.
- **The message** is shown as plain text with its line breaks. It is never
  rendered as HTML or Markdown.
- **Images** are thumbnails. A click opens the full size. They are fetched
  with the session cookie and shown as `blob:` URLs, as `FileView.tsx`
  already does.
- **Actions:**
  - *Close*, and *Reopen* on a closed ticket.
  - *Delete…*, for spam. It removes the rows and the images and writes
    `feedback.delete` to `audit_events`.
- Opening a New ticket marks it Seen through an explicit `PATCH`, not as a
  side effect of the `GET`.

## 4. The layers

| Layer | Adds | Works end to end as |
| --- | --- | --- |
| **1** (this design) | The page; `POST /v1/feedback`; the new database and bucket; the inbox and ticket pages; limits; Privacy text; receipts kept on the machine | Users send, admins read, close, and delete |
| **2** | Team replies (the ticket page gets a reply box); the Feedback page lists your tickets with status and the thread, and a dot on Resources › Feedback marks a new reply; the reporter can answer back. Reporter routes take `X-Mallard-Feedback-Key` (§5.3) | Raft's *the team replies in the ticket* |
| **3** | Dropping images onto the page; attaching the recent activity log to a Bug; stripping image metadata; an email to ask@ for each new ticket (the service sends no mail today) | Polish |

Layer 1 already issues the reply key and keeps it on the machine, so
tickets sent before Layer 2 still show replies once it ships. Without that,
they never could (D4).

### 4.1 Layer 2 in detail (mocked, §9)

**In the app**

- **Your feedback.** The Feedback page keeps the composer on top and adds
  *Your feedback* under it: the tickets this machine sent, newest activity
  first. Each row says where its ticket stands: *Waiting for the team*,
  *Seen by the team*, *The team replied*, *You replied*, or *Closed*. This
  is one page rather than Raft's list with a New feedback page behind it,
  so writing stays one click away (D10).
- **The thread.** A row opens its ticket at **Settings › Feedback › its
  first sentence**:
  - your report with its images;
  - the team's replies on the honey wash with the duck;
  - the same composer to answer, with text and up to 3 images (D13).
- **Read state.** Opening a thread marks it read: the receipt's
  `read_through` moves to its newest message.
- **Unread replies** show in three places:
  - the row's *1 new reply*;
  - the Resources › Feedback row, whose button becomes **Read reply** (one
    ticket opens straight to its thread, several open the list);
  - a dot on the sidebar's Settings tab (D11).
- **Text.** Team replies are plain text. Web addresses become links that
  open in the browser (`openExternalUrl`); nothing is rendered as HTML or
  Markdown.
- **No local copy.** The thread is read from the service each time. The app
  keeps no copy of the conversation, only the receipt.

**On the website**

- The ticket page shows the thread and a reply box: **Reply**, and **Reply
  and close** on an open ticket.
- The inbox sorts by latest activity. It shows the newest message under
  each first line (*You: …* or *@mei: …*) and counts the messages.

**Status rules (D12)**

| Event | Status after |
| --- | --- |
| An admin opens a New ticket | Seen |
| The team replies | Unchanged; *Reply and close* closes it |
| The reporter replies | New, including when it was Closed |
| An admin closes or reopens | Closed, or Seen |
| An admin deletes it | Gone. The next check drops the receipt, so it leaves the reporter's list |

**When the app checks (D14)**

- **When:** at launch after the startup load, when Settings opens, and when
  the window regains focus. At most once every 15 minutes.
- **What:** one `POST /v1/feedback/threads` covering every receipt that is
  open or was closed in the last 30 days. The keys ride in the body, never
  in a URL.
- **On failure:** a failed check changes nothing and shows nothing.

## 5. The service (Mallard Cloud)

### 5.1 Database, bucket, and bindings

- **New resources.** Create the D1 databases `mallard-feedback-staging` and
  `mallard-feedback`, and the R2 buckets `mallard-feedback-staging` and
  `mallard-feedback`. Use the WNAM hint, no public access, and no custom
  domain. As with the repository bucket, the bytes are reachable only
  through the Worker.
- **Bindings.** In all three `wrangler.toml` blocks, `FEEDBACK_DB` and
  `FEEDBACK_IMAGES`. Local dev uses its own names. `src/env.ts` types them.
- **Migrations** go in `migrations-feedback/`, applied by new
  `db:feedback:migrate:{local,staging,production}` scripts. Tests read
  them through a second `readD1Migrations` binding in `vitest.config.ts`,
  applied in `test/setup.ts` and typed in `test/env.d.ts`.
- **Separation is deliberate.** Feedback cannot join `users` or `sessions`,
  so a ticket copies `github_user_id` and `github_login` when it is sent with
  an account. Deleting an account removes that account's tickets in a step
  after the main deletion batch (`src/routes/deletion.ts`), retried by the
  expiry job if it fails (D6).

### 5.2 Schema (`migrations-feedback/0001_feedback.sql`)

```sql
CREATE TABLE tickets (
  id             TEXT PRIMARY KEY,            -- newId("fbt")
  kind           TEXT NOT NULL CHECK (kind IN ('idea','bug')),
  status         TEXT NOT NULL CHECK (status IN ('new','seen','closed')),
  reply_key_hash TEXT NOT NULL,               -- sha256(TOKEN_PEPPER || key), as session tokens are kept
  github_user_id INTEGER,                     -- NULL when anonymous
  github_login   TEXT,
  app_version    TEXT NOT NULL,               -- from X-Mallard-Client, at most 32 characters
  os             TEXT NOT NULL CHECK (os IN ('macos','windows','linux')),
  arch           TEXT NOT NULL CHECK (arch IN ('aarch64','x86_64')),
  locale         TEXT NOT NULL CHECK (locale IN ('en','zh-CN')),
  created_at     INTEGER NOT NULL,
  updated_at     INTEGER NOT NULL,
  closed_at      INTEGER
);
CREATE INDEX tickets_inbox   ON tickets(status, created_at DESC);
CREATE INDEX tickets_account ON tickets(github_user_id) WHERE github_user_id IS NOT NULL;

CREATE TABLE messages (                       -- the report is the first message; replies are Layer 2
  id         TEXT PRIMARY KEY,                -- newId("fbm")
  ticket_id  TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  author     TEXT NOT NULL CHECK (author IN ('reporter','team')),
  team_login TEXT,
  body       TEXT NOT NULL,                   -- 1 to 10,000 characters
  created_at INTEGER NOT NULL
);
CREATE INDEX messages_thread ON messages(ticket_id, created_at);

CREATE TABLE images (
  id         TEXT PRIMARY KEY,                -- newId("fbi")
  ticket_id  TEXT NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  position   INTEGER NOT NULL CHECK (position BETWEEN 1 AND 3),
  media_type TEXT NOT NULL CHECK (media_type IN ('image/png','image/jpeg','image/webp','image/gif')),
  bytes      INTEGER NOT NULL CHECK (bytes BETWEEN 1 AND 10485760),
  sha256     TEXT NOT NULL,
  object_key TEXT NOT NULL UNIQUE             -- tickets/{ticket}/{image}
);

CREATE TABLE tallies (                        -- daily send limits
  day     INTEGER NOT NULL,                   -- UTC day number
  sender  TEXT NOT NULL,                      -- 'u:{github_user_id}', 'ip:{hash}', or '*' for the whole service
  messages INTEGER NOT NULL,                  -- new tickets and, in Layer 2, replies
  bytes   INTEGER NOT NULL,
  PRIMARY KEY (day, sender)
);
```

The `messages` table exists from the start because the ticket is a thread
in the target design (Layer 2). Keeping the report as message 1 means
replies never move data.

### 5.3 Routes

| Route | Who | Does |
| --- | --- | --- |
| `POST /v1/feedback` | Anyone; an optional `Bearer` attaches the account | Multipart (§5.4). 201 `{ticket_id, reply_key, created_at}` |
| `GET /v1/super-admin/feedback?status=&kind=&cursor=` | Super admin | Inbox page and the New count |
| `GET /v1/super-admin/feedback/:ticket` | Super admin | Ticket, messages, and image metadata |
| `PATCH /v1/super-admin/feedback/:ticket` | Super admin | `{status: "seen" \| "closed" \| "new"}` through `readJsonBody` |
| `DELETE /v1/super-admin/feedback/:ticket` | Super admin | Rows and objects, plus `feedback.delete` in `audit_events` |
| `GET /v1/super-admin/feedback/:ticket/images/:image` | Super admin | Bytes in the `streamR2` style: `no-store`, `nosniff`, the stored type, and `Content-Security-Policy: sandbox` |

Layer 2 adds these:

| Route | Who | Does |
| --- | --- | --- |
| `POST /v1/feedback/threads` | Holders of the keys | Body `{tickets: [{id, key, read_through}]}`, at most 200. Answers each with its status, seen, `heading` (the first message's first 120 characters), `last_message_at`, `last_author`, and `unread` (team messages after `read_through`). An unknown ticket and a wrong key both answer `gone`, so nobody can tell them apart |
| `GET /v1/feedback/:ticket` | The key | The thread: the messages and their image metadata |
| `POST /v1/feedback/:ticket/messages` | The key | Multipart `body` and 0 to 3 `image`, under §5.4's rules. The ticket becomes New |
| `GET /v1/feedback/:ticket/images/:image` | The key | The reporter's images, served like the admin route |
| `POST /v1/super-admin/feedback/:ticket/messages` | Super admin | `{body, close}` through `readJsonBody`, plain text up to 10,000 characters |

The reporter routes read the key from `X-Mallard-Feedback-Key`, not from
`Authorization`, because `resolveActor` refuses any bearer token that isn't
a session. The key is matched by its hash (`reply_key_hash`) in constant
time.

### 5.4 `POST /v1/feedback`

- **The body** is `multipart/form-data` of at most 31 MiB, parsed by the
  runtime's `request.formData()`. This is the first multipart route; JSON
  routes stay capped at 64 KiB.
- **Exactly these parts are allowed:**
  - `kind` (`idea` or `bug`);
  - `body` (1 to 10,000 characters after trimming);
  - `locale`;
  - zero to three `image` files.
  Anything else is `invalid_request`.
- **`X-Mallard-Client`** is required and parsed strictly.
- **Image checks:**
  - the type comes from the bytes (the PNG, JPEG, WebP, and GIF
    signatures), never from the declared type, so SVG, HEIC, and everything
    else are refused;
  - each image is 1 byte to 10 MiB;
  - the SHA-256 is computed and stored.
- **Order of writes:** validate everything, put the images to
  `FEEDBACK_IMAGES` (the keys use a fresh ticket ID), then insert the
  ticket, its first message, and its images in one `FEEDBACK_DB.batch`, so
  a ticket appears complete or not at all. If the batch fails, the handler
  deletes the objects it just wrote.
- **Limits** reuse the star limiter's idea (`src/routes/stars.ts`). A sender
  is the account, or the connection address (IPv6 by its /64) hashed under
  the day's secret. The secret helpers are lifted out of `stars.ts` and
  shared, so the address is never stored. One batch checks and bumps
  `tallies`:
  - 10 messages (new tickets and replies together) and 100 MB a day per
    sender, which is three full-size tickets;
  - 500 messages and 2 GB a day for the whole service.
  Over a limit, the answer is 429 `feedback_limit_reached`. A Cloudflare
  rate-limit rule on this path at the edge is an operator step on top.
- **Cookies:** a browser carrying a website cookie is held to the existing
  Origin and `X-Requested-With` check, so a cross-site form can't post as a
  signed-in user.

### 5.5 Jobs, privacy, and retention

- **The `*/5` expiry job gains two sweeps:**
  - tallies older than two days;
  - closed tickets more than 365 days after `closed_at`, rows and images
    (D6).
  It also retries any account deletion whose feedback step failed.
- **The Privacy page** (`web/src/pages/PrivacyPage.tsx`) gets a Feedback
  section. It covers:
  - what is kept: the message, the images, the version, OS family,
    processor and language, and the GitHub account when one is included;
  - why: fixing bugs and planning;
  - who reads it: the team's admins;
  - how long: until a year after it is closed, or until you ask
    privacy@mallard-ai.com;
  - that the daily limit uses the hashed address and keeps it for a day.
  "We don't collect your email address" stays true, because the form asks
  for none.

### 5.6 As built (2026-11-27)

The service is on `claude/feedback-service-73e2ef` in `mallardInternal`
(commit `0d18aab`; not pushed, not deployed). It differs from the sections
above in these ways:

- **`feedback_erasures`** in the main database makes the account-deletion
  step retryable (§1).
- **`/v1/readyz`** also checks `FEEDBACK_DB` and `FEEDBACK_IMAGES`. Staging
  and production answer 503 until their database and bucket exist (the
  README's first-deploy steps).
- **Hashing:** the anonymous sender hash uses the stars' day secret with a
  `feedback:` scope, so it can't be matched against star hashes.
- **Tallies:** they are checked before any image uploads. Today's and
  yesterday's are kept, and the Privacy text says so.
- **429 answers** carry `Retry-After` set to the seconds until 00:00 UTC.
- **Known gap:** if the Worker dies between storing images and writing the
  rows, those images stay in the bucket. The design accepts this.

The desktop was checked against it locally. Tickets were encoded by the
browser and sent with the desktop's headers: a signed-in bug with two
screenshots and an anonymous Chinese idea arrived intact. An SVG got 400,
and a stale sign-in got 401. The admin inbox showed both tickets and marked
the opened one Seen; its reference matched the desktop's.

## 6. The desktop pieces

- **`crates/mallard-infrastructure/src/managed_cloud/client.rs`:**
  - `submit_feedback(body: Bytes, content_type) -> FeedbackCreated`, which
    posts to `/v1/feedback` with `X-Mallard-Client`;
  - `feedback_limit_reached` joins `SERVICE_ERROR_CODES`;
  - 429 already maps to `ErrorKind::RateLimit`.
  `managed_cloud/stub.rs` learns the route, so desktop tests keep pace with
  the Worker.
- **`crates/mallard-infrastructure/src/feedback.rs`** owns the receipts
  document, `~/.mallard/feedback.json`:
  - schema 1, read bounded at 128 KiB and written atomically, like
    `app_settings`;
  - the newest 200 receipts, each with its `read_through` in Layer 2;
  - the reply key held as a `SecretValue` and never logged.
  Reset Mallard removes it with the rest of `~/.mallard`.
- **`src-tauri/src/feedback.rs`** holds the two commands, registered in
  `lib.rs`. **`get_feedback_context`** returns the app version, OS family,
  processor, and the account Send as offers: the first Mallard Cloud
  storage, by name, on `managed_cloud::default_origin()`. **`send_feedback(request:
  tauri::ipc::Request)`** works like this:
  - the body is the raw multipart bytes, refused above 31 MiB, along with
    a `multipart/form-data; boundary=…` header;
  - an optional `Mallard-Feedback-Account` header names the storage whose
    token to attach;
  - it sends to `managed_cloud::default_origin()`, refusing an account
    whose storage points at another origin;
  - it records the receipt and returns `FeedbackSent`;
  - failures come back as `FeedbackFailure { code }`: `feedback_unreachable`,
    `feedback_limit_reached`, `feedback_sign_in_expired`,
    `feedback_refused`, `feedback_too_large`,
    `feedback_account_unavailable`, or `feedback_failed`.
  The receipt has no `kind`: Rust passes the body on without reading it,
  and the service knows the kind. Tauri 2.11's `invoke` passes the bytes
  without base64.
- **`src/components/feedback/`:**
  - `FeedbackPage.tsx`, the page;
  - `feedbackModel.ts`, pure helpers: the image rules, placeholders, and
    building the body with `new Response(formData)`;
  - `projectSyncApi.sendFeedback` is the one `invoke`.
  `SettingsPage.tsx` switches between its groups and the Feedback page, and
  `Icons.tsx` gains `bug`, `photo-plus`, and `send`. Strings go in both
  languages.
- **What to verify natively:** that `<input type="file">` and pasting an
  image work in WKWebView and WebView2 under `tauri dev`. If the file input
  doesn't, the picker becomes the dialog plugin and Rust reads the files.
  That changes only how bytes reach the body.

## 7. Plan after approval

**Service first**, so that no app release can point at a missing route.

1. **Feedback database and bucket.** Bindings, migration, `POST
   /v1/feedback`, and limits. Tests cover:
   - parts, sizes, signatures, and SVG refusal;
   - the batch writing everything or nothing;
   - anonymous and account senders, and an expired token;
   - each limit;
   - cross-site cookie posts.
2. **Super-admin routes, pages, and the New count.** Tests check that
   non-admins get 403, image headers, `PATCH` and `DELETE`, and the audit
   row. Run `npm test`, `npm run test:web`, and `npm run typecheck`.
3. **Privacy section, retention and tally sweeps, the account-deletion
   step.**
4. **Staging.** Create the resources, migrate, deploy, and run `curl
   /v1/readyz`.
5. **Desktop.** The client method and stub, receipts, the command, the
   page, Settings wiring, and the strings. Tests cover:
   - the model: image rules and the multipart fields;
   - the page in English and Chinese;
   - the command's bounds and the origin check;
   - receipts: bounded and atomic.
   Run `npm run build`, `npm run test:frontend-integration`, and `cargo test
   --manifest-path src-tauri/Cargo.toml --lib`.
6. **Native check against staging.** Set
   `MALLARD_MANAGED_CLOUD_ORIGIN=https://staging.mallard-ai.com` in a dev
   build. Send an Idea and a Bug, with picked and pasted images,
   anonymously and with an account. Then find them in the staging inbox,
   close one, delete one, and trip the limit.
7. **Production.** Create the resources, migrate, deploy, then release the
   app.
8. **Docs.** The Resources design's Feedback row, `FEATURES.md`, and the
   website's App settings page.

## 8. Decisions I need

| # | Question | Recommendation |
| --- | --- | --- |
| D1 | Who can send: anyone (anonymous, with limits) or only people signed in to Mallard Cloud? Many users keep their storage in a local folder, R2, Dropbox, or Feishu | **Anyone.** The account is optional |
| D2 | When this machine has a Mallard Cloud account, does Send as start on? | **On**, shown on the page with a switch |
| D3 | Admins: reuse super admins (`service_role`), or a separate feedback-admin list? | **Reuse super admins.** Nothing new to grant or keep in sync |
| D4 | Issue the reply key and keep receipts on the machine from Layer 1, before replies exist? | **Yes.** Otherwise tickets sent before Layer 2 can never show a reply |
| D5 | Replies (Raft's *the team replies in the ticket*): Layer 2, or in the first build? Both are mocked (§9) | **Layer 2** |
| D6 | Retention: delete closed tickets a year after closing, and delete an account's tickets with the account? | **Yes** to both |
| D7 | Images: PNG, JPEG, WebP, and GIF only, sent as they are, with metadata stripping in Layer 3? | **Yes.** Screenshots carry no location; the hint warns about photos |
| D8 | One multipart request, or the store's pattern of JSON first and then one streamed `PUT` per image? | **Multipart.** A ticket is whole or absent; the `PUT` pattern needs a half-sent state and a sweeper |
| D9 | Limits: 10 messages and 100 MB a day per sender; 500 messages and 2 GB a day for the service? | **As stated.** Tune after launch |
| D10 | One Feedback page (composer on top, Your feedback under it), or Raft's list page with a New feedback page behind it? | **One page.** Writing stays one click from Settings, and the list appears once there is something in it |
| D11 | Should an unread reply also put a dot on the sidebar's Settings tab? | **Yes.** Otherwise a reply waits unseen until Settings is opened |
| D12 | The status rules in §4.1: a reporter's reply makes a ticket New again, even a Closed one; a team reply changes nothing unless it is Reply and close | **As stated** |
| D13 | Team replies as text only, and reporter replies with up to 3 images like a new ticket? | **Yes.** Admins link to the docs; the screenshots come from the reporter |
| D14 | When the app checks for replies: at launch, on opening Settings, and on window focus, at most every 15 minutes, with one batched request | **As stated** |

## 9. The mock

Both halves are mocked on their real code and stylesheets, with fixture
data. Nothing in either mock ships.

- **The app** (`mockups/settings-resources/` in this repository) runs the
  real Mallard app on mock IPC. *Write feedback* in Settings › Resources
  opens the Feedback page (`FeedbackMock.tsx`). Send builds the real
  multipart body and hands it to `send_feedback` as a raw IPC body. The
  harness decodes that body and shows the request Rust would send on: the
  headers, every part, and the answer.
  - `?view=feedback` opens the page directly.
  - `?draft=bug|idea` fills it with a sample message and real Mallard
    screenshots.
  - `?send=ok|offline|limit|expired|badimage` picks the service's answer.
  - `?layer=2` turns on replies: the Your feedback list, the unread marks
    on the Resources row and the sidebar, threads, and answers. Threads go
    through `list_feedback_threads`, `get_feedback_thread`,
    `mark_feedback_read`, and `send_feedback_reply`.
  - `&view=feedback&ticket=fbt_q7k2m9` opens a thread. The other samples
    are `fbt_w3n5r9` and `fbt_6n2w7j`, which is closed, so answering it
    reopens it.
  - Pasting a screenshot into the message adds it.
- **The website** (`mallardInternal/cloudflare/managed-cloud/web/`
  `feedback-admin-harness.html` and `src/feedback-admin-harness.tsx`)
  draws the inbox, a ticket, and the Super Admin panel behind a copy of the
  signed-in bar. It uses the site's own components and stylesheet; the
  rules the pages would add sit in the harness's HTML. Opening a New
  ticket, Close and Reopen, and Delete all work on the fixtures. Under the
  page, the harness prints the requests it would make.
  - `?path=` opens a route.
  - `?theme=light|dark` picks the theme.
  - `?empty=1` shows an inbox with nothing open.
  - Layer 2 is always on there. Each ticket shows its thread and a reply
    box (`?reply=…` fills it), and a reporter's follow-up shows as New.
  - Harness files are exempt from the site's i18n guard, and this one
    passes `tsc -p web/tsconfig.json`.

```bash
npx vite --port 1447 --strictPort
```

The command above serves the app mock at
`http://localhost:1447/mockups/settings-resources/`. That index shows the
layouts side by side with switches, including the Send answers. The website
harness is `http://localhost:5173/feedback-admin-harness.html` on the site's
dev server (`managed-cloud-web` in `.claude/launch.json`).

`node mockups/settings-resources/capture.mjs` saves 2x screenshots of both
into `mockups/settings-resources/out/`:
- `feedback-*` are the app page;
- `replies-*` are the app's Layer 2;
- `admin-*` are the website, with `admin-thread-light` showing its
  Layer 2.
