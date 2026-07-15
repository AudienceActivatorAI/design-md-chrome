import assert from "node:assert/strict";
import { normalizeExtractedStyles } from "../lib/normalize.mjs";
import { generateDesignMarkdown } from "../lib/generate-design-md.mjs";
import { generateSkillMarkdown } from "../lib/generate-skill-md.mjs";
import { validateMarkdownOutput } from "../lib/validate.mjs";
import {
  MAX_CAPTURE_BYTES,
  createCaptureEnvelope,
  sanitizeDealerOSCapture,
  validateDealerOSCapture,
  validateExternalCaptureRequest
} from "../lib/dealeros-capture.mjs";
import { readFile } from "node:fs/promises";

const mockPayload = {
  source: {
    url: "https://example.com/dashboard",
    title: "Example Dashboard"
  },
  sampledAt: "2026-04-14T12:00:00.000Z",
  totalElements: 460,
  sampledElements: 120,
  typography: [
    { fontFamily: "\"Inter\", \"Helvetica Neue\", Arial, sans-serif", fontSize: "14px", lineHeight: "20px", fontWeight: "400" },
    { fontFamily: "\"Inter\", \"Helvetica Neue\", Arial, sans-serif", fontSize: "16px", lineHeight: "24px", fontWeight: "400" },
    { fontFamily: "\"Inter\", \"Helvetica Neue\", Arial, sans-serif", fontSize: "16px", lineHeight: "24px", fontWeight: "400" },
    { fontFamily: "\"Inter\", \"Helvetica Neue\", Arial, sans-serif", fontSize: "20px", lineHeight: "28px", fontWeight: "600" }
  ],
  colors: [
    { textColor: "rgb(17, 24, 39)", backgroundColor: "rgb(255, 255, 255)", borderColor: "rgb(229, 231, 235)", outlineColor: "rgb(59, 130, 246)" },
    { textColor: "rgb(75, 85, 99)", backgroundColor: "rgb(249, 250, 251)", borderColor: "rgb(209, 213, 219)", outlineColor: "rgb(59, 130, 246)" },
    { textColor: "rgb(17, 24, 39)", backgroundColor: "rgb(255, 255, 255)", borderColor: "rgb(229, 231, 235)", outlineColor: "rgb(59, 130, 246)" }
  ],
  spacing: [
    {
      marginTop: "8px",
      marginRight: "16px",
      marginBottom: "8px",
      marginLeft: "16px",
      paddingTop: "12px",
      paddingRight: "16px",
      paddingBottom: "12px",
      paddingLeft: "16px"
    }
  ],
  radius: ["6px", "8px", "8px"],
  shadows: ["none", "0 1px 2px rgba(0, 0, 0, 0.08)"],
  motion: [
    {
      transitionDuration: "150ms",
      transitionTimingFunction: "ease-in-out",
      animationDuration: "0s",
      animationTimingFunction: "ease"
    }
  ],
  components: [
    { type: "buttons", count: 12 },
    { type: "inputs", count: 9 },
    { type: "navigation", count: 2 }
  ],
  siteSignals: {
    title: "Example Dashboard",
    description: "Manage your workspace, analytics, billing, and team settings.",
    keywords: "dashboard, analytics, reports, workspace, admin",
    ogType: "website",
    ogSiteName: "Example",
    appName: "Example App",
    pathname: "/app/dashboard",
    hostname: "example.com",
    headings: ["Team Dashboard", "Usage Analytics"],
    navTexts: ["Dashboard", "Reports", "Settings", "Billing", "Users"],
    ctaTexts: ["Invite user", "Save settings"],
    textSample: "Use this workspace dashboard to manage team projects, billing, reports, and account settings.",
    elementCounts: {
      forms: 4,
      inputs: 22,
      tables: 2,
      codeBlocks: 0,
      articles: 0,
      pricingSections: 0,
      productMarkers: 0,
      authMarkers: 3,
      checkoutMarkers: 0
    }
  }
};

const normalized = normalizeExtractedStyles(mockPayload);

assert.ok(normalized.typographyScale.length >= 3, "typography scale should be inferred");
assert.equal(normalized.mainFontStyle.primaryFamily, "Inter", "main font family should be inferred");
assert.ok(normalized.colorPalette.length >= 3, "color palette should be inferred");
assert.ok(normalized.spacingScale.length >= 2, "spacing scale should be inferred");

const designMd = generateDesignMarkdown({
  normalized,
  metadata: {
    systemName: "Example DS",
    brand: "Example"
  }
});

const skillMd = generateSkillMarkdown({
  normalized,
  metadata: {
    systemName: "Example DS",
    brand: "Example"
  }
});

const designValidation = validateMarkdownOutput("design", designMd);
const skillValidation = validateMarkdownOutput("skill", skillMd);

assert.ok(designValidation.isValid, `DESIGN.md should be valid: ${designValidation.errors.join(", ")}`);
assert.ok(skillValidation.isValid, `SKILL.md should be valid: ${skillValidation.errors.join(", ")}`);
assert.ok(skillMd.includes("TYPEUI_SH_MANAGED_START"), "SKILL.md should include managed markers");
assert.ok(designMd.includes("WCAG 2.2 AA"), "DESIGN.md should include accessibility target");
assert.ok(designMd.includes("- URL: https://example.com/dashboard"), "DESIGN.md should include extraction URL");
assert.ok(designMd.includes("- Main font style: `font.family.primary=Inter`"), "DESIGN.md should include inferred main font style");
assert.ok(skillMd.includes("- URL: https://example.com/dashboard"), "SKILL.md should include extraction URL");
assert.ok(skillMd.includes("- Main font style: `font.family.primary=Inter`"), "SKILL.md should include inferred main font style");
assert.ok(designMd.includes("- Audience: authenticated users and operators"), "DESIGN.md should infer audience from site signals");
assert.ok(designMd.includes("- Product surface: dashboard web app"), "DESIGN.md should infer product surface from site signals");
assert.ok(skillMd.includes("- Product surface: dashboard web app"), "SKILL.md should infer product surface from site signals");
assert.ok(!designMd.includes("Audience/surface inference confidence"), "DESIGN.md should not include inference confidence text");
assert.ok(!skillMd.includes("Audience/surface inference confidence"), "SKILL.md should not include inference confidence text");

const capture = sanitizeDealerOSCapture(normalized, {
  now: new Date("2026-07-14T20:00:00.000Z"),
  captureId: "capture_fixture_20260714"
});
const captureJson = JSON.stringify(capture);
assert.ok(validateDealerOSCapture(capture).valid, "sanitized DealerOS capture should validate");
assert.ok(Buffer.byteLength(captureJson, "utf8") <= MAX_CAPTURE_BYTES, "capture should remain under 256 KB");
assert.ok(capture.tokens.colors.some((color) => color.roleHint.startsWith("color.")), "sanitized colors should retain generic semantic role hints");
for (const prohibited of ["Example Dashboard", "/app/dashboard", "Invite user", "Save settings", "textSample", "headings", "ctaTexts", "source.url"]) {
  assert.ok(!captureJson.includes(prohibited), `capture must exclude ${prohibited}`);
}

const sharedFixture = JSON.parse(await readFile(new URL("../fixtures/dealeros-design-capture-v1.json", import.meta.url), "utf8"));
assert.ok(validateDealerOSCapture(sharedFixture).valid, "shared contract fixture should validate");
assert.ok(validateDealerOSCapture(Object.fromEntries(Object.entries(sharedFixture).reverse())).valid, "integrity validation must survive Chrome storage key reordering");
assert.equal(validateDealerOSCapture({ ...sharedFixture, schemaVersion: "unknown" }).valid, false, "unknown versions should fail");
assert.equal(validateDealerOSCapture({ ...sharedFixture, rawHtml: "<main>copied</main>" }).valid, false, "unknown raw fields should fail");
assert.equal(validateDealerOSCapture({ ...sharedFixture, diagnostics: [...sharedFixture.diagnostics, "tampered"] }).valid, false, "integrity mismatches should fail");
assert.equal(validateDealerOSCapture({ ...sharedFixture, diagnostics: ["x".repeat(MAX_CAPTURE_BYTES)] }).valid, false, "oversized captures should fail");

const envelope = createCaptureEnvelope(sharedFixture, "nonce-123", new Date("2026-07-14T20:00:00.000Z"));
const validRequest = validateExternalCaptureRequest({
  message: { type: "DEALEROS_REQUEST_CAPTURE", nonce: "nonce-123" },
  sender: { origin: "https://dealeros-journey-studio.james476537.chatgpt.site" },
  envelope,
  now: new Date("2026-07-14T20:04:00.000Z")
});
assert.equal(validRequest.valid, true, "approved origin and fresh nonce should validate");
assert.equal(validateExternalCaptureRequest({ ...validRequest.input, now: new Date("2026-07-14T20:06:00.000Z") }).valid, false, "expired captures should fail");
assert.equal(validateExternalCaptureRequest({ ...validRequest.input, sender: { origin: "http://localhost:3001" } }).valid, false, "incorrect localhost port should fail");
assert.equal(validateExternalCaptureRequest({ ...validRequest.input, sender: { origin: "https://attacker.example" } }).valid, false, "unapproved origins should fail");
assert.equal(validateExternalCaptureRequest({ ...validRequest.input, message: { type: "DEALEROS_REQUEST_CAPTURE", nonce: "replayed" } }).valid, false, "mismatched or replayed nonce should fail");
assert.equal(validateExternalCaptureRequest({ ...validRequest.input, envelope: { ...envelope, consumed: true } }).valid, false, "consumed captures should fail replay validation");

const manifest = JSON.parse(await readFile(new URL("../manifest.json", import.meta.url), "utf8"));
assert.match(manifest.name, /DealerOS Bridge/, "unpacked DealerOS build should be unmistakable beside the original extension");
assert.deepEqual(manifest.permissions, ["activeTab", "scripting", "storage", "downloads"], "bridge must not add broad permissions");
assert.ok(manifest.externally_connectable.matches.includes("https://dealeros-journey-studio.james476537.chatgpt.site/*"));
assert.ok(manifest.externally_connectable.matches.includes("http://localhost/*"));
const workerSource = await readFile(new URL("../service-worker.js", import.meta.url), "utf8");
const popupHtml = await readFile(new URL("../popup/popup.html", import.meta.url), "utf8");
const popupSource = await readFile(new URL("../popup/popup.js", import.meta.url), "utf8");
assert.match(workerSource, /onMessageExternal/, "service worker should accept validated external capture requests");
assert.match(workerSource, /chrome\.storage\.session\.remove/, "single-use captures should be deleted after import");
assert.match(workerSource, /sanitizeDealerOSCapture/, "worker should sanitize the existing normalized extraction");
assert.match(popupHtml, /Send to DealerOS/, "popup should expose an explicit user-invoked handoff");
assert.match(popupSource, /CREATE_DEALEROS_HANDOFF/, "popup should request a short-lived handoff");

console.log("All tests passed.");
