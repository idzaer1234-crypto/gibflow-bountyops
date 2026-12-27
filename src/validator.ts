import type { BountyPlan } from "./types.js";

// Increment this whenever validatePlan rejection behavior changes.
// Seeded invalid records in verification/ record the verifier version they were seeded against.
export const VERIFIER_VERSION = "1.0.0";

export type ValidationResult = {
  valid: boolean;
  errors: string[];
  warnings: string[];
};

function getSourceIssueError(plan: BountyPlan): string | null {
  let sourceUrl: URL;
  try {
    sourceUrl = new URL(plan.sourceIssue);
  } catch {
    return "sourceIssue must be a valid HTTPS GitHub issue URL";
  }

  if (sourceUrl.protocol !== "https:") {
    return "sourceIssue protocol must be https";
  }
  if (sourceUrl.username !== "" || sourceUrl.password !== "") {
    return "sourceIssue must not contain embedded credentials";
  }
  // Node's URL parser strips explicit default ports (for example :443 on HTTPS),
  // so check the raw authority for an explicit port before normalization.
  const rawAuthority = plan.sourceIssue.match(/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\/([^/?#]*)/)?.[1] ?? "";
  const rawHostPort = rawAuthority.slice(rawAuthority.lastIndexOf("@") + 1);
  if (sourceUrl.port !== "" || rawHostPort.includes(":")) {
    return "sourceIssue must not include a port";
  }
  if (sourceUrl.hostname !== "github.com" || sourceUrl.host !== "github.com") {
    return "sourceIssue host must be github.com";
  }
  if (sourceUrl.search !== "" || sourceUrl.hash !== "") {
    return "sourceIssue must not include a query string or fragment";
  }

  const match = sourceUrl.pathname.match(/^\/([^/]+)\/([^/]+)\/issues\/([1-9]\d*)$/);
  if (!match) {
    return "sourceIssue path must be /owner/repository/issues/N";
  }
  const repositoryFromUrl = `${match[1]}/${match[2]}`;
  if (repositoryFromUrl.toLowerCase() !== plan.sourceRepository.toLowerCase()) {
    return "sourceIssue repository must match sourceRepository";
  }
  if (!Number.isSafeInteger(plan.issueNumber) || plan.issueNumber <= 0 || Number(match[3]) !== plan.issueNumber) {
    return "sourceIssue issue number must match issueNumber";
  }

  return null;
}

export function validatePlan(plan: BountyPlan): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!plan.title.trim()) errors.push("title is required");
  if (!plan.content.trim()) errors.push("content is required");

  const sourceIssueError = getSourceIssueError(plan);
  if (sourceIssueError) {
    errors.push(sourceIssueError);
  }

  if (!/^\d+(\.\d+)?$/.test(plan.amount) || Number(plan.amount) <= 0) {
    errors.push("amount must be a positive decimal string");
  }
  if (plan.amount !== "0" && Number(plan.amount) > 1000) {
    warnings.push("amount is above 1000; verify the intended reward before any live action");
  }
  if (plan.tags.length === 0) warnings.push("no tags were generated");

  return { valid: errors.length === 0, errors, warnings };
}
