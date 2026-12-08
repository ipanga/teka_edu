// usage: node signin.mjs <origin> <email>  -> prints only the HTTP status; writes the cookie value to private/cookie-<port>.txt (chmod 600)
import fs from "node:fs";
const [origin, email] = process.argv.slice(2);
const r = await fetch(`${origin}/api/v1/auth/sign-in/email`, { method: "POST", headers: { "content-type": "application/json", origin }, body: JSON.stringify({ email, password: "JardinOka-2027-test" }), redirect: "manual" });
const set = r.headers.getSetCookie().find((c) => c.startsWith("teka3e.session_token="));
console.log("status", r.status, "cookie", Boolean(set));
if (set) fs.writeFileSync(new URL(`./cookie-${new URL(origin).port}.txt`, import.meta.url), set.split(";")[0].split("=").slice(1).join("="), { mode: 0o600 });
