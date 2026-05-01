// Drag-to-pan + wheel-zoom (anchored at cursor) for the inner plot.
// Click-after-drag is suppressed via capture-phase one-shot listener so
// accidental clicks don't fire bubble selection (parent §P6).

export interface PanZoomState {
    zoom: number;     // 1 = fit; >1 zooms in
    panX: number;     // pixels (translate of inner content)
    panY: number;
}

export interface PanZoomCallbacks {
    onChange(): void;            // any pan or zoom change → re-render
    onClickInPlot(e: MouseEvent): void;  // genuine click (not drag end)
    isDragEnabled: () => boolean;
    isWheelEnabled: () => boolean;
    getMaxZoom: () => number;
}

export class PanZoomManager {
    private state: PanZoomState = { zoom: 1, panX: 0, panY: 0 };
    private dragging = false;
    private dragMoved = false;
    private dragStartX = 0;
    private dragStartY = 0;
    private originPanX = 0;
    private originPanY = 0;
    private contentWidth = 0;
    private contentHeight = 0;

    constructor(private host: HTMLElement, private cb: PanZoomCallbacks) {
        host.addEventListener("pointerdown", this.onPointerDown);
        host.addEventListener("pointermove", this.onPointerMove);
        host.addEventListener("pointerup", this.onPointerUp);
        host.addEventListener("pointercancel", this.onPointerUp);
        host.addEventListener("wheel", this.onWheel, { passive: false });
        host.addEventListener("click", this.onClick);
    }

    destroy(): void {
        const h = this.host;
        h.removeEventListener("pointerdown", this.onPointerDown);
        h.removeEventListener("pointermove", this.onPointerMove);
        h.removeEventListener("pointerup", this.onPointerUp);
        h.removeEventListener("pointercancel", this.onPointerUp);
        h.removeEventListener("wheel", this.onWheel);
        h.removeEventListener("click", this.onClick);
    }

    getState(): Readonly<PanZoomState> { return this.state; }

    reset(): void {
        this.state = { zoom: 1, panX: 0, panY: 0 };
        this.cb.onChange();
    }

    // Called by RenderManager after each render so we know the content/viewport sizes
    setContentSize(w: number, h: number): void {
        this.contentWidth = w;
        this.contentHeight = h;
        this.clampPan();
    }

    private clampPan(): void {
        const vw = this.host.clientWidth;
        const vh = this.host.clientHeight;
        const minPanX = Math.min(0, vw - this.contentWidth);
        const minPanY = Math.min(0, vh - this.contentHeight);
        if (this.state.panX < minPanX) this.state.panX = minPanX;
        if (this.state.panX > 0) this.state.panX = 0;
        if (this.state.panY < minPanY) this.state.panY = minPanY;
        if (this.state.panY > 0) this.state.panY = 0;
    }

    private onPointerDown = (e: PointerEvent) => {
        if (e.button !== 0 || !this.cb.isDragEnabled()) return;
        this.dragging = true;
        this.dragMoved = false;
        this.dragStartX = e.clientX;
        this.dragStartY = e.clientY;
        this.originPanX = this.state.panX;
        this.originPanY = this.state.panY;
        this.host.classList.add("grabbing");
        // IMPORTANT: do NOT setPointerCapture here. With pointer capture active, the
        // browser dispatches the subsequent click event to the capture target (host)
        // INSTEAD of the actual element under the cursor (the bubble circle). That
        // makes bubble clicks unreachable. Defer capture until real drag movement
        // is detected in onPointerMove.
    };

    private onPointerMove = (e: PointerEvent) => {
        if (!this.dragging) return;
        const dx = e.clientX - this.dragStartX;
        const dy = e.clientY - this.dragStartY;
        if (!this.dragMoved && Math.abs(dx) + Math.abs(dy) > 3) {
            this.dragMoved = true;
            // Now we know it's a real drag — safe to capture the pointer so we keep
            // receiving move/up events even if the cursor leaves the host.
            try { this.host.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
        }
        if (!this.dragMoved) return;
        this.state.panX = this.originPanX + dx;
        this.state.panY = this.originPanY + dy;
        this.clampPan();
        this.cb.onChange();
    };

    private onPointerUp = (_e: PointerEvent) => {
        if (!this.dragging) return;
        this.dragging = false;
        this.host.classList.remove("grabbing");
        // suppress next click if drag actually moved (parent §P6)
        if (this.dragMoved) {
            const block = (ev: MouseEvent) => {
                ev.stopPropagation();
                ev.preventDefault();
                this.host.removeEventListener("click", block, true);
            };
            this.host.addEventListener("click", block, true);
        }
    };

    private onClick = (e: MouseEvent) => {
        // Only fires for genuine clicks (drag-induced clicks are blocked above)
        this.cb.onClickInPlot(e);
    };

    private onWheel = (e: WheelEvent) => {
        // Ctrl+wheel (or ⌘+wheel on Mac) → zoom anchored at cursor (when wheelZoom enabled).
        // Plain wheel → pan. Shift+wheel → horizontal pan from a vertical-only mouse wheel.
        // Always preventDefault to keep the host page from scrolling.
        const wantZoom = (e.ctrlKey || e.metaKey) && this.cb.isWheelEnabled();
        e.preventDefault();
        if (wantZoom) {
            const rect = this.host.getBoundingClientRect();
            const cursorX = e.clientX - rect.left;
            const cursorY = e.clientY - rect.top;
            const oldZoom = this.state.zoom;
            const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
            const maxZoom = Math.max(1.1, this.cb.getMaxZoom());
            const newZoom = Math.max(1, Math.min(maxZoom, oldZoom * factor));
            if (newZoom === oldZoom) return;
            const ratio = newZoom / oldZoom;
            this.state.panX = cursorX - (cursorX - this.state.panX) * ratio;
            this.state.panY = cursorY - (cursorY - this.state.panY) * ratio;
            this.state.zoom = newZoom;
        } else {
            // Pan. Shift+wheel routes vertical wheel deltas onto horizontal axis
            // (handy for mice without horizontal wheel scrolling).
            const dx = e.shiftKey ? e.deltaY : e.deltaX;
            const dy = e.shiftKey ? 0 : e.deltaY;
            this.state.panX -= dx;
            this.state.panY -= dy;
        }
        this.clampPan();
        this.cb.onChange();
    };
}
