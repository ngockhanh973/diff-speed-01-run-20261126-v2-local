// The driver for this entry: it reads every case, answers each one on
// its own with run() from solve.js, and writes the answers in order.
//
// It keeps the baseline driver's outward behaviour: the input and output
// directories come from MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR (falling
// back to /input and /output), V8's incremental marking is switched off
// before solve.js is loaded, and answers.json is the JSON of the answers
// array. The solver is resolved from this file's own directory, never
// from the working directory, so the program works from any cwd.

import { readFileSync as read, writeFileSync as write } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { setFlagsFromString } from "node:v8";

setFlagsFromString("--no-incremental-marking");

const here = dirname(fileURLToPath(import.meta.url));
const solver = (await import(pathToFileURL(join(here, "solve.js")).href)) as {
  run: (input: unknown) => unknown;
};

const inDir = process.env.MAKEFUN_INPUT_DIR ?? "/input";
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

const cases = JSON.parse(read(join(inDir, "cases.json"), "utf8")) as {
  id: string;
  input: unknown;
}[];
const answers = cases.map((c) => solver.run(c.input));
// Only the answers file itself is written, in place; the output
// directory is never removed or recreated, so a read-only /bot or a
// pre-created /output both work.
write(join(outDir, "answers.json"), JSON.stringify(answers));
