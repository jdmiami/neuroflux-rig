export function holdCompare(button, onChange) {
  let held = false;
  let pointer = null;
  let key = null;

  function change(value) {
    if (held === value) return;
    held = value;
    button.setAttribute('aria-pressed', String(value));
    onChange(value);
  }

  function release() {
    const captured = pointer;
    pointer = null;
    key = null;
    if (captured != null && button.hasPointerCapture(captured)) button.releasePointerCapture(captured);
    change(false);
  }

  button.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary || button.disabled) return;
    pointer = event.pointerId;
    button.setPointerCapture(pointer);
    change(true);
  });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    button.addEventListener(type, event => {
      if (event.pointerId === pointer) release();
    });
  }
  button.addEventListener('keydown', event => {
    if (button.disabled || ![' ', 'Enter'].includes(event.key)) return;
    event.preventDefault();
    if (event.repeat) return;
    key = event.key;
    change(true);
  });
  button.addEventListener('keyup', event => {
    if (event.key !== key) return;
    event.preventDefault();
    release();
  });
  // Assistive technology can activate the native button without a held key.
  button.addEventListener('click', event => {
    if (event.detail === 0 && pointer == null && key == null) change(!held);
  });
  button.addEventListener('contextmenu', event => event.preventDefault());
  button.addEventListener('blur', release);
  window.addEventListener('blur', release);
  document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });
  return {release, get held() { return held; }};
}
