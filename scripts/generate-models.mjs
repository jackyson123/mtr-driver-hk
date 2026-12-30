// Generate uncompressed GLB models from Sculta sources (models/*.sculta)
// into public/models/. Runs at build time so the repo stores text sources.
import { mkdir, readFile, writeFile, readdir } from 'node:fs/promises';
import { exportMesh } from 'sculta-3d';

const srcDir = new URL('../models/', import.meta.url);
const outDir = new URL('../public/models/', import.meta.url);
await mkdir(outDir, { recursive: true });
const files = (await readdir(srcDir)).filter((f) => f.endsWith('.sculta')).sort();
let total = 0;
for (const file of files) {
  const code = await readFile(new URL(file, srcDir), 'utf8');
  const glb = await exportMesh(code, 'glb', { strict: true, scene: true });
  const name = file.replace(/\.sculta$/, '.glb');
  await writeFile(new URL(name, outDir), glb);
  total += glb.byteLength;
  console.log(`model ${name} ${(glb.byteLength / 1024).toFixed(1)} KB`);
}
console.log(`models total ${(total / 1024).toFixed(1)} KB (uncompressed glTF binary)`);
