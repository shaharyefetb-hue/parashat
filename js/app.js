'use strict';

/* ================= constants ================= */
const SEFARIA = 'https://www.sefaria.org/api';
const VERSION = 'hebrew|Miqra according to the Masorah';
const ALIYAH_NAMES = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שביעי', 'מפטיר'];
const BOOKS = { Genesis: 'בראשית', Exodus: 'שמות', Leviticus: 'ויקרא', Numbers: 'במדבר', Deuteronomy: 'דברים' };
const STORE_KEY = 'parasha-settings-v1';

const $ = (id) => document.getElementById(id);

/* ================= state ================= */
const defaults = { fontSize: 24, font: "'Noto Serif Hebrew'", newPage: false, verseNums: true, israel: true, selected: [0] };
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
    const texts = await Promise.all(refs.map((ref) =>
      fetchJSON(`${SEFARIA}/v3/texts/${encodeURIComponent(ref)}?version=${encodeURIComponent(VERSION)}`)));
    if (token !== loadToken) return;

    parasha = {
      en: item.displayValue.en,
      he: item.displayValue.he,
      ref: item.ref,
      shabbat,
      aliyot: refs.map((ref, i) => ({ ref, name: ALIYAH_NAMES[i] || `${i + 1}`, verses: flatten(texts[i].versions[0].text, ref) })),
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
  parasha.aliyot.forEach((a, i) => {
    const label = document.createElement('label');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = settings.selected.includes(i);
    label.classList.toggle('on', cb.checked);
    cb.addEventListener('change', () => {
      settings.selected = cb.checked
        ? [...new Set([...settings.selected, i])].sort((x, y) => x - y)
        : settings.selected.filter((x) => x !== i);
      label.classList.toggle('on', cb.checked);
      saveSettings();
      layout();
    });
    label.title = hebrewRef(a.ref);
    label.append(cb, a.name);
    box.appendChild(label);
  });
}

function newPage(container) {
  const page = document.createElement('section');
  page.className = 'page';
  page.innerHTML = `
    <div class="page-head"><span class="p-name">פרשת ${parasha.he}</span>
      <span class="p-date">שבת ${hebrewDate(parasha.shabbat)}</span></div>
    <div class="page-body"></div>
    <div class="page-foot"></div>`;
  container.appendChild(page);
  return page.querySelector('.page-body');
}

const overflows = (body) => body.scrollHeight > body.clientHeight + 1;

/** Lay the selected aliyot out on A4 pages, never splitting a verse across pages. */
async function layout() {
  if (!parasha) return;
  await document.fonts.ready;
  const container = $('pages');
  container.innerHTML = '';
  container.style.zoom = 1;
  container.classList.toggle('no-vnums', !settings.verseNums);
  document.documentElement.style.setProperty('--torah-size', settings.fontSize + 'px');
  document.documentElement.style.setProperty('--torah-font', settings.font);

  const chosen = parasha.aliyot.filter((_, i) => settings.selected.includes(i));
  if (!chosen.length) {
    container.innerHTML = '<p class="status">בחר לפחות עלייה אחת.</p>';
    return;
  }

  let body = newPage(container);
  let para = null;

  const openParagraph = () => {
    para = document.createElement('p');
    para.className = 'torah';
    body.appendChild(para);
  };

  chosen.forEach((aliyah, ai) => {
    if (ai > 0 && settings.newPage && body.childElementCount) body = newPage(container);

    const head = document.createElement('div');
    head.className = 'aliyah-head';
    head.innerHTML = `<span>${aliyah.name}</span><span class="ref">${hebrewRef(aliyah.ref)}</span>`;
    body.appendChild(head);
    // An aliyah heading must have at least one verse under it on the same page.
    openParagraph();

    aliyah.verses.forEach((verse, vi) => {
      const span = document.createElement('span');
      span.className = 'verse';
      const chapStart = verse.v === 1 || vi === 0;
      const num = chapStart ? `${gematria(verse.ch)}:${gematria(verse.v)}` : gematria(verse.v);
      span.innerHTML = `<span class="vnum${verse.v === 1 ? ' chap' : ''}">${num}</span>${verse.html} `;
      para.appendChild(span);

      if (overflows(body)) {
        span.remove();
        const headAlone = vi === 0;
        if (!para.childElementCount) para.remove();
        if (headAlone) head.remove();
        body = newPage(container);
        if (headAlone) body.appendChild(head);
        openParagraph();
        para.appendChild(span);
      }
      if (verse.paragraph === 'pe' && vi < aliyah.verses.length - 1) openParagraph();
    });
    para = null;
  });

  const pages = container.querySelectorAll('.page');
  pages.forEach((p, i) => { p.querySelector('.page-foot').textContent = `עמוד ${i + 1} מתוך ${pages.length}`; });
  fitToScreen();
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
function initControls() {
  const fs = $('font-size');
  fs.value = settings.fontSize;
  $('font-size-val').textContent = settings.fontSize;
  fs.addEventListener('input', () => { $('font-size-val').textContent = fs.value; });
  fs.addEventListener('change', () => { settings.fontSize = +fs.value; saveSettings(); layout(); });

  const ff = $('font-family');
  ff.value = settings.font;
  ff.addEventListener('change', () => { settings.font = ff.value; saveSettings(); layout(); });

  [['new-page', 'newPage'], ['verse-nums', 'verseNums']].forEach(([id, key]) => {
    $(id).checked = settings[key];
    $(id).addEventListener('change', () => { settings[key] = $(id).checked; saveSettings(); layout(); });
  });

  $('israel').checked = settings.israel;
  $('israel').addEventListener('change', () => { settings.israel = $('israel').checked; saveSettings(); loadParasha(); });

  const shift = (days) => { currentDate = shabbatOf(currentDate); currentDate.setDate(currentDate.getDate() + days); loadParasha(); };
  $('prev-week').addEventListener('click', () => shift(-7));
  $('next-week').addEventListener('click', () => shift(7));
  $('this-week').addEventListener('click', () => { currentDate = new Date(); loadParasha(); });
  $('date-input').addEventListener('change', (e) => {
    if (e.target.value) { currentDate = new Date(e.target.value + 'T12:00:00'); loadParasha(); }
  });

  $('select-all').addEventListener('click', () => {
    if (!parasha) return;
    settings.selected = parasha.aliyot.map((_, i) => i); saveSettings(); renderAliyotPicker(); layout();
  });
  $('select-first').addEventListener('click', () => {
    settings.selected = [0]; saveSettings(); renderAliyotPicker(); layout();
  });

  $('print-btn').addEventListener('click', () => window.print());
  $('pdf-btn').addEventListener('click', downloadPDF);

  let t;
  window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(fitToScreen, 150); });
}

initControls();
loadParasha();
