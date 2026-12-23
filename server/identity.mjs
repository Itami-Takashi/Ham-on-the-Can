// Single tenant OAuth authorization code flow, with the Worker as confidential client.
const encoder = new TextEncoder()
const guid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i

function encode(bytes) {
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

function decode(s) {
  return Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0))
}

export const random = () => encode(crypto.getRandomValues(new Uint8Array(32)))
export const digest = async text => encode(new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text))))
export const now = () => Math.floor(Date.now() / 1000)

export function configured(env) {
  return [env.TENANT_ID, env.CLIENT_ID, env.USER_ONE, env.USER_TWO].every(v => guid.test(v)) &&
    env.USER_ONE.toLowerCase() !== env.USER_TWO.toLowerCase() &&
    !!env.CLIENT_SECRET && /^https:\/\/[^/]+$/.test(env.APP_ORIGIN)
}

const authority = env => 'https://login.microsoftonline.com/' + env.TENANT_ID.toLowerCase()
const common = env => ({
  client_id: env.CLIENT_ID.toLowerCase(),
  redirect_uri: env.APP_ORIGIN + '/api/callback',
  scope: 'openid profile',
})

// Keep a stable partition for each directory identity even if the allowlist changes.
export const learners = env => [env.USER_ONE, env.USER_TWO]
  .map(oid => (env.TENANT_ID + '/' + oid).toLowerCase())

export async function loginURL(env, state, nonce, verifier) {
  const params = new URLSearchParams({
    ...common(env), state, nonce,
    code_challenge: await digest(verifier), code_challenge_method: 'S256',
    response_type: 'code', response_mode: 'form_post', prompt: 'select_account',
  })
  return authority(env) + '/oauth2/v2.0/authorize?' + params
}

async function microsoft(url, init) {
  const response = await fetch(url, { ...init, redirect: 'error', signal: AbortSignal.timeout(12000) })
  if (!response.ok) throw Error('Microsoft sign-in unavailable')
  return response.json()
}

export async function authenticate(env, code, pending) {
  const tenant = authority(env)
  const { id_token } = await microsoft(tenant + '/oauth2/v2.0/token', {
    method: 'POST',
    body: new URLSearchParams({
      ...common(env), code, client_secret: env.CLIENT_SECRET,
      code_verifier: pending.verifier, grant_type: 'authorization_code',
    }),
  })
  const parts = id_token.split('.')
  if (parts.length !== 3) return null
  const [header, body, signature] = parts
  const read = s => JSON.parse(new TextDecoder('utf-8', {fatal: true}).decode(decode(s)))
  const { alg, kid } = read(header)
  if (alg !== 'RS256' || !kid || typeof kid !== 'string') return null

  const issuer = tenant + '/v2.0'
  const { keys } = await microsoft(tenant + '/discovery/v2.0/keys')
  const jwk = keys.find(k => k.kid === kid && k.use === 'sig' && k.kty === 'RSA' &&
    (!k.issuer || k.issuer.replace('{tenantid}', env.TENANT_ID.toLowerCase()) === issuer))
  if (!jwk) return null
  const scheme = 'RSASSA-PKCS1-v1_5'
  const key = await crypto.subtle.importKey('jwk', jwk, {name: scheme, hash: 'SHA-256'}, false, ['verify'])
  if (!await crypto.subtle.verify(scheme, key, decode(signature), encoder.encode(header + '.' + body))) return null

  const c = read(body)
  if (c.iss !== issuer || c.aud !== env.CLIENT_ID.toLowerCase() ||
      c.tid !== env.TENANT_ID.toLowerCase() || c.nonce !== pending.nonce ||
      !Number.isInteger(c.exp) || c.exp <= now() ||
      !Number.isInteger(c.nbf) || c.nbf > now() + 60 ||
      !Number.isInteger(c.iat) || c.iat > now() + 60 || !c.sub || !guid.test(c.oid)) return null
  return learners(env).find(id => id.endsWith('/' + c.oid.toLowerCase())) ?? null
}
