import { describe, expect, it } from 'vitest';
import { atOnce, breather, inSlices } from './breathe';

describe('long work in slices', () => {
  function* count(n: number): Generator<void, number> {
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const until = performance.now() + 1;
      while (performance.now() < until);
      sum += i;
      yield;
    }
    return sum;
  }

  it('gives the same answer, and lets others run in between', async () => {
    let turns = 0;
    const id = setInterval(() => turns++, 1);
    const sum = await inSlices(count(60), breather(5));
    clearInterval(id);
    expect(sum).toBe(atOnce(count(60)));
    expect(turns).toBeGreaterThan(2);
  });
});
