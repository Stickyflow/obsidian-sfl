// Block kinds that can be the owner of a selectable canvas object: the kinds
// whose rendered element carries data-sf-id and that the viewer reports from
// getSelection(). stickyflow does not export its kind list, so this mirrors
// stickyflow.js: NAMED_BLOCK_KINDS in src/sflLanguage/ast.ts and
// CANVAS_OBJECT_BLOCK_KINDS in src/sflSemantic/canvasObjects/processing/blockKinds.ts,
// narrowed to the roles the viewer exposes in src/runtime/dom/contract.ts (ROLES).
// Left out on purpose: the 3D kinds (Mesh, Solid, Facets, Terrain, Canvas, Scene,
// Light, Ground), which are picked in the WebGL viewer rather than by data-sf-id,
// and Connection, which joins isometric faces and renders no owner.
// Update this list when stickyflow adds a kind that is drawn as a selectable object.
export const OWNER_KINDS: readonly string[] = [
  'Entity',
  'Shape',
  'Text',
  'Image',
  'Container',
  'Screen',
  'Group',
  'Path',
  'Chart',
  'Widget',
  'Component',
  'Isometric',
  'Dimension',
  'Link',
];

// Regex alternation of the kinds, for the header matchers in sfl/ownerLines.ts
// and sfl/edits.ts. Both build their header regex from this, so they cannot drift.
export const OWNER_KIND_PATTERN: string = OWNER_KINDS.join('|');
