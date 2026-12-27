// Runs inside a Zepto tab. Zepto sells from local stores, so each check is two
// ordinary page loads: the home page, which picks the store for a location, and
// then the product page, which shows whether that store has the product.
(() => {
  if (globalThis.__pincodeFinder) return;

  const YEAR = 31536000;
  const LOCATION = ['user_position', 'latitude', 'longitude', 'serviceability'];
  const seen = new Map(); // store ids -> answer, because nearby pincodes often share a store
  let current = null;

  const getCookie = (name) =>
    document.cookie.split('; ').find((c) => c.startsWith(name + '='))?.slice(name.length + 1) ?? null;
  const setCookie = (name, raw) => {
    document.cookie = `${name}=${raw ?? ''}; path=/; max-age=${raw === null ? 0 : YEAR}`;
  };

  function getPage(path) {
    return fetch(path, { credentials: 'include', signal: AbortSignal.timeout(25000) });
  }

  function failure(res) {
    if (res.status === 200) return null;
    // 202 and 405 are how Zepto's firewall asks a browser to prove itself.
    const blocked = [202, 403, 405, 429, 503].includes(res.status);
    return { error: blocked ? 'blocked' : 'http', code: res.status };
  }

  async function pickStore({ lat, lon }) {
    current = null;
    setCookie('user_position', encodeURIComponent(JSON.stringify({ latitude: lat, longitude: lon })));
    setCookie('latitude', lat);
    setCookie('longitude', lon);
    setCookie('serviceability', null);
    const res = await getPage('/');
    const failed = failure(res);
    await res.body?.cancel();
    if (failed) return failed;
    let info;
    try {
      info = JSON.parse(decodeURIComponent(getCookie('serviceability')));
    } catch { /* handled below */ }
    if (typeof info?.primaryStore?.serviceable !== 'boolean') return { error: 'format' };
    if (!info.primaryStore.serviceable) return { status: 'no', by: '', price: null, title: '' };
    const eta = info.primaryStore.etaInMinutes;
    current = {
      key: [info.primaryStore.storeId, info.secondaryStore?.storeId].join(),
      by: Number(eta) > 0 ? `${eta} minutes` : '',
    };
    return { ok: true };
  }

  function parse(html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
      let item;
      try { item = JSON.parse(script.textContent); } catch { continue; }
      if (item['@type'] !== 'Product' || !item.offers?.availability) continue;
      return {
        status: /InStock$/.test(item.offers.availability) ? 'yes' : 'oos',
        price: Number(item.offers.price) || null,
        title: item.name || '',
      };
    }
    return { error: 'format' };
  }

  async function readProduct({ uri }) {
    if (!current) return { error: 'format' };
    if (!seen.has(current.key)) {
      const res = await getPage(uri);
      const failed = failure(res);
      if (failed) return failed;
      const answer = parse(await res.text());
      if (answer.error) return answer;
      seen.set(current.key, answer);
    }
    const answer = seen.get(current.key);
    return { ...answer, by: answer.status === 'yes' ? current.by : '' };
  }

  // The person's own Zepto location is kept until it has been put back, even if
  // the tab or the app is closed in the middle of a scan.
  async function remember() {
    const { zeptoLocation } = await chrome.storage.local.get('zeptoLocation');
    if (!zeptoLocation) {
      await chrome.storage.local.set({ zeptoLocation: LOCATION.map((n) => [n, getCookie(n)]) });
    }
  }
  async function restore() {
    const { zeptoLocation } = await chrome.storage.local.get('zeptoLocation');
    for (const [name, raw] of zeptoLocation || []) setCookie(name, raw);
    await chrome.storage.local.remove('zeptoLocation');
    return { ok: true };
  }

  async function run(msg) {
    try {
      if (msg.type === 'restore') return await restore();
      if (msg.type === 'read') return await readProduct(msg);
      await remember();
      return await pickStore(msg);
    } catch {
      return { error: 'network' };
    }
  }

  globalThis.__pincodeFinder = { run, parse };
  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (!['set', 'read', 'restore'].includes(msg.type)) return;
    run(msg).then(reply);
    return true;
  });
})();
