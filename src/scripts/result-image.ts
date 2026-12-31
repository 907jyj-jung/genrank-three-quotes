import { formatWon } from '../lib/workspace';

type ImageRow = { name: string; total: number | null; crew: string; extras: string; chosen: boolean };

export function canvasLines(context: CanvasRenderingContext2D, text: string, width: number, limit: number) {
  const lines: string[] = [];
  let line = '';
  for (const character of text.replace(/\s+/g, ' ').trim()) {
    if (line && context.measureText(line + character).width > width) {
      lines.push(line.trimEnd());
      line = '';
    }
    line += character;
  }
  if (line) lines.push(line.trim());
  if (lines.length <= limit) return lines;
  const visible = lines.slice(0, limit);
  visible[limit - 1] = visible[limit - 1].slice(0, -1) + '…';
  return visible;
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function saveResultImage(rows: ImageRow[], week: string) {
  const displayText = ['이사 견적 비교', ...rows.map(({ name }) => name)].join(' ');
  const bodyText = ['정한 업체 출처 GenRank.com 측정 주 작업 인원 추가 항목 아직 없음', week,
    ...rows.flatMap(({ extras, crew, total }) => [extras, crew, formatWon(total)])].join(' ');
  await Promise.all([document.fonts.load('72px "Do Hyeon"', displayText),
    document.fonts.load('28px "Gothic A1"', bodyText)]);
  const style = getComputedStyle(document.documentElement);
  const color = (token: string) => style.getPropertyValue(token).trim();
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('캔버스를 사용할 수 없습니다.');
  context.fillStyle = color('--kraft');
  context.fillRect(0, 0, 1080, 1350);
  context.fillStyle = color('--paper');
  context.fillRect(54, 54, 972, 1242);
  context.strokeStyle = color('--ink');
  context.lineWidth = 3;
  context.strokeRect(54, 54, 972, 1242);
  context.fillStyle = color('--ink');
  context.font = '72px "Do Hyeon", sans-serif';
  context.fillText('이사 견적 비교', 106, 164);
  rows.forEach((row, index) => {
    const top = 210 + index * 306;
    if (row.chosen) {
      context.fillStyle = color('--tape');
      context.fillRect(106, top, 868, 40);
      context.fillStyle = color('--ink');
      context.font = '24px "Gothic A1", sans-serif';
      context.fillText('정한 업체', 124, top + 29);
    }
    context.fillStyle = color('--ink');
    context.font = '46px "Do Hyeon", sans-serif';
    canvasLines(context, row.name, 868, 2).forEach((line, i) => context.fillText(line, 106, top + 98 + i * 50));
    context.font = '28px "Gothic A1", sans-serif';
    context.fillText(`합계 ${formatWon(row.total)}`, 106, top + 191);
    context.fillText(`작업 인원 ${row.crew ? `${row.crew}명` : '아직 없음'}`, 575, top + 191);
    canvasLines(context, `추가 항목 ${row.extras.trim() || '아직 없음'}`, 868, 2)
      .forEach((line, i) => context.fillText(line, 106, top + 236 + i * 34));
    context.fillRect(106, top + 290, 868, 2);
  });
  context.font = '26px "Gothic A1", sans-serif';
  context.fillText('출처: GenRank.com', 106, 1224);
  context.textAlign = 'right';
  context.fillText(`${week} 주 측정`, 974, 1224);
  const blob = await new Promise<Blob | null>((resolve, reject) => {
    try {
      canvas.toBlob(resolve, 'image/png');
    } catch (error) {
      reject(error);
    }
  });
  if (!blob) throw new Error('이미지를 만들 수 없습니다.');
  downloadBlob(blob, '견적-세-장.png');
}
