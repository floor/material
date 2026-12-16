Section: Changed

**Elements**: element wrapper listeners, observer and activate callbacks are shared per element class and event teardown is stored as tuples; idle heap per element at 1,000 instances falls 115.8 B on checkbox, 118.7 B on switch and 144.6 B on text-field (10/10 alternating pairs each), 48.8 B on button; same behaviour and parts. (#1823)
