export function mergeDeck(payload, existing, words) {
  if (payload?.language !== 'ASL' || payload.version !== 1 || !Array.isArray(payload.concepts)
      || payload.concepts.length > 1000 || payload.concepts.some(id => typeof id !== 'string')) {
    throw new TypeError('Invalid ASL deck');
  }
  const allowed = new Set(words.map(word => word.id));
  const cards = new Set(existing);
  let missing = 0, repeated = 0;
  for (const id of payload.concepts) {
    if (!allowed.has(id)) missing++;
    else if (cards.has(id)) repeated++;
    else cards.add(id);
  }
  return {cards:[...cards], missing, repeated, added:cards.size-existing.length};
}

export function summarizeWeek(events, timeZone, now = new Date()) {
  const format = new Intl.DateTimeFormat('sv-SE', {timeZone, year:'numeric', month:'2-digit', day:'2-digit'});
  const midnight = Date.parse(format.format(now) + 'T00:00:00Z');
  const totals = new Map();
  for (const row of events) {
    const day = format.format(new Date(row.reviewedAt));
    totals.set(day, (totals.get(day) || 0) + 1);
  }
  const week = Array.from({length:7}, (_, i) => {
    const day = new Date(midnight - (6-i)*86400000).toISOString().slice(0,10);
    return {label:day.slice(5), total:totals.get(day) || 0};
  });
  const max = Math.max(1,...week.map(day => day.total));
  return week.map(day => ({...day,height: Math.round(50*day.total/max)}));
}
