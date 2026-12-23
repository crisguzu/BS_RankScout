# RankScout

![Brawl Stars RankScout](web/brand/scout-logo.png)

A personal Brawl Stars Ranked dashboard for macOS. Save recent battles, review games and compare picks as the draft unfolds. Public game data and artwork are bundled so the draft also works offline.

The logo and icons in `web/brand/` are transparent PNGs sized for the header, browser tabs and phone shortcuts. Keep this directory beside the offline pages in the original project layout.

[Live session](http://127.0.0.1:8768/#session) · [Live draft](http://127.0.0.1:8768/#draft) · [My Brawlers](http://127.0.0.1:8768/#brawlers) · [My stats](http://127.0.0.1:8768/#mains) · [Latest saved review](ranked-local/Review.html)

## While you play

1. Open [Session](http://127.0.0.1:8768/#session) on the Mac mini or use your private Tailscale address. After setup, Coach starts at Mac login. Wait for the green **Watching** label and a recent battle log check. Leave the Mac awake and signed in. Closing the browser, Terminal or SSH session leaves the collector running.
2. Play Ranked on your iPhone. Keep Draft open for manual map entry and use [Review](http://127.0.0.1:8768/#review) to follow the latest set. New results leave your draft selections intact. You can also open the site after a session.
3. A new result updates the scoreboard, your recent record, and your account. A completed set updates draft recommendations and play times. If the result is missing, check when Session last reached Supercell. The [Battle Log](https://sc-brawlstars.zendesk.com/hc/en-us/articles/49526610428059-Battle-Log-Replays) covers recent games, and [publication can be delayed](https://gist.github.com/Darkiee12/96b25934b775a2393328891384a57bb1). During long outages games can fall out of that window.

The Mac checks every 15 seconds for the first 20 minutes and for 20 minutes after each new Ranked game. It then checks every minute until another game arrives. These are target intervals. Long responses and backoff can extend them. The green indicator confirms a successful log check. It does not mean the active match is visible. The live page checks the Mac every five seconds while visible. This requires no action on the iPhone.

Open **Session → Battle log** to inspect the latest response. Supercell’s [25-game window](https://sc-brawlstars.zendesk.com/hc/en-us/articles/49526610428059-Battle-Log-Replays) includes other modes. Coach compares the newest timestamp seen across all modes with the next response, even after a restart. A full window entirely newer than the previous timestamp triggers a possible gap warning. The latest gap and count stay visible after polling resumes. The warning cannot establish how many games were missed or which were Ranked. Overlap cannot rule out delayed or unpublished results.

The login job runs while the Mac is signed in and restarts automatically after an unexpected exit. Keep the Mac awake and online. If Supercell has already dropped an unseen match from the recent log, this collector cannot recover it. You do not need a second timer or another copy of the script.

## Coaching between sets

- **Session** shows your synced rank, progress to the next tier, season peak and all-time peak. The background and [Brawlify badge](https://github.com/Brawlify/CDN/tree/master/ranked) follow the current tier. The [BrawlAPI rank table](https://api.brawlapi.com/v2/raw/csv_logic/ranked_ranks) supplies the thresholds. The opening goals and comeback count cover your latest ten decided sets. Aim for five opening wins and at most two 0–2 losses. Tap an opening result to review the whole set. Partial sets stay out of the goal. The Elo change compares profile observations from the same season. Several matches can fall between observations. If the latest ban repeats in most recent sets, the page also shows how often you used it and how often the rivals duplicated it.
- **Review** opens the latest set. Choose any recorded set from the menu. Start with **Next time**, compare the actual pick with a legal alternative and check both teams’ objective stats. **Try this lineup** puts you last in a separate practice board with the known bans and other five picks filled in. The original order and your unlocks at that time are unknown. Use the current roster as a guide. The personal history used in this comparison ends before that set. Public map and matchup samples may include later games.
- **All six players** in Review shows kills and deaths for that set, sampled Elo and peaks, lifetime 3v3 wins, peak trophies on the chosen Brawler and earlier visible Ranked wins, losses and draws. Check which rivals actually scored or held the objective. Trophy counts and short recent records alone cannot establish skill.
- **Brawlers** starts with your most played picks across the latest 80 sets. Tap your game record for My stats, the portrait for upgrades, or the best public map for Draft. Each best map needs at least 1,000 public sets. Choose a map to see your results there and compare public win rates, pick rates and sample sizes. **Best picks** uses the same opening Power 11 ranking as Draft, before bans and picks. Filter to **Played** or **Power 11**, search by name or role, or sort by trophies or name.
- **[My stats](http://127.0.0.1:8768/#mains)** ranks your Brawlers by verified games in up to 80 recent Ranked sets. Choose a portrait or use the menu when more than four Brawlers have appeared. Games in partial sets count toward usage and individual stats. Only completed sets count toward set records, opener wins and teammate or opponent records. Each game counts once, including draws. Damage per minute uses total damage divided by total minutes. Team shares use games with all three allied values available for that stat. Tap a map for the layout or a set to review its scoreboard.
- **Next time** draws on up to five recent completed sets with that Brawler. A possible ban appears after two or more completed meetings, losses in a majority of those sets, and at least 1,000 public sets with an adjusted matchup score of −1.5 or lower. This is a practice suggestion. The public map list ranks each Brawler’s win rates on maps with at least 1,000 sets. These public samples remain separate from your own results.
- **Play times** shows how many decided sets had six same-season ratings and how late the lookups happened. Review the split after at least 20 rated sets in each of two windows across several days. Later matches can change the ratings before the collector reads them.

## One-time setup

Use Node.js 22 or newer on macOS. From the project directory, configure your Brawl Stars player tag once. Replace the example with the tag from your profile, including the leading `#`. Use one checkout per player to keep archives separate.

```zsh
mkdir -p -m 700 ranked-local
print -r -- '#YOURTAG' > ranked-local/player-tag.txt
chmod 600 ranked-local/player-tag.txt
```

Create a key for the Mac’s public IPv4 address at the [Supercell developer portal](https://developer.brawlstars.com/). Keep it out of chat and source control.

Run this only for initial setup or to replace a key. It works from Terminal on the Mac mini or over SSH into the Mac mini.

```zsh
./Coach.command save
```

Paste the key at the hidden prompt and press Return. If the current shell already has the key in `BRAWL_TOKEN`, use this command instead.

```zsh
print -r -- "$BRAWL_TOKEN" | ./Coach.command save && unset BRAWL_TOKEN
```

Coach saves and verifies a plaintext key in `ranked-local/supercell.token` with owner-only permissions (0600) inside a private directory (0700). Programs running as your Mac user can read it. The file is ignored by Git and excluded from the website, reports, and snapshots. Keep it out of shared folders and support bundles. The login agent at `~/Library/LaunchAgents/local.brawl.ranked-coach.plist` contains the program path and no key. A running collector reads a replacement on its next check. Confirm **Watching** to verify that Supercell accepted it.

For normal use, either launcher reopens the managed service with its saved key. To run one temporary foreground session, stop the job first, use `./Start.command --once` and leave Terminal open. A temporary session never saves the key.

## Private access and controls

The Mac URL is [http://127.0.0.1:8768/](http://127.0.0.1:8768/). The launcher discovers the private hostname through Tailscale. On a connected device, sign in as the owner and open the HTTPS address reported in `ranked-local/site.log`. The Mac must be awake. No VPN address needs to be added to the Supercell key for browsing the site.

The backend uses separate loopback listeners for the Mac and [Tailscale Serve](https://tailscale.com/kb/1312/serve). Remote requests require the expected host and the Mac owner's Tailscale login header. The launcher refuses an existing route on port 8768. It does not change the Pokémon routes or enable Funnel.

Run these commands from the BS folder if needed.

| Command | Purpose |
|---|---|
| `./Coach.command status` | Check the live collector and its last and next checks |
| `./Coach.command supervise` | Apply automatic restart to this Coach login job and reload it using the existing saved key. This briefly reconnects the site. |
| `./Coach.command stop` | Stop the job and its temporary Serve route until you start it again or sign in again |
| `./Coach.command` | Open the running site or start it with the saved key |
| `./Coach.command save` | Store or replace the private key file and ensure the job is running |
| `./Coach.command forget` | Stop the managed job and remove its login agent and key file. Revoke the key separately at Supercell. |
| `node snapshot.js` | Rebuild the offline pages manually after changing the site |
| `node sync-assets.js` | Refresh the public catalog and download missing artwork. Add `--refresh` to replace existing images. Run `node snapshot.js` afterward for the latest offline catalog. |
| `node --test test-coach.js` | Replay simulated matches, delayed stats, rate limits, restarts, access checks and live page refreshes |

If startup fails, check `ranked-local/errors.log` and `ranked-local/status.json`. That file records the last known state. Use `./Coach.command status` to verify the service is still reachable. A 403 can mean the allowed IP changed or the key is invalid. A 429 pauses requests for at least five minutes and respects longer Retry-After values, including across restarts. Network retries start after 30 seconds and increase to five minutes. If the site can only run locally, reconnect Tailscale. Coach retries the private route every 30 seconds while it is unavailable.

## Data sources and handling

- The [official API](https://developer.brawlstars.com/) supplies game records and profiles. All Supercell requests run in sequence at least 2.5 seconds apart. Opening more tabs does not trigger more Supercell requests. The Mac saves a match before requesting player profiles. Overlapping results are merged using time, map, mode, queue, players and picks. Late scoreboards can fill in missing numbers.
- The collector refreshes the account after new Ranked games, during lobby checks and at least every 15 minutes while connected. It rebuilds the offline pages after saving new data. Refresh an open offline file to see the latest copy. Only the live site refreshes in the browser automatically.
- Open **Brawlers** for your confirmed Power 11 names. New profile syncs also save the season peak, club, trophy totals, lifetime 3v3 wins and the Brawlers and upgrades returned in your own profile. The roster shows unlocks, which can differ from what you equipped in a particular game. These details stay out of the separate report. The offline copy keeps the profile from when you last generated it.
- The Mac caches public portraits, upgrade icons, modes and Ranked layouts from [BrawlAPI](https://brawlapi.com/#intro) and [Brawlify](https://brawlify.com/). It matches maps by name and mode, preferring the earliest enabled ID when seasonal duplicates exist. The catalog includes supplemental Brawlify entries and aliases for recent changes. Artwork refreshes run separately from the automatic Supercell sync and need no token. Browser image requests stay on the Mac. The offline pages use relative links to `../web/art/`, so keep that folder alongside the project. Names remain usable without artwork.
- Tap the Star Power and Gadget row in a finished game plan to enlarge the badges and see the reasoning. Tap your portrait for unlocked upgrades, including Hypercharges. Coach uses Brawlify’s full badges by item ID. Hypercharge IDs come from matching the brawler’s Star Power to its target in the [BrawlAPI cards table](https://api.brawlapi.com/v2/raw/csv_logic/cards), with supplemental Supercell IDs for newer additions.
- For Ranked 3v3 games the collector keeps player tags for grouping, time, map, mode, result, duration, Brawlers, bans, power, Star Player, kills, deaths, damage dealt and received, healing, the mode-specific stat and extra numeric stats where reported. Missing values stay unknown. Draft order, movement, ammo, true hidden matchmaking ratings and live positions are unavailable here.
- The accepted API types are soloRanked and teamRanked. The type label by itself does not reliably identify every player's party size. The ambiguous type ranked is excluded. Sets require an identical six-player lineup, map, picks and queue, no gap over 12 minutes, and two wins by one side. Truncated history can affect grouping. Incomplete sets remain visible without counting as decided. A short recent log can lose games if the Mac is offline too long.
- The collector samples up to one recently completed lobby per poll for six same-season public Elo values. It works backwards for sets from the last six hours. Ratings can change between the game and lookup. They are approximate context and include the outcome. Play times use the first game's timestamp in Central time. They show descriptive results for up to 80 recent groups, not statistically adjusted estimates. The first session alone cannot identify an easier hour. After profile collection the Mac uses spare time between primary checks to compare each other player’s public log with the saved games. A match requires the same time, map, mode, queue, six players, picks and result from that player’s side. A missing game can simply have aged out of the log. Conflicts are marked. Neither the other players’ complete logs nor their unrelated matches are saved. The private dashboard and offline copy include numeric summaries. The separate report omits these lookups.
- Game files stay under `ranked-local/`. The private history has tags. The separate `report.json` omits player tags and names. The site serves only its allowlisted web assets and redacted data. The offline HTML includes account stats. Keep it private. Local coaching notes, player settings, keys, exports and history stay out of Git.
- The collector writes the full history to `history.json` by flushing a private temporary file and renaming it. It also maintains `history-recovery.json` on the same disk. Both files are owner-only. If the primary is missing or unreadable at startup, Coach can restore the recovery copy. If neither existing file is usable, startup stops to protect the archive. Export failures are retried separately. A disk failure can affect both files. The dashboard’s 80-set window does not trim the archive.
- [Supercell Ranked matchmaking](https://support.supercell.com/brawl-stars/en/articles/ranked-matchmaking-6.html), [post-game statistics](https://supercell.com/brawlstars/en/blog/game-updates/release-notes-november-2026/) and [fair play](https://supercell.com/en/safe-and-fair-play/) inform the workflow. The companion gives draft reminders and completed-game reviews. It never controls the iPhone, modifies the game or reads active matches.

## During the draft

Open [Draft on the Mac](http://127.0.0.1:8768/#draft) or the [offline draft](ranked-local/Draft.html) before queueing. Keep it open on a second screen when possible. Entry is manual and all recommendations run locally.

1. Switch on **Picks only** to skip bans on new maps in this tab. Tap the map image or search with the name or initials such as HP, TD or OB. Tap the selected map’s thumbnail to enlarge the layout.
2. Tap **My pick** at your number. This sets the first team too. Picks #1, #4 and #5 go to the starting team. The other team gets #2, #3 and #6. If you only know who starts, use **Us first** or **Them first** and set your number later. See [Supercell’s Ranked rules](https://support.supercell.com/brawl-stars/en/articles/intro-to-ranked.html) and the [1–2–2–1 draft sequence](https://draftlookout.com/guides/ranked-draft/).
3. Enter your ban, the other two blue bans, then the three red bans. Each smaller ban sits beside or below its player. Both teams may ban the same Brawler. Choose a suggested ban, tap a frequent choice or select a portrait by class. **Skip** leaves a blank. **Skip bans** or **Skip rest** jumps directly to picks and keeps entered bans. Use **+ Add bans** to fill them in later. Coach can exclude only the bans you enter.
4. Follow the highlighted turn. Scroll vertically or tap a class to narrow the portrait grid. Portraits stay in place as they become unavailable. Search by name or role and press Enter for the first match when available. With an empty search, **1**, **2** or **3** records the corresponding active suggestion. **My turn** jumps to your pick. Check any skipped entries in game.
5. **Suggest to ally** appears on that teammate’s turn. Suggest one of the three in Brawl Stars, then enter what they actually chose. Coach uses the public roster because their unlocks are unknown. It sets your top choice aside while you are waiting. They can still pick that Brawler.
6. At **Your turn**, tap the yellow **Best pick**, a backup, or another available Power 11 portrait. Make the actual selection in Brawl Stars. Coach only records input locally. Tap any slot to edit it or use **Undo**. The board survives reloads in the same tab for 30 minutes after the last input when browser storage is available.
7. After all six picks, **Game plan** shows a Star Power and Gadget above the map. Change them yourself in Brawl Stars. Tap the row for the reasoning and public sample sizes. Only items in the latest synced inventory are eligible. Missing unlocks stay unknown.
8. The larger map shows the blue team starting at the bottom. The four numbered tips cover your opening, an enemy to watch, a teammate to help and the objective. Tap **Expand map**, then a tip or marker. **2×** centers the selected area and lets you pan. Use **Fit** to see the whole map or **Hide markers** to inspect the terrain. Markers are suggested areas specific to each map. Opponent positions are unknown. [Try Gale on Hard Rock Mine](http://127.0.0.1:8768/#plan/hard-rock-mine/gale,elprimo,bo,bull,chester,rosa) without changing your draft.
9. Open **Matchup stats and sample sizes** for the three-by-three table, available teammate rates and your map history. **Reset** starts again on this map. **Maps** opens map selection.

Under **Review**, choose **View game plan** to study a saved lineup. It uses a simulated order when the original sequence is unknown. Practice leaves your live draft intact.

**Quick view** keeps the smaller map shortlist, alternative bans and equipment details. Its manual exclusions are independent of the turn-by-turn board. Use `node pick.js "Hot Potato"` or `node pick.js HP --first --ban=Melodie --out=Bibi,Edgar` for the shortlist in Terminal.

## How recommendations work

Equipment suggestions first check for a single unlocked choice. For supported Brawlers, tactical rules consider the mode, terrain or enemy roles, such as [Gale’s slows and area denial](https://brawltime.ninja/tier-list/brawler/gale) against close-range pressure. For other choices Coach uses a Dec 21, 2026 snapshot of Brawl Time Ninja’s [Star Powers](https://brawltime.ninja/tier-list/starpowers) and [Gadgets](https://brawltime.ninja/tier-list/gadgets). Each comparison uses the public win rates of players with a single unlock in that category, with at least 1,000 picks. Within half a percentage point the larger sample wins. These rates span maps and player levels. They cannot tell us the best combination for a specific lobby, or which upgrades you used previously.

The local Dec 14–21, 2026 snapshot uses [Draft Lookout map results](https://draftlookout.com/maps/) across Ranked tiers, [opponent results](https://draftlookout.com/draft/), [published teammate results](https://draftlookout.com/brawlers/) and the [Brawl Time Ninja rotation](https://brawltime.ninja/tier-list/ranked). Public data stays fixed until refreshed separately. The live Mac collector updates your personal results and roster automatically.

The board excludes entered bans and taken picks. It weights the difference between map win rate and 50% by the number of sets divided by that count plus 1,800. Each known teammate or opponent reduces the map component by eight percentage points. Your own history contributes at most five points either way with 40 sets of prior weight. Each of the last 80 earlier decided sets counts once, weighted 1 for this map, 0.35 for another map in this mode and 0.1 elsewhere.

The snapshot covers 5,049 opponent pairs and 437 teammate pairs with at least 200 sets each across all maps. Matchup scores account for the Brawlers’ overall performance and give smaller samples less weight. Only selected teammate pairs are published. They get a limited bonus for results above the baseline. Missing pairs contribute zero. Separate role rules consider range, protection, healing and overlapping roles. **vs** suggests a counter, **With** identifies a measured pairing, and **Help** uses a role cue. All are estimates.

The game plan compares six assignments of three allies to three opponents when all nine matchup samples are available and the scores differ enough. It favors the highest total adjusted matchup score. Each percentage represents a historical team win rate. Actual lanes, individual duel success and your chance of winning remain unknown. Run `node validate-draft.js` to compare 480 pairs of drafts with identical bans and available Brawlers. The check measures whether team assignment influences the picks. Outcomes would require separate validation.

The suggested ban weighs map results, pick frequency, threats to your three recommended Brawlers and previous losses to that Brawler here. The board keeps those three picks out of your ban suggestions. The frequent row uses recent bans or picks from up to 20 decided sets plus map pick rates.
