import { UMLWorkspace, download } from '../../../../umljs/packages/workspace/src/index.js';

// Raw scale shown as 100% and used for "Original size".
const READABLE_SCALE = 0.75;

export class BSDWorkspace extends UMLWorkspace {
	/**
	 * @param {object} viewer BSD viewer.
	 * @param {object} [options] Workspace options (including `textFormats`). The Source/Visible tab switches the text panel's output.
	 */
	constructor(viewer, options = {}) {
		super(viewer, {
			storageKey: `bsd-viewer:${globalThis.location?.pathname || ''}:${viewer.container?.id || 'default'}`,
			readableScale: READABLE_SCALE,
			...options,
			textOutputOptions: options.textOutputOptions ?? { sourceLabel: 'Source', displayLabel: 'Visible' },
		});
	}
}
export { download };
