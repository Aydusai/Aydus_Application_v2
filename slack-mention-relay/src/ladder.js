'use strict';
const { config } = require('./config');
const store = require('./db');

const MAX_MINUTES = 7 * 24 * 60;

/** A channel's four stage timings in minutes: its own where set, the default otherwise. */
function ladderFor(channelId) {
  const c = store.getChannelConfig(channelId) || {};
  const out = [1, 2, 3, 4].map((n, i) => c[`stage${n}_minutes`] || config.escalation[i]);
  // A stored ladder that doesn't climb (shouldn't happen, the API refuses it)
  // falls back whole rather than reminding out of order.
  return isValidLadder(out) ? out : [...config.escalation];
}

function isValidLadder(mins) {
  return mins.length === 4 && mins.every((m, i) =>
    Number.isInteger(m) && m >= 1 && m <= MAX_MINUTES && (i === 0 || m > mins[i - 1]));
}

module.exports = { ladderFor, isValidLadder, MAX_MINUTES };
