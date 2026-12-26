/** Flags are described as simple shapes so they can be drawn without image files. */
export interface Country {
  code: string;
  name: string;
  /** h: horizontal bands, v: vertical bands, x: Nordic cross, s: Swiss cross, d: disc, w: Czech wedge */
  flag: { k: 'h' | 'v' | 'x' | 's' | 'd' | 'w'; c: string[]; r?: number[] };
  suit: [string, string];
}

export const COUNTRIES: Country[] = [
  { code: 'BUL', name: 'Bulgaria', flag: { k: 'h', c: ['#ffffff', '#00966e', '#d62612'] }, suit: ['#0b8f69', '#f4f6f8'] },
  { code: 'NOR', name: 'Norway', flag: { k: 'x', c: ['#ba0c2f', '#ffffff', '#00205b'] }, suit: ['#c0142f', '#14295e'] },
  { code: 'SWE', name: 'Sweden', flag: { k: 'x', c: ['#006aa7', '#fecc02'] }, suit: ['#0a6cb0', '#fecc02'] },
  { code: 'FIN', name: 'Finland', flag: { k: 'x', c: ['#ffffff', '#003580'] }, suit: ['#eef2f7', '#1450a0'] },
  { code: 'DEN', name: 'Denmark', flag: { k: 'x', c: ['#c8102e', '#ffffff'] }, suit: ['#c8102e', '#ffffff'] },
  { code: 'FRA', name: 'France', flag: { k: 'v', c: ['#0055a4', '#ffffff', '#ef4135'] }, suit: ['#1c4fa8', '#ef4135'] },
  { code: 'GER', name: 'Germany', flag: { k: 'h', c: ['#111111', '#dd0000', '#ffce00'] }, suit: ['#1b1c20', '#ffce00'] },
  { code: 'ITA', name: 'Italy', flag: { k: 'v', c: ['#009246', '#ffffff', '#ce2b37'] }, suit: ['#2d7fd0', '#ffffff'] },
  { code: 'AUT', name: 'Austria', flag: { k: 'h', c: ['#ed2939', '#ffffff', '#ed2939'] }, suit: ['#e23040', '#ffffff'] },
  { code: 'SUI', name: 'Switzerland', flag: { k: 's', c: ['#da291c', '#ffffff'] }, suit: ['#d02a20', '#22252b'] },
  { code: 'CZE', name: 'Czechia', flag: { k: 'w', c: ['#ffffff', '#d7141a', '#11457e'] }, suit: ['#11457e', '#d7141a'] },
  { code: 'POL', name: 'Poland', flag: { k: 'h', c: ['#ffffff', '#dc143c'] }, suit: ['#f1f3f6', '#dc143c'] },
  { code: 'UKR', name: 'Ukraine', flag: { k: 'h', c: ['#0057b7', '#ffd700'] }, suit: ['#ffd21c', '#0057b7'] },
  { code: 'EST', name: 'Estonia', flag: { k: 'h', c: ['#0072ce', '#111111', '#ffffff'] }, suit: ['#1580d6', '#16181c'] },
  { code: 'LAT', name: 'Latvia', flag: { k: 'h', c: ['#9e3039', '#ffffff', '#9e3039'], r: [2, 1, 2] }, suit: ['#8e2a34', '#ffffff'] },
  { code: 'LTU', name: 'Lithuania', flag: { k: 'h', c: ['#fdb913', '#006a44', '#c1272d'] }, suit: ['#0a7a50', '#fdb913'] },
  { code: 'ROU', name: 'Romania', flag: { k: 'v', c: ['#002b7f', '#fcd116', '#ce1126'] }, suit: ['#f3c515', '#002b7f'] },
  { code: 'JPN', name: 'Japan', flag: { k: 'd', c: ['#ffffff', '#bc002d'] }, suit: ['#e9edf3', '#bc002d'] },
];

export const countryByCode = (code: string): Country => COUNTRIES.find((c) => c.code === code) ?? COUNTRIES[0]!;
