// Reads the postal codes out of a file the person chose. Everything happens on their
// computer. A file becomes a list of tables, a table is a list of rows, and a row is a
// list of cells. A PDF page is a table with one cell in each row.

export class FileProblem extends Error {}

// ---------- Excel ----------
// An .xlsx file is a zip file with one XML document for each sheet.
async function unzip(buffer, wanted) {
  const view = new DataView(buffer);
  let end = buffer.byteLength - 22;
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new FileProblem('This Excel file is damaged. Open it in Excel, save it again and retry.');
  const files = new Map();
  let at = view.getUint32(end + 16, true);
  for (let n = view.getUint16(end + 10, true); n > 0; n--) {
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameSize = view.getUint16(at + 28, true);
    const start = view.getUint32(at + 42, true);
    const name = new TextDecoder().decode(new Uint8Array(buffer, at + 46, nameSize));
    if (wanted.test(name)) {
      const from = start + 30 + view.getUint16(start + 26, true) + view.getUint16(start + 28, true);
      let stream = new Blob([new Uint8Array(buffer, from, size)]).stream();
      if (method === 8) stream = stream.pipeThrough(new DecompressionStream('deflate-raw'));
      files.set(name, await new Response(stream).text());
    }
    at += 46 + nameSize + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
  }
  return files;
}

const all = (node, name) => [...node.getElementsByTagNameNS('*', name)];
// The text of a cell, without the pronunciation hints some Japanese files carry.
const words = (node) => all(node, 't').filter((t) => t.parentNode.localName !== 'rPh').map((t) => t.textContent).join('');

function column(ref) {
  let n = 0;
  for (const letter of ref.match(/^[A-Z]+/)?.[0] || '') n = n * 26 + letter.charCodeAt(0) - 64;
  return n - 1;
}

async function readExcel(buffer) {
  const files = await unzip(buffer, /^xl\/(sharedStrings|worksheets\/[^/]+)\.xml$/i);
  const xml = (text) => new DOMParser().parseFromString(text, 'application/xml');
  const shared = files.get('xl/sharedStrings.xml');
  const strings = shared ? all(xml(shared), 'si').map(words) : [];
  const tables = [];
  for (const [name, text] of files) {
    if (!name.includes('/worksheets/')) continue;
    tables.push(all(xml(text), 'row').map((row) => {
      const cells = [];
      for (const cell of all(row, 'c')) {
        const value = all(cell, 'v')[0]?.textContent ?? '';
        const type = cell.getAttribute('t');
        const at = cell.getAttribute('r') ? column(cell.getAttribute('r')) : cells.length;
        cells[at] = type === 's' ? strings[Number(value)] : type === 'inlineStr' ? words(cell) : value;
      }
      return Array.from(cells, (cell) => cell || '');
    }));
  }
  return tables;
}

// ---------- CSV and text ----------
function readText(buffer) {
  const bytes = new Uint8Array(buffer);
  const wide = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : 'utf-8';
  const text = new TextDecoder(wide).decode(buffer);
  const first = text.slice(0, text.search(/[\r\n]|$/));
  const mark = ['\t', ';', ','].find((m) => first.includes(m)) || ',';
  const rows = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false;
    } else if (ch === '"' && !cell) quoted = true;
    else if (ch === mark || ch === '\n') {
      rows.at(-1).push(cell.trim());
      cell = '';
      if (ch === '\n') rows.push([]);
    } else cell += ch;
  }
  rows.at(-1).push(cell.trim());
  return [rows];
}

// ---------- PDF ----------
async function readPdf(buffer) {
  const pdfjs = await import('./vendor/pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = chrome.runtime.getURL('vendor/pdf.worker.min.mjs');
  let pdf;
  try {
    pdf = await pdfjs.getDocument({ data: buffer }).promise;
  } catch (e) {
    throw new FileProblem(e?.name === 'PasswordException'
      ? 'This PDF needs a password. Save a copy without one and upload that.'
      : "This PDF couldn't be opened. It may be damaged.");
  }
  const tables = [];
  let letters = 0;
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const { items } = await page.getTextContent();
    const rows = [];
    let line = '';
    let last = null;
    for (const item of items) {
      if (!item.str) continue;
      const [, , , , x, y] = item.transform;
      const size = item.height || Math.abs(item.transform[3]) || 10;
      const sameLine = last && Math.abs(y - last.y) < size * 0.5;
      // Pieces of one word touch each other. Anything further apart is a new word or column.
      if (sameLine) line += x - last.end > size * 0.15 || x < last.end - size ? ` ${item.str}` : item.str;
      else {
        if (line) rows.push([line]);
        line = item.str;
      }
      last = { y, end: x + item.width };
      letters += item.str.trim().length;
    }
    if (line) rows.push([line]);
    tables.push(rows);
    page.cleanup();
  }
  await pdf.loadingTask.destroy();
  if (!letters) throw new FileProblem('This PDF holds only pictures of text, such as a scan, so nothing can be read from it. Try an Excel or CSV file.');
  return tables;
}

export async function readFile(file) {
  if (file.size > 40e6) throw new FileProblem('This file is over 40 MB. Save just the codes in a smaller file.');
  const buffer = await file.arrayBuffer();
  const start = String.fromCharCode(...new Uint8Array(buffer, 0, Math.min(1024, buffer.byteLength)));
  if (start.includes('%PDF-')) return { tables: await readPdf(buffer), pdf: true };
  if (start.startsWith('PK')) {
    const tables = await readExcel(buffer);
    if (!tables.length) throw new FileProblem("This isn't an Excel file. Upload an .xlsx, .csv or .pdf file.");
    return { tables };
  }
  if (start.startsWith('\xd0\xcf\x11\xe0')) {
    throw new FileProblem('This is an old .xls file or it has a password. In Excel, choose Save As, pick .xlsx without a password, and upload that.');
  }
  if (/\0/.test(start) && !/^(\xff\xfe|\xfe\xff)/.test(start)) throw new FileProblem('This type of file can\'t be read. Upload an .xlsx, .csv or .pdf file.');
  return { tables: readText(buffer) };
}

// ---------- finding the codes ----------
const HEADING = /\b(pin|zip|eir|post(al)?)[ _-]?(codes?|no\b|numbers?)|\b(pins?|zips?|plz|cap)\b|postleitzahl|code postal|c[oó]digo postal|郵便番号|우편번호/i;

// find(text) returns the codes inside a piece of text. exact(cell, sure) reads a whole
// cell as one code, or returns null. It is `sure` when a heading says it is a code.
export function codesIn({ tables, pdf }, find, exact) {
  const found = new Map();
  const unknown = new Set();
  const read = (cell, sure) => {
    const hit = exact(cell, sure);
    return hit ? [hit] : find(cell);
  };
  const add = (hits) => hits.forEach((hit) => found.set(hit.pin, hit));

  // A column with a heading such as "Pincode" is the best source. If there is one, the
  // rest of the file is left alone, since phone numbers and years can look like codes.
  let headed = false;
  for (const rows of pdf ? [] : tables) { // a PDF has lines, not columns
    let best = { hits: 0 };
    rows.slice(0, 20).forEach((row, r) => {
      const cols = row.flatMap((cell, i) => (cell.length < 40 && HEADING.test(cell) ? [i] : []));
      const good = cols.filter((i) => rows.slice(r + 1).some((below) => read(below[i] || '', true).length));
      const hits = rows.slice(r + 1).filter((below) => good.some((i) => read(below[i] || '', true).length)).length;
      if (hits > best.hits) best = { hits, r, cols: good };
    });
    if (!best.hits) continue;
    headed = true;
    for (const row of rows.slice(best.r + 1)) {
      for (const i of best.cols) {
        const cell = (row[i] || '').trim();
        if (!cell) continue;
        const hits = read(cell, true);
        add(hits);
        if (!hits.length) unknown.add(cell);
      }
    }
  }
  if (!headed) tables.flat(2).forEach((cell) => add(read(cell, false)));
  return { found: [...found.values()], unknown: [...unknown] };
}
