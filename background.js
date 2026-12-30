/* 浏览器扩展的后台，做两件事：打开 B 站时先回到知止；点图标打开知止。设置在知止的「设置」页里。
   （预加载的页面 frameId 不是 0，不会误拦；真正打开时会再触发一次。） */
const DEF = { on: true, allowUntil: 0, freeOn: false, freeStart: '21:00', freeEnd: '23:00', day: '', n: 0 };
const mins = s => { const [h, m] = s.split(':').map(Number); return h * 60 + (m || 0); };
function free(c) {
  if (!c.freeOn) return false;
  const d = new Date(), m = d.getHours() * 60 + d.getMinutes(), a = mins(c.freeStart), b = mins(c.freeEnd);
  return a <= b ? m >= a && m < b : m >= a || m < b;
}
chrome.webNavigation.onBeforeNavigate.addListener(async d => {
  if (d.frameId !== 0) return;
  const c = { ...DEF, ...(await chrome.storage.local.get(null)) };
  if (!c.on || Date.now() < c.allowUntil || free(c)) return;
  const day = new Date().toDateString(), n = c.day === day ? c.n + 1 : 1;
  await chrome.storage.local.set({ day, n });
  chrome.tabs.update(d.tabId, { url: chrome.runtime.getURL('index.html') + `?from=bilibili&n=${n}&to=${encodeURIComponent(d.url)}` });
}, { url: [{ hostSuffix: 'bilibili.com' }, { hostSuffix: 'b23.tv' }] });
/* 放行期间，图标上显示还剩几分钟 */
async function badge() {
  const { allowUntil = 0 } = await chrome.storage.local.get('allowUntil'), left = Math.ceil((allowUntil - Date.now()) / 6e4);
  chrome.action.setBadgeText({ text: left > 0 ? String(left) : '' });
  if (left > 0) chrome.alarms.create('badge', { delayInMinutes: 1 });
}
chrome.storage.onChanged.addListener(c => { if (c.allowUntil) badge(); });
chrome.alarms.onAlarm.addListener(badge);
/* 点图标：已经开着就切过去，没开就新开一个 */
chrome.action.onClicked.addListener(async () => {
  const open = (await chrome.runtime.getContexts({ contextTypes: ['TAB'] }))[0];
  if (!open) return chrome.tabs.create({ url: 'index.html' });
  await chrome.tabs.update(open.tabId, { active: true });
  chrome.windows.update(open.windowId, { focused: true });
});
