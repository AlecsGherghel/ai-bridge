import assert from 'node:assert/strict';
import { test } from 'node:test';
import { linkRefs, repoWebUrl } from '../src/links.js';

const repo = 'https://github.com/acme/app';

test('repoWebUrl reads the GitHub remote forms', () => {
  assert.equal(repoWebUrl('git@github.com:acme/app.git\n'), repo);
  assert.equal(repoWebUrl('https://github.com/acme/app.git'), repo);
  assert.equal(repoWebUrl('https://token@github.com/acme/app'), repo);
  assert.equal(repoWebUrl('ssh://git@github.com/acme/app.git'), repo);
  assert.equal(repoWebUrl('https://github.com/acme/my.app.git'), 'https://github.com/acme/my.app');
});

test('repoWebUrl gives null for another host or no remote', () => {
  assert.equal(repoWebUrl('git@gitlab.com:acme/app.git'), null);
  assert.equal(repoWebUrl(''), null);
  assert.equal(repoWebUrl(undefined), null);
});

test('linkRefs links a bare reference in text, bold text and a table cell', () => {
  assert.equal(linkRefs('merge #2946 now', repo), `merge [#2946](${repo}/issues/2946) now`);
  assert.equal(linkRefs('**#2952**, then', repo), `**[#2952](${repo}/issues/2952)**, then`);
  assert.equal(linkRefs('| #3016 | title |', repo), `| [#3016](${repo}/issues/3016) | title |`);
});

test('linkRefs leaves code, existing links, URLs and headings unchanged', () => {
  assert.equal(linkRefs('`#12` and ```\n#13\n```', repo), '`#12` and ```\n#13\n```');
  assert.equal(linkRefs('[#12](https://x.test/12) [see #14](https://x.test)', repo), '[#12](https://x.test/12) [see #14](https://x.test)');
  assert.equal(linkRefs('https://x.test/page#12 and a#15 and &#16;', repo), 'https://x.test/page#12 and a#15 and &#16;');
  assert.equal(linkRefs('# 1 Title\n## 2', repo), '# 1 Title\n## 2');
  assert.equal(linkRefs('#abc and #', repo), '#abc and #');
});

test('linkRefs changes nothing without a repo URL', () => {
  assert.equal(linkRefs('merge #2946', null), 'merge #2946');
});
