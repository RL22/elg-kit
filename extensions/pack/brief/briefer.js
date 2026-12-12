/**
 * @file briefer.js
 * Deterministic Tier 0 Executive Brief and Milestone Memo generator.
 * Zero external dependencies.
 */

import { trimToCeiling } from '../../shared/word-budget.js';

/**
 * Compiles a clean executive digest memo capped at 300 words (150 is a soft target; drafts are never padded).
 * @param {object} params
 * @param {string} params.period
 * @param {number} params.shippedCount
 * @param {string[]} params.topWins
 * @param {object} params.kpiMetrics
 * @returns {string} Clean memo body without links.
 */
export function compileBriefBody({ period, shippedCount, topWins, kpiMetrics }) {
  const winsText = topWins.map(w => `• ${w}`).join('\n');
  const paragraphs = [
    `Engineering update (${period}): ${shippedCount} milestones shipped.`,
    winsText,
    `p99 latency ${kpiMetrics.latencyDelta}; infrastructure cost ${kpiMetrics.infrastructureCostDelta}; availability ${kpiMetrics.uptime}.`
  ];

  return trimToCeiling(paragraphs.join('\n\n'));
}
