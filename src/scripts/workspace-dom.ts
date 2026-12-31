import { resolveDateDisplay, tryShowDatePicker } from '../lib/date-display';
import type { Snapshot } from '../lib/schema';
import type { Stage, WorkspaceState } from '../lib/workspace';

export type WorkspaceDom = {
  root: HTMLElement;
  snapshot: Snapshot;
  state: WorkspaceState;
  get<T extends HTMLElement = HTMLElement>(selector: string): T;
  all<T extends HTMLElement = HTMLElement>(selector: string): T[];
  persist(stage?: Stage): void;
  announce(message: string): void;
};

export function note(element: HTMLElement, message: string) {
  element.textContent = message;
  element.hidden = !message;
}

export function bindDateInput(input: HTMLInputElement) {
  const wrapper = input.closest<HTMLElement>('.date-input');
  const hint = wrapper?.querySelector<HTMLElement>('.date-hint') ?? null;
  const placeholder = hint?.dataset.placeholder ?? hint?.textContent?.trim() ?? '';
  if (hint && !hint.dataset.placeholder) hint.dataset.placeholder = placeholder;
  wrapper?.setAttribute('data-date-enhanced', '');

  const update = () => {
    const display = resolveDateDisplay(input.value, input.validity.badInput, placeholder);
    input.toggleAttribute('data-date-entered', display.entered);
    if (hint) {
      hint.textContent = display.text;
      hint.dataset.dateState = display.state;
    }
  };

  input.addEventListener('input', update);
  input.addEventListener('change', update);
  input.addEventListener('keyup', update);
  input.addEventListener('blur', update);
  input.addEventListener('click', (event) => {
    tryShowDatePicker(input, event);
  });
  input.form?.addEventListener('reset', () => {
    queueMicrotask(update);
  });

  update();

  return (value: string) => {
    input.value = value;
    update();
  };
}
