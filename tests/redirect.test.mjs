import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

test('Workers supports redirect rejection on Microsoft token and signing key requests', () => {
  const config = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'))
  assert.ok(config.compatibility_flags?.includes('fetch_redirect_error'))
})
