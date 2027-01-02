#!/usr/bin/env node
/**
 * Reads the sheets `node scripts/mtg-scan-bench.mjs --mlkit` left in scripts/.cache/mtg-scan/sheets/ with the
 * phone's own text engine: Google ML Kit, inside a debug build of the app on the emulator (or a phone on USB),
 * driven through the WebView's debugging port. The results are kept beside the sheets; run the benchmark again.
 *
 *   python -I scripts/emu.py start; python -I scripts/emu.py wait-boot
 *   python -I scripts/emu.py install <an x86_64 debug APK>; python -I scripts/emu.py launch
 *   node scripts/mlkit-sheets.mjs
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'scripts/.cache/mtg-scan/sheets');
const PORT = 9333;
const SDK = process.env.ANDROID_HOME ?? process.env.ANDROID_SDK_ROOT ?? path.join(process.env.LOCALAPPDATA ?? path.join(os.homedir(), 'Android'), 'Android', 'Sdk');
const adb = (...args) => execFileSync(path.join(SDK, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb'), args, { encoding: 'utf8' });

const pid = adb('shell', 'pidof', 'com.independent.cardcodex').trim().split(/\s+/)[0];
if (!pid) throw new Error('the app is not running on the device: python -I scripts/emu.py launch');
adb('forward', `tcp:${PORT}`, `localabstract:webview_devtools_remote_${pid}`);
const [target] = (await (await fetch(`http://127.0.0.1:${PORT}/json`)).json()).filter((t) => t.type === 'page');
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((ok, bad) => ((ws.onopen = ok), (ws.onerror = bad)));
let id = 0;
const waiting = new Map();
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
  waiting.get(msg.id)?.(msg);
  waiting.delete(msg.id);
};
const run = async (expression) => {
  const r = await new Promise((ok) => {
    waiting.set(++id, ok);
    ws.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
  });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text);
  return r.result.result.value;
};

const todo = fs.readdirSync(DIR).filter((f) => f.endsWith('.jpg') && !fs.existsSync(path.join(DIR, f.replace(/\.jpg$/, '.mlkit.json'))));
const t0 = performance.now();
for (const f of todo) {
  const data = fs.readFileSync(path.join(DIR, f)).toString('base64');
  const res = await run(`(async () => {
    const { Filesystem, TextRecognition } = window.Capacitor.Plugins;
    const { uri } = await Filesystem.writeFile({ path: 'cardcodex-scan/bench.jpg', data: '${data}', directory: 'CACHE', recursive: true });
    return TextRecognition.processImage({ path: uri });
  })()`);
  // The lines as src/scanner/mlkit.ts maps them.
  const lines = (res.blocks ?? []).flatMap((b) => b.lines ?? []).flatMap((l) => {
    const r = l.boundingBox;
    const text = l.text.replace(/\s+/g, ' ').trim();
    return r && text ? [{ text, bbox: { x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top }, confidence: 0.9 }] : [];
  });
  fs.writeFileSync(path.join(DIR, f.replace(/\.jpg$/, '.mlkit.json')), JSON.stringify(lines));
}
ws.close();
console.log(`${todo.length} sheets read in ${((performance.now() - t0) / 1000).toFixed(0)} s`);
