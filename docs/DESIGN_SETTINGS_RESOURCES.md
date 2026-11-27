# Design: Settings › Resources

Date: 2026-11-26. Status: **built as layout A, named Resources, last on the
page, with About Mallard moved in** (uncommitted as of 2026-11-27). A
clickable mock of both layouts runs on the real app on mock IPC:
`mockups/settings-resources/` (§8). Feedback is now an in-app page backed by
Mallard Cloud, designed in
[`DESIGN_IN_APP_FEEDBACK.md`](./DESIGN_IN_APP_FEEDBACK.md). It replaces the
`mailto:` row this document first proposed.

Asked for: a Resources section in Settings like Raft's (About,
Documentation, Feedback, Release notes). Feedback was first to go to
`ask@mallard-ai.com`, and is now to work as Raft's does, stored in Mallard
Cloud.

This document leads with the metadata the change would add, as the earlier
design docs do. Section 4 lists the decisions I need from you.

## 1. Metadata at a glance

| Where | What changes | New field? |
| --- | --- | --- |
| Portable manifest (schema 1) | Nothing | No |
| `~/.mallard` (settings, log policy, any document) | Nothing | No |
| Webview preferences (`mallard.*` keys) | Nothing | No |
| Tauri commands and DTOs (`lib.rs`, `src/types.ts`) | Nothing | No |
| Capabilities (`src-tauri/capabilities/default.json`) | Nothing. `opener:default` already allows `https:` URLs | No |
| Dependencies | Nothing | No |
| Frontend constants | `DOCS_URL`; reuses `RELEASES_PAGE_URL` from `AppUpdater.tsx` | n/a |
| Interface strings (en, zh-CN) | One section name and four rows | n/a |

The section itself stores nothing and asks the backend for nothing. Two
rows open the browser, About drives the updater that Settings already has,
and Feedback opens the Feedback page. Everything that page adds is listed
in `DESIGN_IN_APP_FEEDBACK.md` §1.

## 2. What it looks like

It is the last group on the Settings page, after Local data: one card with
four rows in Raft's order. This is layout A, which I recommend (D3).

| Row | Sentence | Control | Opens |
| --- | --- | --- | --- |
| About Mallard | Today's version line, e.g. *Mallard 1.0.10 is the newest release. Checked 5 minutes ago.* | **Check for updates**, or **Restart to update** once a release is ready | Nothing new: the existing updater |
| Documentation | Guides to storages, projects, and Push and Pull. | **Open docs ↗** | `https://mallard-ai.com/docs` |
| Feedback | Ideas and bug reports go straight to the Mallard team. | **Write feedback** | Settings › Feedback, the in-app page (`DESIGN_IN_APP_FEEDBACK.md`) |
| Release notes | What changed in each version, on GitHub. | **View releases ↗** | `https://github.com/Git4Agent/mallard-app/releases` |

Chinese: 资源 (or 帮助, D1) · 关于 Mallard · 使用文档 / 打开文档 · 反馈 /
写反馈 · 更新日志 / 查看更新日志.

Layout B is a Raft-style link list: icon, label, and a trailing address or ↗,
with the whole row acting as the link. Both are in the mock.

### 2.1 About: the App version row moves here

Privacy holds Credential redaction, Automatic updates, and App version today.
App version is not a privacy setting; it is the "About" that Raft shows. It
moves here with its behavior unchanged (the same updater and the same
newest, ready, and restarting states) and is renamed **About Mallard**.
Automatic updates stays in Privacy, because what it governs is Mallard
reaching GitHub on its own. After the move Privacy has two rows.

### 2.2 Feedback: an in-app page

**Write feedback** opens **Settings › Feedback**, Raft's composer in
Mallard's style: Idea or Bug, a message, and up to 3 images. It sends to a
feedback service in Mallard Cloud that has its own database and bucket, and
admins read the tickets on the website. Everything about it is in
[`DESIGN_IN_APP_FEEDBACK.md`](./DESIGN_IN_APP_FEEDBACK.md). No row here
opens a mail app. The address ask@mallard-ai.com appears only in the
Feedback page's failure text.

### 2.3 Release notes: which page

The target is GitHub's Releases list, newest first. It covers the installed
version and anything newer, including a release that is downloaded and
waiting for a restart. The sidebar's **What's new** pill still opens the tag
page of the version that was just installed.

The website's docs page titled "Releases" (`/docs/releases`) explains Mallard
Cloud repository releases, not app versions, so it is not the target.

### 2.4 Documentation: language

There is one URL for both languages. The website has no language parameter:
it follows the visitor's stored choice or the browser's languages
(`web/src/language.ts`). Opening the docs in the app's own language would
need a website change, so it is left out here.

## 3. Deliberately not added

- **Release notes rendered inside the app.** That needs either a bundled
  changelog or a network fetch.
- **Help menu items in the menu bar.** These could come in a later layer
  (§6).

What Feedback leaves out (log attachments, the OS version, metadata
stripping) is listed in `DESIGN_IN_APP_FEEDBACK.md` §2.4 and §4.

## 4. Decisions I need

| # | Question | Recommendation |
| --- | --- | --- |
| D1 | Name the section **Resources** (Raft's name) or **Help**? In Mallard, "resources" already means the things that sync: Push's "selected resources", the Library's "Add resource…", a repository's Resources count. Settings › Resources could read as sync configuration. | **Help** (帮助). If you prefer Raft's word, use Resources (资源); nothing else changes. The mock shows both (`heading=`) |
| D2 | Move App version out of Privacy into this group as About Mallard? | **Yes.** There stays one version row, and Automatic updates stays in Privacy. `docs/FEATURES.md` and the website's App settings page change with it |
| D3 | Layout A, settings rows (label, sentence, button), or layout B, a Raft-style link list (icon, label, trailing detail or ↗, whole row clickable)? | **A.** It is the same pattern as every other group, and each row keeps a sentence saying what it does. B adds a new row type and drops the sentences |
| D4 | Position: last (after Local data, as Raft does), or before Local data so Reset stays at the bottom? | **Last.** People look for About and the version at the end, and Reset keeps its confirm dialog |
| D5 | Release notes target: the Releases list, or the installed version's tag page? | **The list** (§2.3) |
| D6 | Should Documentation, Write feedback, and Release notes also go in the app's ⋯ menu or the macOS Help menu? | **Not now.** It can be a later layer (§6) |

The Feedback page's own decisions are in `DESIGN_IN_APP_FEEDBACK.md` §8.

## 5. How it plugs in

- `SettingsPage.tsx` gets one more
  `<section className="sync-settings-group" aria-labelledby="settings-resources">`
  built from the existing `SettingsRow`, with the App version row moved into
  it. Documentation and Release notes use `openExternalUrl`. Write feedback
  switches the page to the Feedback page (`DESIGN_IN_APP_FEEDBACK.md` §6).
- `externalLink.ts` gets `DOCS_URL`.
- `SettingsSectionIcon.tsx` gets a lifebuoy glyph in the 20 px stroke set.
- `src/i18n/en/settings.ts` and `zh-CN/settings.ts` get `sections.resources`
  and a `resources` block. `version.label` becomes About Mallard /
  关于 Mallard.
- Rust, `src/types.ts`, and the capabilities stay untouched.

If you pick B, the only addition is a link-row style in `App.css` (about 30
lines) and two entries in `Icons.tsx`: `book` and `message-report`.

## 6. A later layer (not in this change)

The macOS Help menu is empty today. It could hold *Mallard Documentation*,
*Send Feedback…*, and *Release Notes*. That needs labels in `app_menu.rs`
(en, zh-CN), an `on_menu_event` branch that opens the two URLs through the
opener plugin, and an event that tells the frontend to open the Feedback
page. Windows already shows About there. Only if wanted (D6).

## 7. Plan after approval

1. Frontend: the section, the moved row, the helper, the icon, and the
   strings (en, zh-CN).
2. Tests in `tests/frontend/settings-page.integration.test.tsx`:
   - the heading order ends with the new group;
   - Check for updates is no longer in Privacy and is in the new group;
   - the four rows render with their controls;
   - the Chinese test ("nothing left in English") covers the new strings;
   - row lookups in `app-updater.integration.test.tsx` follow the move.
3. Run `npm run build` and `npm run test:frontend-integration`. In
   `npm run tauri dev`, confirm that Open docs and View releases open in the
   browser and that Write feedback opens the Feedback page. Take a
   screenshot for the PR.

The section can ship before the feedback service does only if the Feedback
row waits for it. The simplest order is to ship them together, after the
service is in production (`DESIGN_IN_APP_FEEDBACK.md` §7).
4. Docs: update `docs/FEATURES.md` ("turned off under Settings › Privacy,
   where Check for updates always works"). The website's App settings page
   (`web/src/docs/app-settings.tsx`, `i18n/*/docs.ts`) and its settings
   screenshot are a separate change in `mallardInternal`.

## 8. The mock

`mockups/settings-resources/` runs the real Mallard app on mock IPC with the
README demo data (`mockups/readme-shots/fixtures.ts`). The harness clicks
the sidebar's Settings tab. The proposed group is mock-only code
(`ResourcesMock.tsx`), mounted after the real Local data group. The real
Privacy group's App version row is hidden there to show the move.

Its Feedback row opens the mocked Feedback page (`FeedbackMock.tsx`). That
page and the website's admin inbox are described in
`DESIGN_IN_APP_FEEDBACK.md` §9.

```bash
npx vite --port 1447 --strictPort
```

The same server is the `mallard-mockups` entry in `.claude/launch.json`.

- `http://localhost:1447/mockups/settings-resources/` shows A, B, the
  Feedback page, the website inbox, and Privacy after the move. It has
  switches for theme, language, name, updater state, and the service's
  answer to Send.
- `live.html?variant=a|b&theme=light|dark&lang=en|zh&heading=resources|help&update=newest|ready&scroll=resources|privacy|top`
  shows one window. Add `&view=feedback` (with `&draft=bug|idea` and
  `&send=…`) for the Feedback page.

Open docs and View releases show the URL they would open.

`node mockups/settings-resources/capture.mjs` saves 2x screenshots of each
state into `mockups/settings-resources/out/` through headless Chrome. The
captures in that folder were taken on 2026-11-26:
- A and B, in light English and dark Chinese;
- Privacy after the move;
- the Feedback page: a bug draft, after a send, and the daily limit in dark
  Chinese;
- the website's inbox, a ticket, and the Super Admin panel.
