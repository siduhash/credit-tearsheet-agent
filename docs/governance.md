# Governance

## Data
- This repository uses public SEC filings only.
- In client use, confidential agreements go only through an approved enterprise AI platform with no training on customer data, access controls and retention settings, never through personal accounts.

## Human in the loop
- An answer goes onto the tear sheet without review only if it was found, its quote is verified verbatim in the cited section, and the model reported high confidence.
- Every "not in this agreement" answer is reviewed, because absence can't be proven with a quote.
- The share of auto-accepted answers that turn out wrong is tracked on every evaluation. If it rises above zero on the financial covenant or debt-capacity fields, those fields move to always-review.

## Audit trail
- Each run keeps the exact prompt input (`data/packs/`), the raw model response, the parsed answer, the quote check and the routing decision (`runs/<model>/<agreement>/`).
- Grading verdicts and notes are kept with the answer key, so any score can be traced to individual answers.

## Change control
- Model versions are pinned in `config/models.json`. A new model or prompt version is re-run against the same answer keys before it replaces the current one.
- Costs are capped per API key, and every run records tokens and cost, including retries.

## Known failure modes
| Failure | Mitigation |
|---|---|
| Unnumbered or oddly formatted headings | Table-of-contents recovery; a section-count check in the SOP |
| Relevant text outside the sections a pack selects | The model is told what was truncated or omitted and asked to lower its confidence |
| Faithful quote, wrong conclusion | Human review of grids, baskets and step-downs; strict accuracy reported separately |
| A model invents a term that isn't there | Invented values are counted separately; absence answers are always reviewed |
