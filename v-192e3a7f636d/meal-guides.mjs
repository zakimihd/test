const videoId = /^[A-Za-z0-9_-]{11}$/
const maxBytes = 65536
const groupIds = ['same-shop','same-dish']
const taxes = ['税込','税別','未確認']
const units = ['1人前','1皿','1セット','未確認']
const readText = (value, max = 120) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max ||
      /[\u0000-\u001f\u007f-\u009f]/u.test(value)) throw Error('文字の形式が不正です。')
  return value.trim()
}
function isoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(value + 'T00:00:00Z')
  return Number.isFinite(+parsed) && parsed.toISOString().slice(0,10) === value
}
const money = value => Number.isSafeInteger(value) && value >= 0 && value <= 100000000
function sourceUrl(source) {
  const parsed = new URL(readText(source, 1024))
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) throw Error('出典URLが不正です。')
  return parsed.href
}
export function youtubeWatchUrl(id, startSeconds = 0) {
  if (typeof id !== 'string' || !videoId.test(id)) throw Error('YouTube動画IDが不正です。')
  if (!Number.isSafeInteger(startSeconds) || startSeconds < 0 || startSeconds > 604800)
    throw Error('動画の開始秒が不正です。')
  return 'https://www.youtube.com/watch?v=' + id + (startSeconds ? '&t=' + startSeconds + 's' : '')
}
export function readMealGuides(raw) {
  if (typeof raw !== 'string' || new TextEncoder().encode(raw).length > maxBytes)
    throw Error('ガイドは64KB以内のJSONを使用してください。')
  const { version, entries } = JSON.parse(raw)
  if (version !== 1 || !Array.isArray(entries) || entries.length > 24) throw Error('形式が違います。')
  const seen = new Set()
  return entries.map(entry => {
    if (!entry || !isoDate(entry.date) || !Array.isArray(entry.menu) || entry.menu.length > 10 ||
        !Array.isArray(entry.videos) || entry.videos.length > 16) throw Error('グルメ情報の形式が違います。')
    const eventTitle = readText(entry.eventTitle)
    const key = JSON.stringify([entry.date,eventTitle])
    if (seen.has(key)) throw Error('同じ日・同じ予定のガイドが重複しています。')
    seen.add(key)
    const videosSeen = new Set()
    return {
      date:entry.date, eventTitle, shop:readText(entry.shop),
      eventPlace:entry.eventPlace === undefined ? null : readText(entry.eventPlace,160),
      menu:entry.menu.map(item => {
        if (!taxes.includes(item.tax) || !units.includes(item.unit) ||
            (item.priceYen !== null && !money(item.priceYen)) ||
            ((item.checkedOn != null || item.source != null || item.priceYen !== null) &&
             (!isoDate(item.checkedOn) || !item.source))) throw Error('料金・税込区分・単位・確認日・出典を確認してください。')
        return { name:readText(item.name), priceYen:item.priceYen, tax:item.tax, unit:item.unit,
          checkedOn:item.checkedOn ?? null, source:item.source == null ? null : sourceUrl(item.source) }
      }),
      videos:entry.videos.map(video => {
        const href = youtubeWatchUrl(video.id, video.startSeconds)
        if (!groupIds.includes(video.relation) || videosSeen.has(video.id) ||
            (video.views != null && (!Number.isSafeInteger(video.views) || video.views < 0)) ||
            (video.checkedOn != null && !isoDate(video.checkedOn)))
          throw Error('動画との関連や再生回数の形式が違います。')
        videosSeen.add(video.id)
        return { id:video.id, title:readText(video.title), relation:video.relation, startSeconds:video.startSeconds ?? 0, href,
          views:video.checkedOn && video.views != null ? video.views : null,
          checkedOn:video.checkedOn ?? null }
      })
    }
  })
}
export function videosByRelation(videos) {
  return groupIds.map(relation => ({
    relation,
    videos:videos.filter(video => video.relation === relation).sort((a,b) => {
      if (a.views === null) return b.views === null ? 0 : 1
      if (b.views === null) return -1
      return b.views - a.views
    })
  }))
}
export function selectMealGuides(entries, date, events) {
  const matches = new Map()
  for (const item of events) if (typeof item.name === 'string') {
    const name = item.name.trim()
    matches.set(name,matches.has(name) ? null : item)
  }
  return entries.filter(entry => {
    const event = matches.get(entry.eventTitle)
    if (entry.date !== date || !event) return false
    // A known venue always needs a matching guide, including restored plans
    // saved by older app versions that never recorded a change marker.
    const place = typeof event.place === 'string' ? event.place.trim() : ''
    if (place) return entry.eventPlace === place
    return event.mealGuidePlaceRequired !== true && entry.eventPlace === null
  })
}

export const savedMealKey = personal => 'travel-meal-guide:v1:' + (personal ? 'personal' : 'sample')

export function restoreMealGuides(storage, personal) {
  const saved = storage.getItem(savedMealKey(personal))
  return saved === null ? null : readMealGuides(saved)
}

export function saveMealGuides(storage, personal, entries) {
  // Store only parsed/rebuilt fields, never the raw import or generated links.
  const raw = JSON.stringify({version:1,entries:entries.map(({date,eventTitle,shop,eventPlace,menu,videos}) => ({
    date,eventTitle,shop, ...(eventPlace == null ? {} : {eventPlace}),
    menu:menu.map(({name,priceYen,tax,unit,checkedOn,source}) => ({name,priceYen,tax,unit,checkedOn,source})),
    videos:videos.map(({id,title,relation,startSeconds,views,checkedOn}) => ({id,title,relation,startSeconds,views,checkedOn}))
  }))})
  readMealGuides(raw) // Enforce the same byte and schema checks on the stored form.
  storage.setItem(savedMealKey(personal),raw)
}

export function forgetMealGuides(storage, personal) {
  storage.removeItem(savedMealKey(personal))
}
