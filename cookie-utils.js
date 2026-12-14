// Path 参与 Cookie 匹配，保留尾斜杠。拒绝带账号、密码的地址。
export function endpoint(input) {
  const raw = input.trim()
  if (!/^https?:\/\/[^/\\\s]/i.test(raw)) throw Error('请输入完整的 HTTP 或 HTTPS 地址')
  const url = new URL(raw)
  if (url.hostname.includes('*')) throw Error('请填写具体主机，不能使用通配符')
  if (url.username || url.password) throw Error('地址不能包含账号或密码')
  url.search = url.hash = ''
  return url
}

export function route(from, to) {
  const source = endpoint(from)
  const target = endpoint(to)
  if (source.hostname === target.hostname) throw Error('两端主机相同，Cookie 不按端口隔离')
  const origins = [source, target].map(u => u.protocol + '//' + u.hostname + '/*')
  return { source, target, origins }
}

export function loopback(host) {
  return ['localhost', '127.0.0.1', '[::1]'].includes(host) || host.endsWith('.localhost')
}

function pathMatches(path, url) {
  return url.pathname === path || url.pathname.startsWith(path.endsWith('/') ? path : path + '/')
}

export function sameContent(a, b) {
  return ['value', 'secure', 'sameSite', 'httpOnly', 'expirationDate'].every(k => a[k] === b[k])
}

function key(c) {
  return JSON.stringify([c.storeId, c.name, c.path])
}

// 所有写入均限于目标 host。合并后会争用同一个键的行必须阻止。
export function plan(source, target, url, now = Date.now() / 1000) {
  const counts = new Map()
  for (const c of source) {
    if (!c.partitionKey) counts.set(key(c), (counts.get(key(c)) || 0) + 1)
  }
  return source.map(cookie => {
    const {name, path, secure, expirationDate, storeId, value, sameSite, httpOnly} = cookie
    const block = label => ({cookie, label})
    if (cookie.partitionKey) return block('分区 Cookie')
    if (expirationDate != null && expirationDate <= now) return block('已过期')
    if (!pathMatches(path, url)) return block('目标路径不匹配')
    if (secure && url.protocol !== 'https:' && !loopback(url.hostname)) return block('需要 HTTPS')
    if (counts.get(key(cookie)) > 1) return block('源键冲突')
    const matches = target.filter(c => !c.partitionKey && key(c) === key(cookie))
    if (matches.some(c => !c.hostOnly || c.domain !== url.hostname)) return block('域作用域冲突')
    const previous = matches[0]
    if (previous && sameContent(cookie, previous)) return block('一致')
    const details = {url: url.href, storeId, name, path, value, secure, sameSite, httpOnly}
    if (expirationDate != null) details.expirationDate = expirationDate
    return {cookie, details, previous, label: previous ? '覆盖' : '新增'}
  })
}

function unchanged(a, b) {
  return a === b || Boolean(a && b && a.domain === b.domain && a.hostOnly === b.hostOnly &&
    key(a) === key(b) && sameContent(a, b))
}

export async function preview(api, pair) {
  const [src, dst] = await Promise.all([pair.source, pair.target].map(u => api.getAll({url:u.href})))
  return plan(src, dst, pair.target)
}

export async function applySelection(api, pair, selected) {
  const fresh = await preview(api, pair)
  if (!selected.length || selected.some(row => !row.details || !fresh.some(next =>
    next.details && unchanged(row.cookie, next.cookie) && unchanged(row.previous, next.previous)))) {
    throw Error('Cookie 已变化，请重新预览')
  }
  return Promise.all(selected.map(async row => {
    try {
      const result = await api.set(row.details)
      return Boolean(result && result.hostOnly && result.domain === pair.target.hostname &&
        key(result) === key(row.cookie) && sameContent(result, row.cookie))
    } catch {
      return false
    }
  }))
}

// 只撤销本次已确认、且仍保持写入结果的键。用过期时间精确删除新建的 host-only 项。
export async function rollback(api, pair, written) {
  const target = await api.getAll({url:pair.target.href})
  return Promise.all(written.map(async ({cookie, previous, details}) => {
    const matches = target.filter(c => !c.partitionKey && key(c) === key(cookie))
    const current = matches[0]
    if (matches.length !== 1 || !current.hostOnly || current.domain !== pair.target.hostname ||
      !sameContent(current, cookie)) return false
    if (previous?.expirationDate != null && previous.expirationDate <= Date.now()/1000) return false
    const restore = {...details}
    if (previous) {
      for (const field of ['value','secure','httpOnly','sameSite']) restore[field] = previous[field]
      if (previous.session || previous.expirationDate == null) delete restore.expirationDate
      else restore.expirationDate = previous.expirationDate
    } else {
      restore.value = ''
      restore.expirationDate = 1
    }
    try {
      await api.set(restore)
      const after = await api.getAll({url:details.url, name:cookie.name})
      const found = after.find(c => !c.partitionKey && c.hostOnly && key(c) === key(cookie))
      return unchanged(found, previous)
    } catch { return false }
  }))
}
