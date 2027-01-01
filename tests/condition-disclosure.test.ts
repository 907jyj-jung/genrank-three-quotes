import { describe, expect, it, vi } from 'vitest';
import { bindConditionDisclosure } from '../src/scripts/workspace-dom';

function createFakeDisclosure({
  withHomeRegion = true,
  desktopMatches = false,
  initialOpen = false,
  initialAria = 'false',
}: {
  withHomeRegion?: boolean;
  desktopMatches?: boolean;
  initialOpen?: boolean;
  initialAria?: string;
} = {}) {
  const detailsTarget = new EventTarget();
  let openState = initialOpen;
  let onOpenObserved: (() => void) | null = null;
  const details = Object.assign(detailsTarget, {
    get open() { return openState; },
    set open(value: boolean) {
      openState = Boolean(value);
    },
  });

  const attrs = new Map<string, string>([['aria-expanded', initialAria]]);
  const homeRegion = withHomeRegion
    ? Object.assign(new EventTarget(), {
        setAttribute(name: string, value: string) { attrs.set(name, value); },
        getAttribute(name: string) { return attrs.get(name) ?? null; },
      })
    : null;

  const desktop = { matches: desktopMatches };
  const focusRegion = vi.fn();

  const disclosure = bindConditionDisclosure({
    details: details as unknown as HTMLDetailsElement,
    homeRegion: homeRegion as unknown as HTMLButtonElement | null,
    desktop,
    focusRegion,
    observeOpen(onChange) {
      onOpenObserved = onChange;
    },
  });

  function clickSummary(fireToggle = false) {
    details.open = !details.open;
    onOpenObserved?.();
    if (fireToggle) details.dispatchEvent(new Event('toggle'));
  }

  return { details, homeRegion, desktop, focusRegion, disclosure, clickSummary };
}

describe('bindConditionDisclosure', () => {
  it('syncs aria-expanded immediately on layout even if initial markup is out of sync', () => {
    const { details, homeRegion, disclosure } = createFakeDisclosure({
      initialOpen: false,
      initialAria: 'true',
    });

    disclosure.layout();
    expect(details.open).toBe(false);
    expect(homeRegion!.getAttribute('aria-expanded')).toBe('false');
  });

  it('updates aria-expanded and open state synchronously on #home-box-side-region click before async toggle fires', () => {
    const { details, homeRegion, desktop, focusRegion, disclosure } = createFakeDisclosure({
      desktopMatches: false,
    });
    disclosure.layout();
    expect(details.open).toBe(false);
    expect(homeRegion!.getAttribute('aria-expanded')).toBe('false');

    // Click without dispatching async <details> toggle event yet
    homeRegion!.dispatchEvent(new Event('click'));
    expect(details.open).toBe(true);
    expect(homeRegion!.getAttribute('aria-expanded')).toBe('true');
    expect(focusRegion).toHaveBeenCalledTimes(1);

    // Desktop/mobile transition before async toggle runs must preserve open state and aria-expanded
    desktop.matches = true;
    disclosure.layout();
    expect(details.open).toBe(true);
    expect(homeRegion!.getAttribute('aria-expanded')).toBe('true');

    desktop.matches = false;
    disclosure.layout();
    expect(details.open).toBe(true);
    expect(homeRegion!.getAttribute('aria-expanded')).toBe('true');

    // Late async toggle event keeps everything consistent
    details.dispatchEvent(new Event('toggle'));
    expect(details.open).toBe(true);
    expect(homeRegion!.getAttribute('aria-expanded')).toBe('true');
  });

  it('keeps aria-expanded synced on summary open/close before async toggle fires and across viewport changes', () => {
    const { details, homeRegion, desktop, disclosure, clickSummary } = createFakeDisclosure({
      desktopMatches: false,
    });
    disclosure.layout();

    // Open via home region button
    homeRegion!.dispatchEvent(new Event('click'));
    expect(details.open).toBe(true);
    expect(homeRegion!.getAttribute('aria-expanded')).toBe('true');

    // Close via summary (MutationObserver microtask runs before async toggle)
    clickSummary(false);
    expect(details.open).toBe(false);
    expect(homeRegion!.getAttribute('aria-expanded')).toBe('false');

    // Switch mobile -> desktop -> mobile while closed
    desktop.matches = true;
    disclosure.layout();
    expect(details.open).toBe(false);
    expect(homeRegion!.getAttribute('aria-expanded')).toBe('false');

    desktop.matches = false;
    disclosure.layout();
    expect(details.open).toBe(false);
    expect(homeRegion!.getAttribute('aria-expanded')).toBe('false');

    // Re-open via summary (with toggle event)
    clickSummary(true);
    expect(details.open).toBe(true);
    expect(homeRegion!.getAttribute('aria-expanded')).toBe('true');

    // Switch mobile -> desktop -> mobile while open
    desktop.matches = true;
    disclosure.layout();
    expect(details.open).toBe(true);
    expect(homeRegion!.getAttribute('aria-expanded')).toBe('true');

    desktop.matches = false;
    disclosure.layout();
    expect(details.open).toBe(true);
    expect(homeRegion!.getAttribute('aria-expanded')).toBe('true');
  });

  it('preserves pre-hydration open state on home page and syncs aria-expanded', () => {
    const { details, homeRegion, disclosure } = createFakeDisclosure({
      desktopMatches: false,
      initialOpen: true,
      initialAria: 'false',
    });

    disclosure.layout();
    expect(details.open).toBe(true);
    expect(homeRegion!.getAttribute('aria-expanded')).toBe('true');
  });

  it('keeps non-home desktop auto-open and mobile preference behavior without homeRegion', () => {
    const { details, desktop, disclosure, clickSummary } = createFakeDisclosure({
      withHomeRegion: false,
      desktopMatches: true,
    });

    disclosure.layout();
    expect(details.open).toBe(true);

    // Desktop -> mobile collapses when user has not explicitly opened on mobile
    desktop.matches = false;
    disclosure.layout();
    expect(details.open).toBe(false);

    // User opens on mobile
    clickSummary(true);
    expect(details.open).toBe(true);

    // Mobile -> desktop -> mobile preserves mobile open state
    desktop.matches = true;
    disclosure.layout();
    expect(details.open).toBe(true);

    desktop.matches = false;
    disclosure.layout();
    expect(details.open).toBe(true);

    // User closes on mobile
    clickSummary(true);
    expect(details.open).toBe(false);
  });
});
