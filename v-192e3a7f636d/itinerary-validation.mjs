// Prototype: fictional itinerary validation; no network or storage.
const DAY = 1440
// Next-day driving is refused for this long after the latest known drinking-day end.
// It is a conservative planning margin, never evidence that anyone is sober.
const DRINK_MARGIN = 480
const minutes = t => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t) ?
  Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) : NaN

// Minutes from the event's own date. Only an explicit flag may pass midnight, so a
// mistyped end time is still an error; an event is always shorter than 24 hours.
export function eventSpan(e) {
  const start = minutes(e?.start), end = minutes(e?.end)
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null
  if (e.endsNextDay === true) return end < start ? { start, end:end + DAY } : null
  return end > start ? { start, end } : null
}

// Overlaps are reported apart from unreadable times: a stored record may contain them, a new edit may not.
export const validate = (days, isPending = () => false, { overlaps = true } = {}) => {
  const errors = []
  if (!Array.isArray(days) || days.length !== 7) return ['7 days required']
  let carried = 0
  for (const [i, d] of days.entries()) {
    let end = carried
    for (const e of d.events ?? []) {
      const span = eventSpan(e)
      // An unfilled placeholder at 00:00 does not occupy the night before it.
      if (!span || (overlaps && !isPending(e) && span.start < end)) errors.push(`${i+1}: invalid or overlapping time`)
      if (!Number.isSafeInteger(e.cost) || e.cost < 0) errors.push(`${i+1}: invalid cost`)
      if (span && !isPending(e)) end = Math.max(end, span.end)
    }
    carried = Math.max(0, end - DAY)
  }
  return errors
}

// What an event says about drinking: 'party', 'stay' (a stay or transport) or '' when it cannot be told.
// A party counts whatever its kind. A hotel or an inn inside a longer name says nothing: people drink there.
const PARTY = new RegExp('宴|乾杯|飲み(?!物|もの|水|薬)|飲酒|晩酌|酒盛|酒場|居酒屋|日本酒|地酒|(?:忘年|新年|二次|三次|歓迎|送別)会|' +
  'パーティ|ビール|ワイン|ウイスキー|ハイボール|シャンパン|カクテル|(?:^|[^ァ-ヶー])(?:バー|パブ)(?:$|[^ァ-ヶー])|\\bbar\\b|\\bparty\\b', 'i')
const STAY = /^(?:宿泊|就寝|睡眠|仮眠|車中泊|素泊まり|チェックイン|チェックアウト)$/
export function drinkingKind(e) {
  const name = String(e.name ?? '').normalize('NFKC').trim()
  if (e.drinking === true || PARTY.test(name)) return 'party'
  return e.lodging === true || ['transit', 'flight'].includes(e.mode) || STAY.test(name) ? 'stay' : ''
}

const usesCar = e => e.mode === 'drive' || e.mode === 'car-return'

// The ends of drinking known for day i, in minutes from that day's midnight, never before the next midnight.
// clear: from a party or a stated end. end: also from anything else on that day that is not a stay.
// possible: also from an event of unknown kind in the next small hours, which only earns a warning.
const SMALL_HOURS = 300
// Ticked, or holding an event whose kind is 飲酒・宴会. One in the small hours belongs to the night before.
const markedParties = day => day.events.filter(e => e.drinking === true && !(eventSpan(e)?.start < SMALL_HOURS))
export const isDrinkingDay = day => day.alcohol === true || markedParties(day).length > 0
export function drinkingEnd(days, i) {
  const day = days[i]
  const from = minutes(day.drinkFrom), until = minutes(day.drinkUntil), stated = Number.isFinite(until)
  // An end not after the start is on the next day. So is a morning end without any start.
  let clear = { end:Math.max(DAY, stated ? until + (until <= from || (!Number.isFinite(from) && until < DAY / 2) ? DAY : 0) : 0) }
  const later = (known, e, end) => end > known.end ? { end, cause:e } : known
  for (const e of day.events) if (drinkingKind(e) === 'party') clear = later(clear, e, eventSpan(e)?.end)
  // The same party may go on as an event of the next day, before or without a pause.
  const night = [...days[i + 1]?.events ?? []].filter(e => eventSpan(e) && !usesCar(e))
    .sort((a, b) => eventSpan(a).start - eventSpan(b).start)
  for (const e of night) {
    const { start, end } = eventSpan(e)
    if (drinkingKind(e) === 'party' && (start < SMALL_HOURS || start + DAY <= clear.end)) clear = later(clear, e, end + DAY)
  }
  let known = clear
  for (const e of day.events) if (drinkingKind(e) === '') known = later(known, e, eventSpan(e)?.end)
  let possible = known
  if (!stated) for (const e of night) {
    const { start, end } = eventSpan(e)
    if (drinkingKind(e) === '' && start < SMALL_HOURS && end > 1) possible = later(possible, e, end + DAY)
  }
  return { clear, known, possible }
}

const dayName = (i, d) => d === i - 1 ? '前日' : (d + 1) + '日目'

// What to check before driving event e of day i, when the plan does not say enough to refuse it.
export function drivingWarnings(days, i, e) {
  if (!usesCar(e)) return []
  const out = []
  for (let d = i - 1; d >= 0; d--) {
    if (!isDrinkingDay(days[d])) continue
    const { possible, known } = drinkingEnd(days, d)
    const start = eventSpan(e)?.start + (i - d) * DAY
    const { cause } = possible
    if (cause && start < possible.end + DRINK_MARGIN && (possible !== known || d < i - 1))
      out.push('「' + cause.name + '」（〜' + cause.end + '）で飲酒が続いていれば、この時刻には運転できません。' +
        (d + 1) + '日目の「飲酒終了」を入力してください')
    if (d === i - 1) out.push('前日に飲酒予定。酒気が残っていれば運転しない')
  }
  // Only the name speaks of drinking, and the day is not marked: ask, do not refuse.
  for (const { p, start, end } of parties(days, i)) {
    const drive = eventSpan(e)
    if (!p.drinking && !usesCar(p) && drive?.end > start && drive.start < end + DRINK_MARGIN)
      out.push('「' + p.name + '」（〜' + p.end + '）で飲酒するなら、この時刻には運転できません。飲む場合は区分を「飲酒・宴会」にしてください')
  }
  return out
}

// Every party up to day i, in minutes from that day's midnight.
function parties(days, i) {
  return days.slice(0, i + 1).flatMap((day, d) => day.events.filter(e => drinkingKind(e) === 'party' && eventSpan(e)).map(p => {
    const { start, end } = eventSpan(p), shift = (i - d) * DAY
    // As on a drinking day, an evening party counts until midnight.
    return { p, start:start - shift, end:(d < i && start >= SMALL_HOURS ? Math.max(end, DAY) : end) - shift }
  }))
}

// Returns the first refusal. Anything unstated or ambiguous is refused.
export function drivingConflict(days) {
  for (const [i, day] of days.entries()) {
    const before = i ? days[i - 1] : null
    const today = day.events.filter(usesCar)
    const overnight = (before?.events ?? []).filter(e => usesCar(e) && e.endsNextDay)
    if (isDrinkingDay(day) && (today.length || overnight.length)) {
      const marked = markedParties(day)
      const typed = minutes(day.drinkFrom)
      const drinkFrom = Math.min(...marked.map(e => eventSpan(e)?.start), ...(day.alcohol || Number.isFinite(typed) ? [typed] : []))
      const returns = today.filter(e => e.mode === 'car-return')
      const returned = returns.length === 1 && !returns[0].endsNextDay ? eventSpan(returns[0]) : null
      const allBefore = returned && today.every(e => eventSpan(e)?.end <= returned.end) &&
        overnight.every(e => eventSpan(e)?.end - DAY <= returned.end)
      if (!Number.isFinite(drinkFrom) || !allBefore || returned.end >= drinkFrom)
        return { day:i + 1, message:'は飲酒日' + (day.alcohol ? '' : '（「' + marked[0].name + '」の区分が「飲酒・宴会」）') + 'のため運転できません。運転する場合は「車の返却」1件の終了より後の飲酒開始時刻が必要です' }
    }
    for (const { p, start, end } of parties(days, i))
      if (p.drinking && today.some(e => e !== p && eventSpan(e)?.end > start && eventSpan(e).start < end + DRINK_MARGIN))
        return { day:i + 1, message:'は飲酒から時間が空いていないため運転できません。「' + p.name + '」（〜' + p.end + '）まで飲酒とみなしています' }
    for (let d = i - 1; d >= 0; d--) {
      if (!isDrinkingDay(days[d])) continue
      const { clear, known } = drinkingEnd(days, d)
      // Beyond the next day only a clear party or a stated end refuses; the rest is a warning.
      const { end, cause } = d === i - 1 ? known : clear
      if (today.some(e => !(eventSpan(e)?.start >= end + DRINK_MARGIN - (i - d) * DAY)))
        return { day:i + 1, message:'は' + dayName(i, d) + 'の飲酒から時間が空いていないため運転できません' +
          (cause ? '。「' + cause.name + '」（〜' + cause.end + '）まで飲酒とみなしています' + (drinkingKind(cause) ? '' :
            '。違う場合は、その予定の区分を「宿泊」か「公共交通」に直してください') : '') }
    }
  }
  return null
}
