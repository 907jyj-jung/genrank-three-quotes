export function staleMessage(week: string, today = new Date()) {
  // 날짜 경계는 측정 주와 같은 한국 시간으로 계산합니다.
  const local = new Date(today.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return Date.parse(local) - Date.parse(week) >= 14 * 86_400_000
    ? `새 측정을 아직 받지 못해 ${week} 주 데이터로 보여 드립니다.` : '';
}

const kstPartsFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Seoul',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function formatKstDateTime(iso: string): string {
  if (!iso || typeof iso !== 'string') return '';
  const timestamp = Date.parse(iso);
  if (Number.isNaN(timestamp)) return '';
  const parts = new Map(kstPartsFormatter.formatToParts(new Date(timestamp)).map(({ type, value }) => [type, value]));
  const year = parts.get('year');
  const month = parts.get('month');
  const day = parts.get('day');
  const hour = parts.get('hour');
  const minute = parts.get('minute');
  if (!year || !month || !day || !hour || !minute) return '';
  return `${year}년 ${Number(month)}월 ${Number(day)}일 ${hour}:${minute}`;
}
