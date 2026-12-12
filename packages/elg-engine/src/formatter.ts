/**
 * @file formatter.ts
 * Formatter and Link Separation Engine:
 * Enforces the link placement policy by stripping all links from post_body
 * and generating the attributed go.example.com/e/:member shortlink for first_comment.
 */

import { filterAntiCringe } from './anti-cringe.js';
import {
  FormatPostOptions,
  PerspectiveOutput,
  LinkIds,
  PerspectiveRole,
} from './types.js';

export const DEFAULT_REDIRECT_HOST = 'go.example.com';

const LOOPBACK_HTTP_REGEX = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/*$/;

/** Release and post ids are limited to URL-safe characters, at most 64. */
export function cleanLinkId(id?: string): string | undefined {
  const cleaned = id?.trim().replace(/[^A-Za-z0-9._-]+/g, '-').slice(0, 64);
  return cleaned || undefined;
}

/** A post is one role's angle on one release. */
export function buildPostId(releaseId: string | undefined, role: PerspectiveRole): string | undefined {
  const release = cleanLinkId(releaseId);
  return release ? cleanLinkId(`${release.slice(0, 50)}.${role}`) : undefined;
}

const URL_REGEX = /(?:https?:\/\/|www\.)[^\s)\]]+/gi;
const MD_LINK_REGEX = /\[([^\]]+)\]\(((?:https?:\/\/|www\.)[^\s)]+)\)/gi;

/**
 * Strip all URLs and markdown links from text, keeping markdown anchor text.
 * Returns the cleaned link-free text and the list of extracted URLs.
 */
export function stripLinks(text: string): { cleaned: string; extractedLinks: string[] } {
  const extractedLinks: string[] = [];

  // Pass 1: Extract and replace markdown links [text](url) -> text
  let cleaned = text.replace(MD_LINK_REGEX, (_match, anchorText, url) => {
    if (!extractedLinks.includes(url)) {
      extractedLinks.push(url);
    }
    return anchorText;
  });

  // Pass 2: Extract and remove bare URLs
  cleaned = cleaned.replace(URL_REGEX, (match) => {
    if (!extractedLinks.includes(match)) {
      extractedLinks.push(match);
    }
    return '';
  });

  // Clean trailing artifact punctuation and extra spaces
  cleaned = cleaned
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\(\s*\)/g, '')
    .replace(/\[\s*\]/g, '')
    .replace(/\s+([,.;!?])/g, '$1')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return {
    cleaned,
    extractedLinks,
  };
}

/**
 * Construct the hardened edge redirect URL:
 * https://go.example.com/e/:member?url=<destination_url>&rid=<release>&pid=<post>
 *
 * The redirect host is served over https, except a loopback host written with an
 * explicit http:// scheme (the local demo).
 */
export function buildAttributedUrl(
  memberSlug: string,
  targetUrl?: string,
  redirectHost: string = DEFAULT_REDIRECT_HOST,
  ids: LinkIds = {}
): string {
  const scheme = LOOPBACK_HTTP_REGEX.test(redirectHost) ? 'http' : 'https';
  const cleanHost = redirectHost.replace(/^https?:\/\//, '').replace(/\/+$/, '');
  const cleanSlug = memberSlug.trim().toLowerCase().replace(/^@/, '');
  
  const query: string[] = [];
  if (targetUrl && targetUrl.trim()) {
    query.push(`url=${encodeURIComponent(targetUrl.trim())}`);
  }
  const releaseId = cleanLinkId(ids.releaseId);
  const postId = cleanLinkId(ids.postId);
  if (releaseId) query.push(`rid=${releaseId}`);
  if (postId) query.push(`pid=${postId}`);

  const url = `${scheme}://${cleanHost}/e/${cleanSlug}`;
  return query.length ? `${url}?${query.join('&')}` : url;
}

/**
 * First comment label. Neutral on purpose: it must not promise content
 * (benchmarks, open roles, docs) that the destination may not contain.
 */
export function getRoleCommentPrefix(_role: PerspectiveRole): string {
  return 'Details:';
}

/**
 * Format first comment containing attributed redirect URL.
 */
export function formatFirstComment(
  memberSlug: string,
  targetUrl?: string,
  redirectHost: string = DEFAULT_REDIRECT_HOST,
  role?: PerspectiveRole,
  releaseId?: string
): string {
  const link = buildAttributedUrl(memberSlug, targetUrl, redirectHost, {
    releaseId,
    postId: role ? buildPostId(releaseId, role) : undefined,
  });
  const prefix = role ? getRoleCommentPrefix(role) : 'Details:';
  return `🔗 ${prefix} ${link}`;
}

/**
 * Format a perspective post draft into strictly link-free post_body and first_comment.
 */
export function formatPerspectivePost(
  rawText: string,
  options: FormatPostOptions
): PerspectiveOutput {
  const {
    role,
    title = `${role.toUpperCase()} Perspective`,
    memberSlug,
    targetUrl,
    redirectHost = DEFAULT_REDIRECT_HOST,
    antiCringeOptions = {},
    releaseId,
  } = options;

  // Step 1: Strip links first so links don't count towards word budget or hype
  const { cleaned: linkFreeText, extractedLinks } = stripLinks(rawText);

  // If targetUrl wasn't provided, use the first link extracted from the draft if available
  const resolvedTargetUrl = targetUrl || (extractedLinks.length > 0 ? extractedLinks[0] : undefined);

  // Step 2: Run anti-cringe filter (hyped terms, emojis, rhetorical questions, word budget)
  const filterResult = filterAntiCringe(linkFreeText, antiCringeOptions);

  // Step 3: Format first comment with member attribution
  const firstComment = formatFirstComment(
    memberSlug,
    resolvedTargetUrl,
    redirectHost,
    role,
    releaseId
  );

  return {
    role,
    title,
    post_body: filterResult.cleaned,
    first_comment: firstComment,
    metadata: {
      word_count: filterResult.wordCount,
      character_count: filterResult.charCount,
      within_word_budget: filterResult.withinBudget,
      detected_buzzwords_removed: filterResult.removedHype,
      forbidden_emojis_removed: filterResult.removedEmojis,
      rhetorical_questions_removed: filterResult.removedRhetorical,
      links_extracted: extractedLinks,
    },
  };
}
