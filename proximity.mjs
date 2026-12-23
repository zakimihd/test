const EARTH_RADIUS_M = 6371008.8
const radians = degrees => degrees * Math.PI / 180
const numberIn = (value, min, max) => Number.isFinite(value) && value >= min && value <= max
const validPoint = point => point && numberIn(point.latitude, -90, 90) && numberIn(point.longitude, -180, 180)

export function sphericalDistanceM(a, b) {
  if (!validPoint(a) || !validPoint(b)) throw new TypeError('Invalid coordinate')
  const latitudeDelta = radians(b.latitude - a.latitude)
  const longitudeDelta = radians(b.longitude - a.longitude)
  const h = Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) *
    Math.sin(longitudeDelta / 2) ** 2
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(Math.max(0, Math.min(1, h))))
}

// Pure and local. The caller supplies an opt-in position estimate; this module
// neither requests, persists nor transmits it and never decides to send alerts.
export function assessProximity(position, target, {
  radiusM, nowMs = Date.now(), maxAgeMs = 60000, maxAccuracyM = 100,
} = {}) {
  const unknown = reason => ({status:'unknown', reason})
  if (!validPoint(target) || !numberIn(radiusM, 1, 100000) ||
      !Number.isSafeInteger(nowMs) || nowMs < 0 ||
      !Number.isSafeInteger(maxAgeMs) || maxAgeMs < 0 ||
      !numberIn(maxAccuracyM, 0, 100000))
    return unknown('invalid-policy')
  if (!validPoint(position) || !numberIn(position.accuracyM, 0, 100000) ||
      !Number.isSafeInteger(position.timestampMs) || position.timestampMs < 0)
    return unknown('invalid-position')
  if (position.timestampMs > nowMs) return unknown('future-position')
  if (nowMs - position.timestampMs > maxAgeMs) return unknown('stale-position')
  if (position.accuracyM > maxAccuracyM) return unknown('low-accuracy')
  const distanceM = sphericalDistanceM(position, target)
  const status = distanceM + position.accuracyM <= radiusM ? 'inside-estimate' :
    distanceM - position.accuracyM > radiusM ? 'outside-estimate' : 'boundary-uncertain'
  return {status, distanceM}
}
