"use strict";

const MAINTAINER_ASSOCIATIONS = new Set(["OWNER", "MEMBER", "COLLABORATOR"]);
const WRITE_PERMISSIONS = new Set(["admin", "maintain", "write"]);
const DECISION_REVIEW_STATES = new Set(["CHANGES_REQUESTED", "APPROVED"]);

const HOUR_MS = 60 * 60 * 1000;
const NEEDS_ANSWER_OVERDUE_MS = 24 * HOUR_MS;
const DECISION_OVERDUE_MS = 72 * HOUR_MS;

const LABELS = {
  contribution: {
    name: "contribution",
    color: "0e8a16",
    description: "Outside contribution",
  },
  needsAnswer: {
    name: "needs-answer",
    color: "d93f0b",
    description: "Outside contribution waiting for a maintainer answer",
  },
  overdue: {
    name: "overdue",
    color: "b60205",
    description: "Outside contribution waiting >24h for an answer or >72h without a decision",
  },
};

function isBotUser(user) {
  if (!user) return false;
  if (user.type === "Bot") return true;
  return typeof user.login === "string" && user.login.toLowerCase().endsWith("[bot]");
}

function isMaintainerAssociation(association) {
  return typeof association === "string" && MAINTAINER_ASSOCIATIONS.has(association.toUpperCase());
}

function isOutsideAuthor(association, user) {
  if (isBotUser(user)) return false;
  return !isMaintainerAssociation(association);
}

function hasWritePermission(permission) {
  return typeof permission === "string" && WRITE_PERMISSIONS.has(permission.toLowerCase());
}

function labelNameSet(labels) {
  const out = new Set();
  for (const label of labels || []) {
    const name = typeof label === "string" ? label : label && label.name;
    if (typeof name === "string" && name) out.add(name);
  }
  return out;
}

/**
 * Pure decision function for event-driven labelling.
 *
 * Returns `{ add: string[], remove: string[] }` containing only actual changes
 * needed relative to `currentLabels`.
 */
function decideEventLabels({
  eventName,
  action,
  itemAuthorLogin,
  itemAuthorAssociation,
  itemAuthorUser,
  actorLogin,
  actorAssociation,
  actorUser,
  senderHasWriteAccess = false,
  currentLabels = [],
}) {
  const existing = labelNameSet(currentLabels);
  const add = new Set();
  const remove = new Set();

  const itemIsOutside =
    existing.has(LABELS.contribution.name) ||
    isOutsideAuthor(itemAuthorAssociation, itemAuthorUser);

  if (!itemIsOutside) {
    return { add: [], remove: [] };
  }

  const isOpenEvent =
    (eventName === "issues" && (action === "opened" || action === "reopened")) ||
    (eventName === "pull_request_target" &&
      (action === "opened" || action === "reopened" || action === "ready_for_review"));

  if (isOpenEvent) {
    if (isOutsideAuthor(itemAuthorAssociation, itemAuthorUser)) {
      if (!existing.has(LABELS.contribution.name)) add.add(LABELS.contribution.name);
      if (!existing.has(LABELS.needsAnswer.name)) add.add(LABELS.needsAnswer.name);
    }
    return { add: [...add], remove: [...remove] };
  }

  if (isBotUser(actorUser)) {
    return { add: [], remove: [] };
  }

  const sameAuthor =
    typeof actorLogin === "string" &&
    typeof itemAuthorLogin === "string" &&
    actorLogin.toLowerCase() === itemAuthorLogin.toLowerCase();

  if (eventName === "pull_request_target" && action === "synchronize") {
    if (senderHasWriteAccess) {
      if (existing.has(LABELS.needsAnswer.name)) remove.add(LABELS.needsAnswer.name);
    } else if (sameAuthor) {
      if (!existing.has(LABELS.contribution.name)) add.add(LABELS.contribution.name);
      if (!existing.has(LABELS.needsAnswer.name)) add.add(LABELS.needsAnswer.name);
    }
    return { add: [...add], remove: [...remove] };
  }

  const isDiscussionEvent =
    (eventName === "issue_comment" && action === "created") ||
    (eventName === "pull_request_review" && action === "submitted") ||
    (eventName === "pull_request_review_comment" && action === "created");

  if (isDiscussionEvent) {
    if (isMaintainerAssociation(actorAssociation) || senderHasWriteAccess) {
      if (existing.has(LABELS.needsAnswer.name)) remove.add(LABELS.needsAnswer.name);
    } else if (sameAuthor) {
      if (!existing.has(LABELS.needsAnswer.name)) add.add(LABELS.needsAnswer.name);
    }
  }

  return { add: [...add], remove: [...remove] };
}

/**
 * Pure decision function for the hourly overdue check on an open `contribution` item.
 */
function decideOverdue({
  nowMs,
  createdAt,
  state = "open",
  merged = false,
  currentLabels = [],
  needsAnswerSince = null,
  lastMaintainerAnswerAt = null,
  reviews = [],
}) {
  const existing = labelNameSet(currentLabels);
  const hasOverdue = existing.has(LABELS.overdue.name);

  if (state !== "open" || merged) {
    return {
      overdue: false,
      reasons: [],
      add: [],
      remove: hasOverdue ? [LABELS.overdue.name] : [],
    };
  }

  const reasons = [];

  if (existing.has(LABELS.needsAnswer.name)) {
    const sinceMs = Date.parse(needsAnswerSince || createdAt);
    const answerMs = lastMaintainerAnswerAt ? Date.parse(lastMaintainerAnswerAt) : NaN;
    const answeredAfterLabel = Number.isFinite(answerMs) && Number.isFinite(sinceMs) && answerMs > sinceMs;
    if (Number.isFinite(sinceMs) && !answeredAfterLabel && nowMs - sinceMs > NEEDS_ANSWER_OVERDUE_MS) {
      reasons.push("needs-answer>24h");
    }
  }

  const createdMs = Date.parse(createdAt);
  const hasDecision = (reviews || []).some(
    (r) => r && typeof r.state === "string" && DECISION_REVIEW_STATES.has(r.state.toUpperCase()),
  );
  if (Number.isFinite(createdMs) && !hasDecision && nowMs - createdMs > DECISION_OVERDUE_MS) {
    reasons.push("no-decision>72h");
  }

  const overdue = reasons.length > 0;
  const add = overdue && !hasOverdue ? [LABELS.overdue.name] : [];
  const remove = !overdue && hasOverdue ? [LABELS.overdue.name] : [];
  return { overdue, reasons, add, remove };
}

function findNeedsAnswerSince(events, fallbackCreatedAt) {
  let latest = null;
  let latestMs = -Infinity;
  for (const ev of events || []) {
    if (ev && ev.event === "labeled" && ev.label && ev.label.name === LABELS.needsAnswer.name && ev.created_at) {
      const ms = Date.parse(ev.created_at);
      if (Number.isFinite(ms) && ms > latestMs) {
        latestMs = ms;
        latest = ev.created_at;
      }
    }
  }
  return latest || fallbackCreatedAt;
}

function findLastMaintainerAnswerAt(comments, reviews) {
  let latest = null;
  let latestMs = -Infinity;
  for (const c of comments || []) {
    if (!c || isBotUser(c.user)) continue;
    if (!isMaintainerAssociation(c.author_association)) continue;
    const ts = c.created_at;
    const ms = Date.parse(ts);
    if (Number.isFinite(ms) && ms > latestMs) {
      latestMs = ms;
      latest = ts;
    }
  }
  for (const r of reviews || []) {
    if (!r || isBotUser(r.user)) continue;
    if (!isMaintainerAssociation(r.author_association)) continue;
    const ts = r.submitted_at;
    const ms = Date.parse(ts);
    if (Number.isFinite(ms) && ms > latestMs) {
      latestMs = ms;
      latest = ts;
    }
  }
  return latest;
}

async function ensureLabels(github, owner, repo) {
  for (const spec of Object.values(LABELS)) {
    try {
      await github.rest.issues.getLabel({ owner, repo, name: spec.name });
    } catch (err) {
      if (err && err.status === 404) {
        try {
          await github.rest.issues.createLabel({
            owner,
            repo,
            name: spec.name,
            color: spec.color,
            description: spec.description,
          });
        } catch (createErr) {
          if (!createErr || createErr.status !== 422) throw createErr;
        }
      } else {
        throw err;
      }
    }
  }
}

async function applyLabelDelta(github, owner, repo, issueNumber, { add, remove }) {
  if (add.length > 0) {
    await github.rest.issues.addLabels({ owner, repo, issue_number: issueNumber, labels: add });
  }
  for (const name of remove) {
    try {
      await github.rest.issues.removeLabel({ owner, repo, issue_number: issueNumber, name });
    } catch (err) {
      if (!err || err.status !== 404) throw err;
    }
  }
}

async function handleEvent({ github, context }) {
  const { owner, repo } = context.repo;
  const eventName = context.eventName;
  const payload = context.payload || {};
  const action = payload.action;

  const item = payload.pull_request || payload.issue;
  if (!item || !Number.isSafeInteger(item.number)) return;

  let actorUser = payload.sender;
  let actorAssociation = null;
  if (eventName === "issue_comment" && payload.comment) {
    actorUser = payload.comment.user;
    actorAssociation = payload.comment.author_association;
  } else if (eventName === "pull_request_review" && payload.review) {
    actorUser = payload.review.user;
    actorAssociation = payload.review.author_association;
  } else if (eventName === "pull_request_review_comment" && payload.comment) {
    actorUser = payload.comment.user;
    actorAssociation = payload.comment.author_association;
  }

  let senderHasWriteAccess = false;
  if (eventName === "pull_request_target" && action === "synchronize" && actorUser && actorUser.login && !isBotUser(actorUser)) {
    try {
      const perm = await github.rest.repos.getCollaboratorPermissionLevel({
        owner,
        repo,
        username: actorUser.login,
      });
      senderHasWriteAccess = hasWritePermission(perm && perm.data && perm.data.permission);
    } catch (err) {
      if (!err || (err.status !== 404 && err.status !== 403)) throw err;
    }
  }

  const delta = decideEventLabels({
    eventName,
    action,
    itemAuthorLogin: item.user && item.user.login,
    itemAuthorAssociation: item.author_association,
    itemAuthorUser: item.user,
    actorLogin: actorUser && actorUser.login,
    actorAssociation,
    actorUser,
    senderHasWriteAccess,
    currentLabels: item.labels || [],
  });

  if (delta.add.length === 0 && delta.remove.length === 0) return;

  await ensureLabels(github, owner, repo);
  await applyLabelDelta(github, owner, repo, item.number, delta);
}

async function handleSchedule({ github, context, nowMs = Date.now() }) {
  const { owner, repo } = context.repo;
  await ensureLabels(github, owner, repo);

  const items = await github.paginate(github.rest.issues.listForRepo, {
    owner,
    repo,
    state: "open",
    labels: LABELS.contribution.name,
    per_page: 100,
  });

  for (const item of items) {
    const isPr = Boolean(item.pull_request);
    const [events, comments, reviews] = await Promise.all([
      github.paginate(github.rest.issues.listEvents, {
        owner,
        repo,
        issue_number: item.number,
        per_page: 100,
      }),
      github.paginate(github.rest.issues.listComments, {
        owner,
        repo,
        issue_number: item.number,
        per_page: 100,
      }),
      isPr
        ? github.paginate(github.rest.pulls.listReviews, {
            owner,
            repo,
            pull_number: item.number,
            per_page: 100,
          })
        : Promise.resolve([]),
    ]);

    const decision = decideOverdue({
      nowMs,
      createdAt: item.created_at,
      state: item.state,
      merged: Boolean(item.pull_request && item.pull_request.merged_at),
      currentLabels: item.labels || [],
      needsAnswerSince: findNeedsAnswerSince(events, item.created_at),
      lastMaintainerAnswerAt: findLastMaintainerAnswerAt(comments, reviews),
      reviews,
    });

    if (decision.add.length > 0 || decision.remove.length > 0) {
      await applyLabelDelta(github, owner, repo, item.number, decision);
    }
  }
}

module.exports = {
  LABELS,
  NEEDS_ANSWER_OVERDUE_MS,
  DECISION_OVERDUE_MS,
  isBotUser,
  isMaintainerAssociation,
  isOutsideAuthor,
  hasWritePermission,
  decideEventLabels,
  decideOverdue,
  findNeedsAnswerSince,
  findLastMaintainerAnswerAt,
  ensureLabels,
  applyLabelDelta,
  handleEvent,
  handleSchedule,
};
