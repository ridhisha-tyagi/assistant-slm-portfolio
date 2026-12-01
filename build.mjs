import { copyFile, mkdir, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = dirname(fileURLToPath(import.meta.url));
const distDir = join(rootDir, 'dist');

const publicAssets = ['index.html', 'styles.css', 'app.js', '_headers'];

await rm(distDir, { recursive: true, force: true });
await mkdir(distDir, { recursive: true });

await Promise.all(
  publicAssets.map((file) => copyFile(join(rootDir, file), join(distDir, file)))
);

console.log(`Built ${publicAssets.length} static assets into dist/`);
