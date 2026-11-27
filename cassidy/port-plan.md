# Running this in Cassidy

The pipeline maps one-to-one onto a Cassidy Workflow, so an analyst can upload an agreement and get the tear sheet without touching code. The deterministic steps (parsing, quote checks) run in Cassidy's Run Code action with the same JavaScript as `src/`; the model steps use Generate Text with structured output fields.

| Pipeline step | Cassidy Workflow block |
|---|---|
| Upload agreement | **Manual** trigger with a **File** input (the agreement) and a **Text** input (borrower name) |
| Parse and build packs | **Run Code** (JavaScript): `src/agreement.mjs` + `src/packs.mjs`, with `cheerio` added under NPM Packages. Returns the list of 7 packs |
| Extract each field group | **Loop** over the packs, with a **Generate Text** step inside it: the system prompt is `prompts/extract_group.md`, temperature 0.1, and a **Structured Output Field** "Fields" (Object, list) with sub-fields field_id, found, value, section, quote, confidence, note |
| Verify quotes and route | **Run Code**: `src/verify.mjs` against the parsed agreement |
| Human review | **Paths**: if any answer is routed to review, **Request Approval to Continue** goes to the analyst, listing the flagged fields with their quotes |
| Tear sheet | **Export as Excel** |

## Model comparison in Cassidy

Cassidy lets each Generate Text step use a different model from OpenAI, Anthropic or Google. Duplicate the workflow, change only the extraction step's **AI Model**, and run each copy over the three agreements with **Bulk Run**. Export the answers to `runs/<model>/<agreement>/answers.json` and grade them with `eval/grade.py` as before.

## To confirm once trial access is granted

- File input formats and size limits (EDGAR exhibits are 1–2 MB of HTML)
- Run Code time, memory and output-size limits (the parsed agreement is about 1 MB of text)
- Credits used per run for each model
