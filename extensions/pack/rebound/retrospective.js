/**
 * @file retrospective.js
 * Deterministic Tier 0 Retrospective Formatter for 90/180-day production milestones.
 * Zero external dependencies.
 */

import { trimToCeiling } from '../../shared/word-budget.js';

/**
 * Compiles a structured retrospective post body capped at 300 words (150 is a soft target; drafts are never padded).
 * @param {object} params
 * @param {string} params.releaseName
 * @param {number} params.daysInProduction
 * @param {string} params.originalThesis
 * @param {string} params.metricsDelta
 * @param {string} params.unexpectedEdgeCases
 * @param {string} params.architecturalTakeaway
 * @returns {string} Clean post body without external URLs.
 */
export function compileRetrospectiveBody({
  releaseName,
  daysInProduction,
  originalThesis,
  metricsDelta,
  unexpectedEdgeCases,
  architecturalTakeaway
}) {
  if (!daysInProduction) throw new Error('daysInProduction is required');
  const paragraphs = [
    `${daysInProduction} days ago, we shipped ${releaseName}. The thesis: ${originalThesis}.`,
    `What we measured: ${metricsDelta}.`,
    `Unexpected edge cases: ${unexpectedEdgeCases}.`,
    `Takeaway: ${architecturalTakeaway}.`
  ];

  return trimToCeiling(paragraphs.join('\n\n'));
}
