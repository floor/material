# Idle JavaScript heap

Measured for material 3.24.0 at 7872dea7b9ce4497dfecb4761bbacb359f667434 on 2026-12-27 (UTC).
Figures are bytes per idle instance, shown as measured / ceiling.

| Component | Instances per trial | Factory | Custom element |
| --- | ---: | ---: | ---: |
| textField | 1000 | 9623.9/9875 (pass) | 11015.8/11579 (pass) |
| carousel | 200 | 12906.0/13312 (pass) | 13949.3/14530 (pass) |
| button | 1000 | 4891.9/5217 (pass) | 5732.0/6250 (pass) |
| switch | 1000 | 4914.5/5315 (pass) | 5582.6/6337 (pass) |
| checkbox | 1000 | 4474.8/4867 (pass) | 5253.9/5898 (pass) |
| divider | 1000 | 1367.5/1561 (pass) | 1699.8/1867 (pass) |
| badge | 1000 | 2947.1/3109 (pass) | 3278.5/3452 (pass) |
| iconButton | 1000 | 5345.5/5496 (pass) | 6161.2/6333 (pass) |
| fab | 1000 | 4137.2/4253 (pass) | 4621.9/4771 (pass) |
| extendedFab | 1000 | 4705.5/4811 (pass) | 5718.6/5815 (pass) |
| progress | 1000 | 6763.0/6944 (pass) | 7024.0/7256 (pass) |
| loadingIndicator | 1000 | 3300.8/3471 (pass) | 3573.9/3770 (pass) |
| slider | 1000 | 8288.5/8477 (pass) | 9105.3/9322 (pass) |
| card | 1000 | 3110.5/3245 (pass) | 3286.3/3446 (pass) |
| tooltip | 1000 | 3402.6/3527 (pass) | 3783.3/3925 (pass) |
| snackbar | 1000 | 4013.8/4138 (pass) | 5192.3/5356 (pass) |
| appBar | 500 | 2748.3/2896 (pass) | 3870.2/4034 (pass) |
| bottomAppBar | 500 | 2157.0/2303 (pass) | 2665.6/2825 (pass) |
| toolbar | 500 | 3090.1/3238 (pass) | 4726.5/4867 (pass) |
| search | 500 | 8462.5/8615 (pass) | 10373.1/10754 (pass) |
| splitButton | 500 | 15378.5/15711 (pass) | 14858.1/15181 (pass) |
| radios | 500 | 4006.9/4168 (pass) | 4991.7/5184 (pass) |
| tabs | 500 | 20150.5/20616 (pass) | 21100.8/21607 (pass) |
| chips | 500 | 15089.2/15485 (pass) | 16515.2/17088 (pass) |
| buttonGroup | 500 | 15517.8/15819 (pass) | 17001.1/17431 (pass) |
| list | 500 | 5559.7/5749 (pass) | 7205.8/7381 (pass) |
| menu | 500 | 11749.8/12000 (pass) | 13767.9/14080 (pass) |
| fabMenu | 1000 | 24748.3/25176 (pass) | 26634.3/27144 (pass) |
| select | 500 | 16017.1/16368 (pass) | 17168.4/17645 (pass) |
| navigationBar | 200 | 3104.5/3250 (pass) | 4288.3/4463 (pass) |
| navigationRail | 200 | 3925.3/4083 (pass) | 5465.0/5602 (pass) |
| navigationDrawer | 200 | 6934.7/7097 (pass) | 9236.5/9495 (pass) |
| dialog | 200 | 6851.0/6994 (pass) | 8644.8/8820 (pass) |
| bottomSheet | 200 | 5492.3/5611 (pass) | 7325.7/7496 (pass) |
| sideSheet | 200 | 9602.9/9800 (pass) | 10968.4/11211 (pass) |
| datepicker | 200 | 7284.6/7551 (pass) | 8872.1/9020 (pass) |
| timepicker | 500 | 9157.7/9415 (pass) | 11000.2/11333 (pass) |
| scrollField | 500 | 7473.2/7569 (pass) | 9373.6/9547 (pass) |
| segmentedButton | 500 | 5065.6/5266 (pass) | 6320.6/6514 (pass) |

## Method

Headless Chromium (HeadlessChrome/161.0.8219.4), with 3 trials for each component and API. The instance count is listed per row.
After warm-up and teardown, collect garbage twice and read the used JavaScript heap through Chromium DevTools Protocol. Mount the idle instances, repeat the collection and reading, and divide the heap increase by the instance count.
The table reports the median of those trials. The pass or fail verdict uses the full-precision median.
The idle ceiling is the ceil of the max of five gate runs plus the greater of 150 B and 2% of that max. The gate reading stays the median of three trials.
A ceiling cannot see a loss under the margin plus the run-to-run swing, about 150-300 B per leaf.
Noisy until the cause is known: timepicker element, divider element.
The gate warm-up count stays the one already in this check, at most 200. At 200 the checkbox element reads 5,904.2 B (spread 2.3) at 200 instances and 5,911.6 B at 1,000. A warm-up of 500 or 1,000 inflates the 200-instance reading to 6,344.5 B and 6,435.4 B, so the count is not raised. A 159 B gap against a report is that report harness at warm-up 20, not an instance-count effect. One 56 B step in five runs at 1,000 instances is noise in the gate; the ceiling still uses the max.

Repeat from this release checkout with `bun run build && bun run heap-budgets:check --write`.
