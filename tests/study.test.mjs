import test, {beforeEach, afterEach} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync, existsSync} from 'node:fs'
import {createStudy} from '../public/study.js'

const questions = Array.from({length: 70}, (_, i) => ({
  id: 'T' + Math.floor(i / 10) + 'ABCDE'[Math.floor(i / 2) % 5] + '0' + (i % 2 + 1),
  choices: ['Dummy', 'All these choices are correct', 'Dummy', 'Dummy'],
  answer: i % 4
}))
const lookup = new Map(questions.map(q => [q.id, q]))
const lessons = Array.from({length: 3}, (_, i) => ({
  id: i + 1, questions: questions.slice(4 * i, 4 * i + 4).map(q => q.id)
}))
const study = (remote = null, user = '1') => createStudy(user, questions, lessons, remote)
const fresh = {user: '1', version: 0, state: null, other: null}

const originals = ['fetch', 'localStorage'].map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)])
beforeEach(() => {
  const items = new Map()
  Object.defineProperty(globalThis, 'localStorage', {configurable: true, value: {
    getItem: k => items.get(k) ?? null,
    setItem: (k, v) => items.set(k, v),
    removeItem: k => items.delete(k)
  }})
  globalThis.fetch = () => { throw new Error('Offline') }
})
afterEach(() => {
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor)
    else delete globalThis[key]
  }
})

function finish(player, misses = []) {
  while (!player.state.active.finished) {
    const {index, ids, answers} = player.state.active
    const expected = lookup.get(ids[index]).answer
    if (answers.length === index) assert.equal(player.answer(misses.includes(index) ? (expected + 1) % 4 : expected), true)
    assert.equal(player.next(), true)
  }
  const result = player.state.active.score
  assert.equal(player.close(), true)
  return result
}

test('offline restart at reading, last answer and feedback preserves exact order and credits once', async () => {
  const a = study(fresh)
  assert.equal(a.start('review'), false)
  a.start('lesson')
  assert.equal(a.answer(0), false)
  assert.equal(a.next(), false)
  assert.equal(a.close(), false)
  assert.equal(a.start('exam'), false)
  assert.deepEqual(study().state, a.state)
  a.beginQuiz()
  for (let i = 0; i < 4; i++) {
    const order = a.state.active.orders[i]
    assert.deepEqual([...order].sort(), [0,1,2,3])
    assert.equal(order.at(-1), 1)
    assert.equal(a.answer(4), false)
    assert.equal(a.state.due, 0)
    assert.equal(a.answer(i), true)
    assert.equal(a.answer(i), false)
    assert.deepEqual(study().state, a.state)
    if (i < 3) a.next()
  }
  assert.equal(await a.sync(), 'offline')
  const b = study()
  assert.equal(b.state.completed, 1)
  assert.equal(b.state.due, 4)
  assert.equal(b.state.attempts, 0)
  assert.equal(b.state.active.score, 4)
  b.next()
  assert.equal(study().state.active.finished, true)
  assert.equal(b.next(), false)
  b.close()
  b.start('lesson')
  assert.equal(b.state.active.lessonId, 2)
  assert.equal(study(null, '2').state.completed, 0)
})

test('misses first, ten distinct per round, immediate retry and longer spacing after wins', t => {
  let now = 1_000_000
  t.mock.method(Date, 'now', () => now)
  const a = study()
  for (let i = 0; i < 3; ++i) {
    a.start('lesson')
    a.beginQuiz()
    finish(a, [3])
  }
  assert.equal(a.start('lesson'), false)
  assert.equal(a.state.due, 12)
  a.start('review')
  assert.deepEqual(a.state.active.ids.slice(0, 3), lessons.map(l => l.questions[3]))
  assert.equal(new Set(a.state.active.ids).size, 10)
  const miss = a.state.active.ids[8]
  assert.equal(finish(a, [8]), 9)
  assert.equal(a.state.due, 3)
  assert.equal(a.state.correct, 9)
  assert.equal(a.state.attempts, 10)
  a.start('review')
  assert.equal(a.state.active.ids[0], miss)
  assert.equal(finish(a), 3)
  assert.equal(a.state.due, 0)
  now += 86_400_000
  assert.equal(a.state.due, 12)
  a.start('review')
  finish(a)
  now += 2 * 86_400_000
  assert.equal(a.state.due, 2)
  now += 86_400_000
  assert.equal(a.state.due, 12)
})

test('exam covers all 35 groups once, keeps best raw score, leaves lessons and accuracy alone', () => {
  const a = study()
  a.start('exam')
  assert.equal(a.state.active.ids.length, 35)
  assert.equal(new Set(a.state.active.ids.map(id => id.slice(0, 3))).size, 35)
  assert.equal(finish(a, Array.from({length: 9}, (_, i) => i)), 26)
  a.start('exam')
  finish(a, Array.from({length: 10}, (_, i) => i))
  assert.deepEqual(a.state, {completed: 0, correct: 0, attempts: 0, best: 26, active: null, due: 0})
})

test('cloud saves include answer made during earlier request, fresh stats and separate student data', async () => {
  const a = study(fresh)
  a.start('lesson')
  const requests = []
  globalThis.fetch = async (url, opts) => {
    assert.equal(url, '/api/progress')
    const body = JSON.parse(opts.body)
    assert.equal(body.user, '1')
    assert.equal(opts.headers['X-Study-User'], '1')
    assert.equal(body.version, requests.length)
    requests.push(body)
    return Response.json({version: body.version + 1})
  }
  const saving = a.sync()
  a.beginQuiz()
  finish(a)
  assert.equal(a.sync(), saving)
  assert.equal(await saving, 'saved')
  assert.equal(requests.length, 2)
  assert.ok(requests[0].state.submission)
  assert.notEqual(requests[0].state.submission, requests[1].state.submission)
  assert.equal(requests[0].state.active.reading, true)
  assert.equal(requests[1].stats.completed, 1)
  const other = {completed: 3, correct: 4, attempts: 5, best: 28}
  globalThis.fetch = async url => {
    assert.equal(url, '/api/me')
    return Response.json({...fresh, other, state: requests[1].state, version: 2})
  }
  assert.equal(await a.sync(), 'saved')
  assert.deepEqual(a.other, other)
  const b = study(null, '2')
  b.start('exam')
  a.discardLocal()
  assert.equal(study().state.completed, 0)
  assert.deepEqual(study(null, '2').state, b.state)
  assert.throws(() => study(fresh, '2'), /Wrong student/)
})

test('lost response followed by more offline edits survives restart and reconnect', async () => {
  let server = fresh
  globalThis.fetch = async (url, options) => {
    if (url === '/api/me') return Response.json(server)
    const body = JSON.parse(options.body)
    if (body.version !== server.version) return new Response(null, {status: 409})
    server = {...server, state: body.state, version: body.version + 1}
    if (server.version === 1) throw new Error('Dropped connection after D1 commit')
    return Response.json({version: server.version})
  }
  const a = study()
  a.start('lesson')
  assert.equal(await a.sync(), 'offline')
  a.beginQuiz()
  a.answer(3)
  assert.equal(await study().sync(), 'saved')
  assert.deepEqual(server.state.active.answers, [3])
  assert.equal(server.version, 2)
  assert.deepEqual(study(server).state, a.state)
})

test('lost first exam save followed by 70 offline changes syncs after restart', async () => {
  let server = fresh
  let connected = true
  globalThis.fetch = async (url, options) => {
    if (!connected) throw new Error('No signal')
    if (url === '/api/me') return Response.json(server)
    const body = JSON.parse(options.body)
    if (body.version !== server.version) return new Response(null, {status: 409})
    server = {...server, state: body.state, version: server.version + 1}
    if (server.version === 1) {
      connected = false
      throw new Error('Lost response')
    }
    return Response.json({version: server.version})
  }
  const a = study(fresh)
  a.start('exam')
  assert.equal(await a.sync(), 'offline')
  for (const id of a.state.active.ids) {
    assert.ok(a.answer(lookup.get(id).answer))
    assert.equal(await a.sync(), 'offline')
    assert.ok(a.next())
    assert.equal(await a.sync(), 'offline')
  }
  const restarted = study()
  connected = true
  assert.equal(await restarted.sync(), 'saved')
  assert.equal(server.version, 2)
  assert.equal(server.state.stats.best, 35)
  assert.deepEqual(server.state.active, a.state.active)
  assert.deepEqual(study(server).state, a.state)
})

test('a lost save from a previous app version can still be recognized', async () => {
  const a = study()
  a.start('lesson')
  const key = 'ham.study.v1.1'
  const old = JSON.parse(localStorage.getItem(key))
  delete old.submission
  old.pending = [old.state.revision]
  localStorage.setItem(key, JSON.stringify(old))
  const upgraded = study()
  upgraded.beginQuiz()
  upgraded.answer(2)
  const server = {...fresh, version: 1, state: old.state}
  const b = study(server)
  const writes = []
  globalThis.fetch = async (url, options) => {
    writes.push(JSON.parse(options.body))
    return Response.json({version: 2})
  }
  assert.equal(await b.sync(), 'saved')
  assert.equal(writes[0].version, 1)
  assert.deepEqual(writes[0].state.active.answers, [2])
  assert.equal(JSON.parse(localStorage.getItem(key)).pending, undefined)
})

test('expired session, stale tab and competing writes cannot erase offline work', async () => {
  const old = study()
  const a = study()
  a.start('lesson')
  a.beginQuiz()
  a.answer(2)
  assert.throws(() => old.start('exam'), /another tab/)
  assert.equal(await old.sync(), 'conflict')
  globalThis.fetch = async () => new Response(null, {status: 401})
  assert.equal(await a.sync(), 'expired')
  const newer = {...fresh, version: 1, state: {revision: 'different-writer'}}
  globalThis.fetch = async url => url === '/api/me' ? Response.json(newer) : new Response(null, {status: 409})
  assert.equal(await a.sync(), 'conflict')
  assert.deepEqual(study(newer).state, a.state)
})

const poolPath = new URL('../public/data/questions.json', import.meta.url)
if (existsSync(poolPath)) test('official pool shuffles original indexes without changing answer keys or pinned choices', () => {
  const pool = JSON.parse(readFileSync(poolPath, 'utf8'))
  const batches = []
  for (let i = 0; i < pool.length; i += 5) batches.push({id: i / 5 + 1, questions: pool.slice(i, i + 5).map(q => q.id)})
  const a = createStudy('1', pool, batches, null)
  for (const lesson of batches) {
    a.start('lesson')
    a.beginQuiz()
    for (const id of lesson.questions) {
      const q = pool.find(item => item.id === id)
      const {orders, index} = a.state.active
      const order = orders[index]
      assert.deepEqual([...order].sort(), [0,1,2,3])
      q.choices.forEach((text, i) => {
        if (text.includes('All these choices are correct')) assert.equal(order.at(-1), i, id)
      })
      a.answer(order[order.indexOf(q.answer)])
      a.next()
    }
    assert.equal(a.state.active.score, lesson.questions.length)
    a.close()
  }
  a.start('exam')
  assert.equal(new Set(a.state.active.ids.map(id => id.slice(0, 3))).size, 35)
})
