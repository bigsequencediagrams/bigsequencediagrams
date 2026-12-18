import { ActionBar } from '../../../../workspacejs/packages/workspace/src/index.js';
import { UMLWorkspace, download } from '../../../../umljs/packages/workspace/src/index.js';
import { stringifyText } from '../../../../umljs/packages/text/src/index.js';

// Raw scale shown as 100% and used for "Original size".
const READABLE_SCALE = 0.75;

export class BSDWorkspace extends UMLWorkspace {
	/**
	 * @param {object} viewer BSD viewer.
	 * @param {object} [options] Workspace options (including `textFormats`). The Source/Visible tab switches the text panel's output.
	 */
	constructor(viewer, options = {}) {
		let self = null;
		super(viewer, {
			storageKey: `bsd-viewer:${globalThis.location?.pathname || ''}:${viewer.container?.id || 'default'}`,
			readableScale: READABLE_SCALE,
			...options,
			extraState: () => ({ ...options.extraState?.(), showVisibleOutput: Boolean(self?.showVisibleOutput) }),
		});
		self = this;
		this.showVisibleOutput = Boolean(this.savedState.showVisibleOutput);
		viewer.on('displaychange', () => this.syncText());
		this._createTextTabs();
	}

	// Source shows the editable loaded diagram; Visible shows the read-only text of what is displayed.
	textSource() {
		const { viewer } = this;
		return this.showVisibleOutput
			? { graf: viewer.displayGraf || viewer.graf, readOnly: true }
			: super.textSource();
	}

	stringifyGraf(graf, format) {
		return stringifyText(graf, format);
	}

	// Source shows the loaded diagram's text; Visible shows the text of what is currently displayed.
	_createTextTabs() {
		const { actions } = this.viewer;
		const tab = (id, label, visibleOutput, title) => ({
			id,
			kind: 'radio',
			group: 'bsd-text',
			label,
			title,
			checked: () => this.showVisibleOutput === visibleOutput,
			run: () => {
				this.showVisibleOutput = visibleOutput;
				this.syncText();
				this.persist();
			},
		});
		actions.register([
			tab('bsd.text.source', 'Source', false),
			tab('bsd.text.visible', 'Visible', true, 'Show stringified output of the visible diagram'),
		]);
		this.textTabs = new ActionBar({
			registry: actions,
			variant: 'tool',
			label: 'Text view',
			className: 'bsd-text-tabs',
			items: [{ id: 'bsd.text.source', display: 'label' }, { id: 'bsd.text.visible', display: 'label' }],
		});
		this.textPanel.menubar.element.after(this.textTabs.element);
		this.syncText();
	}

	syncTextTabs() {
		this.viewer.actions.notify();
	}
}
export { download };
