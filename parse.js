/* 把书变成文字。EPUB / PDF / TXT → { title, author, cover, img, chapters: [{ title, paras: ["一段", …], figs }] }
   figs 是插图：{ at: 放在第几段前面, src, w, h }，图片本身在 img[src]。图不占段落号，所以划线位置不受影响。
   第三方库只在导入时才加载。 */
const Parse = (() => {
  const lib = f => lib[f] || (lib[f] = new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = 'lib/' + f;
    s.onload = ok;
    s.onerror = () => { delete lib[f]; no(new Error('lib/' + f + ' 没加载出来，请确认文件夹是完整的')) };
    document.head.appendChild(s)
  }));
  const breathe = () => new Promise(r => setTimeout(r));
  async function imgThumb(src) {
    try {
      const bmp = src instanceof HTMLCanvasElement ? src : await createImageBitmap(src);
      const w = 360,
        h = Math.round(bmp.height * w / bmp.width);
      if (!h) return null;
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const x = c.getContext('2d');
      x.drawImage(bmp, 0, 0, w, h);
      const d = x.getImageData(0, 0, w, h).data;
      let sum = 0,
        sq = 0,
        n = 0;
      for (let i = 0; i < d.length; i += 64) {
        const l = (d[i] + d[i + 1] + d[i + 2]) / 3;
        sum += l;
        sq += l * l;
        n++
      }
      const m = sum / n;
      if (sq / n - m * m < 120) return null;
      return c.toDataURL('image/jpeg', .82)
    } catch (e) { return null }
  }
  const BLOCK = new Set('address article aside blockquote body center dd div dl dt fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre section table tbody td tfoot th thead tr ul'.split(' '));
  const SKIP = new Set(['script', 'style', 'head', 'title', 'template', 'rt', 'rp']); // rt：注音，混进正文会读不通
  async function parseEpub(file, progress) {
    await lib('jszip.js');
    const zip = await JSZip.loadAsync(file);
    const rd = p => zip.file(p)?.async('string');
    const cont = await rd('META-INF/container.xml');
    const opfPath = cont.match(/full-path="([^"]+)"/)[1];
    const dir = opfPath.includes('/') ? opfPath.replace(/[^/]+$/, '') : '';
    const opf = new DOMParser().parseFromString(await rd(opfPath), 'application/xml');
    const meta = t => opf.getElementsByTagNameNS('*', t)[0]?.textContent?.trim() || '';
    const man = {};
    for (const it of opf.getElementsByTagNameNS('*', 'item')) man[it.getAttribute('id')] = { href: it.getAttribute('href'), type: it.getAttribute('media-type'), props: it.getAttribute('properties') || '' };
    const tocDir = p => p.includes('/') ? p.replace(/[^/]+$/, '') : '';
    const entries = [];
    const addE = (d, src, title) => {
      if (!src || !title) return;
      const [f, frag] = src.split('#');
      entries.push({ file: normRel(d, f), frag: frag ? decodeURIComponent(frag) : '', title: title.replace(/\s+/g, ' ').trim() })
    };
    const spineEl = opf.getElementsByTagNameNS('*', 'spine')[0];
    const ncxId = spineEl?.getAttribute('toc') || Object.keys(man).find(k => /ncx/.test(man[k].type));
    const navId = Object.keys(man).find(k => man[k].props.includes('nav'));
    if (ncxId && man[ncxId]) {
      const np = normRel(dir, man[ncxId].href);
      const nd = new DOMParser().parseFromString(await rd(np) || '<x/>', 'application/xml');
      const walk = (el, depth) => {
        for (const n of el.children) {
          if (n.localName !== 'navPoint') continue;
          if (depth <= 1) addE(tocDir(np), n.getElementsByTagNameNS('*', 'content')[0]?.getAttribute('src'), n.getElementsByTagNameNS('*', 'text')[0]?.textContent);
          walk(n, depth + 1)
        }
      };
      const nm = nd.getElementsByTagNameNS('*', 'navMap')[0];
      if (nm) walk(nm, 0)
    }
    if (!entries.length && navId) {
      const np = normRel(dir, man[navId].href);
      const nd = new DOMParser().parseFromString(await rd(np) || '', 'text/html');
      const walk = (ol, depth) => {
        for (const li of ol.children) {
          const a = li.querySelector(':scope>a,:scope>span>a');
          if (a && depth <= 1) addE(tocDir(np), a.getAttribute('href'), a.textContent);
          const sub = li.querySelector(':scope>ol');
          if (sub) walk(sub, depth + 1)
        }
      };
      const ol = nd.querySelector('nav ol');
      if (ol) walk(ol, 0)
    }
    const spine = [...opf.getElementsByTagNameNS('*', 'itemref')].map(r => man[r.getAttribute('idref')]).filter(x => x && /html/.test(x.type));
    const chapters = [], img = {}, sizes = {};
    let hold = []; // 还没有章节时遇到的图，留给下一章
    const push = title => { chapters.push({ title, paras: [], figs: hold }); hold = []; };
    async function figure(path) { // 图缩到 1000 像素宽以内；小图标和重复的只存一份
      if (path in sizes) return sizes[path];
      sizes[path] = null;
      try {
        const blob = await zip.file(path).async('blob'), bmp = await createImageBitmap(blob);
        if (bmp.width < 60 || bmp.height < 60) return null;
        const w = Math.min(1000, bmp.width), h = Math.round(bmp.height * w / bmp.width), c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const x = c.getContext('2d');
        x.fillStyle = '#fff';
        x.fillRect(0, 0, w, h);
        x.drawImage(bmp, 0, 0, w, h);
        img[path] = c.toDataURL('image/jpeg', .82);
        sizes[path] = { src: path, w, h };
      } catch (e) { }
      return sizes[path];
    }
    for (let i = 0; i < spine.length; i++) {
      progress?.(i / spine.length);
      const p = normRel(dir, spine[i].href), xml = await rd(p);
      if (!xml) continue;
      let doc = new DOMParser().parseFromString(xml, 'application/xhtml+xml');
      if (doc.querySelector('parsererror')) doc = new DOMParser().parseFromString(xml, 'text/html');
      const body = doc.querySelector('body') || doc.documentElement, here = entries.filter(e => e.file === p), anchors = {};
      here.forEach(e => { if (e.frag && !anchors[e.frag]) anchors[e.frag] = e.title; });
      const known = new Set([...body.querySelectorAll('[id],[name]')].map(x => x.id || x.getAttribute('name')));
      let pending = here.find(e => !e.frag || !known.has(e.frag))?.title || null, buf = '';
      const last = () => chapters[chapters.length - 1];
      const flush = () => { // 攒够一段就收下
        const t = buf.replace(/\s+/g, ' ').trim();
        buf = '';
        if (!t || /^\d{1,4}$/.test(t)) return;
        if (pending) { push(pending); pending = null; }
        if (!chapters.length) push(t.slice(0, 30));
        last().paras.push(t);
      };
      // 顺着文档走一遍，遇到块级元素就断段。不挑标签，所以 div 排的正文、表格、列表都不会漏
      const walk = async el => {
        for (const n of el.childNodes) {
          if (n.nodeType === 3 || n.nodeType === 4) { buf += n.data; continue; }
          if (n.nodeType !== 1) continue;
          const tag = n.localName.toLowerCase(), id = n.id || n.getAttribute('name'), block = BLOCK.has(tag);
          if (SKIP.has(tag)) continue;
          if (block) flush();
          if (id && anchors[id]) { if (buf.trim()) flush(); pending = anchors[id]; delete anchors[id]; }
          if (tag === 'br') { if (/^h\d$/.test(el.localName)) buf += ' '; else flush(); }
          else if (tag === 'img' || tag === 'image') {
            const src = n.getAttribute('src') || n.getAttribute('href') || n.getAttribute('xlink:href'),
              f = src && !/^(data|https?):/.test(src) && await figure(normRel(tocDir(p), src));
            if (f) {
              const after = buf.trim() ? 1 : 0;
              if (pending && !after) { push(pending); pending = null; }
              if (chapters.length) last().figs.push({ ...f, at: last().paras.length + after });
              else hold.push({ ...f, at: 0 });
            }
          }
          else if (tag === 'tr') {
            buf = [...n.children].map(c => c.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean).join('　|　');
            flush();
          }
          else await walk(n);
          if (block) flush();
        }
      };
      await walk(body);
      flush();
    }
    let cover = null;
    try {
      let cid = Object.keys(man).find(k => man[k].props.includes('cover-image'));
      if (!cid) {
        const m = [...opf.getElementsByTagNameNS('*', 'meta')].find(m => m.getAttribute('name') === 'cover');
        const v = m?.getAttribute('content');
        if (v) cid = man[v] ? v : Object.keys(man).find(k => man[k].href === v)
      }
      if (!cid || !/image/.test(man[cid]?.type)) cid = Object.keys(man).find(k => /image/.test(man[k].type) && /cover/i.test(k + man[k].href));
      let cpath = cid ? normRel(dir, man[cid].href) : null;
      if (!cpath && spine[0]) {
        const p0 = normRel(dir, spine[0].href);
        const x = await rd(p0);
        const m = x && x.match(/<(?:img[^>]+src|image[^>]+href)=["']([^"']+)["']/i);
        if (m) cpath = normRel(tocDir(p0), m[1])
      }
      if (cpath && zip.file(cpath)) cover = await imgThumb(await zip.file(cpath).async('blob'))
    } catch (e) { }
    const cjk = /[一-鿿]/;
    const merged = [];
    for (const c of chapters) {
      const prev = merged[merged.length - 1];
      const thin = c.paras.join('').length <= 20; // 只有图或几个字的，并到上一章
      if (prev && (thin || (!cjk.test(c.title) && cjk.test(prev.title)))) {
        prev.figs.push(...c.figs.map(f => ({ ...f, at: f.at + prev.paras.length })));
        prev.paras.push(...c.paras);
        continue;
      }
      if (!thin) merged.push(c)
    }
    return { cover, title: meta('title') || file.name, author: meta('creator'), img, chapters: merged }
  }
  function normRel(d, h) {
    const parts = (d + decodeURIComponent(h.split('#')[0])).split('/');
    const o = [];
    for (const p of parts) {
      if (p === '..') o.pop();
      else if (p && p !== '.') o.push(p)
    }
    return o.join('/')
  }
  const join = (a, b) => /[A-Za-z]-$/.test(a) && /^[a-z]/.test(b) ? a.slice(0, -1) + b : a + (/[!-~]$/.test(a) && /^[!-~]/.test(b) ? ' ' : '') + b; // 英文换行补空格，断词接回
  async function parsePdf(file, progress) {
    await lib('pdf.worker.js');
    await lib('pdf.js');
    const doc = await pdfjsLib.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false }).promise;
    const n = doc.numPages;
    const info = (await doc.getMetadata().catch(() => null))?.info || {};
    const starts = [];
    try {
      const ol = await doc.getOutline();
      const walk = async (items, d) => {
        for (const it of items || []) {
          if (d <= 1) {
            try {
              let dest = it.dest;
              if (typeof dest === 'string') dest = await doc.getDestination(dest);
              if (dest) { const pi = await doc.getPageIndex(dest[0]); starts.push({ p: pi, title: it.title }) }
            } catch (e) { }
          }
          await walk(it.items, d + 1)
        }
      };
      await walk(ol, 0)
    } catch (e) { }
    let cover = null;
    try {
      const pg = await doc.getPage(1);
      const v0 = pg.getViewport({ scale: 1 });
      const v = pg.getViewport({ scale: 360 / v0.width });
      const c = document.createElement('canvas');
      c.width = Math.round(v.width);
      c.height = Math.round(v.height);
      await pg.render({ canvasContext: c.getContext('2d'), canvas: c, viewport: v }).promise;
      cover = await imgThumb(c)
    } catch (e) { }
    const raw = [], pages = [];
    for (let i = 1; i <= n; i++) {
      progress?.(i / n);
      if (i % 4 === 0) await breathe();
      const pg = await doc.getPage(i);
      const tc = await pg.getTextContent();
      const lines = [];
      let curL = { t: '', x: null, y: null };
      for (const it of tc.items) {
        if (curL.x === null && it.str.trim()) curL.x = it.transform[4];
        curL.t += it.str;
        if (it.hasEOL) { lines.push(curL); curL = { t: '', x: null } }
      }
      if (curL.t.trim()) lines.push(curL);
      raw.push(lines.map(l => ({ t: l.t.replace(/\s+$/, ''), x: l.x ?? 0 })).filter(l => l.t.trim() && !/^\s*\d{1,4}\s*$/.test(l.t)));
    }
    // 页眉页脚：同一句话（不计页码）在好几页的头一行或末一行出现，就去掉
    const key = l => l.t.replace(/[\d\s·•|—-]/g, ''), seen = {};
    for (const L of raw) for (const l of new Set([L[0], L[L.length - 1]])) if (l && l.t.length < 45) seen[key(l)] = (seen[key(l)] || 0) + 1;
    const running = l => l && l.t.length < 45 && seen[key(l)] >= 4;
    for (const L of raw) {
      if (running(L[0])) L.shift();
      if (running(L[L.length - 1])) L.pop();
      const minX = Math.min(...L.map(l => l.x)), maxLen = Math.max(1, ...L.map(l => l.t.length));
      const paras = [];
      let buf = '';
      L.forEach((l, k) => {
        const indent = l.x > minX + 8;
        if (buf && indent) { paras.push(buf); buf = '' }
        const t = l.t.trim();
        buf = join(buf, t);
        if (/[。！？!?….”」』:：）)]$/.test(t) && l.t.length < maxLen * .85) { paras.push(buf); buf = '' }
      });
      if (buf) paras.push(buf);
      pages.push(paras)
    }
    starts.sort((a, b) => a.p - b.p);
    const uniq = [];
    for (const s of starts) {
      if (uniq.length && uniq[uniq.length - 1].p === s.p) { uniq[uniq.length - 1].title += ' · ' + s.title; continue }
      uniq.push(s)
    }
    let bounds = uniq.length >= 3 ? uniq : [];
    if (!bounds.length) for (let p = 0; p < n; p += 15)bounds.push({ p, title: `第 ${p + 1}–${Math.min(n, p + 15)} 页` });
    if (bounds[0].p > 0) bounds.unshift({ p: 0, title: '开篇' });
    const chapters = bounds.map((b, i) => {
      const end = i + 1 < bounds.length ? bounds[i + 1].p : n;
      const ps = [];
      for (let p = b.p; p < end; p++) {
        for (const [k, t] of pages[p].entries()) {
          if (k === 0 && ps.length && !/[。！？!?….”」』]$/.test(ps[ps.length - 1])) ps[ps.length - 1] = join(ps[ps.length - 1], t);
          else ps.push(t)
        }
      }
      return { title: b.title, paras: ps }
    }).filter(c => c.paras.join('').length > 20);
    const ok = info.Title && !/^untitled|^无标题|microsoft|\.(docx?|indd|pdf|wps)\b/i.test(info.Title);
    return { cover, title: ok ? info.Title : file.name.replace(/\.pdf$/i, ''), author: info.Author || '', chapters }
  }
  async function parseTxt(file) {
    const buf = await file.arrayBuffer();
    let t = new TextDecoder('utf-8').decode(buf);
    if ((t.match(/�/g) || []).length > 20) t = new TextDecoder('gb18030').decode(buf);
    const lines = t.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const re = /^(第[一二三四五六七八九十百千零〇\d]+[章节回部篇卷]|chapter\s+\d+|序言?|前言|引言|导言|后记|尾声|结语)/i;
    const chapters = [];
    for (const l of lines) {
      if (l.length < 40 && re.test(l)) chapters.push({ title: l, paras: [] });
      else {
        if (!chapters.length) chapters.push({ title: '开篇', paras: [] });
        chapters[chapters.length - 1].paras.push(l)
      }
    }
    return { title: file.name.replace(/\.txt$/i, ''), author: '', chapters: chapters.filter(c => c.paras.length) }
  }
  const BY = { epub: parseEpub, pdf: parsePdf, txt: parseTxt };
  return {
    thumb: imgThumb, file(f, progress) {
      const p = BY[f.name.split('.').pop().toLowerCase()];
      if (!p) throw new Error('只支持 EPUB、PDF、TXT');
      return p(f, progress)
    }
  };
})();
