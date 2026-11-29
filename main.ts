// main.ts — the program that hands SUNSCAR in. It copies the game and its screenshots, which sit
// beside this file, into the output folder the grader reads, then writes dossier.json there with
// make.fun's library. Node 22, the standard library only: nothing to install, nothing to build.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//
// Outside the grader, MAKEFUN_OUTPUT_DIR stands in for /output.
import { copyFile, mkdir, readdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = dirname(fileURLToPath(import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

/**
 * The scorer's limits, so a run here refuses exactly what the site would: 160 KiB of source text,
 * four screenshots of at most 256 KiB, and a game of at most 993 entries and 48 MiB.
 */
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

/** Copy one directory of plain files to another, keeping the shape. */
async function copyTree(from: string, to: string): Promise<void> {
  await mkdir(to, { recursive: true });
  for (const entry of await readdir(from, { withFileTypes: true })) {
    const source = join(from, entry.name);
    const target = join(to, entry.name);
    if (entry.isDirectory()) await copyTree(source, target);
    else if (entry.isFile()) await copyFile(source, target);
    else throw new Error(`${source}: a link or special file, which an entry may not hold`);
  }
}

await mkdir(out, { recursive: true });
await copyTree(join(here, 'game'), join(out, 'game'));
await copyTree(join(here, 'screenshots'), join(out, 'screenshots'));

try {
  await writeFile(join(out, 'dossier.json'), buildDossier(out, caps));
} catch (error) {
  if (!(error instanceof DossierError)) throw error;
  // The site keeps its own grade to itself, so a run here is where a refused entry is read.
  console.error(`main.ts: no dossier.json written; the entry was refused at ${error.limit ?? 'its files'}: ${error.message}`);
  process.exitCode = 1;
}

if (process.exitCode !== 1) {
  const shots = (await readdir(join(out, 'screenshots'))).filter((name) => !name.startsWith('.'));
  console.log(`main.ts: SUNSCAR handed in at ${out} — ${shots.length} screenshots, dossier.json written`);
}
