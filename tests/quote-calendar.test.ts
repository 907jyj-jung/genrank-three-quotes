import { describe, expect, it } from 'vitest';
import { canAddRecheckReminder, createCalendarEvent, createMoveCalendar, foldCalendarLine } from '../src/lib/calendar';
import { categoryLink, entityLink, mapLink, questionLink, withBase } from '../src/lib/links';
import { compareQuotes, formatQuoteRequest, parseWon, QUOTE_CONFIRMATIONS, validateQuoteRequest } from '../src/lib/quote';

describe('quote request and comparison', () => {
  it('validates the four required fields and appends the confirmation items in order', () => {
    expect(Object.keys(validateQuoteRequest({ date: '2027-02-29', origin: ' ', sizePyeong: 0 })))
      .toEqual(['date', 'origin', 'destination', 'sizePyeong']);
    expect(formatQuoteRequest({})).toBeNull();
    const request = {
      date: '2027-02-06', origin: ' 부산 수영구 ', destination: '부산 해운대구',
      sizePyeong: '18.5', originFloor: 7, originElevator: true,
      destinationFloor: '3층', destinationElevator: false, largeItems: ['냉장고', '세탁기'],
      notes: '오전 희망',
    };
    expect(validateQuoteRequest(request)).toEqual({});
    const text = formatQuoteRequest(request)!;
    expect(text).toContain('부산 수영구 (7층, 엘리베이터 있음)');
    expect(text).toContain('부산 해운대구 (3층, 엘리베이터 없음)');
    expect(text).toContain('18.5평');
    expect(text.trimEnd().endsWith(`${QUOTE_CONFIRMATIONS.join(', ')}을 알려 주세요.`)).toBe(true);
  });

  it('preserves blanks, records explicit none, and computes differences from complete totals', () => {
    const result = compareQuotes([
      { baseAmount: '850,000', additionalAmount: '150,000' },
      { baseAmount: '1,100,000', additionalAmount: '없음' },
      { baseAmount: '700,000', additionalAmount: '' },
      {},
    ]);
    expect(result.rows.map(({ total, difference }) => [total, difference]))
      .toEqual([[1_000_000, 0], [1_100_000, 100_000], [null, null], [null, null]]);
    expect(result.rows[1]).toMatchObject({ additional: 0, explicitNoExtra: true });
    expect(result.rows[2]).toMatchObject({ additional: null, missingAdditional: true });
    expect(result.warning).toBe('추가지출을 아직 적지 않은 곳이 있습니다.');
    expect(compareQuotes([{ baseAmount: '0', additionalAmount: '없음' }]).rows[0]).toMatchObject({ total: 0, difference: null });
    expect(parseWon('85,00')).toBeNull();
    expect(parseWon('-100')).toBeNull();
  });
});

describe('calendar and links', () => {
  const stamp = new Date('2026-12-29T01:02:03.123Z');

  it('renders an RFC 5545 all-day event with CRLF and an exclusive end date', () => {
    const text = createMoveCalendar({ date: '2026-12-31', moverName: '우리, 이사;팀', stamp, uid: 'move-1@example.org',
      total: 1_000_000, phone: '02-123-4567' });
    expect(text).toContain('DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270101\r\n');
    expect(text).toContain('DTSTAMP:20261229T010203Z\r\n');
    expect(text).toContain('SUMMARY:이사 (우리\\, 이사\\;팀)\r\n');
    expect(text).toContain('DESCRIPTION:합계 1\\,000\\,000원\\n전화 02-123-4567\r\n');
    expect(text.replaceAll('\r\n', '')).not.toMatch(/[\r\n]/);
    expect(text.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });

  it('folds multibyte lines without splitting characters and escapes newlines', () => {
    const line = 'DESCRIPTION:' + '이사日'.repeat(50);
    const folded = foldCalendarLine(line);
    expect(folded.replaceAll('\r\n ', '')).toBe(line);
    expect(folded.split('\r\n').every((part) => Buffer.byteLength(part) <= 75)).toBe(true);
    const text = createCalendarEvent({ date: '2028-02-29', title: '줄\r\nEND:VEVENT\\', stamp, uid: 'leap@example.org' });
    expect(text).toContain('DTEND;VALUE=DATE:20280301');
    expect(text).toContain('SUMMARY:줄\\nEND:VEVENT\\\\');
  });

  it('preserves the original calendar bytes when the recheck option is false or omitted', () => {
    const event = { date: '2027-01-08', moverName: '우리 이사', stamp, uid: 'move-1@example.org' };
    const original = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//injaej//GenRank Three Quotes//KO', 'CALSCALE:GREGORIAN',
      'BEGIN:VEVENT', 'UID:move-1@example.org', 'DTSTAMP:20261229T010203Z',
      'DTSTART;VALUE=DATE:20270108', 'DTEND;VALUE=DATE:20270109', 'SUMMARY:이사 (우리 이사)',
      'END:VEVENT', 'END:VCALENDAR', '',
    ].join('\r\n');
    expect(createMoveCalendar(event)).toBe(original);
    expect(createMoveCalendar({ ...event, includeRecheckReminder: false })).toBe(original);
  });

  it('adds a separate all-day recheck event fourteen days before the move across a year boundary', () => {
    const text = createMoveCalendar({
      date: '2027-01-08', moverName: '우리 이사', stamp: new Date('2026-12-20T01:02:03.123Z'), uid: 'move-1@example.org', includeRecheckReminder: true,
    });
    expect(text.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n')).toBe(true);
    expect(text.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(text.match(/BEGIN:VCALENDAR/g)).toHaveLength(1);
    expect(text.match(/END:VCALENDAR/g)).toHaveLength(1);
    expect(text.split('\r\n').every((line) => Buffer.byteLength(line) <= 75)).toBe(true);
    const events = [...text.replaceAll('\r\n ', '').matchAll(/BEGIN:VEVENT\r\n([\s\S]*?)END:VEVENT\r\n/g)];
    expect(events).toHaveLength(2);
    expect(events[0][1]).toContain('DTSTART;VALUE=DATE:20270108\r\nDTEND;VALUE=DATE:20270109\r\n');
    expect(events[1][1].split('\r\n')).toEqual([
      'UID:move-1@example.org-recheck', 'DTSTAMP:20261220T010203Z',
      'DTSTART;VALUE=DATE:20261225', 'DTEND;VALUE=DATE:20261226',
      'SUMMARY:이사 2주 전 주간 변화 다시 확인 (우리 이사)',
      'DESCRIPTION:매주 화요일 갱신되는 이사 견적 세 장에서 지난주와 달라진 업체를 다시 확인하세요.', '',
    ]);
  });

  it.each(['2026-12-20', '2026-12-29', '2026-12-30', '2027-01-11', '2027-01-12'])(
    'never emits a past or same-day recheck reminder for a move on %s', (date) => {
      const event = { date, moverName: '우리 이사', stamp, uid: 'move-1@example.org' };
      expect(canAddRecheckReminder(date, stamp)).toBe(false);
      const text = createMoveCalendar({ ...event, includeRecheckReminder: true });
      expect(text).toBe(createMoveCalendar(event));
      expect(text).not.toContain('-recheck');
    },
  );

  it('allows the recheck reminder when the move is fifteen days away in Korea', () => {
    expect(canAddRecheckReminder('2027-01-13', stamp)).toBe(true);
    const text = createMoveCalendar({ date: '2027-01-13', moverName: '우리 이사', stamp, uid: 'move-1@example.org', includeRecheckReminder: true });
    expect(text).toContain('DTSTART;VALUE=DATE:20261230');
    expect(canAddRecheckReminder('2027-01-13', new Date('2026-12-29T15:00:00.000Z'))).toBe(false);
  });

  it('encodes source and map links and uses the site base', () => {
    expect(questionLink(null)).toBe(categoryLink());
    expect(entityLink(null)).toBe(categoryLink());
    expect(entityLink('통인 익스프레스')).toContain(encodeURIComponent('통인 익스프레스'));
    expect(mapLink('이사업체', '부산')).toBe('https://map.naver.com/p/search/' + encodeURIComponent('이사업체 부산'));
    expect(withBase('/data/snapshot.json', '/genrank-three-quotes/')).toBe('/genrank-three-quotes/data/snapshot.json');
  });
});
