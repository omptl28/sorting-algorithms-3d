// picking.js — click a bar to select it (advanced feature: picking).
//
// How it works (colour-ID picking):
//   1. Draw every bar again into an OFF-SCREEN framebuffer, each in a flat,
//      unique colour made from its pick code (red = low byte, green = high
//      byte; 0 means "no bar"). main.js gives every bar in every race lane,
//      and in each of merge sort's rows, its own code.
//   2. Read back the one pixel under the mouse with gl.readPixels().
//   3. Turn its colour back into the pick code.
// The off-screen image is never shown, so the user only sees the normal scene.
// It is drawn with the same model-view and projection matrices as the visible
// frame, so it lines up exactly, even while bars are moving along their swap curves.
//
// The keyboard backup from our GA1 plan (Shift + arrow keys) uses selectRelative().

"use strict";

const Picking = (function () {

    let pickProgram = null;
    let loc = {};
    let fbo = null, colorRb = null, depthRb = null;
    let fbWidth = 0, fbHeight = 0;

    // Compile the picking shaders (index.html) and look up their uniforms.
    function init(gl) {
        pickProgram = initShaders(gl, "pick-vertex-shader", "pick-fragment-shader");
        if (pickProgram === -1) { pickProgram = null; return; }
        loc.uModelView  = gl.getUniformLocation(pickProgram, "uModelView");
        loc.uProjection = gl.getUniformLocation(pickProgram, "uProjection");
        loc.uPickColor  = gl.getUniformLocation(pickProgram, "uPickColor");
    }

    // Make (or resize) the off-screen framebuffer: one colour and one depth
    // renderbuffer, the same size as the canvas.
    function ensureFramebuffer(gl, w, h) {
        if (fbo && w === fbWidth && h === fbHeight) return;
        if (!fbo) {
            fbo = gl.createFramebuffer();
            colorRb = gl.createRenderbuffer();
            depthRb = gl.createRenderbuffer();
        }
        gl.bindRenderbuffer(gl.RENDERBUFFER, colorRb);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, w, h);
        gl.bindRenderbuffer(gl.RENDERBUFFER, depthRb);
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, colorRb);
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthRb);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.bindRenderbuffer(gl.RENDERBUFFER, null);
        fbWidth = w;
        fbHeight = h;
    }

    // Find the bar under canvas pixel (px, py), measured in CSS pixels from the
    // top-left corner. bars is a list of { code, modelView } (code from 1 to
    // 65535) and mesh is the box VAO. Returns the code, or 0 if the click missed
    // every bar.
    function pickAt(gl, px, py, bars, projection, mesh, mainProgram) {
        if (!pickProgram) return 0;
        const canvas = gl.canvas;
        ensureFramebuffer(gl, canvas.width, canvas.height);

        gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.disable(gl.BLEND);                // ID colours must not be mixed
        gl.enable(gl.DEPTH_TEST);            // the nearest bar wins
        gl.depthMask(true);

        gl.useProgram(pickProgram);
        gl.uniformMatrix4fv(loc.uProjection, false, flatten(projection));
        gl.bindVertexArray(mesh.vao);
        bars.forEach(b => {
            gl.uniformMatrix4fv(loc.uModelView, false, flatten(b.modelView));
            gl.uniform4f(loc.uPickColor, (b.code % 256) / 255, Math.floor(b.code / 256) / 255, 0, 1);
            gl.drawElements(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0);
        });
        gl.bindVertexArray(null);

        // CSS pixels -> framebuffer pixels (Retina screens have more), and flip y:
        // WebGL counts rows from the bottom, the mouse from the top.
        const scaleX = canvas.width / canvas.clientWidth;
        const scaleY = canvas.height / canvas.clientHeight;
        const x = Math.floor(px * scaleX);
        const y = canvas.height - 1 - Math.floor(py * scaleY);
        const pixel = new Uint8Array(4);
        gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);

        // back to the normal on-screen drawing state
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.useProgram(mainProgram);
        return pixel[3] === 0 ? 0 : pixel[0] + 256 * pixel[1];
    }

    return { init, pickAt };
})();
