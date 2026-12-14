(function (root) {
	"use strict";

	const Fingerprinter =
		(root.LazyFiller && root.LazyFiller.Fingerprinter) ||
		(typeof require !== "undefined" ? require("./fingerprinter.js") : null);

	function isSearchField(el) {
		const type = (el.type || "").toLowerCase();
		if (type === "search") return true;
		if (el.getAttribute?.("role") === "searchbox") return true;
		if (el.getAttribute?.("enterkeyhint") === "search") return true;
		const ph = (el.getAttribute?.("placeholder") || "").toLowerCase();
		if (/\b(search|find|query|lookup)\b/.test(ph)) return true;
		if (el.closest?.('search, [role="search"], form[role="search"]'))
			return true;
		return false;
	}

	function isInsideOverlay(el) {
		let node = el;
		let depth = 0;
		while (node && depth < 25) {
			if (node.getAttribute) {
				const role = node.getAttribute("role");
				if (role === "dialog" || role === "alertdialog") return true;
				if (node.getAttribute("aria-modal") === "true") return true;

				const cls = typeof node.className === "string" ? node.className : "";
				const id = node.id || "";
				if (
					/modal|popup|overlay|newsletter|subscribe|cookie|consent|banner|toast|drawer/i.test(
						cls + " " + id,
					)
				)
					return true;

				if (typeof window !== "undefined" && window.getComputedStyle) {
					const s = window.getComputedStyle(node);
					if (
						(s.position === "fixed" || s.position === "absolute") &&
						parseInt(s.zIndex, 10) > 1000
					)
						return true;
				}
			}
			node = node.parentElement;
			depth++;
		}
		return false;
	}

	function isElementVisible(el) {
		if (!el) return false;
		if (el.type === "hidden") return false;
		if (el.disabled || el.readOnly) return false;
		if (el.closest && el.closest('[data-lazyfiller-ui="true"]')) return false;

		if (
			typeof window !== "undefined" &&
			typeof window.getComputedStyle === "function"
		) {
			const style = window.getComputedStyle(el);
			if (
				style.display === "none" ||
				style.visibility === "hidden" ||
				style.opacity === "0"
			) {
				return false;
			}
		}
		return true;
	}

	function collectFormControls(rootNode, results = []) {
		if (!rootNode || typeof rootNode.querySelectorAll !== "function")
			return results;
		const elements = rootNode.querySelectorAll("input, textarea, select");
		for (const el of elements) {
			if (isElementVisible(el)) {
				results.push(el);
			}
		}

		// Traverse open shadow roots
		const allNodes = rootNode.querySelectorAll("*");
		for (const node of allNodes) {
			if (node.shadowRoot && !(node.dataset && node.dataset.lazyfillerUi)) {
				collectFormControls(node.shadowRoot, results);
			}
		}
		return results;
	}

	function extractFieldMetadata(el, domain, doc) {
		const tagName = (el.tagName || "INPUT").toLowerCase();
		const type =
			tagName === "select"
				? el.multiple
					? "select-multiple"
					: "select-one"
				: tagName === "textarea"
					? "textarea"
					: (el.type || "text").toLowerCase();

		const label = Fingerprinter.extractLabelText(el, doc || el.ownerDocument);
		const name = el.getAttribute
			? el.getAttribute("name") || ""
			: el.name || "";
		const id = el.id || "";
		const placeholder = el.getAttribute
			? el.getAttribute("placeholder") || ""
			: el.placeholder || "";
		const ariaLabel = el.getAttribute
			? el.getAttribute("aria-label") || ""
			: "";
		const autocomplete = el.getAttribute
			? el.getAttribute("autocomplete") || ""
			: "";
		const role = el.getAttribute ? el.getAttribute("role") || "" : "";
		const isSearchContext = Boolean(
			typeof el.closest === "function" &&
			el.closest('search, [role="search"], form[role="search"]'),
		);

		const fingerprint = Fingerprinter.generateFingerprint({
			domain,
			label,
			name,
			type,
			placeholder,
		});

		const currentValue =
			type === "checkbox"
				? el.checked
					? "true"
					: ""
				: typeof el.value === "string"
					? el.value
					: "";

		return {
			fingerprint,
			domain: Fingerprinter.normalizeDomain(domain),
			tagName,
			type,
			name,
			id,
			label,
			placeholder,
			ariaLabel,
			autocomplete,
			role,
			isSearchContext,
			currentValue,
			isSearchField: isSearchField(el),
			isInOverlay: isInsideOverlay(el),
			isInForm: Boolean(el.closest && el.closest("form")),
		};
	}

	function extractRadioGroupLabel(radios, doc) {
		const first = radios[0];
		if (!first) return "";
		if (typeof first.closest === "function") {
			const fieldset = first.closest("fieldset");
			if (fieldset) {
				const legend = fieldset.querySelector("legend");
				if (legend && legend.textContent) return legend.textContent.trim();
			}
		}
		return first.getAttribute("aria-label") || first.name || "";
	}

	function scanFields(doc, domain) {
		const documentRef =
			doc || (typeof document !== "undefined" ? document : null);
		if (!documentRef) return { fields: [], elementMap: new Map() };

		const host =
			domain ||
			(typeof location !== "undefined" && location.hostname
				? location.hostname
				: "localhost");

		const elements = collectFormControls(documentRef);
		const counts = new Map();
		const fields = [];
		const elementMap = new Map();
		const radioGroups = new Map();
		const nonRadioElements = [];

		for (const el of elements) {
			const tag = (el.tagName || "").toUpperCase();
			const type = (el.type || "").toLowerCase();
			if (tag === "INPUT" && type === "radio" && el.name) {
				const groupKey = el.name;
				if (!radioGroups.has(groupKey)) radioGroups.set(groupKey, []);
				radioGroups.get(groupKey).push(el);
			} else {
				nonRadioElements.push(el);
			}
		}

		for (const el of nonRadioElements) {
			const meta = extractFieldMetadata(el, host, documentRef);
			if (meta.isSearchField) continue;
			if (meta.isInOverlay) continue;
			const idx = counts.get(meta.fingerprint) || 0;
			counts.set(meta.fingerprint, idx + 1);

			const fieldKey = `${meta.fingerprint}::${idx}`;
			fields.push({ ...meta, fieldKey });
			elementMap.set(fieldKey, el);
		}

		for (const [groupName, radios] of radioGroups.entries()) {
			const label = extractRadioGroupLabel(radios, documentRef);
			const checked = radios.find((r) => r.checked);
			const fingerprint = Fingerprinter.generateFingerprint({
				domain: host,
				label,
				name: groupName,
				type: "radio",
				placeholder: "",
			});
			const idx = counts.get(fingerprint) || 0;
			counts.set(fingerprint, idx + 1);

			const fieldKey = `${fingerprint}::${idx}`;
			fields.push({
				fingerprint,
				domain: Fingerprinter.normalizeDomain(host),
				tagName: "input",
				type: "radio",
				name: groupName,
				id: radios[0]?.id || "",
				label,
				placeholder: "",
				ariaLabel: radios[0]?.getAttribute?.("aria-label") || "",
				autocomplete: "",
				currentValue: checked ? checked.value : "",
				options: radios.map((r) => ({
					value: r.value,
					label: Fingerprinter.extractLabelText(r, documentRef) || r.value,
				})),
				fieldKey,
			});
			elementMap.set(fieldKey, radios);
		}

		return { fields, elementMap };
	}

	function waitForStableDOM(options = {}) {
		const stabilityDelayMs = options.stabilityDelayMs ?? 500;
		const maxWaitMs = options.maxWaitMs ?? 2500;
		const target =
			options.target ||
			(typeof document !== "undefined" ? document.body : null);

		if (!target || typeof MutationObserver === "undefined") {
			return Promise.resolve();
		}

		return new Promise((resolve) => {
			let settled = false;
			let idleTimer = null;
			let maxTimer = null;
			let observer = null;

			const finish = () => {
				if (settled) return;
				settled = true;
				if (idleTimer) clearTimeout(idleTimer);
				if (maxTimer) clearTimeout(maxTimer);
				if (observer) observer.disconnect();
				resolve();
			};

			const resetIdle = () => {
				if (idleTimer) clearTimeout(idleTimer);
				idleTimer = setTimeout(finish, stabilityDelayMs);
			};

			observer = new MutationObserver(() => {
				resetIdle();
			});

			observer.observe(target, {
				childList: true,
				subtree: true,
				attributes: true,
				attributeFilter: ["style", "class", "hidden", "disabled"],
			});

			maxTimer = setTimeout(finish, maxWaitMs);
			resetIdle();
		});
	}

	const api = {
		isElementVisible,
		collectFormControls,
		extractFieldMetadata,
		scanFields,
		waitForStableDOM,
	};

	root.LazyFiller = root.LazyFiller || {};
	root.LazyFiller.Detector = api;

	if (typeof module !== "undefined" && module.exports) {
		module.exports = api;
	}
})(typeof globalThis !== "undefined" ? globalThis : this);
