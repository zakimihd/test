const endpoints = {
  google: ['https://www.google.com/maps/search/', 'query'],
  apple: ['https://maps.apple.com/search', 'query']
}

export function destinationQuery(value) {
  if (typeof value !== 'string' ||
      /[\u0000-\u001f\u007f-\u009f\u2028-\u202e\u2066-\u2069]/u.test(value))
    throw Error('行先は改行のない施設名または住所で入力してください。')
  const place = value.trim().replace(/ +/g, ' ')
  if (!place || Array.from(place).length > 160 ||
      /\b(?:https?|ftp|file|data|javascript|mailto|maps|geo):|www\.|^\/\//iu.test(place) ||
      /^[+-]?\d+(?:\.\d+)?\s*[,、]\s*[+-]?\d+(?:\.\d+)?$/u.test(place))
    throw Error('行先は160文字以内の施設名または住所で入力してください。URLや緯度・経度は使いません。')
  return place
}

export function destinationMapUrl(provider, value) {
  if (!Object.hasOwn(endpoints, provider)) throw Error('地図アプリを選んでください。')
  const [base, parameter] = endpoints[provider]
  const link = new URL(base)
  if (provider === 'google') link.searchParams.set('api', '1')
  link.searchParams.set(parameter, destinationQuery(value))
  return link.href
}

export function appendDestinationMap(group, place = '') {
  const section = document.createElement('details')
  section.className = 'trip-map'
  const summary = document.createElement('summary')
  summary.textContent = '外部地図で行先を開く'
  const label = document.createElement('label')
  label.textContent = '地図へ渡す行先'
  const input = document.createElement('input')
  input.type = 'text'
  input.autocomplete = 'off'
  input.value = typeof place === 'string' ? place : ''
  label.append(input)
  const note = document.createElement('small')
  note.textContent = 'この欄だけを渡します。住所や施設名を確認してください。地図の表示には通常、通信が必要です。現在地を使うかは地図アプリ側の設定によります。'
  const status = document.createElement('small')
  status.setAttribute('aria-live', 'polite')
  section.append(summary, label, note)
  for (const [provider, title] of [['google','Google マップ'],['apple','Apple マップ']]) {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = title + 'で開く'
    button.onclick = () => {
      try {
        const href = destinationMapUrl(provider, input.value)
        const link = document.createElement('a')
        link.href = href
        link.target = '_blank'
        link.rel = 'noopener noreferrer'
        link.referrerPolicy = 'no-referrer'
        document.body.append(link)
        link.click()
        link.remove()
        status.textContent = ''
      } catch (error) {
        status.textContent = error.message
      }
    }
    section.append(button)
  }
  section.append(status)
  group.append(section)
}
