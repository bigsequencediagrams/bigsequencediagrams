import assert from 'node:assert/strict';
import test from 'node:test';
import { Graf } from '../../../../grafjs/packages/core/src/index.js';
import { BSDViewer } from '../src/viewer.js';

test('BSD keeps the loaded graf separate from its displayed graf', () => {
  const source = new Graf({ nodes: [{ id: 'participant', label: 'Participant' }] });
  const original = source.toJSON();
  const viewer = Object.assign(Object.create(BSDViewer.prototype), {
    collapsedGroups: new Set(),
    collapsedSections: new Set(),
    collapseInternalMessages: false,
    hideNonParticipants: false,
    layout: 'layered',
    selection: null,
    listeners: {},
    actions: { notify() {} },
    render() {},
    _syncCollapseAllControls() {},
    _persistViewerState() {},
  });

  viewer.setGraf(source, { captureAutoLayout: false });

  assert.equal(viewer.sourceGraf, source);
  assert.notEqual(viewer.displayGraf, source);
  viewer.displayGraf.getNode('participant').label = 'Display only';
  assert.deepEqual(source.toJSON(), original);
});
