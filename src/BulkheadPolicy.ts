import { neverAbortedSignal } from './common/abort.js';
import { defer } from './common/defer.js';
import { EventEmitter, onAbort } from './common/Event.js';
import { ExecuteWrapper, returnOrThrow } from './common/Executor.js';
import { BulkheadRejectedError } from './errors/BulkheadRejectedError.js';
import { TaskCancelledError } from './errors/Errors.js';
import { IDefaultPolicyContext, IPolicy } from './Policy.js';

const noop = () => {};

interface IQueueItem<T> {
  signal: AbortSignal;
  fn(context: IDefaultPolicyContext): Promise<T> | T;
  resolve(value: T): void;
  reject(error: unknown): void;
  /** Stops listening for the signal's abort once the item leaves the queue. */
  dispose(): void;
}

export class BulkheadPolicy implements IPolicy {
  declare public readonly _altReturn: never;

  private active = 0;
  private readonly queue: Array<IQueueItem<unknown>> = [];
  private readonly onRejectEmitter = new EventEmitter<void>();
  private readonly executor = new ExecuteWrapper();

  /**
   * @inheritdoc
   */
  public readonly onSuccess = this.executor.onSuccess;

  /**
   * @inheritdoc
   */
  public readonly onFailure = this.executor.onFailure;

  /**
   * Emitter that fires when an item is rejected from the bulkhead.
   */
  public readonly onReject = this.onRejectEmitter.addListener;

  /**
   * Returns the number of available execution slots at this point in time.
   */
  public get executionSlots() {
    return this.capacity - this.active;
  }

  /**
   * Returns the number of queue slots at this point in time.
   */
  public get queueSlots() {
    return this.queueCapacity - this.queue.length;
  }

  /**
   * Bulkhead limits concurrent requests made.
   */
  constructor(
    private readonly capacity: number,
    private readonly queueCapacity: number,
  ) {}

  /**
   * Executes the given function.
   * @param fn Function to execute
   * @throws a {@link BulkheadRejectedException} if the bulkhead limits are exceeeded
   */
  public async execute<T>(
    fn: (context: IDefaultPolicyContext) => PromiseLike<T> | T,
    signal = neverAbortedSignal,
  ): Promise<T> {
    if (signal.aborted) {
      throw new TaskCancelledError();
    }

    if (this.active < this.capacity) {
      this.active++;
      return this.executeInSlot(fn, signal);
    }

    if (this.queue.length < this.queueCapacity) {
      const { resolve, reject, promise } = defer<T>();
      const item: IQueueItem<unknown> = { signal, fn, resolve, reject, dispose: noop };
      // A queued call that is cancelled leaves the queue right away, rather than
      // holding its queue slot until an execution slot frees up.
      if (signal !== neverAbortedSignal) {
        const abortEvt = onAbort(signal);
        item.dispose = abortEvt.dispose;
        abortEvt.event(() => {
          const index = this.queue.indexOf(item);
          if (index !== -1) {
            this.queue.splice(index, 1);
            reject(new TaskCancelledError());
          }
        });
      }
      this.queue.push(item);
      return promise;
    }

    this.onRejectEmitter.emit();
    throw new BulkheadRejectedError(this.capacity, this.queueCapacity);
  }

  private async executeInSlot<T>(
    fn: (context: IDefaultPolicyContext) => PromiseLike<T> | T,
    signal: AbortSignal,
  ): Promise<T> {
    try {
      return returnOrThrow(await this.executor.invoke(fn, { signal }));
    } finally {
      this.dequeue();
    }
  }

  private dequeue() {
    const item = this.queue.shift();
    if (!item) {
      this.active--;
      return;
    }

    item.dispose();

    // Transfer the current slot before yielding to other callers.
    Promise.resolve().then(() => {
      if (item.signal.aborted) {
        item.reject(new TaskCancelledError());
        this.dequeue();
        return;
      }

      this.executeInSlot(item.fn, item.signal).then(item.resolve, item.reject);
    });
  }
}
