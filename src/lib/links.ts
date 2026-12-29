const SOURCE = 'https://www.genrank.com/ko-kr';
const CATEGORY_SLUG = 'services-logistics-moving';

export function categoryLink(slug = CATEGORY_SLUG) {
  return `${SOURCE}/c/${encodeURIComponent(slug)}`;
}

export function questionLink(slug: string | null) {
  return slug ? `${SOURCE}/q/${encodeURIComponent(slug)}` : categoryLink();
}

export function entityLink(slug: string | null) {
  return slug ? `${SOURCE}/e/${encodeURIComponent(slug)}` : categoryLink();
}

export function mapLink(name: string, region?: string | null) {
  const query = [name.trim(), region?.trim()].filter(Boolean).join(' ');
  return `https://map.naver.com/p/search/${encodeURIComponent(query)}`;
}

export function withBase(path: string, base = import.meta.env.BASE_URL) {
  return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}
