import { isPendingEvent } from './trip.mjs'

// What the browser itself reports, never a guess from its name. null means "cannot tell".

export function launchedFromIcon({ navigator, matchMedia }) {
  if (navigator?.standalone === true) return true
  if (typeof matchMedia === 'function') {
    if (matchMedia('(display-mode: standalone)').matches) return true
    if (matchMedia('(display-mode: browser)').matches) return false
  }
  return navigator?.standalone === false ? false : null
}

// A real write to a throwaway database. Private windows may pass: this proves writing, not lasting.
export async function canStore(api, wait = 3000) {
  let timer
  const probe = new Promise(resolve => {
    try {
      const open = api.open('travel.storage-check.v1', 1)
      open.onupgradeneeded = () => open.result.createObjectStore('check')
      open.onerror = open.onblocked = () => resolve(false)
      open.onsuccess = () => {
        const db = open.result
        const finish = result => {
          db.close()
          try { api.deleteDatabase('travel.storage-check.v1') } catch { /* empty leftover */ }
          resolve(result)
        }
        try {
          const tx = db.transaction('check', 'readwrite')
          tx.objectStore('check').put(1, 'probe')
          tx.oncomplete = () => finish(true)
          tx.onabort = tx.onerror = () => finish(false)
        } catch { finish(false) }
      }
    } catch { resolve(false) }
  })
  const timeout = new Promise(resolve => { timer = setTimeout(() => resolve(null), wait) })
  try { return await Promise.race([probe, timeout]) } finally { clearTimeout(timer) }
}

export async function keepsData(storage) {
  try { return typeof storage?.persisted === 'function' ? await storage.persisted() : null } catch { return null }
}

export function placeText(icon) {
  return icon === true ? '今の開き方：ホーム画面のアイコン' :
    icon === false ? '今の開き方：ブラウザーの画面（このままでも使えます）' : '今の開き方：確認できません'
}

export function storageAdvice(writable, kept) {
  if (writable === false) return { warning:true,
    text:'ここには保存できません。入力しても残りません。プライベート（シークレット）ではない Chrome か Safari の画面で開き直してください。' }
  if (writable && kept === true) return { warning:false,
    text:'保存できます。ブラウザーが自動で消さない設定です。念のため JSON の控えも取ってください。' }
  return { warning:true,
    text:(writable ? '保存はできますが、長く残るかは確認できません。' : '保存できるか確認できません。') +
      'プライベートブラウズや、ほかのアプリの中で開いた画面では、閉じると消えることがあります。' +
      '1件保存したら一度閉じて開き直し、予定が残っているか確かめてから続きを入力してください。' }
}

// The first save in one step. Anything already typed in the full form is kept.
export function firstPlan(plan, { start, limit, name, eventStart, eventEnd, cost }, newId) {
  const next = structuredClone(plan)
  if (start) next.start = start
  if (Number.isFinite(limit)) next.limit = limit
  const event = { name:name.trim(), start:eventStart, end:eventEnd, cost, booked:false, pending:false }
  const events = next.days[0].events
  if (events.length === 1 && isPendingEvent(events[0])) Object.assign(events[0], event)
  else events.push({ id:newId, ...event })
  events.sort((a, b) => a.start.localeCompare(b.start))
  return next
}
