// audio.js — sound effects and optional background music (Web Audio API).
//
// Every sound is made in code from oscillators and gain envelopes, so there
// are no audio files to load and the app still works when index.html is
// opened straight from disk.
//
//   compare : two soft sine "blips"; the pitch of each follows the bar's value
//             (taller bar = higher note, on a pentatonic scale so it sounds pleasant)
//   swap    : two notes that glide past each other, like the bars changing places
//   sorted  : a quiet high tick when a bar reaches its final place
//   pivot   : a low note when quick sort chooses a pivot
//   split   : a soft rising slide when merge sort brings part of the array forward
//   move    : one soft note when merge sort moves a bar one row back
//   right / wrong : a bright two-note chime or a low buzz after a quiz answer
//   done    : a short rising arpeggio when the array is sorted
//   music   : off by default; each background has its own soundscape (all made in
//             code, through a soft reverb), and switching the theme crossfades at once:
//             day studio       = warm pad and a slow bell melody
//             retro arcade     = synthwave: a bubbling synth arpeggio, pulsing bass,
//                                a wide pad and a drum machine
//             night city       = busy street: traffic rumble, passing cars, horns, a
//                                distant siren, under lo-fi chords and a soft beat
//             wizard's library = spooky and magical: low drone, a ghostly whistle,
//                                wind, a deep bell and twinkling sparkles
//
// Browsers only allow sound after the user has clicked or pressed a key, so
// unlock() is called from the first pointer or key event (controls.js).

"use strict";

const SortAudio = (function () {

    const settings = { sound: true, music: false, volume: 0.6 };

    let ctx = null;              // the live AudioContext (made on the first click / key)
    let master = null;           // master volume node
    let musicTimer = null, musicNext = 0, musicBarIndex = 0;
    let musicReverb = null;      // shared reverb for the music
    let musicSeg = null;         // gain node of the soundscape playing now (faded out on a theme change)
    let musicTheme = "day";      // which piece plays (follows the background)
    const lastPlayed = {};       // throttle: last time each kind of sound played

    // For the demo-video recorder: when logging, sounds are written to a list
    // with a time stamp instead of being played, and renderOffline() turns the
    // list into audio with the same synthesis code.
    let logClock = null;
    const log = [];

    // ------------------------------------------------------------ music: one soundscape per theme
    // Each piece is a loop of four bars. A bar is a chord (MIDI note numbers) plus
    // whatever musicBar() below adds for that theme.
    const hz = m => 440 * Math.pow(2, (m - 69) / 12);          // MIDI note number -> Hz
    const PIECES = {
        // warm and simple: Cmaj7 - Am7 - Fmaj7 - G6, a slow bell melody on top
        day: { bar: 4.0, chords: [[48, 55, 59, 64], [45, 52, 55, 60], [41, 48, 52, 57], [43, 50, 52, 59]],
               melody: [[76, 74, 72, 74], [72, 69, 67, 69], [69, 72, 74, 72], [71, 69, 67, 0]] },
        // synthwave: Am - F - C - G at 120 beats per minute, one chord per bar
        arcade: { bar: 2.0, chords: [[57, 60, 64, 69], [53, 57, 60, 65], [48, 55, 60, 64], [55, 59, 62, 67]] },
        // late-night street: Dm9 - G9 - Cmaj9 - Am9 lo-fi chords at 75 beats per minute
        city: { bar: 3.2, chords: [[50, 57, 60, 64, 65], [43, 53, 57, 59, 62], [48, 55, 59, 62, 64], [45, 55, 60, 62, 64]],
                bass: [38, 31, 36, 33] },
        // haunted library: Dm - Bb - Gm - A (the A major chord makes it eerie)
        library: { bar: 6.0, chords: [[50, 53, 57, 62], [46, 50, 53, 58], [43, 50, 55, 58], [45, 49, 52, 57]],
                   whistle: [[81, 82], [77, 76], [79, 78], [76, 73]] }
    };

    // A repeatable random number in [0, 1) for bar k, item n, so the demo video's
    // sound track is the same every time.
    function rnd(k, n) {
        const x = Math.sin(k * 127.1 + n * 311.7) * 43758.5453;
        return x - Math.floor(x);
    }

    // ------------------------------------------------------------ pitch

    // Map a bar value to a note: 15 notes of the A major pentatonic scale over
    // three octaves from A3 (220 Hz). Taller bars sound higher.
    function noteFor(value, maxValue) {
        const scale = [0, 2, 4, 7, 9];                       // pentatonic steps in semitones
        const k = Math.round(14 * Math.min(1, value / maxValue));
        const semitones = 12 * Math.floor(k / 5) + scale[k % 5];
        return 220 * Math.pow(2, semitones / 12);
    }

    // ------------------------------------------------------------ building blocks
    // Each takes the audio context (live or offline), the node to play into and
    // the start time, so the same code works for live sound and for the video.

    // One note with a fast attack and an exponential fade.
    function blip(ac, dest, when, freq, dur, type, peak) {
        const osc = ac.createOscillator();
        const g = ac.createGain();
        osc.type = type;
        osc.frequency.setValueAtTime(freq, when);
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(peak, when + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
        osc.connect(g);
        g.connect(dest);
        osc.start(when);
        osc.stop(when + dur + 0.05);
    }

    // One note whose pitch slides from f0 to f1.
    function glide(ac, dest, when, f0, f1, dur, peak) {
        const osc = ac.createOscillator();
        const g = ac.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(f0, when);
        osc.frequency.exponentialRampToValueAtTime(f1, when + dur);
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(peak, when + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
        osc.connect(g);
        g.connect(dest);
        osc.start(when);
        osc.stop(when + dur + 0.05);
    }

    // A soft pad: two slightly detuned sine oscillators per note through a
    // low-pass filter, with a slow fade in and out.
    function pad(ac, dest, when, freqs, dur, level, cutoff) {
        const filter = ac.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(cutoff || 900, when);
        const g = ac.createGain();
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(level, when + 1.4);
        g.gain.setValueAtTime(level, when + dur - 1.0);
        g.gain.exponentialRampToValueAtTime(0.0001, when + dur + 0.8);
        filter.connect(g);
        g.connect(dest);
        freqs.forEach(f => {
            [-5, 5].forEach(cents => {
                const osc = ac.createOscillator();
                osc.type = "sine";
                osc.frequency.setValueAtTime(f, when);
                osc.detune.setValueAtTime(cents, when);
                osc.connect(filter);
                osc.start(when);
                osc.stop(when + dur + 0.9);
            });
        });
    }

    // A plucked or struck note (bell, harp, electric piano): quick attack, long
    // gentle decay, a soft octave overtone, through a low-pass filter.
    function pluck(ac, dest, when, f, dur, level, type, cutoff) {
        const filter = ac.createBiquadFilter();
        filter.type = "lowpass";
        filter.frequency.setValueAtTime(cutoff || 2400, when);
        const g = ac.createGain();
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(level, when + 0.012);
        g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
        filter.connect(g);
        g.connect(dest);
        [[1, 1], [2, 0.25]].forEach(([mult, amp]) => {
            const osc = ac.createOscillator();
            const og = ac.createGain();
            osc.type = type || "sine";
            osc.frequency.setValueAtTime(f * mult, when);
            og.gain.value = amp;
            osc.connect(og);
            og.connect(filter);
            osc.start(when);
            osc.stop(when + dur + 0.05);
        });
    }

    // A soft reverb (a convolver with a decaying noise "room"), so the music
    // sounds calm and spacious. The noise comes from a fixed seed, so the demo
    // video's sound track is the same every time.
    function reverbBus(ac, dest) {
        const len = Math.floor(ac.sampleRate * 2.8);
        const ir = ac.createBuffer(1, len, ac.sampleRate);
        const d = ir.getChannelData(0);
        let seed = 12345;
        for (let i = 0; i < len; i++) {
            seed = (seed * 1103515245 + 12345) & 0x7fffffff;
            d[i] = ((seed / 0x7fffffff) * 2 - 1) * Math.pow(1 - i / len, 3);
        }
        const conv = ac.createConvolver();
        conv.buffer = ir;
        const dry = ac.createGain(), wet = ac.createGain(), input = ac.createGain();
        dry.gain.value = 0.7; wet.gain.value = 0.35;
        input.connect(dry); input.connect(conv); conv.connect(wet);
        dry.connect(dest); wet.connect(dest);
        return input;
    }

    // Two seconds of white noise, made once per audio context (fixed seed).
    const noiseBuffers = new WeakMap();
    function noiseBuffer(ac) {
        if (!noiseBuffers.has(ac)) {
            const buf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
            const d = buf.getChannelData(0);
            let seed = 987654;
            for (let i = 0; i < d.length; i++) {
                seed = (seed * 1103515245 + 12345) & 0x7fffffff;
                d[i] = (seed / 0x7fffffff) * 2 - 1;
            }
            noiseBuffers.set(ac, buf);
        }
        return noiseBuffers.get(ac);
    }

    // Filtered noise: traffic, wind, hi-hats. o = { type, freq, freqMid, q, level,
    // attack, release }. With freqMid the filter sweeps up to it and back (a car
    // passing by, a gust of wind).
    function noise(ac, dest, when, dur, o) {
        const src = ac.createBufferSource();
        src.buffer = noiseBuffer(ac);
        src.loop = true;
        const f = ac.createBiquadFilter();
        f.type = o.type || "lowpass";
        f.Q.value = o.q || 0.7;
        f.frequency.setValueAtTime(o.freq, when);
        if (o.freqMid) {
            f.frequency.linearRampToValueAtTime(o.freqMid, when + dur / 2);
            f.frequency.linearRampToValueAtTime(o.freq, when + dur);
        }
        const g = ac.createGain();
        const att = o.attack ?? 0.01, rel = o.release ?? 0.05;
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(o.level, when + att);
        g.gain.setValueAtTime(o.level, when + Math.max(att, dur - rel));
        g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
        src.connect(f); f.connect(g); g.connect(dest);
        src.start(when, (o.offset || 0) % 1.9);
        src.stop(when + dur + 0.05);
    }

    // A car horn far down the street: two square waves a third apart, muffled.
    function horn(ac, dest, when, f, dur, level) {
        const lp = ac.createBiquadFilter();
        lp.type = "lowpass"; lp.frequency.value = 1300;
        const g = ac.createGain();
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(level, when + 0.02);
        g.gain.setValueAtTime(level, when + dur - 0.04);
        g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
        lp.connect(g); g.connect(dest);
        [f, f * 1.26].forEach(fr => {
            const o = ac.createOscillator();
            o.type = "square"; o.frequency.value = fr;
            o.connect(lp); o.start(when); o.stop(when + dur + 0.05);
        });
    }

    // A distant siren: a sine that rises and falls, fading in and out.
    function siren(ac, dest, when, dur, level) {
        const o = ac.createOscillator();
        o.type = "triangle";
        o.frequency.setValueAtTime(650, when);
        for (let t = 0.6; t < dur; t += 0.6) o.frequency.linearRampToValueAtTime((t / 0.6) % 2 ? 900 : 650, when + t);
        const lp = ac.createBiquadFilter();
        lp.type = "lowpass"; lp.frequency.value = 1500;
        const g = ac.createGain();
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(level, when + dur * 0.45);
        g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
        o.connect(lp); lp.connect(g); g.connect(dest);
        o.start(when); o.stop(when + dur + 0.05);
    }

    // A soft kick drum: a sine that drops quickly in pitch.
    function kick(ac, dest, when, level) {
        const o = ac.createOscillator(), g = ac.createGain();
        o.frequency.setValueAtTime(120, when);
        o.frequency.exponentialRampToValueAtTime(45, when + 0.18);
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(level, when + 0.005);
        g.gain.exponentialRampToValueAtTime(0.0001, when + 0.3);
        o.connect(g); g.connect(dest);
        o.start(when); o.stop(when + 0.35);
    }

    // A ghostly whistle: a sine that slides from f0 to f1 with a slow vibrato.
    function whistle(ac, dest, when, f0, f1, dur, level) {
        const o = ac.createOscillator();
        o.type = "sine";
        o.frequency.setValueAtTime(f0, when);
        o.frequency.setValueAtTime(f0, when + dur * 0.4);
        o.frequency.exponentialRampToValueAtTime(f1, when + dur * 0.7);
        const lfo = ac.createOscillator(), depth = ac.createGain();
        lfo.frequency.value = 5.2; depth.gain.value = f0 * 0.015;
        lfo.connect(depth); depth.connect(o.frequency);
        const g = ac.createGain();
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(level, when + dur * 0.35);
        g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
        o.connect(g); g.connect(dest);
        o.start(when); lfo.start(when);
        o.stop(when + dur + 0.05); lfo.stop(when + dur + 0.05);
    }

    // A deep church-like bell: partials that are not whole multiples, long decay.
    function bell(ac, dest, when, f, level) {
        [[1, 1], [2.0, 0.5], [2.76, 0.4], [5.4, 0.15]].forEach(([m, a]) => {
            const o = ac.createOscillator(), g = ac.createGain();
            o.frequency.value = f * m;
            g.gain.setValueAtTime(0.0001, when);
            g.gain.exponentialRampToValueAtTime(level * a, when + 0.01);
            g.gain.exponentialRampToValueAtTime(0.0001, when + 5.5 / m);
            o.connect(g); g.connect(dest);
            o.start(when); o.stop(when + 5.6 / m);
        });
    }

    // Schedule bar number k of the soundscape for this theme, starting at "when".
    // Returns the bar's length in seconds.
    function musicBar(ac, dest, when, theme, k) {
        const P = PIECES[theme] || PIECES.day;
        const i = k % P.chords.length;
        const chord = P.chords[i].map(hz);
        const beat = P.bar / 4;
        if (theme === "arcade") {
            // a wide, slightly detuned pad
            pad(ac, dest, when, chord.slice(1), P.bar + 0.4, 0.022, 1400);
            // arpeggio: the chord's notes an octave up, in sixteenth notes
            const arp = [0, 1, 2, 3, 2, 1, 2, 3];
            for (let n = 0; n < 16; n++) {
                const f = chord[arp[n % 8]] * (n >= 8 && n % 4 === 3 ? 4 : 2);
                pluck(ac, dest, when + n * beat / 4, f, 0.22, 0.03, "square", 2600);
            }
            // pulsing bass on every eighth note
            for (let n = 0; n < 8; n++) pluck(ac, dest, when + n * beat / 2, chord[0] / 2, 0.24, 0.08, "sawtooth", 500);
            // drum machine: kick on every beat, snare on 2 and 4, hi-hats on the off-beats
            for (let b = 0; b < 4; b++) kick(ac, dest, when + b * beat, 0.12);
            [1, 3].forEach(b => noise(ac, dest, when + b * beat, 0.18, { type: "bandpass", freq: 1600, q: 0.8, level: 0.09 }));
            for (let n = 0; n < 4; n++) noise(ac, dest, when + (n + 0.5) * beat, 0.05, { type: "bandpass", freq: 6500, q: 1.2, level: 0.04 });
        } else if (theme === "city") {
            // the street: a steady traffic rumble and the murmur of a crowd
            noise(ac, dest, when, P.bar + 0.8, { freq: 300, level: 0.16, attack: 0.5, release: 0.6, offset: k * 0.37 });
            noise(ac, dest, when, P.bar + 0.8, { type: "bandpass", freq: 650, q: 0.8, level: 0.045, attack: 0.5, release: 0.6, offset: k * 0.91 });
            // a car passing by most bars (its sound gets brighter, then duller)
            if (rnd(k, 1) < 0.75) {
                const d = 2.4 + 1.5 * rnd(k, 2);
                noise(ac, dest, when + P.bar * rnd(k, 3) * 0.5, d, { type: "bandpass", freq: 220, freqMid: 900, q: 1.3, level: 0.14, attack: d / 2, release: d / 2, offset: k * 0.13 });
            }
            // a horn now and then, and a siren far away every fifth bar
            if (rnd(k, 4) < 0.35) {
                const t = when + P.bar * (0.2 + 0.6 * rnd(k, 5)), f = 360 + 120 * rnd(k, 6);
                horn(ac, dest, t, f, 0.16, 0.012);
                horn(ac, dest, t + 0.24, f, 0.32, 0.012);
            }
            if (k % 5 === 3) siren(ac, dest, when + 0.3, 4.2, 0.012);
            // lo-fi beat: kick on 1 and 3, a soft snare on 2 and 4, hi-hats on every half beat
            [0, 2].forEach(b => kick(ac, dest, when + b * beat, 0.05));
            [1, 3].forEach(b => noise(ac, dest, when + b * beat, 0.14, { type: "bandpass", freq: 1800, q: 0.9, level: 0.035 }));
            for (let h = 0; h < 8; h++) noise(ac, dest, when + h * beat / 2 + (h % 2 ? 0.03 : 0), 0.04, { type: "bandpass", freq: 6000, q: 1.2, level: h % 2 ? 0.012 : 0.02 });
            // mellow electric-piano chord and a soft bass
            pluck(ac, dest, when, hz(P.bass[i]), 2.4, 0.09, "sine", 400);
            chord.slice(1).forEach((f, n) => pluck(ac, dest, when + 0.02 * n, f, 2.2, 0.03, "triangle", 1200));
            chord.slice(2).forEach((f, n) => pluck(ac, dest, when + 2.5 * beat + 0.02 * n, f, 1.2, 0.014, "triangle", 1200));
        } else if (theme === "library") {
            // a low drone and a dark, slowly breathing choir-like pad
            pad(ac, dest, when, [hz(38), hz(45)], P.bar, 0.035, 260);
            pad(ac, dest, when, chord.slice(1), P.bar, 0.013, 650);
            // wind howling through the shelves
            noise(ac, dest, when, P.bar + 1.0, { type: "bandpass", freq: 380, freqMid: 900 + 500 * rnd(k, 1), q: 4, level: 0.03, attack: 2.0, release: 2.5, offset: k * 0.71 });
            // a ghostly whistle that bends down a half step
            const [w0, w1] = P.whistle[i];
            whistle(ac, dest, when + 0.8, hz(w0), hz(w1), 4.2, 0.012);
            // a deep bell every second bar
            if (i % 2 === 0) bell(ac, dest, when, hz(50), 0.05);
            // magic sparkles: a few high celesta notes from the chord at random times
            for (let n = 0; n < 5; n++) {
                const f = chord[1 + Math.floor(rnd(k, 10 + n) * 3)] * (rnd(k, 20 + n) < 0.5 ? 4 : 8);
                pluck(ac, dest, when + P.bar * rnd(k, 30 + n), f, 1.4, 0.012, "sine", 8000);
            }
        } else {
            // day: warm pad, a slow bell melody (0 = rest)
            pad(ac, dest, when, chord, P.bar, 0.03, 1000);
            P.melody[i].forEach((m, n) => { if (m) pluck(ac, dest, when + n * beat, hz(m), 2.4, 0.03, "sine", 3000); });
        }
        return P.bar;
    }

    // A gain node for one stretch of music: it fades in, and fadeOut() lets the
    // previous soundscape die away when the theme changes (a short crossfade).
    function musicSegment(ac, when) {
        const g = ac.createGain();
        g.gain.setValueAtTime(0.0001, when);
        g.gain.exponentialRampToValueAtTime(1, when + 0.8);
        return g;
    }
    function fadeOut(g, when) {
        g.gain.cancelScheduledValues(when);
        g.gain.setValueAtTime(g.gain.value || 1, when);
        g.gain.setTargetAtTime(0, when, 0.35);
    }

    // The sound effects. args holds the note frequencies for the bars involved.
    const effects = {
        compare(ac, dest, when, a) {
            blip(ac, dest, when,        a.fi, 0.12, "sine", 0.16);
            blip(ac, dest, when + 0.06, a.fj, 0.12, "sine", 0.16);
        },
        swap(ac, dest, when, a) {
            glide(ac, dest, when, a.fi, a.fj, 0.26, 0.12);
            glide(ac, dest, when, a.fj, a.fi, 0.26, 0.12);
        },
        sorted(ac, dest, when, a) {
            blip(ac, dest, when, a.fi * 2, 0.10, "sine", 0.06);
        },
        pivot(ac, dest, when, a) {
            blip(ac, dest, when, a.fi / 2, 0.30, "triangle", 0.14);
        },
        move(ac, dest, when, a) {
            blip(ac, dest, when, a.fi, 0.16, "triangle", 0.12);
        },
        split(ac, dest, when) {
            glide(ac, dest, when, 330, 494, 0.22, 0.05);
        },
        right(ac, dest, when) {
            blip(ac, dest, when, 784.0, 0.18, "sine", 0.15);
            blip(ac, dest, when + 0.1, 1046.5, 0.3, "sine", 0.15);
        },
        wrong(ac, dest, when) {
            blip(ac, dest, when, 155.6, 0.35, "square", 0.05);
        },
        done(ac, dest, when) {
            [523.25, 659.25, 783.99, 1046.50].forEach((f, k) =>
                blip(ac, dest, when + 0.09 * k, f, 0.45, "sine", 0.13));
        }
    };

    // Shortest gap between two sounds of the same kind, so very fast playback
    // does not turn into noise.
    const MIN_GAP = { compare: 0.045, swap: 0.06, sorted: 0.03, pivot: 0.1, move: 0.04, split: 0.08, right: 0, wrong: 0, done: 0 };

    // ------------------------------------------------------------ live sound

    // Create the AudioContext on the first user gesture (browser rule).
    function unlock() {
        if (logClock) return;                 // recording the demo video: no live sound
        if (!ctx) {
            const AC = window.AudioContext || window.webkitAudioContext;
            if (!AC) return;                  // very old browser: stay silent
            ctx = new AC();
            master = ctx.createGain();
            master.gain.value = settings.volume;
            master.connect(ctx.destination);
        }
        if (ctx.state === "suspended") ctx.resume();
        if (settings.music) startMusic();
    }

    // Play (or log) one effect now.
    function play(kind, args) {
        if (!settings.sound) return;
        if (logClock) {
            const t = logClock();
            if (t - (lastPlayed[kind] ?? -1) < MIN_GAP[kind]) return;
            lastPlayed[kind] = t;
            log.push({ t, kind, args });
            return;
        }
        if (!ctx || ctx.state !== "running") return;
        const now = ctx.currentTime;
        if (now - (lastPlayed[kind] ?? -1) < MIN_GAP[kind]) return;
        lastPlayed[kind] = now;
        effects[kind](ctx, master, now + 0.005, args || {});
    }

    // Called by the animator when a step starts: choose the sound for that step.
    function onStep(step, animator) {
        const a = animator.slots, max = animator.maxValue;
        switch (step.type) {
            case "compare":
            case "swap": {
                const r = animator.rows[step.row || 0];
                play(step.type, { fi: noteFor(r[step.i].value, max), fj: noteFor(r[step.j].value, max) });
                break;
            }
            case "sorted":
            case "pivot":
                play(step.type, { fi: noteFor(a[step.i].value, max) });
                break;
            case "split":
                play("split", {});
                break;
            case "move":
                play("move", { fi: noteFor(animator.rows[step.level][step.from].value, max) });
                break;
            case "done":
                play("done", {});
                break;
        }
    }

    // Quiz mode: chime for a right answer, buzz for a wrong one.
    function quizSound(right) {
        play(right ? "right" : "wrong", {});
    }

    // Start a new stretch of music now, for the current theme.
    function beginSegment() {
        if (!musicReverb) musicReverb = reverbBus(ctx, master);
        if (musicSeg) fadeOut(musicSeg, ctx.currentTime);
        musicSeg = musicSegment(ctx, ctx.currentTime);
        musicSeg.connect(musicReverb);
        musicNext = ctx.currentTime + 0.05;
        musicBarIndex = 0;
    }

    // Background music: schedule the next bar of the theme's soundscape a little ahead of time.
    function startMusic() {
        if (logClock) { log.push({ t: logClock(), kind: "music-on" }); return; }
        if (!ctx || musicTimer) return;
        beginSegment();
        musicTimer = setInterval(() => {
            // a hidden browser tab runs timers less often; if we fell behind,
            // carry on from now instead of playing all the missed bars at once
            if (musicNext < ctx.currentTime) musicNext = ctx.currentTime + 0.05;
            while (musicNext < ctx.currentTime + 0.6) {
                musicNext += musicBar(ctx, musicSeg, musicNext, musicTheme, musicBarIndex++);
            }
        }, 200);
    }

    // The background changed: crossfade to that theme's soundscape straight away.
    function setMusicTheme(theme) {
        if (theme === musicTheme) return;
        musicTheme = theme;
        musicBarIndex = 0;
        if (logClock) { log.push({ t: logClock(), kind: "music-theme", theme }); return; }
        if (musicTimer) beginSegment();
    }

    function stopMusic() {
        if (logClock) { log.push({ t: logClock(), kind: "music-off" }); return; }
        clearInterval(musicTimer);
        musicTimer = null;
        if (musicSeg) { fadeOut(musicSeg, ctx.currentTime); musicSeg = null; }
    }

    // ------------------------------------------------------------ settings

    function setSound(on) { settings.sound = on; }

    function setMusic(on) {
        if (settings.music === on) return;
        settings.music = on;
        if (on) { unlock(); startMusic(); } else stopMusic();
    }

    function setVolume(v) {
        settings.volume = v;
        if (master) master.gain.setTargetAtTime(v, ctx.currentTime, 0.05);
    }

    // ------------------------------------------------------------ demo video

    // Start writing sounds to the log; clockFn() returns the video time in seconds.
    function startLog(clockFn) {
        logClock = clockFn;
        log.length = 0;
        for (const k in lastPlayed) delete lastPlayed[k];
        log.push({ t: clockFn(), kind: "music-theme", theme: musicTheme });
        if (settings.music) log.push({ t: clockFn(), kind: "music-on" });
    }

    // Render the logged sounds into a mono 16-bit sound track (base64), using the
    // same effect functions as the live sound.
    async function renderOffline(seconds, sampleRate) {
        const ac = new OfflineAudioContext(1, Math.ceil(seconds * sampleRate), sampleRate);
        const out = ac.createGain();
        out.gain.value = settings.volume;
        out.connect(ac.destination);
        const bus = reverbBus(ac, out);
        // music: one stretch per (music on, theme) span, crossfaded like the live sound
        let on = false, theme = "day", from = 0;
        const stretch = to => {
            if (!on || to - from < 0.2) return;
            const g = musicSegment(ac, from);
            g.connect(bus);
            for (let t = from, k = 0; t < to; ) t += musicBar(ac, g, t, theme, k++);
            fadeOut(g, to);
        };
        log.forEach(e => {
            if (e.kind === "music-on" || e.kind === "music-off" || e.kind === "music-theme") {
                const t = Math.min(e.t, seconds - 1);
                stretch(t);
                if (e.kind === "music-on") on = true;
                if (e.kind === "music-off") on = false;
                if (e.kind === "music-theme") theme = e.theme;
                from = t;
            } else if (e.t < seconds) effects[e.kind](ac, out, e.t, e.args || {});
        });
        stretch(seconds - 1);
        const buffer = await ac.startRendering();
        const data = buffer.getChannelData(0);
        const pcm = new Int16Array(data.length);
        for (let i = 0; i < data.length; i++) pcm[i] = Math.max(-1, Math.min(1, data[i])) * 32767;
        const bytes = new Uint8Array(pcm.buffer);
        let bin = "";
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        return btoa(bin);
    }

    return { unlock, onStep, quizSound, setSound, setMusic, setMusicTheme, setVolume, settings, noteFor, startLog, renderOffline, log };
})();
