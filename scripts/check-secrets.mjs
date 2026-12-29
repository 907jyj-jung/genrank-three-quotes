import { execFileSync } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { containsSecret } from './secret-patterns.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));

async function filesUnder(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(entries.map((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return filesUnder(path);
    return entry.isFile() ? [path] : [];
  }));
  return files.flat();
}

try {
  const listed = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  }).split('\0').filter(Boolean).map((path) => join(root, path));
  const files = new Set([...listed, ...await filesUnder(join(root, 'dist'))]);
  const key = process.env.GENRANK_API_KEY;
  let matches = 0;
  for (const path of files) {
    try {
      if (containsSecret(await readFile(path, 'utf8'), key)) matches++;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
  if (matches) {
    console.error(`비밀 값으로 보이는 문자열이 있는 파일 ${matches}개를 발견했습니다.`);
    process.exitCode = 1;
  } else {
    console.log(`비밀 값 검사 통과 (${files.size}개 파일).`);
  }
} catch {
  console.error('비밀 값 검사에 필요한 빌드 결과 또는 저장소 파일을 읽지 못했습니다.');
  process.exitCode = 1;
}
