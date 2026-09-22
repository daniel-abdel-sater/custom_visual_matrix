import { Op, FieldMode, SlicerState, Defaults, OP_CYCLE, OP_LABEL, OP_LABEL_DATE, OP_SYM } from "./types";
import { snapNumeric, snapToDay, DAY_MS, toMs, toIso, formatDateDisplay } from "./filter";
import { VisualSettings } from "./settings";

export interface SlicerOptions {
    container:   HTMLElement;
    mode:        FieldMode;
    state:       SlicerState;
    defaults:    Defaults;
    domain:      [number, number] | [string, string];
    settings:    VisualSettings;
    dark:        boolean;
    /** Subset of OP_CYCLE that the operator pill cycles through. */
    enabledOps:  Op[];
    /** Operator used when no persisted state exists or the saved op is disabled. */
    defaultOp:   Op;
    /** Sorted unique values from the bound column (numeric values, or
     *  ms-since-epoch for dates). When length is small (≤ DISCRETE_THRESHOLD)
     *  the slicer switches to discrete mode: thumbs snap to these actual
     *  values, ticks render at value positions, keyboard arrows step by 1. */
    discreteValues: number[];
    onFilter:    (state: SlicerState) => void;
    onPersist:   (state: SlicerState) => void;
}

const TICK_COUNT = 11;
const THUMB_PAD  = 8;    // base px from each track edge (multiplied by --scale at runtime)
/** When the bound column has this many unique values or fewer, switch to
 *  DISCRETE mode: thumbs snap to actual values, ticks render at value
 *  positions. Beyond this count, the slider behaves continuously and snaps
 *  to range-based steps (10 / 1 / 0.01) for performance + readability. */
const DISCRETE_THRESHOLD = 50;

// ─── SVG icon helpers ─────────────────────────────────────────────────────────
function makeSvg(path: string, viewBox = "0 0 16 16"): SVGSVGElement {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", viewBox);
    svg.setAttribute("fill", "currentColor");
    svg.setAttribute("aria-hidden", "true");
    const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
    p.setAttribute("d", path);
    svg.appendChild(p);
    return svg;
}

// Eraser icon
const ICON_ERASER = "M9.04 2.96a1.5 1.5 0 0 1 2.12 0l1.88 1.88a1.5 1.5 0 0 1 0 2.12L7.5 12.5H12a.5.5 0 0 1 0 1H4a.5.5 0 0 1-.35-.85l5.39-9.69zm1.41.71a.5.5 0 0 0-.71 0L4.56 11h2.08l5.35-5.35a.5.5 0 0 0 0-.7L10.45 3.67z";
// Restore / circular arrow
const ICON_RESTORE = "M8 3a5 5 0 1 0 4.546 2.914.5.5 0 0 1 .908-.417A6 6 0 1 1 8 2v1z M8 4.466V.534a.25.25 0 0 1 .41-.192l2.36 1.966c.12.1.12.284 0 .384L8.41 4.658A.25.25 0 0 1 8 4.466z";
// Cancel ×
const ICON_CANCEL = "M4.293 4.293a1 1 0 0 1 1.414 0L8 6.586l2.293-2.293a1 1 0 1 1 1.414 1.414L9.414 8l2.293 2.293a1 1 0 0 1-1.414 1.414L8 9.414l-2.293 2.293a1 1 0 0 1-1.414-1.414L6.586 8 4.293 5.707a1 1 0 0 1 0-1.414z";

export class NumericSlicer {
    private container:    HTMLElement;
    private root:         HTMLElement | null = null;
    private mode:         FieldMode;
    private state:        SlicerState;
    private defaults:     Defaults;
    private domain:       [number, number];
    private settings:     VisualSettings;
    private dark:         boolean;
    private enabledOps:   Op[] = OP_CYCLE.slice();
    private defaultOp:    Op  = "between";
    /** Sorted unique values from the column; drives discrete-mode snap. */
    private discreteValues: number[] = [];
    private onFilter:     (s: SlicerState) => void;
    private onPersist:    (s: SlicerState) => void;

    private filterTimer:  ReturnType<typeof setTimeout> | null = null;
    private menuOpen:     boolean = false;

    /** Keys of recently committed states. Used to detect stale round-trip
     *  echoes: applyJsonFilter and persistProperties are separate async PBI
     *  calls and each triggers update(), so an older commit's metadata can
     *  arrive AFTER a newer commit has fired locally. Without this guard,
     *  the slicer briefly flickers backward to the stale value. */
    private _recentCommits: string[] = [];
    private outsideHandler: ((e: MouseEvent) => void) | null = null;
    private escHandler:   ((e: KeyboardEvent) => void) | null = null;

    constructor(opts: SlicerOptions) {
        this.container  = opts.container;
        this.mode       = opts.mode;
        this.state      = { ...opts.state };
        this.defaults   = { ...opts.defaults };
        this.domain     = this.normalizeDomain(opts.domain, opts.mode);
        this.settings   = opts.settings;
        this.dark       = opts.dark;
        this.enabledOps     = opts.enabledOps.length ? opts.enabledOps : OP_CYCLE.slice();
        this.defaultOp      = opts.defaultOp;
        this.discreteValues = opts.discreteValues ?? [];
        this.onFilter       = opts.onFilter;
        this.onPersist      = opts.onPersist;
        this.render();
    }

    // ── Public update — called from visual.ts on each PBI update ──────────────
    //
    // Three-tier render pipeline:
    //   Tier 1 (rebuild) — DOM structure changed: mode, op, hasValue, menuOpen,
    //                       or first render. Destroys + recreates everything.
    //   Tier 3 (patch)   — same structure, only values / settings changed.
    //                       In-place input value + thumb position + class updates.
    //
    // Filter commits trigger PBI to fire update() back to the visual; that
    // round-trip used to cause a full rebuild and a visible blink. With the
    // patch tier it's a no-op.
    update(opts: SlicerOptions): void {
        const prevOp    = this.state.op;
        const prevMode  = this.mode;
        const prevState = { ...this.state };

        // ── Stale-echo detection ─────────────────────────────────────────
        // applyJsonFilter and persistProperties are SEPARATE async calls. When
        // two commits happen in quick succession (drag → pause → drag), the
        // OLDER commit's update() can arrive AFTER the newer commit has
        // already updated local state. If we blindly apply opts.state, the
        // input flickers backward.
        //
        // Detect this: if incoming state matches a recent commit but is NOT
        // the local state, it's a stale echo. Keep local, ignore opts state.
        const incomingKey = `${opts.state.op}|${opts.state.a}|${opts.state.b}`;
        const localKey    = `${prevOp}|${prevState.a}|${prevState.b}`;
        const isStaleEcho =
            incomingKey !== localKey &&
            this._recentCommits.includes(incomingKey) &&
            this._recentCommits[this._recentCommits.length - 1] === localKey;

        // Always apply non-state updates (mode/domain/settings/dark/defaults).
        this.mode           = opts.mode;
        this.defaults       = { ...opts.defaults };
        this.domain         = this.normalizeDomain(opts.domain, opts.mode);
        this.settings       = opts.settings;
        this.dark           = opts.dark;
        this.enabledOps     = opts.enabledOps.length ? opts.enabledOps : OP_CYCLE.slice();
        this.defaultOp      = opts.defaultOp;
        this.discreteValues = opts.discreteValues ?? [];

        if (!isStaleEcho) {
            this.state = { ...opts.state };
        }

        // hasValue is intentionally NOT part of the structural check — the
        // × button is always rendered into the DOM and toggled via the
        // `nsl-hidden` class on the patch path. Including hasValue here was
        // fragile because the stale-echo guard suppresses the overwrite that
        // would otherwise cause the transition, leaving × stuck hidden.
        const structuralChange =
            !this.root ||
            this.menuOpen ||
            prevMode !== opts.mode ||
            prevOp   !== this.state.op;

        if (structuralChange) {
            this.menuOpen = false;
            this.render();
        } else {
            this.patchUpdate();
        }
    }

    // ── In-place patch (Tier 3) — same DOM, refresh values + positions + classes
    private patchUpdate(): void {
        if (!this.root) return;

        // Input values — fall back to display fallback when state is empty
        const inputs    = this.root.querySelectorAll<HTMLInputElement>(".nsl-input");
        const displayA  = this.state.a || this.getDisplayFallback("a");
        const displayB  = this.state.b || this.getDisplayFallback("b");
        if (inputs[0] && inputs[0].value !== displayA) inputs[0].value = displayA;
        if (inputs[1] && inputs[1].value !== displayB) inputs[1].value = displayB;

        // Rebuild ticks if the count has changed (e.g., data flipped between
        // discrete and continuous modes, or the discrete-value set changed).
        const ticksEl = this.root.querySelector<HTMLElement>(".nsl-ticks");
        if (ticksEl && ticksEl.children.length !== this.getTickCount()) {
            this.populateTicks(ticksEl);
        }

        // Thumb + fill positions (CSS-only, no DOM creation)
        const wrap = this.root.querySelector<HTMLElement>(".nsl-slider-wrap");
        if (wrap) this.positionSlider(wrap);

        // Size + invalid class (cheap toggle)
        const size = this.settings?.appearance?.size?.value?.value as string | undefined;
        this.root.classList.toggle("nsl-sm", size === "sm");
        this.root.classList.toggle("nsl-invalid", this.isInvalid());

        // × button visibility — purely class-based, no DOM rebuild
        this.updateClearVisibility();
    }

    /** Toggle the × button's visibility class based on whether any state
     *  value is set. Called from patchUpdate, setAndSync, and the input
     *  event handler so the × appears/disappears live without requiring a
     *  structural rebuild (which the stale-echo guard can suppress). */
    private updateClearVisibility(): void {
        if (!this.root || this.menuOpen) return;
        const clearBtn = this.root.querySelector<HTMLElement>(".nsl-clear");
        if (!clearBtn) return;
        const hasValue = !!(this.state.a || this.state.b);
        clearBtn.classList.toggle("nsl-hidden", !hasValue);
    }

    // ── Normalise domain to [number, number] in ms for dates ─────────────────
    private normalizeDomain(domain: [number, number] | [string, string], mode: FieldMode): [number, number] {
        if (mode === "date") {
            const a = toMs(domain[0] as string) ?? 0;
            const b = toMs(domain[1] as string) ?? DAY_MS * 365;
            return [a, b];
        }
        return domain as [number, number];
    }

    // ── Sanitise raw string input ─────────────────────────────────────────────
    private sanitize(v: string): string {
        const dec = this.settings.appearance.decimals.value;
        if (dec) {
            return v.replace(/[^0-9.\-]/g, "")
                    .replace(/(?!^)-/g, "")
                    .replace(/(\..*?)\./g, "$1");
        }
        return v.replace(/[^0-9\-]/g, "").replace(/(?!^)-/g, "");
    }

    /** Read --scale from the rendered element (cascades from .cs-root).
     *  Used to align JS-computed thumb positions with the LESS-scaled track. */
    private getScale(): number {
        if (!this.root) return 1;
        const v = getComputedStyle(this.root).getPropertyValue("--scale").trim();
        const n = parseFloat(v);
        return n > 0 ? n : 1;
    }

    /** Are we in discrete mode? True when the bound column has at most
     *  DISCRETE_THRESHOLD unique values — thumbs snap to those values and
     *  ticks render at value positions. */
    private isDiscrete(): boolean {
        return this.discreteValues.length > 1 && this.discreteValues.length <= DISCRETE_THRESHOLD;
    }

    /** Find the index of the discrete value closest to `n`. */
    private nearestDiscreteIndex(n: number): number {
        const dv = this.discreteValues;
        let idx = 0;
        let best = Infinity;
        for (let i = 0; i < dv.length; i++) {
            const d = Math.abs(n - dv[i]);
            if (d < best) { best = d; idx = i; }
        }
        return idx;
    }

    /** How many ticks the slider track should have right now. */
    private getTickCount(): number {
        return this.isDiscrete() ? this.discreteValues.length : TICK_COUNT;
    }

    /** Wipe the .nsl-ticks container and re-populate with the current tick
     *  count. Called on initial render and from patchUpdate when the count
     *  changes (e.g., when data values change and switch the slicer between
     *  continuous and discrete modes). */
    private populateTicks(ticksEl: HTMLElement): void {
        while (ticksEl.firstChild) ticksEl.removeChild(ticksEl.firstChild);
        const count = this.getTickCount();
        const denom = Math.max(1, count - 1);
        for (let i = 0; i < count; i++) {
            const tick = document.createElement("div");
            tick.className = "nsl-tick";
            tick.style.left = `${(i / denom) * 100}%`;
            ticksEl.appendChild(tick);
        }
    }

    private isInvalid(): boolean {
        const { op, a, b } = this.state;
        if (op !== "between") return false;
        const an = this.parseValue(a);
        const bn = this.parseValue(b);
        if (an == null || bn == null) return false;
        return an > bn;
    }

    // ── Parse stored string value → internal number (ms for date) ────────────
    private parseValue(v: string): number | null {
        if (!v) return null;
        if (this.mode === "date") {
            return toMs(v);
        }
        const n = parseFloat(v);
        return isNaN(n) ? null : n;
    }

    // ── Value → 0-1 ratio within domain ──────────────────────────────────────
    private toRatio(n: number): number {
        if (this.isDiscrete()) {
            // Discrete: ratio = index of nearest value, evenly spaced
            const idx = this.nearestDiscreteIndex(n);
            return idx / (this.discreteValues.length - 1);
        }
        const [lo, hi] = this.domain;
        if (hi === lo) return 0;
        return Math.max(0, Math.min(1, (n - lo) / (hi - lo)));
    }

    // ── ratio → domain value (snapped) ───────────────────────────────────────
    private fromRatio(ratio: number): number {
        if (this.isDiscrete()) {
            // Discrete: round to nearest value index, return that exact value
            const len = this.discreteValues.length;
            const idx = Math.max(0, Math.min(len - 1, Math.round(ratio * (len - 1))));
            return this.discreteValues[idx];
        }
        const [lo, hi] = this.domain;
        const raw = lo + ratio * (hi - lo);
        if (this.mode === "date") return snapToDay(raw);
        return snapNumeric(raw, this.domain);
    }

    // ── Format a domain number back to display string ─────────────────────────
    private formatValue(n: number): string {
        if (this.mode === "date") return toIso(n);
        const dec = this.settings.appearance.decimals.value;
        return dec ? String(n) : String(Math.round(n));
    }

    /** Display fallback for an input bound to `a` or `b` when state is empty.
     *  Precedence: captured Default Selection measure value (only if it lies
     *  inside the current domain) → domain edge. Defaults outside the current
     *  domain (e.g., after an external cross-filter shrinks the data range)
     *  are skipped so the displayed values stay consistent with the slider
     *  track. */
    private getDisplayFallback(bind: "a" | "b"): string {
        const [domMin, domMax] = this.domain;
        const def = bind === "a" ? this.defaults.a : this.defaults.b;
        if (def) {
            const defNum = this.parseValue(def);
            if (defNum != null && defNum >= domMin && defNum <= domMax) {
                return def;
            }
        }
        const n = bind === "a" ? domMin : domMax;
        return this.mode === "date" ? toIso(n) : this.formatValue(n);
    }

    // ── Operator labels ───────────────────────────────────────────────────────
    private opLabel(op: Op): string {
        return this.mode === "date" ? OP_LABEL_DATE[op] : OP_LABEL[op];
    }

    // ── Build and mount the full DOM ─────────────────────────────────────────
    private render(): void {
        // Clean up old handlers before re-render
        this.teardownOutsideHandler();

        while (this.container.firstChild) this.container.removeChild(this.container.firstChild);

        const { op, a, b } = this.state;
        const size = this.settings.appearance.size?.value?.value ?? "md";
        const hasValue = !!(a || b);
        const invalid  = this.isInvalid();

        const root = document.createElement("div");
        root.className = "nsl" + (size === "sm" ? " nsl-sm" : "") + (invalid ? " nsl-invalid" : "");
        this.root = root;

        // — Operator pill —
        const pill = document.createElement("button");
        pill.className = "nsl-operator-pill";
        pill.setAttribute("role", "button");
        pill.setAttribute("aria-label", `Filter operator: ${this.opLabel(op)}. Click to cycle.`);
        pill.setAttribute("type", "button");

        const sym = document.createElement("span");
        sym.className = "nsl-sym";
        sym.textContent = OP_SYM[op];

        const label = document.createElement("span");
        label.className = "nsl-label";
        label.textContent = this.opLabel(op);

        const caret = document.createElement("span");
        caret.className = "nsl-caret";
        caret.textContent = "⇅";

        pill.appendChild(sym);
        pill.appendChild(label);
        pill.appendChild(caret);

        pill.addEventListener("click", () => this.cycleOp());
        pill.addEventListener("keydown", (e) => {
            if (e.key === "Enter" || e.key === " ") { e.preventDefault(); this.cycleOp(); }
        });

        // — Divider —
        const divider = document.createElement("span");
        divider.className = "nsl-divider";

        // — Slider area —
        const area = document.createElement("div");
        area.className = "nsl-slider-area";

        // Input A (always shown)
        const inputA = this.makeInput("a", a);
        area.appendChild(inputA);

        // Slider
        const sliderWrap = this.makeSlider();
        area.appendChild(sliderWrap);

        // Input B (Between only) — no "and" label, the dual thumbs already convey the range
        if (op === "between") {
            const inputB = this.makeInput("b", b);
            area.appendChild(inputB);
        }

        // Clear / reset button — always rendered into the DOM; visibility is
        // controlled by the `nsl-hidden` class on the patch path. This avoids
        // a structural rebuild whenever hasValue toggles, which is fragile
        // (stale-echo guard suppresses overwrites, so the hasValue transition
        // doesn't fire and a render-based × never gets added).
        if (this.menuOpen) {
            area.appendChild(this.makeInlineMenu());
        } else {
            const clearBtn = this.makeClearBtn();
            if (!hasValue) clearBtn.classList.add("nsl-hidden");
            area.appendChild(clearBtn);
        }

        root.appendChild(pill);
        root.appendChild(divider);
        root.appendChild(area);

        this.container.appendChild(root);
    }

    // ── Input element ─────────────────────────────────────────────────────────
    private makeInput(bind: "a" | "b", value: string): HTMLInputElement {
        const inp = document.createElement("input") as HTMLInputElement;
        inp.className = "nsl-input";

        // Display the state value if set, otherwise fall back to the default
        // measure value or domain edge — inputs are never visually blank.
        const displayValue = value || this.getDisplayFallback(bind);

        if (this.mode === "date") {
            inp.type = "date";
            inp.setAttribute("data-mode", "date");
            inp.value = displayValue;
        } else {
            inp.type = "text";
            inp.setAttribute("inputmode", this.settings.appearance.decimals.value ? "decimal" : "numeric");
            inp.setAttribute("data-bind", bind);
            inp.value = displayValue;
        }

        inp.setAttribute("aria-label", bind === "a" ? "Lower bound" : "Upper bound");

        inp.addEventListener("input", () => {
            if (this.mode === "date") {
                this.state[bind] = inp.value;
            } else {
                this.state[bind] = this.sanitize(inp.value);
                inp.value = this.state[bind];
            }
            this.updateSliderPositions();
            this.updateClearVisibility();
            this.scheduleFilter();
        });

        inp.addEventListener("blur", () => {
            if (this.mode === "date") {
                // If the user cleared the date input, snap display back to fallback
                if (!this.state[bind]) inp.value = this.getDisplayFallback(bind);
                return;
            }
            // Numeric: collapse malformed values on blur; if empty, restore fallback display
            const n = parseFloat(this.state[bind]);
            if (!isNaN(n)) {
                const dec = this.settings.appearance.decimals.value;
                this.state[bind] = dec ? String(n) : String(Math.round(n));
                inp.value = this.state[bind];
            } else {
                // Empty or malformed → display fallback (state stays empty so the
                // filter-side open-bound logic in visual.ts still applies).
                inp.value = this.getDisplayFallback(bind);
            }
        });

        inp.addEventListener("keydown", (e) => {
            if (e.key === "Escape") { inp.blur(); return; }

            // ArrowUp / ArrowDown — step the value by one snap-unit (numeric:
            // range-aware step from §2.3; date: 1 day). Holding Shift bumps
            // the step ×10 for faster traversal.
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                const direction = e.key === "ArrowUp" ? 1 : -1;
                const stepped = this.stepValue(bind, direction, e.shiftKey);
                if (stepped != null) {
                    e.preventDefault();
                    this.state[bind] = stepped;
                    inp.value = stepped;
                    this.updateSliderPositions();
                    this.scheduleFilter();
                }
            }
        });

        return inp;
    }

    /** Step the value bound to `a` or `b` by one snap-unit (or 10× with shift).
     *  Returns the formatted new value (clamped to domain), or `null` on
     *  parse failure. Used by the input ArrowUp/ArrowDown handler. */
    private stepValue(bind: "a" | "b", direction: 1 | -1, shift: boolean): string | null {
        const current = this.state[bind] || this.getDisplayFallback(bind);
        const currentNum = this.parseValue(current);
        if (currentNum == null) return null;

        let newNum: number;

        if (this.isDiscrete()) {
            // Discrete: step to the next/previous actual value (shift skips 10)
            const dv = this.discreteValues;
            let idx = this.nearestDiscreteIndex(currentNum);
            const stride = shift ? 10 : 1;
            idx = Math.max(0, Math.min(dv.length - 1, idx + direction * stride));
            newNum = dv[idx];
        } else {
            const multiplier = shift ? 10 : 1;
            if (this.mode === "date") {
                newNum = currentNum + direction * DAY_MS * multiplier;
            } else {
                const range = Math.abs(this.domain[1] - this.domain[0]);
                const baseStep = range > 200 ? 10 : range > 20 ? 1 : 0.01;
                newNum = currentNum + direction * baseStep * multiplier;
            }
        }

        // Clamp to domain
        newNum = Math.max(this.domain[0], Math.min(this.domain[1], newNum));
        return this.formatValue(newNum);
    }

    // ── Slider track + thumbs ──────────────────────────────────────────────────
    private makeSlider(): HTMLElement {
        const wrap = document.createElement("div");
        wrap.className = "nsl-slider-wrap";

        const track = document.createElement("div");
        track.className = "nsl-track";

        // Fill bar
        const fill = document.createElement("div");
        fill.className = "nsl-track-fill";
        track.appendChild(fill);

        // Ticks — count matches discrete value count when in discrete mode,
        // else falls back to the constant 11 for continuous ranges.
        const ticksEl = document.createElement("div");
        ticksEl.className = "nsl-ticks";
        this.populateTicks(ticksEl);
        wrap.appendChild(ticksEl);
        wrap.appendChild(track);

        // Thumbs
        const op = this.state.op;
        const thumbA = this.makeThumb(0, "a");
        wrap.appendChild(thumbA);
        if (op === "between") {
            const thumbB = this.makeThumb(1, "b");
            wrap.appendChild(thumbB);
        }

        // Click on track → jump nearest thumb
        wrap.addEventListener("pointerdown", (e) => {
            const target = e.target as HTMLElement;
            if (target.classList.contains("nsl-thumb")) return;
            e.preventDefault();
            const rect = wrap.getBoundingClientRect();
            const pad = THUMB_PAD * this.getScale();
            const usableW = rect.width - pad * 2;
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left - pad) / usableW));
            const val = this.fromRatio(ratio);
            const valStr = this.formatValue(val);

            if (op === "between") {
                // Jump nearest thumb
                const aVal = this.parseValue(this.state.a) ?? this.domain[0];
                const bVal = this.parseValue(this.state.b) ?? this.domain[1];
                const distA = Math.abs(val - aVal);
                const distB = Math.abs(val - bVal);
                if (distA <= distB) {
                    this.setAndSync("a", valStr);
                } else {
                    this.setAndSync("b", valStr);
                }
            } else {
                this.setAndSync("a", valStr);
            }
        });

        this.positionSlider(wrap);
        return wrap;
    }

    // ── Thumb element with drag ─────────────────────────────────────────────────
    private makeThumb(idx: number, bind: "a" | "b"): HTMLElement {
        const thumb = document.createElement("div");
        thumb.className = "nsl-thumb";
        thumb.setAttribute("role", "slider");
        thumb.tabIndex = 0;

        const [domMin, domMax] = this.domain;
        const curVal = this.parseValue(this.state[bind]) ?? domMin;
        thumb.setAttribute("aria-valuemin", this.mode === "date" ? toIso(domMin) : String(domMin));
        thumb.setAttribute("aria-valuemax", this.mode === "date" ? toIso(domMax) : String(domMax));
        thumb.setAttribute("aria-valuenow", this.mode === "date" ? this.state[bind] : this.state[bind]);

        // Position — uses var(--scale) so thumb aligns with LESS-scaled track at any scale
        const ratio = this.toRatio(curVal);
        thumb.style.left = `calc(var(--scale, 1) * ${THUMB_PAD}px + (100% - var(--scale, 1) * ${THUMB_PAD * 2}px) * ${ratio})`;

        // Drag
        thumb.addEventListener("pointerdown", (e) => {
            e.preventDefault();
            e.stopPropagation();
            thumb.setPointerCapture(e.pointerId);
            thumb.classList.add("dragging");

            const wrap = thumb.parentElement!;

            const onMove = (ev: PointerEvent) => {
                const rect = wrap.getBoundingClientRect();
                const pad = THUMB_PAD * this.getScale();
                const usableW = rect.width - pad * 2;
                const ratio = Math.max(0, Math.min(1, (ev.clientX - rect.left - pad) / usableW));
                const val = this.fromRatio(ratio);
                this.setAndSync(bind, this.formatValue(val));
            };

            const onUp = () => {
                thumb.classList.remove("dragging");
                thumb.removeEventListener("pointermove", onMove);
                thumb.removeEventListener("pointerup", onUp);
                this.scheduleFilter(0);
            };

            thumb.addEventListener("pointermove", onMove);
            thumb.addEventListener("pointerup", onUp);
        });

        // Keyboard — in discrete mode arrows step value-by-value through the
        // unique data values; in continuous mode they step by the range-aware
        // snap unit (10 / 1 / 0.01 px or 1 day for date mode).
        thumb.addEventListener("keydown", (e) => {
            let cur = this.parseValue(this.state[bind]) ?? this.domain[0];

            if (this.isDiscrete()) {
                const dv = this.discreteValues;
                let idx = this.nearestDiscreteIndex(cur);
                if      (e.key === "ArrowRight" || e.key === "ArrowUp")   idx = Math.min(idx + 1, dv.length - 1);
                else if (e.key === "ArrowLeft"  || e.key === "ArrowDown") idx = Math.max(idx - 1, 0);
                else if (e.key === "Home")                                idx = 0;
                else if (e.key === "End")                                 idx = dv.length - 1;
                else return;
                cur = dv[idx];
            } else {
                const step = this.mode === "date" ? DAY_MS : this.computeKeyStep();
                if      (e.key === "ArrowRight" || e.key === "ArrowUp")   cur = Math.min(cur + step, this.domain[1]);
                else if (e.key === "ArrowLeft"  || e.key === "ArrowDown") cur = Math.max(cur - step, this.domain[0]);
                else if (e.key === "Home")                                cur = this.domain[0];
                else if (e.key === "End")                                 cur = this.domain[1];
                else return;
            }

            e.preventDefault();
            this.setAndSync(bind, this.formatValue(cur));
            this.scheduleFilter(0);
        });

        return thumb;
    }

    private computeKeyStep(): number {
        const range = Math.abs(this.domain[1] - this.domain[0]);
        return range > 200 ? 10 : range > 20 ? 1 : 0.01;
    }

    // ── Set value + sync input element + re-position slider ──────────────────
    private setAndSync(bind: "a" | "b", valStr: string): void {
        this.state[bind] = valStr;
        // Update the corresponding input element without re-rendering everything
        if (this.root) {
            const inputs = this.root.querySelectorAll<HTMLInputElement>(".nsl-input");
            inputs.forEach((inp) => {
                const b = inp.getAttribute("data-bind");
                if (b === bind || (this.mode === "date" && bind === "a" && inputs[0] === inp) || (this.mode === "date" && bind === "b" && inputs[1] === inp)) {
                    if (inp.value !== valStr) inp.value = valStr;
                }
            });
            const wrap = this.root.querySelector<HTMLElement>(".nsl-slider-wrap");
            if (wrap) this.positionSlider(wrap);
            this.updateClearVisibility();
        }
        this.scheduleFilter();
    }

    // ── Re-position fill + thumbs in existing slider ─────────────────────────
    private updateSliderPositions(): void {
        if (!this.root) return;
        const wrap = this.root.querySelector<HTMLElement>(".nsl-slider-wrap");
        if (wrap) this.positionSlider(wrap);
    }

    private positionSlider(wrap: HTMLElement): void {
        const { op, a, b } = this.state;
        const [domMin, domMax] = this.domain;

        // Thumbs use the same fallback chain as inputs (state → Default
        // Selection measure → domain edge). Without this, inputs show the
        // captured defaults (e.g. 4 and 20) but thumbs sit at the domain
        // edges, making the slicer look like the full range is selected.
        const aSource = a || this.getDisplayFallback("a");
        const bSource = b || this.getDisplayFallback("b");
        const aVal = this.parseValue(aSource) ?? domMin;
        const bVal = op === "between" ? (this.parseValue(bSource) ?? domMax) : null;

        const ratioA = this.toRatio(aVal);
        const ratioB = bVal != null ? this.toRatio(bVal) : null;

        const fill = wrap.querySelector<HTMLElement>(".nsl-track-fill");
        const thumbs = wrap.querySelectorAll<HTMLElement>(".nsl-thumb");
        const ticks  = wrap.querySelectorAll<HTMLElement>(".nsl-tick");

        // Two coordinate spaces:
        //   thumbPosCSS — thumb is a child of .nsl-slider-wrap. Wrap is the
        //                 full slider width; thumb position must account for
        //                 THUMB_PAD on both sides so the thumb stays inside
        //                 the visible track.
        //   fillPctCSS  — fill is a child of .nsl-track. The track is ALREADY
        //                 inset by THUMB_PAD via CSS (left/right: 8px).
        //                 Fill positions inside the track use plain percentages
        //                 (0% = track's left edge, 100% = track's right edge),
        //                 which is exactly where the thumb's centerline lands
        //                 at ratio 0 and 1. Using the thumbPosCSS formula on
        //                 the fill would double-apply THUMB_PAD and create a
        //                 visible inactive gap between fill and thumb.
        const thumbPosCSS = (r: number) =>
            `calc(var(--scale, 1) * ${THUMB_PAD}px + (100% - var(--scale, 1) * ${THUMB_PAD * 2}px) * ${r})`;
        const fillPctCSS  = (r: number) => `${r * 100}%`;

        // Fill — gt/gte fills right of thumb; lt/lte fills left of thumb.
        if (fill) {
            if (op === "between" && ratioB != null) {
                const lo = Math.min(ratioA, ratioB);
                const hi = Math.max(ratioA, ratioB);
                fill.style.left  = fillPctCSS(lo);
                fill.style.width = fillPctCSS(hi - lo);
            } else if (op === "gt" || op === "gte") {
                fill.style.left  = fillPctCSS(ratioA);
                fill.style.width = fillPctCSS(1 - ratioA);
            } else if (op === "lt" || op === "lte") {
                fill.style.left  = "0";
                fill.style.width = fillPctCSS(ratioA);
            } else {
                // eq — no fill
                fill.style.left  = fillPctCSS(ratioA);
                fill.style.width = "0";
            }
        }

        // Thumbs (wrap-space — needs the THUMB_PAD-adjusted formula)
        thumbs.forEach((t, i) => {
            const r = i === 0 ? ratioA : ratioB ?? ratioA;
            t.style.left = thumbPosCSS(r);
            t.setAttribute("aria-valuenow", i === 0 ? (a || "") : (b || ""));
        });

        // Ticks — mark active (inside range). Tick count is dynamic so use
        // the current count from the DOM rather than the TICK_COUNT constant.
        const tickDenom = Math.max(1, ticks.length - 1);
        ticks.forEach((tick, i) => {
            const tickRatio = i / tickDenom;
            let active = false;
            if (op === "between" && ratioB != null) {
                const lo = Math.min(ratioA, ratioB);
                const hi = Math.max(ratioA, ratioB);
                active = tickRatio >= lo && tickRatio <= hi;
            } else if (op === "gt" || op === "gte") {
                active = tickRatio >= ratioA;
            } else if (op === "lt" || op === "lte") {
                active = tickRatio <= ratioA;
            }
            tick.classList.toggle("active", active);
        });
    }

    // ── Clear button ──────────────────────────────────────────────────────────
    private makeClearBtn(): HTMLButtonElement {
        const btn = document.createElement("button") as HTMLButtonElement;
        btn.className = "nsl-clear";
        btn.type = "button";
        btn.setAttribute("aria-label", "Clear filter. Right-click for more options.");
        btn.setAttribute("title", "Clear filter  ·  right-click for more");
        btn.textContent = "×";

        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            this.clearValues();
        });

        btn.addEventListener("contextmenu", (e) => {
            e.preventDefault();
            e.stopPropagation();
            this.openMenu();
        });

        return btn;
    }

    /** Swap the × button for the inline reset menu — surgical DOM
     *  replacement (avoids a full render-blink). */
    private openMenu(): void {
        if (!this.root || this.menuOpen) return;
        this.menuOpen = true;
        const clearBtn = this.root.querySelector(".nsl-clear");
        const menu = this.makeInlineMenu();
        if (clearBtn && clearBtn.parentNode) {
            clearBtn.parentNode.replaceChild(menu, clearBtn);
        }
        this.setupOutsideHandler();
    }

    /** Swap the inline reset menu back for the × button — surgical DOM
     *  replacement (avoids a full render-blink). The × is then immediately
     *  shown/hidden by updateClearVisibility() based on current hasValue. */
    private closeMenu(): void {
        if (!this.root) return;
        this.menuOpen = false;
        this.teardownOutsideHandler();
        const menu = this.root.querySelector(".nsl-inline-menu");
        if (menu && menu.parentNode) {
            const clearBtn = this.makeClearBtn();
            menu.parentNode.replaceChild(clearBtn, menu);
        }
    }

    // ── Inline reset menu ─────────────────────────────────────────────────────
    private makeInlineMenu(): HTMLElement {
        const menu = document.createElement("div");
        menu.className = "nsl-inline-menu";
        menu.setAttribute("role", "menu");

        // Build tooltip for reset-to-default
        const defA = this.defaults.a;
        const defB = this.defaults.b;
        let defTip = "Reset to default";
        if (defA) {
            if (this.mode === "date") {
                const dA = new Date(defA + "T00:00:00");
                defTip += ` · ${formatDateDisplay(dA)}`;
                if (defB) {
                    const dB = new Date(defB + "T00:00:00");
                    defTip += ` … ${formatDateDisplay(dB)}`;
                }
            } else {
                defTip += ` · ${OP_SYM[this.defaults.op]} ${defA}`;
                if (defB) defTip += ` … ${defB}`;
            }
        }

        const resetValBtn = this.makeMiniBtn("Reset values", ICON_ERASER, () => {
            this.clearValues(true);
        });

        const restoreBtn = this.makeMiniBtn(defTip, ICON_RESTORE, () => {
            this.state = { ...this.defaults };
            this.closeMenu();
            this.patchUpdate();
            this.commitFilter();
        });

        const sep = document.createElement("span");
        sep.className = "nsl-mini-divider";

        const cancelBtn = this.makeMiniBtn("Cancel", ICON_CANCEL, () => {
            this.closeMenu();
            this.patchUpdate();
        });
        cancelBtn.classList.add("nsl-mini-cancel");

        menu.appendChild(resetValBtn);
        menu.appendChild(restoreBtn);
        menu.appendChild(sep);
        menu.appendChild(cancelBtn);

        return menu;
    }

    private makeMiniBtn(tooltip: string, iconPath: string, onClick: () => void): HTMLButtonElement {
        const btn = document.createElement("button") as HTMLButtonElement;
        btn.className = "nsl-mini";
        btn.type = "button";
        // Native title attribute — works inside the slicer's overflow:hidden
        // bounds. The CSS-only data-tooltip is kept for visual polish where
        // it can render, but title is the reliable fallback.
        btn.setAttribute("title", tooltip);
        btn.setAttribute("data-tooltip", tooltip);
        btn.setAttribute("aria-label", tooltip);
        btn.appendChild(makeSvg(iconPath));
        btn.addEventListener("click", (e) => { e.stopPropagation(); onClick(); });
        return btn;
    }

    // ── Outside-click / Esc handlers for menu ─────────────────────────────────
    private setupOutsideHandler(): void {
        this.teardownOutsideHandler();

        this.outsideHandler = (e: MouseEvent) => {
            if (this.root && !this.root.contains(e.target as Node)) {
                this.closeMenu();
                this.patchUpdate();
            }
        };

        this.escHandler = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                this.closeMenu();
                this.patchUpdate();
            }
        };

        setTimeout(() => {
            document.addEventListener("mousedown", this.outsideHandler!);
            document.addEventListener("keydown", this.escHandler!);
        }, 0);
    }

    private teardownOutsideHandler(): void {
        if (this.outsideHandler) {
            document.removeEventListener("mousedown", this.outsideHandler);
            this.outsideHandler = null;
        }
        if (this.escHandler) {
            document.removeEventListener("keydown", this.escHandler);
            this.escHandler = null;
        }
    }

    // ── Operator cycling ──────────────────────────────────────────────────────
    // Cycles through enabledOps in OP_CYCLE order (preserving the canonical
    // sequence between → gt → gte → lt → lte → eq, skipping any disabled).
    private cycleOp(): void {
        const ordered = OP_CYCLE.filter(op => this.enabledOps.includes(op));
        if (ordered.length === 0) return;            // edge case: nothing enabled
        const idx  = ordered.indexOf(this.state.op);
        const next = ordered[(idx + 1) % ordered.length];
        if (next === this.state.op) return;          // only one enabled op
        this.state.op = next;
        this.menuOpen = false;
        this.render();
        this.scheduleFilter(0);
    }

    // ── Clear values ──────────────────────────────────────────────────────────
    private clearValues(keepOp = false): void {
        this.state.a = "";
        this.state.b = "";
        if (!keepOp) { /* keep op as-is */ }

        // Push the cleared state into recent commits — same bookkeeping
        // commitFilter() does. Without this, the round-trip echo of the
        // PREVIOUS committed state arrives looking like a fresh external
        // change to the stale-echo guard (because guard requires
        // _recentCommits.last === localKey to confirm we've moved on), and
        // local state briefly reverts to the old values → visible blink.
        const clearedKey = `${this.state.op}|${this.state.a}|${this.state.b}`;
        this._recentCommits.push(clearedKey);
        if (this._recentCommits.length > 10) this._recentCommits.shift();

        // Surgical menu→× swap + patchUpdate instead of full render() —
        // avoids the rebuild blink. patchUpdate handles input fallback
        // display, thumb repositioning, and × visibility toggle.
        if (this.menuOpen) {
            this.closeMenu();
        } else {
            this.teardownOutsideHandler();
        }
        this.patchUpdate();
        this.onFilter({ ...this.state, a: "", b: "" });
        this.onPersist({ ...this.state });
    }

    // ── Debounced filter commit ───────────────────────────────────────────────
    private scheduleFilter(delay = 200): void {
        if (this.filterTimer) clearTimeout(this.filterTimer);
        this.filterTimer = setTimeout(() => {
            this.filterTimer = null;
            this.commitFilter();
        }, delay);
    }

    private commitFilter(): void {
        // Re-check invalid before firing
        if (this.state.op === "between" && this.isInvalid()) {
            // Reflect invalid state without sending filter
            if (this.root) {
                this.root.classList.toggle("nsl-invalid", true);
            }
            return;
        }
        if (this.root) this.root.classList.toggle("nsl-invalid", false);

        // Record this commit so we can detect older-commit echoes coming back
        // through the applyJsonFilter / persistProperties round-trip.
        const key = `${this.state.op}|${this.state.a}|${this.state.b}`;
        this._recentCommits.push(key);
        if (this._recentCommits.length > 10) this._recentCommits.shift();

        this.onFilter({ ...this.state });
        this.onPersist({ ...this.state });
    }

    destroy(): void {
        this.teardownOutsideHandler();
        if (this.filterTimer) clearTimeout(this.filterTimer);
        if (this.root && this.root.parentElement) {
            this.root.parentElement.removeChild(this.root);
        }
        this.root = null;
    }
}
