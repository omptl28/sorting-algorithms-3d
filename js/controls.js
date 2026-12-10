// controls.js — user interaction (required feature 4).
//
// Buttons, sliders, the number box, check boxes, keyboard shortcuts and the mouse:
//   click a bar = pick it, drag = orbit the camera, wheel = zoom,
//   Space = play/pause, → / ← = step forward / back, Shift + ← / → = select a bar,
//   Esc = clear the selection, R = shuffle, 1–5 = algorithm, 6 = race mode,
//   O = front (ortho) view, C = reset camera, T = see-through bars, L = labels,
//   M = sound, B = next background, Q = quiz mode (Y / N answer), G = live chart,
//   +/− = speed. setupUI() is called once from init() in main.js.

"use strict";

// ---------------------------------------------------------------- interaction

// Connect every button, slider, key and mouse action to the app. Called once from init().
function setupUI() {
    // algorithm buttons
    document.querySelectorAll("[data-algo]").forEach(btn => {
        btn.addEventListener("click", () => { restart(btn.dataset.algo); btn.blur(); });
    });

    // playback buttons
    onClick("btn-play", togglePlay);
    onClick("btn-step", stepForward);
    onClick("btn-back", stepBackward);
    onClick("btn-race", () => startRace());
    onClick("quiz-a", () => Quiz.answer(0));
    onClick("quiz-b", () => Quiz.answer(1));
    onClick("btn-shuffle", () => newArray());
    onClick("btn-restart", () => restart());
    onClick("btn-view", toggleOrtho);
    onClick("btn-camera", () => camera.reset(aspect()));

    // sliders
    const size = document.getElementById("size-slider");
    size.value = state.size;
    document.getElementById("size-value").textContent = state.size;
    size.addEventListener("input", () => {
        state.size = parseInt(size.value, 10);
        newArray();
    });
    size.addEventListener("change", () => size.blur());

    const speed = document.getElementById("speed-slider");
    speed.value = state.speed;
    document.getElementById("speed-value").textContent = state.speed;
    speed.addEventListener("input", () => {
        state.speed = parseInt(speed.value, 10);
        document.getElementById("speed-value").textContent = state.speed;
    });
    speed.addEventListener("change", () => speed.blur());

    // Improvement 1: the user's own numbers. Enter or the Use button applies them.
    const valuesInput = document.getElementById("values-input");
    document.getElementById("values-form").addEventListener("submit", e => {
        e.preventDefault();
        const result = useCustomValues(valuesInput.value);
        if (result.error) {
            showValuesMessage(result.error, true);
        } else {
            showValuesMessage(`Using your ${result.values.length} numbers. Press Play or Step.`, false);
            valuesInput.blur();
        }
    });

    // preset menu: makes a new array straight away
    const preset = document.getElementById("preset-select");
    preset.addEventListener("change", () => {
        setPreset(preset.value);
        showValuesMessage(`${preset.options[preset.selectedIndex].text}: ${animator.initialValues.join(", ")}`, false);
        preset.blur();
    });

    // display and sound options
    onToggle("opt-blend", on => setSeeThrough(on));
    onToggle("opt-labels", on => setLabels(on));
    onToggle("opt-quiz", on => setQuiz(on));
    onToggle("opt-chart", on => setChart(on));
    onToggle("opt-sound", on => SortAudio.setSound(on));
    onToggle("opt-music", on => SortAudio.setMusic(on));
    const volume = document.getElementById("volume-slider");
    volume.value = Math.round(SortAudio.settings.volume * 100);
    volume.addEventListener("input", () => SortAudio.setVolume(parseInt(volume.value, 10) / 100));
    volume.addEventListener("change", () => volume.blur());
    const theme = document.getElementById("theme-select");
    theme.addEventListener("change", () => { setTheme(theme.value); theme.blur(); });

    // Browsers only allow sound after a click or key press.
    window.addEventListener("pointerdown", () => SortAudio.unlock());
    window.addEventListener("keydown", () => SortAudio.unlock());

    // keyboard shortcuts
    window.addEventListener("keydown", e => {
        // leave browser shortcuts (Cmd/Ctrl+R, Cmd/Ctrl +/-) alone
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        // typing in the number box or using a menu: keys belong to that control
        if (isTypingTarget(e.target)) return;
        const algos = {};
        Sorts.order.forEach((a, k) => algos[String(k + 1)] = a);     // 1 bubble ... 5 merge
        // holding a key down should not toggle play/pause over and over
        const repeatable = ["ArrowRight", "ArrowLeft", "+", "=", "-", "_"];
        if (e.repeat && !repeatable.includes(e.key)) {
            if (e.code === "Space") e.preventDefault();
            return;
        }
        let handled = true;
        if (e.code === "Space") togglePlay();
        else if (e.key === "ArrowRight" && e.shiftKey) selectRelative(+1);
        else if (e.key === "ArrowLeft" && e.shiftKey) selectRelative(-1);
        else if (e.key === "ArrowRight") stepForward();
        else if (e.key === "ArrowLeft") stepBackward();
        else if (e.key === "Escape") clearSelection();
        else if (e.key === "r" || e.key === "R") newArray();
        else if (e.key === "o" || e.key === "O") toggleOrtho();
        else if (e.key === "c" || e.key === "C") camera.reset(aspect());
        else if (e.key === "t" || e.key === "T") setSeeThrough(!state.seeThrough);
        else if (e.key === "l" || e.key === "L") setLabels(!state.labels);
        else if (e.key === "m" || e.key === "M") { SortAudio.setSound(!SortAudio.settings.sound); syncOptions(); }
        else if (e.key === "b" || e.key === "B") nextTheme();
        else if (e.key === "q" || e.key === "Q") setQuiz(!state.quiz);
        else if (e.key === "g" || e.key === "G") setChart(!state.chart);
        else if ((e.key === "y" || e.key === "Y") && Quiz.waiting) Quiz.answer(0);
        else if ((e.key === "n" || e.key === "N") && Quiz.waiting) Quiz.answer(1);
        else if (e.key === "6") startRace();
        else if (algos[e.key]) restart(algos[e.key]);
        else if (e.key === "+" || e.key === "=") setSpeed(state.speed + 1);
        else if (e.key === "-" || e.key === "_") setSpeed(state.speed - 1);
        else handled = false;
        if (handled) e.preventDefault();
    });

    // Mouse: a short click picks a bar; a drag orbits the camera; the wheel zooms.
    // A press that moves less than 5 pixels counts as a click.
    let dragging = false, moved = 0, lastX = 0, lastY = 0;
    canvas.addEventListener("pointerdown", e => {
        if (e.button !== 0) return;       // left button / touch only
        dragging = true;
        moved = 0;
        lastX = e.clientX;
        lastY = e.clientY;
        canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", e => {
        if (!dragging) return;
        const dx = e.clientX - lastX, dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        moved += Math.abs(dx) + Math.abs(dy);
        if (camera.useOrtho || moved < 5) return;    // front view is fixed; tiny moves are clicks
        camera.orbit(-dx * 0.35, dy * 0.25);
    });
    const endDrag = e => {
        if (dragging && e.type === "pointerup" && moved < 5) {
            const r = canvas.getBoundingClientRect();
            pickAt(e.clientX - r.left, e.clientY - r.top);
        }
        dragging = false;
        if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    };
    canvas.addEventListener("pointerup", endDrag);
    canvas.addEventListener("pointercancel", endDrag);
    canvas.addEventListener("wheel", e => {
        e.preventDefault();
        camera.zoom(Math.exp(e.deltaY * 0.001));
    }, { passive: false });

    syncOptions();
}

// Button click that also gives focus back to the page, so Space does not
// "click" the same button again.
function onClick(id, fn) {
    document.getElementById(id).addEventListener("click", e => { fn(); e.currentTarget.blur(); });
}

// Check box: call fn(checked) when it changes, then give focus back to the page.
function onToggle(id, fn) {
    const box = document.getElementById(id);
    box.addEventListener("change", () => { fn(box.checked); box.blur(); });
}

// True when a key press is meant for a text box or menu, not for the app.
function isTypingTarget(el) {
    if (!el || !el.tagName) return false;
    const tag = el.tagName;
    return tag === "TEXTAREA" || tag === "SELECT" || (tag === "INPUT" && el.type === "text");
}

// Set the animation speed (1 = very slow ... 10 = fast) and keep the slider and its label in sync (+/- keys).
function setSpeed(v) {
    state.speed = Math.max(1, Math.min(10, v));
    document.getElementById("speed-slider").value = state.speed;
    document.getElementById("speed-value").textContent = state.speed;
}

// Switch between the 3D perspective view and the flat front (ortho) view (O key).
function toggleOrtho() {
    camera.useOrtho = !camera.useOrtho;
    // dragging does nothing in the front view, so don't show the grab hand there
    canvas.classList.toggle("ortho", camera.useOrtho);
}
