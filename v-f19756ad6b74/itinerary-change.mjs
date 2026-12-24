import { eventSpan } from './itinerary-validation.mjs'
import { budgetDetails, itineraryDate, validateStoredPlan } from './trip.mjs'

const copyValidPlan = plan => validateStoredPlan(structuredClone(plan))

// Prepare an alternative without touching the active itinerary, storage or bookings.
export function previewItineraryChange(plan, edit) {
  const before = copyValidPlan(plan)
  const after = copyValidPlan(before)
  if (!edit || typeof edit.id !== 'string' || !edit.id.trim()) throw Error('予定を指定してください')
  const matches = after.days.flatMap((day, index) =>
    day.events.flatMap((event, slot) => event.id === edit.id ? [{ event, index, slot }] : []))
  if (matches.length !== 1) throw Error('変更する予定を一意に特定できません')
  const { event, index: from, slot } = matches[0]
  if (event.booked || event.mode === 'flight')
    throw Error('予約済み・航空便は先に公式窓口で変更内容を確認してください')

  const dates = after.days.map((_, index) => itineraryDate(after.start, index))
  const to = edit.date === undefined ? from : dates.indexOf(edit.date)
  if (to < 0) throw Error('旅程内の日付を指定してください')
  const start = edit.start === undefined ? event.start : edit.start
  const end = edit.end === undefined ? event.end : edit.end
  const endsNextDay = edit.endsNextDay === undefined ? event.endsNextDay === true : edit.endsNextDay === true
  if (!eventSpan({ start, end, endsNextDay }))
    throw Error('開始・終了時刻を確認してください（日をまたぐ予定は「翌日に終了」を選択）')
  if (edit.place !== undefined && (typeof edit.place !== 'string' || !edit.place.trim() ||
      edit.place.trim().length > 160 || /[\x00-\x1f\x7f]/.test(edit.place)))
    throw Error('変更先の場所を確認してください')
  const place = edit.place === undefined ? event.place : edit.place.trim()
  const scheduleChanged = to !== from || start !== event.start || end !== event.end ||
    endsNextDay !== (event.endsNextDay === true)
  const locationChanged = place !== event.place
  if (!scheduleChanged && !locationChanged) throw Error('変更内容がありません')
  // An old price/verification or GPS target cannot confirm the alternative.
  const { source, checkedAt, coordinates, latitude, longitude, ...rest } = event
  const moved = { ...rest, start, end }
  delete moved.endsNextDay
  if (endsNextDay) moved.endsNextDay = true
  if (place !== undefined) moved.place = place
  if (locationChanged) moved.mealGuidePlaceRequired = true
  if (!locationChanged) {
    for (const key of ['coordinates', 'latitude', 'longitude']) {
      if (Object.hasOwn(event, key)) moved[key] = event[key]
    }
  }
  if (edit.cost !== undefined) moved.cost = edit.cost
  after.days[from].events.splice(slot, 1)
  if (!after.days[from].events.length && from !== to) {
    let id = 'change-empty-' + dates[from]
    const existing = new Set(after.days.flatMap(day => day.events.map(entry => entry.id)))
    while (existing.has(id)) id += '_'
    after.days[from].events.push({ id, name:'未入力', start:'00:00', end:'00:01', cost:0, booked:false, pending:true })
  }
  after.days[to].events.push(moved)
  after.days[to].events.sort((a, b) => a.start.localeCompare(b.start))
  delete after.weather
  const validated = copyValidPlan(after)
  const budgetBefore = budgetDetails(before, { stored:true })
  const budgetAfter = budgetDetails(validated)
  // An already overspent trip can still be rescheduled, but never made costlier here.
  if (budgetAfter.remaining < 0 && budgetAfter.total > budgetBefore.total)
    throw Error('予算の上限を' + (-budgetAfter.remaining).toLocaleString('ja-JP') +
      '円超えます。費用を見直すか、通常の編集画面で保存してください')
  return {
    before, after: validated,
    fromDate: dates[from], toDate: dates[to],
    budgetBefore, budgetAfter,
    recheck: ['移動時間・交通手段', '費用・空き状況', '天気'],
    ...(locationChanged ? { gpsTarget: '新しい場所は未確認' } : {})
  }
}

// Reject confirmation if another edit was made while the alternative was on screen.
// Caller is responsible for an atomic write through its storage adapter.
export function selectItineraryChange(current, preview, approved) {
  const active = copyValidPlan(current)
  if (approved !== true) return { plan: active, previous: null }
  if (JSON.stringify(active) !== JSON.stringify(preview?.before))
    throw Error('旅程が変わりました。変更案を作り直してください')
  return { plan: copyValidPlan(preview.after), previous: active }
}
