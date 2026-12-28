"""Measure and compare dictation systems on the same clips. Python standard library only.

  python compare.py run --name sayso --url http://SERVER:8080/v1 [--model sayso]
  python compare.py blind results/sayso.csv results/wispr.csv
  python compare.py score votes.json

Set the SAYSO_API_KEY environment variable first.
"""
import argparse
import csv
import json
import os
import random
import re
import statistics
import sys
import time
import unicodedata
import urllib.error
import urllib.request
import uuid
from pathlib import Path

HERE = Path(__file__).resolve().parent


def normalize(text):
    text = unicodedata.normalize("NFKC", text).lower().replace("’", "'")
    return re.findall(r"[^\W_]+(?:'[^\W_]+)*", text)


def edits(reference, heard):
    """Word-level edit distance."""
    row = list(range(len(heard) + 1))
    for i, r in enumerate(reference, 1):
        previous, row[0] = row[0], i
        for j, h in enumerate(heard, 1):
            previous, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, previous + (r != h))
    return row[-1]


def term_hits(terms, reference, text):
    """Vocabulary terms in the reference, and how many appear with exact spelling."""
    def count(term, where):
        return len(re.findall(rf"(?<!\w){re.escape(term)}(?!\w)", where))
    expected = {t: count(t, reference) for t in terms}
    return (sum(min(n, count(t, text)) for t, n in expected.items()), sum(expected.values()))


def read_csv(path):
    with open(path, encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def read_terms(path):
    lines = Path(path).read_text(encoding="utf-8").splitlines()
    return [t.strip() for t in lines if t.strip() and not t.startswith("#")]


def send(url, key, model, clip):
    boundary = uuid.uuid4().hex
    head = (f'--{boundary}\r\nContent-Disposition: form-data; name="model"\r\n\r\n{model}\r\n'
            f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="audio{clip.suffix}"\r\n'
            "Content-Type: application/octet-stream\r\n\r\n").encode()
    body = head + clip.read_bytes() + f"\r\n--{boundary}--\r\n".encode()
    request = urllib.request.Request(url.rstrip("/") + "/audio/transcriptions", body, {
        "Content-Type": f"multipart/form-data; boundary={boundary}", "X-Sayso-Key": key})
    start = time.perf_counter()
    with urllib.request.urlopen(request, timeout=120) as reply:
        result = json.load(reply)
    return result, round((time.perf_counter() - start) * 1000)


def run(args):
    key = os.environ.get("SAYSO_API_KEY") or sys.exit("Set SAYSO_API_KEY first")
    if not re.fullmatch(r"[\w.-]+", args.name):
        sys.exit("--name may only contain letters, numbers, dots, dashes and underscores")
    rows, terms = read_csv(args.manifest), read_terms(args.vocabulary)
    out, failed, totals = [], 0, {"edits": 0, "words": 0, "hits": 0, "terms": 0}
    for row in rows:
        try:
            result, ms = send(args.url, key, args.model, Path(args.clips) / row["file"])
        except (OSError, ValueError) as error:
            detail = error.read().decode(errors="replace")[:200] if isinstance(error, urllib.error.HTTPError) else ""
            print(f"FAILED {row['file']}: {error} {detail}")
            failed += 1
            continue
        reference = normalize(row["reference"])
        wrong = edits(reference, normalize(result["text"]))
        hits, expected = term_hits(terms, row["reference"], result["text"])
        for name, value in zip(totals, (wrong, len(reference), hits, expected)):
            totals[name] += value
        out.append({**row, "text": result["text"], "raw_text": result.get("raw_text", ""),
                    "cleanup": result.get("cleanup", ""), "ms": ms, "word_errors": wrong,
                    "reference_words": len(reference)})
    if not out:
        sys.exit("No clips succeeded")
    path = HERE / "results" / f"{args.name}.csv"
    path.parent.mkdir(exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, out[0].keys())
        writer.writeheader()
        writer.writerows(out)
    times = sorted(r["ms"] for r in out)
    print(f"\n{args.name}: {len(out)} clips, {failed} failed")
    print(f"  Word error rate   {100 * totals['edits'] / max(1, totals['words']):.1f}%")
    if totals["terms"]:
        print(f"  Vocabulary right  {totals['hits']} of {totals['terms']}")
    print(f"  Response time     median {statistics.median(times):.0f} ms, "
          f"slowest 5% from {times[min(len(times) - 1, int(len(times) * 0.95))]} ms")
    print(f"  Fell back to raw  {sum(r['cleanup'].startswith('fallback') for r in out)}")
    print(f"  Saved {path}")
    return 1 if failed else 0


PAGE = """<!doctype html><html lang="en"><meta charset="utf-8"><title>Mutrr blind comparison</title>
<style>body{font:17px/1.5 system-ui;max-width:900px;margin:24px auto;padding:0 16px}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:16px}.pair div{border:1px solid #888;border-radius:8px;padding:12px;white-space:pre-wrap}
button{font:inherit;padding:8px 18px;margin:16px 8px 0 0}</style>
<h1>Which would you rather have typed?</h1><p id="n"></p><audio id="a" controls></audio>
<div class="pair"><div id="l"></div><div id="r"></div></div>
<button data-v="left">Left is better</button><button data-v="tie">Same</button><button data-v="right">Right is better</button>
<script>const items=__ITEMS__,votes=[];let i=0;const $=x=>document.getElementById(x);
function show(){if(i<items.length){$("n").textContent=`Clip ${i+1} of ${items.length}`;$("a").src=items[i].audio;
$("l").textContent=items[i].left||"(nothing typed)";$("r").textContent=items[i].right||"(nothing typed)";return}
document.body.innerHTML="<h1>Done, thank you</h1><p>Send the downloaded votes file to whoever runs the test.</p>";
const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify(votes)]));a.download="votes.json";a.click()}
document.querySelectorAll("button").forEach(b=>b.onclick=()=>{votes.push({file:items[i].file,vote:b.dataset.v});i++;show()});show()</script></html>"""


def blind(args):
    first, second = ({r["file"]: r["text"] for r in read_csv(p)} for p in (args.first, args.second))
    names = [Path(args.first).stem, Path(args.second).stem]
    if names[0] == names[1]:
        sys.exit("The two result files need different names")
    shared = sorted(first.keys() & second.keys())
    if not shared:
        sys.exit("The two files have no clips in common")
    random.shuffle(shared)
    items, key = [], {}
    for file in shared:
        flip = random.random() < 0.5
        left, right = (second, first) if flip else (first, second)
        items.append({"file": file, "audio": "../clips/" + file, "left": left[file], "right": right[file]})
        key[file] = {"left": names[flip], "right": names[not flip]}
    folder = HERE / "results"
    folder.mkdir(exist_ok=True)
    data = json.dumps(items, ensure_ascii=False).replace("<", "\\u003c")
    (folder / "blind.html").write_text(PAGE.replace("__ITEMS__", data), encoding="utf-8")
    (folder / "blind-key.json").write_text(json.dumps(key), encoding="utf-8")
    print(f"Open {folder / 'blind.html'} to vote on {len(items)} clips. Don't share blind-key.json with voters.")
    return 0


def score(args):
    key = json.loads((HERE / "results" / "blind-key.json").read_text(encoding="utf-8"))
    tally = {}
    for path in args.votes:
        for vote in json.loads(Path(path).read_text(encoding="utf-8")):
            winner = "tie" if vote["vote"] == "tie" else key[vote["file"]][vote["vote"]]
            tally[winner] = tally.get(winner, 0) + 1
    total = sum(tally.values())
    for name, count in sorted(tally.items(), key=lambda x: -x[1]):
        print(f"  {name:20} {count:4}  {100 * count / total:.0f}%")
    return 0


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    commands = parser.add_subparsers(required=True)
    p = commands.add_parser("run")
    p.add_argument("--name", required=True)
    p.add_argument("--url", required=True)
    p.add_argument("--model", default="sayso")
    p.add_argument("--manifest", default=HERE / "manifest.csv")
    p.add_argument("--clips", default=HERE / "clips")
    p.add_argument("--vocabulary", default=HERE.parent / "config" / "vocabulary.txt")
    p.set_defaults(go=run)
    p = commands.add_parser("blind")
    p.add_argument("first")
    p.add_argument("second")
    p.set_defaults(go=blind)
    p = commands.add_parser("score")
    p.add_argument("votes", nargs="+")
    p.set_defaults(go=score)
    args = parser.parse_args(argv)
    return args.go(args)


if __name__ == "__main__":
    sys.exit(main())
