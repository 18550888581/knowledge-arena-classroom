import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';

export function parseArgs(argv = process.argv.slice(2)) {
  const flags = {};
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const [k, v] = a.slice(2).split('=');
      flags[k] = v ?? true;
    } else rest.push(a);
  }
  return { flags, rest };
}

export async function confirm(question, assumeYes) {
  if (assumeYes) return true;
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ans = (await rl.question(`${question} [y/N] `)).trim().toLowerCase();
  rl.close();
  return ans === 'y' || ans === 'yes';
}

export const stamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');

export function ensureDir(d) {
  fs.mkdirSync(d, { recursive: true });
  return d;
}

export const rel = (p) => path.relative(process.cwd(), p) || p;
