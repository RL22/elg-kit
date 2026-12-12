import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stripForbiddenEmojis } from '../src/index.js';

test('emoji filter keeps punctuation and strips skin-toned emoji', () => {
  const text = 'Results: p99 (cold) fell? Note: a | b';
  assert.equal(stripForbiddenEmojis(text).cleaned, text);
  assert.equal(stripForbiddenEmojis('done\u{1F4AA}\u{1F3FD}!').cleaned, 'done!');
});
