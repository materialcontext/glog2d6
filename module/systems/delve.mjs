/**
 * The dungeon turn: the clock the rules describe and nothing ran.
 *
 * The written exploration chapter is good -- ten-minute turns, an encounter
 * check every thirty, light that burns down, noise as a 2-in-6 trigger, and
 * an instruction that says in as many words that you cannot have a meaningful
 * campaign without strict time. Then nothing in the system kept the time, so
 * none of it happened, and torches and rations went back to being inventory
 * rather than a reason to turn around.
 *
 * This is the counter. It knows what a turn costs and what falls due; the
 * adapter rolls the dice and burns the torches.
 *
 * Pure: no Foundry globals.
 */

/** Ten minutes a turn, three turns to the half hour. */
export const MINUTES_PER_TURN = 10;
export const TURNS_PER_CHECK = 3;

/** Turns a party can press on before they owe themselves a rest. */
export const TURNS_PER_REST = 6;

/**
 * What a turn is spent on. Named, because "we search the room" and "we walk
 * down the corridor" costing the same ten minutes is the thing that makes
 * searching a decision.
 */
export const TURN_KINDS = Object.freeze([
    { key: "move", label: "Move through a known area", note: "Mapped ground, at dungeon speed." },
    { key: "explore", label: "Enter somewhere new", note: "Looking as you go, which is why it takes a turn." },
    { key: "search", label: "Search", note: "Ten minutes with your hands in it. This is what a turn is for." },
    { key: "force", label: "Force something", note: "A door, a grate, a lid. Loud." },
    { key: "rest", label: "Rest", note: "One turn in six, or start taking the penalty." },
    { key: "other", label: "Something else", note: "Still ten minutes." }
]);

/** Noise brings a check of its own, outside the clock. */
export const NOISE_IN = 6;

const num = value => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
};

/** A fresh delve. */
export function newDelve() {
    return { turn: 0, sinceCheck: 0, sinceRest: 0, lightBurned: 0 };
}

/**
 * Spend a turn.
 *
 * Returns the new state and what fell due, so the caller rolls the encounter
 * die and burns the light rather than this deciding it.
 */
export function advance(state = newDelve(), { kind = "move", noisy = false } = {}) {
    const turn = num(state.turn) + 1;
    const resting = kind === "rest";
    const sinceCheck = num(state.sinceCheck) + 1;
    const due = sinceCheck >= TURNS_PER_CHECK;
    const sinceRest = resting ? 0 : num(state.sinceRest) + 1;

    return {
        state: {
            turn,
            sinceCheck: due ? 0 : sinceCheck,
            sinceRest,
            lightBurned: num(state.lightBurned) + (due ? 1 : 0)
        },
        turn,
        minutes: turn * MINUTES_PER_TURN,
        // The scheduled check. Light burns on these and not on noise checks,
        // which is what the rules say in so many words.
        encounterDue: due,
        burnLight: due,
        // Noise earns its own check, and no light burns for it.
        noiseCheck: Boolean(noisy),
        restDue: sinceRest >= TURNS_PER_REST,
        kind
    };
}

/** How the clock reads, for the GM's panel. */
export function clockReading(state = newDelve()) {
    const turn = num(state.turn);
    const minutes = turn * MINUTES_PER_TURN;
    return {
        turn,
        minutes,
        clock: `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`,
        untilCheck: Math.max(0, TURNS_PER_CHECK - num(state.sinceCheck)),
        untilRest: Math.max(0, TURNS_PER_REST - num(state.sinceRest)),
        restOverdue: num(state.sinceRest) >= TURNS_PER_REST,
        lightBurned: num(state.lightBurned)
    };
}

/**
 * What a light source has left after so many burns.
 *
 * Candles go out after four, torches and lamps after two, which is the
 * rules' own wording: a "burn" is one scheduled encounter check.
 */
export const LIGHT_BURNS = Object.freeze({ candle: 4, torch: 2, lamp: 2 });

export function lightRemaining(kind, burned) {
    const total = LIGHT_BURNS[kind] ?? LIGHT_BURNS.torch;
    return Math.max(0, total - Math.max(0, Math.floor(num(burned))));
}

export function lightIsOut(kind, burned) {
    return lightRemaining(kind, burned) === 0;
}

/**
 * Whether a party that has pressed on too long is Deprived.
 *
 * The condition already exists in the rules; this is the one trigger for it
 * the exploration chapter implies and never states.
 */
export function overdue(state = newDelve()) {
    return num(state.sinceRest) >= TURNS_PER_REST;
}
