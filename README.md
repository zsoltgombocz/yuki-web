# yuki-web

The web console for yuki-core, the runtime of the Yuki persona. It runs on the same host as the daemon and lets the owner see what Yuki did and why
without SSH: the activity log, every run with its full trace, heartbeats and outreach decisions,
the log store with a live tail, costs against the daily budget, jobs and reminders, and exports.

This version is **read-only**. Persona editing (with diff, history and rollback) and an update
button come in later releases.

- One account, the owner's. No default password: setup goes through a one-time link.
- The daemon's API token stays on the server. The browser talks only to yuki-web, which proxies an
  allowlist of the daemon's read-only `GET` routes and adds the token itself.
- Text written by other people, web pages and tools is always shown as text, never as HTML.
- Strict Content-Security-Policy, no inline scripts or styles, light and dark themes.

## Requirements

- A host running yuki-core with contract **2.3.0 or later in the 2.x line**
  (`yukiContract: ^2.3.0` in `package.json`). `yukictl status` shows the core's contract.
- Node.js 24 (the same Node the daemon uses).
- Linux x64 for the release tarball. Other platforms can build from source.

## Install

yuki-web is installed and managed by `yukictl`, as root:

```bash
# download yuki-web-vX.Y.Z-linux-x64.tar.gz (and .sha256) from the releases page, then:
sudo yukictl web enable --from ./yuki-web-vX.Y.Z-linux-x64.tar.gz
sudo yukictl web setup
```

`yukictl web enable` creates the unprivileged `yuki-web` user and `/var/lib/yuki-web` (0700),
unpacks the release to `/opt/yuki-web/<version>` with a `current` symlink, writes
`/etc/yuki/web.env` (root 0600), installs and starts `yuki-web.service`, and sets
`web.enabled: true` in the core's config. Run it again after changing `web.*`.
`yukictl web disable` stops the service and keeps the data. `yukictl update` updates yuki-web
together with yuki-core.

`yukictl web setup` prints a one-time link like `http://127.0.0.1:8790/setup#<token>`. The token
is in the URL fragment, so it never reaches a server or proxy log. Open it (through one of the
ways below) within **30 minutes**. The setup page:

1. shows a QR code and the secret for an authenticator app (TOTP: SHA-1, 6 digits, 30 seconds);
2. asks for a password (at least 12 characters) and a code from the app;
3. shows 10 recovery codes **once**. Store them: each works once in place of an authenticator code
   when admin actions arrive in a later release.

The link works once. Forgot the password or lost the phone? `sudo yukictl web reset-password`
prints a new link; using it replaces the password and the authenticator and ends every session.

### Configuration

Set by systemd from `/etc/yuki/web.env` (written by `yukictl web enable`):

| Variable         | Default             | Meaning                                                  |
| ---------------- | ------------------- | -------------------------------------------------------- |
| `YUKI_API_URL`   | (required)          | The daemon's API, e.g. `http://127.0.0.1:8787`           |
| `YUKI_API_TOKEN` | (required)          | The owner token of the daemon's API (never sent onwards) |
| `YUKI_WEB_BIND`  | `127.0.0.1`         | One IP address to listen on (wildcards are refused)      |
| `YUKI_WEB_PORT`  | `8790`              | The port                                                 |
| `YUKI_WEB_DATA`  | `/var/lib/yuki-web` | `web.db` (account, sessions, login audit), `setup-token` |

The service runs as `yuki-web` with systemd hardening (read-only system, no capabilities, only
`/var/lib/yuki-web` writable). The unit ships with yuki-core (`deploy/systemd/yuki-web.service`)
and `yukictl web enable` installs it. `MemoryDenyWriteExecute` stays off because Node's JIT needs it.

## Reaching it

yuki-web listens on `127.0.0.1:8790` by default and has no TLS of its own. Pick one way to reach
it; none of them needs a change in yuki-core.

**VPN (Tailscale):** HTTPS inside your tailnet.

```bash
sudo tailscale serve --bg --https=443 http://127.0.0.1:8790
```

Then open `https://<host>.<tailnet>.ts.net/`. WireGuard to the host plus the SSH tunnel below
works too.

**Reverse proxy with TLS** on the same host. Caddy:

```caddyfile
yuki.example.org {
  reverse_proxy 127.0.0.1:8790 {
    flush_interval -1   # keep the live log tail streaming
  }
}
```

nginx:

```nginx
server {
  listen 443 ssl http2;
  server_name yuki.example.org;
  ssl_certificate     /etc/letsencrypt/live/yuki.example.org/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/yuki.example.org/privkey.pem;

  location / {
    proxy_pass http://127.0.0.1:8790;
    proxy_set_header Host $host;
    proxy_http_version 1.1;
    proxy_buffering off;        # live log tail (Server-Sent Events) and export downloads
    proxy_read_timeout 1h;
  }
}
```

Keep the `Host` header: writes are checked against it (same-origin check).

**SSH tunnel** from your computer:

```bash
ssh -L 8790:127.0.0.1:8790 host
```

Then open <http://localhost:8790>. Browsers accept the `Secure` session cookie on `localhost`.

**Plain HTTP on any address other than loopback is not supported.** The session cookie is
`Secure` (with the `__Host-` prefix), so browsers refuse it over plain HTTP elsewhere, and a
password should never cross a network unencrypted. Do not set `YUKI_WEB_BIND` to a LAN or public
address without a TLS proxy in front.

## Using it

| Page             | What it shows                                                                             |
| ---------------- | ----------------------------------------------------------------------------------------- |
| Overview         | Mode, lanes, queue, outbox, today's budget and the latest activity                        |
| Activity         | The activity log: category, lane and text filters, date range, infinite scroll            |
| Runs             | Turns (chat and proactive) or any kind (heartbeat, nightly, …); outcome, lane, person     |
| Run detail       | Summary, messages, the trace layer by layer, model and tool calls, log and activity lines |
| Heartbeats       | Heartbeat runs and the outreach decisions with their reasons                              |
| Logs             | Log store history with level, module, lane, run filters; live tail with pause/resume      |
| Costs            | Spend per day and role against the daily budget                                           |
| Jobs & reminders | Background jobs with their state; reminders by status                                     |
| Export           | A day or up to 31 days as one gzip JSON download, traces optional                         |
| Account          | Login audit, sessions (end one or all), log out                                           |

The search box and the date range in the top bar filter the current page; every filter lives in
the URL, so a filtered view can be bookmarked. Deep links: `/runs/<run id>` and
`/messages/<Discord message id>` (opens the run that wrote or answered the message). The trace's
rationale is the model's own explanation and is labelled as unverified.

## Security model

- **Login:** password only (the authenticator is for confirming admin actions in later releases).
  5 attempts per minute per client address; after 10 failures in a row the account locks for 15
  minutes. Every login, failure and lockout is in the login audit on the Account page. Behind a
  reverse proxy all clients share the proxy's address, so the per-address limit acts as a global
  limit there.
- **Passwords:** Node's built-in scrypt (N = 2^15, r = 8, p = 1, 32-byte salt, 64-byte key),
  compared in constant time. Recovery codes and session tokens are stored hashed.
- **Sessions:** 32 random bytes in the `__Host-yuki_session` cookie (`Secure`, `HttpOnly`,
  `SameSite=Strict`, `Path=/`), 12 hours idle and 7 days at most.
- **Writes:** `POST` only, with a per-session CSRF token header and a same-origin request
  (`Sec-Fetch-Site: same-origin`, or a matching `Origin`); anything else is refused with 403.
- **API proxy:** only the `GET` routes of the core's contract (`contracts/openapi.json`) are
  forwarded, with the query string and nothing else from the browser (no cookies, no headers);
  anything else is 404, other methods 405.
- **Headers:** `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self';
img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none';
form-action 'self'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`,
  `Cross-Origin-Opener-Policy: same-origin` on every response. The build fails if the frontend
  output contains an inline script or style.
- **Contract check:** at start and every minute yuki-web reads the core's `GET /api/v1/status`.
  When its `contractVersion` is outside `yukiContract`, yuki-web keeps running but serves only an
  error page (`yuki-core contract X, this yuki-web supports ^2.3.0: update yuki-web`), logs it,
  and `/healthz` reports `compatible: false`.
- **Logs:** JSON lines on stdout (the journal): requests with method, path, status and duration.
  Never tokens, passwords, cookies or request bodies.

`GET /healthz` (no login) returns
`{"ok", "version", "coreContract", "supports", "compatible"}`.

## Development

```bash
pnpm install
cp .env.example .env          # set YUKI_API_TOKEN to your local yuki-core API token
pnpm dev                      # server on :8790 (tsx watch) and Vite on :5173
pnpm dev:setup-token          # writes a setup token into .data and prints the link
```

`pnpm dev` expects a yuki-core daemon with the API on (`observability.api.enabled: true` or
`web.enabled: true`) at `YUKI_API_URL`. Open <http://localhost:5173>; Vite proxies `/api`, `/auth`
and `/healthz` to the server.

```bash
pnpm check              # typecheck + lint + format check + tests
pnpm test               # vitest
pnpm build              # server/dist (tsc) and public/ (Vite), checks for inline scripts/styles
pnpm start              # the built server (node server/dist/main.js)
pnpm release:tarball    # release/yuki-web-vX.Y.Z-<os>-<arch>.tar.gz and .sha256
```

`pnpm release:tarball` builds, stages `yuki-web-vX.Y.Z/` with `package.json`, `server/dist`,
`public/` and production `node_modules`, and packs it. The native module (better-sqlite3) is built
for the machine that runs it, so server tarballs come from CI on linux-x64: pushing a tag
`vX.Y.Z` that matches `package.json` and has a `CHANGELOG.md` section publishes
`yuki-web-vX.Y.Z-linux-x64.tar.gz` and its `.sha256` to the release.

### Layout

```
server/src/      node:http server: auth, sessions, setup, proxy, contract check, static files
server/test/     server tests (vitest, injected clock, fake upstream)
web/src/         React frontend (pages/, components/, lib/)
web/test/        frontend tests, including the untrusted-rendering test
contracts/       the yuki-core contract documents this version is built against (2.3.0)
scripts/         dev runner, dev setup token, build check, release tarball
deploy/          reference systemd unit
```

The frontend is built only against `contracts/` (OpenAPI and JSON Schemas copied from the core
release it targets); responses are validated with zod.

### Dependencies

Runtime (shipped in the tarball's `node_modules`):

| Package          | Why                                                                              |
| ---------------- | -------------------------------------------------------------------------------- |
| `better-sqlite3` | `web.db` (account, sessions, login audit): synchronous, WAL, same as yuki-core   |
| `zod`            | Validation at every boundary (environment, request bodies, files, API responses) |

Everything else on the server is Node's standard library: `node:http`, `node:crypto` (scrypt,
HMAC for TOTP), `fetch` for the proxy. Logging is a small JSON-lines logger, semver range checks
a small caret-range parser.

Build and development only (bundled into `public/` or used by tooling):

| Package                                                                                                        | Why                                              |
| -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `react`, `react-dom`                                                                                           | The UI                                           |
| `react-router`                                                                                                 | Routes, deep links, filters in the URL           |
| `@tanstack/react-query`                                                                                        | Fetching, caching, cursor paging                 |
| `tailwindcss`, `@tailwindcss/vite`                                                                             | Styling (compiled to one CSS file)               |
| `qrcode`                                                                                                       | The TOTP QR code on the setup page (a data: URL) |
| `vite`, `@vitejs/plugin-react`                                                                                 | Frontend build and dev server                    |
| `typescript`, `tsx`, `@types/*`                                                                                | Types, the server build, the dev runner          |
| `vitest`                                                                                                       | Tests                                            |
| `eslint`, `typescript-eslint`, `@eslint/js`, `eslint-plugin-react-hooks`, `eslint-config-prettier`, `prettier` | Lint and format                                  |

Markdown is not rendered anywhere, so there is no Markdown dependency; everything is plain text.
