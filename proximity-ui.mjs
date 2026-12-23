import { assessProximity } from './proximity.mjs'

const panel = document.querySelector('#proximity')
const form = document.querySelector('#proximity-form')
const address = field => document.querySelector('#proximity-' + field)
const button = form.querySelector('button[type=submit]')
const result = address('result')
const radiusM = 150
let generation = 0

function reset() {
  generation++
  button.disabled = false
  result.textContent = '未測定。近さの確認には位置情報の許可が必要です。'
}
form.addEventListener('input', reset)
panel.addEventListener('toggle', () => { if (!panel.open) reset() })
window.addEventListener('pagehide', reset)
window.addEventListener('pageshow', event => { if (event.persisted) reset() })

form.addEventListener('submit', event => {
  event.preventDefault()
  const target = {
    latitude: address('lat').valueAsNumber,
    longitude: address('lon').valueAsNumber
  }
  if (!form.checkValidity() || !Number.isFinite(target.latitude) ||
      !Number.isFinite(target.longitude)) {
    reset()
    result.textContent = '目的地の緯度と経度を正しく入力してください。'
    return
  }
  if (!isSecureContext || !navigator.geolocation) {
    reset()
    result.textContent = 'この環境では位置を取得できません。旅程や地図で確認してください。'
    return
  }
  const request = ++generation
  button.disabled = true
  result.textContent = '現在地を1回だけ確認しています…'
  const reply = message => {
    if (request !== generation || !panel.open) return
    button.disabled = false
    result.textContent = message
  }
  try {
    navigator.geolocation.getCurrentPosition(
      ({ coords, timestamp }) => {
        const check = assessProximity({
          latitude: coords.latitude, longitude: coords.longitude,
          accuracyM: coords.accuracy, timestampMs: Math.floor(timestamp)
        }, target, { radiusM })
        if (check.status === 'unknown') {
          reply('新しく十分な精度の位置が得られませんでした。再試行するか旅程や地図で確認してください。')
          return
        }
        const label = {
          'inside-estimate':'半径150m以内の可能性があります',
          'outside-estimate':'半径150mの外の可能性があります',
          'boundary-uncertain':'誤差が半径の境界にかかっています'
        }[check.status]
        reply(label + '。直線距離の目安：約' + Math.round(check.distanceM) + 'm。')
      },
      error => {
        reply(error.code === 1 ? '位置情報が許可されていません。旅程や地図で確認してください。' :
          '現在地を取得できませんでした。再試行するか旅程や地図で確認してください。')
      },
      { enableHighAccuracy:false, timeout:8000, maximumAge:0 }
    )
  } catch {
    reply('現在地を取得できませんでした。旅程や地図で確認してください。')
  }
})
