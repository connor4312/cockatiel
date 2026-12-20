import { expect } from 'chai';
import { stub } from 'sinon';
import { TaskCancelledError } from '../errors/TaskCancelledError.js';
import { abortedSignal } from './abort.js';
import { Event, EventEmitter, MemorizingEventEmitter } from './Event.js';

describe('Event', () => {
  it('emits events', () => {
    const s1 = stub();
    const s2 = stub();
    const s3 = stub();
    const emitter = new EventEmitter<number>();

    const l1 = emitter.addListener(s1);
    emitter.emit(1);
    const l2 = emitter.addListener(s2);
    emitter.emit(2);
    const l3 = emitter.addListener(s3);
    emitter.emit(3);

    l1.dispose();
    emitter.emit(4);
    l2.dispose();
    emitter.emit(5);
    l3.dispose();
    emitter.emit(6);

    expect(s1.args).to.deep.equal([[1], [2], [3]]);
    expect(s2.args).to.deep.equal([[2], [3], [4]]);
    expect(s3.args).to.deep.equal([[3], [4], [5]]);
  });

  for (const existing of [1, 2, 3]) {
    it(`does not call a listener added during an emit (${existing} existing)`, () => {
      const emitter = new EventEmitter<number>();
      const added = stub();
      for (let i = 0; i < existing - 1; i++) {
        emitter.addListener(() => {});
      }
      emitter.addListener(v => {
        if (v === 1) {
          emitter.addListener(added);
        }
      });

      emitter.emit(1);
      expect(added).to.not.have.been.called;

      emitter.emit(2);
      expect(added).to.have.been.calledOnceWith(2);
    });
  }

  it('waits for the next event when subscribing from inside a listener', async () => {
    const emitter = new EventEmitter<number>();
    emitter.addListener(() => {});
    const next: Promise<number>[] = [];
    emitter.addListener(v => {
      if (v === 1) {
        next.push(Event.toPromise(emitter.addListener));
      }
    });

    emitter.emit(1);
    emitter.emit(2);

    expect(await next[0]).to.equal(2);
  });

  describe('once', () => {
    it('unregisters a listener that throws', () => {
      const emitter = new EventEmitter<number>();
      let calls = 0;
      Event.once(emitter.addListener, () => {
        calls++;
        throw new Error('listener failed');
      });

      for (const v of [1, 2]) {
        try {
          emitter.emit(v);
        } catch {
          // the listener's own error
        }
      }

      expect(calls).to.equal(1);
      expect(emitter.size).to.equal(0);
    });

    it('does not call a re-entrant listener twice', () => {
      const emitter = new EventEmitter<number>();
      const seen: number[] = [];
      Event.once(emitter.addListener, v => {
        seen.push(v);
        if (v === 1) {
          emitter.emit(2);
        }
      });

      emitter.emit(1);

      expect(seen).to.deep.equal([1]);
      expect(emitter.size).to.equal(0);
    });

    it('calls the listener once when the event fires during subscription', () => {
      const s = stub();
      const d = Event.once(l => {
        l(1);
        l(2);
        return { dispose: () => undefined };
      }, s);

      expect(s.args).to.deep.equal([[1]]);
      d.dispose();
    });
  });

  it('memorizes event emissions', () => {
    const s1 = stub();
    const s2 = stub();
    const emitter = new MemorizingEventEmitter<number>();
    expect(emitter.hasEmitted).to.be.false;
    emitter.addListener(s1);
    emitter.emit(42);

    expect(emitter.hasEmitted).to.be.true;
    emitter.addListener(s2);

    expect(s1).to.have.been.calledOnceWith(42);
    expect(s2).to.have.been.calledOnceWith(42);
  });

  it('emits events once', () => {
    const s = stub();
    const emitter = new EventEmitter<number>();

    Event.once(emitter.addListener, s);
    emitter.emit(42);
    emitter.emit(42);

    expect(s).to.have.been.calledOnceWith(42);
  });

  it('emits events once with sync call', () => {
    const s = stub();
    const emitter = new MemorizingEventEmitter<number>();

    emitter.emit(42);
    Event.once(emitter.addListener, s);
    emitter.emit(42);

    expect(s).to.have.been.calledOnceWith(42);
  });

  it('converts to promise', async () => {
    const emitter = new EventEmitter<number>();
    const v = Event.toPromise(emitter.addListener);
    emitter.emit(42);
    expect(await v).to.equal(42);

    expect(emitter.size).to.equal(0);
  });

  it('cancels conversion to promise', async () => {
    const emitter = new EventEmitter<number>();
    const cts = new AbortController();
    setTimeout(() => cts.abort(), 1);
    const v = Event.toPromise(emitter.addListener, cts.signal);
    await expect(v).to.eventually.be.rejectedWith(TaskCancelledError);
    expect(emitter.size).to.equal(0);
  });

  it('cancels conversion to promise sync', async () => {
    const emitter = new EventEmitter<number>();
    const v = Event.toPromise(emitter.addListener, abortedSignal);
    await expect(v).to.eventually.be.rejectedWith(TaskCancelledError);
    expect(emitter.size).to.equal(0);
  });
});
