// Merges .pptx decks in the browser. The first deck is the base; later decks keep their own designs.
const NS = {
  rel: 'http://schemas.openxmlformats.org/package/2006/relationships',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  p: 'http://schemas.openxmlformats.org/presentationml/2006/main',
  p14: 'http://schemas.microsoft.com/office/powerpoint/2010/main',
  ct: 'http://schemas.openxmlformats.org/package/2006/content-types'
};
const PRES = 'ppt/presentation.xml';
const readXml = async (zip, path) => new DOMParser().parseFromString(await zip.file(path).async('string'), 'application/xml');
const writeXml = (zip, path, doc) => zip.file(path, new XMLSerializer().serializeToString(doc));
const relsOf = path => path.replace(/([^/]+)$/, '_rels/$1.rels');
const resolve = (from, target) => decodeURIComponent(new URL(target, 'http://x/' + from).pathname.slice(1));
const list = (doc, ns, tag) => [...doc.getElementsByTagNameNS(ns, tag)];

function make(doc, ns, name, attrs = {}) {
  const el = doc.createElementNS(ns, name);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'r:id') el.setAttributeNS(NS.r, key, value);
    else el.setAttribute(key, value);
  }
  return el;
}

async function slidePaths(zip, pres) {
  const rels = await readXml(zip, relsOf(PRES));
  const targets = new Map(list(rels, NS.rel, 'Relationship').map(r => [r.getAttribute('Id'), r.getAttribute('Target')]));
  return list(pres, NS.p, 'sldId').map(s => resolve(PRES, targets.get(s.getAttributeNS(NS.r, 'id'))));
}

async function mergePptx(decks) {
  const base = await (globalThis.JSZip || window.JSZip).loadAsync(new Uint8Array(await decks[0].blob.arrayBuffer()));
  const pres = await readXml(base, PRES);
  const presRels = await readXml(base, relsOf(PRES));
  const types = await readXml(base, '[Content_Types].xml');
  const slideList = list(pres, NS.p, 'sldIdLst')[0];
  const masterList = list(pres, NS.p, 'sldMasterIdLst')[0];
  let slideId = Math.max(255, ...list(pres, NS.p, 'sldId').map(s => +s.getAttribute('id')));
  let designId = 3000000000; // master and layout ids must be unique
  const sections = [{ title: decks[0].title, ids: list(pres, NS.p, 'sldId').map(s => s.getAttribute('id')) }];

  const relate = (id, type, target) => presRels.documentElement.appendChild(
    make(presRels, NS.rel, 'Relationship', { Id: id, Type: `${NS.r}/${type}`, Target: '/' + target }));

  for (let i = 1; i < decks.length; i++) {
    const src = await (globalThis.JSZip || window.JSZip).loadAsync(new Uint8Array(await decks[i].blob.arrayBuffer()));
    const srcTypes = await readXml(src, '[Content_Types].xml');
    const copied = new Map();

    // Copies a part and everything it links to, under new names.
    const copy = async path => {
      if (copied.has(path)) return copied.get(path);
      if (!src.file(path)) return null;
      const target = path.replace(/(\.[^./]+)$/, `_d${i}$1`);
      copied.set(path, target);
      base.file(target, await src.file(path).async('uint8array'));

      const override = list(srcTypes, NS.ct, 'Override').find(o => o.getAttribute('PartName') === '/' + path);
      if (override) {
        types.documentElement.appendChild(make(types, NS.ct, 'Override',
          { PartName: '/' + target, ContentType: override.getAttribute('ContentType') }));
      } else {
        const ext = path.split('.').pop().toLowerCase();
        const has = list(types, NS.ct, 'Default').some(d => d.getAttribute('Extension').toLowerCase() === ext);
        const source = list(srcTypes, NS.ct, 'Default').find(d => d.getAttribute('Extension').toLowerCase() === ext);
        if (!has && source) types.documentElement.prepend(make(types, NS.ct, 'Default',
          { Extension: ext, ContentType: source.getAttribute('ContentType') }));
      }

      if (src.file(relsOf(path))) {
        const rels = await readXml(src, relsOf(path));
        for (const rel of list(rels, NS.rel, 'Relationship')) {
          if (rel.getAttribute('TargetMode') === 'External') continue;
          // Speaker notes and comments are left out of added decks.
          const skip = /(notesSlide|comments)$/.test(rel.getAttribute('Type'));
          const linked = skip ? null : await copy(resolve(path, rel.getAttribute('Target')));
          if (linked) rel.setAttribute('Target', '/' + linked);
          else rel.remove();
        }
        writeXml(base, relsOf(target), rels);
      }
      return target;
    };

    const section = { title: decks[i].title, ids: [] };
    for (const [n, path] of (await slidePaths(src, await readXml(src, PRES))).entries()) {
      const slide = await copy(path);
      relate(`rIdS${i}_${n}`, 'slide', slide);
      slideList.appendChild(make(pres, NS.p, 'p:sldId', { id: ++slideId, 'r:id': `rIdS${i}_${n}` }));
      section.ids.push(slideId);
    }
    sections.push(section);

    let m = 0;
    for (const [from, to] of copied) {
      if (!/slideMasters\/[^/]+\.xml$/.test(from)) continue;
      const rid = `rIdM${i}_${m++}`;
      relate(rid, 'slideMaster', to);
      masterList.appendChild(make(pres, NS.p, 'p:sldMasterId', { id: designId++, 'r:id': rid }));
      const master = await readXml(base, to);
      list(master, NS.p, 'sldLayoutId').forEach(l => l.setAttribute('id', designId++));
      writeXml(base, to, master);
    }
  }

  // One named PowerPoint section per topic
  list(pres, NS.p14, 'sectionLst').forEach(s => s.parentNode.remove());
  let extLst = [...pres.documentElement.children].find(c => c.localName === 'extLst');
  if (!extLst) extLst = pres.documentElement.appendChild(make(pres, NS.p, 'p:extLst'));
  const ext = extLst.appendChild(make(pres, NS.p, 'p:ext', { uri: '{521415D9-36F7-43E2-AB2F-B90AF26B5E84}' }));
  const sectionList = ext.appendChild(make(pres, NS.p14, 'p14:sectionLst'));
  for (const { title, ids } of sections) {
    const section = sectionList.appendChild(make(pres, NS.p14, 'p14:section',
      { name: title, id: `{${crypto.randomUUID().toUpperCase()}}` }));
    const holder = section.appendChild(make(pres, NS.p14, 'p14:sldIdLst'));
    ids.forEach(id => holder.appendChild(make(pres, NS.p14, 'p14:sldId', { id })));
  }

  writeXml(base, PRES, pres);
  writeXml(base, relsOf(PRES), presRels);
  writeXml(base, '[Content_Types].xml', types);
  return base.generateAsync({
    type: 'blob', compression: 'DEFLATE',
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  });
}
