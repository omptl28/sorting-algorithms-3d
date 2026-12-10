// chart.js — live comparison chart (G key).
//
// A small 2D line chart over the 3D view: comparisons so far (up) against the
// step number (across). Every algorithm is recorded once on the current
// numbers, so the faint lines show how all five would do; the algorithm that
// is playing (or every lane in race mode) is drawn bold up to the current step.
// Dashed lines mark n(n-1)/2 (bubble, selection) and n·log2(n) (merge, quick
// on average), so students see the n² vs n log n gap grow with the array size.
//
// It is drawn on a normal 2D <canvas> in the page, not in WebGL.

"use strict";

const Chart = (function () {

    const COLORS = {
        bubble: "#e4572e", insertion: "#e2a400", selection: "#1f9e89",
        quick: "#9e5cdb", merge: "#2f6fd6"
    };
    const SHORT = { bubble: "Bubble", insertion: "Insertion", selection: "Selection", quick: "Quick", merge: "Merge" };

    let series = {};             // algorithm -> cumulative comparisons after each step
    let n = 0;
    let lastKey = "";            // what was drawn last, so we only redraw when something changed

    // Record every algorithm on these numbers and keep its running comparison count.
    function setValues(values) {
        n = values.length;
        series = {};
        Sorts.order.forEach(algo => {
            const { steps } = Sorts.record(algo, values);
            const cum = [0];
            let c = 0;
            steps.forEach(s => { if (s.type === "compare") c++; cum.push(c); });
            series[algo] = cum;
        });
        lastKey = "";
    }

    // Draw the chart, or hide it when lanes is null (chart turned off).
    function draw(lanes) {
        const box = document.getElementById("chart");
        if (!lanes) { if (!box.hidden) box.hidden = true; return; }
        box.hidden = false;
        const cv = document.getElementById("chart-canvas");
        const W = cv.clientWidth, H = cv.clientHeight;
        // redraw only when the step, the numbers or the chart's size changed
        const key = lanes.map(l => l.algorithm + ":" + l.animator.index).join("|") + "|" + n + "|" + W + "x" + H;
        if (key === lastKey) return;
        lastKey = key;

        // match the canvas's pixels to its size on screen (sharp on Retina screens)
        const dpr = window.devicePixelRatio || 1;
        if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) {
            cv.width = Math.round(W * dpr);
            cv.height = Math.round(H * dpr);
        }
        const g = cv.getContext("2d");
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, W, H);

        const left = 34, right = 70, top = 8, bottom = 20;
        const algos = Object.keys(series);
        const maxX = Math.max(...algos.map(a => series[a].length - 1), 1);
        const quad = n * (n - 1) / 2, nlogn = n * Math.log2(Math.max(n, 2));
        const maxY = 1.12 * Math.max(quad, ...algos.map(a => series[a][series[a].length - 1]), 1);   // room above the top line
        const X = i => left + (W - left - right) * i / maxX;
        const Y = c => H - bottom - (H - top - bottom) * c / maxY;

        // axes and labels
        g.strokeStyle = "#c9cfdb"; g.lineWidth = 1;
        g.beginPath(); g.moveTo(left, top); g.lineTo(left, H - bottom); g.lineTo(W - right, H - bottom); g.stroke();
        g.fillStyle = "#5d6679"; g.font = "10px -apple-system, Segoe UI, Arial, sans-serif";
        g.textAlign = "right"; g.fillText(String(Math.round(quad)), left - 4, Y(quad) + 3); g.fillText("0", left - 4, H - bottom);
        g.textAlign = "center"; g.fillText("steps →", (left + W - right) / 2, H - 6);
        g.save(); g.translate(10, (top + H - bottom) / 2); g.rotate(-Math.PI / 2); g.fillText("comparisons", 0, 0); g.restore();

        // reference lines: n(n-1)/2 and n log2 n
        g.setLineDash([4, 3]); g.strokeStyle = "#9aa3b5";
        [[quad, "n²/2"], [nlogn, "n log n"]].forEach(([v, label]) => {
            g.beginPath(); g.moveTo(left, Y(v)); g.lineTo(W - right, Y(v)); g.stroke();
            g.textAlign = "left"; g.fillStyle = "#7d8699"; g.fillText(label, left + 4, Y(v) - 3);
        });
        g.setLineDash([]);

        // every algorithm, faint, so the gap between them is visible
        const live = new Map(lanes.map(l => [l.algorithm, l.animator]));
        algos.forEach(a => {
            const s = series[a];
            g.globalAlpha = live.has(a) ? 0.25 : 0.35;
            g.strokeStyle = COLORS[a]; g.lineWidth = 1.2;
            polyline(g, s, s.length - 1, X, Y);
            g.globalAlpha = 1;
            if (!live.has(a)) {
                g.fillStyle = COLORS[a]; g.textAlign = "left";
                g.fillText(SHORT[a] + " " + s[s.length - 1], W - right + 3, labelY(a, Y));
            }
        });

        // the playing lane(s), bold up to the current step, with a dot at the front
        live.forEach((an, a) => {
            const s = series[a];
            const i = Math.min(an.index, s.length - 1);
            g.strokeStyle = COLORS[a]; g.lineWidth = 2.6;
            polyline(g, s, i, X, Y);
            g.fillStyle = COLORS[a];
            g.beginPath(); g.arc(X(i), Y(s[i]), 3.5, 0, 2 * Math.PI); g.fill();
            g.font = "bold 10px -apple-system, Segoe UI, Arial, sans-serif"; g.textAlign = "left";
            g.fillText(SHORT[a] + " " + s[i], W - right + 3, labelY(a, Y));
            g.font = "10px -apple-system, Segoe UI, Arial, sans-serif";
        });
    }

    // Line through the first `count` + 1 points (at most ~300 segments).
    function polyline(g, s, count, X, Y) {
        const stride = Math.max(1, Math.floor(count / 300));
        g.beginPath();
        g.moveTo(X(0), Y(s[0]));
        for (let i = stride; i <= count; i += stride) g.lineTo(X(i), Y(s[i]));
        g.lineTo(X(count), Y(s[count]));
        g.stroke();
    }

    // Name labels on the right edge, spread out so they never overlap.
    function labelY(algo, Y) {
        const k = Sorts.order.indexOf(algo);
        const H = document.getElementById("chart-canvas").clientHeight;
        return 14 + k * ((H - 30) / 4);
    }

    return { setValues, draw, COLORS };
})();
