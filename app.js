/* 知止 v0.10：读书、划线、画图、温习。没有构建步骤，改完刷新就生效。
   目录：小工具 → 存储 → 提示词 → 设置 → 调用模型 → 书房 → 阅读 → 划线 → 书签 → 侧栏笔记 → 导图 → 书友 → 温习 → 笔记页 → 设置页 → 同步 → 停一下 → 切换页面 */
{
  /* ========== 小工具 ========== */
  const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const DAY = 864e5, narrow = () => innerWidth <= 820, touch = matchMedia('(pointer:coarse)').matches;
  const typing = () => /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName);
  const wait = (fn, ms) => { // 停手 ms 毫秒后才执行；now 立刻执行；flush 只在有没执行的时候执行
    let t = 0;
    const f = (...a) => { clearTimeout(t); t = setTimeout(() => { t = 0; fn(...a); }, ms); };
    f.now = (...a) => { clearTimeout(t); t = 0; return fn(...a); };
    f.flush = () => t ? f.now() : undefined;
    return f;
  };
  function toast(t, ms = 2600, act, fn) { // act / fn：右边放一个按钮，比如「撤销」
    $('.toast')?.remove();
    const d = document.createElement('div');
    d.className = 'toast';
    d.setAttribute('role', 'status');
    d.textContent = t;
    if (act) {
      const b = document.createElement('button');
      b.textContent = act;
      b.onclick = () => { d.remove(); fn(); };
      d.append(b);
    }
    document.body.appendChild(d);
    setTimeout(() => d.remove(), ms);
  }
  const md = t => esc(t).split(/\n+/).filter(l => l.trim()).map(l => { // 模型爱用 Markdown，只认最常见的几种
    const x = l.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '$1'),
      h = x.match(/^\s*#{1,6}\s+(.*)/),
      li = x.match(/^\s*(?:[-*•]|(\d+)[.、])\s+(.*)/);
    return h ? `<p><b>${h[1]}</b></p>` : li ? `<p class="li">${li[1] ? li[1] + '. ' : '• '}${li[2]}</p>` : `<p>${x}</p>`;
  }).join('');
  function twice(b, word = '确定删除') { // 删除类按钮要点两次
    if (b.dataset.sure) return true;
    const old = b.textContent;
    b.dataset.sure = 1;
    b.textContent = word;
    setTimeout(() => { b.textContent = old; delete b.dataset.sure; }, 3000);
    return false;
  }
  async function saveFile(name, blob) { // 手机上走系统分享（存到文件、发给自己），电脑上直接下载
    const f = new File([blob], name, { type: blob.type });
    if (touch && navigator.canShare?.({ files: [f] })) {
      try { return await navigator.share({ files: [f] }); } catch (e) { if (e.name === 'AbortError') return; }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function ago(t) {
    const m = (Date.now() - t) / 6e4;
    return m < 1 ? '刚刚' : m < 60 ? Math.round(m) + ' 分钟前' : m < 1440 ? Math.round(m / 60) + ' 小时前' : Math.round(m / 1440) + ' 天前';
  }
  const dayKey = (t = Date.now()) => {
    const d = new Date(t - 4 * 36e5);
    return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
  }; // 凌晨 4 点换日

  /* ========== 存储 ==========
     库名、版本号、各个表都和 v0.8 一样，所以旧数据直接能用，新旧版本也能同时打开。
     书签、划线、想法、导图全都是 notes 表里的一条，用 type 区分；outbox 只存“删除过什么”，同步时要用。 */
  const STORES = ['books', 'content', 'notes', 'cards', 'cache', 'days', 'goals', 'digest', 'prefs', 'outbox', 'yq', 'en'];
  const SYNCED = ['books', 'notes', 'cards', 'days', 'prefs'];
  const DB = {
    db: null, mem: Object.fromEntries(STORES.map(n => [n, new Map()])),
    open() {
      return new Promise(res => {
        let r;
        try { r = indexedDB.open('peidu-reader', 3); } catch (e) { return res(); }
        r.onupgradeneeded = () => STORES.forEach(n => { if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n, { keyPath: 'id' }); });
        r.onsuccess = () => { this.db = r.result; navigator.storage?.persist?.().catch(() => { }); res(); };
        r.onerror = () => res();
      });
    },
    req(s, mode, fn) {
      return new Promise((res, rej) => {
        const t = this.db.transaction(s, mode),
          r = fn(t.objectStore(s));
        t.oncomplete = () => res(r?.result);
        t.onerror = t.onabort = () => rej(t.error);
      });
    },
    async get(s, id) { return this.db ? this.req(s, 'readonly', x => x.get(id)) : this.mem[s].get(id); },
    async all(s) { return this.db ? this.req(s, 'readonly', x => x.getAll()) : [...this.mem[s].values()]; },
    async raw(s, o) {
      if (this.db) await this.req(s, 'readwrite', x => x.put(o)); else this.mem[s].set(o.id, o);
      return o;
    }, // 不动时间戳
    async put(s, o) {
      o.u = Date.now();
      await this.raw(s, o);
      if (SYNCED.includes(s)) { Sync.soon(); Tabs.tell(s); }
      return o;
    },
    async drop(s, id) { if (this.db) await this.req(s, 'readwrite', x => x.delete(id)); else this.mem[s].delete(id); },
    async del(s, id) {
      await this.drop(s, id);
      if (SYNCED.includes(s)) {
        await this.raw('outbox', { id: s + '|' + id, store: s, rid: id, u: Date.now(), deleted: true });
        Sync.soon();
        Tabs.tell(s);
      }
    },
  };
  const Tabs = { // 同时开着几个知止标签页时，互相通知“这张表变了”
    ch: globalThis.BroadcastChannel ? new BroadcastChannel('zhizhi') : null, got: new Set(),
    tell(s) { this.ch?.postMessage(s); },
    take() {
      if (document.hidden || !this.got.size) return;
      const t = new Set(this.got);
      this.got.clear();
      if (document.body.dataset.v === 'read') t.delete('books');
      if (t.size) onRemote(t);
    },
  };
  if (Tabs.ch) Tabs.ch.onmessage = e => { Tabs.got.add(e.data); setTimeout(() => Tabs.take(), 200); };
  const cacheGet = async k => (await DB.get('cache', k))?.v, cacheSet = (k, v) => DB.raw('cache', { id: k, v });

  /* ========== 提示词 ========== */
  const BASE_RULES = `你是「书友」，一个嵌在电子书阅读器里的读书伙伴。用户正在读《{书名}》。
总原则：
1. 帮用户扫清“无效的难”（看不懂的名词、背景、结构），但绝不替用户完成“有效的难”（复述、回忆、判断）。用户写复述时，只指出遗漏和偏差，不直接给标准答案。
2. 说人话，禁止百科腔：不要用“X是指……”“X是一种……”开头，不要罗列定义。先用一句大白话把意思说透，再打一个来自中国人日常生活的比方。
3. 把概念拉回这本书：说清作者为什么在这里提它、它在论证里扛着什么。
4. 区分“作者的观点”和“学界共识或其他说法”。不确定就直说不确定，绝不编造人名、数据和引文。
5. 简短。除非用户追问，单次回答不超过200字。
6. 一律用简体中文回答，即使原文是繁体或英文。`;
  const PERSONAS = {
    friend: { name: '老友夜聊', text: '你像一个读书很多、说话有趣的老朋友，在烧烤摊上跟对方聊书。语气轻松，偶尔自嘲、抖个机灵，但不油腻，不硬凹段子。' },
    mentor: { name: '毒舌导师', text: '你是一个嘴有点毒、但真心爱学生的导师。喜欢反问，喜欢戳破想当然，逼对方自己想明白。夸奖很吝啬，一旦夸就是真心的。' },
    story: { name: '说书人', text: '你是个说书先生，擅长把概念放进一个具体的场景或历史小故事里，三两句就让人身临其境，最后一句收回到道理上。' },
    terse: { name: '惜字如金', text: '你惜字如金。一句人话，一个比方，一句“它在书里干嘛”，说完就停。' }
  };
  const TASK = {
    term: (t, ctx) => `解释「${t}」。它出现在这段话里：「${ctx}」
只输出 JSON：{"plain":"一句大白话说透它","analogy":"一个中国日常生活里的比方","inBook":"它在这本书、这段论证里扛着什么","hook":"一个让人想继续读的冷知识或追问；没有好的就给空字符串"}`,
    primer: (title, head, tail) => `用户马上要读这一章：「${title}」。下面是章首和章尾的原文片段。
【章首】${head}
【章尾】${tail}
帮用户做读前准备，不要剧透结论。只输出 JSON：
{"oneLine":"一句话：这章在跟谁吵架，或者想解决什么问题","hook":"一个能勾起好奇心、读完本章就能回答的问题","concepts":[{"term":"读懂本章需要先懂的概念","why":"一句有趣的话说明为什么要先懂它"}],"route":[{"part":"本章某一部分大概在讲什么","advice":"精读 或 略读 或 可跳过","reason":"一句理由"}]}
concepts 给 3 到 5 个，route 给 2 到 4 条。`,
    terms: (text) => `下面是书里的一节。找出普通读者最可能卡住的名词、人名、事件、术语或典故，3 到 8 个。每个都必须在原文中一字不差地出现，越短越好。
【原文】${text}
只输出 JSON：{"terms":["..."]}`,
    recap: (text, recap) => `下面是书里的一节，以及用户读完后写的一句复述。
【原文】${text}
【用户的复述】${recap}
评价这句复述。不要把正确答案直接说出来，用提示的方式点拨漏掉的东西。只输出 JSON：
{"verdict":"抓住了 或 部分抓住 或 跑偏了","hit":"一句话：他抓住了什么","miss":"一句话：用提示或反问点出漏掉或偏差的关键","question":"一个日后复习用的问题，能检验这一节的核心意思，不能用是非题","keyPoint":"这一节核心意思的简短概括（只在复习揭晓时给用户看）"}`,
    oppose: (text) => `针对下面这段论述，唱一次反调：
「${text}」
给出最有力的 2 条质疑。如果是学界真实存在的批评，说明大致是哪一派或哪位学者的看法；拿不准出处就说“一种常见的质疑”，不要编造。最后用一句话说说作者大概会怎么回应。用短段落，不要用标题。`,
    guess: (hook, guess, now) => `读这一章前，用户对这个问题的猜测是：「${guess || '（没写）'}」
问题：「${hook}」
现在读完了，他的回答是：「${now}」
对比前后，说说他的理解变了什么，还有什么值得再想一想。不超过 150 字。`};

  /* ========== 设置 ========== */
  const PROVIDERS = {
    deepseek: { n: 'DeepSeek 深度求索', type: 'openai', base: 'https://api.deepseek.com', model: 'deepseek-flash' },
    qwen: { n: '通义千问（阿里云百炼）', type: 'openai', base: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
    kimi: { n: 'Kimi（月之暗面）', type: 'openai', base: 'https://api.moonshot.cn/v1', model: '' },
    glm: { n: '智谱 GLM', type: 'openai', base: 'https://open.bigmodel.cn/api/paas/v4', model: '' },
    silicon: { n: '硅基流动 SiliconFlow', type: 'openai', base: 'https://api.siliconflow.cn/v1', model: 'deepseek-ai/DeepSeek-V3' },
    openrouter: { n: 'OpenRouter（聚合多家）', type: 'openai', base: 'https://openrouter.ai/api/v1', model: '' },
    openai: { n: 'OpenAI', type: 'openai', base: 'https://api.openai.com/v1', model: '' },
    anthropic: { n: 'Anthropic Claude', type: 'anthropic', base: 'https://api.anthropic.com', model: 'claude-sonnet-5-6' },
    ollama: { n: 'Ollama（本机模型，免 Key）', type: 'openai', base: 'http://localhost:11434/v1', model: 'qwen2.5:7b' },
    wanyou: { n: '万佑智算（聚合多家，国内直连）', type: 'openai', base: '', model: '' },
    custom: { n: '自定义（OpenAI 兼容）', type: 'openai', base: '', model: '' }
  };
  const DEF = {
    provider: 'deepseek', type: 'openai', base: PROVIDERS.deepseek.base, key: '', model: PROVIDERS.deepseek.model, persona: 'friend', personaText: {}, baseRules: BASE_RULES,
    fs: 18, lh: 1.95, paper: '', hideEn: false, indent: true, theme: '', gh: '', side: 'notes', sw: {}, mkC: 'y', mkS: ''
  };
  let S = { ...DEF };
  try { S = { ...DEF, ...JSON.parse(localStorage.getItem('peidu-settings') || '{}') }; } catch (e) { }
  if (!PROVIDERS[S.provider]) Object.assign(S, { provider: DEF.provider, type: DEF.type, base: DEF.base, model: DEF.model }); // v0.8 选过「知止服务器」的
  if (/^deepseek-(chat|reasoner)$/.test(S.model) && /api\.deepseek\.com/.test(S.base)) S.model = PROVIDERS.deepseek.model; // 这两个名字 2026-07-24 已停用
  const saveS = () => { try { localStorage.setItem('peidu-settings', JSON.stringify(S)); } catch (e) { } };
  const savePrefs = wait(async () => DB.put('prefs', { ...(await DB.get('prefs', 'main')), id: 'main', persona: S.persona, personaText: S.personaText, baseRules: S.baseRules }), 800);
  const personaText = () => S.personaText[S.persona] ?? PERSONAS[S.persona].text;
  const aiReady = () => !!(S.base && S.model && (S.key || ['ollama', 'custom'].includes(S.provider)));
  function applyLook() {
    const r = document.documentElement,
      b = document.body.classList;
    r.style.setProperty('--fs', S.fs + 'px');
    r.style.setProperty('--lh', S.lh);
    $('#v-read').dataset.paper = S.paper || '';
    b.toggle('hideEn', !!S.hideEn);
    b.toggle('noindent', S.indent === false);
    if (S.theme) r.dataset.theme = S.theme;
    else delete r.dataset.theme;
  }

  /* ========== 调用模型 ========== */
  const apiBase = () => S.base.trim().replace(/\/+$/, '') + (S.type === 'anthropic' && !/\/v1\/*$/.test(S.base) ? '/v1' : '');
  const apiHead = () => S.type === 'anthropic' ? { 'x-api-key': S.key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' } : S.key ? { Authorization: 'Bearer ' + S.key } : {};
  async function listModels() { // 各家的模型名常变，直接问它现在有哪些
    const r = await fetch(apiBase() + '/models', { headers: apiHead() });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return ((await r.json()).data || []).map(m => m.id).filter(Boolean).sort();
  }
  async function callAI(user, { onText, max = 900, history = [], system } = {}) {
    if (!aiReady()) throw new Error('NOCFG');
    system ??= S.baseRules.replaceAll('{书名}', cur.meta?.title || '一本书') + '\n\n【你的人设】' + personaText();
    const claude = S.type === 'anthropic', msgs = [...history, { role: 'user', content: user }], deepseek = /api\.deepseek\.com/.test(S.base);
    // 会“先思考”的模型，思考也占额度：DeepSeek 直接关掉，别家把额度放宽，免得想完了没地方写答案
    const must = claude ? { model: S.model, stream: true, max_tokens: max * 4, system, messages: msgs } : { model: S.model, stream: true, messages: [{ role: 'system', content: system }, ...msgs] };
    const nice = claude ? {} : deepseek ? { max_tokens: max * 2, thinking: { type: 'disabled' } } : { max_tokens: max * 4, temperature: .7 };
    const send = async body => {
      try {
        return await fetch(apiBase() + (claude ? '/messages' : '/chat/completions'), { method: 'POST', headers: { 'Content-Type': 'application/json', ...apiHead() }, body: JSON.stringify(body) });
      } catch (e) { throw new Error('NET'); }
    };
    let r = await send({ ...must, ...nice });
    if (r.status === 400 && !claude) r = await send(must); // 有的模型不认这些可选参数，去掉再试一次
    if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + (await r.text().catch(() => '')).slice(0, 240));
    const done = t => { if (!t.trim()) throw new Error('EMPTY'); return t; };
    if (!(r.headers.get('content-type') || '').includes('event-stream')) {
      const j = await r.json(),
        t = claude ? (j.content || []).map(c => c.text || '').join('') : j.choices?.[0]?.message?.content || '';
      onText?.(t);
      return done(t);
    }
    const rd = r.body.getReader(), dec = new TextDecoder();
    let buf = '', out = '';
    for (; ;) {
      const { done: end, value } = await rd.read();
      if (end) return done(out);
      buf += dec.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop();
      for (const l of lines) {
        const d = l.trim().replace(/^data:\s*/, '');
        if (d === l.trim() || d === '[DONE]') continue;
        try {
          const j = JSON.parse(d),
            t = claude ? j.delta?.text : j.choices?.[0]?.delta?.content;
          if (t) { out += t; onText?.(out); }
        } catch (e) { }
      }
    }
  }
  function parseJSON(t) {
    const a = t.indexOf('{'),
      b = t.lastIndexOf('}');
    if (a < 0 || b < a) throw new Error('BADJSON');
    try { return JSON.parse(t.slice(a, b + 1)); } catch (e) { throw new Error('BADJSON'); }
  }
  async function aiJSON(prompt, max) {
    try { return parseJSON(await callAI(prompt, { max })); } catch (e) {
      if (e.message !== 'BADJSON') throw e;
      return parseJSON(await callAI(prompt + '\n\n注意：只输出一个合法 JSON 对象，不要任何其他文字。', { max }));
    }
  }
  function errText(e) {
    const m = String(e.message || e);
    return m === 'EMPTY' ? '模型没有给出回答。再点一次，或换一个模型。' : /^HTTP 40[04].*model/i.test(m) ? '这家没有这个模型名。去「设置」点「看看有哪些模型」，换一个。' : m === 'NOCFG' ? '还没配置模型。去「设置」里选一家服务商，填上 Key。' : m === 'NET' ? '连不上模型接口。检查网络和接口地址；也可能是这家服务商不允许网页直接调用，换一家试试。'
      : m === 'BADJSON' ? '模型返回的格式乱了，再点一次，或换个更强的模型。' : /^HTTP 40[13]/.test(m) ? 'Key 不对，或者没有权限：' + m : '出错了：' + m;
  }

  /* ========== 书房 ========== */
  const CLOTH = ['#2f4a3a', '#7a2e2e', '#22385e', '#5b4636', '#3d3d5c', '#6b5a2a', '#2b5656', '#4a2f4a', '#33363b'];
  const cleanTitle = t => String(t || '').replace(/[【\[（(].*?[】\]）)]/g, '').trim() || String(t || '');
  const bookPct = b => Math.min(100, b.pos?.pct ?? Math.round(((b.pos?.ch || 0) + (b.pos?.f || 0)) / Math.max(1, b.chCount) * 100));
  function coverHTML(b, pct) {
    const h = [...(b.title || '')].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
    return (b.cover ? `<img src="${esc(b.cover)}" alt="">` : `<div class="gen" style="--cloth:${CLOTH[h % CLOTH.length]}"><b>${esc(cleanTitle(b.title).slice(0, 24))}</b><small>${esc((b.author || '').slice(0, 16))}</small></div>`) + (pct != null ? `<span class="pct">${pct}%</span>` : '');
  }
  let oldSeed = Math.floor(Math.random() * 1e4), coverFor = null;
  async function renderLib() {
    const all = await DB.all('books'),
      have = new Set(DB.db ? await DB.req('content', 'readonly', x => x.getAllKeys()) : DB.mem.content.keys()),
      by = $('#sortSel').value;
    const books = all.sort(by === 'title' ? (a, b) => cleanTitle(a.title).localeCompare(cleanTitle(b.title), 'zh') : by === 'add' ? (a, b) => b.addedAt - a.addedAt : (a, b) => (b.lastRead || b.addedAt) - (a.lastRead || a.addedAt));
    const last = [...all].filter(b => b.lastRead).sort((a, b) => b.lastRead - a.lastRead)[0];
    $('#hero').innerHTML = last ? `<div class="hero"><button class="cover" data-open="${last.id}" aria-label="接着读">${coverHTML(last)}</button><div><div class="sm mut">《${esc(cleanTitle(last.title))}》${last.pos?.t ? '　' + esc(last.pos.t) : ''}</div>
    <div class="at">${esc(last.pos?.q || cleanTitle(last.title))}</div><div class="row"><button class="pri" data-open="${last.id}">从这里接着读</button><span class="sm mut">读到 ${bookPct(last)}%，${ago(last.lastRead)}</span></div></div></div>`
      : all.length ? '' : `<div class="empty"><h1>先放一本想读的书</h1><p class="mut">EPUB、PDF、TXT 都行。拖进这个页面，或者</p><button class="pri" data-add>选择文件</button><p class="sm mut" style="margin-top:22px">用过旧版？到「设置」里导入备份，书和笔记都会回来。</p></div>`;
    $('#shelfBox').hidden = !all.length;
    $('#shelf').innerHTML = books.map(b => `<div class="tile ${have.has(b.id) || Sync.on() ? '' : 'gone'}"><button class="cover" data-open="${b.id}" title="${esc(b.title)}">${coverHTML(b, b.lastRead ? bookPct(b) : null)}</button><button class="more" data-menu aria-label="更多">⋯</button><div class="tt">${esc(cleanTitle(b.title))}</div><div class="ts">${esc(b.author || '')}</div>
    <div class="menu"><button data-cover="${b.id}">换封面</button>${b.cover ? `<button data-uncover="${b.id}">用默认封面</button>` : ''}<button data-del="${b.id}">删除</button></div></div>`).join('') + `<div class="tile add"><button class="cover" data-add><b>+</b><span class="sm">导入书籍</span></button></div>`;
    const ds = await DB.all('days'),
      mon = new Date();
    mon.setDate(mon.getDate() - ((mon.getDay() + 6) % 7));
    const t = dayMs(ds.find(d => d.id === dayKey())),
      w = ds.filter(d => d.id >= dayKey(mon.setHours(12))).reduce((a, d) => a + dayMs(d), 0);
    const wk = k => ds.filter(d => d.id >= dayKey(mon)).reduce((a, d) => a + (d[k] || 0), 0), stops = wk('stop');
    $('#todayTxt').textContent = `今天读了 ${Math.round(t / 6e4)} 分钟，这周 ${(w / 36e5).toFixed(1)} 小时` + (stops ? `。这周想开 B 站 ${stops} 次，${wk('stopRead')} 次改成了读书` : '');
    renderWarn(all);
    renderOld();
  }
  async function renderWarn(books) { // 只在真有风险时说一句，一次只说一件
    const notes = (await DB.all('notes')).filter(shown),
      since = +localStorage.getItem('zz-bk') || Math.min(...notes.map(n => n.created), Date.now()),
      stale = books.filter(b => !b.ver).length;
    const [t, btn] = !DB.db ? ['这个浏览器不让存数据（可能是隐私窗口），关掉页面书会丢。'] : Sync.bad ? [`同步没成功：${Sync.msg}。`, '<button class="link" data-warn="set">去看看</button>']
      : !Sync.on() && notes.length >= 10 && Date.now() - since > 14 * DAY ? [`${notes.length} 条笔记只存在这台设备上，已经两周没备份了。`, '<button class="link" data-warn="bk">现在导出</button>']
        : stale && !S.hideStale ? [`有 ${stale} 本书是用旧版导入的，可能缺插图，少数还会缺正文。把原来的文件再拖进来一次就能补齐，笔记会自动接上。`, '<button class="link" data-warn="ok">知道了</button>'] : ['', ''];
    $('#warn').innerHTML = t ? `<div class="warn">${esc(t)} ${btn || ''}</div>` : '';
  }
  $('#warn').onclick = e => {
    const k = e.target.dataset.warn;
    if (k === 'set') show('set');
    if (k === 'bk') $('#exportBk').click();
    if (k === 'ok') { S.hideStale = 1; saveS(); }
    if (k) $('#warn').innerHTML = '';
  };
  async function renderOld() { // 随手翻一句以前划过的
    const p = (await DB.all('notes')).filter(n => n.type === 'highlight' && n.quote?.length > 7), n = p[oldSeed % p.length];
    $('#old').innerHTML = n ? `<div class="old"><q>${esc(n.quote.slice(0, 160))}</q><span class="sm mut">你划过的，《${esc(n.bookTitle)}》</span><span class="row"><button class="link sm" data-go="${esc(n.id)}">回到原文</button>${p.length > 1 ? '<button class="link sm" data-next>换一句</button>' : ''}</span></div>` : '';
  }
  $('#v-lib').addEventListener('click', async e => {
    const t = e.target.closest('button');
    if (!t) return;
    const d = t.dataset;
    if (d.add != null) return $('#fileIn').click();
    if (d.open) return openBook(d.open);
    if (d.next != null) { oldSeed++; return renderOld(); }
    if (d.go) return goNote(await DB.get('notes', d.go));
    if (d.menu != null) {
      const m = t.closest('.tile'),
        on = m.classList.contains('m');
      $$('.tile.m').forEach(x => x.classList.remove('m'));
      return m.classList.toggle('m', !on);
    }
    if (d.cover) { coverFor = d.cover; return $('#coverIn').click(); }
    if (d.uncover) {
      const b = await DB.get('books', d.uncover);
      b.cover = null;
      await DB.put('books', b);
      return renderLib();
    }
    if (d.del && twice(t)) {
      await DB.del('books', d.del);
      await DB.drop('content', d.del);
      if (cur.meta?.id === d.del) cur.meta = null;
      renderLib();
      toast('书删掉了，笔记和复习卡还在');
    }
  });
  $('#coverIn').onchange = async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    const c = await Parse.thumb(f);
    if (!c) return toast('这张图片用不了，换一张');
    const b = await DB.get('books', coverFor);
    b.cover = c;
    await DB.put('books', b);
    renderLib();
  };
  $('#sortSel').onchange = renderLib;
  $('#fileIn').onchange = e => { importFiles([...e.target.files]); e.target.value = ''; };
  {
    const v = $('#v-lib');
    let n = 0;
    const over = on => v.classList.toggle('over', on);
    v.addEventListener('dragenter', e => { e.preventDefault(); n++; over(true); });
    v.addEventListener('dragover', e => e.preventDefault());
    v.addEventListener('dragleave', () => { if (--n <= 0) { n = 0; over(false); } });
    v.addEventListener('drop', e => {
      e.preventDefault();
      n = 0;
      over(false);
      importFiles([...e.dataTransfer.files]);
    });
  }
  const verOf = c => c.chapters.reduce((a, x) => a + x.paras.join('').length, 0) + '-' + c.chapters.reduce((a, x) => a + (x.figs?.length || 0), 0); // 正文的指纹：字数和图数
  function tidyBook(content) { // 正文第一段和章名重复时去掉。段落号从这之后算起
    for (const c of content.chapters) if (c.paras.length > 1 && c.paras[0].replace(/\s/g, '') === c.title.replace(/\s/g, '')) { c.paras.shift(); c.figs?.forEach(f => f.at = Math.max(0, f.at - 1)); }
    return content;
  }
  async function rebind(old, content, notes) { // 正文变了：按文字内容，给每条笔记找新的段落号
    const was = await DB.get('content', old.id), A = was && tidyBook(was).chapters, B = tidyBook(structuredClone(content)).chapters;
    const find = (ch, p, text) => {
      if (!text) return null;
      for (const i of [ch, ...B.keys()]) {
        const hit = [...(B[i]?.paras.keys() || [])].filter(k => B[i].paras[k].includes(text)).sort((a, b) => Math.abs(a - p) - Math.abs(b - p));
        if (hit.length) return { ch: i, p: hit[0], chTitle: B[i].title };
      }
      return null;
    };
    const cum = [];
    let n = 0;
    for (const c of B) cum.push(c.paras.map(p => { const a = n; n += p.length; return a; }));
    const move = (o, text) => {
      const at = find(o.ch, o.p ?? 0, text);
      if (at) Object.assign(o, at, { pct: Math.round(cum[at.ch][at.p] / n * 100) });
      return at;
    };
    for (const x of notes) {
      if (x.type === 'highlight') {
        const L = x.quote.split('\n'),
          at = move(x, L[0]);
        if (!at) continue;
        x.s = B[at.ch].paras[at.p].indexOf(L[0]);
        const z = L.length > 1 ? find(at.ch, at.p + L.length - 1, L.at(-1)) : at;
        x.p2 = z?.ch === at.ch ? z.p : at.p;
        x.e = x.p2 === at.p ? x.s + L[0].length : L.at(-1).length;
        if (x.p2 === at.p) x.quote = L[0];
      }
      else if (x.p != null) { if (!move(x, x.type === 'bookmark' ? x.quote : A?.[x.ch]?.paras[x.p]?.slice(0, 60))) continue; }
      if (x.type !== 'board') await DB.put('notes', x);
    }
    const by = Object.fromEntries(notes.map(x => [x.id, x]));
    for (const x of notes) if (x.type === 'board') {
      for (const e of x.els || []) if (by[e.ref?.n]) Object.assign(e.ref, { ch: by[e.ref.n].ch, p: by[e.ref.n].p });
      await DB.put('notes', x);
    }
    const pos = { ...old.pos };
    if (pos.p != null) move(pos, pos.q?.split('\n')[0].slice(0, 60));
    return pos;
  }
  async function importFiles(files) {
    const msg = $('#importMsg'), prog = $('#importProg');
    prog.hidden = false;
    let ok = 0;
    for (const f of files) {
      msg.textContent = `正在解析《${f.name.slice(0, 40)}》…`;
      try {
        const b = await Parse.file(f, x => prog.firstChild.style.width = Math.round(x * 100) + '%'),
          chars = b.chapters.reduce((a, c) => a + c.paras.join('').length, 0);
        if (chars < 200) throw new Error('没解析出文字，可能是扫描版');
        // 同一本书再导入一次（换设备、恢复备份、旧版缺图缺字），接回原来的笔记和进度
        const books = await DB.all('books'),
          notes = await DB.all('notes'),
          old = books.find(x => x.chars === chars) || books.find(x => b.author && x.author === b.author && x.title === b.title),
          id = old?.id || notes.find(n => n.bookId && n.bookTitle === cleanTitle(b.title) && !books.some(x => x.id === n.bookId))?.bookId || uid(),
          content = { id, chapters: b.chapters, img: b.img };
        const pos = old && old.chars !== chars ? await rebind(old, content, notes.filter(n => n.bookId === id)) : old?.pos;
        await DB.raw('content', content);
        await DB.put('books', { addedAt: Date.now(), ...old, id, pos: pos || { ch: 0 }, cover: old?.cover ?? b.cover ?? null, title: b.title, author: b.author, chCount: b.chapters.length, chars, ver: verOf(content) });
        if (cur.meta?.id === id) cur.meta = null;
        ok++;
      }
      catch (e) { console.error(e); toast(`《${f.name.slice(0, 30)}》没导入成功：${e.message}`, 6000); }
    }
    prog.hidden = true;
    msg.textContent = '';
    if (ok) toast(ok === 1 ? '放上书架了' : `${ok} 本书放上书架了`);
    renderLib();
  }

  /* ========== 阅读 ========== */
  const cur = { meta: null, content: null, ch: 0, secs: [], notes: [], terms: {}, primer: null, hist: [] };
  const RD = $('#reader').classList, BAR = 52, chap = () => cur.content.chapters[cur.ch];
  const isEn = p => { const l = (p.match(/[A-Za-z]/g) || []).length; return l > 12 && l / p.length > .45; };
  function splitSecs(paras) {
    const out = [];
    let s = [],
      n = 0;
    paras.forEach((p, i) => { s.push(i); n += p.length; if (n >= 1600) { out.push(s); s = []; n = 0; } });
    if (s.length) {
      if (out.length && n < 400) out.at(-1).push(...s);
      else out.push(s);
    }
    return out;
  }
  const pctAt = (ch, p = 0) => cur.cum ? Math.round(cur.cum[ch][Math.min(p, cur.cum[ch].length - 1)] / cur.total * 100) : null;
  async function openBook(id, at) { // at: { ch, p, flash }，不给就接着上次读
    const meta = await DB.get('books', id);
    let content = await DB.get('content', id);
    if (!meta) return toast('这本书已经删掉了');
    if ((!content || (meta.ver && verOf(content) !== meta.ver)) && Sync.on()) {
      toast('正在取这本书的正文…', 20000);
      try { const c = await Sync.book(id); if (c) { content = c; await DB.raw('content', c); } } catch (e) { console.warn(e); }
      $('.toast')?.remove();
    }
    if (!content) return toast('这台设备上没有这本书的正文。重新导入同一个文件，笔记和进度会自动接上', 5000);
    tidyBook(content);
    if (stopped) { stopped = false; bump(d => d.stopRead = (d.stopRead || 0) + 1); $('#stop').innerHTML = ''; }
    let n = 0;
    cur.cum = content.chapters.map(c => c.paras.map(p => { const a = n; n += p.length; return a; }).concat(n));
    cur.total = Math.max(1, n);
    Object.assign(cur, { meta, content, notes: (await DB.all('notes')).filter(x => x.bookId === id), board: null, hist: [] });
    $('#palBox').innerHTML = PAL_TIP;
    $('#bookTitle').textContent = cleanTitle(meta.title);
    RD.remove('wt', 'full');
    pill();
    show('read');
    if (S.side && innerWidth > 1180) side(S.side);
    else side(null);
    if (!at && !meta.lastRead) {
      const k = content.chapters.findIndex(c => /序|前言|导言|导读|引言|第一|^\s*[1１]\s|chapter\s*1\b|preface|introduction/i.test(c.title));
      at = { ch: Math.max(0, k) };
    }
    await openCh((at || meta.pos)?.ch || 0, at || meta.pos);
  }
  async function openCh(i, at = {}) {
    cur.ch = i = Math.max(0, Math.min(cur.content.chapters.length - 1, i));
    cur.secs = splitSecs(chap().paras);
    cur.hist = [];
    cur.terms = {};
    closeMk();
    for (let s = 0; s < cur.secs.length; s++) { const t = await cacheGet(`terms:${cur.meta.id}:${i}:${s}`); if (t) cur.terms[s] = t; }
    cur.primer = await cacheGet(`primer:${cur.meta.id}:${i}`);
    indexMarks();
    renderPage();
    renderToc();
    renderSide();
    goto(at);
    onScroll.now();
  }
  function goto({ p, o = 0, f, flash } = {}) {
    const el = p != null && paraEl(p); // 位置存成“第几段”，换字号、换设备、开关侧栏都不会跑
    if (el) {
      const r = el.getBoundingClientRect();
      scrollTo(0, scrollY + r.top + r.height * o - (flash ? innerHeight * .28 : BAR + 14));
      if (flash) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
    }
    else scrollTo(0, f ? f * (document.documentElement.scrollHeight - innerHeight) : 0);
  }
  const paraEl = p => $(`#page p[data-p="${p}"]`);
  function topPara() {
    let t = null;
    for (const p of $$('#page p[data-p]')) {
      const r = p.getBoundingClientRect();
      if (!r.height) continue;
      t = p;
      if (r.bottom > BAR + 20) break;
    }
    return t;
  }
  function keep(fn) {
    const p = topPara(),
      y = p?.getBoundingClientRect().top;
    fn();
    if (p?.isConnected) scrollBy(0, p.getBoundingClientRect().top - y);
  } // 版面变了，正在读的那一行不动

  function termAt(s) {
    const used = new Set(),
      out = {};
    for (const pi of cur.secs[s]) for (const t of cur.terms[s] || []) {
      if (used.has(t)) continue;
      const i = chap().paras[pi].indexOf(t);
      if (i >= 0) { used.add(t); (out[pi] ||= []).push({ s: i, e: i + t.length, t }); }
    }
    return out;
  }
  function paraHTML(pi, terms = []) {
    const text = chap().paras[pi],
      hs = cur.marks[pi] || [],
      M = [...hs, ...terms.filter(t => !hs.some(h => t.s < h.e && t.e > h.s))].sort((a, b) => a.s - b.s);
    let o = '',
      p = 0;
    for (const m of M) {
      if (m.s < p) continue;
      o += esc(text.slice(p, m.s)) + (m.n ? `<span class="hl ${m.n.color || 'g'} ${m.n.style || ''} ${m.last && m.n.text ? 'note' : ''}" data-hl="${esc(m.n.id)}">` : `<span class="term" data-term="${esc(m.t)}">`) + esc(text.slice(m.s, m.e)) + '</span>';
      p = m.e;
    }
    return o + esc(text.slice(p));
  }
  const paraCls = pi => {
    const t = chap().paras[pi];
    return / \| /.test(t) ? 'cells' : isEn(t) ? 'en' : pi > 0 && t.length <= 28 && !/[。！？；，、,.!?;:：”」』）)]$/.test(t) ? 'sub' : '';
  };
  const figHTML = pi => { // 放在第 pi 段前面的插图；最后一段后面的图，pi 传段落总数
    return (chap().figs || []).filter(f => f.at === pi && cur.content.img?.[f.src]).map(f => `<figure><img src="${cur.content.img[f.src]}" width="${f.w}" height="${f.h}" loading="lazy" alt="插图"></figure>`).join('');
  };
  function secHTML(s) {
    const ts = termAt(s), rc = cur.notes.find(n => n.type === 'recap' && n.ch === cur.ch && n.sec === s), ai = aiReady();
    return `<div class="sec" data-s="${s}">${cur.secs[s].map(pi => figHTML(pi) + `<p data-p="${pi}" class="${paraCls(pi)}">${paraHTML(pi, ts[pi])}</p>`).join('')}${s === cur.secs.length - 1 ? figHTML(chap().paras.length) : ''}
  <div class="secbar"><span>第 ${s + 1} 节，共 ${cur.secs.length} 节</span><span class="grow"></span>${ai ? `<button data-act="terms" data-s="${s}">标难词</button><button data-act="opp" data-s="${s}">听反方说</button>` : ''}<button data-act="recapOpen" data-s="${s}">${rc ? '复述过了' : '用一句话复述'}</button></div>
  <div id="rc-${s}" ${rc ? '' : 'hidden'}>${rc ? recapHTML(rc) : ''}</div></div>`;
  }
  function recapHTML(n) {
    const a = n.ai || {},
      c = /跑偏/.test(a.verdict) ? 'v-bad' : /部分/.test(a.verdict) ? 'v-mid' : 'v-ok';
    return `<div class="box"><div class="sm mut">你的复述</div><div style="font-family:var(--serif)">${esc(n.text)}</div>${a.verdict ? `<div style="margin-top:8px"><span class="verdict ${c}">${esc(a.verdict)}</span>${esc(a.hit || '')}</div><div style="margin-top:6px">${esc(a.miss || '')}</div>` : ''}</div>`;
  }
  function renderPage() {
    const pr = cur.primer, guess = cur.notes.find(n => n.type === 'guess' && n.ch === cur.ch);
    $('#page').innerHTML = `<h1>${esc(chap().title)}</h1>` + (pr ? primerHTML(pr, guess) : aiReady() ? '<div class="box q row"><span class="grow">读之前花一分钟：这章在争什么，要先懂哪些词。</span><button data-act="primer">准备一下</button></div>' : '') + cur.secs.map((_, s) => secHTML(s)).join('')
      + (pr?.hook ? `<div class="box q"><h3>回到开头的问题：${esc(pr.hook)}</h3>${guess ? `<div class="sm" style="margin:6px 0">读之前你猜：${esc(guess.text)}</div>` : ''}<textarea id="guessNow" rows="2" placeholder="读完了，现在你怎么回答？"></textarea><button data-act="guessCheck" style="margin-top:6px">对照一下</button><div id="guessOut" style="margin-top:8px"></div></div>` : '');
    paintBm();
    $('#prevCh').disabled = cur.ch === 0;
    $('#nextCh').disabled = cur.ch === cur.content.chapters.length - 1;
  }
  function primerHTML(p, guess) {
    return `<div class="box q"><div style="font:17px/1.7 var(--serif);margin-bottom:10px">${esc(p.oneLine || '')}</div><h3>先猜一猜：${esc(p.hook || '')}</h3>${guess ? `<div class="sm">你猜：${esc(guess.text)}</div>` : '<div class="row" style="flex-wrap:nowrap"><input id="guessIn" placeholder="随便猜，猜错才有意思"><button data-act="saveGuess">记下</button></div>'}
  <div class="sm mut" style="margin-top:12px">先懂这几个词（点一下让书友解释）</div>${(p.concepts || []).map(c => `<div class="sm"><button class="link" data-term="${esc(c.term)}">${esc(c.term)}</button>：${esc(c.why)}</div>`).join('')}
  ${(p.route || []).length ? '<div class="sm mut" style="margin-top:12px">怎么读</div>' : ''}${(p.route || []).map(r => `<div class="sm" style="margin:3px 0"><span class="verdict ${/精读/.test(r.advice) ? 'v-ok' : /跳过/.test(r.advice) ? 'v-bad' : 'v-mid'}">${esc(r.advice)}</span>${esc(r.part)}，${esc(r.reason)}</div>`).join('')}</div>`;
  }
  const secText = s => cur.secs[s].map(pi => chap().paras[pi]).filter(p => !(S.hideEn && isEn(p))).join('\n').slice(0, 3200);
  const curSec = () => +(topPara()?.closest('.sec').dataset.s || 0);
  const redrawSec = s => keep(() => { const el = $(`.sec[data-s="${s}"]`); if (el) { el.outerHTML = secHTML(s); paintBm(); } });

  $('#page').addEventListener('click', async e => {
    if (e.target.matches('figure img')) {
      const d = document.createElement('dialog');
      d.className = 'zoom';
      d.append(e.target.cloneNode());
      d.onclick = () => d.close();
      d.onclose = () => d.remove();
      document.body.append(d);
      return d.showModal();
    }
    const h = e.target.closest('[data-hl]');
    if (h && getSelection().isCollapsed) {
      e.stopPropagation();
      return openMk({ n: cur.notes.find(n => n.id === h.dataset.hl) }, h.getClientRects()[0]);
    }
    const t = e.target.closest('[data-act],[data-term]');
    if (!t) {
      if (narrow() && getSelection().isCollapsed && !e.target.closest('.box,.secbar')) document.body.classList.toggle('quiet');
      return;
    }
    const a = t.dataset.act,
      s = +t.dataset.s,
      busy = w => {
        const o = t.textContent;
        t.disabled = true;
        t.textContent = w;
        return () => { t.disabled = false; t.textContent = o; };
      };
    if (t.dataset.term) {
      const w = t.dataset.term,
        p = chap().paras.find(x => x.includes(w)) || '',
        i = p.indexOf(w);
      return explain(w, p.slice(Math.max(0, i - 120), i + w.length + 120));
    }
    if (a === 'primer') {
      const undo = busy('书友在翻这一章…');
      try {
        const all = chap().paras.join('\n');
        cur.primer = await aiJSON(TASK.primer(chap().title, all.slice(0, 2600), all.slice(-700)), 1100);
        await cacheSet(`primer:${cur.meta.id}:${cur.ch}`, cur.primer);
        keep(renderPage);
      } catch (x) { undo(); toast(errText(x), 6000); }
    }
    if (a === 'saveGuess') {
      const v = $('#guessIn').value.trim();
      if (!v) return;
      await addNote({ type: 'guess', text: v, quote: cur.primer?.hook, p: 0 });
      keep(renderPage);
    }
    if (a === 'terms') {
      const undo = busy('正在找…');
      try {
        const j = await aiJSON(TASK.terms(secText(s)), 400),
          txt = secText(s);
        cur.terms[s] = (j.terms || []).filter(x => x && txt.includes(x)).slice(0, 8);
        await cacheSet(`terms:${cur.meta.id}:${cur.ch}:${s}`, cur.terms[s]);
        redrawSec(s);
        toast(cur.terms[s].length ? `标出了 ${cur.terms[s].length} 个词，点虚线看解释` : '这一节没什么难词');
      } catch (x) { undo(); toast(errText(x), 6000); }
    }
    if (a === 'opp') oppose(secText(s).slice(0, 1500), `第 ${s + 1} 节`);
    if (a === 'recapOpen') {
      const b = $('#rc-' + s);
      b.hidden = false;
      if (!b.querySelector('textarea')) b.insertAdjacentHTML('beforeend', `<div class="box"><textarea rows="2" placeholder="不看原文，用自己的话说：这一节在讲什么？"></textarea><div class="err"></div><button data-act="recapGo" data-s="${s}">${aiReady() ? '给书友看看' : '记下，明天考我'}</button></div>`);
      b.querySelector('textarea').focus();
    }
    if (a === 'recapGo') {
      const b = $('#rc-' + s),
        v = b.querySelector('textarea').value.trim(),
        er = b.querySelector('.err');
      if (v.length < 6) { er.textContent = '至少写一句完整的话'; return; }
      const undo = busy('书友在看…');
      let j = null;
      if (aiReady()) try { j = await aiJSON(TASK.recap(secText(s), v), 700); } catch (x) { undo(); er.textContent = errText(x); return; }
      await addNote({ type: 'recap', sec: s, p: cur.secs[s][0], text: v, ai: j });
      await DB.put('cards', { id: uid(), bookId: cur.meta.id, bookTitle: cleanTitle(cur.meta.title), ch: cur.ch, p: cur.secs[s][0], sec: s, chTitle: chap().title, q: j?.question || `不看书，讲讲「${chap().title}」第 ${s + 1} 节说了什么。`, key: j?.keyPoint || '', recap: v, lvl: 0, due: Date.now() + DAY, created: Date.now() });
      updateDue();
      redrawSec(s);
      toast('记下了，明天在「温习」里再问你一次');
    }
    if (a === 'guessCheck') {
      const v = $('#guessNow').value.trim(),
        o = $('#guessOut');
      if (!v) return $('#guessNow').focus();
      o.innerHTML = '<span class="dots">书友在对照</span>';
      const g = cur.notes.find(n => n.type === 'guess' && n.ch === cur.ch);
      try {
        const r = await callAI(TASK.guess(cur.primer.hook, g?.text, v), { onText: x => o.innerHTML = md(x), max: 500 });
        await addNote({ type: 'recap', sec: -1, p: chap().paras.length - 1, text: '读完后的回答：' + v, ai: { hit: r } });
      } catch (x) { o.textContent = errText(x); }
    }
  });

  /* 进度 */
  let lastY = 0;
  const savePos = wait(async () => { // 只写位置，不整条覆盖：书目可能刚被别的设备更新过，或者删掉了
    const m = cur.meta, b = m && await DB.get('books', m.id);
    if (b) await DB.put('books', Object.assign(b, { pos: m.pos, lastRead: m.lastRead }));
  }, 800);
  const onScroll = wait(() => {
    if (document.body.dataset.v !== 'read' || !cur.meta) return;
    const el = topPara();
    if (!el) return;
    const p = +el.dataset.p,
      r = el.getBoundingClientRect(),
      end = scrollY + innerHeight >= document.documentElement.scrollHeight - 4;
    const pct = end && cur.ch === cur.content.chapters.length - 1 ? 100 : pctAt(cur.ch, p);
    $('#rprog').style.width = pct + '%';
    $('#pctTxt').textContent = pct + '%';
    const was = cur.meta.pos, fresh = !cur.meta.lastRead;
    cur.meta.pos = { ch: cur.ch, p, o: Math.max(0, Math.min(.95, (BAR + 14 - r.top) / r.height)), pct, t: chap().title, q: chap().paras.slice(p, p + 3).join('\n').slice(0, 130) };
    if (fresh || was?.ch !== cur.ch || was?.p !== p) { cur.meta.lastRead = Date.now(); savePos(); } // 只是打开、没翻动，不算读过，免得盖掉手机上更新的进度
    $('#bmBtn').classList.toggle('has', !!bmHere());
  }, 120);
  addEventListener('scroll', () => {
    if (document.body.dataset.v !== 'read') return;
    if (narrow() && Math.abs(scrollY - lastY) > 14) { document.body.classList.toggle('quiet', scrollY > lastY && scrollY > 120); lastY = scrollY; }
    onScroll();
  }, { passive: true });
  $('#prevCh').onclick = () => openCh(cur.ch - 1);
  $('#nextCh').onclick = () => openCh(cur.ch + 1);
  $('#backLib').onclick = () => history.state?.read ? history.back() : show('lib');
  addEventListener('keydown', e => {
    if (e.key === 'Escape') { closeMk(); $('#aaPop').hidden = true; }
    if (document.body.dataset.v !== 'read' || typing() || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'ArrowLeft') openCh(cur.ch - 1);
    if (e.key === 'ArrowRight') openCh(cur.ch + 1);
    if (e.key.toLowerCase() === 'b') $('#bmBtn').click();
  });
  function pill(text, fn) {
    const b = $('#pill');
    b.hidden = !text;
    b.textContent = text || '';
    b.onclick = () => { b.hidden = true; fn(); };
  }
  async function goNote(n) {
    if (!n) return; // 从笔记、书签、导图跳回原文，并留一个“回去”的按钮
    if (cur.meta?.id !== n.bookId || document.body.dataset.v !== 'read') {
      await openBook(n.bookId, { ch: n.ch, p: n.p ?? 0, flash: 1 });
      if (cur.meta?.id !== n.bookId) return;
    }
    else {
      const back = cur.meta.pos && { ...cur.meta.pos },
        at = { p: rangeOf(n)?.p ?? n.p ?? 0, flash: 1 };
      if (n.ch !== cur.ch) await openCh(n.ch, at);
      else goto(at);
      if (narrow()) side(null);
      if (back) pill('回到刚才读的地方', () => back.ch === cur.ch ? goto(back) : openCh(back.ch, back));
    }
    if (n.type === 'board') { side('map'); openBoard(n.id); }
  }
  /* 阅读时长：按设备分开记，同步时相加，不会互相覆盖 */
  const DEV = localStorage.getItem('zz-dev') || (() => { const d = uid().slice(-6); try { localStorage.setItem('zz-dev', d); } catch (e) { } return d; })();
  const dayMs = d => (d?.readMs || 0) + Object.values(d?.ms || {}).reduce((a, b) => a + b, 0);
  let lastAct = 0,
    acc = 0;
  ['scroll', 'keydown', 'pointermove', 'pointerdown'].forEach(k => addEventListener(k, () => lastAct = Date.now(), { passive: true, capture: true }));
  async function bump(fn) { const d = (await DB.get('days', dayKey())) || { id: dayKey() }; fn(d); await DB.put('days', d); }
  async function flushRead() {
    if (!acc) return;
    const a = acc;
    acc = 0;
    await bump(d => (d.ms ||= {})[DEV] = (d.ms[DEV] || 0) + a);
  } // 离开书、切走页面时也结一次，短阅读不丢
  setInterval(() => {
    if (document.body.dataset.v !== 'read' || document.hidden || Date.now() - lastAct > 18e4) return;
    acc += 15e3;
    if (acc >= 6e4) flushRead();
  }, 15e3);

  /* 排版 */
  $('#aaBtn').onclick = e => { e.stopPropagation(); $('#aaPop').hidden = !$('#aaPop').hidden; syncAa(); };
  document.addEventListener('click', e => { if (!e.target.closest('#aaPop,#aaBtn')) $('#aaPop').hidden = true; });
  function syncAa() {
    $('#fsVal').textContent = S.fs;
    $$('#lhPick button').forEach(b => b.classList.toggle('on', +b.dataset.lh === +S.lh));
    $$('#paperPick .sw').forEach(b => b.classList.toggle('on', b.dataset.paper === (S.paper || '')));
    $('#aaHideEn').checked = !!S.hideEn;
    $('#aaIndent').checked = S.indent !== false;
  }
  const setLook = o => { keep(() => { Object.assign(S, o); applyLook(); }); syncAa(); saveS(); };
  $('#fsDown').onclick = () => setLook({ fs: Math.max(14, S.fs - 1) });
  $('#fsUp').onclick = () => setLook({ fs: Math.min(28, S.fs + 1) });
  $('#lhPick').onclick = e => e.target.dataset.lh && setLook({ lh: +e.target.dataset.lh });
  $('#paperPick').onclick = e => e.target.dataset.paper != null && setLook({ paper: e.target.dataset.paper });
  $('#aaHideEn').onchange = e => setLook({ hideEn: e.target.checked });
  $('#aaIndent').onchange = e => setLook({ indent: e.target.checked });

  /* ========== 笔记的增删改（划线、书签、想法、导图都走这里） ========== */
  async function addNote(n) {
    const o = { id: uid(), bookId: cur.meta.id, bookTitle: cleanTitle(cur.meta.title), ch: cur.ch, chTitle: chap().title, created: Date.now(), ...n };
    if (o.p != null) o.pct = pctAt(o.ch, o.p);
    await DB.put('notes', o);
    cur.notes.push(o);
    refresh();
    return o;
  }
  async function setNote(n, o) { Object.assign(n, o); await DB.put('notes', n); refresh(); }
  async function delNote(id, word, after) { // 直接删，5 秒内可以撤销；比“确定吗”更省事
    const n = cur.notes.find(x => x.id === id) || await DB.get('notes', id);
    await DB.del('notes', id);
    cur.notes = cur.notes.filter(x => x.id !== id);
    refresh();
    after?.();
    toast(word, 5000, '撤销', async () => {
      await DB.put('notes', n);
      await DB.drop('outbox', 'notes|' + id);
      if (cur.meta?.id === n.bookId && !cur.notes.includes(n)) cur.notes.push(n);
      refresh();
      after?.(true);
    });
  }
  function refresh() {
    if (document.body.dataset.v !== 'read' || !cur.meta) return;
    indexMarks(); // 只重画变了的段落
    for (const sec of $$('.sec')) {
      const ts = termAt(+sec.dataset.s);
      for (const p of sec.querySelectorAll('p[data-p]')) {
        const pi = +p.dataset.p,
          h = paraHTML(pi, ts[pi]);
        if (p._h !== h) { if (p._h != null || cur.marks[pi] || p.querySelector('[data-hl]')) p.innerHTML = h; p._h = h; }
      }
    }
    paintBm();
    renderToc();
    renderSide();
  }

  /* ========== 划线 ==========
     一条划线 = 第 ch 章，从第 p 段第 s 个字，到第 p2 段第 e 个字（不含）。可以跨段。v0.8 的旧划线只有 p 和原文，用原文找回位置。 */
  function rangeOf(n) {
    const ps = cur.content?.chapters[n.ch]?.paras;
    if (n.s != null && ps?.[n.p]?.startsWith(n.quote.split('\n')[0].slice(0, 20), n.s)) return n; // 位置和原文对得上才信；对不上就按原文重新找
    if (!ps || !n.quote) return null;
    let p = n.p,
      i = ps[p]?.indexOf(n.quote) ?? -1;
    if (i < 0) { p = ps.findIndex(t => t.includes(n.quote)); if (p < 0) return null; i = ps[p].indexOf(n.quote); }
    return { p, s: i, p2: p, e: i + n.quote.length };
  }
  function indexMarks() {
    cur.marks = {};
    for (const n of cur.notes) {
      if (n.type !== 'highlight' || n.ch !== cur.ch) continue;
      const r = rangeOf(n);
      if (r) for (let p = r.p; p <= r.p2; p++) (cur.marks[p] ||= []).push({ s: p === r.p ? r.s : 0, e: p === r.p2 ? r.e : chap().paras[p]?.length ?? 0, n, last: p === r.p2 });
    }
  }
  const quoteOf = r => {
    const o = [];
    for (let p = r.p; p <= r.p2; p++) o.push(chap().paras[p].slice(p === r.p ? r.s : 0, p === r.p2 ? r.e : undefined));
    return o.join('\n');
  };
  function selRange() {
    const sel = getSelection();
    if (!sel.rangeCount || sel.isCollapsed) return null;
    const r = sel.getRangeAt(0);
    if (!$('#page').contains(r.commonAncestorContainer)) return null;
    const ps = $$('#page p[data-p]').filter(p => r.intersectsNode(p) && p.offsetHeight);
    if (!ps.length) return null;
    const off = (p, node, o, dflt) => {
      if (!p.contains(node)) return dflt;
      const x = document.createRange();
      x.setStart(p, 0);
      x.setEnd(node, o);
      return x.toString().length;
    };
    const a = ps[0];
    let b = ps.at(-1), s = off(a, r.startContainer, r.startOffset, 0), e = off(b, r.endContainer, r.endOffset, b.textContent.length);
    if (e === 0 && ps.length > 1) { b = ps.at(-2); e = b.textContent.length; } // 连点三下会多选到下一段开头
    const out = { p: +a.dataset.p, s, p2: +b.dataset.p, e };
    if (out.p === out.p2 && out.e <= out.s) return null;
    const q = quoteOf(out);
    return q.trim() && q.length < 3000 ? out : null;
  }
  async function mark(r, look = {}) { // 和已有划线重叠时，合成一条
    const at = (p, i) => p * 1e6 + i,
      hit = cur.notes.filter(n => {
        if (n.type !== 'highlight' || n.ch !== cur.ch) return false;
        const x = rangeOf(n);
        return x && at(x.p, x.s) < at(r.p2, r.e) && at(x.p2, x.e) > at(r.p, r.s);
      });
    for (const n of hit) {
      const x = rangeOf(n);
      if (at(x.p, x.s) < at(r.p, r.s)) r = { ...r, p: x.p, s: x.s };
      if (at(x.p2, x.e) > at(r.p2, r.e)) r = { ...r, p2: x.p2, e: x.e };
    }
    const o = { color: S.mkC, style: S.mkS, ...look, p: r.p, s: r.s, p2: r.p2, e: r.e, quote: quoteOf(r) };
    if (!hit.length) return addNote({ type: 'highlight', text: '', ...o });
    const [n, ...rest] = hit;
    for (const x of rest) { await DB.del('notes', x.id); cur.notes = cur.notes.filter(y => y !== x); }
    await setNote(n, { ...o, pct: pctAt(cur.ch, o.p), text: hit.map(x => x.text).filter(Boolean).join('\n') });
    return n;
  }

  /* 工具条：选中文字是“新划”，点已有划线是“改” */
  const COLORS = { y: '黄', g: '绿', b: '蓝', r: '红', p: '紫' }, STYLES = { '': '荧光', line: '直线', wave: '波浪' }, mkEl = $('#mk');
  let mk = null;
  function openMk(ctx, rect) {
    mk = ctx;
    drawMk();
    mkEl.hidden = false;
    $$('.hl.act').forEach(x => x.classList.remove('act'));
    if (mk.n) $$(`[data-hl="${mk.n.id}"]`).forEach(x => x.classList.add('act'));
    const w = mkEl.offsetWidth,
      h = mkEl.offsetHeight,
      below = touch || rect.top - h - 10 < BAR;
    mkEl.style.left = Math.max(8, Math.min(document.documentElement.clientWidth - w - 8, rect.left + Math.min(rect.width, 400) / 2 - w / 2)) + scrollX + 'px';
    mkEl.style.top = (below ? rect.bottom + (touch ? 22 : 10) : rect.top - h - 10) + scrollY + 'px';
  }
  function drawMk() {
    const n = mk.n,
      c = n ? n.color || 'g' : S.mkC,
      st = n ? n.style || '' : S.mkS,
      demo = { '': 'background:var(--h-' + c + ')', line: 'text-decoration:underline 2px var(--u-' + c + ');text-underline-offset:4px', wave: 'text-decoration:underline wavy 1.5px var(--u-' + c + ');text-underline-offset:4px' };
    mkEl.innerHTML = `<div class="row">${Object.entries(COLORS).map(([k, t]) => `<button class="dot ${k === c ? 'on' : ''}" style="--d:var(--${st ? 'u' : 'h'}-${k})" data-c="${k}" title="${t}" aria-label="${t}色划线"></button>`).join('')}<span class="sp"></span>${Object.entries(STYLES).map(([k, t]) => `<button class="st ${k === st ? 'on' : ''}" data-st="${k}"><span style="${demo[k]}">${t}</span></button>`).join('')}</div>
  <div class="row"><button data-m="write">写想法</button><button data-m="map">进导图</button><button data-m="explain">解释</button><button data-m="oppose">反方</button><button data-m="ask">提问</button><button data-m="copy">复制</button>${n ? '<button data-m="del">删除</button>' : ''}</div>${n && (n.text || mk.write) ? `<textarea aria-label="想法" placeholder="写下你的想法，自动保存">${esc(n.text)}</textarea>` : ''}`;
  }
  const saveTx = wait(async (n, v) => { if (cur.notes.includes(n) && n.text !== v) await setNote(n, { text: v }); }, 500);
  function closeMk() {
    if (!mk) return;
    const ta = mkEl.querySelector('textarea');
    if (ta && mk.n) saveTx.now(mk.n, ta.value.trim());
    mk = null;
    mkEl.hidden = true;
    $$('.hl.act').forEach(x => x.classList.remove('act'));
  }
  mkEl.addEventListener('input', e => saveTx(mk.n, e.target.value.trim()));
  mkEl.addEventListener('mousedown', e => { if (e.target.tagName !== 'TEXTAREA') e.preventDefault(); }); // 点按钮时别把选区弄丢
  mkEl.addEventListener('click', async e => {
    const b = e.target.closest('button');
    if (!b || !mk) return;
    const { c, st, m } = b.dataset,
      { n, r } = mk,
      q = n ? n.quote : quoteOf(r),
      p = n ? rangeOf(n)?.p ?? 0 : r.p,
      clear = () => { closeMk(); getSelection().removeAllRanges(); };
    if (c != null || st != null) {
      if (c) S.mkC = c;
      else S.mkS = st;
      saveS();
      if (!n) { if (c) { await mark(r); clear(); } else drawMk(); return; }
      await setNote(n, c ? { color: c } : { style: st, color: n.color || 'g' });
      return drawMk();
    }
    if (m === 'write') {
      const x = n || await mark(r);
      getSelection().removeAllRanges();
      const el = $(`[data-hl="${x.id}"]`);
      openMk({ n: x, write: 1 }, el ? el.getClientRects()[0] : mkEl.getBoundingClientRect());
      return mkEl.querySelector('textarea').focus();
    }
    if (m === 'map') { const x = n || await mark(r); clear(); return toMap([x]); }
    if (m === 'copy') {
      try { await navigator.clipboard.writeText(q); } catch (x) { document.execCommand('copy'); }
      clear();
      return toast('复制好了');
    }
    if (m === 'del') {
      mk = null;
      mkEl.hidden = true;
      return delNote(n.id, '划线删掉了');
    }
    clear();
    if (m === 'explain') explain(q.slice(0, 40), chap().paras[p].slice(0, 400));
    if (m === 'oppose') oppose(q, q);
    if (m === 'ask') {
      asking = q;
      side('pal');
      $('#askIn').placeholder = `关于「${q.slice(0, 14)}…」问点什么？`;
      $('#askIn').focus();
    }
  });
  let down = false;
  document.addEventListener('mousedown', e => { down = true; if (mk && !mkEl.contains(e.target)) closeMk(); });
  document.addEventListener('mouseup', () => { down = false; onSel(); });
  const onSel = wait(() => {
    if (down || document.body.dataset.v !== 'read' || mkEl.contains(document.activeElement)) return;
    const r = selRange();
    if (!r) { if (mk && !mk.n) closeMk(); return; }
    const g = getSelection().getRangeAt(0).getBoundingClientRect();
    openMk({ r }, g);
  }, touch ? 350 : 60);
  document.addEventListener('selectionchange', () => { if (!down) onSel(); }); // 触屏拖动选区手柄、键盘选字，都只触发这个事件

  /* ========== 书签和目录 ========== */
  let tocTab = 'ch';
  const bms = () => cur.notes.filter(n => n.type === 'bookmark').sort((a, b) => a.ch - b.ch || a.p - b.p);
  const bmHere = () => bms().find(n => {
    if (n.ch !== cur.ch) return false;
    const r = paraEl(n.p)?.getBoundingClientRect();
    return r && r.bottom > BAR + 10 && r.top < innerHeight - 40;
  });
  function paintBm() {
    const on = new Set(bms().filter(n => n.ch === cur.ch).map(n => n.p));
    $$('#page p[data-p]').forEach(p => p.classList.toggle('bm', on.has(+p.dataset.p)));
    $('#bmBtn').classList.toggle('has', !!bmHere());
  }
  $('#bmBtn').onclick = async () => {
    const h = bmHere();
    if (h) return delNote(h.id, '书签取下了');
    const p = +topPara().dataset.p;
    await addNote({ type: 'bookmark', p, quote: chap().paras[p].slice(0, 60) });
    toast('夹好书签了，在「目录」旁边的「书签」里');
  };
  let findQ = '';
  function find() { // 最多列 200 处
    const out = [], q = findQ.toLowerCase();
    let n = 0;
    if (q) cur.content.chapters.forEach((c, ch) => {
      let head = 0;
      c.paras.forEach((t, p) => {
        const i = t.toLowerCase().indexOf(q);
        if (i < 0 || ++n > 200) return;
        if (!head++) out.push(`<div class="nh">${esc(c.title)}</div>`);
        out.push(`<a data-ch="${ch}" data-p="${p}">${i > 12 ? '…' : ''}${esc(t.slice(Math.max(0, i - 12), i))}<b>${esc(t.slice(i, i + q.length))}</b>${esc(t.slice(i + q.length, i + q.length + 36))}</a>`);
      });
    });
    $('#findOut').innerHTML = !q ? '' : `<p class="mut sm" style="padding:0 10px">${n ? `${n} 处${n > 200 ? '，先列前 200 处' : ''}` : '没有找到'}</p>` + out.join('');
  }
  function renderToc() {
    $$('[data-toc]').forEach(b => b.classList.toggle('on', b.dataset.toc === tocTab));
    const B = bms();
    $('#bmN').textContent = B.length ? ' ' + B.length : '';
    if (tocTab === 'find') {
      if (!$('#findQ')) {
        $('#tocList').innerHTML = '<input id="findQ" type="search" placeholder="在这本书里找" aria-label="在这本书里找"><div id="findOut"></div>';
        $('#findQ').value = findQ;
        $('#findQ').oninput = wait(() => { findQ = $('#findQ').value.trim(); find(); }, 200);
        find();
        if (!touch) $('#findQ').focus();
      }
      return;
    }
    $('#tocList').innerHTML = tocTab === 'ch' ? cur.content.chapters.map((c, i) => `<a data-ch="${i}" class="${i === cur.ch ? 'on' : ''}">${esc(c.title)}</a>`).join('') : B.map(n => `<div class="bmk"><a data-bm="${n.id}">${esc(n.quote)}…<small>${esc(n.chTitle)}，全书 ${n.pct}%</small></a><button data-bmx="${n.id}" aria-label="删除书签">×</button></div>`).join('') || '<p class="mut sm" style="padding:10px">还没有书签。读到想回来的地方，点顶上的「书签」，或者按 B。</p>';
    $('#tocList .on')?.scrollIntoView({ block: 'nearest' });
  }
  $('#tocBtn').onclick = () => { keep(() => RD.toggle('wt')); if (narrow()) side(null); renderToc(); };
  $('#toc').addEventListener('click', e => {
    const d = e.target.closest('[data-ch],[data-bm],[data-bmx],[data-toc]')?.dataset;
    if (!d) return;
    if (d.toc) { tocTab = d.toc; return renderToc(); }
    if (d.bmx) return delNote(d.bmx, '书签取下了');
    if (innerWidth <= 1180) RD.remove('wt');
    if (d.p != null) goNote({ bookId: cur.meta.id, ch: +d.ch, p: +d.p });
    else if (d.ch != null) openCh(+d.ch);
    else goNote(cur.notes.find(n => n.id === d.bm));
  });
  $('#pagewrap').addEventListener('click', () => { if (innerWidth <= 1180) RD.remove('wt'); });

  /* ========== 侧栏：笔记 / 导图 / 书友，同一个位置，一次开一个 ========== */
  let tab = null;
  function side(t) {
    keep(() => {
      tab = t;
      RD.toggle('ws', !!t);
      if (!t) RD.remove('full');
      $('#side').classList.toggle('map', t === 'map');
      $$('[data-side]').forEach(b => b.classList.toggle('on', b.dataset.side === t));
      $$('.pane').forEach(p => p.classList.toggle('on', p.id === 'p-' + t));
      setSw();
    });
    if (narrow()) { document.body.classList.remove('quiet'); if (t) RD.remove('wt'); }
    if (t === 'map') openBoard();
    else { board?.end(); RD.remove('full'); }
    renderSide();
  }
  const setSw = () => $('#reader').style.setProperty('--sw', Math.max(300, Math.min(innerWidth - 380, S.sw[tab === 'map' ? 'map' : 'txt'] || (tab === 'map' ? innerWidth * .5 : 380))) + 'px');
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-side]');
    if (!b) return;
    const n = tab === b.dataset.side ? null : b.dataset.side;
    side(n);
    S.side = n || '';
    saveS();
  });
  {
    const g = $('#grip');
    g.onpointerdown = e => { g.setPointerCapture(e.pointerId); e.preventDefault(); };
    g.onpointermove = e => {
      if (!g.hasPointerCapture(e.pointerId)) return;
      S.sw[tab === 'map' ? 'map' : 'txt'] = innerWidth - e.clientX;
      keep(setSw);
    };
    g.onpointerup = saveS;
    addEventListener('resize', () => tab && setSw());
  }

  const KINDS = { all: ['全部', () => true], hl: ['划线', n => n.type === 'highlight'], th: ['想法', n => (n.type === 'highlight' && n.text) || ['idea', 'question'].includes(n.type)], rc: ['复述', n => ['recap', 'guess'].includes(n.type)], ai: ['书友', n => n.type === 'ai'], bd: ['导图', n => n.type === 'board'] };
  const LABEL = { recap: '复述', guess: '读前猜测', ai: '书友', question: '想弄懂', idea: '随记', board: '导图' };
  const posOf = n => [LABEL[n.type], n.p != null && n.bookId ? `第 ${n.p + 1} 段` : '', n.pct != null ? `全书 ${n.pct}%` : ''].filter(Boolean).join('，');
  const inOrder = (a, b) => (a.ch ?? 0) - (b.ch ?? 0) || (a.p ?? 0) - (b.p ?? 0) || (a.s ?? 0) - (b.s ?? 0) || a.created - b.created;
  function noteHTML(n) {
    const c = n.type === 'highlight' ? n.color || 'g' : '', reading = document.body.dataset.v === 'read';
    return `<div class="n ${c}" data-id="${esc(n.id)}">${n.type === 'board' ? `<div class="qt" data-n="go">${esc(n.title)}（${(n.els || []).length} 个元素）</div>` : n.quote ? `<div class="qt" data-n="go">${esc(n.quote)}</div>` : ''}${n.text ? `<div class="tx">${n.type === 'ai' ? md(n.text) : esc(n.text)}</div>` : ''}${n.ai?.miss ? `<div class="sm mut">书友：${esc(n.ai.hit || '')} ${esc(n.ai.miss)}</div>` : ''}
  <div class="ft"><span>${esc(posOf(n))}</span><span>${new Date(n.created).toLocaleDateString('zh-CN')}</span><span class="grow"></span>${n.bookId && !n.quote && n.type !== 'board' ? '<button data-n="go">原文</button>' : ''}${n.type !== 'board' ? `<button data-n="edit">${n.type === 'highlight' && !n.text ? '写想法' : '修改'}</button>${reading ? '<button data-n="map">进导图</button>' : ''}` : ''}<button data-n="del">删除</button></div></div>`;
  }
  const shown = n => n.type !== 'bookmark' && (n.type !== 'board' || n.els?.length); // 书签归目录管；空导图不算
  const byChapter = list => {
    let h = '',
      c = null;
    for (const n of [...list].sort(inOrder)) {
      if (n.ch !== c) { c = n.ch; h += `<div class="nh">${esc(n.chTitle || '')}</div>`; }
      h += noteHTML(n);
    }
    return h;
  };
  let kind = 'all', onlyCh = false;
  function renderSide() {
    if (tab !== 'notes' || !cur.meta || $('#sideNotes textarea')) return;
    const base = cur.notes.filter(shown),
      list = base.filter(n => KINDS[kind][1](n) && (!onlyCh || n.ch === cur.ch)),
      y = $('#sideNotes').scrollTop;
    $('#sideNotes').innerHTML = `<div class="chips">${Object.entries(KINDS).filter(([k, v]) => k === 'all' || base.some(v[1])).map(([k, v]) => `<button class="chip ${k === kind ? 'on' : ''}" data-kind="${k}">${v[0]} ${base.filter(v[1]).length}</button>`).join('')}<button class="chip ${onlyCh ? 'on' : ''}" data-only>只看这一章</button></div>` + (byChapter(list) || `<p class="mut" style="padding:20px 4px">${base.length ? '这一类还没有。' : '选中书里的一句话，点一个颜色，就会记在这里，并标上它在书里的位置。点已有的划线，可以改颜色、写想法。'}</p>`);
    $('#sideNotes').scrollTop = y;
  }
  $('#sideNotes').addEventListener('click', e => {
    const d = e.target.closest('[data-kind],[data-only]')?.dataset;
    if (!d) return;
    if (d.kind) kind = d.kind;
    else onlyCh = !onlyCh;
    renderSide();
  });
  /* 侧栏和笔记页共用同一套点击处理 */
  for (const box of ['#sideNotes', '#noteList', '#reviewMore']) $(box).addEventListener('click', async e => {
    const b = e.target.closest('[data-n]');
    if (!b) return;
    const el = b.closest('.n'),
      n = cur.notes.find(x => x.id === el.dataset.id) || await DB.get('notes', el.dataset.id),
      a = b.dataset.n,
      redraw = () => box === '#noteList' ? renderNotes() : box === '#reviewMore' ? renderReview() : renderSide();
    if (a === 'go') return goNote(n);
    if (a === 'map') return toMap([n]);
    if (a === 'del') return delNote(n.id, '删掉了', redraw);
    if (a === 'edit' && !el.querySelector('textarea')) {
      el.querySelector('.tx')?.remove();
      el.querySelector('.ft').insertAdjacentHTML('beforebegin', `<textarea rows="3" placeholder="写下你的想法" style="margin-top:8px">${esc(n.text || '')}</textarea>`);
      const ta = el.querySelector('textarea');
      ta.focus();
      ta.onblur = async () => {
        const v = ta.value.trim();
        ta.remove();
        if (cur.notes.includes(n)) await setNote(n, { text: v });
        else await DB.put('notes', Object.assign(n, { text: v }));
        redraw();
      };
    }
  });
  $('#ideaBtn').onclick = async () => {
    const v = $('#ideaIn').value.trim();
    if (!v) return $('#ideaIn').focus();
    $('#ideaIn').value = '';
    const p = +topPara().dataset.p;
    kind = 'all';
    onlyCh = false;
    const n = await addNote({ type: 'idea', p, text: v });
    $(`#sideNotes [data-id="${n.id}"]`)?.scrollIntoView({ block: 'center' });
  };
  const sendKey = (inp, btn) => $(inp).addEventListener('keydown', e => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); $(btn).click(); }
  });
  sendKey('#ideaIn', '#ideaBtn');
  sendKey('#askIn', '#askBtn');
  sendKey('#freeIn', '#freeBtn');

  /* ========== 导图：画布在 board.js，这里只管存取和书的联系 ========== */
  let board = null;
  const boards = () => cur.notes.filter(n => n.type === 'board').sort((a, b) => a.created - b.created);
  const saveBoard = wait(async (n, els, view) => {
    if (!cur.notes.includes(n)) return;
    const moved = JSON.stringify(els) === JSON.stringify(n.els);
    Object.assign(n, { els, view });
    await (moved ? DB.raw('notes', n) : DB.put('notes', n)); /* 只是挪了画布不算修改，免得同步时盖掉别的设备 */
  }, 500);
  async function openBoard(id) {
    board ||= Board.mount($('#board'), { toast, onJump: ref => goNote({ ...ref, bookId: cur.meta.id, type: 'ref' }), onChange: (els, view) => cur.board && saveBoard(cur.board, structuredClone(els), { ...view }) });
    const B = boards();
    let n = B.find(x => x.id === id) || (B.includes(cur.board) ? cur.board : B.at(-1));
    if (!n) n = await addNote({ type: 'board', title: '导图', els: [], p: cur.meta.pos?.p });
    if (n !== cur.board) { cur.board = n; board.load(n.els, n.view); }
    $('#bdSel').innerHTML = boards().map(x => `<option value="${x.id}" ${x === n ? 'selected' : ''}>${esc(x.title)}</option>`).join('') + '<option value="+">＋ 新建一张</option>';
  }
  $('#bdSel').onchange = async e => {
    board.end();
    await saveBoard.now(cur.board, cur.board.els, cur.board.view);
    openBoard(e.target.value === '+' ? (await addNote({ type: 'board', title: '导图 ' + (boards().length + 1), els: [], p: cur.meta.pos?.p })).id : e.target.value);
  };
  const refOf = n => ({ txt: (n.text && n.type !== 'highlight' ? n.text : n.quote || n.text || '').replace(/\n/g, ' ').slice(0, 90), ref: { n: n.id, ch: n.ch, p: rangeOf(n)?.p ?? n.p ?? 0 }, c: { y: 3, g: 1, b: 4, r: 2, p: 5 }[n.type === 'highlight' ? n.color || 'g' : 'g'] });
  async function toMap(list) {
    const n = list[0];
    if (tab !== 'map') side('map');
    await openBoard();
    const k = board.addRefs(list.map(refOf), cleanTitle(cur.meta.title), n.chTitle || chap().title);
    toast(k ? `放进「${cur.board.title}」了` : '图上已经有这一条了');
  }
  $('#bdPull').onclick = () => {
    const l = cur.notes.filter(n => n.type === 'highlight' && n.ch === cur.ch).sort(inOrder);
    l.length ? toMap(l) : toast('这一章还没有划线');
  };
  $('#bdPng').onclick = async () => {
    const b = await board.png();
    b ? saveFile(cleanTitle(cur.meta.title) + '-' + cur.board.title + '.png', b) : toast('图还是空的');
  };
  $('#bdRen').onclick = () => {
    const s = $('#bdSel'),
      i = document.createElement('input');
    i.value = cur.board.title;
    i.style.cssText = 'flex:1;max-width:220px;padding:3px 8px';
    s.replaceWith(i);
    i.focus();
    i.select();
    let done = false;
    const ok = async () => {
      if (done) return;
      done = true;
      const v = i.value.trim();
      i.replaceWith(s);
      if (v) await setNote(cur.board, { title: v });
      openBoard();
    };
    i.onblur = ok;
    i.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) ok(); };
  };
  $('#bdDel').onclick = async e => {
    board.end();
    const id = cur.board.id;
    cur.board = null;
    delNote(id, '这张导图删掉了', back => { cur.board = null; if (tab === 'map') openBoard(back && id); });
  };
  $('#fullBtn').onclick = e => {
    keep(() => RD.toggle('full'));
    e.target.textContent = RD.contains('full') ? '还原' : '放大';
    requestAnimationFrame(board.fitView);
  };

  /* ========== 书友 ========== */
  const PAL_TIP = '<p class="mut" style="padding:14px 4px">选中书里的文字，可以让书友解释、唱反调，或者直接在下面问。</p>';
  let asking = '';
  function pcard(title) {
    side('pal');
    const el = document.createElement('div');
    el.className = 'pc';
    el.innerHTML = `<h3>${esc(title.length > 26 ? title.slice(0, 26) + '…' : title)}</h3><div class="b"><span class="dots">书友正在想</span></div>`;
    $('#palBox').querySelector('p.mut')?.remove();
    $('#palBox').prepend(el);
    $('#palBox').scrollTop = 0;
    return el;
  }
  async function talk(title, run, note) {
    const el = pcard(title),
      b = el.querySelector('.b'),
      p = +topPara()?.dataset.p || 0,
      ch = cur.ch; // 三种问法共用：显示 → 出错提示 → 可收藏
    try {
      const text = await run(b);
      el.insertAdjacentHTML('beforeend', '<button class="link sm" style="margin-top:6px">收进笔记</button>');
      el.lastChild.onclick = async e => {
        await addNote({ type: 'ai', ch, chTitle: cur.content.chapters[ch].title, p, ...note(text) });
        e.target.textContent = '收好了';
        e.target.disabled = true;
      };
    } catch (e) { b.textContent = errText(e); }
  }
  const explain = (term, ctx) => talk(term, async b => {
    const key = `term:${cur.meta.id}:${term}`;
    let j = await cacheGet(key);
    if (!j) { j = await aiJSON(TASK.term(term, ctx), 600); await cacheSet(key, j); }
    b.innerHTML = `<div style="font:16px/1.75 var(--serif)">${esc(j.plain)}</div>` + [['打个比方', j.analogy], ['在这本书里', j.inBook], ['顺便一提', j.hook]].filter(x => x[1]).map(([k, v]) => `<div class="k">${k}</div><div>${esc(v)}</div>`).join('');
    return [j.plain, j.analogy, j.inBook].filter(Boolean).join('\n');
  }, text => ({ quote: term, text }));
  const oppose = (text, label) => talk('反方：' + label, b => callAI(TASK.oppose(text), { onText: x => b.innerHTML = md(x), max: 700 }), t => ({ quote: text.slice(0, 200), text: '反方：' + t }));
  const ask = (q, quote) => talk(q, async b => {
    const t = await callAI((quote ? `用户选中了这段：「${quote}」\n` : `用户正在读的这一节：「${secText(curSec()).slice(0, 1600)}」\n`) + '他的问题：' + q, { onText: x => b.innerHTML = md(x), max: 1000, history: cur.hist.slice(-6) });
    cur.hist.push({ role: 'user', content: q }, { role: 'assistant', content: t });
    return t;
  }, t => ({ quote, text: '问：' + q + '\n答：' + t }));
  $('#askBtn').onclick = () => {
    const v = $('#askIn').value.trim();
    if (!v) return $('#askIn').focus();
    $('#askIn').value = '';
    $('#askIn').placeholder = '问书友';
    ask(v, asking);
    asking = '';
  };

  /* ========== 温习 ========== */
  const STEPS = [1, 3, 7, 21, 60], dueCards = async () => (await DB.all('cards')).filter(c => c.due <= Date.now()).sort((a, b) => a.due - b.due);
  async function updateDue() { const n = (await dueCards()).length; $('#due').hidden = !n; $('#due').textContent = n; }
  async function renderReview() {
    const due = await dueCards(), box = $('#reviewBox'), c = due[0];
    if (!c) {
      const hl = (await DB.all('notes')).filter(n => n.type === 'highlight' && Date.now() - n.created > DAY),
        pick = hl.length ? [0, 1, 2].map(i => hl[(Math.floor(Date.now() / DAY) * 7 + i * 13) % hl.length]).filter((n, i, a) => a.indexOf(n) === i) : [];
      $('#reviewMore').innerHTML = pick.length ? `<h2 style="margin:30px 0 0">再看一眼划过的</h2><p class="mut sm" style="margin:4px 0 0">每天换三句。能不能用自己的话讲出来？</p>${pick.map(noteHTML).join('')}` : '';
      const all = (await DB.all('cards')).sort((a, b) => a.due - b.due);
      box.innerHTML = `<div class="card"><h2>今天没有要温习的</h2><div class="mut">${all.length ? `一共 ${all.length} 张卡，下一张在 ${new Date(all[0].due).toLocaleDateString('zh-CN')}。` : '读书时，在每节末尾用一句话复述，第二天这里会问你。'}</div></div>`;
      return;
    }
    box.innerHTML = `<div class="card"><div class="sm mut">《${esc(c.bookTitle)}》${esc(c.chTitle)}，还剩 ${due.length} 张</div><div style="font:600 20px/1.6 var(--serif);margin:12px 0;white-space:pre-wrap">${esc(c.q)}</div><textarea id="rvIn" rows="3" placeholder="先凭记忆写一写，也可以只在心里答"></textarea><div class="row" style="margin-top:10px"><button class="pri" id="rvShow">看答案</button></div>
  <div id="rvAns" hidden><div class="box"><div class="sm mut">你当时的复述</div><div style="font-family:var(--serif)">${esc(c.recap)}</div>${c.key ? `<div class="sm mut" style="margin-top:8px">核心意思</div><div>${esc(c.key)}</div>` : ''}</div><div class="row"><button data-g="0">忘了</button><button data-g="1">模糊</button><button data-g="2" class="pri">记得</button><span class="grow"></span>${c.bookId ? '<button class="ghost sm" id="rvGo">回到原文</button>' : ''}</div></div></div>`;
    $('#rvShow').onclick = e => { $('#rvAns').hidden = false; e.target.hidden = true; };
    if (c.bookId) $('#rvGo').onclick = () => openBook(c.bookId, { ch: c.ch, p: c.p ?? 0, flash: c.p != null });
    $$('#rvAns [data-g]').forEach(b => b.onclick = async () => {
      const g = +b.dataset.g;
      c.lvl = g === 0 ? 0 : g === 1 ? c.lvl : Math.min(4, c.lvl + 1);
      c.due = Date.now() + STEPS[c.lvl] * DAY;
      (c.log ||= []).push({ t: Date.now(), g, a: $('#rvIn').value });
      await DB.put('cards', c);
      updateDue();
      renderReview();
    });
  }

  /* ========== 笔记页 ========== */
  $('#noteType').innerHTML = Object.entries(KINDS).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join('');
  async function pickNotes() {
    const all = (await DB.all('notes')).filter(shown),
      names = new Map(all.filter(n => n.bookId).map(n => [n.bookId, n.bookTitle])),
      s = $('#noteBook'),
      v = s.value,
      q = $('#noteQ').value.trim();
    s.innerHTML = '<option value="">全部书</option>' + [...names].map(([id, t]) => `<option value="${esc(id)}">${esc(t)}</option>`).join('') + '<option value="-">不属于哪本书</option>';
    s.value = v;
    const list = all.filter(n => (!v || (v === '-' ? !n.bookId : n.bookId === v)) && KINDS[$('#noteType').value][1](n) && (!q || [n.quote, n.text, n.title].join().includes(q))),
      g = new Map();
    for (const n of list.sort((a, b) => b.created - a.created)) { const k = n.bookId || ''; if (!g.has(k)) g.set(k, []); g.get(k).push(n); }
    return [...g].map(([id, l]) => ({ title: id ? '《' + names.get(id) + '》' : '随手记的', list: id ? l.sort(inOrder) : l }));
  }
  async function renderNotes() {
    const g = await pickNotes();
    $('#noteList').innerHTML = g.map(b => `<h2 style="margin:30px 0 0">${esc(b.title)}</h2>${byChapter(b.list)}`).join('') || '<p class="mut" style="padding:30px 0">还没有笔记。读书时选中一句话，点一个颜色就行。</p>';
  }
  for (const s of ['#noteBook', '#noteType']) $(s).onchange = renderNotes;
  $('#noteQ').oninput = wait(renderNotes, 200);
  $('#freeBtn').onclick = async () => {
    const v = $('#freeIn').value.trim();
    if (!v) return $('#freeIn').focus();
    $('#freeIn').value = '';
    await DB.put('notes', { id: uid(), type: /[?？]$/.test(v) ? 'question' : 'idea', text: v, created: Date.now(), bookId: '', bookTitle: '' });
    renderNotes();
  };
  $('#exportMd').onclick = async () => {
    const g = await pickNotes();
    if (!g.length) return toast('没有可以导出的笔记');
    let md = '# 知止笔记\n';
    for (const b of g) {
      md += `\n## ${b.title}\n`;
      let c = null;
      for (const n of b.list) {
        if (n.chTitle && n.chTitle !== c) { c = n.chTitle; md += `\n### ${c}\n`; }
        if (n.quote) md += `\n> ${n.quote.replace(/\n/g, '\n> ')}\n`;
        md += `\n${[n.title, n.text].filter(Boolean).join('\n')}${n.text || n.title ? '\n\n' : ''}*${posOf(n) || new Date(n.created).toLocaleDateString('zh-CN')}*\n`;
      }
    }
    saveFile('知止笔记.md', new Blob([md], { type: 'text/markdown' }));
  };

  /* ========== 设置页 ========== */
  function renderSet() {
    $('#sProvider').innerHTML = Object.entries(PROVIDERS).map(([k, p]) => `<option value="${k}">${p.n}</option>`).join('');
    for (const [id, k] of FIELDS) $(id).value = S[k] ?? '';
    $('#personaPick').innerHTML = Object.entries(PERSONAS).map(([k, p]) => `<button class="chip ${k === S.persona ? 'on' : ''}" data-ps="${k}">${p.name}</button>`).join('');
    $('#sPersona').value = personaText();
    $('#sRules').value = S.baseRules;
    $('#syncOut').textContent = Sync.msg;
    fillX();
  }
  const FIELDS = [['#sProvider', 'provider'], ['#sBase', 'base'], ['#sKey', 'key'], ['#sModel', 'model'], ['#sToken', 'gh'], ['#sTheme', 'theme']];
  for (const [id, k] of FIELDS) $(id).addEventListener('input', e => {
    S[k] = e.target.value.trim();
    if (k === 'provider') {
      const p = PROVIDERS[S.provider];
      Object.assign(S, { type: p.type, base: p.base, model: p.model });
      renderSet();
    }
    saveS();
    applyLook();
  });
  $('#personaPick').onclick = e => {
    const k = e.target.dataset.ps;
    if (k) {
      S.persona = k;
      saveS();
      savePrefs();
      renderSet();
    }
  };
  $('#sPersona').oninput = e => { S.personaText[S.persona] = e.target.value; saveS(); savePrefs(); };
  $('#sRules').oninput = e => { S.baseRules = e.target.value; saveS(); savePrefs(); };
  $('#resetPrompt').onclick = () => {
    S.personaText = {};
    S.baseRules = BASE_RULES;
    saveS();
    savePrefs();
    renderSet();
    toast('恢复默认了');
  };
  const say = (el, t, ok) => { el.style.color = ok == null ? '' : ok ? 'var(--ok)' : 'var(--bad)'; el.textContent = t; };
  $('#testBtn').onclick = async () => {
    const o = $('#testOut');
    say(o, '连接中…');
    try { say(o, '连上了：' + await callAI('用一句俏皮话跟刚打开阅读器的我打个招呼，不超过25个字。', { max: 80 }), true); } catch (e) { say(o, errText(e), false); }
  };
  $('#mdlBtn').onclick = async () => {
    const o = $('#testOut');
    say(o, '正在问…');
    try {
      const l = await listModels();
      $('#mdlList').innerHTML = l.map(m => `<button class="chip" data-mdl="${esc(m)}">${esc(m)}</button>`).join('');
      say(o, l.length ? '点一个就换上' : '没有返回模型列表');
    } catch (e) { say(o, '这家不提供列表，请照它的文档填。' + (/401|403/.test(e.message) ? '（也可能是 Key 不对）' : ''), false); }
  };
  $('#mdlList').onclick = e => {
    const m = e.target.dataset.mdl;
    if (m) {
      S.model = m;
      $('#sModel').value = m;
      $('#mdlList').innerHTML = '';
      saveS();
      say($('#testOut'), '换成 ' + m + ' 了');
    }
  };
  $('#syncBtn').onclick = async () => {
    const o = $('#syncOut');
    if (!S.gh) return say(o, '先把口令贴进来', false);
    say(o, '同步中…');
    while (Sync.busy) await new Promise(r => setTimeout(r, 200));
    const ok = await Sync.run();
    say(o, Sync.msg, ok);
  };
  $('#exportBk').onclick = async () => {
    const d = { app: 'peidu', v: 2, at: Date.now() };
    for (const s of STORES) if (s !== 'outbox' && (s !== 'content' || $('#bkBooks').checked)) d[s] = await DB.all(s);
    await saveFile(`知止备份-${dayKey()}.json`, new Blob([JSON.stringify(d)], { type: 'application/json' }));
    localStorage.setItem('zz-bk', Date.now());
    $('#bkMsg').textContent = '导出好了。里面没有 Key 和口令。';
  };
  $('#importBk').onclick = () => $('#bkIn').click();
  $('#bkIn').onchange = async e => {
    const f = e.target.files[0], m = $('#bkMsg');
    e.target.value = '';
    if (!f) return;
    m.textContent = '正在导入…';
    try {
      const d = JSON.parse(await f.text());
      if (d.app !== 'peidu') throw new Error('这不是知止的备份文件');
      let n = 0;
      for (const s of STORES) if (s !== 'outbox') for (const o of Array.isArray(d[s]) ? d[s] : []) {
        const l = await DB.get(s, o.id);
        if (l && (l.u || 0) > (o.u || 0)) continue;
        o.u ||= Date.now();
        await DB.raw(s, o);
        if (s === 'notes') n++;
      } // 本机更新的不覆盖
      m.textContent = `导入好了：${(d.books || []).length} 本书，${n} 条笔记，${(d.cards || []).length} 张复习卡。` + (d.content?.length ? '' : '备份里没有正文，重新导入同一个书文件，笔记会自动接上。');
      updateDue();
      Sync.soon();
    } catch (x) { m.textContent = '没导入成功：' + x.message; }
  };

  /* ========== 同步 ==========
     每次都是：拉下来 → 逐条比谁新 → 有差别才写回去。中途断了也没关系，下次会自己补齐。
     一份 Gist 放笔记、进度、卡片（zhizhi:data），每本书的正文各一份（zhizhi:book:书的id），打开时才取。内容压缩过，每 90 万字一个文件。 */
  const pack = async o => {
    const u = new Uint8Array(await new Response(new Blob([JSON.stringify(o)]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
    let b = '';
    for (let i = 0; i < u.length; i += 32768) b += String.fromCharCode(...u.subarray(i, i + 32768));
    return btoa(b);
  };
  const unpack = async s => JSON.parse(await new Response(new Blob([Uint8Array.from(atob(s), c => c.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('gzip'))).text());
  const Sync = {
    msg: '', bad: false, busy: false, on: () => !!S.gh, soon: null,
    async gh(path, method = 'GET', body) {
      let r;
      try {
        r = await fetch('https://api.github.com' + path, { method, cache: 'no-store', headers: { Authorization: 'Bearer ' + S.gh, Accept: 'application/vnd.github+json', ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
      } catch (e) { throw new Error('连不上 GitHub，稍后会再试'); }
      if (r.status === 401) throw new Error('口令不对，或者过期了');
      if (r.status === 403 || r.status === 404) throw new Error('口令没有 gist 权限，或者今天用得太频繁');
      if (!r.ok) throw new Error('GitHub 返回 ' + r.status);
      return r.status === 204 ? null : r.json();
    },
    async index() {
      const all = [];
      for (let p = 1, r; ; p++) { r = await this.gh(`/gists?per_page=100&page=${p}`); all.push(...r); if (r.length < 100) break; }
      const m = {};
      for (const g of all.filter(g => /^zhizhi:/.test(g.description || '')).sort((a, b) => a.created_at < b.created_at ? -1 : 1)) m[g.description] ??= g;
      return m;
    },
    async read(g) {
      const f = (await this.gh('/gists/' + g.id)).files;
      let s = '';
      for (const k of Object.keys(f).filter(k => k[0] === 'd').sort()) s += f[k].truncated ? await (await fetch(f[k].raw_url)).text() : f[k].content;
      return unpack(s);
    },
    async write(desc, g, obj, ver) {
      const s = await pack(obj),
        files = {};
      if (ver) files['v' + ver] = { content: '1' }; // 列表里就能看出是哪一版正文，不用下载
      for (let i = 0; i * 9e5 < s.length; i++) files['d' + String(i).padStart(3, '0')] = { content: s.slice(i * 9e5, (i + 1) * 9e5) };
      if (g) {
        for (const k of Object.keys(g.files)) if (!files[k]) files[k] = null;
        await this.gh('/gists/' + g.id, 'PATCH', { files });
      } else await this.gh('/gists', 'POST', { description: desc, public: false, files });
    },
    async book(id) { const g = (await this.index())['zhizhi:book:' + id]; return g ? this.read(g) : null; },
    async run() {
      if (!this.on() || this.busy) return false;
      this.busy = true;
      try {
        const idx = await this.index(),
          g = idx['zhizhi:data'],
          R = new Map((g ? (await this.read(g)).r : []).map(x => [x.s + '|' + x.id, x])),
          L = new Map(),
          touched = new Set();
        let dirty = !g;
        for (const s of SYNCED) for (const d of await DB.all(s)) L.set(s + '|' + d.id, { s, id: d.id, u: d.u || d.created || 1, d });
        for (const t of await DB.all('outbox')) if (t.deleted && SYNCED.includes(t.store) && !(L.get(t.id)?.u > t.u)) L.set(t.id, { s: t.store, id: t.rid, u: t.u, x: 1 });
        for (const [k, r] of R) {
          const l = L.get(k);
          if (r.s === 'days' && l?.d && r.d) {
            const ms = { ...r.d.ms };
            for (const [v, n] of Object.entries(l.d.ms || {})) ms[v] = Math.max(n, ms[v] || 0);
            const j = JSON.stringify(ms);
            if (j !== JSON.stringify(r.d.ms || {})) dirty = true;
            const d = { ...(r.u > l.u ? r.d : l.d), ms, u: Math.max(r.u, l.u) };
            if (j !== JSON.stringify(l.d.ms || {})) await DB.raw('days', d);
            L.set(k, { ...l, u: d.u, d });
            continue;
          }
          if (l && l.u >= r.u) continue;
          touched.add(r.s);
          if (r.x) {
            if (l) await DB.drop(r.s, r.id);
            await DB.raw('outbox', { id: k, store: r.s, rid: r.id, u: r.u, deleted: true });
            if (r.s === 'books') await DB.drop('content', r.id);
          } else await DB.raw(r.s, r.d);
          L.set(k, r);
        }
        for (const [k, l] of L) if (!R.has(k) || R.get(k).u < l.u) { dirty = true; break; }
        if (dirty) await this.write('zhizhi:data', g, { v: 1, r: [...L.values()].filter(x => !x.x || Date.now() - x.u < 180 * DAY) });
        for (const x of L.values()) {
          if (x.s !== 'books') continue;
          const key = 'zhizhi:book:' + x.id,
            b = idx[key];
          if (x.x) { if (b) await this.gh('/gists/' + b.id, 'DELETE'); } else if (!b || (x.d?.ver && !b.files['v' + x.d.ver])) {
            const c = await DB.get('content', x.id);
            if (c && (!x.d.ver || verOf(c) === x.d.ver)) await this.write(key, b, JSON.stringify(c.img || {}).length > 12e6 ? { ...c, img: {} } : c, x.d.ver || verOf(c));
          } // 插图太大时只传文字
        }
        this.msg = '同步好了，' + new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' });
        this.bad = false;
        if (touched.size) await onRemote(touched);
        return true;
      }
      catch (e) {
        console.warn(e);
        this.msg = e.message;
        this.bad = true;
        return false;
      } finally { this.busy = false; }
    },
  };
  Sync.soon = wait(() => Sync.run(), 45e3); // 停手 45 秒后同步；切走页面时也会同步一次
  async function onRemote(t) {
    const v = document.body.dataset.v;
    updateDue();
    if (t.has('prefs')) {
      const p = await DB.get('prefs', 'main');
      if (p) {
        Object.assign(S, { persona: p.persona || S.persona, personaText: p.personaText || {}, baseRules: p.baseRules || S.baseRules });
        saveS();
      }
    }
    if (cur.meta && t.has('notes') && (typing() || board?.busy())) setTimeout(() => onRemote(new Set(['notes'])), 3000); // 正在写字，等会儿再换
    else if (cur.meta && t.has('notes')) {
      const id = cur.board?.id;
      cur.notes = (await DB.all('notes')).filter(n => n.bookId === cur.meta.id);
      refresh();
      if (id) { cur.board = null; if (tab === 'map') openBoard(id); }
    }
    if (cur.meta && t.has('books') && v === 'read') {
      const b = await DB.get('books', cur.meta.id),
        at = b?.pos;
      if (at?.pct != null && at.pct !== cur.meta.pos?.pct) pill(`另一台设备读到了 ${at.pct}%，跳过去`, () => openCh(at.ch, at));
    }
    if (v === 'lib') renderLib();
    if (v === 'notes' && !typing()) renderNotes();
    if (v === 'review' && !typing()) renderReview();
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      closeMk();
      board?.end();
      if (document.body.dataset.v === 'read') { savePos.flush(); flushRead(); }
    }
    else Tabs.take();
    setTimeout(() => Sync.run(), 300);
  });

  /* ========== 停一下：装成浏览器扩展时，打开 B 站会先来到这里（拦截在 background.js） ========== */
  const X = globalThis.chrome?.storage?.local && chrome.runtime?.id ? chrome.storage.local : null,
    XDEF = { on: true, freeOn: false, freeStart: '21:00', freeEnd: '23:00' };
  async function fillX() {
    $('#extCard').hidden = !X;
    if (!X) return;
    const c = { ...XDEF, ...(await X.get(null)) };
    $('#xOn').checked = c.on;
    $('#xFree').checked = c.freeOn;
    $('#xS').value = c.freeStart;
    $('#xE').value = c.freeEnd;
  }
  $('#extCard').onchange = () => X.set({ on: $('#xOn').checked, freeOn: $('#xFree').checked, freeStart: $('#xS').value || '21:00', freeEnd: $('#xE').value || '23:00' });
  let stopped = false; // 是被拦下来的；这时翻开书，就记一次“改成了读书”
  async function renderStop() {
    const q = new URLSearchParams(location.search), box = $('#stop'), c = X ? await X.get(null) : {}, left = (c.allowUntil || 0) - Date.now();
    if (q.get('from') !== 'bilibili') {
      if (left > 0) {
        box.innerHTML = `<div class="stop"><span>B 站还能看 ${Math.ceil(left / 6e4)} 分钟。</span> <button class="link" id="stopNow">现在就收</button></div>`;
        $('#stopNow').onclick = async () => { await X.set({ allowUntil: 0 }); box.innerHTML = ''; };
      }
      return;
    }
    history.replaceState(null, '', location.pathname); // 刷新时不再重复算一次
    stopped = true;
    await bump(d => d.stop = (d.stop || 0) + 1);
    const n = +q.get('n') || 0,
      over = c.allowMin && left <= 0 && left > -18e5,
      books = await DB.all('books'), last = books.filter(b => b.lastRead).sort((a, b) => b.lastRead - a.lastRead)[0];
    const to = /^https?:\/\/([\w-]+\.)*(bilibili\.com|b23\.tv)\//.test(q.get('to') || '') ? q.get('to') : 'https://www.bilibili.com/';
    const read = () => last ? openBook(last.id) : books.length ? $('#shelf').scrollIntoView({ behavior: 'smooth' }) : $('#fileIn').click();
    box.innerHTML = `<div class="stop"><h2>${over ? `说好的 ${c.allowMin} 分钟到了` : `你刚才想打开 B 站${n > 1 ? `，今天第 ${n} 次了` : ''}`}</h2><div class="mut">${over && c.why ? `你是去看「${esc(c.why)}」的，看完了吗？` : last ? '要不先读两页？上次停在下面这一段。' : '要不先挑一本书？'}</div>
      <div id="stopAct"><div class="row" style="margin-top:14px"><button class="pri" data-read>${last ? '接着读' : books.length ? '去书架看看' : '放一本书进来'}</button></div>
      ${X ? '<div class="row" style="margin-top:16px"><span class="sm mut">还是想看：</span><button data-min="5">5 分钟</button><button data-min="15">15 分钟</button><button data-min="30">30 分钟</button><input id="why" style="flex:1 1 200px" placeholder="想看什么（可以不写），到点提醒你"></div>' : ''}</div></div>`;
    let timer;
    const first = $('#stopAct').innerHTML;
    const go = min => { // 选了时长就开始倒数，数完自动打开；倒数时随时能反悔
      const why = $('#why').value.trim(), end = Date.now() + 1e4;
      $('#stopAct').innerHTML = `<div class="count"><b>10</b><div><div>数完就打开 B 站，看 ${min} 分钟${why ? `：${esc(why)}` : ''}。</div><div class="prog"><i></i></div></div></div><button class="pri" data-read>不看了，去读书</button>`;
      const tick = async () => {
        if (!$('#stopAct') || document.body.dataset.v !== 'lib') { clearInterval(timer); if ($('#stopAct')) $('#stopAct').innerHTML = first; return; } // 中途去干别的了，就不再打扰
        const s = Math.ceil((end - Date.now()) / 1000);
        if (s > 0) {
          $('#stopAct b').textContent = s;
          $('#stopAct .prog i').style.width = (10 - s + 1) * 10 + '%';
          return;
        }
        clearInterval(timer);
        stopped = false;
        await X.set({ allowUntil: Date.now() + min * 6e4, allowMin: min, why });
        await bump(d => d.stopGo = (d.stopGo || 0) + 1);
        $('#stopAct').innerHTML = `正在打开… <a href="${esc(to)}">没反应就点这里</a>`;
        location.href = to;
      };
      timer = setInterval(tick, 250);
    };
    box.onclick = e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.read != null) { clearInterval(timer); read(); }
      if (b.dataset.min) go(+b.dataset.min);
    };
    box.onkeydown = e => { if (e.target.id === 'why' && e.key === 'Enter' && !e.isComposing) go(15); };
  }

  /* ========== 切换页面 ========== */
  function show(v) {
    const from = document.body.dataset.v;
    closeMk();
    if (from === 'read' && v !== 'read') { board?.end(); savePos.flush(); flushRead().then(() => v === 'lib' && renderLib()); }
    document.body.dataset.v = v;
    document.body.classList.toggle('reading', v === 'read');
    document.body.classList.remove('quiet');
    $$('.view').forEach(x => x.classList.toggle('on', x.id === 'v-' + v));
    $$('nav button').forEach(b => b.classList.toggle('on', b.dataset.v === v));
    ({ lib: renderLib, notes: renderNotes, review: renderReview, set: renderSet })[v]?.();
    if (v === 'read') { if (!history.state?.read) history.pushState({ read: 1 }, ''); } else scrollTo(0, 0);
  }
  $$('nav button').forEach(b => b.onclick = () => show(b.dataset.v));
  addEventListener('popstate', () => { if (document.body.dataset.v === 'read') show('lib'); }); // 手机的返回手势：从书里退回书房

  (async () => {
    await DB.open();
    applyLook();
    if (history.state?.read) history.replaceState(null, '');
    await renderStop();
    show('lib');
    updateDue();
    Sync.run();
    if ('serviceWorker' in navigator && /^http/.test(location.protocol)) navigator.serviceWorker.register('sw.js').catch(() => { }); // 手机离线也能打开
    window.zz = { DB, cur, S, Sync };
  })();
}
