import assert from 'node:assert/strict';
import test from 'node:test';
import { Graf } from '../../../../grafjs/packages/core/src/index.js';
import { buildSequenceLayoutSpec } from '../../../../umljs/packages/core/src/layout.js';
import { collapseSequenceInput, filterNonParticipants } from '../src/actions.js';

test('filtering non-participants keeps active nodes, ancestor groups, and valid summaries', () => {
  const input = {
    groups: [
      { id: 'root' },
      { id: 'team', parentId: 'root' },
      { id: 'idle-team' },
    ],
    nodes: [
      { id: 'alice', groupId: 'team' },
      { id: 'bob', groupId: 'idle-team' },
      { id: 'idle', groupId: 'idle-team' },
      { id: 'client' },
    ],
    edges: [
      { from: 'alice', to: 'client', sequenceSectionId: 'expanded' },
      { from: 'bob', to: 'idle', sequenceSectionId: 'collapsed' },
      { from: 'alice', to: 'bob', sequenceSectionSummary: true, sequenceSectionId: 'collapsed' },
      { from: 'alice', to: 'client', sequenceSectionSummary: true, sequenceSectionId: 'other-collapsed' },
    ],
  };

  const filtered = filterNonParticipants(input, ['collapsed']);

  assert.deepEqual(filtered.nodes.map((node) => node.id), ['alice', 'client']);
  assert.deepEqual(filtered.groups.map((group) => group.id), ['root', 'team']);
  assert.deepEqual(filtered.edges.map((edge) => edge.sequenceSectionId), ['expanded', 'other-collapsed']);
});

test('filtering non-participants preserves the diagram when every section is collapsed', () => {
  const input = {
    groups: [{ id: 'team' }],
    nodes: [{ id: 'alice', groupId: 'team' }, { id: 'bob' }],
    edges: [
      { from: 'alice', to: 'bob', sequenceSectionId: 'first' },
      { from: 'bob', to: 'alice', sequenceSectionId: 'second' },
    ],
  };

  const filtered = filterNonParticipants(input, ['first', 'second']);

  assert.deepEqual(filtered, input);
});

test('collapsing a group redirects boundary and internal messages', () => {
  const input = {
    groups: [{ id: 'team', label: 'Team', fill: '#eeeeee', stroke: '#444444' }],
    nodes: [
      { id: 'alice', label: 'Alice', groupId: 'team' },
      { id: 'bob', label: 'Bob', groupId: 'team' },
      { id: 'client', label: 'Client' },
    ],
    edges: [
      { from: 'alice', to: 'bob', label: 'internal' },
      { from: 'client', to: 'alice', label: 'incoming' },
      { from: 'bob', to: 'client', label: 'outgoing' },
    ],
  };

  const collapsed = collapseSequenceInput(input, ['team']);
  assert.deepEqual(collapsed.nodes.map((node) => node.id), ['team', 'client']);
  assert.equal(collapsed.nodes[0].sequenceHeaderWidth, 160);
  assert.deepEqual(collapsed.edges.map(({ from, to }) => [from, to]), [
    ['team', 'team'],
    ['client', 'team'],
    ['team', 'client'],
  ]);
  assert.deepEqual(collapsed.groups, []);

  const graf = new Graf(buildSequenceLayoutSpec(collapsed));
  const internal = graf.edges.find((edge) => edge.label === 'internal');
  assert.equal(internal.from, internal.to);
});

test('collapsing one group leaves other groups and participants intact', () => {
  const input = {
    groups: [{ id: 'team', label: 'Team' }, { id: 'ops', label: 'Ops' }],
    nodes: [
      { id: 'alice', label: 'Alice', groupId: 'team' },
      { id: 'operator', label: 'Operator', groupId: 'ops' },
    ],
    edges: [{ from: 'alice', to: 'operator', label: 'handoff' }],
  };

  const collapsed = collapseSequenceInput(input, ['team']);
  assert.deepEqual(collapsed.nodes.map((node) => node.id), ['team', 'operator']);
  assert.deepEqual(collapsed.groups.map((group) => group.id), ['ops']);
  assert.deepEqual(collapsed.edges.map(({ from, to }) => [from, to]), [['team', 'operator']]);
});

test('collapsing repeated self-messages combines them into one counted message', () => {
  const input = {
    groups: [{ id: 'team', label: 'Team' }],
    nodes: [
      { id: 'alice', label: 'Alice', groupId: 'team' },
      { id: 'bob', label: 'Bob', groupId: 'team' },
      { id: 'client', label: 'Client' },
    ],
    edges: [
      { from: 'alice', to: 'bob', label: 'first internal' },
      { from: 'bob', to: 'alice', label: 'second internal' },
      { from: 'client', to: 'alice', label: 'incoming' },
      { from: 'bob', to: 'client', label: 'outgoing' },
    ],
  };

  const collapsed = collapseSequenceInput(input, ['team'], [], { collapseInternalMessages: true });

  assert.deepEqual(collapsed.edges.map(({ from, to, label }) => [from, to, label]), [
    ['team', 'team', 'first internal (+1)'],
    ['client', 'team', 'incoming'],
    ['team', 'client', 'outgoing'],
  ]);
});

test('collapsing self-messages only combines consecutive messages', () => {
  const input = {
    groups: [{ id: 'team', label: 'Team' }],
    nodes: [
      { id: 'alice', label: 'Alice', groupId: 'team' },
      { id: 'bob', label: 'Bob', groupId: 'team' },
      { id: 'client', label: 'Client' },
    ],
    edges: [
      { from: 'alice', to: 'bob', label: 'first internal' },
      { from: 'bob', to: 'alice', label: 'second internal' },
      { from: 'client', to: 'alice', label: 'intervening external' },
      { from: 'alice', to: 'bob', label: 'later internal' },
    ],
  };

  const collapsed = collapseSequenceInput(input, ['team'], [], { collapseInternalMessages: true });

  assert.deepEqual(collapsed.edges.map(({ from, to, label }) => [from, to, label]), [
    ['team', 'team', 'first internal (+1)'],
    ['client', 'team', 'intervening external'],
    ['team', 'team', 'later internal'],
  ]);
});

test('collapsing repeated self-messages also combines calls on ordinary participants', () => {
  const input = {
    nodes: [
      { id: 'alice', label: 'Alice' },
      { id: 'bob', label: 'Bob' },
    ],
    edges: [
      { from: 'alice', to: 'alice', label: 'first call' },
      { from: 'alice', to: 'alice', label: 'second call' },
      { from: 'bob', to: 'bob', label: 'Bob call' },
      { from: 'alice', to: 'alice', label: 'later call' },
    ],
  };

  const collapsed = collapseSequenceInput(input, [], [], { collapseInternalMessages: true });

  assert.deepEqual(collapsed.edges.map(({ from, to, label }) => [from, to, label]), [
    ['alice', 'alice', 'first call (+1)'],
    ['bob', 'bob', 'Bob call'],
    ['alice', 'alice', 'later call'],
  ]);
});

test('collapsing internal messages leaves collapsed section summaries separate', () => {
  const input = {
    groups: [{ id: 'team', label: 'Team' }],
    nodes: [
      { id: 'alice', label: 'Alice', groupId: 'team' },
      { id: 'bob', label: 'Bob', groupId: 'team' },
    ],
    edges: [
      { from: 'alice', to: 'bob', label: 'first', sequenceSectionId: 'one' },
      { from: 'bob', to: 'alice', label: 'second', sequenceSectionId: 'one' },
      { from: 'alice', to: 'bob', label: 'third', sequenceSectionId: 'two' },
      { from: 'bob', to: 'alice', label: 'ordinary internal' },
    ],
  };

  const collapsed = collapseSequenceInput(input, ['team'], ['one', 'two'], { collapseInternalMessages: true });

  assert.deepEqual(collapsed.edges.map(({ sequenceSectionId, sequenceSectionSummary, label }) => [
    sequenceSectionId,
    sequenceSectionSummary,
    label,
  ]), [
    ['one', true, ''],
    ['two', true, ''],
    [undefined, undefined, 'ordinary internal'],
  ]);
});

test('collapsing a section leaves one summary row and hides its messages', () => {
  const input = {
    nodes: [{ id: 'alice', label: 'Alice' }, { id: 'bob', label: 'Bob' }],
    edges: [
      { from: 'alice', to: 'bob', label: 'one', sequenceSectionId: 'first', sequenceSectionLabel: 'First Section' },
      { from: 'bob', to: 'alice', label: 'two', sequenceSectionId: 'first', sequenceSectionLabel: 'First Section' },
      { from: 'alice', to: 'bob', label: 'three', sequenceSectionId: 'next', sequenceSectionLabel: 'Next Section' },
    ],
  };

  const collapsed = collapseSequenceInput(input, [], ['first']);
  assert.equal(collapsed.edges.length, 2);
  assert.equal(collapsed.edges[0].sequenceSectionSummary, true);
  assert.equal(collapsed.edges[0].sequenceSectionLabel, 'First Section');
  assert.equal(collapsed.edges[0].label, '');
  assert.equal(collapsed.edges[1].label, 'three');
});