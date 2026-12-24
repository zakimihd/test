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

const usesCar = e => e.mode === 'drive' || e.mode === 'car-return'

// Returns the first refusal. Anything unstated or ambiguous is refused.
export function drivingConflict(days) {
  for (const [i, day] of days.entries()) {
    const before = i ? days[i - 1] : null
    const today = day.events.filter(usesCar)
    const overnight = (before?.events ?? []).filter(e => usesCar(e) && e.endsNextDay)
    if (day.alcohol && (today.length || overnight.length)) {
      const drinkFrom = minutes(day.drinkFrom)
      const returns = today.filter(e => e.mode === 'car-return')
      const returned = returns.length === 1 && !returns[0].endsNextDay ? eventSpan(returns[0]) : null
      const allBefore = returned && today.every(e => eventSpan(e)?.end <= returned.end) &&
        overnight.every(e => eventSpan(e)?.end - DAY <= returned.end)
      if (!Number.isFinite(drinkFrom) || !allBefore || returned.end >= drinkFrom)
        return { day:i + 1, message:'は飲酒日のため運転できません。運転する場合は「車の返却」1件の終了より後の飲酒開始時刻が必要です' }
    }
    if (before?.alcohol) {
      const lastEnd = Math.max(DAY, ...before.events.map(e => eventSpan(e)?.end ?? DAY)) - DAY
      if (today.some(e => !(eventSpan(e)?.start >= lastEnd + DRINK_MARGIN)))
        return { day:i + 1, message:'は前日の飲酒から時間が空いていないため運転できません' }
    }
  }
  return null
}
