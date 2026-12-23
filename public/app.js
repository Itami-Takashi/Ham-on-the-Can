const app = document.querySelector('#app')
const popup = document.querySelector('#popup')
const message = document.querySelector('#message')
const last = 'ham100:user'
const pending = 'ham100:ticket'
const safe = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const symbols = {
  home:'M3 10 12 3l9 7v11h-6v-7H9v7H3z',
  book:'M12 6Q6 3 2 5v15q5-2 10 1 5-3 10-1V5q-5-2-10 1v15',
  water:'M2 7q3-4 7-1t7 0 6 0M2 13q3-4 7-1t7 0 6 0M2 19q3-4 7-1t7 0 6 0',
  score:'M5 20v-7m7 7V4m7 16V9',
  exam:'M8 5H4v17h16V5h-4M8 3h8v5H8zm0 11 3 3 5-5',
  arrow:'M4 12h15m-6-6 6 6-6 6',
  back:'M20 12H5m6-6-6 6 6 6',
  user:'M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0M4 21a8 7 0 0 1 16 0z',
  close:'M5 5l14 14M19 5 5 19',
  download:'M12 3v12m-6-6 6 6 6-6M4 15v6h16v-6'
}
const icon = key => `<svg class="icon" aria-hidden="true" viewBox="0 0 24 24"><path d="${symbols[key]}"/></svg>`
const button = (id, text, css='primary', attrs='') => `<button class="${css}" data-action="${id}" ${attrs}>${text}</button>`
const pig = '<img class="mascot" src="/ham.svg" alt="A pig on the can with a handheld radio">'
const logo = '<span class="logo">Ham on the Can <i>100</i></span>'
const install = button('install', icon('download')+' Install on this phone','link')
let timer, ticker, loginLink, loggingIn=false, study, questions, lessons, page='home', sync='offline', currentUser
const content = new Map()
let pack='Setting up offline lessons…'
function notify(text) {
  if (popup.open) popup.close()
  clearTimeout(timer)
  message.textContent = text
  timer = setTimeout(() => message.textContent='',5000)
}
function show(html, reset=true) {
  app.innerHTML = html
  if (reset) {
    scrollTo(0,0)
    const heading = app.querySelector('h1')
    if (heading) {
      heading.tabIndex=-1
      heading.focus({preventScroll:true})
    }
  }
}
function modal(html) {
  popup.innerHTML = button('dismiss',icon('close'),'plain close','aria-label="Close"')+html
  if (!popup.open) popup.showModal()
  else popup.querySelector('button').focus()
}
function trouble() {
  clearTimeout(ticker)
  modal('<h2>Signal jammed</h2><p>Check your connection and allow storage on this phone. Close any extra tabs, then try again.</p>'+button('reload','Try again'))
}
async function api(path, body) {
  const controller = new AbortController()
  const timeout = setTimeout(()=>controller.abort(),12000)
  try {
    return await fetch('/api/'+path,{cache:'no-store', signal:controller.signal,
      ...(body && {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})})
  } finally { clearTimeout(timeout) }
}
function welcome(notice='') {
  clearTimeout(ticker)
  show(`<main class="welcome">
    <div class="mast"><p class="label">US Technician · 2026–2030</p>
    <h1>${logo}</h1>${pig}</div>
    <div class="intro">
      <h2>Get licensed in<br>100 short sittings.</h2>
      <p>Three minutes of radio, a quick quiz, and a dip in the Poo Pool.</p>
      ${notice ? '<p role="alert">'+safe(notice)+'</p>' : ''}
      ${button('login','<span class="ms"></span>Sign in with Microsoft')}
      ${install}
    </div></main>`)
}
function waiting(code=false, hint='') {
  show(`<main class="welcome"><div class="mast"><h1>${logo}</h1>${pig}</div>
    <div class="intro">
    ${code ? `<h2>One last flush</h2><form id="check"><label>Enter the code from the sign-in window.
      <input name="code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" autocomplete="off" required></label>
      <p role="alert">${safe(hint)}</p><button class="primary">Finish signing in</button></form>`
    : `<h2>On standby</h2><p>Finish signing in with Microsoft, then come back here.</p>
      ${loginLink ? '<a class="primary" href="'+safe(loginLink)+'" target="_blank" rel="noopener noreferrer">Open Microsoft sign-in</a>' : ''}`}
    ${button('cancel','Cancel sign-in','link')}</div></main>`)
}
async function login() {
  if (loggingIn) return
  loggingIn = true
  // Open from this tap. If the browser blocks it, render a regular link instead.
  const tab = window.open('about:blank','_blank')
  try {
    if (tab) tab.opener = null
    const response = await api('start',{})
    if (!response.ok) throw new Error()
    const {ticket,url} = await response.json()
    if (!ticket || new URL(url).origin !== 'https://login.microsoftonline.com') throw new Error()
    localStorage.setItem(pending,ticket)
    loginLink = url
    waiting()
    ticker = setTimeout(()=>finish().catch(trouble),2200)
    if (tab && !tab.closed) tab.location.replace(url)
  } catch {
    tab?.close()
    if (study) notify('Unable to reach sign-in. Please try again online.')
    else welcome('Couldn’t start sign-in. Check your connection and try again.')
  } finally { loggingIn=false }
}
let checking=false
async function finish(code) {
  const ticket = localStorage.getItem(pending)
  if (!ticket || checking) return
  checking=true
  clearTimeout(ticker)
  try {
    const res = await api('finish', {ticket,code}).catch(()=>null)
    if (localStorage.getItem(pending) !== ticket) {
      if (!localStorage.getItem(pending)) await boot()
      return
    }
    if (res?.status===200 || res?.status===410) {
      localStorage.removeItem(pending)
      await boot(res.status===410?'Sign-in expired or declined. Try again with an approved account.':'')
    } else if (res?.status===403) waiting(true,'Incorrect code. Check the six digits.')
    else if (res?.status===202 && (await res.json()).needsCode) waiting(true)
    else if (code) waiting(true,'Check your connection and try again.')
    else ticker=setTimeout(()=>finish().catch(trouble),3500)
  } finally {checking=false}
}
async function json(url) {
  const res = await fetch(url, {signal:AbortSignal.timeout(15000)})
  if (!res.ok) throw new Error(url)
  return res.json()
}
async function boot(notice='') {
  if (localStorage.getItem(pending)) {
    waiting()
    ticker = setTimeout(()=>finish().catch(trouble),500)
    return
  }
  const res = await api('me').catch(()=>null)
  const remote = res?.ok ? await res.json() : null
  if (res?.status===401) localStorage.removeItem(last)
  const user = remote?.user ?? localStorage.getItem(last)
  if (!['1','2'].includes(user)) {
    study = null
    currentUser = null
    welcome(notice || (!res ? 'Connect once to sign in and download your lessons.' : ''))
    return
  }
  const [{createStudy}, pool, course] = await Promise.all([
    import('./study.js'),json('/data/questions.json'),json('/data/lessons.json')
  ])
  questions = new Map(pool.map(q=>[q.id,q]))
  lessons = course
  study = createStudy(user,pool,course,remote)
  currentUser = user
  localStorage.setItem(last,user)
  sync = remote ? 'saved' : 'offline'
  page = study.state.active ? 'session' : 'home'
  await render()
  update()
}
const syncText = {offline:'Saved here · sync pending',saved:'Synced',conflict:'Sync conflict',expired:'Sign in to sync',saving:'Saved here'}
async function update() {
  if (!study || localStorage.getItem(pending)) return
  const engine = study
  const before = JSON.stringify([study.state,study.other])
  sync='saving'
  let status = document.querySelector('#sync')
  if (status) status.textContent=syncText[sync]
  const result = await engine.sync().catch(()=>'offline')
  if (engine!==study) return
  sync=result
  status = document.querySelector('#sync')
  if (status) status.textContent=syncText[sync]
  if (before !== JSON.stringify([study.state,study.other])) await render(false)
}
function frame(body, tabs=true) {
  return `<header>${button('home',logo,'plain')}
    ${button('account',icon('user'),'user','aria-label="Account and installation"')}</header>
    <main>${body}</main>
    ${tabs ? `<footer><nav>${[['home','Home'],['exam','Exam'],['score','Scoreboard']].map(([id,label]) =>
      button(id,icon(id)+label,'plain',page===id?'aria-current="page"':'')).join('')}</nav>
      ${button('account',syncText[sync],'status','id="sync"')}</footer>`:''}`
}
const pct = s => s.attempts ? Math.round(s.correct*100/s.attempts)+'%' : '—'
const best = s => s.best ? s.best+'/35' : '—'
const modes = {lesson:'New Lesson',review:'Dip in the Poo Pool',exam:'Practice Exam'}
function action(id,label,detail,glyph,css='',enabled=true) {
  return button(id,icon(glyph)+`<span>${label}<small>${detail}</small></span>`+icon('arrow'),'primary action '+css,enabled?'':'disabled')
}
function resume(a) {
  return action('resume','Resume '+({lesson:'lesson',review:'Poo Pool',exam:'exam'})[a.mode],
    a.finished ? 'See your results' : a.reading ? 'Back to the reading' : 'Question '+(a.index+1)+' of '+a.ids.length,'book')
}
function home(s) {
  const next = lessons[s.completed]
  return `<section class="hero">
    <div><div class="label">US Technician</div><h1>${s.completed===100?'Holy crap!':'Throne time.'}</h1>
    <p>${s.due===1?'1 question due':s.due+' questions due'}<br>in the Poo Pool</p></div>${pig}</section>
    <div class="panel">
      <div><span>Lessons</span><b>${s.completed}<small> / 100</small></b></div>
      <div><span>Pool accuracy</span><b>${pct(s)}</b></div>
      <progress aria-label="Lessons completed" max="100" value="${s.completed}"></progress>
    </div>
    ${s.active ? resume(s.active) :
      action('new',modes.lesson,next ? next.id+'. '+safe(next.title) : 'All 100 in the can!', 'book','',!!next) +
      action('dip',modes.review,s.due ? Math.min(10,s.due)+' to tackle this round' : s.completed ? 'All clear. Check back later.' : 'Finish a lesson to fill the pool','water','teal',s.due>0)}`
}
function exam(s) {
  return `<div class="label">Dress rehearsal</div><h1>Practice exam</h1>
    <p>One question from each of the 35 groups. Get 26 right to pass.</p>
    <p>Answers stay under wraps until you finish. Take a break whenever nature calls.</p>
    <div class="panel"><div>Personal best<b>${best(s)}</b></div></div>
    ${s.active ? resume(s.active) : button('test','Start exam '+icon('arrow'))}`
}
function scoreboard(s) {
  const other=study.other
  return `<div class="label">The porcelain podium</div><h1>Scoreboard</h1>
    <table><thead><tr><th>Progress</th><th>You</th><th>Rival</th></tr></thead>
    <tbody>${[['Lessons',v=>v.completed+'/100'],['Pool accuracy',pct],['Pool attempts',v=>v.attempts],['Best exam',best]].map(
      ([name,fmt])=>`<tr><th>${name}</th><td>${fmt(s)}</td><td>${other?fmt(other):'—'}</td></tr>`).join('')}</tbody></table>
    <p>${other?'Only review answers count toward Pool accuracy.':'Your rival’s totals will show up after they sync.'}</p>
    ${button('refresh','Refresh scores','secondary')}`
}
function lessonFor(id) {
  return lessons.find(l=>l.questions.includes(id))
}
async function loadLesson(lesson) {
  if (content.has(lesson.id)) return content.get(lesson.id)
  const data = await json('/data/readings/'+String(lesson.id).padStart(3,'0')+'.json').catch(()=>null)
  if (data) content.set(lesson.id,data)
  return data
}
function figure(q) {
  return q.figure ? `<button class="figure plain" data-action="zoom" data-q="${q.id}"><img src="/figures/${q.figure}.svg" alt="Figure ${q.figure}">Tap to enlarge ${q.figure}</button>` : ''
}
function explanation(q) {
  return safe(content.get(lessonFor(q.id).id)?.explanations[q.id] ?? 'Explanation unavailable. Reconnect to download this lesson.')
}
function outcome(a) {
  const passed = a.mode==='exam' ? a.score>=26 : a.score===a.ids.length
  return `<p class="label">${a.mode==='exam' ? (passed?'Passed!':'Keep practicing'):'Round complete'}</p>
    <h1>${a.score===a.ids.length?'Clean sweep!':passed?'License material!':'Still in the game.'}</h1>
    <p class="result">${a.score} / ${a.ids.length} correct</p>
    <p>${a.mode==='exam' ? 'Review your answers below.' : a.mode==='lesson' ? 'Into the Poo Pool they go! Misses float to the top.' : 'The tricky ones will be back for another sitting.'}</p>
    ${button('done','Back home '+icon('arrow'))}
    ${a.mode==='exam'?a.ids.map((id,i)=>{
      const q=questions.get(id)
      const right=q.answer===a.answers[i]
      return `<details><summary>${right?'✓ Correct':'✗ Missed'} · ${id}</summary>
        <p>${safe(q.question)}</p>${figure(q)}
        ${right?'':'<p>You chose '+safe(q.choices[a.answers[i]])+'</p>'}
        <strong>Answer · ${safe(q.choices[q.answer])}</strong><p>${explanation(q)}</p></details>`
    }).join(''):''}`
}
async function session(a) {
  const pause = button('home',icon('back')+' Save & pause','link')
  if (a.finished) {
    if (a.mode==='exam') await Promise.all([...new Set(a.ids.map(lessonFor))].map(loadLesson))
    return outcome(a)
  }
  const i=a.index, q=questions.get(a.ids[i])
  const lesson=lessonFor(q.id)
  if (a.reading) {
    const data=await loadLesson(lesson)
    return pause+`<article><div class="label">Lesson ${lesson.id} · ${safe(lesson.section)}</div><h1>${safe(lesson.title)}</h1>
      ${data ? data.reading.split(/\n\n+/).map(p=>'<p>'+safe(p)+'</p>').join('')+button('begin','Take the quiz '+icon('arrow')) :
        '<p>This reading hasn’t downloaded yet. Reconnect and try again.</p>'+button('resume','Retry')}</article>`
  }
  const answered=a.answers.length>i
  const feedback=answered && a.mode!=='exam'
  if (feedback) await loadLesson(lesson)
  return pause+`<div class="label">${q.id} · Question ${i+1} of ${a.ids.length}</div>
    <h1 class="question">${safe(q.question)}</h1>
    ${figure(q)}
    <div class="options">${a.orders[i].map((index,j)=>{
      const chosen=index===a.answers[i], right=index===q.answer
      const mark = feedback && right ? '✓' : feedback && chosen ? '✗' : 'ABCD'[j]
      return button('answer','<b>'+mark+'</b><span>'+safe(q.choices[index])+'</span>',
        'choice '+(feedback && right?'right':chosen?(feedback?'wrong':'picked'):''),
        'data-i="'+index+'"'+(answered?' disabled':''))
    }).join('')}</div>
    ${answered?`<div id="feedback" tabindex="-1">
      ${feedback?`<p><strong>${a.answers[i]===q.answer?'Right on the money!':'Oops! Correct answer · '+safe(q.choices[q.answer])}</strong></p>
        <p>${explanation(q)}</p>`: '<p>Answer recorded.</p>'}
      ${button('next',(i===a.ids.length-1?'See results':'Next question')+icon('arrow'))}</div>`:''}`
}
let revision=0
async function render(reset=true) {
  const version=++revision
  const s=study.state
  if (page==='session' && !s.active) page='home'
  const result=page==='home'?home(s):page==='exam'?exam(s):page==='score'?scoreboard(s):await session(s.active)
  if (version!==revision) return
  show(frame(result,page!=='session'), reset)
  const feedback=app.querySelector('#feedback')
  if (feedback) {
    feedback.focus({preventScroll:true})
    feedback.scrollIntoView({block:'nearest'})
  }
}
async function eventAction(node) {
  const id=node.dataset.action
  if (id==='dismiss') return popup.close()
  if (id==='reload') return location.reload()
  if (id==='login') {
    popup.close()
    return login()
  }
  if (id==='cancel') {
    localStorage.removeItem(pending)
    return boot()
  }
  if (id==='install') {
    return modal(`<h2>Install Ham 100</h2>
      <p><b>iPhone</b> · Open in Safari, tap Share, then Add to Home Screen. Keep Open as Web App on and tap Add.</p>
      <p><b>Samsung</b> · Open in Chrome, tap ⋮, then Add to Home screen and Install.</p>
      <p>Sign in from the new icon while online. If Microsoft opens a separate window, return to the icon to enter the code shown there.</p>`)
  }
  if (id==='account') {
    return modal(`<h2>Operator ${currentUser}</h2>
      <p>${syncText[sync]}</p>
      ${sync==='expired'?button('login','Sign in again'):''}
      ${sync==='conflict'?'<p>Progress differs between devices. Your local answers are still here. Close extra tabs and reload before continuing. Signing out would erase unsynced answers.</p>'+button('reload','Reload'):''}
      <p id="pack">${pack}</p>
      ${install}${button('logout','Sign out','secondary')}`)
  }
  if (id==='logout') {
    if (sync!=='saved') return modal('<h2>Answers still on this phone</h2><p>Signing out will erase unsynced progress. Keep studying here to save it for later.</p>'+button('dismiss','Stay signed in')+button('erase','Erase my local progress and sign out','link'))
  }
  if (id==='logout' || id==='erase') {
    const result=await api('logout',{}).catch(()=>null)
    if (!result?.ok) return notify('Reconnect to sign out.')
    localStorage.removeItem(last)
    study.discardLocal()
    study=null
    currentUser=null
    popup.close()
    return welcome()
  }
  if (id==='zoom') {
    const q=questions.get(node.dataset.q)
    return modal(`<h2>Figure ${q.figure}</h2><p>Swipe sideways or pinch to zoom.</p><div class="zoom"><img src="/figures/${q.figure}.svg" alt="Figure ${q.figure}"></div>`)
  }
  if (id==='refresh') {
    await update()
    return notify(syncText[sync])
  }
  if (['home','exam','score'].includes(id)) page=id
  if (id==='resume') page='session'
  if (['new','dip','test'].includes(id)) {
    const mode={new:'lesson',dip:'review',test:'exam'}[id]
    if (mode==='lesson' && !await loadLesson(lessons[study.state.completed])) {
      return notify('Reading unavailable. Reconnect and try again.')
    }
    study.start(mode)
    page='session'
  }
  if (id==='begin') study.beginQuiz()
  if (id==='answer') study.answer(Number(node.dataset.i))
  if (id==='next') study.next()
  if (id==='done') {
    study.close()
    page='home'
  }
  await render(id!=='answer')
  update()
}
let busy=false
document.addEventListener('click', async event=>{
  const node=event.target.closest('[data-action]')
  if (!node || busy) return
  busy=true
  try { await eventAction(node) }
  catch { trouble() }
  finally { busy=false }
})
document.addEventListener('submit', event=>{
  event.preventDefault()
  finish(new FormData(event.target).get('code')).catch(trouble)
})
function download(retry=false) {
  navigator.serviceWorker?.controller?.postMessage(retry?'retry':'download')
}
function resumeSync() {
  if (document.hidden) return
  if (localStorage.getItem(pending)) {
    if (!document.querySelector('#check')) finish().catch(trouble)
  } else if (study) {
    if (page==='home') render(false).catch(trouble)
    update()
  }
}
window.addEventListener('online',()=>{download(true); resumeSync()})
document.addEventListener('visibilitychange',resumeSync)
window.addEventListener('storage',event=>{
  if ((event.key===last && event.newValue!==currentUser) ||
    (event.key===pending && !event.newValue)) location.reload()
})
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('message',({data})=>{
    if (!Number.isInteger(data?.readings)) return
    pack=data.readings===100 ? 'All 100 lessons ready offline.' : data.readings+' of 100 readings available offline. Reload online to retry.'
    const indicator=document.querySelector('#pack')
    if (indicator) indicator.textContent=pack
  })
  // First install can claim the page after registration resolves.
  navigator.serviceWorker.addEventListener('controllerchange',()=>download())
  navigator.serviceWorker.register('/sw.js').then(()=>navigator.serviceWorker.ready).then(()=>download()).catch(()=>{
    pack='Offline setup failed. Reload when connected.'
    notify(pack)
  })
} else pack='Offline lessons need a browser with service worker support.'
boot().catch(trouble)
