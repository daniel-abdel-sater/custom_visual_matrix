// Auto-focus lifecycle (/map-pbi-auto-focus-lifecycle).
// Centralizes all focus triggers (data load, select, external filter, search, reset)
// through one pluggable manager. HeatMap wires it to cell focus + group bounds scroll.

export interface FocusableItem {
  id: string;
  [key: string]: unknown;
}

export interface AutoFocusConfig<T extends FocusableItem> {
  focusItemFn: (item: T) => void;
  focusItemsFn: (items: T[]) => void;
  defocusFn: () => void;
  getPaddingFn?: () => { top: number; left: number; bottom: number; right: number };
  onAfterFocusFn?: (item: T | null) => void;
  minWaitMs?: number;
}

export class AutoFocusManager<T extends FocusableItem> {
  private hasLoadedData = false;
  private focusFromExternal = false;
  private lastDataHash = "";
  private lastFocusedId: string | null = null;
  private pendingAction: number | null = null;

  constructor(private config: AutoFocusConfig<T>) {}

  /** Called on every update() after parse. Returns true if the data hash changed. */
  onDataUpdate(items: T[]): boolean {
    const hash = items.map(i => i.id).join("|");
    const changed = hash !== this.lastDataHash;
    this.lastDataHash = hash;
    if (items.length > 0 && !this.hasLoadedData) this.hasLoadedData = true;
    return changed;
  }

  /** External cross-filter narrowed the set. If single item remains \u2192 focus it.
   *  If multiple \u2192 focus the group. If filter cleared \u2192 defocus. */
  onExternalFilter(filteredItems: T[], allItems: T[]): void {
    if (filteredItems.length === 0 || filteredItems.length === allItems.length) {
      this.defocus();
      return;
    }
    this.focusFromExternal = true;
    try {
      if (filteredItems.length === 1) this.focusItem(filteredItems[0]);
      else this.focusItems(filteredItems);
    } finally {
      setTimeout(() => { this.focusFromExternal = false; }, 0);
    }
  }

  onItemSelect(item: T): void { this.focusItem(item); }
  onItemDeselect(): void { this.defocus(); }
  onReset(): void { this.lastFocusedId = null; this.defocus(); }

  focusItem(item: T): void {
    this.lastFocusedId = item.id;
    this.config.focusItemFn(item);
    this.schedulePostFocus(item);
  }

  focusGroup(items: T[]): void {
    this.lastFocusedId = null;
    this.focusItems(items);
  }

  focusItems(items: T[]): void {
    this.config.focusItemsFn(items);
    this.schedulePostFocus(null);
  }

  defocus(): void {
    if (this.lastFocusedId === null && this.pendingAction === null) return;
    this.lastFocusedId = null;
    this.cancelPending();
    this.config.defocusFn();
  }

  private schedulePostFocus(item: T | null): void {
    this.cancelPending();
    if (!this.config.onAfterFocusFn) return;
    const minWait = this.config.minWaitMs ?? 400;
    this.pendingAction = window.setTimeout(() => {
      this.pendingAction = null;
      this.config.onAfterFocusFn!(item);
    }, minWait);
  }

  private cancelPending(): void {
    if (this.pendingAction !== null) {
      clearTimeout(this.pendingAction);
      this.pendingAction = null;
    }
  }

  isFromExternal(): boolean { return this.focusFromExternal; }
  isFocused(): boolean { return this.lastFocusedId !== null; }
  getFocusedId(): string | null { return this.lastFocusedId; }
}
