"""Build the blank answer-key workbook from schema/fields.json and data/agreements.csv.

The answer key is the ground truth for grading, so it is filled in by hand with no AI help.
Run from the repo root:  python scripts/make_answer_key_template.py
"""
import csv
import json
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.worksheet.datavalidation import DataValidation

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "answer_keys" / "answer_key_template.xlsx"

FONT = "Arial"
YELLOW = PatternFill("solid", fgColor="FFF2CC")
HEADER_FILL = PatternFill("solid", fgColor="1F3864")
STRETCH_FILL = PatternFill("solid", fgColor="F2F2F2")
THIN = Side(style="thin", color="BFBFBF")
BOX = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
WRAP_TOP = Alignment(wrap_text=True, vertical="top")

TIMER_ROWS = range(3, 23)  # 20 session rows; row 2 is the example


def f(size=10, bold=False, italic=False, color="000000", underline=None):
    return Font(name=FONT, size=size, bold=bold, italic=italic, color=color, underline=underline)


def sheet_name(row):
    return f"{row['id']} {row['company'].split()[0].rstrip(',')}"


def build():
    schema = json.loads((ROOT / "schema" / "fields.json").read_text())
    fields = schema["fields"]
    groups = schema["groups"]
    with open(ROOT / "data" / "agreements.csv", newline="") as fh:
        agreements = list(csv.DictReader(fh))
    names = [sheet_name(a) for a in agreements]

    wb = Workbook()

    # ---------- How to fill ----------
    ws = wb.active
    ws.title = "How to fill"
    ws.column_dimensions["A"].width = 4
    ws.column_dimensions["B"].width = 110
    lines = [
        ("Credit tear-sheet answer key: fill in by hand", f(14, bold=True)),
        ("This is the ground truth the AI runs are graded against, and the time it takes is the manual baseline.", f()),
        ("", f()),
        ("Rules", f(11, bold=True)),
        ("1. No AI tools while filling this in: no ChatGPT, Claude, Copilot or summaries. Read the agreement the way you would at work.", f()),
        ("2. Log every working session in the Timer tab (start and end time). Breaks don't count.", f()),
        ("3. In agreement? = Y if the term exists, N if it doesn't. If N, leave Your answer blank. A correct 'not in this agreement' matters as much as a value.", f()),
        ("4. Your answer: write it the way you would on a tear sheet. Column F shows the format; the gray example row on each tab is fictional.", f()),
        ("5. Section(s): where the term lives, e.g. 6.10(a). For a definition, write 1.01 plus the term, e.g. 1.01 \"Consolidated EBITDA\".", f()),
        ("6. Notes: anything ambiguous, cross-references you had to chase, or judgment calls. These help when grading.", f()),
        ("7. Group G rows are a stretch set (liability-management protections). Fill them only if you are confident.", f()),
        ("", f()),
        ("Legend", f(11, bold=True)),
        ("Yellow cells are the ones you fill in. Everything else is fixed or calculated.", f()),
        ("Timer format: enter date and 24-hour time, e.g. 2026-11-28 10:05.", f()),
    ]
    for i, (text, font) in enumerate(lines, start=1):
        c = ws.cell(row=i, column=2, value=text)
        c.font = font
        c.alignment = Alignment(wrap_text=True, vertical="top")
    ws.cell(row=14, column=1).fill = YELLOW

    # ---------- Timer ----------
    tm = wb.create_sheet("Timer")
    heads = ["Agreement", "Session #", "Start (date & time)", "End (date & time)", "Minutes", "Notes"]
    widths = [18, 10, 22, 22, 10, 40]
    for col, (h, w) in enumerate(zip(heads, widths), start=1):
        c = tm.cell(row=1, column=col, value=h)
        c.font = f(bold=True, color="FFFFFF")
        c.fill = HEADER_FILL
        c.border = BOX
        c.alignment = Alignment(wrap_text=True, vertical="center")
        tm.column_dimensions[chr(64 + col)].width = w
    # example row (ignored by totals because its label matches no tab)
    from datetime import datetime
    example = ["EXAMPLE (ignored)", 1, datetime(2026, 11, 28, 10, 5), datetime(2026, 11, 28, 11, 20), "=(D2-C2)*1440", "Fictional example of the format"]
    for col, v in enumerate(example, start=1):
        c = tm.cell(row=2, column=col, value=v)
        c.font = f(italic=True, color="808080")
        c.border = BOX
    for r in TIMER_ROWS:
        for col in range(1, 7):
            c = tm.cell(row=r, column=col)
            c.border = BOX
            c.font = f()
            if col in (1, 2, 3, 4, 6):
                c.fill = YELLOW
        tm.cell(row=r, column=5, value=f'=IF(AND(C{r}<>"",D{r}<>""),(D{r}-C{r})*1440,"")')
    for r in [2, *TIMER_ROWS]:
        tm.cell(row=r, column=3).number_format = "yyyy-mm-dd hh:mm"
        tm.cell(row=r, column=4).number_format = "yyyy-mm-dd hh:mm"
        tm.cell(row=r, column=5).number_format = "0"
    dv_tm = DataValidation(type="list", formula1='"' + ",".join(names) + '"', allow_blank=True)
    tm.add_data_validation(dv_tm)
    dv_tm.add(f"A{TIMER_ROWS.start}:A{TIMER_ROWS.stop - 1}")
    # totals
    tm.cell(row=1, column=8, value="Agreement").font = f(bold=True, color="FFFFFF")
    tm.cell(row=1, column=9, value="Total minutes").font = f(bold=True, color="FFFFFF")
    tm.cell(row=1, column=10, value="Total hours").font = f(bold=True, color="FFFFFF")
    for col in (8, 9, 10):
        tm.cell(row=1, column=col).fill = HEADER_FILL
        tm.cell(row=1, column=col).border = BOX
    tm.column_dimensions["H"].width = 16
    tm.column_dimensions["I"].width = 14
    tm.column_dimensions["J"].width = 12
    first, last = TIMER_ROWS.start, TIMER_ROWS.stop - 1
    for i, name in enumerate(names, start=2):
        tm.cell(row=i, column=8, value=name).font = f()
        tm.cell(row=i, column=9, value=f"=SUMIF($A${first}:$A${last},H{i},$E${first}:$E${last})").font = f()
        tm.cell(row=i, column=10, value=f"=I{i}/60").font = f()
        tm.cell(row=i, column=9).number_format = "0"
        tm.cell(row=i, column=10).number_format = "0.0"
        for col in (8, 9, 10):
            tm.cell(row=i, column=col).border = BOX
    tm.freeze_panes = "A2"

    # ---------- One tab per agreement ----------
    cols = ["#", "Group", "ID", "Field", "What to capture", "Format", "In agreement? (Y/N)", "Your answer", "Section(s)", "Notes"]
    col_w = [4, 20, 6, 24, 46, 36, 11, 48, 18, 30]
    example_field = next(x for x in fields if x["id"] == "B1")
    for a, name in zip(agreements, names):
        sh = wb.create_sheet(name)
        sh["A1"] = f"Answer key: {a['company']}, {a['document']} (dated {a['dated']})"
        sh["A1"].font = f(13, bold=True)
        sh["A2"] = "EDGAR"
        sh["A2"].font = f(bold=True)
        sh["C2"] = a["edgar_url"]
        sh["C2"].hyperlink = a["edgar_url"]
        sh["C2"].font = f(color="0563C1", underline="single")
        first_row, last_row = 8, 7 + len(fields)
        sh["A3"] = "Done"
        sh["A3"].font = f(bold=True)
        sh["C3"] = f"=COUNTA(G{first_row}:G{last_row})/ROWS(G{first_row}:G{last_row})"
        sh["C3"].number_format = "0%"
        sh["C3"].font = f()
        sh["A4"] = "Minutes"
        sh["A4"].font = f(bold=True)
        sh["C4"] = f"=SUMIF(Timer!$A${first}:$A${last},\"{name}\",Timer!$E${first}:$E${last})"
        sh["C4"].number_format = "0"
        sh["C4"].font = f()
        sh["E3"] = "Fill in the yellow cells. Row 7 is a fictional example. Log your time in the Timer tab."
        sh["E3"].font = f(italic=True, color="595959")

        for col, (h, w) in enumerate(zip(cols, col_w), start=1):
            c = sh.cell(row=6, column=col, value=h)
            c.font = f(bold=True, color="FFFFFF")
            c.fill = HEADER_FILL
            c.border = BOX
            c.alignment = Alignment(wrap_text=True, vertical="center")
            sh.column_dimensions[chr(64 + col)].width = w
        sh.row_dimensions[6].height = 30

        ex = ["Ex.", "Example (fictional)", example_field["id"], example_field["label"], example_field["capture"],
              example_field["format"], "Y", example_field["example"], '1.01 "Applicable Rate"',
              "Fictional borrower; shows the expected format"]
        for col, v in enumerate(ex, start=1):
            c = sh.cell(row=7, column=col, value=v)
            c.font = f(italic=True, color="808080")
            c.alignment = WRAP_TOP
            c.border = BOX
        sh.row_dimensions[7].height = 45

        for i, fld in enumerate(fields):
            r = first_row + i
            grp = groups[fld["group"]]["name"]
            vals = [i + 1, grp, fld["id"], fld["label"], fld["capture"], fld["format"], None, None, None, None]
            for col, v in enumerate(vals, start=1):
                c = sh.cell(row=r, column=col, value=v)
                c.font = f()
                c.alignment = WRAP_TOP
                c.border = BOX
                if col >= 7:
                    c.fill = YELLOW
                elif fld["stretch"]:
                    c.fill = STRETCH_FILL
            sh.row_dimensions[r].height = 60 if fld["id"] == "A5" else 45
        dv = DataValidation(type="list", formula1='"Y,N"', allow_blank=True)
        sh.add_data_validation(dv)
        dv.add(f"G{first_row}:G{last_row}")
        sh.freeze_panes = "E7"

    OUT.parent.mkdir(parents=True, exist_ok=True)
    wb.save(OUT)
    print(f"wrote {OUT} with {len(fields)} fields x {len(agreements)} agreements")


if __name__ == "__main__":
    build()
