import { z } from 'zod';

type Amount = number | string | null | undefined;

export type QuoteRequest = {
  date?: string;
  origin?: string;
  destination?: string;
  sizePyeong?: Amount;
  originFloor?: string | number | null;
  destinationFloor?: string | number | null;
  originElevator?: boolean;
  destinationElevator?: boolean;
  largeItems?: readonly string[];
  notes?: string;
};

type RequiredField = 'date' | 'origin' | 'destination' | 'sizePyeong';

export const QUOTE_CONFIRMATIONS = ['총액', '작업 인원', '포함된 항목과 별도 비용 항목', '파손 보상'] as const;

export function validateQuoteRequest(input: QuoteRequest): Partial<Record<RequiredField, string>> {
  const errors: Partial<Record<RequiredField, string>> = {};
  if (!z.iso.date().safeParse(input.date?.trim()).success) errors.date = '이사 날짜를 입력하세요.';
  if (!input.origin?.trim()) errors.origin = '출발 동네를 입력하세요.';
  if (!input.destination?.trim()) errors.destination = '도착 동네를 입력하세요.';
  const size = input.sizePyeong;
  const value = typeof size === 'string' && !/^\d+(?:\.\d+)?$/.test(size.trim()) ? NaN : Number(size);
  if (!Number.isFinite(value) || value <= 0) errors.sizePyeong = '집 크기를 평 단위로 입력하세요.';
  return errors;
}

function access(floor: QuoteRequest['originFloor'], elevator: boolean | undefined) {
  return [
    floor === null || floor === undefined ? '' : String(floor).trim().replace(/층$/, '') + (String(floor).trim() ? '층' : ''),
    elevator === undefined ? '' : `엘리베이터 ${elevator ? '있음' : '없음'}`,
  ].filter(Boolean).join(', ');
}

export function formatQuoteRequest(input: QuoteRequest): string | null {
  if (Object.keys(validateQuoteRequest(input)).length) return null;
  const origin = access(input.originFloor, input.originElevator);
  const destination = access(input.destinationFloor, input.destinationElevator);
  const items = input.largeItems?.map((item) => item.trim()).filter(Boolean).join(', ');
  return [
    '안녕하세요. 아래 조건으로 이사 견적을 부탁드립니다.',
    `이사 날짜: ${input.date!.trim()}`,
    `출발 동네: ${input.origin!.trim()}${origin ? ` (${origin})` : ''}`,
    `도착 동네: ${input.destination!.trim()}${destination ? ` (${destination})` : ''}`,
    `집 크기: ${Number(input.sizePyeong)}평`,
    items ? `큰 짐: ${items}` : '',
    input.notes?.trim() ? `덧붙일 말: ${input.notes.trim()}` : '',
    '',
    `${QUOTE_CONFIRMATIONS.join(', ')}을 알려 주세요.`,
  ].filter((line, index, lines) => line || index === lines.length - 2).join('\n');
}

export type QuoteAmounts = {
  baseAmount?: Amount;
  additionalAmount?: Amount;
};

export function parseWon(input: Amount): number | null {
  if (typeof input === 'number') return Number.isSafeInteger(input) && input >= 0 ? input : null;
  const text = input?.trim();
  if (!text || !/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(text)) return null;
  const value = Number(text.replaceAll(',', ''));
  return Number.isSafeInteger(value) ? value : null;
}

export function compareQuotes(quotes: readonly QuoteAmounts[]) {
  const amounts = quotes.map((quote) => {
    const base = parseWon(quote.baseAmount);
    const explicitNoExtra = typeof quote.additionalAmount === 'string' && quote.additionalAmount.trim() === '없음';
    const additional = explicitNoExtra ? 0 : parseWon(quote.additionalAmount);
    const sum = base === null || additional === null ? null : base + additional;
    return {
      base,
      additional,
      explicitNoExtra,
      missingAdditional: base !== null && additional === null,
      total: sum !== null && Number.isSafeInteger(sum) ? sum : null,
    };
  });
  const totals = amounts.flatMap(({ total }) => total === null ? [] : [total]);
  const lowest = totals.length ? Math.min(...totals) : null;
  const canCompare = totals.length >= 2 && lowest !== null;
  const missingAdditional = amounts.some((amount) => amount.missingAdditional);
  return {
    rows: amounts.map((amount) => ({
      ...amount,
      difference: canCompare && amount.total !== null ? amount.total - lowest : null,
    })),
    lowest,
    missingAdditional,
    warning: missingAdditional ? '추가지출을 아직 적지 않은 곳이 있습니다.' : null,
  };
}
