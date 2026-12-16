Section: Changed

**Elements**: the wrapper's listener, observer and activate callbacks are shared per element class instead of allocated per instance, and teardown stores event unsubscriptions as tuples; measured figures to follow. (#NNNN)
