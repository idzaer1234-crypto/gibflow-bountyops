import { randomUUID } from "node:crypto";
import { isIP } from "node:net";

const LIVEWEBDATA_URL = "https://livewebdata.com/api/v1/contents";
const IDEMPOTENCY_PATTERN = /^[A-Za-z0-9_.:-]{8,128}$/;

export type PageEvidence = {
  title: string;
  url: string;
  content: string;
  fetchedAt: string | null;
  source: string | null;
  credits: number | null;
  textTruncated: boolean;
};

export type FetchPageEvidenceOptions = {
  apiKey?: string;
  idempotencyKey?: string;
};

type ErrorEnvelope = {
  code?: string;
  tag?: string;
  message?: string;
};

type LiveWebDataPayload = {
  requestId?: string;
  error?: ErrorEnvelope | string | null;
  statuses?: Array<{
    status?: string;
    source?: string;
    fetchedAt?: string;
    credits?: number;
    httpStatusCode?: number;
    error?: { tag?: string } | null;
  }>;
  results?: Array<{
    title?: string;
    url?: string;
    markdown?: string;
    text?: string;
    textTruncated?: boolean;
  }>;
};

function describeErrorEnvelope(envelope: LiveWebDataPayload["error"]): string {
  if (typeof envelope === "string" && envelope.trim()) return envelope;
  if (envelope && typeof envelope === "object") {
    for (const field of [envelope.message, envelope.code, envelope.tag]) {
      if (typeof field === "string" && field.trim()) return field;
    }
  }
  return "Request failed.";
}

function normalizePublicUrl(value: string): string {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error("Evidence URL must be a valid HTTP or HTTPS URL.");
  }

  const hostname = parsed.hostname.toLowerCase();
  const ipCandidate = hostname.startsWith("[") && hostname.endsWith("]")
    ? hostname.slice(1, -1)
    : hostname;

  if (!["http:", "https:"].includes(parsed.protocol)) {
    throw new Error("Evidence URL must use HTTP or HTTPS.");
  }
  if (parsed.username || parsed.password) {
    throw new Error("Evidence URL must not contain embedded credentials.");
  }
  if (
    !hostname ||
    !hostname.includes(".") ||
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal") ||
    isIP(ipCandidate) !== 0
  ) {
    throw new Error("Evidence URL must point to a public hostname, not a local or IP-literal host.");
  }

  return parsed.toString();
}

function retryAfterSeconds(response: Response): number {
  const value = Number(response.headers.get("Retry-After") || 5);
  return Number.isFinite(value) ? Math.max(1, value) : 5;
}

export async function fetchPageEvidence(
  rawUrl: string,
  options: FetchPageEvidenceOptions = {}
): Promise<PageEvidence> {
  const apiKey = options.apiKey ?? process.env.LIVEWEBDATA_API_KEY;
  if (!apiKey) {
    throw new Error("LIVEWEBDATA_API_KEY is not configured. Set it before using --evidence-url.");
  }

  const url = normalizePublicUrl(rawUrl);
  const idempotencyKey = options.idempotencyKey ?? "gibflow-" + randomUUID();
  if (!IDEMPOTENCY_PATTERN.test(idempotencyKey)) {
    throw new Error("Evidence idempotency key must be 8–128 characters using letters, numbers, _, -, :, or .");
  }

  let response: Response;
  try {
    response = await fetch(LIVEWEBDATA_URL, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + apiKey,
        Accept: "application/json",
        "Content-Type": "application/json",
        "Idempotency-Key": idempotencyKey
      },
      body: JSON.stringify({
        urls: [url],
        text: true,
        renderFallback: false,
        livecrawlTimeout: 7000
      }),
      signal: AbortSignal.timeout(9000)
    });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    if (timedOut) {
      throw new Error("Live Web Data timed out. Retry the same URL with --evidence-idempotency-key " + idempotencyKey + " to avoid a duplicate charge.");
    }
    throw new Error("Unable to reach Live Web Data. Retry with --evidence-idempotency-key " + idempotencyKey + ".");
  }

  let payload: LiveWebDataPayload = {};
  let payloadParsed = true;
  try {
    const body: unknown = await response.json();
    if (body && typeof body === "object") payload = body as LiveWebDataPayload;
  } catch {
    payloadParsed = false;
  }

  if (response.status === 202) {
    throw new Error("Live Web Data is still fetching. Wait " + retryAfterSeconds(response) + " seconds, then retry the same URL with --evidence-idempotency-key " + idempotencyKey + ".");
  }
  if (!response.ok) {
    const detail = response.status === 401
      ? "The server rejected LIVEWEBDATA_API_KEY."
      : describeErrorEnvelope(payload.error);
    throw new Error("Live Web Data API error " + response.status + ": " + detail);
  }

  if (!payloadParsed) {
    throw new Error("Live Web Data returned a response that could not be read, so the request outcome is uncertain and credits may already be charged. Do not start a new fetch: retry the same URL with --evidence-idempotency-key " + idempotencyKey + " to reuse this request.");
  }

  const status = payload.statuses?.[0];
  if (!status || status.status !== "success") {
    const tag = status?.error?.tag || "SOURCE_NOT_AVAILABLE";
    throw new Error("Live Web Data could not fetch this page: " + tag + " (credits: " + (status?.credits ?? 0) + ").");
  }

  const page = payload.results?.[0];
  if (!page) throw new Error("Live Web Data returned success without page content.");

  return {
    title: page.title || url,
    url: page.url || url,
    content: page.markdown || page.text || "",
    fetchedAt: status.fetchedAt || null,
    source: status.source || null,
    credits: status.credits ?? null,
    textTruncated: Boolean(page.textTruncated)
  };
}
