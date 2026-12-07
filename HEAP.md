# Idle JavaScript heap

Measured for material 3.17.3 at c98a346732da5454c1121913c57dfb7a46db278c on 2026-12-07 (UTC).
Figures are bytes per idle instance, shown as measured / ceiling.

| Component | Instances per trial | Factory | Custom element |
| --- | ---: | ---: | ---: |
| textField | 1000 | 9630.2/9920 (pass) | 11241.9/11579 (pass) |
| carousel | 200 | 12373.3/12697 (pass) | 13895.7/14271 (pass) |
| button | 1000 | 5228.7/5989 (pass) | 6264.5/7031 (pass) |
| switch | 1000 | 5317.0/6157 (pass) | 6285.6/7116 (pass) |
| checkbox | 1000 | 4874.2/5030 (pass) | 5850.7/5970 (pass) |

## Method

Headless Chromium (HeadlessChrome/153.0.8010.12), with 3 trials for each component and API. The instance count is listed per row.
After warm-up and teardown, collect garbage twice and read the used JavaScript heap through Chromium DevTools Protocol. Mount the idle instances, repeat the collection and reading, and divide the heap increase by the instance count.
The table reports the median of those trials. The pass or fail verdict uses the full-precision median.

Repeat from this release checkout with `bun run build && bun run heap-budgets:check --write`.
