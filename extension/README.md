# Gudrix Outreach — Chrome extension

Reads the Dribbble board for the Gudrix CRM, sends bids and follow-ups the CRM
approved, reads replies. All decisions are made by the CRM; see
`docs/outreach-autopilot.md`.

## Install (once per account)

1. Chrome → profile menu → **Add** a separate profile for this account. Sign in to Dribbble there.
2. In that profile open `chrome://extensions`, turn on **Developer mode**, click
   **Load unpacked** and choose this `extension` folder.
3. Pin the extension (puzzle icon → pin).
4. CRM → Аутріч → Автопілот → Акаунти → **Код підключення** → paste the code in the extension.

## Several accounts (1.7+)

One account = one Chrome profile = one copy of the extension with its own pairing code.
Ten accounts are ten profiles (on one computer or several). Do not switch logins inside one
profile and do not log into the same Dribbble account in two profiles.

- In the CRM add every account (Аутріч → Автопілот → Акаунти → «Додати акаунт»), set
  **«Що подає»** (branding, websites, apps…; nothing ticked = any brief) and the daily cap.
- Every profile reads the board, but each brief gets exactly one account: the CRM picks a live
  account that does this kind of work and has the most room left today. A client who already
  got an intro from any of our accounts gets none from another.
- The extension reports which login it sees on the platform's pages. The first one is
  remembered; if the profile later shows another login, or the same login as another profile,
  that account pauses and Telegram says why. Fix the login, then CRM → Акаунти →
  **«Підтвердити новий вхід»**.
- Bids, follow-ups, replies and wins are stored with the account they belong to: the CRM and
  `/status` in Telegram show sends, replies, reply rate and wins per account.

## Keep it running 24/7

- The computer must not sleep (macOS: System Settings → Battery/Energy → prevent automatic sleeping;
  or run `caffeinate -dimsu` in Terminal). Chrome stays open.
- Chrome → Settings → System → **Continue running background apps when Google Chrome is closed**: on.
- Chrome → Settings → Performance → Memory Saver → **Always keep these sites active**: add
  `dribbble.com` and `behance.net`.
- Leave the pinned worker tab alone (if closed, it reopens by itself).

If Dribbble asks "are you human" or logs you out, the account pauses and Telegram says so.
Pass the check by hand in that profile, then send `/resume` to the bot.

## Snapshots

Button **«Зняти розмітку цієї сторінки»** saves the current Dribbble/Behance page (without scripts,
images and password fields) to Downloads — used to check selectors against live markup.
