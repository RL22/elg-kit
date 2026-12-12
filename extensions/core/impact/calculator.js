/**
 * @file calculator.js
 * Calculation helper for click reports. It does not fetch or measure anything.
 * Zero external dependencies.
 */

/**
 * Arithmetic over caller-supplied click counts. The read multiplier and value per
 * read have no defaults: without them the derived figures are null.
 * @param {object} params
 * @param {string} params.memberSlug
 * @param {number} params.timeframeDays
 * @param {number} params.totalRawClicks
 * @param {number} params.humanClicks
 * @param {number|null} [params.verifiedReadMultiplier]
 * @param {number|null} [params.valuePerVerifiedRead]
 * @param {Array<{source: string, count: number}>} [params.referrers=[]]
 * @returns {object} Full ImpactReport object
 */
export function calculateImpactReport({
  memberSlug,
  timeframeDays = 30,
  totalRawClicks = 0,
  humanClicks = 0,
  verifiedReadMultiplier = null,
  valuePerVerifiedRead = null,
  referrers = []
}) {
  const safeHumanClicks = Math.min(totalRawClicks, Math.max(0, humanClicks));
  const botClicksFiltered = Math.max(0, totalRawClicks - safeHumanClicks);
  const verifiedReads = verifiedReadMultiplier === null ? null : Math.round(safeHumanClicks * verifiedReadMultiplier);
  const readThroughRate = verifiedReads === null ? null : safeHumanClicks > 0 ? Number((verifiedReads / safeHumanClicks).toFixed(3)) : 0;
  const estimatedPipelineValue = verifiedReads === null || valuePerVerifiedRead === null
    ? null
    : Number((verifiedReads * valuePerVerifiedRead).toFixed(2));

  // Compute referrer percentages
  const totalReferrerHits = referrers.reduce((sum, r) => sum + (r.count || 0), 0);
  const topReferrers = referrers
    .map(r => ({
      source: r.source || 'Direct / Other',
      count: r.count || 0,
      percentage: totalReferrerHits > 0 ? Number(((r.count / totalReferrerHits) * 100).toFixed(1)) : 0
    }))
    .sort((a, b) => b.count - a.count);

  return {
    memberSlug,
    timeframeDays,
    totalRawClicks,
    humanClicks: safeHumanClicks,
    botClicksFiltered,
    verifiedReads,
    readThroughRate,
    estimatedPipelineValue,
    topReferrers
  };
}
