'use strict';
const { config, isInternal } = require('./config');

/**
 * Who a message is for when nobody is @mentioned.
 *
 * It goes to the default owners, and only when the message actually reads like
 * it wants an answer. Without that guard every "ok" and "thanks" in every
 * channel mails them both.
 *
 * We deliberately do not guess at names written in the text. "we spoke to
 * Aparna about this" is not a request to Aparna, and guessing wrong means
 * emailing the wrong person, which is how people learn to ignore the alerts.
 */

const QUESTION_HINTS = [
  'can you', 'could you', 'can we', 'could we', 'can someone', 'please', 'pls', 'plz',
  'need', 'needs', 'any update', 'update on', 'status', 'eta', 'when will',
  'when can', 'let me know', 'lmk', 'waiting on', 'following up', 'follow up',
  'thoughts', 'confirm', 'check this', 'take a look', 'review', 'how can',
  'what about', 'why is', 'is there', 'are we', 'did we', 'do we',
];

/** Does this message look like it is asking someone for something? */
function looksLikeRequest(text) {
  const hay = String(text || '').toLowerCase().trim();
  if (!hay) return false;
  if (hay.includes('?')) return true;
  return QUESTION_HINTS.some((hint) => hay.includes(hint));
}

function defaultOwnerEmails() {
  return config.untagged.defaultOwners.filter(isInternal);
}

module.exports = { looksLikeRequest, defaultOwnerEmails };
