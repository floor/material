# Idle JavaScript heap

Measured for material 3.24.0 at 7872dea7b9ce4497dfecb4761bbacb359f667434 on 2026-12-27 (UTC).
Figures are bytes per idle instance, shown as measured / ceiling.

| Component | Instances per trial | Factory | Custom element |
| --- | ---: | ---: | ---: |
| textField | 1000 | 9624.2/9875 (pass) | 11020.3/11579 (pass) |
| carousel | 200 | 12908.6/13312 (pass) | 13950.7/14530 (pass) |
| button | 1000 | 4892.3/5217 (pass) | 5732.5/6250 (pass) |
| switch | 1000 | 4914.9/5315 (pass) | 5577.0/6337 (pass) |
| checkbox | 1000 | 4475.1/4867 (pass) | 5253.5/5898 (pass) |
| divider | 1000 | 1367.8/1561 (pass) | 1696.9/1867 (pass) |
| badge | 1000 | 2947.5/3109 (pass) | 3278.3/3452 (pass) |
| iconButton | 1000 | 5345.9/5496 (pass) | 6161.9/6333 (pass) |
| fab | 1000 | 4137.3/4253 (pass) | 4621.9/4771 (pass) |
| extendedFab | 1000 | 4705.8/4811 (pass) | 5718.5/5815 (pass) |
| progress | 1000 | 6763.5/6944 (pass) | 7031.7/7256 (pass) |
| loadingIndicator | 1000 | 3284.4/3471 (pass) | 3596.2/3770 (pass) |
| slider | 1000 | 8288.6/8477 (pass) | 9104.8/9322 (pass) |
| card | 1000 | 3110.0/3245 (pass) | 3286.0/3446 (pass) |
| tooltip | 1000 | 3403.0/3527 (pass) | 3783.2/3925 (pass) |
| snackbar | 1000 | 4014.2/4138 (pass) | 5192.3/5356 (pass) |
| appBar | 500 | 2746.2/2896 (pass) | 3870.2/4034 (pass) |
| bottomAppBar | 500 | 2157.5/2303 (pass) | 2665.7/2825 (pass) |
| toolbar | 500 | 3090.7/3238 (pass) | 4730.2/4867 (pass) |
| search | 500 | 8463.5/8615 (pass) | 10392.2/10754 (pass) |
| splitButton | 500 | 15381.4/15711 (pass) | 14871.4/15181 (pass) |
| radios | 500 | 4006.0/4168 (pass) | 4992.4/5184 (pass) |
| tabs | 500 | 20151.7/20616 (pass) | 21102.1/21607 (pass) |
| chips | 500 | 15116.2/15485 (pass) | 16520.9/17088 (pass) |
| buttonGroup | 500 | 15519.1/15819 (pass) | 17084.1/17431 (pass) |
| list | 500 | 5562.7/5749 (pass) | 7205.5/7381 (pass) |
| menu | 500 | 11751.0/12000 (pass) | 13765.5/14080 (pass) |
| fabMenu | 500 | 24843.1/25425 (pass) | 26771.3/27361 (pass) |
| select | 500 | 16018.9/16368 (pass) | 17170.5/17645 (pass) |
| navigationBar | 200 | 3104.5/3250 (pass) | 4308.0/4463 (pass) |
| navigationRail | 200 | 3925.4/4083 (pass) | 5444.2/5602 (pass) |
| navigationDrawer | 200 | 6934.7/7097 (pass) | 9245.1/9495 (pass) |
| dialog | 200 | 6851.0/6994 (pass) | 8644.4/8820 (pass) |
| bottomSheet | 200 | 5492.3/5611 (pass) | 7325.7/7496 (pass) |
| sideSheet | 200 | 9610.8/9800 (pass) | 10968.9/11211 (pass) |
| datepicker | 200 | 7284.6/7551 (pass) | 8872.4/9020 (pass) |
| timepicker | 200 | 8961.4/9294 (pass) | 11145.6/11448 (pass) |

## Method

Headless Chromium (HeadlessChrome/161.0.8219.4), with 3 trials for each component and API. The instance count is listed per row.
After warm-up and teardown, collect garbage twice and read the used JavaScript heap through Chromium DevTools Protocol. Mount the idle instances, repeat the collection and reading, and divide the heap increase by the instance count.
The table reports the median of those trials. The pass or fail verdict uses the full-precision median.
The idle ceiling is the ceil of the max of five gate runs plus the greater of 150 B and 2% of that max. The gate reading stays the median of three trials.
A ceiling cannot see a loss under the margin plus the run-to-run swing, about 150-300 B per leaf.
Noisy until the cause is known: timepicker element, divider element.
The gate warm-up count stays the one already in this check, at most 200. At 200 the checkbox element reads 5,904.2 B (spread 2.3) at 200 instances and 5,911.6 B at 1,000. A warm-up of 500 or 1,000 inflates the 200-instance reading to 6,344.5 B and 6,435.4 B, so the count is not raised. A 159 B gap against a report is that report harness at warm-up 20, not an instance-count effect. One 56 B step in five runs at 1,000 instances is noise in the gate; the ceiling still uses the max.

Repeat from this release checkout with `bun run build && bun run heap-budgets:check --write`.
