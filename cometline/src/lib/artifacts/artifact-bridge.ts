export interface ArtifactBridgeConfig {
	stage: number;
	minStage: number;
	max: number;
	fill?: boolean;
}

/**
 * Runs inside the sandboxed artifact frame and reports its content height.
 * The function is serialized into the document, so it must stay self-contained.
 */
export function artifactBridge(config: ArtifactBridgeConfig) {
	const root = document.documentElement;
	const unitVar = '--cometline-vh';
	const hasUnit = /\d[sld]?v[hb](?![\w-])/i;
	const unitPattern =
		/url\([^)]*\)|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|(^|[^\w.#])([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)[sld]?v[hb](?![\w-])/gi;
	const inert = /^(script|style|link|meta|template|title|br|noscript)$/;

	let expanded = false;
	let limit = config.max;
	let stage = config.stage;
	let ready = false;
	let escaping = false;
	let interactedAt = -Infinity;
	let lastSent = '';
	let lastHeight = 0;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const rootPins: { prop: string; value: string; priority: string; pinned: string }[] = [];

	const send = (message: object) => parent.postMessage(message, '*');
	const px = (value: string) => parseFloat(value) || 0;

	addEventListener('error', () => send({ type: 'artifact-error' }), { once: true });
	addEventListener('unhandledrejection', () => send({ type: 'artifact-error' }), {
		once: true
	});
	if (config.fill) {
		// Key events stop at the frame; the host decides which chords it honors.
		addEventListener(
			'keydown',
			(event) => {
				if (!event.isTrusted || !(event.metaKey || event.ctrlKey)) return;
				send({
					type: 'artifact-key',
					key: event.key,
					code: event.code,
					metaKey: event.metaKey,
					ctrlKey: event.ctrlKey,
					altKey: event.altKey,
					shiftKey: event.shiftKey
				});
			},
			true
		);
		return;
	}
	addEventListener('keydown', (event) => {
		if (event.key === 'Escape') send({ type: 'artifact-escape' });
	});
	for (const type of ['pointerdown', 'keydown', 'input']) {
		addEventListener(type, () => (interactedAt = Date.now()), true);
	}

	// Inline, viewport-height units resolve against a stable stage. Otherwise
	// `calc(100vh + 20px)` grows forever and `50vh` collapses.
	function syncStage() {
		if (innerWidth > 0) {
			stage = Math.round(
				Math.min(limit, Math.max(config.minStage, Math.min(config.stage, innerWidth)))
			);
		}
		const value = expanded ? '1vh' : stage / 100 + 'px';
		if (root.style.getPropertyValue(unitVar) !== value) {
			root.style.setProperty(unitVar, value, 'important');
		}
	}

	function pinStyle(style: CSSStyleDeclaration | undefined) {
		const css = style?.cssText;
		if (!style || !css || !hasUnit.test(css)) return;
		const next = css.replace(unitPattern, (match, lead, amount) =>
			amount === undefined ? match : lead + 'calc(' + amount + ' * var(' + unitVar + '))'
		);
		if (next !== css) style.cssText = next;
	}

	function eachRule(list: CSSRuleList | undefined, visit: (rule: CSSStyleRule) => void) {
		if (!list) return;
		for (const rule of Array.from(list)) {
			if ((rule as CSSStyleRule).style) visit(rule as CSSStyleRule);
			const nested = (rule as CSSGroupingRule).cssRules;
			if (nested?.length) eachRule(nested, visit);
		}
	}

	function rulesOf(sheet: CSSStyleSheet | null | undefined) {
		try {
			return sheet?.cssRules;
		} catch {
			return undefined;
		}
	}

	function pinNode(node: Element) {
		if (node.localName === 'style') {
			if (hasUnit.test(node.textContent ?? '')) {
				eachRule(rulesOf((node as HTMLStyleElement).sheet), (rule) => pinStyle(rule.style));
			}
		} else if (node !== root && node.hasAttribute('style')) {
			pinStyle((node as HTMLElement).style);
		}
	}

	function pinTree(node: Element) {
		pinNode(node);
		node.querySelectorAll('style, [style*="v" i]').forEach(pinNode);
	}

	function declared(props: string[]) {
		let found = '';
		const read = (style: CSSStyleDeclaration) => {
			for (const prop of props) found = style.getPropertyValue(prop).trim() || found;
		};
		for (const sheet of Array.from(document.styleSheets)) {
			eachRule(rulesOf(sheet), (rule) => {
				if (!rule.selectorText) return;
				const media = (rule.parentRule as CSSMediaRule | null)?.media?.mediaText;
				if (media && !matchMedia(media).matches) return;
				try {
					if (root.matches(rule.selectorText)) read(rule.style);
				} catch {
					// Nested or unsupported selectors.
				}
			});
		}
		read(root.style);
		return found;
	}

	function applyRootPins() {
		for (const pin of rootPins) {
			if (!expanded) root.style.setProperty(pin.prop, pin.pinned, 'important');
			else if (pin.value) root.style.setProperty(pin.prop, pin.value, pin.priority);
			else root.style.removeProperty(pin.prop);
		}
	}

	// `html, body { height: 100% }` depends on the frame height in the same way.
	function pinRoot() {
		for (const props of [
			['height', 'block-size'],
			['min-height', 'min-block-size']
		]) {
			const value = declared(props);
			if (!/^\d*\.?\d+%$/.test(value)) continue;
			rootPins.push({
				prop: props[0],
				value: root.style.getPropertyValue(props[0]),
				priority: root.style.getPropertyPriority(props[0]),
				pinned: 'calc(' + parseFloat(value) + ' * var(' + unitVar + '))'
			});
		}
		applyRootPins();
	}

	function contentHeight() {
		const body = document.body;
		const box = body.getBoundingClientRect();
		const inner = getComputedStyle(body);
		const outer = getComputedStyle(root);
		const viewport = root.clientHeight || innerHeight;
		const top = box.top + scrollY;
		let bottom = box.height > 0 ? box.bottom + scrollY : 0;

		// Overflowing descendants, unless body is a scroller of its own.
		const ownScroller = outer.overflowY !== 'visible' && inner.overflowY !== 'visible';
		if (!ownScroller && body.scrollHeight > body.clientHeight) {
			bottom = Math.max(bottom, top + body.scrollHeight);
		}
		const flow = bottom;
		const trailing =
			Math.max(0, px(inner.marginBottom)) +
			Math.max(0, px(outer.marginBottom)) +
			px(outer.paddingBottom) +
			px(outer.borderBottomWidth);
		if (root.scrollHeight > viewport && root.scrollHeight > flow + trailing + 1) {
			escaping = true;
		}

		// Absolutely positioned boxes anchored to the viewport escape body.
		const deep = flow <= 0 || escaping;
		let fixed = 0;
		let budget = deep ? 2000 : 200;
		const visit = (container: Element) => {
			for (let child = container.firstElementChild; child; child = child.nextElementSibling) {
				if (budget-- < 0) return;
				if (inert.test(child.localName)) continue;
				const style = getComputedStyle(child);
				if (style.display === 'none') continue;
				if (child.checkVisibility && !child.checkVisibility()) {
					if (style.display === 'contents') visit(child);
					continue;
				}
				const rect = child.getBoundingClientRect();
				const shown =
					rect.width > 0 &&
					rect.height > 0 &&
					rect.right > 0 &&
					rect.bottom + scrollY > 0 &&
					style.visibility !== 'hidden';
				if (style.position === 'fixed') {
					// Fixed layers sit outside the flow. Full-height ones get the stage.
					if (shown && style.opacity !== '0') {
						const spans = rect.bottom >= viewport - 2;
						fixed = Math.max(fixed, spans ? stage : rect.bottom);
					}
					continue;
				}
				if (shown && style.position === 'absolute') {
					const fills =
						flow <= 0 && rect.top <= 0 && Math.abs(rect.bottom - viewport) <= 1;
					bottom = Math.max(bottom, fills ? stage : rect.bottom + scrollY);
				} else if (shown && container === body) {
					// Margins can collapse through a plain block body.
					const margin = Math.max(0, px(style.marginBottom));
					bottom = Math.max(bottom, rect.bottom + scrollY + margin);
				} else if (shown) {
					bottom = Math.max(bottom, rect.bottom + scrollY);
				}
				if (deep && child.firstElementChild && style.overflowY === 'visible') {
					visit(child);
				}
			}
		};
		if (!ownScroller) visit(body);

		if (bottom <= 0) return Math.ceil(fixed);
		bottom += trailing;
		const scrollbar = innerHeight - root.clientHeight;
		if (scrollbar > 0 && scrollbar < 40) bottom += scrollbar;
		return Math.ceil(bottom - 0.05);
	}

	function measure() {
		const height = contentHeight();
		const gutter = innerWidth - root.clientWidth;
		if (gutter <= 0 || height > limit) return height;
		// A classic scrollbar narrows the layout. Measure at full width so
		// width-driven content such as charts does not keep the bar alive.
		const value = root.style.getPropertyValue('overflow-y');
		const priority = root.style.getPropertyPriority('overflow-y');
		root.style.setProperty('overflow-y', 'hidden', 'important');
		const wide = contentHeight();
		if (value) root.style.setProperty('overflow-y', value, priority);
		else root.style.removeProperty('overflow-y');
		return wide;
	}

	function report() {
		clearTimeout(timer);
		timer = undefined;
		if (!ready || expanded || !document.body || innerWidth <= 0 || innerHeight <= 0) return;
		let height = 0;
		try {
			height = measure();
		} catch {
			// Sizing is best effort and must not surface as an artifact error.
		}
		if (height <= 0) return;
		const key = height + '/' + innerHeight + '/' + innerWidth;
		if (key === lastSent) return;
		const interacted = height !== lastHeight && Date.now() - interactedAt < 1000;
		if (interacted) interactedAt = -Infinity;
		lastSent = key;
		lastHeight = height;
		send({
			type: 'artifact-size',
			height,
			viewport: innerHeight,
			width: innerWidth,
			interacted
		});
	}

	function schedule() {
		if (ready && timer === undefined) timer = setTimeout(report, 30);
	}

	addEventListener('message', (event) => {
		const data = event.data;
		if (event.source !== parent || data?.type !== 'artifact-layout') return;
		if (typeof data.limit === 'number' && data.limit > 0) limit = data.limit;
		if ((data.expanded === true) !== expanded) {
			expanded = !expanded;
			lastSent = '';
			applyRootPins();
		}
		syncStage();
		report();
	});

	const resizes = new ResizeObserver(report);
	const observeChildren = () => {
		for (const child of Array.from(document.body.children).slice(0, 50)) {
			resizes.observe(child);
		}
	};

	syncStage();
	new MutationObserver((records) => {
		for (const record of records) {
			const target =
				record.target instanceof Element ? record.target : record.target.parentElement;
			if (!target || (target === root && record.type === 'attributes')) continue;
			if (record.type === 'attributes' || target.localName === 'style') pinNode(target);
			record.addedNodes.forEach((node) => {
				if (node instanceof Element) pinTree(node);
			});
			if (ready && target === document.body && record.addedNodes.length) observeChildren();
		}
		schedule();
	}).observe(root, {
		childList: true,
		subtree: true,
		characterData: true,
		attributes: true,
		attributeFilter: ['style', 'class', 'hidden', 'open']
	});

	addEventListener('resize', () => {
		syncStage();
		report();
	});
	for (const type of ['load', 'transitionend', 'animationend', 'toggle']) {
		addEventListener(type, schedule, true);
	}

	addEventListener('DOMContentLoaded', () => {
		if (!document.body) return;
		try {
			pinTree(root);
			for (const sheet of document.adoptedStyleSheets ?? []) {
				eachRule(rulesOf(sheet), (rule) => pinStyle(rule.style));
			}
			pinRoot();
			syncStage();
		} catch {
			// Unusual stylesheets fall through to the feedback guard in the host.
		}
		ready = true;
		resizes.observe(document.body);
		observeChildren();
		report();
	});
}
