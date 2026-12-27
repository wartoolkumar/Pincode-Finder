// Every store the app can check. read(url) picks the product out of a page address.
//   file     the script that runs in the store's tab
//   seconds  about how long one check takes
//   freshMs  results older than this are checked again
//   mixed    the store says the same thing for "sold out" and "not delivered there"
//   oosIsNational  "out of stock" means everywhere, not just in one place
//   frame    the product page is read again for each place (see stores.js)
const HOUR = 3600e3;
const article = (pattern) => (u) => {
  const item = u.pathname.match(pattern);
  return item && { key: item[1], uri: u.pathname };
};

const IKEA = 'in us gb ca au nz de fr it es nl pl se ch at be ie pt jp kr dk no fi'.split(' ');

export const STORES = {
  flipkart: {
    name: 'Flipkart',
    countries: ['in'],
    hosts: ['www.flipkart.com', 'flipkart.com', 'dl.flipkart.com'],
    file: 'flipkart.js',
    seconds: 2.5,
    freshMs: 6 * HOUR,
    oosIsNational: true,
    read(u) {
      const item = u.pathname.match(/\/p\/(itm[a-z0-9]+)/i);
      if (!item) return null;
      const pid = u.searchParams.get('pid');
      return { key: pid || item[1], uri: u.pathname + (pid ? `?pid=${encodeURIComponent(pid)}` : '') };
    },
  },
  croma: {
    name: 'Croma', countries: ['in'], hosts: ['www.croma.com', 'croma.com'],
    file: 'stores.js', frame: true, mixed: true, seconds: 2.2, freshMs: 6 * HOUR,
    read: article(/\/p\/(\d+)/),
  },
  reliance: {
    name: 'Reliance Digital', countries: ['in'], hosts: ['www.reliancedigital.in', 'reliancedigital.in'],
    file: 'stores.js', frame: true, mixed: true, seconds: 2.2, freshMs: 6 * HOUR,
    read: article(/\/product\/.*?(\d+)\/?$/),
  },
  vijaysales: {
    name: 'Vijay Sales', countries: ['in'], hosts: ['www.vijaysales.com', 'vijaysales.com'],
    file: 'stores.js', seconds: 1, freshMs: 6 * HOUR, oosIsNational: true,
    read: article(/\/p\/(?:P?\d+\/)?(\d+)/i),
  },
  jiomart: {
    name: 'JioMart', countries: ['in'], hosts: ['www.jiomart.com', 'jiomart.com'],
    file: 'stores.js', frame: true, mixed: true, seconds: 2.5, freshMs: 2 * HOUR,
    read: article(/\/product\/.*?(\d+)\/?$/),
  },
  myntra: {
    name: 'Myntra', countries: ['in'], hosts: ['www.myntra.com', 'myntra.com'],
    file: 'stores.js', seconds: 1.5, freshMs: 6 * HOUR, oosIsNational: true,
    read: article(/\/(\d{5,})(?:\/buy)?\/?$/),
  },
  nykaa: {
    name: 'Nykaa', countries: ['in'], hosts: ['www.nykaa.com', 'nykaa.com'],
    file: 'stores.js', seconds: 1, freshMs: 6 * HOUR, oosIsNational: true,
    read(u) {
      const item = u.pathname.match(/\/p\/(\d+)/);
      const shade = u.searchParams.get('skuId') || '';
      return item && { key: item[1] + (shade && '-' + shade), uri: u.pathname + (shade && `?skuId=${encodeURIComponent(shade)}`) };
    },
  },
  tatacliq: {
    name: 'Tata CLiQ', countries: ['in'], hosts: ['www.tatacliq.com', 'tatacliq.com'],
    file: 'stores.js', frame: true, mixed: true, seconds: 2.2, freshMs: 6 * HOUR,
    read: article(/\/p-(mp\d+)/i),
  },
  zepto: {
    name: 'Zepto',
    countries: ['in'],
    hosts: ['www.zepto.com', 'zepto.com', 'www.zeptonow.com', 'zeptonow.com'],
    file: 'zepto.js',
    seconds: 1,
    // Zepto re-checks the browser itself about every five minutes. That is left to a person.
    pauseSeconds: 300,
    freshMs: HOUR, // stock in a neighbourhood store changes quickly
    read: article(/\/pn\/[^/]+\/pvid\/([0-9a-f-]{36})/i),
  },
  blinkit: {
    name: 'Blinkit', countries: ['in'], hosts: ['blinkit.com', 'www.blinkit.com'],
    file: 'stores.js', mixed: true, seconds: 1, freshMs: HOUR,
    read: article(/\/prid\/(\d+)/),
  },
  target: {
    name: 'Target', countries: ['us'], hosts: ['www.target.com', 'target.com'],
    file: 'stores.js', frame: true, mixed: true, seconds: 4, freshMs: 6 * HOUR,
    read: article(/\/A-(\d+)/),
  },
  ikea: {
    name: 'IKEA', countries: IKEA, hosts: ['www.ikea.com', 'ikea.com'],
    file: 'stores.js', page: 'ikea-page.js', frame: true, seconds: 1.3, freshMs: 6 * HOUR,
    read(u) {
      const item = u.pathname.match(/^\/([a-z]{2})\/[a-z]{2}\/p\/.*?-(s?\d{8})(?:\/|$)/);
      return item && { key: `ikea-${item[1]}-${item[2]}`, uri: u.pathname };
    },
  },
};

// code/codes  what a postal code is called there
// area        what one entry of "one in every ..." stands for
// map         the part of the country the map shows
// full        the shape of a complete code, where the list holds one per area; the area is
//             the first `areaChars` characters, and `join` is where a space or dash goes
// digits      how many digits a code has, where it is made of digits only
// find        what a code looks like in running text, where `digits` alone doesn't say it
const c = (name, currency, lat, lon, example, more = {}) =>
  ({ name, currency, map: { lat, lon }, example, code: 'postal code', codes: 'postal codes', area: 'district', state: 'region', ...more });
const POST = { code: 'postcode', codes: 'postcodes' };

export const COUNTRIES = {
  in: c('India', 'INR', [6.5, 37.2], [68, 97.6], '110001', {
    code: 'pincode', codes: 'pincodes', state: 'state', digits: 6,
    find: '(?<!\\d)(?:\\d{6}|(?<!\\d[ -])\\d{3} \\d{3}(?![ -]?\\d))(?!\\d|\\.\\d)',
  }),
  us: c('United States', 'USD', [24.3, 49.6], [-125, -66.7], '10001', {
    digits: 5, code: 'ZIP code', codes: 'ZIP codes', area: 'county', state: 'state',
    note: 'The map shows the 48 mainland states. Alaska and Hawaii are in the list.',
  }),
  gb: c('United Kingdom', 'GBP', [49.8, 60.9], [-8.3, 1.9], 'SW1A 1AA', {
    ...POST, area: 'county or city', state: 'nation', full: '[A-Z]{1,2}\\d[A-Z\\d]?\\d[A-Z]{2}', areaChars: -3, join: [-3, ' '],
    find: '\\b[A-Z]{1,2}\\d[A-Z\\d]? ?\\d[A-Z]{2}\\b',
    note: 'The UK list holds postcode districts, such as SW1A, not each full postcode.',
  }),
  ca: c('Canada', 'CAD', [41.5, 70], [-141, -52], 'M5V 2T6', {
    area: 'part of the country', state: 'province', full: '[A-Z]\\d[A-Z]\\d[A-Z]\\d', areaChars: 3, join: [3, ' '],
    find: '\\b[A-Z]\\d[A-Z][ -]?\\d[A-Z]\\d\\b',
    note: 'The Canadian list holds one postal code for each area that shares the first three characters.',
  }),
  au: c('Australia', 'AUD', [-44, -10], [112.5, 154], '2000', { ...POST, area: 'part of the country', state: 'state', digits: 4 }),
  nz: c('New Zealand', 'NZD', [-47.5, -34], [166, 179], '1010', { ...POST, area: 'part of the country', digits: 4 }),
  de: c('Germany', 'EUR', [47.2, 55.1], [5.8, 15.1], '10115', { ...POST, state: 'state', digits: 5 }),
  fr: c('France', 'EUR', [41.3, 51.2], [-5.2, 9.7], '75001', { digits: 5 }),
  it: c('Italy', 'EUR', [36.5, 47.2], [6.5, 18.6], '20121', { area: 'province', digits: 5 }),
  es: c('Spain', 'EUR', [27.5, 43.9], [-18.3, 4.4], '28013', { area: 'part of each region', digits: 5 }),
  nl: c('Netherlands', 'EUR', [50.7, 53.6], [3.3, 7.3], '1012 JK', {
    ...POST, area: 'municipality', state: 'province', full: '\\d{4}[A-Z]{2}', areaChars: 4, join: [4, ' '],
    find: '\\b\\d{4} ?[A-Z]{2}\\b',
    note: 'The Dutch list holds one postcode for each area that shares the same four digits.',
  }),
  pl: c('Poland', 'PLN', [48.9, 54.9], [14, 24.2], '00-510', { area: 'county', find: '\\b\\d{2}-\\d{3}\\b' }),
  se: c('Sweden', 'SEK', [55.2, 69.1], [10.9, 24.2], '111 20', {
    area: 'municipality', state: 'county', digits: 5, find: '(?<!\\d[ -]?)\\d{3} ?\\d{2}(?![ -]?\\d)',
  }),
  ch: c('Switzerland', 'CHF', [45.7, 47.9], [5.9, 10.6], '8001', { ...POST, state: 'canton', digits: 4 }),
  at: c('Austria', 'EUR', [46.3, 49.1], [9.4, 17.2], '1010', { ...POST, state: 'state', digits: 4 }),
  be: c('Belgium', 'EUR', [49.4, 51.6], [2.5, 6.5], '1000', { area: 'part of the country', digits: 4 }),
  ie: c('Ireland', 'EUR', [51.3, 55.5], [-10.7, -5.8], 'D02 X285', {
    code: 'Eircode', codes: 'Eircodes', area: 'part of the country', state: 'province', full: '[A-Z]\\d[\\dW][A-Z0-9]{4}', areaChars: 3, join: [3, ' '],
    find: '\\b[A-Z]\\d[\\dW] ?[A-Z0-9]{4}\\b',
    note: 'The Irish list holds the first three characters of each Eircode, not each full one.',
  }),
  pt: c('Portugal', 'EUR', [36.8, 42.3], [-9.7, -6], '1100-001', {
    area: 'municipality', full: '\\d{7}', areaChars: 4, join: [4, '-'],
    find: '\\b\\d{4}-\\d{3}\\b',
    note: 'The Portuguese list holds one postal code for each area that shares the first four digits. The map shows the mainland.',
  }),
  jp: c('Japan', 'JPY', [24, 45.7], [122.8, 146], '100-0001', {
    area: 'city or ward', state: 'prefecture', full: '\\d{7}', areaChars: 5, join: [3, '-'], digits: 7,
    find: '(?<![\\d-])\\d{3}-\\d{4}(?![\\d-])',
    note: 'The Japanese list holds one postal code for each area that shares the first five digits.',
  }),
  kr: c('South Korea', 'KRW', [33, 38.7], [124.5, 131.2], '04524', { area: 'city or district', digits: 5 }),
  dk: c('Denmark', 'DKK', [54.5, 57.8], [8, 15.3], '1609', { area: 'municipality', digits: 4 }),
  no: c('Norway', 'NOK', [57.9, 71.3], [4.4, 31.3], '0150', { area: 'municipality', state: 'county', digits: 4 }),
  fi: c('Finland', 'EUR', [59.6, 70.2], [19.2, 31.6], '00100', { area: 'part of the country', digits: 5 }),
};
