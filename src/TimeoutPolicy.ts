import { deriveAbortController } from './common/abort.js';
import { Event, EventEmitter, onAbort } from './common/Event.js';
import { ExecuteWrapper, returnOrThrow } from './common/Executor.js';
import { TaskCancelledError } from './errors/TaskCancelledError.js';
import { IPolicy } from './Policy.js';

export enum TimeoutStrategy {
  /**
   * Cooperative timeouts will simply revoke the inner cancellation token,
   * assuming the caller handles cancellation and throws or returns appropriately.
   */
  Cooperative = 'optimistic',

  /**
   * Aggressive cancellation immediately throws
   */
  Aggressive = 'aggressive',
}

export interface ICancellationContext {
  signal: AbortSignal;
}

export interface ITimeoutOptions {
  /** Strategy for timeouts, "Cooperative", or "Accessive" */
  strategy: TimeoutStrategy;
  /**
   * Whether the AbortSignal should be aborted when the
   * function returns. Defaults to true.
   */
  abortOnReturn?: boolean;
}

export class TimeoutPolicy implements IPolicy<ICancellationContext> {
  declare readonly _altReturn: never;

  private readonly timeoutEmitter = new EventEmitter<void>();

  /**
   * @inheritdoc
   */
  public readonly onTimeout = this.timeoutEmitter.addListener;

  /**
   * @inheritdoc
   */
  public get onFailure() {
    return this.executor.onFailure;
  }

  /**
   * @inheritdoc
   */
  public get onSuccess() {
    return this.executor.onSuccess;
  }

  constructor(
    private readonly duration: number,
    private readonly options: ITimeoutOptions,
    private readonly executor = new ExecuteWrapper(),
    private readonly unref = false,
  ) {}

  /**
   * When timing out, a referenced timer is created. This means the Node.js
   * event loop is kept active while we're waiting for the timeout, as long as
   * the function hasn't returned. Calling this method on the timeout builder
   * will unreference the timer, allowing the process to exit even if a
   * timeout might still be happening.
   */
  public dangerouslyUnref() {
    const t = new TimeoutPolicy(this.duration, this.options, this.executor, true);
    return t;
  }

  /**
   * Executes the given function.
   * @param fn Function to execute. Takes in a nested cancellation token.
   * @throws a {@link TaskCancelledError} if a timeout occurs
   */
  public async execute<T>(
    fn: (context: ICancellationContext, signal: AbortSignal) => PromiseLike<T> | T,
    signal?: AbortSignal,
  ): Promise<T> {
    const { ctrl: aborter, dispose: disposeAbort } = deriveAbortController(signal);
    // Only the timer is a timeout. A parent signal can abort `aborter` too,
    // which is a cancellation and must not report a timeout.
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      aborter.abort();
    }, this.duration);
    if (this.unref) {
      timer.unref();
    }

    const context = { signal: aborter.signal };

    const onceAborted = onAbort(aborter.signal);
    const onCancelledListener = onceAborted.event(() => {
      if (timedOut) {
        this.timeoutEmitter.emit();
      }
    });

    try {
      if (this.options.strategy === TimeoutStrategy.Cooperative) {
        return returnOrThrow(await this.executor.invoke(fn, context, aborter.signal));
      }

      return await this.executor
        .invoke(async () =>
          Promise.race<T>([
            Promise.resolve(fn(context, aborter.signal)),
            Event.toPromise(onceAborted.event).then(() => {
              throw timedOut
                ? new TaskCancelledError(`Operation timed out after ${this.duration}ms`)
                : new TaskCancelledError();
            }),
          ]),
        )
        .then(returnOrThrow);
    } finally {
      onCancelledListener.dispose();
      onceAborted.dispose();
      if (this.options.abortOnReturn !== false) {
        aborter.abort();
      }
      clearTimeout(timer);
      disposeAbort();
    }
  }
}
