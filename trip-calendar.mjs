import { eventSpan } from './itinerary-validation.mjs'
import { isPendingEvent, itineraryDate } from './trip.mjs'

const utf8 = new TextEncoder()
const stamp = date => date.toISOString().replace(/[-:]|\.\d+/g, '')
const escapeText = value => value.replace(/\\/g, '\\\\')
  .replace(/\r\n|\r|\n/g, '\\n').replace(/[,;]/g, '\\$&')
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
const asUtc = (date, minutes) => stamp(new Date(Date.parse(date + 'T00:00:00+09:00') + minutes * 60000))

function fold(line) {
  const blocks = []
  let current = ''
  let bytes = 0
  for (const char of line) {
    const width = utf8.encode(char).length
    if (bytes + width > 75) {
      blocks.push(current)
      current = ' '
      bytes = 1
    }
    current += char
    bytes += width
  }
  return [...blocks, current].join('\r\n')
}

function uid(value) {
  // A stable, opaque import identifier; never includes raw plan identifiers.
  let hash = 0xcbf29ce484222325n
  for (const byte of utf8.encode(value))
    hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 0x100000001b3n)
  return hash.toString(16).padStart(16, '0') + '@trip-file.invalid'
}

export function exportCalendarDay(plan, offset, now = new Date()) {
  const date = itineraryDate(plan.start, offset)
  const events = plan.days[offset].events.filter(event => !isPendingEvent(event))
  if (!events.length) throw Error('この日に書き出せる予定はありません。')
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Travel itinerary//Day export//JA',
    'CALSCALE:GREGORIAN']
  const ids = new Set()
  for (const event of [...events].sort((a, b) => String(a.start).localeCompare(String(b.start)))) {
    const span = eventSpan(event)
    if (typeof event.id !== 'string' || !event.id.trim() || ids.has(event.id) ||
        !span ||
        typeof event.name !== 'string' || !event.name.trim() || !escapeText(event.name).trim())
      throw Error('この日の予定名と開始・終了時刻を確認してください。')
    ids.add(event.id)
    lines.push('BEGIN:VEVENT',
      'UID:' + uid(JSON.stringify([date, event.id, plan.personal === true])),
      'DTSTAMP:' + stamp(now), 'DTSTART:' + asUtc(date, span.start), 'DTEND:' + asUtc(date, span.end),
      'SUMMARY:' + escapeText(event.name.trim()), 'END:VEVENT')
  }
  return { fileName: 'trip-' + date + '.ics', text: [...lines, 'END:VCALENDAR'].map(fold).join('\r\n') + '\r\n' }
}
