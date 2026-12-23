import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'

const path = name => new URL('../' + name, import.meta.url)
const read = name => readFileSync(path(name), 'utf8').replaceAll('\r\n', '\n')
const lessons = JSON.parse(read('public/data/lessons.json'))
const sample = JSON.parse(read('public/data/readings/001.json'))
const guide = read('docs/curriculum.md')
const ids = lessons.flatMap(l => l.questions)
const hasPool = existsSync(path('public/data/questions.json'))

test('100 numbered lessons cover 409 distinct questions across 35 groups', () => {
  assert.equal(lessons.length, 100)
  lessons.forEach(({ id, title, section, questions }, index) => {
    assert.equal(id, index + 1)
    assert.ok(title.trim() && section.trim())
    assert.ok(questions.length >= 3 && questions.length <= 5, title)
    assert.ok(guide.includes('| ' + id + ' | ' + title + ' | ' + questions.join(', ') + ' |'), title)
  })
  assert.equal(ids.length, 409)
  ids.forEach(id => assert.match(id, /^T[0-9][A-Z][0-9]{2}$/))
  assert.equal(new Set(ids).size, 409)
  assert.equal(new Set(ids.map(id => id.slice(0, 3))).size, 35)
})

test('the sample includes the full reading and one explanation per question', () => {
  const words = sample.reading.trim().split(/\s+/).length
  assert.ok(words >= 400 && words <= 600)
  assert.ok(guide.includes(sample.reading))
  assert.deepEqual(Object.keys(sample.explanations).sort(), [...lessons[0].questions].sort())
  for (const [id, explanation] of Object.entries(sample.explanations)) {
    assert.ok(explanation.trim() && guide.includes(explanation), id)
  }
})

test('all mapped IDs and the sample quiz match the imported questions and key', { skip: !hasPool }, () => {
  const pool = JSON.parse(read('public/data/questions.json'))
  assert.deepEqual([...ids].sort(), pool.map(q => q.id).sort())
  for (const id of lessons[0].questions) {
    const { question, choices, answer } = pool.find(q => q.id === id)
    const panel = guide.split('#### ' + id + '\n\n')[1].split('</details>')[0]
    const options = choices.map((s, i) => 'ABCD'[i] + '. ' + s)
    assert.ok(panel.startsWith(question + '\n\n- ' + options.join('\n- ') + '\n'), id)
    assert.ok(panel.includes('**' + options[answer] + '**'), id)
    assert.ok(panel.includes(sample.explanations[id]), id)
  }
})
