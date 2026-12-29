# Opening the mailbox

## Why

Until 1.10.46.6, opening mail was a strictly sequential chain: page, AppData, libraries,
application, plugins, folders, then messages. Fifteen PHP requests ran before the screen
settled. Each one boots Nextcloud, and several log in to IMAP. On the shared host the same
request takes 75 ms or 950 ms, so the slowest links added up. The median before the first
message was 2.5 s, with peaks at 4 s.

## How it works

1. **The page carries its data.** `ServiceActions::startupData()` prints AppData, the
   accounts and the identities as JSON (`#rl-startup-data`). `FilterAppDataPluginSection`
   adds the Feed, unread order and folder order preferences under
   `Plugins['pied-web-ux'].startup`. `PiedWebUx.takeStartup(name)` gives each one once:
   later reads go to the server. A logged-out page carries nothing, and `boot.js` then
   requests AppData as before.
2. **The mailbox runs before Nextcloud's own scripts.** The page prints the theme and the
   three scripts as parser-blocking elements after `boot.js`, then calls `rl.open()`. The
   browser downloads them in parallel and runs them in order. Nextcloud's scripts are
   deferred: they start when the parser ends and block painting for 250 to 500 ms. The
   theme is a versioned stylesheet that stays in the browser cache; `themeCssHash()`
   changes with the plugins and with the theme file.
3. **One early request.** `boot.js` sends the `Batch` action (`Folders` and `MessageList`
   only) while the scripts load. The plan of what to send is learned from the previous
   visit and kept per account and per address in `localStorage`.
4. **Snapshots.** The last answers of the planned requests are kept in IndexedDB. The
   application paints them, then applies the server's answer. Identical rows are left in
   place, with their selection and scroll position.
5. **One painted frame.** When the previous visit left a plan, `holdParser()` writes a tiny
   uncached script (`static/js/hold.js`) that asks for another one until the snapshots are
   painted, for 600 ms at most. The network round trips matter: `blob:` scripts load so
   fast that the browser never paints between them.
6. **The rest waits.** OpenPGP and S/MIME keys load on the first opened message, the first
   popup or once idle. Unread counts of other accounts follow the first screen.

## Rules

- A snapshot is never authoritative. It does not update folder state, notify, or count as
  an answer: a failed request keeps the rows and shows the error.
- Snapshots are encrypted with AES-GCM. The key derives from a server secret and reaches
  only an authenticated page. It must never be stored in the browser.
- A snapshot is bound to its account, request parameters and release, and expires after
  seven days. `rl.startup.clear()` erases everything on logout.
- Between `rl.open()` and the first rows, use no timer and no rate-limited observable:
  each one hands the browser back to Nextcloud's scripts. The first screen and the first
  list therefore skip them (`screenOnRoute()`, `debounceList()`).
- `window.OC` does not exist yet when the mailbox opens. Read it on use, never on mount.
- `Batch` accepts read actions only. Do not add a write action to it.
- A plugin declares its own Inbox requests with `rl.startup.remember(group, requests)`.

## Checks

`tests/startup.php` and `tests/startup.mjs` of the application cover the page data, the
batch, the plan and the snapshots. `tests/browser/test-feed.js` covers the preferences and
the parallel accounts.
