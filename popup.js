import { endpoint, route, loopback, preview, applySelection } from './cookie-utils.js'

const $ = id => document.getElementById(id)
const storage = chrome.storage.local
let pair, items = [], history = [], busy = false

function message(text = '', warning = false) {
  $('status').textContent = text
  $('status').classList.toggle('warning', warning)
}

function remember(origins) {
  history = [...new Set(origins)].slice(0, 10)
  $('recent').replaceChildren(...history.map(origin => new Option(origin, origin)))
  $('from').value = history[0] || ''
  $('to').value = history[1] || ''
}

function edit() {
  pair = null
  items = []
  $('rows').replaceChildren()
  $('search').value = ''
  $('preview').hidden = true
  $('check').hidden = false
  message()
}

function lock(value) {
  busy = value
  $('fields').disabled = value || Boolean(pair)
  for (const id of ['forget','check','edit','select','clear','search']) $(id).disabled = value
  $('rows').inert = value
  $('write').disabled = value || !items.some(i => i.box.checked)
}

function update() {
  const query = $('search').value.trim().toLowerCase()
  const chosen = items.filter(i => i.box.checked)
  for (const {row, data:{cookie}} of items) {
    row.hidden = ![cookie.name, cookie.path].some(s => s.toLowerCase().includes(query))
  }
  const visible = items.filter(i => !i.row.hidden)
  const hidden = chosen.filter(i => i.row.hidden).length
  const overwrites = chosen.filter(i => i.data.previous).length
  $('summary').textContent = '显示 ' + visible.length + ' / ' + items.length + ' · 已选 ' + chosen.length
  $('select').disabled = !visible.some(i => !i.box.disabled && !i.box.checked)
  $('clear').disabled = !chosen.length
  $('write').disabled = !chosen.length
  $('write').textContent = chosen.length ? '确认同步 ' + chosen.length + ' 项' : '请选择 Cookie'
  const host = pair.target.hostname
  $('notice').textContent = [
    pair.target.protocol === 'http:' && !loopback(host) && '目标使用明文 HTTP',
    chosen.length && ('写入 ' + host),
    overwrites && ('覆盖 ' + overwrites + ' 项'),
    hidden && ('含筛选外 ' + hidden + ' 项')
  ].filter(Boolean).join(' · ')
}

function render(data) {
  const {cookie:c, details, label} = data
  const row = document.createElement('label')
  const box = document.createElement('input')
  box.type = 'checkbox'
  box.disabled = !details
  box.onchange = update
  const text = document.createElement('span')
  const name = document.createElement('b')
  name.textContent = c.name || '（无名称）'
  const meta = document.createElement('small')
  meta.textContent = [c.domain + c.path, c.secure && 'Secure', c.httpOnly && 'HttpOnly',
    c.sameSite !== 'unspecified' && c.sameSite].filter(Boolean).join(' · ')
  text.append(name, meta)
  const badge = document.createElement('em')
  badge.textContent = label
  badge.className = data.previous ? 'warning' : details ? 'enabled' : ''
  row.append(box, text, badge)
  return {row, box, data}
}

$('swap').onclick = () => {
  const from = $('from').value
  $('from').value = $('to').value
  $('to').value = from
  message()
}
$('edit').onclick = () => { edit(); lock(false); $('from').focus() }
$('search').oninput = update
$('select').onclick = () => {
  for (const {row, box} of items) if (!row.hidden && !box.disabled) box.checked = true
  update()
}
$('clear').onclick = () => {
  for (const {box} of items) box.checked = false
  update()
}

$('route').onsubmit = async event => {
  event.preventDefault()
  if (busy || pair) return
  let next
  try {
    next = route($('from').value, $('to').value)
  } catch (e) {
    return message(e instanceof TypeError ? '请检查地址格式' : e.message, true)
  }
  lock(true)
  message('正在检查站点权限…')
  try {
    if (!await chrome.permissions.request({origins:next.origins})) {
      return message('授权已取消，未读取或写入 Cookie', true)
    }
    const rows = await preview(chrome.cookies, next)
    if (!rows.length) return message('源地址没有可用 Cookie，请检查登录状态和路径')
    pair = next
    $('from').value = pair.source.href
    $('to').value = pair.target.href
    items = rows.map(render)
    $('rows').replaceChildren(...items.map(i => i.row))
    $('preview').hidden = false
    $('check').hidden = true
    message()
  } catch {
    edit()
    message('无法读取，请检查站点授权与地址', true)
  } finally {
    lock(false)
    if (pair) update()
  }
}

$('write').onclick = async () => {
  if (busy || !pair) return
  lock(true)
  message('正在复核并写入，请保持窗口打开…')
  const selected = items.filter(i => i.box.checked).map(i => i.data)
  const {source, target} = pair
  try {
    const results = await applySelection(chrome.cookies, pair, selected)
    const count = results.filter(Boolean).length
    const failed = selected.filter((_, i) => !results[i]).map(i => i.cookie.name)
    edit()
    message('已确认写入 ' + count + ' 项。' + (failed.length ?
      '未确认：' + failed.join('、') + '。请重新预览。' : '请刷新目标页面。'), !!failed.length)
    if (count) {
      remember([source.origin, target.origin, ...history])
      try { await storage.set({history}) }
      catch { $('status').append(' 地址记录保存失败。') }
    }
  } catch {
    edit()
    message('Cookie 已变化或权限失效，请重新预览', true)
  } finally {
    lock(false)
  }
}

$('forget').onclick = async () => {
  if (!confirm('清除本插件的全部地址记录并撤销站点授权？已写入的 Cookie 会保留。')) return
  edit()
  lock(true)
  try {
    await storage.clear()
    remember([])
    const {origins} = await chrome.permissions.getAll()
    if (origins?.length && !await chrome.permissions.remove({origins})) throw Error()
    message('已清除记录并撤销站点授权')
  } catch {
    message('清理未完成，请检查扩展的站点权限', true)
  } finally { lock(false) }
}

async function init() {
  lock(true)
  try {
    const old = await storage.get(null)
    const recent = old.history || (old.semanticsVersion >= 2 ?
      [old.lastSourceUrl, old.lastTargetUrl] : [old.lastTargetUrl, old.lastSourceUrl])
    remember(recent.flatMap(item => {
      try { return [endpoint(item).origin] } catch { return [] }
    }))
    const legacy = Object.keys(old).filter(k => k !== 'history')
    if (legacy.length) {
      await storage.set({history})
      await storage.remove(legacy)
    }
  } catch { message('未能加载地址记录', true) }
  finally { lock(false) }
}
init()
