import '../../../../umljs/packages/text/src/index.js';
import { UMLViewer } from '../../../../umljs/packages/viewer/src/viewer.js';
import { renderOutline } from '../../../../grafjs/packages/workspace/src/outline.js';
import { ActionBar } from '../../../../workspacejs/packages/workspace/src/index.js';
import {
	collapseSequenceInput,
	filterNonParticipants,
} from './actions.js';
import {
	buildBSDSequenceLayoutSpec,
} from '../../core/src/index.js';
import { bounds, renderContent, renderUML } from '../../../../umljs/packages/core/src/svg.js';
import { Graf, DEFS, esc, groupBounds, download } from '../../../../umljs/packages/core/src/index.js';

function withoutSummaryEdges(graf) {
	const visible = graf.clone();
	visible.edges = visible.edges.filter((edge) => !edge.sequenceSectionSummary);
	return visible;
}

export class BSDViewer extends UMLViewer {
	constructor(container, options) {
		super(container, options);
		this._configureExportMenu();
		this.outlinePanel = null;
		this.ownsOutline = true;
		this._messageCursorId = null;
		this.collapsedGroups = new Set();
		this.collapsedSections = new Set();
		this.collapseInternalMessages = false;
		this.hideNonParticipants = false;
		this.sourceGraf = this.graf;
		this.displayGraf = this.graf;
		this._createMessageNavigation();
		this._createCollapseMessagesToggle();
		this._createNonParticipantsToggle();
		this._createCollapseAllControls();
		this._renderOutline();
		this._syncMessageNavigation();
		this._persistViewerState();
		this.svg.addEventListener('pointerup', () => this._persistViewerState());
		this.svg.addEventListener('pointercancel', () => this._persistViewerState());
		this.svg.addEventListener('wheel', () => this._persistViewerState(), { passive: true });
		this.svg.addEventListener('pointermove', (event) => {
			this._updateGroupToggleHover(event);
			this._updateSectionToggleHover(event);
		});
		this.svg.addEventListener('keydown', (event) => {
			if (event.key !== 'Enter' && event.key !== ' ') return;
			const control = event.target.closest?.('[data-action="toggle-group"]');
			const sectionControl = event.target.closest?.('[data-action="toggle-section"]');
			if (!control && !sectionControl) return;
			event.preventDefault();
			if (sectionControl) this.toggleSection(sectionControl.dataset.id);
			else this.toggleGroup(control.dataset.id);
		});
	}

	_configureExportMenu() {
		this.exportFormats = [];
		for (const [label, scope] of [['Source', 'source'], ['Visible', 'visible']]) {
			const id = `bsd.export.${scope}`;
			this.actions.register({
				id,
				label,
				run: () => {
					const graf = scope === 'visible' ? this.displayGraf : this.sourceGraf;
					if (graf) download(`sequence-${scope}.svg`, renderUML(withoutSummaryEdges(graf)), 'image/svg+xml');
				},
			});
			this.exportFormats.push(id);
		}
		this.actions.notify();
	}

	// Viewer state a host may persist; the viewer itself knows nothing about storage or workspaces.
	getState() {
		return {
			collapseInternalMessages: this.collapseInternalMessages,
			hideNonParticipants: this.hideNonParticipants,
			collapsedGroups: [...this.collapsedGroups],
			collapsedSections: [...this.collapsedSections],
		};
	}

	setState(state = {}) {
		this.collapsedGroups = new Set(Array.isArray(state.collapsedGroups) ? state.collapsedGroups : []);
		this.collapsedSections = new Set(Array.isArray(state.collapsedSections) ? state.collapsedSections : []);
		this.collapseInternalMessages = Boolean(state.collapseInternalMessages);
		this.hideNonParticipants = Boolean(state.hideNonParticipants);
		if (this.sourceGraf) this.displayGraf = this._createDisplayGraf(this.sourceGraf);
		this.actions.notify();
	}

	// Re-syncs viewer UI after the host changed outlinePanel or state.
	refreshHostState() {
		this._renderOutline();
		this.emit('displaychange');
		this._syncMessageNavigation();
		this._syncCollapseAllControls();
		this._persistViewerState();
	}

	_persistViewerState() {
		this.emit('statechange', this.getState());
	}

	_updateGroupToggleHover(event) {
		const toggles = [...this.svg.querySelectorAll('.bsd-group-toggle')];
		const hoveredElement = event.target.closest?.('.bsd-group-toggle, g.group[data-id], g.node[data-id]');
		let hoveredId = hoveredElement?.dataset.id;
		if (!toggles.some((toggle) => toggle.dataset.id === hoveredId)) {
			const candidates = [...this.svg.querySelectorAll('g.group[data-id]')].map((group) => {
				const rect = group.querySelector('.group-shape')?.getBoundingClientRect();
				if (!rect || event.clientX < rect.left || event.clientX > rect.right
					|| event.clientY < rect.top || event.clientY > rect.bottom) return null;
				return { id: group.dataset.id, area: rect.width * rect.height };
			}).filter(Boolean).sort((a, b) => a.area - b.area);
			hoveredId = candidates[0]?.id;
		}
		for (const toggle of toggles) {
			toggle.classList.toggle('is-visible', toggle.dataset.id === hoveredId);
		}
	}

	_updateSectionToggleHover(event) {
		const toggles = [...this.svg.querySelectorAll('.bsd-section-toggle')];
		let hoveredId = event.target.closest?.('.bsd-section-toggle')?.dataset.id;
		if (!hoveredId) {
			for (const row of this.svg.querySelectorAll('.bsd-section-row[data-section-id]')) {
				const label = row.querySelector('text')?.getBoundingClientRect();
				if (label && event.clientX >= label.left && event.clientX <= label.right
					&& event.clientY >= label.top && event.clientY <= label.bottom) {
					hoveredId = row.dataset.sectionId;
					break;
				}
			}
		}
		for (const toggle of toggles) {
			toggle.classList.toggle('is-visible', toggle.dataset.id === hoveredId);
		}
	}

	_updateStickyParticipants() {
		const overlay = this.svg.querySelector('.bsd-sticky-participants');
		if (!overlay || !this.displayGraf || !this.view?.k) return;
		const scale = this.view.k;
		const viewport = this.svg.getBoundingClientRect();
		const participants = this.displayGraf.nodes
			.filter((node) => node.sequenceParticipantId === node.id)
			.filter((node) => this.view.y + node.y * scale + node.h * scale <= 0)
			.map((node) => ({ node, center: this.view.x + (node.x + node.w / 2) * scale }))
			.filter(({ center }) => center >= 0 && center <= viewport.width)
			.sort((a, b) => a.center - b.center);
		const stickyTop = participants.length ? 8 + participants[0].node.h * scale + 4 : 0;
		this._updateStickySections(stickyTop);
		overlay.innerHTML = participants.map(({ node, center }) => {
			const width = node.w * scale;
			const height = node.h * scale;
			const fullLabel = node.label || node.id;
			const fontSize = (node.fontSize ?? 14) * scale;
			return `<g class="bsd-sticky-participant" data-id="${esc(node.id)}" transform="translate(${center} 8)"><title>${esc(fullLabel)}</title><rect x="${-width / 2}" y="0" width="${width}" height="${height}" rx="${3 * scale}" fill="${esc(node.fill)}" stroke="${esc(node.stroke)}" stroke-width="${scale}"/><text x="0" y="${height / 2}" text-anchor="middle" dominant-baseline="central" font-size="${fontSize}" fill="${esc(node.fontColor)}">${esc(fullLabel)}</text></g>`;
		}).join('');
	}

	_createMessageNavigation() {
		const icon = (path) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${path}</svg>`;
		const nav = (id, label, path, direction) => ({
			id,
			label,
			icon: icon(path),
			enabled: () => Boolean(this._messageNavigationTarget(this._visibleMessageEdges(), direction)),
			run: () => this._navigateMessage(direction),
		});
		this.actions.register([
			nav('bsd.prev', 'Previous visible message', '<path d="M19 12H5M12 5l-7 7 7 7"/>', -1),
			nav('bsd.next', 'Next visible message', '<path d="M5 12h14m-7-7 7 7-7 7"/>', 1),
		]);
		this.toolbar.add('|', 'bsd.prev', 'bsd.next');
	}

	_visibleMessageEdges() {
		return (this.displayGraf?.edges ?? [])
			.filter((edge) => edge.sequenceMessageIndex !== undefined && !edge.sequenceSectionSummary)
			.sort((a, b) => a.sequenceMessageIndex - b.sequenceMessageIndex);
	}

	_messageOrder() {
		return (this.sequenceInput?.edges ?? []).filter((edge) => !edge.sequenceSectionSummary);
	}

	_messageNavigationTarget(edges, direction) {
		const selectedId = this.selection?.type === 'edge' ? this.selection.id : null;
		const cursorId = selectedId ?? this._messageCursorId;
		const currentIndex = edges.findIndex((edge) => edge.id === cursorId);
		if (currentIndex >= 0) {
			const targetIndex = currentIndex + direction;
			return targetIndex >= 0 && targetIndex < edges.length ? edges[targetIndex] : null;
		}
		if (cursorId) {
			const order = this._messageOrder();
			const cursorOrder = order.findIndex((edge) => edge.id === cursorId);
			if (cursorOrder >= 0) {
				const candidates = edges.filter((edge) => {
					const index = order.findIndex((item) => item.id === edge.id);
					return direction > 0 ? index > cursorOrder : index < cursorOrder;
				});
				return direction > 0 ? candidates[0] ?? null : candidates.at(-1) ?? null;
			}
		}
		return direction > 0 ? edges[0] ?? null : edges.at(-1) ?? null;
	}

	_syncMessageNavigation() {
		this.actions.notify();
	}

	_navigateMessage(direction) {
		const edges = this._visibleMessageEdges();
		const edge = this._messageNavigationTarget(edges, direction);
		if (!edge) return;
		this._messageCursorId = edge.id;
		this.select({ type: 'edge', id: edge.id });
		const viewport = this.svg.getBoundingClientRect();
		if (Number.isFinite(edge.sequenceY) && viewport.height) {
			this.view.y = viewport.height / 2 - edge.sequenceY * this.view.k;
			this._autoFit = false;
			this._applyView();
			this._persistViewerState();
		}
	}

	select(item) {
		if (item?.type === 'edge' && this._visibleMessageEdges().some((edge) => edge.id === item.id)) {
			this._messageCursorId = item.id;
		}
		super.select(item);
	}

	// Registers a toolbar toggle for a boolean viewer state that rebuilds the displayed graf.
	_createStateToggle(id, label, icon, prop) {
		this.actions.register({
			id,
			kind: 'toggle',
			label,
			icon: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icon}</svg>`,
			checked: () => this[prop],
			run: () => {
				this[prop] = !this[prop];
				this.displayGraf = this._createDisplayGraf(this.sourceGraf);
				this._autoFit = false;
				this.render();
				this._persistViewerState();
			},
		});
		this.toolbar.add('|', id);
	}

	_createCollapseMessagesToggle() {
		this._createStateToggle('bsd.collapseMessages', 'Collapse repeated self-messages', '<path d="M4 6h12a3 3 0 0 1 3 3v1m0-4 3 3-3 3M20 18H8a3 3 0 0 1-3-3v-1m0 4-3-3 3-3"/><path d="M9 12h6"/>', 'collapseInternalMessages');
	}

	_createNonParticipantsToggle() {
		this._createStateToggle('bsd.hideNonParticipants', 'Hide non-participant', '<path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z"/><circle cx="12" cy="12" r="3"/>', 'hideNonParticipants');
	}

	_createCollapseAllControls() {
		const allIds = (kind) => (kind === 'groups'
			? this.sequenceInput?.groups.map((group) => group.id) ?? []
			: [...new Set(this.sequenceInput?.edges.map((edge) => edge.sequenceSectionId).filter(Boolean) ?? [])]);
		const collapsedSet = (kind) => (kind === 'groups' ? this.collapsedGroups : this.collapsedSections);
		const allCollapsed = (kind) => {
			const ids = allIds(kind);
			return ids.length > 0 && ids.every((id) => collapsedSet(kind).has(id));
		};
		const define = (kind, icon) => {
			const id = `bsd.collapseAll.${kind}`;
			this.actions.register({
				id,
				kind: 'toggle',
				icon: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icon}</svg>`,
				label: () => `${allCollapsed(kind) ? 'Expand' : 'Collapse'} all ${kind}`,
				checked: () => allCollapsed(kind),
				enabled: () => allIds(kind).length > 0,
				run: () => {
					const next = allCollapsed(kind) ? new Set() : new Set(allIds(kind));
					if (kind === 'groups') this.collapsedGroups = next;
					else this.collapsedSections = next;
					this._refreshAfterCollapseAll();
				},
			});
			return new ActionBar({ registry: this.actions, variant: 'tool', label: `Collapse all ${kind}`, items: [id] }).element;
		};
		this.collapseAllGroupsButton = define('groups', '<rect x="4" y="4" width="6" height="6"/><rect x="14" y="4" width="6" height="6"/><rect x="4" y="14" width="6" height="6"/><rect x="14" y="14" width="6" height="6"/><path d="M7 7h10M7 17h10"/>');
		this.collapseAllSectionsButton = define('sections', '<path d="M4 5h16M4 12h16M4 19h16"/><path d="M7 3v4m10 3v4m-10 3v4"/>');
	}

	_updateSummaryStatus() {
		const input = this.sequenceInput;
		if (!input) return;
		const inputs = new Map();
		for (const edge of input.edges) {
			const id = edge.sequenceSourceId ?? '';
			if (!inputs.has(id)) inputs.set(id, { label: 'Diagram', sections: new Set(), messages: 0 });
			const item = inputs.get(id);
			if (edge.sequenceSectionSummary && edge.sequenceSectionId?.startsWith('source:')) {
				item.label = edge.sequenceSectionLabel;
				continue;
			}
			if (edge.sequenceSectionId) item.sections.add(edge.sequenceSectionId);
			item.messages++;
		}
		const details = [...inputs.values()];
		const totalSections = details.reduce((total, item) => total + item.sections.size, 0);
		const totalMessages = details.reduce((total, item) => total + item.messages, 0);
		this.emit('summarychange', {
			text: `Sections ${totalSections} \u00b7 Messages ${totalMessages}`,
			title: `Show counts for ${details.length} diagrams`,
			rows: details.map((item) => ({ label: item.label, detail: `${item.sections.size} sections \u00b7 ${item.messages} messages` })),
		});
	}

	_updateSelectionStatus() {
		const edge = this.selection?.type === 'edge' ? this.displayGraf?.getEdge(this.selection.id) : null;
		if (!edge || edge.sequenceMessageIndex === undefined || edge.sequenceSectionSummary) {
			this.emit('selectionstatus', null);
			return;
		}
		const source = edge.sequenceSourceId ? `${edge.sequenceSourceId} Â· ` : '';
		const message = edge.label?.trim() || `Message ${edge.sequenceMessageIndex + 1}`;
		this.emit('selectionstatus', `Selected: ${source}${message}`);
	}

	_reveal({ x, y }) {
		const rect = this.svg.getBoundingClientRect();
		const scale = this.view.k;
		if (x !== undefined) this.view.x = rect.width / 2 - x * scale;
		if (y !== undefined) this.view.y = rect.height / 4 - y * scale;
		this._autoFit = false;
		this._applyView();
	}

	_revealParticipant(id, groups) {
		const graf = this.displayGraf;
		const byId = new Map(groups.map((group) => [group.id, group]));
		for (let current = id; current; current = byId.get(current)?.parentId) {
			const node = graf.getNode(current);
			if (node?.sequenceParticipantId === current) return this._reveal({ x: node.x + node.w / 2, y: node.y });
		}
	}

	_revealGroup(id, groups) {
		const graf = this.displayGraf;
		const byId = new Map(groups.map((group) => [group.id, group]));
		for (let current = id; current; current = byId.get(current)?.parentId) {
			const node = graf.getNode(current);
			const box = node?.sequenceParticipantId === current ? node : graf.getGroup(current) && groupBounds(graf, graf.getGroup(current));
			if (box && box.x !== undefined) return this._reveal({ x: box.x + box.w / 2, y: box.y });
		}
	}

	_revealSection(id) {
		const edge = this.displayGraf.edges.find((item) => item.sequenceSectionId === id && item.sequenceSectionY !== undefined);
		if (edge) this._reveal({ y: edge.sequenceSectionY });
	}

	_renderOutline() {
		const panel = this.outlinePanel;
		if (!panel || panel.hidden || !this.sequenceInput) return;
		const input = this.sequenceInput;
		const collapsible = (collapsed, toggle, item) => ({ ...item, collapsed, onToggle: toggle });

		const nodeItems = (parentId) => [
			...input.groups.filter((item) => (item.parentId || null) === parentId).map((item) => collapsible(
				this.collapsedGroups.has(item.id),
				() => this.toggleGroup(item.id),
				{ label: item.label || item.id, onSelect: () => this._revealGroup(item.id, input.groups), children: nodeItems(item.id) },
			)),
			...input.nodes.filter((node) => (node.groupId || null) === parentId)
				.map((node) => ({ label: node.label || node.id, onSelect: () => this._revealParticipant(node.id, input.groups) })),
		];

		const sources = new Map();
		for (const edge of input.edges) {
			const sourceId = edge.sequenceSourceId ?? '';
			if (!sources.has(sourceId)) sources.set(sourceId, { label: 'Diagram', headerId: null, sections: new Map() });
			const source = sources.get(sourceId);
			if (edge.sequenceSectionSummary && edge.sequenceSectionId?.startsWith('source:')) {
				source.label = edge.sequenceSectionLabel;
				source.headerId = edge.sequenceSectionId;
			} else if (edge.sequenceSectionId && !source.sections.has(edge.sequenceSectionId)) {
				source.sections.set(edge.sequenceSectionId, edge.sequenceSectionLabel || edge.sequenceSectionId);
			}
		}
		const sectionItem = (id, label, extra = {}) => collapsible(
			this.collapsedSections.has(id),
			() => this.toggleSection(id),
			{ label, onSelect: () => this._revealSection(id), ...extra },
		);
		const sourceItems = [...sources.values()].map((source) => (source.headerId
			? sectionItem(source.headerId, source.label, { children: [...source.sections].map(([id, label]) => sectionItem(id, label)) })
			: { label: source.label, onSelect: () => this._reveal({ y: 0 }), children: [...source.sections].map(([id, label]) => sectionItem(id, label)) }));

		renderOutline(panel, [
			{ title: 'Participants', actions: this.collapseAllGroupsButton, items: nodeItems(null) },
			{ title: 'Sources', actions: this.collapseAllSectionsButton, items: sourceItems },
		]);
		this._syncCollapseAllControls();
	}

	_syncCollapseAllControls() {
		this.actions.notify();
	}

	_refreshAfterCollapseAll() {
		this.selection = null;
		this.displayGraf = this._createDisplayGraf(this.sourceGraf);
		this._autoFit = false;
		this.render();
		this._syncCollapseAllControls();
		this._persistViewerState();
	}

	setGraf(graf, options = {}) {
		if (!this.collapsedGroups) return super.setGraf(graf, options);
		const { fit = false, ...setOptions } = options;
		this.sourceGraf = graf;
		this.displayGraf = this._createDisplayGraf(graf);
		super.setGraf(graf, { ...setOptions, fit: false });
		if (fit) this.emit('fitrequest');
		this._syncCollapseAllControls();
		this._persistViewerState();
	}

	setSources(sources, options = {}) {
		const merged = { nodes: [], edges: [], groups: [] };
		const nodeByKey = new Map();
		const groupByKey = new Map();
		for (const { id, label, graf } of sources) {
			const input = this._sequenceInput(graf);
			if (!input?.edges.length) continue;
			const prefix = (value) => (value ? `${id}:${value}` : value);
			merged.direction ??= input.direction;
			// Boxes with the same label are shared across sources at any nesting level.
			const localGroups = new Map(input.groups.map((group) => [group.id, group]));
			const groupIdMap = new Map();
			const mapGroup = (group) => {
				if (groupIdMap.has(group.id)) return groupIdMap.get(group.id);
				const parentId = group.parentId ? mapGroup(localGroups.get(group.parentId)) : undefined;
				const key = String(group.label ?? group.id).toLowerCase().replace(/[^a-z0-9]+/g, '');
				let target = groupByKey.get(key);
				if (!target) {
					target = { ...group, id: prefix(group.id), ...(parentId ? { parentId } : {}) };
					groupByKey.set(key, target);
					merged.groups.push(target);
				} else if (!target.parentId && parentId) {
					// Adopt the parent from this source unless it is inside the target.
					let cursor = merged.groups.find((item) => item.id === parentId);
					while (cursor && cursor !== target) cursor = merged.groups.find((item) => item.id === cursor.parentId);
					if (!cursor) target.parentId = parentId;
				}
				groupIdMap.set(group.id, target.id);
				return target.id;
			};
			input.groups.forEach(mapGroup);
			const nodeIdMap = new Map();
			for (const node of input.nodes) {
				const key = node.id.toLowerCase();
				const existing = nodeByKey.get(key);
				if (existing) {
					nodeIdMap.set(node.id, existing.id);
					continue;
				}
				const added = { ...node, ...(node.groupId ? { groupId: groupIdMap.get(node.groupId) } : {}) };
				nodeByKey.set(key, added);
				nodeIdMap.set(node.id, added.id);
				merged.nodes.push(added);
			}
			const first = input.edges[0];
			merged.edges.push({
				from: nodeIdMap.get(first.from),
				to: nodeIdMap.get(first.from),
				label: '',
				arrow: false,
				sequenceSectionId: `source:${id}`,
				sequenceSectionLabel: label,
				sequenceSectionSummary: true,
				sequenceSourceId: id,
			});
			for (const edge of input.edges) {
				merged.edges.push({
					...edge,
					id: prefix(edge.id),
					from: nodeIdMap.get(edge.from),
					to: nodeIdMap.get(edge.to),
					sequenceSourceId: id,
					...(edge.sequenceSectionId ? { sequenceSectionId: prefix(edge.sequenceSectionId) } : {}),
				});
			}
		}
		const usedGroups = new Set();
		const groupsById = new Map(merged.groups.map((group) => [group.id, group]));
		for (const node of merged.nodes) {
			for (let group = groupsById.get(node.groupId); group; group = groupsById.get(group.parentId)) usedGroups.add(group.id);
		}
		merged.groups = merged.groups.filter((group) => usedGroups.has(group.id));
		const depth = (group) => (group.parentId ? 1 + depth(groupsById.get(group.parentId)) : 0);
		merged.groups.sort((a, b) => depth(a) - depth(b));
		// Keep members of each (merged) box adjacent, ordered by first appearance.
		const order = new Map(merged.nodes.map((node, index) => [node, index]));
		const firstIndex = (groupId) => Math.min(...merged.nodes
			.filter((node) => {
				for (let group = groupsById.get(node.groupId); group; group = groupsById.get(group.parentId)) {
					if (group.id === groupId) return true;
				}
				return false;
			})
			.map((node) => order.get(node)));
		const arrange = (parentId) => [
			...merged.nodes.filter((node) => node.groupId === parentId)
				.map((node) => ({ index: order.get(node), nodes: [node] })),
			...merged.groups.filter((group) => group.parentId === parentId)
				.map((group) => ({ index: firstIndex(group.id), nodes: arrange(group.id) })),
		].sort((a, b) => a.index - b.index).flatMap((item) => item.nodes);
		merged.nodes = arrange(undefined);
		this.setGraf(new Graf(buildBSDSequenceLayoutSpec(merged)), options);
	}

	_sequenceInput(graf) {
		const participants = graf.nodes.filter((node) => node.sequenceParticipantId === node.id);
		if (!participants.length) return null;

		const nodes = participants.map(({ sequenceParticipantId, x, y, w, h, pinned, ...node }) => node);
		const edges = graf.edges
			.filter((edge) => edge.sequenceMessageIndex !== undefined)
			.sort((a, b) => a.sequenceMessageIndex - b.sequenceMessageIndex)
			.map((edge) => {
				const { sequenceMessageIndex, sequenceRowHeight, sequenceColumnWidth, sequenceY, sequenceSectionY, points, ...message } = edge;
				return {
					...message,
					from: graf.getNode(edge.from)?.sequenceParticipantId,
					to: graf.getNode(edge.to)?.sequenceParticipantId,
				};
			});
		const groups = graf.groups.map(({ x, y, w, h, ...group }) => group);
		return { nodes, edges, groups, direction: graf.direction };
	}

	_createDisplayGraf(graf) {
		const input = this._sequenceInput(graf);
		this.sequenceInput = input;
		if (!input) return graf;
		const groupIds = new Set(input.groups.map((group) => group.id));
		for (const id of this.collapsedGroups) {
			if (!groupIds.has(id)) this.collapsedGroups.delete(id);
		}
		const sectionIds = new Set(input.edges.map((edge) => edge.sequenceSectionId).filter(Boolean));
		for (const id of this.collapsedSections) if (!sectionIds.has(id)) this.collapsedSections.delete(id);
		const visibleInput = {
			...input,
			edges: input.edges.filter((edge) => edge.sequenceSectionSummary
				|| !edge.sequenceSourceId || !this.collapsedSections.has(`source:${edge.sequenceSourceId}`)),
		};
		const activeInput = this.hideNonParticipants
			? filterNonParticipants(visibleInput, this.collapsedSections)
			: visibleInput;
		const collapsedInput = collapseSequenceInput(activeInput, this.collapsedGroups, this.collapsedSections, {
			collapseInternalMessages: this.collapseInternalMessages,
		});
		const display = new Graf(buildBSDSequenceLayoutSpec(collapsedInput));
		for (const edge of display.edges) {
			const from = display.getNode(edge.from);
			const to = display.getNode(edge.to);
			if (from?.sequenceParticipantId === to?.sequenceParticipantId) edge.to = edge.from;
		}
		return display;
	}

	_groupToggleMarkup(graf) {
		if (!this.sequenceInput) return '';
		return this.sequenceInput.groups.map((group) => {
			const collapsed = this.collapsedGroups.has(group.id) && graf.getNode(group.id)?.sequenceParticipantId === group.id;
			const participant = collapsed ? graf.getNode(group.id) : null;
			const displayGroup = graf.getGroup(group.id);
			if (!participant && !displayGroup) return '';
			const box = participant || groupBounds(graf, displayGroup);
			if (!box || box.x === undefined) return '';
			const scale = this.view.k || 1;
			const hitSize = 15;
			const inset = (hitSize / 2 + 1.25) / scale;
			const cx = box.x + box.w - inset;
			const cy = box.y + inset;
			const action = collapsed ? 'Expand' : 'Collapse';
			const label = group.label || group.id;
			const vertical = collapsed ? '<path d="M0 -3V3" fill="none" stroke="currentColor" stroke-width="2"/>' : '';
			return `<g class="bsd-toggle bsd-group-toggle" data-type="group-toggle" data-action="toggle-group" data-id="${esc(group.id)}" data-box-x="${box.x}" data-box-y="${box.y}" data-box-w="${box.w}" transform="translate(${cx} ${cy}) scale(${1 / scale})" role="button" tabindex="0" cursor="pointer" aria-label="${action} ${esc(label)}"><title>${action} ${esc(label)}</title><rect class="bsd-group-toggle-hit" x="-7.5" y="-7.5" width="15" height="15" fill="transparent" pointer-events="all"/><path d="M-4 0H4" fill="none" stroke="currentColor" stroke-width="2"/>${vertical}</g>`;
		}).join('');
	}

	_sectionMarkup(graf) {
		const sectionEdges = new Map();
		for (const edge of graf.edges) {
			if (edge.sequenceSectionId && edge.sequenceSectionY !== undefined && !sectionEdges.has(edge.sequenceSectionId)) {
				sectionEdges.set(edge.sequenceSectionId, edge);
			}
		}
		if (!sectionEdges.size) return '';
		const participants = graf.nodes.filter((node) => node.sequenceParticipantId === node.id);
		if (!participants.length) return '';
		const left = Math.min(...participants.map((node) => node.x));
		const right = Math.max(...participants.map((node) => node.x + node.w));
		const scale = this.view.k || 1;
		return [...sectionEdges.values()].map((edge) => {
			const id = edge.sequenceSectionId;
			const collapsed = this.collapsedSections.has(id);
			const label = edge.sequenceSectionLabel || id;
			const y = edge.sequenceSectionY;
			const cx = left + (14 / scale);
			const labelBackgroundX = left + (23 / scale);
			const labelX = left + (29 / scale);
			const cy = y;
			const minus = '<path d="M-4 0H4" fill="none" stroke="currentColor" stroke-width="2"/>';
			const plus = collapsed ? '<path d="M0 -4V4" fill="none" stroke="currentColor" stroke-width="2"/>' : '';
			return `<g class="bsd-section-row" data-section-id="${esc(id)}" data-section-left="${left}" pointer-events="none"><path d="M${left} ${y}H${right}" fill="none" stroke="#9aa39e" stroke-width="1" stroke-dasharray="4 3"/><rect x="${labelBackgroundX}" y="${y - 11}" width="${label.length * 7 + 12}" height="22" rx="2" fill="#fff"/><text x="${labelX}" y="${y}" dominant-baseline="central" font-size="13" fill="#242424">${esc(label)}</text></g><g class="bsd-toggle bsd-section-toggle" data-type="section-toggle" data-action="toggle-section" data-id="${esc(id)}" data-section-left="${left}" data-cx="${cx}" data-cy="${cy}" transform="translate(${cx} ${cy}) scale(${1 / scale})" role="button" tabindex="0" cursor="pointer" aria-label="${collapsed ? 'Expand' : 'Collapse'} section ${esc(label)}"><title>${collapsed ? 'Expand' : 'Collapse'} section ${esc(label)}</title><rect x="-7.5" y="-7.5" width="15" height="15" fill="transparent" pointer-events="all"/>${minus}${plus}</g>`;
		}).join('');
	}

	render() {
		if (!this.displayGraf) return super.render();
		this.svg.innerHTML = `${DEFS}<g class="graf-vp" transform="translate(${this.view.x} ${this.view.y}) scale(${this.view.k})">${this.renderContent()}${this._sectionMarkup(this.displayGraf)}${this._groupToggleMarkup(this.displayGraf)}</g><g class="bsd-sticky-participants" pointer-events="none"></g><g class="bsd-sticky-sections"></g>`;
		this.emit('displaychange');
		this._applyStickySectionLeft();
		this._updateStickyParticipants();
		this._renderOutline();
		this._updateSummaryStatus();
		this._updateSelectionStatus();
		this._syncMessageNavigation();
		this.emit('render');
	}

	renderContent() {
		return renderContent(withoutSummaryEdges(this.displayGraf || this.graf), { selected: this.selection });
	}

	bounds() {
		return bounds(withoutSummaryEdges(this.graf));
	}

	_applyView() {
		super._applyView();
		if (!this.view?.k) return;
		const scale = this.view.k;
		const inset = (7.5 + 1.25) / scale;
		this._applyStickySectionLeft();
		for (const toggle of this.svg.querySelectorAll('.bsd-toggle:not(.bsd-section-toggle)')) {
			const cx = toggle.dataset.cx !== undefined
				? Number(toggle.dataset.cx)
				: Number(toggle.dataset.boxX) + Number(toggle.dataset.boxW) - inset;
			const cy = toggle.dataset.cy !== undefined
				? Number(toggle.dataset.cy)
				: Number(toggle.dataset.boxY) + inset;
			toggle.setAttribute('transform', `translate(${cx} ${cy}) scale(${1 / scale})`);
		}
		this._updateStickyParticipants();
	}

	_applyStickySectionLeft() {
		const scale = this.view?.k;
		if (!scale) return;
		const viewportLeft = -this.view.x / scale;
		for (const row of this.svg.querySelectorAll('.bsd-section-row[data-section-left]')) {
			const left = Math.max(Number(row.dataset.sectionLeft), viewportLeft);
			row.querySelector('rect')?.setAttribute('x', left + 23 / scale);
			row.querySelector('text')?.setAttribute('x', left + 29 / scale);
		}
		for (const toggle of this.svg.querySelectorAll('.bsd-section-toggle')) {
			const left = Math.max(Number(toggle.dataset.sectionLeft), viewportLeft);
			toggle.setAttribute('transform', `translate(${left + 14 / scale} ${toggle.dataset.cy}) scale(${1 / scale})`);
		}
	}

	_updateStickySections(top) {
		const overlay = this.svg.querySelector('.bsd-sticky-sections');
		if (!overlay) return;
		const scale = this.view.k;
		const sections = new Map();
		for (const edge of this.displayGraf.edges) {
			if (edge.sequenceSectionId && edge.sequenceSectionY !== undefined && !sections.has(edge.sequenceSectionId)) {
				sections.set(edge.sequenceSectionId, { id: edge.sequenceSectionId, label: edge.sequenceSectionLabel || edge.sequenceSectionId, y: edge.sequenceSectionY });
			}
		}
		const passed = [...sections.values()].filter((item) => this.view.y + item.y * scale <= top);
		const header = passed.filter((item) => item.id.startsWith('source:')).at(-1);
		const inner = passed.filter((item) => !item.id.startsWith('source:') && (!header || item.y > header.y)).at(-1);
		const width = this.svg.getBoundingClientRect().width;
		overlay.innerHTML = [header, inner].filter(Boolean).map((item, index) => {
			const y = top + index * 24 * scale + 11 * scale;
			const collapsed = this.collapsedSections.has(item.id);
			const action = collapsed ? 'Expand' : 'Collapse';
			const plus = collapsed ? '<path d="M0 -4V4" fill="none" stroke="currentColor" stroke-width="2"/>' : '';
			return `<g class="bsd-sticky-section"><path d="M0 ${y}H${width}" fill="none" stroke="#9aa39e" stroke-width="1" stroke-dasharray="4 3" pointer-events="none"/><rect x="23" y="${y - 11 * scale}" width="${(item.label.length * 7 + 12) * scale}" height="${22 * scale}" rx="${2 * scale}" fill="#fff" pointer-events="none"/><text x="29" y="${y}" dominant-baseline="central" font-size="${13 * scale}" fill="#242424" pointer-events="none">${esc(item.label)}</text><g class="bsd-sticky-section-toggle" data-type="section-toggle" data-action="toggle-section" data-id="${esc(item.id)}" transform="translate(14 ${y})" role="button" tabindex="0" cursor="pointer" aria-label="${action} section ${esc(item.label)}"><title>${action} section ${esc(item.label)}</title><rect x="-7.5" y="-7.5" width="15" height="15" fill="transparent" pointer-events="all"/><path d="M-4 0H4" fill="none" stroke="currentColor" stroke-width="2"/>${plus}</g></g>`;
		}).join('');
	}

	_down(event, hit) {
		if (hit?.type === 'section-toggle') {
			this.pendingSectionToggle = hit.id;
			event.preventDefault();
			return;
		}
		const groupId = hit?.type === 'group-toggle' ? hit.id : null;
		this.pendingGroupToggle = groupId;
		if (groupId) {
			event.preventDefault();
			return;
		}
		super._down(event, hit);
		if (hit?.type === 'group') this._pan = { x: event.clientX, y: event.clientY, vx: this.view.x, vy: this.view.y };
	}

	_up(event) {
		const groupId = this.pendingGroupToggle;
		const sectionId = this.pendingSectionToggle;
		this.pendingGroupToggle = null;
		this.pendingSectionToggle = null;
		super._up(event);
		if (groupId) this.toggleGroup(groupId);
		if (sectionId) this.toggleSection(sectionId);
	}

	toggleGroup(id) {
		if (!this.sequenceInput?.groups.some((group) => group.id === id)) return false;
		if (this.collapsedGroups.has(id)) this.collapsedGroups.delete(id);
		else this.collapsedGroups.add(id);
		this.selection = null;
		this.displayGraf = this._createDisplayGraf(this.sourceGraf);
		this._autoFit = false;
		this.render();
		this._syncCollapseAllControls();
		this._persistViewerState();
		return true;
	}

	toggleSection(id) {
		if (!this.sequenceInput?.edges.some((edge) => edge.sequenceSectionId === id)) return false;
		if (this.collapsedSections.has(id)) this.collapsedSections.delete(id);
		else this.collapsedSections.add(id);
		this.selection = null;
		this.displayGraf = this._createDisplayGraf(this.sourceGraf);
		this._autoFit = false;
		this.render();
		this._syncCollapseAllControls();
		this._persistViewerState();
		return true;
	}
}
