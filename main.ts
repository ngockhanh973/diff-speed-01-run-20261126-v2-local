// The driver for this entry: it reads every case, answers each case on
// its own with run() from solve.js, and writes the answers in order.
//
// It keeps the baseline driver's outward behaviour: the input and output
// directories come from MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR (falling
// back to /input and /output), V8's incremental marking is switched off
// before solve.js is loaded, and answers.json holds the JSON of the
// answers array. The solver is resolved from this file's own directory,
// never from the working directory, so the program works from any cwd.

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setFlagsFromString } from "node:v8";

setFlagsFromString("--no-incremental-marking");

const { run } = (await import(new URL("./solve.js", import.meta.url).href)) as {
  run: (input: unknown) => unknown;
};

const inputDir = process.env.MAKEFUN_INPUT_DIR ?? "/input";
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

const cases = JSON.parse(readFileSync(join(inputDir, "cases.json"), "utf8")) as {
  id: string;
  input: unknown;
}[];

const answers: unknown[] = [];
for (const item of cases) answers.push(run(item.input));
writeFileSync(join(outputDir, "answers.json"), JSON.stringify(answers));
