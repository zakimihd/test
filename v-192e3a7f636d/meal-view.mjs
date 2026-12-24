import { readMealGuides, selectMealGuides, videosByRelation, savedMealKey, restoreMealGuides, saveMealGuides, forgetMealGuides } from './meal-guides.mjs'

const example = readMealGuides(JSON.stringify({"version":1,"entries":[{"date":"2030-06-26","eventTitle":"食事・宿泊","shop":"架空食堂（動作見本）","menu":[{"name":"架空の焼き魚定食","priceYen":1200,"tax":"税込","unit":"1人前","checkedOn":"2030-06-11","source":"https://example.invalid/menu"}],"videos":[{"id":"AAAAAAAAAA0","title":"同じ店の見本","relation":"same-shop","views":12000,"checkedOn":"2030-06-11"},{"id":"BBBBBBBBBB0","title":"同じ料理の見本","relation":"same-dish","views":90000,"checkedOn":"2030-06-11"}]}]}))
const element = (tag, text) => {
  const node = document.createElement(tag)
  if (text !== undefined) node.textContent = text
  return node
}
export function createMealView(personal) {
  const section = document.querySelector('#meal-guides')
  const picker = section.querySelector('#meal-file')
  const save = section.querySelector('#meal-save')
  const forget = section.querySelector('#meal-forget')
  const state = section.querySelector('#meal-status')
  const list = section.querySelector('#meal-cards')
  let entries = personal ? [] : example
  let builtIn = !personal
  let source = null // null, temporary import, or explicitly saved
  let selected = { date:'', events:[] }
  let last = ''
  let revision = 0
  let loadGeneration = 0
  let pendingLoad = false
  function syncSaveButton() {
    save.disabled = pendingLoad || source !== 'temporary'
  }
  function update(date, events) {
    selected = {date, events}
    const guides = selectMealGuides(entries,date,events)
    const next = JSON.stringify([revision,date,guides.map(x => x.eventTitle)])
    if (next === last) return
    last = next
    list.replaceChildren()
    if (!guides.length) list.append(element('p','表示中の日に一致するグルメ情報はありません。'))
    for (const guide of guides) {
      const card = element('article')
      card.append(element('h3', guide.shop), element('p', guide.eventTitle))
      card.append(element('h4','おすすめメニュー'))
      if (!guide.menu.length) card.append(element('p','メニュー未確認'))
      for (const item of guide.menu) {
        const amount = item.priceYen === null ? '料金未確認' :
          item.priceYen.toLocaleString('ja-JP') + '円（' + item.tax + '、' + item.unit + '）'
        card.append(element('p', item.name + '：' + amount))
        card.append(element('small', item.checkedOn ? '確認日：' + item.checkedOn + ' ／ 出典：' + item.source : '確認日・出典：未確認'))
      }
      for (const {relation,videos} of videosByRelation(guide.videos)) {
        card.append(element('h4', relation === 'same-shop' ? '同じ店の動画' : '同じ料理の動画'))
        const ranked = element('ol')
        ranked.dataset.relation = relation
        for (const video of videos) {
          const row = element('li')
          const count = video.views === null ? '再生回数未確認' :
            video.views.toLocaleString('ja-JP') + '回（' + video.checkedOn + '確認、出典：YouTube）'
          row.append(element('span', video.title + '：' + count))
          if (!builtIn) {
            const button = element('button','YouTubeで開く')
            button.type = 'button'
            button.onclick = () => {
              const link = element('a')
              link.href = video.href
              link.target = '_blank'
              link.rel = 'noopener noreferrer'
              link.referrerPolicy = 'no-referrer'
              document.body.append(link)
              link.click()
              link.remove()
            }
            row.append(button)
          }
          ranked.append(row)
        }
        card.append(videos.length ? ranked : element('p','候補未確認'))
      }
      if (builtIn) card.append(element('small','架空の見本です。実際の動画リンクはありません。'))
      list.append(card)
    }
  }
  function setDisplay(value, nextSource, message) {
    entries = value ?? (personal ? [] : example)
    builtIn = value === null && !personal
    source = nextSource
    syncSaveButton()
    revision++
    update(selected.date, selected.events)
    state.textContent = message
  }
  try {
    const saved = restoreMealGuides(globalThis.localStorage, personal)
    if (saved !== null) setDisplay(saved, 'saved', 'このブラウザーに保存したグルメ情報を読み込みました。')
  } catch {
    state.textContent = '端末保存を読み込めません。JSONを一時表示できます。'
  }
  save.onclick = () => {
    if (pendingLoad || source !== 'temporary') return
    try {
      saveMealGuides(globalThis.localStorage, personal, entries)
      source = 'saved'
      syncSaveButton()
      state.textContent = 'このブラウザーにグルメ情報を保存しました。旅行の予算や予定は変更していません。'
    } catch {
      state.textContent = 'このブラウザーに保存できません。一時表示と以前の保存内容は変更していません。'
    }
  }
  forget.onclick = () => {
    try {
      forgetMealGuides(globalThis.localStorage, personal)
      loadGeneration++
      pendingLoad = false
      setDisplay(null, null, 'グルメ情報を端末の保存と画面から消しました。旅程は変更していません。')
    } catch {
      state.textContent = '端末の保存を消せません。画面の内容は変更していません。'
    }
  }
  window.addEventListener('storage', event => {
    // Reconcile deletions made in another tab without writing or importing across modes.
    if (source === 'saved' && (event.key === null || event.key === savedMealKey(personal)) && event.newValue === null) {
      setDisplay(null, null, '別のタブで消したグルメ情報を画面から取り除きました。')
    }
  })
  picker.onchange = async () => {
    const file = picker.files[0]
    picker.value = ''
    if (!file) return
    const id = ++loadGeneration
    pendingLoad = true
    syncSaveButton()
    state.textContent = '新しいグルメ情報を読み込んでいます。'
    try {
      if (file.size > 65536) throw Error('ガイドは64KB以内のJSONを使用してください。')
      const loaded = readMealGuides(await file.text())
      if (id !== loadGeneration) return
      setDisplay(loaded, 'temporary', '一時表示しました。「このブラウザーに保存」を押さない限り、再読み込みすると消えます。')
    } catch {
      if (id === loadGeneration) state.textContent = 'ガイドを読み込めませんでした。前の表示は変更していません。'
    } finally {
      if (id === loadGeneration) {
        pendingLoad = false
        syncSaveButton()
      }
    }
  }
  return update
}
