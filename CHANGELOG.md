# Changelog

All notable changes to yuki-web are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/). Each release states the yuki-core contract range it
supports (`yukiContract` in `package.json`).

## [Unreleased]

## [0.1.1] - 2026-12-15

Requires yuki-core 0.2.3 or later (contract `^2.6.0`).

### Fixed

- **The Persona page works on a server.** The live persona is read through the core API
  (`GET /api/v1/persona`) instead of the persona directory, which the web's own user cannot enter
  (`/etc/yuki` is not open to it). No host change and no extra permission is needed.

### Removed

- `YUKI_PERSONA_DIR`: no longer used (an old `web.env` that still sets it is fine).

## [0.1.0] - 2026-12-15

Requires yuki-core 0.2.0 or later (contract `^2.4.0`). Install with
`sudo yukictl web enable --from ./yuki-web-v0.1.0-linux-x64.tar.gz`, then `sudo yukictl web setup`.

### Added

- Read-only web console for a yuki-core daemon (contract `^2.4.0`): overview with live status,
  activity log, runs of every kind, run detail with the trace layer by layer, heartbeats and
  outreach decisions, logs with a live tail (pause and resume), costs against the daily budget,
  jobs and reminders, and export of a day or a range as a download.
- Deep links `/runs/{id}` and `/messages/{discordMessageId}`; filters live in the URL.
- One owner account: setup and password reset through a one-time link from
  `yukictl web setup` / `yukictl web reset-password`, scrypt passwords, TOTP enrolment with
  10 recovery codes, rate-limited login with lockout, login audit, sessions with logout and
  logout everywhere, CSRF and same-origin checks on every write.
- Allowlist proxy to the core's read-only API; the API token never reaches the browser.
- Contract check at start and every minute; an incompatible core gets an error page and
  `/healthz` reports `compatible: false`.
- Strict Content-Security-Policy and security headers on every response; light and dark themes.
- Persona editing: edit the persona files in the browser, add new ones, review every change
  as a unified diff, and apply with an authenticator code (or a recovery code) in a confirm
  dialog. The change is filed as a request that the server's root processor validates again and
  applies; the page follows the request and shows the result (files written and Yuki restarting,
  or the refusal with every validation problem). A stale preview is refused and can be reloaded
  while keeping the draft.
- Persona history: saved versions with a comparison against the live files and a rollback that
  restores a version exactly (and can itself be undone), confirmed the same way.
- Admin requests view with each request's status; a hint when the server has not processed a
  request after three minutes.
- Every authenticator confirmation (success, wrong or reused code, rate limit) and every admin
  request is in the audit on the Account page.
- Settings `YUKI_PERSONA_DIR` and `YUKI_ADMIN_DIR` (written by `yukictl web enable`); without them
  the persona page explains how to turn it on.

[Unreleased]: https://github.com/zsoltgombocz/yuki-web/compare/v0.1.1...HEAD
[0.1.1]: https://github.com/zsoltgombocz/yuki-web/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/zsoltgombocz/yuki-web/releases/tag/v0.1.0
