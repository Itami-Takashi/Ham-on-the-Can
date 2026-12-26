// Run from the repo root with a disposable Miniflare installation.
// npm install --prefix <temp> miniflare@5.20261217.1
// node tools/check-worker-login.mjs <temp>/node_modules/miniflare
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'

const require = createRequire(import.meta.url)
const { Miniflare, convertV4MiniflareOptions } = require(process.argv[2] ? resolve(process.argv[2]) : 'miniflare')
const config = JSON.parse(readFileSync('wrangler.jsonc', 'utf8'))
const id = n => String(n).repeat(8) + '-0000-0000-0000-000000000000'
const env = {
  CLIENT_ID: id(1), TENANT_ID: id(2), USER_ONE: id(3), USER_TWO: id(4),
  CLIENT_SECRET: 'mock', APP_ORIGIN: 'https://site.invalid',
}
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const key = { ...publicKey.export({ format: 'jwk' }), kid: 'test', use: 'sig' }
const b64 = data => Buffer.from(JSON.stringify(data)).toString('base64url')
const tenant = 'https://login.microsoftonline.com/' + env.TENANT_ID
let nonce

// Intercept every outbound request. No real tenant, user, or network is involved.
async function mockMicrosoft(req) {
  if (req.url === tenant + '/discovery/v2.0/keys') return Response.json({ keys: [key] })
  assert.equal(req.url, tenant + '/oauth2/v2.0/token')
  assert.equal(req.method, 'POST')
  const time = Math.floor(Date.now()/1000)
  const claims = {
    iss: tenant + '/v2.0', aud: env.CLIENT_ID, nonce, sub: 'test', tid: env.TENANT_ID,
    oid: env.USER_ONE, iat: time, exp: time + 3600, nbf: time,
  }
  const data = b64({ kid: key.kid, alg: 'RS256' }) + '.' + b64(claims)
  return Response.json({ id_token: data + '.' + sign('RSA-SHA256', Buffer.from(data), privateKey).toString('base64url') })
}

const mf = new Miniflare(await convertV4MiniflareOptions({ workers: [{
  name: config.name,
  compatibilityDate: config.compatibility_date,
  compatibilityFlags: config.compatibility_flags,
  modules: [config.main, 'server/identity.mjs'].map(path => ({
    type: 'ESModule', path, contents: readFileSync(path, 'utf8'),
  })),
  d1Databases: config.d1_databases.map(db => db.binding),
  bindings: env,
  outboundService: mockMicrosoft,
}] }))

try {
  const db = await mf.getD1Database('DB', config.name)
  // D1 exec accepts one SQL statement per line.
  await db.exec(readFileSync('schema.sql', 'utf8').replace(/^--.*$/mg, '').replace(/\s+/g, ' ').replaceAll(';', ';\n').trim())
  const api = env.APP_ORIGIN + '/api/'
  const headers = { Origin: env.APP_ORIGIN, 'Content-Type': 'application/json' }
  const start = await mf.dispatchFetch(api + 'start', { method: 'POST', headers, body: '{}' })
  assert.equal(start.status, 200, 'start')
  const { url, ticket } = await start.json()
  const params = new URL(url).searchParams
  nonce = params.get('nonce')
  assert.ok(nonce)
  const callback = await mf.dispatchFetch(api + 'callback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code: 'mock', state: params.get('state') }).toString(),
  })
  assert.equal(callback.status, 200, 'callback')
  const proof = callback.headers.get('set-cookie').split(';')[0]
  const finish = await mf.dispatchFetch(api + 'finish', {
    method: 'POST', headers: { ...headers, Cookie: proof }, body: JSON.stringify({ ticket }),
  })
  assert.equal(finish.status, 200, 'finish')
  const session = finish.headers.get('set-cookie').split(';')[0]
  const me = await mf.dispatchFetch(api + 'me', { headers: { Cookie: session } })
  assert.equal(me.status, 200, 'session')
  assert.equal((await me.json()).user, '1')
  console.log('Worker sign-in passed from start through authenticated session')
} finally {
  await mf.dispose()
}
