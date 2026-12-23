import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const data = file => JSON.parse(readFileSync(new URL('../public/data/' + file + '.json', import.meta.url)))
const course = data('lessons')
const pool = new Map(data('questions').map(q => [q.id, q]))

test('lessons 68–100 have unique 400–600 word readings and one explanation per mapped question', () => {
  const paragraphs = new Set()
  const questions = new Set()
  for (let id = 68; id <= 100; ++id) {
    const lesson = course[id - 1]
    assert.equal(lesson.id, id)
    const { reading, explanations } = data('readings/' + String(id).padStart(3, '0'))
    const words = reading.trim().split(/\s+/u).length
    assert.ok(words >= 400 && words <= 600, 'Lesson ' + id + ' has ' + words + ' words')
    const blocks = reading.split('\n\n')
    assert.ok(blocks.length >= 3, 'Missing paragraph breaks in lesson ' + id)
    for (const block of blocks) {
      assert.equal(block, block.trim())
      assert.ok(block && !paragraphs.has(block), 'Empty or repeated paragraph in lesson ' + id)
      paragraphs.add(block)
    }
    assert.deepEqual(Object.keys(explanations).sort(), [...lesson.questions].sort())
    for (const key of lesson.questions) {
      assert.ok(pool.has(key) && !questions.has(key), key)
      questions.add(key)
      assert.equal(typeof explanations[key], 'string', key)
      assert.ok(explanations[key].trim().length >= 30, 'Missing feedback for ' + key)
    }
  }
})
