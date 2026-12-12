'use strict';

/* ================= constants ================= */
const SEFARIA = 'https://www.sefaria.org/api';
const VERSION = 'hebrew|Miqra according to the Masorah';
const ALIYAH_NAMES = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שביעי', 'מפטיר'];
const BOOKS = {
  Genesis: 'בראשית', Exodus: 'שמות', Leviticus: 'ויקרא', Numbers: 'במדבר', Deuteronomy: 'דברים',
  Joshua: 'יהושע', Judges: 'שופטים', 'I Samuel': 'שמואל א', 'II Samuel': 'שמואל ב',
  'I Kings': 'מלכים א', 'II Kings': 'מלכים ב', Isaiah: 'ישעיהו', Jeremiah: 'ירמיהו', Ezekiel: 'יחזקאל',
  Hosea: 'הושע', Joel: 'יואל', Amos: 'עמוס', Obadiah: 'עובדיה', Micah: 'מיכה', Zechariah: 'זכריה', Malachi: 'מלאכי',
};
const STORE_KEY = 'parasha-settings-v1';

/** Verses read every Shabbat before the parasha, whatever the parasha is. */
const OPENING_LINES = [
  'תּוֹרָ֥ה צִוָּה־לָ֖נוּ מֹשֶׁ֑ה מוֹרָשָׁ֖ה קְהִלַּ֥ת יַעֲקֹֽב׃',
  'וְזֹ֖את הַתּוֹרָ֑ה אֲשֶׁר־שָׂ֣ם מֹשֶׁ֔ה לִפְנֵ֖י בְּנֵ֥י יִשְׂרָאֵֽל׃',
  'כִּ֤י לֶ֣קַח ט֭וֹב נָתַ֣תִּי לָכֶ֑ם תּ֝וֹרָתִ֗י אַֽל־תַּעֲזֹֽבוּ׃',
];
const OPENING_BLESSING = 'בָּרוּךְ ה׳ נוֹתֵן הַתּוֹרָה';

const $ = (id) => document.getElementById(id);

/* ================= state ================= */
const defaults = { fontSize: 24, font: "'Noto Serif Hebrew'", fitPage: true, opening: true, newPage: false, verseNums: true, israel: true, selected: [0, 's'] };
const settings = Object.assign({}, defaults, JSON.parse(localStorage.getItem(STORE_KEY) || '{}'));
const saveSettings = () => localStorage.setItem(STORE_KEY, JSON.stringify(settings));

let parasha = null;        // { en, he, ref, aliyot: [{ref, verses:[...]}] }
let currentDate = initialDate();
let loadToken = 0;

/* ================= helpers ================= */
function gematria(n) {
  const ones = ['', 'א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט'];
  const tens = ['', 'י', 'כ', 'ל', 'מ', 'נ', 'ס', 'ע', 'פ', 'צ'];
  const hund = ['', 'ק', 'ר', 'ש', 'ת'];
  let s = '';
  while (n >= 400) { s += 'ת'; n -= 400; }
  if (n >= 100) { s += hund[Math.floor(n / 100)]; n %= 100; }
  if (n === 15) return s + 'טו';
  if (n === 16) return s + 'טז';
  return s + tens[Math.floor(n / 10)] + ones[n % 10];
}

function isoDate(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function initialDate() {
  const p = new URLSearchParams(location.search).get('date');
  const d = p ? new Date(p + 'T12:00:00') : new Date();
  return isNaN(d) ? new Date() : d;
}

/** The Shabbat on or after the given date. */
function shabbatOf(d) {
  const s = new Date(d);
  s.setHours(12, 0, 0, 0);
  s.setDate(s.getDate() + ((6 - s.getDay() + 7) % 7));
  return s;
}

function hebrewDate(d) {
  try {
    return new Intl.DateTimeFormat('he-u-ca-hebrew', { day: 'numeric', month: 'long', year: 'numeric' }).format(d);
  } catch { return ''; }
}

/** "Genesis 41:53-42:18" -> {book, c1, v1, c2, v2} */
function parseRef(ref) {
  const m = ref.match(/^(.+?) (\d+):(\d+)(?:-(?:(\d+):)?(\d+))?$/);
  if (!m) throw new Error('Unrecognized ref: ' + ref);
  const c1 = +m[2], v1 = +m[3];
  return { book: m[1], c1, v1, c2: m[4] ? +m[4] : c1, v2: m[5] ? +m[5] : v1 };
}

function hebrewRef(ref) {
  const r = parseRef(ref);
  const book = BOOKS[r.book] || r.book;
  const start = `${gematria(r.c1)}:${gematria(r.v1)}`;
  const end = r.c1 === r.c2 ? gematria(r.v2) : `${gematria(r.c2)}:${gematria(r.v2)}`;
  return `${book} ${start}–${end}`;
}

/* ================= text cleaning ================= */
const ALLOWED_TAGS = new Set(['BIG', 'SMALL']);

/** Keep only Masoretic markup (big/small letters, ketiv-qere, petucha/setuma); drop footnotes and the rest. */
function cleanVerse(html) {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  const root = tpl.content;
  root.querySelectorAll('sup.footnote-marker, i.footnote, br').forEach((n) => n.remove());

  let paragraph = null; // 'pe' | 'samekh'
  const walk = (node) => {
    [...node.childNodes].forEach((child) => {
      if (child.nodeType === Node.TEXT_NODE) {
        child.textContent = child.textContent.replace(/ +/g, ' ');
        return;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) { child.remove(); return; }
      walk(child);
      const cls = child.className || '';
      if (child.tagName === 'SPAN' && /^mam-spi-pe/.test(cls)) paragraph = 'pe';
      if (child.tagName === 'SPAN' && /^mam-spi-samekh/.test(cls)) paragraph = 'samekh';
      const keep = ALLOWED_TAGS.has(child.tagName) || (child.tagName === 'SPAN' && /^mam-/.test(cls));
      if (keep) {
        [...child.attributes].forEach((a) => { if (a.name !== 'class') child.removeAttribute(a.name); });
      } else {
        child.replaceWith(...child.childNodes);
      }
    });
  };
  walk(root);
  const div = document.createElement('div');
  div.appendChild(root);
  return { html: div.innerHTML.replace(/\s{2,}/g, ' ').trim(), paragraph };
}

/** Sefaria returns a string, a list of verses, or a list of chapters. Flatten to [{ch, v, html, paragraph}]. */
function flatten(text, ref) {
  const r = parseRef(ref);
  const out = [];
  const push = (ch, v, raw) => out.push({ ch, v, ...cleanVerse(raw) });
  if (typeof text === 'string') push(r.c1, r.v1, text);
  else if (text.length && Array.isArray(text[0])) {
    text.forEach((chap, i) => chap.forEach((raw, j) => push(r.c1 + i, (i === 0 ? r.v1 : 1) + j, raw)));
  } else text.forEach((raw, j) => push(r.c1, r.v1 + j, raw));
  return out;
}

/* ================= data loading ================= */
async function fetchJSON(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

async function loadParasha() {
  const token = ++loadToken;
  const shabbat = shabbatOf(currentDate);
  setStatus('טוען את הפרשה…');
  $('pages').innerHTML = '';
  $('date-input').value = isoDate(shabbat);
  // Keep the plain address for the current week, so a bookmark always opens this week's parasha.
  const isThisWeek = isoDate(shabbat) === isoDate(shabbatOf(new Date()));
  history.replaceState(null, '', isThisWeek ? location.pathname : `?date=${isoDate(shabbat)}`);

  try {
    const cal = await fetchJSON(`${SEFARIA}/calendars?diaspora=${settings.israel ? 0 : 1}` +
      `&year=${shabbat.getFullYear()}&month=${shabbat.getMonth() + 1}&day=${shabbat.getDate()}`);
    const item = cal.calendar_items.find((i) => i.title.en === 'Parashat Hashavua');
    if (!item) throw new Error('לא נמצאה פרשה לתאריך הזה');

    const refs = item.extraDetails.aliyot;
    const haftarah = chooseHaftarah(item.displayValue.en,
      cal.calendar_items.filter((i) => i.title.en === 'Haftarah').map((i) => i.ref));
    const fetchText = (ref) =>
      fetchJSON(`${SEFARIA}/v3/texts/${encodeURIComponent(ref)}?version=${encodeURIComponent(VERSION)}`);
    const [texts, haftarahTexts] = await Promise.all([
      Promise.all(refs.map(fetchText)),
      Promise.all(haftarah.refs.map(fetchText)),
    ]);
    if (token !== loadToken) return;

    const aliyot = refs.map((ref, i) => ({
      key: i, ref, heRef: hebrewRef(ref), name: ALIYAH_NAMES[i] || `${i + 1}`,
      verses: flatten(texts[i].versions[0].text, ref),
    }));
    if (haftarah.refs.length) {
      aliyot.push({
        key: 'h', name: 'הפטרה', special: haftarah.special,
        heRef: haftarah.refs.map(hebrewRef).join('; '),
        verses: haftarah.refs.flatMap((ref, i) =>
          flatten(haftarahTexts[i].versions[0].text, ref).map((v, j) => ({ ...v, segStart: j === 0 }))),
      });
    }

    if (summaryFor(item.displayValue.en).length) {
      aliyot.push({ key: 's', name: 'סיכום הפרשה', heRef: 'על מה הפרשה מדברת', isSummary: true });
    }

    parasha = {
      en: item.displayValue.en,
      he: item.displayValue.he,
      ref: item.ref,
      shabbat,
      aliyot,
    };
    renderHeader();
    renderAliyotPicker();
    await layout();
    setStatus('');
  } catch (err) {
    if (token !== loadToken) return;
    console.error(err);
    $('parasha-title').textContent = 'שגיאה בטעינה';
    setStatus(`לא הצלחתי לטעון את הפרשה (${err.message}). בדוק את החיבור לאינטרנט ונסה שוב.`, true);
  }
}

/* ================= rendering ================= */
function setStatus(msg, isError = false) {
  const s = $('status');
  s.textContent = msg;
  s.classList.toggle('error', isError);
}

function renderHeader() {
  $('parasha-title').textContent = `פרשת ${parasha.he}`;
  $('parasha-sub').textContent = `שבת ${hebrewDate(parasha.shabbat)} · ${parasha.shabbat.toLocaleDateString('he-IL')}`;
  document.title = `פרשת ${parasha.he} – להדפסה`;
}

function renderAliyotPicker() {
  const box = $('aliyot');
  box.innerHTML = '';
  parasha.aliyot.forEach((a) => {
    const label = document.createElement('label');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = settings.selected.includes(a.key);
    label.classList.toggle('on', cb.checked);
    if (a.key === 'h') label.classList.add('haftarah');
    if (a.isSummary) label.classList.add('summary-chip');
    cb.addEventListener('change', () => {
      settings.selected = cb.checked
        ? [...new Set([...settings.selected, a.key])]
        : settings.selected.filter((x) => x !== a.key);
      label.classList.toggle('on', cb.checked);
      saveSettings();
      layout();
    });
    label.title = a.heRef;
    label.append(cb, a.name);
    box.appendChild(label);
  });
}

function newPage(container, style) {
  const page = document.createElement('section');
  page.className = 'page';
  page.style.setProperty('--torah-size', style.size + 'px');
  page.style.setProperty('--torah-lh', style.lh);
  page.innerHTML = `
    <div class="page-head"><span class="p-name">פרשת ${parasha.he}</span>
      <span class="p-date">שבת ${hebrewDate(parasha.shabbat)}</span></div>
    <div class="page-body"></div>
    <div class="page-foot">&nbsp;</div>`;
  container.appendChild(page);
  return page.querySelector('.page-body');
}

// While fitting, pages must keep a little spare room, so small differences
// between screen and printer layout never push the last line off the page.
const FIT_SLACK = 10;
let slack = 0;
function overflows(body) {
  if (body.scrollHeight > body.clientHeight + 1) return true;
  if (!slack || !body.lastElementChild) return false;
  return body.lastElementChild.getBoundingClientRect().bottom > body.getBoundingClientRect().bottom - slack;
}

const BASE_LH = 2.05;   // normal line height
const MAX_LH = 2.9;     // widest line spacing allowed when filling a page
const MAX_SIZE = 44;    // largest font size allowed when filling a page

/** Lay the selected aliyot out on A4 pages, never splitting a verse across pages. */
async function layout() {
  if (!parasha) return;
  await document.fonts.ready;
  const container = $('pages');
  container.innerHTML = '';
  container.style.zoom = 1;
  container.classList.toggle('no-vnums', !settings.verseNums);
  document.documentElement.style.setProperty('--torah-font', settings.font);

  const chosen = parasha.aliyot.filter((a) => settings.selected.includes(a.key));
  const parts = chosen.filter((a) => !a.isSummary);
  const withSummary = parts.length < chosen.length;
  if (!chosen.length) {
    container.innerHTML = '<p class="status">בחר לפחות עלייה אחת.</p>';
    return;
  }

  const base = { size: settings.fontSize, lh: BASE_LH };
  if (settings.fitPage) {
    // Each aliyah on its own pages, with font size and spacing stretched to fill them.
    const measure = document.createElement('div');
    measure.className = 'pages measure' + (settings.verseNums ? '' : ' no-vnums');
    document.body.appendChild(measure);
    parts.forEach((aliyah, i) => {
      const top = i === 0;
      const tail = withSummary && i === parts.length - 1;
      flow(container, [aliyah], fitStyle(measure, aliyah, base, top, tail), false, top, tail);
    });
    if (!parts.length) flow(container, [], base, false, true, true);
    measure.remove();
  } else {
    flow(container, parts, base, settings.newPage, true, withSummary);
  }

  // Push the summary to the bottom of its page only now: while measuring, that would make it look full.
  container.querySelectorAll('.summary').forEach((b) => b.classList.add('tail'));
  const pages = container.querySelectorAll('.page');
  pages.forEach((p, i) => { p.querySelector('.page-foot').textContent = `עמוד ${i + 1} מתוך ${pages.length}`; });
  fitToScreen();
}

/** Pages an aliyah takes with a given style (laid out off screen). */
function pagesNeeded(measure, aliyah, style, opening, tail) {
  measure.innerHTML = '';
  slack = FIT_SLACK;
  try { flow(measure, [aliyah], style, false, opening, tail); } finally { slack = 0; }
  return measure.childElementCount;
}

/**
 * Find the largest font size, then the widest line spacing, that keep the aliyah on as many
 * pages as it needs at the chosen size, so the text fills those pages instead of leaving a gap.
 */
function fitStyle(measure, aliyah, base, opening, tail) {
  const pages = pagesNeeded(measure, aliyah, base, opening, tail);
  let lo = base.size, hi = MAX_SIZE;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (pagesNeeded(measure, aliyah, { size: mid, lh: BASE_LH }, opening, tail) <= pages) lo = mid; else hi = mid - 1;
  }
  const size = lo;
  let lhLo = BASE_LH, lhHi = MAX_LH;
  for (let i = 0; i < 7; i++) {
    const mid = (lhLo + lhHi) / 2;
    if (pagesNeeded(measure, aliyah, { size, lh: mid }, opening, tail) <= pages) lhLo = mid; else lhHi = mid;
  }
  return { size, lh: +lhLo.toFixed(3) };
}

/** What goes above the first part on the first page. */
function topBlocks() {
  return settings.opening ? [openingBlock()] : [];
}

function summaryBlock(parts) {
  const div = document.createElement('div');
  div.className = 'summary';
  const esc = (t) => t.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  div.innerHTML = `<div class="summary-title">על מה הפרשה מדברת</div>` + parts.map((p) =>
    `<p>${esc(p.s)}</p><p><b>המסר:</b> ${esc(p.m)}</p>` +
    (p.z ? `<p><b>מצוות בפרשה:</b> ${esc(p.z)}</p>` : '')).join('');
  return div;
}

/** The fixed opening verses and blessing, shown at the top of the first page. */
function openingBlock() {
  const div = document.createElement('div');
  div.className = 'opening';
  div.innerHTML = OPENING_LINES.map((l) => `<div>${l}</div>`).join('') +
    `<div class="blessing">${OPENING_BLESSING}</div>`;
  return div;
}

/** Flow aliyot onto pages in `container`, starting a new page when a verse does not fit. */
function flow(container, aliyot, style, newPagePerAliyah, opening = false, tail = false) {
  let body = newPage(container, style);
  if (opening) topBlocks().forEach((b) => body.appendChild(b));
  let para = null;

  const openParagraph = () => {
    para = document.createElement('p');
    para.className = 'torah';
    body.appendChild(para);
  };

  aliyot.forEach((aliyah, ai) => {
    if (ai > 0 && newPagePerAliyah && body.childElementCount) body = newPage(container, style);

    const head = document.createElement('div');
    head.className = 'aliyah-head';
    head.innerHTML = `<span>${aliyah.name}</span><span class="ref">${aliyah.heRef}${aliyah.special ? ' · הפטרה מיוחדת לשבת זו' : ''}</span>`;
    body.appendChild(head);
    // An aliyah heading must have at least one verse under it on the same page.
    openParagraph();

    aliyah.verses.forEach((verse, vi) => {
      const span = document.createElement('span');
      span.className = 'verse';
      const chapStart = verse.v === 1 || vi === 0 || verse.segStart;
      const num = chapStart ? `${gematria(verse.ch)}:${gematria(verse.v)}` : gematria(verse.v);
      span.innerHTML = `<span class="vnum${verse.v === 1 ? ' chap' : ''}">${num}</span>${verse.html} `;
      para.appendChild(span);

      if (overflows(body)) {
        span.remove();
        const headAlone = vi === 0;
        if (!para.childElementCount) para.remove();
        if (headAlone) head.remove();
        body = newPage(container, style);
        if (headAlone) body.appendChild(head);
        openParagraph();
        para.appendChild(span);
      }
      if (verse.paragraph === 'pe' && vi < aliyah.verses.length - 1) openParagraph();
    });
    para = null;
  });

  // The summary closes the printout, at the bottom of the last page (or on a page of its own).
  if (tail) {
    const box = summaryBlock(summaryFor(parasha.en));
    body.appendChild(box);
    if (overflows(body) && body.childElementCount > 1) {
      box.remove();
      body = newPage(container, style);
      body.appendChild(box);
    }
  }
}

/** Shrink the preview on narrow screens (printing ignores this). */
function fitToScreen() {
  const container = $('pages');
  const page = container.querySelector('.page');
  if (!page) return;
  const avail = window.innerWidth - 24;
  container.style.zoom = Math.min(1, avail / page.offsetWidth);
}

/* ================= print / PDF ================= */
async function downloadPDF() {
  if (!window.htmlToImage || !window.jspdf) { setStatus('ספריית ה-PDF עדיין נטענת, נסה שוב בעוד רגע.', true); return; }
  const btn = $('pdf-btn');
  btn.disabled = true;
  const container = $('pages');
  const prevZoom = container.style.zoom;
  container.style.zoom = 1;
  try {
    const pages = [...container.querySelectorAll('.page')];
    const fontEmbedCSS = await htmlToImage.getFontEmbedCSS(pages[0]);
    const pdf = new jspdf.jsPDF({ unit: 'mm', format: 'a4', compress: true });
    for (let i = 0; i < pages.length; i++) {
      setStatus(`מכין PDF… עמוד ${i + 1} מתוך ${pages.length}`);
      const img = await htmlToImage.toJpeg(pages[i], {
        quality: 0.95, pixelRatio: 3, backgroundColor: '#fff', fontEmbedCSS,
        style: { boxShadow: 'none', margin: '0' },
      });
      if (i > 0) pdf.addPage();
      pdf.addImage(img, 'JPEG', 0, 0, 210, 297);
    }
    pdf.save(`פרשת ${parasha.he}.pdf`);
    setStatus('');
  } catch (err) {
    console.error(err);
    setStatus('יצירת ה-PDF נכשלה. אפשר ללחוץ "הדפסה" ולבחור "שמור כ-PDF".', true);
  } finally {
    container.style.zoom = prevZoom;
    btn.disabled = false;
  }
}

/* ================= wiring ================= */
/** Put the current settings into the form controls. */
function syncControls() {
  $('font-size').value = settings.fontSize;
  $('font-size-val').textContent = settings.fontSize;
  $('font-family').value = settings.font;
  $('fit-page').checked = settings.fitPage;
  $('new-page').checked = settings.newPage || settings.fitPage;
  $('new-page').disabled = settings.fitPage;
  $('verse-nums').checked = settings.verseNums;
  $('opening').checked = settings.opening;
  $('israel').checked = settings.israel;
  $('font-size-label').firstChild.textContent = settings.fitPage ? 'גודל אות מינימלי ' : 'גודל אות ';
}

function resetSettings() {
  const israelChanged = settings.israel !== defaults.israel;
  Object.keys(settings).forEach((k) => delete settings[k]);
  Object.assign(settings, structuredClone(defaults));
  localStorage.removeItem(STORE_KEY);
  syncControls();
  if (israelChanged) { loadParasha(); return; }
  if (parasha) renderAliyotPicker();
  layout();
}

function initControls() {
  syncControls();

  const fs = $('font-size');
  fs.addEventListener('input', () => { $('font-size-val').textContent = fs.value; });
  fs.addEventListener('change', () => { settings.fontSize = +fs.value; saveSettings(); layout(); });

  $('font-family').addEventListener('change', (e) => { settings.font = e.target.value; saveSettings(); layout(); });

  [['fit-page', 'fitPage'], ['opening', 'opening'], ['new-page', 'newPage'], ['verse-nums', 'verseNums']].forEach(([id, key]) => {
    $(id).addEventListener('change', () => { settings[key] = $(id).checked; saveSettings(); syncControls(); layout(); });
  });

  $('israel').addEventListener('change', () => { settings.israel = $('israel').checked; saveSettings(); loadParasha(); });
  $('reset-btn').addEventListener('click', resetSettings);

  const shift = (days) => { currentDate = shabbatOf(currentDate); currentDate.setDate(currentDate.getDate() + days); loadParasha(); };
  $('prev-week').addEventListener('click', () => shift(-7));
  $('next-week').addEventListener('click', () => shift(7));
  $('this-week').addEventListener('click', () => { currentDate = new Date(); loadParasha(); });
  $('date-input').addEventListener('change', (e) => {
    if (e.target.value) { currentDate = new Date(e.target.value + 'T12:00:00'); loadParasha(); }
  });

  $('select-all').addEventListener('click', () => {
    if (!parasha) return;
    settings.selected = parasha.aliyot.map((a) => a.key); saveSettings(); renderAliyotPicker(); layout();
  });
  $('select-first').addEventListener('click', () => {
    // Keep the summary choice as it is.
    settings.selected = settings.selected.includes('s') ? [0, 's'] : [0]; saveSettings(); renderAliyotPicker(); layout();
  });

  $('print-btn').addEventListener('click', () => window.print());
  $('pdf-btn').addEventListener('click', downloadPDF);

  let t;
  window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(fitToScreen, 150); });
}

initControls();
loadParasha();
