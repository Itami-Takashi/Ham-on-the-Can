import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const pool = JSON.parse(readFileSync(new URL('../public/data/questions.json', import.meta.url), 'utf8'))

// Independently extracted via pdfplumber from the Feb 19, 2026 NCVEC PDF,
// SHA-256 3618649d64df77f2cf217fa79ef82094fe5d2d41b26d20ce08c46ca1c3d5055a.
// Each string starts at question 01 of the named group.
const keys = {
  T1A: 'CCBACDCBCCB', T1B: 'CBBDDBAADCAD', T1C: 'DDABADBCACD',
  T1D: 'ABCADBABADDA', T1E: 'DDADCADADBD', T1F: 'BCDCBDBACAB',
  T2A: 'BAABCDADBAC', T2B: 'CDADCACAAABABB', T2C: 'DCCDAACADDAB',
  T3A: 'CBCBBBCDBDCB', T3B: 'DACABDABDCBD', T3C: 'CCBBAABDAAC',
  T4A: 'DAABACCDBAAC', T4B: 'BAADCDBBCCA',
  T5A: 'DBDCAABBCCD', T5B: 'CACABDCBBCADC', T5C: 'DADCDADAABBA', T5D: 'BABBCADCCABDAB',
  T6A: 'BCBBDCDCADB', T6B: 'ACCBBBADCBDB', T6C: 'CABCDBDCDDAC', T6D: 'BACCABADCCA',
  T7A: 'BABCDCBCBBA', T7B: 'DADDAADDDDC', T7C: 'ABBCADCDADC', T7D: 'BBADACCACAB',
  T8A: 'CACDCACBCBBB', T8B: 'CBDDDBCBBDAC', T8C: 'CBDCABDADCA', T8D: 'DBDCABADDDCA',
  T9A: 'CABACDACADC', T9B: 'DBAADBCDBCCA',
  T0A: 'BDBBCDDACADB', T0B: 'CDDCBDCDCCB', T0C: 'DBCDDDBABACAB',
}

test('all 409 official answer letters in 35 groups match the original choice order', () => {
  assert.equal(pool.length, 409)
  assert.equal(Object.keys(keys).length, 35)
  let n = 0
  for (const [group, letters] of Object.entries(keys)) {
    for (const [index, letter] of [...letters].entries()) {
      const { id, choices, answer } = pool[n++]
      assert.equal(id, group + String(index + 1).padStart(2, '0'))
      assert.equal(choices.length, 4, id)
      assert.equal(answer, 'ABCD'.indexOf(letter), id)
    }
  }
  assert.equal(n, pool.length)
})

test('wording, choices, punctuation and keys match independent PDF extraction', () => {
  const rows = pool.map(q => [q.id, q.question, ...q.choices, q.answer])
  const digest = createHash('sha256').update(JSON.stringify(rows)).digest('hex')
  assert.equal(digest, '952dfa8347b5b39699a9caf96bf53679ca9c15829cad5085bdd3f2e55aeebcfc')
})

test('all twelve diagram references are linked, including T6A09', () => {
  const linked = pool.filter(q => q.figure).map(q => [q.id, q.figure])
  assert.deepEqual(Object.fromEntries(linked), {
    T6A09: 'T-2', T6C02: 'T-1', T6C03: 'T-1', T6C04: 'T-1',
    T6C05: 'T-1', T6C06: 'T-2', T6C07: 'T-2', T6C08: 'T-2',
    T6C09: 'T-2', T6C10: 'T-3', T6C11: 'T-3', T6D10: 'T-1',
  })
})
