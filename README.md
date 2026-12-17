# Fantasy Draft Bot

A Discord bot that runs a **fantasy sports draft** in a text channel. Built for leagues with about **32 teams** and a large player pool (~**7,000** players with Fantrax IDs).

It supports:

- Snake or linear draft order
- Starting mid-draft (e.g. round 32+)
- A pick timer, skipped picks, and catch-up
- Searching / drafting players with `/draft-player`
- Per-team pick queues with optional autodraft (`/draft-queue`)
- Reading picks posted as: `32.5 John Doe LW, ANA`

---

## Running on Oracle Cloud (recommended if your home PC blocks Discord)

See **[deploy/ORACLE.md](deploy/ORACLE.md)** for Always Free VM setup: create instance, install Node, systemd, and upload player CSV.

## Sleep hours (overnight timer pause)

Admins can pause the **pick countdown** overnight while still allowing picks:

```text
/draft-sleep set start:22:00 end:08:00 timezone:America/Los_Angeles enabled:True
/draft-sleep status
/draft-sleep disable
```

- Times are **24-hour `HH:MM`** in the given **IANA timezone** (shown in status/announcements)
- Windows may cross midnight (e.g. 22:00 → 08:00)
- Remaining time on the clock is preserved and resumes when sleep ends
- Manual `/draft-pause` is separate (pauses the whole draft clock intentionally)

## Command channel lock

Once `/draft-setup channel:#draft` is set, **all draft slash commands** (except `/draft-setup` itself) only work in that channel. Elsewhere you get an ephemeral reminder pointing at the draft channel. Typed pick messages were already limited to that channel.

## Pick queues & autodraft

Any team owner can build a personal **pick queue** (max 25). Queues are **per fantasy team** and only editable by that team's owners.

```text
/draft-queue add player:mcdavid
/draft-queue show
/draft-queue move from:3 to:1
/draft-queue remove position:2
/draft-queue clear
/draft-queue autodraft enabled:True
```

- If you own more than one team, pass `for_team` (autocomplete). Draft **admins** can pass `for_team` for **any** team on `/nhl-add` and `/ahl-add` (bid/add is credited to that team’s owner).
- With **autodraft ON**, when your team comes on the clock the bot submits the first **still-available** queued player, posts `Autodrafted …`, and advances. Taken/missing names are dropped from the queue automatically.
- Autodraft does **not** claim open skips — only the on-clock slot.
- Autodraft still fires during sleep hours (draft keeps moving for queued teams).
- Manage replies are ephemeral; successful autodrafts are public in the draft channel.

## Skip accel (inactive teams)

Enabled by default. When a team comes **on the clock** (after autodraft has a chance):

- **Autodraft first** if that team has autodraft on and an available queued player — full pick, no shortcut.
- **1 existing open skip** → clock is **1/4** of `/draft-setup seconds_per_pick` (1h → 15m).
- **2+ existing open skips** → that pick is skipped immediately and the draft moves on.
- Catch-up is unchanged: they can still fill any open skip later.

Toggle: `/draft-skip-accel enable` / `disable` / `status`, or `/draft-setup skip_accel:False`.

## Make-up window (after the last round)

When the last regular slot is done and open skips remain, the draft enters a **make-up window** instead of ending (default **48h**, `/draft-setup makeup_hours`, `0` = end immediately).

- Opening post lists **every** team with open skips (split across messages, never truncated) and pings their owners.
- Every hour the bot reposts the full list with time left (names shown, no pings). Reminders that land in sleep hours are skipped; the deadline keeps counting.
- Owners fill skips with `/draft-player` (oldest skip first); admins can use `/draft-for-team`.
- The window closes when all skips are filled, at the deadline, or via `/draft-end` / `/draft-makeup end`. Unfilled skips are listed when it closes.
- `/draft-makeup status` shows the full list privately; `/draft-makeup start hours:N` opens a window on a draft that already ended.
- Changing `makeup_hours` during a window moves its deadline (measured from when it opened). The timer survives restarts.

## Fantrax roster check

Admins can compare Discord picks to live Fantrax team rosters (read-only API). Matching uses **fantraxId** (sheet `i…` prefix is normalized). Team names treat **Canadians** and **Canadiens** as the same spelling.

```text
/draft-fantrax check
/draft-fantrax status
/draft-fantrax test
```

- **Pending** — Discord pick not on any Fantrax roster yet
- **Wrong team** — on a Fantrax roster, but not the Discord fantasy team

Set `FANTRAX_LEAGUE_ID` and `FANTRAX_API_KEY` in the host `.env`.
Fantrax now requires an approved key for its official API, including roster and player
lookups used by drops, adds, callups, roster checks, and lineup activity. Request a
**single-league key** at [Fantrax Developer](https://www.fantrax.com/developer); Fantrax
reviews requests and emails approved keys. The league-support bot use case needs only
a single-league key, which also permits player-ID lookups.

Keys are sent in JSON POST bodies to Fantrax and must never be placed in command
arguments, URLs, Discord messages, or committed files. Missing or rejected keys stop
roster commands safely before any Discord transaction is created. After configuring
the key in the server's ignored `.env`, restart the bot and verify read-only roster and
player-directory refreshes before retrying failed commands. Failed commands are not
automatically replayed.

Debug actions are appended to `data/audit.jsonl` on the host (picks, skips, queue edits, autodraft attempts). Every queue mutation includes `before`/`after` snapshots (add/remove/move/clear, purge-on-draft, peek/startup prune of taken/missing ids). Failed FA commands log **`txn.fail`** with user id, command name, `failureKind` (`validation`, `discord_missing_access`, `discord_missing_permissions`, `error`), serialized Discord error codes, and the exact ephemeral text shown to the user.

## Adds and drops (practice mode)

```text
/nhl-add player:<autocomplete> salary:900k [for_team]
/ahl-add player:<autocomplete> [for_team]
/drop-player player:<your roster> [for_team]
```

Anyone on a draft team can run `/nhl-add`, `/ahl-add`, and `/drop-player` from **any channel**; threads are created in `#nhl-adds`, `#ahl-adds`, and `#drops` respectively. Thread titles look like `Joe Smith RW, ANA`; the bot posts and tags the user and team. Set `transactions.mode` to `practice` to restrict commands and threads to `#draft-practice` with `[NHL]` / `[AHL]` / `[DROP]` title prefixes.

- **NHL adds** — unrostered players who are not minors-eligible (players missing from `data/minors-status.csv` count as NHL; this mirrors your green-M list, not raw NHL GP). Minimum bid **850k**, **25k** increments, each raise must be at least **+100k** over the current high. Bids are salary only (no years during the auction). Active auctions show in autocomplete with 🔨 (even before you type two letters). Re-running `/nhl-add` posts in the existing thread. GMs can bid in the thread with `950k (Team Name)` (team optional if you own one team); the bot **removes** the raw message and posts the official bid line. **24 hours** after the last valid bid the bot @mentions the winner (`auctionHours`; optional `auctionMinutes` overrides for testing) and asks them to reply with contract length (`3` or `3 years`, 1–6); the bot removes the raw reply and posts the official confirmation (same as in-thread bids). Editing a bid message makes that user ineligible to win. When an auction closes, the bot restricts the thread so **only the winner** can post (contract years). After they reply, the thread is **locked** for everyone; the commish adds the player in Fantrax and **archives** the thread. The bot needs **Manage Threads** and **Manage Messages** on `#nhl-adds` (and practice channel if used). Public threads inherit channel permissions (Discord does not allow per-thread overwrites); non-winner posts during contract years are removed by the bot. The bot adds `transactions.commishUserIds` to each new thread’s member list. **GMs need View Channel and Send Messages in Threads** on `#nhl-adds`, `#ahl-adds`, and `#drops` or Discord will show **Missing Access** on thread links.
- **Linked drops** — `/nhl-add` and `/ahl-add` take an optional `drop:` (your roster). On `/ahl-add` the drop thread is filed right away; on `/nhl-add` it is saved and filed only if you win. You can also link later with `/drop-player player:<who> for_add:<add>` (open NHL auctions, NHL auctions you won until the commish archives the thread, your AHL claims until the commish locks the thread). Linked threads post a link to each other. Players with a drop filed in the last 7 days that are still in Fantrax don't count toward a full roster and show as "drop pending" in `/my-roster`. A bad `drop:` never blocks the add; the reply says why the drop wasn't filed. If your roster is full (`proRosterMax` 23 Active + Reserve, `minorsRosterMax` 30 Minors slot) and you didn't pick a drop, the add still goes through and the private reply tells you how to link one; an NHL winner with a full roster and no linked drop is told the same in the **Auction closed** post.
- **Player input recovery** — if a typed player name is ambiguous, the private reply lists matching players with copyable commands containing their Fantrax IDs. A full `Name POS, TEAM` label narrows the suggestions. Retry commands keep the selected team and other options. If an add posts but its optional drop cannot be resolved, the suggested `/drop-player ... for_add:...` command links the drop without repeating the add or bid. Unknown names get the ID-based command format and a prompt to check the spelling.
- **My roster** — `/my-roster [for_team]` privately shows your Fantrax roster as an NHL list (Active, Reserve, IR tagged) and a minors list, then salary cap (Fantrax's used / cap / space — minors-slot players excluded, dead cap included and listed), ending with `NHL Spots: X open · AHL Spots: Y open`. Dead cap is whatever the commish entered in Fantrax; the bot does not track it.
- **Minors callups** — `/minors-callup` lists only players on your Fantrax roster with a **Minors** contract and opens a thread in **#minors-callups** (`callupsChannelId`) noting the automatic **First** contract (6-year rookie deal, 850k this season). Callups are permanent; the commish moves the player in Fantrax and locks the thread.
- **AHL adds** — unrostered green-M players with NHL contract history (`draftFromRound` 24, same pool as the draft). First-come thread only. Your team cannot `/ahl-add` a player you dropped in the last **48 hours** (other teams can).
- **Drops** — autocomplete shows your Fantrax roster with contract, e.g. `Joe Smith RW, ANA — 4 years @ 3m`. Rookie contracts fall back to First 850k / Second 1.1m / Third 1.5m / RFA 1 3m / RFA 2 6m / RFA 3 9m when Fantrax has no salary.

Candidate lists refresh hourly from Fantrax; rosters are re-checked (60s cache) on every submit. Threads are tracked in `data/transactions.json`; deleting an open auction thread, an auction closing with no winner, or `/drop-player` retires the player's old row to `data/transactions-history.jsonl` so they can be auctioned or claimed again; drops for the 48h rule in `data/transaction-drops.json`. Config under `transactions` in `data/config.json`: `mode`, channel ids, `minBid`, `bidIncrement`, `minRaise`, `auctionHours`, `dropCooldownHours`, `commishUserIds` (Discord user IDs the bot adds to every **new** NHL/AHL/drop thread with view/post/manage-thread access, and whose in-thread NHL messages are not treated as bids), and optional `enforceFaWindow` with `faOpensAt` / `faClosesAt` (ISO timestamps, Eastern deadline for Week 20 when you set it). Refresh `data/minors-status.csv` from fantasyhockey when eligibility changes.

## Pick-clock warnings

Admins can re-announce who’s up as time runs out (any number of thresholds):

```text
/draft-warnings add seconds:60
/draft-warnings add seconds:30
/draft-warnings list
/draft-warnings remove seconds:30
/draft-warnings clear
```

Each warning must be **less than** `/draft-setup` `seconds_per_pick`. When the clock hits that many seconds remaining, the bot re-posts the on-clock ping + embed.

## Draft teams (names + co-owners)

Team count is **not** fixed at 32 anymore.

```text
/draft-setup allow_duplicate_owners:True team_count:4
/draft-order size count:4
/draft-order edit slot:1 team_name:Thunder owners:@alice @bob
/draft-order edit slot:2 team_name:Lightning owners:@carol
/draft-order show
```

- **`allow_duplicate_owners`** — same Discord user can own multiple slots (useful for solo testing)
- **Co-owners** — any listed owner can pick when that team is on the clock (or claim that team’s skips)
- **CSV import** (`/draft-order set` attachment):

```csv
teamName,ownerDiscordIds
Thunder,111111111111111111;222222222222222222
Lightning,333333333333333333
```

Or one owner per row with a shared team name/slot:

```csv
slot,teamName,discordUserId
1,Thunder,111111111111111111
1,Thunder,222222222222222222
2,Lightning,333333333333333333
```

Resize only works when the draft is **not** running (`/draft-end` first if needed).

## Absolute beginner guide: run this from scratch

Follow these sections **in order**. You only need to do the Discord Developer Portal steps once.

### 0) What you need on your computer

1. **Node.js 18 or newer**
   - Check: open Terminal and run:
     ```bash
     node -v
     ```
   - If that fails or shows a version below 18, install from [https://nodejs.org](https://nodejs.org) (LTS is fine).
2. This project on your machine:
   ```bash
   cd ~/Code
   git clone https://github.com/tim95030/fantasy-draft-bot.git
   cd fantasy-draft-bot
   npm install
   ```
   If you already have the folder, just `cd` into it and run `npm install`.

### 1) Create a Discord application + bot (get your token)

1. Open the Discord Developer Portal: [https://discord.com/developers/applications](https://discord.com/developers/applications)
2. Log in with the **same Discord account** you use in your league server.
3. Click **New Application**.
4. Name it something like `Fantasy Draft Bot` → **Create**.
5. In the left sidebar, click **Bot**.
6. Click **Add Bot** / **Reset Token** if needed, then **Yes, do it!**
7. Under **Token**, click **Reset Token** (or **Copy**) and copy the token.
   - This is your **`DISCORD_TOKEN`**.
   - Treat it like a password. **Never commit it to git or paste it in Discord chat.**
   - If it ever leaks, click **Reset Token** again and update your `.env`.
8. On the same **Bot** page, scroll to **Privileged Gateway Intents** and turn **ON**:
   - **MESSAGE CONTENT INTENT** (required — without this, pick messages are ignored)
   - **SERVER MEMBERS INTENT** (recommended — helps with display names / mentions)
9. Click **Save Changes**.

### 2) Copy your Application (Client) ID

1. In the left sidebar, click **General Information** (sometimes labeled **OAuth2** → overview).
2. Find **Application ID** and click **Copy**.
   - This is your **`CLIENT_ID`**.
   - It is **not** the same as the bot token.

### 3) (Recommended) Copy your Discord Server ID

This makes slash commands appear **immediately** in your league server.

1. In the Discord desktop/web app: **User Settings → Advanced → Developer Mode → ON**
2. Right-click your **server name** (in the server list) → **Copy Server ID**
   - This is your **`GUILD_ID`**.

### 4) Invite the bot to your server

1. In the Developer Portal, open your app → left sidebar **OAuth2** → **URL Generator**.
2. Under **Scopes**, check:
   - `bot`
   - `applications.commands`
3. Under **Bot Permissions**, check at least:
   - Read Messages/View Channels
   - Send Messages
   - Embed Links
   - Attach Files
   - Read Message History
   - Use Slash Commands  
   (Or temporarily use **Administrator** for testing, then tighten later.)
4. Copy the **Generated URL** at the bottom, open it in your browser, pick your server, and **Authorize**.
5. Confirm the bot appears offline/online in your member list (it will go online after `npm start`).

### 5) Create your secret `.env` file

In the project folder:

```bash
cd ~/Code/fantasy-draft-bot
cp .env.example .env
```

Open `.env` in any text editor and fill it in:

```env
DISCORD_TOKEN=paste_the_bot_token_here
CLIENT_ID=paste_the_application_id_here
GUILD_ID=paste_your_server_id_here
```

Example shape (fake placeholders only — yours will look different):

```env
DISCORD_TOKEN=REPLACE_WITH_BOT_TOKEN_FROM_DEVELOPER_PORTAL
CLIENT_ID=123456789012345678
GUILD_ID=987654321098765432
```

Notes:

- No quotes around the values
- No spaces around `=`
- `.env` is gitignored so it will not be uploaded to GitHub

### 6) Copy starter data files

```bash
cp data/config.sample.json data/config.json
cp data/draft-order.sample.json data/draft-order.json
cp data/players.sample.csv data/players.csv
```

Later you will replace `players.csv` with your real Fantrax export (see [Player CSV format](#playerscsv)).

### 7) Register slash commands

With the bot **not required to be running** yet:

```bash
npm run register-commands
```

You should see something like: `Registered 16 guild commands to ...`

If you skipped `GUILD_ID`, commands are registered **globally** and can take up to ~1 hour to show up. Prefer setting `GUILD_ID`.

### 8) Start the bot

```bash
npm start
```

Success looks like:

```text
Loaded 6 players (4 available).
Logged in as YourBotName#1234
```

Leave this Terminal window open while the draft is running. Stopping the process (`Ctrl+C`) stops the bot.

### 9) First-time setup inside Discord

Do this in the channel where the draft will happen (you need **Manage Server** or to be listed as an admin later).

1. **Configure the draft**
   ```text
   /draft-setup channel:#your-draft-channel start_round:32 total_rounds:10 seconds_per_pick:120 snake:True
   ```
   This also adds **you** as a draft admin.

2. **Set the 32-team draft order** (first-round order, Discord users in pick order):
   ```text
   /draft-order set users:@Manager1 @Manager2 ... @Manager32 snake:True
   ```
   Or attach a CSV with columns `discordUserId,displayName` via the `csv` option.

   Tip: with Developer Mode on, right-click a user → **Copy User ID** for CSV rows.

3. **Import players**
   ```text
   /draft-import-players csv:your-players.csv
   ```
   Mark already-drafted players with `taken=true` in the CSV (or import presets — see below).

4. **Optional: import earlier picks** so the board has history:
   ```text
   /draft-import-presets csv:preset-picks.csv
   ```

5. **Start**
   ```text
   /draft-start
   ```

The bot will ping whoever is on the clock.

### 10) How managers make picks

**Option A — type in the draft channel:**

```text
32.5 John Doe LW, ANA
```

Meaning: round **32**, pick **5**, player **John Doe**, position **LW**, NHL team **ANA**.  
That player is added to the **person who posted**’s roster (or their skipped slot if catching up).

**Option B — slash command with search:**

```text
/draft-player player:doe
```

Type at least 2 characters, pick from the list (`Name — POS, TEAM`), and the bot submits when it’s your turn (or for an open skip you own).

Useful extras:

- `/draft-status` — who’s up, timer, open skips
- `/draft-board` — recent picks
- `/draft-pool search query:mcdavid` — check availability

---

## Day-to-day cheat sheet

```bash
cd ~/Code/fantasy-draft-bot
npm start                 # run the bot (leave this running)
# In another terminal, only when commands changed or first setup:
npm run register-commands
```

In Discord:

| Goal | Command |
|------|---------|
| Configure channel / rounds / timer / admins | `/draft-setup` |
| Show order | `/draft-order show` |
| Set 32-man order | `/draft-order set` |
| Load player pool | `/draft-import-players` |
| Start draft | `/draft-start` |
| Pause / resume | `/draft-pause` `/draft-resume` |
| Pick-clock warnings | `/draft-warnings` |
| Skip current pick | `/draft-skip` |
| Undo last pick | `/draft-undo` |
| Admin force a pick | `/draft-set-pick` |
| Admin draft for a team | `/draft-for-team` |
| Export results | `/draft-export` |
| Search + draft | `/draft-player` |
| Pick queue / autodraft | `/draft-queue` |

---

## Environment variables

| Variable | Required | Where it comes from |
|----------|----------|---------------------|
| `DISCORD_TOKEN` | yes | Developer Portal → Bot → Token |
| `CLIENT_ID` | yes | Developer Portal → Application ID |
| `GUILD_ID` | strongly recommended | Right-click server → Copy Server ID |

---

## Data files

Live runtime files under `data/` (`players.csv`, draft state, config, order) are **gitignored**.  
Committed baselines: `players.default.csv` and `*.sample.*`.

### Player pool loading

1. **`data/players.csv`** — live override (gitignored). Used if present.
2. Else **`data/players.default.csv`** — committed baseline; copied to `players.csv` on first boot.
3. Else **`data/players.sample.csv`** — tiny demo fallback.

| Command | Effect |
|---------|--------|
| `/draft-import-players` | Replace live `players.csv` only |
| `/draft-import-players` + `set_as_default:True` | Also write `players.default.csv` (commit that file if you want it in git) |
| `/draft-reset-players` | Discard live overrides; reload from `players.default.csv` |

### `players.csv` / `players.default.csv` format

```csv
fantraxId,name,position,team,taken
FX001,Connor McDavid,C,EDM,true
FX003,John Doe,LW,ANA,false
```

| Column | Meaning |
|--------|---------|
| `fantraxId` | Unique ID (autocomplete uses this) |
| `name` | Player name |
| `position` | e.g. `C`, `LW`, `D`, `G` |
| `team` | Real NHL/club abbreviation (for identity), **not** the fantasy team |
| `taken` | `true` if already drafted before you start the bot |

### `draft-order.json`

Exactly **32** managers:

```json
{
  "snake": true,
  "teams": [
    { "discordUserId": "123456789012345678", "displayName": "Alice" }
  ]
}
```

### `config.json`

Usually edited via `/draft-setup`:

- `adminUserIds` — draft admins (Manage Server also counts)
- `draftChannelId` — only this channel accepts typed picks
- `startRound`, `totalRounds`, `secondsPerPick`, `snake`

### `preset-picks.csv` (optional)

Applied when you run `/draft-start`:

```csv
round,pick,fantraxId,drafterDiscordUserId
1,1,FX001,123456789012345678
```

### `draft-state.json`

Created automatically (clock, picks, skips). Delete only if you want a hard reset, then `/draft-start` again.

---

## Pick format and skip rules

```text
{round}.{pick} {Player Name} {POS}, {TEAM}
```

Example: `32.5 John Doe LW, ANA`

1. It must be your turn **or** you must own that slot as an open **skip**
2. Player must match the pool (name + POS + team) and not be taken
3. If the name is ambiguous, the bot lists candidates (with Fantrax IDs)

When the timer expires, the pick is **skipped** (not voided). That manager can later post their `Rd.pick …` line to catch up without stopping the current clock. Skip accel (on by default) shortens or auto-skips later turns for teams that already have open skips; see **Skip accel** above.

---

## Commands reference

### Admin

| Command | Purpose |
|---------|---------|
| `/draft-setup` | Channel, start round, rounds left, timer, snake, admins |
| `/draft-order show` / `set` | View or set the 32-team order |
| `/draft-import-players` | Replace player pool CSV (`set_as_default` optional) |
| `/draft-reset-players` | Reload pool from `players.default.csv` |
| `/draft-import-presets` | Save preset picks for next start |
| `/draft-start` | Build queue from start round and go live |
| `/draft-pause` / `/draft-resume` | Pause/resume clock |
| `/draft-warnings` | Add / list / remove / clear pick-clock warnings |
| `/draft-end` | Stop the draft |
| `/draft-skip` | Force-skip current pick (stays claimable) |
| `/draft-skip-accel` | Enable/disable short clock + auto-skip for teams that already have skips |
| `/draft-fantrax` | Compare Discord picks to Fantrax rosters (pending / wrong team) |
| `/draft-undo` | Undo last recorded pick |
| `/draft-set-pick` | Force-assign player to a `round` + `pick` |
| `/draft-for-team` | Submit a pick for a team (on clock or open skip) |
| `/draft-export` | Download picks CSV (includes `fantraxId`) |

### Everyone

| Command | Purpose |
|---------|---------|
| `/draft-player` | Autocomplete search → submit pick |
| `/draft-status` | On the clock, timer, open skips |
| `/draft-board` | Recent picks (optional manager filter) |
| `/draft-pool search` | Availability check |

`/draft-player` tips:

- Type **≥2 characters**; results show `Name — POS, TEAM`
- Admins drafting for someone else: use `/draft-for-team` (not this command)

---

## Snake ordering

With `snake: true` and `startRound: 32`:

- Round 32: teams 1→32
- Round 33: teams 32→1
- Round 34: teams 1→32
- …

`pick` in `Rd.pick` is the slot **within that round** (1–32), not the overall pick number across all rounds.

---

## Troubleshooting

| Problem | Fix |
|---------|-----|
| `Missing DISCORD_TOKEN` | Create `.env` from `.env.example` and paste the bot token |
| Bot online but slash commands missing | Set `GUILD_ID`, run `npm run register-commands`, wait a minute, restart Discord client |
| Typed picks ignored | Enable **Message Content Intent**, confirm `/draft-setup` channel, ensure `/draft-start` was run |
| `Used disallowed intents` | Turn on the privileged intents on the Bot page and save |
| Bot won’t join / can’t see channels | Re-invite with `bot` + `applications.commands` and Send Messages permission |
| Player not found | POS/TEAM must match CSV; try `/draft-pool search` |
| Cannot fill slot | Not your turn and no open skip for that `Rd.pick` |
| Token leaked | Developer Portal → Bot → **Reset Token**, update `.env` |

---

## Security reminders

- Never commit `.env`, tokens, or your real `players.csv` / draft state
- Don’t share your bot token in screenshots or chat
- Prefer a private GitHub repo if you fork with league data (this public repo should only have samples)

---

## License

Use freely for your league. Keep secrets out of git.

## Roster compliance monitor

`/roster-monitor status` privately shows monitor health. Only the configured transaction
commish can view or change settings:

```
/roster-monitor settings interval_minutes:15 escalate_after_cycles:4
/roster-monitor settings enabled:false
/roster-monitor settings season_active:false
```

The monitor reads all 32 Fantrax rosters every 15 minutes. New issues produce one owner
DM, followed by one commish escalation after four successful checks following the warning.
Every escalation includes the current timing and a copyable settings command. Failed or
incomplete roster reads leave the last snapshot intact and do not advance escalation.
Blocked owner DMs are reported to the commish. Roster-space issues retain a 72-hour grace
period before escalation; new minors acquisitions held on reserve while minors is full
also receive that space window. Placement in the active lineup triggers callup checks.

Checks cover missing bot callup records, pro contracts or observed promotions sent to
minors, newly acquired ineligible minors, observed early same-team minors reacquisitions,
roster limits (excluding IR and filed drops), and adjusted Fantrax cap totals. Existing
prospects crossing eligibility thresholds midseason are not treated as illegal new adds.
Callup evidence comes from bot transaction records, not manually written Discord posts.

The first complete scan establishes a baseline and privately reports existing issues to
the configured baseline recipients. Owners receive warnings only for subsequent new
incidents; a baseline issue must resolve and recur before warning its owner. The monitor
never edits rosters or transaction records. Periodic snapshots cannot detect changes
made and reversed between checks or establish historical cap-at-bid compliance.

Settings and incident history live in ignored `data/roster-monitor-*.json` files. Preserve
both across deployments: deleting state resets the baseline. The feature defaults to
disabled; deployment settings must provide `commishUserIds` and `baselineUserIds` before
enabling it. `season_active:false` pauses in-season callup/promotion checks without
pausing cap, roster-size, or new-acquisition checks. Run `npm run test:monitor` for isolated
mocked checks without contacting Discord.

### Callup processing and warning delays

A filed `/minors-callup` request is proof of a request, not proof the player has already
been promoted. The monitor allows roster and contract changes in either order. While
the filed callup is incomplete, it sends no owner violation warning; after two hours,
it sends one "callup awaiting processing" notice to the commish. Moving out of minors
and receiving a pro contract completes processing, independently of thread locking.
A completed callup's later senddown is still checked normally.

Missing-callup and illegal-senddown owner warnings wait at least 30 minutes from first
observation and require confirmation on a later successful scan. A correction during
that interval cancels the warning. Failed scans cannot confirm a warning. The existing
four-cycle escalation starts only after the actual owner warning; cap and roster-space
rules keep their existing timing. The commish can adjust both callup delays:

```
/roster-monitor settings callup_processing_hours:2 callup_settle_minutes:30
```

Processing windows accept 1–168 hours; settling delays accept 5–1440 minutes. Outstanding
windows use the current settings. Existing monitor state and baseline are preserved;
legacy request-only promotion flags are no longer treated as proof of promotion.

## Lineup activity (commish and authorized testers)

`/lineup-activity report` privately lists every team's last recorded lineup change,
oldest first, including elapsed days and the affected scoring periods. Use
`/lineup-activity report inactive_days:14` to change the review threshold for one report.
The default threshold is seven days; this marks teams for review, not rule violations.

Only IDs in `transactions.commishUserIds` or the lineup settings’ `additionalUserIds`
allowlist can use `/lineup-activity` subcommands. The allowlist grants access to this
feature only and is configured on the server, not through Discord.
Manage Server permission alone does not grant access. Responses are ephemeral. There
are no owner reminders, commissioner DMs, or public activity reports.

```
/lineup-activity settings interval_minutes:60 inactive_days:7
/lineup-activity settings enabled:false
```

The independent collector checks all 32 teams hourly in live transaction mode and saves
results in ignored `data/lineup-activity-*.json` files. Reports refresh missing, failed,
or expired results when collection is enabled. Settings accept intervals of 15–1440
minutes and thresholds of 1–365 days. Collection is enabled by default and does not
change rosters, transaction history, or the roster compliance monitor.

Activity comes from Fantrax's public lineup transaction history, grouped by transaction
ID. Its processed time is parsed using the response's stated timezone; the affected
period is separate, so setting a future lineup counts as activity when the change was
made. Unknown schemas, incomplete team reads, and source errors retain the previous
successful snapshot. Stale, failed, or paused data is labeled and does not mark teams
for inactivity. No history is shown as unknown, without inventing a last-change date.

This measures team lineup changes, not logins or reviews of an unchanged lineup. The
history does not identify whether an owner or commissioner made the change. Use
`npm run test:lineup` for isolated checks without contacting Fantrax or Discord.
