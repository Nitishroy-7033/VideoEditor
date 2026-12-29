// Builds the helper of the record view, electron/bin/capture.exe, with the compiler of the .NET SDK. It runs on the .NET that every Windows 10 and 11 has.
// Run: npm run build:capture. Only needed after a change in electron/capture.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const [, version, folder] = execFileSync('dotnet', ['--list-sdks'], { encoding: 'utf8' }).trim().split(/\r?\n/).at(-1).match(/^(\S+) \[(.+)\]$/);
const net = join(process.env.WINDIR, 'Microsoft.NET', 'Framework64', 'v4.0.30319');
mkdirSync(join(ROOT, 'electron/bin'), { recursive: true });
const from = join(ROOT, 'electron/capture');
execFileSync('dotnet', [join(folder, version, 'Roslyn', 'bincore', 'csc.dll'), '-nologo', '-noconfig', '-nostdlib', '-unsafe', '-optimize', '-deterministic', '-platform:x64', '-target:exe', '-langversion:latest', '-nowarn:CS0649',
  ...['mscorlib', 'System', 'System.Core'].map((x) => `-r:${join(net, `${x}.dll`)}`), `-out:${join(ROOT, 'electron/bin/capture.exe')}`, ...readdirSync(from).filter((f) => f.endsWith('.cs')).map((f) => join(from, f))], { stdio: 'inherit' });
console.log('electron/bin/capture.exe is built');
