# Outreach autopilot — master file

Based on Kyrylo's Dribbble bid-bot prompt (Nov 2026), adapted to Gudrix:
instead of a rented server with Playwright, a Chrome extension runs in each
account's own Chrome profile, and the brain lives in the CRM (Vercel +
Supabase). Keep this file updated after every change.

## Architecture

```
Chrome profile (one per account)          Gudrix CRM (Vercel)                    Telegram
  extension/                                /api/outreach/ext/*  ←── token ──      bot (webhook)
   · alarm every minute                     src/lib/outreach/engine.ts             /api/outreach/telegram
   · board hourly ±12 min      ── jobs ──►    rules → scam memory → Claude score
   · inbox ~15 min             ◄─ action ─    → client name → Claude bid
   · queue every 2 min                         → validateBid (code) → queue (no approvals)
   · one pinned worker tab     ── result ─►  proposals (CRM list), follow-ups,
                                              replies → lead + push + Telegram
Supabase pg_cron every 15 min ──────────►  /api/cron/outreach: watchdog, digest,
                                              waiting jobs, follow-ups, Telegram queue
```

- The extension only reads pages and presses buttons. Every decision is on the server.
- Selectors live in `outreach_settings.selectors` (CRM → Автопілот → Налаштування);
  the extension pulls them on every heartbeat (5 min). A markup change is a CRM edit, not a reinstall.
- Each extension call also runs a throttled server pass (`tickIfIdle`, ≥2 min apart),
  so the autopilot moves even without pg_cron while any extension is alive.

## Bidding playbook (30.11.2026) — current

Letters follow `src/lib/outreach/playbook.ts` (Ivan's Gudrix Bidding Playbook): three moves (hook → 1–2 cases from the
client's industry with "Label: URL" → one diagnostic question), 70–130 words, signature "Ivan" + platform profile line,
hook type A–D never repeated twice in a row, no price / "concept" / contacts / exclamation marks, the only allowed figure
is Croudy (AI-04) +60%. The case library (33 Dribbble + 12 Behance, `supabase/outreach_playbook_cases.sql`) lives in
`outreach_cases`. Dribbble letters use only Dribbble cases and never mention Behance; Behance letters may use Behance
and Dribbble cases. Budget floor $1,000, Cost Estimate = the client's budget (never below the floor), one follow-up
after 2 days, never write to the same client twice. No close case → the three closest cases by task. Each sent letter records its case codes and hook type in the proposal notes.

## Rules (from Kyrylo's doc, as first implemented — superseded where the playbook differs)

- Filter (`filter.ts`): website / landing / redesign / web UI pass; logo, illustration, video,
  mobile app, copywriting fail unless the brief is clearly also a website; e-commerce
  storefronts, "no agencies", geo limits and stop topics always fail; budget floor
  `budget_floor_usd` (700); no budget → only when it looks like a real company.
- Scam memory: ≥60% overlap of significant words with a job marked 🚫 Скам.
- Claude: score with `OUTREACH_SCORE_MODEL` (default claude-haiku-4-5), bid / follow-up with
  `OUTREACH_BID_MODEL` (default claude-sonnet-5), fallback `OUTREACH_FALLBACK_MODEL`
  (default claude-opus-5). SDK retries 3×, then the next model; if all fail the job waits
  and retries with backoff for up to 72 h. Brief = data in tags.
  Client messages never go to Claude.
- Bid check (`validate.ts`): ≤75 words; "Hello <first name>!" (never "Hi" — Ivan's rule,
  Kyrylo's doc says Hi); links only from cases; at least 2 case links; exactly one proof line,
  verbatim; no price, contacts, messengers, call request, %, multipliers; ≤1 emoji; banned
  phrases; a platform name only if a used case mentions it. Fail → up to two more tries with
  the reasons, up to three rounds, then the brief is dropped with the reason in «Відсіяні».
- **No approvals (since 29.12.2026, Ivan's rule).** Every letter that passes the check goes out by
  itself on every account, follow-ups too. The only switches are the global `/auto on|off` (off =
  nothing is written or sent) and an account's pause. A letter waits by itself (`waiting`) when there is no
  room: daily limit, 2 per 45 min, credits, 3 failures in 24 h, account paused or offline. Until the
  platform has confirmed an account's first letter (`test_passed`), its letters go one at a time.
  The column `auto_send` is no longer used. A client already written to is skipped.
- Cases: Behance letters may link every active case (Behance and Dribbble); Dribbble letters only Dribbble shots.
- Buttons in the CRM («Надіслати поза чергою», «Переписати й надіслати», own text) are optional and skip the queue.
- Follow-ups: FU1 day 3 (≤70 words), FU2 day 7 (≤50, ends "Is this still open, or have you
  picked someone?"), FU3 day 14 (≤25, no links). Not if our last message is younger than
  48 h; 1 open per account, ≤5 a day; only for bids the system sent; a reply cancels them.
  Dribbble's contact-info warning is never confirmed.
- Replies: author from `--recipient` / `--sender`; a "reply" equal to our own bid /
  follow-up is ignored; a reply → CRM lead, push, Telegram with "don't open links/files".
- Stop events (verification, captcha, rate limit / 429, 405, logged out): only that
  account pauses. Rate limit resumes by itself after `rate_limit_pause_hours`; everything
  else waits for `/resume` after the admin fixes it by hand. Nothing is bypassed.
- Send success counts ONLY on "Intro message sent". An action taken and not reported for
  15 min is marked failed with "maybe sent — check", never retried automatically.
  A failure before the final button goes back to the queue (≤3 tries).
- Telegram delivery is take → send (no duplicate digests); the DB-down alarm and a failed
  cron pass go straight to Telegram.
- Watchdog: extension silent 30 min → alert once; board not read 90 min → alert every 3 h;
  digest every 6 h.

## Security

- `/api/outreach/ext/*`: per-account token (32 random bytes), only its sha256 stored;
  one-time pair codes valid 15 min; re-pairing revokes the old token.
- `/api/outreach/telegram`: Telegram's secret header + only `TELEGRAM_ADMIN_ID` users.
- `/api/outreach/admin`: NextAuth admin. `/api/cron/outreach`: `CRON_SECRET`.
- Autopilot tables: RLS on, no policies → service role only.
- The extension navigates only to dribbble.com / behance.net URLs; the worker tab leaving
  them is sent to about:blank with an urgent alert; popups opened from it are closed.

## Verified / not verified

Verified (29 Nov 2026):
- Migration runs twice cleanly on real Postgres (PGlite).
- Server end-to-end on real Postgres via a PostgREST emulator, fake Claude and fake
  Telegram: 56/56 checks (filter, scam, fallback model, cards, buttons, test send, auto
  criteria, repeat client, failed check → card, inbox match, reply → lead, follow-ups,
  stop events, stale action, reply-to-card text, commands, no duplicate notifications,
  cron auth).
- Bid / filter rules: 26/26 unit checks.
- The real extension in Chromium against SYNTHETIC pages built from Kyrylo's selectors:
  22/22 (pairing, board parse, form in a web component, "Intro message sent", inbox,
  thread, follow-up, Human Verification pause, off-site guard, no link from a brief opened).

NOT verified:
- Live Dribbble markup. The selectors come from Kyrylo's November notes; send snapshots of
  the board, the open proposal form, /messages and one thread (extension → «Зняти розмітку»)
  to check them.
- Behance: list, job page and sending work from extension 1.9.0 (`extension/behance.js`): all pages of the list,
  the job page before scoring, the letter through Apply → «Ask a question» → «Send Message»;
  the inbox is not read yet, so no replies or follow-ups there until a snapshot of it exists.
- Real Telegram and real Claude calls (shapes follow the docs and the existing code).

Not built (from the doc): daily reconciliation report, importing cases from profile shots
(cases are entered in the CRM), the "second account on the same job after 2 h" rule (here one
job gets one bid, from the account that saw it first), static proxies.

## Error log

- 29 Nov: manual "run" pressed while the extension was busy was dropped → now queued.
- 29 Nov: "Intro message sent" inside a shadow root was not read → deepText reads shadow children.
- 29 Nov: a reply reloads the thread → page.js is re-injected and the call retried.
