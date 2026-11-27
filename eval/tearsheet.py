"""Export a model run as an analyst-facing tear sheet (Excel).

  python eval/tearsheet.py --model anthropic --agreement sinclair_2025
      -> results/tearsheets/anthropic__sinclair_2025.xlsx

Every field shows its value, section, the supporting quote and whether code verified that quote.
Fields that didn't pass the auto-accept rule are marked Review.
"""
import argparse
import csv
import json
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side

ROOT = Path(__file__).resolve().parents[1]
CHECK_LABEL = {
    "verified": "Quote verified in cited section",
    "verified_other_section": "Quote found, but in a different section",
    "not_found": "Quote not found in agreement",
    "too_short": "Quote too short to verify",
    "no_answer": "-",
}


def build(model, slug):
    fields = json.loads((ROOT / "schema" / "fields.json").read_text())
    groups = fields["groups"]
    meta = {f["id"]: f for f in fields["fields"]}
    with open(ROOT / "data" / "agreements.csv", newline="") as fh:
        ag = next(a for a in csv.DictReader(fh) if a["slug"] == slug)
    run = json.loads((ROOT / "runs" / model / slug / "answers.json").read_text())
    answers = {a["field_id"]: a for a in run["answers"]}

    wb = Workbook()
    ws = wb.active
    ws.title = "Tear sheet"
    arial = lambda **k: Font(name="Arial", **k)  # noqa: E731
    thin = Side(style="thin", color="D9D9D9")
    box = Border(left=thin, right=thin, top=thin, bottom=thin)
    green = PatternFill("solid", fgColor="E2EFDA")
    amber = PatternFill("solid", fgColor="FCE4D6")
    band = PatternFill("solid", fgColor="D9E1F2")
    head = PatternFill("solid", fgColor="1F3864")

    auto = sum(1 for a in answers.values() if a.get("route") == "auto")
    ws["A1"] = f"{ag['company']}: {ag['document']} dated {ag['dated']}"
    ws["A1"].font = arial(size=14, bold=True)
    ws["A2"] = (f"Draft tear sheet from {run.get('provider')} ({run.get('model')}). {auto} of {len(answers)} fields passed the "
                f"auto-accept rule (quote verified in the cited section, high confidence); the other {len(answers) - auto} need analyst review.")
    ws["A2"].font = arial(size=9, italic=True, color="595959")
    ws["A3"] = f"Source: {ag['edgar_url']}"
    ws["A3"].font = arial(size=9, color="0563C1", underline="single")
    ws["A3"].hyperlink = ag["edgar_url"]

    cols = ["Field", "Value", "Section", "Supporting quote", "Check", "Status", "Confidence", "Model note"]
    widths = [26, 46, 12, 60, 22, 10, 11, 30]
    for c, (h, w) in enumerate(zip(cols, widths), start=1):
        cell = ws.cell(5, c, h)
        cell.font = arial(bold=True, color="FFFFFF")
        cell.fill = head
        cell.alignment = Alignment(vertical="center", wrap_text=True)
        ws.column_dimensions[cell.column_letter].width = w
    r = 6
    for gid, g in groups.items():
        ws.cell(r, 1, g["name"]).font = arial(bold=True)
        for c in range(1, len(cols) + 1):
            ws.cell(r, c).fill = band
        r += 1
        for fid, f in meta.items():
            if f["group"] != gid:
                continue
            a = answers.get(fid, {})
            found = a.get("found")
            status = "Auto" if a.get("route") == "auto" else "Review"
            vals = [f"{fid} {f['label']}", a.get("value") if found else "Not found in agreement", a.get("section", ""),
                    a.get("quote", ""), CHECK_LABEL.get(a.get("check", {}).get("status"), ""), status,
                    a.get("confidence", ""), a.get("note", "")]
            for c, v in enumerate(vals, start=1):
                cell = ws.cell(r, c, v)
                cell.font = arial(size=9, color="000000" if found else "7F7F7F")
                cell.alignment = Alignment(wrap_text=True, vertical="top")
                cell.border = box
            ws.cell(r, 6).fill = green if status == "Auto" else amber
            ws.cell(r, 6).font = arial(size=9, bold=True)
            r += 1
    ws.freeze_panes = "B6"
    ws.page_setup.orientation = "landscape"
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    out = ROOT / "results" / "tearsheets" / f"{model}__{slug}.xlsx"
    out.parent.mkdir(parents=True, exist_ok=True)
    wb.save(out)
    print(f"wrote {out} ({auto}/{len(answers)} auto-accepted)")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--model", required=True)
    p.add_argument("--agreement", required=True)
    a = p.parse_args()
    build(a.model, a.agreement)
