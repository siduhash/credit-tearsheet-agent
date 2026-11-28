# Credit Tear-Sheet Agent

Turns a 200-page leveraged credit agreement into a one-page tear sheet in which every field carries its section number and the exact clause it came from. It then measures how often each model gets each field right against an answer key built by hand.

> **Status (Nov 2026): in progress.** Parsing, context packs, quote verification, grading and the tear-sheet export are built and tested. Hand-built answer keys for all three agreements (84 fields) are complete. The model comparison and results come next.

## Why

A covenant summary is a few hours of careful reading per deal. AI can draft one in minutes, but in credit a confident wrong answer, like a missed step-down or an invented basket, costs more than the time saved. So this project treats accuracy as the design constraint:

- **Every answer cites its source.** The model returns the section number and a verbatim quote, and code checks that the quote really appears in that section.
- **Uncertain answers go to a person.** Only answers with a verified quote and high confidence go straight onto the tear sheet. Everything else, including every "not in this agreement", is sent for review.
- **It is measured, not demoed.** Each model is graded field by field against answer keys built by hand before any model ran. The manual baseline is about 4–8 hours for the three agreements (estimated).

## How it works

| Step | What happens | Where |
|---|---|---|
| 1. Fetch | Download the agreement from SEC EDGAR (public filings only) | `scripts/fetch_agreements.mjs` |
| 2. Parse | HTML to text, then numbered sections and an index of defined terms. Sections the drafters left unnumbered are recovered from the table of contents. | `src/agreement.mjs` |
| 3. Context packs | For each group of fields, only the relevant sections and definitions, about a third of the agreement's text | `src/packs.mjs` |
| 4. Extract | One model call per field group, returning value, section, verbatim quote and confidence as JSON | `prompts/extract_group.md`, `src/run.mjs` |
| 5. Verify | Code checks each quote against the cited section | `src/verify.mjs` |
| 6. Route | Verified and high-confidence answers go to the tear sheet; the rest go to review | `src/verify.mjs` |
| 7. Grade | Answers are scored against the answer key, with the reviewer blind to which model wrote each one | `eval/` |

```mermaid
flowchart LR
  A[EDGAR agreement] --> B[Parse: sections + definitions]
  B --> C[7 context packs]
  C --> D[Model: value, section, quote, confidence]
  D --> E{Quote verified in cited section<br/>and high confidence?}
  E -- yes --> F[Tear sheet]
  E -- no --> G[Analyst review] --> F
```

Defined terms are where credit agreements hide their meaning. A covenant that says "Consolidated EBITDA" depends on a definition that can run 15,000 characters, so each pack carries the definitions its fields depend on. Packs also keep inputs short and focused: long-context studies such as *Lost in the Middle* (Liu et al., 2023) found that models use information in the middle of long inputs less reliably.

## Fields

There are 25 core fields in six groups (parties and facilities, pricing and repayment, financial covenant, EBITDA add-backs, debt capacity, restricted payments and sweeps), plus 3 stretch fields on liability-management protections (J.Crew, Serta and Chewy style). Definitions and formats are in [`schema/fields.json`](schema/fields.json).

## Agreements

| Agreement | Dated | Why it's in the set |
|---|---|---|
| Sinclair Television Group, Credit Agreement | 2025-02-12 | Broadly syndicated, multi-lien structure after a 2025 liability-management transaction |
| Ranpak, First Lien Credit Agreement | 2024-12-19 | Sponsor-style syndicated term loan and revolver, U.S. and Dutch borrowers |
| Artivion, Credit and Guaranty Agreement | 2024-01-18 | Private credit (direct lending), with a delayed-draw term loan |

Links are in [`data/agreements.csv`](data/agreements.csv).

## Run it

```bash
npm install
SEC_USER_AGENT="Your Name your.email@example.com" npm run fetch   # SEC requires a contact in the User-Agent
npm run parse && node src/cli.mjs packs                            # sections, definitions, context packs
npm test
node src/run.mjs --model anthropic --dry-run                       # token and cost estimate, no API calls
LLM_API_KEY=... node src/run.mjs --model anthropic                 # real run (set model_id in config/models.json)
python eval/tearsheet.py --model anthropic --agreement sinclair_2025  # Excel tear sheet with citations and review flags
python eval/grade.py sheet --key answer_keys/<key>.xlsx           # blind grading sheet
python eval/grade.py score --key answer_keys/<key>.xlsx           # scorecard
```

## Docs

- [Evaluation methodology](docs/methodology.md): answer key, blind grading, metrics, limitations
- [Analyst SOP](docs/sop.md): running the agent and working the review queue
- [Governance](docs/governance.md): data handling, review rules, audit trail, change control
- [Running it in Cassidy](cassidy/port-plan.md): the same pipeline as a Cassidy Workflow

## Layout

```
schema/fields.json         field definitions and grading rules
prompts/extract_group.md   the extraction prompt
src/                       parser, context packs, run harness, quote verification
data/agreements.csv        the agreements and their EDGAR links
data/packs/                exactly what each model call sees
answer_keys/               blank answer-key template (filled keys added after grading)
eval/                      grading and scoring
tests/                     parser and verification tests
```

Only public SEC filings are used.
