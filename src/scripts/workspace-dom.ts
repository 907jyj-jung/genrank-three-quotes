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
  const update = () => input.toggleAttribute('data-date-entered', !!input.value || input.validity.badInput);
  input.addEventListener('input', update);
  input.addEventListener('blur', update);
  return (value: string) => {
    input.value = value;
    update();
  };
}
