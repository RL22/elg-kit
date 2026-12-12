/**
 * @file synthesizer.js
 * Deterministic Tier 0 Engineering Q&A and FAQ Synthesizer.
 * Zero external dependencies.
 */

import { trimToCeiling } from '../../shared/word-budget.js';

/**
 * Compiles a question-and-answer technical post capped at 300 words (150 is a soft target; drafts are never padded).
 * @param {object} params
 * @param {string} params.question
 * @param {string} params.answeredBy
 * @param {string} params.technicalSummary
 * @returns {string} Clean post body without external URLs.
 */
export function compileFaqBody({ question, answeredBy, technicalSummary }) {
  const paragraphs = [`Question: "${question.replace(/[?]+$/, '')}?"`, technicalSummary];

  return trimToCeiling(paragraphs.join('\n\n'));
}
