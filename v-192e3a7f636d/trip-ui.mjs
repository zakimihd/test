import { dayOverview, itineraryDate, isPendingEvent, itineraryReadiness, personalDraft, readBackup, validateStoredPlan, sample, summarize, forecast, budgetDetails, currentDay, tripDay, recordLabel, japanTime, timeRange, drinkingLabel, drinkingNote, drinkingAid, safetyRefusal, overlapProblem } from './trip.mjs'
import { previewItineraryChange } from './itinerary-change.mjs'
import { isDrinkingDay } from './itinerary-validation.mjs'
import { dropDraft, keepCopy, keepDraft, openItineraryHistory, readCopy, readDraft } from './itinerary-history.mjs'
import { exportCalendarDay } from './trip-calendar.mjs'
import { appendDestinationMap } from './trip-map.mjs'
import { exportReadonlyPlan } from './trip-readonly.mjs'
import { createMealView } from './meal-view.mjs'
import { canStore, firstPlan, keepsData, launchedFromIcon, placeText, storageAdvice } from './start-guide.mjs'

const $ = selector => document.querySelector(selector)
const personal = new URLSearchParams(location.search).get("mode") === "personal"
const updateMeals = createMealView(personal)
const key = personal ? "travel.personal.v1" : "travel.trip.v1"
if (personal) {
  $("#mode").textContent = "本人用下書き ・ 2名分。時刻は仮、未入力費用は0円。残額は暫定です"
  $("#switch").textContent = "架空の見本へ"
  $("#switch").href = "?mode=sample"
}
$('#drink-aid').textContent = '飲酒と運転の判定：' + drinkingAid
let plan = personal ? personalDraft() : sample()
let day = 0
let cacheReady = false
let updateReady = false
const status = $('[role=status]')
// Browser errors arrive in English; ours are Japanese.
const explain = (error, fallback) => /[ぁ-んァ-ヶ一-龠]/.test(error?.message) ? error.message :
  error?.name === 'QuotaExceededError' ? '端末の空き容量が足りないため、保存していません。写真などを減らしてから、もう一度保存してください' : fallback
let history, revision = 0, previous = null, baseline, busy = false, pending
// blank: nothing the owner saved could be read, so what is in memory must not pass for their record.
let blank = false, rawRecord
let startOver = false, unsettled = {}, awaiting = false
// The revision the edits on screen started from. When another save came after it, replacing that needs consent.
let editedFrom = 0
const mayBeOlder = 'これより新しい変更があるかもしれません。'
const quickStatus = $('#quick-status')
let legacy, legacyRaw
try {
  legacyRaw = localStorage.getItem(key)
  if (legacyRaw) {
    const saved = JSON.parse(legacyRaw)
    if ((saved.personal ?? false) !== personal) throw Error()
    legacy = validateStoredPlan(saved)
    plan = legacy
    status.textContent = '保存済みの旅程を復元しました'
  }
} catch { /* reported below if nothing newer exists */ }
let localCopy = null
try { localCopy = readCopy(localStorage, key) } catch { /* storage unavailable */ }

function showProblem(text) {
  $('#storage-text').textContent = text
  $('#storage-problem').hidden = false
}
try {
  history = openItineraryHistory(globalThis.indexedDB, key, localCopy?.plan ?? plan)
  const saved = await history.read()
  if (Boolean(saved.plan.personal) !== personal) throw Error()
  if (!saved.revision && legacyRaw && !legacy && !localCopy) {
    rawRecord = legacyRaw
    throw Error()
  }
  ;({ revision, previous, plan } = saved)
  if (revision) {
    status.textContent = '保存済みの旅程を復元しました'
    // The copy was read first: if it is ahead, the database itself went back.
    try { keepCopy(localStorage, key, saved, { force:localCopy?.revision > revision }) } catch { /* storage unavailable */ }
  } else if (localCopy) {
    startOver = true
    // The database was emptied. The copy is newer than anything an old version left behind.
    status.textContent = '未保存'
    showProblem('保存した旅程が見つからないため、' + japanTime(localCopy.savedAt) +
      ' に保存した控えを表示しています。' + mayBeOlder + '内容を確認し、「7日分を端末に保存」を押してください。')
    $('#storage-retry').hidden = true
  } else if (legacy) {
    status.textContent = '以前の版の保存済み旅程を表示しています'
    showProblem('以前の版で保存した旅程（出発日 ' + legacy.start + '）を表示しています。保存した日時は記録がなく、' +
      mayBeOlder + '内容が最新か確認してから「7日分を端末に保存」を押してください。')
    $('#storage-retry').hidden = true
  }
  $('#quick').hidden = false
} catch (error) {
  if (rawRecord === undefined && !error.unanswered) rawRecord = await history?.readRaw().catch(() => undefined)
  const fallback = localCopy?.plan ?? legacy
  blank = !fallback
  if (fallback) plan = fallback
  const kept = rawRecord === undefined ? '' : '記録は消えていません。元の記録を書き出し、控えの JSON があれば復元してください。'
  showProblem((rawRecord === undefined ? '端末の保存場所を開けません。' : '保存された旅程を読み取れません。') + kept +
    (localCopy ? japanTime(localCopy.savedAt) + ' に保存した内容を表示しています。' + mayBeOlder + '変更は保存できません。' :
      legacy ? '以前の版の旅程（出発日 ' + legacy.start + '）を表示しています。' + mayBeOlder + '変更は保存できません。' :
        '保存済みの旅程があるかどうかも、この画面では確認できません。新しい旅程は入力しないでください。' +
        'プライベート（シークレット）の画面や、ほかのアプリの中で開いた画面なら、Chrome か Safari の通常の画面で開き直してください。'))
  $('#export-raw').hidden = $('#rescue-row').hidden = rawRecord === undefined
  $('#itinerary-form [type=submit]').disabled = true
  status.textContent = legacyRaw && !legacy && blank ? '以前の旅程を読めないため、初期値では上書きしません' :
    '端末保存を開けません。旅程は閲覧と書き出しのみできます'
  if (blank) {
    for (const id of ['#backup', '#readonly', '#calendar-day', '#restore']) $(id).disabled = true
    if (personal) for (const id of ['#today', '#week', '#itinerary-form']) $(id).hidden = true
  }
  if (rawRecord === undefined) history = null
}
// Read-only while the record cannot be saved: days and exports work, fields do not.
let readOnly = !$('#storage-problem').hidden && $('#itinerary-form [type=submit]').disabled
function lockFields() {
  if (!readOnly) return
  for (const area of ['#events', '#budget']) for (const node of $(area).querySelectorAll('input,select,button')) node.disabled = true
  for (const id of ['#start', '#alcohol', '#drink-from', '#drink-until', '#add', '#sort']) $(id).disabled = true
}
baseline = JSON.stringify(plan)

const week = $('#week')
const warningLine = text => {
  const node = document.createElement('strong')
  node.className = 'warning'
  node.textContent = '要確認：' + text
  return node
}
const carriedLine = ({ name, end }) => {
  const item = document.createElement('li')
  item.textContent = '前日から続く予定：' + name + '（〜' + end + '）'
  return item
}
function renderWeek() {
  if (!week.open) return
  const list = $('#week-days')
  list.replaceChildren()
  try {
    dayOverview(plan).forEach(({label, events, carried = []}, index) => {
      const heading = document.createElement('h3')
      const button = document.createElement('button')
      button.type = 'button'
      button.textContent = label + 'の詳細'
      button.onclick = () => {
        select(index)
        $('#date').focus()
        $('#date').scrollIntoView({block:'start'})
      }
      heading.append(button)
      const items = document.createElement('ol')
      items.append(...carried.map(carriedLine))
      for (const event of events) {
        const {name, state, place, warnings = []} = event
        const item = document.createElement('li')
        item.textContent = state === '未入力' ? '未入力：予定・費用の記録が必要' :
          timeRange(event) + '　' + name + (place ? ' ／ ' + place : '') + '（' + state + '）'
        item.append(...warnings.map(warningLine))
        items.append(item)
      }
      list.append(heading, items)
    })
  } catch {
    list.textContent = '開始日と予定時刻を確認してください'
  }
}
week.ontoggle = renderWeek

// First thing on screen: what happens on the selected day, without form controls.
function renderToday() {
  const list = $('#today-events')
  list.replaceChildren()
  $('#today-note').textContent = $('#drink-note').textContent = drinkingNote(plan.days[day])
  $('#prev-day').disabled = day === 0
  $('#next-day').disabled = day === 6
  try {
    const { label, events, carried = [] } = dayOverview(plan)[day]
    const isToday = japanTime(Date.now()).startsWith(label)
    $('#today-heading').textContent = (isToday ? '今日 ・ ' : '') + (day + 1) + '日目 ' + label + '（' +
      '日月火水木金土'[new Date(label + 'T00:00:00Z').getUTCDay()] + '）' + drinkingLabel(plan.days[day])
    list.append(...carried.map(carriedLine))
    for (const event of events) {
      const { name, state, place, warnings = [] } = event
      const item = document.createElement('li')
      if (state === '未入力') item.textContent = 'まだ予定がありません'
      else {
        const time = document.createElement('time')
        time.textContent = timeRange(event)
        const detail = document.createElement('small')
        detail.textContent = (place ? '場所：' + place + ' ・ ' : '') + state
        item.append(time, '　' + name, detail, ...warnings.map(warningLine))
      }
      list.append(item)
    }
  } catch {
    $('#today-heading').textContent = (day + 1) + '日目'
    list.textContent = '開始日と予定時刻を確認してください'
  }
}
$('#prev-day').onclick = () => select(day - 1)
$('#next-day').onclick = () => select(day + 1)
$('#date').tabIndex = -1

// The bar scrolls with the page while a field is being edited and when it would take over the screen.
function placeSummary() {
  const editing = $('#itinerary-form').contains(document.activeElement) &&
    document.activeElement.matches('input:not([type=checkbox]),select')
  $('#summary').classList.toggle('flow', editing || $('#summary').offsetHeight > innerHeight / 4)
}
for (const event of ['focusin','focusout']) $('#itinerary-form').addEventListener(event, () => setTimeout(placeSummary))
addEventListener('resize', placeSummary)

function showSafety(refusal, overlap = '') {
  const text = [refusal && '安全上の問題：' + refusal, overlap && '時刻の問題：' + overlap].filter(Boolean).join(' ／ ')
  if ($('#safety').textContent !== text) $('#safety').textContent = text
  $('#safety').hidden = !text
}

function render() {
  $('#drink-from').disabled = $('#drink-until').disabled = readOnly || !isDrinkingDay(plan.days[day])
  setTimeout(placeSummary)
  $('#fix-day').hidden = true
  noteDraft()
  renderWeek()
  renderToday()
  Array.from($('nav').children).forEach((button, i) => {
    let label = (i + 1) + '日目'
    try { label += ' ' + itineraryDate(plan.start, i) } catch { /* keep relative day */ }
    button.setAttribute('aria-label', label)
  })
  $('#network').textContent = (navigator.onLine ? 'オンライン表示 ・ 外部情報は未確認' : 'オフライン ・ 保存情報を表示中') +
    (cacheReady ? ' ・ この画面を端末に保存済み' : ' ・ オフライン起動は未確認') +
    (updateReady ? ' ・ 新しい版があります。旅程を保存してからアプリを完全に閉じ、開き直すと切り替わります' : '')
  const now = Date.now()
  $('#reference').textContent = '画面の表示時刻 ' + japanTime(now) + ' ・ 外部情報の更新時刻ではありません'
  document.querySelectorAll('.record').forEach((node, i) => {
    node.textContent = recordLabel(plan.days[day].events[i], now)
  })
  $('#weather').textContent = ''
  try {
    const { total, remaining, booked, estimated, reserve, betting } = budgetDetails(plan, { stored:true })
    const refusal = safetyRefusal(plan), overlap = overlapProblem(plan)
    showSafety(refusal, overlap)
    const {incompleteDays, uncheckedEstimates} = itineraryReadiness(plan)
    $('#readiness').textContent = incompleteDays.length ?
      '未入力の日：' + incompleteDays.join('・') + '日目。この残額は暫定です。' :
      uncheckedEstimates ? '未確認の見積：' + uncheckedEstimates + '件。この残額は暫定です。' : ''
    $('#parts').textContent = '予約済み ' + booked.toLocaleString('ja-JP') +
      '円 ・ 見積 ' + estimated.toLocaleString('ja-JP') + '円 ・ 予備費 ' + reserve.toLocaleString('ja-JP') +
      '円' + (betting ? ' ／ 馬券（旅費外） ' + betting.toLocaleString('ja-JP') + '円' : '')
    const w = forecast(plan, day, navigator.onLine)
    $('#date').textContent = w.label
    updateMeals(w.label, plan.days[day].events)
    const p = w.provenance
    const labels = { stale:'期限切れ', 'outside-period':'対象期間外', forecast:'期間内',
      climate:'長期傾向のみ', missing:'なし', invalid:'不正' }
    $('#weather').textContent = '最初の予定の気象情報 ・ ' + labels[w.status] +
      (w.stale && w.status !== 'stale' ? ' ・ 期限切れ' : '') +
      ' ・ 取得日時未取得'
    if (p) {
      const detail = document.createElement('small')
      detail.textContent = p.source + ' ・ 確度 ' + (p.confidence ?? '不明') +
        (p.issuedAt ? ' ・ 発表 ' + p.issuedAt + ' ・ 対象 ' + p.validFrom + ' ～ ' + p.validUntil : '')
      $('#weather').append(detail)
    }
    $('output').textContent = [refusal, overlap].filter(Boolean).map(text => text + ' ・ ').join('') + '総額 ' + total.toLocaleString('ja-JP') + '円 ・ ' +
      (remaining < 0 ? '超過 ' : '残額 ') + Math.abs(remaining).toLocaleString('ja-JP') + '円'
    return !refusal && !overlap
  } catch (error) {
    showSafety('')
    $('#parts').textContent = ''
    $('#readiness').textContent = ''
    updateMeals('', [])
    $('output').textContent = explain(error, '入力内容を確認してください')
    return false
  }
}

function bind(input, obj, prop) {
  if (input.type === 'checkbox') input.checked = Boolean(obj[prop])
  else input.value = obj[prop] ?? ''
  input.oninput = () => {
    obj[prop] = input.type === 'checkbox' ? input.checked :
      input.type === 'number' ? input.valueAsNumber : input.value
    if (obj === plan && prop === 'start') {
      for (const d of plan.days) for (const e of d.events) delete e.checkedAt
    } else if (obj.id) {
      delete obj.checkedAt
      // Any entry makes a blank row a real event, whatever is filled in first.
      if ('pending' in obj) obj.pending = isPendingEvent({ ...obj, pending:true })
    }
    status.textContent = '未保存'
    render()
  }
}
function field(parent, name, obj, prop, type = 'number') {
  const label = document.createElement('label')
  const input = document.createElement('input')
  input.type = type
  input.required = type !== 'checkbox' && !['source', 'place'].includes(prop)
  if (type === 'number') {
    input.min = '0'
    input.inputMode = 'numeric'
  }
  bind(input, obj, prop)
  label.append(name, input)
  parent.append(label)
}
// The page follows today until another day is chosen, and again after a long time in the background.
let following = true, hiddenAt = 0
function followToday() {
  const today = tripDay(plan.start)
  if (!following || busy || today < 0 || today === day || document.activeElement?.matches('input,select')) return
  select(today)
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    hiddenAt = Date.now()
    flushDraft()
    return
  }
  if (hiddenAt && Date.now() - hiddenAt > 4 * 3600000) {
    following = true
  }
  if (following && ![-1, day].includes(tripDay(plan.start))) document.activeElement?.blur()
  followToday()
  render()
  checkNewer()
})
function select(i) {
  day = i
  following = [i, -1].includes(tripDay(plan.start))
  $('#calendar-status').textContent = ''
  $('#date').textContent = (i+1) + '日目'
  $('#events').replaceChildren()
  const { events } = plan.days[i]
  bind($('#alcohol'), plan.days[i], 'alcohol')
  bind($('#drink-from'), plan.days[i], 'drinkFrom')
  bind($('#drink-until'), plan.days[i], 'drinkUntil')
  for (const [index, e] of events.entries()) {
    const group = document.createElement('fieldset')
    const legend = document.createElement('legend')
    legend.textContent = '予定 ' + (index + 1)
    group.append(legend)
    field(group, '予定', e, 'name', 'text')
    field(group, '開始', e, 'start', 'time')
    field(group, '終了', e, 'end', 'time')
    field(group, '翌日に終了', e, 'endsNextDay', 'checkbox')
    const mode = document.createElement('select')
    for (const [value, label] of Object.entries({other:'その他', stay:'宿泊', party:'飲酒・宴会', transit:'公共交通', drive:'運転', 'car-return':'車の返却', flight:'航空券（除外）'}))
      mode.add(new Option(label, value))
    const transport = document.createElement('label')
    transport.append('区分', mode)
    group.append(transport)
    bind(mode, e, 'mode')
    mode.value = e.drinking ? 'party' : e.lodging ? 'stay' : e.mode ?? 'other'
    // Stored beside the mode: earlier versions refuse a mode they do not know, but ignore this mark.
    const edited = mode.oninput
    mode.oninput = () => {
      delete e.lodging
      delete e.drinking
      if (mode.value === 'stay') e.lodging = true
      if (mode.value === 'party') e.drinking = true
      edited()
      if (!['stay','party'].includes(e.mode)) return
      e.mode = 'other'
      render()
    }
    field(group, '場所（任意）', e, 'place', 'text')
    const place = group.lastChild.querySelector('input')
    place.maxLength = 160
    if (!isPendingEvent(e)) {
      appendDestinationMap(group, e.place)
      place.addEventListener('input', () => { group.querySelector('.trip-map input').value = place.value })
    }
    field(group, '予約済み', e, 'booked', 'checkbox')
    field(group, '予約が必要・未予約', e, 'needsReservation', 'checkbox')
    field(group, '営業日未確認', e, 'hoursUnconfirmed', 'checkbox')
    field(group, '金額（円）', e, 'cost')
    field(group, '出典（任意）', e, 'source', 'text')
    const record = document.createElement('small')
    record.className = 'record'
    const check = document.createElement('button')
    check.type = 'button'
    check.textContent = '出典を確認した時刻を記録'
    check.onclick = () => {
      if (!e.source?.trim()) {
        status.textContent = '先に出典を入力してください'
        return
      }
      if (!render()) return
      e.checkedAt = new Date().toISOString()
      status.textContent = '未保存'
      render()
    }
    group.append(record, check)
    const remove = document.createElement('button')
    remove.type = 'button'
    remove.textContent = 'この予定を削除'
    remove.disabled = events.length === 1
    remove.onclick = () => {
      if (confirm('旅程から削除しますか？ 実際の予約は変更されません。')) {
        events.splice(events.indexOf(e), 1)
        status.textContent = '未保存'
        select(i)
        $('#add').focus()
      }
    }
    group.append(remove)
    $('#events').append(group)
  }
  Array.from($('nav').children).forEach((b, j) => b.setAttribute('aria-pressed', i === j))
  lockFields()
  render()
  refreshQuick()
}
function bindPlan() {
  bind($('#start'), plan, 'start')
  $('#budget').replaceChildren()
  for (const [prop, name] of Object.entries({limit:'上限', reserve:'予備費', tickets:'馬券（旅費外）'}))
    field($('#budget'), name, plan, prop)
  lockFields()
}
bindPlan()
plan.days.forEach((_, i) => {
  const b = document.createElement('button')
  b.type = 'button'
  b.textContent = i + 1
  b.onclick = () => {
    select(i)
    $('#date').focus()
  }
  $('nav').append(b)
})
$('#add').onclick = () => {
  plan.days[day].events.push({
    id: crypto.randomUUID(), name:'', start:'', end:'', cost:null, booked:false
  })
  status.textContent = '未保存'
  select(day)
  $('#events fieldset:last-child input').focus()
}
$('#sort').onclick = () => {
  plan.days[day].events.sort((a,b) => a.start.localeCompare(b.start))
  status.textContent = '未保存'
  select(day)
}
const dirty = () => JSON.stringify(plan) !== baseline
let draftTimer
function noteDraft() {
  if (readOnly || baseline === undefined || draftTimer) return
  draftTimer = setTimeout(flushDraft, 400)
}
let keptDraft = ''
// The slot is shared by all tabs: a tab removes only the draft it wrote or opened, not another tab's edits.
function dropOwnDraft() {
  const stored = readDraft(localStorage, key)
  if (stored && stored.revision + JSON.stringify(stored.plan) === keptDraft) dropDraft(localStorage, key)
}
function flushDraft() {
  clearTimeout(draftTimer)
  draftTimer = undefined
  // An older draft that is still on offer is not replaced before the owner decides or edits.
  if (readOnly || busy) return
  const now = dirty() ? editedFrom + JSON.stringify(plan) : ''
  if (now === keptDraft) return
  try {
    if (now) keepDraft(localStorage, key, editedFrom, plan)
    else dropOwnDraft()
    keptDraft = now
  } catch { /* no room: the edits stay on screen only */ }
}
// Another tab may have used or emptied the slot: these edits are written again then, and when leaving.
function keepAgain() {
  if (dirty()) keptDraft = ''
  flushDraft()
}
addEventListener('pagehide', keepAgain)
addEventListener('storage', event => { if (event.key === key + '.draft' && event.newValue === null && dirty()) keepAgain() })
$('#switch').onclick = event => {
  if (dirty() && !confirm('未保存の変更を破棄して切り替えますか？')) event.preventDefault()
  else discardDraft()
}
addEventListener('beforeunload', event => { if (dirty()) event.preventDefault() })
function refreshQuick() {
  if (!history || readOnly) return
  const options = $('#quick-event')
  options.replaceChildren()
  for (const event of plan.days[day].events) {
    if (!event.booked && event.mode !== 'flight' && !isPendingEvent(event))
      options.add(new Option(event.start + ' ' + event.name, event.id))
  }
  $('#quick-date').replaceChildren()
  for (let i = 0; i < plan.days.length; i++) {
    try {
      const date = itineraryDate(plan.start, i)
      $('#quick-date').add(new Option(date, date, false, i === day))
    } catch { break }
  }
  fillQuick()
  $('#quick-form button').disabled = !options.value
  // Earlier versions could store the same plan as its own undo step.
  $('#quick-undo').disabled = !previous || JSON.stringify(previous) === baseline
}
function closePreview() {
  pending = undefined
  $('#quick-preview').hidden = true
}
function fillQuick() {
  closePreview()
  const event = plan.days[day].events.find(e => e.id === $('#quick-event').value)
  for (const key of ['start','end','place','cost'])
    $('#quick-' + key).value = event?.[key] ?? ''
  $('#quick-next-day').checked = event?.endsNextDay === true
  if ($('#quick-date').options[day]) $('#quick-date').selectedIndex = day
}
function discardDraft() {
  try { dropOwnDraft() } catch { /* storage unavailable */ }
  baseline = JSON.stringify(plan)
  keptDraft = ''
}
$('#draft-drop').onclick = () => {
  if (!confirm('未保存の編集を捨てて、保存済みの旅程に戻しますか？')) return
  if (!$('#draft-open').hidden) dropDraft(localStorage, key)
  discardDraft()
  location.reload()
}
function openDraft(draft) {
  plan = draft.plan
  editedFrom = draft.revision
  keptDraft = editedFrom + JSON.stringify(plan)
  bindPlan()
  select(currentDay(plan.start))
  status.textContent = '未保存'
  $('#draft-text').textContent = japanTime(draft.savedAt) + ' の未保存の編集を表示しています。まだ保存されていません。'
  $('#draft-open').hidden = true
  $('#draft-notice').hidden = false
}
function offerDraft() {
  let draft = null
  try { draft = readOnly ? null : readDraft(localStorage, key) } catch { /* storage unavailable */ }
  if (!draft || JSON.stringify(draft.plan) === baseline) return
  if (draft.revision === revision) return openDraft(draft)
  $('#draft-text').textContent = japanTime(draft.savedAt) +
    ' の未保存の編集があります。その後に別の保存があったため、今は保存済みの旅程を表示しています。'
  $('#draft-open').hidden = $('#draft-notice').hidden = false
  $('#draft-open').onclick = () => openDraft(draft)
}
$('#fix-day').onclick = () => {
  select(Number($('#fix-day').value))
  $('#date').scrollIntoView({block:'start'})
  $('#date').focus()
}
function install(saved, nextDay = day) {
  ;({ revision, previous, plan } = saved)
  baseline = JSON.stringify(plan)
  editedFrom = revision
  try { keepCopy(localStorage, key, saved, { force:startOver }) } catch { /* storage unavailable */ }
  startOver = false
  $('#storage-problem').hidden = $('#draft-notice').hidden = $('#fix-day').hidden = true

  $('#start-guide').hidden = true
  bindPlan()
  select(nextDay)
}
// Our own write may have gone through without an answer. Take it over before anything else is written.
// Returns false when that write was what is being asked for now.
async function settleSave(kind) {
  const saved = await history.settle()
  awaiting = false
  if (!saved) return true
  const same = kind === unsettled.kind && (kind !== 'quick' || pending === unsettled.pending)
  if (!dirty() || JSON.stringify(plan) === JSON.stringify(saved.plan)) {
    install(saved)
    if (kind === 'restore') return true
    if (same || kind === 'save') {
      recordSaved()
      quickStatus.textContent = unsettled.kind === 'save' ? '' : '先ほどの変更は保存されていました'
      return false
    }
    if (kind === 'quick') throw Error('先ほどの変更は保存されていました。今回の変更はまだ反映していません。変更案を作り直してください')
    return true
  }
  ;({ revision, previous } = saved)
  baseline = JSON.stringify(saved.plan)
  // Edits that go on from the plan just saved; anything else was made without seeing it.
  if (unsettled.kind === 'save') editedFrom = revision
  try { keepCopy(localStorage, key, saved) } catch { /* storage unavailable */ }
  return true
}
// Another tab or window may have saved. Never go on showing an older plan as the current one.
async function checkNewer() {
  if (busy || readOnly || awaiting || !history) return
  let saved
  try { saved = await history.read() } catch { return }
  if (busy || awaiting || saved.revision <= revision) return
  if (dirty()) {
    $('#draft-text').textContent = '別の画面で新しい保存がありました。今は編集中の内容を表示しています。' +
      'ページを読み直すと新しい旅程が出ます。今の編集もそこから開けます。'
    $('#draft-open').hidden = true
    $('#draft-notice').hidden = false
    return
  }
  install(saved)
  status.textContent = '別の画面で保存された旅程に更新しました'
}
addEventListener('storage', event => { if (event.key === key + '.copy') checkNewer() })
addEventListener('pageshow', event => { if (event.persisted) checkNewer() })

function recordSaved() {
  status.textContent = '端末に保存しました'
  // Best effort: ask the browser not to evict the only copy of the itinerary.
  navigator.storage?.persist?.().catch(() => {})
}
async function withSave(kind, action, report) {
  if (busy || !history) return
  busy = true
  $('#itinerary-form').inert = $('#quick').inert = $('#start-form').inert = true
  report.textContent = '端末に保存しています…'
  try { if (await settleSave(kind)) await action() }
  catch (error) {
    if (error.unknown) unsettled = { kind, pending }
    awaiting = Boolean(error.unknown)
    report.textContent = explain(error, '端末に保存できませんでした。もう一度試してください')
  }
  finally {
    busy = false
    $('#itinerary-form').inert = $('#quick').inert = $('#start-form').inert = false
  }
}
$('#quick-event').onchange = fillQuick
$('#quick-form').oninput = () => closePreview()
$('#quick-cancel').onclick = () => {
  closePreview()
  $('#quick-form button').focus()
}
$('#quick-form').onsubmit = event => {
  event.preventDefault()
  closePreview()
  quickStatus.textContent = ''
  if (dirty()) {
    quickStatus.textContent = '先に通常の編集を端末に保存してください'
    return
  }
  try {
    const source = plan.days[day].events.find(e => e.id === $('#quick-event').value)
    if (!source) throw Error('変更できる予定を選んでください')
    const edit = {
      id:source.id, date:$('#quick-date').value, start:$('#quick-start').value,
      end:$('#quick-end').value, endsNextDay:$('#quick-next-day').checked, cost:$('#quick-cost').valueAsNumber
    }
    if ($('#quick-place').value.trim()) edit.place = $('#quick-place').value
    const preview = previewItineraryChange(plan, edit)
    const nextDay = plan.days.findIndex((_, i) => itineraryDate(plan.start, i) === preview.toDate)
    const yen = n => n.toLocaleString('ja-JP') + '円'
    $('#quick-diff').textContent = source.name + '：' + preview.fromDate +
      ' ' + timeRange(source) + ' ' + (source.place || '') + ' → ' +
      preview.toDate + ' ' + timeRange(edit) + ' ' + (edit.place || source.place || '')
    $('#quick-budget').textContent = '合計 ' + yen(preview.budgetBefore.total) + ' → ' +
      yen(preview.budgetAfter.total) + '。移動時間・空き・費用は要確認です。'
    pending = { edit, revision, nextDay }
    $('#quick-preview').hidden = false
    $('#quick-apply').focus()
  } catch (error) { quickStatus.textContent = explain(error, '変更内容を確認してください') }
}
$('#quick-apply').onclick = async () => {
  if (!pending || dirty()) {
    closePreview()
    quickStatus.textContent = '旅程が変わりました。変更案を作り直してください'
    return
  }
  const change = pending
  await withSave('quick', async () => {
    const saved = await history.commit(change.revision, change.edit, true)
    install(saved, change.nextDay)
    status.textContent = '端末に保存しました'
    quickStatus.textContent = '予定変更を端末に保存しました。予約は変更していません'
  }, quickStatus)
  $('#quick-status').setAttribute('tabindex','-1')
  quickStatus.focus()
}
$('#quick-undo').onclick = () => {
  if (dirty()) {
    quickStatus.textContent = '未保存の編集があります。先に内容を確認してください'
    return
  }
  if (!confirm('直前に保存する前の旅程に戻しますか？ 実際の予約は変更されません。')) return
  return withSave('undo', async () => {
    install(await history.undo(revision, true))
    status.textContent = '元の旅程に戻しました'
    quickStatus.textContent = '元の旅程に戻しました'
  }, quickStatus)
}
$('#itinerary-form').onsubmit = event => {
  event.preventDefault()
  if (!history || readOnly) return
  if (!render()) {
    // Say why beside the button and lead to the day; the edits stay as a draft on this phone.
    flushDraft()
    const reason = $('output').textContent.split(' ・ 総額')[0]
    const broken = Number(/^([1-7])日目/.exec(reason)?.[1] ?? 0)
    status.textContent = '未保存：' + reason + (keptDraft ? '。編集中の内容は下書きとしてこの端末に残ります' : '')
    $('#fix-day').hidden = !broken
    $('#fix-day').value = broken - 1
    $('#fix-day').textContent = broken + '日目を直す'
    placeSummary()
    $('#summary').scrollIntoView({block:'nearest'})
    return
  }
  return withSave('save', async () => {
    if (editedFrom !== revision && !confirm('今の編集を始めたあとに、別の内容が保存されています。保存すると、その内容は今の編集で置き換わります。続けますか？'))
      throw Error('未保存：編集を始めたあとに保存された内容があるため、保存していません。編集は残っています')
    install(await history.replace(revision, plan, true))
    recordSaved()
  }, status)
}

// Until the first save of a personal plan: where am I, will it last, and the shortest way to a saved plan.
const guideKey = 'travel.start-guide.v1'
function openStartGuide() {
  let closed = false
  try { closed = localStorage.getItem(guideKey) === 'closed' } catch { /* show it */ }
  if (closed || !personal || revision || !$('#storage-problem').hidden) return
  const icon = launchedFromIcon({ navigator, matchMedia:globalThis.matchMedia?.bind(globalThis) })
  $('#start-place').textContent = placeText(icon)
  $('#start-tab').hidden = icon === true
  $('#start-copy').hidden = !location.protocol.startsWith('http')
  for (const [id, value] of [['#first-date', plan.start], ['#first-limit', plan.limit]])
    $(id).value = $(id).dataset.shown = value
  $('#start-guide').hidden = false
  const advise = (writable, kept) => {
    const { warning, text } = storageAdvice(writable, kept)
    $('#start-storage').textContent = text
    $('#start-storage').className = warning ? 'warning' : ''
    $('#start-form [type=submit]').disabled = writable === false
  }
  Promise.all([canStore(globalThis.indexedDB), keepsData(navigator.storage)]).then(result => advise(...result))
}
$('#start-close').onclick = () => {
  $('#start-guide').hidden = true
  try { localStorage.setItem(guideKey, 'closed') } catch { /* shown again next time */ }
  $('#today-heading').scrollIntoView()
}
$('#copy-address').onclick = async () => {
  const address = location.origin + location.pathname + '?mode=personal'
  try {
    await navigator.clipboard.writeText(address)
    $('#copy-status').textContent = 'コピーしました。使うブラウザーのアドレス欄に貼り付けてください'
  } catch {
    $('#copy-status').textContent = 'コピーできません。下のアドレスを長押しして選び、コピーしてください'
    $('#address').value = address
    $('#address-row').hidden = false
  }
}
$('#start-form').onsubmit = event => {
  event.preventDefault()
  const report = $('#start-status')
  report.textContent = ''
  const changed = id => $(id).value !== $(id).dataset.shown
  return withSave('start', async () => {
    const next = firstPlan(plan, {
      start:changed('#first-date') && $('#first-date').value,
      limit:changed('#first-limit') ? $('#first-limit').valueAsNumber : NaN,
      name:$('#first-name').value, eventStart:$('#first-start').value, eventEnd:$('#first-end').value,
      cost:$('#first-cost').valueAsNumber
    }, crypto.randomUUID())
    install(await history.replace(revision, next, true), 0)
    recordSaved()
    $('#today-heading').tabIndex = -1
    $('#today-heading').focus()
    scrollTo(0, 0)
  }, report)
}
let checkGeneration = 0
function checkOffline(repair = false) {
  const generation = ++checkGeneration
  const controller = navigator.serviceWorker?.controller
  const finish = verified => {
    if (generation !== checkGeneration) return
    cacheReady = verified
    render()
  }
  if (!controller || typeof MessageChannel === 'undefined') {
    finish(false)
    return
  }
  const channel = new MessageChannel()
  const complete = ready => {
    clearTimeout(timeout)
    channel.port1.close()
    finish(ready)
  }
  const timeout = setTimeout(() => complete(false), 2500)
  channel.port1.onmessage = event => complete(event.data?.ready === true)
  try {
    controller.postMessage({ type: 'TRIP_OFFLINE_CHECK', repair }, [channel.port2])
  } catch {
    channel.port2.close()
    complete(false)
  }
}
for (const event of ['online','offline','pageshow']) addEventListener(event, () => {
  render()
  checkOffline()
})
setInterval(() => { followToday(); render() }, 60000)
$('#offline-check').onclick = () => {
  cacheReady = false
  render()
  checkOffline(navigator.onLine)
}
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('controllerchange', () => checkOffline())
  navigator.serviceWorker.register('./trip-worker.js', {scope:'./trip.html'})
    .then(registration => {
      const checkUpdate = () => {
        updateReady = Boolean(registration.waiting && navigator.serviceWorker.controller)
        render()
      }
      registration.addEventListener('updatefound', () =>
        registration.installing?.addEventListener('statechange', checkUpdate))
      // A home screen app is often resumed without a page load, which is when browsers look for updates.
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden && navigator.onLine) registration.update().catch(() => {})
      })
      checkUpdate()
      checkOffline()
    })
    .catch(() => { cacheReady = false; render() })
}

editedFrom = revision
select(currentDay(plan.start))
offerDraft()
openStartGuide()
$('#calendar-day').onclick = () => {
  const status = $('#calendar-status')
  try {
    const {fileName, text} = exportCalendarDay(plan, day)
    const link = document.createElement('a')
    const url = URL.createObjectURL(new Blob([text], {type:'text/calendar;charset=utf-8'}))
    link.href = url
    link.download = fileName
    document.body.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 60000)
    status.textContent = 'ファイルの保存を開始しました。取り込み前に日時を確認してください。'
  } catch (error) {
    status.textContent = explain(error, '') || 'ファイルを作成できませんでした。'
  }
}

// A driving refusal never blocks a copy of the record; the copy itself carries or repeats it.
const exportNote = () => {
  const refusal = safetyRefusal(plan), overlap = overlapProblem(plan)
  if (refusal || overlap) status.textContent = '書き出しました。' +
    [refusal && '安全上の問題が残っています：' + refusal, overlap && '時刻の問題が残っています：' + overlap].filter(Boolean).join(' ／ ')
}
$('#backup').onclick = () => {
  render()
  try {
    const raw = JSON.stringify({version:1, plan})
    readBackup(raw)
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([raw], {type:'application/json'}))
    link.download = (personal ? "personal-" : "trip-") + plan.start + ".json"
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 60000)
    exportNote()
  } catch {
    status.textContent = 'バックアップできません。内容と容量（1MB以内）を確認してください'
  }
}
$('#readonly').onclick = () => {
  render()
  try {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob([exportReadonlyPlan(plan)], {type:'text/html;charset=utf-8'}))
    link.download = 'itinerary-' + plan.start + '.html'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 60000)
    exportNote()
  } catch { status.textContent = '閲覧用の旅程を作成できません' }
}
$('#storage-retry').onclick = () => location.reload()
$('#export-raw').onclick = () => {
  const link = document.createElement('a')
  // Not a normal backup: the wrapper keeps the unreadable record exactly as stored.
  link.href = URL.createObjectURL(new Blob([JSON.stringify({ unreadable:true, key, record:rawRecord })], {type:'application/json'}))
  link.download = 'unreadable-' + (personal ? 'personal' : 'trip') + '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60000)
}
$('#restore').onchange = $('#rescue').onchange = async event => {
  const file = event.target.files[0]
  event.target.value = ''
  if (!file) return
  const report = event.target.id === 'rescue' ? $('#storage-text') : status
  try {
    if (file.size > 1048576) throw Error()
    const restored = readBackup(await file.text())
    if ((restored.personal ?? false) !== personal) throw Error('このファイルは別のモードのバックアップです')
    if (!history) throw Error('端末に保存できません')
    const { total, remaining } = summarize(restored, { stored:true })
    const refusal = safetyRefusal(restored), overlap = overlapProblem(restored)
    if (!confirm((refusal ? '【安全上の問題】' + refusal + '\n\n' : '') +
        (overlap ? '【時刻の問題】' + overlap + '\n\n' : '') + restored.start + 'から7日分、合計' + total +
        '円' + (remaining < 0 ? '（予算を' + -remaining + '円超過）' : '') + 'で端末の旅程と未保存の変更を置き換えますか？')) return
    await withSave('restore', async () => {
      const rescued = readOnly && legacyRaw !== rawRecord
      const saved = rescued ? await history.rescue(restored, true) :
        await history.replace(revision, restored, true, { restore:true })
      if (readOnly) {
        // Start over from the restored record rather than unlock this page piece by piece.
        keepCopy(localStorage, key, saved, { force:true })
        baseline = JSON.stringify(plan)
        location.reload()
        return
      }
      install(saved)
      status.textContent = 'バックアップから端末に復元しました' +
        (refusal ? '。安全上の問題が残っています：' + refusal : '') + (overlap ? '。時刻の問題が残っています：' + overlap : '')
    }, report)
  } catch (error) {
    report.textContent = /別のモード|取り消しを確認/.test(error.message) ? error.message :
      '復元できません。ファイル形式・内容・端末容量を確認してください'
  }
}
