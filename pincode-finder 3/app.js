import { COUNTRIES, STORES } from './stores-list.js';
import { codesIn, FileProblem, readFile } from './readfile.js';

const SUPPORT = 'wartoolkumar@gmail.com';
const $ = (id) => document.getElementById(id);
const GAP_MS = 300; // pause between requests, to stay gentle on the site
const POLL_MS = 150; // how often a page that is still loading is looked at
const NEAR_TARGET = 10;
const OOS_LIMIT = 25;
// Pages opened in a frame use up memory, so the store's tab is replaced now and then.
const CHECKS_PER_TAB = 40;
const LABEL = { yes: 'Delivers', no: "Doesn't deliver", oos: 'Out of stock' };
// Stores marked "mixed" say the same thing for "sold out" and "not delivered there".
const label = (status) => (status === 'no' && job && storeOf(job).mixed ? 'Not available' : LABEL[status]);

let country = null; // the selected country's code, such as "in"
let place = null; // its entry in COUNTRIES
let data = null; // its regions, cities and codes
let pins = new Map(); // code -> { pin, place, district, state, lat, lon }
let plain = new Map(); // code without spaces and dashes -> code

async function loadCountry(code) {
  if (code === country) return;
  const next = await (await fetch(`data/${code}.json`)).json();
  country = code;
  place = COUNTRIES[code];
  data = next;
  pins = new Map(data.pins.map(([pin, name, d, s, lat, lon]) =>
    [String(pin), { pin: String(pin), place: name, district: data.districts[d], state: data.states[s], short: data.short?.[s] || '', lat, lon }]));
  plain = new Map([...pins.keys()].map((pin) => [squeeze(pin), pin]));
  showCountry();
}

let job = null; // the current scan: product, scope, and the codes still to check
let results = {}; // pin -> { s: status, by, price, t }
let running = false;
let tabId = null;
let checksInTab = 0;
let show = 'yes'; // which results the table lists
let lists = {}; // country -> { name, codes }, the person's own list

// ---------- helpers ----------
const timer = new Worker('timer.js');
const waiting = new Map();
let timerId = 0;
timer.onmessage = (e) => { waiting.get(e.data)?.(); waiting.delete(e.data); };
const sleep = (ms) => new Promise((done) => {
  waiting.set(++timerId, done);
  timer.postMessage({ id: timerId, ms });
});

function km(a, b) {
  const r = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * r / 2) ** 2
    + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

function duration(seconds) {
  if (seconds < 90) return 'about a minute';
  if (seconds < 5400) return `about ${Math.round(seconds / 60)} minutes`;
  return `about ${Math.round(seconds / 3600)} hours`;
}

const number = (n) => n.toLocaleString(country === 'in' ? 'en-IN' : 'en');
const money = (n) => new Intl.NumberFormat(country === 'in' ? 'en-IN' : 'en', { style: 'currency', currency: place.currency, maximumFractionDigits: n % 1 ? 2 : 0 }).format(n);
const squeeze = (code) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');

function notice(text) {
  $('notice').textContent = text || '';
  $('notice').hidden = !text;
}

function readProduct(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  for (const [store, s] of Object.entries(STORES)) {
    const product = s.hosts[0] === u.hostname && s.read(u);
    if (product) return { store, ...product };
  }
  return null;
}

function readLink(text) {
  let url;
  try { url = new URL(/^https?:/i.test(text) ? text : 'https://' + text); } catch { return null; }
  const store = Object.keys(STORES).find((k) => STORES[k].hosts.includes(url.hostname));
  if (!store) return null;
  const { hosts, countries } = STORES[store];
  url.protocol = 'https:';
  if (!/^dl\./.test(url.hostname)) url.hostname = hosts[0];
  const from = store === 'ikea' ? url.pathname.split('/')[1].toLowerCase() : countries[0];
  return { store, url: url.href, country: from };
}

const storeOf = (j) => STORES[j.store || 'flipkart'];
const when = (by) => (/minute/.test(by) ? `in ${by}` : `by ${by}`);

// Finds the place for a code. Where the list holds one code per area, the exact code is
// still the one that is checked, at the position of its area. `zeros` is how many zeros
// may be missing at the start, because Excel drops them from codes kept as numbers.
function resolve(text, zeros = 0) {
  let value = squeeze(text);
  if (country === 'us' && /^\d{9}$/.test(value)) value = value.slice(0, 5); // ZIP+4
  if (/^\d+$/.test(value) && value.length >= place.digits - zeros) value = value.padStart(place.digits, '0');
  const known = pins.get(plain.get(value));
  if (known || !place.full) return known;
  const whole = new RegExp(`^${place.full}$`).test(value);
  if (!whole && value.length !== place.areaChars) return undefined;
  const area = value.slice(0, place.areaChars);
  const near = pins.get(plain.get(area) || [...plain.keys()].find((k) => k.length > area.length && k.startsWith(area)));
  if (!near || !whole) return near;
  const [at, sign] = place.join;
  return { ...near, pin: value.slice(0, at) + sign + value.slice(at) };
}

const homePlace = () => ($('home').value.trim() ? resolve($('home').value) : null);

// Reorders a list so that any early part of it already covers the whole country.
function spread(list) {
  const step = Math.max(1, Math.round(Math.sqrt(list.length)));
  const out = [];
  for (let start = 0; start < step; start++) {
    for (let i = start; i < list.length; i += step) out.push(list[i]);
  }
  return out;
}

function pinsFor(scope, home) {
  let list;
  if (scope === 'cities') list = data.cities.map(String);
  else if (scope === 'districts') list = data.reps.map(String);
  else if (scope === 'state') list = [...pins.values()].filter((p) => p.state === $('state').value).map((p) => p.pin);
  else list = [...pins.keys()];
  if (scope === 'districts' || scope === 'all') list = spread(list);
  list = [...list];
  if (home && scope !== 'near') return [home.pin, ...list.filter((p) => p !== home.pin)];
  if (home) {
    const away = new Map(list.map((p) => [p, km(home, pins.get(p))]));
    list.sort((a, b) => away.get(a) - away.get(b));
    list = [home.pin, ...list.filter((p) => p !== home.pin)];
  }
  return list;
}

// ---------- the store's tab ----------
async function openTab(url) {
  const kind = STORES[readLink(url)?.store];
  // Stores read through a frame get a small window of their own, because Chrome
  // doesn't draw pages in a background tab.
  const tab = kind?.frame
    ? (await chrome.windows.create({ url, type: 'popup', focused: false, width: 480, height: 420 })).tabs[0]
    : await chrome.tabs.create({ url, active: false });
  tabId = tab.id;
  checksInTab = 0;
  for (let i = 0; i < 100; i++) {
    await sleep(300);
    const now = await chrome.tabs.get(tabId);
    // Short share links redirect a few times before they reach the product page.
    if (now.status !== 'complete' || !now.url || !(readProduct(now.url) || i > 25)) continue;
    // Some sites load a short browser check first and then reload, so make sure it has settled.
    await sleep(1000);
    if ((await chrome.tabs.get(tabId)).status === 'complete') break;
  }
  const { url: finalUrl } = await chrome.tabs.get(tabId);
  const product = readProduct(finalUrl || '');
  if (product) {
    const { file, page } = STORES[product.store];
    if (page) await chrome.scripting.executeScript({ target: { tabId }, world: 'MAIN', files: [page] });
    await chrome.scripting.executeScript({ target: { tabId }, files: [file] });
  }
  return product && { ...product, url: finalUrl };
}

async function closeTab() {
  const id = tabId;
  tabId = null;
  if (id !== null) await chrome.tabs.remove(id).catch(() => {});
}

async function ask(type, pin) {
  const message = { ...pins.get(pin), type, pin, code: pin, uri: job.uri };
  try {
    return await chrome.tabs.sendMessage(tabId, message);
  } catch {
    // The store's tab was closed or reloaded, so open it again once.
    await closeTab();
    try {
      if (!(await openTab(job.url))) return { error: 'tab' };
      if (type === 'read') await chrome.tabs.sendMessage(tabId, { ...message, type: 'set' });
      return await chrome.tabs.sendMessage(tabId, message);
    } catch {
      return { error: 'tab' };
    }
  }
}

async function checkPin(pin) {
  let answer;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await sleep(4000);
    answer = await ask('set', pin);
    await sleep(GAP_MS);
    // Some places are settled by the first step, such as where the store doesn't operate.
    if (!answer?.error && !answer?.status) answer = await ask('read', pin);
    for (let waited = 0; answer?.wait; waited += POLL_MS) {
      if (waited > 20000) answer = { error: 'slow' };
      else {
        await sleep(POLL_MS);
        answer = await ask('read', pin);
      }
    }
    if (!answer) answer = { error: 'tab' };
    if (!answer.error || answer.error === 'blocked') return answer;
  }
  return answer;
}

const problem = (error, name) => ({
  blocked: `${name} has stopped answering, so the scan is paused. Press Resume to reopen ${name} and carry on. If it pauses again straight away, wait 15 minutes or more first.`,
  format: `${name}'s page didn't contain the delivery details this app reads. The product may have been removed, or ${name} may have changed its site.`,
  network: `No answer from ${name}. Check your internet connection, then press Resume.`,
  slow: `${name}'s page took too long to show an answer. If its small window is covered or minimised, bring it back into view, then press Resume.`,
  tab: `The ${name} tab could not be opened. Press Resume to try again.`,
}[error] || `${name} returned an error. Try Resume in a few minutes.`);

// ---------- scanning ----------
async function save() {
  await chrome.storage.local.set({ job, ['r:' + job.key]: results });
}

const isFresh = (pin) => results[pin] && Date.now() - results[pin].t < storeOf(job).freshMs;

function count(pin) {
  job.done++;
  if (results[pin].s === 'yes') job.found++;
  if (results[pin].s === 'oos') job.oos++;
  if (job.scope === 'near' && job.found >= NEAR_TARGET) job.queue = [];
}

async function scan() {
  if (running) return;
  running = true;
  notice('');
  render();
  let sinceSave = 0;
  let failed = false;
  while (running && job.queue.length) {
    const pin = job.queue[0];
    if (isFresh(pin)) { // already checked recently, so count it without asking again
      job.queue.shift();
      count(pin);
      continue;
    }
    if (storeOf(job).frame && ++checksInTab > CHECKS_PER_TAB) await closeTab();
    const answer = await checkPin(pin);
    if (answer.error) {
      running = false;
      failed = true;
      notice(problem(answer.error, storeOf(job).name));
      break;
    }
    job.queue.shift();
    if (answer.title) job.title = answer.title;
    results[pin] = { s: answer.status, by: answer.by, price: answer.price, t: Date.now() };
    count(pin);
    if (++sinceSave >= 10) { sinceSave = 0; await save(); }

    if (storeOf(job).oosIsNational && !job.askedOos && job.oos >= OOS_LIMIT && job.oos === job.done && job.queue.length) {
      job.askedOos = true;
      running = false;
      notice(`${storeOf(job).name} says this is out of stock in all ${job.oos} places checked so far, so it is probably sold out everywhere. Press Resume to keep checking anyway.`);
    }
    render();
    await sleep(GAP_MS);
  }
  running = false;
  if (tabId !== null) await ask('restore', job.home); // put the delivery location back
  if (failed || !job.queue.length) await closeTab(); // after a failure, Resume starts from a fresh page
  await save();
  render();
}

$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (running) return;
  const link = readLink($('link').value.trim());
  if (!link) {
    notice(`That store isn't supported. In ${place.name}, paste a product link from ${storeNames(country)}.`);
    return;
  }
  if (!STORES[link.store].countries.includes(link.country)) {
    notice(`${STORES[link.store].name} doesn't give an answer for each postal code in that country, so it can't be checked.`);
    return;
  }
  if (link.country !== country) {
    notice(`That link is for ${COUNTRIES[link.country].name}, but the country is set to ${place.name}. Change the country, or paste a link from ${storeNames(country)}.`);
    return;
  }
  const home = homePlace();
  const scope = $('scope').value;
  if (scope === 'list' && !lists[country]) {
    notice(`Upload a file with your ${place.codes} first.`);
    $('drop').focus();
    return;
  }
  if (home === undefined || (scope === 'near' && !home)) {
    notice(home === undefined ? `That isn't a ${place.code} in the ${place.name} list. It should look like ${place.example}.` : `Enter your ${place.code} to search outward from it.`);
    $('home').focus();
    return;
  }

  notice('');
  $('go').disabled = true;
  await closeTab();
  const product = await openTab(link.url).catch(() => null);
  $('go').disabled = false;
  if (!product) {
    await closeTab();
    const { name } = STORES[link.store];
    notice(`That link didn't open a ${name} product page. Open the product on ${name} and copy the address from there.`);
    return;
  }

  results = (await chrome.storage.local.get('r:' + product.key))['r:' + product.key] || {};
  if (home) pins.set(home.pin, home);
  const own = scope === 'list' ? listPlaces() : null;
  for (const p of own || []) pins.set(p.pin, p);
  const queue = own ? own.map((p) => p.pin) : pinsFor(scope, home);
  job = {
    ...product, country, title: '', home: home?.pin || null, homePlace: home, scope,
    own, // with the person's own list, only the codes in it are checked and shown
    queue, total: queue.length, done: 0, found: 0, oos: 0, askedOos: false,
  };
  await saveHome();
  show = 'yes';
  scan();
});

$('stop').addEventListener('click', () => { running = false; $('stop').disabled = true; });
$('resume').addEventListener('click', () => scan());
$('clear').addEventListener('click', async () => {
  if (running) return;
  await chrome.storage.local.remove(['job', 'r:' + job.key]);
  await closeTab();
  job = null;
  results = {};
  notice('');
  render();
});

// ---------- output ----------
function checked() {
  const home = job?.home && pins.get(job.home);
  const only = job?.own && new Set(job.own.map((p) => p.pin));
  const list = Object.entries(results).filter(([pin]) => !only || only.has(pin)).map(([pin, r]) => {
    const p = pins.get(pin);
    return p && { ...p, ...r, km: home ? km(home, p) : null };
  }).filter(Boolean);
  return list.sort((a, b) => (home ? a.km - b.km : 0) || a.state.localeCompare(b.state) || a.pin.localeCompare(b.pin));
}

function visible(list) {
  const q = $('search').value.trim().toLowerCase();
  return list.filter((r) => (!show || r.s === show)
    && (!q || `${r.pin} ${r.place} ${r.district} ${r.state}`.toLowerCase().includes(q)));
}

let framePending = false;
function render() {
  if (framePending) return;
  framePending = true;
  sleep(0).then(() => { framePending = false; draw(); });
}

function draw() {
  $('result').hidden = !job;
  $('key').hidden = !job;
  for (const e of $('listBox').querySelectorAll('button, textarea')) e.disabled = running;
  $('go').disabled = running;
  $('country').disabled = running;
  if (!job) {
    document.title = 'Pincode Finder';
    drawMap([]);
    return;
  }
  const list = checked();
  const yes = list.filter((r) => r.s === 'yes');
  const price = yes.find((r) => r.price)?.price || list.find((r) => r.price)?.price;
  $('product').textContent = [job.title, price && money(price)].filter(Boolean).join(' · ');

  const count = list.length;
  if (!count) $('headline').textContent = `Checking the first ${place.code}…`;
  else if (yes.length) $('headline').textContent = `Delivers to ${number(yes.length)} of ${number(count)} ${place.codes} checked`;
  else if (list.every((r) => r.s === 'oos')) $('headline').textContent = `Out of stock at all ${number(count)} ${place.codes} checked`;
  else $('headline').textContent = `${storeOf(job).mixed ? 'Not available' : 'No delivery'} at any of the ${number(count)} ${place.codes} checked`;

  const own = job.home && list.find((r) => r.pin === job.home);
  const lines = [];
  if (own) lines.push(`Your ${place.code} ${job.home}: ${label(own.s).toLowerCase()}${own.by ? ` ${when(own.by)}` : ''}.`);
  if (job.home && own?.s !== 'yes' && yes[0]) {
    lines.push(`Nearest place found: ${yes[0].place}, ${yes[0].state} ${yes[0].pin}, ${number(Math.round(yes[0].km))} km away.`);
  }
  if (storeOf(job).mixed && list.some((r) => r.s === 'no')) {
    lines.push(`${storeOf(job).name} doesn't say whether a product is sold out or just not delivered somewhere, so both show as "Not available".`);
  }
  $('nearest').textContent = lines.join(' ');
  const mixed = Boolean(storeOf(job).mixed);
  for (const e of document.querySelectorAll('.noText')) e.textContent = label('no');
  for (const e of document.querySelectorAll('.oosOnly')) e.hidden = mixed;
  for (const tile of $('filters').children) {
    const kind = tile.dataset.show;
    tile.querySelector('b').textContent = number(kind ? list.filter((r) => r.s === kind).length : list.length);
    tile.setAttribute('aria-pressed', String(kind === show));
  }

  const finished = !job.queue.length;
  const position = job.total - job.queue.length;
  $('progress').hidden = finished;
  $('progress').value = position / job.total;
  if (finished) $('progressText').textContent = 'Finished.';
  else if (job.scope === 'near') $('progressText').textContent = `${job.found} of ${NEAR_TARGET} places found${running ? '' : ', paused'}`;
  else $('progressText').textContent = `${number(position)} of ${number(job.total)}, ${running ? duration(job.queue.length * storeOf(job).seconds) + ' left' : 'paused'}`;
  $('stop').hidden = !running;
  $('stop').disabled = false;
  $('resume').hidden = running || finished;
  $('clear').disabled = running;
  document.title = (running ? `${number(yes.length)} found, scanning` : `${number(yes.length)} found`) + ' · Pincode Finder';

  drawRows(list);
  drawMap(list);
}

function drawRows(list) {
  const shown = visible(list);
  const status = show;
  const hasHome = Boolean(job.home);
  $('lastCol').textContent = status === 'yes' ? 'Delivery' : 'Result';
  $('kmCol').hidden = !hasHome;
  $('rows').replaceChildren(...shown.slice(0, 400).map((r) => {
    const tr = document.createElement('tr');
    const where = r.place.includes(r.district) || r.district === r.state ? r.place : `${r.place}, ${r.district}`;
    const last = status === 'yes' ? (r.by ? when(r.by) : 'No time given') : label(r.s) + (r.by ? ` ${when(r.by)}` : '');
    const cells = [r.pin, where, r.state, last];
    if (hasHome) cells.push(`${number(Math.round(r.km))} km`);
    for (const c of cells) tr.append(Object.assign(document.createElement('td'), { textContent: c }));
    return tr;
  }));
  $('more').textContent = !shown.length ? 'Nothing to show here yet.'
    : shown.length > 400 ? `Showing 400 of ${number(shown.length)}. Filter the list or download the CSV for the rest.` : '';
}

// Every code is a faint dot, which draws the country; checked ones are coloured.
let points = [];
let backdrop = null; // the faint dots, drawn once for each country and size
let drawing = 0;
const calm = matchMedia('(prefers-reduced-motion: reduce)');

function drawMap(list) {
  const canvas = $('map');
  const { lat: LAT, lon: LON } = place.map;
  const squash = Math.cos((LAT[0] + LAT[1]) / 2 * Math.PI / 180);
  const shape = (LAT[1] - LAT[0]) / ((LON[1] - LON[0]) * squash);
  const w = Math.min(canvas.parentElement.clientWidth, Math.round(480 / shape)); // tall countries are drawn narrower
  const h = Math.round(w * shape);
  const dpr = devicePixelRatio || 1;
  const css = getComputedStyle(canvas);
  const color = (n) => css.getPropertyValue(n).trim();
  const x = (p) => (p.lon - LON[0]) / (LON[1] - LON[0]) * (w - 16) + 8;
  const y = (p) => (LAT[1] - p.lat) / (LAT[1] - LAT[0]) * (h - 16) + 8;

  const key = [country, w, dpr].join();
  if (backdrop?.key !== key) {
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    const image = new OffscreenCanvas(canvas.width, canvas.height);
    const c = image.getContext('2d');
    c.scale(dpr, dpr);
    c.fillStyle = color('--faint');
    const dot = pins.size > 12000 ? 1.4 : pins.size > 3000 ? 1.8 : 2.6;
    for (const p of pins.values()) c.fillRect(x(p) - dot / 2, y(p) - dot / 2, dot, dot);
    backdrop = { key, image };
  }

  const size = list.length > 2500 ? 1.8 : list.length > 400 ? 3 : 4.5;
  const order = { no: 0, oos: 1, yes: 2 };
  const fill = { no: color('--no'), oos: color('--oos'), yes: color('--yes') };
  points = [...list].sort((a, b) => order[a.s] - order[b.s]).map((r) => ({ r, x: x(r), y: y(r) }));
  const home = job?.home && pins.get(job.home);
  const newest = running && points.length < 1500 && !calm.matches
    && points.reduce((a, b) => (!a || b.r.t > a.r.t ? b : a), null);

  const paint = (wave) => {
    const c = canvas.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.drawImage(backdrop.image, 0, 0);
    c.scale(dpr, dpr);
    const circle = (cx, cy, r) => { c.beginPath(); c.arc(cx, cy, r, 0, 7); };
    c.lineWidth = 1;
    c.strokeStyle = color('--band');
    for (const p of points) {
      circle(p.x, p.y, size);
      c.fillStyle = fill[p.r.s];
      c.fill();
      if (size > 2) c.stroke();
    }
    c.lineWidth = 2;
    if (home) {
      circle(x(home), y(home), 8);
      c.strokeStyle = '#ffffff';
      c.stroke();
    }
    if (newest && wave < 1) { // a ring spreads out from the place that was just checked
      circle(newest.x, newest.y, size + 22 * wave);
      c.globalAlpha = 1 - wave;
      c.strokeStyle = fill[newest.r.s];
      c.stroke();
      c.globalAlpha = 1;
    }
  };
  const mine = ++drawing;
  const from = performance.now();
  const step = (now) => {
    if (mine !== drawing) return; // a newer drawing has taken over
    const wave = Math.min(1, Math.max(0, (now - from) / 700));
    paint(wave);
    if (wave < 1) requestAnimationFrame(step);
  };
  if (newest) step(from);
  else paint(1);
}

$('map').addEventListener('mousemove', (e) => {
  let best = null, dist = 14 ** 2;
  for (const p of points) {
    const d = (p.x - e.offsetX) ** 2 + (p.y - e.offsetY) ** 2;
    if (d <= dist) { dist = d; best = p; }
  }
  $('tip').hidden = !best;
  if (!best) return;
  const { r } = best;
  $('tip').textContent = `${r.place}, ${r.state} ${r.pin}: ${label(r.s).toLowerCase()}${r.by ? ` ${when(r.by)}` : ''}`;
  const margin = $('map').offsetLeft; // the map is centred in its box
  const right = best.x > $('map').clientWidth / 2;
  $('tip').style.left = right ? '' : margin + best.x + 12 + 'px';
  $('tip').style.right = right ? $('map').parentElement.clientWidth - margin - best.x + 12 + 'px' : '';
  $('tip').style.top = best.y + 10 + 'px';
});
$('map').addEventListener('mouseleave', () => { $('tip').hidden = true; });

$('csv').addEventListener('click', () => {
  const quote = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [[capital(place.code), 'Place', 'District', 'State', 'Result', 'Delivery', 'Price', 'Checked at']]
    .concat(visible(checked()).map((r) => [r.pin, r.place, r.district, r.state, label(r.s), r.by, r.price, new Date(r.t).toLocaleString()]));
  const blob = new Blob(['\ufeff' + lines.map((l) => l.map(quote).join(',')).join('\r\n')], { type: 'text/csv' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${place.code.replace(/ /g, '-').toLowerCase()}s-${job.key}.csv` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

function estimate() {
  const scope = $('scope').value;
  $('stateBox').hidden = scope !== 'state';
  $('listBox').hidden = scope !== 'list';
  $('useList').hidden = scope === 'list';
  if (scope === 'list' && !lists[country]) {
    $('estimate').textContent = `Only the ${place.codes} in your file will be checked.`;
    return;
  }
  if (scope === 'near') {
    $('estimate').textContent = `Starts at your ${place.code} and works outward. The time depends on how far away the product is available.`;
    return;
  }
  const n = scope === 'list' ? lists[country].codes.length : pinsFor(scope, null).length;
  const store = STORES[readLink($('link').value.trim())?.store] || Object.values(STORES).find((s) => s.countries.includes(country));
  $('estimate').textContent = `${number(n)} ${plural(n)}, ${duration(n * store.seconds)}. Results appear as they come in, and you can pause at any time.`
    + (n * store.seconds > store.pauseSeconds ? ` ${store.name} interrupts long scans about every ${store.pauseSeconds / 60} minutes; press Resume when that happens.` : '');
}

// ---------- country ----------
const capital = (text) => text[0].toUpperCase() + text.slice(1);
const storesIn = (code) => Object.values(STORES).filter((s) => s.countries.includes(code)).map((s) => s.name);
function storeNames(code) {
  const names = storesIn(code);
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names.at(-1)}` : names[0];
}

let homes = {}; // country -> the person's own code there
async function saveHome() {
  homes[country] = $('home').value.trim();
  await chrome.storage.local.set({ homes, country });
}

function showCountry() {
  const { code, codes, example, name, area, state } = place;
  $('country').value = country;
  $('stores').textContent = `Works with links from ${storeNames(country).replace(/ or ([^,]+)$/, ' and $1')}.`;
  $('homeLabel').textContent = `Your ${code}`;
  $('home').placeholder = example;
  $('home').value = homes[country] || '';
  $('stateLabel').textContent = capital(state);
  $('state').replaceChildren(...data.states.map((s) => new Option(s)));
  const options = {
    cities: 'Major cities',
    near: `Nearest to my ${code}, until ${NEAR_TARGET} places are found`,
    districts: `One ${code} in every ${area}`,
    state: `Every ${code} in one ${state}`,
    all: `Every ${code} in ${name}`,
    list: `Only the ${codes} in my own file`,
  };
  for (const option of $('scope').options) option.textContent = options[option.value];
  $('listNote').textContent = place.note || '';
  $('codeCol').textContent = capital(code);
  $('stateCol').textContent = capital(state);
  $('search').placeholder = `Filter by place, ${state} or ${code}`;
  showList();
  $('map').setAttribute('aria-label', `Map of checked ${codes}. The table lists the same results.`);
  estimate();
}

// ---------- the person's own list ----------
const listPlaces = () => lists[country].codes.map((code) => resolve(code)).filter(Boolean);
const plural = (n) => (n === 1 ? place.code : place.codes);

function listProblem(text) {
  $('listProblem').textContent = text || '';
  $('listProblem').hidden = !text;
}

function showList() {
  const list = lists[country];
  listProblem('');
  $('dropTitle').textContent = list
    ? `${number(list.codes.length)} ${plural(list.codes.length)} from ${list.name}`
    : `Upload your own list of ${place.codes}`;
  $('dropText').textContent = list
    ? 'Click or drop another file here to replace it.'
    : 'Excel (.xlsx), CSV or PDF. Click to choose a file or drop it here. It stays on your computer.';
  $('listDetails').hidden = !list;
  $('listText').value = list ? list.codes.join('\n') : '';
}

async function keepList(list, unknown = []) {
  if (list) lists[country] = list;
  else delete lists[country];
  await chrome.storage.local.set({ lists });
  showList();
  estimate();
  if (!unknown.length) return;
  // These are named, so that a typing mistake in the file can be found.
  const some = unknown.slice(0, 5).map((u) => u.slice(0, 24)).join(', ') + (unknown.length > 5 ? ' and more' : '');
  listProblem(unknown.length === 1
    ? `1 entry isn't a known ${place.code} in ${place.name}, so it was left out: ${some}.`
    : `${number(unknown.length)} entries aren't known ${place.codes} in ${place.name}, so they were left out: ${some}.`);
}

async function takeFile(file) {
  if (!file || running) return;
  $('dropTitle').textContent = `Reading ${file.name}…`;
  try {
    const content = await readFile(file);
    const shape = new RegExp(place.find || `(?<![\\d.-])\\d{${place.digits}}(?!\\d|\\.\\d)`, 'g');
    const find = (text) => (text.toUpperCase().match(shape) || []).flatMap((code) => resolve(code) || []);
    // Without a heading, a short number in a list of four-digit codes is probably not a code.
    const exact = (cell, sure) => (cell.length < 14
      ? resolve(cell.replace(/\.0+$/, ''), sure ? 2 : place.digits > 4 ? 1 : 0) : null);
    const { found, unknown } = codesIn(content, find, exact);
    if (!found.length) {
      throw new FileProblem(`No ${place.codes} for ${place.name} were found in ${file.name}. If they are for another country, change the country first.`);
    }
    await keepList({ name: file.name, codes: found.map((p) => p.pin) }, unknown);
  } catch (e) {
    showList();
    listProblem(e instanceof FileProblem ? e.message : `${file.name} couldn't be read. Save it as .xlsx or .csv and try again.`);
  }
}

$('useList').addEventListener('click', () => {
  $('scope').value = 'list';
  estimate();
  if (!lists[country] && !running) $('file').click();
  else $('drop').focus();
});
$('drop').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', async () => {
  await takeFile($('file').files[0]);
  $('file').value = '';
});
// A file can be dropped anywhere on the page.
addEventListener('dragover', (e) => {
  if (!e.dataTransfer.types.includes('Files')) return;
  e.preventDefault();
  if (running) return;
  if ($('scope').value !== 'list') { $('scope').value = 'list'; estimate(); }
  $('drop').classList.add('over');
});
addEventListener('dragleave', (e) => { if (!e.relatedTarget) $('drop').classList.remove('over'); });
addEventListener('drop', (e) => {
  if (!e.dataTransfer.types.includes('Files')) return;
  e.preventDefault();
  $('drop').classList.remove('over');
  takeFile(e.dataTransfer.files[0]);
});
$('listText').addEventListener('change', () => {
  const codes = new Set();
  const unknown = [];
  for (const typed of $('listText').value.split(/[\n,;]+/).map((t) => t.trim()).filter(Boolean)) {
    const p = resolve(typed);
    if (p) codes.add(p.pin);
    else unknown.push(typed);
  }
  keepList(codes.size ? { ...lists[country], codes: [...codes] } : null, unknown);
});
$('listRemove').addEventListener('click', () => keepList(null));

// Shows a saved scan together with the country it belongs to.
async function openJob(saved) {
  await loadCountry(saved.country || 'in');
  job = saved;
  job.queue = job.queue.map(String);
  for (const p of job.own || []) pins.set(p.pin, p);
  if (job.home) {
    job.home = String(job.home);
    if (job.homePlace) pins.set(job.home, job.homePlace);
  }
  results = (await chrome.storage.local.get('r:' + job.key))['r:' + job.key] || {};
}

async function switchCountry(code) {
  if (running || code === country) return;
  notice('');
  if (job) { // the results on screen belong to the previous country
    await closeTab();
    job = null;
    results = {};
  }
  await loadCountry(code);
  render();
}
$('country').addEventListener('change', () => switchCountry($('country').value));

// A link says which country it is for, so the country follows the link.
$('link').addEventListener('input', async () => {
  const link = readLink($('link').value.trim());
  if (link && STORES[link.store].countries.includes(link.country)) await switchCountry(link.country);
  estimate();
});

// ---------- start ----------
for (const [code, c] of Object.entries(COUNTRIES)) $('country').append(new Option(c.name, code));
$('scope').addEventListener('change', estimate);
$('state').addEventListener('change', estimate);
$('filters').addEventListener('click', (e) => {
  const tile = e.target.closest('button');
  if (!tile || !job) return;
  show = tile.dataset.show;
  draw();
});
$('search').addEventListener('input', () => job && drawRows(checked()));
addEventListener('resize', render);
addEventListener('beforeunload', (e) => { if (running) e.preventDefault(); });

const stored = await chrome.storage.local.get(['job', 'home', 'homes', 'country', 'lists']);
homes = stored.homes || { in: stored.home || '' };
lists = stored.lists || {};
const { version } = chrome.runtime.getManifest();
$('version').textContent = version;
for (const a of document.querySelectorAll('.mail')) {
  a.href = `mailto:${SUPPORT}?subject=${encodeURIComponent(`Pincode Finder ${version}: help`)}`;
  if (a.classList.contains('address')) a.textContent = SUPPORT;
}
if (stored.job) {
  await openJob(stored.job);
  $('link').value = job.url;
  if (job.own && lists[country]) $('scope').value = 'list';
} else {
  await loadCountry(COUNTRIES[stored.country] ? stored.country : 'in');
}
if (location.hash.length > 1) {
  $('link').value = decodeURIComponent(location.hash.slice(1));
  $('link').dispatchEvent(new Event('input'));
}
estimate();
render();
