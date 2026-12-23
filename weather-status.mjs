// Accept canonical UTC timestamps so freshness never depends on the device timezone.
function utcMillis(value) {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)) {
    return NaN;
  }
  const millis = Date.parse(value);
  const canonical = value.includes(".") ? value : value.replace(/Z$/, ".000Z");
  return Number.isFinite(millis) && new Date(millis).toISOString() === canonical ? millis : NaN;
}

// Classify a saved weather record for the requested itinerary time. The caller
// supplies the current time and the expiry recorded when the forecast was saved.
export function weatherStatus(record, { now, itineraryTime, online }) {
  const offline = online === false;
  if (!record) return { status: "missing", offline };
  if (typeof record.source !== "string" || !record.source.trim()) {
    return { status: "invalid", offline };
  }
  if (record.kind === "climate") return { status: "climate", offline };
  const [current, target, issued, start, end, expires] = [
    now, itineraryTime, record.issuedAt, record.validFrom, record.validUntil, record.expiresAt,
  ].map(utcMillis);
  if (
    record.kind !== "forecast" ||
    ![current, target, issued, start, end, expires].every(Number.isFinite) ||
    start >= end || issued > current || issued >= expires || issued >= end
  ) {
    return { status: "invalid", offline };
  }
  const stale = current >= expires || current >= end;
  // A changed itinerary can leave a forecast both inapplicable and expired.
  if (target < start || target >= end) return { status: "outside-period", offline, stale };
  return { status: stale ? "stale" : "forecast", offline };
}

// The itinerary can render source and uncertainty from the saved record while offline.
export function savedWeatherSnapshot(record, context) {
  const classification = weatherStatus(record, context);
  if (["missing", "invalid"].includes(classification.status)) return classification;
  const provenance = { source: record.source.trim() };
  if (typeof record.confidence === "string" && record.confidence.trim()) {
    provenance.confidence = record.confidence.trim();
  } else if (Number.isFinite(record.confidence)) {
    provenance.confidence = record.confidence;
  }
  if (record.kind === "forecast") {
    const { issuedAt, validFrom, validUntil, expiresAt } = record;
    Object.assign(provenance, { issuedAt, validFrom, validUntil, expiresAt });
  }
  return { ...classification, provenance };
}
