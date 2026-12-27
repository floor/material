# Idle JavaScript heap

Measured for material 3.23.13 at 370e55612d65d9564621f55f0d813ba71f1f3adb on 2026-12-27 (UTC).
Figures are bytes per idle instance, shown as measured / ceiling.

| Component | Instances per trial | Factory | Custom element |
| --- | ---: | ---: | ---: |
| textField | 1000 | 9624.2/9875 (pass) | 11020.0/11579 (pass) |
| carousel | 200 | 12907.2/13312 (pass) | 13948.4/14530 (pass) |
| button | 1000 | 4912.4/5217 (pass) | 5754.0/6250 (pass) |
| switch | 1000 | 4914.9/5315 (pass) | 5582.8/6337 (pass) |
| checkbox | 1000 | 4475.2/4867 (pass) | 5253.6/5898 (pass) |

## Method

Headless Chromium (HeadlessChrome/161.0.8219.4), with 3 trials for each component and API. The instance count is listed per row.
After warm-up and teardown, collect garbage twice and read the used JavaScript heap through Chromium DevTools Protocol. Mount the idle instances, repeat the collection and reading, and divide the heap increase by the instance count.
The table reports the median of those trials. The pass or fail verdict uses the full-precision median.
The idle ceiling is the ceil of the max of five gate runs plus the greater of 150 B and 2% of that max. The gate reading stays the median of three trials.
A ceiling cannot see a loss under the margin plus the run-to-run swing, about 150-300 B per leaf.
Noisy until the cause is known: timepicker element, divider element.
The gate warm-up count stays the one already in this check, at most 200. At 200 the checkbox element reads 5,904.2 B (spread 2.3) at 200 instances and 5,911.6 B at 1,000. A warm-up of 500 or 1,000 inflates the 200-instance reading to 6,344.5 B and 6,435.4 B, so the count is not raised. A 159 B gap against a report is that report harness at warm-up 20, not an instance-count effect. One 56 B step in five runs at 1,000 instances is noise in the gate; the ceiling still uses the max.

Repeat from this release checkout with `bun run build && bun run heap-budgets:check --write`.
