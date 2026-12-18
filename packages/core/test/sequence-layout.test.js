import assert from 'node:assert/strict';
import test from 'node:test';
import { Graf } from '../../../../grafjs/packages/core/src/model.js';
import { groupBounds, renderContent } from '../../../../umljs/packages/core/src/svg.js';
import { parseText, stringifyText } from '../../../../umljs/packages/text/src/index.js';
import { buildBSDSequenceLayoutSpec } from '../src/index.js';

test('BSD compacts participant columns around group titles', () => {
  const title = 'Technology and Innovation Organization (TIO)';
  const spec = buildBSDSequenceLayoutSpec({
    groups: [{ id: 'technology', label: title }],
    nodes: [
      { id: 'tio', label: 'TIO', groupId: 'technology' },
      { id: 'controller', label: 'Controller' },
      { id: 'service', label: 'ReturnDetailsService' },
    ],
    edges: [],
  });
  const centers = spec.nodes
    .filter((node) => ['tio', 'controller', 'service'].includes(node.id))
    .map((node) => node.x + node.w / 2);

  assert.ok(centers[1] - centers[0] > 200);
  assert.equal(centers[2] - centers[1], 200);
});

test('BSD compact columns keep neighboring nested group bounds from overlapping', () => {
  const title = 'Technology and Innovation Organization (TIO)';
  const spec = buildBSDSequenceLayoutSpec({
    groups: [
      { id: 'technology', label: title },
      { id: 'operations', label: 'Enterprise Operations (EO)' },
      { id: 'ics', label: 'ICS', parentId: 'operations' },
      { id: 'srs', label: 'SRS', parentId: 'ics' },
    ],
    nodes: [
      { id: 'tio', label: 'TIO', groupId: 'technology' },
      { id: 'controller', label: 'Controller', groupId: 'srs' },
    ],
    edges: [],
  });
  const graf = new Graf(spec);
  const technology = groupBounds(graf, graf.getGroup('technology'));
  const operations = groupBounds(graf, graf.getGroup('operations'));
  assert.ok(technology.x + technology.w <= operations.x);
});

test('BSD summary rows reserve section space and remain available to the core renderer', () => {
  const graf = new Graf(buildBSDSequenceLayoutSpec({
    nodes: [{ id: 'alice', label: 'Alice' }, { id: 'bob', label: 'Bob' }],
    edges: [
      {
        from: 'alice',
        to: 'alice',
        label: '',
        arrow: false,
        sequenceSectionId: 'source:Order.puml',
        sequenceSectionLabel: 'Order.puml',
        sequenceSectionSummary: true,
      },
      {
        from: 'alice',
        to: 'bob',
        label: 'real message',
        sequenceSectionId: 'Order.puml:section',
        sequenceSectionLabel: 'First section',
      },
    ],
  }));
  const summary = graf.edges.find((edge) => edge.sequenceSectionSummary);
  const message = graf.edges.find((edge) => !edge.sequenceSectionSummary);
  const markup = renderContent(graf);

  assert.equal(summary.sequenceY, summary.sequenceSectionY);
  assert.equal(message.sequenceSectionY - summary.sequenceSectionY, 50);
  assert.equal(message.sequenceY - message.sequenceSectionY, 50);
  assert.match(markup, new RegExp(`data-id="${summary.id}"`));
});

test('BSD text output preserves source headings and summary rows', () => {
  const graf = new Graf(buildBSDSequenceLayoutSpec({
    nodes: [{ id: 'alice', label: 'Alice' }, { id: 'bob', label: 'Bob' }],
    edges: [
      {
        from: 'alice',
        to: 'alice',
        label: '',
        arrow: false,
        sequenceSectionId: 'source:Order.puml',
        sequenceSectionLabel: 'Order.puml',
        sequenceSectionSummary: true,
      },
      {
        from: 'alice',
        to: 'bob',
        label: 'real message',
        sequenceSectionId: 'Order.puml:section',
        sequenceSectionLabel: 'First section',
      },
    ],
  }));
  const source = stringifyText(graf, 'puml');
  const roundTrip = parseText(source, 'puml');

  assert.match(source, /== Order\.puml ==/);
  assert.match(source, /alice\s+--\s+alice/);
  assert.match(source, /alice --> bob : real message/);
  assert.deepEqual(roundTrip.errors, []);
});
