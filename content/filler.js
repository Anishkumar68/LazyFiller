(function (root) {
  'use strict';

  function getNativeValueSetter(element) {
    if (!element) return null;
    const tag = (element.tagName || '').toUpperCase();
    let proto = null;
    if (tag === 'TEXTAREA' && typeof HTMLTextAreaElement !== 'undefined') {
      proto = HTMLTextAreaElement.prototype;
    } else if (tag === 'SELECT' && typeof HTMLSelectElement !== 'undefined') {
      proto = HTMLSelectElement.prototype;
    } else if (typeof HTMLInputElement !== 'undefined') {
      proto = HTMLInputElement.prototype;
    }
    if (!proto) return null;
    const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
    return descriptor && typeof descriptor.set === 'function' ? descriptor.set : null;
  }

  function getNativeCheckedSetter() {
    if (typeof HTMLInputElement === 'undefined') return null;
    const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'checked');
    return descriptor && typeof descriptor.set === 'function' ? descriptor.set : null;
  }

  function resetReactValueTracker(element, previousValue) {
    const tracker = element && element._valueTracker;
    if (tracker && typeof tracker.setValue === 'function') {
      tracker.setValue(previousValue === undefined ? '' : String(previousValue));
    }
  }

  function dispatchFieldEvents(element, EventCtor, dataValue) {
    const Ev = EventCtor || (typeof Event !== 'undefined' ? Event : null);
    if (!Ev) return;

    element.dispatchEvent(new Ev('focus', { bubbles: false }));

    const InputEv =
      !EventCtor && typeof InputEvent !== 'undefined' ? InputEvent : null;
    if (InputEv && dataValue !== undefined) {
      element.dispatchEvent(
        new InputEv('input', {
          bubbles: true,
          cancelable: true,
          inputType: 'insertText',
          data: String(dataValue)
        })
      );
    } else {
      element.dispatchEvent(new Ev('input', { bubbles: true, cancelable: true }));
    }

    element.dispatchEvent(new Ev('change', { bubbles: true, cancelable: true }));
    element.dispatchEvent(new Ev('blur', { bubbles: false }));
  }

  function resolveSelectValue(selectEl, targetValue) {
    const options = Array.from(selectEl.options || []);
    const targetLower = String(targetValue || '').trim().toLowerCase();
    if (!targetLower) return null;

    const exactVal = options.find((opt) => opt.value.toLowerCase() === targetLower);
    if (exactVal) return exactVal.value;

    const exactText = options.find((opt) => opt.textContent.trim().toLowerCase() === targetLower);
    if (exactText) return exactText.value;

    const partialText = options.find((opt) =>
      opt.textContent.trim().toLowerCase().includes(targetLower)
    );
    return partialText ? partialText.value : null;
  }

  function setRadioGroupValue(radios, rawValue, EventCtor) {
    const targetLower = String(rawValue ?? '').trim().toLowerCase();
    if (!targetLower) {
      return { applied: false, expectedValue: '', reason: 'empty_radio_value' };
    }

    const match =
      radios.find((r) => String(r.value || '').trim().toLowerCase() === targetLower) ||
      radios.find((r) => {
        const lbl =
          r.getAttribute?.('aria-label') ||
          r.closest?.('label')?.textContent ||
          '';
        return lbl.trim().toLowerCase() === targetLower;
      });

    if (!match) {
      return { applied: false, expectedValue: String(rawValue), reason: 'option_not_found' };
    }

    const setter = getNativeCheckedSetter();
    const prev = match.checked;
    if (setter) {
      setter.call(match, true);
    } else {
      match.checked = true;
    }
    resetReactValueTracker(match, prev ? 'true' : 'false');
    dispatchFieldEvents(match, EventCtor);
    return { applied: true, expectedValue: String(match.value) };
  }

  function setNativeValue(element, rawValue, options = {}) {
    if (!element) {
      return { applied: false, expectedValue: '', reason: 'missing_element' };
    }

    const EventCtor = options.EventCtor;

    if (Array.isArray(element)) {
      return setRadioGroupValue(element, rawValue, EventCtor);
    }

    const tag = (element.tagName || '').toUpperCase();
    const type = (element.type || 'text').toLowerCase();

    if (tag === 'INPUT' && type === 'radio') {
      return setRadioGroupValue([element], rawValue, EventCtor);
    }

    if (tag === 'INPUT' && type === 'checkbox') {
      const boolVal =
        rawValue === true ||
        String(rawValue).toLowerCase() === 'true' ||
        String(rawValue) === '1' ||
        String(rawValue).toLowerCase() === 'yes';
      const setter = getNativeCheckedSetter();
      const prev = element.checked;
      if (setter) {
        setter.call(element, boolVal);
      } else {
        element.checked = boolVal;
      }
      resetReactValueTracker(element, prev ? 'true' : 'false');
      dispatchFieldEvents(element, EventCtor);
      return { applied: true, expectedValue: boolVal ? 'true' : 'false' };
    }

    if (tag === 'SELECT') {
      const matchedOptValue = resolveSelectValue(element, rawValue);
      if (matchedOptValue === null) {
        return { applied: false, expectedValue: String(rawValue), reason: 'option_not_found' };
      }
      const prev = element.value;
      const setter = getNativeValueSetter(element);
      if (setter) {
        setter.call(element, matchedOptValue);
      } else {
        element.value = matchedOptValue;
      }
      resetReactValueTracker(element, prev);
      dispatchFieldEvents(element, EventCtor);
      return { applied: true, expectedValue: matchedOptValue };
    }

    const stringVal = String(rawValue ?? '');
    const prev = element.value;
    const setter = getNativeValueSetter(element);
    if (setter) {
      setter.call(element, stringVal);
    } else {
      element.value = stringVal;
    }

    // Ensure React's _valueTracker sees a change from prev -> stringVal
    resetReactValueTracker(element, prev === stringVal ? '' : prev);
    dispatchFieldEvents(element, EventCtor, stringVal);

    return { applied: true, expectedValue: stringVal };
  }

  const api = {
    getNativeValueSetter,
    resolveSelectValue,
    setNativeValue
  };

  root.LazyFiller = root.LazyFiller || {};
  root.LazyFiller.Filler = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
