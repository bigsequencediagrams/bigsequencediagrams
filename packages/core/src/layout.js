import { buildSequenceLayoutSpec } from '../../../../umljs/packages/core/src/layout.js';

function compactGroupColumnCenters({ nodes, groups, headerWidths, groupTitleWidths, colW }) {
  const groupsById = new Map(groups.map((group) => [group.id, group]));
  const groupAncestors = (node) => {
    const ancestors = [];
    let current = groupsById.get(node.groupId);
    while (current) {
      ancestors.unshift(current);
      current = groupsById.get(current.parentId);
    }
    return ancestors;
  };
  const columnFootprints = new Map(headerWidths);
  for (const [groupIndex, group] of groups.entries()) {
    const members = nodes.filter((node) => {
      let current = groupsById.get(node.groupId);
      while (current) {
        if (current.id === group.id) return true;
        current = groupsById.get(current.parentId);
      }
      return false;
    });
    if (!members.length) continue;
    const titleFootprint = groupTitleWidths[groupIndex] / members.length;
    for (const member of members) {
      columnFootprints.set(member.id, Math.max(columnFootprints.get(member.id), titleFootprint));
    }
  }
  const centers = new Map();
  let center = 0;
  nodes.forEach((node, index) => {
    if (index) {
      const previous = nodes[index - 1];
      const previousGroups = groupAncestors(previous);
      const currentGroups = groupAncestors(node);
      let sharedGroups = 0;
      while (sharedGroups < previousGroups.length && sharedGroups < currentGroups.length
        && previousGroups[sharedGroups].id === currentGroups[sharedGroups].id) sharedGroups++;
      const boundaryPadding = [
        ...previousGroups.slice(sharedGroups),
        ...currentGroups.slice(sharedGroups),
      ].reduce((total, group) => total + (group.padding ?? 20), 0);
      const minimumPitch = (columnFootprints.get(previous.id) + columnFootprints.get(node.id)) / 2
        + Math.max(32, boundaryPadding);
      center += Math.max(colW, minimumPitch);
    }
    centers.set(node.id, center);
  });
  return centers;
}

function layoutBSDSequenceEdges({ edges, headH, rowH }) {
  let rowIndex = 0;
  let activeSectionId = null;
  const rows = edges.map((edge) => {
    let sequenceSectionY;
    if (edge.sequenceSectionId && edge.sequenceSectionId !== activeSectionId) {
      rowIndex++;
      sequenceSectionY = headH + rowH * rowIndex;
      activeSectionId = edge.sequenceSectionId;
    } else if (!edge.sequenceSectionId) {
      activeSectionId = null;
    }
    if (edge.sequenceSectionSummary) {
      return { edge, sequenceSectionY, y: sequenceSectionY ?? headH + rowH * rowIndex };
    }
    rowIndex++;
    return { edge, sequenceSectionY, y: headH + rowH * rowIndex };
  });
  return { rows, bottom: headH + rowH * (rowIndex + 1) };
}

export function buildBSDSequenceLayoutSpec(input, options = {}) {
  return buildSequenceLayoutSpec(input, {
    ...options,
    getColumnCenters: compactGroupColumnCenters,
    layoutEdges: layoutBSDSequenceEdges,
  });
}
