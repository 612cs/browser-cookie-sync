import test from 'node:test'
import assert from 'node:assert/strict'
import {migrate, makePair, matches, saveRoute, signature, selectedKeys, siteList, ranked} from '../routes.js'
import {endpoint, rollback} from '../cookie-utils.js'

const db = migrate({})
const pair = makePair('https://dev.test/app/?secret=1','localhost:3000/app/')
const item = {name:'联调',star:true,refresh:true}
const c = {name:'theme',domain:'dev.test',path:'/',hostOnly:true,storeId:'0',value:'private'}
const saved = saveRoute(db,item,pair,[signature(c)])
const first = saved.routes[0]

test('只保留路径和选择标识，查询参数及值不进入本地库',()=>{
  assert.equal(first.to,'http://localhost:3000/app/')
  assert.doesNotMatch(JSON.stringify(saved),/private|secret/)
  assert.ok(matches(first,pair))
  assert.ok(!matches(first,makePair(first.to,first.from)))
  assert.throws(()=>endpoint('https://*.test/'))
})
test('旧地址去重，不猜测历史组合方向',()=>{
  const old=migrate({history:['https://a.test/a','https://a.test/b','file:///a']})
  assert.deepEqual(old.recent,['https://a.test'])
  assert.deepEqual(old.routes,[])
})
test('改名保留选择，路径或方向变化清除选择',()=>{
  const renamed=saveRoute(saved,{...first,name:'新名'},pair)
  assert.deepEqual(renamed.routes[0].keys,first.keys)
  for(const next of [makePair(first.to,first.from),makePair(first.from+'a',first.to)]) {
    assert.deepEqual(saveRoute(saved,first,next).routes[0].keys,[])
  }
})
test('已一致项保留记忆，取消勾选移除记忆，新增键需手选',()=>{
  const prior=[signature(c)]
  assert.deepEqual(selectedKeys([{cookie:c}],[],prior),prior)
  assert.deepEqual(selectedKeys([{cookie:c,details:{}}],[],prior),[])
  assert.notEqual(signature({...c,path:'/new'}),prior[0])
  assert.notEqual(signature({...c,domain:'.test'}),prior[0])
})
test('网站选择合并当前页、收藏、标签页，忽略内部页面和路径',()=>{
  const sites=siteList({...saved,sites:[{url:'https://dev.test',name:'源'}]},'https://dev.test',
    [{url:'chrome://settings/'},{url:'https://dev.test/a'},{url:'https://other.test/a?x=y'}])
  assert.equal(sites.length,3)
  assert.equal(sites[0].name,'源')
  assert.equal(sites[1].url,'https://other.test')
})
test('当前网站相关组合优先，匿名最近记录限十条，置顶保留',()=>{
  let data=saved
  for(let n=0;n<16;n++) data=saveRoute(data,{name:''},makePair('https://a'+n+'.test','localhost:8888'),[],n)
  assert.equal(data.routes.length,11)
  assert.equal(ranked(data.routes,'https://a8.test')[0].from,'https://a8.test/')
  assert.equal(ranked(data.routes,'')[0].id,first.id)
})
test('撤销跳过外部修改或过期的旧项',async()=>{
  const current={...c,domain:'localhost'}
  const api={getAll:()=>[current],set:()=>assert.fail()}
  for(const row of [{cookie:{...c,value:'changed'}},{cookie:c,previous:{expirationDate:1}}]) {
    assert.deepEqual(await rollback(api,pair,[row]),[false])
  }
})
