# SOP: producing and reviewing a credit tear sheet

**Purpose:** turn a credit agreement into a reviewed, source-cited tear sheet.
**Roles:** *Preparer* runs the agent and works the review queue. *Reviewer* signs off.
**Time:** under a minute of machine time per agreement, plus review.

## 1. Get the document
1. Use the executed agreement, including all amendments in force. For a public borrower, download it from SEC EDGAR (the 8-K or 10-Q exhibit). For a private deal, use the data room copy.
2. Only process documents through tools approved for that data. Public filings can go anywhere; confidential documents only go through the firm's approved AI platform.
3. Record the source (URL or data-room path) and the date.

## 2. Run the agent
1. In the app, search the borrower by name or ticker. The agent reads the company's EDGAR exhibits, picks the latest full credit agreement and lists any later amendments. For a private deal, upload the PDF instead; it is read in the browser.
2. Check the document before trusting the sheet: the analysis header shows the agreement's title and date, and **Source & provenance** shows the section count. A 200-page agreement should yield 100+ sections; the app warns when it finds fewer than 12.
3. If later amendments are listed, the tear sheet reflects the agreement as signed. Open the amendments and update any field they change.
4. For batch runs and the evaluation, the command line does the same steps: `npm run parse`, `node src/cli.mjs packs`, `node src/run.mjs --model <model>`.

## 3. Work the review queue
Click **Start review**. Each field that needs a person opens in the inspector beside the clause it came from, with the quote highlighted. Fields marked **Auto-accepted** passed all three checks: a value was found, its quote appears verbatim in the cited section, and the model rated itself highly confident.

For each field under review:
1. Read the highlighted quote in context, including the definitions it relies on (use **Search the agreement** for a defined term).
2. **Approve** it, **Edit** the value, or **Reject** it. The next field that needs a person comes up automatically. Keyboard: A approve, E edit, R reject, J/K move.
3. For "Not in this agreement", search the agreement for the term and its common synonyms (e.g. "Available Amount", "Cumulative Credit", "Builder Basket") before you **Confirm absent**.

Then spot-check the **Auto-accepted** rows: re-read at least three, prioritizing the financial covenant, incremental capacity and restricted payments. Export to Excel when the queue is empty.

## 4. Sign off
1. The reviewer checks every corrected row and initials the tear sheet.
2. Log total review time and the number of corrections. These feed the next accuracy review.

## Never
- Remove a Review flag without reading the cited language.
- Treat a quote the system couldn't verify as evidence.
- Send the tear sheet outside the team before sign-off.
