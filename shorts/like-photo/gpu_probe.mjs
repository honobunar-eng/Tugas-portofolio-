// node gpu_probe.mjs  -> tries each GPU recipe, prints the WebGL renderer, writes the first hardware one to gpu_mode.txt (exit 2 if none)
import { createRequire } from 'node:module';
import { writeFile } from 'node:fs/promises';
import { ORDER, isSoftware, launchOpts } from './gpu_modes.mjs';
const { chromium } = createRequire(import.meta.url)(process.env.PW || 'playwright');
console.log('playwright', createRequire(import.meta.url)((process.env.PW || 'playwright') + '/package.json').version);
let found = null;
for (const mode of ORDER) {
  try {
    const b = await chromium.launch(launchOpts(mode)), p = await b.newPage();
    const r = await p.evaluate(() => { const c = document.createElement('canvas').getContext('webgl2'); if (!c) return 'no webgl2'; const e = c.getExtension('WEBGL_debug_renderer_info'); return e ? c.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown'; });
    await b.close(); console.log(`[${mode}] ${r}`);
    if (!isSoftware(r) && /nvidia|tesla|\bt4\b|\bl4\b|a100/i.test(r)) { found = mode; break; }
  } catch (e) { console.log(`[${mode}] failed: ${String(e.message).split('\n').slice(0, 4).join(' | ')}`); }
}
if (!found) { console.log('NO HARDWARE GPU RENDERER'); process.exit(2); }
await writeFile(new URL('./gpu_mode.txt', import.meta.url), found); console.log('GPU mode:', found);
