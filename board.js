/* 导图：一块无限大的手绘纸，既能随手画，也能像思维导图一样长枝。
   对外只有一个 Board.mount(容器, {onChange, onJump, toast})，返回几个方法给 app.js 用。

   一个元素长这样：
   { id, t, x, y, w, h, txt, c, fill, par, ref, ... }
     t    rect 方框 | ell 椭圆 | dia 菱形 | text 文字 | pen 手绘 | arrow 箭头
     c    颜色序号（PAL）        fill  是否填底色
     par  父节点 id：有它就自动画一条树枝，不另存连线
     ref  {n, ch, p}：来自书里哪条划线、哪一段，点 ↗ 能跳回去
     pts  手绘的点；箭头用 x1 y1 x2 y2，a / b 是它粘住的元素 id */
const Board = (() => {
  const PAL = [ // 名字, 线色[浅,深], 底色[浅,深]
    ['墨色', ['#2a312e', '#dfe4e0'], ['#eceeea', '#2b322f']],
    ['黛青', ['#2d5c57', '#8cc5bc'], ['#dcebe7', '#1f3a36']],
    ['朱砂', ['#b0382c', '#ec8f82'], ['#f8e2dd', '#44231e']],
    ['赭黄', ['#94660c', '#e3b75c'], ['#f8ebca', '#3e3115']],
    ['靛蓝', ['#33549c', '#9db6f0'], ['#e0e7f7', '#232f4d']],
    ['藤紫', ['#6f4a93', '#c6a6e4'], ['#ece2f5', '#35274a']],
  ];
  const TOOLS = [ // 工具, 名字, 快捷键, 图标
    ['select', '选择', 'V', '<path d="M6 4l12 8-5.5 1.2L9.5 19z"/>'],
    ['hand', '拖动画布', 'H', '<path d="M8 12V6.5a1.5 1.5 0 0 1 3 0V11m0-6a1.5 1.5 0 0 1 3 0v6m0-4.5a1.5 1.5 0 0 1 3 0V14c0 4-2 6.5-5.5 6.5S7 19 5 14.500a1.500 1.500 0 0 1 3-1"/>'],
    ['rect', '方框', 'R', '<rect x="4.500" y="6.500" width="15" height="11" rx="2"/>'],
    ['ell', '椭圆', 'O', '<ellipse cx="12" cy="12" rx="8" ry="5.800"/>'],
    ['dia', '菱形', 'D', '<path d="M12 4.500l8 7.500-8 7.500-8-7.500z"/>'],
    ['arrow', '箭头', 'A', '<path d="M5 18L18 6m-7 0h7v7"/>'],
    ['pen', '手绘', 'P', '<path d="M4 20l1.200-4.500L16.500 4.200a1.800 1.800 0 0 1 2.600 0l.7.7a1.800 1.800 0 0 1 0 2.600L8.500 18.800z"/>'],
    ['text', '文字', 'T', '<path d="M5 7V5h14v2M12 5v14M9 19h6"/>'],
    ['erase', '橡皮', 'E', '<path d="M9 19h10M5.500 14.500l8-9 6 5.300-7.300 8.200H9z"/>'],
  ];
  const FONT = '"LXGW WenKai","Kaiti SC",STKaiti,KaiTi,"Noto Serif SC","Songti SC",serif';
  const FS = 17, LH = 25, PADX = 16, PADY = 11, GAPX = 64, GAPY = 18;
  const NODE = new Set(['rect', 'ell', 'dia', 'text']);
  const INNER = { rect: 1, text: 1, ell: .74, dia: .56 }; // 文字能用到的宽度比例
  const nid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const xml = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const f1 = n => Math.round(n * 10) / 10;
  const icon = p => `<svg viewBox="0 0 24 24" aria-hidden="true">${p}</svg>`;

  /* ---- 手绘线条：每个元素有自己的种子，所以重画时抖动不变 ---- */
  const seeded = s => () => (s = (s * 16807) % 2147483647) / 2147483647;
  const wob = (R, a = 1.3) => (R() - .5) * 2 * a;
  function stroke(R, x1, y1, x2, y2) {
    const a = Math.min(1.5, Math.hypot(x2 - x1, y2 - y1) / 50);
    return `C${f1(x1 + (x2 - x1) * .33 + wob(R, a))} ${f1(y1 + (y2 - y1) * .33 + wob(R, a))} ${f1(x1 + (x2 - x1) * .67 + wob(R, a))} ${f1(y1 + (y2 - y1) * .67 + wob(R, a))} ${f1(x2 + wob(R, a * .6))} ${f1(y2 + wob(R, a * .6))}`;
  }
  function outline(t, w, h, seed) {
    const R = seeded(seed), pass = () => {
      if (t === 'dia') return `M${f1(w / 2 + wob(R))} 0` + stroke(R, w / 2, 0, w, h / 2) + stroke(R, w, h / 2, w / 2, h) + stroke(R, w / 2, h, 0, h / 2) + stroke(R, 0, h / 2, w / 2, 0);
      if (t === 'ell') {
        const n = 10,
          a0 = wob(R, .5) - 1.5,
          pt = i => {
            const a = a0 + i / n * Math.PI * 2;
            return [w / 2 + Math.cos(a) * (w / 2 + wob(R, 1)), h / 2 + Math.sin(a) * (h / 2 + wob(R, 1))];
          };
        const P = Array.from({ length: n }, (_, i) => pt(i));
        return spline([...P, P[0], P[1]]);
      }
      const r = Math.min(12, w / 4, h / 4);
      return `M${f1(r + wob(R))} ${f1(wob(R, .6))}` + stroke(R, r, 0, w - r, 0) + `Q${w} 0 ${w} ${f1(r)}` + stroke(R, w, r, w, h - r) + `Q${w} ${h} ${f1(w - r)} ${h}` + stroke(R, w - r, h, r, h) + `Q0 ${h} 0 ${f1(h - r)}` + stroke(R, 0, h - r, 0, r) + `Q0 0 ${f1(r)} ${f1(wob(R, .6))}`;
    };
    return [pass(), pass()];
  }
  function spline(P) {
    if (P.length < 3) return P.length ? `M${f1(P[0][0])} ${f1(P[0][1])}L${f1(P[P.length - 1][0] + .1)} ${f1(P[P.length - 1][1])}` : '';
    let d = `M${f1(P[0][0])} ${f1(P[0][1])}`;
    for (let i = 0; i < P.length - 1; i++) {
      const a = P[i - 1] || P[i], b = P[i], c = P[i + 1], e = P[i + 2] || c;
      d += `C${f1(b[0] + (c[0] - a[0]) / 6)} ${f1(b[1] + (c[1] - a[1]) / 6)} ${f1(c[0] - (e[0] - b[0]) / 6)} ${f1(c[1] - (e[1] - b[1]) / 6)} ${f1(c[0])} ${f1(c[1])}`;
    }
    return d;
  }

  /* ---- 文字：SVG 不会自动换行，自己量 ---- */
  const pen = document.createElement('canvas').getContext('2d');
  const width = s => { pen.font = `${FS}px ${FONT}`; return pen.measureText(s).width; };
  function wrap(txt, max) {
    const out = [];
    for (const para of String(txt || '').split('\n')) {
      let line = '';
      for (const w of para.match(/[A-Za-z0-9'’\-.,]+\s*|./gu) || []) {
        if (line && width(line + w) > max && !/^[，。、；：！？）」』”]/.test(w)) { out.push(line); line = ''; }
        line += w;
      }
      out.push(line);
    }
    return out;
  }
  function fit(e) { // 框随文字长大；手动拉过宽度的（fw）只长高
    if (!NODE.has(e.t)) return e;
    const px = e.t === 'text' ? 2 : PADX, py = e.t === 'text' ? 2 : PADY, k = INNER[e.t];
    if (!e.fw) {
      const longest = Math.max(0, ...String(e.txt || '').split('\n').map(width));
      e.w = Math.ceil(Math.max(e.t === 'text' ? 20 : 84, Math.min(e.t === 'text' ? 420 : 236, longest / k + px * 2 + 2)));
    }
    const need = wrap(e.txt, e.w * k - px * 2 + 1).length * LH / (e.t === 'rect' || e.t === 'text' ? 1 : .72) + py * 2;
    e.h = Math.ceil(Math.max(need, e.fh || 0));
    return e;
  }

  function mount(root, { onChange, onJump, toast }) {
    root.innerHTML = `<svg class="bd-svg" tabindex="0" aria-label="导图画布"><g></g></svg>
      <div class="bd-tools" role="toolbar" aria-label="画图工具">${TOOLS.map(([t, n, k, i]) => `<button data-tool="${t}" title="${n}（${k}）" aria-label="${n}">${icon(i)}</button>`).join('')}</div>
      <div class="bd-ctx" hidden></div>
      <div class="bd-view"><button data-b="undo" title="撤销（Ctrl/⌘ Z）" aria-label="撤销">${icon('<path d="M8 5L4 9l4 4M4 9h10a5.500 5.500 0 0 1 0 11h-3"/>')}</button><button data-b="redo" title="重做（Ctrl/⌘ Shift Z）" aria-label="重做">${icon('<path d="M16 5l4 4-4 4M20 9H10a5.500 5.500 0 0 0 0 11h3"/>')}</button><button data-b="out" aria-label="缩小">−</button><button data-b="fit" title="看全图（0）" class="bd-k">100%</button><button data-b="in" aria-label="放大">＋</button></div>
      <div class="bd-tip"></div>`;
    const svg = root.querySelector('svg.bd-svg'), g = svg.firstChild, ctx = root.querySelector('.bd-ctx'), tip = root.querySelector('.bd-tip');
    PAL.forEach(([, s, f], i) => {
      root.style.setProperty('--k' + i, `light-dark(${s})`);
      root.style.setProperty('--t' + i, `light-dark(${f})`);
    });

    let els = [],
      view = { x: 0, y: 0, k: 1 },
      tool = 'select',
      sel = new Set(),
      pal = 1,
      filled = true,
      op = null,
      ed = null,
      past = [],
      future = [],
      snap = '[]',
      hot = null,
      clip = [];
    const by = id => els.find(e => e.id === id);
    const kids = id => els.filter(e => e.par === id);
    const only = () => sel.size === 1 ? by([...sel][0]) : null;
    const subtree = id => [id, ...kids(id).flatMap(k => subtree(k.id))];
    const rootOf = e => { while (e.par && by(e.par)) e = by(e.par); return e; };

    /* ---- 几何 ---- */
    const mid = e => [e.x + e.w / 2, e.y + e.h / 2];
    function edge(e, tx, ty, gap = 6) { // 从元素中心指向 (tx,ty)，落在边框外一点
      const [cx, cy] = mid(e), dx = tx - cx, dy = ty - cy;
      if (!dx && !dy) return [cx, cy];
      const hw = e.w / 2 + gap, hh = e.h / 2 + gap;
      const k = e.t === 'ell' ? 1 / Math.hypot(dx / hw, dy / hh) : e.t === 'dia' ? 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh) : Math.min(hw / Math.abs(dx || 1e-6), hh / Math.abs(dy || 1e-6));
      return [cx + dx * k, cy + dy * k];
    }
    function ends(e) {
      const A = by(e.a), B = by(e.b);
      const p = A ? mid(A) : [e.x1, e.y1], q = B ? mid(B) : [e.x2, e.y2];
      return [A ? edge(A, ...q) : p, B ? edge(B, ...p) : q];
    }
    function bbox(e) {
      if (e.t === 'arrow') {
        const [p, q] = ends(e);
        return { x: Math.min(p[0], q[0]), y: Math.min(p[1], q[1]), w: Math.abs(p[0] - q[0]), h: Math.abs(p[1] - q[1]) };
      }
      return e;
    }
    function bounds(list) {
      const b = list.map(bbox);
      if (!b.length) return null;
      const x = Math.min(...b.map(o => o.x)), y = Math.min(...b.map(o => o.y));
      return { x, y, w: Math.max(...b.map(o => o.x + o.w)) - x, h: Math.max(...b.map(o => o.y + o.h)) - y };
    }

    /* ---- 画 ---- */
    const cache = new Map();
    function shape(e) {
      const key = [e.t, e.w, e.h, e.sd].join(), hit = cache.get(e.id);
      if (hit?.key === key) return hit.d;
      const d = outline(e.t, e.w, e.h, e.sd);
      cache.set(e.id, { key, d });
      return d;
    }
    // lit=true 时用写死的浅色，给导出图片用
    function draw(e, lit) {
      const S = lit ? PAL[e.c][1][0] : `var(--k${e.c})`, F = lit ? PAL[e.c][2][0] : `var(--t${e.c})`;
      if (e.t === 'pen') {
        const d = spline(e.pts.map(([x, y]) => [x * e.w, y * e.h]));
        return `<g data-id="${e.id}" transform="translate(${f1(e.x)} ${f1(e.y)})"><path d="${d}" fill="none" stroke="transparent" stroke-width="16"/><path d="${d}" fill="none" stroke="${S}" stroke-width="2.4"/></g>`;
      }
      if (e.t === 'arrow') {
        const [[x1, y1], [x2, y2]] = ends(e),
          R = seeded(e.sd),
          L = Math.hypot(x2 - x1, y2 - y1) || 1,
          bow = Math.min(22, L * .08) * (e.sd % 2 ? 1 : -1);
        const mx = (x1 + x2) / 2 - (y2 - y1) / L * bow,
          my = (y1 + y2) / 2 + (x2 - x1) / L * bow,
          a = Math.atan2(y2 - my, x2 - mx),
          hd = s => `M${f1(x2 - Math.cos(a + s) * 13 + wob(R, .8))} ${f1(y2 - Math.sin(a + s) * 13 + wob(R, .8))}L${f1(x2)} ${f1(y2)}`;
        const d = `M${f1(x1)} ${f1(y1)}Q${f1(mx)} ${f1(my)} ${f1(x2)} ${f1(y2)}`, tx = (x1 + 2 * mx + x2) / 4, ty = (y1 + 2 * my + y2) / 4;
        return `<g data-id="${e.id}"><path d="${d}" fill="none" stroke="transparent" stroke-width="16"/><path d="${d}${hd(.45)}${hd(-.45)}" fill="none" stroke="${S}" stroke-width="1.9"/>${e.txt ? `<text x="${f1(tx)}" y="${f1(ty + 5)}" text-anchor="middle" class="bd-lab" fill="${S}" ${lit ? 'stroke="#fbfbf8" stroke-width="6" paint-order="stroke" font-size="15"' : ''}>${xml(e.txt)}</text>` : ''}</g>`;
      }
      const [d1, d2] = shape(e), px = e.t === 'text' ? 2 : PADX, lines = ed?.id === e.id ? [] : wrap(e.txt, e.w * INNER[e.t] - px * 2 + 1);
      const left = e.t === 'text' || (e.ref && lines.length > 1), top = e.y + (e.h - lines.length * LH) / 2 + LH * .72;
      const ink = e.t === 'text' ? S : lit ? '#1d2320' : 'var(--ink)';
      return `<g data-id="${e.id}">${e.t === 'text' ? `<rect x="${f1(e.x)}" y="${f1(e.y)}" width="${e.w}" height="${e.h}" fill="transparent"/>` : `<g transform="translate(${f1(e.x)} ${f1(e.y)})"><path d="${d1}" fill="${e.fill ? F : lit ? '#fbfbf8' : 'var(--paper)'}" stroke="${S}" stroke-width="1.6"/><path d="${d2}" fill="none" stroke="${S}" stroke-width="1" opacity=".55"/></g>`}
        <text fill="${ink}" ${left ? '' : 'text-anchor="middle"'}>${lines.map((l, i) => `<tspan x="${f1(left ? e.x + px : e.x + e.w / 2)}" y="${f1(top + i * LH)}">${xml(l) || ' '}</tspan>`).join('')}</text>${e.ref && !lit ? `<g data-jump="${e.id}" class="bd-jump" transform="translate(${f1(e.x + e.w - 4)} ${f1(e.y + 4)})"><title>回到原文</title><circle r="11"/><path d="M-3.500 3.500L3.500-3.500M-1.500-3.500h5v5"/></g>` : ''}</g>`;
    }
    function branch(e, lit) { // 父 → 子的树枝
      const p = by(e.par);
      if (!p) return '';
      const right = e.x + e.w / 2 >= p.x + p.w / 2,
        x1 = right ? p.x + p.w : p.x,
        x2 = right ? e.x : e.x + e.w,
        y1 = p.y + p.h / 2,
        y2 = e.y + e.h / 2,
        m = (x2 - x1) / 2;
      return `<path d="M${f1(x1)} ${f1(y1)}C${f1(x1 + m)} ${f1(y1)} ${f1(x2 - m)} ${f1(y2)} ${f1(x2)} ${f1(y2)}" fill="none" stroke="${lit ? PAL[e.c][1][0] : `var(--k${e.c})`}" stroke-width="1.8" opacity=".75"/>`;
    }
    const picture = lit => els.filter(e => e.par).map(e => branch(e, lit)).join('') + els.map(e => draw(e, lit)).join('');
    let raf = 0;
    const paint = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; paintNow(); }); };
    function paintNow() {
      const k = view.k, u = 1 / k;
      g.setAttribute('transform', `translate(${f1(view.x)} ${f1(view.y)}) scale(${k})`);
      root.style.setProperty('--gx', view.x + 'px');
      root.style.setProperty('--gy', view.y + 'px');
      root.style.setProperty('--gs', 24 * k + 'px');
      let o = picture(false);
      if (hot && by(hot)) {
        const e = by(hot);
        o += `<rect class="bd-hot" x="${e.x - 5}" y="${e.y - 5}" width="${e.w + 10}" height="${e.h + 10}" rx="12" stroke-width="${2 * u}"/>`;
      }
      if (!ed) for (const id of sel) {
        const e = by(id);
        if (!e) continue;
        const b = bbox(e);
        o += `<rect class="bd-sel" x="${f1(b.x - 5)}" y="${f1(b.y - 5)}" width="${f1(b.w + 10)}" height="${f1(b.h + 10)}" rx="6" stroke-width="${1.3 * u}"/>`;
      }
      const e = !ed && only();
      if (e && e.t !== 'arrow' && !op) {
        o += `<rect class="bd-h" data-h="1" x="${f1(e.x + e.w + 5 - 6 * u)}" y="${f1(e.y + e.h + 5 - 6 * u)}" width="${12 * u}" height="${12 * u}" rx="${3 * u}" stroke-width="${1.5 * u}"/>`;
        if (NODE.has(e.t)) o += `<g data-plus="1" class="bd-plus" transform="translate(${f1(e.x + e.w + 26 * u)} ${f1(e.y + e.h / 2)}) scale(${u})"><title>长一个子节点（Tab）</title><circle r="13"/><path d="M-5 0h10M0-5v10"/></g>`;
      }
      if (op?.box) o += `<rect class="bd-sel" fill="var(--accbg)" fill-opacity=".4" x="${op.box.x}" y="${op.box.y}" width="${op.box.w}" height="${op.box.h}" stroke-width="${u}"/>`;
      g.innerHTML = o;
      root.querySelector('.bd-k').textContent = Math.round(k * 100) + '%';
      root.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('on', b.dataset.tool === tool));
      root.querySelector('[data-b=undo]').disabled = !past.length;
      root.querySelector('[data-b=redo]').disabled = !future.length;
      svg.dataset.tool = tool;
      if (ed) placeEditor();
      drawCtx();
      tip.textContent = els.length ? '' : '双击空白处写第一个想法；选中后按 Tab 长出子节点，回车加同级。';
    }
    let ctxKey = '';
    function drawCtx() { // 选中东西，或拿着会画东西的工具时，出现颜色条
      const s = [...sel].map(by).filter(Boolean), draws = !['select', 'hand', 'erase'].includes(tool), showIt = !ed && !op && (s.length || draws);
      ctx.hidden = !showIt;
      if (!showIt) return;
      const c = s[0]?.c ?? pal, fl = s.length ? !!s.find(e => NODE.has(e.t))?.fill : filled, key = [s.map(e => e.id), c, fl].join('|');
      if (key === ctxKey) return;
      ctxKey = key;
      ctx.innerHTML = PAL.map(([n], i) => `<button class="bd-c ${i === c ? 'on' : ''}" data-c="${i}" style="--c:var(--k${i})" title="${n}" aria-label="${n}"></button>`).join('') +
        `<button data-b="fill" class="${fl ? 'on' : ''}">底色</button>` + (s.length ? `${s.length === 1 && s[0].t !== 'pen' ? '<button data-b="edit">改字</button>' : ''}${s.some(e => e.par || kids(e.id).length) ? '<button data-b="tidy" title="把这棵树重新排整齐">理顺</button>' : ''}<button data-b="dup" title="复制一份（Ctrl/⌘ D）">复制</button><button data-b="del" title="删除（Delete）">删除</button>` : '');
    }

    /* ---- 历史 ---- */
    function commit() {
      const now = JSON.stringify(els);
      if (now === snap) return paint();
      past.push(snap);
      if (past.length > 80) past.shift();
      future = [];
      snap = now;
      ctxKey = '';
      paint();
      onChange?.(els, view);
    }
    function travel(from, to) {
      if (!from.length) return;
      to.push(snap);
      snap = from.pop();
      els = JSON.parse(snap);
      sel = new Set([...sel].filter(by));
      ctxKey = '';
      paint();
      onChange?.(els, view);
    }

    /* ---- 增删改 ---- */
    const make = o => ({ id: nid(), c: pal, fill: filled, sd: 1 + Math.floor(Math.random() * 1e6), txt: '', ...o });
    function remove(ids) {
      const s = new Set(ids), up = p => { while (p && s.has(p)) p = by(p)?.par; return p; }; // 删中间的节点，它的子节点接到上一级
      const next = new Map(els.filter(e => !s.has(e.id) && s.has(e.par)).map(e => [e, up(e.par)]));
      els = els.filter(e => !s.has(e.id));
      els.forEach(e => {
        if (e.t === 'arrow') { for (const k of ['a', 'b']) if (s.has(e[k])) { delete e[k]; } }
        if (next.has(e)) { if (next.get(e)) e.par = next.get(e); else delete e.par; }
      });
      els = els.filter(e => e.t !== 'arrow' || e.a || e.b || e.x1 != null);
      sel = new Set();
      cache.clear();
    }
    function addChild(p, over = {}, layout = true) {
      const last = kids(p.id).at(-1),
        e = fit(make({ t: 'rect', par: p.id, c: p.par ? p.c : (kids(p.id).length % (PAL.length - 1)) + 1, x: 0, y: 0, ...over }));
      const left = last && last.x + last.w / 2 < p.x + p.w / 2; // 兄弟在左边，就跟着长在左边
      e.x = left ? p.x - GAPX - e.w : p.x + p.w + GAPX;
      e.y = last ? last.y + last.h + GAPY : p.y + p.h / 2 - e.h / 2;
      els.push(e);
      if (layout) tidy(rootOf(p));
      return e;
    }
    function tidy(r, force) { // 只向右排；手动拖过节点的树（free）不自动动它，点「理顺」才重排
      if (force) delete r.free;
      if (r.free) return;
      const height = e => {
        const k = kids(e.id);
        return Math.max(e.h, k.reduce((a, c) => a + height(c), 0) + GAPY * (k.length - 1));
      };
      const place = (e, x, y) => {
        const H = height(e);
        e.x = x;
        e.y = y + (H - e.h) / 2;
        const k = kids(e.id);
        let t = y + (H - (k.reduce((a, c) => a + height(c), 0) + GAPY * (k.length - 1))) / 2;
        for (const c of k) { place(c, x + e.w + GAPX, t); t += height(c) + GAPY; }
      };
      const [x, cy] = [r.x, r.y + r.h / 2];
      place(r, x, cy - height(r) / 2);
    }
    function dup(list) {
      const map = {};
      list.forEach(e => map[e.id] = nid());
      const add = list.map(e => {
        const n = { ...structuredClone(e), id: map[e.id], sd: 1 + Math.floor(Math.random() * 1e6) };
        n.x += 24;
        n.y += 24;
        if (n.x1 != null) {
          n.x1 += 24;
          n.y1 += 24;
          n.x2 += 24;
          n.y2 += 24;
        }
        for (const k of ['a', 'b']) if (n[k]) n[k] = map[n[k]] || n[k];
        if (map[n.par]) n.par = map[n.par];
        return n;
      });
      els.push(...add);
      sel = new Set(add.map(e => e.id));
      commit();
    }

    /* ---- 就地改字 ---- */
    function edit(e) {
      if (e.t === 'pen') return;
      endEdit();
      setTool('select');
      const ta = document.createElement('textarea');
      ta.className = 'bd-edit';
      ta.value = e.txt || '';
      ta.rows = 1;
      ta.setAttribute('aria-label', '节点文字');
      ed = { id: e.id, ta, was: e.txt || '' };
      sel = new Set([e.id]);
      root.appendChild(ta);
      ta.addEventListener('input', () => {
        e.txt = ta.value;
        fit(e);
        if (e.par || kids(e.id).length) tidy(rootOf(e));
        paintNow();
      });
      ta.addEventListener('keydown', ev => {
        ev.stopPropagation();
        if (ev.isComposing || ev.keyCode === 229) return; // 输入法选字时的回车不算
        if (ev.key === 'Escape' || (ev.key === 'Enter' && !ev.shiftKey && e.t !== 'text')) { ev.preventDefault(); endEdit(); svg.focus(); }
        if (ev.key === 'Tab') { ev.preventDefault(); const keep = endEdit(); if (keep && NODE.has(keep.t)) grow(keep); }
      });
      ta.addEventListener('blur', () => endEdit());
      paintNow();
      ta.focus({ preventScroll: true });
      ta.select();
      reveal(e);
    }
    function placeEditor() {
      const e = by(ed.id);
      if (!e) return;
      const { ta } = ed,
        k = view.k;
      let b = bbox(e),
        left = e.t === 'text' || (e.ref && e.h > LH * 2 + PADY * 2);
      if (e.t === 'arrow') { const c = [b.x + b.w / 2, b.y + b.h / 2]; b = { x: c[0] - 70, y: c[1] - 15, w: 140, h: 30 }; }
      const px = e.t === 'text' ? 2 : e.t === 'arrow' ? 4 : PADX,
        w = b.w * (INNER[e.t] || 1),
        lines = e.t === 'arrow' ? 1 : wrap(e.txt, w - px * 2 + 1).length;
      Object.assign(ta.style, { left: view.x + (b.x + (b.w - w) / 2 + px - 1) * k + 'px', top: view.y + (b.y + (b.h - lines * LH) / 2) * k + 'px', width: (w - px * 2 + 4) * k + 'px', height: (lines * LH + 2) * k + 'px', font: `${FS * k}px/${LH * k}px ${FONT}`, textAlign: left ? 'left' : 'center' });
    }
    function endEdit() {
      if (!ed) return null;
      const { ta, id } = ed, e = by(id);
      ed = null;
      ta.remove();
      if (!e) return null;
      e.txt = e.txt.trim();
      fit(e);
      if (!e.txt && (e.t === 'text' || (e.par && !kids(id).length))) { remove([id]); commit(); return null; } // 空的就当没建
      if (e.par || kids(id).length) tidy(rootOf(e));
      commit();
      return e;
    }
    const grow = p => { const e = addChild(p); edit(e); };
    const sibling = e => { const p = by(e.par); if (p) return grow(p); if (NODE.has(e.t)) grow(e); };
    function nodeAt(x, y, over = {}) {
      const e = fit(make({ t: 'rect', x, y, ...over }));
      e.x -= e.w / 2;
      e.y -= e.h / 2;
      els.push(e);
      edit(e);
    }

    /* ---- 视野 ---- */
    const size = () => svg.getBoundingClientRect();
    const toWorld = ev => {
      const r = size();
      return [(ev.clientX - r.left - view.x) / view.k, (ev.clientY - r.top - view.y) / view.k];
    };
    function zoom(k, cx, cy) {
      const r = size();
      cx ??= r.width / 2;
      cy ??= r.height / 2;
      k = Math.max(.2, Math.min(3, k));
      view.x = cx - (cx - view.x) * k / view.k;
      view.y = cy - (cy - view.y) * k / view.k;
      view.k = k;
      paint();
    }
    function fitView() {
      const b = bounds(els), r = size();
      if (!r.width) return;
      if (!b) view = { x: r.width / 2, y: r.height / 2, k: 1 };
      else {
        const k = Math.max(.3, Math.min(1.1, (r.width - 90) / (b.w || 1), (r.height - 170) / (b.h || 1)));
        view = { k, x: r.width / 2 - (b.x + b.w / 2) * k, y: r.height / 2 - (b.y + b.h / 2) * k };
      }
      paint();
    }
    function reveal(e) { // 新节点跑出屏幕时，把画布挪过去
      const r = size(), k = view.k, b = bbox(e), l = view.x + b.x * k, t = view.y + b.y * k, R = l + b.w * k, B = t + b.h * k;
      if (R > r.width - 60) view.x -= R - r.width + 60; else if (l < 20) view.x += 20 - l;
      if (B > r.height - 110) view.y -= B - r.height + 110; else if (t < 70) view.y += 70 - t;
      paintNow();
    }

    /* ---- 指针：鼠标、触屏、手写笔共用一套 ---- */
    const ptrs = new Map();
    let lastTap = { t: 0, x: 0, y: 0 }, space = false;
    const hitId = ev => document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.('.bd-svg [data-id]')?.dataset.id;
    svg.addEventListener('pointerdown', ev => {
      if (ev.button > 1) return;
      ev.preventDefault();
      endEdit();
      svg.focus({ preventScroll: true });
      ptrs.set(ev.pointerId, [ev.clientX, ev.clientY]);
      try { svg.setPointerCapture(ev.pointerId); } catch (_) { }
      if (ptrs.size === 2) {
        if (op?.undo) op.undo();
        const [a, b] = [...ptrs.values()];
        op = { kind: 'pinch', d: Math.hypot(a[0] - b[0], a[1] - b[1]), m: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], k: view.k };
        return;
      }
      const [x, y] = toWorld(ev),
        now = Date.now(),
        dbl = now - lastTap.t < 340 && Math.hypot(ev.clientX - lastTap.x, ev.clientY - lastTap.y) < 14;
      lastTap = { t: dbl ? 0 : now, x: ev.clientX, y: ev.clientY };
      const T = ev.target, id = T.closest('[data-id]')?.dataset.id, e = id && by(id);
      if (T.closest('[data-jump]')) return onJump?.(by(T.closest('[data-jump]').dataset.jump).ref);
      const tap = fn => { op = { kind: 'tap', fn }; }; // 要弹键盘的动作等抬手再做：iOS 只认抬手
      if (T.closest('[data-plus]')) { const o = only(); return tap(() => grow(o)); }
      if (tool === 'hand' || space || ev.button === 1) { op = { kind: 'pan', sx: ev.clientX - view.x, sy: ev.clientY - view.y }; return; }
      if (tool === 'select') {
        if (T.closest('[data-h]')) { const o = only(); op = { kind: 'size', e: o, w: o.w, h: o.h, x, y }; return; }
        if (dbl) return tap(() => e ? edit(e) : nodeAt(x, y));
        if (e) {
          if (ev.shiftKey) { sel.has(id) ? sel.delete(id) : sel.add(id); return paint(); }
          if (!sel.has(id)) sel = new Set([id]);
          const ids = new Set([...sel].flatMap(subtree)); // 拖父节点，子树跟着走
          op = { kind: 'move', one: sel.size === 1 && NODE.has(e.t) ? e : null, x, y, from: els.filter(o => ids.has(o.id)).map(o => ({ o, x: o.x, y: o.y, x1: o.x1, y1: o.y1, x2: o.x2, y2: o.y2 })), moved: false };
          return paint();
        }
        if (!ev.shiftKey) sel = new Set();
        op = ev.pointerType === 'mouse' ? { kind: 'box', x, y, base: new Set(sel) } : { kind: 'pan', sx: ev.clientX - view.x, sy: ev.clientY - view.y };
        return paint();
      }
      sel = new Set();
      if (tool === 'erase') { op = { kind: 'erase' }; if (id) remove([id]); return paint(); }
      if (tool === 'text') return tap(() => { const o = fit(make({ t: 'text', x, y: y - LH / 2, fill: false })); els.push(o); edit(o); });
      let o;
      if (tool === 'pen') o = make({ t: 'pen', x: 0, y: 0, w: 1, h: 1, pts: [], fill: false });
      else if (tool === 'arrow') {
        o = make({ t: 'arrow', x1: x, y1: y, x2: x, y2: y, fill: false });
        if (e && NODE.has(e.t)) o.a = id;
      }
      else o = make({ t: tool, x, y, w: 1, h: 1 });
      els.push(o);
      op = { kind: 'new', e: o, x, y, raw: [[x, y]], undo: () => { els = els.filter(q => q !== o); } };
      paint();
    });
    svg.addEventListener('pointermove', ev => {
      if (!ptrs.has(ev.pointerId)) return;
      ptrs.set(ev.pointerId, [ev.clientX, ev.clientY]);
      if (!op) return;
      if (op.kind === 'pinch') {
        if (ptrs.size < 2) return;
        const [a, b] = [...ptrs.values()],
          m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2],
          r = size();
        view.x += m[0] - op.m[0];
        view.y += m[1] - op.m[1];
        op.m = m;
        return zoom(op.k * Math.hypot(a[0] - b[0], a[1] - b[1]) / op.d, m[0] - r.left, m[1] - r.top);
      }
      if (op.kind === 'pan') { view.x = ev.clientX - op.sx; view.y = ev.clientY - op.sy; return paint(); }
      const [x, y] = toWorld(ev), dx = x - op.x, dy = y - op.y;
      if (op.kind === 'move') {
        if (!op.moved && Math.hypot(dx, dy) * view.k < 4) return;
        op.moved = true;
        if (op.one) { // 拖一个节点压到树上另一个节点：松手就换到它下面
          const own = new Set(op.from.map(s => s.o.id)),
            h = document.elementsFromPoint(ev.clientX, ev.clientY).map(n => n.closest?.('.bd-svg [data-id]')?.dataset.id).find(id => id && !own.has(id)),
            t = by(h);
          hot = t && NODE.has(t.t) && t.id !== op.one.par && (op.one.par || t.par || kids(t.id).length) ? h : null;
        }
        for (const s of op.from) {
          s.o.x = s.x + dx;
          s.o.y = s.y + dy;
          if (s.x1 != null) {
            s.o.x1 = s.x1 + dx;
            s.o.y1 = s.y1 + dy;
            s.o.x2 = s.x2 + dx;
            s.o.y2 = s.y2 + dy;
          }
        }
      }
      if (op.kind === 'size') {
        const e = op.e;
        e.w = Math.max(40, op.w + dx);
        if (e.t === 'pen') e.h = Math.max(20, op.h + dy);
        else { e.fw = 1; e.fh = Math.max(30, op.h + dy); fit(e); }
      }
      if (op.kind === 'box') {
        op.box = { x: Math.min(x, op.x), y: Math.min(y, op.y), w: Math.abs(dx), h: Math.abs(dy) };
        const B = op.box;
        sel = new Set([...op.base, ...els.filter(e => {
          const b = bbox(e);
          return b.x >= B.x && b.y >= B.y && b.x + b.w <= B.x + B.w && b.y + b.h <= B.y + B.h;
        }).map(e => e.id)]);
      }
      if (op.kind === 'erase') { const id = hitId(ev); if (id) remove([id]); }
      if (op.kind === 'new') {
        const e = op.e;
        if (e.t === 'pen') {
          const l = op.raw.at(-1);
          if (Math.hypot(x - l[0], y - l[1]) * view.k < 3) return;
          op.raw.push([x, y]);
          const X = op.raw.map(p => p[0]),
            Y = op.raw.map(p => p[1]);
          e.x = Math.min(...X);
          e.y = Math.min(...Y);
          e.w = Math.max(1, Math.max(...X) - e.x);
          e.h = Math.max(1, Math.max(...Y) - e.y);
          e.pts = op.raw.map(p => [(p[0] - e.x) / e.w, (p[1] - e.y) / e.h]);
        }
        else if (e.t === 'arrow') {
          e.x2 = x;
          e.y2 = y;
          const id = hitId(ev),
            h = id !== e.id && id !== e.a && by(id);
          hot = h && NODE.has(h.t) ? id : null;
          if (hot) e.b = hot;
          else delete e.b;
        }
        else {
          e.x = Math.min(x, op.x);
          e.y = Math.min(y, op.y);
          e.w = Math.abs(dx);
          e.h = Math.abs(dy);
        }
      }
      paint();
    });
    function up(ev) {
      if (!ptrs.delete(ev.pointerId) || !op) return;
      const o = op;
      if (o.kind === 'pinch') { if (!ptrs.size) { op = null; onChange?.(els, view); } return; }
      const drop = by(hot);
      op = null;
      hot = null;
      if (o.kind === 'tap') return o.fn();
      if (o.kind === 'pan') { onChange?.(els, view); return paint(); }
      if (o.kind === 'move' && o.moved && drop) {
        const was = by(o.one.par) && rootOf(o.one);
        o.one.par = drop.id;
        delete o.one.free;
        tidy(rootOf(drop), true);
        if (was && was !== rootOf(drop)) tidy(was);
      }
      else if (o.kind === 'move' && o.moved) for (const s of o.from) if (s.o.par && sel.has(s.o.id)) rootOf(s.o).free = 1;
      if (o.kind === 'new') {
        const e = o.e;
        if (e.t === 'pen') {
          if (e.pts.length < 3) els = els.filter(q => q !== e);
          else e.pts = e.pts.map(p => p.map(v => Math.round(v * 1e4) / 1e4));
          return commit();
        }
        if (e.t === 'arrow') {
          const [p, q] = ends(e);
          if (Math.hypot(p[0] - q[0], p[1] - q[1]) < 12) els = els.filter(x => x !== e);
          else sel = new Set([e.id]);
          setTool('select');
          return commit();
        }
        if (e.w < 12 && e.h < 12) {
          els = els.filter(q => q !== e);
          const t = e.t;
          setTool('select');
          return nodeAt(o.x, o.y, { t });
        } // 只点了一下：放一个默认大小的
        e.fw = 1;
        e.fh = e.h;
        fit(e);
        sel = new Set([e.id]);
        setTool('select');
      }
      commit();
    }
    svg.addEventListener('pointerup', up);
    svg.addEventListener('pointercancel', up);
    svg.addEventListener('wheel', ev => {
      ev.preventDefault();
      endEdit();
      const r = size();
      if (ev.ctrlKey || ev.metaKey) zoom(view.k * Math.exp(-ev.deltaY * .01), ev.clientX - r.left, ev.clientY - r.top);
      else { view.x -= ev.shiftKey ? ev.deltaY : ev.deltaX; view.y -= ev.shiftKey ? 0 : ev.deltaY; paint(); }
    }, { passive: false });

    /* ---- 按钮和键盘 ---- */
    function setTool(t) {
      tool = t;
      if (t !== 'select') sel = new Set();
      ctxKey = '';
      paint();
    }
    const act = {
      undo: () => travel(past, future), redo: () => travel(future, past), in: () => zoom(view.k * 1.2), out: () => zoom(view.k / 1.2), fit: fitView,
      fill: () => {
        const s = [...sel].map(by).filter(e => NODE.has(e.t));
        if (!sel.size) { filled = !filled; ctxKey = ''; return paint(); }
        const v = !s.some(e => e.fill);
        s.forEach(e => e.fill = v);
        filled = v;
        commit();
      },
      edit: () => edit(only()), tidy: () => { new Set([...sel].map(id => rootOf(by(id)))).forEach(r => tidy(r, true)); commit(); },
      dup: () => dup([...sel].map(by)), del: () => { if (!sel.size) return; remove([...sel]); commit(); },
    };
    root.addEventListener('mousedown', ev => { if (ev.target.closest('.bd-ctx,.bd-tools,.bd-view')) ev.preventDefault(); });
    root.addEventListener('click', ev => {
      const b = ev.target.closest('button');
      if (!b) return;
      const d = b.dataset;
      if (d.tool) { endEdit(); setTool(d.tool); }
      else if (d.c != null) {
        pal = +d.c;
        ctxKey = '';
        if (sel.size) { sel.forEach(id => by(id).c = pal); commit(); } else paint();
      }
      else act[d.b]?.();
    });
    svg.addEventListener('keydown', ev => {
      ev.stopPropagation(); // 画图时，阅读器的快捷键不响应
      const mod = ev.ctrlKey || ev.metaKey, k = ev.key.toLowerCase(), e = only();
      const run = fn => { ev.preventDefault(); fn(); };
      if (k === ' ') { space = true; svg.dataset.tool = 'hand'; return ev.preventDefault(); }
      if (mod) {
        if (k === 'z') return run(ev.shiftKey ? act.redo : act.undo);
        if (k === 'y') return run(act.redo);
        if (k === 'd') return run(act.dup);
        if (k === 'a') return run(() => { sel = new Set(els.map(o => o.id)); paint(); });
        if (k === 'c' || k === 'x') return run(() => { clip = structuredClone([...sel].map(by)); if (k === 'x') act.del(); });
        if (k === 'v' && clip.length) return run(() => dup(clip));
        return;
      }
      if (k === 'delete' || k === 'backspace') return run(act.del);
      if (k === 'escape') return run(() => { sel = new Set(); setTool('select'); });
      if (e && k === 'tab' && NODE.has(e.t)) return run(() => grow(e));
      if (e && k === 'enter') return run(() => NODE.has(e.t) ? sibling(e) : edit(e));
      if (e && k === 'f2') return run(() => edit(e));
      if (k.startsWith('arrow') && sel.size) return run(() => {
        const s = ev.shiftKey ? 20 : 4,
          [dx, dy] = { arrowleft: [-s, 0], arrowright: [s, 0], arrowup: [0, -s], arrowdown: [0, s] }[k];
        new Set([...sel].flatMap(subtree)).forEach(id => { const o = by(id); if (o.t !== 'arrow') { o.x += dx; o.y += dy; } });
        commit();
      });
      if (k === '0') return run(fitView);
      if (k === '=' || k === '+') return run(act.in);
      if (k === '-') return run(act.out);
      const t = TOOLS.find(t => t[2].toLowerCase() === k);
      if (t) run(() => setTool(t[0]));
    });
    svg.addEventListener('keyup', ev => { if (ev.key === ' ') { space = false; svg.dataset.tool = tool; } });
    svg.addEventListener('blur', () => { space = false; });

    /* ---- 给 app.js 用 ---- */
    return {
      load(data, v) {
        endEdit();
        els = structuredClone(data || []);
        els.forEach(fit);
        snap = JSON.stringify(els);
        past = [];
        future = [];
        sel = new Set();
        cache.clear();
        ctxKey = '';
        if (v?.k) { view = { ...v }; paint(); } else { paintNow(); fitView(); }
      },
      busy: () => !!(op || ed), focus: () => svg.focus({ preventScroll: true }), end: endEdit, fitView,
      /* 把划线摆进来：选中了节点就长在它下面，否则长在「书名 → 章名」下面。已经摆过的不重复 */
      addRefs(items, book, chapter) {
        endEdit();
        const have = new Set(els.map(e => e.ref?.n).filter(Boolean)),
          add = items.filter(i => !have.has(i.ref.n));
        if (!add.length) return 0;
        let fresh = false, p = only();
        if (!p || !NODE.has(p.t)) {
          let r = els.find(e => e.root) || els.find(e => NODE.has(e.t) && !e.par && kids(e.id).length);
          if (!r) {
            fresh = true;
            r = fit(make({ t: 'rect', x: 0, y: 0, c: 0, txt: book, root: 1 }));
            const b = bounds(els);
            if (b) r.y = b.y + b.h + 80;
            els.push(r);
          }
          p = kids(r.id).find(e => e.txt === chapter) || addChild(r, { txt: chapter, fill: false });
        }
        const made = add.map(i => addChild(p, { txt: i.txt, ref: i.ref, c: i.c ?? p.c, fill: true }));
        tidy(rootOf(p));
        sel = new Set(add.length === 1 ? [p.id] : []);
        commit();
        if (add.length === 1 && !fresh && size().width > 700) reveal(made[0]); else fitView();
        return add.length;
      },
      png() { // 画成 2 倍图；颜色写死成浅色，任何地方打开都一样
        endEdit();
        const b = bounds(els);
        if (!b) return Promise.resolve(null);
        const m = 36,
          w = Math.ceil(b.w + m * 2),
          h = Math.ceil(b.h + m * 2),
          k = Math.min(2, 8000 / Math.max(w, h));
        const s = `<svg xmlns="http://www.w3.org/2000/svg" width="${w * k}" height="${h * k}" viewBox="${b.x - m} ${b.y - m} ${w} ${h}" font-family='${FONT}' font-size="${FS}" stroke-linecap="round" stroke-linejoin="round"><rect x="${b.x - m}" y="${b.y - m}" width="${w}" height="${h}" fill="#fbfbf8"/>${picture(true)}</svg>`;
        return new Promise((ok, no) => {
          const im = new Image();
          im.onload = () => {
            const c = document.createElement('canvas');
            c.width = w * k;
            c.height = h * k;
            c.getContext('2d').drawImage(im, 0, 0);
            c.toBlob(ok, 'image/png');
          };
          im.onerror = no;
          im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(s);
        });
      },
    };
  }
  return { mount };
})();
