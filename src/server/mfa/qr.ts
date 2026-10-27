/**
 * Server-side QR rendering for TOTP enrolment (Phase 3B.3, note §9; Codex conditional
 * approval of exact uqr@0.1.3, uqr-source-review/registry-receipt.json). Entirely local:
 * no external QR service, no client library, nothing logged. Options are fixed on the
 * server (finite pixel size, fixed colours, medium error correction, quiet zone of 4
 * modules); the only input is the server-generated otpauth URI, length-bounded here.
 * The manual key is always shown next to the QR code.
 */
import { renderSVG } from "uqr";

const MAX_URI_LENGTH = 512;

export function totpQrSvg(otpauthUri: string): string {
  if (!otpauthUri.startsWith("otpauth://totp/") || otpauthUri.length > MAX_URI_LENGTH) throw new Error("unexpected provisioning URI");
  return renderSVG(otpauthUri, { ecc: "M", border: 4, pixelSize: 8, whiteColor: "#ffffff", blackColor: "#000000" });
}
