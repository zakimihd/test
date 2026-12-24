import { validate, drivingConflict, drivingWarnings, isDrinkingDay } from './itinerary-validation.mjs'
import { savedWeatherSnapshot } from './weather-status.mjs'

const money = n => Number.isSafeInteger(n) && n >= 0 && n <= 100000000

export function safetyRefusal(plan) {
  const conflict = drivingConflict(plan.days)
  return conflict ? conflict.day + '日目' + conflict.message : ''
}

const timeError = error => error.split(':')[0] + '日目の時刻の順序と重複を確認してください（日をまたぐ予定は「翌日に終了」を選択）'

// '' or the first day whose times overlap.
export function overlapProblem(plan) {
  const errors = validate(plan.days, isPendingEvent)
  return errors.length ? timeError(errors[0]) : ''
}

// `stored` skips the driving refusal and overlaps so the owner's only record can always be read,
// exported and restored. Callers that skip them must show safetyRefusal() and overlapProblem() instead.
export function budgetDetails(plan, { stored = false } = {}) {
  const { days, limit, reserve, tickets } = plan
  if (![limit, reserve, tickets].every(money) || !Array.isArray(days) ||
      days.length !== 7 || days.some(d => !Array.isArray(d?.events) || !d.events.length))
    throw Error('7日分の予定と金額を入力してください')
  // Betting money is a separate wallet: it never uses travel budget or reserve.
  let total = reserve
  const costs = new Map()
  for (const day of days) {
    for (const e of day.events) {
      if (!e || !money(e.cost) || !e.id?.trim() || !e.name?.trim() ||
          typeof e.booked !== 'boolean') throw Error((days.indexOf(day)+1) + '日目の予定・金額を確認してください')
      if (e.mode === 'flight') continue
      // The same booking may be listed on several days; another event that merely shares an id is counted too.
      const item = JSON.stringify([e.id, e.name.trim()])
      const prior = costs.get(item)
      if (prior && prior.booked === e.booked && prior.cost !== e.cost)
        throw Error('同一区間の金額が矛盾しています')
      if (!prior || e.booked) costs.set(item, e)
    }
  }
  const errors = validate(days, isPendingEvent, { overlaps:!stored })
  if (errors.length) throw Error(timeError(errors[0]))
  const refusal = stored ? '' : safetyRefusal(plan)
  if (refusal) throw Error(refusal)
  let booked = 0
  let estimated = 0
  for (const e of costs.values()) {
    if (e.booked) booked += e.cost
    else estimated += e.cost
  }
  total += booked + estimated
  if (!Number.isSafeInteger(total)) throw Error('合計額が大きすぎます')
  return { total, remaining: limit - total, booked, estimated, reserve, betting: tickets }
}

// The numeric balance is not money available to spend if days are unfilled.
// `pending` alone is not trusted: earlier versions left it on events the owner had filled in, which hid them.
export function isPendingEvent(event) {
  return Boolean(event.pending ?? /^draft[1-6]$/.test(event.id)) && isUntouched(event)
}
function isUntouched(e) {
  return ['', '未入力'].includes(String(e.name ?? '').trim()) && e.start === '00:00' && e.end === '00:01' &&
    !e.cost && !e.booked && !e.endsNextDay && !e.needsReservation && !e.hoursUnconfirmed &&
    !e.lodging && !e.drinking && !e.place?.trim() && !e.source?.trim() && (e.mode ?? 'other') === 'other'
}

export function itineraryDate(start, offset) {
  const date = new Date(String(start) + 'T00:00:00Z')
  if (!Number.isFinite(+date) || !date.toISOString().startsWith(start + 'T') ||
      !Number.isInteger(offset) || offset < 0 || offset > 6)
    throw Error('開始日を確認してください')
  date.setUTCDate(date.getUTCDate() + offset)
  return date.toISOString().slice(0, 10)
}

export const drinkingLabel = day => !isDrinkingDay(day) ? '' :
  day.drinkFrom ? '（飲酒 ' + day.drinkFrom + '〜' + (day.drinkUntil ?? '') + '・以後運転不可）' : '（飲酒日・運転不可）'

export const drinkingNote = day => isDrinkingDay(day) && !day.drinkUntil ?
  '飲酒終了が未入力です。実際の終わりがその日と深夜の予定より遅いと、翌日の運転の判定が甘くなります' : ''

export const drinkingAid = 'この確認は計画の目安です。安全に運転できることを示すものではありません。'

export const timeRange = e => e.start + '〜' + (e.endsNextDay ? '翌' : '') + e.end

function eventWarnings(event, plan, day, now) {
  return [
    ...(event.needsReservation && !event.booked ? ['予約が必要・未予約'] : []),
    ...(event.hoursUnconfirmed ? ['営業日未確認'] : []),
    ...(checkedInFuture(event, now) ? ['確認した時刻が未来です。端末の時計を確認し、記録し直してください'] : []),
    ...drivingWarnings(plan.days, day, event)
  ]
}

export function dayOverview(plan, now = Date.now()) {
  return plan.days.map(({events}, i) => {
    const label = itineraryDate(plan.start, i)
    const previousDay = plan.days[i - 1]
    // Yesterday's overnight events stay visible after midnight.
    const carried = (previousDay?.events ?? []).filter(e => e.endsNextDay && !isPendingEvent(e))
      .map(e => ({ end:e.end, name:e.name }))
    return { label, ...(carried.length ? { carried } : {}), events: [...events].sort((a, b) => a.start.localeCompare(b.start))
      .map(e => ({
        start: e.start, end: e.end, name: e.name,
        ...(e.endsNextDay ? { endsNextDay:true } : {}),
        ...(!isPendingEvent(e) && eventWarnings(e, plan, i, now).length ? { warnings:eventWarnings(e, plan, i, now) } : {}),
        ...(typeof e.place === 'string' && e.place ? { place:e.place } : {}),
        state: isPendingEvent(e) ? '未入力' : e.booked ? '予約済み（手入力）' :
          recordLabel(e, now).startsWith('手動確認 ') ? '見積確認済み' : '未確認'
      })) }
  })
}

export function itineraryReadiness(plan) {
  const incompleteDays = []
  let uncheckedEstimates = 0
  for (const [index, day] of plan.days.entries()) {
    if (day.events.some(isPendingEvent)) incompleteDays.push(index + 1)
    for (const event of day.events) {
      if (!isPendingEvent(event) && !event.booked && event.mode !== 'flight' &&
          !recordLabel(event).startsWith('手動確認 ')) uncheckedEstimates++
    }
  }
  return { incompleteDays, uncheckedEstimates }
}

export function summarize(plan, options) {
  const { total, remaining } = budgetDetails(plan, options)
  return { total, remaining }
}

// Index of today in Japan, or -1 outside the trip.
export function tripDay(start, now = Date.now()) {
  const today = new Date(now + 9 * 3600000).toISOString().slice(0, 10)
  const day = (Date.parse(today) - Date.parse(start)) / 86400000
  return day >= 0 && day < 7 ? day : -1
}
export const currentDay = (start, now) => Math.max(0, tripDay(start, now))

export function forecast(plan, day, online, now = new Date().toISOString()) {
  const label = itineraryDate(plan.start, day)
  const itineraryTime = new Date(label + 'T' + plan.days[day].events[0].start + ':00+09:00').toISOString()
  return { label, ...savedWeatherSnapshot(plan.weather, { now, online, itineraryTime }) }
}

export function sample() {
  return {
    start: '2030-06-25', limit: 160000, reserve: 10000, tickets: 2000,
    weather: { kind: 'forecast', source: '架空気象台', confidence: '中',
      issuedAt: '2030-06-11T00:00:00Z', expiresAt: '2030-06-12T00:00:00Z',
      validFrom: '2030-06-11T00:00:00Z', validUntil: '2030-06-13T00:00:00Z' },
    days: ['空港バス','美術館','動物園','競馬場','水族館','温泉','帰路の列車'].map((name, i) => ({
      events: [
        { id: 'visit'+i, name, start:'09:00', end:'11:00', cost:6000, booked:false },
        { id: 'stay'+i, name:i===6?'食事':'食事・宿泊', start:'18:00', end:'20:00',
          cost:i===6?6000:17000, booked:i<2 }
      ]
    }))
  }
}

const validInstant = value => typeof value === 'string' && Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString() === value
// A clock set back, or a record from a device running ahead. It marks the event, never the whole plan.
const checkedInFuture = (event, now) => validInstant(event.checkedAt) && Date.parse(event.checkedAt) > now

// Never derive a confirmation from the current clock, trip date or booking flag.
export function recordLabel(event, now = Date.now()) {
  const { source, checkedAt } = event
  if (typeof source !== 'string' || !source.trim() || !checkedAt)
    return '確認日時未取得 ・ 暫定'
  if (!validInstant(checkedAt)) return '確認日時不正 ・ 要再確認'
  const time = Date.parse(checkedAt)
  if (time > now) return '確認日時が未来 ・ 要確認'
  return '手動確認 ' + japanTime(time) + ' ・ ' + source.trim()
}

export function japanTime(time) {
  return new Date(time + 9 * 3600000).toISOString().slice(0, 16).replace('T', ' ') + ' JST'
}

// File-size policy applies to exported/imported JSON only, not an existing browser record.
export function readBackup(raw) {
  if (new TextEncoder().encode(raw).length > 1048576) throw Error('1MBを超えています')
  const {version, plan} = JSON.parse(raw)
  if (version !== 1) throw Error('形式が違います')
  // An overspent plan is still the owner's only record; it must stay portable.
  return validateStoredPlan(plan)
}

export function validateStoredPlan(plan) {
  if (plan === null || typeof plan !== 'object' || Array.isArray(plan) ||
      ('personal' in plan && typeof plan.personal !== 'boolean'))
    throw Error('旅程の形式が違います')
  summarize(plan, { stored:true })
  plan.days.forEach((day, index) => {
    forecast(plan, index, false)
    if (day.alcohol !== undefined && typeof day.alcohol !== 'boolean') throw Error('飲酒設定が不正です')
    for (const time of [day.drinkFrom, day.drinkUntil])
      if (time !== undefined && !/^(?:(?:[01]\d|2[0-3]):[0-5]\d)?$/.test(time)) throw Error('飲酒設定が不正です')
    for (const e of day.events) {
      if (!['other','drive','car-return','transit','flight'].includes(e.mode ?? 'other') ||
          ['endsNextDay','needsReservation','hoursUnconfirmed','lodging','drinking'].some(flag => flag in e && typeof e[flag] !== 'boolean') ||
          ('pending' in e && typeof e.pending !== 'boolean') ||
          ('mealGuidePlaceRequired' in e && typeof e.mealGuidePlaceRequired !== 'boolean') ||
          ('source' in e && typeof e.source !== 'string') ||
          ('place' in e && typeof e.place !== 'string') ||
          ('checkedAt' in e && !(validInstant(e.checkedAt) && e.source?.trim())))
        throw Error('予定が不正です')
    }
  })
  return plan
}

export function restoreBackup(raw, storage, key, approve) {
  const plan = readBackup(raw)
  if (!approve(plan)) return false
  const value = JSON.stringify(plan)
  const previous = storage.getItem(key)
  try {
    storage.setItem(key, value)
    if (storage.getItem(key) !== value) throw Error('保存内容が一致しません')
  } catch (error) {
    // Web Storage writes are atomic, but still roll back a write that
    // returned an unexpected result. Avoid rewriting unchanged data on quota failure.
    try {
      if (storage.getItem(key) !== previous) {
        if (previous === null) storage.removeItem(key)
        else storage.setItem(key, previous)
      }
    } catch {
      throw Error('保存の取り消しを確認できません', { cause: error })
    }
    throw error
  }
  return true
}

// The app shell is public: no default may hint at the owner's real dates or budget.
export function personalDraft(now = Date.now()) {
  return {
    personal: true, start:new Date(now + 9 * 3600000).toISOString().slice(0, 10), limit:100000, reserve:0, tickets:0,
    days: Array.from({length:7}, (_, i) => ({events:[{
      id:'draft'+i, name:'未入力', start:'00:00', end:'00:01',
      cost:0, booked:false, pending:true
    }]}))
  }
}
