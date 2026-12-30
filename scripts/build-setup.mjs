// Builds the window of the installer into dist-setup: its page (src/features/setup) and the small Windows program around it (build/setup/host).
// Run: npm run build:setup. `npm run dist:win` does it by itself. The compiler is the one of the .NET SDK, the program runs on the .NET that every Windows 10 and 11 has.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = join(ROOT, 'dist-setup');
const HOST = join(ROOT, 'build/setup/host');
const VIEW = join(ROOT, 'build/setup/webview2');
process.chdir(ROOT); // the paths in vite.setup.config.ts start here
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
await build({ configFile: join(ROOT, 'vite.setup.config.ts'), logLevel: 'warn' });

const [, version, folder] = execFileSync('dotnet', ['--list-sdks'], { encoding: 'utf8' }).trim().split(/\r?\n/).at(-1).match(/^(\S+) \[(.+)\]$/);
const net = join(process.env.WINDIR, 'Microsoft.NET', 'Framework64', 'v4.0.30319');
const dlls = readdirSync(VIEW).filter((f) => f.endsWith('.dll'));
execFileSync('dotnet', [join(folder, version, 'Roslyn', 'bincore', 'csc.dll'), '-nologo', '-noconfig', '-nostdlib', '-optimize', '-deterministic', '-platform:x64', '-target:winexe', '-langversion:latest',
  ...['mscorlib', 'System', 'System.Core', 'System.Drawing', 'System.Windows.Forms', 'System.Web.Extensions', 'System.Runtime'].map((x) => `-r:${join(net, `${x}.dll`)}`),
  ...dlls.filter((f) => f.startsWith('Microsoft')).map((f) => `-r:${join(VIEW, f)}`),
  `-win32icon:${join(ROOT, 'build/icon.ico')}`, `-win32manifest:${join(HOST, 'app.manifest')}`, `-out:${join(OUT, 'OneClickSetup.exe')}`,
  ...readdirSync(HOST).filter((f) => f.endsWith('.cs')).map((f) => join(HOST, f))], { stdio: 'inherit' });
for (const f of dlls) copyFileSync(join(VIEW, f), join(OUT, f));
writeFileSync(join(OUT, 'OneClickSetup.exe.config'), `<?xml version="1.0" encoding="utf-8"?>
<configuration>
  <startup><supportedRuntime version="v4.0" sku=".NETFramework,Version=v4.7.2" /></startup>
  <System.Windows.Forms.ApplicationConfigurationSection><add key="DpiAwareness" value="PerMonitorV2" /></System.Windows.Forms.ApplicationConfigurationSection>
</configuration>
`);
console.log('dist-setup is built');
