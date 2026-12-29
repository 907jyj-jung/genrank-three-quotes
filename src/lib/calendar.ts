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

export function createCalendarEvent(event: CalendarEvent): string {
  const date = z.iso.date().parse(event.date);
  const end = new Date(`${date}T00:00:00.000Z`);
  end.setUTCDate(end.getUTCDate() + 1);
  const endDate = z.iso.date().parse(end.toISOString().split('T')[0]);
  const calendarDate = (value: string) => value.replaceAll('-', '');
  const stamp = event.stamp.toISOString().replace(/[-:]|\.\d{3}/g, '');
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//907jyj-jung//GenRank Three Quotes//KO',
    'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT',
    `UID:${escapeCalendarText(event.uid)}`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${calendarDate(date)}`,
    `DTEND;VALUE=DATE:${calendarDate(endDate)}`,
    `SUMMARY:${escapeCalendarText(event.title)}`,
    ...(event.description ? [`DESCRIPTION:${escapeCalendarText(event.description)}`] : []),
    'END:VEVENT',
    'END:VCALENDAR',
  ].map(foldCalendarLine).join(CRLF) + CRLF;
}

export function createMoveCalendar(
  event: Omit<CalendarEvent, 'title' | 'description'> & {
    moverName: string;
    total?: number | null;
    phone?: string;
    visit?: boolean;
  },
) {
  const amount = event.total == null ? '' : `합계 ${event.total.toLocaleString('ko-KR')}원`;
  const phone = event.phone?.trim() ? `전화 ${event.phone.trim()}` : '';
  return createCalendarEvent({
    ...event,
    title: `${event.visit ? '방문 견적' : '이사'} (${event.moverName})`,
    description: [amount, phone].filter(Boolean).join('\n'),
  });
}
