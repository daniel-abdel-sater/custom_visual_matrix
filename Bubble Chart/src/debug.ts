/**
 * Build-time DEBUG flag. Set to `true` ONLY during development.
 *
 * When `false` (release / AppSource):
 *   - All `console.log` / `console.warn` calls in this visual are no-ops
 *   - The diagnostic overlay (double-click to toggle) is fully suppressed —
 *     no DOM created, no event listener attached
 *
 * When `true` (development):
 *   - Per-update parser + manager diagnostics print to the browser console
 *   - The green diagnostic overlay can be toggled via double-click on the visual
 *
 * Microsoft AppSource certification requires a silent console during normal
 * operation. Keep this `false` in every committed release.
 */
export const DEBUG = false;
