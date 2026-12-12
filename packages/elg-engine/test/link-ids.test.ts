import { describe, it } from 'node:test';
import assert from 'node:assert';
import { buildAttributedUrl, buildPostId, formatEngineResult } from '../src/index.js';

describe('release and post ids in tracked links', () => {
  it('adds rid and pid to each role link', () => {
    const result = formatEngineResult(
      { builder: 'A draft', gtm: 'Another draft' },
      { title: 'v2', author: 'Sam', releaseId: 'gh_42', targetUrl: 'https://example.com/v2' }
    );
    assert.match(result.perspectives.builder.first_comment, /&rid=gh_42&pid=gh_42\.builder$/);
    assert.match(result.perspectives.gtm.first_comment, /&rid=gh_42&pid=gh_42\.gtm$/);
  });

  it('leaves links unchanged without a release id', () => {
    assert.strictEqual(
      buildAttributedUrl('@Sam', 'https://example.com'),
      'https://go.example.com/e/sam?url=https%3A%2F%2Fexample.com'
    );
    assert.strictEqual(buildPostId(undefined, 'builder'), undefined);
  });

  it('sanitizes ids and keeps http only for an explicit loopback host', () => {
    assert.strictEqual(
      buildAttributedUrl('sam', undefined, 'http://127.0.0.1:4173', { releaseId: 'v 2&x=1' }),
      'http://127.0.0.1:4173/e/sam?rid=v-2-x-1'
    );
    assert.match(buildAttributedUrl('sam', undefined, 'http://go.example.com'), /^https:/);
  });
});
