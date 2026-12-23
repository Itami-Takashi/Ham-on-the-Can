const day = 86_400_000
const intervals = [1, 3, 7, 14, 30, 60, 120, 240]

function choiceOrder({choices}) {
  const free = [], pinned = []
  choices.forEach((text, index) => {
    if (/^all these choices are correct\b/i.test(text.trim())) pinned.push(index)
    else free.push(index)
  })
  for (let i = free.length - 1; i > 0; --i) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[free[i], free[j]] = [free[j], free[i]]
  }
  return free.concat(pinned)
}

function practiceExam(questions) {
  const groups = new Map()
  for (const {id} of questions) {
    const group = id.slice(0, 3)
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group).push(id)
  }
  if (groups.size !== 35) throw new Error('Incomplete exam pool')
  return Array.from(groups.values(), ids => ids[Math.floor(Math.random() * ids.length)])
}

function dueIds(pool) {
  const now = Date.now()
  return Object.keys(pool)
    .filter(id => pool[id].due <= now)
    .sort((a, b) => Number(pool[b].missed) - Number(pool[a].missed) || pool[a].due - pool[b].due)
}

function fresh() {
  return {
    stats: {completed: 0, correct: 0, attempts: 0, best: 0},
    active: null,
    pool: {}
  }
}

// A cloud version covers one snapshot. A local revision identifies one edit,
// including edits made while an earlier snapshot is on its way to the server.
export function createStudy(user, questions, lessons, remote) {
  if (user !== '1' && user !== '2') throw new Error('Unknown student')
  const bank = new Map(questions.map(q => [q.id, q]))
  const key = 'ham.study.v1.' + user
  let raw = localStorage.getItem(key)
  let cache = raw === null ? {
    version: 0, state: fresh(), other: null, dirty: false, submission: null
  } : JSON.parse(raw)
  let stopped = false
  let syncing = null

  function save(next) {
    if (stopped || localStorage.getItem(key) !== raw) {
      throw new Error('Progress changed in another tab. Reload before continuing.')
    }
    const serialized = JSON.stringify(next)
    localStorage.setItem(key, serialized)
    raw = serialized
    cache = next
  }

  function edit(update) {
    const state = structuredClone(cache.state)
    update(state)
    state.revision = crypto.randomUUID()
    save({...cache, state, dirty: true})
    return true
  }

  function reconcile(me) {
    if (me?.user !== user) return 'expired'
    if (!Number.isSafeInteger(me.version) || me.version < cache.version) return 'conflict'
    const next = {...cache, other: me.other ?? null, version: me.version}
    if (!cache.dirty) {
      next.state = me.state ?? fresh()
    } else if (me.version !== cache.version) {
      // The previous PUT might have worked even though its reply was lost.
      // Recognize only our own submissions, never overwrite a different writer.
      const ours = cache.submission && cache.submission === me.state?.submission
      // Older saved sessions tracked individual attempted revisions.
      const legacy = cache.pending?.includes(me.state?.revision)
      if (me.version !== cache.version + 1 || !(ours || legacy)) {
        return 'conflict'
      }
      next.dirty = cache.state.revision !== me.state.revision
      next.submission = null
      delete next.pending
    }
    save(next)
    return 'saved'
  }
  if (remote && remote.user !== user) throw new Error('Wrong student')
  if (remote) reconcile(remote)
  else if (raw === null) save(cache)

  function start(mode) {
    if (cache.state.active) return false
    let ids, lessonId = null
    if (mode === 'lesson') {
      const lesson = lessons[cache.state.stats.completed]
      if (!lesson) return false
      ids = [...lesson.questions]
      lessonId = lesson.id
    } else if (mode === 'review') {
      ids = dueIds(cache.state.pool).slice(0, 10)
      if (!ids.length) return false
    } else if (mode === 'exam') {
      ids = practiceExam(questions)
    } else {
      return false
    }
    return edit(state => {
      state.active = {
        mode, lessonId, ids, orders: ids.map(id => choiceOrder(bank.get(id))),
        reading: mode === 'lesson', index: 0, score: 0, answers: [], finished: false
      }
    })
  }

  function beginQuiz() {
    if (!cache.state.active?.reading) return false
    return edit(({active}) => { active.reading = false })
  }

  function answer(originalIndex) {
    const current = cache.state.active
    if (!current || current.finished || current.reading || current.answers.length !== current.index ||
        !current.orders[current.index].includes(originalIndex)) return false

    return edit(({active, pool, stats}) => {
      const {ids, index, answers, mode} = active
      const id = ids[index]
      const right = bank.get(id).answer === originalIndex
      answers.push(originalIndex)
      if (right) ++active.score
      const now = Date.now()

      if (mode === 'review') {
        ++stats.attempts
        if (right) ++stats.correct
        const streak = right ? Math.min(pool[id].streak + 1, intervals.length) : 0
        pool[id] = {streak, missed: !right, due: now + (right ? intervals[streak - 1] * day : 0)}
      } else if (answers.length === ids.length) {
        if (mode === 'exam') {
          stats.best = Math.max(stats.best, active.score)
        } else {
          ++stats.completed
          ids.forEach((qid, i) => {
            pool[qid] = {due: now, missed: answers[i] !== bank.get(qid).answer, streak: 0}
          })
        }
      }
    })
  }

  function next() {
    const current = cache.state.active
    if (!current || current.finished || current.answers.length <= current.index) return false
    return edit(({active}) => {
      if (active.index + 1 === active.ids.length) active.finished = true
      else ++active.index
    })
  }

  function close() {
    if (!cache.state.active?.finished) return false
    return edit(state => { state.active = null })
  }

  async function pull() {
    const result = await fetch('/api/me', {cache: 'no-store', signal: AbortSignal.timeout(12000)})
    if (result.status === 401) return 'expired'
    if (!result.ok) return 'offline'
    return reconcile(await result.json())
  }

  async function flush() {
    try {
      if (stopped || localStorage.getItem(key) !== raw) return 'conflict'
      if (!cache.dirty) {
        const status = await pull()
        if (status !== 'saved') return status
      }
      while (cache.dirty && !stopped) {
        const {version, state} = cache
        // Only one PUT for this base version can succeed. Tag all our attempts
        // with the same locally generated ID until we know which edit won.
        // This survives any number of offline edits without growing a queue.
        if (!cache.submission) save({...cache, submission: crypto.randomUUID()})
        const snapshot = {...state, submission: cache.submission}
        const result = await fetch('/api/progress', {
          method: 'PUT', signal: AbortSignal.timeout(12000),
          headers: {'Content-Type': 'application/json', 'X-Study-User': user},
          body: JSON.stringify({user, version, state: snapshot, stats: state.stats})
        })
        if (result.status === 401) return 'expired'
        if (result.status === 409) {
          const status = await pull()
          if (status !== 'saved') return status
          if (cache.version <= version) return 'conflict'
          continue
        }
        if (!result.ok) return 'offline'
        const ack = await result.json()
        if (ack.version !== version + 1) return 'conflict'
        save({...cache, version: ack.version, submission: null, pending: undefined, dirty: cache.state !== state})
      }
      return stopped ? 'expired' : 'saved'
    } catch {
      return stopped || localStorage.getItem(key) !== raw ? 'conflict' : 'offline'
    }
  }

  return {
    get state() {
      const {stats, pool, active} = cache.state
      return {...stats, due: dueIds(pool).length, active: structuredClone(active)}
    },
    get other() { return structuredClone(cache.other) },
    start, beginQuiz, answer, next, close,
    sync() {
      if (!syncing) syncing = flush().finally(() => { syncing = null })
      return syncing
    },
    discardLocal() {
      stopped = true
      if (localStorage.getItem(key) === raw) localStorage.removeItem(key)
    }
  }
}
