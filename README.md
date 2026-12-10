# Sorting Algorithms in 3D

An interactive WebGL educational tool that shows how sorting algorithms work, one compare, swap or move at a time, on a row of lit 3D bars. Type your own numbers such as `5, 2, 9, 1`, play the sort from very slow to very fast, step through it, step back, and click any bar to see its value and history. Race two algorithms of your choice side by side, watch their comparison counts on a live chart, or turn on quiz mode and predict each compare before it happens.

CMPSC 457 Final Project · Team: Om Yagnesh Patel, Aaditya Raval, Jyoti Prajapati, Divya Patel

![Quick sort in the night city: the bars are skyscrapers, the pivot glows purple and sorted towers light up gold](docs/screenshot.png)

## How to run

No build step and no install. You only need a browser with WebGL 2. We tested in current Chrome; Edge, Firefox and Safari also support WebGL 2.

**Option 1: open the file.** Double-click `index.html`. It works straight from disk, because the shaders are inside the HTML file and the sounds are made in code (no audio files to load).

**Option 2: local server** (use this if your browser blocks local files):

```bash
cd sorting-algorithms-3d
python3 -m http.server 8000
```

Then go to <http://localhost:8000>.

**Share a ready-made example as a link.** Add the numbers, algorithm and background to the address, for example `index.html?values=5,2,9,1,6,3&algo=insertion&theme=city`. `algo` can be `bubble`, `insertion`, `selection`, `quick`, `merge` or `race`; `theme` can be `day`, `city` or `library`.

**Tests.** Open `tests/test.html` in a browser. It runs 59 checks on the five sorts, merge sort's rows and stability, the quiz answers, the number parser, the animator (including step back and the quiz gate), the curves and the sound pitches; every line should say PASS.

## Controls

| Action | Mouse / UI | Keyboard |
|---|---|---|
| Choose algorithm | Bubble / Insertion / Selection / Quick / Merge buttons | `1` `2` `3` `4` `5` |
| Race mode: two algorithms side by side on the same numbers | 6 Race button; choose the left and right algorithm in the scoreboard menus | `6` |
| Use your own numbers (2–40 whole numbers, 1–99) | Type them in **Numbers to sort**, then **Use** | `Enter` in the box |
| Preset array (random, reversed, nearly sorted, few unique, already sorted) | Preset menu | |
| Play or pause (pause freezes mid-step) | Play / Pause button (shows **Replay** when a sort has finished) | `Space` |
| One step forward (finishes a paused step first) | Step → | `→` |
| One step back | ← Back | `←` |
| Start the same array again | Restart | |
| New array from the current preset | Shuffle | `R` |
| Array size (5 to 40) | Size slider | |
| Animation speed (1 = 6.4 s per swap, 5 = 0.8 s, 10 = 0.06 s) | Speed slider | `+` / `-` |
| Pick a bar (value, index, compares, swaps or moves) | Click it in either lane or in a merge sort row; click empty space to clear | `Shift` + `←` / `→`, `Esc` clears |
| Quiz mode: predict each compare | Check box, then the two answer buttons | `Q`, answer with `Y` / `N` |
| Live comparison chart | Check box | `G` |
| Orbit the camera | Drag on the 3D view with the left button | |
| Zoom (3D and front view) | Mouse wheel | |
| Front orthographic view on/off (no orbiting in this view) | Front view button | `O` |
| Reset the camera | Reset camera button | `C` |
| See-through unsorted bars on/off | Check box | `T` |
| Value and index labels on/off | Check box | `L` |
| Sound effects on/off, background music (changes with the theme), volume | Check boxes and slider | `M` (sound) |
| Background: day studio, retro arcade (arcade-cabinet bars), night city (skyscraper bars), wizard's library (grimoire bars) | Background menu | `B` (next) |

**Colours:** blue and see-through = not sorted yet · orange = being compared, swapped or moved (with spinning marker pyramids above) · solid navy = in its final place · pink = selection sort's smallest value so far · purple = quick-sort pivot · teal, green, yellow, pink = merge sort's rows 1, 2, 3, 4 in front of the array (one per level of recursion, with a matching strip on the floor) · faint grey-blue = outside the current quick- or merge-sort range · gold frame = the bar you picked. In the retro arcade the same states light the arcade cabinets' screens (green once sorted); in the night city they light the skyscraper windows (a few lit, orange, purple, and every window gold once sorted); in the wizard's library they light the runes on the grimoires.

**Sounds:** each compare plays two soft notes whose pitch follows the two values (taller bar, higher note); a swap plays two notes that glide past each other; a bar coming forward in merge sort plays a soft rising slide and a merge move one soft note; a bar reaching its final place ticks; quiz answers play a rising (right) or falling (wrong) chime; the finished sort plays a short rising chord. In a race only the leading lane plays. Background music is off by default; each background has its own soundscape made in code, and switching the background crossfades to it at once: warm pad and slow bells (day studio), a synthwave arpeggio, bass and drum machine (retro arcade), traffic, passing cars, horns, a distant siren and a lo-fi beat (night city), and a spooky drone, ghostly whistle, wind and a deep bell (wizard's library). Browsers only allow sound after your first click or key press.

The side panel shows the pseudocode with the running line highlighted, live counts of comparisons, swaps (or moves) and steps, and the details of the picked bar. In race mode it shows a scoreboard instead: a menu to choose each lane's algorithm, compares, progress and finishing place.

Shortcuts are ignored when Cmd, Ctrl or Alt is held (so browser shortcuts still work) and while you type in the number box.

## Features

### Required elements

| # | Requirement | Where in the code |
|---|---|---|
| 1 | 3D geometry from our own vertex data | `js/geometry.js`: box (24 vertices, 36 indices, per-face normals), box edges, marker pyramid, floor quad, grid lines |
| 2 | Model-view transformations | `js/main.js` `barModel()`: `view × translate(slot, row, lane) × scale(width, value, depth)`; `drawMarkers()`: `view × translate × rotate × scale` |
| 3 | Camera with `lookAt` + `perspective` / `ortho` | `js/camera.js`: orbit camera with `lookAt()` and `perspective(45, aspect, 0.1, 100)`; `O` switches to `ortho()` |
| 4 | User interaction | `js/controls.js` `setupUI()`: buttons, sliders, number box, menus, check boxes, keyboard, quiz answers, mouse click, drag and wheel |
| 5 | Animation with `requestAnimationFrame` | `js/main.js` `render()` → `frame(dt)`; `js/animator.js` interpolates each step (one animator per race lane) |
| 6 | Lighting and shading | `index.html` fragment shader: per-fragment Blinn-Phong (ambient + diffuse + specular) from one point light |

### Advanced features

| Feature | How it works |
|---|---|
| **Curves** (cubic Bézier paths) | Swapped bars travel on Bézier arcs, one in front and one behind, so they never pass through each other; merge sort's moves leave their row backwards, slide sideways between two rows and go back into place. The paths are drawn as dashed lines (`js/animator.js` `bezier3()`, `swapPaths()`, `movePath()`). |
| **Blending** (see-through unsorted bars) | Solid bars are drawn first. Unsorted bars from both lanes are then drawn with `gl.BLEND`, `blendFunc(SRC_ALPHA, ONE_MINUS_SRC_ALPHA)` and `depthMask(false)`, sorted back to front by eye-space depth, inside faces before outside faces (`js/main.js` `drawSolidBars()`, `drawSeeThroughBars()`). Bars become solid when they reach their final place. |
| **Picking** (click a bar) | An off-screen framebuffer pass draws every bar in a unique 16-bit ID colour (low byte in red, high byte in green, so both race lanes and every merge row fit); `gl.readPixels()` reads the pixel under the mouse (`js/picking.js`). The picked bar gets a gold frame, a rim glow and its details in the side panel. `Shift` + arrows is the keyboard alternative. |
| **Procedural textures** (themes and themed bars) | One fragment shader on a full-screen triangle draws four backgrounds with no image files, chosen by `uniform int uTheme`: day studio, retro arcade (striped sunset sun, neon mountains, rolling perspective grid), night city (moon, hashed skylines with flickering windows) and wizard's library (hashed bookshelves, candle glow, sparkles). In the dark themes the lit shader also paints the bars, chosen by `uniform int uStyle`: arcade cabinets (marquee, buttons, coin slots and a screen with a hashed pixel sprite), skyscrapers with a hashed grid of windows whose light follows the bar's state, and grimoires with gold bands and a glowing rune; the floor becomes a neon grid, a street or a rotating magic circle. |
| **Sound** | Web Audio oscillators and envelopes made in code (`js/audio.js`); pitch follows the bar value. |

### Teaching features

- Five algorithms: bubble, insertion, selection, quick and merge sort. In merge sort the part being sorted comes one row forward per level of recursion, each row in its own colour, and the merged values move back row by row.
- **Race mode:** two algorithms you choose sort the same numbers side by side, with a wide gap between the lanes. Every compare or swap takes the same time, so the finishing order shows which did the least work.
- **Live comparison chart:** comparisons over time for every algorithm on the current numbers, with dashed n²/2 and n log n guides.
- **Quiz mode:** before each compare, the tool asks you to predict the result (will they swap? new minimum? left of the pivot? which half goes next?), then explains the answer and keeps score.
- Type your own numbers or choose a preset (worst case, best case, nearly sorted, few unique values).
- A speed range from very slow (6.4 s per swap, for explaining in class) to very fast.
- Step forward and back, so a step can be explained again.
- Value and index labels that follow the bars, in both the 3D view and the front view.
- Pseudocode with the running line highlighted, and live counters.

## Project structure

```
sorting-algorithms-3d/
├── index.html          page layout + GLSL shaders (lit shader with themed bars, 4-theme background, picking)
├── css/style.css       layout of the canvas, side panel, labels and control bar
├── Common/
│   ├── MV.js           vector/matrix library (same API as the textbook's MV.js)
│   └── initShaders.js  compiles and links the shaders from the <script> tags
├── js/
│   ├── geometry.js     our own vertex data: box, box edges, pyramid, floor, grid
│   ├── sorts.js        step recorder for the 5 sorts, their pseudocode and quiz questions
│   ├── arrays.js       presets and the parser for the user's own numbers
│   ├── camera.js       orbit camera (lookAt, perspective, ortho) + world-to-screen projection
│   ├── animator.js     plays the recorded steps; Bézier swap and move paths; step back; quiz gate
│   ├── audio.js        sound effects and a soundscape per theme (Web Audio API)
│   ├── picking.js      off-screen ID-colour pass + gl.readPixels()
│   ├── panel.js        side panel, race scoreboard, picked-bar details, labels
│   ├── chart.js        live comparison chart (2D canvas)
│   ├── quiz.js         quiz mode: question box, answers, score
│   ├── controls.js     buttons, sliders, number box, keyboard and mouse input
│   └── main.js         WebGL setup, race lanes, render loop, blending passes, themes
├── tests/test.html     unit tests (open in a browser)
└── docs/               screenshots
```

### How it works

1. **Step recorder** (`sorts.js`): when you pick an algorithm or a new array, the sort runs instantly on a copy of the array. It records every move as a list of steps: `compare i j`, `swap i j`, `split lo hi` and `move from to` (merge sort's rows: a part comes one row forward, a value moves one row back), `sorted i`, `pivot i`, `range lo hi`.
2. **Animator** (`animator.js`): plays that list one step at a time. Each step lasts a set time, which the speed slider controls. A swap moves the two bars along cubic Bézier curves with an ease-in/ease-out. Because the animation only replays recorded steps, it always matches the real algorithm. Stepping back rebuilds the state after the first *k* steps by replaying them without animation. In quiz mode a gate holds playback before each compare until it is answered. Race mode is simply one animator per algorithm, each in its own lane.
3. **Renderer** (`main.js`): every frame it draws the background, builds the view and projection matrices from the camera and moves the light into eye space. Then it draws the floor (a neon grid, street or magic circle in the dark themes, and a coloured strip under each merge sort row), the solid bars (one shared box buffer, a different model-view matrix for each bar), the selection frame, the marker pyramids, the dashed swap paths and, last, the see-through bars from back to front.
4. **Picking** (`picking.js`): on a click (a press that moves less than 5 pixels), the bars are drawn once more into an off-screen framebuffer with flat ID colours, using the same matrices, and the pixel under the mouse tells which bar it was.

### Note on MV.js

`Common/MV.js` uses the same function names and conventions as the textbook's MV.js: row-major matrices, and `flatten()` transposes them for WebGL. You can drop in the course's copy of `MV.js` in its place. `main.js` works with both the 7th-edition (`scalem`) and 8th-edition (`scale`) names for the scaling matrix.

## Testing

Tested in Chrome on macOS (and headless Chrome for the automated checks):

- `tests/test.html`: 59 of 59 checks pass (every sort on every preset at sizes 2 to 40, merge sort's split and move counts and number of rows, stability and n·⌈log₂ n⌉ bound, every quiz answer against the next step, the quiz gate, the number parser, step back against forward playback, curve end points, note pitches).
- In the app, all five algorithms were run to the end on all five presets at sizes 5, 12 and 40 (75 runs); each final array matched a reference sort and every bar ended solid navy.
- Picking: selecting bars in both race lanes and in merge sort's rows, following a bar through swaps and moves, clearing, and `Shift` + arrows.
- Quiz mode: playback holds before each compare, `Y` / `N` and the buttons answer, the score counts, and turning the quiz off releases playback.
- Race mode: two lanes side by side, finishing places, changing either lane's algorithm (choosing the same one swaps them), picking in the right lane, leaving the race.
- Typed input: good lists (commas, spaces, semicolons) are accepted; letters, decimals, 0, 100, negative numbers, one number and more than 40 numbers each show a clear message.
- All four backgrounds and their themed bars and music (including switching themes while music plays), the chart, both views, the speed range, sound and music, keyboard (including held keys and typing in the number box) and canvas resizing.
- The browser console showed no errors or warnings.

## Future improvements

- Heap sort (drawn as a tree above the array) and radix sort (buckets).
- Spoken narration of each step.
- Shadows of the bars on the floor (shadow map).
- A colour-blind palette.
- Save a run (numbers, algorithm, quiz answers) as a link to hand out to a class.
