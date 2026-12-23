import { previewItineraryChange, selectItineraryChange } from './itinerary-change.mjs'
import { safetyRefusal, validateStoredPlan } from './trip.mjs'

const validPlan = plan => validateStoredPlan(structuredClone(plan))
const storeName = 'plans'
const seedState = plan => ({ revision: 0, plan: validPlan(plan), previous: null })

function validRecord(raw) {
  if (raw?.version !== 1 || !Number.isSafeInteger(raw.revision) || raw.revision < 1)
    throw Error('保存された変更履歴を読み取れません')
  return { revision:raw.revision, plan:validPlan(raw.plan),
    previous:raw.previous === null ? null : validPlan(raw.previous) }
}

function openDatabase(api) {
  return new Promise((resolve, reject) => {
    const request = api.open('travel.itinerary-history.v1', 1)
    request.onupgradeneeded = () => request.result.createObjectStore(storeName)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

// One IndexedDB transaction owns the revision check and write, even across tabs.
export function openItineraryHistory(api, key, initialPlan) {
  if (!api || typeof key !== 'string' || !key.trim()) throw Error('端末内の保存先を指定してください')
  const seed = seedState(initialPlan)
  async function transaction(mode, apply) {
    const db = await openDatabase(api)
    try {
      return await new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, mode)
        const store = tx.objectStore(storeName)
        const req = store.get(key)
        let error, result
        req.onsuccess = () => {
          try {
            const state = req.result === undefined ? structuredClone(seed) : validRecord(req.result)
            const next = apply(state)
            result = next ?? state
            if (next) store.put({ version:1, ...next }, key)
          } catch (e) {
            error = e
            tx.abort()
          }
        }
        tx.onabort = () => reject(error ?? tx.error ?? Error('旅程への変更を保存できません'))
        tx.oncomplete = () => resolve(result)
      })
    } finally { db.close() }
  }
  const guard = (state, revision) => {
    if (state.revision !== revision) throw Error('別の変更が入りました。旅程を読み直してください')
    if (state.revision >= Number.MAX_SAFE_INTEGER) throw Error('旅程の変更回数が上限です')
  }
  return {
    read: () => transaction('readonly', () => null),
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
        guard(state, revision)
        const next = validPlan(plan)
        const refusal = restore ? '' : safetyRefusal(next)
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
