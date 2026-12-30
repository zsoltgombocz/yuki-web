# yuki-web

The web console for yuki-core, the runtime of the Yuki persona. It runs on the same host as the daemon and lets the owner see what Yuki did and why
without SSH: the activity log, every run with its full trace, heartbeats and outreach decisions,
the log store with a live tail, costs against the daily budget, jobs and reminders, and exports.

It also edits Yuki's **persona** files in the browser: a diff review, apply with an
authenticator code, version history and rollback. The web never writes the live files itself:
it files a request that root checks again and applies. The **Update** page installs a newer
yuki-core release (and the yuki-web release it pins) the same way, with automatic rollback.

- One account, the owner's. No default password: setup goes through a one-time link.
- The daemon's API token stays on the server. The browser talks only to yuki-web, which proxies an
  allowlist of the daemon's read-only `GET` routes and adds the token itself.
- Text written by other people, web pages and tools is always shown as text, never as HTML.
- Strict Content-Security-Policy, no inline scripts or styles, light and dark themes.

## Requirements

- A host running yuki-core with contract **2.35.0 or later in the 2.x line**
  (`yukiContract: ^2.35.0` in `package.json`). `yukictl status` shows the core's contract.
- Node.js 24 (the same Node the daemon uses).
- Linux x64 for the release tarball. Other platforms can build from source.

## Install

yuki-web is installed and managed by `yukictl`, as root:

```bash
sudo yukictl web enable   # downloads the yuki-web release this yuki-core pins, verifies, installs
sudo yukictl web setup
```

Each yuki-core release pins the matching yuki-web release; `yukictl update` keeps the pair in step.
For a private repository, yukictl needs a GitHub token: `/etc/yuki/github-token` (root:root 0600),
root's `gh auth token`, or the sudo user's `gh auth token`, in that order (never printed). Offline:
copy `yuki-web-vX.Y.Z-linux-x64.tar.gz` and its `.sha256` to the server, `sha256sum -c` it, then
`sudo yukictl web enable --from ./yuki-web-vX.Y.Z-linux-x64.tar.gz`.

`yukictl web enable` creates the unprivileged `yuki-web` user and `/var/lib/yuki-web` (0700),
unpacks the release to `/opt/yuki-web/<version>` with a `current` symlink, writes
`/etc/yuki/web.env` (root 0600), installs and starts `yuki-web.service`, and sets
`web.enabled: true` in the core's config. Run it again after changing `web.*`.
`yukictl web disable` stops the service and keeps the data.

`yukictl web setup` prints a one-time link like `http://127.0.0.1:8790/setup#<token>`. The token
is in the URL fragment, so it never reaches a server or proxy log. Open it (through one of the
ways below) within **30 minutes**. The setup page:

1. shows a QR code and the secret for an authenticator app (TOTP: SHA-1, 6 digits, 30 seconds);
2. asks for a password (at least 12 characters) and a code from the app;
3. shows 10 recovery codes **once**. Store them: each works once in place of an authenticator code
   when you confirm an admin action (persona apply or rollback).

The link works once. To change the password, use the Account page (current password and an
authenticator code). Forgot the password or lost the phone? `sudo yukictl web reset-password`
prints a new link; using it replaces the password and the authenticator and ends every session.

### Configuration

Set by systemd from `/etc/yuki/web.env` (written by `yukictl web enable`):

| Variable         | Default             | Meaning                                                                              |
| ---------------- | ------------------- | ------------------------------------------------------------------------------------ |
| `YUKI_API_URL`   | (required)          | The daemon's API, e.g. `http://127.0.0.1:8787`                                       |
| `YUKI_API_TOKEN` | (required)          | The owner token of the daemon's API (never sent onwards)                             |
| `YUKI_WEB_BIND`  | `127.0.0.1`         | One IP address to listen on (wildcards are refused)                                  |
| `YUKI_WEB_PORT`  | `8790`              | The port                                                                             |
| `YUKI_WEB_DATA`  | `/var/lib/yuki-web` | `web.db` (account, sessions, audit, voicelab rankings), `requests.db`, `setup-token` |
| `YUKI_ADMIN_DIR` | (unset)             | Root's admin directory: request results, persona history                             |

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

The sidebar is a tree. On top are the five monitors: **Live** (the home page, `/`), **Mind**,
**People**, **Content** and **Health**, then **Settings** (Config, Persona, Access, which is the
talk sessions page). **Advanced** stays folded until you open it (or are on one of its pages):
Runs & traces, Activity, Logs, Memory & merges, Jobs, Analysis, and the **System** group: Backup,
Update, Doctor, Export. Promises and Heartbeats left the
navigation (their pages still work; commitments and decisions are on the Mind pages). Every page
kept its URL; `/overview` leads to Live, and the old graph links `/mind?node=…` lead to Mind ›
Explore. Costs is opened from Health, Productions from Content, Search
from ⌘K, and Voicelab (no longer in the navigation) still works at `/voicelab`. The sidebar
collapses to icons (the collapse button beside the name; the letter expands it again) and shows
the yuki-core release at its foot. Each page has a counter for the items of **Needs you** that are
decided there (costs, backup and update count on Health; promises and heartbeats on Mind); a page
with nothing waiting shows none. Badges mark a failed backup, merge proposals to review and an
available update, and a folded section shows a dot when one of its pages has one. The top bar
ends with her state (resting, thinking, quiet or paused) and today's cost against the daily
budget, which lead to Live, and the account menu: Account, the theme and **Log out**.

**Needs you** in the top bar opens a full-height drawer with everything that waits for you, in a
section per page (the page with the worst item first, its count beside it), each item with a link
that opens that item itself (a question, commitment or capability opens on its Mind
page with its drawer: `/mind/curiosities?node=<id>`, and so on). With contract 2.35.0 the list
comes from the core (`GET /attention`): her asks to you (**Answer** opens a box right in the
drawer; **Not needed** drops the question after one short confirm, and when it holds up a promise
offers to drop both or to drop the question and reopen the promise), capability requests and
gaps, content in review, stale commitments (**Not needed** drops or closes it, as its status
allows), merges, persona proposals, budget and backup alerts, updates and analysis warnings. On an older core it is computed in the browser: the daemon offline, the budget, a failed backup, unbalanced
heartbeats, stale promises, content items waiting for your review, memory merges proposed, and an
available update. Its badge counts them in the colour of the worst one. A thin alert strip appears
under the top bar only when something is wrong (daemon offline, budget exceeded, backup failed,
heartbeats unbalanced). ⌘K (Ctrl+K) opens a palette to go to a page, search the runs or the
activity log, or search everything (people, runs, messages, memories, promises and her mind,
grouped; the arrow keys move through every hit and Enter opens it); "All results" opens the
Search page. `/` focuses a page's search box. The console is dark first. On a phone a bottom bar
holds Live, Mind, Content and More (every other page, People and Health first, as cards); Needs
you stays in the top bar. While a drawer shows one item, the breadcrumb ends with its name; Esc
closes the top drawer only (Needs you over a page's drawer closes first). A part
of a page that is loading shows grey bars; one that did not load says what, why, and **Try
again**; an empty one says what it means and what to do.

Every action that needs your authenticator (persona apply, rollback and clean start, update,
config apply and rollback, voicelab run) looks the same: a clear button, a step-up dialog with the 6-digit code in six boxes
(or "Use a recovery code"), then a status line that follows the request to its end ("Waiting for
the server…" → "Applied ✓", or "Refused: …" with the reason). Promise, memory revert, merge,
backup and doctor requests, which need no code, show the same status line.

| Page             | What it shows                                                                                                                 |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Live             | Needs you by page; right now with her last thought; what just happened; conversations; budget, plans, senses                  |
| Health           | Needs you (backup, update, jobs, doctor, budget); model errors, her loop, jobs, doctor; budget, spend per day, system         |
| Activity         | The activity log as a feed by day: category chips with counts, search, lane, person; an entry opens its run                   |
| Runs             | Every run in a table with the total and cost of the filters; the row opens the run in a drawer; filters in URL                |
| Run detail       | Summary, the conversation, why it ran, steps, checks, then the details (context, prompts, raw)                                |
| Heartbeats       | Today hour by hour (or 7 days) coloured by kind with outreach markers, balance, decisions with her reasons, runs              |
| Mind             | Now, Commitments, Curiosities & results, Capabilities, Decisions and Explore (the live graph, list, replay)                   |
| Content          | Her posts, threads and replies for X: waiting for you, ready to post, out there; versions, checks, approve, post              |
| Productions      | Her video productions (opened from a video item on Content); new video; script, sources, fact check; approve                  |
| Logs             | Log lines (time, level, part, message), Follow new lines; level, part, lane, run and event filters; a jump to the run         |
| Costs            | Today vs budget, inner life vs its cap, the daily spend by role or by origin, top runs, cost per model                        |
| Jobs & reminders | What is worth a look; background jobs with their last run (a job opens in a drawer with its state); reminders                 |
| Promises         | Open promises in sections (needs your decision first) with the run that made them; close or drop; recently done               |
| People           | Everyone she knows as cards, grouped; a person in a drawer: now, her words, what is open, memories, mind, runs                |
| Memory           | What she remembers, searchable and filtered; a memory's full text and history with diffs and revert                           |
| Search           | Everything matching a text, grouped (people, runs, messages, memories, promises, mind) with counts                            |
| Export           | A day or up to 31 days as one gzip JSON download with its progress, traces optional; the mind export                          |
| Persona          | Not live yet; editor beside the live persona; review in a drawer, apply with a code; history with rollback; clean start       |
| Backup           | Am I safe (one answer), a card per target (snapshot, check, restore test), back up now, history                               |
| Update           | Releases ready to install with their notes, the installed versions, update with live steps and the rollback outcome           |
| Settings         | The config as setting rows from its schema (meaning, default, bounds) or YAML; review in a drawer, apply with a code; history |
| Voicelab         | Replay a day of your DM with other model variants, rate the replies blind, see results                                        |
| Account          | Password, authenticator and recovery codes; sessions (end one or all); login audit; log out                                   |

Every filter lives in the URL, so a filtered view can be bookmarked; the date range in the top bar
applies to Activity, Runs, Heartbeats and Logs (Costs has its own 7 / 30 day switch). Deep links: `/runs/<run id>` (the run page),
`/runs?run=<run id>` and `/activity?run=<run id>` (the list with the run open in the drawer; back,
forward and Esc close it), `/people?person=<id>` and `/people/<id>`, `/memory?memory=<id>`, `/jobs?job=<name>`,
`/search?q=<text>`, `/mind?node=<id>` (the node selected) and `/messages/<Discord message id>`
(opens the run that wrote or answered the message). The trace's rationale is the model's own explanation and is labelled as
unverified.

A run's **checks** and the trace's **Guards** show, beside the visibility guard and the
repetition guard, what the output content filter did to the reply (contract 2.26.0): each hit in
plain words, such as "blocklist · slur → rewritten" or "topic check · politics → held" (held means
nothing went out). Only the layer, the category and the action are recorded, never the matched
words. The activity log names its `content_filter` entries "content filter".

**Heartbeats** reads what each hour went to (promise, roam / research, inner, rest) and the
outreach decisions (wrote, chose not to, refused by a rule; to whom, the kind and her own reason)
from the state of the core's `heartbeat` job (`GET /api/v1/jobs`). That state is read entry by
entry and anything unreadable is skipped; a core that keeps no such log shows hours with a
heartbeat run as "other" and the decisions from the activity log. The week view marks a day when
one kind took more than half of at least six heartbeats. With the unified scheduler (contract
2.25.0) there is no hourly heartbeat: the thought tick starts habits and promise steps and the
outreach decision runs on its own at most every 30 minutes; they are still logged the same way,
and the page is titled **Schedule** (the route stays `/heartbeats`). **Costs** finds the most
expensive runs and the runs that switched model among the latest 1 000 runs of each kind (chat and
proactive, heartbeat, nightly, weekly, research, mind) in the range. With yuki-core 0.11.0 (contract 2.13.0)
the daily chart can also stack the spend **by origin** (chat, inner life, upkeep; every role and
model, `?by=origin`), and a tile shows **today's inner life against its cap** with a meter (amber
over 80 %, red at the cap). An older core sends neither, and both stay hidden.

Live reads top to bottom: **Needs you** (one row per page with what waits there, the worst page
first), **Right now** (her letter, her state and what she does, her last thought in her voice; the
daemon line, what runs and the runner's queue folded under Details), **What just happened** (a feed
with times), **Recent conversations**, and beside them **Today's budget** (with her inner life's
share), **What she plans next** (what runs, her stimulus queue and her next wake), **Where she is**
(each sense with its state), **Her initiative** (pause, quiet) and a small picture of her mind.

Live's **Right now** details also show the scheduler (unified or hourly heartbeat) and, with
contract 2.25.0, the runner's queue: the running background job first, then the waiting ones by
priority, each with its kind in words (outreach decision, promise step, habit, research,
discovery, project step, production), its class (deadline, project, inner life), how long ago it
was queued; "nothing queued" when it is empty. An
older core shows neither. The activity log names the runner's `job_dropped` ("job dropped": a
job that waited past its deadline) entries in words; background work runs beside conversations,
and `job_preempted` ("job interrupted") entries an earlier core wrote stay readable.

**Live** stitches the conversations from the turns list (each turn carries the message it
answered and her reply): every lane with a turn in the last 30 minutes, newest first, with its
last five messages and a link to the newest run. The fronts are the status's lanes (busy ones
first, then the lanes that moved in the last day). The timeline merges the activity log with her
latest thoughts and, while the mind graph is loaded, the live mind stream. **Health** is a
monitor only: it reads the costs (failed calls per model for the error rate), the last day of
turns (failed and fallback replies), the backup state, root's release list, the jobs and the
newest doctor run; backing up, updating and running the checks stay on their own pages.

**Export** downloads a day or up to 31 local days (`GET /api/v1/export`) through the proxy into
the browser and saves it as `yuki-export-<days>.json.gz`: it shows "Preparing…", the bytes received
(and the share when the size is known), can be cancelled, and shows the server's message when it
fails. "Include run traces" adds the full prompts and replies, private DMs included; the page says
so. Earlier downloads are not listed: the browser's download list is the history.

A second card, **Mind**, downloads what her mind did between two days (`GET /api/v1/mind/export`,
yuki-core 0.12.0, contract 2.14.0) as `yuki-mind-<from>_<to>.json.gz`, with the same progress and
cancel; it is described under Mind.

One run alone: the bottom of a run (its page and the drawer) has **Export this run**
(`GET /api/v1/runs/{id}/export`, yuki-core 0.22.0, contract 2.28.0), saved as
`yuki-run-<id>[-conversation][-trace].json.gz`: the run with its activity log lines, and two
switches, "Include the conversation" (on: the lane's messages around the run) and "Include the trace
(prompts and raw responses)" (off). An older core is told which release it needs.

## Talk sessions

The talk page itself is a separate public web app (yuki-public-web), not part of this admin:
people log in there with Discord, write to her and her avatar answers. The only way in is "Log in
with Discord", and only for the Discord ids in yuki-core's `talk.discord_login`; there are no
invite links. This page (**Talk sessions**, yuki-core 0.23.0, contract 2.31.0):

- **Who may log in:** the ids in `talk.discord_login` now, with a link to the Settings page where
  the list is changed. Each talks as the person that Discord account is: you as yourself, someone
  she knows from Discord as themselves, anyone else as a new person under their Discord name.
  Taking an id off the list ends its sessions once the change is applied.
- **Sessions:** every login (person, when, last seen, and whether it is active, no longer allowed
  or ended). **End this session** ends one device; it needs no code (it only takes access away).
- **Turn the talk page on** in yuki-core: `talk.enabled: true`, `talk.public_url` and
  `talk.discord_login` (Settings page).

## Persona

The Persona page edits the live persona files (top-level `.md`, `.yaml` and `.yml` files up to
256 KiB each; symbolic links and other files are left out). The web reads them through the core
API (`GET /api/v1/persona`): its own uid has no access to the persona directory, and needs none.

1. **Edit** a file in the plain text editor (Markdown files have a preview), or add a new one. The
   file list marks files as edited, new or too large; the draft stays in memory while you move
   around the console, and leaving or reloading the page with unsaved changes asks first. Nothing
   is written yet. `blocklist.yaml` (words that never go out in any reply, script or message:
   `category: [terms]`, `word*` for word starts; always checked and never part of a prompt) and
   `formats.yaml` (the video formats) show a short help line above the editor, and a new
   `blocklist.yaml` starts from a neutral example with empty categories. A card beside the editor shows the live persona's name, its clean start, the
   number of files, when a change was last applied, and the saved versions and rollbacks.
2. **Review & apply** shows the diff per changed or new file, side by side (live and your edit) or
   inline, with line numbers, and checks the size limits. Files are never deleted by an edit.
3. **Apply** opens the step-up dialog with the summary, an optional note and your **authenticator
   code** (or a recovery code). Every apply needs a fresh code; a code is accepted once (the same
   30-second step is refused the second time), and 5 attempts per minute at most.
4. yuki-web checks the change (names, sizes, at most 20 files, 2 MiB in all; it refuses a preview
   whose live files changed since you loaded them, and a change identical to the live files),
   writes a `pending` row into `requests.db` and touches `requests.kick`.
5. **Root applies it.** On the server, `yuki-admin.path` (watching the kick file, plus a one-minute
   timer) runs `yukictl admin process-requests` as root. It copies `requests.db`, validates the
   request again, saves the current persona as a version, installs the files and restarts Yuki.
   yuki-web never writes the live files and root never writes yuki-web's files: the result
   arrives as a file in `YUKI_ADMIN_DIR/results/`.
6. The page polls the request and shows the result: **applied** (the files written, the saved
   version, Yuki restarting), **refused** (the code, the message and every validation problem,
   e.g. a YAML error with file and line) or **failed**. When the live files changed in between
   (`stale`), reload them: your draft is kept and the review compares it with the new files.

**History** lists the saved versions (newest first, the last 50): when, what the version was saved
before, the request and the files. Compare a version with the live files, or **roll back** to it
with the same dialog and code. A rollback restores the version exactly, so files that are not in
it are removed; the set before the rollback is saved as a version too, so a rollback can be
undone. **Requests** lists the recent admin requests with their status (`pending`, `running`,
`applied`, `refused`, `failed`, `expired`). A request still pending after three minutes gets a hint: check
`systemctl status yuki-admin.path yuki-admin.timer` on the server.

Every step-up (success, wrong or reused code, rate limit) and every request created is in the
audit on the Account page. Request parameters, file contents and codes are never logged.

When `YUKI_ADMIN_DIR` is not set, the persona endpoints answer 503 `persona_not_configured` and the
page says so: run `sudo yukictl web enable` again (it writes it into `/etc/yuki/web.env`).

### Clean start

The **Clean start** tab lets a new persona begin without the old one's life (a persona epoch in
yuki-core). It shows what a clean start archives and what it keeps side by side, the persona's name, as the core reports it (the title of `character.md`), and
whether a clean start is active and since when. Starting one:

- archives the old persona's own memories (what she learned about herself, journal, lessons,
  notes, lore, day log, her own curiosities), the unused items of her share pool and her notes
  folder. Nothing is deleted;
- keeps what she knows about people: person facts, threads, promises and shared history;
- from then on, her earlier messages reach the model only as summaries.

To confirm, type the persona's name exactly and give an authenticator code. yuki-web checks the
name's length and the code and files a `persona_epoch_new` request with that name; root refuses
it as `stale` when the live persona has another name by then (reload the page). While a clean
start is active, **Revert** (authenticator code) files a `persona_epoch_revert` request for that
epoch: the archived memories, share items and notes come back, except notes whose path is taken
again, which stay in the archive and are listed in the result. The result shows how many
memories, share items and notes were archived or restored. With a core that does not report the
persona's name, the tab says so and offers nothing.

Labels that mean the persona (her messages in a run, voicelab history lines, "restarts …") use the
name from the core's status, or "Yuki" when the core reports none.

## Backup

The Backup page answers "am I safe?" first (backed up, partly failed with the newest good copy,
older than two days, or no backup yet) and then shows the state of yuki-core's backups
(`GET /api/v1/backup`): when the last backup ran, the local copy (database copy and export), the scheduled backup, repository check and
restore test jobs, and per restic target (by name only; repository addresses never reach the web)
the last snapshot with its file count or its error, the last repository check and the last
restore test, each ok or failed, or "never", with the error to copy. Each target card also shows
its last problem ("Last problem: 4 h ago · unreachable (backup)", the message on hover and when
expanded) while it is newer than the target's last success or less than a day old, so a failure
that a manual backup made good stays visible; it does not change the headline (contract 2.20.0;
an older core sends none). Without targets the page says the backups stay on the server. The history lists the backup lines of the activity log.

**Back up now** files a `backup_run` request (params `{}`) for root, which starts
`yukictl backup run` in the background and answers at once. It needs no authenticator code (a
backup changes nothing that is live), but the session, the CSRF token and a same-origin request,
like every write; it is audited. While a request waits for root, a second one is refused as busy;
root refuses one while a backup runs. After root started it, the page re-reads the backup state
every 10 seconds, for up to 15 minutes, until the last run changes; the backup's own lines also
appear in the activity log. Restoring is done on the server on purpose (`sudo yukictl backup
status` shows the details there). A core older than contract 2.10.0 answers 503 and the page says
so.

## Settings

The Settings page edits yuki-core's config file (`GET /api/v1/config`, contract 2.17.0). The core
sends the file's text and hash, the parsed config with defaults, its JSON Schema, each key's
meaning (from the example config's comments), the keys the web may not change, and which
environment variables are set (names only, never a value). The **Form** tab is generated from the
schema: a card per top-level section, and per key its meaning, current value, default, bounds and a
control by type (switch, choice, number, text; a `cron` key shows a short reading such as "every
day at 03:30"). A list of texts (the DM `allowlist` and `redirect_lines`, a channel's `audience`
and `aliases`, the content filter's `deflections`) is a text area with one item per line, each line
checked against the schema (a Discord id, a person id like `discord:<id>`, its length, how many
lines). `discord.channels` has its own editor: each channel is a card with every key of a channel
(id, name, visibility and audience, `require_mention`, `persona_mode`, the `conversation` and
`proactive` limits) as form rows with their meanings, defaults and bounds; **Remove** takes a
channel out (with **Restore** until you apply), **Add channel** starts a new one from the defaults
and writes only its id and what you change. Before sending, the form holds the loader's rules
across keys: a private channel needs an audience, and while Discord is on a public channel needs
`output_guard.ngram: true` (also when you turn the n-gram guard off); a broken rule shows on the
channel and blocks Apply. `discord.presence` and `output_guard.semantic` are plain switches and
numbers with their bounds. Maps (model roles by name, the content filter's `profiles`) and lists
whose entries name an environment variable (backup targets) are shown as JSON and edited in the
YAML tab. Old keys the file still uses, such as `discord.allowed_users`, are listed above the
form. Read-only keys (`paths.*`, `web.*`, the API's host, port and token,
`owner.person_id`, and every `*_env` key) are disabled with "change on the server"; a `*_env` key
shows its variable with a set or missing badge. A search box finds keys by path or meaning and a
filter shows only edited keys or keys that differ from their default.

**Review** lists every edit as key, old → new; **Apply** asks for an authenticator code and files a
`config_apply` request with the changes (typed: numbers as numbers, booleans as booleans, a list as
the whole list) and the hash of the file they were made against. A channel's edits are sent key by
key at its index (`discord.channels[1].conversation.mode`), removed channels from the last one down
and new ones appended, so root splices only those values into the file and its comments stay. The **YAML** tab sends the whole file instead, after its
diff. Root refuses a stale hash, a config the daemon's own loader rejects (with each problem),
read-only keys and values that look like secrets; otherwise it saves the current file, installs
the new one, restarts the daemon and waits for it, so a request takes up to a minute or two. If
the daemon does not come back, root restores the previous file and the result says so. The
**History** tab lists the saved versions (`<admin_dir>/config-history`) with the keys each change
touched and its note, compares one with the live file and rolls back to it (`config_rollback`,
authenticator code). While a config request waits for root, another one is refused as busy.

## Doctor

The Doctor page (Operations) runs the same checks as `sudo yukictl doctor` on the server. **Run
checks** files a `doctor_run` request (params `{}`) through `POST /admin/doctor/run`; root runs the
checks and answers when they finish (a few seconds, up to a minute) with every check, its outcome
and its detail (never a secret). The page shows the summary ("12 passed, 1 failed, 2 warning(s)")
and the checks grouped: failed first, then warnings, then the passed ones (collapsed). When the
page opens it shows the latest finished run with its time, so it is useful without running again;
the "Doctor requests" section lists the runs filed from the web. It needs no authenticator code
(the doctor only reads), but the session, the CSRF token and a same-origin request, and it is
audited; while a run waits for root, another one is refused as busy. It needs yuki-core with
contract 2.19.0; an older core refuses the request.

## Promises

The Promises page lists the persona's open promises (`GET /api/v1/promises`) in three groups:
**stale** (no progress for days: keep, close or drop), **can act now** and **waiting on someone**
(it waits on someone else, or is not due yet, so no heartbeat works on it), each oldest first. A
card shows who it was made to (or "nobody in particular"), one badge, what it is, when it was
made (and, with contract 2.13.0, "made in run" with a chip that opens the run in the drawer),
when it is due (or how late) and when it last moved ("last moved 2 d ago"); a search box filters
the cards. A person's page shows the same run chip on their promises.
**Close · done** files a
`promise_close` request and **Drop** a `promise_drop` request (params `{ id }`) for root; Drop
asks to confirm on the page first. A dropped promise is archived, not deleted. Neither needs an
authenticator code nor restarts the daemon, but both need the session, the CSRF token and a
same-origin request, and are audited; while a request for a promise waits for root, a second one
for the same promise is refused as busy. Once root answered (closed, dropped, or
`unknown_promise` when it was no longer open), the page re-reads the list. **Recently done** lists
the promises kept or dropped in the last 7 days as the core reports them (`recentlyClosed`, contract
2.13.0), with the person, kept or dropped, when, and the run that made them; the header counts the
ones kept this week. On an older core it lists the closes and drops filed from this page with the
server's answer.

When the core's status reports that one kind of heartbeat (promise work, roaming, inner life or
rest) took more than its configured share of the last 24 hours, the Live page, the Needs-you drawer and the Heartbeats page
show a warning (for example "Working on promises took 86% of the last 14 heartbeats in 24 h"),
with a link to the Promises page when promises are the cause, and the top bar shows a small
"heartbeats unbalanced" link. A core older than contract 2.11.0 reports neither: the Promises
page says so and the warning stays hidden; everything else keeps working.

## People and Memory

**People** lists everyone the persona knows (`GET /api/v1/people`) in groups: you, talked this
week, earlier, never in a DM; each with outreach (on, reduced, off), the last DM, what is open
(threads, promises, curiosities, facts) and how many mind nodes are about them. A row opens the
person in the drawer: last DM and last heard, **her page about them** (her own words, one page
per compartment, the private one first: who they are to her, shared topics, running jokes, ongoing
stories, things she wants to ask, how they like to talk; **History** opens the page's revisions,
where what left it and why is kept; contract 2.21.0), open threads (a time-bound activity shows
"doing this now · until 21:30" or "ended 21:30", running ones first), promises with Close and Drop
(the same requests as the Promises page), curiosities, the newest 50 facts, the mind nodes about them (they
open the Mind page with the node selected) and the recent runs (they open the run drawer).

**Memory** searches what she remembers (`GET /api/v1/memories`; with a search text the best match
comes first) and filters by kind, person and status. A row opens the memory with its full text, who
it is about, who may see it and its history (`GET /api/v1/memories/{id}`): each revision with when,
why, the run that changed it and a diff against the version that followed. **Revert to this
version** asks to confirm on the page and files a `memory_revert` request (params `{ id, rev }`)
through `POST /admin/memories/revert`. The revert is written as a new revision, so nothing is lost
and it can be undone the same way; it needs no authenticator code, but the session, the CSRF token
and a same-origin request, and it is audited. While a revert of a memory waits for root, a second
one for the same memory is refused as busy. Root answers `unknown_memory` (no such memory or
revision) or `memory_failed` (the memory store refused it); a lesson only ever grows, so a version
that would drop one of its statements is refused with "Lessons only grow: this version would drop
a statement."

The **Merges** tab (`/memory?tab=merges`) lists the near-duplicates the weekly pass found
(`GET /api/v1/merges`, contract 2.19.0), open ones first, with a filter for the decided ones
(merged, kept both, stale). Each proposal shows its kind, how similar the two are, who may see
them, and both memories side by side: **Keep** (the one that stays) and **Merge into it** (the one
merged in and archived), with the words that differ marked. **Merge** files a `merge_apply`
request and **Keep both** a `merge_reject` request (params `{ id }`) through
`POST /admin/merges/apply` and `/admin/merges/reject`; a rejected pair is not proposed again. A
merge is a new revision of the kept memory, so it can be undone from its history; neither needs an
authenticator code, but both need the session, the CSRF token and a same-origin request, and are
audited. While a request for a proposal waits for root, another one for it is refused as busy.
Root answers `unknown_merge` (no open proposal with that id) or `merge_failed`; the outcome stays
above the list and the list is read again. The tab and the Memory item in the sidebar show the
open count. On an older core the tab says to update yuki-core.

People, Memory, the global search, the counts on Runs and Activity, the person filter on Activity,
the names on runs and the fuller "right now" on the Live page need yuki-core 0.11.0 (contract
2.13.0). On an older core the People, Memory and Search pages say so, the palette keeps the pages
and the run and activity searches, and the rest shows what it showed before.

## Mind

With contract 2.35.0 Mind has six tabs, each with a count of what waits there: **Now** (`/mind`:
what waits for you in her mind, what is on her mind by activation with how much it itches, her
latest thoughts in her voice, and folded under **How she sees it** the State block as she was
given it per lane and person, with each item's section and rank score and what was left out, read
as you, the public or one person), **Commitments** (one list in the order you decide: needs your
decision, she is working on it, waiting on someone, finished but not delivered, delivered this
week; then what goes on with people; then Closed), **Curiosities & results** (Needs you, Open
questions, What research found with who it is for, Parked, Closed), **Capabilities** (what needs
your decision with Grant, Decline or Later; a table of what she can do with ok and failed uses and
the last problem, each opening in a drawer with its purpose, introduction and tools; what she has
not used yet; other gaps), **Decisions** (her loop's steps by day in short sentences: what she
chose, her thought, why she woke and why the code said no; what the code made of each action is
folded under the row, and a step opens in a drawer at `?step=<id>`; **Only refused** narrows the
list) and **Explore** (`/mind/explore`, the page described below). Moves on nodes are
`mind_transition` requests filed for root, like every admin request.

A node's title opens it in a full-height drawer over its list (`?node=<id>`, so the link can be
shared and the back button closes it): what it is in her words, what it holds up or waits for, its
history, the moves its status allows in a sticky foot (a question of hers: Answer and Not needed in
the body), and under **Details** its id, created time and runs, with a link into the graph for
every change and Undo. Curiosities & results
also lists her open questions to you under Needs you. Commitments and Curiosities & results have
a search and a status filter; each group shows what changed in the last week (and anything stale
or waiting for you), the rest behind **Show N older**, and closed items are folded at the end.

The Explore page shows her mind from the core's read-only mind API (contract 2.12.0, yuki-core
0.10.0): curiosities, opinions, projects, habits, sparks and notes, every compartment, each item
labelled public or private to the people it belongs to.

- **Graph** (the default tab): a force-directed graph drawn with WebGL (sigma.js; the
  ForceAtlas2 layout runs in a worker) on a stage that is always deep dark, in the light and the
  dark theme. Colour and shape show the type (curiosity circle, opinion diamond, project rounded
  square, habit triangle, spark star, note small square), size the score (itch, confidence or
  strength), brightness how recently the node was touched (nodes touched in the last hour glow),
  link thickness how often the link was used; private nodes have a dashed ring, archived and
  dropped ones are hollow and faint, answered curiosities carry a check mark, and the people nodes
  are about are white rings with their initial. Labels show on hover and when zoomed in (cut
  short with "…"); hovering a node shows a card beside the cursor. The graph is laid out before
  it is shown and appears at rest, framed to fit the stage; new nodes grow out of the nodes they
  are linked to and the layout settles gently, then stops. Drag a node to move it (it stays where
  you drop it; double-click it to let it go again); selecting a node brings it to the middle.
  The buttons at the top right
  start the replay, show the thoughts, fit the graph to the screen, and pause or resume live
  updates. Click a node for its details panel (beside the graph on wide screens, over it below
  1280 px): the full text, type, status and compartment, score now, created, last touched,
  origin, research runs and (for a curiosity) its answer, the score over time with dots where
  research ran ("No history yet" with a single value), every change with what changed and the
  reason, links, the thoughts about it, and the runs that worked on it with their cost (linked to
  the run page). An opinion's panel lists what she has said over time (each statement with its
  confidence, date, reason and run, newest first); a project's shows its goal and dated progress
  notes ("Video project" when it came from a video idea). A habit's panel says whether it is
  built in (and which) or her own, its task, rhythm (every N hours and its hour window), tools and
  why, its strength as a bar, its status, and its last runs as small badges with how each felt to
  her (enjoyed, learned, dull, or not rated yet). A spark's panel says what started it (someone
  new wrote, a surprising conversation, a turned opinion, an unexpected reaction), its strength and
  whether it is strong (0.7 or more), its status (open, answered, faded), what she did about it
  and a link to what it led to.
- **Undo**: every change in the details panel shows its event id (the same id
  `yukictl mind revert <event id>` takes), and changes root can undo carry an **Undo** button:
  a creation (undoing it archives the node) and a change that kept its previous values, never an
  undo, a link or a thought, and not a change already undone. Undo asks to confirm, then files a
  `mind_revert` request (params `{ eventId }`) through `POST /admin/mind/revert`, without an
  authenticator code but with the session, the CSRF token and a same-origin request, and audited;
  while an undo of the same event waits for root, another is refused as busy. Its status line
  follows the request ("event 4 undone (updated of …)", or `unknown_event`, `not_revertible`,
  `revert_failed`), and once root answered the node, the graph and the timeline are read again.
  The undo is itself an event, so nothing is lost. Needs yuki-core with contract 2.24.0.
- **Live**: the page follows `GET /api/v1/mind/stream` from the graph's last event (resuming with
  `Last-Event-ID` after a dropped connection). New nodes and links appear in place, a touched
  node glows for a few seconds, and a new thought floats beside its node ("thinking now") for
  about ten seconds.
- **Stream of consciousness**: a tab on the left edge of the stage ("Stream · 3 today") that opens
  a panel with her thoughts, newest first, live, with older ones on demand.
- **Replay**: loads the event log (`GET /api/v1/mind/events`, up to 20 000 events) and replays it
  from the first event with play/pause, speed and a scrubber that shows where events cluster and
  where days start. The past graph is rebuilt in the browser exactly as the core rebuilds it:
  nodes appear with their `created` event, later events change them, links appear when they were
  made.
- **Filters**: type (the legend chips), compartment (public or private with a named person), last
  touched, and a search (press `/` to jump to it). The **List** tab is a dense sortable table of
  the same nodes.
- **Habits**: her habits at a glance: the active ones by strength (name, built in or her own,
  strength bar, rhythm, task and the last runs with their ratings), and the paused, ended and
  dropped ones folded away. Click one to open its details beside the graph.
- **Timeline**: the major changes of her mind, newest first (`GET /api/v1/mind/timeline`,
  contract 2.22.0): new opinions and projects, opinions that changed a lot, finished or dropped
  projects, video ideas and your decisions, and research outcomes; on contract 2.24.0 also new
  habits, habits that faded out or were dropped, and strong sparks ("something unusual"). Each entry shows the local
  time, what happened, why (muted), the node (click it to open its details beside the graph) and
  who may see it; **Load more** reads older entries.
- Her ideas for posts, threads and videos are decided on the **Content** page (below); the Ideas
  tab is gone. Her older video ideas come there too, as video items.
- **Export**: the toolbar's Export button opens a small panel to download what her mind did
  between two local days for analysis (`GET /api/v1/mind/export`, through the proxy like the
  Export page): the graph at the start and at the end, every node's history and itch over time,
  the events, thoughts, research runs with their cost, thought ticks per day and counts, private
  compartments included with their labels. Quick picks Today, 7 days (the default), 30 days and,
  when a persona epoch is active, This epoch (from the day it started); at most 31 days. The file
  is `yuki-mind-<from>_<to>.json.gz`; the download shows its progress and can be cancelled, and
  goes on while the panel is closed. On a core without it the panel says "needs yuki-core 0.12.0
  (contract 2.14.0)".

Titles, bodies and thoughts are written by the model and are shown as plain text only (graph
labels are drawn on the canvas). With no nodes yet the page explains how her mind fills; on a core
older than contract 2.12.0 it says that it needs yuki-core 0.10.0; without WebGL the List tab still
works.

## Content

The Content page (next to Mind; it replaced the Ideas tab and the Productions entry) is where what
she wants to say out there waits for you (`GET /api/v1/content?status=&kind=&limit=` and
`GET /api/v1/content/{id}`, through the proxy, contract 2.34.0). A content item is a node of her
mind: a post, thread or reply for X (a video idea keeps its production). She drafts versions; the
core checks each one (content filters, a guard against private details, the length for X) before
it waits for you. Nothing is posted by her: you approve the exact text, post it yourself and
record the link.

- **Needs you**, at the top, in four parts, each item with its move: **Texts to approve** show the
  current text, how many of its checks passed and **Approve this text** (exactly that version and
  hash; a private or too long version says why and leaves **Review**); **Ready to post** shows the
  approved text with **Post on X**, **I posted it, here is the link** (the field for the link) and
  **Copy the text**; **Accounts she wants to follow** have **I followed it**, **Open on X**,
  **Later** and **Not for me**; **Her new ideas** have **Draft it** when one waits for you, else
  **Open**.
- Then **In the works** (drafting, checking, revising: nothing for you to do), **Out there**
  (posts with their numbers on X as a table, a dash until they are read, then the accounts you
  followed) and **Closed** (deferred, rejected, failed), folded. Each count comes from the core's
  count per status. Filters for kind and source (where the idea came from) narrow every list and
  show "n of total" while set. An item opens in a drawer over the page (its own URL: `?content=`),
  with its moves in a sticky foot and a button that copies the item's link.
- **New item**: a kind (post, thread or reply), a title (at most 120 characters) and what it should
  be about (at most 600), filed as `content_new` through `POST /admin/content/new`; she drafts it.
- **Item**: the pitch, where it came from with a link into the Mind page, the text with the check
  badges (filter hits by category, a warning when a check could not run, private details, length)
  and a live counter of characters per post against X's 280, then your moves; a video item links
  to its production. Folded under **Details**: the versions (hers or yours) with a picker, who
  wrote each and its run, **Changes since vN** (a diff against the version before) and the hash an
  approval binds, the cost, the nodes it links to and its history.
- **Moves**, as the item allows them: **Accept** and **Defer** (an idea), **Approve** (sends
  exactly the displayed version's id and hash; only the current version, and not while a post is
  too long; a version written from private context warns that approving makes the text public),
  **Ask for changes** (a note is required), **Edit** (your text as a new version against the
  current one, with a counter per post), **Withdraw approval**, **Reject** (asks to confirm) and
  **Record** the link of your post (only an https link on x.com or twitter.com; anything else is
  refused before it is sent). They file `content_decide`, `content_approve`, `content_edit` and
  `content_publish` requests through `POST /admin/content/decide|approve|edit|publish`, without an
  authenticator code but with the session, the CSRF token and a same-origin request, audited
  without any text or link. While a request about an item waits for root, another one for it is
  refused as busy. When root answers `stale` (the item changed since you read it: a new version,
  or the approval changed), the item is loaded again and the page says why; `unknown_content`,
  `not_allowed` and `content_failed` are shown with their message.
- **Posting** (contract 2.38.0): on an item in review or approved, **Post it on** plans the local
  day you mean to post it (`content_plan` through `POST /admin/content/plan`, `{ id, day }`, or
  `day: null` with **Clear**). **Ready to post** goes by that day, the earliest first and unplanned
  items last, and an item planned for today or earlier is marked **post today**. **Attach a
  picture** stores the picture you made with the item (`content_image` through
  `POST /admin/content/image`: PNG, JPEG or WebP; a picture over 1.4 MB is made smaller in the
  browser first, so post your own file on X); it shows on the item (read through the proxy from
  `GET /api/v1/content/{id}/image`, served only as one of those types) with **Replace** and
  **Remove**. Requests keep a picture only while root can still run them (a day): older ones are
  emptied before a new picture is filed. Both are your own notes and change nothing for her.
- **Post on X** on an approved item opens X's compose page in a new tab with the first post filled
  in (`https://x.com/intent/post?text=…`); for a thread it says to reply with the rest and lists
  them to copy; with a picture attached, **Download the picture** gets it for X. Then record the
  link as before.
- **Numbers**: a posted item in **Out there** shows its likes, views and replies on X, read by the
  core every few hours for two weeks when it reads X (contract 2.36.0); with X off nothing is
  shown.

On a core older than 2.38.0 the planned day, the picture and their buttons are simply absent; Post
on X works with any core.

Every text is the model's or yours and is shown as plain text only; a link opens in a new tab
without referrer and only when it is http or https. On an older core the page says it needs
yuki-core with contract 2.34.0.

## Productions

The Productions page (opened from a video item on the Content page; no longer in the navigation) follows the short videos she makes
(`GET /api/v1/productions` and `GET /api/v1/productions/{id}`, through the proxy, contract
2.23.0). She proposes video ideas; with contract 2.25.0 research for a video starts only when you
start it: an accepted idea waits for your **Start**, and **New video** starts one on your own
topic. Then she researches with search and fetch, writes a script package in her voice, and the
core fact checks and filters it before it waits for you. Nothing is published by her: an approved
script waits for video production, which does not exist yet.

- **New video**: a title (at most 120 characters) and what it should be about (at most 600). It
  files a `production_new` request (params `{ title, pitch }`) through
  `POST /admin/productions/new`, without an authenticator code but with the session, the CSRF
  token and a same-origin request, and audited without the title or the text. While a video with
  the same title waits for root, another one is refused as busy. Root starts the production and
  its research at once ("production <id>: researching"); the list is read again and the status
  line links to it.
- **Queue**: grouped by state, **Waiting for you** (script or video review) first with its count,
  then **Accepted ideas, waiting for you to start** (accepted or deferred, also counted), in
  progress, failed, approved, and rejected. Each row shows the title, format,
  state, revision, cost and when it last changed, and opens the production in a drawer (its own
  URL: `?production=`). With a target mix in the persona's `formats.yaml`, a small table compares
  the formats of her last productions with it.
- **Detail**: title, pitch, state, why it failed, and your last note. The script of the latest
  revision (or one picked from the list): every narration line with its mark (fact,
  interpretation, speculation, joke), the ids of its sources (linking to the sources below; an id
  the package does not have is marked) and, for fact lines, the fact check's verdict and reason,
  weak and unsupported lines highlighted; the scenes with performance, visual and assets;
  on-screen text, captions and her notes for your review; the sources with URL, title and note;
  and the filter hits (categories only) with a warning when a check could not run. **Changes since
  rev N** shows the line diff against the previous revision. The history lists every state change
  with who made it, from and to, why and when.
- **Review**: **Start** (on an accepted idea, waiting or deferred) takes an optional note of at
  most 2000 characters and moves it to research; **Approve** (in script review) freezes the
  script; **Ask for changes** (in script
  review, video review or failed) needs a note of at most 2000 characters, which her next
  revision gets as your instruction; **Reject** (until it is approved, published or rejected)
  asks to confirm and ends it. Each files a `production_review` request (params
  `{ id, decision: start | approve | changes | reject, note? }`) through `POST /admin/productions/review`, without an authenticator
  code but with the session, the CSRF token and a same-origin request, and audited (the note stays
  out of the audit line). While a review of a production waits for root, another one for it is
  refused as busy; root answers `unknown_production`, `production_failed` or `invalid_request`
  (the state does not allow that decision), and the status line stays above the buttons. Once
  root answered, the detail and the list are read again.

Every text is the model's or comes from the web and is shown as plain text only; a source URL is
a link (opening in a new tab, without referrer) only when it is http or https. On an older core
the page says it needs yuki-core with contract 2.23.0.

The persona's `formats.yaml` (the video formats and the target mix) is an ordinary owner-only
persona file: edit or create it in the Persona editor like the others.

## Analysis

The Analysis page (next to Mind) answers "is her inner life healthy?" for a range of local days
from yuki-core's read-only analysis (`GET /api/v1/analysis`): quick picks Last 7 days (the
default) and, when a persona epoch is active, This epoch, or two days of your choice; at most 31
days. The core computes everything; the page lays it out in seven sections, each with a short
definition, and says "not available" where nothing was measured (never a misleading 0):

- **Overview:** the warnings first (one card each: a plain sentence, the days, the numbers behind
  it; a calm card when nothing stands out), the range in numbers, thoughts and spend per day, and
  the day-by-day table (thoughts outward and inward, ticks, research and discovery, web slots
  against the cap, heartbeats by kind, inner-life spend against its cap, total spend).
- **Mind influence:** "Mind in replies" (how close a reply came to the thought or finding it
  carried, a heuristic), then context inclusion kept apart from influence (replies that carried a
  thought, a finding or mind nodes; chat runs that opened a note; the nodes that reached the most
  replies, linked to the Mind page), then **candidates for review** in three groups — research
  findings, thoughts, opinions — each linked to the reply's run and the mind node, with **Uses it /
  No / Unsure** buttons that file an `influence_label` admin request and show its state until root
  answers. Only "Uses it" is confirmed influence. A reliability table shows, per kind and
  similarity band, your labels and the precision (uses ÷ (uses + no)); the measuring cost of the
  range closes the section.
- **Thought quality:** repeating thoughts with example groups, facing and topics per day, and
  thoughts that build on an earlier one (a heuristic band of similarity, shared nodes marked).
- **Curiosity lifecycle:** open at the start and end, created, answered, dropped, merged, the open
  ones by age and never researched, research outcomes, and created vs resolved per day.
- **Personality development:** her stored opinions (not the persona you wrote) with every dated
  statement, its reason and its run, and their Timeline entries.
- **Research & topics:** the topics with runs and share (about herself marked) and the
  concentration per day.
- **System health:** failed background runs, interrupted runs and dropped jobs per day, the promise
  counts, and how far the bounded logs reach back.

The influence parts, candidates, labels and the new sections need yuki-core 0.22.0 (contract
2.30.0); on an older core each says so.

Every text from the core is plain text. On a core without the analysis the page says to update
yuki-core (contract 2.20.0).

## Update

The Update page installs a newer yuki-core release. **Root does the work**: it fetches the
release list itself from the core's release repository (the web never fetches anything from
GitHub) and runs the installer; yuki-web only files requests and shows root's files.

- **Versions** shows the installed and the newest available yuki-core side by side, the yuki-web version (from root's
  `YUKI_ADMIN_DIR/releases.json`; the running core's version from its status) and when the list
  was last fetched, with the error of the last fetch if it failed. Root refreshes the list hourly;
  **Check for updates** files a `refresh_releases` request (no authenticator code: it changes
  nothing; at most one per 30 seconds) and reloads the list when root is done.
- **Ready to install** lists the releases newer than the installed one: version, date, the
  yuki-web version each pins, whether it is installable (tarball and checksum published), and its
  release notes (Markdown rendered safely: raw HTML is shown as text, images as their alt text,
  links only to `http(s)` URLs, opened in a new tab without a referrer).
- **Install X.Y.Z** on a release opens the confirm dialog with your authenticator code (or a recovery code).
  yuki-web checks the tag against the current list (`unknown_tag`, `not_installable`,
  `not_newer`) and refuses while another update is waiting or running (`busy`), then writes an
  `update` request with just `{ "tag" }`. Root checks it again against a freshly fetched list.
- **Running the update:** root marks the request `running` and starts the installer as the
  transient unit `yuki-update`: it backs up, installs the new yuki-core and the yuki-web version
  the release pins, and runs `yukictl doctor`. **yuki-core and yuki-web both restart**, so the
  page loses its connection for a while: it says "the web is restarting…", polls `/healthz` with
  backoff and then the request again. If the session ended, log in again; the page resumes the
  update it was following, and the result is in the Requests list too.
- **Rollback:** when doctor fails after the new code is in place (or the installer dies after
  that), the installer restores the previous yuki-core and yuki-web, restarts them and runs doctor
  again. The result then says `rolled_back` with the failed checks. A database migration the new
  release applied stays (migrations only add); the result message names the pre-update backup.
- **Progress** lists the steps while it runs: approved with your code, taken by the server, the
  installer's own steps as root reports them, installing and restarting, the checks after
  installing, then updated or rolled back. You can leave the page; it keeps going.
- **The result** shows from → to, every installer step (✓/✗), the doctor summary (checks passed,
  the failed ones by name) and, prominently, a rollback. After a successful update the page
  reloads the versions; when the web itself was updated it offers a reload to load the new console.

A `running` update gets no "processor not running" hint; after 30 minutes it points at
`systemctl status yuki-update` and `journalctl -u yuki-update`. Without `YUKI_ADMIN_DIR` the
update endpoints answer 503 `admin_not_configured`. Release notes, tags and codes are never
logged; every update request, refusal and step-up is in the audit on the Account page.

## Voicelab

The Voicelab page replays a day of your DM with Yuki through other model variants (or an edited
persona) and lets you rank the replies **blind**, so you can tell which variant sounds most like
her without knowing which one wrote what. As with updates, **root does the work**: yuki-web files
requests; root runs `yukictl voicelab job` as Yuki's user and publishes the finished run's files.

1. **New run:** choose a day and a from/to time (server-local, on one day), the variants (from the
   list root publishes in `YUKI_ADMIN_DIR/voicelab/variants.json`; up to 6), 1–3 samples per turn
   and a **spend cap** (default 2 USD, at most 20). Every message you wrote in the span becomes a
   turn; each variant answers it with the real history and only the memories from before it.
   **Persona:** the live persona, or edited copies of its files for this run only (the persona
   editor's file list; only the changed files are sent, and the live persona is never touched).
2. **Estimate** files a `voicelab_estimate` request (no authenticator code: it spends nothing;
   at most 6 per minute). The page shows the turns, the model calls and the approximate cost, warns
   about models without a known price, and says when the estimate is above the cap.
3. **Start run** opens the confirm dialog with the cost and the cap and needs your
   **authenticator code**. yuki-web checks the params again (the span, the variants against
   root's list, sizes) and refuses while another run waits or runs (`busy`). The cap is the run's
   own budget: the run stops when it reaches it, and root refuses a run whose estimate is above
   it before any call. A run takes minutes; the progress survives a reload in the same tab.
4. **Rate:** one situation at a time: the time, the last lines before it (you and Yuki), your
   turn, then the candidate replies labelled A, B, … in the report's own shuffled order. Rank them
   best to worst by dragging, with the arrow buttons, or with Alt+↑/↓ on a focused reply, and add
   an optional note. What Yuki actually said is folded away until you open it, so it does not
   steer you. Rankings are stored in `web.db`; you can change them later.
5. **Results** appear only when every situation is ranked: per variant the average rank (1 is
   best), wins (situations where it was ranked first), the average reply length and the share of
   replies that ask about you or open a new topic, and each situation's ranking with the variants
   revealed. The page marks them as unblinded.

**Privacy:** a run's report holds your private DM content. Root publishes `report.json`,
`key.json` and `metrics.json` to `YUKI_ADMIN_DIR/voicelab/<request id>/`, readable only by root
and the web's group; yuki-web shows them only to the signed-in owner, never sends the key before
everything is rated, and never logs their content. Nothing leaves the server. Every estimate, run,
refusal and step-up is in the audit on the Account page (without times or persona contents).
Without `YUKI_ADMIN_DIR` the voicelab endpoints answer 503 `admin_not_configured`.

## Account

The Account page has a card each for the password, the authenticator and the recovery codes (what
each is for and how it changes), the sessions (this browser first; end any other one, or log out
everywhere) and the login audit.

**Change password** takes the current password, the new one twice (at least 12 characters, not the
current one) and a code from the authenticator (or a recovery code), with `POST /auth/password`
(session, CSRF token and same-origin, like every write). The code is used up like a step-up and
attempts share its limit (5 per minute). The new password replaces the old one at once, every other
session is signed out and this browser stays signed in; the change and every failure are in the
audit (`password_changed`), the passwords and the code never are. A lost password still needs
`sudo yukictl web reset-password` on the server.

**Change authenticator** moves the authenticator to a new device without the server:

1. Confirm with your password and a code from the current authenticator (or a recovery code if
   the old device is gone), in the same step-up dialog as every other action that needs a code. The code is used up like a step-up; 5 attempts per minute.
2. Scan the new QR code (or copy the secret) and enter a code from the new device. The new secret
   is valid for 10 minutes and only in this browser session; until it is confirmed the old
   authenticator keeps working.
3. The new secret replaces the old one, **new recovery codes** are shown once (copy or download
   them), and every other session is signed out. The old device and the old recovery codes no
   longer work.

Both steps (and every failure) are in the audit; passwords, codes and secrets never are. A lost
password still needs `sudo yukictl web reset-password` on the server.

## Security model

- **Login:** password only (the authenticator confirms admin actions: persona apply and rollback,
  clean start and its revert, updates, voicelab runs, and changing the authenticator).
  5 attempts per minute per client address; after 10 failures in a row the account locks for 15
  minutes. Every login, failure and lockout is in the login audit on the Account page. Behind a
  reverse proxy all clients share the proxy's address, so the per-address limit acts as a global
  limit there.
- **Passwords:** Node's built-in scrypt (N = 2^15, r = 8, p = 1, 32-byte salt, 64-byte key),
  compared in constant time. Recovery codes and session tokens are stored hashed.
- **Sessions:** 32 random bytes in the `__Host-yuki_session` cookie (`Secure`, `HttpOnly`,
  `SameSite=Strict`, `Path=/`), 12 hours idle and 7 days at most.
- **Writes:** `POST` (and `PUT` for voicelab rankings) only, with a per-session CSRF token header and a same-origin request
  (`Sec-Fetch-Site: same-origin`, or a matching `Origin`); anything else is refused with 403.
- **Admin actions** (persona apply and rollback, clean start and its revert, update, voicelab run) also need a TOTP code (or a recovery code) every
  time; each time step is accepted once, 5 attempts per minute. The request goes to `requests.db`
  (0600, `journal_mode=DELETE`, exactly the table of yuki-core's admin contract); root validates
  it again before anything changes. Asking root to fetch the release list again, to estimate a
  voicelab run, to start a backup or to close or drop a promise needs no code (none changes
  anything live, spends anything or deletes anything)
  but still the session, the CSRF token and a same-origin request.
- **API proxy:** only the `GET` routes of the core's contract (`contracts/openapi.json`) are
  forwarded, with the query string and nothing else from the browser (no cookies, no headers);
  anything else is 404, other methods 405. The talk app's routes (`/api/v1/talk/*`) are never
  forwarded: they take only its own token.
- **Headers:** `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self';
img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none';
form-action 'self'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`,
  `Cross-Origin-Opener-Policy: same-origin` on every response. The build fails if the frontend
  output contains an inline script or style.
- **Contract check:** at start and every minute (every 5 seconds while the core is unreachable or incompatible) yuki-web reads the core's `GET /api/v1/status`.
  When its `contractVersion` is outside `yukiContract`, yuki-web keeps running but serves only an
  error page (`yuki-core contract X, this yuki-web supports ^2.35.0: update yuki-web`), logs it,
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
`web.enabled: true`) at `YUKI_API_URL`. Open <http://localhost:5173>; Vite proxies `/api`, `/auth`,
`/admin` and `/healthz` to the server.

**Persona editing locally:** set `YUKI_ADMIN_DIR` in `.env` (the persona itself comes from your local
daemon's API, i.e. its `paths.persona_dir`). The yuki-core config keys `web.data_dir` and `web.admin_dir` must point
at the same directories as `YUKI_WEB_DATA` and `YUKI_ADMIN_DIR`. There is no root path unit
locally, so after applying run the processor yourself in yuki-core (and restart the daemon there):

```bash
pnpm yukictl admin process-requests --config config/local.yaml
```

The same applies to voicelab runs and estimates: run the processor yourself after filing one
(it starts the job and, on a later run, publishes the finished run's files).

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
server/src/      node:http server: auth, sessions, setup, proxy, contract check, admin requests, static files
server/test/     server tests (vitest, injected clock, fake upstream)
web/src/         React frontend (pages/, components/, lib/)
web/test/        frontend tests, including the untrusted-rendering test
contracts/       the yuki-core contract documents this version is built against (2.27.0)
scripts/         dev runner, dev setup token, build check, release tarball
deploy/          reference systemd unit
```

The frontend is built only against `contracts/` (OpenAPI and JSON Schemas copied from the core
release it targets); responses are validated with zod.

### Dependencies

Runtime (shipped in the tarball's `node_modules`):

| Package          | Why                                                                                          |
| ---------------- | -------------------------------------------------------------------------------------------- |
| `better-sqlite3` | `web.db` (account, sessions, audit, rankings) and `requests.db`: synchronous, like yuki-core |
| `zod`            | Validation at every boundary (environment, request bodies, files, API responses)             |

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
| `diff`                                                                                                         | Line diffs for the persona review and history    |
| `sigma`, `graphology`, `graphology-types`                                                                      | The Mind graph: WebGL rendering of its model     |
| `graphology-layout-forceatlas2`                                                                                | The Mind graph's force layout (in a worker)      |
| `vite`, `@vitejs/plugin-react`                                                                                 | Frontend build and dev server                    |
| `typescript`, `tsx`, `@types/*`                                                                                | Types, the server build, the dev runner          |
| `vitest`                                                                                                       | Tests                                            |
| `eslint`, `typescript-eslint`, `@eslint/js`, `eslint-plugin-react-hooks`, `eslint-config-prettier`, `prettier` | Lint and format                                  |

Markdown is rendered only for release notes, by a small built-in renderer
(`web/src/components/markdown.tsx`: React elements only, raw HTML as text, `http(s)` links only),
so there is no Markdown dependency; everything else is plain text.
