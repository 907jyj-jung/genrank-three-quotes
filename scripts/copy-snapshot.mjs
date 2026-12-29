import { copyFile, mkdir } from 'node:fs/promises';

const directory = new URL('../public/data/', import.meta.url);
await mkdir(directory, { recursive: true });
await copyFile(new URL('../data/snapshot.json', import.meta.url), new URL('snapshot.json', directory));
