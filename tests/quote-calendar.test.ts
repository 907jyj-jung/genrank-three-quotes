import { describe, expect, it } from 'vitest';
import { createCalendarEvent, createMoveCalendar, foldCalendarLine } from '../src/lib/calendar';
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

  it('encodes source and map links and uses the site base', () => {
    expect(questionLink(null)).toBe(categoryLink());
    expect(entityLink(null)).toBe(categoryLink());
    expect(entityLink('통인 익스프레스')).toContain(encodeURIComponent('통인 익스프레스'));
    expect(mapLink('이사업체', '부산')).toBe('https://map.naver.com/p/search/' + encodeURIComponent('이사업체 부산'));
    expect(withBase('/data/snapshot.json', '/genrank-three-quotes/')).toBe('/genrank-three-quotes/data/snapshot.json');
  });
});
