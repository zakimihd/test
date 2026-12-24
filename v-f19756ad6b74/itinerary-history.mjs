import { previewItineraryChange, selectItineraryChange } from './itinerary-change.mjs'
import { overlapProblem, safetyRefusal, validateStoredPlan } from './trip.mjs'

const validPlan = plan => validateStoredPlan(structuredClone(plan))
const storeName = 'plans'
const seedState = plan => ({ revision: 0, plan: validPlan(plan), previous: null })

function validRecord(raw) {
  if (raw?.version !== 1 || !Number.isSafeInteger(raw.revision) || raw.revision < 1)
    throw Error('保存された変更履歴を読み取れません')
  return { revision:raw.revision, plan:validPlan(raw.plan),
    previous:readable(raw.previous) }
}
// An unreadable undo step must not lock the current plan away.
function readable(plan) {
  try { return validPlan(plan) } catch { return null }
}

const unanswered = message => Object.assign(Error(message), { unanswered:true })
// Some phones leave IndexedDB requests unanswered. Nothing has been written while opening.
function openDatabase(api, wait) {
  return new Promise((resolve, reject) => {
    let late = false
    const timer = setTimeout(() => {
      late = true
      reject(unanswered('端末の保存場所が応答しません。保存していません。もう一度試してください'))
    }, wait)
    const settle = (action, value) => { clearTimeout(timer); action(value) }
    const request = api.open('travel.itinerary-history.v1', 1)
    request.onupgradeneeded = () => request.result.createObjectStore(storeName)
    request.onsuccess = () => late ? request.result.close() : settle(resolve, request.result)
    request.onerror = () => settle(reject, request.error)
  })
}

// The last plan known to be saved, shown read-only when the database cannot be read.
const copyKey = key => key + '.copy'
export function keepCopy(storage, key, { revision, plan }, { now = Date.now(), force = false } = {}) {
  // A slower tab must not put back an earlier plan. `force` is for a database that really started over.
  if (!revision || (!force && readCopy(storage, key)?.revision > revision)) return
  try {
    storage.setItem(copyKey(key), JSON.stringify({ version:1, savedAt:now, revision, plan }))
  } catch {
    // No room: an outdated copy would be worse than none.
    try { storage.removeItem(copyKey(key)) } catch { /* storage unavailable */ }
  }
}
export function readCopy(storage, key) {
  try {
    const { version, savedAt, revision, plan } = JSON.parse(storage.getItem(copyKey(key)))
    return version === 1 && Number.isFinite(savedAt) ? { savedAt, revision, plan:validPlan(plan) } : null
  } catch { return null }
}

// Unsaved edits, valid or not, survive a closed page. They are never shown as saved.
const draftKey = key => key + '.draft'
export function keepDraft(storage, key, revision, plan, now = Date.now()) {
  storage.setItem(draftKey(key), JSON.stringify({ version:1, savedAt:now, revision, plan }))
}
export const dropDraft = (storage, key) => storage.removeItem(draftKey(key))
export function readDraft(storage, key) {
  try {
    const { version, savedAt, revision, plan } = JSON.parse(storage.getItem(draftKey(key)))
    const shaped = version === 1 && Number.isFinite(savedAt) && plan?.days?.length === 7 && plan.days.every(day =>
      Array.isArray(day?.events) && day.events.length && day.events.every(e => typeof e?.id === 'string' &&
        ['name', 'start', 'end'].every(field => typeof e[field] === 'string')))
    return shaped ? { savedAt, revision, plan } : null
  } catch { return null }
}

// One IndexedDB transaction owns the revision check and write, even across tabs.
export function openItineraryHistory(api, key, initialPlan, { wait = 6000 } = {}) {
  if (!api || typeof key !== 'string' || !key.trim()) throw Error('端末内の保存先を指定してください')
  const seed = seedState(initialPlan)
  // A write whose answer never came: what it would have stored.
  let unsettled = null
  async function transaction(mode, apply, inspect = null) {
    const db = await openDatabase(api, wait)
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, mode)
        const store = tx.objectStore(storeName)
        const req = store.get(key)
        let error, result
        const timer = setTimeout(() => {
          // An abort that is still accepted proves that nothing was saved. Otherwise the outcome is open.
          try {
            tx.abort()
            reject(unanswered('端末の保存場所が応答しません。保存していません。もう一度試してください'))
          } catch {
            if (mode === 'readwrite' && result) unsettled = result
            reject(Object.assign(unanswered('保存できたか確認できません。同じ操作をもう一度すると確認します'), { unknown:true }))
          }
        }, wait)
        req.onsuccess = () => {
          try {
            if (inspect) {
              result = inspect(req.result, store)
              return
            }
            const state = req.result === undefined ? structuredClone(seed) : validRecord(req.result)
            const next = apply(state)
            result = next ?? state
            if (next) store.put({ version:1, ...next }, key)
          } catch (e) {
            error = e
            tx.abort()
          }
        }
        tx.onabort = () => { clearTimeout(timer); reject(error ?? tx.error ?? Error('旅程への変更を保存できません')) }
        tx.oncomplete = () => { clearTimeout(timer); resolve(result) }
      })
    } finally { db.close() }
  }
  const guard = (state, revision) => {
    if (state.revision !== revision) throw Error('別の変更が入りました。旅程を読み直してください')
    if (state.revision >= Number.MAX_SAFE_INTEGER) throw Error('旅程の変更回数が上限です')
  }
  return {
    read: () => transaction('readonly', () => null),
    // After an unanswered write: the stored state if that write did go through, else null. Requests to the
    // same store are served in order, so an answer here is final.
    async settle() {
      if (!unsettled) return null
      const expected = unsettled
      const state = await transaction('readonly', () => null)
      unsettled = null
      return state.revision === expected.revision && JSON.stringify(state.plan) === JSON.stringify(expected.plan) ? state : null
    },
    // The stored record exactly as it is, for export when read() refuses it.
    readRaw: () => transaction('readonly', null, raw => raw),
    // Replace an unreadable record by a backup. The unreadable one stays under its own key.
    rescue(plan, approved) {
      return transaction('readwrite', null, (raw, store) => {
        if (approved !== true || raw === undefined) throw Error('復元を確認できませんでした')
        const next = validPlan(plan)
        if (Boolean(next.personal) !== Boolean(seed.plan.personal))
          throw Error('このファイルは別のモードのバックアップです')
        const before = Number.isSafeInteger(raw?.revision) && raw.revision > 0 && raw.revision < 1e9 ? raw.revision : 0
        const state = { revision:before + 1, plan:next, previous:null }
        store.put(raw, key + '.unreadable.' + Date.now())
        store.put({ version:1, ...state }, key)
        return state
      })
    },
    commit(revision, edit, approved) {
      return transaction('readwrite', state => {
        if (approved !== true) return null
        guard(state, revision)
        const preview = previewItineraryChange(state.plan, edit)
        const change = selectItineraryChange(state.plan, preview, true)
        return { revision:state.revision+1, ...change }
      })
    },
    // `restore` keeps an existing record as it is; an edit may not save a refused plan.
    replace(revision, plan, approved, { restore = false } = {}) {
      return transaction('readwrite', state => {
        if (approved !== true) return null
        const next = validPlan(plan)
        // The same save again after an unanswered one that had in fact gone through.
        // Nothing to write either when nothing changed: the undo step must stay the last real change.
        const same = JSON.stringify(state.plan) === JSON.stringify(next)
        if (same && state.revision && [revision, revision + 1].includes(state.revision)) return null
        guard(state, revision)
        const refusal = restore ? '' : safetyRefusal(next) || overlapProblem(next)
        if (refusal) throw Error(refusal)
        if (Boolean(next.personal) !== Boolean(state.plan.personal))
          throw Error('このファイルは別のモードのバックアップです')
        return { revision:state.revision+1, plan:next, previous:state.plan }
      })
    },
    undo(revision, approved) {
      return transaction('readwrite', state => {
        if (approved !== true) return null
        guard(state, revision)
        if (state.previous === null) throw Error('元に戻せる変更がありません')
        return { revision:state.revision+1, plan:state.previous, previous:null }
      })
    }
  }
}
