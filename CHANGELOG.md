# Changelog

All notable changes to yuki-web are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/). Each release states the yuki-core contract range it
supports (`yukiContract` in `package.json`).

## [Unreleased]

### Added

- Read-only web console for a yuki-core daemon (contract `^2.3.0`): overview with live status,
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
