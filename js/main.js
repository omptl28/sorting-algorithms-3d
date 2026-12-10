// main.js — WebGL setup, the render loop and drawing.
//
// Required features and where they live:
//   1. Own vertex data ......... geometry.js (box, box edges, pyramid, floor, grid)
//   2. Model-view transforms ... drawSolidBars() / drawMarkers(): view x translate x rotate x scale
//   3. Camera (lookAt + perspective / ortho) ... camera.js, O key toggles ortho
//   4. User interaction ........ controls.js setupUI(): buttons, sliders, text box, keyboard, mouse
//   5. Animation ............... render() runs every frame with requestAnimationFrame
//   6. Lighting ................ Blinn-Phong point light in the fragment shader (index.html)
//
// Advanced features:
//   * Curves ........ animator.js: swaps and merge moves follow cubic Bézier curves (dashed paths drawn here)
//   * Blending ...... solid bars first, then see-through bars back to front
//   * Picking ....... picking.js: off-screen ID-colour pass + gl.readPixels(); gold frame here
//   * Procedural .... background shader: four themes drawn from noise and hashes, no image files;
//                     in the retro arcade, night city and wizard's library the bars become arcade
//                     cabinets, skyscrapers and grimoires, patterned in the fragment shader (uStyle)
//
// The scene is a list of "lanes". Normally there is one lane (one algorithm).
// In race mode (key 6) two chosen algorithms get a lane each, side by side with
// a wide gap, both sorting the same numbers on the same clock.

"use strict";

// ---------------------------------------------------------------- settings

const COLORS = {
    unsorted:   vec4(0.30, 0.56, 0.90, 1.0),   // blue
    active:     vec4(1.00, 0.55, 0.12, 1.0),   // orange: being compared / swapped / moved
    sorted:     vec4(0.11, 0.18, 0.44, 1.0),   // navy: in final place
    pivot:      vec4(0.62, 0.36, 0.86, 1.0),   // purple: quick sort pivot
    inactive:   vec4(0.50, 0.58, 0.72, 1.0),   // grey-blue: outside the current range
    minimum:    vec4(0.93, 0.33, 0.60, 1.0),   // pink: selection sort's smallest value so far
    marker:     vec4(1.00, 0.55, 0.12, 1.0),
    path:       vec4(0.95, 0.45, 0.05, 1.0),
    selection:  vec4(1.00, 0.80, 0.10, 1.0)    // gold frame around the picked bar
};

// Merge sort: one colour per row in front of the array (recursion depth 1, 2, 3, ...),
// so you can see how deep each part of the array is.
const LEVEL_COLORS = [
    null,                              // row 0 is the array: normal colours
    vec4(0.16, 0.66, 0.60, 1.0),       // 1 teal
    vec4(0.40, 0.72, 0.26, 1.0),       // 2 green
    vec4(0.95, 0.74, 0.18, 1.0),       // 3 yellow
    vec4(0.92, 0.42, 0.62, 1.0),       // 4 pink
    vec4(0.30, 0.78, 0.95, 1.0),       // 5 sky blue
    vec4(0.72, 0.52, 0.32, 1.0)        // 6 brown
];

// Opacity of see-through bars (blending). Sorted, active and picked bars stay solid.
const ALPHA = { unsorted: 0.55, inactive: 0.40 };

// Four backgrounds (B key). id picks the pattern in the background shader;
// the colours set its gradient and glow, plus the floor and grid. bars picks
// how the bars look (uStyle in the fragment shader): 0 plain boxes,
// 1 skyscrapers, 2 grimoires, 5 arcade cabinets. floorStyle: 0 plain, 3 magic
// circle, 4 street, 6 neon grid.
// dark = the 3D view is dark, so the text over it is drawn light.
const THEMES = {
    day: {
        id: 0, name: "Day studio", dark: false, bars: 0, floorStyle: 0,
        top: [0.86, 0.91, 0.98], bottom: [0.98, 0.98, 1.00], glow: [0.06, 0.05, 0.02],
        floor: vec4(0.92, 0.93, 0.95, 1.0), grid: vec4(0.76, 0.79, 0.85, 1.0)
    },
    arcade: {
        id: 1, name: "Retro arcade", dark: true, bars: 5, floorStyle: 6,
        top: [0.04, 0.01, 0.12], bottom: [0.42, 0.07, 0.36], glow: [0.22, 0.04, 0.20],
        floor: vec4(0.05, 0.02, 0.10, 1.0), grid: vec4(0.8, 0.2, 0.6, 1.0)
    },
    city: {
        id: 2, name: "Night city", dark: true, bars: 1, floorStyle: 4,
        top: [0.03, 0.04, 0.14], bottom: [0.42, 0.20, 0.34], glow: [0.10, 0.06, 0.10],
        floor: vec4(0.13, 0.13, 0.17, 1.0), grid: vec4(0.26, 0.22, 0.38, 1.0)
    },
    library: {
        id: 3, name: "Wizard's library", dark: true, bars: 2, floorStyle: 3,
        top: [0.20, 0.12, 0.07], bottom: [0.09, 0.05, 0.03], glow: [0.22, 0.13, 0.05],
        floor: vec4(0.36, 0.23, 0.13, 1.0), grid: vec4(0.26, 0.15, 0.08, 1.0)
    }
};
const THEME_ORDER = ["day", "arcade", "city", "library"];

// Light in the cabinet screens (retro arcade), windows (night city) or runes
// (wizard's library) for each bar state: rgb colour and how much of it is on
// (a). A sorted bar lights up fully. Merge sort's rows use their row colour.
const BAR_LIGHTS = {
    arcade: {
        unsorted: [0.20, 0.85, 1.00, 0.45], inactive: [0.30, 0.35, 0.60, 0.15],
        active:   [1.00, 0.50, 0.10, 1.00], pivot:    [0.80, 0.40, 1.00, 1.00],
        minimum:  [1.00, 0.30, 0.70, 1.00], level:    [0.45, 1.00, 0.85, 0.80],
        sorted:   [0.35, 1.40, 0.55, 1.00]
    },
    city: {
        unsorted: [0.62, 0.72, 0.95, 0.30], inactive: [0.45, 0.48, 0.58, 0.12],
        active:   [1.00, 0.55, 0.12, 0.95], pivot:    [0.78, 0.48, 1.00, 0.95],
        minimum:  [1.00, 0.42, 0.70, 0.95], level:    [0.45, 1.00, 0.85, 0.65],
        sorted:   [1.35, 1.10, 0.55, 1.00]
    },
    library: {
        unsorted: [0.55, 0.45, 1.00, 0.15], inactive: [0.40, 0.35, 0.60, 0.05],
        active:   [1.00, 0.55, 0.15, 0.90], pivot:    [0.80, 0.50, 1.00, 0.90],
        minimum:  [1.00, 0.45, 0.75, 0.90], level:    [0.50, 1.00, 0.85, 0.50],
        sorted:   [1.30, 1.00, 0.45, 1.00]
    }
};

const BAR_WIDTH = 0.78;          // in units of slot spacing
const BAR_DEPTH = 0.78;
const MAX_BAR_HEIGHT = 6.0;      // the tallest value in the array is 6 units tall
const MIN_BAR_HEIGHT = 0.25;     // so a value of 1 is still visible
const RACE_GAP = 6.0;            // race mode: empty space between the two lanes
const RACE_DURATIONS = { compare: 1.0, swap: 1.0, move: 0.5, split: 0.1, sorted: 0.1, pivot: 0.1, range: 0.1 };
const LIGHT_WORLD_POS = vec4(-6.0, 14.0, 14.0, 1.0);   // front-left, same side as the camera

// The 7th-edition MV.js calls the scaling matrix scalem(); the 8th edition
// calls it scale(). Use whichever exists so either copy of MV.js works.
const scaleMatrix = (typeof scalem === "function") ? scalem : scale;

// matrix x point (row-major mat4 times vec4), written out so it does not
// depend on which MV.js version is loaded
function transformPoint(m, p) {
    return [0, 1, 2, 3].map(r => m[r][0] * p[0] + m[r][1] * p[1] + m[r][2] * p[2] + m[r][3] * p[3]);
}

// ---------------------------------------------------------------- globals

let gl, canvas, program, bgProgram;
let loc = {};                    // attribute and uniform locations (main shader)
let bgLoc = {};                  // uniform locations (background shader)
let meshes = {};                 // VAOs for each shape
let camera;
let lanes = [];                  // { animator, algorithm, place } for each row of bars
let animator = null;             // the first (front) lane's animator
let viewMatrix, projectionMatrix;
let lastTime = null;
let clock = 0;                   // seconds since start (background animation, markers spin)
let markerAngle = 0;             // marker pyramids spin around y
let manualClock = false;         // used only by tests and the demo-video recorder

const state = {
    algorithm: "bubble",
    race: false,                 // race mode: two lanes side by side (key 6)
    raceAlgos: ["bubble", "quick"],   // left and right lane
    size: 12,
    speed: 5,                    // 1 (very slow) .. 10 (fast)
    preset: "random",            // which preset makes new arrays (Shuffle / size slider)
    seeThrough: true,            // blending on / off (T)
    labels: true,                // value and index labels (L)
    quiz: false,                 // quiz mode (Q)
    chart: false,                // live comparison chart (G)
    theme: "day",                // background (B)
    selectedId: null             // id of the picked bar (it follows the bar as it moves)
};

// ---------------------------------------------------------------- setup

window.onload = function init() {
    canvas = document.getElementById("gl-canvas");
    const params = new URLSearchParams(location.search);
    gl = canvas.getContext("webgl2", { antialias: true, preserveDrawingBuffer: params.has("demo") });
    if (!gl) {
        alert("WebGL 2.0 isn't available in this browser.");
        return;
    }

    // background shader (full-screen, no vertex buffer needed)
    bgProgram = initShaders(gl, "bg-vertex-shader", "bg-fragment-shader");
    if (bgProgram === -1) return;
    ["uTheme", "uTopColor", "uBottomColor", "uGlowColor", "uTime", "uResolution"].forEach(name =>
        bgLoc[name] = gl.getUniformLocation(bgProgram, name));
    meshes.empty = gl.createVertexArray();   // WebGL 2 still wants a VAO bound to draw

    // picking shader (off-screen ID colours)
    Picking.init(gl);

    // main lit shader
    program = initShaders(gl, "vertex-shader", "fragment-shader");
    if (program === -1) return;
    gl.useProgram(program);

    loc.aPosition      = 0;      // fixed with layout(location = 0) in the shader
    loc.aNormal        = 1;      // layout(location = 1)
    ["uModelView", "uProjection", "uNormalMatrix", "uColor", "uLightPosition",
     "uLit", "uShininess", "uHighlight", "uStyle", "uSize", "uWin", "uSeed", "uTime"].forEach(name =>
        loc[name] = gl.getUniformLocation(program, name));

    gl.enable(gl.DEPTH_TEST);

    // Static shapes are sent to the GPU once.
    const box = Geometry.box();
    meshes.box = createMesh(box.positions, box.normals, box.indices);
    const edges = Geometry.boxEdges();
    meshes.edges = createMesh(edges.positions, edges.normals);
    const pyr = Geometry.pyramid();   // markers, and the candle flames in the wizard's library
    meshes.pyramid = createMesh(pyr.positions, pyr.normals);
    const floor = Geometry.floorQuad(1, 1);       // scaled to the scene size when drawn
    meshes.floor = createMesh(floor.positions, floor.normals);
    meshes.path = createMesh([], [], null, gl.DYNAMIC_DRAW); // swap paths, refilled each frame

    camera = new OrbitCamera();

    setupUI();

    // A teacher can share a ready-made example as a link, for example
    //   index.html?values=5,2,9,1&algo=insertion&theme=city   (algo=race starts a race)
    const algo = params.get("algo");
    if (Sorts.names[algo]) state.algorithm = algo;
    if (algo === "race") state.race = true;
    const theme = params.get("theme") === "night" ? "city" : params.get("theme");   // older links said night
    if (THEMES[theme]) setTheme(theme);
    const fromLink = params.has("values") ? Arrays.parseValues(params.get("values")) : null;
    if (fromLink && fromLink.values) {
        document.getElementById("values-input").value = fromLink.values.join(", ");
        newArray(fromLink.values);
    } else {
        newArray();
    }
    if (state.race) fitCamera(true);
    resizeCanvas();
    // refit whenever the canvas changes size (window resize or the layout around it)
    new ResizeObserver(resizeCanvas).observe(canvas);

    requestAnimationFrame(render);
};

// Build a vertex array object (VAO) holding a position and normal buffer,
// plus an optional index buffer.
function createMesh(positions, normals, indices, usage) {
    usage = usage || gl.STATIC_DRAW;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);

    const pBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, pBuf);
    gl.bufferData(gl.ARRAY_BUFFER, positions.length ? flatten(positions) : new Float32Array(0), usage);
    gl.vertexAttribPointer(loc.aPosition, 4, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(loc.aPosition);

    const nBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, nBuf);
    gl.bufferData(gl.ARRAY_BUFFER, normals.length ? flatten(normals) : new Float32Array(0), usage);
    gl.vertexAttribPointer(loc.aNormal, 3, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(loc.aNormal);

    let count = positions.length;
    if (indices) {
        const iBuf = gl.createBuffer();
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, iBuf);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);
        count = indices.length;
    }
    gl.bindVertexArray(null);
    return { vao, pBuf, nBuf, count, indexed: !!indices };
}

// Replace the vertices of a dynamic mesh (used for the grid and swap paths).
function updateMesh(mesh, positions, normals) {
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.pBuf);
    gl.bufferData(gl.ARRAY_BUFFER, flatten(positions), gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, mesh.nBuf);
    gl.bufferData(gl.ARRAY_BUFFER, flatten(normals), gl.DYNAMIC_DRAW);
    mesh.count = positions.length;
}

// Match the canvas's drawing size to its size on screen (sharp on Retina screens),
// then refit the camera. Called at start and whenever the canvas changes size.
function resizeCanvas() {
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.floor(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.floor(canvas.clientHeight * dpr));
    if (canvas.width === w && canvas.height === h) return;   // nothing changed
    canvas.width = w;
    canvas.height = h;
    gl.viewport(0, 0, canvas.width, canvas.height);
    fitCamera(false);
}

// Width / height of the canvas, used by the projection matrix.
function aspect() {
    return canvas.width / canvas.height;
}

// Half the width of one row of bars.
function rowHalfWidth() {
    return (state.size * animator.spacing) / 2;
}

// Race mode: x of the middle of the left (-) and right (+) lane, with a wide
// empty gap between them so the two never look like one row.
function laneOffset() {
    return rowHalfWidth() + RACE_GAP / 2;
}

// Half the width of everything there is to see, used to fit the camera.
function sceneHalfWidth() {
    return state.race ? 2 * rowHalfWidth() + RACE_GAP / 2 : rowHalfWidth();
}

// How far the scene reaches IN FRONT of the array: merge sort's rows.
function sceneDepth() {
    return Math.max(...lanes.map(l => l.animator.levels * l.animator.levelGap));
}

// half-width of the floor and grid: a little wider than the bars
function floorHalfWidth() {
    return Math.ceil(sceneHalfWidth()) + 2;
}

// half-depth of the floor: 5 units behind the array and in front of the nearest row
function floorHalfDepth() {
    return 5 + Math.ceil(sceneDepth() / 2);
}

// Point the camera at the middle of the scene and move back so it all fits.
// reset = also go back to the starting angles (race mode looks down a little more).
function fitCamera(reset) {
    const merge = lanes.some(l => l.algorithm === "merge");
    camera.defaultElevation = merge ? 30 : (state.race ? 24 : 18);   // look down more to see merge sort's rows
    camera.defaultAzimuth = state.race ? -12 : -22;
    camera.setDepth(sceneDepth());
    camera.sceneHalfWidth = sceneHalfWidth();     // reset() refits to this width
    if (reset) camera.reset(aspect());
    else camera.fitToWidth(sceneHalfWidth(), aspect());
}

// ---------------------------------------------------------------- arrays and lanes

// Start a new array. With no argument, the current preset makes one of the
// current size (Shuffle button / R key / size slider / preset menu).
function newArray(values) {
    if (!values) {
        values = Arrays.preset(state.preset, state.size);
        showValuesMessage("2–40 whole numbers from 1 to 99, separated by commas or spaces.", false);
    }
    state.size = values.length;
    state.selectedId = null;          // the old bars are gone
    document.getElementById("size-slider").value = state.size;
    document.getElementById("size-value").textContent = state.size;
    buildLanes(values);
    Chart.setValues(values);
    fitCamera(false);
    updatePanel(true);
}

// Make one animator per lane, all with the same starting numbers.
function buildLanes(values) {
    const algos = state.race ? state.raceAlgos.slice(0, 2) : [state.algorithm];
    lanes = algos.map((algo, i) => {
        const an = new SortAnimator();
        // race: left lane and right lane, side by side on the same floor
        an.laneX = state.race ? (i === 0 ? -1 : 1) * (values.length * an.spacing / 2 + RACE_GAP / 2) : 0;
        // In a race, time = work: a compare or a swap costs 1, a merge move
        // (one write) costs 1/2, and bookkeeping steps cost almost nothing.
        if (state.race) Object.assign(an.durations, RACE_DURATIONS);
        an.reset(values, algo);
        an.onStep = laneSound;
        if (!state.race) an.gate = (step, index) => Quiz.gate(an, step, index);
        return { animator: an, algorithm: algo, place: 0 };
    });
    animator = lanes[0].animator;
    Quiz.reset();

    // the floor grid depends on how many bars and lanes there are
    const g = Geometry.grid(floorHalfWidth(), floorHalfDepth(), 1.0);
    if (!meshes.grid) meshes.grid = createMesh(g.positions, g.normals, null, gl.DYNAMIC_DRAW);
    else updateMesh(meshes.grid, g.positions, g.normals);
}

// Use the numbers the user typed (improvement 1). Returns the parse result so
// the panel can show an error message when the text cannot be used.
function useCustomValues(text) {
    const result = Arrays.parseValues(text);
    if (result.values) newArray(result.values);
    return result;
}

// Choose a preset and make a new array with it.
function setPreset(name) {
    state.preset = name;
    newArray();
}

// Same numbers, different algorithm (or restart the current one). Choosing an
// algorithm also leaves race mode. The picked bar stays picked: bar ids come
// from the starting positions.
function restart(algorithm) {
    const leaveRace = !!algorithm && state.race;
    if (algorithm) { state.algorithm = algorithm; state.race = false; }
    buildLanes(animator.initialValues);
    fitCamera(leaveRace);
    syncOptions();
    updatePanel(true);
}

// Race mode on (key 6 / Race button): two algorithms sort the same numbers side
// by side. algos = [left, right] (optional; otherwise the last choice is kept).
function startRace(algos) {
    if (algos && algos.length === 2) state.raceAlgos = algos.slice();
    state.race = true;
    state.quiz = false;
    Quiz.cancel(true);
    buildLanes(animator.initialValues);
    fitCamera(true);
    syncOptions();
    updatePanel(true);
}

// Choose the algorithm for one lane (0 = left, 1 = right) from the scoreboard
// menus, then start the race again. Choosing the other lane's algorithm swaps them.
function setRaceAlgo(lane, algo) {
    const pair = state.raceAlgos.slice();
    if (pair[1 - lane] === algo) pair[1 - lane] = pair[lane];
    pair[lane] = algo;
    startRace(pair);
}

// ---------------------------------------------------------------- playback (all lanes together)

function eachLane(fn) { lanes.forEach(l => fn(l.animator)); }
function allDone() { return lanes.every(l => l.animator.done); }
function anyPlaying() { return lanes.some(l => l.animator.playing); }

// Play / Pause. After a sort has finished, Play (shown as "Replay") starts the
// same array again from the beginning.
function togglePlay() {
    if (allDone()) {
        restart();
        eachLane(an => an.play());
    } else if (anyPlaying()) {
        eachLane(an => an.pause());
    } else {
        eachLane(an => an.play());
    }
}

// One step forward / back in every lane.
function stepForward() { eachLane(an => an.stepOnce()); }
function stepBackward() { Quiz.cancel(); eachLane(an => an.stepBack()); }

// ---------------------------------------------------------------- options

function setSeeThrough(on) { state.seeThrough = on; syncOptions(); }
function setLabels(on)     { state.labels = on; syncOptions(); }
function setChart(on)      { state.chart = on; syncOptions(); }

// Quiz mode (Q): ask before each compare. Not available in race mode.
function setQuiz(on) {
    state.quiz = on && !state.race;
    if (!state.quiz) Quiz.cancel(true);
    syncOptions();
}

// Switch the background (the B key cycles through the four themes).
// An unknown name (for example from an old link) opens the day studio.
function setTheme(name) {
    state.theme = THEMES[name] ? name : "day";
    document.querySelector(".viewport").classList.toggle("dark", THEMES[state.theme].dark);
    SortAudio.setMusicTheme(state.theme);     // each background has its own music
    syncOptions();
}

function nextTheme() {
    setTheme(THEME_ORDER[(THEME_ORDER.indexOf(state.theme) + 1) % THEME_ORDER.length]);
}

// ---------------------------------------------------------------- sound

// Sound for a step. In a race only the leading lane makes compare and swap
// sounds (two lanes at once would be noise); every lane plays its "done" chord.
function laneSound(step, an) {
    if (lanes.length > 1 && step.type !== "done") {
        const running = lanes.filter(l => !l.animator.done);
        if (running.length === 0) return;
        const leader = running.reduce((best, l) =>
            l.animator.progress() > best.animator.progress() ? l : best, running[0]);
        if (leader.animator !== an) return;
    }
    SortAudio.onStep(step, an);
}

// ---------------------------------------------------------------- picking

// Every bar in every lane gets a pick code: 1 + lane * 400 + row * 50 + slot
// (row = merge sort's row in front of the array, 0 = the array itself).
function pickCode(laneIndex, e) { return 1 + laneIndex * 400 + (e.level || 0) * 50 + e.slot; }

// Pick the bar under the mouse (CSS pixels from the canvas's top-left corner).
// Clicking empty space clears the selection. Returns the picked bar's slot in
// its row, or -1.
function pickAt(px, py) {
    const bars = [];
    lanes.forEach((lane, l) => lane.animator.bars().forEach(e =>
        bars.push({ code: pickCode(l, e), modelView: mult(viewMatrix, barModel(lane.animator, e)) })));
    const code = Picking.pickAt(gl, px, py, bars, projectionMatrix, meshes.box, program);
    gl.viewport(0, 0, canvas.width, canvas.height);
    if (code <= 0) { state.selectedId = null; return -1; }
    const l = Math.floor((code - 1) / 400), rest = (code - 1) % 400;
    const level = Math.floor(rest / 50), slot = rest % 50;
    const an = lanes[l] ? lanes[l].animator : null;
    const bar = an ? an.barAt(slot, level) : null;
    state.selectedId = bar ? bar.id : null;
    return bar ? slot : -1;
}

// Keyboard backup for picking: Shift + ← / → moves the selection one place
// along the front lane.
function selectRelative(delta) {
    const n = animator.n;
    if (n === 0) return;
    const found = state.selectedId === null ? null : animator.find(state.selectedId);
    const cur = found ? found.slot : -1;
    const next = cur < 0 ? (delta > 0 ? 0 : n - 1) : Math.max(0, Math.min(n - 1, cur + delta));
    // the bar at that index in the array, or in the merge row it has moved to
    let bar = null;
    for (let r = 0; r < animator.rows.length && !bar; r++) bar = animator.barAt(next, r);
    if (bar) state.selectedId = bar.id;
}

function clearSelection() { state.selectedId = null; }

// ---------------------------------------------------------------- render loop

// requestAnimationFrame callback: work out the time since the last frame,
// draw one frame, then ask the browser for the next one.
function render(now) {
    now = now / 1000;
    const dt = lastTime === null ? 0 : Math.min(0.1, now - lastTime);
    lastTime = now;
    if (!manualClock) frame(dt);
    requestAnimationFrame(render);
}

// One frame: update the animation by dt seconds, then draw everything.
function frame(dt) {
    eachLane(an => an.update(dt, unitSeconds()));
    updateRacePlaces();
    clock += dt;
    markerAngle = (markerAngle + 90 * dt) % 360;

    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    drawBackground();

    gl.useProgram(program);
    viewMatrix = camera.viewMatrix();
    projectionMatrix = camera.projectionMatrix(aspect(), MAX_BAR_HEIGHT);
    gl.uniformMatrix4fv(loc.uProjection, false, flatten(projectionMatrix));

    // the light is fixed in the world, so move it into eye space each frame
    const lightEye = transformPoint(viewMatrix, LIGHT_WORLD_POS);
    gl.uniform3fv(loc.uLightPosition, flatten(vec3(lightEye[0], lightEye[1], lightEye[2])));
    gl.uniform1f(loc.uTime, clock);

    drawFloor();
    const seeThrough = drawSolidBars();   // returns the bars that still need the blended pass
    drawSelectionFrames();
    drawMarkers();
    if (state.theme === "library") drawCandles();
    drawPaths();
    drawSeeThroughBars(seeThrough);       // last, so the solid scene shows through them

    updatePanel(false);
    updateLabels(state.labels ? labelPositions() : null);
    updateLaneTags(lanes.length > 1 ? laneTagPositions() : null);
    Chart.draw(state.chart ? lanes : null);
}

// Race mode: a lane gets its place (1st, 2nd, ...) when it finishes. Stepping
// back takes the place away again.
function updateRacePlaces() {
    lanes.forEach(l => { if (!l.animator.done) l.place = 0; });
    lanes.forEach(l => {
        if (l.animator.done && !l.place) l.place = lanes.filter(o => o.place).length + 1;
    });
}

// Seconds per animation "unit" from the speed slider: 1 = very slow (a swap
// takes about 6 seconds, for explaining one move), 10 = fast.
function unitSeconds() {
    return 4.0 * Math.pow(0.593, state.speed - 1);
}

// Full-screen background behind the scene. It writes no depth, so everything
// drawn afterwards appears in front of it.
function drawBackground() {
    const t = THEMES[state.theme];
    gl.useProgram(bgProgram);
    gl.uniform1i(bgLoc.uTheme, t.id);
    gl.uniform3fv(bgLoc.uTopColor, t.top);
    gl.uniform3fv(bgLoc.uBottomColor, t.bottom);
    gl.uniform3fv(bgLoc.uGlowColor, t.glow);
    gl.uniform1f(bgLoc.uTime, clock);
    gl.uniform2f(bgLoc.uResolution, canvas.width, canvas.height);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.bindVertexArray(meshes.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
}

// Send the model-view and normal matrices, colour and lighting flag.
// look = optional themed pattern { style, size: [w, h, d], light: [r, g, b, a], seed }
// (skyscraper windows, grimoire runes, floor circle); without it the surface is plain.
function setObjectUniforms(modelView, color, lit, shininess, highlight, look) {
    gl.uniform1i(loc.uStyle, look ? look.style : 0);
    if (look) {
        gl.uniform3fv(loc.uSize, look.size);
        gl.uniform4fv(loc.uWin, look.light || [0, 0, 0, 0]);
        gl.uniform1f(loc.uSeed, look.seed || 0);
    }
    gl.uniformMatrix4fv(loc.uModelView, false, flatten(modelView));
    gl.uniformMatrix3fv(loc.uNormalMatrix, false, flatten(normalMatrix(modelView, true)));
    gl.uniform4fv(loc.uColor, flatten(color));
    gl.uniform1i(loc.uLit, lit ? 1 : 0);
    gl.uniform1f(loc.uShininess, shininess || 40.0);
    gl.uniform1f(loc.uHighlight, highlight || 0.0);
}

// Draw one shape from its VAO: indexed (drawElements) or not (drawArrays).
function drawMesh(mesh, mode) {
    gl.bindVertexArray(mesh.vao);
    if (mesh.indexed) gl.drawElements(mode, mesh.count, gl.UNSIGNED_SHORT, 0);
    else gl.drawArrays(mode, 0, mesh.count);
    gl.bindVertexArray(null);
}

// Floor quad (lit) scaled to the scene, with the theme's pattern (magic circle,
// street), the grid lines (flat colour) on top, and for merge sort a faint
// coloured strip under each row in front of the array.
function drawFloor() {
    const t = THEMES[state.theme];
    const zc = sceneDepth() / 2;                   // the floor is centred under the array and merge sort's rows
    const hw = floorHalfWidth(), hd = floorHalfDepth();
    // floor sits just below y = 0 so the grid lines stay visible
    const mv = mult(viewMatrix, mult(translate(0, -0.01, zc), scaleMatrix(hw, 1, hd)));
    // street: centre line in front of the towers (in floor coordinates), pavement depth
    const street = [BAR_DEPTH / 2 + sceneDepth() + 1.4 - zc, 1.1 + sceneDepth(), 0, 0];
    setObjectUniforms(mv, t.floor, true, 8.0, 0, t.floorStyle ? { style: t.floorStyle, size: [hw, 1, hd], light: street } : null);
    drawMesh(meshes.floor, gl.TRIANGLES);

    if (state.theme === "day") {
        setObjectUniforms(mult(viewMatrix, translate(0, 0, zc)), t.grid, false);
        drawMesh(meshes.grid, gl.LINES);
    }

    lanes.forEach(l => {
        const an = l.animator;
        for (let r = 1; r <= an.levels; r++) {
            const c = LEVEL_COLORS[Math.min(r, LEVEL_COLORS.length - 1)];
            const tint = vec4(0.55 * t.floor[0] + 0.45 * c[0], 0.55 * t.floor[1] + 0.45 * c[1], 0.55 * t.floor[2] + 0.45 * c[2], 1);
            const strip = mult(translate(an.laneX, 0.02 + 0.002 * r, an.rowZ(r)), scaleMatrix(rowHalfWidth() + 0.25, 1, 0.5));
            setObjectUniforms(mult(viewMatrix, strip), tint, true, 8.0);
            drawMesh(meshes.floor, gl.TRIANGLES);
        }
    });
}

// Wizard's library: candles floating above the bars, bobbing slowly, each with
// an unlit flame (a small upward pyramid) that flickers.
function drawCandles() {
    const hw = sceneHalfWidth();
    const count = Math.max(4, Math.round(hw / 1.6));
    for (let k = 0; k < count; k++) {
        const x = -hw + (2 * hw) * (k + 0.5) / count;
        const z = -1.6 - 0.9 * (k % 2) + 0.5 * Math.sin(k * 2.3);
        const y = MAX_BAR_HEIGHT + 1.1 + 0.25 * Math.sin(clock * 0.9 + k * 1.7) + 0.4 * (k % 3);
        const body = mult(translate(x, y, z), scaleMatrix(0.16, 0.6, 0.16));
        setObjectUniforms(mult(viewMatrix, body), vec4(0.93, 0.88, 0.74, 1), true, 20.0);
        drawMesh(meshes.box, gl.TRIANGLES);
        const f = 1 + 0.15 * Math.sin(clock * 13 + k * 5);
        // the marker pyramid points down; scale y by -1 to make it point up
        const flame = mult(translate(x, y + 0.6 + 0.26 * f, z), scaleMatrix(0.1, -0.26 * f, 0.1));
        setObjectUniforms(mult(viewMatrix, flame), vec4(1.0, 0.72 + 0.1 * f, 0.25, 1), false);
        drawMesh(meshes.pyramid, gl.TRIANGLES);
    }
}

// Bar height in world units: the tallest value in the array -> MAX_BAR_HEIGHT.
// Scaling to the tallest value keeps small typed numbers (5, 2, 9, 1) easy to see.
function barHeight(value) {
    return MIN_BAR_HEIGHT + (MAX_BAR_HEIGHT - MIN_BAR_HEIGHT) * value / animator.maxValue;
}

// Model matrix of one bar (e = { bar, slot, level } from animator.bars()):
// translate(position) x scale(width, height, depth). Every bar reuses the same unit box.
function barModel(an, e) {
    const p = an.barPosition(e.slot, e.level);
    return mult(translate(p[0], p[1], p[2]),
                scaleMatrix(BAR_WIDTH * an.spacing, barHeight(e.bar.value), BAR_DEPTH));
}

// How to draw a bar: its colour, whether it is see-through, and which state it
// is in (the themes light windows / runes by state).
// pivot > smallest so far > active > sorted > merge row > outside range > normal.
// (Selection sort's smallest-so-far stays pink even while compared, so you can
// watch the scan: the orange bar is the one it is compared with.)
function barStyle(an, e) {
    const bar = e.bar;
    const picked = bar.id === state.selectedId;
    const style = (c, kind) => ({ color: c, solid: true, kind });
    if (bar.pivot) return style(COLORS.pivot, "pivot");      // pivot keeps its colour while compared
    const s = an.current;
    const swapping = s && s.type === "swap";
    if (an.algorithm === "selection" && e.level === 0 && e.slot === an.minSlot && !bar.sorted && !swapping) return style(COLORS.minimum, "minimum");
    if (an.isActive(e.slot, e.level)) return style(COLORS.active, "active");
    if (bar.sorted) return style(COLORS.sorted, "sorted");
    if (e.level > 0) return style(LEVEL_COLORS[Math.min(e.level, LEVEL_COLORS.length - 1)], "level");
    const r = an.range;
    const outside = r && (e.slot < r[0] || e.slot > r[1]);
    const base = outside ? COLORS.inactive : COLORS.unsorted;
    const kind = outside ? "inactive" : "unsorted";
    if (!state.seeThrough || picked) return style(base, kind);
    // see-through: same colour with a lower alpha
    return { color: vec4(base[0], base[1], base[2], outside ? ALPHA.inactive : ALPHA.unsorted), solid: false, kind };
}

// Merge sort row colour as a themed light (screens, windows, runes), so the rows
// keep their colour coding in every theme.
function levelLight(level, strength) {
    const c = LEVEL_COLORS[Math.min(level, LEVEL_COLORS.length - 1)];
    return [c[0] * 1.2, c[1] * 1.2, c[2] * 1.2, strength];
}

// The themed look of a bar (arcade cabinet / skyscraper / grimoire), or null for plain boxes.
function barLook(an, e, kind) {
    const t = THEMES[state.theme];
    if (!t.bars) return null;
    return {
        style: t.bars,
        size: [BAR_WIDTH * an.spacing, barHeight(e.bar.value), BAR_DEPTH],
        light: kind === "level" ? levelLight(e.level, BAR_LIGHTS[state.theme].level[3]) : BAR_LIGHTS[state.theme][kind],
        seed: e.bar.id * 1.37 + 0.5
    };
}

// Pass 1 of blending: draw the solid bars with normal depth writes, and
// return the see-through ones (with their model-view matrix) for pass 2.
function drawSolidBars() {
    const later = [];
    lanes.forEach(lane => {
        const an = lane.animator;
        an.bars().forEach(e => {
            const mv = mult(viewMatrix, barModel(an, e));
            const style = barStyle(an, e);
            const look = barLook(an, e, style.kind);
            const highlight = e.bar.id === state.selectedId ? 1.0 : 0.0;
            if (style.solid) {
                setObjectUniforms(mv, style.color, true, 40.0, highlight, look);
                drawMesh(meshes.box, gl.TRIANGLES);
            } else {
                // eye-space depth of the bar's centre, used to sort back to front
                const centre = transformPoint(mv, [0, 0.5, 0, 1]);
                later.push({ mv, color: style.color, depth: centre[2], look });
            }
        });
    });
    return later;
}

// Pass 2 of blending: see-through bars from the farthest to the nearest.
//   * blendFunc(SRC_ALPHA, ONE_MINUS_SRC_ALPHA): new colour x alpha + old colour x (1 - alpha)
//   * depthMask(false): they are still hidden behind solid bars (depth test on),
//     but they do not hide each other, so the far ones stay visible through the near ones
//   * each box is drawn twice with face culling: inside (back) faces first, then
//     front faces, so a single box also blends in the right order
function drawSeeThroughBars(list) {
    if (list.length === 0) return;
    list.sort((a, b) => a.depth - b.depth);   // eye looks down -z: more negative = farther
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.enable(gl.CULL_FACE);
    list.forEach(b => {
        setObjectUniforms(b.mv, b.color, true, 40.0, 0, b.look);
        gl.cullFace(gl.FRONT);
        drawMesh(meshes.box, gl.TRIANGLES);
        gl.cullFace(gl.BACK);
        drawMesh(meshes.box, gl.TRIANGLES);
    });
    gl.disable(gl.CULL_FACE);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
}

// Gold wire frame around the picked bar (in every lane), slightly larger than the bar.
function drawSelectionFrames() {
    if (state.selectedId === null) return;
    lanes.forEach(lane => {
        const an = lane.animator;
        const e = an.find(state.selectedId);
        if (!e) return;
        const p = an.barPosition(e.slot, e.level);
        const pad = 0.12;
        const model = mult(translate(p[0], p[1] - 0.005, p[2]),
                           scaleMatrix(BAR_WIDTH * an.spacing + pad, barHeight(e.bar.value) + pad, BAR_DEPTH + pad));
        setObjectUniforms(mult(viewMatrix, model), COLORS.selection, false);
        drawMesh(meshes.edges, gl.LINES);
    });
}

// Spinning pyramids above the bars being compared, swapped or moved:
//   model-view = view x translate(above bar) x rotate(angle, y) x scale
function drawMarkers() {
    lanes.forEach(lane => {
        const an = lane.animator;
        an.activeBars().forEach(e => {
            const bar = an.barAt(e.slot, e.level);
            if (!bar) return;
            const p = an.barPosition(e.slot, e.level);
            const bob = 0.12 * Math.sin(radians(markerAngle * 4));
            const model = mult(translate(p[0], barHeight(bar.value) + 0.35 + bob, p[2]),
                          mult(rotate(markerAngle, vec3(0, 1, 0)),
                               scaleMatrix(0.45, 0.55, 0.45)));
            setObjectUniforms(mult(viewMatrix, model), COLORS.marker, true, 60.0);
            drawMesh(meshes.pyramid, gl.TRIANGLES);
        });
    });
}

// Dashed lines on the floor showing the Bézier paths of a swap (two curves) or
// of a merge sort move one row back (one curve).
function drawPaths() {
    const positions = [];
    const segments = 40;
    lanes.forEach(lane => {
        const an = lane.animator;
        const curves = [];
        const swap = an.swapPaths();
        if (swap) curves.push(swap.front, swap.back);
        const move = an.movePath();
        if (move) curves.push(move);
        curves.forEach(cp => {
            for (let s = 0; s < segments; s += 2) {          // every other segment -> dashes
                const a = bezier3(cp[0], cp[1], cp[2], cp[3], s / segments);
                const b = bezier3(cp[0], cp[1], cp[2], cp[3], (s + 1) / segments);
                positions.push(vec4(a[0], 0.02, a[2], 1), vec4(b[0], 0.02, b[2], 1));
            }
        });
    });
    if (positions.length === 0) return;
    updateMesh(meshes.path, positions, positions.map(() => vec3(0, 1, 0)));
    setObjectUniforms(viewMatrix, COLORS.path, false);
    drawMesh(meshes.path, gl.LINES);
}

// Screen positions for the HTML labels: each bar's value just above its top,
// and its index on the floor in front of it (array row only, not merge rows).
// panel.js turns them into text. HTML labels are always drawn on top of the
// canvas, so a label that is behind a bar moving past in front of it is hidden
// (null) for that moment.
function labelPositions() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    const toScreen = point => OrbitCamera.worldToScreen(point, viewMatrix, projectionMatrix, w, h);
    const movers = movingBarBoxes(toScreen);
    const out = [];
    lanes.forEach((lane, l) => {
        const an = lane.animator;
        an.bars().forEach(e => {
            const key = pickCode(l, e);
            const p = an.barPosition(e.slot, e.level);
            const topPoint = [p[0], barHeight(e.bar.value) + 0.12, p[2]];
            // index: on the floor in front of the bar (3D view) or just under it (front view)
            const footPoint = camera.useOrtho ? [p[0], -0.4, p[2]] : [p[0], 0, p[2] + BAR_DEPTH / 2 + 0.35];
            const showFoot = !e.level;
            // a race with many bars would be a wall of numbers: values only up to 16 bars
            const showTop = !(state.race && state.size > 16);
            const top = !showTop || hiddenBehind(movers, topPoint, toScreen(topPoint), key) ? null : toScreen(topPoint);
            const foot = !showFoot || hiddenBehind(movers, footPoint, toScreen(footPoint), -1) ? null : toScreen(footPoint);
            out.push({ value: e.bar.value, index: e.slot, top, foot, picked: e.bar.id === state.selectedId });
        });
    });
    return out;
}

// While bars move (swap, or merge sort's moves back): the screen rectangle and
// eye-space depth of each moving bar.
function movingBarBoxes(toScreen) {
    const boxes = [];
    lanes.forEach((lane, l) => {
        const an = lane.animator;
        const s = an.current;
        if (!s || (s.type !== "swap" && s.type !== "move")) return;
        an.activeBars().forEach(e => {
            const bar = an.barAt(e.slot, e.level);
            if (!bar) return;
            const m = barModel(an, { bar, slot: e.slot, level: e.level });
            const box = { key: pickCode(l, e), minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity };
            [-0.5, 0.5].forEach(x => [0, 1].forEach(y => [-0.5, 0.5].forEach(z => {
                const sp = toScreen(transformPoint(m, [x, y, z, 1]));
                if (!sp) return;
                box.minX = Math.min(box.minX, sp[0]); box.maxX = Math.max(box.maxX, sp[0]);
                box.minY = Math.min(box.minY, sp[1]); box.maxY = Math.max(box.maxY, sp[1]);
            })));
            box.depth = transformPoint(mult(viewMatrix, m), [0, 0.5, 0, 1])[2];   // centre of the bar
            boxes.push(box);
        });
    });
    return boxes;
}

// True if a label point is covered on screen by a moving bar (not its own bar)
// and is farther from the eye than that bar (eye looks down -z).
function hiddenBehind(movers, worldPoint, screenPoint, ownKey) {
    if (!screenPoint) return false;
    const depth = transformPoint(viewMatrix, [worldPoint[0], worldPoint[1], worldPoint[2], 1])[2];
    return movers.some(b => b.key !== ownKey && depth < b.depth &&
        screenPoint[0] > b.minX && screenPoint[0] < b.maxX && screenPoint[1] > b.minY && screenPoint[1] < b.maxY);
}

// Race mode: a name tag in front of the middle of each lane, with its place once it finishes.
function laneTagPositions() {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    return lanes.map(lane => {
        const an = lane.animator;
        const point = [an.laneX, 0.05, an.laneZ + sceneDepth() + 1.6];
        return {
            name: Sorts.names[lane.algorithm],
            place: lane.place,
            pos: OrbitCamera.worldToScreen(point, viewMatrix, projectionMatrix, w, h)
        };
    });
}

// ---------------------------------------------------------------- testing hook
// Lets automated tests (and the demo-video recorder) drive the app with a
// fixed time step instead of the real clock.
window.app = {
    get animator() { return animator; },
    get lanes() { return lanes; },
    get camera() { return camera; },
    get gl() { return gl; },
    state,
    setManualClock(on) { manualClock = on; },
    tick(dt) { frame(dt); },
    newArray, restart, setSpeed, toggleOrtho, togglePlay, useCustomValues, setPreset, startRace,
    setRaceAlgo, setSeeThrough, setLabels, setTheme, nextTheme, setQuiz, setChart, pickAt,
    selectRelative, clearSelection, barModel, stepForward, stepBackward, unitSeconds,
    worldToScreen: p => OrbitCamera.worldToScreen(p, viewMatrix, projectionMatrix, canvas.clientWidth, canvas.clientHeight)
};
