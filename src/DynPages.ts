import { Dyn } from './Dyn';

/**
 * Legacy entry point — wraps the new Dyn class.
 * Registers a DOMContentLoaded listener that scans the full document.
 * @deprecated Use `new Dyn(root).scan()` directly for explicit control.
 */
export function init() {
  document.addEventListener('DOMContentLoaded', () => {
    const dyn = new Dyn();
    dyn.scan();
  });
}
