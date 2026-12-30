// Evaluate only observable landmark placement. This never assigns a score.
export function framingHint(hands) {
  if (!hands?.length) return 'camera.centerHands';
  for (const hand of hands) {
    if (!Array.isArray(hand) || hand.length !== 21 || hand.some(point =>
      !Number.isFinite(point?.x) || !Number.isFinite(point?.y)
      || point.x < 0.01 || point.x > 0.99 || point.y < 0.01 || point.y > 0.99
    )) return 'camera.centerHands';
    if (Math.hypot(hand[0].x-hand[9].x, hand[0].y-hand[9].y) < 0.035) return 'camera.moveCloser';
  }
  return '';
}
