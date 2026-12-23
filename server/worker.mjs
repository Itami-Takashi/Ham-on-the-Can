import { authenticate, configured, digest, learners, loginURL, now, random } from './identity.mjs'

const lifetime = 90 * 86400
const windowSeconds = 600
const sessionName = '__Host-study'
const proofName = '__Host-proof'
const headers = {
  'Cache-Control': 'private, no-store',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'X-Content-Type-Options': 'nosniff',
}

function cookie(name, value, seconds) {
  return name + '=' + value + '; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=' + seconds
}

function token(request, name) {
  const value = (request.headers.get('cookie') ?? '').split(';')
    .map(s => s.trim()).find(v => v.startsWith(name + '='))?.slice(name.length + 1)
  return valid(value) ? value : ''
}

const valid = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{43}$/.test(value)
const send = (value, status = 200) => Response.json(value, {headers, status})
const failure = status => send({ok: false}, status)
const query = (env, sql, ...args) => env.DB.prepare(sql).bind(...args)

async function start(env) {
  const ticket = random(), state = random(), nonce = random(), verifier = random()
  await env.DB.batch([
    query(env, 'DELETE FROM pending WHERE expires <= ?', now()),
    query(env, 'DELETE FROM sessions WHERE expires <= ?', now()),
    query(env, 'INSERT INTO pending(ticket,state,nonce,verifier,expires) VALUES(?,?,?,?,?)',
      await digest(ticket), state, nonce, verifier, now() + windowSeconds),
  ])
  return send({url: await loginURL(env, state, nonce, verifier), ticket})
}

function page(pin) {
  const message = pin
    ? '<h1>One last flush</h1><p>Return to Ham on the Can 100. If it asks for a code, use this one.</p>' +
      '<h2>' + pin + '</h2><p>Never share this code. Only enter it in the app where you started signing in.</p>' +
      '<p>Using the installed app? Reopen its home screen icon. Otherwise, return to the original tab or <a href="/">open the app</a>.</p>'
    : '<h1>Sign-in unsuccessful</h1><p>Check your account and restart sign-in from the app.</p>'
  return new Response('<!doctype html><html lang="en"><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1"><title>Ham on the Can 100</title>' +
    '<main>' + message + '</main></html>', {
    headers: {...headers, 'Content-Type': 'text/html; charset=utf-8'}, status: pin ? 200 : 403,
  })
}

async function callback(env, form) {
  const state = form.get('state'), code = form.get('code')
  if (!valid(state)) return page()
  // Rotate state before the network round trip. Only the first callback may claim it.
  const pending = await query(env,
    'UPDATE pending SET state=? WHERE state=? AND expires>? RETURNING *',
    random(), state, now()).first()
  if (!pending) return page()
  let learner = null
  if (code) {
    try { learner = await authenticate(env, code, pending) }
    catch { /* Keep token exchange details off the page and out of logs. */ }
  }
  if (!learner) {
    await query(env, 'DELETE FROM pending WHERE ticket=?', pending.ticket).run()
    return page()
  }
  // A forwarded Microsoft link must not give its sender a session. The original
  // app needs proof from the callback browser, even when iOS isolates cookies.
  const proof = random()
  const pin = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0')
  const saved = await query(env,
    'UPDATE pending SET learner=?, proof=?, pin=? WHERE ticket=? AND expires>? RETURNING ticket',
    learner, await digest(proof), await digest(pending.ticket + pin), pending.ticket, now()).first()
  if (!saved) return page()
  const response = page(pin)
  response.headers.set('Set-Cookie', cookie(proofName, proof, windowSeconds))
  return response
}

async function finish(request, env, {ticket, code}) {
  if (!valid(ticket)) return failure(410)
  const hash = await digest(ticket)
  const row = await query(env, 'SELECT learner, proof, pin FROM pending WHERE ticket=? AND expires>? AND attempts<5',
    hash, now()).first()
  if (!row) return failure(410)
  if (!row.learner) return send({needsCode: false}, 202)
  if (!learners(env).includes(row.learner)) return failure(410)
  if (row.proof !== await digest(token(request, proofName))) {
    if (code === undefined) return send({needsCode: true}, 202)
    if (typeof code !== 'string' || !/^\d{6}$/.test(code) || row.pin !== await digest(hash + code)) {
      const result = await query(env,
        'UPDATE pending SET attempts=attempts+1 WHERE ticket=? AND attempts<5 RETURNING attempts', hash).first()
      return failure(result && result.attempts < 5 ? 403 : 410)
    }
  }
  const claimed = await query(env,
    'DELETE FROM pending WHERE ticket=? AND expires>? AND attempts<5 RETURNING learner', hash, now()).first()
  if (!claimed) return failure(410)
  const secret = random()
  await env.DB.batch([
    query(env, 'INSERT OR IGNORE INTO learners(learner) VALUES(?)', claimed.learner),
    query(env, 'DELETE FROM sessions WHERE digest=?', await digest(token(request, sessionName))),
    query(env, 'INSERT INTO sessions(digest,learner,expires) VALUES(?,?,?)',
      await digest(secret), claimed.learner, now() + lifetime),
  ])
  const response = send({ok: true})
  response.headers.append('Set-Cookie', cookie(sessionName, secret, lifetime))
  response.headers.append('Set-Cookie', cookie(proofName, '', 0))
  return response
}

async function readProgress(env, user, learner) {
  const other = learners(env).find(id => id !== learner)
  const mine = await query(env, 'SELECT progress,version FROM learners WHERE learner=?', learner).first()
  const rival = await query(env, 'SELECT stats FROM learners WHERE learner=?', other).first()
  return send({user, version: mine.version, state: JSON.parse(mine.progress), other: JSON.parse(rival?.stats ?? null)})
}

async function save(env, user, learner, request, body) {
  if (request.headers.get('X-Study-User') !== user || body.user !== user) return failure(401)
  const {version, state, stats} = body
  if (!Number.isSafeInteger(version) || version < 0 || !state || typeof state !== 'object' ||
      Array.isArray(state) || !stats) return failure(400)
  const {completed, correct, attempts, best} = stats
  if (![completed, correct, attempts, best].every(n => Number.isSafeInteger(n) && n >= 0) ||
      completed > 100 || correct > attempts || best > 35) return failure(400)
  // Only these four numbers ever leave the signed-in learner's partition.
  const summary = JSON.stringify({completed, correct, attempts, best})
  const result = await query(env,
    'UPDATE learners SET progress=?,stats=?,version=version+1 WHERE learner=? AND version=? RETURNING version',
    JSON.stringify(state), summary, learner, version).first()
  return result ? send(result) : failure(409)
}

async function readBody(request, limit) {
  const decoder = new TextDecoder('utf-8', {fatal: true})
  let size = 0, text = ''
  if (request.body) {
    for await (const chunk of request.body) {
      size += chunk.byteLength
      if (size > limit) return null
      text += decoder.decode(chunk, {stream: true})
    }
  }
  return text + decoder.decode()
}

async function route(request, env) {
  if (!configured(env) || !env.DB) return failure(503)
  const {pathname, origin} = new URL(request.url)
  if (origin !== env.APP_ORIGIN) return failure(403)
  const path = request.method + ' ' + pathname
  const type = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase()
  if (path === 'POST /api/callback') {
    if (type !== 'application/x-www-form-urlencoded') return failure(415)
    const form = await readBody(request, 65536)
    return form === null ? failure(413) : callback(env, new URLSearchParams(form))
  }

  let body
  if (path !== 'GET /api/me') {
    if (!['POST /api/start','POST /api/finish','PUT /api/progress','POST /api/logout'].includes(path)) return failure(404)
    if (request.headers.get('Origin') !== origin) return failure(403)
    if (type !== 'application/json') return failure(415)
    try {
      const text = await readBody(request, path === 'PUT /api/progress' ? 1048576 : 2048)
      if (text === null) return failure(413)
      body = JSON.parse(text)
      if (!body || typeof body !== 'object' || Array.isArray(body)) return failure(400)
    } catch { return failure(400) }
    if (path === 'POST /api/start') return start(env)
    if (path === 'POST /api/finish') return finish(request, env, body)
  }

  const secret = token(request, sessionName)
  if (path === 'POST /api/logout') {
    await query(env, 'DELETE FROM sessions WHERE digest=?', await digest(secret)).run()
    const response = send({ok: true})
    response.headers.set('Set-Cookie', cookie(sessionName, '', 0))
    return response
  }
  if (!secret) return failure(401)
  const session = await query(env, 'SELECT learner FROM sessions WHERE digest=? AND expires>?',
    await digest(secret), now()).first()
  const slot = learners(env).indexOf(session?.learner)
  if (slot < 0) return failure(401)
  const user = String(slot + 1)
  return path === 'GET /api/me' ? readProgress(env, user, session.learner) :
    save(env, user, session.learner, request, body)
}

export default {
  async fetch(request, env) {
    try { return await route(request, env) }
    catch { return failure(503) }
  },
}
