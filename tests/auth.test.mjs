import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import worker from '../server/worker.mjs'

const origin = 'https://radio.invalid'
const id = n => String(n).repeat(8) + '-0000-0000-0000-000000000000'
const { privateKey, publicKey } = generateKeyPairSync('rsa', {modulusLength: 2048})
const key = {...publicKey.export({format:'jwk'}), kid: 'test', use: 'sig'}
const b64 = data => Buffer.from(JSON.stringify(data)).toString('base64url')

function database(db) {
  return {
    prepare: sql => ({
      bind: (...params) => ({
        first: async () => db.prepare(sql).get(...params) ?? null,
        run: async () => db.prepare(sql).run(...params),
      }),
    }),
    batch: async queries => Promise.all(queries.map(q => q.run())),
  }
}

function setup(t) {
  const db = new DatabaseSync(':memory:')
  db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'))
  t.after(() => db.close())
  const env = {
    APP_ORIGIN: origin, TENANT_ID: id(1), CLIENT_ID: id(2), CLIENT_SECRET: 'fixture',
    USER_ONE: id(3), USER_TWO: id(4), DB: database(db),
  }
  let params, changes, badSignature
  const tenant = 'https://login.microsoftonline.com/' + env.TENANT_ID
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    calls.push(url)
    if (url === tenant + '/discovery/v2.0/keys') return Response.json({keys: [key]})
    assert.equal(url, tenant + '/oauth2/v2.0/token')
    assert.equal(opts.body.get('code'), 'mock')
    assert.equal(opts.body.get('client_secret'), env.CLIENT_SECRET)
    const challenge = createHash('sha256').update(opts.body.get('code_verifier')).digest('base64url')
    assert.equal(challenge, params.get('code_challenge'))
    const time = Math.floor(Date.now() / 1000)
    const claims = {iss: tenant + '/v2.0', aud: env.CLIENT_ID, nonce: params.get('nonce'), sub: 'test',
      tid: env.TENANT_ID, oid: env.USER_ONE, iat: time, exp: time + 60, nbf: time, ...changes}
    const data = b64({kid:key.kid, alg:'RS256'}) + '.' + b64(claims)
    const sig = sign('RSA-SHA256', Buffer.from(data), privateKey)
    if (badSignature) sig[0] ^= 1
    return Response.json({id_token: data + '.' + sig.toString('base64url')})
  })

  async function call(path, body, cookie = '', headers = {}) {
    const request = new Request(origin + '/api/' + path, {
      method: path === 'me' ? 'GET' : path === 'progress' ? 'PUT' : 'POST',
      headers: {cookie, 'Content-Type': 'application/json', Origin: origin, ...headers},
      body: body instanceof URLSearchParams ? body : JSON.stringify(body),
    })
    const res = await worker.fetch(request, env)
    assert.match(res.headers.get('cache-control'), /no-store/)
    return res
  }
  async function start() {
    const {url,ticket} = await (await call('start', {})).json()
    params = new URL(url).searchParams
    assert.equal(params.get('redirect_uri'), origin + '/api/callback')
    assert.equal(params.get('response_mode'), 'form_post')
    assert.equal(params.get('code_challenge_method'), 'S256')
    assert.ok(!url.includes(ticket))
    return ticket
  }
  function callback(overrides = {}, tamper = false, state = params.get('state')) {
    changes = overrides
    badSignature = tamper
    return call('callback', new URLSearchParams({code:'mock', state}), '', {
      'Content-Type': 'application/x-www-form-urlencoded', Origin: 'https://login.microsoftonline.com',
    })
  }
  async function login(oid) {
    const ticket = await start()
    const cb = await callback({oid})
    assert.equal(cb.status, 200)
    const completed = await call('finish', {ticket}, cb.headers.get('set-cookie').split(';')[0])
    assert.equal(completed.status, 200)
    const session = completed.headers.getSetCookie()[0]
    assert.match(session, /^__Host-study=.+; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=7776000/)
    return session.split(';')[0]
  }
  return {db, call, env, calls, start, callback, login}
}

test('separate iOS cookie jars require proof, single use ticket, persistent revocable session', async t => {
  const {call, callback, start, db, calls} = setup(t)
  const ticket = await start()
  assert.deepEqual(await (await call('finish', {ticket})).json(), {needsCode:false})
  assert.equal((await callback({},false,'A'.repeat(43))).status,403)
  assert.equal(calls.length, 0)
  const page = await callback()
  assert.equal(page.status, 200)
  assert.equal((await callback()).status,403)
  const code = (await page.text()).match(/<h2>(\d{6})<\/h2>/)[1]
  const pending = await call('finish', {ticket})
  assert.equal(pending.status,202)
  assert.deepEqual(await pending.json(), {needsCode:true})
  const done = await call('finish', {ticket, code})
  const cookie = done.headers.getSetCookie()[0].split(';')[0]
  assert.equal((await call('finish', {ticket, code})).status,410)
  assert.deepEqual(await (await call('me', undefined, cookie)).json(), {user:'1', version:0, state:null, other:null})
  assert.notEqual(db.prepare('SELECT digest FROM sessions').get().digest, cookie.split('=')[1])
  assert.equal((await call('logout', {}, cookie)).status,200)
  assert.equal((await call('me', undefined, cookie)).status,401)
})

test('closed to unlisted identities, altered tokens, invalid claims and expired sessions', async t => {
  const {start, callback, call, login, db, env} = setup(t)
  for (const change of [{oid:id(5)}, {nonce:'x'}, {tid:id(5)}, {exp:0}, {nbf:9999999999}, {aud:id(5)},
    {iss:'https://other.invalid'}, {tamper:true}]) {
    const ticket = await start()
    assert.equal((await callback(change, change.tamper)).status,403)
    assert.equal((await call('finish', {ticket})).status,410)
  }
  const cookie = await login(env.USER_ONE)
  db.exec('UPDATE sessions SET expires=0')
  assert.equal((await call('me', undefined, cookie)).status,401)
  const ticket = await start()
  db.exec('UPDATE pending SET expires=0')
  assert.equal((await callback()).status,403)
  assert.equal((await call('finish', {ticket})).status,410)
  env.CLIENT_SECRET = ''
  assert.equal((await call('start', {})).status,503)
})

test('wrong code attempts capped, foreign writes and non-JSON rejected', async t => {
  const {start, call, callback} = setup(t)
  assert.equal((await call('start', {}, '', {Origin:'https://foreign.invalid'})).status,403)
  assert.equal((await call('start', {}, '', {'Content-Type':'text/plain'})).status,415)
  const ticket = await start()
  const proof = (await callback()).headers.get('set-cookie').split(';')[0]
  for (let i=0; i<5; i++) {
    assert.equal((await call('finish',{ticket, code:'wrong'})).status, i===4 ? 410 : 403)
  }
  assert.equal((await call('finish', {ticket}, proof)).status,410)
})

test('atomic update protects stale tabs and partner only sees numeric summary', async t => {
  const {login, call, env} = setup(t)
  const one = await login(env.USER_ONE)
  const two = await login(env.USER_TWO)
  const state = {question: 24, details:['private']}
  const stats = {completed:1, correct:7, attempts:8, best:29}
  const body = {version:0,user:'1',state,stats:{...stats,hidden:state}}
  const headers = {'X-Study-User':'1'}
  assert.equal((await call('progress', body, two, headers)).status,401)
  assert.equal((await call('progress', {...body,user:'2'}, one, headers)).status,401)
  assert.equal((await call('progress', body, one)).status,401)
  assert.equal((await call('progress', {...body,stats:{...stats,best:36}}, one, headers)).status,400)
  assert.equal((await call('progress', {...body,state:{x:'x'.repeat(1048576)}}, one, headers)).status,413)
  assert.deepEqual(await (await call('progress', body, one, headers)).json(), {version:1})
  assert.equal((await call('progress', body, one, headers)).status,409)
  assert.deepEqual(await (await call('me', undefined, one)).json(), {user:'1',version:1,state,other:null})
  assert.deepEqual(await (await call('me', undefined, two)).json(), {user:'2',version:0,state:null,other:stats})
  env.USER_ONE = id(9)
  assert.equal((await call('me', undefined, one)).status,401)
})
