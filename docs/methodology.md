# Evaluation methodology

The question is not "can a model read a credit agreement fast" but "which of its answers can an analyst trust, and how much review is still needed". Everything below is set up to answer that honestly.

## Ground truth

- **Answer key built by hand.** For the first agreement (Sinclair), the analyst fills the 28-field key from the agreement alone, with no AI tools, logging each working session in the template's Timer tab. That time is the manual baseline.
- **Format.** For each field: whether the term exists (Y/N), the value as it would appear on a tear sheet, and the section. "Not in this agreement" is a real answer and is graded like a value.
- **Agreements 2 and 3 (Ranpak, Artivion)** are graded by adjudication instead of a pre-built key: the grader checks each answer against the agreement, starting from the quoted clause and cited section. This is faster but can anchor the grader on the models' answers and can miss an error every model shares, so their results are reported separately from the blind-keyed agreement.

## Grading

- **Blind.** In the grading sheet, answers are shuffled within each field and labelled Answer 1, 2, 3. The answer-to-model map (`eval/blind_map.json`) stays closed until every verdict is in.
- **Rules first, judgment second.** Some answers are scored by rule: both sides say "not in agreement"; numbers that match (SOFR floor, amortization, months); names and dates that match. Everything else (grids, baskets, step-downs, scope) gets a human verdict.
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
- One grader. Ambiguous fields (scope of a covenant, MFN exceptions) can reasonably be read more than one way; notes in the grading sheet record those calls.
- Context packs choose sections by title and definitions by name. A term buried in an unexpected section can be left out of a pack, and the model is told when an excerpt was truncated or omitted.
- Results hold for the model versions and date recorded in each run file, at temperature 0. They should be re-run when a model changes.
