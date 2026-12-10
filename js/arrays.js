// arrays.js — where the numbers to sort come from.
//
//   * presets: random, reversed (worst case), nearly sorted, few unique values,
//     and already sorted (best case)
//   * parseValues(): reads the numbers a teacher types, such as "5, 2, 9, 1",
//     and explains what is wrong if the text cannot be used
//
// Every value is a whole number from MIN_VALUE to MAX_VALUE, and an array has
// MIN_COUNT to MAX_COUNT values, so each bar is tall enough to see and its
// value label fits above it.

"use strict";

const Arrays = (function () {

    const MIN_VALUE = 1, MAX_VALUE = 99;
    const MIN_COUNT = 2, MAX_COUNT = 40;

    // whole number from lo to hi (both included)
    function randInt(lo, hi) {
        return lo + Math.floor(Math.random() * (hi - lo + 1));
    }

    // n random values from 5 to 99 (the GA2 behaviour)
    function random(n) {
        const a = [];
        for (let i = 0; i < n; i++) a.push(randInt(5, 99));
        return a;
    }

    // n different-looking values spread evenly from about 8 to 99, smallest first
    function ascending(n) {
        const a = [];
        for (let i = 0; i < n; i++) a.push(Math.round(8 + (91 * (i + 1)) / n));
        return a;
    }

    // Swap two random neighbours about n/8 times: almost in order.
    function nearlySorted(n) {
        const a = ascending(n);
        const swaps = Math.max(1, Math.round(n / 8));
        for (let s = 0; s < swaps; s++) {
            const i = randInt(0, n - 2);
            [a[i], a[i + 1]] = [a[i + 1], a[i]];
        }
        return a;
    }

    // Only four different heights, shuffled: shows how each sort handles equal keys.
    function fewUnique(n) {
        const levels = [20, 45, 70, 95];
        const a = [];
        for (let i = 0; i < n; i++) a.push(levels[randInt(0, levels.length - 1)]);
        return a;
    }

    // Values for a preset name.
    function preset(name, n) {
        switch (name) {
            case "reversed":  return ascending(n).reverse();
            case "nearly":    return nearlySorted(n);
            case "few":       return fewUnique(n);
            case "sorted":    return ascending(n);
            case "random":
            default:          return random(n);
        }
    }

    // Read the user's own numbers. Accepts commas, spaces, semicolons or new lines
    // between numbers. Returns { values } on success or { error } with a short
    // explanation a student or teacher can act on.
    function parseValues(text) {
        const parts = String(text).split(/[\s,;]+/).filter(p => p.length > 0);
        if (parts.length === 0) {
            return { error: "Type some numbers first, for example 5, 2, 9, 1." };
        }
        const values = [];
        for (const p of parts) {
            if (!/^[+]?\d+$/.test(p)) {
                return { error: `"${p}" is not a whole number. Use whole numbers from ${MIN_VALUE} to ${MAX_VALUE}.` };
            }
            const v = parseInt(p, 10);
            if (v < MIN_VALUE || v > MAX_VALUE) {
                return { error: `${v} is out of range. Use whole numbers from ${MIN_VALUE} to ${MAX_VALUE}.` };
            }
            values.push(v);
        }
        if (values.length < MIN_COUNT) {
            return { error: `Enter at least ${MIN_COUNT} numbers.` };
        }
        if (values.length > MAX_COUNT) {
            return { error: `That is ${values.length} numbers; the most is ${MAX_COUNT}.` };
        }
        return { values };
    }

    return { preset, parseValues, MIN_VALUE, MAX_VALUE, MIN_COUNT, MAX_COUNT };
})();
