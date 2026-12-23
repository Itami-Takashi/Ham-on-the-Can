import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { icon } from '../tools/icons.mjs'

const read = file => readFileSync(new URL('../public/'+file, import.meta.url), 'utf8')
test('launch from home screen with correctly sized PNGs and a same-scope start', () => {
  const manifest = JSON.parse(read('manifest.webmanifest'))
  assert.equal(manifest.start_url, '/')
  assert.equal(manifest.scope, '/')
  assert.equal(manifest.display, 'standalone')
  assert.match(read('index.html'), /apple-touch-icon" href="\/icons\/180.png"/)
  for (const size of [180,192,512]) {
    const bytes = icon(size)
    assert.equal(bytes.subarray(0,8).toString('hex'), '89504e470d0a1a0a')
    assert.equal(bytes.readUInt32BE(16),size)
    assert.equal(bytes.readUInt32BE(20),size)
    if (size!==180) assert(manifest.icons.some(item=>item.src==='/icons/'+size+'.png' && item.sizes===size+'x'+size))
  }
})

test('service worker caches study material and retries missing lessons, never intercepting account data', async () => {
  const origin='https://test.invalid'
  const listeners={}, saved=new Map(), counts=[]
  const cache={
    addAll: async files=>files.forEach(req=>saved.set(req.path,true)),
    match: async path=>saved.get(path), put: async (path,data)=>saved.set(path,data),
    keys: async ()=>[...saved.keys()].map(path=>({url:origin+path}))
  }
  let published=false,claimed=false
  const removed=[],requests=[]
  const first = Promise.withResolvers()
  const worker = {
    location:{origin}, addEventListener(key,fn){listeners[key]=fn},
    clients:{claim(){claimed=true},matchAll:async()=>[{postMessage:data=>counts.push(data.readings)}]}
  }
  runInNewContext(read('sw.js'), {
    self:worker, Request:class {constructor(path){this.path=path}}, URL, AbortSignal,
    caches:{open:async()=>cache,keys:async()=>['ham100-old','unrelated'],delete:async name=>removed.push(name)},
    fetch:async (path,options)=> {
      if (typeof path!=='string') return Response.json({reading:'on demand'})
      requests.push([path,options.signal])
      if (path.endsWith('001.json')) await first.promise
      if (!published && path.endsWith('100.json')) return new Response('missing',{status:404})
      return Response.json({reading:'example'})
    }
  })
  let result
  const event={waitUntil(p){result=p}}
  listeners.install(event)
  await result
  assert(!saved.has('/index.html'))
  listeners.activate(event)
  // Even a hung reading request must never hold the activation promise open.
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(requests.length,0)
  await result
  assert.equal(claimed,true)
  assert.deepEqual(removed,['ham100-old'])
  listeners.message({...event,data:'download'})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(requests.length,6)
  assert(requests.every(([,signal])=>signal instanceof AbortSignal))
  assert.deepEqual(counts,[])
  first.resolve()
  await result
  assert.deepEqual(counts,[99])
  for (const key of ['/','/app.js','/study.js','/data/lessons.json','/data/questions.json','/figures/T-3.svg','/data/readings/001.json']) assert(saved.has(key),key)
  published=true
  listeners.message({...event,data:'retry'})
  await result
  assert.deepEqual(counts,[99,100])
  let intercepted
  const request=(url,method='GET')=>listeners.fetch({request:{url,method},respondWith(p){intercepted=p}})
  request(origin+'/api/me')
  request(origin+'/api/progress','PUT')
  request(origin+'/api/finish','POST')
  request(origin+'/api/callback?code=example')
  request('https://other.invalid/')
  assert.equal(intercepted,undefined)
  request(origin+'/index.html')
  assert.equal(await intercepted,saved.get('/'))
  request(origin+'/data/readings/100.json')
  assert.deepEqual(await (await intercepted).json(),{reading:'example'})
  saved.delete('/data/readings/033.json')
  request(origin+'/data/readings/033.json')
  assert.deepEqual(await (await intercepted).json(),{reading:'on demand'})
  assert.deepEqual(await saved.get('/data/readings/033.json').json(),{reading:'on demand'})
})

test('account can show installation, unsynced logout and storage errors in the same dialog', async () => {
  const ui={}, root={querySelector:()=>null}
  let focused=0
  const popup={
    open:false,
    showModal(){assert(!this.open,'dialog already open');this.open=true},
    close(){this.open=false},
    querySelector(){return {focus(){focused++}}}
  }
  const context={
    document:{
      querySelector:sel=>sel==='#app'?root:sel==='#popup'?popup:null,
      addEventListener(key,fn){ui[key]=fn}
    },
    window:{addEventListener(){}},navigator:{},scrollTo(){},
    localStorage:{getItem:()=>null,removeItem(){}},
    setTimeout(){},clearTimeout(){},AbortController,
    fetch:async()=>new Response('',{status:401})
  }
  runInNewContext(read('app.js'),context)
  await new Promise(resolve=>setImmediate(resolve))
  const click=action=>ui.click({target:{closest:()=>({dataset:{action}})}})
  await click('account')
  await click('install')
  assert.match(popup.innerHTML,/Install Ham 100/)
  await click('dismiss')
  await click('account')
  await click('logout')
  assert.match(popup.innerHTML,/Erase my local progress/)
  context.trouble()
  assert.match(popup.innerHTML,/Signal jammed/)
  assert.equal(focused,3)
})

test('reading download follows service worker control and retries on reconnect during sign-in', async () => {
  const events={}, posted=[], root={querySelector:()=>null}
  const worker={
    addEventListener(key,fn){events[key]=fn}, register:async()=>({}),ready:Promise.resolve({})
  }
  const context={
    document:{querySelector:sel=>sel==='#app'?root:null,addEventListener(){}},
    window:{addEventListener(key,fn){events[key]=fn}},navigator:{serviceWorker:worker},
    localStorage:{getItem:key=>key==='ham100:ticket'?'ticket':null},
    scrollTo(){},setTimeout(){},clearTimeout(){},AbortController,
    fetch:async()=>new Response('',{status:401})
  }
  runInNewContext(read('app.js'),context)
  assert.match(root.innerHTML,/On standby/)
  await new Promise(resolve=>setImmediate(resolve))
  worker.controller={postMessage:data=>posted.push(data)}
  events.controllerchange()
  events.online()
  assert.deepEqual(posted,['download','retry'])
})

test('installed app prompts for a code and accepts a retry after a separate browser callback', async () => {
  const values=new Map(), root={querySelector:()=>null}, ui={}, queue=[], requests=[]
  const dom={
    querySelector(sel){return sel==='#app'?root:sel==='#popup'?{close(){}}:null},
    addEventListener(key,fn){ui[key]=fn}
  }
  const context={
    document:dom, window:{addEventListener(){},open(){return null}}, navigator:{},
    localStorage:{getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)},
    scrollTo(){},setTimeout(fn,ms){if(ms<10000)queue.push(fn)},clearTimeout(){},URL,AbortController,
    fetch:async (url,options)=>{
      requests.push([url,options.body && JSON.parse(options.body)])
      if(url==='/api/start') return Response.json({url:'https://login.microsoftonline.com/example',ticket:'private-test-ticket'})
      if(url==='/api/finish') return options.body.includes('code') ? new Response('',{status:403}) : Response.json({needsCode:true},{status:202})
      return new Response('',{status:401})
    }
  }
  runInNewContext(read('app.js'),context)
  await new Promise(resolve=>setImmediate(resolve))
  assert.match(root.innerHTML,/Sign in with Microsoft/)
  const click=action=>ui.click({target:{closest:()=>({dataset:{action}})}})
  await click('login')
  assert.match(root.innerHTML,/Open Microsoft sign-in/)
  assert.doesNotMatch(root.innerHTML,/private-test-ticket/)
  await queue.shift()()
  assert.match(root.innerHTML,/Finish signing in/)
  await context.finish('012345')
  assert.deepEqual(requests.at(-1),['/api/finish',{ticket:'private-test-ticket',code:'012345'}])
  assert.match(root.innerHTML,/Incorrect code/)
  await click('cancel')
  assert.equal(values.size,0)
})
