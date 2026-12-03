// Loads the vendored OpenCV.js build in Node and resolves when the Wasm runtime is ready.
const path = require('path');
module.exports = async function loadOpenCV() {
  let cv = require(path.join(__dirname, '../../vendor/opencv/opencv.js'));
  if (cv instanceof Promise) cv = await cv;
  else if (!cv.Mat) await new Promise(r => (cv.onRuntimeInitialized = r));
  return cv;
};
