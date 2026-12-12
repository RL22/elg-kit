/**
 * @file adapter.js
 * Deterministic Tier 0 Role Adapter and Perspective Translator for ELG Kit.
 * Zero external dependencies.
 */

import { trimToCeiling } from '../../shared/word-budget.js';

const ROLE_LABELS = { gtm: 'GTM view', talent: 'Team view', product: 'Product view' };

/**
 * Strips links from a body and caps it at 300 words. Adds no text of its own.
 * @param {string} rawBody
 * @returns {string}
 */
export function boundAdaptedBody(rawBody) {
  const cleaned = (rawBody || '').replace(/https?:\/\/[^\s)]+/gi, '').replace(/[ \t]{2,}/g, ' ').trim();
  return trimToCeiling(cleaned);
}

/**
 * Formats dual-attribution first comment for cross-functional reposts.
 * @param {string} originalAuthor
 * @param {string} edgeUrl
 * @param {string} role
 * @returns {string}
 */
export function formatDualAttribution(originalAuthor, edgeUrl, role = 'gtm') {
  return `${ROLE_LABELS[role] || ROLE_LABELS.gtm} of work by @${originalAuthor}. Details: ${edgeUrl}`;
}
