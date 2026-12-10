/** Puts the text recognition (receipts) in public/ocr, so the app serves it itself and no photo or request leaves it. */
import { copyFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const from = (pkg) => dirname(require.resolve(`${pkg}/package.json`));
const out = join(dirname(fileURLToPath(import.meta.url)), "..", "public", "ocr");
mkdirSync(out, { recursive: true });

const files = [
  [join(from("tesseract.js"), "dist"), "worker.min.js"],
  // The two builds of the engine the worker chooses between: with and without SIMD.
  [from("tesseract.js-core"), "tesseract-core-simd-lstm.wasm.js"],
  [from("tesseract.js-core"), "tesseract-core-lstm.wasm.js"],
  [join(from("@tesseract.js-data/nld"), "4.0.0_best_int"), "nld.traineddata.gz"],
];
for (const [dir, name] of files) copyFileSync(join(dir, name), join(out, name));
