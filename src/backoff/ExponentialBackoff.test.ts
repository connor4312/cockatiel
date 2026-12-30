import { expectDurations } from './Backoff.test.js';
import { ExponentialBackoff } from './ExponentialBackoff.js';
import { noJitterGenerator } from './ExponentialBackoffGenerators.js';

describe('ExponentialBackoff', () => {
  it('works', () => {
    const b = new ExponentialBackoff({ generator: noJitterGenerator });
    expectDurations(b, [128, 256, 512, 1024, 2048, 4096, 8192, 16384, 30000, 30000, 30000]);
  });

  it('uses the defaults for options that are undefined', () => {
    const b = new ExponentialBackoff({
      generator: noJitterGenerator,
      maxDelay: undefined,
      exponent: undefined,
      initialDelay: undefined,
    });
    expectDurations(b, [128, 256, 512, 1024, 2048, 4096, 8192, 16384, 30000, 30000, 30000]);
  });

  it('uses the default generator when it is undefined', () => {
    const b = new ExponentialBackoff({ generator: undefined, maxDelay: 0 });
    expectDurations(b, [0, 0, 0]);
  });
});
