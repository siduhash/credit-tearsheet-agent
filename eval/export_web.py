"""Export the evaluation for the web app's Evaluations section.

  python eval/export_web.py --key answer_keys/answer_key.xlsx --sheet eval/grading_sheet_graded.xlsx

Writes web/public/eval/summary.json (scores, grid, partial answers, run 1 vs run 2) and
web/public/eval/<slug>.json (the parsed agreement plus every model's answers, the answer key and the verdicts),
so each evaluated tear sheet can be opened in the app next to its answer key.
"""
import argparse
import json
import subprocess
from pathlib import Path

from openpyxl import load_workbook

from grade import BLIND, ROOT, SCORE, load_agreements, load_key, load_runs, load_schema, run_stats, section_label, section_labels

OUT = ROOT / "web" / "public" / "eval"
CFG = json.loads((ROOT / "config" / "models.json").read_text())
NAMES = {m["label"]: m for m in CFG["models"]}


def graded_rows(sheet_path):
    ws = load_workbook(sheet_path)["Grade"]
    rows = {}
    for r in range(2, ws.max_row + 1):
        rid = ws.cell(r, 1).value
        if not rid:
            continue
        mine = (ws.cell(r, 18).value or "").strip()
        auto = (ws.cell(r, 16).value or "").strip()
        rows[rid] = {"verdict": mine or auto, "by": "grader" if mine else "rule", "why": ws.cell(r, 17).value or "", "note": ws.cell(r, 19).value or ""}
    return rows


def run1_misses(keys, fields):
    """Run 1 (before the retrieval fix): answers marked 'not found' although the answer key has a value."""
    out = {}
    v1 = ROOT / "runs" / "_v1"
    for mdir in sorted(p for p in v1.iterdir() if p.is_dir()):
        n_absent, n_wrong_absent, total = 0, 0, 0
        for adir in sorted(p for p in mdir.iterdir() if p.is_dir()):
            f = adir / "answers.json"
            if not f.exists():
                continue
            for a in json.loads(f.read_text())["answers"]:
                k = (keys.get(adir.name) or {}).get(a["field_id"])
                total += 1
                if not a.get("found"):
                    n_absent += 1
                    if k and k["present"] == "Y":
                        n_wrong_absent += 1
        out[mdir.name] = {"answers": total, "notFound": n_absent, "notFoundButInKey": n_wrong_absent}
    return out


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--key", required=True)
    p.add_argument("--sheet", required=True)
    a = p.parse_args()
    fields, groups = load_schema()
    agreements = load_agreements()
    keys, _ = load_key(a.key, agreements)
    runs = load_runs()
    blind = json.loads(BLIND.read_text())
    graded = graded_rows(a.sheet)
    score = json.loads((ROOT / "results" / "scorecard.json").read_text())

    verdict = {}  # (model, slug, fid) -> row
    for rid, g in graded.items():
        slug, fid, _ = rid.split("|")
        owners = blind[rid] if isinstance(blind[rid], list) else [blind[rid]]
        for m in owners:
            verdict[(m, slug, fid)] = g

    models = []
    for label in ["anthropic", "openai", "google"]:
        r = score["models"][label]
        n = len(agreements)
        models.append({
            "id": label, "name": NAMES[label]["name"], "provider": NAMES[label]["provider"], "modelId": NAMES[label]["model_id"],
            "answers": r["answers"], "accuracyCore": r["accuracy_core"], "accuracyStrict": r["accuracy_core_strict"], "accuracyAll": r["accuracy_all"],
            "partials": sum(1 for (m, _, _), g in verdict.items() if m == label and g["verdict"] == "Partial"),
            "wrong": sum(1 for (m, _, _), g in verdict.items() if m == label and g["verdict"] == "Wrong"),
            "invented": r["invented_values"], "missed": r["missed_values"],
            "quotesVerified": r["quotes_verified_in_cited_section"], "sectionMatch": r["section_matches_key"],
            "autoAccepted": r["auto_accepted"], "autoShare": r["auto_accepted_share"], "autoErrors": r["auto_accepted_errors"],
            "costTotal": round(r["run"]["cost_usd"], 4), "costPerAgreement": round(r["run"]["cost_usd"] / n, 4),
            "secondsTotal": round(r["run"]["seconds"], 1), "secondsPerAgreement": round(r["run"]["seconds"] / n, 1),
            "calls": r["run"]["calls"], "retries": r["run"]["retries"], "inputTokens": r["run"]["input_tokens"], "outputTokens": r["run"]["output_tokens"],
            "accuracyByGroup": r["accuracy_by_group"],
        })

    grid, partials = [], []
    for ag in agreements:
        slug = ag["slug"]
        for fid, f in fields.items():
            k = (keys.get(slug) or {}).get(fid) or {}
            for label in ["anthropic", "openai", "google"]:
                ans = next(x for x in runs[label][slug]["answers"] if x["field_id"] == fid)
                g = verdict.get((label, slug, fid), {})
                grid.append({"slug": slug, "fid": fid, "model": label, "verdict": g.get("verdict"), "route": ans["route"], "found": ans["found"]})
                if g.get("verdict") == "Partial":
                    partials.append({
                        "slug": slug, "company": ag["company"], "fid": fid, "field": f["label"], "model": label,
                        "keyValue": k.get("value", ""), "keySection": k.get("section", ""), "keyNotes": k.get("notes", ""),
                        "found": ans["found"], "value": ans["value"], "section": ans["section"], "quote": ans["quote"], "confidence": ans["confidence"],
                        "route": ans["route"], "note": g.get("note", ""), "modelNote": ans.get("note", ""),
                    })

    out = {
        "agreements": [{"slug": x["slug"], "company": x["company"], "document": x["document"], "dated": x["dated"], "agent": x["agent"], "structure": x["structure"], "url": x["edgar_url"]} for x in agreements],
        "fields": [{"id": f["id"], "group": f["group"], "label": f["label"], "stretch": f["stretch"]} for f in fields.values()],
        "groups": {g: v["name"] for g, v in groups.items()},
        "models": models,
        "grid": grid,
        "partials": partials,
        "run1": run1_misses(keys, fields),
        "verdictCounts": {v: sum(1 for g in graded.values() if g["verdict"] == v) for v in ["Correct", "Partial", "Wrong"]},
        "rows": len(graded),
        "answers": sum(len(v) if isinstance(v, list) else 1 for v in blind.values()),
        "byRule": sum(1 for g in graded.values() if g["by"] == "rule"),
    }
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "summary.json").write_text(json.dumps(out, indent=1))

    # One file per agreement: the parsed text (for the source viewer) and every model's answers.
    for ag in agreements:
        slug = ag["slug"]
        parsed = json.loads(subprocess.run(["node", "-e", f"import('./src/cli.mjs').then(m => process.stdout.write(JSON.stringify(m.loadParsed('{slug}'))))"],
                                           cwd=ROOT, capture_output=True, text=True, check=True).stdout)
        pre = parsed["text"][: parsed["sections"][0]["start"]] if parsed["sections"] else ""
        per = {
            "slug": slug, "company": ag["company"], "document": ag["document"], "dated": ag["dated"], "agent": ag["agent"], "structure": ag["structure"], "url": ag["edgar_url"],
            "doc": {"preBody": pre, "cover": parsed["cover"], "definitions": len(parsed["definitions"]), "sections": [{"label": s["label"], "title": s["title"], "text": s["text"]} for s in parsed["sections"]]},
            "key": {fid: v for fid, v in (keys.get(slug) or {}).items()},
            "runs": {},
        }
        for label in ["anthropic", "openai", "google"]:
            st = run_stats(label, slug)
            per["runs"][label] = {
                "model": label, "cost": round(st["cost_usd"], 4), "seconds": round(st["seconds"], 1), "calls": st["calls"],
                "inputTokens": st["input_tokens"], "outputTokens": st["output_tokens"],
                "answers": {x["field_id"]: {
                    "found": x["found"], "value": x["value"], "section": x["section"], "quote": x["quote"], "confidence": x["confidence"], "note": x["note"],
                    "check": x["check"]["status"], "where": x["check"].get("where"), "route": x["route"],
                    "verdict": (verdict.get((label, slug, x["field_id"])) or {}).get("verdict"),
                    "graderNote": (verdict.get((label, slug, x["field_id"])) or {}).get("note", ""),
                } for x in runs[label][slug]["answers"]},
            }
        (OUT / f"{slug}.json").write_text(json.dumps(per))
    print("wrote", OUT, [f.name for f in OUT.iterdir()])


if __name__ == "__main__":
    main()
