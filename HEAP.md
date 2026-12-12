# Idle JavaScript heap

Measured for material 3.18.2 at 523fc0edf42b277f1fb7fee123d504a9aabd1372 on 2026-12-12 (UTC).
Figures are bytes per idle instance, shown as measured / ceiling.

| Component | Instances per trial | Factory | Custom element |
| --- | ---: | ---: | ---: |
| textField | 1000 | 9842.0/9920 (pass) | 11538.9/11579 (pass) |
| carousel | 200 | 11676.7/12993 (pass) | 12944.0/14530 (pass) |
| button | 1000 | 5228.6/5989 (pass) | 6239.5/7031 (pass) |
| switch | 1000 | 5314.1/6157 (pass) | 6234.7/7116 (pass) |
| checkbox | 1000 | 4878.8/5030 (pass) | 5854.8/6062 (pass) |

## Method

Headless Chromium (HeadlessChrome/153.0.8010.12), with 3 trials for each component and API. The instance count is listed per row.
After warm-up and teardown, collect garbage twice and read the used JavaScript heap through Chromium DevTools Protocol. Mount the idle instances, repeat the collection and reading, and divide the heap increase by the instance count.
The table reports the median of those trials. The pass or fail verdict uses the full-precision median.
The idle ceiling is the ceil of the max of five gate runs plus the greater of 150 B and 2% of that max. The gate reading stays the median of three trials.
A ceiling cannot see a loss under the margin plus the run-to-run swing, about 150-300 B per leaf.
Noisy until the cause is known: timepicker element, divider element.
The gate warm-up count stays the one already in this check, at most 200. At 200 the checkbox element reads 5,904.2 B (spread 2.3) at 200 instances and 5,911.6 B at 1,000. A warm-up of 500 or 1,000 inflates the 200-instance reading to 6,344.5 B and 6,435.4 B, so the count is not raised. A 159 B gap against a report is that report harness at warm-up 20, not an instance-count effect. One 56 B step in five runs at 1,000 instances is noise in the gate; the ceiling still uses the max.

Repeat from this release checkout with `bun run build && bun run heap-budgets:check --write`.
