import { endpoint, route } from './cookie-utils.js'

export function origin(input) {
  try { return endpoint(input).origin } catch { return '' }
}

export function address(input) {
  const text = input.trim()
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/i.test(text)) return 'http://' + text
  return text
}

export function makePair(from, to) {
  return route(address(from), address(to))
}

export function signature(c) {
  return JSON.stringify([c.storeId, c.domain, c.hostOnly, c.name, c.path])
}

export function matches(item, pair) {
  return item.from === pair.source.href && item.to === pair.target.href
}

export function ranked(items, current) {
  const related = r => Number([origin(r.from), origin(r.to)].includes(current))
  return [...items].sort((a,b) => related(b)-related(a) ||
    Number(b.star)-Number(a.star) || b.used-a.used)
}

export function migrate(old) {
  if (old.version === 4) return old
  const recent = old.history || (old.semanticsVersion >= 2 ?
    [old.lastSourceUrl,old.lastTargetUrl] : [old.lastTargetUrl,old.lastSourceUrl])
  return {version:4, routes:[], sites:[], recent:[...new Set(recent.map(origin).filter(Boolean))]}
}

// 同一方向和路径只存一份。换地址时不能继承旧环境的选择。
export function saveRoute(db, draft, pair, selected = null, now = Date.now()) {
  const same = db.routes.find(r => matches(r, pair))
  if (same && draft.id && same.id !== draft.id) throw Error('已存在相同地址组合，请直接编辑原组合')
  const previous = db.routes.find(r => r.id === draft.id) || same
  const keep = previous && matches(previous, pair)
  const saved = {
    id: previous?.id || crypto.randomUUID(), name:draft.name.trim(),
    from:pair.source.href, to:pair.target.href,
    refresh:!!draft.refresh, star:!!draft.star, used:selected ? now : previous?.used || 0,
    keys:selected || (keep ? previous.keys : [])
  }
  const others = db.routes.filter(r => r.id !== saved.id)
  const pinned = others.filter(r => r.star || r.name)
  const recent = ranked(others.filter(r => !r.star && !r.name), '').slice(0, saved.star || saved.name ? 10 : 9)
  return {...db, routes:[saved,...pinned,...recent]}
}

export function selectedKeys(rows, chosen, oldKeys) {
  // 暂时一致或不可写的行不应遗忘。用户主动取消的可写行则移除。
  const writable = new Set(rows.filter(r => r.details).map(r => signature(r.cookie)))
  return [...new Set([...oldKeys.filter(k => !writable.has(k)), ...chosen.map(r => signature(r.cookie))])].slice(-250)
}

export function siteList(db, current, tabs = []) {
  const result = new Map()
  function add(url, note) {
    const key = origin(url)
    if (key && !result.has(key)) result.set(key,{url:key,note})
  }
  add(current,'当前页')
  for (const s of db.sites) add(s.url,'收藏')
  for (const tab of tabs) add(tab.url,'已打开')
  for (const r of ranked(db.routes,current)) {
    add(r.from,'组合')
    add(r.to,'组合')
  }
  for (const url of db.recent) add(url,'最近')
  return [...result.values()].map(s => ({...s,...db.sites.find(i => i.url === s.url)}))
}
