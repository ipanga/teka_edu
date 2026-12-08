// TEKA-V2-P07B.1 QA: form-less sign-in of a FICTIONAL account against a loopback app (better-auth email route).
// usage: node signin.mjs <origin> <email> <cookie-out-file>   (prints the status only; the cookie value goes to the
// file, mode 600; password = the shared fictional fixture password, never a real account)
import fs from "node:fs";
const [origin, email, outFile] = process.argv.slice(2);
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin ?? "") || !/@exemple\.test$/.test(email ?? "") || !outFile) {
  console.error("usage: signin.mjs <loopback origin> <fictional @exemple.test email> <cookie-out-file>");
  process.exit(2);
}
const r = await fetch(`${origin}/api/v1/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify({ email, password: "JardinOka-2027-test" }), redirect: "manual" });
const set = r.headers.getSetCookie().find((c) => c.startsWith("teka3e.session_token="));
console.log("sign-in status", r.status, "cookie", Boolean(set));
if (!set) process.exit(1);
fs.writeFileSync(outFile, set.split(";")[0].split("=").slice(1).join("="), { mode: 0o600 });
