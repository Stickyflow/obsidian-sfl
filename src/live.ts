// --- live documents ----------------------------------------------------------------
// A diagram that binds data, takes input or runs handlers needs stickyflow's
// binding runtime to react in the note. This module owns that runtime for one
// viewer. Whether a text is live is decided by the runtime's own graph
// (bindings, handlers, operable elements), so a plain diagram gets no runtime
// and no listeners. Every change of the viewer's text goes through `showSource`,
// which hands it to the runtime, so the runtime's SVG (pushed into the viewer by
// `attach`) and `viewer.update` never disagree about the text.
//
// Values changed while running (a toggled switch, a moved slider) stay in the
// runtime and are gone when the block is rebuilt. Nothing is written to the note.
// Data sources the document declares but the host gives no data get a neutral
// record (0, "", false), so bindings read something and writes are kept.
import { getComponentDescriptor } from 'stickyflow';
import {
  type BindingDiagnostic,
  type BindingRuntime,
  type BindingTarget,
  createBindingRuntime,
  createDataSource,
  type DataSourceContract,
  renderBound,
} from 'stickyflow/binding';
import { connectInteraction, type Viewer, type ViewerSource } from 'stickyflow/viewer';

export interface LiveOptions {
  /** Reads the "Run live diagrams" setting. Off, no runtime is kept. */
  isOn(): boolean;
}

export interface LiveDocument {
  /** Shows `next` in the viewer, through the runtime when the text is live. */
  update(next: ViewerSource): void;
  /** Whether components take presses and keys. Off, the pointer goes to canvas editing. */
  setEnabled(enabled: boolean): void;
  /** Whether a runtime is running for the current text. */
  isLive(): boolean;
  /** What the runtime found in the current text; kept for inspection, never shown as a Notice. */
  diagnostics(): BindingDiagnostic[];
  destroy(): void;
}

/** The viewer and its live document, as a cache entry holds them. */
export interface LiveTarget {
  viewer: Viewer;
  live: LiveDocument | null;
}

const NEUTRAL: Record<string, number | string | boolean> = { number: 0, string: '', boolean: false };

function neutralRow(contract: DataSourceContract): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  for (const [field, type] of Object.entries(contract.fields)) {
    row[field] = NEUTRAL[type];
  }
  return row;
}

// The neutral data of the document's DataSources. Not the record of a
// Parameters block: the runtime makes that one itself.
function neutralRows(runtime: BindingRuntime): Record<string, Record<string, unknown> | Record<string, unknown>[]> {
  const rows: Record<string, Record<string, unknown> | Record<string, unknown>[]> = {};
  for (const contract of runtime.graph.contracts.values()) {
    if (!contract.parameters) {
      rows[contract.name] = contract.mode === 'table' ? [] : neutralRow(contract);
    }
  }
  return rows;
}

function supplyDefaults(runtime: BindingRuntime): void {
  for (const [name, rows] of Object.entries(neutralRows(runtime))) {
    if (runtime.sourceOf(name) === undefined) {
      runtime.registerSource(name, createDataSource(rows));
    }
  }
}

// The first frame of a live document for the still path (mobile, export):
// its bindings read the neutral values, as they do when the viewer starts.
// Null for a plain document, which keeps the static render().
export function liveStillSvg(source: string): string | null {
  const probe = createBindingRuntime(source);
  return isLive(probe) ? renderBound(source, { data: neutralRows(probe) }).svg : null;
}

// A component that takes typed text: connectInteraction turns it into an input.
function hasTextField(runtime: BindingRuntime): boolean {
  return [...runtime.graph.elements.values()].some(
    (info) => getComponentDescriptor(info.componentType)?.interaction === 'type',
  );
}

// The document reacts to data, input or its clock. Only then does the runtime run.
function isLive(runtime: BindingRuntime): boolean {
  const { graph, interactive } = runtime;
  return (
    graph.bindings.length > 0 ||
    graph.handlers.length > 0 ||
    interactive.pressable.size > 0 ||
    interactive.scales.size > 0 ||
    hasTextField(runtime)
  );
}

// connectInteraction serves presses, keys, text fields and the clock. Without
// any of them it would still run a frame loop (its text field follower), so a
// document that only binds data is attached without it.
function needsInput(runtime: BindingRuntime): boolean {
  const { graph, interactive } = runtime;
  return (
    interactive.pressable.size > 0 ||
    interactive.scales.size > 0 ||
    hasTextField(runtime) ||
    graph.handlers.some((handler) => handler.event === 'onTick')
  );
}

export function attachLive(viewer: Viewer, source: string, options: LiveOptions): LiveDocument | null {
  if (!options.isOn()) {
    return null;
  }
  let runtime: BindingRuntime | null = null;
  let detach: (() => void) | null = null;
  let disconnect: (() => void) | null = null;
  let enabled = true;
  // The highlight of the change in progress; it rides along with the SVG the
  // runtime pushes while that change is being applied.
  let highlight: ViewerSource['highlightChanges'];

  const target: BindingTarget = {
    update: (next) => viewer.update({ svg: next.svg, highlightChanges: highlight }),
    setComponentValue: (id, value) => viewer.setComponentValue(id, value),
    setShaderParameters: (owner, parameters) => viewer.setShaderParameters(owner, parameters),
    setMeshValue: (id, property, value) => viewer.setMeshValue(id, property, value),
    clearOverrides: () => viewer.clearOverrides(),
  };

  const start = (next: BindingRuntime): void => {
    runtime = next;
    detach = next.attach(target);
    if (needsInput(next)) {
      disconnect = connectInteraction(viewer, next, { enabled: () => enabled });
    }
  };

  // Stopping disconnects the interaction, which also ends a tick loop.
  const stop = (): void => {
    disconnect?.();
    detach?.();
    disconnect = null;
    detach = null;
    runtime = null;
  };

  const update = (next: ViewerSource): void => {
    const text = next.source;
    if (text === undefined || !options.isOn()) {
      stop();
      viewer.update(next);
      return;
    }
    highlight = next.highlightChanges;
    try {
      if (runtime?.replace(text).ok) {
        // The registered sources and the values of the runtime stay.
        if (isLive(runtime)) {
          supplyDefaults(runtime);
          return;
        }
      } else {
        // Not taken: a fresh runtime for the text. If the text does not read,
        // this throws and the runtime that runs goes on with the last text.
        const fresh = createBindingRuntime(text);
        stop();
        if (isLive(fresh)) {
          supplyDefaults(fresh);
          start(fresh);
          return;
        }
      }
      stop();
      viewer.update(next);
    } finally {
      highlight = undefined;
    }
  };

  // The viewer already shows the text, so a plain one is not drawn again here.
  try {
    const first = createBindingRuntime(source);
    if (isLive(first)) {
      supplyDefaults(first);
      start(first);
    }
  } catch {
    /* not readable by the runtime: the viewer keeps the plain drawing */
  }

  return {
    update,
    setEnabled: (value) => {
      enabled = value;
    },
    isLive: () => runtime !== null,
    diagnostics: () => (runtime ? runtime.diagnostics : []),
    destroy: stop,
  };
}

/** The one funnel for the viewer's text: a live document takes it, else the viewer. */
export function showSource(target: LiveTarget, next: ViewerSource): void {
  if (target.live) {
    target.live.update(next);
  } else {
    target.viewer.update(next);
  }
}
