# bigsequencediagrams

`bigsequencediagrams` extends `umljs` with layout and viewer features for working with large sequence diagrams. It uses `umljs` for sequence parsing, graph rendering, and the base editor workspace, and builds on `grafjs` and `workspacejs` through those parent projects.

## Features

- PlantUML- and Mermaid-style sequence text parsing through `umljs`
- Sequence layout that adapts participant spacing to group titles
- Browser viewer with collapsible participant groups and message sections
- Optional hiding of non-participants and collapsing consecutive internal messages
- Source/Visible text views and source/visible SVG export in the browser workspace
- Combining multiple sequence diagrams in one viewer with `setSources`

## Repository layout

```text
bigsequencediagrams/
  packages/
    core/       Big sequence layout helpers
    viewer/     Sequence viewer and related actions
    workspace/  Browser workspace integration
```

## Quick start

Parse a sequence diagram, apply the big-sequence layout, and render it:

```js
import {
  BSDViewer,
  Graf,
  buildBSDSequenceLayoutSpec,
  parseText,
  renderUML,
} from '@bsdjs/viewer';

const source = [
  '@startuml',
  'participant Client',
  'participant Service',
  'Client -> Service : Request',
  'Service --> Client : Response',
  '@enduml',
].join('\n');

const { spec, errors } = parseText(source, 'puml');
if (errors.length) throw new SyntaxError(errors.join('\n'));

const graf = new Graf(buildBSDSequenceLayoutSpec(spec));
const svg = renderUML(graf);

// In a browser, mount the interactive viewer in an existing element.
const viewer = new BSDViewer(document.querySelector('#diagram'));
viewer.setGraf(graf);
```

`parseText` also accepts Mermaid sequence syntax with the `mermaid` format. The parser returns a sequence spec and any errors; pass the spec to `buildBSDSequenceLayoutSpec` before creating a `Graf` for the Big Sequence Diagrams layout.

To display multiple parsed diagrams together, pass their grafs to `setSources`:

```js
viewer.setSources([
  { id: 'orders', label: 'Orders', graf: ordersGraf },
  { id: 'payments', label: 'Payments', graf: paymentsGraf },
]);
```

## Packages

| Package | Purpose |
| --- | --- |
| `@bsdjs/core` | `buildBSDSequenceLayoutSpec`, which adapts the `umljs` sequence layout for dense, grouped diagrams. |
| `@bsdjs/viewer` | `BSDViewer`, sequence interactions, and re-exports of the `umljs` parsing and rendering APIs. |
| `@bsdjs/workspace` | `BSDWorkspace`, extending the `umljs` workspace with Source/Visible text views. |

This repository is a private npm workspace. Its packages depend on `umljs` packages, which in turn build on `grafjs` and `workspacejs`; use it alongside those repositories.
