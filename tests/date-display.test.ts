import { describe, expect, it, vi } from 'vitest';
import { formatKoreanDate, INCOMPLETE_DATE_TEXT, resolveDateDisplay, tryShowDatePicker } from '../src/lib/date-display';
import { bindDateInput } from '../src/scripts/workspace-dom';

function createFakeDateControl(placeholder: string) {
  const attrs = new Map<string, string>();
  const wrapperAttrs = new Map<string, string>();
  const hint = {
    textContent: placeholder,
    dataset: {} as Record<string, string>,
  };
  const form = new EventTarget();
  const wrapper = {
    setAttribute(name: string, value: string) { wrapperAttrs.set(name, value); },
    getAttribute(name: string) { return wrapperAttrs.get(name) ?? null; },
    querySelector(selector: string) { return selector === '.date-hint' ? hint : null; },
  };
  const inputTarget = new EventTarget();
  const input = Object.assign(inputTarget, {
    value: '',
    disabled: false,
    readOnly: false,
    validity: { badInput: false },
    form,
    showPicker: vi.fn(),
    closest(selector: string) { return selector === '.date-input' ? wrapper : null; },
    toggleAttribute(name: string, force?: boolean) {
      const next = force ?? !attrs.has(name);
      if (next) attrs.set(name, '');
      else attrs.delete(name);
      return next;
    },
    hasAttribute(name: string) { return attrs.has(name); },
  });
  return { input, hint, wrapper, form };
}

describe('formatKoreanDate', () => {
  it('formats valid ISO dates as YYYY년 M월 D일 without leading zeroes', () => {
    expect(formatKoreanDate('2027-01-16')).toBe('2027년 1월 16일');
    expect(formatKoreanDate('2027-01-01')).toBe('2027년 1월 1일');
    expect(formatKoreanDate('2027-09-05')).toBe('2027년 9월 5일');
    expect(formatKoreanDate('2027-10-10')).toBe('2027년 10월 10일');
    expect(formatKoreanDate('2027-12-31')).toBe('2027년 12월 31일');
    expect(formatKoreanDate(' 2027-02-06 ')).toBe('2027년 2월 6일');
  });

  it('handles leap years and month lengths via pure string parsing', () => {
    expect(formatKoreanDate('2028-02-29')).toBe('2028년 2월 29일');
    expect(formatKoreanDate('2000-02-29')).toBe('2000년 2월 29일');
    expect(formatKoreanDate('2027-02-29')).toBeNull();
    expect(formatKoreanDate('1900-02-29')).toBeNull();
    expect(formatKoreanDate('2027-04-30')).toBe('2027년 4월 30일');
    expect(formatKoreanDate('2027-04-31')).toBeNull();
  });

  it('rejects empty, malformed, or timestamp strings', () => {
    for (const invalid of [
      '',
      '   ',
      '2027-1-16',
      '2027-01-6',
      '2027/01/16',
      '01/16/2027',
      '2027-01-16T00:00:00Z',
      '0000-01-01',
      '2027-00-16',
      '2027-13-01',
      '2027-01-00',
      '2027-01-32',
    ]) {
      expect(formatKoreanDate(invalid), invalid).toBeNull();
    }
  });
});

describe('resolveDateDisplay', () => {
  it('returns placeholder when empty and valid', () => {
    expect(resolveDateDisplay('', false, '이사 날짜 선택')).toEqual({
      state: 'empty',
      text: '이사 날짜 선택',
      entered: false,
    });
    expect(resolveDateDisplay('', false, '방문 날짜 선택')).toEqual({
      state: 'empty',
      text: '방문 날짜 선택',
      entered: false,
    });
  });

  it('returns formatted Korean date when complete ISO value is set', () => {
    expect(resolveDateDisplay('2027-01-16', false, '이사 날짜 선택')).toEqual({
      state: 'filled',
      text: '2027년 1월 16일',
      entered: true,
    });
  });

  it('returns brief Korean incomplete indicator on partial keyboard input', () => {
    expect(resolveDateDisplay('', true, '이사 날짜 선택')).toEqual({
      state: 'incomplete',
      text: INCOMPLETE_DATE_TEXT,
      entered: true,
    });
  });
});

describe('tryShowDatePicker', () => {
  it('calls showPicker and prevents duplicate native click action', () => {
    const showPicker = vi.fn();
    const preventDefault = vi.fn();
    const opened = tryShowDatePicker(
      { disabled: false, readOnly: false, showPicker },
      { defaultPrevented: false, detail: 1, preventDefault },
    );
    expect(opened).toBe(true);
    expect(showPicker).toHaveBeenCalledTimes(1);
    expect(preventDefault).toHaveBeenCalledTimes(1);
  });

  it('falls back cleanly without preventing default when showPicker throws or is missing', () => {
    const preventDefault = vi.fn();
    expect(tryShowDatePicker(
      { disabled: false, readOnly: false, showPicker: () => { throw new Error('NotAllowedError'); } },
      { defaultPrevented: false, detail: 1, preventDefault },
    )).toBe(false);
    expect(preventDefault).not.toHaveBeenCalled();

    expect(tryShowDatePicker(
      { disabled: false, readOnly: false },
      { defaultPrevented: false, detail: 1, preventDefault },
    )).toBe(false);
    expect(preventDefault).not.toHaveBeenCalled();
  });

  it('skips disabled, readOnly, already-prevented, or double-click events', () => {
    const showPicker = vi.fn();
    const preventDefault = vi.fn();
    expect(tryShowDatePicker({ disabled: true, readOnly: false, showPicker }, { defaultPrevented: false, detail: 1, preventDefault })).toBe(false);
    expect(tryShowDatePicker({ disabled: false, readOnly: true, showPicker }, { defaultPrevented: false, detail: 1, preventDefault })).toBe(false);
    expect(tryShowDatePicker({ disabled: false, readOnly: false, showPicker }, { defaultPrevented: true, detail: 1, preventDefault })).toBe(false);
    expect(tryShowDatePicker({ disabled: false, readOnly: false, showPicker }, { defaultPrevented: false, detail: 2, preventDefault })).toBe(false);
    expect(showPicker).not.toHaveBeenCalled();
    expect(preventDefault).not.toHaveBeenCalled();
  });
});

describe('bindDateInput', () => {
  it('synchronizes overlay on programmatic set, input, change, partial keyup, clear, and form reset', async () => {
    const { input, hint, wrapper, form } = createFakeDateControl('이사 날짜 선택');
    const setDate = bindDateInput(input as unknown as HTMLInputElement);

    expect(wrapper.getAttribute('data-date-enhanced')).toBe('');
    expect(hint.textContent).toBe('이사 날짜 선택');
    expect(hint.dataset.dateState).toBe('empty');
    expect(input.hasAttribute('data-date-entered')).toBe(false);

    setDate('2027-01-16');
    expect(input.value).toBe('2027-01-16');
    expect(hint.textContent).toBe('2027년 1월 16일');
    expect(hint.dataset.dateState).toBe('filled');
    expect(input.hasAttribute('data-date-entered')).toBe(true);

    input.value = '';
    input.validity.badInput = true;
    input.dispatchEvent(new Event('keyup'));
    expect(input.value).toBe('');
    expect(hint.textContent).toBe(INCOMPLETE_DATE_TEXT);
    expect(hint.dataset.dateState).toBe('incomplete');
    expect(input.hasAttribute('data-date-entered')).toBe(true);

    input.validity.badInput = false;
    input.value = '2027-12-31';
    input.dispatchEvent(new Event('change'));
    expect(hint.textContent).toBe('2027년 12월 31일');
    expect(hint.dataset.dateState).toBe('filled');

    input.value = '';
    form.dispatchEvent(new Event('reset'));
    await Promise.resolve();
    expect(hint.textContent).toBe('이사 날짜 선택');
    expect(hint.dataset.dateState).toBe('empty');
    expect(input.hasAttribute('data-date-entered')).toBe(false);
  });

  it('invokes showPicker on pointer click and falls back cleanly on error', () => {
    const { input } = createFakeDateControl('방문 날짜 선택');
    bindDateInput(input as unknown as HTMLInputElement);

    const click = new Event('click', { cancelable: true });
    input.dispatchEvent(click);
    expect(input.showPicker).toHaveBeenCalledTimes(1);
    expect(click.defaultPrevented).toBe(true);

    input.showPicker.mockImplementationOnce(() => { throw new Error('blocked'); });
    const fallbackClick = new Event('click', { cancelable: true });
    input.dispatchEvent(fallbackClick);
    expect(fallbackClick.defaultPrevented).toBe(false);
  });
});
