
/**
 * Seeds the Bark catalog into memory only — BARKS is a static constant in
 * `src/lib/bark-engine.ts`, so there is nothing to persist. This script exists
 * to validate the catalog (every topic populated, no duplicates) and to satisfy
 * the documented `npm run seed:barks` step without a no-op lie.
 */
import { BARKS } from "../src/lib/bark-engine";

function main(): void {
  const topics = Object.keys(BARKS) as (keyof typeof BARKS)[];
  let total = 0;
  const problems: string[] = [];

  for (const topic of topics) {
    const quips = BARKS[topic];
    total += quips.length;
    if (quips.length === 0) {
      problems.push(`${topic}: no quips`);
    }
    if (new Set(quips).size !== quips.length) {
      problems.push(`${topic}: duplicate quips`);
    }
  }

  if (problems.length > 0) {
    console.error("Bark catalog problems:");
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exitCode = 1;
    return;
  }

  console.log(`Bark catalog OK: ${total} quips across ${topics.length} topics.`);
}

main();
