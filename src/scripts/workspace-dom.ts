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

export type ConditionDisclosureOptions = {
  details: Pick<HTMLDetailsElement, 'open' | 'addEventListener'>;
  homeRegion: Pick<HTMLButtonElement, 'addEventListener' | 'setAttribute' | 'focus'> | null;
  desktop: Pick<MediaQueryList, 'matches'>;
  focusRegion: () => void;
  observeOpen?: (onChange: () => void) => void;
};

export function bindConditionDisclosure({
  details,
  homeRegion,
  desktop,
  focusRegion,
  observeOpen,
}: ConditionDisclosureOptions) {
  let conditionsOpen = (!desktop.matches || Boolean(homeRegion)) && details.open;
  let syncingFromLayout = false;

  function syncAria() {
    homeRegion?.setAttribute('aria-expanded', String(details.open));
  }

  function syncFromDetails() {
    if (!syncingFromLayout && (!desktop.matches || homeRegion)) {
      conditionsOpen = details.open;
    }
    syncAria();
  }

  function layout() {
    const nextOpen = (desktop.matches && !homeRegion) || conditionsOpen;
    syncingFromLayout = true;
    try {
      if (details.open !== nextOpen) details.open = nextOpen;
    } finally {
      syncingFromLayout = false;
    }
    syncAria();
  }

  details.addEventListener('toggle', syncFromDetails);
  if (observeOpen) {
    observeOpen(syncFromDetails);
  } else if (typeof MutationObserver !== 'undefined' && typeof Node !== 'undefined' && details instanceof Node) {
    new MutationObserver(syncFromDetails).observe(details, { attributes: true, attributeFilter: ['open'] });
  }
  if (homeRegion) {
    homeRegion.addEventListener('click', () => {
      const nextOpen = !details.open;
      details.open = nextOpen;
      conditionsOpen = nextOpen;
      syncAria();
      if (nextOpen) {
        focusRegion();
      } else {
        homeRegion.focus();
      }
    });
  }

  return { layout, syncAria };
}
