/**
 * c38: installs the packed app on a Windows runner and uses it as a person would: the first start, a video, an
 * update, the uninstall, and the portable copy. Leaves screenshots and the app's log in <out>.
 *
 *   node c38-smoke.mjs <setup.exe> <portable.zip> <clip.mkv> <folder with the next release> <next version> <out>
 */
import { execFileSync, spawn } from 'node:child_process';
import {
  createReadStream,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { basename, join, resolve } from 'node:path';

const [setup, portable, clip, next, nextVersion, out] = process.argv
  .slice(2)
  .map((arg, i) => (i === 4 ? arg : resolve(arg)));
const { LOCALAPPDATA, APPDATA, TEMP } = process.env;
const root = join(LOCALAPPDATA, 'c38-desktop');
const data = join(LOCALAPPDATA, 'c38 Desktop');
const PORT = 8123;
const DEBUG = 9222;
mkdirSync(out, { recursive: true });

const failures = [];
function check(what, ok, detail = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${detail && ` (${detail})`}`);
  if (!ok) failures.push(what);
}
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
async function until(what, test, seconds) {
  for (let i = 0; i < seconds * 2; i++) {
    const found = await test();
    if (found) return found;
    await sleep(500);
  }
  check(what, false, `not within ${seconds} s`);
  return null;
}
const powershell = (script) =>
  execFileSync('powershell', ['-NoProfile', '-Command', script], {
    encoding: 'utf8',
  }).trim();
const quit = () => {
  try {
    execFileSync('taskkill', ['/F', '/T', '/IM', 'c38.exe'], {
      stdio: 'ignore',
    });
  } catch {
    // None is running.
  }
};
const logOf = (dir) => {
  const logs = join(dir, 'logs');
  if (!existsSync(logs)) return '';
  return readdirSync(logs)
    .filter((name) => name.endsWith('.log'))
    .map((name) => readFileSync(join(logs, name), 'utf8'))
    .join('\n');
};

/** Held back until the sign-in has been seen without the offer of an update over it. */
let offered = false;

/** The clip and the next release, with the ranges mpv asks for. */
createServer((req, res) => {
  const name = basename(new URL(req.url, 'http://x').pathname);
  const file = req.url.startsWith('/feed/') ? join(next, name) : clip;
  if (!existsSync(file) || (file !== clip && !offered)) return res.writeHead(404).end();
  const { size } = statSync(file);
  const [, from, to] = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '') ?? [];
  const start = Number(from ?? 0);
  const end = to ? Number(to) : size - 1;
  res.writeHead(from ? 206 : 200, {
    'Accept-Ranges': 'bytes',
    'Content-Length': end - start + 1,
    ...(from && { 'Content-Range': `bytes ${start}-${end}/${size}` }),
  });
  if (req.method === 'HEAD') return res.end();
  createReadStream(file, { start, end }).pipe(res);
}).listen(PORT, '127.0.0.1');

function start(exe) {
  spawn(exe, ['--remote-debugging-port', String(DEBUG)], {
    detached: true,
    stdio: 'ignore',
    env: {
      ...process.env,
      AIOSTREAMS_UPDATE_FEED: `http://127.0.0.1:${PORT}/feed/`,
    },
  }).unref();
}

async function page() {
  const target = await until(
    'the page opens',
    async () => {
      try {
        const r = await fetch(`http://127.0.0.1:${DEBUG}/json`);
        return (await r.json()).find((t) => t.type === 'page');
      } catch {
        return null;
      }
    },
    60
  );
  if (!target) return null;
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((done, fail) => {
    socket.onopen = done;
    socket.onerror = fail;
  });
  let last = 0;
  const waiting = new Map();
  socket.onmessage = ({ data }) => {
    const { id, result } = JSON.parse(data);
    waiting.get(id)?.(result);
  };
  const call = (method, params = {}) =>
    new Promise((done) => {
      waiting.set(++last, done);
      socket.send(JSON.stringify({ id: last, method, params }));
    });
  return {
    eval: async (expression) =>
      (
        await call('Runtime.evaluate', {
          expression,
          returnByValue: true,
          awaitPromise: true,
        })
      )?.result?.value,
    async shot(name) {
      const { data } = await call('Page.captureScreenshot');
      writeFileSync(join(out, `${name}.png`), Buffer.from(data, 'base64'));
    },
    close: () => socket.close(),
  };
}

/** The whole screen, video included, which the page's own screenshot leaves out. */
const screen = (name) =>
  powershell(`
    Add-Type -AssemblyName System.Windows.Forms, System.Drawing
    $area = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    $picture = New-Object System.Drawing.Bitmap $area.Width, $area.Height
    [System.Drawing.Graphics]::FromImage($picture).CopyFromScreen($area.Location, [System.Drawing.Point]::Empty, $area.Size)
    $picture.Save('${join(out, `${name}.png`)}')`);

// 1. Install.
execFileSync(setup, ['--silent'], { stdio: 'inherit' });
quit();
const exe = join(root, 'current', 'c38.exe');
check('installed', existsSync(exe), exe);
const shortcuts = powershell(
  `Get-ChildItem '${APPDATA}\\Microsoft\\Windows\\Start Menu' -Recurse -Filter c38.lnk | ForEach-Object FullName`
);
check('Start menu shortcut', !!shortcuts, shortcuts);
const details = powershell(
  `$v = (Get-Item '${exe}').VersionInfo; "$($v.ProductName) | $($v.FileDescription) | $($v.ProductVersion)"`
);
check('named c38', details.startsWith('c38 | c38 |'), details);

// 2. First start: straight to the c38 sign-in, as on Android.
start(exe);
const app = await page();
if (app) {
  await app.shot('1-start');
  const code = await until(
    'the sign-in shows a code',
    () =>
      app.eval(
        `document.querySelector('[data-ui="quick-connect-code"]')?.textContent ?? ''`
      ),
    45
  );
  if (code) check('the sign-in shows a code', true);
  await sleep(6000);
  await app.shot('2-sign-in');
  screen('3-window');
  check(
    'on the c38 server',
    await app.eval(
      `Object.values(localStorage).some((v) => v.includes('https://aio.c38.net'))`
    )
  );

  // 3. A video, under a page that is out of its way.
  await app.eval(`window.aiostreamsApp.send({ type: 'player-load', url: 'http://127.0.0.1:${PORT}/clip.mkv' });
    document.documentElement.style.background = document.body.style.background = 'transparent';
    document.body.style.opacity = 0`);
  await until('the video plays', () => /playing video=h264/.test(logOf(data)), 30);
  await sleep(2000);
  screen('4-video');
  check('the video plays', /playing video=h264/.test(logOf(data)));
  await app.eval(
    `window.aiostreamsApp.send({ type: 'player-stop' }); document.body.style.opacity = ''`
  );

  // 4. An update, found, downloaded and restarted into.
  offered = true;
  await app.eval(
    `window.aiostreamsApp.send({ type: 'update-check', channel: null })`
  );
  const ready = `update downloaded version=${nextVersion}`;
  if (await until('the update downloads', () => logOf(data).includes(ready), 120)) {
    check('the update downloads', true);
    await sleep(1500);
    await app.shot('5-update');
    await app.eval(`window.aiostreamsApp.send({ type: 'update-apply' })`);
    const versionFile = join(root, 'current', 'sq.version');
    const applied = () => {
      try {
        return readFileSync(versionFile, 'utf8').includes(nextVersion);
      } catch {
        return false;
      }
    };
    await until('the update installs', applied, 90);
    check('the update installs', applied());
    const starts = () => logOf(data).match(/starting version=/g)?.length ?? 0;
    await until('the app restarts', () => starts() >= 2, 60);
    check('the app restarts', starts() >= 2, `${starts()} starts`);
  }
  app.close();
}
await sleep(3000);
quit();
await sleep(1000);
const log = logOf(data);
writeFileSync(join(out, 'app.log'), log);
check('mpv starts', log.includes('mpv started'));
check('no panic', !log.includes('panicked'));
check('no option mpv refuses', !log.includes('mpv option'));

// 5. The portable copy keeps everything beside itself.
const beside = join(TEMP, 'c38-portable');
execFileSync('7z', ['x', '-y', `-o${beside}`, portable], { stdio: 'ignore' });
start(join(beside, 'current', 'c38.exe'));
await until('the portable copy starts', () => logOf(join(beside, 'data')).includes('mpv started'), 60);
check('the portable copy starts', logOf(join(beside, 'data')).includes('mpv started'));
quit();

// 6. Uninstall: the app goes, sign-ins and settings stay.
execFileSync(join(root, 'Update.exe'), ['--uninstall', '--silent'], {
  stdio: 'inherit',
});
await until('uninstalled', () => !existsSync(exe), 30);
check('uninstalled', !existsSync(exe));
check('settings stay', existsSync(data));

if (failures.length) {
  console.log(log);
  console.log(`\nFailed: ${failures.join(', ')}`);
}
process.exit(failures.length ? 1 : 0);
