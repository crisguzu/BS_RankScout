"""Read-only Ranked set report. Run python3 ranked.py --help."""
import argparse
import csv
import json
import os
import re
from collections import Counter
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

BASE = Path(__file__).resolve().parent
TAG_FILE = BASE / "ranked-local" / "player-tag.txt"
TAG = (os.getenv("RANKSCOUT_PLAYER_TAG") or (TAG_FILE.read_text() if TAG_FILE.exists() else "")).strip().upper()
FIELDS = ("snapshot", "mode", "map", "brawler", "teammates", "opponents",
          "games_in_play_order", "queue_evidence")
SLOTS = [f"t{team}_b{slot}" for team in (1, 2) for slot in range(3)]
MODES = {"knockout": "Knockout", "gemGrab": "Gem Grab", "hotZone": "Hot Zone",
         "bounty": "Bounty", "brawlBall": "Brawl Ball", "heist": "Heist"}


def parse_set(row):
    """Team slot indicates side, never draft order. Count only complete best-of-threes."""
    mine = [s for s in SLOTS if row[s+"_tag"] == TAG]
    if len(mine) != 1:
        raise ValueError("Dataset returned an unexpected player selection")
    slot = mine[0]
    side = slot[:2]
    results = row["record"].upper().split("-")
    if not set(results) <= {"T1", "T2"}:
        return None
    games = "".join("W" if result == side.upper() else "L" for result in results)
    if games not in ("WW", "LL", "WLW", "WLL", "LWW", "LWL"):
        return None
    def lineup(same_side):
        return " / ".join(row[s+"_name"] for s in SLOTS
                          if s != slot and s.startswith(side) == same_side)
    return dict(zip(FIELDS, (row["battle_time"], MODES.get(row["mode"], row["mode"]),
                             row["map"], row[slot+"_name"], lineup(True), lineup(False),
                             games, "soloRanked dataset")))


def fetch(season):
    # Public, sampled Supercell API data. No game credentials or private keys.
    endpoint = "https://datasets-server.huggingface.co/filter?"
    condition = " OR ".join(f"\"{s}_tag\"='{TAG}'" for s in SLOTS)
    offset, seen = 0, set()
    while True:
        params = dict(dataset="EliF77/brawlstars-ranked", config=f"season{season}",
                      split="train", where=condition, length=100, offset=offset)
        with urlopen(endpoint + urlencode(params), timeout=45) as response:
            data = json.load(response)
        batch = data["rows"]
        if not batch:
            break
        for entry in batch:
            row = entry["row"]
            key = (row["battle_time"], row["map"], tuple(sorted(row[s+"_tag"] for s in SLOTS)))
            if key not in seen:
                seen.add(key)
                yield row
        offset += len(batch)
        if offset >= data["num_rows_total"]:
            break


def report(rows):
    def summary(group):
        games = [r["games_in_play_order"] for r in group]
        count = Counter(games)
        won = sum(g.endswith("W") for g in games)
        first = sum(g.startswith("W") for g in games)
        return (f"{won}-{len(group)-won} sets ({won/len(group):.1%}), "
                f"game one {first}/{len(group)}, 0-2 losses {count['LL']}")
    print(f"{TAG}   {summary(rows)}")
    for label in ("mode", "brawler"):
        for value, _ in Counter(r[label] for r in rows).most_common():
            print(f"  {value:14s} {summary([r for r in rows if r[label] == value])}")
    print("Sweeps to review")
    for r in rows:
        if r["games_in_play_order"] == "LL":
            print(f"  {r['map']}  {r['brawler']} vs {r['opponents']}")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--season", type=int, default=57, help="Ranked season to query (default 57)")
    parser.add_argument("--snapshot", action="store_true", help="Show the offline inferred sets instead")
    args = parser.parse_args()
    if args.snapshot:
        if not (BASE / "ranked-snapshots.csv").exists():
            parser.exit(1, "No local ranked-snapshots.csv file.\n")
        print("Historical estimates only. Queue and dates unverified.")
        with (BASE / "ranked-snapshots.csv").open(encoding="utf-8") as f:
            report(list(csv.DictReader(f)))
        return
    if not re.fullmatch(r"#[A-Z0-9]+", TAG):
        parser.exit(1, "Set up ranked-local/player-tag.txt first.\n")
    try:
        raw = list(fetch(args.season))
        rows = sorted(filter(None, map(parse_set, raw)), key=lambda r: r["snapshot"], reverse=True)
    except (OSError, ValueError, KeyError, TypeError) as exc:
        parser.exit(1, f"Ranked data unavailable. Existing files unchanged. {exc}\n")
    if not rows:
        parser.exit(1, "No complete sets found in this sample. Coverage is partial. Files unchanged.\n")
    print(f"Season {args.season}, {len(rows)} sampled Ranked sets, {len(raw)-len(rows)} unscored.")
    print(f"UTC range {rows[-1]['snapshot']} to {rows[0]['snapshot']}")
    report(rows)
    path = BASE / f"ranked-{TAG[1:]}-season{args.season}.csv"
    tmp = path.with_suffix(".csv.tmp")
    with tmp.open("w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(rows)
    tmp.replace(path)
    print(f"Sample saved to {path.name}")


if __name__ == "__main__":
    main()
