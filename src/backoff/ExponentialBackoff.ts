import { IBackoff, IBackoffFactory } from './Backoff.js';
import { decorrelatedJitterGenerator, GeneratorFn } from './ExponentialBackoffGenerators.js';

/**
 * Options passed into {@link ExponentialBackoff}.
 */
export interface IExponentialBackoffOptions<S> {
  /**
   * Delay generator function to use. This package provides several of these/
   * Defaults to "decorrelatedJitterGenerator", a good default for most
   * scenarios (see the linked Polly issue).
   *
   * @see https://github.com/App-vNext/Polly/issues/530
   * @see https://aws.amazon.com/blogs/architecture/exponential-backoff-and-jitter/
   */
  generator: GeneratorFn<S>;

  /**
   * Maximum delay, in milliseconds. Defaults to 30s.
   */
  maxDelay: number;

  /**
   * Backoff exponent. Defaults to 2.
   */
  exponent: number;

  /**
   * The initial, first delay of the backoff, in milliseconds.
   * Defaults to 128ms.
   */
  initialDelay: number;
}

const defaultOptions: IExponentialBackoffOptions<any> = {
  generator: decorrelatedJitterGenerator,
  maxDelay: 30000,
  exponent: 2,
  initialDelay: 128,
};

export class ExponentialBackoff<S> implements IBackoffFactory<unknown> {
  private readonly options: IExponentialBackoffOptions<S>;

  /**
   * An implementation of exponential backoff.
   */
  constructor(options?: Partial<IExponentialBackoffOptions<S>>) {
    this.options = { ...defaultOptions, ...options };
    this.options.generator ??= defaultOptions.generator;
    this.options.maxDelay ??= defaultOptions.maxDelay;
    this.options.exponent ??= defaultOptions.exponent;
    this.options.initialDelay ??= defaultOptions.initialDelay;
  }

  public next() {
    return instance(this.options).next(undefined);
  }
}

/**
 * An implementation of exponential backoff.
 */
const instance = <S>(
  options: IExponentialBackoffOptions<S>,
  state?: S,
  delay = 0,
  attempt = -1,
): IBackoff<unknown> => ({
  duration: delay,
  next() {
    const [nextDelay, nextState] = options.generator(state, options);
    return instance(options, nextState, nextDelay, attempt + 1);
  },
});
