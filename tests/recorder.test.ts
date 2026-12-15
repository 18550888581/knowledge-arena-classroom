import { describe, expect, it, vi } from 'vitest';
import { MatchCompletion, MatchRecorder } from '../src/services/recorder';

const saved = { ok: true, settled: true };

function pendingWrite() {
  let resolve!: (value: typeof saved) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<typeof saved>((succeed, fail) => { resolve = succeed; reject = fail; });
  return { promise, resolve, reject };
}

describe('对局保存与结算', () => {
  it('本轮写入失败会释放等待者，并发重试发同一批且等待后续事件写完', async () => {
    const original = pendingWrite();
    const retry = pendingWrite();
    const tail = pendingWrite();
    const send = vi.fn().mockReturnValueOnce(original.promise).mockReturnValueOnce(retry.promise).mockReturnValueOnce(tail.promise);
    const error = vi.fn();
    const recorder = new MatchRecorder('pk-1', error, send);
    recorder.push({ type: 'answer' });
    const initialFlush = recorder.flushed();
    original.reject(new Error('响应丢失'));
    await expect(initialFlush).resolves.toBe(false);
    expect(error).toHaveBeenCalledWith('响应丢失');

    const firstClick = recorder.retry();
    const secondClick = recorder.retry();
    recorder.push({ type: 'finish' });
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0]).toEqual(send.mock.calls[1]);
    retry.resolve(saved);
    await Promise.resolve();
    expect(send).toHaveBeenLastCalledWith('pk-1', [{ type: 'finish' }]);
    tail.resolve(saved);
    await expect(Promise.all([firstClick, secondClick])).resolves.toEqual([true, true]);
  });

  it('同一对局的并发结算只发布一次，其他对局的结果不能提交到当前页面', async () => {
    const write = pendingWrite();
    const recorder = new MatchRecorder('pk-1', vi.fn(), () => write.promise);
    const differentMatch = new MatchRecorder('pk-2', vi.fn(), async () => saved);
    const completion = new MatchCompletion('pk-1');
    const publish = vi.fn();
    recorder.push({ type: 'finish' });
    const attempts = [completion.publish(recorder, publish), completion.publish(recorder, publish), completion.publish(differentMatch, publish)];
    expect(publish).not.toHaveBeenCalled();
    write.resolve(saved);
    await Promise.all(attempts);
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it('退出时仍在写库，也不会在写入结束后跳回结算页', async () => {
    const write = pendingWrite();
    const recorder = new MatchRecorder('solo-1', vi.fn(), () => write.promise);
    const completion = new MatchCompletion('solo-1');
    const publish = vi.fn();
    recorder.push({ type: 'finish' });
    const finishing = completion.publish(recorder, publish);
    completion.cancel();
    write.resolve(saved);
    await finishing;
    await expect(recorder.flushed()).resolves.toBe(true);
    expect(publish).not.toHaveBeenCalled();
  });
});
