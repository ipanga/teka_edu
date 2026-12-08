/**
 * TEKA-V2-P07B.1 QA (TD-14): a LOCAL PostgreSQL wire-protocol proxy that counts the statements an app sends, for query
 * counts per page. Loopback only; it forwards bytes unchanged and parses only the frontend (client -> server) stream:
 * Query ('Q', simple protocol) and Execute ('E', extended protocol; its SQL comes from the preceding Parse 'P').
 *
 *   node pg-count-proxy.mjs <listen-port> <upstream-port> <control-port>
 *   GET  http://127.0.0.1:<control-port>/counts  -> { total, byClass: {...}, byText: {first 100 chars: n} }
 *   POST http://127.0.0.1:<control-port>/reset
 *
 * No SQL parameter values are recorded (Bind messages are not read); statement texts are the app's own SQL. Stop with
 * SIGTERM. Only for local fictional databases (teka_test_p07b1_qa*): the app's DATABASE_URL is pointed at this port.
 */
import http from "node:http";
import net from "node:net";

const [listen, upstream, control] = process.argv.slice(2).map(Number);
let counts = fresh();
function fresh() {
  return { total: 0, byClass: {}, byText: {} };
}
function classify(sql) {
  const s = sql.replace(/\s+/g, " ").trim();
  if (/^(begin|commit|rollback|start transaction|savepoint|release)/i.test(s)) return "tx";
  if (/set_config|^set /i.test(s)) return "context";
  if (/teka_v2_release\.pilot_household|nspname = 'teka_v2_release'/i.test(s)) return "pilot_clock";
  if (/teka_v2_pilot\.family_open|to_regprocedure\('teka_v2_pilot|from teka_v2\.runtime_toggle|n\.nspname = 'teka_v2'/i.test(s)) return "pilot_gate";
  return "other";
}
function record(sql) {
  counts.total += 1;
  const c = classify(sql);
  counts.byClass[c] = (counts.byClass[c] ?? 0) + 1;
  const k = sql.replace(/\s+/g, " ").trim().slice(0, 100);
  counts.byText[k] = (counts.byText[k] ?? 0) + 1;
}

net
  .createServer((client) => {
    const server = net.connect(upstream, "127.0.0.1");
    let buf = Buffer.alloc(0);
    let started = false;
    let lastParse = "";
    client.on("data", (chunk) => {
      server.write(chunk);
      buf = Buffer.concat([buf, chunk]);
      for (;;) {
        if (!started) {
          if (buf.length < 8) break;
          const len = buf.readInt32BE(0);
          if (buf.length < len) break;
          const code = buf.readInt32BE(4);
          buf = buf.subarray(len);
          if (code !== 80877103 && code !== 80877104) started = true; // SSL / GSS requests come before the startup
          continue;
        }
        if (buf.length < 5) break;
        const type = String.fromCharCode(buf[0]);
        const len = buf.readInt32BE(1);
        if (buf.length < 1 + len) break;
        const body = buf.subarray(5, 1 + len);
        if (type === "Q") record(body.subarray(0, body.indexOf(0)).toString("utf8"));
        else if (type === "P") {
          const nameEnd = body.indexOf(0);
          lastParse = body.subarray(nameEnd + 1, body.indexOf(0, nameEnd + 1)).toString("utf8");
        } else if (type === "E") record(lastParse);
        buf = buf.subarray(1 + len);
      }
    });
    server.on("data", (d) => client.write(d));
    const end = () => {
      client.destroy();
      server.destroy();
    };
    client.on("error", end);
    server.on("error", end);
    client.on("close", end);
    server.on("close", end);
  })
  .listen(listen, "127.0.0.1");

http
  .createServer((req, res) => {
    if (req.method === "POST" && req.url === "/reset") counts = fresh();
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(counts));
  })
  .listen(control, "127.0.0.1");
process.on("SIGTERM", () => process.exit(0));
