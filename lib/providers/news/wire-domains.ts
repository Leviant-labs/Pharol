/**
 * Open/public wire domains added beyond `OPEN_WIRE_DOMAINS` in `lib/search-engine.ts`
 * so `classifySourceAccess` and `open-wire` filtering recognize regional public wires
 * without pulling server-only HTTP/browser transports into browser client bundles.
 */
export const REGIONAL_OPEN_WIRE_DOMAINS: readonly string[] = [
  'publico.pt',
  'observador.pt',
  'agenciabrasil.ebc.com.br',
  'rtve.es',
  'tagesschau.de',
  'rfi.fr',
  'politico.eu',
  'sky.com',
  'spaceflightnewsapi.net',
];
