import test from 'node:test';
import assert from 'node:assert/strict';
import { parseOpmlFeeds, serializeOpmlFeeds } from './opml';
import { validateFeedUrl } from './url-utils';

test('validateFeedUrl preserves query strings and rejects private/loopback/SSRF targets', () => {
  assert.equal(
    validateFeedUrl('https://news.example.com/rss?format=rss&topic=tech'),
    'https://news.example.com/rss?format=rss&topic=tech'
  );
  assert.equal(validateFeedUrl('http://public.example.org/feed.xml'), 'http://public.example.org/feed.xml');

  const blocked = [
    '',
    'ftp://files.example.com/rss',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'https://user:pass@public.example.com/rss',
    'http://localhost:3000/rss',
    'http://api.localhost/rss',
    'http://printer.local/rss',
    'http://127.0.0.1/rss',
    'http://10.0.0.5/rss',
    'http://172.16.0.1/rss',
    'http://192.168.1.10/rss',
    'http://169.254.169.254/latest/meta-data/',
    'http://0.0.0.0/rss',
    'http://[::1]/rss',
    'http://[::ffff:127.0.0.1]/rss',
    'http://[fc00::1]/rss',
    'http://[fe80::1]/rss',
    'http://2130706433/rss',
  ];

  for (const url of blocked) {
    assert.equal(validateFeedUrl(url), null, `Expected URL to be blocked: ${url}`);
  }
});

test('parseOpmlFeeds extracts valid public feeds, strips DOCTYPE/private URLs, caps count, and round-trips', () => {
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE opml [<!ENTITY xxe SYSTEM "file:///etc/passwd">]>
<opml version="2.0">
  <body>
    <outline text="Tech &amp; Science" title="Tech &amp; Science" xmlUrl="https://feeds.example.com/tech.xml?full=1" category="TECHNOLOGY" />
    <outline title="Private Local" xmlUrl="http://127.0.0.1:8080/secret.xml" />
    <outline title="Loopback v6" xmlUrl="http://[::1]/secret.xml" />
    <outline title="Duplicate" xmlUrl="https://feeds.example.com/tech.xml?full=1" />
    <outline text="Open Culture" xmlUrl="https://culture.example.org/atom.xml" />
  </body>
</opml>`;

  const parsed = parseOpmlFeeds(xml);
  assert.equal(parsed.length, 2);
  assert.deepEqual(parsed[0], {
    name: 'Tech & Science',
    url: 'https://feeds.example.com/tech.xml?full=1',
    topic: 'TECHNOLOGY',
    enabled: true,
  });
  assert.equal(parsed[1].name, 'Open Culture');

  // Cap maxFeeds strictly
  assert.equal(parseOpmlFeeds(xml, 1).length, 1);

  const serialized = serializeOpmlFeeds([
    ...parsed,
    { name: 'Unsafe', url: 'http://192.168.0.1/feed', enabled: true },
  ]);
  assert.ok(!serialized.includes('192.168.0.1'));
  const roundTripped = parseOpmlFeeds(serialized);
  assert.equal(roundTripped.length, 2);
  assert.equal(roundTripped[0].url, 'https://feeds.example.com/tech.xml?full=1');
});
