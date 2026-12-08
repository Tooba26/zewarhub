// The try-on preview runs a face-landmark model in the customer's own browser. Its runtime is
// served from this site, never from another company's servers, so it is copied out of the package
// before every dev run and build. The model itself is committed beside it.
import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const source = join(dirname(require.resolve('@mediapipe/tasks-vision')), 'wasm');
const target = resolve(import.meta.dirname, '../public/mediapipe/wasm');

mkdirSync(target, { recursive: true });
for (const file of ['vision_wasm_internal.js', 'vision_wasm_internal.wasm']) {
  copyFileSync(join(source, file), join(target, file));
}
