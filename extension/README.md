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
