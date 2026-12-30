export const DEFAULT_COOLDOWN_MS = 5000;

/**
 * Pure 5-second inactivity cooldown state machine for AI sign recording.
 */
export function createCooldownState({ durationMs = DEFAULT_COOLDOWN_MS, startedAt = 0 } = {}) {
  return {
    active: true,
    durationMs,
    lastActivityAt: startedAt,
  };
}

export function refreshCooldown(state, now) {
  if (!state?.active) return state;
  return {
    ...state,
    lastActivityAt: Math.max(state.lastActivityAt, now),
  };
}

export function evaluateCooldown(state, now) {
  if (!state?.active) {
    return { active: false, expired: false, remainingMs: 0 };
  }
  const elapsed = Math.max(0, now - state.lastActivityAt);
  const remainingMs = Math.max(0, state.durationMs - elapsed);
  return {
    active: remainingMs > 0,
    expired: remainingMs === 0,
    remainingMs,
  };
}
