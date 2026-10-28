/**
 * Privacy gate, SOURCE CODE-FRAME control value (Phase 3C.4 fix 04, C4-SOURCE-CODEFRAME-PRIVATE):
 * one FIXED fictional child name (NON-SECRET, never a real person). learning-guarded.spec.ts
 * imports it from here (as learning.spec.ts imports support/learning-private), while
 * learning-unsafe.spec.ts writes the SAME value literally next to its failing line: Playwright's
 * code frames (error.snippet, error-context.md « Test source ») are built from the spec file
 * after secretStep, so only the unsafe control may carry it. The gate reads it from here.
 */
export const GATE_SOURCE_NAME = "Ondine-Wémba Kitenge Lusamba";
