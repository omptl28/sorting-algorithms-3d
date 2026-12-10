// quiz.js — quiz mode (Q key): predict the next move before it happens.
//
// Before each compare step, the animator asks gate(); if quiz mode is on and
// that step has not been asked yet, playback holds and a question appears over
// the 3D view, for example "Compare a[2] = 9 and a[3] = 1. Will they swap?".
// The question and its answer come from Sorts.quizQuestion(), which reads the
// same numbers the animation shows, so the right answer always matches what
// the sort does next. After an answer the step plays and the score updates.
//
// Answers can be clicked or given with the Y (first option) and N (second option) keys.

"use strict";

const Quiz = (function () {

    let pending = null;          // { animator, index, q } while a question is waiting
    let asked = new Map();       // step index -> true / false (answered right?)
    let correct = 0, total = 0;
    let feedback = null;         // { text, right } after an answer

    // Called by the animator before a step starts. Returns true to hold playback.
    function gate(an, step, index) {
        if (!state.quiz || step.type !== "compare" || asked.has(index)) return false;
        if (pending && pending.index === index) return true;
        const values = an.rows[step.row || 0].map(b => b ? b.value : null);   // merge sort compares in a front row
        const q = Sorts.quizQuestion(an.algorithm, step, values);
        if (!q) return false;
        pending = { animator: an, index, q };
        feedback = null;
        show();
        return true;
    }

    // The user chose option 0 or 1.
    function answer(choice) {
        if (!pending) return;
        const right = choice === pending.q.answer;
        asked.set(pending.index, right);
        total++;
        if (right) correct++;
        feedback = { right, text: (right ? "Correct! " : "Not quite. ") + pending.q.explain };
        SortAudio.quizSound(right);
        const an = pending.animator;
        pending = null;
        an.release();
        show();
    }

    // Drop a waiting question (step back, quiz turned off). hide = also hide the box.
    function cancel(hide) {
        if (pending) pending.animator.waiting = false;
        pending = null;
        feedback = null;
        if (hide) document.getElementById("quiz").hidden = true;
        else show();
    }

    // New array, new algorithm or restart: forget the questions and the score.
    function reset() {
        pending = null;
        asked = new Map();
        correct = total = 0;
        feedback = null;
        show();
    }

    // Draw the quiz box: the question with two buttons, or the last answer's feedback.
    function show() {
        const box = document.getElementById("quiz");
        if (!box) return;
        box.hidden = !state.quiz;
        if (!state.quiz) return;
        const q = pending ? pending.q : null;
        document.getElementById("quiz-question").textContent = q ? q.question
            : feedback ? feedback.text : "Quiz mode: press Play. Before each compare you predict what happens next.";
        document.getElementById("quiz-question").className = feedback && !q ? (feedback.right ? "right" : "wrong") : "";
        ["quiz-a", "quiz-b"].forEach((id, k) => {
            const b = document.getElementById(id);
            b.hidden = !q;
            if (q) b.textContent = (k === 0 ? "Y: " : "N: ") + q.options[k];
        });
        document.getElementById("quiz-score").textContent = `Score ${correct} / ${total}`;
    }

    return { gate, answer, cancel, reset, show,
             get waiting() { return !!pending; },
             get score() { return { correct, total }; } };
})();
