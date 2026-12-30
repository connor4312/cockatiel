/**
 * The largest delay `setTimeout` accepts without overflowing its signed
 * 32-bit internal representation. Larger delays are clamped to 1ms (with a
 * TimeoutOverflowWarning) by Node.js, so a timeout or backoff of e.g. 30
 * days would otherwise fire almost immediately.
 */
const maxTimeout = 2 ** 31 - 1;

export interface ITimer {
  clear(): void;
  unref(): void;
}

/**
 * Like `setTimeout`, but supports delays longer than {@link maxTimeout} by
 * scheduling them in chunks.
 */
export const setLongTimeout = (callback: () => void, duration: number): ITimer => {
  let remaining = duration;
  let timer: ReturnType<typeof setTimeout>;
  let unref = false;

  const schedule = () => {
    const chunk = Math.min(remaining, maxTimeout);
    timer = setTimeout(() => {
      remaining -= chunk;
      if (remaining > 0) {
        schedule();
      } else {
        callback();
      }
    }, chunk);

    if (unref) {
      timer.unref();
    }
  };

  schedule();

  return {
    clear: () => clearTimeout(timer),
    unref: () => {
      unref = true;
      timer.unref();
    },
  };
};
