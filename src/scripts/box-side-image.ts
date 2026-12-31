import { BOX_SIDE_LEGEND, BOX_SIDE_SOURCE, type BoxSide } from '../lib/box-side';
import { withBase } from '../lib/links';
import { canvasLines, downloadBlob } from './result-image';

const WIDTH = 1080;
const HEIGHT = 1350;
const FACE_LEFT = 64;
const FACE_TOP = 136;
const FACE_WIDTH = WIDTH - 2 * FACE_LEFT;
const FACE_BOTTOM = 1036;
const EDGE_FONT = '400 34px "Do Hyeon", sans-serif';
const CENTER_FONT = '400 76px "Do Hyeon", sans-serif';
const TITLE_FONT = '600 34px "Gothic A1", sans-serif';
const FACT_FONT = '600 30px "Gothic A1", sans-serif';
const BODY_FONT = '400 27px "Gothic A1", sans-serif';

function drawNames(context: CanvasRenderingContext2D, names: readonly string[], centerY: number, large = false) {
  if (!names.length) return;
  const width = FACE_WIDTH - 104;
  const gap = large ? 36 : 28;
  const lineHeight = large ? 94 : 43;
  context.save();
  context.font = large ? CENTER_FONT : EDGE_FONT;
  context.globalAlpha = large ? 1 : 0.8;
  context.textAlign = 'center';
  context.textBaseline = 'middle';

  const rows = [{ names: [] as { name: string; width: number }[], width: 0 }];
  for (const name of names) {
    const nameWidth = Math.min(width, context.measureText(name).width);
    let row = rows[rows.length - 1];
    if (row.names.length && row.width + gap + nameWidth > width) {
      row = { names: [], width: 0 };
      rows.push(row);
    }
    row.width += (row.names.length ? gap : 0) + nameWidth;
    row.names.push({ name, width: nameWidth });
  }

  let nameIndex = 0;
  rows.forEach((row, rowIndex) => {
    let x = (WIDTH - row.width) / 2;
    const y = centerY + (rowIndex - (rows.length - 1) / 2) * lineHeight;
    for (const entry of row.names) {
      context.save();
      context.translate(x + entry.width / 2, y);
      if (large) context.rotate((nameIndex % 2 === 0 ? -2 : 1.5) * Math.PI / 180);
      context.fillText(entry.name, 0, 0, entry.width);
      context.restore();
      x += entry.width + gap;
      nameIndex += 1;
    }
  });
  context.restore();
}

export async function saveBoxSideImage(side: BoxSide) {
  const path = withBase(`area/${encodeURIComponent(side.slug)}/`);
  await Promise.all([
    document.fonts.load(CENTER_FONT, [...side.centerNames, ...side.edgeNames].join(' ')),
    document.fonts.load(FACT_FONT, `${side.title} ${side.fact}`),
    document.fonts.load(BODY_FONT, `${BOX_SIDE_LEGEND} ${BOX_SIDE_SOURCE} ${side.week} ${path}`),
  ]);

  const style = getComputedStyle(document.documentElement);
  const color = (token: string) => style.getPropertyValue(token).trim();
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH;
  canvas.height = HEIGHT;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('캔버스를 사용할 수 없습니다.');

  context.fillStyle = color('--kraft');
  context.fillRect(0, 0, WIDTH, HEIGHT);
  const ink = color('--ink');
  context.fillStyle = ink;
  context.font = TITLE_FONT;
  context.fillText(side.title, FACE_LEFT, 95, FACE_WIDTH);

  const faceHeight = FACE_BOTTOM - FACE_TOP;
  context.fillRect(FACE_LEFT + 6, FACE_TOP + 6, FACE_WIDTH, faceHeight);
  context.fillStyle = color('--kraft');
  context.fillRect(FACE_LEFT, FACE_TOP, FACE_WIDTH, faceHeight);
  context.strokeStyle = ink;
  context.lineWidth = 3;
  context.strokeRect(FACE_LEFT, FACE_TOP, FACE_WIDTH, faceHeight);

  context.save();
  context.translate(FACE_LEFT + 92, FACE_TOP + 10);
  context.rotate(-4 * Math.PI / 180);
  context.fillStyle = color('--tape');
  context.fillRect(-53, -17, 106, 34);
  context.restore();

  context.fillStyle = ink;
  context.globalAlpha = 0.07;
  for (let line = 0; line < 5; line++) {
    context.fillRect(FACE_LEFT + 2, FACE_BOTTOM - 36 + line * 7, FACE_WIDTH - 4, 1);
  }
  context.globalAlpha = 1;
  const edgeBreak = Math.ceil(side.edgeNames.length / 2);
  drawNames(context, side.edgeNames.slice(0, edgeBreak), FACE_TOP + 128);
  drawNames(context, side.centerNames, (FACE_TOP + FACE_BOTTOM) / 2, true);
  drawNames(context, side.edgeNames.slice(edgeBreak), FACE_BOTTOM - 128);

  context.fillStyle = color('--paper');
  context.fillRect(FACE_LEFT, 1060, FACE_WIDTH, 230);
  context.fillStyle = ink;
  const textLeft = FACE_LEFT + 28;
  const textWidth = FACE_WIDTH - 56;
  context.font = FACT_FONT;
  const factLines = canvasLines(context, side.fact, textWidth, 2);
  factLines.forEach((line, index) => context.fillText(line, textLeft, 1108 + index * 36));
  context.font = BODY_FONT;
  context.fillText(BOX_SIDE_LEGEND, textLeft, 1112 + factLines.length * 36, textWidth);
  context.fillText(BOX_SIDE_SOURCE, textLeft, 1230);
  context.fillText(path, textLeft, 1268, textWidth);
  context.textAlign = 'right';
  context.fillText(side.week, WIDTH - textLeft, 1230);

  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw new Error('상자 옆면 이미지를 만들 수 없습니다.');
  downloadBlob(blob, `${side.name}-상자-옆면.png`);
}
