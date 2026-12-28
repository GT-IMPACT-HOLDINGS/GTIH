import {
  ExpandMode,
  ValueStream,
  createSeedGraph,
  createValueStream,
  formatValuePropositionTitle,
} from "./model.js";
import { GraphSimulation } from "./simulation.js";
import { GraphLayout, layoutGraph } from "./layout.js";
import { paintMarkers, renderGraph } from "./render.js";
import {
  DEFAULT_VELOCITY_MAX_SEC,
  DEFAULT_VELOCITY_MIN_SEC,
} from "./rng.js";

const COLLAPSE_DELAY_MS = 60_000;

const TRASH_GLYPH_SVG = `<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
  <path d="M5.5 5.5A.5.5 0 0 1 6 6v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5m2.5 0a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5m3 .5a.5.5 0 0 0-1 0v6a.5.5 0 0 0 1 0z"/>
  <path d="M14.5 3a1 1 0 0 1-1 1H13v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4h-.5a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1H6a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1h3.5a1 1 0 0 1 1 1zM4.118 4 4 4.059V13a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V4.059L11.882 4zM2.5 3h11V2h-11z"/>
</svg>`;

const PLAY_GLYPH_SVG = `<svg width="18" height="18" viewBox="2.5 2.5 11 11" fill="currentColor" aria-hidden="true">
  <path d="M10.804 8 5 4.633v6.734zm.792-.696a.802.802 0 0 1 0 1.392l-6.363 3.692C4.713 12.69 4 12.345 4 11.692V4.308c0-.653.713-.998 1.233-.696z"/>
</svg>`;

const PAUSE_GLYPH_SVG = `<svg width="18" height="18" viewBox="2.5 2.5 11 11" fill="currentColor" aria-hidden="true">
  <path d="M6 3.5a.5.5 0 0 1 .5.5v8a.5.5 0 0 1-1 0V4a.5.5 0 0 1 .5-.5m4 0a.5.5 0 0 1 .5.5v8a.5.5 0 0 1-1 0V4a.5.5 0 0 1 .5-.5"/>
</svg>`;

const PLUS_GLYPH_SVG = `<svg width="18" height="18" viewBox="2 2 12 12" fill="currentColor" aria-hidden="true">
  <path d="M8 3.5a.5.5 0 0 1 .5.5v3.5H12a.5.5 0 0 1 0 1H8.5V12a.5.5 0 0 1-1 0V8.5H4a.5.5 0 0 1 0-1h3.5V4a.5.5 0 0 1 .5-.5"/>
</svg>`;

interface Panel {
  streamId: string;
  sim: GraphSimulation;
  collapseEl: HTMLElement;
  headerBtn: HTMLButtonElement;
  svg: SVGSVGElement;
  playPauseBtn: HTMLButtonElement;
  expanded: boolean;
  layout: GraphLayout | null;
  dirty: boolean;
  lastChromeKey: string;
  collapseTimer: ReturnType<typeof setTimeout> | null;
}

interface ValueStreamPanel {
  stream: ValueStream;
  itemEl: HTMLElement;
  graphsAccordion: HTMLElement;
}

export class WhiteboardApp {
  private streams = new Map<string, ValueStreamPanel>();
  private panels = new Map<string, Panel>();
  private accordion: HTMLElement;
  private raf = 0;
  private velocityMinSec = DEFAULT_VELOCITY_MIN_SEC;
  private velocityMaxSec = DEFAULT_VELOCITY_MAX_SEC;
  private selectedOwner: string | null = null;

  constructor(accordion: HTMLElement) {
    this.accordion = accordion;
  }

  setSelectedOwner(owner: string | null): void {
    this.selectedOwner = owner;
    document.body.classList.toggle("ag-owner-armed", owner !== null);
  }

  getSelectedOwner(): string | null {
    return this.selectedOwner;
  }

  start(): void {
    this.addValueStream();
    const loop = (now: number) => {
      for (const panel of this.panels.values()) {
        if (panel.sim.phase === "running") panel.sim.tick(now);
        this.syncPanel(panel);
        if (panel.sim.collapseRequested) {
          panel.sim.collapseRequested = false;
          this.scheduleCollapse(panel);
        }
      }
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  /** Global work-step duration range; applies to all graphs (new samples only). */
  setVelocityRange(minSec: number, maxSec: number): void {
    const lo = Math.max(0.1, Math.min(minSec, maxSec));
    const hi = Math.max(lo, Math.max(minSec, maxSec));
    this.velocityMinSec = lo;
    this.velocityMaxSec = hi;
    for (const panel of this.panels.values()) {
      panel.sim.setVelocityRange(lo, hi);
    }
  }

  addValueStream(title?: string): ValueStreamPanel {
    const stream = createValueStream(title);
    const vsPanel = this.mountValueStream(stream);
    this.streams.set(stream.id, vsPanel);
    this.addGraph(stream.id);
    return vsPanel;
  }

  addGraph(streamId?: string): void {
    let vsPanel = streamId ? this.streams.get(streamId) : undefined;
    if (!vsPanel) {
      const first = this.streams.values().next().value;
      vsPanel = first ?? this.addValueStream();
    }
    vsPanel.stream.nextGraphSeq += 1;
    const title = formatValuePropositionTitle(
      vsPanel.stream.serial,
      vsPanel.stream.nextGraphSeq,
    );
    const graph = createSeedGraph(title);
    const sim = new GraphSimulation(graph);
    sim.setVelocityRange(this.velocityMinSec, this.velocityMaxSec);
    const panel = this.mountPanel(vsPanel, sim);
    this.panels.set(graph.id, panel);
    vsPanel.stream.graphIds.push(graph.id);
    panel.dirty = true;
    this.syncPanel(panel);
  }

  private mountValueStream(stream: ValueStream): ValueStreamPanel {
    const item = document.createElement("div");
    item.className = "accordion-item ag-vs-item mb-3 shadow-sm";
    item.id = `item-${stream.id}`;

    const headerId = `heading-${stream.id}`;
    const collapseId = `collapse-${stream.id}`;
    const innerAccordionId = `ag-graphs-${stream.id}`;

    item.innerHTML = `
      <h2 class="accordion-header ag-vs-header" id="${headerId}">
        <input type="text" class="ag-vs-name-input" value="${escapeHtml(stream.name)}"
          placeholder="Name value stream…" aria-label="Value stream name" />
        <div class="ag-header-spacer"></div>
        <button type="button" class="btn ag-icon-btn me-1" data-vs-act="add-graph"
          title="Add value proposition" aria-label="Add value proposition">${PLUS_GLYPH_SVG}</button>
        <button type="button" class="btn ag-remove-icon-btn me-1" data-vs-act="remove-vs"
          title="Remove value stream" aria-label="Remove value stream">${TRASH_GLYPH_SVG}</button>
        <button class="accordion-button ag-chevron-btn" type="button" data-bs-toggle="collapse"
          data-bs-target="#${collapseId}" aria-expanded="true" aria-controls="${collapseId}"
          aria-label="Toggle value stream"></button>
      </h2>
      <div id="${collapseId}" class="accordion-collapse collapse show"
        aria-labelledby="${headerId}">
        <div class="accordion-body ag-vs-body">
          <div class="accordion ag-graph-accordion" id="${innerAccordionId}"></div>
        </div>
      </div>`;

    this.accordion.appendChild(item);

    const graphsAccordion = item.querySelector(`#${innerAccordionId}`) as HTMLElement;
    const nameInput = item.querySelector(".ag-vs-name-input") as HTMLInputElement;
    const vsChevronBtn = item.querySelector(".ag-chevron-btn") as HTMLButtonElement;
    item.querySelector(".ag-header-spacer")?.addEventListener("click", () => vsChevronBtn.click());

    nameInput.addEventListener("click", (ev) => ev.stopPropagation());
    nameInput.addEventListener("input", () => {
      stream.name = nameInput.value;
    });
    nameInput.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        nameInput.blur();
      }
    });

    const vsPanel: ValueStreamPanel = {
      stream,
      itemEl: item,
      graphsAccordion,
    };

    item
      .querySelector('[data-vs-act="add-graph"]')
      ?.addEventListener("click", () => this.addGraph(stream.id));
    item
      .querySelector('[data-vs-act="remove-vs"]')
      ?.addEventListener("click", () => this.removeValueStream(stream.id));

    return vsPanel;
  }

  private removeValueStream(streamId: string): void {
    const vsPanel = this.streams.get(streamId);
    if (!vsPanel) return;
    for (const graphId of [...vsPanel.stream.graphIds]) {
      this.removePanel(graphId);
    }
    this.streams.delete(streamId);
    vsPanel.itemEl.remove();
  }

  private mountPanel(vsPanel: ValueStreamPanel, sim: GraphSimulation): Panel {
    const graph = sim.graph;
    const item = document.createElement("div");
    item.className = "accordion-item ag-graph-item mb-2 shadow-sm";
    item.id = `item-${graph.id}`;

    const headerId = `heading-${graph.id}`;
    const collapseId = `collapse-${graph.id}`;

    item.innerHTML = `
      <h2 class="accordion-header ag-graph-header" id="${headerId}">
        <input type="text" class="ag-vp-name-input" value="${escapeHtml(graph.title)}"
          placeholder="Name value proposition…" aria-label="Value proposition name" />
        <div class="ag-graph-header-actions d-flex align-items-center ms-2">
          <button type="button" class="btn ag-icon-btn" data-act="play-pause"
            title="Run value proposition" aria-label="Run value proposition">${PLAY_GLYPH_SVG}</button>
        </div>
        <div class="ag-header-spacer"></div>
        <button type="button" class="btn ag-remove-icon-btn me-1" data-act="remove-graph"
          title="Remove value proposition" aria-label="Remove value proposition">${TRASH_GLYPH_SVG}</button>
        <button class="accordion-button ag-chevron-btn" type="button" data-bs-toggle="collapse"
          data-bs-target="#${collapseId}" aria-expanded="true" aria-controls="${collapseId}"
          aria-label="Toggle ${escapeHtml(graph.title)}"></button>
      </h2>
      <div id="${collapseId}" class="accordion-collapse collapse show"
        aria-labelledby="${headerId}">
        <div class="accordion-body">
          <div class="ag-whiteboard-wrap">
            <svg class="ag-svg" role="img" aria-label="Value proposition activity graph"></svg>
          </div>
        </div>
      </div>`;

    vsPanel.graphsAccordion.appendChild(item);

    const collapseEl = item.querySelector(`#${collapseId}`) as HTMLElement;
    const headerBtn = item.querySelector(".ag-chevron-btn") as HTMLButtonElement;
    const nameInput = item.querySelector(".ag-vp-name-input") as HTMLInputElement;
    const spacerEl = item.querySelector(".ag-header-spacer") as HTMLElement;
    const svg = item.querySelector("svg.ag-svg") as SVGSVGElement;
    const playPauseBtn = item.querySelector(
      '[data-act="play-pause"]',
    ) as HTMLButtonElement;

    nameInput.addEventListener("click", (ev) => ev.stopPropagation());
    nameInput.addEventListener("input", () => {
      graph.title = nameInput.value;
      headerBtn.setAttribute(
        "aria-label",
        `Toggle ${nameInput.value.trim() || "value proposition"}`,
      );
    });
    nameInput.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") {
        ev.preventDefault();
        nameInput.blur();
      }
    });
    spacerEl.addEventListener("click", () => headerBtn.click());

    const panel: Panel = {
      streamId: vsPanel.stream.id,
      sim,
      collapseEl,
      headerBtn,
      svg,
      playPauseBtn,
      expanded: true,
      layout: null,
      dirty: true,
      lastChromeKey: "",
      collapseTimer: null,
    };

    item.querySelectorAll("[data-act]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const act = (btn as HTMLElement).dataset.act;
        this.handleAction(panel, act ?? "");
      });
    });

    collapseEl.addEventListener("shown.bs.collapse", (ev) => {
      if (ev.target === collapseEl) panel.expanded = true;
    });
    collapseEl.addEventListener("hidden.bs.collapse", (ev) => {
      if (ev.target === collapseEl) panel.expanded = false;
    });

    return panel;
  }

  private handleAction(panel: Panel, act: string): void {
    const { sim } = panel;
    switch (act) {
      case "play-pause":
        if (sim.phase === "running") {
          sim.pause();
        } else if (sim.phase === "paused") {
          sim.resume();
        } else if (sim.phase === "completed" || sim.phase === "discarded") {
          this.clearCollapseTimer(panel);
          sim.runAgain();
          this.setExpanded(panel, true);
        } else {
          this.clearCollapseTimer(panel);
          sim.run();
        }
        break;
      case "remove-graph":
        this.removePanel(sim.graph.id);
        return;
    }
    panel.dirty = true;
    this.syncPanel(panel);
  }

  private removePanel(graphId: string): void {
    const panel = this.panels.get(graphId);
    if (!panel) return;
    this.clearCollapseTimer(panel);
    this.panels.delete(graphId);
    document.getElementById(`item-${graphId}`)?.remove();
    const vsPanel = this.streams.get(panel.streamId);
    if (vsPanel) {
      vsPanel.stream.graphIds = vsPanel.stream.graphIds.filter((id) => id !== graphId);
    }
  }

  private clearCollapseTimer(panel: Panel): void {
    if (panel.collapseTimer != null) {
      clearTimeout(panel.collapseTimer);
      panel.collapseTimer = null;
    }
  }

  private scheduleCollapse(panel: Panel): void {
    this.clearCollapseTimer(panel);
    panel.collapseTimer = setTimeout(() => {
      panel.collapseTimer = null;
      if (panel.sim.phase !== "completed") return;
      this.setExpanded(panel, false);
      panel.dirty = true;
      this.syncPanel(panel);
    }, COLLAPSE_DELAY_MS);
  }

  private setExpanded(panel: Panel, open: boolean): void {
    const bs = (window as unknown as { bootstrap?: { Collapse: CollapseCtor } })
      .bootstrap;
    if (bs?.Collapse) {
      const inst = bs.Collapse.getOrCreateInstance(panel.collapseEl, {
        toggle: false,
      });
      if (open) inst.show();
      else inst.hide();
    } else {
      panel.collapseEl.classList.toggle("show", open);
      panel.headerBtn.classList.toggle("collapsed", !open);
      panel.headerBtn.setAttribute("aria-expanded", String(open));
    }
    panel.expanded = open;
  }

  private chromeKey(panel: Panel): string {
    const snap = panel.sim.snapshot();
    const editable = [...snap.editableIds].sort().join(",");
    const active = [...snap.activeSourceIds].sort().join(",");
    const owners = [...panel.sim.graph.activities.values()]
      .map((a) => `${a.id}:${a.owner ?? ""}`)
      .sort()
      .join(",");
    const starved = [...snap.starvedIds].sort().join(",");
    const done = [...snap.doneIds].sort().join(",");
    return [
      snap.phase,
      editable,
      active,
      owners,
      starved,
      done,
      panel.sim.graph.activities.size,
      panel.sim.graph.forwards.size,
    ].join("|");
  }

  private syncPanel(panel: Panel): void {
    const key = this.chromeKey(panel);
    const needFull = panel.dirty || key !== panel.lastChromeKey || !panel.layout;
    if (needFull) {
      this.paintFull(panel);
      panel.lastChromeKey = this.chromeKey(panel);
      panel.dirty = false;
    } else if (
      panel.layout &&
      (panel.sim.phase === "running" ||
        panel.sim.traversals.length > 0 ||
        panel.sim.waiting.length > 0 ||
        panel.sim.at.length > 0 ||
        panel.sim.hasActiveShine() ||
        panel.svg.querySelector(".ag-sparkle-layer") !== null)
    ) {
      this.paintMarkersOnly(panel);
    }
    this.paintChrome(panel);
  }

  private paintFull(panel: Panel): void {
    const { sim, svg } = panel;
    const layout = layoutGraph(sim.graph);
    panel.layout = layout;
    renderGraph(
      svg,
      layout,
      sim,
      (id, mode) => this.promptExpand(panel, id, mode),
      (id) => {
        sim.tryRemove(id);
        panel.dirty = true;
        this.syncPanel(panel);
      },
      (id, droppedOwner) => this.handleAssignOwner(panel, id, droppedOwner),
    );
  }

  private handleAssignOwner(
    panel: Panel,
    activityId: string,
    droppedOwner?: string,
  ): void {
    const act = panel.sim.graph.activities.get(activityId);
    if (!act) return;
    if (droppedOwner) {
      if (!panel.sim.trySetOwner(activityId, droppedOwner)) return;
    } else {
      if (!this.selectedOwner) return;
      const next = act.owner === this.selectedOwner ? null : this.selectedOwner;
      if (!panel.sim.trySetOwner(activityId, next)) return;
    }
    panel.dirty = true;
    this.syncPanel(panel);
  }

  private paintMarkersOnly(panel: Panel): void {
    if (!panel.layout) return;
    paintMarkers(panel.svg, panel.layout, panel.sim);
  }

  private paintChrome(panel: Panel): void {
    const { sim, playPauseBtn } = panel;
    const snap = sim.snapshot();

    if (snap.phase === "running") {
      if (playPauseBtn.dataset.glyph !== "pause") {
        playPauseBtn.innerHTML = PAUSE_GLYPH_SVG;
        playPauseBtn.dataset.glyph = "pause";
      }
      playPauseBtn.title = "Pause value proposition";
      playPauseBtn.setAttribute("aria-label", "Pause value proposition");
    } else {
      if (playPauseBtn.dataset.glyph !== "play") {
        playPauseBtn.innerHTML = PLAY_GLYPH_SVG;
        playPauseBtn.dataset.glyph = "play";
      }
      const label =
        snap.phase === "paused"
          ? "Resume value proposition"
          : snap.phase === "completed" || snap.phase === "discarded"
            ? "Run value proposition again"
            : "Run value proposition";
      playPauseBtn.title = label;
      playPauseBtn.setAttribute("aria-label", label);
    }
  }

  private promptExpand(panel: Panel, activityId: string, mode: ExpandMode): void {
    if (!panel.sim.canExpand(activityId, mode)) return;
    const wasRunning = panel.sim.phase === "running";
    if (wasRunning) {
      panel.sim.pause();
      panel.dirty = true;
      this.syncPanel(panel);
    }
    void this.askNewActivityName().then((newName) => {
      if (newName == null) return; // cancelled — leave paused if we paused
      const trimmed = newName.trim();
      if (!trimmed) return;
      panel.sim.tryExpand(activityId, mode, trimmed);
      if (wasRunning) panel.sim.resume();
      panel.dirty = true;
      this.syncPanel(panel);
    });
  }

  /** Minimal modal: empty textarea only. Outside click or Escape cancels. Enter confirms. */
  private askNewActivityName(): Promise<string | null> {
    const backdrop = document.getElementById("ag-split-backdrop");
    const input = document.getElementById("ag-split-input") as HTMLTextAreaElement | null;
    if (!backdrop || !input) return Promise.resolve(null);

    return new Promise((resolve) => {
      let settled = false;
      const finish = (value: string | null) => {
        if (settled) return;
        settled = true;
        backdrop.hidden = true;
        input.value = "";
        backdrop.removeEventListener("mousedown", onBackdrop);
        input.removeEventListener("keydown", onKey);
        resolve(value);
      };

      const onBackdrop = (ev: MouseEvent) => {
        if (ev.target === backdrop) finish(null);
      };

      const onKey = (ev: KeyboardEvent) => {
        if (ev.key === "Escape") {
          ev.preventDefault();
          finish(null);
          return;
        }
        if (ev.key === "Enter" && !ev.shiftKey) {
          ev.preventDefault();
          finish(input.value);
        }
      };

      backdrop.addEventListener("mousedown", onBackdrop);
      input.addEventListener("keydown", onKey);
      backdrop.hidden = false;
      input.value = "";
      input.focus();
    });
  }
}

interface CollapseCtor {
  getOrCreateInstance(
    el: HTMLElement,
    opts: { toggle: boolean },
  ): { show(): void; hide(): void };
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
