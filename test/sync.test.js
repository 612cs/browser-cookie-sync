import test from 'node:test'
import assert from 'node:assert/strict'
import {endpoint, route, plan, applySelection} from '../cookie-utils.js'

const pair = route('https://dev.example.test/app/', 'https://local.example.test/app/')
const cookie = {domain:pair.source.hostname, storeId:'0', name:'theme', value:'blue',
  hostOnly:true, secure:true, sameSite:'lax', httpOnly:false, path:'/'}
const dest = {...cookie, domain:pair.target.hostname}
const row = (src={}, dst=[], url=pair.target) => plan([{...cookie,...src}], dst, url)[0]

test('保留路径，移除 query 和 hash，授权不包含端口', () => {
  assert.equal(endpoint('https://a.test/app/?x=1#foo').href,'https://a.test/app/')
  assert.deepEqual(route('http://localhost:3000','https://a.test').origins,
    ['http://localhost/*','https://a.test/*'])
})
test('拒绝危险地址和同主机端口互拷', () => {
  for (const s of ['file:///tmp','javascript:x','https://a:b@a.test','http:///bad','']) {
    assert.throws(()=>endpoint(s))
  }
  assert.throws(()=>route('https://a.test','http://A.TEST:8080'))
})
test('区分新增、覆盖、一致及属性差异', () => {
  assert.equal(row().label,'新增')
  assert.equal(row({},[dest]).label,'一致')
  for (const diff of [{value:'red'}, {secure:false}, {httpOnly:true}, {sameSite:'strict'}, {expirationDate:4e9}]) {
    assert.equal(row({},[{...dest,...diff}]).label,'覆盖')
  }
})
test('仅写目标主机，保留安全属性、路径与有效期', () => {
  const {details} = row({hostOnly:false, path:'/app/', expirationDate:4e9, httpOnly:true})
  assert.equal(details.domain,undefined)
  assert.equal(details.path,'/app/')
  assert.equal(details.httpOnly,true)
  assert.equal(details.expirationDate,4e9)
  assert.equal(details.secure,true)
})
test('不降级，不放宽 Path，不跨分区', () => {
  assert.ok(!row({},[],endpoint('http://x.test')).details)
  assert.ok(row({},[],endpoint('http://localhost:3000')).details.secure)
  for (const diff of [{path:'/ap'}, {partitionKey:{}}, {expirationDate:1}]) assert.ok(!row(diff).details)
})
test('冲突行全部禁用', () => {
  assert.ok(plan([cookie,{...cookie,domain:'.example.test'}],[],pair.target).every(x=>!x.details))
  assert.ok(!row({},[{...dest,hostOnly:false}]).details)
})
test('源或目标在预览后变化时整批停止', async () => {
  for (const [src,dst] of [[[],[]],[[cookie],[dest]],[[{...cookie,value:'changed'}],[]]]) {
    let calls = 0
    const api = {getAll:({url})=>url===pair.source.href?src:dst,set:()=>calls++}
    await assert.rejects(applySelection(api,pair,[row()]),/重新预览/)
    assert.equal(calls,0)
  }
})
test('部分失败、返回空值或属性不符不得报成功', async () => {
  const src = ['a','b','c','d','e'].map(name=>({...cookie,name}))
  const api = {
    getAll:({url})=>url===pair.source.href?src:[],
    set:({name})=>{
      if (name==='b') throw Error()
      if (name==='c') return null
      if (name==='d') return {...dest,name,secure:false}
      assert.notEqual(name,'e')
      return {...dest,name}
    }
  }
  assert.deepEqual(await applySelection(api,pair,plan(src,[],pair.target).slice(0,4)),[true,false,false,false])
})
