// animator.js — plays the recorded steps one at a time.
//
// It owns the state the renderer needs: which bar is in which slot, which bars
// are sorted, the current step and how far through it we are (t from 0 to 1).
// The renderer only asks "where is each bar and what colour is it?".
//
// GA3 additions:
//   * every bar remembers how often it was compared and swapped (shown when picked)
//   * onStep(step, animator) is called when a step starts, so audio.js can play a tone
//   * stepBack() / jumpTo(k) rebuild the state after the first k steps, so a
//     teacher can go back and explain a step again
//   * merge sort: extra rows of slots in FRONT of the array, one per level of
//     recursion. split steps bring a part of the array one row forward; while
//     merging, move steps take the smaller front value one row back
//   * quiz mode: gate(step, index) can hold playback before a step until the
//     question is answered
//   * race mode: two animators run side by side, each with its own lane x

"use strict";

// Cubic Bézier: p(t) = (1-t)^3 P0 + 3(1-t)^2 t P1 + 3(1-t) t^2 P2 + t^3 P3
function bezier3(p0, p1, p2, p3, t) {
    const u = 1 - t;
    const b0 = u * u * u, b1 = 3 * u * u * t, b2 = 3 * u * t * t, b3 = t * t * t;
    return vec3(
        b0 * p0[0] + b1 * p1[0] + b2 * p2[0] + b3 * p3[0],
        b0 * p0[1] + b1 * p1[1] + b2 * p2[1] + b3 * p3[1],
        b0 * p0[2] + b1 * p1[2] + b2 * p2[2] + b3 * p3[2]
    );
}

// ease in and out so a swap starts and ends gently
function smoothstep(t) {
    return t * t * (3 - 2 * t);
}

// Plays a recorded list of sort steps over time and tracks where every bar is.
class SortAnimator {
    // Set the bar spacing and step lengths, then start with an empty array.
    constructor() {
        this.spacing = 1.0;      // distance between neighbouring bars
        // how long each step type lasts, in "speed units" (the speed slider
        // sets how many seconds one unit is)
        this.durations = { compare: 1.0, swap: 1.6, sorted: 0.35, pivot: 0.6, range: 0.3,
                           split: 0.9, move: 1.0, done: 0.0 };
        this.onStep = null;      // optional callback(step, animator) when a step starts (sound)
        this.gate = null;        // optional gate(step, index): true = wait here (quiz mode)
        this.laneX = 0;          // x of the middle of this animator's row (race mode: left / right)
        this.laneZ = 0;          // z of the array (row 0)
        this.maxArc = 3.0;       // deepest swap arc, so long swaps don't swing too far
        this.reset([], "bubble");
    }

    // Start over with a new input array and algorithm.
    reset(values, algorithm) {
        this.algorithm = algorithm;
        this.initialValues = values.slice();
        // tallest value, so the renderer can scale every bar to fit (small typed
        // numbers such as 5, 2, 9, 1 still give tall bars)
        this.maxValue = values.length ? Math.max(...values) : 1;
        // merge sort: how many rows the bars come forward, and how far apart the
        // rows are (a little less for long arrays, so the scene stays compact)
        this.levels = algorithm === "merge" ? Sorts.mergeLevels(values.length) : 0;
        this.levelGap = Math.max(1.05, 2.0 - 0.025 * values.length);
        const rec = values.length ? Sorts.record(algorithm, values) : { steps: [{ type: "done" }] };
        this.steps = rec.steps;
        this.clearProgress();
    }

    // Put every bar back in its starting slot and go back to step 0
    // (same values, same recorded steps).
    clearProgress() {
        // one bar object per value; slots[k] is the bar currently at index k.
        // A bar keeps its id while it moves, so a picked bar can be followed.
        this.slots = this.initialValues.map((v, k) => ({
            id: k, value: v, sorted: false, pivot: false, compares: 0, swaps: 0, moves: 0
        }));
        // rows[0] is the array itself; merge sort's rows 1, 2, ... sit in front of it.
        // rows[r][k] is the bar at index k of row r, or null.
        this.rows = [this.slots];
        for (let r = 1; r <= this.levels; r++) this.rows.push(this.initialValues.map(() => null));
        this.minSlot = -1;       // selection sort: index of the smallest value found so far
        this.index = 0;          // next step to start
        this.current = null;     // step being animated right now
        this.t = 0;              // progress through the current step
        this.playing = false;
        this.stepTarget = -1;    // while paused: keep animating until index reaches this
        this.comparisons = 0;
        this.swaps = 0;
        this.moves = 0;          // merge sort: bars moved back one row while merging
        this.waiting = false;    // quiz mode: held before a step until it is answered
        this.passed = -1;        // quiz mode: step index the gate has already let through
        this.line = -1;          // highlighted pseudocode line
        this.range = null;       // quick sort's active [lo, hi]
        this.done = false;
        this.message = "Press Play (Space) or Step (→) to start.";
    }

    get n() { return this.slots.length; }

    // Every bar with where it is: { bar, slot, level } (level 0 = in the array,
    // 1, 2, ... = merge sort rows in front of it).
    bars() {
        const out = [];
        this.rows.forEach((row, level) => row.forEach((bar, k) => { if (bar) out.push({ bar, slot: k, level }); }));
        return out;
    }

    // The bar at index k of row "level" (row 0 = the array), or null.
    barAt(k, level) {
        const row = this.rows[level || 0];
        return row ? row[k] || null : null;
    }

    // z of row "level": the array is at laneZ, merge sort's rows come towards the viewer.
    rowZ(level) {
        return this.laneZ + (level || 0) * this.levelGap;
    }

    // "Moves" for merge sort, "swaps" for the others (shown in the counters).
    get writes() { return this.algorithm === "merge" ? this.moves : this.swaps; }

    // Rebuild the state as it is after the first k steps, with no animation and
    // no sound. Replaying from the start is simple and always exact, because the
    // steps are a fixed recording (at most a few thousand steps for 40 bars).
    jumpTo(k) {
        k = Math.max(0, Math.min(k, this.steps.length));
        this.clearProgress();
        for (let s = 0; s < k; s++) {
            this.beginStep(this.steps[s], true);
            this.finishStep(this.steps[s]);
            this.index++;
        }
        this.current = null;
        this.waiting = false;
        if (k === 0) this.message = "Back at the start. Press Play or Step.";
    }

    // Go back one step. If a step is half-way through, go back to its start.
    stepBack() {
        const target = this.current ? this.index : this.index - 1;
        if (target < 0) return;
        this.jumpTo(target);
        if (target > 0) this.message = "Stepped back. Last step: " + this.message;
    }

    // Index in the array (row 0) of the bar with this id, or -1 (also -1 while it is in a merge row).
    slotOf(id) {
        return this.slots.findIndex(b => b && b.id === id);
    }

    // Where the bar with this id is: { bar, slot, level }, or null.
    find(id) {
        return this.bars().find(e => e.bar.id === id) || null;
    }

    // Fraction of the steps done, 0..1 (race scoreboard).
    progress() {
        return this.steps.length ? Math.min(1, (this.index + (this.current ? this.t : 0)) / this.steps.length) : 1;
    }

    // Start or resume playing (does nothing once the sort is done).
    play() {
        if (this.done) return;
        this.playing = true;
        this.stepTarget = -1;
    }

    // Pausing freezes the animation right away, even in the middle of a step.
    pause() {
        this.playing = false;
        this.stepTarget = -1;
    }

    toggle() { this.playing ? this.pause() : this.play(); }

    // Play exactly one step, then stop. If a step is frozen half-way, this
    // finishes it. Pressing again while a step is still moving queues one more.
    stepOnce() {
        if (this.done) return;
        this.playing = false;
        this.stepTarget = (this.stepTarget > this.index)
            ? Math.min(this.stepTarget + 1, this.index + 2)
            : this.index + 1;
    }

    // True while the animation should move forward this frame.
    isAdvancing() {
        return (this.playing || this.index < this.stepTarget) && !this.waiting;
    }

    // Quiz mode: the question for the step we are waiting at was answered, go on.
    release() {
        this.passed = this.index;
        this.waiting = false;
    }

    // How many seconds this step takes at the current speed.
    stepDuration(step, unitSeconds) {
        return (this.durations[step.type] || 0) * unitSeconds;
    }

    // Advance the animation by dt seconds. Several short steps may finish in
    // one frame when the speed is high.
    update(dt, unitSeconds) {
        let remaining = dt;
        let guard = 0;
        while (guard++ < 1000) {
            if (!this.isAdvancing()) break;
            if (!this.current) {
                if (this.index >= this.steps.length) break;
                const next = this.steps[this.index];
                // quiz mode: stop before this step until the question is answered
                if (this.gate && this.passed !== this.index && this.gate(next, this.index)) {
                    this.waiting = true;
                    break;
                }
                this.beginStep(next);
            }
            const dur = this.stepDuration(this.current, unitSeconds);
            const need = (1 - this.t) * dur;
            if (dur <= 0 || remaining >= need) {
                remaining -= Math.max(0, need);
                this.finishStep(this.current);
                this.current = null;
                this.t = 0;
                this.index++;
            } else {
                this.t += remaining / dur;
                remaining = 0;
                break;
            }
        }
    }

    // Called when a step starts: update the counters, the pseudocode line and the status message.
    // silent = true while jumpTo() replays steps (no sound).
    beginStep(step, silent) {
        this.current = step;
        this.t = 0;
        if (step.line !== undefined) this.line = step.line;
        const a = this.slots;
        switch (step.type) {
            case "compare": {
                const r = this.rows[step.row || 0];
                this.comparisons++;
                r[step.i].compares++;
                r[step.j].compares++;
                if (this.algorithm === "selection") this.minSlot = step.i;   // i = smallest so far
                const next = this.steps[this.index + 1];
                const willSwap = next && next.type === "swap" &&
                    ((next.i === step.i && next.j === step.j) || (next.i === step.j && next.j === step.i));
                let note = willSwap ? "  →  out of order, swap" : "";
                if (next && next.type === "move") note = `  →  ${r[next.from].value} is smaller, it moves back`;
                this.message = `Compare a[${step.i}] = ${r[step.i].value} with a[${step.j}] = ${r[step.j].value}` + note;
                break;
            }
            case "split":
                this.message = `Bring a[${step.lo}..${step.hi}] forward and sort its left half a[${step.lo}..${step.mid}] first`;
                break;
            case "move": {
                const bar = this.rows[step.level][step.from];
                this.moves++;
                bar.moves++;
                this.message = `${bar.value} moves back to a[${step.to}]`;
                break;
            }
            case "swap":
                this.swaps++;
                a[step.i].swaps++;
                a[step.j].swaps++;
                this.message = `Swap a[${step.i}] = ${a[step.i].value} and a[${step.j}] = ${a[step.j].value}`;
                break;
            case "sorted":
                this.message = `a[${step.i}] = ${a[step.i] ? a[step.i].value : "?"} is in its final place`;
                break;
            case "pivot":
                a[step.i].pivot = true;
                this.message = `Pivot is a[${step.i}] = ${a[step.i].value}`;
                break;
            case "range":
                this.range = [step.lo, step.hi];
                if (this.algorithm === "merge") {
                    this.message = step.mid === undefined
                        ? `Sort a[${step.lo}..${step.hi}]`
                        : `Both halves are sorted: merge a[${step.lo}..${step.mid}] and a[${step.mid + 1}..${step.hi}] one row back`;
                } else {
                    this.message = `Quick sort on a[${step.lo}..${step.hi}]`;
                }
                break;
            case "done":
                this.message = this.algorithm === "merge"
                    ? `Sorted! ${this.comparisons} comparisons, ${this.moves} moves.`
                    : `Sorted! ${this.comparisons} comparisons, ${this.swaps} swaps.`;
                break;
        }
        if (!silent && this.onStep) this.onStep(step, this);
    }

    // Called when a step ends: apply its effect (swap the bars, mark a bar sorted, finish).
    finishStep(step) {
        const a = this.slots;
        switch (step.type) {
            case "swap":
                [a[step.i], a[step.j]] = [a[step.j], a[step.i]];
                break;
            case "split": {
                const from = this.rows[step.level], to = this.rows[step.level + 1];
                for (let k = step.lo; k <= step.hi; k++) { to[k] = from[k]; from[k] = null; }
                break;
            }
            case "move":
                this.rows[step.level - 1][step.to] = this.rows[step.level][step.from];
                this.rows[step.level][step.from] = null;
                break;
            case "sorted":
                a[step.i].sorted = true;
                a[step.i].pivot = false;
                if (this.minSlot === step.i) this.minSlot = -1;
                break;
            case "done":
                this.done = true;
                this.playing = false;
                this.range = null;
                this.line = -1;
                this.minSlot = -1;
                a.forEach(b => { b.sorted = true; b.pivot = false; });
                break;
        }
    }

    // x position of slot k, centred on the middle of this lane
    slotX(k) {
        return this.laneX + (k - (this.n - 1) / 2) * this.spacing;
    }


    // The two Bézier paths for the current swap, or null.
    // The bar from slot i arcs in FRONT (+z); the bar from slot j arcs BEHIND (-z),
    // so the two bars never pass through each other.
    swapPaths() {
        const s = this.current;
        if (!s || s.type !== "swap") return null;
        const xi = this.slotX(s.i), xj = this.slotX(s.j);
        const depth = Math.min(this.maxArc, 1.1 + 0.15 * Math.abs(s.i - s.j));
        const z = this.laneZ;
        const front = [vec3(xi, 0, z), vec3(xi, 0, z + depth), vec3(xj, 0, z + depth), vec3(xj, 0, z)];
        const back  = [vec3(xj, 0, z), vec3(xj, 0, z - depth), vec3(xi, 0, z - depth), vec3(xi, 0, z)];
        return { front, back };
    }

    // Merge sort: the curve of the bar moving one row back, or null. It leaves
    // its row backwards, slides sideways in the gap between the two rows, then
    // goes back into its new place, so it never passes through other bars.
    movePath() {
        const s = this.current;
        if (!s || s.type !== "move") return null;
        const zf = this.rowZ(s.level), zt = this.rowZ(s.level - 1), mid = (zf + zt) / 2;
        const xf = this.slotX(s.from), xt = this.slotX(s.to);
        return [vec3(xf, 0, zf), vec3(xf, 0, mid), vec3(xt, 0, mid), vec3(xt, 0, zt)];
    }

    // Where a bar is drawn this frame (bottom-centre of the bar).
    barPosition(slot, level) {
        level = level || 0;
        const s = this.current;
        if (s && s.type === "swap" && level === 0 && (slot === s.i || slot === s.j)) {
            const paths = this.swapPaths();
            const p = slot === s.i ? paths.front : paths.back;
            return bezier3(p[0], p[1], p[2], p[3], smoothstep(this.t));
        }
        if (s && s.type === "move" && level === s.level && slot === s.from) {
            const p = this.movePath();
            return bezier3(p[0], p[1], p[2], p[3], smoothstep(this.t));
        }
        let z = this.rowZ(level);
        // split: the whole part glides one row forward together
        if (s && s.type === "split" && level === s.level && slot >= s.lo && slot <= s.hi) {
            z += this.levelGap * smoothstep(this.t);
        }
        return vec3(this.slotX(slot), 0, z);
    }

    // Bars that are "active" this step (compared, swapped or moving), as { slot, level } pairs.
    activeBars() {
        const s = this.current;
        if (s && s.type === "compare") return [{ slot: s.i, level: s.row || 0 }, { slot: s.j, level: s.row || 0 }];
        if (s && s.type === "swap") return [{ slot: s.i, level: 0 }, { slot: s.j, level: 0 }];
        if (s && s.type === "move") return [{ slot: s.from, level: s.level }];
        return [];
    }

    // Array (row 0) slots that are active (compare or swap).
    activeSlots() {
        return this.activeBars().filter(e => !e.level).map(e => e.slot);
    }

    // True if this bar is active this step.
    isActive(slot, level) {
        level = level || 0;
        return this.activeBars().some(e => e.slot === slot && e.level === level);
    }
}
