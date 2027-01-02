/**
 * Long work on the page's only thread, done in slices: the camera, the spinner and the user's taps get their
 * turn in between. `await breath()` at any point where the work can wait; it only pauses when the slice has
 * lasted `sliceMs`, so calling it often costs next to nothing.
 */
export type Breath = () => Promise<void> | undefined;

export function breather(sliceMs = 12): Breath {
  let since = performance.now();
  return () => {
    if (performance.now() - since < sliceMs) return undefined;
    return new Promise((done) =>
      setTimeout(() => {
        since = performance.now();
        done();
      }, 0),
    );
  };
}

/** Runs the steps of `work` to the end in slices. Each `yield` is a place where it may pause. */
export async function inSlices<T>(work: Generator<void, T>, breath: Breath = breather()): Promise<T> {
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
    const wait = breath();
    if (wait) await wait;
  }
}

/** Runs the steps of `work` to the end at once. */
export function atOnce<T>(work: Generator<void, T>): T {
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
  }
}
