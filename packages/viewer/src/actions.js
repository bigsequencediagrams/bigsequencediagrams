export function filterNonParticipants(input, collapsedSectionIds = []) {
  const activeParticipantIds = new Set();
  const collapsedSections = new Set(collapsedSectionIds);
  for (const edge of input.edges) {
    if (edge.sequenceSectionSummary || collapsedSections.has(edge.sequenceSectionId)) continue;
    activeParticipantIds.add(edge.from);
    activeParticipantIds.add(edge.to);
  }
  if (!activeParticipantIds.size && input.edges.some((edge) => collapsedSections.has(edge.sequenceSectionId))) return input;

  const nodes = input.nodes.filter((node) => activeParticipantIds.has(node.id));
  const nodeIds = new Set(nodes.map((node) => node.id));
  const groupsById = new Map((input.groups ?? []).map((group) => [group.id, group]));
  const visibleGroupIds = new Set();
  for (const node of nodes) {
    let group = groupsById.get(node.groupId);
    while (group) {
      visibleGroupIds.add(group.id);
      group = groupsById.get(group.parentId);
    }
  }

  return {
    ...input,
    nodes,
    edges: input.edges.filter((edge) => nodeIds.has(edge.from) && nodeIds.has(edge.to)),
    groups: (input.groups ?? []).filter((group) => visibleGroupIds.has(group.id)),
  };
}

export function collapseSequenceInput(input, collapsedGroupIds = [], collapsedSectionIds = [], { collapseInternalMessages = false } = {}) {
  const collapsed = new Set(collapsedGroupIds);
  const collapsedSections = new Set(collapsedSectionIds);
  const groups = input.groups ?? [];
  const groupsById = new Map(groups.map((group) => [group.id, group]));
  const memberGroups = new Map();
  for (const node of input.nodes) {
    let group = groupsById.get(node.groupId);
    let collapsedGroupId;
    while (group) {
      if (collapsed.has(group.id)) collapsedGroupId = group.id;
      group = groupsById.get(group.parentId);
    }
    if (collapsedGroupId) memberGroups.set(node.id, collapsedGroupId);
  }

  const emittedGroups = new Set();
  const nodes = [];
  for (const node of input.nodes) {
    const groupId = memberGroups.get(node.id);
    if (groupId) {
      if (!emittedGroups.has(groupId)) {
        const group = groupsById.get(groupId);
        const label = group.label || group.id;
        nodes.push({
          id: group.id,
          label,
          shape: 'rectangle',
          ...(group.parentId ? { groupId: group.parentId } : {}),
          fill: group.fill,
          stroke: group.stroke,
          fontColor: group.fontColor,
          fontSize: group.fontSize,
          sequenceHeaderWidth: Math.max(160, label.length * 8 + 48),
        });
        emittedGroups.add(groupId);
      }
      continue;
    }
    const { sequenceParticipantId, x, y, w, h, pinned, ...participant } = node;
    nodes.push(participant);
  }

  const emittedSections = new Set();
  const edges = [];
  let previousSelfMessageNodeId = null;
  let previousSelfMessage = null;
  const appendEdge = (edge, selfMessageNodeId) => {
    if (!collapseInternalMessages || !selfMessageNodeId || edge.sequenceSectionSummary) {
      edges.push(edge);
      previousSelfMessageNodeId = null;
      previousSelfMessage = null;
      return;
    }
    if (previousSelfMessageNodeId === selfMessageNodeId) {
      previousSelfMessage.count++;
      previousSelfMessage.edge.label = `${previousSelfMessage.label} (+${previousSelfMessage.count - 1})`;
      return;
    }
    const collapsedEdge = { edge, count: 1, label: edge.label ?? '' };
    previousSelfMessageNodeId = selfMessageNodeId;
    previousSelfMessage = collapsedEdge;
    edges.push(edge);
  };
  for (const edge of input.edges) {
    if (edge.sequenceSectionId && collapsedSections.has(edge.sequenceSectionId)) {
      if (emittedSections.has(edge.sequenceSectionId)) continue;
      emittedSections.add(edge.sequenceSectionId);
      const fromGroup = memberGroups.get(edge.from);
      const toGroup = memberGroups.get(edge.to);
      appendEdge({
        ...edge,
        from: fromGroup || edge.from,
        to: toGroup || edge.to,
        sequenceSectionSummary: true,
        label: '',
        arrow: false,
      }, null);
      continue;
    }
    const fromGroup = memberGroups.get(edge.from);
    const toGroup = memberGroups.get(edge.to);
    const from = fromGroup || edge.from;
    const to = toGroup || edge.to;
    appendEdge({
      ...edge,
      from,
      to,
    }, from === to ? from : null);
  }
  const hiddenGroups = new Set(emittedGroups);
  for (const group of groups) {
    let parent = groupsById.get(group.parentId);
    while (parent) {
      if (emittedGroups.has(parent.id)) {
        hiddenGroups.add(group.id);
        break;
      }
      parent = groupsById.get(parent.parentId);
    }
  }
  return {
    nodes,
    edges,
    groups: groups.filter((group) => !hiddenGroups.has(group.id)),
    ...(input.direction ? { direction: input.direction } : {}),
  };
}
