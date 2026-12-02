# Evaluation methodology

The question is not "can a model read a credit agreement fast" but "which of its answers can an analyst trust, and how much review is still needed". Everything below is set up to answer that honestly.

## Ground truth

- **Answer keys built by hand.** For all three agreements, the analyst filled the 28-field key from the agreement alone, with no AI tools. The keys were finished before any model was run, so no model output could influence them.
- **Manual baseline.** The three keys took about 4–8 hours in total. That figure is the analyst's estimate after the fact, not a session log.
- **Format.** For each field: whether the term exists (Y/N), the value as it would appear on a tear sheet, the section(s), and notes on judgment calls. "Not in this agreement" is a real answer and is graded like a value.

## Grading

- **Blind.** In the grading sheet, answers are shuffled within each field and labelled Answer 1, 2, 3. The answer-to-model map (`eval/blind_map.json`) stays closed until every verdict is in.
- **Rules first, judgment second.** Some answers are scored by rule: both sides say "not in agreement"; numbers that match (SOFR floor, amortization, months); names and dates that match. For everything else (grids, baskets, step-downs, scope), an AI drafted a verdict and a note against the key and the agreement, and the grader reviewed and confirmed every one before the model names were revealed.
- **Verdicts.** Correct = matches the agreement. Partial = right but incomplete, for example a missing step-down. Wrong = incorrect, missed, or invented. *Key error* = the key was wrong; the key is fixed and the row is left out of the score.

## Metrics

| Metric | Definition |
|---|---|
| Core accuracy | Mean score over the 25 core fields, with Correct = 1, Partial = 0.5, Wrong = 0 |
| Strict accuracy | Share of core fields fully correct |
| Invented values | A value given where the agreement has no such term |
| Missed values | "Not found" where the agreement has the term |
| Quotes verified | Share of found answers whose quote appears verbatim in the cited section (checked by code) |
| Section match | Share of answers citing the same section as the key |
| Auto-accepted | Answers that skip review: found, quote verified in the cited section, high confidence |
| Errors among auto-accepted | Auto-accepted answers that were not fully correct. This is the number that decides whether the routing rule is safe |
| Cost per run | Provider-reported cost, including retries on malformed output |

## Why the routing rule looks like this

- A verbatim, code-checked quote turns "trust the model" into "check one clause". FinanceBench (Islam et al., 2023) builds every test case around an evidence string for the same reason, and found that GPT-4-Turbo with retrieval answered 81% of a 150-question sample incorrectly or not at all.
- High confidence alone isn't enough. In the BCG/HBS field experiment on GPT-4 (Dell'Acqua et al., 2023), consultants were faster on tasks inside the model's capability but 19 percentage points less likely to reach the right answer on a task outside it. Fluent output is not evidence of correctness.
- Absence can't be quoted, so every "not in this agreement" answer gets a human check.

## Limitations

- Three agreements and 28 fields per model is a small sample, so differences of a few points between models are noise.
- One grader, who also wrote the keys, with AI-drafted verdicts. AI-assisted grading can share blind spots with the models being graded; every verdict was checked by the grader to limit this. Ambiguous fields (scope of a covenant, MFN exceptions) can reasonably be read more than one way; notes in the key and the grading sheet record those calls, and any key corrections are logged as Key error with the reason.
- Retrieval was tuned on the same three agreements after the first run (see Results), so these scores are likely optimistic for new documents. A held-out set graded the same way is the next step.
- The manual time is an estimate, not a log.
- Context packs choose sections by title and definitions by name. A term buried in an unexpected section can be left out of a pack, and the model is told when an excerpt was truncated or omitted.
- One run per model, so run-to-run variation isn't measured. Results hold for the model versions, date and settings recorded in each run file and in `config/models.json` (medium reasoning effort for all three; temperature 0 for Gemini, provider defaults for the others). They should be re-run when a model changes.

## Results (December 2026)

252 answers (3 agreements × 28 fields × 3 models) were merged into 218 grading rows: 212 graded Correct, 6 Partial, none Wrong. Full tables are in [`results/scorecard.md`](../results/scorecard.md); the app's Evaluations page shows every answer next to the key.

| Model | Core accuracy | Strict | Invented / missed | Auto-accepted | Errors among auto-accepted | Cost per agreement | Model time per agreement |
|---|---|---|---|---|---|---|---|
| Claude Sonnet 5.5 | 99.3% | 98.7% | 0 / 0 | 73% | 0 | $0.31 | 47 s |
| GPT-6.2 Sol | 98.0% | 96.0% | 0 / 0 | 45% | 0 | $0.20 | 81 s |
| Gemini 4 Neon | 99.3% | 98.7% | 0 / 0 | 86% | 0 | $0.73 | 446 s |

What the numbers say:

- **The routing rule held.** None of the 171 auto-accepted answers was graded wrong or partial. The models differ mainly in how much they send to review: GPT-6.2 Sol is cheapest but routes more than half its answers to a person.
- **Retrieval mattered more than the model.** In the first run, answers marked "not found" although the key had a value numbered 5 (Claude), 8 (Gemini) and 10 (GPT). Most came from excerpts that never reached the model. After the context packs were fixed (definitions matched by their words, plus the passages where key defined terms are used), every model missed none.
- **The misses that remain are judgment calls.** All six partial rows are in the hardest definitions: the cost-savings realization window, the Available Amount builder, and the Chewy-style blocker.
- **Default model: Claude Sonnet 5.5.** It ties for the best accuracy at about 43% of Gemini's cost and a tenth of its model time.
