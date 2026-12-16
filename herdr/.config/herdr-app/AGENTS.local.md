# Herdr config

Read these first. They are in `~/.config/herdr-app`:

- `AGENTS.md`: Herdr's manual (layouts, keys, settings, mods, the `herdr-app` and `hc` commands). Herdr rewrites it on every start.
- `herdr.d.ts` and `gpui-kit.d.ts`: the mod API. They win where the manual and the code disagree.

## Where the files live

- `~/.config/herdr-app` is a link to `~/dots/herdr/.config/herdr-app`. The `.gitignore` there lists the tracked files. All other files are Herdr's.
- Do not edit Herdr's own mods and layouts. Clone them (`mod.clone`, `layout.clone`).
- The `mh-*` mods are git only. `mh-ssh` (ssh passwords) and the board's Jira tab use `op` (1Password).
- Claude Code side: stow package `claude` in dots. `hooks/statusline.sh` sets the `claude.session`, `claude.cwd`, `claude.context` and `claude.context_size` labels and writes `~/.cache/herdr-claude/limits.json`. `hooks/herdr-activity.sh` keeps `claude.running`: the running subagents, background shells, monitors and workflow runs, which have no terminal of their own, as JSON `[{kind: "agent" | "shell" | "monitor" | "workflow", name, detail, file}]`, oldest first. A monitor (Claude Code's Monitor tool) shows with a clock and its time to its timeout (`until`, ms); a click follows its events (the task's `.output` file). The hook finds its shell among its `claude` process's children by the command's first line and lists it until that shell exits, the timeout passes or TaskStop; a WebSocket monitor, with no shell, until its timeout. It removes all these labels at SessionEnd. The sidebar lists them under the space's row (`runningRows` in `mods/mh-spaces/main.js`). A click shows the subagent's transcript or the shell's output, live, in a peek until it ends; Esc closes it (`mods/mh-spaces/follow.sh`); not on another machine's space. `claude.cwd` is the project folder. Workflows (Claude Code's Workflow tool) are below. `~/.claude/settings.json` (not in dots) runs both; `hooks/install.sh` adds them there. Test: `bash claude/.claude/hooks/herdr-activity.test.sh` (in dots).

## Look

Inspired by Pixel HQ (github.com/bnhan2710/pixel-hq), built by hand.

- Theme `themes/pixel-hq.json`: Catppuccin Mocha with Pixel HQ's window colors. The `layouts/mh.json` root sets it, JetBrains Mono for terminals and mods, and terminal padding 16 by 14.
- Cards: the root has padding 8 and gap 8. The sidebar, tab bar, side panel and git bar are rounded cards (radius 12). Panes use `corners` (12, outside `canvas`, on a `canvas` tab block) instead of `radius`, so full-screen programs fill the curve and `program_background` works. Files and Changes in the side panel are `bare`. The spacing dialog's defaults match (gap 8, padding 16 by 14).
- `mods/mh-spaces/pixel.js`, copied unchanged into each mh-* mod that uses it (mods can't import each other): `button()` (rounded 6, 1px frame, brighter when on) for buttons, toggles and tabs, `frame()` for inputs and cards, `chip()` for tinted pills, `mark()` for an agent's status (`px-spinner.svg` turning, `px-bang.svg`, `px-tick.svg`, nothing when idle), `WORDS` for status words (needs you, working, done, idle), `ink()` for text on a colored tile, `keyPanel()` for a dialog's `?` panel (keys and marks). Rows and small icon buttons are rounded 6; the sidebar's space rows and Jira cards are rounded 8. Section headers are in caps. The shown tab is a soft lavender pill (`#b4befe` tint, rounded 10) with a status dot (working and blocked pulse) and its close mark, as in Pixel HQ's preview; other tabs are plain.
- Tab bar overflow (`mh-tabs`, from Herdr's `sheet-tabs` in 0.1.21): no scrollbar. Tabs out of view, even partly, are counted in a `‹ N` / `N ›` pill (`button()`) on that side, with a fade at the strip's edge. A click (`mh-tabs.more`) opens `mh-tabs` itself as a popup (`props.hidden`, `renderMenu()`) listing them, with up/down and enter. `hidden()` adds `GAP` between the tab widths, so keep it equal to the strip's gap.
- Toasts (`mh-toast`): a framed card with no Herdr frame (`mod.json` overlay frame none). The title on the first line; a chip (`NEEDS YOU`, `DONE`, `ERR`, `WARN`, `OK`, `INFO`) with the space and branch, or the body, on the second. `ctrl-a N` (`mh-tabs.test-toast`) shows a sample, the next kind each time.
- Pane headers: `mods/mh-pane` (a clone of Herdr's `pane`), always shown, 36 px: program, folder (folder and branch in its tooltip), the pane's status chip. A zoomed tab shows the zoom icon and `+N` (hidden panes) after its name. The session title shows as a chip only in a split tab: the tab already shows it. On a full-screen program (btop, vim) the header takes the program's background (`program_background`) and black or white text (`programInk()`, from Herdr's `sheet-pane`), with no divider.
- Git bar: branch, diff, PRs, then `N unread` when there are unread spaces (`unreadLink()` in `bar.js`). The team and per-status counts were removed on 2026-12-08: the owner found them not interesting.
- Sidebar: no track line and no stops beside the rows (removed 2026-12-08: the owner found them space-wasting and unnecessary). Do not bring the line back. Each folder is a card (`group()` in `grouped()`, owner's choice 2026-12-14; before that each space was one): rounded 10, a faint tint of the folder's color (neutral in Other), a border in that color at 35%, the full color while it has the shown space. Its header and its spaces are bare rows in it; the shown space's row has the lighter fill. With no folders at all, each space with an agent is still a card of its own. A dimmer title marks a session that is idle, read and not shown.
- Sidebar: folders use Pixel HQ's line colors (`MARK` in `colors.js`). A folder header: its icon in the folder's color, its name as written (not caps), the number of spaces, the fold mark. No branch under it (removed 2026-12-11). A space's row is one line (`row()`): a server icon when it is on another machine (a monitor only on a card of its own, with no folders), the name, the unread dot, the links. With one agent the header is that agent's row: program icon (Herdr's program table), its title, age since its last state change (`age()` from `deck.js`), status (`statusOf()`: `mark()`, a ring when idle). With two or more, the header shows the space name and each agent gets a row under it (`agentRow()`), then the subagent and shell rows (blue spinner), on tree lines in the folder's color (`treeRow()`). Branch, recap, ports and per-status counts are only in the hover card.
- Sidebar: a space with no agent (owner's choice 2026-12-14) is a row like the others, last in its folder: the `TERMINALS` line and the plain card were removed the same day, the owner found they wasted space. Do not bring them back. It shows its terminal's program icon (the first pane that runs a program, else the first shell; `termOf` in `grouped()`) and no monitor icon (a server icon on another machine). While that program is not a shell, its command is the row's title (`mise run dev`: `commandOf()` in `title.js`, from `terminals()[i].foreground.argv`). Only the program and its first plain words, at most 4: it stops at the first option, assignment or URL, since those can hold tokens and passwords. A space someone named keeps its name and has the command on the right. At the prompt, a space with the same name as its folder shows the shell's name (`fish`), not the folder's name again. With names hidden (`ctrl-a h`) it is the program's name only. An SSH space's row has no machine icon (the section's header has the server icon) and no program icon or name (its terminal runs ssh through `env`). It starts with its connection: a green dot that breathes when connected, a still red ring when not. Connected means `ssh -S ~/.ssh/mh-<host>.sock -O check` answers, asked every 10 s with the port poll (`refreshPorts()`); it asks the local control master only, so a dead network shows as connected until ssh itself gives up. A host the poll has not asked about yet has no dot.
- Sidebar: the row under the pointer shows an `x` at its right end, in the status mark's place. A click closes the space as the menu's Close does: `space.close` with no `confirmed`, so Herdr asks first.
- No mark for a PR with new activity (the yellow square was removed 2026-12-11: the owner did not like it). Its tooltip still says "New activity".
- The footer's limits are 5-segment gauges. A tick on each marks how much of its window (5 h, 7 d) has passed, from `resets_at` in `limits.json`: lit segments past the tick mean the limit comes before the reset, and the tick turns red then. The tooltip says "heading for N%", a straight line from the use so far (`pace()` in `mods/mh-footer/report.js`). `mh-tabs` sets the Dock badge to the number of agents that need you.
- Folder and space colors: `MARK` (`colors.js`, an identical copy in each mod that needs it), 12 soft colors; new spaces get one of the first 6. Fixed colors: GitHub and Jira states are Catppuccin pairs `[Latte, Mocha]`, in the same `colors.js` (`jira.js` re-exports them for the mh-spaces files that import from it).

## Herdr updates

The owner wants this setup to adopt new Herdr features and stay current. After an update: read the new entries in `update-notes-cache.md`, compare `layouts/main.json` and each shipped mod named in an mh-* `mod.json` `cloned_from` (`mh-pane`'s source is `pane`) with its mh-* version, and propose what to adopt. Keep the Pixel HQ look. Check `herdr-app status` for errors. The last review covered 0.1.21.

## Where state lives

All `mh-state.json` keys, their shape and which Mac needs them: README.md in dots, "Herdr: this Mac's settings". Keep that list in step with `FILES` in `mods/mh-footer/settings.js`.

| What | Where | Writer |
|---|---|---|
| Spacing dialog settings | `mh-settings.json` (in dots) | `mods/mh-footer/settings.js`, synced with `shared()` |
| Space colors, folded folders, board repos (`mh-board`) | `mh-state.json` (this Mac, not in dots) | same file. `new-window.sh` makes it. |
| What the board last saw of each Jira issue (`url → { key, title, statusCategory }`), to name Jira links | `shared("jira.issues")` | `mods/mh-spaces/board.js` |
| The Jira site (`name.atlassian.net`), for Ctrl+hint on a Jira key in `ctrl-a f` | `shared("jira.site")`, set when the 1Password item is read | `readItem` in `mods/mh-spaces/jira-data.js` |
| Links added by hand | herdr-core doc `mh-links` | `mods/mh-spaces/docs.js`, `~/.claude/skills/herdr-link/herdr-link.mjs` |
| Which Claude session had which links | herdr-core doc `mh-tasks`, shared as `shared("tasks.sessions")` | mh-spaces (`history.mjs` reads the transcripts) |
| Watched PRs (`{ prs: { url: { seen?, snooze? } } }`) | herdr-core doc `mh-watch` on this Mac | `mods/mh-spaces/watch.js`. Other copies ask through `shared("watch.ask")`. |
| Space folders | herdr-core doc `mh-folders` | mh-spaces only. Other mods ask through `shared("space-folders.ask")`. |
| Session title | label `mh.description` | `herdr-title.sh` hook (Sonnet, after the first prompt, then every 5 or on a slash command; it keeps the name while the task is the same, and more of the same work is the same task; it sees the branch only when the session's own tool calls name it, since sessions share a checkout), or skills with `hc label` |
| SSH: 1Password reference, Claude's folder (`mh-ssh`) | `mh-state.json` | by hand, on the work Mac only |
| Jira board (`mh-jira`), lunch canteen (`mh-lunch`) | `mh-state.json` | by hand, on the work Mac only |
| Which space is an SSH space | label `mh.ssh=<host>` on its ssh terminal | `mods/mh-ssh` |
| Usage log (`mh-stats/YYYY-MM-DD.jsonl`, one file a day, this Mac, not in dots) | `~/.config/herdr-app/mh-stats` | `stats.js` in each mh-* mod, `mods/mh-tabs/usage.js` |

## Usage log

- For `/herdr-usage` (skill in dots, `claude/.claude/skills/herdr-usage`), which runs `node mods/mh-tabs/usage-report.mjs`.
- `mods/mh-tabs/stats.js`, copied unchanged into each mh-* mod like `pixel.js`: `track(f, via)` adds one line with `exec` and `>>`. `trackKey(area, e, typing)` logs a dialog key, but not moves and, while a field has the keyboard, not plain text. `trackSubmit(area, e)` logs an input's enter. Nothing is logged without a window (`herdr-app check`).
- A new feature gets a `track()` at its entry point: `<mod>.<area>.<what>`. A new dialog: `track(area, "open")` in `init` and `trackKey` first in its key handler.
- No mod sees Herdr's own keys, so `mods/mh-tabs/usage.js` compares `spaces()`, layout and the sidebar every 2 s and logs the commands that explain a change (`changes()` in `usage-data.js`). Not focus moves: mh-* keys and clicks cause most of them. New and closed spaces count only on this Mac: remote ones come and go with their connection. Only the main window logs them.
- Tips: once a day, after 10 min with the window active, an INFO toast for the first entry of `mods/mh-tabs/tips.json` with no use and no tip in 7 days (`WINDOW` in `usage-data.js`). Shown tips are in `localStorage` (`tips.shown`).
- `ctrl-a u` (palette: Usage) opens the key list (`mods/mh-help`) with `{ usage: true }`: each key with its uses in the last 7 days, read again every 2 s. Unused keys are dimmed, `n/a` is a key no mod sees, `~n` is counted from state changes. Keys pressed inside a dialog are sub-rows, with the tip text from `tips.json`. Clicks, drags and dialogs no key opens are under "Without a key". The view logs itself as `mh-usage`. `usage-data.js` is copied unchanged into mh-help for this.
- Test: `node mods/mh-tabs/usage-data.test.mjs`.

## Key list (`cmd-/`, `ctrl-a ?`)

`mods/mh-help` lists every binding in `keys.json` with words from its `DESCRIBE` table. When you add or change a key, give it a line there. A key without a line shows Herdr's text and "no description". Keys inside a dialog or list (board, tasks, sessions, preview, copy mode and the rest) are not in it: `?` in that dialog shows its keys and what its marks mean (`^/` in copy mode, where `?` searches; on a search field only while it is empty). The hint line shows the dialog's 1 to 4 most used keys, then `? keys · esc close`. When you add a key to a dialog, ask if it belongs there. `cmd-shift-/` is Herdr's raw list.

## Sidebar

One list: folders (projects), then spaces. A space is one session. Its row shows its name when someone renamed it, else its most urgent agent's `mh.description` label or title (`mods/mh-spaces/title.js`), and that agent's status. The folder `+` and `cmd-shift-c` start a space with `claude`. Each folder, Other and SSH list their spaces by recent activity: the newest `changed_at` of their tabs (an agent's state change), so there is no order by hand. `cmd-k` (`mh-sessions`) lists Spaces the same way and Open sessions by agent `seq`. `cmd-[` / `cmd-]` (`mh-tabs`) go through the agents of the spaces the sidebar shows, in its order. When the shown space closes, `mh-tabs` (`followClose()`) shows the one below it in the sidebar, or the one above when it was last, instead of Herdr's pick from its history. It empties the closed space's folder first (below it there, then above), and only then moves to the next folder; `mh-spaces` publishes each space's folder as `shared("spaces.groups")`.

## Deck (`cmd-shift-l`, DECK in the tab bar)

- A second layout, `layouts/mh-deck.json` ("Deck"): every agent as a card in four columns (NEEDS YOU, WORKING, DONE, IDLE), and under them the picked agent's terminal at full size (an agent block). `mh-tabs.layout` switches between `mh` and `mh-deck` only; Herdr's `layout.switch` would walk its own layouts too.
- `mods/mh-deck`: a click on a card runs `agent.focus` (the space and tab follow, so the tab bar and git bar do too); a double-click also goes back to `mh`. Blocked and done cards are oldest first, working and idle newest first (`deck.js`, test: `node mods/mh-deck/deck.test.mjs`). The sidebar's rail sets that order (`syncOrder()` in `mh-spaces/inbox.js`), so Herdr's `agent.next` / `agent.prev` walk the cards; `cmd-[` / `cmd-]` (`mh-tabs`) keep the sidebar's order in the deck.
- A card: a small square in the folder's color (the space's, outside a folder) filled with the status (blocked pulses), the session title, age since the last state change, the space, the branch, and the agent's first open PR with its CI mark.
- The layout keeps the `mh-spaces` sidebar as a rail (44 px) with the footer: another layout starts its mods fresh, and the sidebar copy is what publishes titles' git, PRs and folders (`shared("git.places")`, `shared("github")`, `shared("space-folders")`); the footer syncs `mh-state.json`. Do not remove them from it.
- No side panel there: the tab bar hides FILES, CHANGES and PR. Pane commands (split, zoom) fail while the agent block has the keyboard; `cmd-w` then closes the tab.

## Back and forward (`‹ ›` in the tab bar, `cmd-ctrl-,` / `cmd-ctrl-.`)

- `mh-tabs` keeps the last 50 spaces and tabs shown, in `localStorage` so a layout switch does not lose them (`mods/mh-tabs/nav.js`, test: `node --test mods/mh-tabs/nav.test.mjs`). Back shows the one before, forward undoes it; a new place drops what was forward. Entries whose space or tab is gone are skipped. A move is two commands (space, then tab), so what shows in between is not recorded (`pending`).
- The mouse's side buttons do the same, but only over the tab bar and the sidebar (the sidebar sends `mh-tabs.back-mouse`). A mod sees presses on its own elements only: over a terminal the side buttons go to the program in it. Herdr has no way around that.

## Unread (blue dot on a row, `N unread` in the git bar, `ctrl-a n`)

- A space is unread when one of its agents is `done` (Herdr: finished while you were not looking; looking at it makes it `idle`), or one of its terminals has the label `mh.unread` (the space menu's Mark unread writes the time; `hc label <t> mh.unread=1` works too). `mods/mh-spaces/unread.js`, test: `node --test mods/mh-spaces/unread.test.mjs`.
- The sidebar copy removes the label when its space becomes the shown one, so a mark on the shown space stays until you come back to it. The label is on the core terminal: it survives a restart and every window sees it.
- The sidebar publishes `shared("mh.unread")` (`[{ space, at, terminal, by }]`, the longest wait first). `mh-tabs.unread-next` and the git bar's `N unread` go to the first that is not shown.

## Hover card and recap (sidebar rows)

- Resting the pointer on a row for 400 ms shows a card beside the sidebar (`mods/mh-spaces/card.js`): title, folder, branch with ahead/behind, each link with its review word and CI, each agent with status, context fill, recap and its latest prompt, and what runs under it. The row's title and own-branch tooltips are gone: the card says it.
  - Its lines can be clicked: a link opens in the browser, an agent is shown, a subagent or shell is followed, a port opens in the browser (`press()` in `card.js`).
  - The card is a `Popup` with our own open state (`cardHover()` in `main.js`), not a `HoverCard`: it stays open while the pointer is on the row or on the card. Two traps, both seen on 2026-12-08: a `HoverCard` stays open over its whole wrapper, margins included, which covered the rows below; and a surface hung from the row itself blocks the rows under it, so the popup hangs from a 1 px point at the row's top right corner. Enter and leave events between two rows come in either order.
- The latest prompt is the last line of `~/.cache/herdr-claude/<terminal>.prompts` (kept by `herdr-title.sh`), read on hover, this computer only.
- Subagent lines (on the card's tree with their agent's program icon faded, shells with a terminal icon; RUNNING in the hover card): the name and the worktree come from Claude Code's own `agent-<id>.meta.json` beside the transcript (`description`, `worktreePath`; `mods/mh-spaces/subagents.js`, `refreshSubs()` every 4 s; the branch is asked of git only until the agent has named it, this computer only). The hook's `claude.running` name is the fallback (and all a remote machine has): the hook takes it from the same meta file when that exists as the agent starts, else from the tool call before the start, which can be another agent's when several of one type start together (seen 2026-12-08). A subagent in a worktree shows its branch once it has named it; Claude Code's own `worktree-agent-…` is not shown.
- Idle sessions are not folded: they stay in the list, dimmed (`calm` in `grouped()`). The `N idle sessions` fold was removed on 2026-12-09: the owner did not like it. Do not bring it back.
- A space's branch is in its hover card and the git bar, not in the list.
- At most three subagent/shell lines under a row, then `+N more` (a click shows all).
- Colours shared by mods are in `colors.js` (`MARK`, `markOf`, `fillOf`, the Catppuccin pairs, `pick`), an identical copy in each mod that needs it; `mods/mh-spaces/colors.test.mjs` fails when a copy differs.
- A click that runs an `mh-tabs` command runs it as `mh-tabs.<command>-click` (as the mouse buttons run `back-mouse`): the click logged itself, so the command loop does not log a key press. No declaration is needed for the suffixed name.
- Recap: in the hover card (and the UNREAD cards), under an agent that is not working, saying whose move it is. It is the agent's own report (`terminals()[i].report`: `{ msg, kind, state }`), which Claude Code sends with its status: "answer: Run the migration on prd? (Yes · No)" (kind `question`, shown as "asks: …"), "trust this folder" (kind `permission`, shown as "needs: …"), or what it did when it stopped. No hook and no model call. `recapOf()` in `mods/mh-spaces/title.js`; `mh-toast` has its own copy and shows it as the toast's second line. While an agent works its report is the current step, so the line is hidden.

## Port chips (sidebar rows)

- In the hover card, a chip per TCP port a program in one of the space's terminals listens on (`:5173`); a click opens `http://localhost:<port>`. This computer only.
- The sidebar copy runs `lsof -iTCP -sTCP:LISTEN -P -n -Fpn` and `ps -axo pid=,ppid=` every 10 s while the window shows, and keeps a port only when its process descends from a terminal's `pid` (`terminals()[i].pid`): the Mac's services and editors descend from none. Ports from 49152 up are left out: the system hands those out itself (Claude Code's own sockets, a browser's debug port). `mods/mh-spaces/ports.js`, test: `node --test mods/mh-spaces/ports.test.mjs`. 

## Quick terminal (``ctrl-` ``, Quick terminal in the `+` menu and the palette)

- `mh-tabs.quick` shows a shell over the layout (a kept window, key `quick`, 70% by 50%), started in the shown space's folder; the same key, or HIDE, hides it and the shell keeps running. END ends the shell.
- The shell is a core terminal started with `hc run --keep --label mh.quick=1` and no `herdr.space` label, so it is in no space, tab or sidebar. One per Mac: the next press finds the live one by its label, also after a restart, so it keeps the folder it was started in. `mods/mh-quick` is its title bar (what the window is dragged by) and sets `shared("quick.overlay")` while the window is open.
- It does not take the keyboard when it opens: click in it. Herdr 0.1.21 has no command that focuses a terminal in a window (`pane.focus {terminal}` answers "no such pane"). A layout switch closes it; the key brings it back.

## Reopen a closed tab (`cmd-shift-t`, Reopen closed tab in the `+` menu)

- `mh-tabs` notes every local tab every 2 s (`tabsOf()` in `mods/mh-tabs/closed.js`: space, name, folder, `claude.session`), because a tab closed by the menu or by its program ending is seen only after its labels are gone. A tab missing at the next pass goes on `shared("closed.tabs")` (the last 20, newest last); more than 3 gone at once is a machine dropping, not a close. Only the main window keeps the list.
- Reopen takes the newest: `tab.new` in its space with `claude --resume <id>` in the session's folder, or a shell in the folder when it had no Claude; a new space when its space is gone. Test: `node --test mods/mh-tabs/closed.test.mjs`.

## Hide names (`ctrl-a h`, palette: Hide names)

- For screen sharing. `shared("mh.hide")` on: folder, repo, space and branch names are drawn as fake ones ("quiet-heron") in the sidebar, hover card, git bar, pane header, toasts and deck; PR titles, PR badges on the git bar and deck, and the hover card's links and latest prompt are left out. A yellow `NAMES HIDDEN` chip shows in the tab bar while it is on; a click turns it off.
- `alias(name, on)` and `aliasPath(path, on)` in `alias.js`, copied unchanged into each mod that draws names (mh-spaces, mh-pane, mh-toast, mh-deck, mh-quick) like `pixel.js`. The same name always gets the same fake one. Test: `node --test mods/mh-spaces/alias.test.mjs`.
- Also while it is on: the WATCHING section is not drawn, PR badge tooltips say only the number and state, and the PR panel fakes the branch and base (its PR title stays).
- Not hidden: terminal text, session titles (`mh.description`), recap lines, tab names, and the dialogs (board, tasks, `cmd-k`, link dialog). A new place that draws a folder, repo or branch name must call `alias()`. `mods/mh-spaces/hide.test.mjs` enforces it for the chrome's files: a line that draws such a name without `alias()`/`aliasPath()` fails the tests unless it ends with `// shown: <reason>`. It reads lines, so it is a net, not a proof: a name put in a variable first and drawn on another line gets past it.

## Run button (`▶ DEV ▾` in the tab bar, `ctrl-a r`)

- Shows when `shared("mh-run")` (`mh-state.json`, by hand: `{ "<folder>": [{ name, argv }] }`) has commands for the focused pane's folder, in a local space; the deepest configured folder wins (`runsFor()` in `mods/mh-tabs/runs.js`, test beside it). `▶` runs the shown command with `pane.split {direction: "down", argv}`; `▾` steps to the next command (Herdr has no menu a mod can open from a button without an overlay). The pick is kept per space until the app restarts.

## Looks: layout options and the light theme

- `layouts/mh.json` declares `options` (Settings > Look, kept in `settings.json` under `layouts.mh`):
  - `pulse` (switch, on): a 2 px line that breathes on the focused pane's header while its agent works (`mh-pane`, `layoutOptions().pulse`).
  - `header` (choice, `always` / `hover`): `hover` patches the pane header's `reveal`, so it shows only while the pointer is on the pane.
- Both layouts have `"theme": { "light": "pixel-hq-light", "dark": "pixel-hq" }` and follow the system's appearance (or `appearance` in `settings.json`). `themes/pixel-hq-light.json` is Catppuccin Latte. A hard-coded colour needs a light and a dark value: `markOf(name, dark)` darkens the folder pastels on a light theme (in `colors.js`), the tab pill's lavender is `LAVENDER` there, and its hover is a `[Latte, Mocha]` pair in `mh-tabs`. Never add an inline copy of `MARK` or a pair to a mod: copy `colors.js` into it.
- To look at an option or the light theme without touching the main window: `new-window.sh`, then edit `~/.config/herdr-app-2/settings.json` (`"appearance": "light"`, `"layouts": { "mh": { "header": "hover" } }`) and `HERDR_APP_HOME=~/.config/herdr-app-2 herdr-app shot x.png`.
- In the rail, a space's number is in its status colour (working breathes, blocked blinks, done is green, idle is plain); no spinner there, the owner found it noisy (2026-12-08). A blocked one also carries a `!` after its number, so it is not told by colour alone.
- The rail's footer (44 px) shows one gauge, the 5-hour limit; a click on it opens Settings.
- `layouts/mh-glass.json` ("Glass" in Settings > Look) is a first cut, not polished: `mh.json` with `window_blur`, transparent `canvas`, translucent `chrome` and `background`, `terminal_opacity` 0.72, square panes and blocks, and a 10 px gap. Dark only (its colours are hex with alpha). `herdr-app shot` does not show the desktop behind the window, so judge it on the screen. It is a copy: a change to `mh.json`'s tree must be made here too.

## Inbox and agents list (sidebar)

The owner asked for these back on 2026-12-08; the session archive stays out.

- UNREAD (called NEEDS YOU until 2026-12-08; the deck keeps that name for its blocked column): pinned above the folder list, outside its scroll, a card per agent that waits on you: blocked ones, and the agent of each unread space (`needsYou()` in `mods/mh-spaces/unread.js`, tested). Not the agent in the focused pane. A card has the title, the recap line (else the space) and the age; a click goes to the agent. Not drawn when empty, in the rail, or in the agents list.
- `SPACES | AGENTS N` at the sidebar's top (`ctrl-a a`, `mh-tabs.agents`; `shared("sidebar.mode")`): AGENTS swaps the folder list for every agent under Needs you, Working, Done, Idle, the deck's columns (`mods/mh-spaces/deck.js` is a copy of `mods/mh-deck/deck.js`: keep them the same). The sidebar copy alone calls `setAgentOrder()` (`syncOrder()` in `inbox.js`): that order while the agents list or the deck layout shows, else the app's own order. With the agents list shown in `mh`, `cmd-]` and `cmd-[` run `agent.next` / `agent.prev` and so follow the list.
- Code: `mods/mh-spaces/inbox.js`.

## Watching (`w` or the pin on the board and in the PR panel, `ctrl-a w`)

- Add or stop with the mouse too: the pin (`watchButton()`) at the end of each board PR row and next to the PR panel's title, lit while watched.
- `mods/mh-spaces/watch.js`: a WATCHING section under the sidebar's list, outside its scroll, so it shows for every folder and space. Not in the rail. PRs only, added by hand. More than 8 rows scroll inside it. A click on the header folds it (kept in the mod's `localStorage`, `watch.folded`); folded, its chevron is yellow while a PR waits on you.
- Each row: state icon, number, title (without a `feat(x):` prefix), and whose move it is (`moveOf()` in `watch-data.js`, test: `node mods/mh-spaces/watch.test.mjs`). Your move is a chip, each with its own color and icon (`BADGE`): `CI` (red), `CHANGES` (orange, until you comment or push), `REPLY` (blue), `MERGE` (green: yours, approved, CI not running) or `REVIEW` (purple: you are asked by name; team requests do not count). Else dim: `in review`, `draft`, `queued`, `their move`, `not found` (GitHub gives nothing for the URL: stop watching it by hand). Your move comes first.
- `REPLY`: the newest comment, review or commit by another person is newer than your own last one and than your last click on the row. Bots never count (GraphQL `Bot` or a login ending in `[bot]`: Sonar, the Slack notice, Dependabot, Copilot). Not GitHub notifications: the owner can't keep up with them. A commit counts at its `committedDate` (GitHub gives no push time), so a rebase shows `REPLY` once. An approval is not news: `MERGE` shows it. A commit whose email is linked to no GitHub user counts as the PR author's.
- Click: the space that has the PR, else its preview; ⌘-click GitHub; both mark it seen. Right-click: snooze till the next 8:00, or stop watching. Merged and closed PRs leave the list and the `mh-watch` doc 24 h after `closedAt`.
- One GraphQL query for all watched PRs every 2 min while the window is active (`WATCH_FIELDS`). No toasts or nudges: decided against.

## SSH (`ctrl-a s`)

- `mods/mh-ssh` lists the hosts in `~/.ssh/config` and its `Include`s, globs too (`mods/mh-ssh/hosts.js`, test: `node mods/mh-ssh/hosts.test.mjs`). Enter opens a space named after the host with ssh in it. ⌘Enter also opens Claude on the right with a system prompt about the host; on a host that is already open it adds Claude to its space. With 10 hosts or fewer (`FEW`), all show before you type. In an SSH space the dialog starts with its host first and selected, so `ctrl-a s`, ⌘Enter adds Claude there.
- The ssh pane is the control master (`~/.ssh/mh-<host>.sock`). Claude runs commands through it with `ssh -S <sock> -o ProxyCommand=false`, so a closed connection fails at once and never starts a new login. Logout (ctrl-d, `exit`) or ctrl-c in the ssh pane closes the space. A lost connection (ssh exit 255) waits for Enter and connects again, so Claude keeps its session. Closing the space ends both.
- `mh-ssh` in `mh-state.json`, all optional: `op` (an `op://` reference, or a map from Host alias ending, e.g. `-ruter`, to reference with `"*"` for the rest: `askpass.sh` fills password prompts from it), `hostname` (only hosts whose HostName in `ssh -G` it covers, and with no ProxyJump and no ssh in ProxyCommand, get a password; without it, no host does; ending in a dot it is a network prefix, e.g. `10.0.0.`, else one exact HostName) and `folder` (where Claude starts, default `~`). Set only on the work Mac. At home, keys come from the 1Password ssh agent.
- A new host key: with `StrictHostKeyChecking ask`, `askpass.sh` fails the question, so run `ssh <host>` once by hand. With `accept-new` (set by some team ssh configs), ssh takes a new key without asking and then sends the password.
- Claude is told not to run `op` (`--disallowedTools "Bash(op *)"`). This is a soft guard: a full path or `sh -c` gets past it.
- An SSH space takes no branch PR: its Claude starts in `mh-ssh.folder`, a local checkout, but works on the host. That checkout's branch and PR are not its links, and it does not count as a space on that branch (`ssh` in `publish()` in `mods/mh-spaces/main.js`; `shared("github").ssh` lists these spaces, so the git bar, the PR panel and the PR button skip that PR too; the bar still shows the checkout's branch). Links by hand and from its own transcript still show.
- The sidebar pins these spaces in an SSH section under the list, above WATCHING and outside the list's scroll (owner's choice 2026-12-14); more than six scroll inside it. The section is one card in teal (`ansi6` in `MARK`) with its header inside; each space is a bare row in it, with no card of its own. No color per host: the owner found it not important (2026-12-14). On the rail they are in the list, after Other. Not shown in the agents list.

## PR badges

A link is a GitHub PR or issue, or, on the Mac with `mh-jira` (the work Mac), a Jira issue (`https://<site>.atlassian.net/browse/KEY-1`). Without `mh-jira` the link dialog and herdr-link take no Jira URL, and the `?` legend leaves Jira out. Its badge is the Jira mark (`jira.svg`, from Simple Icons), blue while open, purple when done. Its title and status come from the board's Jira tab, else the link dialog asks Jira once per Herdr run for those it shows (`fetchJiraItem` in `jira-data.js`). It comes from the board (`↵` on a card) or by hand (link dialog, herdr-link: any Jira URL that names an issue, such as a board URL with `?selectedIssue=`, is kept as its `/browse/` URL); not from transcripts. A session with a Jira link that opens a PR has both.

A badge on a space comes from a `pr-link` line in the session's transcript (Claude Code writes it when it opens a PR) or from herdr-link. A URL typed in a prompt reaches only the tasks list (`ctrl-a t`). Both need the `claude.session` label.

A space takes its git info from the folder of its first tab, or from that terminal's `claude.cwd` label when it has one (`claude --worktree` works there). Its folder, row title tooltip and `shared("git.spaces")` stay on that first tab, but git is also asked for each agent's folder and the focused terminal's (`placesOf()` in `main.js`). Each of those branches gets its PR (`gh.places`): the space shows its own and its agents' (not the focused terminal's), an agent only its own checkout's. Whether a space alone is on a branch counts those same places. Its tooltip adds `(worktree)` after a branch in a worktree. A space made in the wrong folder shows the wrong badges. A branch's PR shows only on a space that is alone on that repo and branch: spaces that share a checkout get it only through a transcript or herdr-link.

## Toasts

`mods/mh-toast` (layout `"toast"`) draws every notification. Herdr's agent toasts carry only "<program> needs you|finished" and "<space> / <tab>". The mod finds the agent from the click action (`agent.focus {terminal}`), else from that text when only one agent fits, and shows its `mh.description` or title, status, space and branch. Other toasts show a level chip (see Look).

## Git bar

The `git` block under the terminal is `mh-spaces` with props `{ bar: true }` (`mods/mh-spaces/bar.js`). It follows the focused terminal, not the space (a space can have tabs in other worktrees). The sidebar copy works out where each agent and the focused terminal work once per pass (`indexPlaces()` in `main.js`: `claude.cwd`, else the live folder) and publishes `shared("git.places")`: `terms` (terminal → place) and `places` (place → branch, ahead/behind, base; `null` when it is no repo). It keeps the git of the last 8 focused places (`RECENT`), so going back to a tab shows its branch at once. The bar reads that (`shownGit()`); with a mod pane focused, the space's `shared("git.spaces")`. It polls only the uncommitted changes itself, every 5 s. PRs: the place's branch PR (`shared("github").places`, minus hidden links), then those linked to the focused terminal's Claude, else the space's. Only the first has a title; up to 3 more as badges, the rest as `+N`. `spacePr()` (PR panel and button) also takes the focused terminal's branch PR first. The branch diff compares with the base of the branch's PR (stacked branches), else with `origin/HEAD`. A mod can not import from another mod's folder, so the bar lives in `mh-spaces` to reuse `badge()` from `github.js`.

## PR panel (PR in the tab bar, `ctrl-a p`)

- The side panel's `pr` block is `mh-spaces` with props `{ pr: true }` (`mods/mh-spaces/pr.js`). It shows the shown space's PR: the branch's PR, else the space's first open PR (`spacePr()` in `github.js`). On top, the PR's status: the review word (board.js `verdict()`, with `reviewsOf()` in `github.js`), the merge state (the preview's `MERGE` words and `mergeChip()`), branch → base and size. Under it, its CI checks. No description or comments: kept simple on purpose.
- Checks are grouped by workflow, the worst group first; status contexts (no workflow) are in OTHER. A group with a failed or running check starts open, the rest folded; a click on the header toggles it. In a name like `Code Scan / x` the caller job is dimmed. A click on a check opens its log.
- It asks GitHub every 30 s, only while the panel shows PR and the window is visible. Data and the query: `checks-data.js` (no Herdr imports; the preview uses it too). Test: `node mods/mh-spaces/checks.test.mjs`.
- Keyboard: `mh-spaces` is `focusable` (mod.json), so `alt-hjkl` reaches the panel; the sidebar and git bar copies pass the focus straight back (`pane.go` right, up). `ctrl-a p` sets `shared("pr.focus")` and the panel steps `pane.go` right until it has the keyboard (Herdr has no command to focus a block). In it: `j k` rows, `l h` open or fold a workflow or go in and out, `z`/`space` toggle, `↵` log, `o`/`^↵` the PR on GitHub, `f` FIX, `r` refresh, `?` keys, `esc` back to the terminal it came from (also when the panel hides while it has the keyboard). FIX goes to that terminal's Claude when it is one. The `panel` node's `focus` border shows when it has the keyboard.
- FIX on a failed check sends a prompt with `hc send` to the space's Claude: the focused one, else the one that changed last. It does not focus it. With no Claude in the space, FIX is dimmed. SENT stays until the check runs again.
- Without the panel: PR badges (sidebar, git bar, link dialog) show a CI mark (red cross, yellow dot, green tick) from the sidebar's GitHub poll (every 2 min, `statusCheckRollup.state` in `PR`). The PR button's icon takes the shown space's color from `shared("pr.ci")`, which the git bar sets; it takes the panel's own answer (`shared("pr.fresh")`) when that is newer.
- Not done: auto-fix, auto-merge, a toast on a failed check, a re-run button.

## Board (`ctrl-a T`)

Choices the owner made. Do not change them without a question.

- Repos: those found in the sidebar folders, but those in `mh-board.skip` (`owner/repo`, any case), plus `mh-board.repos`. `mh-board` is in `mh-state.json`, not in dots: this repo is public and the repo names are internal. A `git@<host>:owner/repo` remote counts as GitHub (ssh host aliases).
- Repos whose `owner/repo` name contains an entry of `mh-board.hide` are hidden.
- PRs are asked for in three separate `gh` calls. One combined query gives HTTP 502.
- The PR and issue tabs are grouped by repo. There are no status groups. A stacked PR (its base is the branch of another open PR in the repo) sits under its parent with an indent (`mods/mh-spaces/stack.js`, test: `node mods/mh-spaces/stack.test.mjs`). A stack is folded under its root by default (`foldStacks()`), which shows a gray `▸ N STACKED` chip in a fixed column after the title. While folded, the root's own columns speak for the PRs it hides: a red CI cross if any fails, the `↓` if any is behind, `YOUR REVIEW` if any asks yours; the tooltips name which PRs. On any PR of the stack `l`/`→` open it, `h`/`←` fold it, `z` or a click on the chip toggles it (elsewhere `h`/`l` jump between repos). An open stack keeps the columns, with its tree marks in the title column; the open ones are kept in localStorage (`prs.open`). A search shows every match.
- When GitHub says the owner's review is requested, the review chip reads `YOUR REVIEW` (yellow). Those PRs come first in their repo.
- Each PR row, left to right: `#number`, title, the `STACKED` chip column, comment count (GitHub `totalCommentsCount`), one dot in Claude's orange (`CLAUDE` in `jira.js`) when you have Claude sessions or links on the PR (its tooltip counts them), author, `+added -deleted`, age, the review word as a chip (`NEEDS REVIEW`, `IN REVIEW`, `APPROVED`, `CHANGES`, `DRAFT`, `QUEUED`; GitHub's `reviewDecision`, else the latest reviews; a change request shows unless GitHub says approved; `in review` when a person other than the author reviewed or commented, bots do not count), the `↓` column, and CI as a tick, cross or dot, its state in the tooltip.
- The title line is the tabs in a fixed order (Pull requests, Issues, Jira; the shown one highlighted), the refresh state and a hint line with the tab's main keys and `? keys`. `?` opens a panel over the board with every key and a legend of the marks (`helpPanel()`); `?` or esc closes it. A line under the list shows only when there is a note.
- `/` opens a search field under the title line. It filters the shown tab by ref, title, repo, author, branch, assignees and labels; every word must match. `↵` keeps the filter, `esc` clears it.
- Dependabot PRs are hidden each time the mod loads. `b`, or the `Dependabot hidden N` button on the title line, shows them until the next load.
- A board session on a PR branch moves the local branch to origin: fast-forward, or after a force-push a reset when the branch has no commits or changes of its own. Otherwise it stops with an error.
- A yellow `↓` in its own column before CI marks a PR with a checkout here that does not have the PR's newest commit (new commits or a force-push). A checkout is a worktree on the PR's branch, or a `review-<number>` folder as the `review-pr` skill makes. Only repos with a space or a sidebar folder are checked.
- Not tested: worktree recreate on resume.

## Jira tab on the board (work Mac only)

- Shows when `mh-jira` is in `mh-state.json`: `{ "account": "<1Password account URL>", "vault": "...", "item": "..." }`. The item has the fields `email`, `site`, `board` and `credential` (an Atlassian API token). Without `mh-jira` there is no Jira tab. `mh-jira.fields`: Jira fields set on each new issue (n), such as the team.
- One Jira board only. `mods/mh-spaces/jira-data.js` sends `GET` to `/rest/agile/1.0/board/<board>/configuration` and `/rest/software/1.0/board/<board>/issue` (the `/rest/agile/1.0` issue path is deprecated), `/rest/api/3/issue/<key>` for the preview (only on `space`), before `a` and for a linked issue's title in the link dialog (`fields=summary,status`, only for one the board has not shown this run) and `/rest/api/3/issue/<key>/transitions` (only on `s`). The writes are `POST /rest/api/3/issue/<key>/transitions` (only on `↵` in the `s` list), `PUT /rest/api/3/issue/<key>/assignee` (only on `a`) and the create dialog's calls (below). Never add other Jira calls without a question.
- Cards: open issues and those done in the last 14 days (`statusCategory != Done OR resolved >= -14d`), in the board's columns side by side, in Jira's rank order. Epics (`issuetype.hierarchyLevel` 1 and up, named `Epos` in Norwegian) are left out, as the web board leaves them out. Swimlanes are not shown: the public API does not return their queries.
- A card: title, parent (epic) tag, priority word, a red `blocked` tag when an open issue blocks it (`issuelinks`), type color, key (struck through when done), a Claude-orange dot when you have Claude sessions or links on it (as on PR rows, `yoursOf()`), assignee initials. The left edge has the priority color. A column header is red when it has more cards than the board's max.
- `h l` move between columns, `j k` between cards, `z` folds or opens a column (also a click on its header). Backlog and the columns in `mh-jira.folded` (a list of names) start folded; the choice is kept in the mod's `localStorage` (`jira.folded`), names in lower case and trimmed.
- `s` on a card or in its preview opens `mods/mh-spaces/status.js`: a dialog with the statuses Jira's workflow allows a move to, as colored chips (the current one is in the header, not in the list). It is its own dialog, so `esc` closes only it. `1`-`9` or `↵` makes a move and sets `shared("jira.moved")`: the board reloads the Jira tab and keeps the card selected, and the preview reloads. Jira's error shows in the dialog (a move with a required field, such as a resolution, fails).
- `y` on a card or in its preview copies the issue key; on a PR or issue row, or in its preview, the URL. `ctrl-a f` hints read only terminal text, never the board; they match Jira keys only where `mh-jira` is set (`needs` in `mods/mh-copy/patterns.json`).
- `a` on a card or in its preview assigns the issue to you, or unassigns it when it is yours (`toggleAssign()` in `board.js`). It reads the assignee first (`GET /rest/api/3/issue/<key>?fields=assignee`), as the board may be old. A teammate's issue is not changed: the note says whose it is, and a second `a` on it within 5 s takes it. Your account id comes from `GET /rest/api/3/myself`, once per Herdr run. It sets `shared("jira.moved")` with a note, so the board and the preview reload.
- `n` opens `mods/mh-spaces/create.js`: a new Task in the board's project (`location.key` of the board configuration). Title, description (plain text, made ADF by `textToAdf` in `jira.js`), assignee No one (first) or Me, and a column (the selected one first). `tab` moves between the fields, `h l` choose on the chip rows, `⌘↵` creates. Calls: `GET /rest/api/3/myself` (only for Me, once per Herdr run), `POST /rest/api/3/issue`, `GET /rest/api/3/issue/<key>?fields=status`, and a transition when that status is not in the column. After the create, an error is a note in the dialog, so a retry makes no second issue. The type is always `Task`, by name.
- `↵` on a card opens the tasks list for the issue (as on a PR): its sessions, and new ones in every repo of the sidebar's folders (type to filter). The worktree row makes branch `KEY-1-short-title` (`branchOf()` in `jira.js`) from `origin/HEAD` with no upstream, or uses it when it is there; the checkout row leaves the branch alone. The new session is linked to the issue. `^↵` opens the issue in Jira.
- `space` previews an issue in `preview.js`, laid out as Jira shows it: title on top, description, linked issues and comments on the left, fields on the right. On a linked issue `↵` previews it and `^O` goes back. The text is Jira's rich text (ADF) made markdown by `adfToMd` in `jira.js`. Attachments need a login, so they are a link to the issue.
- The token: one `op item get` per Herdr run, when the Jira tab first shows, and again after a 401 (a replaced token). Kept in memory only, sent with `fetch`, never in a process list. `op` needs `--account` (3 accounts: without it, op asks once per account) and `</dev/null` (op reads stdin when it is not a terminal, and `exec` never closes stdin, so op waits forever and Herdr freezes).
- No retries: a 429 says to press `r` later. The tab asks Jira only while it shows.
- Test: `node mods/mh-spaces/jira.test.mjs`.

## Preview (`space` on the board, `ctrl-space` in the tasks list)

- `mods/mh-spaces/preview.js`, an mh-spaces overlay `{ preview: url, behind?, back }`. `back` is the shared key it sets when it closes, so the list under it takes the keyboard back (`board.focus`, `tasks.focus`). The status dialog over a preview uses `preview.focus` the same way.
- Data: a Jira URL (`/browse/<key>`) goes to `fetchJiraPreview` in `jira-data.js`. Else one `gh` GraphQL query (`preview-data.js`). It shows reviews, failing and running checks, the description, comments, review bodies and unresolved review threads.
- Images: `curl` downloads them into `mh-cache/preview` in Herdr's folder (`image()` reads only there; git ignores it). Only GitHub hosts, and for Jira user pictures (board cards and preview) only Gravatar and Atlassian's public avatar host (`avatarOf` in `jira.js`). Pictures on the Jira site itself need a login: those users get initials. Files older than 30 days are deleted. Videos open in the browser.
- Herdr's `fs/promises` has no working `rename`: use `mv`.

## Claude Code workflows (sidebar)

- A run of Claude Code's Workflow tool is a two-line row under its space (owner's choice 2026-12-11: one line cut the name): the layers icon, the workflow's full name and a spinner; under it, dimmed, its phase and how many agents run (`Compose 3/3 · 3 agents`) and a fold arrow for its agents (folded by default). `runningRows()` returns `[row, height, tick]`; `treeRow()` takes the tick's place, so the tree line meets the first line. A click opens its progress in a peek (`follow.sh` on its `journal.jsonl`: the phases as ● done ◉ now ○ to come, each agent with its time and last tool call; `1`-`9` follows an agent's transcript, Esc goes back). The hover card lists it with its description, phases and agents. Code: `mods/mh-spaces/flows.js` (test: `node --test mods/mh-spaces/flows.test.mjs`), `runsOf()` and `runningRows()` in `main.js`.
- While a run is listed its space is not dimmed, and its idle Claude counts as working everywhere (`withFlows()` in `deck.js`, applied where each mod reads `agents()`: `view.agents` in mh-spaces): it waits on the run, not on you.
- Where it comes from (seen with Claude Code 2.1.346 on 2026-12-11): PostToolUse on `Workflow` gives `runId`, `workflowName`, `summary`, `transcriptDir`, `scriptPath`, `taskId`; the hook writes the `workflow` entry from it. A run's agents start with `agent_type` `workflow-subagent`, and their transcripts and `.meta.json` (`description`, `workflowPhase`) are in `<session>/subagents/workflows/<runId>/`, not `<session>/subagents/`. `journal.jsonl` there has `launched`, then `started` with `agentId`, `label`, `phase`, and `result` with `agentId` when an agent finishes; SubagentStop fires for a workflow agent too. A re-run with `scriptPath` gets a new `runId` but keeps the first run's script file, so the script is found through the entry, not the run id.
- How a run leaves the list: it finishes (Claude Code writes its result, JSON with `summary`, `result`, `totalTokens`, into the task's output file `/private/tmp/claude-<uid>/<project>/<session>/tasks/<taskId>.output`, empty until then; the hook's watcher checks every 3 s), `TaskStop` on its task (PostToolUse; a stopped run writes no end line, its output stays empty and no SubagentStop fires), 45 min with no write in its folder (stopped in `/workflows`, or Claude Code killed), or SessionEnd. The journal writes no line for the run's own end: its last line is the last agent's `result`.

## Workflows (`ctrl-a W`)

- `mods/mh-spaces/workflows.js`, an mh-spaces overlay `{ workflows: true }`: pick a repo (the shown space's first, then `boardRepos()`; any `owner/repo` typed by hand), then a workflow with `workflow_dispatch`, then its form as on github.com: "Use workflow from" (the repo's 100 newest branches, type to filter) and each input (text, number, checkbox, choice and environment chips), with its defaults.
- One GraphQL query per repo: default branch, branches, environments and the files in `.github/workflows` on HEAD. Plus `gh api .../actions/workflows` to leave out disabled ones. Nothing is cached: a new workflow shows at once.
- The YAML is read by macOS's own `/usr/bin/ruby` (Psych). `RUBY` in `dispatch.js` walks the node tree and keeps every value as text, as GitHub's YAML 1.2 does: plain `YAML.load` makes `on`, `yes` and `no` booleans and refuses dates. Test: `node mods/mh-spaces/dispatch.test.mjs`.
- Another branch: the form reads the workflow's inputs from that branch, as the web does, and keeps what was typed.
- Only `⌘↵` or the Run button runs it (`gh workflow run <file> -R <repo> --ref <branch> -f name=value` for every input). `↵`, `tab` and `↓↑` move between fields (`^J ^K` too, but not in a text field); `↵` stops at the last field and says `⌘↵` runs: there are prd deploys. A spinner shows while it loads or starts (`view.loading`, `view.busy`). After the run, `o` opens it on GitHub.
- Not done: tags as refs, run history, re-run.

## Lunch (`ctrl-a l`)

- `mods/mh-lunch`: this week's dishes in a canteen from `api.izy.as` (header `Building-Id`). The canteen is `mh-lunch` in `mh-state.json`: `{ "canteen": "<id>", "building": "<id>" }`, strings of digits, set by hand on the work Mac only. Without it (the home Mac) `ctrl-a l` and the palette entry close at once, and the key list leaves the key out. Without a `week` the API gives the current week. Today is a large card, past days are dimmed.
- Emojis come from a word list in `mods/mh-lunch/emoji.js`, in the order the words come in the dish name. A dish with no known word gets 🍽️. Test: `node mods/mh-lunch/emoji.test.mjs`.

## Decided against

- No `cmd-s` key, no tmux split, rename or layout keys.
- No session archive (in the sidebar or `cmd-k`).
- `review-pr` (a shared team skill) does not call herdr-link. A rule in `~/.claude/CLAUDE.md` does that. Both are on the work Mac only, not in dots.
- The worktree options stay (`alt-shift-c`, picker, board and tasks rows).
- No generated lunch images: Claude's SVG drawings looked bad, and the Gemini free tier allows 0 image requests.

## More windows

A second window closes with `cmd-q`.


`new-window.sh` (`cmd-shift-n`) makes `~/.config/herdr-app-2`, `-3` and so on, with this setup's files linked in. To ask one window: `HERDR_APP_HOME=~/.config/herdr-app-2 herdr-app status`.

## Working on mods

- Check: `herdr-app check mods/<mod>` after each change. It renders only the default state of a mod.
- Tests: `node --test mods/*/*.test.mjs`. Code a test needs lives in a file with no Herdr imports (`jira.js`, `stack.js`, `remote.js`, `title.js`, `mh-ssh/hosts.js`, `mh-footer/report.js`).
- Errors and focus: `herdr-app status`. Screenshot: `herdr-app shot <file>.png`. Labels: `hc get <terminal> --json`.
- Reload: Herdr does not always see an edit made through a link. Run `touch -h` on the link of the mod or of `keys.json` in `~/.config/herdr-app`.
- Layout: change it with `herdr-app do layout.set`.
- A `focusable` mod (mh-spaces) gets `<mod>.<command>` only in a copy that has the keyboard, so its keys go to `mh-tabs`, which hands them on with `shared("spaces.command")`.
- `tab` and `shift-tab` never reach `on_key_down`: the app binds them to focus movement. Bind them to an action of your own in a `key_context` (`cx.bind_keys` in `init`, `.key_context(...).on_action(...)` on the root), as the board and the spacing dialog do.
- `exec` never closes stdin: a program that reads stdin when it is not a terminal (`op`) waits forever. Run it as `sh -c '... </dev/null'`.
- Herdr adds `gpui-kit.d.ts` and `jsconfig.json` to mod folders. They are ignored by git.
- A background pass in mh-spaces (a poll or sync in `cx.spawn`) goes through `busy()` and `startPass()` in `mods/mh-spaces/pass.js`, not a bare busy flag: a pass that threw or that a reload stranded once left its flag set and stopped the link sync for 14 h (2026-12-15). Test: `node --test mods/mh-spaces/pass.test.mjs`.
- A popup grows with its content. A child with `flex_1().min_h(0)` gets 0 px in it, and an overlay `"height": 0` shows nothing.
