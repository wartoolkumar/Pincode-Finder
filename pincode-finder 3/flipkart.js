// Runs inside a Flipkart tab and asks Flipkart about one pincode at a time,
// using the same request the product page makes.
//
// Flipkart applies a new pincode to the *next* request: the first answer after a
// change still describes the previous pincode. So every check is two requests,
// "set" (answer ignored) and then "read".
(() => {
  if (globalThis.__pincodeFinder) return;

  const API = 'https://2.rome.api.flipkart.com/api/4/page/fetch?cacheFirst=false';

  function request(pin, uri) {
    return fetch(API, {
      method: 'POST',
      credentials: 'include',
      signal: AbortSignal.timeout(25000),
      headers: {
        'Content-Type': 'application/json',
        'X-User-Agent': navigator.userAgent + ' FKUA/website/42/website/Desktop',
      },
      body: JSON.stringify({
        pageUri: uri,
        locationContext: { pincode: Number(pin), changed: true },
        pageContext: { fetchSeoData: false, networkSpeed: 10000 },
      }),
    });
  }

  function parse(text, pin) {
    let page;
    try {
      page = JSON.parse(text).RESPONSE;
    } catch {
      return { error: 'format' };
    }
    const info = page?.pageData?.pageContext?.fdpEventTracking?.events?.psi;
    const buy = info?.nb;
    const listing = info?.pls;
    if (!buy || typeof buy.nonBuyable !== 'boolean' || !listing) return { error: 'format' };
    const echoed = page.pageData.trackingContext?.meta?.pc;
    if (echoed && String(echoed) !== String(pin)) return { error: 'format' };

    let status = 'no';
    if (!buy.nonBuyable) status = 'yes';
    else if (listing.availabilityStatus && listing.availabilityStatus !== 'IN_STOCK') status = 'oos';

    const widgets = (page.slots || []).map((s) => s.widget).filter(Boolean);
    const delivery = JSON.stringify(widgets.filter((w) => /delivery/i.test(w.viewType || w.type || '')));
    const date = delivery.match(/(?:Mon|Tues|Wednes|Thurs|Fri|Satur|Sun)day, \d{1,2} [A-Z][a-z]{2}|"(?:Today|Tomorrow)[^"]{0,20}"/);
    const seo = page.pageData.seoData || {};
    return {
      status,
      by: status === 'yes' && date ? date[0].replace(/"/g, '') : '',
      price: info.ppd?.finalPrice || null,
      title: seo.schema?.[0]?.name || seo.seo?.title || '',
    };
  }

  async function run(msg) {
    // Leave Flipkart on the person's own pincode, if they gave one.
    if (msg.type === 'restore' && !msg.pin) return { ok: true };
    try {
      const res = await request(msg.pin, msg.uri);
      if (!res.ok) {
        const blocked = [403, 429, 503, 529].includes(res.status);
        return { error: blocked ? 'blocked' : 'http', code: res.status };
      }
      if (msg.type !== 'read') {
        await res.body?.cancel();
        return { ok: true };
      }
      return parse(await res.text(), msg.pin);
    } catch {
      return { error: 'network' };
    }
  }

  globalThis.__pincodeFinder = { run, parse };
  globalThis.chrome?.runtime?.onMessage?.addListener((msg, _sender, reply) => {
    if (!['set', 'read', 'restore'].includes(msg.type)) return;
    run(msg).then(reply);
    return true;
  });
})();
