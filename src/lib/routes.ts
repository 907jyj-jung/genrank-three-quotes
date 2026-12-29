import type { Snapshot } from './schema';

const safeSegment = /^[a-z0-9][a-z0-9-]*$/i;
const windowsDevice = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;

export function moverKeys(entities: Snapshot['entities']): Map<string, string> {
  const ids = new Set(Object.keys(entities).map((id) => id.toLowerCase()));
  const used = new Set<string>();
  return new Map(Object.entries(entities).sort(([a], [b]) => a.localeCompare(b)).map(([id, entity]) => {
    const slug = entity.slug;
    const normalized = slug?.toLowerCase();
    const canUseSlug = slug && normalized && safeSegment.test(slug) && !windowsDevice.test(slug) &&
      (!ids.has(normalized) || normalized === id.toLowerCase()) && !used.has(normalized);
    const key = canUseSlug ? slug : id;
    if (!safeSegment.test(key) || windowsDevice.test(key) || used.has(key.toLowerCase())) {
      throw new Error('업체 페이지에 안전한 경로를 만들 수 없습니다.');
    }
    used.add(key.toLowerCase());
    return [id, key];
  }));
}
