import { STORAGE_KEY, type WorkspaceState } from './workspace';

export function saveWorkspace(storage: Pick<Storage, 'setItem'>, state: WorkspaceState, weekStart: string) {
  const savedCardIds = state.cards.flatMap((card) => card?.id ? [card.id] : []);
  storage.setItem(STORAGE_KEY, JSON.stringify({ ...state, savedWeekStart: weekStart, savedCardIds }));
  state.savedWeekStart = weekStart;
  state.savedCardIds = savedCardIds;
}
