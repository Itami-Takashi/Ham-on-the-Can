import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

function load(name) {
  const url = new URL('../public/data/' + name + '.json', import.meta.url)
  return JSON.parse(readFileSync(url, 'utf8'))
}

const lessons = load('lessons').filter(({id}) => id >= 2 && id <= 34)
const pool = new Map(load('questions').map(q => [q.id, q]))

test('lessons 2–34 each have an original 400–600 word reading and feedback for every mapped question', () => {
  assert.equal(lessons.length, 33)
  const paragraphs = new Set()
  const feedback = new Set()
  for (const {id, questions} of lessons) {
    const {reading, explanations} = load('readings/' + String(id).padStart(3, '0'))
    const words = reading.trim().split(/\s+/).length
    assert.ok(words >= 400 && words <= 600, 'Lesson ' + id + ' has ' + words + ' words')
    for (const paragraph of reading.split('\n\n')) {
      assert.ok(paragraph.trim() && !paragraphs.has(paragraph), 'Empty or duplicate paragraph in ' + id)
      paragraphs.add(paragraph)
    }
    assert.deepEqual(Object.keys(explanations).sort(), [...questions].sort(), 'Lesson ' + id)
    for (const qid of questions) {
      const q = pool.get(qid)
      assert.ok(q && q.choices[q.answer], qid)
      const note = explanations[qid].trim()
      assert.ok(note.split(/\s+/).length >= 6 && !feedback.has(note), qid)
      assert.doesNotMatch(note, /(?:answer|choice|option) (?:is )?[A-D]\b/, qid)
      feedback.add(note)
    }
  }
})
