export function staleMessage(week: string, today = new Date()) {
  // 날짜 경계는 측정 주와 같은 한국 시간으로 계산합니다.
  const local = new Date(today.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
  return Date.parse(local) - Date.parse(week) >= 14 * 86_400_000
    ? `새 측정을 아직 받지 못해 ${week} 주 데이터로 보여 드립니다.` : '';
}
