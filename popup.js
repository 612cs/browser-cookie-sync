import { preview, applySelection, loopback, rollback } from './cookie-utils.js'
import { makePair, matches, origin, ranked, signature, siteList, saveRoute, selectedKeys, migrate } from './routes.js'

const $ = id => document.getElementById(id)
const storage = chrome.storage.local
let db, current = '', screen, backTo, field, tabs = [], draft, pair, items = [], undoState, timer
const icons = {
  settings:'M4 6h8m4 0h4M4 12h3m4 0h9M4 18h10m4 0h2M12 4v4m-5 2v4m7 2v4',
  edit:'M14 5l5 5M4 20l5-1L21 7l-5-5L4 14z'
}
function icon(key) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg')
  const path = document.createElementNS(svg.namespaceURI,'path')
  svg.setAttribute('viewBox','0 0 24 24')
  for (const [k,v] of Object.entries({d:icons[key],stroke:'currentColor',fill:'none','stroke-width':1.8,'stroke-linejoin':'round','stroke-linecap':'round'})) path.setAttribute(k,v)
  svg.append(path)
  return svg
}
function el(tag, text, cls = '') {
  const node = document.createElement(tag)
  node.className = cls
  node.textContent = text
  return node
}
function button(text, cls, handler, title = text) {
  const b = el('button',text,cls)
  b.type = 'button'
  b.title = title
  b.setAttribute('aria-label',title)
  b.onclick = handler
  return b
}
function message(text = '', warn = false) {
  $('status').textContent = text
  $('status').classList.toggle('warn',warn)
}
function dropUndo() {
  clearTimeout(timer)
  undoState = null
  $('undo').hidden = true
}
function show(id) {
  if (screen === 'done') dropUndo()
  if (screen === 'picker') tabs = []
  screen = id
  message()
  for (const section of document.querySelectorAll('section')) section.hidden = section.id !== id
  if (id !== 'preview') {
    items = []
    pair = null
    $('rows').replaceChildren()
  }
  window.scrollTo(0,0)
}
async function run(action) {
  const main = document.querySelector('main')
  if (main.inert) return
  main.inert = true
  message()
  try { await action() }
  catch { message('操作未完成，请检查浏览器权限并重试。',true) }
  finally { main.inert = false }
}
async function persist(next) {
  await storage.set({data:next})
  db = next
}
const alias = url => db.sites.find(s => s.url === origin(url))?.name || new URL(url).host
const title = r => r.name || alias(r.from) + ' → ' + alias(r.to)
const includes = (query,...parts) => parts.some(s => s.toLowerCase().includes(query.trim().toLowerCase()))
function age(time) {
  const minutes = Math.floor((Date.now()-time)/60000)
  if (!time) return '未使用'
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return minutes+' 分钟前'
  if (minutes < 1440) return Math.floor(minutes/60)+' 小时前'
  return Math.floor(minutes/1440)+' 天前'
}

function home() {
  if (!db.routes.length) return editor()
  show('home')
  $('current').hidden = !current
  $('current').replaceChildren(el('b','当前页'),el('span',current))
  $('find').hidden = db.routes.length < 4
  $('find').value = ''
  cards()
}
function tile(url) {
  const host = new URL(url).hostname
  const mark = el('span',host[0].toUpperCase(),'tile')
  mark.dataset.tone = String([...host].reduce((n,c)=>n+c.charCodeAt(0),0)%4)
  mark.setAttribute('aria-hidden','true')
  return mark
}
function cards() {
  const list = $('cards')
  list.replaceChildren()
  for (const r of ranked(db.routes,current)) {
    if (!includes($('find').value,title(r),r.from,r.to,alias(r.from),alias(r.to))) continue
    const card = el('div','','card')
    const info = button('','info',()=>start(r,'home'), title(r)+'，预览 '+r.from+' → '+r.to)
    const name = el('strong',title(r),'clip')
    if (r.star) name.prepend(el('span','★ ','pin'))
    const detail = el('small',new URL(r.from).host+' → '+new URL(r.to).host,'clip')
    info.append(name,detail,el('small',age(r.used)+(r.keys.length?' · 已记住 '+r.keys.length+' 项':''),'clip'))
    const edit = button('','icon',()=>editor(r),'编辑 '+title(r))
    edit.append(icon('edit'))
    card.append(tile(r.from),info,edit,button('预览','previewBtn',()=>start(r,'home')))
    list.append(card)
  }
  if (!list.children.length) list.append(el('p','未找到组合，请换个关键词','empty'))
}
$('find').oninput = cards
$('new').onclick = () => editor()
$('temporary').onclick = () => editor(null,false)
$('settings').append(icon('settings'))
$('settings').onclick = () => {
  if (document.querySelector('main').inert) return
  if (screen === 'prefs') return home()
  show('prefs')
}

function editor(r = null, keep = true) {
  show('editor')
  field = 'from'
  draft = r || {}
  $('heading').textContent = r?.id ? '编辑组合' : keep ? '新建同步组合' : '临时同步'
  $('editor').querySelector('.back').hidden = !db.routes.length
  $('from').value = r?.from ?? db.recent[0] ?? ''
  $('to').value = r?.to ?? (current && origin($('from').value)!==current ? current : db.recent[1] || '')
  $('name').value = r?.name || ''
  $('refresh').checked = !!r?.refresh
  $('star').checked = !!r?.star
  $('keep').checked = keep
  $('config').hidden = !keep
  $('delete').hidden = !r?.id
  shortcuts()
}
function shortcuts() {
  const quick = $('quick')
  quick.replaceChildren()
  for (const s of siteList(db,current).slice(0,4)) {
    const b = button((s.url===current?'当前 · ':'')+alias(s.url),'clip',()=>{
      const dest = !$('from').value ? 'from' : !$('to').value ? 'to' : field || 'from'
      $(dest).value = s.url
      $(dest).focus()
    },'填入地址 '+s.url)
    quick.append(b)
  }
}
$('keep').onchange = () => { $('config').hidden = !$('keep').checked }
$('swap').onclick = () => {
  const from = $('from').value
  $('from').value = $('to').value
  $('to').value = from
  message()
}
function formData() {
  return {id:draft.id,from:$('from').value,to:$('to').value,name:$('name').value,
    refresh:$('refresh').checked,star:$('star').checked}
}
function validate(r) {
  try {
    const next = makePair(r.from,r.to)
    if ($('keep').checked && db.routes.some(other => other.id !== r.id && matches(other,next))) {
      message('已有同方向组合，请返回首页使用原组合。',true)
      return
    }
    return next
  } catch (e) { message(e instanceof TypeError?'请检查地址格式':e.message,true) }
}
$('save').onclick = () => run(async()=>{
  const r = formData(), next = validate(r)
  if (!next) return
  await persist(saveRoute(db,r,next))
  home()
  message('已保存组合。预览后可选择需要同步的项。')
})
$('delete').onclick = () => run(async()=>{
  if (!confirm('删除此组合及勾选记录？不会删除 Cookie。')) return
  await persist({...db,routes:db.routes.filter(r => r.id !== draft.id)})
  home()
})

function picker(side) {
  field = side
  show('picker')
  $('pickerTitle').textContent = side ? (side==='from'?'选择源网站':'选择目标网站') : '收藏网站'
  $('siteSearch').value = ''
  sites()
  $('siteSearch').focus()
}
for (const side of ['from','to']) {
  $(side).onfocus = () => { field = side }
  $(side==='from'?'pickFrom':'pickTo').onclick = () => picker(side)
}
$('manage').onclick = () => picker(null)
$('siteSearch').oninput = sites
$('tabs').onclick = () => run(async()=>{
  if (!await chrome.permissions.request({permissions:['tabs']})) return message('未授权。仍可手动输入或使用收藏。')
  tabs = (await chrome.tabs.query({currentWindow:true})).filter(t => !t.incognito).map(t=>({url:origin(t.url)}))
  sites()
})
$('addSite').onclick = () => run(async()=>{
  const url = origin(prompt('网站地址（含 http:// 或 https://）') || '')
  if (!url) return message('未添加。请填写完整的网站地址。',true)
  const name = prompt('网站名称',alias(url))
  if (!name?.trim()) return
  await persist({...db,sites:[{url,name:name.trim().slice(0,40)},...db.sites.filter(s=>s.url!==url)]})
  $('siteSearch').value = ''
  sites()
})
function sites() {
  const list = $('sites')
  list.replaceChildren()
  for (const s of siteList(db,current,tabs)) {
    const name = alias(s.url)
    if (!includes($('siteSearch').value,s.url,name)) continue
    const line = el('div','','site')
    const favorite = db.sites.some(x=>x.url===s.url)
    const rename = () => run(async()=>{
      const input = prompt('网站名称（留空取消收藏）',s.name || new URL(s.url).host)
      if (input == null) return
      const rest = db.sites.filter(x=>x.url!==s.url)
      if (input.trim()) rest.unshift({url:s.url,name:input.trim().slice(0,40)})
      await persist({...db,sites:rest})
      sites()
    })
    const info = button('','info',()=> {
      if (!field) return rename()
      $(field).value = s.url
      show('editor')
      shortcuts()
      $(field).focus()
    },name+' '+s.url)
    info.append(el('strong',name,'clip'),el('small',s.note+' · '+s.url,'clip'))
    line.append(tile(s.url),info,button(favorite?'★':'☆',favorite?'pin':'icon',rename,favorite?'管理收藏':'收藏网站'))
    list.append(line)
  }
  if (!list.children.length) list.append(el('p','没有匹配网站。可从标签页选择或返回手动填写。','empty'))
}

function render(data, keys) {
  const {cookie:c,details,label} = data
  const row = el('label','')
  const box = document.createElement('input')
  box.type = 'checkbox'
  box.disabled = !details
  box.checked = !!details && keys.includes(signature(c))
  box.onchange = update
  const text = el('span','')
  const meta = [c.domain+c.path,c.secure&&'Secure',c.httpOnly&&'HttpOnly',
    c.sameSite!=='unspecified'&&c.sameSite].filter(Boolean).join(' · ')
  text.append(el('b',c.name||'（无名称）'),el('small',meta))
  row.append(box,text,el('em',label,data.previous?'warn':details?'add':''))
  return {row,box,data}
}
function update() {
  for (const {row,data:{cookie}} of items) row.hidden = !includes($('search').value,cookie.name,cookie.path)
  const chosen = items.filter(i=>i.box.checked)
  const visible = items.filter(i=>!i.row.hidden)
  const hidden = chosen.filter(i=>i.row.hidden).length
  const overwrites = chosen.filter(i=>i.data.previous).length
  $('stats').textContent = '显示 '+visible.length+' / '+items.length+' · 已选 '+chosen.length+' · 覆盖 '+overwrites
  if (!visible.length) $('stats').textContent = '没有匹配项 · 已选 '+chosen.length
  $('select').disabled = !visible.some(i=>!i.box.disabled&&!i.box.checked)
  $('clear').disabled = !chosen.length
  const empty = !items.some(i=>i.data.details)
  $('write').disabled = !chosen.length
  $('write').textContent = chosen.length ? '确认同步 '+chosen.length+' 项' : empty?'没有可写入的差异':'请选择 Cookie'
  const http = pair.target.protocol==='http:' && !loopback(pair.target.hostname)
  $('notice').classList.toggle('warn',!!(http||hidden||overwrites))
  $('notice').textContent = [http&&'明文 HTTP',hidden&&('含筛选外 '+hidden+' 项'),
    chosen.length&&('写入 '+pair.target.hostname),draft.refresh&&'完成后尝试刷新',
    !chosen.length&&empty&&'一致或受限项已跳过'].filter(Boolean).join(' · ')
}
$('search').oninput = update
$('select').onclick = () => {
  for (const {row,box} of items) if (!row.hidden && !box.disabled) box.checked = true
  update()
}
$('clear').onclick = () => {
  for (const {box} of items) box.checked = false
  update()
}
$('form').onsubmit = e => {
  e.preventDefault()
  start(formData(),'editor')
}
function start(r, from) {
  if (from==='home') $('keep').checked = true
  const next = validate(r)
  if (!next) return
  return run(async()=>{
    message('正在检查站点授权…')
    if (!await chrome.permissions.request({origins:next.origins})) return message('授权已取消，未读写 Cookie。',true)
    const rows = await preview(chrome.cookies,next)
    if (!rows.length) return message('源地址没有可用 Cookie，请检查登录状态和路径。',true)
    const same = $('keep').checked && db.routes.find(item=>matches(item,next))
    draft = {...r,from:next.source.href,to:next.target.href,keys:same?.keys||[]}
    backTo = from
    show('preview')
    pair = next
    $('flow').replaceChildren()
    for (const [label,url] of [['源',pair.source],['目标',pair.target]]) {
      const line = el('div','','route')
      line.append(el('small',label),el('span',url.href))
      $('flow').append(line)
    }
    items = rows.sort((a,b)=>Number(!!b.details)-Number(!!a.details)).map(row=>render(row,draft.keys))
    $('rows').replaceChildren(...items.map(i=>i.row))
    $('rows').scrollTop = 0
    $('search').value = ''
    update()
  })
}
$('edit').onclick = () => editor(draft,$('keep').checked)

async function refreshTarget(target) {
  const matching = (await chrome.tabs.query({currentWindow:true})).filter(t=>!t.incognito && origin(t.url)===target.origin)
  if (matching.length!==1) return '匹配到 '+matching.length+' 个目标标签页，请手动刷新。'
  const tab = await chrome.tabs.get(matching[0].id)
  if (origin(tab.url)!==target.origin || tab.pendingUrl) return '页面正在跳转，请手动刷新。'
  await chrome.tabs.reload(tab.id)
  return '已请求刷新目标页。'
}

$('write').onclick = () => run(async()=>{
  const selected = items.filter(i=>i.box.checked).map(i=>i.data)
  if (!selected.length) return
  message('正在复核，请保持弹窗打开…')
  let results
  try { results = await applySelection(chrome.cookies,pair,selected) }
  catch {
    editor(draft,$('keep').checked)
    return message('Cookie 已变化或权限失效，未写入。请重新预览。',true)
  }
  const written = selected.filter((_,i)=>results[i])
  const failed = selected.filter((_,i)=>!results[i])
  const report = $('report')
  report.replaceChildren(el('h3','已确认写入 '+written.length+' / '+selected.length+' 项'),el('p',pair.target.href))
  if (failed.length) report.append(el('p','未确认：'+failed.map(r=>r.cookie.name+r.cookie.path).join('、')+'。请检查目标协议与站点权限，再预览核对。'))
  if (written.length && $('keep').checked) {
    try {
      const keys = selectedKeys(items.map(i=>i.data),selected,draft.keys)
      await persist(saveRoute(db,draft,pair,keys))
    } catch { report.append(el('p','组合保存失败，已写入的项不受影响。')) }
  }
  if (written.length) {
    let note = '请手动刷新目标页。'
    if (draft.refresh && !failed.length) {
      try { note = await refreshTarget(pair.target) } catch { /* 目标页可能已关闭 */ }
    }
    report.append(el('p',note))
    undoState = {pair,written,until:Date.now()+30000}
    $('undo').hidden = false
    report.append(el('p','仅本页停留期间可在 30 秒内撤销。已变化的项会跳过。'))
    timer = setTimeout(dropUndo,30000)
  } else dropUndo()
  show('done')
})
$('undo').onclick = () => run(async()=>{
  if (!undoState || Date.now()>=undoState.until) return dropUndo()
  const {pair,written} = undoState
  dropUndo()
  const results = await rollback(chrome.cookies,pair,written)
  const count = results.filter(Boolean).length
  $('report').replaceChildren(el('h3','已撤销 '+count+' / '+written.length+' 项'),
    el('p',count===written.length?'请刷新目标页。':'部分项已变化或被浏览器拒绝，请重新预览。'))
})

function back() {
  if (screen==='picker') {
    show(field?'editor':'prefs')
    shortcuts()
  } else if (screen==='preview' && backTo==='editor') editor(draft,$('keep').checked)
  else home()
}
for (const b of document.querySelectorAll('.back')) b.onclick = back
document.onkeydown = e => {
  if (e.isComposing || e.keyCode===229 || document.querySelector('main').inert) return
  if (e.key==='Escape' && screen!=='home' && !(screen==='editor'&&!db.routes.length)) {
    e.preventDefault()
    back()
  }
  if (!['ArrowUp','ArrowDown'].includes(e.key)) return
  const selector = {home:'#cards .info',picker:'#sites .info',preview:'#rows label:not([hidden]) input:enabled'}[screen]
  if (!selector) return
  const nodes = [...document.querySelectorAll(selector)]
  if (!nodes.length) return
  e.preventDefault()
  const index = nodes.indexOf(document.activeElement)
  nodes[index<0?0:(index+(e.key==='ArrowUp'?-1:1)+nodes.length)%nodes.length].focus()
}
$('revoke').onclick = () => run(async()=>{
  await chrome.permissions.remove({permissions:['tabs']})
  tabs = []
  message('已关闭标签页访问。')
})
$('forget').onclick = () => run(async()=>{
  if (!confirm('删除全部组合、网站和记录并撤销可选授权？已写入的 Cookie 会保留。')) return
  await storage.clear()
  db = migrate({})
  tabs = []
  home()
  const grants = await chrome.permissions.getAll()
  const ok = await chrome.permissions.remove({origins:grants.origins||[],permissions:grants.permissions.filter(p=>p==='tabs')})
  message(ok?'已清除记录和可选授权。':'记录已清除，请核对浏览器权限。',!ok)
})
async function init() {
  try {
    const old = await storage.get(null)
    db = migrate(old.data || old)
    if (!old.data && Object.keys(old).length) {
      await persist(db)
      await storage.remove(Object.keys(old))
    }
    const [tab] = await chrome.tabs.query({active:true,currentWindow:true})
    current = origin(tab?.url)
    home()
    document.querySelector('main').inert = false
  } catch { message('无法加载本地记录，请重新打开插件。',true) }
}
init()
