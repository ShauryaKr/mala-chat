// Sets up the admin gate. Run it in your own terminal, from the project's main folder:
//   node scripts/make-admin-hash.mjs
// You type the username and password here. They go straight to Supabase as secrets
// and are never saved in a file or shown on the screen.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { fileURLToPath } from 'node:url';

import { hashPassword } from '../supabase/functions/admin-gate/gate.mjs';

if (!process.stdin.isTTY) {
  console.error('Run this in a normal terminal window.');
  process.exit(1);
}

async function ask(question) {
  const lines = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await lines.question(question);
  lines.close();
  return answer.trim();
}

function askHidden(question) {
  return new Promise((resolve) => {
    process.stdout.write(question);
    const input = process.stdin;
    input.setRawMode(true);
    input.resume();
    input.setEncoding('utf8');
    let text = '';
    const onData = (chunk) => {
      for (const key of chunk) {
        if (key === '\r' || key === '\n') {
          input.setRawMode(false);
          input.pause();
          input.off('data', onData);
          process.stdout.write('\n');
          return resolve(text);
        }
        if (key === '\u0003') process.exit(130);
        if (key === '\u007f' || key === '\b') text = text.slice(0, -1);
        else text += key;
      }
    };
    input.on('data', onData);
  });
}

const username = await ask('Admin username (letters and numbers, at least 4): ');
if (!/^[A-Za-z0-9._-]{4,}$/.test(username)) {
  console.error('Use at least 4 letters or numbers. Nothing was saved.');
  process.exit(1);
}
const password = await askHidden('Admin password (at least 12 characters, you will not see it): ');
if (password.length < 12) {
  console.error('That password is too short. Nothing was saved.');
  process.exit(1);
}
if (password !== (await askHidden('Type the password again: '))) {
  console.error('The two passwords did not match. Nothing was saved.');
  process.exit(1);
}

console.log('Scrambling the password...');
const secrets = {
  ADMIN_USERNAME: username,
  ADMIN_PASSWORD_HASH: await hashPassword(password),
  ADMIN_TOKEN_SECRET: randomBytes(32).toString('hex'),
};

if ((await ask('Send these to Supabase now? (y/n): ')).toLowerCase() !== 'y') {
  console.log('Nothing was sent or saved.');
  process.exit(0);
}
const root = fileURLToPath(new URL('..', import.meta.url));
const run = spawnSync(
  'npx',
  ['supabase', 'secrets', 'set', ...Object.entries(secrets).map(([name, value]) => `${name}=${value}`)],
  { cwd: root, stdio: 'inherit' },
);
console.log(run.status === 0 ? 'Done. The admin gate is ready once the function is deployed.' : 'Supabase did not accept it. Nothing was changed.');
process.exit(run.status ?? 1);
