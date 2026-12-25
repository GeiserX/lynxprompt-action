import { describe, it, expect } from 'vitest';
import { oneLine } from '../../src/utils/log';

describe('oneLine', () => {
  it.each([
    ['a\nb', 'a b'],
    ['a\r\n::error::b', 'a ::error::b'],
    ['a\u2028b\u0085c\u202ed', 'a b c d'],
    ['::error::b', ': :error::b'],
    ['\n::error::b', ' : :error::b'],
    ['a ##[error]b', 'a # #[error]b'],
  ])('writes %j as %j', (text, line) => expect(oneLine(text)).toBe(line));

  it('leaves ordinary text alone', () => {
    const text = 'Generated: docs/über/AGENTS.md (C++ :: std) #1';
    expect(oneLine(text)).toBe(text);
  });
});
