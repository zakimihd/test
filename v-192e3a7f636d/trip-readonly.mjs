import { isDrinkingDay } from './itinerary-validation.mjs'
import { budgetDetails, dayOverview, safetyRefusal, overlapProblem, drinkingLabel, drinkingNote, drinkingAid, japanTime, timeRange } from './trip.mjs'

const escapeHtml = value => String(value).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';')
const yen = value => value.toLocaleString('ja-JP') + '円'

// A script-free copy that any HTML viewer can show offline. It is not a backup.
export function exportReadonlyPlan(plan, now = Date.now()) {
  const { total, remaining, booked, estimated, reserve, betting } = budgetDetails(plan, { stored:true })
  const refusal = safetyRefusal(plan), overlap = overlapProblem(plan)
  const days = dayOverview(plan, now).map(({ label, events, carried = [] }, i) =>
    '<h2>' + (i + 1) + '日目 ' + label + drinkingLabel(plan.days[i]) + '</h2>' +
    (drinkingNote(plan.days[i]) ? '<p>要確認：' + drinkingNote(plan.days[i]) + '</p>' : '') + '<ul>' +
    carried.map(e => '<li>前日から続く予定：' + escapeHtml(e.name) + '（〜' + e.end + '）</li>').join('') +
    events.map(e => '<li>' + (e.state === '未入力' ? '未入力' :
      '<b>' + timeRange(e) + '</b> ' + escapeHtml(e.name) +
      (e.place ? '<br>場所：' + escapeHtml(e.place) : '') + '<br><small>' + escapeHtml(e.state) + '</small>' +
      (e.warnings ?? []).map(text => '<br><strong>要確認：' + escapeHtml(text) + '</strong>').join('')) +
      '</li>').join('') + '</ul>').join('')
  return '<!doctype html><html lang="ja"><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width,initial-scale=1"><title>旅程（閲覧用）</title>' +
    '<style>body{font:16px/1.5 system-ui;margin:1rem;overflow-wrap:anywhere}h2{font-size:1.1rem}li{margin:.5rem 0}</style>' +
    '<h1>旅程（閲覧用）</h1><p>作成 ' + japanTime(now) + '。以後の変更は反映されません。</p>' +
    (refusal ? '<p style="border:3px solid #b00020;padding:.6rem"><strong>安全上の問題：' + escapeHtml(refusal) + '</strong></p>' : '') +
    (overlap ? '<p><strong>時刻の問題：' + escapeHtml(overlap) + '</strong></p>' : '') +
    (plan.days.some(isDrinkingDay) ? '<p>飲酒と運転：' + drinkingAid + '</p>' : '') + days +
    '<h2>予算（2名税込・航空券除外）</h2><p>総額 ' + yen(total) + ' ・ ' +
    (remaining < 0 ? '超過 ' + yen(-remaining) : '残額 ' + yen(remaining)) + '<br>予約済み ' + yen(booked) +
    ' ・ 見積 ' + yen(estimated) + ' ・ 予備費 ' + yen(reserve) +
    '<br>馬券（旅費外） ' + yen(betting) + '</p></html>\n'
}
