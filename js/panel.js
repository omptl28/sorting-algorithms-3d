// panel.js — the side panel and the labels around the 3D view.
//
// Shows the chosen algorithm's pseudocode with the running line highlighted,
// the comparison / swap (or move) / step counters, the status message, the
// Play button label, the view-mode badge, the picked bar's details, the race
// scoreboard, and the labels that float over the bars (values, indexes and the
// race lane names). main.js calls updatePanel(), updateLabels() and
// updateLaneTags() once per frame; setText() only touches the page when a
// value actually changes.

"use strict";

// ---------------------------------------------------------------- side panel

let lastLine = null, lastAlgorithm = null;
const shownText = {};   // last text written to each element, so we only touch the DOM on change

// Write text into an element only when it changed (avoids redrawing the page every frame).
function setText(id, text) {
    text = String(text);
    if (shownText[id] === text) return;
    shownText[id] = text;
    document.getElementById(id).textContent = text;
}

// Label for the Play button: Pause while playing, Replay when finished, else Play.
function playLabel() {
    if (anyPlaying()) return "Pause";
    return allDone() ? "Replay" : "Play";
}

// Refresh counters, status, labels and the pseudocode highlight. force = rebuild everything
// (after a new array or algorithm); otherwise only what changed is updated.
function updatePanel(force) {
    const total = animator.steps.length;
    setText("stat-comparisons", animator.comparisons);
    setText("stat-swaps-label", state.algorithm === "merge" ? "Moves" : "Swaps");
    setText("stat-swaps", animator.writes);
    setText("stat-step", `${Math.min(animator.index + (animator.current ? 1 : 0), total)} / ${total}`);
    setText("status", state.race ? raceStatus() : animator.message);
    setText("btn-play", playLabel());
    setText("view-mode", camera.useOrtho ? "Front view (ortho)" : "3D view (perspective)");
    setText("pick-info", pickInfoText());
    document.getElementById("btn-back").disabled = lanes.every(l => l.animator.index === 0 && !l.animator.current);

    const mode = state.race ? "race:" + state.raceAlgos.join(",") : state.algorithm;
    if (force || lastAlgorithm !== mode) {
        lastAlgorithm = mode;
        document.getElementById("algo-name").textContent =
            state.race ? "Race: two algorithms, same numbers" : Sorts.names[state.algorithm];
        document.getElementById("pseudocode").hidden = state.race;
        document.querySelector(".stats").hidden = state.race;
        document.getElementById("race-board").hidden = !state.race;
        if (state.race) buildScoreboard();
        const list = document.getElementById("pseudocode");
        list.innerHTML = "";
        Sorts.pseudocode[state.algorithm].forEach(text => {
            const li = document.createElement("li");
            li.textContent = text;
            list.appendChild(li);
        });
        document.querySelectorAll("[data-algo]").forEach(b =>
            b.classList.toggle("selected", !state.race && b.dataset.algo === state.algorithm));
        document.getElementById("btn-race").classList.toggle("selected", state.race);
        lastLine = null;
    }
    if (state.race) updateScoreboard();
    if (force || lastLine !== animator.line) {
        lastLine = animator.line;
        document.querySelectorAll("#pseudocode li").forEach((li, i) =>
            li.classList.toggle("active", i === animator.line));
    }
}

// Status line in race mode: who is ahead, and the finishing order.
function raceStatus() {
    const done = lanes.filter(l => l.place).sort((a, b) => a.place - b.place);
    if (done.length === lanes.length) {
        return "Race over: " + done.map(l => `${ordinal(l.place)} ${Sorts.names[l.algorithm]}`).join(", ");
    }
    if (done.length) return `${Sorts.names[done[0].algorithm]} finished first. Others still sorting…`;
    if (lanes.every(l => l.animator.index === 0)) return "Race: press Play. Every lane sorts the same numbers.";
    return "Racing… left and right lane sort the same numbers.";
}

function ordinal(k) { return ["", "1st", "2nd", "3rd", "4th", "5th"][k] || k + "th"; }

// Race scoreboard: one row per lane (left, right) with a menu to choose its
// algorithm, its comparisons, a progress bar and its place.
function buildScoreboard() {
    const body = document.getElementById("race-rows");
    body.innerHTML = "";
    state.raceAlgos.forEach((algo, lane) => {
        const tr = document.createElement("tr");
        tr.dataset.lane = lane;
        const options = Sorts.order.map(a =>
            `<option value="${a}" ${a === algo ? "selected" : ""}>${Sorts.names[a].replace(" sort", "")}</option>`).join("");
        tr.innerHTML = `<td class="side">${lane === 0 ? "Left" : "Right"}</td>
            <td><span class="swatch" style="background:${Chart.COLORS[algo]}"></span><select aria-label="${lane === 0 ? "Left" : "Right"} lane algorithm">${options}</select></td>
            <td class="num c"></td>
            <td><div class="bar"><div class="fill" style="background:${Chart.COLORS[algo]}"></div></div></td>
            <td class="place"></td>`;
        const menu = tr.querySelector("select");
        menu.addEventListener("change", () => { setRaceAlgo(lane, menu.value); menu.blur(); });
        body.appendChild(tr);
    });
}

// Refresh the numbers in the scoreboard rows.
function updateScoreboard() {
    lanes.forEach((l, lane) => {
        const row = document.querySelector(`#race-rows tr[data-lane="${lane}"]`);
        if (!row) return;
        const an = l.animator;
        const c = String(an.comparisons), p = l.place ? ordinal(l.place) : "";
        if (row.querySelector(".c").textContent !== c) row.querySelector(".c").textContent = c;
        if (row.querySelector(".place").textContent !== p) row.querySelector(".place").textContent = p;
        row.querySelector(".fill").style.width = (100 * an.progress()).toFixed(1) + "%";
    });
}

// What the "Selected bar" box says about the picked bar (in race mode: where
// the same value is in every lane).
function pickInfoText() {
    if (state.selectedId === null) {
        return "Click a bar (or press Shift + →) to see its value, index and history.";
    }
    const startedAt = state.selectedId;   // bars are numbered by their starting index
    if (state.race) {
        const e0 = animator.find(state.selectedId);
        if (!e0) return "";
        return `Value ${e0.bar.value} (started at a[${startedAt}]). ` + lanes.map(l => {
            const e = l.animator.find(state.selectedId);
            return e ? `${Sorts.names[l.algorithm].replace(" sort", "")}: a[${e.slot}]${e.level ? " (row " + e.level + " in front)" : ""}` : "";
        }).join(" · ");
    }
    const e = animator.find(state.selectedId);
    if (!e) return "";
    const bar = e.bar;
    let status = "not in its final place yet";
    if (bar.pivot) status = "the pivot";
    else if (animator.isActive(e.slot, e.level)) status = "being compared or moved now";
    else if (bar.sorted) status = "in its final place";
    else if (animator.algorithm === "selection" && e.slot === animator.minSlot) status = "the smallest value found so far";
    else if (e.level) status = `brought forward ${e.level} row${e.level === 1 ? "" : "s"} (recursion depth ${e.level})`;
    const where = `index a[${e.slot}]`;
    const moved = state.algorithm === "merge"
        ? `moved ${bar.moves} time${bar.moves === 1 ? "" : "s"}`
        : `swapped ${bar.swaps} time${bar.swaps === 1 ? "" : "s"}`;
    return `Value ${bar.value} at ${where} (started at a[${startedAt}]). ` +
           `Compared ${bar.compares} time${bar.compares === 1 ? "" : "s"}, ${moved}. Status: ${status}.`;
}

// Message under the "Numbers to sort" box (hint, success or error).
function showValuesMessage(text, isError) {
    const el = document.getElementById("values-message");
    el.textContent = text;
    el.classList.toggle("error", !!isError);
}

// Keep the check boxes and menus in step with the state (the same options can
// also be changed with keys).
function syncOptions() {
    document.getElementById("opt-blend").checked = state.seeThrough;
    document.getElementById("opt-labels").checked = state.labels;
    document.getElementById("opt-quiz").checked = state.quiz;
    document.getElementById("opt-quiz").disabled = state.race;
    document.getElementById("opt-chart").checked = state.chart;
    Quiz.show();
    document.getElementById("opt-sound").checked = SortAudio.settings.sound;
    document.getElementById("opt-music").checked = SortAudio.settings.music;
    document.getElementById("theme-select").value = state.theme;
    document.getElementById("preset-select").value = state.preset;
}

// Short caption over the 3D view (only used when recording the demo video).
function setCaption(text) {
    const el = document.getElementById("caption");
    el.hidden = !text;
    el.textContent = text || "";
}

// ---------------------------------------------------------------- labels

let labelEls = [];      // one { value, index } pair of <div>s per bar

// Place a value label above each bar and an index label in front of it.
// list comes from labelPositions() in main.js, or null to hide the labels.
function updateLabels(list) {
    const layer = document.getElementById("labels");
    if (!list) {
        if (!layer.hidden) layer.hidden = true;
        return;
    }
    layer.hidden = false;
    // make or remove <div>s so there is one pair per bar
    while (labelEls.length < list.length) {
        const value = document.createElement("div");
        value.className = "label-value";
        const index = document.createElement("div");
        index.className = "label-index";
        layer.append(value, index);
        labelEls.push({ value, index, v: null, i: null });
    }
    while (labelEls.length > list.length) {
        const e = labelEls.pop();
        e.value.remove();
        e.index.remove();
    }
    // many bars: smaller text, and index labels only every 5th bar
    const dense = list.length > 20;
    layer.classList.toggle("dense", dense);
    list.forEach((item, k) => {
        const e = labelEls[k];
        if (e.v !== item.value) { e.value.textContent = item.value; e.v = item.value; }
        if (e.i !== item.index) { e.index.textContent = item.index; e.i = item.index; }
        place(e.value, item.top, -100);                                        // sits on top of the bar
        place(e.index, (dense && item.index % 5 !== 0) ? null : item.foot, -50); // centred on the floor
        e.value.classList.toggle("picked", item.picked);
    });
}

// Race mode: a name tag at the start of each lane (list from laneTagPositions()
// in main.js, or null outside race mode), with a medal once the lane finishes.
let tagEls = [];
function updateLaneTags(list) {
    const layer = document.getElementById("lane-tags");
    if (!list) { if (!layer.hidden) layer.hidden = true; return; }
    layer.hidden = false;
    while (tagEls.length < list.length) {
        const el = document.createElement("div");
        el.className = "lane-tag";
        layer.appendChild(el);
        tagEls.push({ el, text: null });
    }
    while (tagEls.length > list.length) tagEls.pop().el.remove();
    list.forEach((item, k) => {
        const t = tagEls[k];
        const text = item.name + (item.place ? "  " + ordinal(item.place) : "");
        if (t.text !== text) { t.el.textContent = text; t.text = text; }
        t.el.classList.toggle("first", item.place === 1);
        t.el.classList.toggle("finished", item.place > 0);
        place(t.el, item.pos, -50, -100);
    });
}

// Move a label to a screen point (null hides it). shiftY is the vertical
// anchor in percent of the label's height (-100 = label ends at the point).
function place(el, point, shiftY, shiftX) {
    if (!point) { el.style.visibility = "hidden"; return; }
    el.style.visibility = "visible";
    el.style.transform = `translate(${point[0].toFixed(1)}px, ${point[1].toFixed(1)}px) translate(${shiftX === undefined ? -50 : shiftX}%, ${shiftY}%)`;
}
