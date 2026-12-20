// Creates server/.env with fresh secrets. Never overwrites an existing file.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const path = (name) => fileURLToPath(new URL(`../server/${name}`, import.meta.url));

if (existsSync(path('.env'))) {
  process.stdout.write('server/.env already exists, so it was left unchanged.\n');
} else {
  const secret = () => randomBytes(48).toString('base64url');
  const content = readFileSync(path('.env.example'), 'utf8').replace(
    /^(JWT_\w+_SECRET)=$/gm,
    (_line, name) => `${name}=${secret()}`,
  );
  writeFileSync(path('.env'), content, { mode: 0o600 });
  process.stdout.write('Created server/.env\n');
}
