# Changelog

All notable changes to yuki-web are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/). Each release states the yuki-core contract range it
supports (`yukiContract` in `package.json`).

## [Unreleased]

## [0.31.0] - 2027-01-01

yuki-core contract `^2.35.0` (unchanged). The contract mirror in `contracts/` is updated to 2.45.0; `yukiContract` still accepts older cores (with a core without `GET /mind/map`, Mind stays the earlier map).

### Changed

- **Mind is her topics as islands**: one dot per node (today brightest, then what is still open, then older; findings square), at most 14 topics with their names and flags (now, ↻ N, stuck, private), **About you** with a lock and **Loose findings** apart, and arrows where one topic grew out of another. Islands keep their place between visits. No type or time filters, no people dots or lines.
- **Inside a topic**: an island opens its tree left to right (at most 15 nodes: today's, open, newest), with **All topics**, **Came from** and **Led to**, and **N older, in Find**. A node opens its drawer as before; a loop is one node with ↻ N.
- **Found out** (today and yesterday, with her words and the question each came from) and **Stuck** (promises she can't finish and long loops, with their moves in place: Sending…, then the result; the number drops without a reload) beside Find, each dimming the islands it does not concern.
- On a phone the islands scroll in two columns, the busiest first, and the drawer and both lists are sheets from the bottom.

## [0.30.1] - 2027-01-01

yuki-core contract `^2.35.0` (unchanged).

### Fixed

- **Mind is calm by default**: it opens with Questions, Doing and Promises (Findings, Opinions and People are one tap away). A finding shows by default only as a small dot beside the question it answers in a topic. Nodes without a topic sit in small bubbles of at most a dozen, further out, with "+N more" opening Find for that kind; Fit frames the topics.
- **Fewer lines and labels**: only links inside a bubble are drawn, thin; a node's other links (to other bubbles, to people) show while it is hovered or open. Labels are the title only, one line of at most 32 characters, shown for the few biggest nodes of a bubble and for the hovered or open node and its neighbours.
- **Finished things are gone from "Open now"**: delivered, acknowledged, fulfilled, done, dropped and expired promises and work no longer show (the last 7 days, 30 days or all time show them faded); findings and opinions older than a week do not show either. Nothing needs ticking off.
- **A node opened by a link is always there**: from Home's Open, Connected to, Find or a shared link, the node is shown and opened even when its kind is switched off or the time select would hide it. Find searches every node, whatever the toggles.

## [0.30.0] - 2027-01-01

yuki-core contract `^2.35.0` (unchanged). The contract mirror in `contracts/` is updated to 2.44.0; `yukiContract` still accepts older cores (the new parts show only with a core that sends them).

### Changed

- **Four places instead of thirty pages**: Home, Mind, Content and System, in the sidebar and the phone bar alike. The top bar, the alert strip and the Needs you drawer are gone; ⌘K still works. Old addresses keep working: Live and Overview lead to Home, Jobs and Doctor to Health, Export to Backup, the graph (Explore), the Mind tabs and Search to Mind.
- **Home**: her state in one line (online, what she is doing, today's spend of the budget), **Watch live** for what she did and her mode, and **Waits for you**: one line per decision with its action in place ("Approve post: …" with the text, Approve / Change / Reject for good; "Answer Yuki: …"; "Let in Robin?"; "Drop promise? …"; "Allow …?"; "Merge double memories?"; "Back up again: …"). A line says Sending…, then its result, then goes; "Didn't work" offers Try again. Failures come first; ideas and follow candidates wait in Content, and the analysis's notes are not decisions.
- **System**: one menu (Running: Health, Backup, Update, Costs; Settings: Persona, Config, Talk page, Account; Look back: History, Memory, Voice lab), each Running entry with its answer beside it. Every page opens with its answer ("Everything works", "Backups are fine · Last copy 03:15", "Up to date", "4 people can talk") and keeps the details folded: Health holds the models, connections, jobs, her tools and the doctor; Backup holds the copies, older copies and the export; History is runs, changes and logs behind one switch.
- **Mind is a map**: her nodes in topic bubbles with their names, by kind (questions, findings, doing, promises, opinions, people), sized by how much they matter, what moved today ringed and what she works on now filled, finished ones hidden unless the time select asks. **Find** searches her mind (and replaced the Search page); the kind toggles and zoom sit over the map. A question she asked again and again is one node with a small "↻ N". A node opens one drawer: what it is, her words, what she found, how she got here (a loop's rewordings folded as "N rewordings, nothing new"), what it connects to, the details folded, and its one or two moves ("Drop the loop" drops every open asking). A person opens their page there. On a phone the drawer is a sheet that pulls up.
- Helper sentences and small-print explanations are gone from the pages.

## [0.29.0] - 2027-01-01

yuki-core contract `^2.35.0` (unchanged).

### Fixed

- **Needs you** no longer keeps a backup line after the failed step succeeded again: with the backup state read, each target and step gets its own line from its newest result ("Backup check to offsite failed"), gone as soon as that step succeeds, and it says what to press on the Backup page. A restic stopped by a restart reads as "restic was stopped before it finished" instead of "exited with null".
- The analysis's notes (for example one topic taking most of the research) are no longer in **Needs you**: there was nothing to decide and the button led to a page that did not show them. They stay on the Analysis page under "Worth your attention".

## [0.28.0] - 2026-12-31

yuki-core contract `^2.35.0` (unchanged). The contract mirror in `contracts/` is updated to 2.43.0; the new features show only with a core that sends them.

### Added

- **Access**: each request shows how much they talked to her ("Talked to Yuki: N messages · last …"); an approved account gets a **Her voice** switch; an answered request can be undone; **Invite someone** by Discord id (optional name, with or without her voice), and invitations nobody used yet are listed with **Withdraw**.
- **People**: in a person's drawer, **Rename** and **Forget this person** (only what is private to them alone and their talk page; DMs and anything shared stay; confirmed by typing their name; never for you), and **Forget this** on each thing she remembers.
- **Costs**: **By kind** (talking, thinking, research, posts and pictures, upkeep) with each kind's purposes folded inside, and a **This month** range. **Health**: model providers today (calls, failed, usual answer time, cost).
- **Logs**: download the lines shown as a file. **Account**: when the password was last changed, how many recovery codes are left, and **Make new recovery codes** on its own (with an authenticator code; the old ones stop working).

### Changed

- The last old-looking parts now follow the admin design: the config list editor (folding entries, a removed entry can be restored before saving), the persona apply steps, the run story's steps and folds, the empty and failed states of tables, the heartbeat hour strip and week grid (fit any width), the Analysis influence card, the Mind export panel and the run download.

### Fixed

- Pages with their own search or dates no longer let the breadcrumb run under them at any width; the Voicelab form's fields have the same height.

## [0.27.0] - 2026-12-30

yuki-core contract `^2.35.0` (unchanged). The contract mirror in `contracts/` is unchanged.

### Changed

- **The rest of the admin design**: People, Health, Costs, Config, Persona, Access, Account, logging in and the first setup, and every Advanced page (Runs & traces, Activity, Logs, Memory & merges, Jobs, Analysis, Backup, Update, Doctor, Export) now follow it in the dark and the light theme, as do Search, Voicelab, Productions, Promises and Heartbeats. Each page has the same head, sections with their counts and rows in cards; a part that loads shows grey bars, one that did not load says what and why with **Try again**, an empty one says what it means. Tables become small labelled blocks on a phone. Every request and move is the same as before.
- **People**: everyone as cards in their groups (you, talked this week, earlier, never in a DM); a person opens in a full-height drawer over the page with Now, her words about them, what is open between them, what she remembers, her mind and recent conversations, and a link to all their memories.
- **Health** starts with **Needs you** (backup, update, failed jobs, doctor problems and the budget near its cap, each with a button to its page, or "Everything works"), then model errors, her loop, jobs and the doctor beside today's budget, the spend per day and the system. **Costs** shows today's budget with a meter, the spend per day with its key, and by model beside the most expensive things she did.
- **Config**: settings as rows with their control on the right, tinted when changed, and a bar at the bottom while changes are not applied (**Undo all**, **Review and apply**). The review opens in a drawer with every change as − and + lines and what happens when you apply. YAML and History are tabs. The authenticator dialog asks for the code in six boxes, with the action first and Cancel beside it.
- **Persona**: **Not live yet** with the steps to apply; the editor with the files, the text and the live persona beside it; the review and a version of the history open in a drawer; the clean start lists what she keeps and what goes into the archive, with a red **Start clean…**.
- **Access**: requests to talk as rows (**Let in**, **Turn down**, **Block** as a filled red button), who may talk to her as a table, and who is always allowed. **Account**: the ways to sign in as one card (password, authenticator, recovery codes in two columns), where you are signed in and the recent sign-ins. Logging in and the first setup are one card each; the setup shows its four steps.
- **Runs & traces**: a run opens in a full-height drawer with the conversation, what woke her, what she did, the checks and the details, and **Open the whole run** in its foot. **Activity** reads as a feed by day, **Logs** as lines (time, level, part, message) with a **Follow new lines** switch, and **Memory & merges** shows the waiting merges side by side with the differing words marked; a memory opens in a drawer with its history.
- **Jobs** lists what is worth a look first; a job opens in a drawer (`?job=`) with its last run and its kept state. **Doctor** sorts the checks into **Fix this** and a folded **Passed**. **Backup** shows four numbers and a row per off-site copy; **Update** lists the releases ready to install, each with **Install**, and the steps of a running update as lines; **Analysis** starts with what is worth your attention; **Export** reads top to bottom (days, what to include, the download, her mind, the AI analysis export).
- **Productions** opens an item in a full-height drawer with its moves in a sticky foot; rejecting asks in one line with **Reject for good** or **Keep it**. **Promises** reads as sections (needs your decision first); dropping one asks first.

### Fixed

- Esc closes only the top drawer: with **Needs you** open over a page's drawer, the page's drawer stays open.
- The breadcrumb no longer runs into a page's search box and date range in the top bar.

## [0.26.0] - 2026-12-30

yuki-core contract `^2.35.0` (unchanged).

yuki-core contract `^2.35.0` (unchanged). The contract mirror in `contracts/` is unchanged.

### Changed

- **The revised admin design**: buttons have a pressed and a sending state, and the last step of something that cannot be undone is a filled red button (**Reject for good**); chips and fields show hover; a part of a page that loads shows grey bars, one that did not load says what and why with **Try again**, and an empty one says what it means. While a drawer shows one item, the breadcrumb ends with its name. On a phone the bottom bar is **Live, Mind, Content and More** (People moves into More, first with Health).
- **Content**: rejecting an item asks in one line, “She drops this for good and cannot bring it back”, with **Reject for good** or **Keep it**. Loading and failure follow the new states.
- **Live** reads top to bottom: **Needs you** (one row per page with what waits there, the worst page first), **Right now** (her letter, her state and what she does, her last thought in her voice colour, the daemon details folded), **What just happened** (a feed with times), **Recent conversations**, and beside them **Today's budget** with her inner life's share, **What she plans next**, **Where she is**, her initiative and a picture of her mind.
- **Needs you** opens as a full-height drawer with a section per page and the same moves (Answer, Not needed, the link to each item).
- **Mind**: one head with tabs that count what waits on each. **Now** shows what waits in her mind, what is on her mind with how much it itches, her latest thoughts, and the State folded under **How she sees it**. **Commitments** is one list in the order you decide instead of a board: needs your decision, she is working on it, waiting on someone, finished but not delivered, delivered this week, what goes on with people, Closed. **Curiosities & results**: Needs you, Open questions, What research found, Parked, Closed. **Capabilities**: what needs your decision, a table of what she can do that opens each capability in a drawer (`?cap=`), what she has not used yet, and other gaps. **Decisions** reads by day in short sentences (what she chose, her thought, why she woke, why the code said no), with the code's detail folded and each step in a drawer (`?step=`); the filter is **Every decision** / **Only refused**.
- A node of her mind opens in a full-height drawer over the page, with its history and its moves in a sticky foot. On Explore the node's drawer keeps the graph's dark stage in both themes.

## [0.25.0] - 2026-12-30

yuki-core contract `^2.35.0` (unchanged). The contract mirror in `contracts/` is now 2.41.0.

### Changed

- **A new look, after the admin design**, in the dark and the light theme: new colours, type sizes, corners and 32px controls; her own words in their own voice colour; badges, buttons and fields follow it on every page.
- **The app shell**: a 240px sidebar with Monitor, Settings (now always open) and a folded Advanced, a counter on each page for what waits there (hidden when nothing does), a collapse button and the yuki-core release at its foot. The top bar has the breadcrumb, a "Go to or search… ⌘K" pill for the command palette, a "Needs you" pill with its count, her state (resting, thinking, quiet or paused) with today's cost against the budget, and the account menu (Account, theme, Log out), which moved there from the sidebar's foot. On a phone the bottom bar is Live, Mind, People, Content and More, which opens every other page as cards; "Needs you" is in the top bar on every width.
- **Content** reads top to bottom: Needs you (texts to approve with the exact text and how many checks passed, posts ready to go out, accounts she wants to follow, her ideas), In the works, Out there (posts with their numbers on X as a table, then the accounts you followed) and Closed, folded. An account to follow has **I followed it**, **Open on X**, **Later** and **Not for me** side by side. An item opens in a full-height drawer over the page, with its moves in a sticky foot and a button that copies the item's link. Every move and request is the same as before.

## [0.24.0] - 2026-12-30

yuki-core contract `^2.35.0` (unchanged; requests to talk come from yuki-core with contract 2.40.0 and the card stays hidden on an older core). The contract mirror in `contracts/` is now 2.40.0.

### Added

- **Requests to talk** on the Access page: people who logged in on the talk page with Discord and confirmed being 18 or older, each with their Discord name, e-mail, how old their Discord account is (a new one is flagged), when they asked and how many times they tried. **Let in** (they talk in text, within the daily limit shown), **Turn down** or **Block**; answered requests fold away below and can be changed (block someone let in, or let in someone turned down). Files `talk_applicant_decide` through `POST /admin/talk/decide`.

## [0.23.0] - 2026-12-30

yuki-core contract `^2.35.0` (unchanged; follow candidates come from yuki-core with contract 2.39.0). The contract mirror in `contracts/` is now 2.39.0.

### Added

- Follow candidates on the Content page: an X account she suggests following shows as an **account to follow** with her reason, an **Open on X** button for its profile, and three answers: **I followed it**, **Later** and **Not for me**. New ones sit in What you need to do now with the same buttons. A followed account reads **followed**; there is no text to approve.

## [0.22.1] - 2026-12-29

yuki-core contract `^2.35.0` (unchanged).

### Changed

- Mind: the graph and the list show only what is live in her mind by default; finished, answered, dropped and archived nodes come back with "Show finished and dropped". The type counts follow the same switch.

## [0.22.0] - 2026-12-29

yuki-core contract `^2.35.0` (unchanged; the new parts need yuki-core with contract 2.38.0 and stay hidden on an older core). The contract mirror in `contracts/` is now 2.38.0.

### Added

- **Post on X** on an approved item: opens X's compose page in a new tab with the first post filled in; for a thread it says to reply with the rest and lists them to copy. Then record the link as before.
- Plan the day to post an item in review or approved (**Post it on**, a date, **Clear**). **Ready to post** goes by the planned day, the earliest first, and an item planned for today or earlier is marked **post today** (on the board, in the item and in What you need to do now). Files `content_plan` through `POST /admin/content/plan`.
- Attach the picture you made to an item (PNG, JPEG or WebP; a bigger one is made smaller in the browser to fit 1.4 MB). It shows on the item, can be replaced, removed or downloaded for X, and the board marks items that have one. Files `content_image` through `POST /admin/content/image`; the proxy serves `GET /api/v1/content/{id}/image` only as one of those picture types. Pictures leave `requests.db` once root can no longer run their request.
- **Out there** shows the likes, views and replies of a posted item on X, as the core reads them back.

## [0.21.2] - 2026-12-28

yuki-core contract `^2.35.0` (unchanged).

### Fixed

- The Capabilities page keeps readable cards with an item open in the side drawer: the cards and the gaps wrap to the width left beside it instead of squeezing to one word per line.

## [0.21.1] - 2026-12-28

yuki-core contract `^2.35.0` (unchanged).

### Fixed

- With an item open in the side drawer, the Commitments board, the Curiosities lists and their older items no longer squeeze into columns one letter wide: the columns now follow the width left beside the drawer.

## [0.21.0] - 2026-12-28

yuki-core contract `^2.35.0` (unchanged).

### Added

- **Open the item itself**: every link to a node of her mind opens that node in a drawer beside the list that holds it (`/mind/commitments?node=<id>`, `/mind/curiosities?node=<id>`, `/mind/capabilities?node=<id>`; types without a list open in the graph on Explore). The drawer shows what it is, the moves its status allows, what it holds up or waits for, and under **Details** its id, changes and runs with a link into the graph for every change and Undo. Its card is marked and scrolled into view; the back button closes the drawer. **Needs you** cards, the People page, Mind › Now, Decisions, mind chips and content links all open the node this way.
- **Not needed** on her questions (in Needs you, on Curiosities & results and in the node drawer): drops the question after one short confirm (`mind_transition` to `dropped`, with the status you saw). When the question holds up a promise, it offers **Drop both** or to drop the question and reopen a waiting promise. **Answer** opens the answer box only when you want it. Stale commitments in Needs you get **Not needed** too (dropped or closed, as the core's move table allows from their status).
- Curiosities & results lists her open questions to you under **Needs you**.
- Search and a status filter on Commitments and Curiosities & results; each group shows what changed in the last week (and anything stale or waiting for you) and puts the rest behind **Show N older**; closed, dropped and long-delivered items are folded at the end and rendered only when opened.
- Content: **What you need to do now** at the top: only what needs you, each with one primary button (**Approve this text** with the exact text shown, **I posted it, here is the link**, **Draft it**, **Open**), and one line on what is in the works and needs nothing from you.

### Changed

- The content item panel shows the text, its checks and your moves; versions, run links, hashes, cost, linked nodes and the history are folded under **Details**. Board cards no longer show the version number and cost.
- Shorter helper texts on Content and the Mind pages; raw node ids are no longer shown as link text (they stay in the tooltip and under Details).

## [0.20.0] - 2026-12-27

Supports yuki-core contract `^2.35.0` (raised from `^2.10.0`: the Content page needs the content routes and actions, the monitor pages the one-mind routes and actions of 2.35.0).

### Added

- The Content page (next to Mind): her posts, threads and replies for X, and her video ideas. Three lanes on top, **Waiting for you**, **Ready to post** (copy the approved text exactly, a thread joined with visible `---` lines or post by post; the image to render; the field for the link of your post) and **Out there** (with links), and folded below **Ideas**, **In progress** and **Deferred, rejected, failed**, each counted from the core's count per status, items that need you marked and first, filters for kind and source. **New item** asks her to draft a post, thread or reply on your topic. An item opens in a drawer (`?content=`) with its pitch, a link into the Mind page, the nodes it links to, its cost, history and, for a video, a link to its production; its versions with a picker and the changes against the version before; check badges (filter hits by category, private details, length) and a live counter against X's 280 characters per post. **Approve** sends exactly the displayed version and hash (only the current version, never while a post is too long; a version written from private context warns that approving makes the text public); **Ask for changes** needs a note; **Edit** saves your text as a new version against the current one; **Withdraw approval**, **Reject** (asks to confirm), **Accept** and **Defer** follow what the item allows; **Record** takes only an https link on x.com or twitter.com and refuses anything else before sending. When the server answers that the item changed since you read it, the item is loaded again and the page says why.
- Content requests: `POST /admin/content/new`, `/decide`, `/approve`, `/edit` and `/publish` file the admin requests `content_new` (`{ kind: post | thread | reply, platforms: [x], title ≤ 120, pitch ≤ 600 }`), `content_decide` (`{ id, decision: accept | defer | reject | changes | withdraw, note? }`, a note is required for changes), `content_approve` (`{ id, versionId, hash }`), `content_edit` (`{ id, baseVersionId, posts: [{ text }], targetUrl?, imageBrief? }`) and `content_publish` (`{ id, approvalId, platform: x, url }`, only an https URL on x.com or twitter.com). No authenticator code: she publishes nothing, you post by hand. One request per item waits for the server at a time (409 `busy`), the audit line leaves out every text and URL, and the results `stale`, `unknown_content`, `not_allowed` and `content_failed` are shown with their message. The proxy allows `GET /api/v1/content` (with `status`, `kind`, `limit`) and `GET /api/v1/content/{id}`.

- **Mind** became six pages with tabs. **Now** (`/mind`): the State block as she was given it with her last runs, per lane and person (the text, its tokens, every item by title with its section and rank score, and what was left out), read as you, as the public or as one person (the picker sets the request's audience; `?as=`), beside her focus: the live nodes with the highest activation. **Commitments** (`/mind/commitments`): a board of her commitments and finished work (open, in progress, waiting, finished but not delivered, delivered in the last week) with due times in plain words ("due in 2 h 53 min (21:49 today)", "overdue by 3 h") and stale ones flagged (overdue, no change for 3 days, finished a day ago and not delivered); and the situations of the people she knows (upcoming, going on, ended: ask how it went). **Curiosities & results** (`/mind/curiosities`): what needs you, what is open (grounded or not), what she parked, and her results with who they are for ("no audience"). **Capabilities** (`/mind/capabilities`): available, degraded, missing and requested capabilities with ok and failed uses, the last error code, the introduction she was given and her gaps; Grant, Decline or Later with an optional note, offered where the core says a decision waits (a capability she asked for or lacks, a gap she raised or one that blocks open work). **Decisions** (`/mind/decisions`): the steps of her loop, newest first: the stimulus, her thought, the nodes it named, each action accepted or refused with its reason code and outcome, the working set and what was left out (by title), cost, time and the run; filter to steps with a refused action. **Explore** (`/mind/explore`) is the graph, list, habits and timeline as before; old `/mind?node=…` links lead there. Moves on nodes (start, finished, mark delivered, park, reopen, drop, close) are `mind_transition` requests offering only the moves the core allows from the node's status now; the ones that end a node ask first.
- **People** shows what is live with each person now (commitments, asks, situations, … from the core's per-person counts), and a person's page opens with a **Now** card: her commitments to them with due times in plain words and stale flags, finished work, their situations, open asks, facts and her impression, and when they last talked.
- **Live** reads the one mind: a tile per sense (Discord DMs, channels, web talk, voice, …) with connected or not, the last event, what waits and any problem; the active conversations from the server (kind, mood, who spoke last, messages in the last day, with their last messages as the core sends them, or from the turns on an older core); one timeline from the merged live stream (mind changes, steps, activity and messages, resumed without gaps after a dropped connection); what waits in her stimulus queue and her next wake; whether her initiative is paused (and until when) or she is quiet; and **Pause 1 h**, **Resume** (only while paused) and **Quiet 1 h** / **End quiet** (`mode_set`; pausing stops her own initiative, replies still go). On an older core the page reads as before.
- **Needs you** comes from the server's list when the core has it: her asks to you (answer them right in the drawer), capability requests and gaps, content in review, stale commitments, merges, persona change proposals, budget and backup alerts, updates and analysis warnings, each linking to where it is decided. An older core keeps the list computed in the browser.
- **Health** shows her loop per hour over the last day (steps, steps with a model, model calls, model errors, cost), today's step count and the stimuli held back today, the history of every background job over a week, and the last doctor check (automatic or from the web).
- **AI analysis export** on Export and on Health: one gzip JSON file of a range of days for an AI to read (settings, her mind at the start and the end, every step, the State blocks, conversations, commitments, capabilities, asks, costs and KPIs). **Anonymize** is on by default (for sharing outside: person ids, names and Discord ids become placeholders).
- Monitor requests: `POST /admin/mind/transition`, `/admin/capabilities/decide`, `/admin/asks/answer` and `/admin/mode` file the admin requests `mind_transition` (`{ nodeId, to, from?, reason? ≤ 300 }`), `capability_decide` (`{ id, decision: grant | decline | defer, note? ≤ 500 }`), `ask_answer` (`{ askId, text ≤ 4000 }`) and `mode_set` (`{ mode?: private | stream | quiet, paused?, minutes? ≤ 10080 }`, mode or paused). No authenticator code; one request per node (one mode change) waits for the server at a time (409 `busy`); the audit line carries ids, statuses and decisions, never your reason, note or answer; the results `invalid_transition` and `mind_failed` are shown with their message.
- The proxy allows the one-mind reads of contract 2.35.0: `GET /api/v1/mind/state`, `/mind/steps`, `/mind/stimuli`, `/mind/capabilities`, `/mind/nodes`, `/people/{id}/now`, `/fronts`, `/conversations`, `/attention`, `/health/activity`, the live timeline stream `/live/stream` (SSE, resumed with its four-part `Last-Event-ID`) and the AI-analysis download `/export/analysis`.
- **Live**, the new home page: a status strip (mode, uptime, what runs and waits, today's spend against the cap, conversations and messages today), a tile per front (lane) with its state and last message, the conversations of the last 30 minutes with their last five messages and a link to the run, what she is doing now and next (runs, background job, research, the runner's queue), one timeline of her activity, her thoughts and the live mind stream, what needs you and her mind at a glance.
- **Health** (`/health`): today's spend against the daily cap and the inner-life cap, spend per day for 7 or 30 days, the models' failure rate (7 days and today, per model) and the failed and fallback replies of the last day, and tiles for the last backup, the update (current version or the one available), failed background jobs and the newest doctor run, each linking to its page. Nothing on it changes anything.
- **Needs you**: a button with a count in the top bar (and a tab on the phone) opens a drawer with everything that waits for you, worst first: the daemon offline, the budget, a failed backup, unbalanced heartbeats, stale promises, content waiting for your review, memory merges proposed and an available update, each with a link to where it is decided.

### Changed

- **Breaking:** needs yuki-core with contract 2.35.0 or later.
- `contracts/` holds the documents generated by yuki-core 2.35.0; the hand-written content documents are replaced by the generated ones.
- The navigation is a tree: the monitors Live, Mind, People, Content and Health on top, then the folded sections **Settings** (Config, Persona, Access) and **Advanced** (Runs & traces, Activity, Logs, Memory & merges, Jobs, Analysis, Promises, Heartbeats, and System: Backup, Update, Doctor, Export). Account, the theme and Log out moved into a user menu; Search is reached through ⌘K. Every page kept its address; `/overview` leads to Live. Costs opens from Health. Voicelab left the navigation and still works at `/voicelab`.
- The phone's bottom bar holds Live, Mind, Content, Needs you and More.
- Promises and Heartbeats left the navigation (their pages stay, with breadcrumbs to Mind › Commitments and Mind › Decisions): commitments and the loop's decisions are shown on the Mind pages now.
- The Productions page left the navigation for Content; the Productions page stays, opened from a video item (its breadcrumb leads back to Content). The Mind page's Ideas tab is gone: ideas are decided on the Content page.

## [0.19.2] - 2026-12-25

### Added

- Run page: when the content filter changed or replaced her reply, her draft before the filter is shown right under the reply in "The moment", with the filter's verdict (layer, category, action), so it no longer has to be dug out of the raw model answers.

## [0.19.1] - 2026-12-24

### Fixed

- Password managers no longer fill config fields: an authenticator code autofilled into the step-up dialog could land in the Settings form's number fields behind it (four timeouts got the code's digits). Every config field now carries the managers' own "leave this alone" attributes (Proton Pass, 1Password, LastPass, Bitwarden).

## [0.19.0] - 2026-12-23

### Added

- Talk sessions: a page for the talk page (the separate public web app where people log in with
  Discord, write to her and her avatar answers). Only the Discord ids in `talk.discord_login` log
  in there; the page says which ones may, links to Settings to change the list, and lists every
  session (person, when they logged in, last seen, active / no longer allowed / ended) with an
  "End this session" button (admin request `talk_revoke`, no code needed: it only takes access
  away). `GET /api/v1/talk-sessions`. Needs yuki-core 0.23.0 (contract 2.31.0).
- The persona editor explains `stage.yaml` (with the background behaviors' animation clips) and
  starts a new one from a small template.

### Changed

- Contracts 2.31.0 (range stays ^2.10.0). The talk app's routes (`/api/v1/talk/*`) are not
  proxied: they take only its own token.

## [0.18.0] - 2026-12-22

### Added

- Export one run: the bottom of a run (its page and the drawer) has "Export this run", a download of the run with its activity log lines as `yuki-run-<id>….json.gz`, with two switches: "Include the conversation" (on by default: the messages of its lane around the run) and "Include the trace (prompts and raw responses)" (off). For looking at one reply without a day's export. Needs yuki-core 0.22.0 (contract 2.28.0); an older core says which release it needs.

- Analysis, rebuilt around the question "does her mind reach her conversations?": seven sections in order — Overview, Mind influence, Thought quality, Curiosity lifecycle, Personality development, Research & topics, System health — each with a one-line definition, and "not available" wherever nothing was measured. Mind influence keeps context inclusion (replies that carried a thought, a finding or mind nodes; notes opened in chat; the nodes that reached most replies) apart from influence, lists heuristic candidates for review in separate groups for research findings, thoughts and opinions (linked to the reply's run and the mind node), and lets you label each one **Uses it / No / Unsure**: the label files an `influence_label` admin request (`POST /admin/influence/label`) and shows its state until root answers. Only "Uses it" counts as confirmed; a reliability table shows the precision of each similarity band against your labels, and the measuring cost of the range is shown. Thought quality adds facing and topics per day and thoughts building on earlier ones; Curiosity lifecycle adds created vs resolved per day and the open ones by age; Personality development lists her stored opinions with every dated statement, reason and run; Research & topics adds the concentration per day; System health adds failed, interrupted and dropped work per day. Needs yuki-core 0.22.0 (contract 2.30.0); an older core shows "needs yuki-core 0.22.0" in those places.

### Changed

- Contracts 2.30.0 (range stays ^2.10.0).

## [0.17.0] - 2026-12-22

### Added

- Analysis: a "Mind in replies" section shows whether her mind reaches her replies: how many delivered replies were built with the inner state, how many carried a thought (and how many different ones) or a finding, the median similarity of the reply to it and the spread (<.30, .30–.40, .40–.50, .50+) as a small bar and counts for thoughts and findings, and the five closest replies (similarity, thought or finding, lane, excerpt; private ones carry their label), each linking to the run's trace. One line says it is a rough measure (a reply can use a thought in other words, or not at all) and that similarity needs semantic recall; with nothing measured it says "No similarity measured: semantic recall off or no replies yet." Needs yuki-core with contract 2.27.0; an older core shows no section.

### Changed

- Contracts 2.27.0 (range stays ^2.10.0).

## [0.16.0] - 2026-12-22

### Fixed

- Settings: a read-only pattern with `*` in the middle (a restic target's `repository`) is shown as read-only too, matching what the server refuses.

### Added

- Settings edits lists and channels in the form, no longer only in the YAML tab. A list of texts (the DM `allowlist` and `redirect_lines`, the content filter's `deflections`, a channel's `audience` and `aliases`) is a text area with one item per line, each line checked against the schema (Discord ids, person ids, length, how many lines). `discord.channels` has its own editor: a card per channel with all its keys (id, name, visibility and audience, `require_mention`, `persona_mode`, the `conversation` and `proactive` limits) with their meanings, defaults and bounds, **Remove** and **Restore**, and **Add channel**, which starts from the defaults and writes only the id and what you change. The form checks the loader's rules before sending: a private channel needs an audience, and a public channel needs `output_guard.ngram: true` while Discord is on; a broken rule shows on its channel and in the review, and blocks Apply. Channel edits are sent key by key at the channel's index, so the rest of the file and its comments stay as they were. `discord.presence` and `output_guard.semantic` are edited as switches and numbers with their bounds. A text key with a pattern or length in the schema (such as `discord.dm.redirect_channel_id`) is checked as you type.

## [0.15.0] - 2026-12-21

### Added

- The output content filter: a run's checks and the trace's Guards show each content filter hit beside the visibility and repetition guards, in plain words ("blocklist · slur → rewritten", "topic check · politics → held"; a held reply is marked as not sent), never the matched words; the activity log names `content_filter` entries "content filter". The Persona editor shows a short help line for `blocklist.yaml` (`category: [terms]`, `word*` for word starts) and `formats.yaml`, and a new `blocklist.yaml` starts from a neutral example with empty categories. Settings shows the new `discord.dm` policy (`allowed` as a choice, the redirect channel as text, the allowlist and redirect lines as JSON) and the per-kind `content_filter.profiles` and `deflections` as JSON to edit in the YAML tab. Needs yuki-core with contract 2.26.0; an older core shows no filter hits.

### Changed

- Contracts 2.26.0 (range stays ^2.10.0).

## [0.14.0] - 2026-12-21

### Added

- The Productions page (next to Mind): the short videos she works on from the video ideas you accepted, as a queue with what waits for your review first and counted (title, format, state, revision, cost, last change), the format mix against your target in `formats.yaml`, and a note that nothing is published by her. A production opens in a drawer with its pitch, state, failure and your last note; the script review of a revision (each line with its mark, its sources linked to the source list, and its fact check with weak and unsupported lines highlighted; scenes, on-screen text, captions, her review notes, sources with plain http(s) links, filter hits by category and an "unchecked" warning); a revision picker with the line changes against the previous one; the history of state changes; and **Approve**, **Ask for changes** (a note of at most 2000 characters) and **Reject** (asks to confirm) as a `production_review` request without an authenticator code. Accepting a video idea on the Ideas tab links to the production it created. Needs yuki-core with contract 2.23.0; an older core shows a note to update.
- Starting videos: research for a video now starts only when you start it. On the Productions page an accepted idea (waiting or deferred) is grouped as "Accepted ideas, waiting for you to start" and counted, and its drawer has **Start** with an optional note of at most 2000 characters (a `production_review` request with `start`); **New video** takes a title and what it should be about and starts a production on your own topic at once (a `production_new` request through `POST /admin/productions/new`, without an authenticator code, audited without the text), then reads the list again and links to it. After accepting an idea, the Ideas tab says its production waits for Start and links to it. The activity log still names `job_dropped`; background work runs beside conversations. Needs yuki-core with contract 2.25.0.
- Mind: habits, sparks and undo. A habit's details show whether it is built in or her own, its task, rhythm (every N hours and its hour window), tools and why, its strength as a bar, its status and its last runs with how each felt to her as small badges; a new **Habits** tab lists the active ones by strength with the paused, ended and dropped ones folded away. A spark's details show what started it, its strength and whether it is strong, its status, what she did about it and a link to what it led to. Every change in the details shows its event id, and a change root can undo has **Undo** (asks to confirm; a `mind_revert` request without an authenticator code, busy while an undo of the same event waits); once done, the node, the graph and the timeline are read again. The key explains habits and sparks, and the timeline labels new habits, habit status changes, undos and habit runs. Needs yuki-core with contract 2.24.0.
- The scheduler and the runner's queue: the Overview's Right now shows whether the unified scheduler or the hourly heartbeat starts her work, and the runner's background jobs (the running one first, then the waiting ones by priority) with their kind in words, class (deadline, project, inner life), and how long ago each was queued, or "nothing queued". The Heartbeats page is titled Schedule with the unified scheduler (the route stays) and its texts fit both schedulers; the activity log names `job_preempted` and `job_dropped` in words. Needs yuki-core with contract 2.25.0; an older core shows neither.

### Changed

- Contracts 2.25.0 (range stays ^2.10.0).

## [0.13.0] - 2026-12-21

### Added

- The Analysis page (next to Mind): is her inner life healthy? For the last 7 days, this persona epoch or two days of your choice (at most 31), the core's read-only analysis (`GET /api/v1/analysis`, through the proxy): warnings first as cards with their numbers (a topic taking over research, inward days, repeating thoughts, web hours unused or all used, the inner-life cap, silent days, promise-heavy heartbeats, interrupted runs), then thoughts and spend per day, a day-by-day table (thoughts outward and inward, ticks, research and discovery, web slots, heartbeats by kind, inner life against its cap, spend), research topics, example groups of repeating thoughts, and the curiosity and promise counts. An older core gets a note to update yuki-core.
- The Backup page shows each target's last problem ("Last problem: 4 h ago · unreachable (backup)", the message on hover and when expanded) while it is newer than the target's last success or less than a day old, so a failure followed by a good manual backup stays visible; the headline is unchanged.
- People: a person's drawer opens with **Her page about them**, the page she keeps about them in her own words (who they are to her, shared topics, running jokes, ongoing stories, things she wants to ask, how they like to talk), with the lists as bullets; with a public and a private page both show, the private one first with its label. **History** opens the page's revisions, so you can see what left the page and why. A thread that is a time-bound activity (a movie, an exam) shows "doing this now · until 21:30" or "ended 21:30 · 2 h ago", running ones first, also in the memory drawer; Memory filters by the new kind "Person page". Needs yuki-core with contract 2.21.0; an older core shows a note to update.
- Mind: a **Timeline** tab lists the major changes of her mind, newest first, with their why (new opinions and projects, opinions that changed a lot, finished or dropped projects, video ideas and your decisions, research outcomes), each linking to its node, with Load more; an **Ideas** tab lists her video ideas with pitch, goal, status and project status, and **Accept**, **Defer** and **Decline** on open ones (an `idea_decide` request, no authenticator code; nothing is produced automatically). An opinion's details show what she has said over time with confidence and reason, and a project's its goal and progress notes. Needs yuki-core with contract 2.22.0; an older core shows a note to update.

### Changed

- Contracts 2.22.0 (range stays ^2.10.0).
- Mind graph is easier to read: itch shows at a glance (an itchy curiosity is drawn much bigger and brighter than a faint one; opinions by confidence and habits by strength the same way; long-untouched nodes dim only a little), the three itchiest open curiosities always show their name and the hover card says so, the layout spreads the nodes over the whole stage instead of a crowded knot in the middle, fewer names show at the default zoom (more appear as you zoom in) and a name's dark plate never covers a node, and a "What the marks mean" key in the legend explains colour, size and brightness, the dashed pink ring (private to someone), the soft glow (touched in the last hour), the halo (being worked on now), the check mark (answered), faint hollow nodes (dropped or archived) and the person ring.

## [0.12.0] - 2026-12-21

### Added

- Memory: a **Merges** tab lists the near-duplicate memories the weekly pass proposes to merge, open ones first (a filter shows the decided ones): kind, similarity, who may see them, and both memories side by side ("keep" and "merge into it") with the differing words marked. **Merge** merges them (undoable from the kept memory's history) and **Keep both** declines it so the pair is not proposed again; the outcome is followed to its end and the list refreshes. The open count shows on the tab and on the Memory item in the sidebar. Needs yuki-core with contract 2.19.0; an older core shows a note to update.
- Doctor: a new page under Operations runs the server's health checks (the same as `sudo yukictl doctor`) on request and shows the summary and every check with its detail, failed first, then warnings, then the passed ones collapsed. The latest run shows when the page opens. Needs yuki-core with contract 2.19.0.
- Account: **Change password** with the current password, the new one twice and an authenticator code (or a recovery code). Every other session is signed out; this browser stays signed in. The reset command on the server remains for a lost password.

### Fixed

- Request status lines (waiting, done, refused) in a narrow card, e.g. dropping a promise, no longer break the text into one letter per line: the time on the right wraps under the text instead.

## [0.11.0] - 2026-12-21

### Added

- Backup: **Check now** and **Test restore** beside **Back up now** (with a restic target): the server runs the repository check or the restore test in the background, one backup step at a time, and the page follows it until its result shows. Needs yuki-core with contract 2.16.0.
- Settings: a new page under Operations edits the daemon's config from the web. The form is generated from the config's schema, one card per section, with each key's meaning, current value, default and bounds; a YAML tab edits the whole file. Search over keys and meanings, a filter for edited keys or keys that differ from their default, a diff before every apply (key, old → new, or the file's diff), an optional note, and the authenticator step-up. The History tab lists the saved versions with the keys each change touched, compare with live and rollback. Keys that could lock you out or move the install are read-only ("change on the server"), and environment variables are shown by name as set or missing, never with a value. Every apply restarts Yuki; the request is followed to its end, and a config that keeps Yuki down is rolled back by the server automatically. Needs yuki-core with contract 2.17.0; an older core shows "Not available".

## [0.10.2] - 2026-12-21

### Fixed

- Persona: the live persona card sits beside the editor only; History, Clean start and Requests use the full width, and the history table scrolls instead of running under the card.
- Backup: a failed scheduled backup (or check, or restore test) no longer keeps the "A backup job failed" strip, the warning headline and the sidebar mark once a later run of the same step (a backup started by hand) succeeded on every target. A check or restore test with no target (`no targets`) is no failure.

## [0.10.1] - 2026-12-21

### Added

- Mind: a pulse line under the toolbar shows the hourly web slot (whether she can read on the web this hour, what has the hour, when the next one opens, the question planned for it, web hours used today) and which way her thoughts of the last 24 hours turned (outward or inward). Needs yuki-core with contract 2.15.0; nothing shows on an older core.

### Fixed

- Update: after an update finishes, the page re-reads the release list until it names the release now running, so it no longer offers the release just installed.
- Update: the result of "Check for updates" is one quiet line instead of a large banner.
- Mind: the Export panel opens on the side of its button that has room, above the graph, instead of under the sidebar.
- Backup: the target cards sit in the left column and the server and scheduled-job cards in the right, without gaps. Snapshot ids are shortened (the full id is shown on hover). The headline no longer says everything is fine when the last scheduled backup failed and only a later backup started by hand succeeded.

## [0.10.0] - 2026-12-21

Works with yuki-core 0.8.0 or later (contract `^2.10.0`); the mind export needs yuki-core 0.12.0 (contract 2.14.0).

The mind export needs yuki-core 0.12.0 (contract 2.14.0); everything else still works with
contract `^2.10.0`.

### Added

- **Mind export**: an Export button in the Mind page's toolbar opens a panel that downloads what
  her mind did between two local days as one gzip JSON file for analysis
  (`yuki-mind-<from>_<to>.json.gz`): the graph at the start and at the end, every node's history and
  itch over time, events, thoughts, research runs with their cost and the thought ticks per day.
  Quick picks Today, 7 days (default), 30 days and This epoch (when a persona epoch is active);
  progress and cancel like the Export page. The Export page has the same download as a second
  card, **Mind**. On an older core it says "needs yuki-core 0.12.0 (contract 2.14.0)".
- The proxy allowlists `GET /api/v1/mind/export` as a download, streamed like `/api/v1/export`.

### Changed

- Contracts 2.14.0 copied from yuki-core (additive: `mind-export.schema.json` and the route in
  `openapi.json`); the supported range stays `^2.10.0`.

## [0.9.0] - 2026-12-20

Works with yuki-core 0.8.0 or later (contract `^2.10.0`); People, Memory, global search, names on runs, right now and the counts need yuki-core 0.11.0 (contract 2.13.0) and hide or explain themselves on an older core.

Works with yuki-core 0.8.0 or later (contract `^2.10.0`); People, Memory, the global search, the
counts, the promises' runs and recently done list, and the spend by origin and inner-life cap need
yuki-core 0.11.0 (contract 2.13.0).

### Added

- **People**: everyone the persona knows, grouped (you, talked this week, earlier, never in a DM),
  with outreach, the last DM, what is open and the mind nodes about them. A person opens in the
  drawer (or at `/people/<id>`) with open threads, promises (Close and Drop), curiosities, the
  newest 50 facts, the mind nodes about them and the recent runs.
- **Memory**: what she remembers, searchable and filtered by kind, person and status. A memory
  opens with its full text and its history: every revision with when, why, the run that changed it
  and a diff against the version that followed, and **Revert to this version** (confirmed on the
  page, no authenticator code, audited, one at a time per memory; `POST /admin/memories/revert`
  files a `memory_revert` request). A lesson is never shortened: such a revert is refused with
  "Lessons only grow: this version would drop a statement."
- **Global search** in the ⌘K palette: people, runs, messages, memories, promises and mind nodes,
  grouped, with the keyboard; Enter opens the person, run, memory, promise or node. **Search
  results** (`/search?q=`) shows every group with its count and "see all".
- **Counts**: the Runs header shows the total and cost of the active filters ("412 runs ·
  $3.10"); the Activity category chips show their counts; Activity filters by person.
- `/mind?node=<id>` selects that node on the Mind page.
- **Promises** with yuki-core 0.11.0: each card says "made in run" with a chip that opens the run
  in the drawer (also on a person's page), and **Recently done** lists the promises kept or
  dropped in the last 7 days as the core reports them, with the person, the result, when and the
  run; the header counts the ones kept this week. On an older core it shows the closes and drops
  filed from the page, as before.
- **Costs** with yuki-core 0.11.0: a "By role / By origin" switch stacks the daily spend by where
  it came from (chat, inner life, upkeep), and a tile shows today's inner life against its cap with
  a meter (amber over 80 %, red at the cap). Both stay hidden on an older core.

### Changed

- **Promises**: "Last progress" reads "last moved 2 d ago".
- **Export** in the new look: Today, Yesterday, Last 7 days, Last 31 days or a custom range with the
  problem said next to the fields; "Include run traces" is a switch with a privacy note; Download
  shows its progress (bytes, and the share when the size is known), can be cancelled, saves
  `yuki-export-<days>.json.gz` and shows the server's message when it fails.
- **Account** in the new look: cards for the password (changed only with the reset command on the
  server), the authenticator and the recovery codes; changing the authenticator starts in the
  shared step-up dialog (the flow and its checks are unchanged); sessions as a list with this
  browser first; the login audit with coloured events and relative times.
- **Memory** with the drawer open uses a compact set of columns (kind and status in the memory's
  cell), so nothing needs a sideways scroll.
- Contracts 2.13.0 copied again from yuki-core (additive): `closed-promise.schema.json`, `runId`
  on promises, `recentlyClosed` on the promise list, `byOrigin` on the costs and `innerLife` on the
  budget. The supported range stays `^2.10.0`.
- **Names on runs** come from the core when it sends them, everywhere a person chip is shown;
  the old guesses (known names, the DM lane, the bare id) remain the fallback.
- **Overview, right now**: the runs in flight, the background job running and the curiosity being
  researched (opening it on the Mind page); the lanes table shows each lane's last message.
- Contracts 2.13.0 copied from yuki-core (memories, people, search, counts, the status's "right
  now", the person's name on runs, the `memory_revert` action with `unknown_memory` and
  `memory_failed`). The supported range stays `^2.10.0`: on an older core the new routes answer
  404 and the pages say they need yuki-core 0.11.0.

- **Heartbeats**: today hour by hour (or the last 7 days), one block per hour coloured by what it
  went to (promise, roam / research, inner, rest), with her outreach decisions as markers above
  (wrote, chose not to, refused by a rule); the 24-hour balance and a note for any day one kind
  took over; the decisions as a table (hour, decision, to whom, kind, her own reason, the run);
  and the heartbeat runs opening in the drawer. What each hour went to comes from the core's
  heartbeat log when it keeps one; otherwise hours with a heartbeat run show as "other".
- **Promises**: grouped into stale (needs a decision), can act now and waiting on someone, as
  cards with the person, one badge, when it was made, when it is due (or how late) and when it
  last moved; Close · done and Drop (with an inline confirmation) and the request's status on the
  card; a search box; and the promises recently closed or dropped with the server's answer.
- **Costs**: tiles for today against the budget, this week against the last, the range and the
  runs that switched model; the daily spend of 7 or 30 days stacked by role with the budget line;
  the most expensive runs (opening in the drawer); and the cost per model with calls, tokens, share
  and fallbacks. The top bar's date range no longer shows on Costs (it has its own switch).
- **Backup**: one answer first (backed up, partly failed with the newest good copy, older than two
  days, or none yet), a card per target with its snapshot, check and restore test and the error to
  copy, Back up now with the request's status and progress, and the backup history from the
  activity log.
- **Update**: installed and available versions side by side, Update to the newest release in the
  header, and while it runs a list of steps (approved with your code, taken by the server, the
  installer's own steps, installing and restarting, the checks after installing, then updated or
  rolled back) under the request's status line.
- **Persona**: a card with the live persona (name, clean start, files, last applied, saved
  versions, rollbacks); the four apply steps (edit, review diff, confirm code, applied), with
  Review & apply leading to the diff and then the step-up dialog; files marked edited, new or too
  large; a Markdown preview; the size limits checked inline; the diff side by side or inline with
  line numbers; and the clean start as what is archived and what is kept, side by side.
- **One step-up dialog and one status line for every action that needs your authenticator**
  (persona apply, rollback and clean start, update, voicelab run): the code in six boxes (paste
  works) with a switch to a recovery code, and a status line that follows the request ("Waiting for
  the server…" → "Applied ✓" / "Refused: reason"). Promise and backup requests use the same line.
- **Jobs & reminders, Logs, Voicelab, Export and Account** use the shared look: jobs with readable
  names, outcome badges and their state folded away; reminders filtered by status with person and
  run chips; logs with History and Live tail as a switch, the minimum level as a segmented control
  and filters as removable chips; the voicelab form as numbered steps, the replayed moment as chat
  bubbles and the replies to rank as cards.
- **Mind**: the toolbar uses the shared controls; the graph is unchanged.
- **On a phone**: a bottom tab bar (Overview, Activity, Runs, Mind, More) and a search button for
  the command palette.

### Fixed

- The ⌘K palette keeps its highlight on the same row when a search answer changes the list
  between two key presses, so Enter no longer opens a row that slid in under it.

## [0.8.0] - 2026-12-20

Works with yuki-core 0.8.0 or later (contract `^2.10.0`); the Mind page needs yuki-core 0.10.0.

### Changed

- **A new look for the whole console** (dark first, with a light theme): one visual language with
  the Mind page (deep blue-black surfaces, the violet accent, the node-type colours), the same
  status badge everywhere (ok, warning, failed, running, skipped/quiet), entity chips for people,
  runs, lanes, mind nodes, promises and jobs, human times ("12 min ago", "yesterday 21:40") with
  the exact time on hover, and 36px controls with custom chevrons. Without a stored choice the
  console is now dark; the theme switch sits in the sidebar footer.
- **App shell**: the sidebar is grouped (Live, Memory & people, Operations, Persona) and collapses
  to icons; it shows a badge for stale promises, a failed backup and an available update. The top
  bar has a breadcrumb, date range presets on the pages that use them, a status pill (core version,
  online, mode) and a ⌘K palette to go to a page or search the runs or the activity log. A thin
  alert strip appears under it only when something is wrong (daemon offline, budget exceeded,
  backup failed, heartbeats unbalanced), with a link to the cause.
- **Overview** answers first ("Yuki is well. Two things need you."): stat tiles (today's spend
  against the budget, conversations and messages vs yesterday, the last 24 hours of heartbeats
  with their balance, thoughts today, open promises), right now (daemon, mode, queues, lanes), what
  needs your attention, the latest activity, a small picture of her mind with the latest thought,
  and the spend of the last 7 days.
- **Runs**: the whole row opens the run in a drawer beside the list (Enter too; Cmd/Ctrl-click
  opens the run page in a new tab). The drawer has its own URL (`/runs?run=<id>`), so back and
  forward open and close it and Esc closes it. The table has day separators, sortable columns, a
  density switch, a column menu, a search box and removable filter chips; filters live in the URL.
- **Run page and drawer** tell a run in one order: a summary ("Replied to Morgan in DM", when, how
  long, cost, model, lane, person), the conversation as chat bubbles with her mood, why it ran
  (with the decision chain of a proactive message), the steps (model and tool calls, each
  expandable), the checks (badges; only what fired is highlighted with its reason), and the
  technical details collapsed (context layers as token bars, the full prompts and raw responses,
  the unverified rationale, log and activity lines, raw JSON with a copy button).
- **Activity** is a feed grouped by day with an icon per category, lane and run chips, category
  chips, search and a lane filter; an entry with a run opens it in the same drawer.

### Added

- `jsdom` as a development dependency, for the tests of row clicks, the drawer's URL and the
  filter bar.

### Removed

- The reserved "Avatar (later)" entry in the sidebar.

## [0.7.3] - 2026-12-20

Works with yuki-core 0.8.0 or later (contract `^2.10.0`); the Mind page needs yuki-core 0.10.0.

### Fixed

- **Mind graph, nodes losing their dot**: on opening the page (and whenever the stage changed
  size, for example when the details panel slid in) the nodes could show only their rings, with
  no filled dot, until the first click. The canvas was resized, which clears it, without being
  drawn again; it is now drawn right away.
- **Mind graph, links and rings beside the nodes**: links are straight and end on each node's
  outline (a curved link met its node at an angle and looked as if it ended beside it), and the
  rings, glows, stars and check marks are placed from the graph's own frame at the size it draws,
  so they sit exactly on their nodes, also while a node glows larger.
- **Mind graph, jumpy layout**: the graph is laid out before it appears and fades in already at
  rest, with the camera easing in to fit it. The layout keeps its momentum between frames, so it
  calms down and stops instead of twitching; the graph no longer rescales to the stage on every
  change, so nothing jumps when nodes arrive. New nodes start beside the nodes (or the person)
  they are linked to and nudge the layout softly. "Fit to screen" and selecting a node move the
  camera smoothly; after a change the graph is framed again only when nodes left the stage and
  you have not moved the view yourself.

### Added

- **Mind graph, dragging**: drag a node to move it; it stays where you drop it, and its
  neighbours follow. Double-click a dropped node to let the layout take it back.

## [0.7.2] - 2026-12-20

Works with yuki-core 0.8.0 or later (contract `^2.10.0`); the Mind page needs yuki-core 0.10.0.

### Fixed

- **Mind page labels**: a hovered or selected node no longer shows a white box with faint light
  text; it sits on a dark glass pill with light text. Every node label is light text on a dark
  translucent plate, so it stays readable over links and other nodes.
- **Mind page toolbar**: the Graph / List / Timeline switch, the compartment and time filters and
  the search box share one look (rounded, 36px tall, a faint surface and border, a custom chevron,
  a violet focus ring), in the light and the dark theme. The filters are still native selects.

## [0.7.1] - 2026-12-20

Works with yuki-core 0.8.0 or later (contract `^2.10.0`); the Mind page needs yuki-core 0.10.0.

### Changed

- **Mind page, new look**: the stage is always deep dark with a faint dot grid, in the light and
  the dark theme; glass panels; legend chips with each type's shape; spark stars, rounded project
  squares and small note squares; dashed rings on private nodes, a glow on nodes touched in the
  last hour, hollow faint archived and dropped nodes, check marks on answered curiosities, white
  rings with an initial for people, arrows on "answered by" links, and a "thinking now" bubble
  with a pulsing halo on the node she is thinking about. The top right has icon buttons for the
  replay, the thoughts, fit to screen, and pause or resume with the live state. The stream of
  consciousness is a tab on the left edge ("Stream · 3 today"). The replay bar has a round
  play button, the speed, a scrubber with event density and dates, and "Back to live". The
  toolbar counts nodes and today's thoughts, the search answers to `/`, and the List tab is a
  dense table with score bars. Under 1280 px the details panel lies over the graph instead of
  squeezing it.

### Fixed

- **Mind page**: a mind with a single node no longer paints the whole stage in the node's colour
  (it showed as a yellow stage with no node visible): node sizes are now screen pixels, and a new
  graph is framed so every node is in view and a lone node sits in the middle.
- **Mind page**: the hover card follows the cursor, flips near the edges and never covers the
  replay bar.
- **Mind page**: the details panel shows the full text of a node whose title was shortened,
  wrapped; only the labels on the graph are cut short.
- **Mind page**: "Itch over time" for a node with one recorded value shows that point and "No
  history yet" instead of an empty space.

## [0.7.0] - 2026-12-20

Works with yuki-core 0.8.0 or later (contract `^2.10.0`); the Mind page needs yuki-core 0.10.0
(contract 2.12.0) and says so on an older core.

### Added

- **Mind page** (sidebar: Mind): her curiosities, opinions, projects, habits, sparks and notes as
  a living force-directed graph drawn with WebGL, dark by default. Colour and shape by type (with
  a legend that is also the type filter), size by score (itch, confidence or strength),
  brightness by how recently a node was touched, link thickness by use, and the people the nodes
  are about as anchors. It follows the core's live mind stream: new nodes and links appear in
  place, a node touched by her latest thought or research glows for a few seconds, and the
  thought itself floats beside it for about ten seconds.
- **Stream of consciousness**: a collapsible side panel with her thoughts, newest first, live,
  with older ones on demand; each shows its mood, compartment and the nodes it is about.
- **Replay**: loads the whole event log (up to 20 000 events; the page says when it stopped
  there) and replays it from the first event, with play/pause, speed and a slider, so nodes
  appear and links grow as they did. The past graph is rebuilt in the browser the same way the
  core rebuilds it.
- **Node details**: click a node for its title and body, type, status, score now and a small
  score-over-time line, every revision with what changed and why, its links, the thoughts about
  it, and the runs that worked on it with their cost (linked to the run page).
- **Filters** by type, compartment (public, or private with a named person), last touched (24 h,
  7 days, 30 days) and a title search; a **List** tab shows the same nodes as a sortable table.
- With an empty mind the page explains how it fills; with a core without the mind API it names
  the release it needs; without WebGL the List tab still works.

### Changed

- The copied contracts are now 2.12.0 (the read-only mind routes: graph now or at a past time,
  the event log, the live stream, node detail and thoughts). The supported range stays `^2.10.0`.
- The API proxy forwards the five mind routes; `GET /api/v1/mind/stream` is streamed unbuffered
  with `Last-Event-ID`, like the log tail.
- New build-time dependencies, bundled into the Mind page only (it loads when opened): `sigma`
  (WebGL graph rendering that stays smooth with thousands of nodes), `graphology` (the graph
  model sigma draws), `graphology-layout-forceatlas2` (the force layout, run in a same-origin
  worker) and `graphology-types` (its TypeScript types).

## [0.6.0] - 2026-12-20

Works with yuki-core 0.8.0 or later (contract `^2.10.0`); the promise list, closing and dropping
promises and the heartbeat balance warning need yuki-core 0.9.0 (contract 2.11.0) and are hidden
or explained on an older core.

### Added

- **Promises page** (sidebar: Promises): the open promises, oldest first, with who each was made
  to (or "nobody in particular"), what it is, when it was made, and badges for "waiting on
  someone", "due …" and "stale" (no progress for days). **Close (done)** and **Drop** ask root to
  close or archive a promise (no authenticator code: nothing is deleted and nothing restarts; the
  session, CSRF token and same-origin checks still apply; audited; one request per promise at a
  time). Drop asks to confirm on the page first. After root answered, the list is re-read and the
  outcome stays visible. With a core that does not list promises, the page says so.
- **Heartbeat balance warning**: when one kind of heartbeat (promise work, roaming, inner life or
  rest) took most of the last 24 hours, the Overview and Heartbeats pages say so (for example
  "Working on promises took 86% of the last 14 heartbeats in 24 h"), with a link to the Promises
  page when promises are the cause, and the top bar shows a small "heartbeats unbalanced" link.

### Changed

- The copied contracts are now 2.11.0 (open promises route, `promise_close` and `promise_drop`
  requests with their `unknown_promise` and `promise_failed` result codes, the heartbeat balance in
  the status). The supported range stays `^2.10.0`.

## [0.5.0] - 2026-12-19

Requires yuki-core 0.8.0 or later (contract `^2.10.0`: backups from the web).

### Added

- **Backup page** (sidebar: Backup): when the last backup ran (relative and absolute time), the
  local copy (database copy and export file count), the scheduled backup, repository check and
  restore test jobs with their last run and outcome, and a card per off-site target with its last
  snapshot (id, time, files) or error, its last repository check and its last restore test, each
  marked ok or failed ("never" when it has not run). Without targets the page says backups stay on
  the server only. **Back up now** asks root to start a backup (no authenticator code: a backup
  changes nothing that is live; the session, CSRF token and same-origin checks still apply; one at
  a time, audited). The request shows as started, refused (for example because a backup is
  already running) or failed; the page then re-reads the backup state every 10 seconds for up to
  15 minutes and shows "running…" until the new run appears. Restoring stays on the server on
  purpose. With a core that does not report backups, the page says so.

### Changed

- Built against yuki-core contract 2.10.0 (`yukiContract: ^2.10.0`); the copied contracts include
  the backup state route, the `backup_run` request and its `backup_failed` result code.

## [0.4.0] - 2026-12-19

Requires yuki-core 0.7.0 or later (contract `^2.9.0`: persona name and clean starts).

### Added

- **Clean start** tab on the Persona page: shows the persona's name and whether a clean start is
  active (and since when). Starting one explains first what happens (the old persona's own
  memories, unused share pool items and her notes folder are archived, never deleted; what she
  knows about people stays; her earlier messages then reach the model only as summaries; it can be
  reverted), then asks you to type the persona's name and an authenticator code. While one is
  active, **Revert** (authenticator code) brings the archived memories, share items and notes
  back; notes whose path is taken again stay in the archive and are listed. The result shows what
  was archived or restored. Both requests are audited, and the server checks the code and the
  parameters again before filing them for root.

### Changed

- The persona's name comes from the core: her messages in a run, the voicelab history lines and
  texts such as "restarts …" use the name the core reports (the title of `character.md`), with
  "Yuki" as the fallback. The overview shows the persona and its clean start.
- Built against yuki-core contract 2.9.0 (`yukiContract: ^2.9.0`); the copied contracts include
  the clean-start requests and results and the persona in the status.

## [0.3.0] - 2026-12-17

Requires yuki-core 0.5.0 or later (contract `^2.8.0`: voicelab requests).

### Added

- **Voicelab page** (sidebar: Voicelab): replay a day of your DM with Yuki through other model
  variants or edited copies of the persona files, then rank the replies blind. A new run takes a
  day and a from/to time, up to 6 variants from the server's list, 1–3 samples and a spend cap
  (default 2 USD, at most 20).
- **Estimate** before a run (no authenticator code; at most 6 per minute): turns, model calls,
  approximate cost, models without a known price, and a warning when it is above the cap.
- **Start run** with an authenticator code; refused while another run waits or runs. The progress
  survives a reload, and the Runs list shows status, span, variants, cost and how many situations
  are rated.
- **Blind rating** one situation at a time: the last lines before it, your turn, and the replies
  as A, B, … in the report's shuffled order; rank them by dragging, with arrow buttons or with
  Alt+↑/↓, add a note; what Yuki actually said stays folded until you open it. Rankings are kept
  in `web.db` and can be changed.
- **Results** once every situation is ranked: per variant the average rank, wins, average reply
  length and the share of replies that ask about you or open a new topic, plus each situation's
  ranking with the variants revealed, clearly marked as unblinded. Reports hold private DM content
  and are shown only to the signed-in owner; they never leave the server.
- **Change authenticator** on the Account page: confirm with your password and a current code (or
  a recovery code), scan the new secret and confirm it with a code from the new device. The old
  device and the old recovery codes stop working, new recovery codes are shown once (copy or
  download), and every other session is signed out. Both steps are audited.

### Changed

- Built against yuki-core contract 2.8.0 (`yukiContract: ^2.8.0`); the copied contracts include
  `voicelab-params` and `voicelab-variants`. The Requests lists show voicelab estimates and runs
  with their span, variants, estimate and cost.
- The persona editor's file list and text editor are shared with the voicelab's persona copies.
- Recovery codes can be downloaded as a text file, also at setup.

## [0.2.0] - 2026-12-15

Requires yuki-core 0.3.0 or later (contract `^2.7.0`) (the release list and update requests).

### Added

- **Update page** (sidebar: Update): the installed yuki-core and yuki-web versions, when the server
  last fetched the release list (and why the last fetch failed), **Check for updates**, and the
  releases newer than the installed one with their release notes, the yuki-web version each pins
  and whether it is installable.
- **Update to vX.Y.Z** with an authenticator code (or a recovery code): the web checks the tag
  against the server's list (unknown, not installable, not newer) and refuses while another update
  is waiting or running; root checks it again and runs the update, updating yuki-web to the pinned
  version too.
- Update progress that survives the restart: "running" with from → to, "the web is restarting…"
  while the connection is gone (it reconnects by itself), then the installer steps (✓/✗), the
  doctor summary and a prominent notice when the previous release was restored automatically.
  After a new login the page resumes the update it was following; a reload is offered when the web
  itself was updated.
- Release notes are rendered as Markdown safely: raw HTML stays text, images show their alt text,
  links only to http(s) URLs, opened without a referrer.
- The Requests lists show update and release-check requests with their tag and result; a
  `running` update gets no "processor not running" hint, and a hint about the installer unit after
  30 minutes.

### Changed

- Built against yuki-core contract 2.7.0 (`yukiContract: ^2.7.0`); the copied contracts include
  `update-params` and `releases`. The core's release version from its status is shown on the
  Update page.
- Refused update requests (bad tag, not in the list, not installable, not newer, busy) are in the
  audit on the Account page.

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

[Unreleased]: https://github.com/zsoltgombocz/yuki-web/compare/v0.31.0...HEAD
[0.31.0]: https://github.com/zsoltgombocz/yuki-web/compare/v0.30.1...v0.31.0
[0.30.1]: https://github.com/zsoltgombocz/yuki-web/compare/v0.30.0...v0.30.1
[0.30.0]: https://github.com/zsoltgombocz/yuki-web/compare/v0.29.0...v0.30.0
[0.29.0]: https://github.com/zsoltgombocz/yuki-web/compare/v0.28.0...v0.29.0
[0.28.0]: https://github.com/zsoltgombocz/yuki-web/compare/v0.27.0...v0.28.0
[0.27.0]: https://github.com/zsoltgombocz/yuki-web/compare/v0.26.0...v0.27.0
[0.26.0]: https://github.com/zsoltgombocz/yuki-web/compare/v0.25.0...v0.26.0
[0.25.0]: https://github.com/zsoltgombocz/yuki-web/compare/v0.24.0...v0.25.0
[0.24.0]: https://github.com/zsoltgombocz/yuki-web/compare/v0.23.0...v0.24.0
[0.23.0]: https://github.com/zsoltgombocz/yuki-web/compare/v0.22.1...v0.23.0
[0.22.1]: https://github.com/zsoltgombocz/yuki-web/compare/v0.22.0...v0.22.1
[0.22.0]: https://github.com/zsoltgombocz/yuki-web/compare/v0.21.2...v0.22.0
[0.21.2]: https://github.com/zsoltgombocz/yuki-web/compare/v0.21.1...v0.21.2
[0.21.1]: https://github.com/zsoltgombocz/yuki-web/compare/v0.21.0...v0.21.1
[0.21.0]: https://github.com/zsoltgombocz/yuki-web/compare/v0.20.0...v0.21.0
[0.20.0]: https://github.com/zsoltgombocz/yuki-web/compare/v0.19.2...v0.20.0
[0.19.2]: https://github.com/zsoltgombocz/yuki-web/compare/v0.19.1...v0.19.2
[0.19.1]: https://github.com/zsoltgombocz/yuki-web/compare/v0.19.0...v0.19.1
[0.19.0]: https://github.com/zsoltgombocz/yuki-web/compare/v0.18.0...v0.19.0
[0.18.0]: https://github.com/zsoltgombocz/yuki-web/compare/v0.17.0...v0.18.0
[0.17.0]: https://github.com/zsoltgombocz/yuki-web/compare/v0.16.0...v0.17.0
[0.16.0]: https://github.com/zsoltgombocz/yuki-web/compare/v0.15.0...v0.16.0
[0.15.0]: https://github.com/zsoltgombocz/yuki-web/compare/v0.14.0...v0.15.0
[0.14.0]: https://github.com/zsoltgombocz/yuki-web/compare/v0.13.0...v0.14.0
[0.13.0]: https://github.com/zsoltgombocz/yuki-web/compare/v0.12.0...v0.13.0
[0.12.0]: https://github.com/zsoltgombocz/yuki-web/compare/v0.11.0...v0.12.0
[0.11.0]: https://github.com/zsoltgombocz/yuki-web/compare/v0.10.2...v0.11.0
[0.10.2]: https://github.com/zsoltgombocz/yuki-web/compare/v0.10.1...v0.10.2
[0.10.1]: https://github.com/zsoltgombocz/yuki-web/compare/v0.10.0...v0.10.1
[0.10.0]: https://github.com/zsoltgombocz/yuki-web/compare/v0.9.0...v0.10.0
[0.9.0]: https://github.com/zsoltgombocz/yuki-web/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/zsoltgombocz/yuki-web/compare/v0.7.3...v0.8.0
[0.7.3]: https://github.com/zsoltgombocz/yuki-web/compare/v0.7.2...v0.7.3
[0.7.2]: https://github.com/zsoltgombocz/yuki-web/compare/v0.7.1...v0.7.2
[0.7.1]: https://github.com/zsoltgombocz/yuki-web/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/zsoltgombocz/yuki-web/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/zsoltgombocz/yuki-web/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/zsoltgombocz/yuki-web/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/zsoltgombocz/yuki-web/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/zsoltgombocz/yuki-web/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/zsoltgombocz/yuki-web/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/zsoltgombocz/yuki-web/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/zsoltgombocz/yuki-web/releases/tag/v0.1.0
