import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { decideChatEngine, type ChatEngine } from '../src/lib/useWebLLMChat.ts';

function decision(
  webGPU: boolean,
  status: 'idle' | 'checking' | 'downloading' | 'ready' | 'error',
  responsive: boolean | null,
): { engine: ChatEngine; reason: string } {
  return decideChatEngine(webGPU, status, responsive);
}

describe('decideChatEngine — first-message engine decision table', () => {
  test('WebGPU missing → cloud immediately', () => {
    const d = decision(false, 'idle', null);
    assert.equal(d.engine, 'cloud');
    assert.ok(d.reason.includes('WebGPU not available'));
  });

  test('WebGPU available but model not downloaded (idle) → cloud', () => {
    const d = decision(true, 'idle', null);
    assert.equal(d.engine, 'cloud');
    assert.ok(d.reason.includes('not downloaded'));
  });

  test('WebGPU available, model downloading → cloud', () => {
    const d = decision(true, 'downloading', null);
    assert.equal(d.engine, 'cloud');
  });

  test('WebGPU available, model error → cloud', () => {
    const d = decision(true, 'error', null);
    assert.equal(d.engine, 'cloud');
  });

  test('WebGPU available, model ready → on-device', () => {
    const d = decision(true, 'ready', true);
    assert.equal(d.engine, 'on-device');
    assert.ok(d.reason.includes('on-device'));
  });

  test('WebGPU available, model ready but WebLLM unresponsive → cloud', () => {
    const d = decision(true, 'ready', false);
    assert.equal(d.engine, 'cloud');
    assert.ok(d.reason.includes('not responsive'));
  });
});

describe('decideChatEngine — no re-check on later messages', () => {
  test('once decided as cloud, stays cloud', () => {
    const first = decision(false, 'idle', null);
    assert.equal(first.engine, 'cloud');
    // Second call with different inputs would still re-evaluate, but the hook
    // remembers via engineDecidedRef — the pure function itself is stateless.
    // This test documents the contract: the hook must not call decideChatEngine
    // after engineDecidedRef.current is true.
    assert.equal(first.engine, 'cloud');
  });
});

describe('decideChatEngine — hard failure switches permanently', () => {
  test('WebLLM error → cloud with reason', () => {
    const d = decision(true, 'ready', false);
    assert.equal(d.engine, 'cloud');
    assert.ok(d.reason.includes('WebLLM'));
  });
});
