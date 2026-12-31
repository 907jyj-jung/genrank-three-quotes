import { z } from 'zod';

const CRLF = '\r\n';
const encoder = new TextEncoder();

export function escapeCalendarText(text: string): string {
  return text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replaceAll('\\', '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replaceAll(',', '\\,')
    .replaceAll(';', '\\;');
}

export function foldCalendarLine(line: string): string {
  const parts: string[] = [];
  let part = '';
  let bytes = 0;
  for (const character of line) {
    const width = encoder.encode(character).length;
    if (bytes + width > 75) {
      parts.push(part);
      part = ' ';
      bytes = 1;
    }
    part += character;
    bytes += width;
  }
  parts.push(part);
  return parts.join(CRLF);
}

type CalendarEvent = {
  date: string;
  title: string;
  description?: string;
  uid: string;
  stamp: Date;
};

function eventLines(event: CalendarEvent) {
  const date = z.iso.date().parse(event.date);
  const end = new Date(`${date}T00:00:00.000Z`);
  end.setUTCDate(end.getUTCDate() + 1);
  const endDate = z.iso.date().parse(end.toISOString().split('T')[0]);
  const calendarDate = (value: string) => value.replaceAll('-', '');
  const stamp = event.stamp.toISOString().replace(/[-:]|\.\d{3}/g, '');
  return [
    'BEGIN:VEVENT',
    `UID:${escapeCalendarText(event.uid)}`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${calendarDate(date)}`,
    `DTEND;VALUE=DATE:${calendarDate(endDate)}`,
    `SUMMARY:${escapeCalendarText(event.title)}`,
    ...(event.description ? [`DESCRIPTION:${escapeCalendarText(event.description)}`] : []),
    'END:VEVENT',
  ];
}

function createCalendar(events: CalendarEvent[]) {
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//injaej//GenRank Three Quotes//KO',
    'CALSCALE:GREGORIAN',
    ...events.flatMap(eventLines),
    'END:VCALENDAR',
  ].map(foldCalendarLine).join(CRLF) + CRLF;
}

export function createCalendarEvent(event: CalendarEvent): string {
  return createCalendar([event]);
}

export function canAddRecheckReminder(moveDate: string, now: Date): boolean {
  const parsed = z.iso.date().safeParse(moveDate);
  if (!parsed.success) return false;
  const parts = new Intl.DateTimeFormat('en', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  const today = part('year') + '-' + part('month') + '-' + part('day');
  const reminder = new Date(parsed.data + 'T00:00:00.000Z');
  reminder.setUTCDate(reminder.getUTCDate() - 14);
  return reminder.toISOString().slice(0, 10) > today;
}

export function createMoveCalendar(
  event: Omit<CalendarEvent, 'title' | 'description'> & {
    moverName: string;
    total?: number | null;
    phone?: string;
    visit?: boolean;
    includeRecheckReminder?: boolean;
  },
) {
  const amount = event.total == null ? '' : `합계 ${event.total.toLocaleString('ko-KR')}원`;
  const phone = event.phone?.trim() ? `전화 ${event.phone.trim()}` : '';
  const move = {
    ...event,
    title: `${event.visit ? '방문 견적' : '이사'} (${event.moverName})`,
    description: [amount, phone].filter(Boolean).join('\n'),
  };
  if (event.includeRecheckReminder !== true) return createCalendarEvent(move);

  const date = new Date(`${z.iso.date().parse(event.date)}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() - 14);
  if (!canAddRecheckReminder(event.date, event.stamp)) return createCalendarEvent(move);
  return createCalendar([move, {
    date: date.toISOString().slice(0, 10),
    uid: `${event.uid}-recheck`,
    stamp: event.stamp,
    title: `이사 2주 전 주간 변화 다시 확인 (${event.moverName})`,
    description: '매주 화요일 갱신되는 이사 견적 세 장에서 지난주와 달라진 업체를 다시 확인하세요.',
  }]);
}
