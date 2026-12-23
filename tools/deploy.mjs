// Run from the repository root. No cloud writes unless --remote is supplied.
import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { configured } from '../server/identity.mjs'

const remote = process.argv[2] === '--remote'
if (process.argv.length > 3 || (!remote && process.argv[2] !== '--dry-run')) {
  throw Error('Choose --dry-run or --remote')
}

const config = JSON.parse(readFileSync('wrangler.jsonc', 'utf8'))
const id = process.env.D1_DATABASE_ID
if (remote) {
  if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id)) throw Error('Set D1_DATABASE_ID')
  let secrets
  try { secrets = JSON.parse(readFileSync('.secrets.json', 'utf8')) }
  catch { throw Error('Missing or invalid .secrets.json') }
  if (!configured(secrets) || Object.keys(secrets).length !== 6) throw Error('Check the six sign-in settings')
  config.d1_databases[0].database_id = id
} else {
  config.d1_databases[0].database_id = '00000000-0000-0000-0000-000000000000'
}
writeFileSync('wrangler.local.jsonc', JSON.stringify(config, null, 2))

function run(command, args, shell = false) {
  const result = spawnSync(command, args, {stdio: 'inherit', shell})
  if (result.status !== 0) throw Error('Failed to run ' + command)
}

function wrangler(...args) {
  // Only fixed, public command arguments. Secret values never go into the shell.
  run('npx', ['--yes', 'wrangler@4.177.0', ...args, '--config', 'wrangler.local.jsonc'], process.platform === 'win32')
}

run(process.execPath, ['tools/icons.mjs'])
if (remote) {
  wrangler('d1', 'execute', 'DB', '--remote', '--file', 'schema.sql', '--yes')
  wrangler('deploy', '--secrets-file', '.secrets.json')
} else {
  wrangler('deploy', '--dry-run')
}
