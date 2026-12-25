---
name: decision-memo
description: Turn a messy spreadsheet and a business question into a checked recommendation memo. Use when someone has a CSV or Excel file and needs a decision, not just a summary.
---

# Decision memo

Take one messy spreadsheet and one question. Return a one-page memo that recommends something, with every number traceable to the data.

The script at the end does the arithmetic and refuses to build a memo that contains a number typed by hand. You do the judgment: what matters, what to recommend and what could make it wrong.

## Steps

1. **Settle the question.** It must name a choice between options, such as "which offer should we fund first?". If the person only gave a file, look at it, propose the decision it can best support, and say which one you chose. Ask only if two readings would lead to different work.
2. **Set up.** Save the script below as `memo.py` in a new working folder and copy the spreadsheet next to it. Never edit the original file.
3. **Check the file:** `python3 memo.py check FILE`. Read every finding. Decide which ones could change the answer and ignore the rest. A label list that changed partway, blanks that start in one year and a single row holding much of a total are the usual traps.
4. **Explore** with `python3 memo.py query FILE "SELECT ..."`. Cleaned values are in the table `data` and the original text is in `raw`. Columns are lower case with underscores. `median()` works. Each row has `row_no`.
5. **Match the measure to the choice.** Count only what each option can really affect. The most obvious grouping often credits an option with things it can't fix.
6. **Write `case.json` and `memo-draft.md`** (formats below), then run `python3 memo.py build case.json`.
7. **Fix what it refuses.** Never get past a refusal by rewording a number as a word. Check each number word it lists by eye.
8. **Read the tests.** If the answer flips or is too close to call, say so in the memo. Change the recommendation if the evidence points elsewhere. "We can't tell yet, and here is what would settle it" is a valid memo.
9. **Hand over** `memo.html` and give the recommendation, the biggest doubt and the next step in three sentences or fewer.

## The memo

About 250 words. The title is the recommendation, stated as an action. Then:

- An opening paragraph with the answer and the reason for it.
- Why the obvious alternative is wrong, or what it costs.
- What could change this: the real weak points, including anything the data does not cover.
- Next step: one action, small enough to start this week.

Use plain words. Say "estimated" when values are estimates. Don't claim a cause when the data only shows a pattern. Never invent a cost, price or benchmark. If the person supplies one, enter it as a typed-in fact with its source.

Write numbers as `{{fact_name}}`. Any digit typed straight into the memo or the issues stops the build.

## case.json

```json
{
  "file": "sales.csv",
  "question": "Which region should get the next hire?",
  "source": "Orders export from the sales team, March",
  "memo": "memo-draft.md",
  "out": "memo",
  "recommend": "West",
  "cleaning": [
    {"why": "Removed the total rows.", "sql": "DELETE FROM data WHERE region = 'Total'"}
  ],
  "facts": {
    "west_sales": {"label": "Sales in the West", "as": "money", "sql": "SELECT SUM(amount) FROM data WHERE region = 'West'"},
    "hire_cost": {"label": "Cost of one hire", "as": "money", "value": 90000, "source": "Finance team, by email"}
  },
  "tests": [
    {"name": "Total sales", "as": "money", "sql": "SELECT region, SUM(amount) FROM data GROUP BY region"}
  ],
  "issues": [
    {"what": "Total rows were mixed in.", "effect": "Sums would double count.", "did": "Removed them.", "sql": "SELECT * FROM raw WHERE region = 'Total'"}
  ]
}
```

- `as` is money, percent, times, decimal, plain or left out for whole numbers. Use plain for years.
- Each fact query returns exactly one value.
- Each test query returns option and score. The highest score wins, so flip the sign when lower is better. `recommend` must match one of the option names.
- Give at least three tests that could prove you wrong: leave out the largest row, use only recent data, use a different measure, or regroup the options. Don't pick tests because they agree.
- A winner that leads by under 10% is reported as too close to call. Set `tie` to change that, and give the reason in the memo.
- If a test flips, explain it in the memo and then set `"flips_explained": true`.
- `issues` covers only the problems that could have changed the answer, usually two to four. Its optional query shows sample rows.

## memo.py

```python
#!/usr/bin/env python3
"""Checks a messy spreadsheet and builds a decision memo whose numbers can all be traced.

  python3 memo.py check FILE [--sheet NAME]          list what is wrong with the file
  python3 memo.py query FILE "SELECT ..."            try a query (tables: data, raw)
  python3 memo.py build CASE.json                    run the case, write memo.html and memo.md

Needs Python 3.9 or newer. Only .xlsx files need a package (openpyxl).
"""
import csv, html, json, re, sqlite3, statistics, sys
from collections import Counter, defaultdict
from datetime import date, datetime
from pathlib import Path

EMPTY = {"", "na", "n/a", "#n/a", "null", "none", "nan", "-", "--", "tbd", "?"}
UNKNOWN = re.compile(r"\b(undetermined|unknown|unclassified|not (stated|known|recorded)|under investigation)\b", re.I)
DATES = ["%Y-%m-%dT%H:%M:%S", "%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%d", "%Y/%m/%d",
         "%m/%d/%Y", "%d/%m/%Y", "%m/%d/%Y %H:%M", "%d/%m/%Y %H:%M", "%d-%b-%Y", "%d-%b-%y", "%b %d, %Y", "%d %b %Y"]


# ---------- reading ----------
def read_rows(path, sheet=None):
    path = Path(path)
    if path.suffix.lower() in (".xlsx", ".xlsm"):
        from openpyxl import load_workbook
        book = load_workbook(path, data_only=True, read_only=True)
        ws = book[sheet] if sheet else book.worksheets[0]
        rows = [["" if c is None else c.isoformat() if isinstance(c, (date, datetime)) else str(c) for c in r]
                for r in ws.iter_rows(values_only=True)]
        others = [n for n in book.sheetnames if n != ws.title]
        return rows, others
    raw = path.read_bytes()
    for enc in ("utf-8-sig", "cp1252", "latin-1"):
        try:
            text = raw.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    try:
        dialect = csv.Sniffer().sniff(text[:20000], ",;\t|")
        delim = dialect.delimiter
    except csv.Error:
        delim = ","
    return list(csv.reader(text.splitlines(keepends=True), delimiter=delim)), []


def number(s):
    t = s.strip().replace(",", "").replace("$", "").replace("€", "").replace("£", "")
    neg = t.startswith("(") and t.endswith(")")
    t = t.strip("()").strip()
    if t.endswith("%"):
        t, div = t[:-1], 100
    else:
        div = 1
    if not re.fullmatch(r"[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?", t, re.I):
        return None
    v = float(t) / div
    v = -v if neg else v
    return int(v) if v == int(v) and abs(v) < 1e15 else v


def date_format(values):
    """The one format that reads most of a column, and whether day and month could be swapped."""
    sample = values[:3000]
    best, score = None, 0
    for f in DATES:
        n = 0
        for v in sample:
            try:
                datetime.strptime(v, f); n += 1
            except ValueError:
                pass
        if n > score:
            best, score = f, n
    return (best, score / len(sample)) if sample else (None, 0)


def to_date(v, f):
    try:
        if f.startswith("%Y-%m-%d"):        # same answer as strptime, much faster
            return datetime.fromisoformat(v.strip())
        return datetime.strptime(v.strip(), f)
    except ValueError:
        return None


class Table:
    def __init__(self, path, sheet=None):
        rows, self.other_sheets = read_rows(path, sheet)
        rows = [r for r in rows if any(c.strip() for c in r)]
        if not rows:
            sys.exit("The file has no rows.")
        width = Counter(len([c for c in r if c.strip()]) for r in rows[:200]).most_common(1)[0][0]
        self.skipped = next((i for i, r in enumerate(rows[:30])
                             if len([c for c in r if c.strip()]) >= max(2, width * .8)
                             and not any(number(c) is not None for c in r if c.strip())), 0)
        head, body = rows[self.skipped], rows[self.skipped + 1:]
        while head and not head[-1].strip() and all(len(r) < len(head) or not r[len(head) - 1].strip() for r in body):
            head = head[:-1]
        names, self.header = [], [h.strip() for h in head]
        for i, h in enumerate(self.header):
            n = re.sub(r"\W+", "_", h.lower()).strip("_") or f"column_{i + 1}"
            n = "c_" + n if n[0].isdigit() else n
            while n in names:
                n += "_2"
            names.append(n)
        self.names = names
        self.rows = [(r + [""] * len(names))[:len(names)] for r in body]
        self.long_rows = sum(1 for r in body if any(c.strip() for c in r[len(names):]))
        self.kind, self.fmt, self.bad = {}, {}, {}
        for i, n in enumerate(names):
            vals = [r[i].strip() for r in self.rows if r[i].strip().lower() not in EMPTY]
            nums = sum(number(v) is not None for v in vals)
            f, share = date_format(vals)
            if vals and nums / len(vals) >= .9 and not any(re.fullmatch(r"0\d+", v) for v in vals):
                self.kind[n] = "number"
                self.bad[n] = Counter(v for v in vals if number(v) is None)
            elif vals and share >= .8:
                self.kind[n], self.fmt[n] = "date", f
                self.bad[n] = Counter(v for v in vals if to_date(v, f) is None)
            else:
                self.kind[n] = "text"

    def value(self, n, s):
        t = s.strip()
        if t.lower() in EMPTY:
            return None
        if self.kind[n] == "number":
            return number(t)
        if self.kind[n] == "date":
            d = to_date(t, self.fmt[n])
            return d.isoformat(sep=" ") if d else None
        return t

    def database(self):
        db = sqlite3.connect(":memory:")
        db.create_aggregate("median", 1, Median)
        cols = ", ".join(f'"{n}"' for n in self.names)
        marks = ", ".join("?" * (len(self.names) + 1))
        for t in ("raw", "data"):
            db.execute(f"CREATE TABLE {t} (row_no, {cols})")
        first = self.skipped + 2
        db.executemany(f"INSERT INTO raw VALUES ({marks})", ([i + first, *r] for i, r in enumerate(self.rows)))
        db.executemany(f"INSERT INTO data VALUES ({marks})",
                       ([i + first, *(self.value(n, c) for n, c in zip(self.names, r))] for i, r in enumerate(self.rows)))
        return db


class Median:
    def __init__(self): self.v = []
    def step(self, x):
        if x is not None: self.v.append(x)
    def finalize(self): return statistics.median(self.v) if self.v else None


# ---------- checking ----------
def check(t):
    """Returns (weight, column, message) for each problem, biggest first."""
    out, n = [], len(t.rows)
    add = lambda w, c, m: out.append((w, c, m))
    pct = lambda a, b: f"{a / b:.0%}" if b else "0%"
    if t.skipped:
        add(3, "(file)", f"{t.skipped} row(s) sit above the real header and were skipped.")
    if t.other_sheets:
        add(3, "(file)", f"Other sheets were not read: {', '.join(t.other_sheets)}.")
    if t.long_rows:
        add(8, "(file)", f"{t.long_rows} row(s) have more cells than the header. Values may have shifted sideways.")
    dup = n - len({tuple(c.strip() for c in r) for r in t.rows})
    if dup:
        add(9, "(file)", f"{dup} row(s) are exact copies of another row.")
    totals = [i for i, r in enumerate(t.rows) if any(re.fullmatch(r"(grand |sub ?-?)?totals?:?", c.strip(), re.I) for c in r[:3])]
    if totals:
        add(10, "(file)", f"{len(totals)} total row(s) are mixed in with the data, first at row {totals[0] + t.skipped + 2}. Sums would double count.")

    col = {c: [r[i].strip() for r in t.rows] for i, c in enumerate(t.names)}
    dates = {c: [to_date(v, t.fmt[c]) if v else None for v in col[c]] for c in t.names if t.kind[c] == "date"}
    main = max(dates, key=lambda c: sum(d is not None for d in dates[c]), default=None)
    period, periods = None, []
    if main:
        years = {d.year for d in dates[main] if d}
        cut = (lambda d: str(d.year)) if len(years) >= 3 else (lambda d: d.strftime("%Y-%m"))
        period = [cut(d) if d else None for d in dates[main]]
        size = Counter(p for p in period if p)
        periods = sorted(p for p in size if size[p] >= 10)

    for c in t.names:
        v = col[c]
        full = [x for x in v if x.lower() not in EMPTY]
        blank = n - len(full)
        if not full:
            add(2, c, "The column is empty.")
            continue
        for b, m in (t.bad.get(c) or {}).items() if len(t.bad.get(c) or {}) <= 3 else []:
            add(7, c, f"{m} cell(s) hold \"{b}\" in a {t.kind[c]} column and will read as blank.")
        if len(t.bad.get(c) or {}) > 3:
            add(7, c, f"{sum(t.bad[c].values())} cells do not read as a {t.kind[c]}, such as {', '.join(repr(x) for x in list(t.bad[c])[:3])}.")

        # blanks, and whether they started or stopped at some point
        drift = False
        if blank and len(periods) >= 3:
            miss = Counter(p for p, x in zip(period, v) if x.lower() in EMPTY)
            share = {p: miss[p] / size[p] for p in periods}
            if max(share.values()) - min(share.values()) >= .5:
                drift = True
                add(9, c, "How often it is blank changes over time: " + ", ".join(f"{p} {share[p]:.0%}" for p in periods) + ".")
        if blank and not drift and blank / n >= .02:
            add(4 if blank / n < .3 else 6, c, f"{blank:,} of {n:,} are blank ({pct(blank, n)}).")

        if t.kind[c] == "text":
            seen = Counter(full)
            unk = sum(m for x, m in seen.items() if UNKNOWN.search(x))
            if unk / n >= .05:
                add(7, c, f"{unk:,} rows ({pct(unk, n)}) are filled in but mean \"don't know\", such as \"{next(x for x in seen if UNKNOWN.search(x))}\".")
            if len(seen) <= max(400, n * .05):
                raw = Counter(r[t.names.index(c)] for r in t.rows if r[t.names.index(c)].strip())
                groups = defaultdict(set)
                for x in raw:
                    code = re.match(r"\s*(\d+)\s*[-:]\s*\D", x)
                    groups["#" + str(int(code[1])) if code else re.sub(r"[\W_]+", "", x.lower())].add(x)
                same = sorted((g for g in groups.values() if len(g) > 1), key=lambda g: -sum(raw[x] for x in g))
                if same:
                    eg = sorted(same[0], key=lambda x: -raw[x])[:2]
                    add(8, c, f"{len(same)} label(s) are written more than one way, such as " + " and ".join(f'"{x}" ({raw[x]:,})' for x in eg) + ".")
                if len(periods) >= 4 and len(seen) <= 400:
                    span = defaultdict(set)
                    for p, x in zip(period, v):
                        if p in size and size[p] >= 10 and x.lower() not in EMPTY:
                            span[x].add(p)
                    busy = [x for x in span if seen[x] >= 20]
                    best = max(((len([x for x in busy if max(span[x]) < p]), len([x for x in busy if min(span[x]) >= p]), p)
                                for p in periods[1:]), key=lambda z: min(z[0], z[1]))
                    if min(best[:2]) >= 2:
                        add(10, c, f"The label list changed at {best[2]}: {best[0]} labels stop before it and {best[1]} first appear from it on. A filter on one label misses a side.")
        ids = c in ("id", "_id") or re.search(r"(^|_)(id|number|no|ref|code)$", c)
        if ids and len(full) > 20 and .9 < len(set(full)) / len(full) < 1:
            add(8, c, f"It looks like an ID, but {len(full) - len(set(full)):,} value(s) repeat.")

        if t.kind[c] == "number" and not ids:
            nums = [(number(x), i) for i, x in enumerate(v) if x.lower() not in EMPTY and number(x) is not None]
            pos = [x for x, _ in nums if x > 0]
            neg = [x for x, _ in nums if x < 0]
            if neg and len(neg) / len(nums) < .05:
                add(7, c, f"{len(neg)} value(s) are negative, lowest {min(neg):,}.")
            total = sum(pos)
            if len(pos) >= 30 and total and max(pos) >= 20 * statistics.median(pos):
                big, i = max(nums)
                bits = []
                if big / total >= .02:
                    bits.append(f"{big / total:.0%} of the column total")
                if period and period[i] in size:
                    pt = sum(x for x, j in nums if x > 0 and period[j] == period[i])
                    if big / pt >= .1:
                        bits.append(f"{big / pt:.0%} of {period[i]}")
                if bits:
                    add(9, c, f"One row (row {i + t.skipped + 2}) holds {big:,}, which is {' and '.join(bits)}. Test the answer without it.")
            if len(pos) >= 50 and min(pos) < 1000 <= max(pos):
                r = sum(1 for x in pos if x >= 100 and x % 100 == 0) / max(1, sum(1 for x in pos if x >= 100))
                if r >= .8:
                    add(5, c, f"{r:.0%} of values over 100 are round hundreds, so these are estimates and not measured amounts.")
        if t.kind[c] == "date":
            ds = [d for d in dates[c] if d]
            late = sum(d > datetime.now() for d in ds)
            if late:
                add(6, c, f"{late} date(s) are in the future.")
            if t.fmt[c].startswith(("%m/%d", "%d/%m")) and all(d.day <= 12 for d in ds):
                add(8, c, "Day and month can't be told apart. Every date reads both ways.")
    for a in dates:
        for b in dates:
            both = [(x, y) for x, y in zip(dates[a], dates[b]) if x and y]
            wrong = sum(y < x for x, y in both)
            if a != b and len(both) >= 50 and 0 < wrong / len(both) <= .05 and sum(y > x for x, y in both) / len(both) > .5:
                add(6, b, f"{wrong} row(s) have it earlier than {a}, though it normally comes after.")
    if len(periods) >= 3 and main:
        last = [d for d, p in zip(dates[main], period) if p == periods[-1]]
        if len(periods[-1]) == 4 and max(last).month < 12:
            add(8, main, f"{periods[-1]} is a part year. It stops in {max(last):%B}.")
    merged = defaultdict(list)          # the same problem in many columns is one finding
    for w, c, m in out:
        merged[(w, m)].append(c)
    return sorted(((w, ", ".join(cs), m) for (w, m), cs in merged.items()), key=lambda x: -x[0])


# ---------- building ----------
def show(v, style):
    if v is None:
        raise SystemExit("A fact came back empty. Fix its query.")
    if isinstance(v, str):
        return v
    sign, a = "-" if v < 0 else "", abs(v)
    if style == "money":
        return f"{sign}${a / 1e6:,.1f} million" if a >= 1e6 else f"{sign}${a:,.0f}"
    if style == "percent":
        return f"{v:.0%}"
    if style == "times":
        return f"{v:.1f} times"
    if style == "decimal":
        return f"{v:,.1f}"
    if style == "plain":
        return str(v)
    return f"{v:,.0f}"


NUM = re.compile(r"\{\{\s*([\w-]+)\s*\}\}")
WORDS = re.compile(r"\b(two|three|four|five|six|seven|eight|nine|ten|dozen|half|third|quarter|twice|double|triple|most|majority|hundreds?|thousands?|millions?)\b", re.I)


def build(case_path):
    case_path = Path(case_path)
    case = json.loads(case_path.read_text(encoding="utf-8"))
    here = case_path.parent
    t = Table(here / case["file"], case.get("sheet"))
    db = t.database()
    log, problems, words = [], [], set()

    for s in case.get("cleaning", []):
        before = db.total_changes
        db.execute(s["sql"])
        rows = db.total_changes - before
        makes = s["sql"].lstrip().upper().startswith(("CREATE", "ALTER"))
        if not rows and not makes:
            problems.append(f"Cleaning step changed nothing: {s['why']}")
        log.append({**s, "rows": None if makes else rows})
    db.commit()
    db.execute("PRAGMA query_only = ON")

    facts = {}
    for k, f in case["facts"].items():
        if "value" in f:
            if not f.get("source"):
                problems.append(f"Fact {k} was typed in and gives no source.")
            facts[k] = {**f, "text": show(f["value"], f.get("as")), "given": True}
        else:
            got = db.execute(f["sql"]).fetchall()
            if len(got) != 1 or len(got[0]) != 1:
                problems.append(f"Fact {k} should return one value and returned {len(got)} row(s).")
                continue
            facts[k] = {**f, "text": show(got[0][0], f.get("as")), "given": False}

    used = set()
    def prose(text, where):
        """No digit may be typed by hand. Every one has to come from a fact."""
        bare = NUM.sub("", text)
        for d in re.findall(r"\S*\d\S*", bare):
            problems.append(f"{where}: \"{d}\" was typed by hand. Make it a fact.")
        words.update(f"{where}: \"{w[0]}\"" for w in WORDS.finditer(bare))
        for k in NUM.findall(text):
            used.add(k)
            if k not in facts:
                problems.append(f"{where}: there is no fact called {k}.")
        return text

    memo = (here / case.get("memo", "memo-draft.md")).read_text(encoding="utf-8")
    prose(memo, "memo")
    issues = []
    for i in case.get("issues", []):
        for k in ("what", "effect", "did"):
            prose(i[k], "issue")
        cur = db.execute(i["sql"]) if i.get("sql") else None
        issues.append({**i, "cols": [c[0] for c in cur.description] if cur else [], "sample": cur.fetchall()[:12] if cur else []})

    tests = []
    pick = case["recommend"]
    for s in case.get("tests", []):
        got = [r for r in db.execute(s["sql"]).fetchall() if r[1] is not None]
        got.sort(key=lambda r: -r[1])
        names = [r[0] for r in got]
        if pick not in names or len(got) < 2:
            problems.append(f"Test \"{s['name']}\" must score {pick} against another option.")
            continue
        top, second = got[0], got[1]
        gap = (top[1] - second[1]) / top[1] if top[1] else 0
        verdict = "close" if gap < case.get("tie", .1) else "holds" if top[0] == pick else "flips"
        tests.append({"name": s["name"], "sql": s["sql"], "verdict": verdict, "gap": gap,
                      "scores": [(o, show(x, s.get("as"))) for o, x in got]})
    if len(tests) < 3:
        problems.append("Try the answer at least three other ways.")
    flips = [x["name"] for x in tests if x["verdict"] == "flips"]
    if flips and not case.get("flips_explained"):
        problems.append("The answer flips in: " + "; ".join(flips) + ". Say so in the memo, then set flips_explained to true.")

    print(f"{len(facts)} facts, {len(used)} used. Tests: " + ", ".join(f"{sum(x['verdict'] == k for x in tests)} {k}" for k in ("holds", "close", "flips")))
    for x in tests:
        print(f"  {x['verdict']:6} {x['name']}: " + ", ".join(f"{o} {s}" for o, s in x["scores"][:4]))
    if words:
        print("Number words to check by eye: " + "; ".join(sorted(words)))
    if set(facts) - used:
        print("Unused facts: " + ", ".join(sorted(set(facts) - used)))
    if problems:
        print("\nNOT BUILT")
        sys.exit("\n".join("- " + p for p in dict.fromkeys(problems)))

    plain = lambda s: NUM.sub(lambda m: facts[m[1]]["text"], s)
    out = here / case.get("out", "memo")
    md = plain(memo).rstrip() + "\n\n## Does the answer hold?\n\n" + "\n".join(
        f"- {x['name']}: {LABEL[x['verdict']]} ({', '.join(f'{o} {s}' for o, s in x['scores'][:3])})" for x in tests)
    if issues:
        md += "\n\n## What was wrong with the spreadsheet\n\n" + "\n".join(f"- {plain(i['what'])} {plain(i['effect'])} {plain(i['did'])}" for i in issues)
    out.with_suffix(".md").write_text(md + "\n", encoding="utf-8")
    out.with_suffix(".html").write_text(page(memo, facts, issues, tests, log, case, len(t.rows)), encoding="utf-8")
    print(f"Wrote {out.with_suffix('.html')} and {out.with_suffix('.md')}")


LABEL = {"holds": "Holds", "close": "Too close to call", "flips": "Flips"}


def page(memo, facts, issues, tests, log, case, nrows):
    e = lambda s: html.escape(str(s))
    def line(s):
        s = re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", e(s))
        return NUM.sub(lambda m: f'<button class="n{" given" if facts[m[1]]["given"] else ""}" data-k="{m[1]}">{e(facts[m[1]]["text"])}</button>', s)
    body, items = [], []
    def flush():
        if items:
            body.append("<ul>" + "".join(f"<li>{line(x)}</li>" for x in items) + "</ul>"); items.clear()
    for block in re.split(r"\n\s*\n", memo.strip()):
        for ln in ([block] if not re.search(r"^(#|- )", block, re.M) else block.split("\n")):
            if ln.startswith("- "):
                items.append(ln[2:]); continue
            flush()
            h = re.match(r"(#+) (.*)", ln)
            body.append(f"<h{len(h[1])}>{line(h[2])}</h{len(h[1])}>" if h else f"<p>{line(' '.join(ln.split()))}</p>")
        flush()
    grid = lambda cols, rows: '<div class="scroll"><table class="bar"><tr>' + "".join(f"<th{' class=num' if rows and isinstance(rows[0][i], (int, float)) else ''}>{e(c)}</th>" for i, c in enumerate(cols)) + "</tr>" + "".join(
        "<tr>" + "".join(f"<td{' class=num' if isinstance(c, (int, float)) else ''}>{'<em>blank</em>' if c in (None, '') else e(f'{c:,}' if isinstance(c, (int, float)) and abs(c) > 9999 else c)}</td>" for c in r) + "</tr>" for r in rows) + "</table></div>"
    iss = "".join(f"<article><div><h3>{line(i['what'])}</h3><p>{line(i['effect'])}</p><p class=did>{line(i['did'])}</p></div>{grid(i['cols'], i['sample']) if i['cols'] else ''}</article>" for i in issues)
    tst = "".join(f"<tr class={x['verdict']}><th>{e(x['name'])}</th><td>{'<br>'.join(f'{e(o)} <b>{e(s)}</b>' for o, s in x['scores'][:3])}</td><td class=v>{LABEL[x['verdict']]}</td></tr>" for x in tests)
    count = lambda r: "" if r is None else f" ({r:,} rows)"
    steps = "".join(f"<li>{e(s['why'])}{count(s['rows'])}<code>{e(s['sql'])}</code></li>" for s in log)
    data = {k: {"text": f["text"], "label": f.get("label", k), "how": f.get("source") if f["given"] else f["sql"], "given": f["given"]} for k, f in facts.items()}
    title = re.sub(r"^#+ ", "", plain_title(memo, facts))
    return (TEMPLATE.replace("%TITLE%", e(title)).replace("%ASK%", e(case.get("question", ""))).replace("%SOURCE%", e(case.get("source", case["file"])))
            .replace("%ROWS%", f"{nrows:,}").replace("%MEMO%", "\n".join(body)).replace("%TESTS%", tst)
            .replace("%ISSUES%", f"<section class=issues><h2>What was wrong with the spreadsheet</h2>{iss}</section>" if iss else "")
            .replace("%STEPS%", f"<section class=steps><h2>Every change made to the data</h2><ol>{steps}</ol></section>" if steps else "")
            .replace("%DATA%", json.dumps(data).replace("<", "\\u003c")))


def plain_title(memo, facts):
    return NUM.sub(lambda m: facts[m[1]]["text"], memo.strip().split("\n")[0])


TEMPLATE = """<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>%TITLE%</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Faustina:wght@400;600;700&family=Pragati+Narrow:wght@400;700&display=swap" rel="stylesheet">
<style>
:root{--ink:#17211b;--soft:#4c5a51;--green:#1d6b43;--bar:#e3f0e2;--rule:#b9cdb9;--red:#b3261e;--amber:#8a5a00;color-scheme:light}
*{box-sizing:border-box}body{margin:0;background:#fff;color:var(--ink);font:400 1.125rem/1.55 Faustina,Georgia,serif}
.wrap{max-width:68rem;margin:0 auto;padding:0 1.25rem}
h1,h2,h3{line-height:1.2;text-wrap:balance;margin:0}h1{font-size:clamp(1.9rem,4.6vw,2.9rem);font-weight:700;letter-spacing:-.01em}
h2{font-size:1.45rem}h3{font-size:1.12rem}p,ul{margin:.6rem 0 0}ul{padding-left:1.15rem}li{margin:.35rem 0}
.top{border-bottom:3px solid var(--ink);padding:2rem 0 1rem}.top dl{display:grid;grid-template-columns:auto 1fr;gap:.15rem 1rem;margin:0}
.top dt{color:var(--soft)}.top dd{margin:0}
.sheet{display:grid;grid-template-columns:minmax(0,1fr) 19rem;gap:3rem;padding:2rem 0 3rem;align-items:start}
.memo{max-width:40rem}.memo h2{margin-top:1.9rem}
.n{font:inherit;font-weight:600;color:var(--green);background:none;border:0;border-bottom:1.5px solid var(--green);padding:0;cursor:pointer}
.n.given{color:var(--amber);border-bottom-style:dashed;border-color:var(--amber)}
.n:hover,.n[aria-pressed=true]{background:var(--green);color:#fff}.n.given:hover,.n.given[aria-pressed=true]{background:var(--amber)}
:focus-visible{outline:3px solid #2f6fd0;outline-offset:2px}
.slip{position:sticky;top:1rem;background:var(--bar);padding:1rem 1.1rem;font-family:'Pragati Narrow',Arial Narrow,sans-serif;line-height:1.35}
.slip b{display:block;font-size:2rem;line-height:1.1}.slip p{margin:.3rem 0 0}.slip code{display:block;margin-top:.7rem;padding-top:.7rem;border-top:1px solid var(--rule);max-height:18rem;overflow:auto}
code{font:.84rem/1.5 ui-monospace,Menlo,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}
section{border-top:1px solid var(--rule);padding:2.2rem 0}
table{border-collapse:collapse;font-family:'Pragati Narrow',Arial Narrow,sans-serif;font-size:1.1rem;line-height:1.3}
.tests{width:100%;margin-top:1rem}.tests th{text-align:left;font-weight:400;width:46%}.tests td,.tests th{padding:.55rem .8rem .55rem 0;border-top:1px solid var(--rule);vertical-align:top}
.v{font-weight:700;white-space:nowrap}.holds .v{color:var(--green)}.close .v{color:var(--amber)}.flips .v{color:var(--red)}
.issues article{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.15fr);gap:2rem;margin-top:1.8rem;align-items:start}.did{color:var(--green)}
.scroll{overflow-x:auto}.bar{width:100%}.bar th{text-align:left;vertical-align:bottom;color:var(--soft);font-weight:400}.bar td,.bar th{padding:.25rem .6rem}.bar tr:nth-child(even) td{background:var(--bar)}
.bar .num{text-align:right;font-variant-numeric:tabular-nums}.bar em{color:var(--red);font-style:normal}
.steps code{display:block;color:var(--soft);margin:.2rem 0 .8rem}
@media(max-width:52rem){.sheet{grid-template-columns:minmax(0,1fr);gap:1.5rem}.slip{position:sticky;top:auto;bottom:0;order:2;margin:0 -1.25rem;max-height:42vh;overflow:auto}.slip code{max-height:none}.tests tr{display:grid;grid-template-columns:1fr auto;border-top:1px solid var(--rule);padding:.6rem 0}.tests td,.tests th{border:0;padding:.1rem 0;width:auto}.tests th{grid-column:1/3;font-weight:700}.issues article{grid-template-columns:minmax(0,1fr);gap:.8rem}}
@media print{.slip{display:none}.sheet{display:block}.n{color:inherit}}
</style></head><body>
<!--BEFORE-->
<div class="wrap">
<div class="top"><dl><dt>Question</dt><dd>%ASK%</dd><dt>Data</dt><dd>%SOURCE%, %ROWS% rows</dd></dl></div>
<div class="sheet"><div class="memo">
%MEMO%
</div><aside class="slip" aria-live="polite" id="slip"><p>Pick any underlined number to see how it was worked out.</p></aside></div>
<section><h2>Does the answer hold?</h2><p>The same question, worked out other ways.</p><div class="scroll"><table class="tests">%TESTS%</table></div></section>
%ISSUES%%STEPS%
</div>
<!--AFTER-->
<script>
const F=%DATA%,slip=document.getElementById('slip');
document.querySelectorAll('.n').forEach(b=>b.onclick=()=>{const f=F[b.dataset.k];
document.querySelectorAll('.n').forEach(x=>x.setAttribute('aria-pressed',x===b));
slip.replaceChildren();const put=(t,s)=>{const n=document.createElement(t);n.textContent=s;slip.append(n)};
put('b',f.text);put('p',f.label);if(f.given)put('p','Not from the spreadsheet:');put('code',f.how)});
</script></body></html>
"""


def main():
    a = sys.argv[1:]
    sheet = a[a.index("--sheet") + 1] if "--sheet" in a else None
    if len(a) >= 2 and a[0] == "check":
        t = Table(a[1], sheet)
        print(f"{len(t.rows):,} rows, {len(t.names)} columns\n")
        for c in t.names:
            print(f"  {c} ({t.kind[c]})")
        found = check(t)
        print(f"\n{len(found)} problem(s), most serious first\n")
        for w, c, m in found:
            print(f"- [{c}] {m}")
    elif len(a) >= 3 and a[0] == "query":
        cur = Table(a[1], sheet).database().execute(a[2])
        print(" | ".join(c[0] for c in cur.description))
        for r in cur.fetchmany(200):
            print(" | ".join("" if c is None else str(c) for c in r))
    elif len(a) == 2 and a[0] == "build":
        build(a[1])
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main()
```
