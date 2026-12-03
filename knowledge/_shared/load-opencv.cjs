// Loads the vendored OpenCV.js build in Node and resolves when the Wasm runtime is ready.
// GOTCHA (found while running these examples): the Emscripten Module object is a *thenable* (has .then).
// Returning it from an async function makes the Promise machinery call .then() recursively and hang forever.
// Fix: wait for readiness, then remove `then` before returning the module.
const path = require('path');
module.exports = async function loadOpenCV() {
  let cv = require(path.join(__dirname, '../../vendor/opencv-4.12.0/opencv.js'));
  if (cv instanceof Promise) cv = await cv;
  else if (!cv.Mat) await new Promise(r => (cv.onRuntimeInitialized = r));
  if (typeof cv.then === 'function') delete cv.then;
  return cv;
};
