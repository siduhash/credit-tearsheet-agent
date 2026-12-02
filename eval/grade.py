"""Grade model answers against the hand-built answer key.

  python eval/grade.py sheet --key answer_keys/answer_key.xlsx
      Writes eval/grading_sheet.xlsx: one row per model answer, shuffled within each field and labelled
      Answer 1/2/3 so the grader can't tell which model wrote it. Answers that can be scored by rule
      (absences, numbers, names) are pre-scored. The rest wait for a verdict.
      The answer -> model mapping goes to eval/blind_map.json (don't open it until grading is done).

  python eval/grade.py score --key answer_keys/answer_key.xlsx
      Reads the verdicts and writes results/scorecard.json and results/scorecard.md.

Agreements with no answers on their key tab are graded by adjudication: the grader checks each
answer against the agreement itself, using the quoted clause and section as the starting point.
"""
import argparse
import csv
import difflib
import json
import random
import re
from datetime import datetime
from pathlib import Path

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.worksheet.datavalidation import DataValidation

ROOT = Path(__file__).resolve().parents[1]
SHEET = ROOT / "eval" / "grading_sheet.xlsx"
BLIND = ROOT / "eval" / "blind_map.json"
SCORE = {"Correct": 1.0, "Partial": 0.5, "Wrong": 0.0}
VERDICTS = ["Correct", "Partial", "Wrong", "Key error"]


# ---------- loading ----------
def load_schema():
    s = json.loads((ROOT / "schema" / "fields.json").read_text())
    return {f["id"]: f for f in s["fields"]}, s["groups"]


def load_agreements():
    with open(ROOT / "data" / "agreements.csv", newline="") as fh:
        return list(csv.DictReader(fh))


def tab_name(a):
    return f"{a['id']} {a['company'].split()[0].rstrip(',')}"


def load_key(path, agreements):
    """{slug: {field_id: {present, value, section, notes}} or None if the tab is blank}, {slug: minutes}"""
    wb = load_workbook(path, data_only=True)
    keys, minutes = {}, {}
    for a in agreements:
        ws = wb[tab_name(a)]
        rows = {}
        for r in range(8, ws.max_row + 1):
            fid = ws.cell(r, 3).value
            if not fid:
                continue
            present = (ws.cell(r, 7).value or "").strip().upper()[:1]
            rows[fid] = {
                "present": present if present in ("Y", "N") else None,
                "value": str(ws.cell(r, 8).value or "").strip(),
                "section": str(ws.cell(r, 9).value or "").strip(),
                "notes": str(ws.cell(r, 10).value or "").strip(),
            }
        keys[a["slug"]] = rows if any(v["present"] for v in rows.values()) else None
        total = 0.0
        if "Timer" in wb.sheetnames:
            tm = wb["Timer"]
            for r in range(3, tm.max_row + 1):
                if tm.cell(r, 1).value == tab_name(a) and tm.cell(r, 3).value and tm.cell(r, 4).value:
                    total += (tm.cell(r, 4).value - tm.cell(r, 3).value).total_seconds() / 60
        minutes[a["slug"]] = round(total) if total else None
    return keys, minutes


def load_runs():
    """{model_label: {slug: answers.json dict}}"""
    out = {}
    for mdir in sorted(p for p in (ROOT / "runs").iterdir() if p.is_dir() and not p.name.startswith((".", "_"))):
        for adir in sorted(p for p in mdir.iterdir() if p.is_dir()):
            f = adir / "answers.json"
            if f.exists():
                out.setdefault(mdir.name, {})[adir.name] = json.loads(f.read_text())
    return out


def run_stats(model, slug):
    """Tokens, cost, calls, retries and wall time from the per-group run files."""
    s = {"calls": 0, "retries": 0, "input_tokens": 0, "output_tokens": 0, "cost_usd": 0.0, "seconds": 0.0}
    for g in sorted((ROOT / "runs" / model / slug).glob("[A-Z].json")):
        d = json.loads(g.read_text())
        for i, att in enumerate(d.get("attempts", [])):
            u = att.get("usage", {}) or {}
            s["calls"] += 1
            s["retries"] += 1 if i > 0 else 0
            s["input_tokens"] += u.get("prompt_tokens", 0) or 0
            s["output_tokens"] += u.get("completion_tokens", 0) or 0
            s["cost_usd"] += u.get("cost", 0) or 0
            s["seconds"] += (att.get("ms", 0) or 0) / 1000
    return s


# ---------- rule-based scoring ----------
def section_label(text):
    m = re.search(r"(\d{1,2})\.(\d{1,3})", text or "")
    return f"{int(m.group(1))}.{int(m.group(2))}" if m else None


def section_labels(text):
    """All section labels in a cell such as '6.10; 7.01(d)' -> {'6.10', '7.1'}."""
    return {f"{int(a)}.{int(b)}" for a, b in re.findall(r"(\d{1,2})\.(\d{1,3})", text or "")}


def numbers(text):
    return {float(x.replace(",", "")) for x in re.findall(r"\d[\d,]*\.?\d*", text or "")}


def as_date(text):
    t = re.sub(r"\s+", " ", (text or "").strip())
    for fmt in ("%Y-%m-%d", "%B %d, %Y", "%b %d, %Y", "%m/%d/%Y", "%B %d,%Y"):
        try:
            return datetime.strptime(t, fmt).date()
        except ValueError:
            pass
    return None


def norm_text(t):
    t = (t or "").lower().replace("’", "'")
    t = re.sub(r"[^a-z0-9.& ]+", " ", t)
    return re.sub(r"\s+", " ", t).strip()


def auto_verdict(field, key, ans):
    """(verdict, reason) when a rule can decide, else (None, reason)."""
    if key is None or key["present"] is None:
        return None, "adjudicate against the agreement"
    found = bool(ans.get("found"))
    if key["present"] == "N":
        if not found:
            return "Correct", "both say not in agreement"
        # Models sometimes mark found=true but answer "N/A" or "no call protection": a person decides.
        return None, "key says not in agreement; does the answer also say none?"
    if not found:
        # The key's value can itself be a qualified "no" (e.g. no general free-and-clear basket): a person decides.
        return None, "answer says not found; key has a value: check"
    if field["grading"] == "auto_number":
        # The key's first number is the headline (e.g. "1.00% p.a., quarterly (...)" -> 1.00).
        m = re.search(r"\d[\d,]*\.?\d*", key["value"] or "")
        if m and float(m.group(0).replace(",", "")) in numbers(ans.get("value")):
            return "Correct", "headline number matches"
        return None, "numbers differ: check"
    if field["grading"] == "auto_text":
        if field["id"] == "A4":
            kd, ad = as_date(key["value"]), as_date(ans.get("value"))
            if kd and ad:
                return ("Correct", "same date") if kd == ad else ("Wrong", "different date")
        k, a = norm_text(key["value"]), norm_text(ans.get("value"))
        if k and a and (k in a or a in k or difflib.SequenceMatcher(None, k, a).ratio() >= 0.85):
            return "Correct", "text matches"
        return None, "text differs: check"
    return None, "judgment field"


# ---------- grading sheet ----------
def cmd_sheet(key_path):
    fields, _ = load_schema()
    agreements = load_agreements()
    keys, _ = load_key(key_path, agreements)
    runs = load_runs()
    if not runs:
        raise SystemExit("No runs found under runs/<model>/<agreement>/answers.json")
    rng = random.Random(20261127)
    rows, blind = [], {}
    for a in agreements:
        slug = a["slug"]
        key = keys.get(slug)
        for fid, f in fields.items():
            answers = []
            for model, by_slug in runs.items():
                if slug not in by_slug:
                    continue
                ans = next((x for x in by_slug[slug]["answers"] if x["field_id"] == fid), None)
                if ans:
                    answers.append((model, ans))
            rng.shuffle(answers)
            # Identical answers (same found flag, same value text) share one row and one verdict.
            groups_ = []
            for model, ans in answers:
                sig = (bool(ans.get("found")), norm_text(ans.get("value")))
                hit = next((g for g in groups_ if g[0] == sig), None)
                if hit:
                    hit[1].append(model)
                else:
                    groups_.append((sig, [model], ans))
            for n, (_, models_, ans) in enumerate(groups_, start=1):
                rid = f"{slug}|{fid}|{n}"
                blind[rid] = models_
                k = key.get(fid) if key else None
                verdict, reason = auto_verdict(f, k, ans)
                label = f"Answer {n}" + (f" (same as {len(models_) - 1} other)" if len(models_) > 1 else "")
                rows.append([
                    rid, a["company"], fid, f["label"],
                    (k or {}).get("present") or ("(adjudicate)" if key is None else ""),
                    (k or {}).get("value", ""), (k or {}).get("section", ""), (k or {}).get("notes", ""),
                    label, "Y" if ans.get("found") else "N", ans.get("value", ""), ans.get("section", ""),
                    ans.get("quote", ""), ans.get("note", ""), ans.get("check", {}).get("status", ""), verdict or "", reason, "", "",
                ])
    wb = Workbook()
    ws = wb.active
    ws.title = "Grade"
    head = ["Row ID", "Agreement", "Field ID", "Field", "Key: in agreement?", "Key: value", "Key: section", "Key: notes",
            "Answer", "Found?", "Answer value", "Answer section", "Answer quote", "Model note", "Quote check",
            "Auto verdict", "Why", "Your verdict", "Notes"]
    widths = [22, 16, 7, 20, 9, 34, 12, 30, 9, 7, 38, 13, 44, 26, 13, 11, 20, 12, 24]
    # column positions (1-based) used below and when scoring
    COL_AUTO, COL_WHY, COL_VERDICT, COL_NOTES = 16, 17, 18, 19
    hdr_fill = PatternFill("solid", fgColor="1F3864")
    yellow = PatternFill("solid", fgColor="FFF2CC")
    thin = Side(style="thin", color="BFBFBF")
    for c, (h, w) in enumerate(zip(head, widths), start=1):
        cell = ws.cell(1, c, h)
        cell.font = Font(name="Arial", bold=True, color="FFFFFF")
        cell.fill = hdr_fill
        cell.alignment = Alignment(wrap_text=True, vertical="center")
        ws.column_dimensions[cell.column_letter].width = w
    for r, row in enumerate(rows, start=2):
        for c, v in enumerate(row, start=1):
            cell = ws.cell(r, c, v)
            cell.font = Font(name="Arial", size=9)
            cell.alignment = Alignment(wrap_text=True, vertical="top")
            cell.border = Border(left=thin, right=thin, top=thin, bottom=thin)
        for c in (COL_VERDICT, COL_NOTES):
            ws.cell(r, c).fill = yellow
    dv = DataValidation(type="list", formula1='"' + ",".join(VERDICTS) + '"', allow_blank=True)
    ws.add_data_validation(dv)
    dv.add(f"R2:R{len(rows) + 1}")
    ws.freeze_panes = "E2"
    ws.auto_filter.ref = f"A1:S{len(rows) + 1}"
    ws.column_dimensions["A"].hidden = True
    info = wb.create_sheet("How to grade")
    lines = [
        "Fill 'Your verdict' for every row where 'Auto verdict' is blank. You may also override an auto verdict.",
        "Correct = matches the agreement. Partial = right but incomplete (e.g. missed a step-down). Wrong = incorrect, missed, or invented.",
        "Key error = the answer key itself was wrong; fix the key and note why. These rows are left out of the score.",
        "Rows marked '(adjudicate)' have no answer key: check the answer against the agreement, starting from the quoted section.",
        "Answers are shuffled within each field and labelled Answer 1/2/3; identical answers share one row. Don't open eval/blind_map.json until you're done.",
    ]
    for i, t in enumerate(lines, start=1):
        info.cell(i, 1, t).font = Font(name="Arial", size=10)
    info.column_dimensions["A"].width = 130
    SHEET.parent.mkdir(parents=True, exist_ok=True)
    wb.save(SHEET)
    BLIND.write_text(json.dumps(blind, indent=1))
    todo = sum(1 for r in rows if not r[15])
    total_answers = sum(len(v) for v in blind.values())
    print(f"wrote {SHEET}: {total_answers} answers in {len(rows)} rows (identical answers share a row), "
          f"{len(rows) - todo} rows pre-scored, {todo} need a verdict")


# ---------- scoring ----------
def cmd_score(key_path, sheet_path=None):
    fields, groups = load_schema()
    agreements = load_agreements()
    keys, minutes = load_key(key_path, agreements)
    runs = load_runs()
    blind = json.loads(BLIND.read_text())
    ws = load_workbook(sheet_path or SHEET)["Grade"]
    graded = {}
    for r in range(2, ws.max_row + 1):
        rid = ws.cell(r, 1).value
        if not rid:
            continue
        final = (ws.cell(r, 18).value or ws.cell(r, 16).value or "").strip()
        graded[rid] = {"verdict": final or None, "reason": ws.cell(r, 17).value, "grader_note": ws.cell(r, 19).value}
    by_model = {}
    for rid, g in graded.items():
        slug, fid, _ = rid.split("|")
        owners = blind[rid] if isinstance(blind[rid], list) else [blind[rid]]
        for model in owners:
            ans = next(x for x in runs[model][slug]["answers"] if x["field_id"] == fid)
            k = (keys.get(slug) or {}).get(fid)
            by_model.setdefault(model, []).append({"slug": slug, "fid": fid, "group": fields[fid]["group"],
                                                   "stretch": fields[fid]["stretch"], "ans": ans, "key": k, **g})
    report = {"models": {}, "manual_minutes": minutes}
    for model, items in by_model.items():
        scored = [i for i in items if i["verdict"] in SCORE]
        core = [i for i in scored if not i["stretch"]]
        found = [i for i in items if i["ans"].get("found")]
        auto = [i for i in scored if i["ans"].get("route") == "auto"]
        keyed = [i for i in found if i["key"] and i["key"]["present"] == "Y" and section_labels(i["key"]["section"])]

        def acc(xs, strict=False):
            if not xs:
                return None
            return round(sum((1.0 if i["verdict"] == "Correct" else 0.0) if strict else SCORE[i["verdict"]] for i in xs) / len(xs), 3)

        stats = {}
        for slug in sorted({i["slug"] for i in items}):
            for kx, v in run_stats(model, slug).items():
                stats[kx] = round(stats.get(kx, 0) + v, 4)
        report["models"][model] = {
            "provider": next(iter(runs[model].values())).get("provider"),
            "model_id": next(iter(runs[model].values())).get("model"),
            "answers": len(items),
            "graded": len(scored),
            "ungraded": len([i for i in items if i["verdict"] is None]),
            "key_errors": len([i for i in items if i["verdict"] == "Key error"]),
            "accuracy_core": acc(core),
            "accuracy_core_strict": acc(core, strict=True),
            "accuracy_all": acc(scored),
            "invented_values": len([i for i in scored if i["verdict"] == "Wrong" and i["ans"].get("found") and i["key"] and i["key"]["present"] == "N"]),
            "missed_values": len([i for i in scored if i["verdict"] == "Wrong" and not i["ans"].get("found")]),
            "quotes_verified_in_cited_section": round(len([i for i in found if i["ans"].get("check", {}).get("status") == "verified"]) / len(found), 3) if found else None,
            "section_matches_key": round(len([i for i in keyed if section_label(i["ans"].get("section")) in section_labels(i["key"]["section"])]) / len(keyed), 3) if keyed else None,
            "auto_accepted": len(auto),
            "auto_accepted_share": round(len(auto) / len(scored), 3) if scored else None,
            "auto_accepted_errors": len([i for i in auto if i["verdict"] != "Correct"]),
            "accuracy_by_group": {g: acc([i for i in scored if i["group"] == g]) for g in groups},
            "run": stats,
        }
    out = ROOT / "results" / "scorecard.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(report, indent=2))
    md = ["| Model | Core accuracy | Strict | Invented values | Missed | Quotes verified | Auto-accepted | Errors among auto-accepted | Cost (USD) |",
          "|---|---|---|---|---|---|---|---|---|"]
    for m, r in report["models"].items():
        md.append(f"| {r['provider']} ({r['model_id']}) | {r['accuracy_core']} | {r['accuracy_core_strict']} | {r['invented_values']} | "
                  f"{r['missed_values']} | {r['quotes_verified_in_cited_section']} | {r['auto_accepted']} ({r['auto_accepted_share']}) | "
                  f"{r['auto_accepted_errors']} | {r['run']['cost_usd']} |")
    (ROOT / "results" / "scorecard.md").write_text("\n".join(md) + "\n")
    print("\n".join(md))


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("cmd", choices=["sheet", "score"])
    p.add_argument("--key", required=True)
    p.add_argument("--sheet", help="graded sheet to score (default: eval/grading_sheet.xlsx)")
    a = p.parse_args()
    cmd_sheet(a.key) if a.cmd == "sheet" else cmd_score(a.key, a.sheet)
