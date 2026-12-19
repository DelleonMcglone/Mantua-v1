"""EXP-038: compare nflseedR conference ranks with ESPN's official playoffSeed.
Usage: python3 -I compare.py <standings.csv> <official-seeds.csv> <out.json>"""
import csv, json, sys
from collections import defaultdict

ABBR = {"LA": "LAR", "WAS": "WSH"}  # nflverse -> ESPN
std, off, out = sys.argv[1:4]
ref = list(csv.DictReader(open(std)))
official = {(int(r["season"]), r["team"]): r for r in csv.DictReader(open(off))}

def num(r, *names):
    for n in names:
        if n in r and r[n] not in ("", "NA"):
            return int(float(r[n]))
    raise KeyError(names)

rows = []
for r in ref:
    season = int(r["season"]); team = ABBR.get(r["team"], r["team"])
    o = official[(season, team)]
    rows.append(dict(
        season=season, conf=o["conf"], team=team,
        ref_rank=num(r, "conf_rank", "seed"), official=int(o["seed"]),
        ref_rec=(num(r, "true_wins"), num(r, "losses"), num(r, "ties")),
        off_rec=(int(o["wins"]), int(o["losses"]), int(o["ties"])),
        div_rank=num(r, "div_rank"),
        tiebreak=r.get("conf_tie_broken_by", ""),
    ))
assert len(rows) == 192 and len(official) == 192, (len(rows), len(official))

# positions tied on record with another team in the same conference
groups = defaultdict(list)
for x in rows:
    groups[(x["season"], x["conf"], x["off_rec"])].append(x)
tied = sum(len(g) for g in groups.values() if len(g) > 1)

seed_rows = [x for x in rows if x["official"] <= 7]
mism = [x for x in rows if x["ref_rank"] != x["official"]]
res = dict(
    team_seasons=len(rows),
    records_agree=sum(x["ref_rec"] == x["off_rec"] for x in rows),
    ranks_agree=len(rows) - len(mism),
    playoff_seeds=len(seed_rows),
    playoff_seeds_agree=sum(x["ref_rank"] == x["official"] for x in seed_rows),
    playoff_field_agree=sum((x["ref_rank"] <= 7) == (x["official"] <= 7) for x in rows),
    positions_in_a_record_tie=tied,
    tied_positions_agree=sum(x["ref_rank"] == x["official"] for g in groups.values() if len(g) > 1 for x in g),
    by_season={s: dict(ranks_agree=sum(x["ref_rank"] == x["official"] for x in rows if x["season"] == s),
                       seeds_agree=sum(x["ref_rank"] == x["official"] for x in seed_rows if x["season"] == s))
               for s in sorted({x["season"] for x in rows})},
    tiebreak_steps=dict(sorted(defaultdict(int, {k: sum(1 for x in rows if x["tiebreak"] == k) for k in {x["tiebreak"] for x in rows}}).items())),
    disagreements=[dict(season=x["season"], conf=x["conf"], team=x["team"], nflseedr=x["ref_rank"], official=x["official"],
                        record="-".join(map(str, x["off_rec"])), nflseedr_step=x["tiebreak"]) for x in sorted(mism, key=lambda x: (x["season"], x["conf"], x["official"]))],
)
json.dump(res, open(out, "w"), indent=2)
print(json.dumps({k: v for k, v in res.items() if k != "disagreements"}, indent=1))
for m in res["disagreements"]:
    print(m)
