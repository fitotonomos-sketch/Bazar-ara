import test from 'node:test';
import assert from 'node:assert/strict';
import { computeBackoffDelay, retryWithBackoff, withTimeout } from './resilience';

test('withTimeout resolves fast promises and rejects timed-out promises', async () => {
  const ok = await withTimeout(Promise.resolve(42), 200, 'fast');
  assert.equal(ok, 42);

  await assert.rejects(
    () => withTimeout(new Promise((resolve) => setTimeout(resolve, 120)), 25, 'slow'),
    /Timeout after 25ms \(slow\)/
  );
});

test('computeBackoffDelay grows exponentially and respects maxDelayMs', () => {
  const d0 = computeBackoffDelay(0, 100, 1000, () => 0);
  const d1 = computeBackoffDelay(1, 100, 1000, () => 0);
  const d4 = computeBackoffDelay(4, 100, 500, () => 0.99);
  assert.equal(d0, 100);
  assert.equal(d1, 200);
  assert.ok(d4 <= 500);
});

test('retryWithBackoff succeeds after transient failures and stops immediately when shouldRetry is false', async () => {
  let attempts = 0;
  const result = await retryWithBackoff(
    async () => {
      attempts += 1;
      if (attempts < 3) throw new Error('transient');
      return 'recovered';
    },
    { retries: 3, baseDelayMs: 5, maxDelayMs: 20 }
  );
  assert.equal(result, 'recovered');
  assert.equal(attempts, 3);

  let nonRetryAttempts = 0;
  await assert.rejects(() =>
    retryWithBackoff(
      async () => {
        nonRetryAttempts += 1;
        throw new Error('fatal');
      },
      { retries: 3, baseDelayMs: 5, shouldRetry: () => false }
    )
  );
  assert.equal(nonRetryAttempts, 1);
});
