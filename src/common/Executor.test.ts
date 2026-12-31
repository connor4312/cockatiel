import { expect } from 'chai';
import { SinonStub, stub } from 'sinon';
import { ExecuteWrapper } from './Executor.js';

class HandledError extends Error {}

describe('executor', () => {
  let executor: ExecuteWrapper;
  let onSuccess: SinonStub;
  let onFailure: SinonStub;

  beforeEach(() => {
    executor = new ExecuteWrapper(
      error => error instanceof HandledError,
      r => typeof r === 'number' && r % 2 === 0,
    );
    onSuccess = stub();
    onFailure = stub();
    executor.onFailure(onFailure);
    executor.onSuccess(onSuccess);
  });

  it('handles successful calls', async () => {
    const r = await executor.invoke(x => x * 3, 5);
    expect(r).to.deep.equal({ success: 15 });
    expect(onSuccess).to.been.calledOnce;
    expect(onSuccess.args[0][0].duration).to.be.greaterThan(0);
  });

  it('does not treat an error thrown by an onSuccess listener as a failed call', async () => {
    const listenerError = new Error('listener failed');
    const policy = new ExecuteWrapper(() => true);
    const onFailure = stub();
    policy.onSuccess(() => {
      throw listenerError;
    });
    policy.onFailure(onFailure);

    await expect(policy.invoke(() => 42)).to.eventually.be.rejectedWith(listenerError);
    expect(onFailure).to.not.have.been.called;
  });

  it('emits a handled result once if an onFailure listener throws', async () => {
    const listenerError = new Error('listener failed');
    const policy = new ExecuteWrapper(
      () => true,
      () => true,
    );
    const onFailure = stub().throws(listenerError);
    policy.onFailure(onFailure);

    await expect(policy.invoke(() => 42)).to.eventually.be.rejectedWith(listenerError);
    expect(onFailure).to.have.been.calledOnce;
  });

  it('deals with handled errors', async () => {
    const error = new HandledError();
    const r = await executor.invoke(() => {
      throw error;
    });
    expect(r).to.deep.equal({ error });
    expect(onFailure).to.been.calledOnce;
    expect(onFailure.args[0][0].duration).to.be.greaterThan(0);
    expect(onFailure.args[0][0].handled).to.be.true;
    expect(onFailure.args[0][0].reason).to.deep.equal({ error });
  });

  it('deals with unhandled errors', async () => {
    const error = new Error();
    await expect(
      executor.invoke(() => {
        throw error;
      }),
    ).to.eventually.be.rejectedWith(error);

    expect(onFailure).to.been.calledOnce;
    expect(onFailure.args[0][0].duration).to.be.greaterThan(0);
    expect(onFailure.args[0][0].handled).to.be.false;
    expect(onFailure.args[0][0].reason).to.deep.equal({ error });
  });
});
