import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = file => JSON.parse(readFileSync(new URL('../public/data/' + file + '.json', import.meta.url), 'utf8'))
const lessons = read('lessons').filter(({id}) => id >= 35 && id <= 67)
const pool = new Map(read('questions').map(q => [q.id, q]))

test('lessons 35–67 have full, distinct readings and feedback for the assigned questions', () => {
  const readings = new Set()
  const feedback = new Set()
  assert.equal(lessons.length, 33)
  for (const {id, questions} of lessons) {
    const {reading, explanations} = read('readings/' + String(id).padStart(3, '0'))
    const count = reading.trim().split(/\s+/).filter(word => /[\p{L}\p{N}]/u.test(word)).length
    assert.ok(count >= 400 && count <= 600, 'Lesson ' + id + ' has ' + count + ' words')
    assert.ok(reading.includes('\n\n'), 'Missing paragraph breaks in ' + id)
    assert.ok(!readings.has(reading), 'Duplicate reading in ' + id)
    readings.add(reading)
    assert.deepEqual(Object.keys(explanations).sort(), [...questions].sort(), 'Check feedback IDs in ' + id)
    for (const code of questions) {
      const explanation = explanations[code]
      assert.ok(pool.has(code), code)
      assert.equal(typeof explanation, 'string', code)
      assert.ok(explanation.trim().length >= 20 && explanation.length <= 250, code)
      assert.ok(!feedback.has(explanation), 'Repeated feedback at ' + code)
      feedback.add(explanation)
    }
  }
  assert.equal(feedback.size, 138)
})

test('the official keys used when writing lessons 35–67 have not changed', () => {
  // Check the explanations again if the source key or lesson assignments change.
  const keys = lessons.flatMap(l => l.questions).map(id => 'ABCD'[pool.get(id).answer]).join('')
  assert.equal(keys, 'ADBCDDADDABBDBCBCDCAABCABDCCAABDBBCACBBAABBBCADBDABDCDCADDACCBAABBDBCBBAACCDAABCDCADBDCDABCBCBCDDBBBDDDBBABCDBBABDAACBBDACCABAACCCCACADCCD')
})
