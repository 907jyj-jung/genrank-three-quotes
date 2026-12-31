const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export const INCOMPLETE_DATE_TEXT = '날짜 입력 중';

export type DateDisplayState = 'empty' | 'incomplete' | 'filled';

export type DateDisplay = {
  state: DateDisplayState;
  text: string;
  entered: boolean;
};

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return leap ? 29 : 28;
  }
  return month === 4 || month === 6 || month === 9 || month === 11 ? 30 : 31;
}

export function formatKoreanDate(iso: string): string | null {
  const match = ISO_DATE.exec(iso.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    return null;
  }
  return `${match[1]}년 ${month}월 ${day}일`;
}

export function resolveDateDisplay(value: string, badInput: boolean, placeholder: string): DateDisplay {
  const formatted = formatKoreanDate(value);
  if (formatted) return { state: 'filled', text: formatted, entered: true };
  if (badInput || value.trim().length > 0) {
    return { state: 'incomplete', text: INCOMPLETE_DATE_TEXT, entered: true };
  }
  return { state: 'empty', text: placeholder, entered: false };
}

type PickerInput = Pick<HTMLInputElement, 'disabled' | 'readOnly'> & {
  showPicker?: () => void;
};

type PickerEvent = Pick<MouseEvent, 'defaultPrevented' | 'detail' | 'preventDefault'>;

export function tryShowDatePicker(input: PickerInput, event: PickerEvent): boolean {
  if (event.defaultPrevented || input.disabled || input.readOnly || event.detail > 1) return false;
  if (typeof input.showPicker !== 'function') return false;
  try {
    input.showPicker();
    event.preventDefault();
    return true;
  } catch {
    return false;
  }
}
