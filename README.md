# Tearsheet Agent

Name a public company and Tearsheet Agent finds its latest credit agreement on SEC EDGAR, reads all 150 to 300 pages, and drafts a leveraged-finance tear sheet in under a minute. Every field comes back with its section and the exact clause it came from, code checks that the quote is really in the agreement, and anything it can't verify goes to a person. Private-deal agreements can be uploaded as PDF, HTML or text.

It is measured, not just demoed: three models were graded blind against answer keys built by hand, and the results ship inside the app.

![Reviewing a tear sheet: each field opens beside the clause it came from](docs/img/review.png)

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fsiduhash%2Fcredit-tearsheet-agent&env=OPENROUTER_API_KEY,SEC_USER_AGENT&envDescription=OpenRouter%20key%20(with%20a%20credit%20limit)%20and%20a%20contact%20string%20for%20SEC%20EDGAR&envLink=https%3A%2F%2Fgithub.com%2Fsiduhash%2Fcredit-tearsheet-agent%2Fblob%2Fmain%2Fdocs%2Fdeploy.md)

## What it does

1. **Find.** Full-text searches the company's SEC filings for credit-agreement language, keeps the material-contract exhibits (EX-10), reads each one's title page, and picks the latest full agreement by its own date. Amendments filed since are flagged, because they change the terms.
2. **Read.** Parses the agreement into numbered sections and defined terms (sections the drafters left unnumbered are recovered from the table of contents), then builds one focused excerpt pack per field group instead of sending the whole document.
3. **Extract.** Seven model calls in parallel fill 28 tear-sheet fields: parties and facilities, pricing, the financial covenant, EBITDA add-backs, debt capacity, restricted payments and sweeps, and liability-management protections (J.Crew, Serta and Chewy-style). Each answer carries a section citation and a verbatim quote, or says the term is absent.
4. **Verify and route.** Code checks every quote against the agreement. A field is auto-accepted only when its quote is found word for word in the cited section and the model reports high confidence. Everything else, including every "not in this agreement", goes to a review queue where an analyst approves, edits or rejects it beside the highlighted clause.
5. **Export.** Excel (tear sheet plus a source sheet), CSV, or a table to paste.

![The agent's steps on EDGAR, and the agreement it picked](docs/img/find.png)

## Results

Three public agreements (a broadly syndicated deal after a liability-management transaction, a sponsor-style term loan and revolver, and a private-credit facility), 28 fields each, three models, 252 answers graded blind against hand-built keys:

| Model | Core accuracy | Invented / missed | Auto-accepted | Errors among auto-accepted | Cost per agreement |
|---|---|---|---|---|---|
| **Claude Sonnet 5.5** (default) | 99.3% | 0 / 0 | 73% | 0 | $0.31 |
| GPT-6.2 Sol | 98.0% | 0 / 0 | 45% | 0 | $0.20 |
| Gemini 4 Neon | 99.3% | 0 / 0 | 86% | 0 | $0.73 |

- **The routing rule held:** none of the 171 auto-accepted answers was graded wrong or partial.
- **Retrieval mattered more than the model:** before the excerpt packs were fixed, the models marked 5, 8 and 10 present values as "not found"; afterwards, none.
- **Limits:** three agreements is a small sample, retrieval was tuned on these same documents, and grading was AI-assisted with every verdict checked by a person. See [the methodology](docs/methodology.md).

![The Evaluations page](docs/img/evals.png)

## Architecture

```mermaid
flowchart LR
  U[Company name<br/>or uploaded file] --> F[api/agreements<br/>EDGAR search + title pages]
  F --> D[api/document<br/>SEC proxy]
  D --> P[Browser: parse sections<br/>and defined terms]
  U -. PDF / HTML / TXT .-> P
  P --> K[7 excerpt packs]
  K --> X[api/extract<br/>OpenRouter, strict JSON]
  X --> V{Quote in cited section<br/>and high confidence?}
  V -- yes --> T[Tear sheet]
  V -- no --> R[Review queue] --> T
  T --> E[Excel / CSV]
```

- **Front end** (`web/`): React and Vite. Uploaded files are read in the browser (pdf.js for PDFs); only the excerpt pack for each field group is sent to the model. Analyses and review decisions are saved in the browser (IndexedDB).
- **API** (`api/`): four Vercel functions. `companies` and `agreements` search EDGAR, `document` fetches an exhibit, and `extract` runs one field group through the model with a fixed prompt and schema, behind per-visitor rate limits.
- **Pipeline** (`src/`): the parser, excerpt packs and quote verifier are plain JavaScript shared by the browser, the API and the command-line evaluation, so the product runs the exact code that was graded.

## Run it

```bash
npm install
cp .env.example .env.local    # OPENROUTER_API_KEY and SEC_USER_AGENT
npm run build && npm start    # http://localhost:5180
npm test                      # parser, PDF reader and verifier tests
```

Deploying to Vercel takes about five minutes: [docs/deploy.md](docs/deploy.md).

The evaluation runs from the command line:

```bash
SEC_USER_AGENT="Your Name you@example.com" npm run fetch   # the three agreements from EDGAR
npm run parse && node src/cli.mjs packs                    # sections, definitions, excerpt packs
node src/run.mjs --model anthropic                         # one model over all three (needs LLM_API_KEY)
python eval/grade.py sheet --key answer_keys/answer_key.xlsx      # blind grading sheet
python eval/grade.py score --key answer_keys/answer_key.xlsx --sheet eval/grading_sheet_graded.xlsx
npm run eval:web                                           # refresh the app's Evaluations page
```

## Docs

- [Evaluation methodology and results](docs/methodology.md)
- [Analyst SOP](docs/sop.md): running an analysis and working the review queue
- [Governance](docs/governance.md): data handling, review rules, audit trail, change control
- [Deploying](docs/deploy.md)
- [Running it in Cassidy](cassidy/port-plan.md): the same pipeline as a Cassidy Workflow

## Layout

```
web/                React front end; web/public/eval holds the graded runs shown in the app
api/                serverless functions (EDGAR search, document proxy, extraction)
server/             EDGAR client, rate limits, configuration
src/                parser, PDF reader, excerpt packs, quote verification, CLI runner
schema/fields.json  the 28 fields, formats and grading rules
prompts/            the extraction prompt
config/models.json  models, prices and settings
answer_keys/        the hand-built answer key
runs/               every model call from the evaluation (run 1 in runs/_v1)
eval/               blind grading, scoring, exports
results/            scorecard
tests/              parser, PDF and verification tests
```

Only public SEC filings were used to build and evaluate it. Built by Siddhant Urunkar.
