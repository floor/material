export const FLING_SPEED = 400;
const LONGEST_THROW = 2;
export const SETTLE_RATE = 20;
export const REST_DISTANCE = 0.5;
export const REST_SPEED = 5;
const FLING_RATE = Math.log(0.78) / Math.log(0.9);
const FLING_DECELERATION = 0.015 * 9.80665 * 39.37 * 160 * 0.84;
export const flingDistance = (velocity) => {
    const speed = Math.abs(velocity);
    if (!(speed > 0))
        return 0;
    const raw = FLING_DECELERATION * Math.exp((FLING_RATE / (FLING_RATE - 1)) * Math.log((0.35 * speed) / FLING_DECELERATION));
    return Number.isFinite(raw) && raw < 1e150 ? raw : 1e150;
};
export const towardSnap = (position, landing, speed) => {
    const delta = landing - position;
    const duration = (3 * Math.abs(delta)) / speed;
    return { duration, at: (t) => landing - delta * (1 - t / duration) ** 3 };
};
const coast = (position, velocity, start, end) => {
    const speed = Math.abs(velocity);
    const low = Math.min(start, end, position);
    const high = Math.max(start, end, position);
    const room = velocity > 0 ? high - position : velocity < 0 ? position - low : 0;
    if (speed < FLING_SPEED || !(room > 0))
        return { kind: "free", duration: 0, at: () => position };
    const distance = flingDistance(speed);
    const tau = distance / speed;
    const restDistance = distance * (1 - 20 / speed);
    const hitsEnd = room < restDistance;
    const duration = tau * (hitsEnd ? -Math.log1p(-room / distance) : Math.log(speed / 20));
    const final = hitsEnd ? (velocity > 0 ? high : low) : position + Math.sign(velocity) * restDistance;
    return {
        kind: "free",
        duration: Number.isFinite(duration) ? duration : 0,
        at: (t) => !(t > 0) ? position : t >= duration ? final
            : Math.min(high, Math.max(low, position - Math.sign(velocity) * distance * Math.expm1(-t / tau))),
    };
};
const settle = (position, velocity, landing) => {
    const offset = position - landing;
    const carry = velocity + SETTLE_RATE * offset;
    const sample = (t) => {
        const decay = Math.exp(-SETTLE_RATE * t);
        const timed = t * decay;
        return [offset * decay + carry * timed, velocity * decay - carry * (SETTLE_RATE * timed)];
    };
    const rests = (t) => {
        const [distance, speed] = sample(t);
        return Math.abs(distance) <= REST_DISTANCE && Math.abs(speed) <= REST_SPEED;
    };
    const turn = carry !== 0 && Number.isFinite(carry) ? Math.max(0, velocity / (SETTLE_RATE * carry)) : 0;
    let low = rests(turn) ? 0 : turn;
    let high = !Number.isFinite(offset) || !Number.isFinite(carry) || (rests(0) && rests(turn)) ? 0 : Math.max(low + 0.05, 1);
    while (high > 0 && high < 35 && !rests(high))
        high *= 2;
    for (let i = 0; high > 0 && i < 32; i++) {
        if (rests((low + high) / 2))
            high = (low + high) / 2;
        else
            low = (low + high) / 2;
    }
    return {
        kind: "settle",
        duration: high,
        at: (t) => !(t > 0) ? position : t >= high ? landing : landing + sample(t)[0],
    };
};
export const release = ({ position, velocity, landing, start = 0, end }) => {
    if (landing === null)
        return coast(position, velocity, start, end);
    const speed = Math.abs(velocity);
    const delta = landing - position;
    if (speed >= FLING_SPEED && delta !== 0 && Math.sign(delta) === Math.sign(velocity)) {
        const curve = towardSnap(position, landing, speed);
        if (curve.duration <= LONGEST_THROW) {
            return {
                kind: "throw",
                duration: curve.duration,
                at: (t) => !(t > 0) ? position : t >= curve.duration ? landing : curve.at(t),
            };
        }
    }
    return settle(position, velocity, landing);
};
