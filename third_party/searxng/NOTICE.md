# SearXNG-derived engine adapter

`lib/providers/web/duckduckgo.ts` (and its compatibility wrapper in `lib/web-engines.ts`) adapts the request parameters, HTML selectors, redirect decoding, challenge detection, and DuckDuckGo HTML pagination flow from SearXNG:

- https://github.com/searxng/searxng/blob/b99cf7496eeb837e4c60a17eacaa60fe946fc4e4/searx/engines/duckduckgo.py

Note: Google and Bing HTML scrapers were removed; DuckDuckGo is the remaining SearXNG-derived web HTML adapter in Pharol.

Copyright: SearXNG contributors. Licensed under GNU Affero General Public
License version 3 or later; see LICENSE in this directory. The TypeScript
adaptation is distributed under the same terms. Deploying the combined work
must comply with applicable AGPL terms, including network source availability.

Changes: translated to TypeScript/Cheerio; uses Pharol's supported region
profiles, shared runtime `vqd` token cache, cooldown ledger, and health reporting.
Transport uses the separately packaged Apache-2.0 `impit` library for native
Chrome/Firefox TLS and HTTP impersonation, rather than SearXNG's curl_cffi
implementation. Proxy pools and dynamically downloaded language traits are
not ported. Engine blocking remains dependent on the deployment's IP and transport.
