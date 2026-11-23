# Output Formats

## Question

Which format should our tools use for data a model reads, and for data a model writes?
The [Agent Tool Interfaces](../../docs/decisions/2026-09-27-agent-tool-interfaces.md) record chose CSV for lists a model reads and NDJSON for data it writes, on token counts and outside results; this experiment checks that on our own cases.

## Setup

The same 30 tasks ([`data.json`](data.json)) are rendered in each format by [`generate`](generate), with the official TOON encoder for TOON.
Titles include commas, quotes, colons, and values that look like booleans or numbers, which is where formats break.

- Reading: three questions over all 30 tasks (sum a filtered column, count matching rows, find the row with the largest value), graded by exact answer.
- Writing: convert an 8-row Markdown table to the format, graded by parsing the answer (the official decoder for TOON) and comparing every field.

Each case is one model call with no harness or tools (`direct`), so the format is the only thing that changes.

## Conclusion

CSV for data a model reads, and any format but TOON for data it writes; this backs the [Agent Tool Interfaces](../../docs/decisions/2026-09-27-agent-tool-interfaces.md) record as it stands.
Run 2026-11-23 on GPT-6 Luna, DeepSeek V4.1 Flash, and Claude Haiku 5.5 through Vercel with zero data retention, three repetitions of every case: 216 runs, $0.06 billed.

- **Reading:** no format read more accurately than another.
  Haiku 5.5 answered every question in every format, and Luna all but one TOON sum; the misses come from DeepSeek V4.1 Flash, which got the sum wrong in every format and passed 33% to 67% of its reading runs whatever the format.
  CSV prompts were the smallest (557 tokens on average, against 595 for TOON, 882 for `key: value`, 923 for minified JSON, 949 for NDJSON, and 1,492 for pretty JSON), and cost per passed read was a third lower than pretty JSON's (ratio 0.66, 95% interval 0.48 to 0.84); against the other formats the cost gap is within noise.
- **Writing:** TOON was the only format any model wrote wrong.
  DeepSeek V4.1 Flash wrote invalid TOON in all 3 runs (rows indented a level too deep) and Luna in 1 of 3 (a stray character after a closing quote); every model wrote valid, complete CSV, NDJSON, minified and pretty JSON, and `key: value` every time.
  NDJSON took 258 output tokens against TOON's 355 and pretty JSON's 403.
- **Significance:** pass-rate gaps here can't reach p < 0.05: there are 12 model and case pairs, and the largest gap, NDJSON over TOON (4 pairs better, none worse), gives p = 0.125 on an exact sign-flip test.
  So "TOON is worse to write" is a consistent signal on 2 of 3 models, not a proven difference; the token and cost gaps are the firm results.

## Not measured

Nested data, lists longer than 30 rows, and formats inside an agent loop where the model also calls tools.
Token counts per format come from the runs' `tokens_in`, since every variant asks the same questions.
