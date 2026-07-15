export const DESIGN_CAPTURE_SCHEMA = "dealeros.design-capture.v1";
export const MAX_CAPTURE_BYTES = 256 * 1024;
export const CAPTURE_TTL_MS = 5 * 60 * 1000;
export const APPROVED_ORIGINS = new Set([
  "https://dealeros-journey-studio.james476537.chatgpt.site",
  "http://localhost:3000"
]);

const TOP_LEVEL_KEYS = new Set([
  "schemaVersion", "captureId", "capturedAt", "expiresAt", "source", "tokens", "profile", "componentHints", "diagnostics", "integrityHash"
]);
const TOKEN_KEYS = ["fontFamilies", "typographyScale", "colors", "spacing", "radii", "shadows", "motionDurations", "motionEasings"];

export function sanitizeDealerOSCapture(normalized, options = {}) {
  const now = options.now instanceof Date ? options.now : new Date();
  const sourceUrl = String(normalized?.source?.url || "");
  let hostname = "unknown.invalid";
  try {
    hostname = new URL(sourceUrl).hostname;
  } catch {
    const fallback = String(normalized?.source?.hostname || "").replace(/[/?#].*$/, "");
    if (fallback) hostname = fallback;
  }

  const base = {
    schemaVersion: DESIGN_CAPTURE_SCHEMA,
    captureId: String(options.captureId || `capture_${simpleHash(`${hostname}:${now.toISOString()}`)}`),
    capturedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + CAPTURE_TTL_MS).toISOString(),
    source: { hostname },
    tokens: {
      fontFamilies: sanitizeFonts(normalized?.mainFontStyle),
      typographyScale: rowsToNumeric(normalized?.typographyScale, "size"),
      colors: sanitizeColors(normalized?.colorPalette),
      spacing: rowsToValues(normalized?.spacingScale),
      radii: rowsToValues(normalized?.radiusTokens),
      shadows: rowsToStrings(normalized?.shadowTokens),
      motionDurations: rowsToValues(normalized?.motionDurationTokens),
      motionEasings: rowsToStrings(normalized?.motionEasingTokens)
    },
    profile: {
      productSurface: safeLabel(normalized?.siteProfile?.productSurface, "unknown product surface"),
      audience: safeLabel(normalized?.siteProfile?.audience, "general shoppers"),
      confidence: ["low", "medium", "high"].includes(normalized?.siteProfile?.confidence) ? normalized.siteProfile.confidence : "low"
    },
    componentHints: (normalized?.componentHints || []).slice(0, 40).map((hint) => ({
      type: safeLabel(hint?.type || hint?.name, "component"),
      count: safeNumber(hint?.count || hint?.usage)
    })),
    diagnostics: (normalized?.diagnostics || []).slice(0, 20).map((item) => safeLabel(item, "Diagnostic omitted"))
  };

  const capture = { ...base, integrityHash: captureIntegrityHash(base) };
  const validation = validateDealerOSCapture(capture);
  if (!validation.valid) throw new Error(validation.errors.join("; "));
  return capture;
}

export function validateDealerOSCapture(value) {
  const errors = [];
  if (!value || typeof value !== "object" || Array.isArray(value)) return { valid: false, errors: ["Capture must be an object"] };
  if (byteLength(value) > MAX_CAPTURE_BYTES) errors.push("Capture exceeds 256 KB");
  for (const key of Object.keys(value)) if (!TOP_LEVEL_KEYS.has(key)) errors.push(`Prohibited or unknown field: ${key}`);
  if (value.schemaVersion !== DESIGN_CAPTURE_SCHEMA) errors.push("Unknown schema version");
  for (const key of ["captureId", "capturedAt", "expiresAt", "integrityHash"]) if (typeof value[key] !== "string" || !value[key]) errors.push(`Missing ${key}`);
  if (typeof value.integrityHash === "string" && value.integrityHash !== captureIntegrityHash(value)) errors.push("Integrity hash mismatch");
  if (!value.source || Object.keys(value.source).join(",") !== "hostname" || typeof value.source.hostname !== "string" || /[/?#]/.test(value.source.hostname)) errors.push("Source may contain only a hostname");
  if (!value.tokens || typeof value.tokens !== "object") errors.push("Missing tokens");
  else {
    for (const key of TOKEN_KEYS) if (!Array.isArray(value.tokens[key])) errors.push(`Invalid tokens.${key}`);
    for (const key of Object.keys(value.tokens)) if (!TOKEN_KEYS.includes(key)) errors.push(`Unknown token field: ${key}`);
  }
  if (!value.profile || !["low", "medium", "high"].includes(value.profile.confidence)) errors.push("Invalid profile");
  if (!Array.isArray(value.componentHints) || !Array.isArray(value.diagnostics)) errors.push("Invalid diagnostics or component hints");
  return { valid: errors.length === 0, errors };
}

export function captureIntegrityHash(value) {
  const unsigned = Object.fromEntries(Object.entries(value || {}).filter(([key]) => key !== "integrityHash"));
  return `fnv1a-${simpleHash(JSON.stringify(canonicalize(unsigned)))}`;
}

function canonicalize(value) {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonicalize(value[key])]));
  }
  return value;
}

export function createCaptureEnvelope(capture, nonce, issuedAt = new Date()) {
  const validation = validateDealerOSCapture(capture);
  if (!validation.valid) throw new Error(validation.errors.join("; "));
  if (!nonce || typeof nonce !== "string") throw new Error("Nonce is required");
  return {
    capture,
    nonce,
    issuedAt: issuedAt.toISOString(),
    expiresAt: new Date(issuedAt.getTime() + CAPTURE_TTL_MS).toISOString(),
    consumed: false
  };
}

export function validateExternalCaptureRequest(input) {
  const { message, sender, envelope } = input || {};
  const now = input?.now instanceof Date ? input.now : new Date();
  const errors = [];
  if (message?.type !== "DEALEROS_REQUEST_CAPTURE") errors.push("Unsupported request");
  if (!APPROVED_ORIGINS.has(String(sender?.origin || ""))) errors.push("Sender origin is not approved");
  if (!envelope || envelope.consumed) errors.push("Capture is missing or already consumed");
  if (!message?.nonce || message.nonce !== envelope?.nonce) errors.push("Nonce mismatch");
  if (!envelope?.expiresAt || now.getTime() >= Date.parse(envelope.expiresAt)) errors.push("Capture expired");
  if (envelope?.capture && !validateDealerOSCapture(envelope.capture).valid) errors.push("Capture is invalid");
  return { valid: errors.length === 0, errors, input };
}

function byteLength(value) {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength;
}

function simpleHash(value) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

function safeNumber(value) {
  const numeric = Number.parseFloat(String(value ?? 0));
  return Number.isFinite(numeric) ? Math.max(0, numeric) : 0;
}

function safeLabel(value, fallback) {
  const text = String(value || fallback).replace(/[\r\n\t]/g, " ").trim();
  return text.slice(0, 180) || fallback;
}

function sanitizeFonts(style) {
  const values = [style?.primaryFamily, ...(style?.familyStack ? String(style.familyStack).split(",") : [])];
  return [...new Set(values.map((item) => String(item || "").replace(/["']/g, "").trim()).filter(Boolean))].slice(0, 12);
}

function rowValue(row) {
  return row?.rawValue ?? row?.value ?? row?.px ?? row?.tokenValue;
}

function rowsToValues(rows) {
  return [...new Set((rows || []).map((row) => safeNumber(rowValue(row))).filter((value) => value >= 0))].slice(0, 48);
}

function rowsToNumeric(rows, _kind) {
  return (rows || []).slice(0, 48).map((row) => ({ size: safeNumber(rowValue(row)), usage: safeNumber(row?.usage || row?.count || 1) }));
}

function rowsToStrings(rows) {
  return [...new Set((rows || []).map((row) => safeLabel(rowValue(row), "")).filter(Boolean))].slice(0, 32);
}

function sanitizeColors(rows) {
  return (rows || []).slice(0, 64).map((row) => ({
    value: safeLabel(row?.value, "#000000"),
    roleHint: safeLabel(row?.token || row?.role || row?.category || row?.name, "unknown"),
    usage: safeNumber(row?.usage || row?.count || 1)
  }));
}
