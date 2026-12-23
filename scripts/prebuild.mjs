// `expo prebuild` that keeps ios/ci_scripts/ (Xcode Cloud, committed): Expo deletes the whole ios/ folder before
// generating it again, even without `--clean`. Arguments are passed on to Expo:
//
//   npm run native:prebuild -- -p ios
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const scripts = join(root, 'ios', 'ci_scripts');
const run = (command, args) => spawnSync(command, args, { cwd: root, stdio: 'inherit' }).status ?? 1;

// Already deleted by a plain `expo prebuild`: take the committed ones.
if (!existsSync(scripts) && run('git', ['checkout', '--', 'ios/ci_scripts']) !== 0) process.exit(1);

// A copy rather than a git checkout afterwards, so uncommitted edits survive too.
const backup = mkdtempSync(join(tmpdir(), 'beacon-ci-scripts-'));
cpSync(scripts, backup, { recursive: true });

process.on('SIGINT', () => {}); // Ctrl+C stops Expo, but the scripts are still put back.
const status = run(process.execPath, [join(root, 'node_modules', 'expo', 'bin', 'cli'), 'prebuild', ...process.argv.slice(2)]);

cpSync(backup, scripts, { recursive: true });
rmSync(backup, { recursive: true });
process.exit(status);
