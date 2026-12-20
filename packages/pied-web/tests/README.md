# Validation

Run payload, syntax, reproducible-build and diagnostic tests:

```sh
python3 tools/verify.py
python3 -m unittest discover -s tests -p 'test_*.py'
```

The diagnostic tests simulate a preserved install, changed files, a new version, a disabled plugin and an app update overwriting just the core patch. They verify that inspection leaves files unchanged.

## Native checks

`./tools/test.sh` at the monorepo root runs `tests/*.php` and
`integrations/scheduler/tests/*.php` against `apps/nextsnapmail` (PHP 8.1+).
To run one alone from this directory:

```sh
NEXTSNAPMAIL_SOURCE=../../apps/nextsnapmail php tests/mailbox-operations.php
```

IMAP transport is mocked. The tests use the actual native IMAP parsing/classes and the plugin endpoint; they do not connect to a mailbox or delete mail.
The image endpoint checks use the native account-scoped file storage with temporary, fictional images.
They verify login/POST requirements, account isolation, format/size/path rejection and unchanged originals.

## Browser fixtures

```sh
python3 tools/serve-fixtures.py --upstream ../../apps/nextsnapmail
```

Open `http://127.0.0.1:8876/.local-work/images-native-preview.html`. The server binds only localhost and exposes curated fixture/plugin/theme paths and the upstream `app/` static files. Never point it at a production installation containing private data.

Fixtures run native Squire, HtmlEditor, ComposeAttachmentModel, Jua callbacks and message serialization. Their extracted methods are from SnappyMail 2.38.2. Transport and addresses are fictitious. If the upstream version changes, regenerate/review the extracted native code and test the new application too; serving newer static libraries alone is not sufficient.

Browser scripts use the dev-browser CLI's persistent `browser` API. Run these in order, using a standalone browser or an established browser connection:

```sh
dev-browser-agent --timeout 90 < tests/browser/test-squire-next.js
dev-browser-agent --timeout 60 < tests/browser/test-composer-images.js
dev-browser-agent --timeout 40 < tests/browser/test-image-edge-cases.js
dev-browser-agent --timeout 35 < tests/browser/image-toolbar-regression.js
dev-browser-agent --timeout 35 < tests/browser/image-markdown-regression.js
dev-browser-agent --timeout 30 < tests/browser/test-reader-copy-md.js
dev-browser-agent --timeout 30 < tests/browser/test-quote-readability.js
dev-browser-agent --timeout 40 < tests/browser/test-reader-addresses.js
dev-browser-agent --timeout 45 < tests/browser/test-reply-links.js
dev-browser-agent --timeout 30 < tests/browser/test-reader-tags.js
dev-browser-agent --timeout 60 < tests/browser/test-virtual-conversation.js
dev-browser-agent --timeout 45 < tests/browser/test-inline-reply.js
dev-browser-agent --timeout 30 < tests/browser/test-reply-priority.js
dev-browser-agent --timeout 30 < tests/browser/test-reader-signature-cleanup.js
dev-browser-agent --timeout 60 < tests/browser/test-nextcloud-images.js
dev-browser-agent --timeout 45 < tests/browser/test-mobile-reader.js
dev-browser-agent --timeout 60 < tests/browser/test-unread-drafts.js
dev-browser-agent --timeout 40 < tests/browser/test-list-metadata.js
dev-browser-agent --timeout 45 < tests/browser/test-list-toolbar.js
dev-browser-agent --timeout 25 < tests/browser/test-list-metadata-fallback.js
dev-browser-agent --timeout 45 < tests/browser/test-desktop-scan.js
dev-browser-agent --timeout 45 < tests/browser/test-mail-polish.js
dev-browser-agent --timeout 45 < tests/browser/test-composer-actions.js
dev-browser-agent --timeout 45 < tests/browser/test-compose-links.js
dev-browser-agent --timeout 45 < tests/browser/test-composer-recipients.js
dev-browser-agent --timeout 45 < tests/browser/test-composer-tabs.js
dev-browser-agent --timeout 45 < tests/browser/test-elevation.js
dev-browser-agent --timeout 75 < tests/browser/test-send-now.js
dev-browser-agent --timeout 45 < tests/browser/test-empty-state.js
dev-browser-agent --timeout 50 < tests/browser/test-native-controls.js
dev-browser-agent --timeout 60 < tests/browser/test-native-components.js
dev-browser-agent --timeout 50 < tests/browser/test-font-delivery.js
dev-browser-agent --timeout 45 < tests/browser/test-selection-mode.js
dev-browser-agent --timeout 40 < tests/browser/test-mobile-selection.js
dev-browser-agent --timeout 65 < tests/browser/test-mobile-trash.js
dev-browser-agent --timeout 55 < tests/browser/test-mobile-list-readability.js
dev-browser-agent --timeout 35 < tests/browser/test-conversation-toggle.js
dev-browser-agent --timeout 40 < tests/browser/test-unread-order.js
dev-browser-agent --timeout 90 < tests/browser/test-feed.js
dev-browser-agent --timeout 45 < tests/browser/test-folder-rail.js
dev-browser-agent --timeout 45 < tests/browser/test-left-panel-state.js
dev-browser-agent --timeout 60 < tests/browser/test-scheduled-send.js
dev-browser-agent --timeout 90 < tests/browser/test-reminders.js
dev-browser-agent --timeout 45 < tests/browser/test-app-shell.js
dev-browser-agent --timeout 45 < tests/browser/test-upstream-navigation.js
dev-browser-agent --timeout 60 < tests/browser/test-search-scope.js
dev-browser-agent --timeout 60 < tests/browser/test-list-density-performance.js
dev-browser-agent --timeout 60 < tests/browser/test-interface-comfort.js
dev-browser-agent --timeout 60 < tests/browser/test-refactoring-ui.js
dev-browser-agent --timeout 60 < tests/browser/test-refinements.js
dev-browser-agent --timeout 60 < tests/browser/test-mailbox-workspace.js
dev-browser-agent --timeout 120 < tests/browser/test-conversation-performance.js
```

The regression set contains 52 scripts (50 `test-*.js` suites and the two image toolbar/Markdown regressions). `test-search-scope.js` imports the current
native popup and covers the single scope, submit/cancel, native fast path, exact
account/subtree requests, pending-request sharing and theme restoration.
`test-list-density-performance.js` covers readable dates/type, long phone subjects,
native selection and bounds at 320–1536 px in both themes, one global request per
initial navigation and bounded grouping work with 500 fictional rows.
`test-mobile-list-readability.js` enables Chrome's actual coarse-pointer media
query and sends touch events through CDP. It covers full-width senders/subjects,
long dates, counts and attachments at 320–799 px, both pointer modes and themes,
800/1280 px touch panes, 200% text, swipe feedback, native flag dispatch,
reminder cancellation, refused Trash and the native-star fallback. Mail
transport remains fictional.
`test-mobile-trash.js` checks touch and swipe on a scrolled phone list, the
pending row's geometry, animated confirmed removal, refused moves, scrolling and
pagination after a debounced list replacement, the return from the native reader,
reduced motion and refreshes in the global Feed and workspace search. It uses a
fictional mailbox.
`test-mailbox-workspace.js`
exercises scoped server search, thread-safe quick actions, multi-page selection
and Undo with fictional data. `test-conversation-performance.js` is a synthetic
200-message comparison; `benchmark-live-feed.js` is a separate authenticated,
read-only production timing probe and must never log message or account content.

`test-squire-next.js` first proves that the optional bundle registers without replacing the
native default, then selects `Squire 2.4 (test)` through the native editor-name contract. It
covers `Ctrl+I`, partial and cross-paragraph blockquotes, the SnappyMail style adapter and a
representative HTML round trip. The selected setting affects newly created composers only.

The edge-case script continues on the image-check page created by the first script. Clipboard/file inputs are populated with generated image Files; OS dialogs and real mail transport are not tested. Cases cover compression, alpha/animation safeguards, resizing, undo, Markdown, serialization, upload replacement/failure/retry/removal and stale callbacks after changing draft.

The Nextcloud script uses `?nextcloud=1`, which loads the actual bundled WebDAV picker and
attachment command. Popup lifecycle and network are mocked. It verifies authenticated URL
construction, native selection/cancellation, inline compression, Nextcloud/restored attachments,
failure/retry, draft changes, HTML-only image paste and mixed-format selection feedback.

This curated harness accompanies the baseline's image/editor validation. It does not claim to cover every legacy customization or substitute for testing the upgraded application in an authenticated test mailbox.

The unread-draft fixture uses `?drafts=1&mode=list&side=1`, extracting the actual native
MessageCollectionModel, MessageModel, EmailModel and attachment models from the reference
engine. IMAP/network, popup opening and the HTML rendering helper are simulated. Cases cover
actual UNSEEN filtering, folder/UID collisions, native draft metadata, account races,
pagination, search exclusion, an in-flight compose-close refresh after successful send,
empty Inbox, retry, text escaping and mobile geometry.

The metadata script uses the actual native list click dispatcher with mocked flag updates
and conversation navigation. It checks pointer/keyboard actions, existing multi-selection
semantics, unread updates, language/theme restoration and responsive geometry.

The metadata fallback fixture loads the theme with no plugin or pw-theme class, then loads
the metadata script after the DOM exists without a view-model event. It checks base CSS,
followed rows, late binding, live counts and native stylesheet replacement.

`test-conversation-toggle.js` checks the actual bootstrap key, pressed styling and
opposite setting request in desktop/mobile and light/dark fictional list fixtures.
It also switches the list to Trash, where the control must disappear, and verifies
that both POST and cached GET list/reader requests have their thread parameters
removed while Inbox requests keep the saved preference.

`test-unread-order.js` keeps the account Feed's Conversation and mixed-order controls active together,
checks complete first-page unread merging and later-page deduplication, treats a conversation
with an unread member as its own group after visibly unread roots, verifies oldest-first
unread/read segmentation, moves a row
between those segments when its read state changes, and verifies true oldest-first Draft
pagination. It also covers the existing per-account read-transition setting, load/save calls,
Inbox/search scope, failure feedback and the mobile control group. The fixture uses fictional
rows and mocked preference/mail endpoints.

`test-feed.js` exercises the dedicated account and global Feeds. It proves that a single
account has no visible All accounts entry or global request, while multiple accounts default
to the labelled overview. It also covers the native Inbox request boundary, the four priority
groups, per-account display settings, hidden cross-account bulk controls, mobile containment and
the native switch-before-open path. Account-menu coverage keeps Sent across accounts, maps each
account's own Sent folder and removes the source account's message UID. All accounts and messages
are fictional and transport is mocked. `tests/feed.php` separately covers settings scopes, account isolation, row identity,
Drafts and Conversations without opening a mailbox.

`test-send-now.js` builds the outgoing notice from the markup `background-send.js`
ships, so a change to `render()` cannot leave it passing, and checks the Send now
control: its place beside Undo, its 44 px target and 20 px glyph, its accessible
name, the hidden state once the countdown ends, the resting and focused surfaces
and ring, non-text contrast, both controls free of the Nextcloud button border,
and the 390 px layout. It also drives `createSendDelay` with an injected clock to
confirm that a cancelled delay never sends and a completed one sends once. The
fixture root is pinned to `data-themes="light"`, so the dark pass compares the
glyph with the subject line's token rather than reading an absolute dark ratio.
It additionally drives the real background-send success path with a native-shaped
reply model: the source and its conversation row gain `\\answered`, the reader event
is account/folder/UID scoped, and no eager list reload erases that immediate state.
Transport remains mocked; no message is sent.

`tests/scheduled-send.php` covers the `PiedWebScheduledSend` endpoint and the header it
stamps, using the native message builder and header parser: the queue folder derived from the
account's own Drafts setting, the refusal to stamp anywhere else, unusable and out-of-range
times, the UTC form written into the message, the note left for the sender and its heartbeat,
the states read back from the folder, both cancel modes, and the refusal to cancel a message
the sender has claimed. `../integrations/scheduler/tests/sender.php` covers the server-side
pass with IMAP and SMTP simulated: claim before transaction, header surgery, recipients from
To/Cc/Bcc, the Sent copy, the reply flag, retry, abandonment after a day, a send that could
not be filed, and a server without custom keywords. Neither opens a mailbox or sends mail.

`test-scheduled-send.js` mounts the composer control on the engine's own `PopupsCompose`
header template, then checks its place beside Send, its accessible name, the panel it opens,
the times offered, the free field's lower bound, 44 px targets, the resting and focused
surfaces, the focus ring under the keyboard, Escape returning the focus, the UTC instant
handed over once, the refusal of a past time, the control hidden when the mailbox cannot keep
drafts, and the 390 px layout. The compose view model, the endpoint and the sender are
simulated; the message rows and reader bar of the queue folder have no fixture yet.

`tests/reminders.php`, `../integrations/scheduler/tests/reminders.php` and
`test-reminders.js` cover the timed-reminder path without opening a mailbox: IMAP keyword and
folder operations, safe rollback, due wake-up as unread, list/reader controls, thread-aware bulk
selection, worker errors, keyboard focus and responsive geometry. All message data is fictional
and browser transport is mocked.

`test-left-panel-state.js` uses `?panel=1`, the only fixture page that keeps a stored
sidebar choice. It checks the native default, storing a collapse and an expansion,
restoration after reload at the 72 px rail width, the mobile drawer left alone in both
directions, the return over the 800 px breakpoint and an application-driven expansion
that is neither stored nor undone.

`test-selection-mode.js` opens one fictional message before entering desktop selection.
It verifies that Ctrl/Cmd+click carries that active row into the checked group and adds the
clicked row, then covers further toggles, grouped commands, Done/Escape, touch hold, scroll
cancellation, native-control independence and the checkbox fallback. No mailbox is opened.

`test-mobile-selection.js` imports the current engine's read/unread methods and menu
fragments. It covers a contextmenu before the hold timer, pointer cancellation before
release, late contextmenu without double toggling, scroll cancellation, and selection
controls at 320/390 px. Collection and transport are fictional. These event-sequence
checks complement Chrome touch emulation; they are not a physical Android Firefox test.
Real Knockout foreach blocks also dispose list/group headings during refresh; these
checks prove that the relocated native menu keeps its bindings and still dispatches
read/unread after list, group and grouping-mode changes. They also verify date headings
are removed and restored when switching between native grouping and the flat list.

`test-reader-addresses.js` uses the reader fixture's native-shaped recipient rows,
expanded details table and a copy of the mailto interception that the native reader of
SnappyMail 2.38.2 performs. It checks the linked address lines, composing with and
without a display name, Ctrl+click and Ctrl+Enter copying without composing, Enter still
composing, the placement and clearing of the confirmation, the focus ring, the sender
line, a refused clipboard, theme exit and a 320 px reader. The clipboard is mocked; no
message is sent.

`test-virtual-conversation.js` opens the native reader fixture with fictional
received and Sent messages. It verifies retained selection, keyboard access to
the history, chronological cards, native card and latest-reply actions,
read-only requests, retry, account and search isolation, theme exit, mobile
geometry, native Close placement, excerpt stability, late image anchoring and
the successful-reply event. `test-conversation-performance.js` holds the lookup
past the CLS input grace period for a 200-message thread and mobile success and
failure. It requires a stable native body, zero unexpected shifts and a closed
history with no card nodes or preview requests.

`test-inline-reply.js` docks the native Reply and Reply all composer in a fictional
active conversation, then promotes that exact editor DOM to its modal form. It checks
recipient/editor visibility, the Expand control, locked duplicate compose actions,
content and caret preservation, Forward remaining modal, narrow geometry and safe
restoration when the Pied Web theme is left. No transport is opened and no mail is sent.

`test-reply-priority.js` switches the same reader between a fictional group message and a
direct message. It checks that the first/emphasized toolbar command and icon-labeled bottom
primary follow the actual recipient count, that the native Reply/Reply all/Forward commands
still run, and that the 390 px controls retain their touch targets without overflow.

`test-quote-readability.js` covers the strict Outlook desktop and web header shapes that
carry earlier messages without a blockquote. It checks native disclosure structure,
manual state, the collapse preference, theme restoration, a ruled-note false positive and
the guard that keeps a whole message visible when its Outlook-shaped header comes first. It
also checks the Outlook forwarding shape with a broad `dir="ltr"` wrapper and a ruled inner
header, where the current note stays visible and only the forwarded message is folded,
using fictional content only.

`test-native-components.js` uses native templates and the engine's exported
binding-accessor API with fictional accounts and no remote transport. It checks
names, focus contrast, borders, internal overflow, late mounting, save feedback,
keyboard edit/confirmation and Alt+Arrow order. Phone widths are simulated;
coarse-pointer hardware and cryptographic/provider submissions remain separate.
