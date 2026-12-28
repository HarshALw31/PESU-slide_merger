const BASE = location.origin + '/Academy/s/';
const MENU_ID = 653; // My Courses
const wait = ms => new Promise(r => setTimeout(r, ms));
const clean = s => s.replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 110);

let lastError = '';

async function admin(params) {
  const query = new URLSearchParams({ controllerMode: 6403, menuId: MENU_ID, ...params });
  const res = await fetch(`${BASE}studentProfilePESUAdmin?${query}`, {
    credentials: 'include',
    headers: { 'X-Requested-With': 'XMLHttpRequest' }
  });
  if (!res.ok) throw new Error(`PESU returned ${res.status}. Are you still logged in?`);
  return res.text();
}

function unitTabs() {
  return [...document.querySelectorAll('a[onclick^="handleclassUnit("]')].map((a, i) => ({
    id: a.getAttribute('onclick').match(/'([^']+)'/)[1],
    number: i + 1,
    active: a.parentElement.classList.contains('active')
  }));
}

async function classesIn(unitId, courseId) {
  const html = await admin({
    actionType: 43, coursecontentid: unitId, selectedData: courseId,
    subType: document.querySelector('#subType')?.value || ''
  });
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return [...doc.querySelectorAll('tr[onclick*="handleclasscoursecontentunit"]')].map(tr => ({
    id: tr.getAttribute('onclick').match(/'([^']+)'/)[1],
    title: tr.querySelector('.short-title')?.getAttribute('title') || 'Untitled class'
  }));
}

async function getAnyway(url) {
  try { return await fetch(url, { credentials: 'include' }); } catch (e) {
    const r = await chrome.runtime.sendMessage({ url });
    if (!r || r.error) { lastError = r?.error || e.message; return new Response(null, { status: 502 }); }
    const bytes = Uint8Array.from(atob(r.data), c => c.charCodeAt(0));
    return new Response(bytes, { status: r.status, headers: r.headers });
  }
}

async function fetchFile(path) {
  const res = await getAnyway(BASE + 'referenceMeterials/' + path);
  if (!res.ok) lastError ||= `status ${res.status}`;
  if (!res.ok || (res.headers.get('content-type') || '').includes('text/html')) return null;
  const blob = await res.blob();
  const header = res.headers.get('content-disposition') || '';
  const start = await blob.slice(0, 4).text();
  const ext = start === '%PDF' ? 'pdf'
    : header.match(/filename[^;]*\.(\w{2,5})/i)?.[1] || (start.startsWith('PK') ? 'pptx' : 'ppt');
  return { blob, ext };
}

function saveBlob(blob, filename) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}

function addBookmarks(pdf, marks) {
  const { PDFName, PDFHexString } = PDFLib;
  const ctx = pdf.context;
  const root = ctx.nextRef();
  const refs = marks.map(() => ctx.nextRef());
  marks.forEach((mark, i) => {
    const item = {
      Title: PDFHexString.fromText(mark.title),
      Parent: root,
      Dest: [pdf.getPage(mark.page).ref, PDFName.of('Fit')]
    };
    if (i > 0) item.Prev = refs[i - 1];
    if (i < refs.length - 1) item.Next = refs[i + 1];
    ctx.assign(refs[i], ctx.obj(item));
  });
  ctx.assign(root, ctx.obj({ Type: 'Outlines', First: refs[0], Last: refs[refs.length - 1], Count: refs.length }));
  pdf.catalog.set(PDFName.of('Outlines'), root);
  pdf.catalog.set(PDFName.of('PageMode'), PDFName.of('UseOutlines'));
}

async function download(wholeCourse, merge, status) {
  const courseId = document.querySelector('#selectedData')?.value;
  const units = unitTabs().filter(u => wholeCourse || u.active);
  if (!courseId || !units.length) return alert('Open a course’s unit page first.');
  const course = prompt('Short course name for the file names (e.g. Maths):');
  if (!course) return;

  const merged = merge ? await PDFLib.PDFDocument.create() : null;
  const marks = [];
  const decks = [];
  let sample = '';
  lastError = '';
  let classCount = 0, fileCount = 0, saved = 0, failed = 0, separate = 0;
  for (const unit of units) {
    const classes = await classesIn(unit.id, courseId);
    classCount += classes.length;
    for (const [i, cls] of classes.entries()) {
      status(`Unit ${unit.number}: ${i + 1}/${classes.length}`);
      const html = await admin({ actionType: 60, id: 2, unitid: cls.id, selectedData: courseId });
      if (!sample || (!sample.includes('coursedoc') && html.includes('coursedoc'))) sample = html;
      const found = html.matchAll(/(downloadslidecoursedoc\/|downloadcoursedoc(?:\/|\(\s*(?:&#39;|['"])))([\w-]+)/g);
      const byId = new Map([...found].map(m => [m[2], m[1].includes('slide') ? 'downloadslidecoursedoc/' : 'downloadcoursedoc/']));
      const paths = [...byId].map(([id, folder]) => folder + id);
      fileCount += paths.length;
      for (const [n, path] of paths.entries()) {
        const title = `U${unit.number}-${String(i + 1).padStart(2, '0')} ${cls.title.trim()}`
          + (paths.length > 1 ? ` (${n + 1})` : '');
        const other = path.startsWith('downloadslide')
          ? path.replace('downloadslidecoursedoc', 'downloadcoursedoc')
          : path.replace('downloadcoursedoc', 'downloadslidecoursedoc');
        const file = await fetchFile(path) || await fetchFile(other);
        await wait(400);
        if (!file) { failed++; continue; }
        if (merged && file.ext === 'pdf') {
          try {
            const source = await PDFLib.PDFDocument.load(new Uint8Array(await file.blob.arrayBuffer()));
            const pages = await merged.copyPages(source, source.getPageIndices());
            const first = merged.getPageCount();
            pages.forEach(page => merged.addPage(page));
            if (pages.length) marks.push({ title, page: first });
            continue;
          } catch (e) { console.warn('Could not merge', title, e); }
        }
        if (merged && file.ext === 'pptx') {
          const order = String(decks.length + 1).padStart(3, '0');
          decks.push({ title, blob: file.blob, name: `${order} ${clean(title)}.${file.ext}` });
          continue;
        }
        saveBlob(file.blob, `${clean(`${course} ${title}`)}.${file.ext}`);
        merged ? separate++ : saved++;
      }
    }
  }
  let pptNote = '';
  if (decks.length) {
    status('Combining PPTs…');
    const scope = wholeCourse ? 'all units' : `Unit ${units[0].number}`;
    const name = clean(`${course} ${scope}`);
    try {
      saveBlob(await mergePptx(decks), `${name}.pptx`);
      pptNote = `\nCombined ${decks.length} PPTs into ${name}.pptx`;
    } catch (e) {
      console.error(e);
      decks.forEach(d => saveBlob(d.blob, `${course} ${d.name}`));
      pptNote = `\nPPT combine failed, saved them separately: ${e.message}`;
    }
  }
  if (!saved && !separate && !marks.length && !decks.length && sample) {
    saveBlob(new Blob([sample], { type: 'text/plain' }), 'pesu-debug.txt');
  }
  if (merged && marks.length) {
    status('Building PDF…');
    addBookmarks(merged, marks);
    const scope = wholeCourse ? 'all units' : `Unit ${units[0].number}`;
    saveBlob(new Blob([await merged.save()], { type: 'application/pdf' }), `${clean(`${course} ${scope}`)}.pdf`);
  }
  alert((merge ? `Merged ${marks.length} files. Saved separately (couldn't merge): ${separate}.` : `Saved ${saved} files.`)
    + ` Failed: ${failed}.\nChecked ${classCount} classes, found ${fileCount} slide files.` + pptNote
    + (failed && lastError ? `\nLast error: ${lastError}` : ''));
}

const panel = document.createElement('div');
panel.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:99999;display:flex;gap:8px';
const option = document.createElement('label');
option.style.cssText = 'padding:8px 12px;border-radius:8px;background:#fff;color:#111;cursor:pointer;margin:0';
const merge = document.createElement('input');
merge.type = 'checkbox';
merge.checked = true;
option.append(merge, ' Combine');
panel.append(option);
for (const [label, whole] of [['⬇ This unit', false], ['⬇ Whole course', true]]) {
  const button = document.createElement('button');
  button.textContent = label;
  button.style.cssText = 'padding:10px 14px;border:0;border-radius:8px;background:#1d3b72;color:#fff;cursor:pointer';
  button.onclick = async () => {
    button.disabled = true;
    try { await download(whole, merge.checked, t => (button.textContent = t)); }
    catch (e) { alert(e.message); }
    button.textContent = label;
    button.disabled = false;
  };
  panel.append(button);
}
document.body.append(panel);
