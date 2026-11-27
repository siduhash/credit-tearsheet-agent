# SOP: producing and reviewing a credit tear sheet

**Purpose:** turn a credit agreement into a reviewed, source-cited tear sheet.
**Roles:** *Preparer* runs the agent and works the review queue. *Reviewer* signs off.
**Time:** about 5 minutes of machine time per agreement, plus review.

## 1. Get the document
1. Use the executed agreement, including all amendments in force. For a public borrower, download it from SEC EDGAR (the 8-K or 10-Q exhibit). For a private deal, use the data room copy.
2. Only process documents through tools approved for that data. Public filings can go anywhere; confidential documents only go through the firm's approved AI platform.
3. Record the source (URL or data-room path) and the date.

## 2. Run the agent
1. Add the agreement to `data/agreements.csv` and save the HTML in `data/raw/`.
2. Run `npm run parse` and `node src/cli.mjs packs`. Check the section count: a 200-page agreement should yield 100+ sections. A much lower count means the headings didn't parse, so stop and fix that first.
3. Run the extraction for the approved model, then `python eval/tearsheet.py --model <model> --agreement <slug>`.

## 3. Work the review queue
Open the tear sheet. Rows marked **Auto** passed all three checks: a value was found, its quote appears verbatim in the cited section, and the model rated itself highly confident. Rows marked **Review** did not.

For each **Review** row:
1. Go to the cited section and read the quote in context, including the definitions it relies on.
2. Confirm or correct the value. If you correct it, note what was wrong (wrong section, missed step-down, misread definition).
3. For "Not found in agreement", confirm the absence. Search the table of contents and the definitions for the term and its common synonyms (e.g. "Available Amount", "Cumulative Credit", "Builder Basket") before accepting it.

Then spot-check the **Auto** rows: re-read at least three, prioritizing the financial covenant, incremental capacity and restricted payments.

## 4. Sign off
1. The reviewer checks every corrected row and initials the tear sheet.
2. Log total review time and the number of corrections. These feed the next accuracy review.

## Never
- Remove a Review flag without reading the cited language.
- Treat a quote the system couldn't verify as evidence.
- Send the tear sheet outside the team before sign-off.
