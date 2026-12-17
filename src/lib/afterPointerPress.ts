/**
 * afterPointerPress — hold a layout change until the press that caused it ends.
 *
 * WHY: the question editors show their formatting toolbar only while focused.
 * Pressing a button elsewhere (Update, Add Question) blurs the editor on
 * MOUSEDOWN, so the toolbar vanished mid-press and the page got ~37 px shorter.
 * The button moved out from under the pointer, mouseup landed on the panel
 * around it, and the browser sent the click to that panel instead of the
 * button: Update silently did nothing. Nothing was saved, while the form went
 * on holding the new text, so the editor showed the edit and the preview and
 * the student view (both read the database) showed the old question.
 *
 * Hiding only after pointerup — plus one macrotask, so mouseup and click are
 * dispatched against the layout the user pressed on — keeps the button where
 * it was until the click has landed. With no press in progress (Tab key,
 * touch, where focus moves only after the finger lifts) it runs at once.
 */

let pressing = false;

if (typeof window !== "undefined") {
  const release = () => {
    pressing = false;
  };
  window.addEventListener("pointerdown", () => {
    pressing = true;
  }, true);
  window.addEventListener("pointerup", release, true);
  window.addEventListener("pointercancel", release, true);
}

export function afterPointerPress(fn: () => void): void {
  if (!pressing) {
    fn();
    return;
  }
  const run = () => {
    window.removeEventListener("pointerup", run, true);
    window.removeEventListener("pointercancel", run, true);
    setTimeout(fn, 0);
  };
  window.addEventListener("pointerup", run, true);
  window.addEventListener("pointercancel", run, true);
}

/**
 * The editors' blur rule: hide the toolbar once focus has really left `el`,
 * but not before the press that moved it is over — and not at all if focus has
 * come back inside by then.
 */
export function hideWhenFocusLeaves(el: HTMLElement, hide: () => void): void {
  afterPointerPress(() => {
    if (!el.contains(document.activeElement)) hide();
  });
}
