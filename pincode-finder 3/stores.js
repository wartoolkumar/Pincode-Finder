// Runs inside a store's tab and checks one place at a time for every store that
// doesn't need a file of its own. Three ways are used, all of them things the
// store's own page does:
//   frame  set the delivery place the way the page remembers it, load the product
//          page again in a hidden frame, and read what it says
//   form   type the code into the page's own delivery box and read the reply
//   fetch  ask the plain address the page itself asks
//
// "set" starts a check. It returns the answer if it is already known, or { ok: true },
// and then "read" is called until it returns something other than { wait: true }.
// The waiting is done by the app, because timers in a background tab are slowed down.
(() => {
  if (globalThis.__pincodeFinder) return;

  const YEAR = 31536000;
  const NOWHERE = { by: '', price: null, title: '' };
  const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const textOf = (doc) => clean(doc.body?.innerText);
  const json = (v) => encodeURIComponent(JSON.stringify(v));

  // ---------- the store's memory of the delivery place ----------
  // Some stores keep several copies of one cookie, so all of them are changed together.
  async function copies(name) {
    return (await cookieStore.getAll(name)).map((c) => ({ value: c.value, path: c.path || '/', domain: c.domain }));
  }
  function writeCookie(name, value, { path = '/', domain = null } = {}) {
    document.cookie = `${name}=${value ?? ''}; path=${path}${domain ? `; domain=${domain}` : ''}; secure; samesite=lax; max-age=${value === null ? 0 : YEAR}`;
  }
  async function setCookie(name, value, where) {
    const all = await copies(name);
    for (const c of all.length ? all : [where]) writeCookie(name, value, c);
  }
  function setLocal(name, value) {
    if (value === null) localStorage.removeItem(name);
    else localStorage.setItem(name, value);
  }

  // The person's own delivery place is kept until it has been put back, even if the
  // tab or the app is closed in the middle of a scan.
  const slot = 'place:' + location.hostname;
  async function remember({ cookies = [], local = [] }) {
    if ((await chrome.storage.local.get(slot))[slot]) return;
    const kept = { cookies: {}, local: {} };
    for (const name of cookies) kept.cookies[name] = await copies(name);
    for (const name of local) kept.local[name] = localStorage.getItem(name);
    await chrome.storage.local.set({ [slot]: kept });
  }
  async function restore() {
    frame?.remove();
    frame = null;
    const kept = (await chrome.storage.local.get(slot))[slot];
    if (!kept) return { ok: true };
    await new Promise((done) => setTimeout(done, 300)); // the closed frame may still write its place
    for (const [name, before] of Object.entries(kept.cookies)) {
      for (const c of await copies(name)) writeCookie(name, null, c);
      for (const c of before) writeCookie(name, c.value, c);
    }
    for (const [name, before] of Object.entries(kept.local)) setLocal(name, before);
    await chrome.storage.local.remove(slot);
    return { ok: true };
  }

  // ---------- helpers ----------
  let frame = null;
  function openFrame(uri) {
    frame?.remove();
    frame = document.createElement('iframe');
    // Shrunk to fit the window, because some pages only load the parts that can be seen.
    const scale = Math.min(1, innerWidth / 1280, innerHeight / 900);
    frame.style.cssText = `position:fixed;left:0;top:0;width:1280px;height:900px;transform:scale(${scale});transform-origin:0 0;opacity:.01;pointer-events:none;border:0;z-index:99999`;
    frame.src = uri;
    document.body.append(frame);
  }
  // The frame's document, once it holds the page and not the blank one it starts with.
  function frameDoc() {
    const doc = frame?.contentDocument;
    return doc && doc.URL !== 'about:blank' && doc.body ? doc : null;
  }

  // A page can show "not available", or the previous date, for a moment before the store
  // has replied. So such an answer only counts once the reply is in and the page has
  // shown the same thing for a while.
  let shown = '';
  let shownSince = 0;
  function sure(answer) {
    const wait = answer && store.steady[answer.status];
    if (!wait) return answer;
    const replied = !store.reply || frame.contentWindow.performance.getEntriesByType('resource').some((e) => store.reply.test(e.name));
    const now = replied ? JSON.stringify(answer) : '';
    if (now !== shown) shownSince = Date.now();
    shown = now;
    return now && Date.now() - shownSince >= wait ? answer : null;
  }

  function failure(res) {
    if (res.ok && res.status !== 202) return null;
    const blocked = [202, 401, 403, 405, 429, 503].includes(res.status);
    return { error: blocked ? 'blocked' : 'http', code: res.status };
  }
  const get = (url, options) => fetch(url, { signal: AbortSignal.timeout(25000), ...options });

  function productData(doc) {
    for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
      let items;
      try { items = [JSON.parse(script.textContent)].flat(); } catch { continue; }
      for (const item of items) {
        if (!['Product', 'ProductGroup'].includes(item?.['@type'])) continue;
        const offer = [item.offers].flat()[0] || {};
        return {
          title: clean(item.name),
          price: Number(offer.price || offer.lowPrice) || null,
          stock: offer.availability || '',
        };
      }
    }
    return { title: '', price: null, stock: '' };
  }
  const about = (doc) => {
    const { title, price } = productData(doc);
    return { title, price };
  };

  // ---------- stores ----------
  // Croma, Reliance Digital, JioMart, Tata CLiQ, IKEA and Target re-read the page in a frame.
  const placeOf = (m) => ({
    country: 'INDIA', country_iso_code: 'IN',
    city: (m.district || m.place).toUpperCase(), pincode: m.code, state: m.state.toUpperCase(),
  });

  const STORES = {
    'www.croma.com': {
      keeps: { cookies: ['localStoragePincode'], local: ['3hrPincode', 'pincodeLatLong', 'bopisStoreDetails'] },
      steady: { no: 900 },
      reply: /\/inventory\/oms\//,
      async set(m) {
        await setCookie('localStoragePincode', `"${m.code}"`);
        setLocal('3hrPincode', `"${m.code}"`);
        setLocal('pincodeLatLong', JSON.stringify({ pincode: m.code, latitude: m.lat, longitude: m.lon }));
        setLocal('bopisStoreDetails', null);
        openFrame(m.uri);
      },
      read(m) {
        const doc = frameDoc();
        const text = doc && textOf(doc).split(`Delivery options for ${m.code} `)[1]?.slice(0, 250);
        if (!text) return null;
        if (/^not available for your pincode/i.test(text)) return { status: 'no', by: '', ...about(doc) };
        const by = text.match(/delivered by (\d{1,2} \w+)/i)?.[1] || text.match(/express delivery by (\w+)/i)?.[1];
        return by ? { status: 'yes', by, ...about(doc) } : null;
      },
    },

    'www.reliancedigital.in': {
      keeps: { cookies: ['app_location_details'], local: ['m_userPincode', 'm_userPincodeCityPair'] },
      steady: { no: 900 },
      async set(m) {
        await setCookie('app_location_details', json(placeOf(m)));
        const place = { pincode: m.code, city: m.district, state: m.state };
        const stamp = (value) => JSON.stringify({ ls_timestamp: Date.now(), value });
        setLocal('m_userPincode', stamp(m.code));
        setLocal('m_userPincodeCityPair', stamp(place));
        openFrame(m.uri);
      },
      read(m) {
        const doc = frameDoc();
        const text = doc && textOf(doc);
        if (!text?.includes(m.code)) return null;
        const by = text.match(/delivery by (\d{1,2}\w* \w{3,9})/i)?.[1];
        if (by && /add to cart|buy now/i.test(text)) return { status: 'yes', by, ...about(doc) };
        if (/currently unavailable|notify me/i.test(text)) return { status: 'no', by: '', ...about(doc) };
        return null;
      },
    },

    'www.jiomart.com': {
      keeps: { cookies: ['app_location_details', 'app_geolocation', 'fulfillment_stores'], local: ['pin'] },
      steady: { no: 900 },
      reply: /\/delivery-promise/,
      async set(m) {
        await setCookie('app_location_details', json(placeOf(m)));
        setLocal('pin', JSON.stringify(placeOf(m)));
        openFrame(m.uri);
      },
      read(m) {
        const doc = frameDoc();
        const text = doc && textOf(doc);
        const promise = text?.match(new RegExp(`Delivery to ${m.code} (Delivery|Get it|Delivered)(.{0,60})`));
        if (promise) {
          const by = promise[2].match(/(?:[Bb]y|[Bb]efore|[Ww]ithin|[Ii]n) (.{2,24}?)(?= [A-Z][a-z]|$)/)?.[1] || '';
          return { status: 'yes', by, ...about(doc) };
        }
        if (text?.includes(`Delivery to ${m.code}`) && /unavailable|out of stock/i.test(text)) return { status: 'no', by: '', ...about(doc) };
        return null;
      },
    },

    'www.tatacliq.com': {
      keeps: { local: ['defaultPinCode'] },
      steady: { no: 900 },
      reply: /\/checkPincode/,
      async set(m) {
        setLocal('defaultPinCode', m.code);
        openFrame(m.uri);
      },
      read() {
        const doc = frameDoc();
        const text = doc && textOf(doc);
        if (!text) return null;
        if (/currently out of stock|not (?:serviceable|deliverable|available) (?:at|in|to|for)/i.test(text)) return { status: 'no', by: '', ...about(doc) };
        const by = text.match(/Delivery by (\d{1,2}\w* \w{3})/)?.[1];
        return by ? { status: 'yes', by, ...about(doc) } : null;
      },
    },

    // IKEA's page asks IKEA about the postcode and gets a plain answer. ikea-page.js
    // hears that answer inside the frame; the page's own words come in 30 languages.
    'www.ikea.com': {
      keeps: { cookies: ['nav_state'] },
      heard: null,
      async set(m) {
        this.heard = null;
        const country = '/' + m.uri.split('/')[1] + '/';
        await setCookie('nav_state', json({ pc: { postalCode: m.code, source: 'NAV', serviceable: true } }), { path: country, domain: 'ikea.com' });
        openFrame(m.uri);
        frame.dispatchEvent(new CustomEvent('pincode-finder-watch', { bubbles: true }));
      },
      read(m) {
        if (!this.heard) return null;
        const { code, status, body } = this.heard;
        this.heard = null;
        if (status !== 200) return failure({ ok: false, status });
        // A frame that is closing can put the previous postcode back. Then ask again.
        if (code.replace(/\W/g, '') !== m.code.replace(/\W/g, '')) return this.set(m).then(() => null);
        const reply = JSON.parse(body);
        // IKEA doesn't know the postcode at all, so it doesn't deliver there.
        if (/zip code not found/i.test(reply.errors?.[0]?.message)) return { status: 'no', by: '', ...about(document) };
        const unit = reply.availabilities?.find((a) => a.classUnitKey?.classUnitType === 'RU');
        if (!unit) return { error: 'format' };
        const stock = unit.buyingOption?.homeDelivery?.availability?.probability?.thisDay?.messageType;
        const answer = !stock ? 'no' : /OUT_OF_STOCK/.test(stock) ? 'oos' : 'yes';
        return { status: answer, by: '', ...about(document) };
      },
    },

    'www.target.com': {
      keeps: { cookies: ['GuestLocation', 'UserLocation'] },
      steady: { no: 900 },
      reply: /location_fulfillment_aggregations\/v1\/secured\/\d+/,
      async set(m) {
        const place = encodeURIComponent([m.code, m.lat.toFixed(3), m.lon.toFixed(3), m.short, 'US'].join('|'));
        await setCookie('GuestLocation', place);
        await setCookie('UserLocation', place, { domain: 'target.com' });
        openFrame(m.uri);
      },
      read(m) {
        const doc = frameDoc();
        const text = doc && textOf(doc);
        if (!text?.includes(m.code)) return null;
        const by = text.match(new RegExp(`Ship to ${m.code} (?:Arrives|Get it|Delivers) by (\\w{3}, \\w{3} \\d{1,2})`))?.[1];
        if (by) return { status: 'yes', by, ...about(doc) };
        if (/Shipping (Not available|Out of stock|Unavailable)|Out of stock.{0,40}Notify me when/i.test(text)) return { status: 'no', by: '', ...about(doc) };
        return null;
      },
    },

    // Myntra has a small form on the product page.
    'www.myntra.com': {
      steady: { yes: 500 },
      async set(m) {
        document.querySelector('.pincode-check-another-pincode')?.click(); // this also clears the last reply
        await new Promise((done) => setTimeout(done));
        const box = document.querySelector('input.pincode-code');
        if (!box) return { error: 'format' };
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(box, m.code);
        box.dispatchEvent(new Event('input', { bubbles: true }));
        document.querySelector('.pincode-check').click();
      },
      read() {
        const reply = clean(document.querySelector('.pincode-deliveryContainer')?.innerText);
        if (/do not ship|not serviceable/i.test(reply)) return { status: 'no', by: '', ...about(document) };
        const by = reply.match(/Get it (?:by|between .* -) (?:\w{3}, )?(\d{1,2} \w{3}|\w{3} \d{1,2})/i)?.[1];
        if (!by) return null;
        const soldOut = /OutOfStock/i.test(productData(document).stock);
        return { status: soldOut ? 'oos' : 'yes', by: soldOut ? '' : by, ...about(document) };
      },
    },

    'www.nykaa.com': {
      async set(m) {
        const page = [...document.scripts].map((s) => s.textContent).find((s) => s.includes('__PRELOADED_STATE__')) || '';
        const sku = page.match(/"sku":"([^"]+)"/)?.[1];
        const type = page.match(/"(?:productType|type)":"(simple|configurable|bundle)"/)?.[1] || 'simple';
        if (!sku) return { error: 'format' };
        const res = await get(`/app-api/index.php/address/autoaddress_producttype?pincode=${m.code}&productType=${type}&sku=${encodeURIComponent(sku)}`);
        const failed = failure(res);
        if (failed) return failed;
        const reply = await res.json();
        const item = about(document);
        if (/does not ship/i.test(reply.message || '')) return { status: 'no', by: '', ...item };
        if (reply.status !== 'success') return { error: 'format' };
        const soldOut = /OutOfStock/i.test(productData(document).stock);
        return { status: soldOut ? 'oos' : 'yes', by: soldOut ? '' : reply.response?.delivery_time || '', ...item };
      },
    },

    'www.vijaysales.com': {
      async set(m) {
        const id = location.pathname.match(/\/p\/(?:P?\d+\/)?(\d+)/)?.[1];
        const res = await get(`https://oms.vijaysales.systems/v1/servicability?pincode=${m.code}&vanNo=${id}`);
        const failed = failure(res);
        if (failed) return failed;
        const item = (await res.json()).data?.[id];
        if (typeof item?.isServiceable !== 'boolean') return { error: 'format' };
        const by = item.shippingModes?.[0]?.label?.match(/by (\d{1,2}\w* \w+)/)?.[1] || '';
        const status = !item.isServiceable ? 'no' : item.maxQuantity === 0 ? 'oos' : 'yes';
        return { status, by: status === 'yes' ? by : '', ...about(document) };
      },
    },

    // Blinkit sells from local stores and works by position, not by pincode.
    'blinkit.com': {
      keeps: { cookies: ['gr_1_lat', 'gr_1_lon'] },
      async set(m) {
        await setCookie('gr_1_lat', m.lat);
        await setCookie('gr_1_lon', m.lon);
        const res = await get(m.uri, { credentials: 'include' });
        const failed = failure(res);
        if (failed) return failed;
        const { stock, ...item } = productData(new DOMParser().parseFromString(await res.text(), 'text/html'));
        if (!stock) return { error: 'format' };
        return { status: /InStock/i.test(stock) ? 'yes' : 'no', by: '', ...item };
      },
    },
  };

  const store = STORES[location.hostname];

  async function run(msg) {
    try {
      if (msg.type === 'restore') return await restore();
      if (msg.type === 'read') {
        const answer = await store.read(msg);
        return (store.steady ? sure(answer) : answer) || { wait: true };
      }
      shown = '';
      if (store.keeps) await remember(store.keeps);
      return { ...NOWHERE, ...((await store.set(msg)) || { ok: true }) };
    } catch {
      return { error: 'network' };
    }
  }

  addEventListener('pincode-finder-heard', (e) => { store.heard = JSON.parse(e.detail); }, true);

  globalThis.__pincodeFinder = { run };
  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (!['set', 'read', 'restore'].includes(msg.type)) return;
    run(msg).then(reply);
    return true;
  });
})();
