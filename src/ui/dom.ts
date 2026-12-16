type Child = Node | string | null | undefined | false;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | boolean | ((e: Event) => void) | undefined> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (typeof v === 'function') node.addEventListener(k, v);
    else if (v === true) node.setAttribute(k, '');
    else if (k === 'text') node.textContent = v;
    else node.setAttribute(k, v);
  }
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c);
  }
  return node;
}

export function clear(node: Element): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}

export function button(
  label: string,
  onClick: () => void,
  attrs: Record<string, string | boolean> = {},
): HTMLButtonElement {
  return el('button', { type: 'button', text: label, click: onClick, ...attrs });
}

/** A row of joined buttons where exactly one is pressed. */
export function segmented<T extends string | number>(
  options: readonly T[],
  value: T,
  onChange: (v: T) => void,
  label: string,
): { el: HTMLElement; set(v: T): void } {
  const buttons = options.map((o) =>
    el('button', {
      type: 'button',
      text: String(o),
      'aria-pressed': String(o === value),
      click: () => {
        set(o);
        onChange(o);
      },
    }),
  );
  const root = el('div', { class: 'segmented', role: 'group', 'aria-label': label }, ...buttons);
  function set(v: T): void {
    buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(options[i] === v)));
  }
  return { el: root, set };
}

/** Labelled range input with its value spelled out. */
export function slider(opts: {
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  format: (v: number) => string;
  onChange: (v: number) => void;
}): { el: HTMLElement; set(v: number): void } {
  const input = el('input', {
    type: 'range',
    min: String(opts.min),
    max: String(opts.max),
    step: String(opts.step),
    'aria-label': opts.label,
  });
  const value = el('output', {});
  let shown = NaN;
  function set(v: number): void {
    if (v === shown) return;
    shown = v;
    input.value = String(v);
    const share = (v - opts.min) / (opts.max - opts.min);
    input.style.setProperty('--fill', `${(share * 100).toFixed(1)}%`);
    value.textContent = opts.format(v);
    input.setAttribute('aria-valuetext', opts.format(v));
  }
  input.addEventListener('input', () => {
    const v = Number(input.value);
    set(v);
    opts.onChange(v);
  });
  set(opts.value);
  return {
    el: el('label', { class: 'slider' }, el('span', { text: opts.label }), input, value),
    set,
  };
}

/** Row of minus, count, plus. */
export function stepper(opts: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
}): HTMLElement {
  const { label, value, min, max } = opts;
  return el(
    'div',
    { class: 'stepper', role: 'group', 'aria-label': `number of ${label}` },
    button('−', () => opts.onChange(value - 1), {
      'aria-label': `fewer ${label}`,
      disabled: value <= min,
    }),
    button('+', () => opts.onChange(value + 1), {
      'aria-label': `more ${label}`,
      disabled: value >= max,
    }),
  );
}
