export const throttle = (fn, wait, options = {}) => {
    let timeout = null;
    let previous = 0;
    let lastArgs = null;
    let lastThis = null;
    const { leading = true, trailing = true } = options;
    const throttled = function (...args) {
        const now = Date.now();
        if (!previous && !leading) {
            previous = now;
        }
        const remaining = wait - (now - previous);
        if (remaining <= 0 || remaining > wait) {
            if (timeout) {
                clearTimeout(timeout);
                timeout = null;
            }
            previous = now;
            lastArgs = lastThis = null;
            fn.apply(this, args);
        }
        else if (trailing) {
            lastArgs = args;
            lastThis = this;
            if (!timeout) {
                timeout = window.setTimeout(() => {
                    const pendingArgs = lastArgs;
                    const pendingThis = lastThis;
                    previous = leading ? Date.now() : 0;
                    timeout = null;
                    lastArgs = lastThis = null;
                    fn.apply(pendingThis, pendingArgs);
                }, remaining);
            }
        }
    };
    return Object.assign(throttled, { cancel() {
            if (timeout !== null)
                clearTimeout(timeout);
            timeout = null;
            previous = 0;
            lastArgs = lastThis = null;
        } });
};
export const debounce = (fn, wait, options = {}) => {
    let timeout = null;
    let lastArgs = null;
    let lastThis = null;
    let lastCallTime = null;
    let lastInvokeTime = 0;
    const { leading = false, maxWait } = options;
    const shouldInvoke = (time) => {
        if (lastCallTime === null)
            return true;
        const timeSinceLastCall = time - lastCallTime;
        return (timeSinceLastCall >= wait ||
            timeSinceLastCall < 0 ||
            (maxWait !== undefined && time - lastInvokeTime >= maxWait));
    };
    const remainingWait = (time) => {
        const quiet = wait - (time - lastCallTime);
        return maxWait === undefined ? quiet : Math.min(quiet, maxWait - (time - lastInvokeTime));
    };
    const invokeFunc = (time) => {
        const args = lastArgs;
        const thisArg = lastThis;
        lastArgs = lastThis = null;
        lastInvokeTime = time;
        fn.apply(thisArg, args);
    };
    const timerExpired = () => {
        const time = Date.now();
        if (!shouldInvoke(time)) {
            timeout = window.setTimeout(timerExpired, remainingWait(time));
            return;
        }
        timeout = null;
        if (lastArgs)
            invokeFunc(time);
    };
    const debounced = function (...args) {
        const time = Date.now();
        const isInvoking = shouldInvoke(time);
        lastArgs = args;
        lastThis = this;
        lastCallTime = time;
        if (isInvoking) {
            if (timeout === null) {
                lastInvokeTime = time;
                timeout = window.setTimeout(timerExpired, wait);
                if (leading)
                    invokeFunc(time);
                return;
            }
            if (maxWait !== undefined) {
                window.clearTimeout(timeout);
                timeout = window.setTimeout(timerExpired, wait);
                invokeFunc(time);
                return;
            }
        }
        if (timeout === null) {
            timeout = window.setTimeout(timerExpired, wait);
        }
    };
    return Object.assign(debounced, { cancel() {
            if (timeout !== null)
                window.clearTimeout(timeout);
            timeout = null;
            lastArgs = lastThis = lastCallTime = null;
            lastInvokeTime = 0;
        } });
};
export const once = (fn) => {
    let called = false;
    let result;
    return function (...args) {
        if (!called) {
            called = true;
            result = fn.apply(this, args);
        }
        return result;
    };
};
