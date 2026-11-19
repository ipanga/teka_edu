# Teka Edu: egress, tunnel, pg_hba, HSTS, Resend and monitoring verification (PREPARED, NOT AUTHORISED)

Scope: the Teka path only. Nothing here changes Cloudflare, the tunnel, Traefik global settings, `00-rdc-common.yaml`,
the `edge` network, UFW, WireGuard, MariaDB, other PostgreSQL databases, other tenants' bridges or routes, Grafana
Alloy or Better Stack. Every OWNER step needs its own authorisation. Facts from the handoff (2026-11-18) are
re-checked read-only first (§7).

## 1. Paths (VERIFIED today → target)

```
Internet → Cloudflare (edu.tootiye.com, proxied) → Tunnel → ovh-cloudflared 172.30.10.3 ─┐  network "edge" 172.30.10.0/24
                                                        ovh-traefik 172.30.10.2 ─────────┤  (shared; unchanged)
  tootiye.yaml route (Teka-only file): edu → http://tootiye-prod-web:3000 ───────────────┘
tootiye-prod-web (target): networks edge (alias, ingress only) + teka-prod-db-egress (gw_priority 1: default route)
  teka-prod-db-egress = bridge br-teka-p 172.30.24.0/24 → Docker MASQUERADE → wg0 10.20.0.1
     → WireGuard → 10.20.0.2:5432 (PostgreSQL, hostssl + scram + Teka CA)      [allowed]
     → public tcp/443 (Resend API)                                              [allowed]
     → DNS to the owner-listed upstream resolvers                              [allowed]
     → everything else: 10.20.0.2:3306 MariaDB, :22, RFC 1918, CGNAT, 169.254/16, loopback, multicast,
       51.222.220.78/.79, any non-443 public port                               [dropped by TEKA-EGRESS]
DB VPS: PostgreSQL listens 127.0.0.1 + 10.20.0.2 only; UFW allows 5432 on wg0 from 10.20.0.1 only.
```

The DB is reachable only through WireGuard: never by a public IP, never published, never from CI.

## 2. Egress scoping on WEB (`teka_egress.py`, OWNER)

Without these rules the Teka container can reach anything the WEB host routes (RUNBOOK §4 "known gap"). The tool adds
one chain `TEKA-EGRESS` and one jump `-A DOCKER-USER -i br-teka-p -j TEKA-EGRESS` at position 1. Matching on the
ingress interface `br-teka-p` means no other tenant's packet ever enters the chain.

```sh
# Upstream resolvers Docker forwards to (NOT the 127.0.0.53 stub):
resolvectl dns; grep ^nameserver /run/systemd/resolve/resolv.conf
python3 -I teka_egress.py render --resolver <ip> [--resolver <ip>]            # anywhere, review the exact rules
sudo python3 -I teka_egress.py plan --resolver <ip>   # WEB, read-only facts + preconditions + confirm token
sudo python3 -I teka_egress.py test --resolver <ip>   # iptables-restore --test: syntax only, no change
sudo python3 -I teka_egress.py apply --resolver <ip> --confirm=egress:<token>   # OWNER
sudo python3 -I teka_egress.py check --resolver <ip>  # read-only: live == rendered (run after every reboot/Docker restart)
sudo python3 -I teka_egress.py remove --confirm=remove:TEKA-EGRESS               # rollback: only the chain + jump(s)
```

Preconditions `apply` enforces (all read-only): network `teka-prod-db-egress` exists, bridge `br-teka-p`, subnet exactly
172.30.24.0/24, IPv6 off, non-internal bridge; no other Docker network overlaps; Docker's firewall backend is not
nftables and `DOCKER-USER` exists; Docker's `-s 172.30.24.0/24 ! -o br-teka-p -j MASQUERADE` is present; `ip route
get 10.20.0.2` uses `wg0`; `TEKA-EGRESS` does not exist yet; `iptables-restore --test` accepts the set. The jump is
inserted last, so traffic only ever enters a complete chain. A failure before the jump removes the chain again.

Options and limits:
- `--with-db-port-isolation` (default OFF) adds `-d 10.20.0.2/32 ! -i br-teka-p -p tcp --dport 5432 -j DROP` to
  `DOCKER-USER`: other tenants' bridges can then no longer open TCP to PostgreSQL. They do not use it today, but the
  rule matches their traffic, so it needs the owner's explicit choice. It closes the gap that `pg_hba` cannot: every
  WEB bridge is masqueraded to the same 10.20.0.1.
- DNS: whether Docker's embedded resolver forwards from the container namespace (rules needed) or the host namespace
  (rules unused, harmless) is NOT VERIFIED on Docker 29.9.1; `check` plus one mail test after cutover settles it.
- Traffic to the `edge` subnet leaves through the `edge` interface, not `br-teka-p`; inter-container traffic on the
  shared `edge` bridge is outside this tool (pre-existing for every tenant).
- **Reboot:** rules are not persistent. Owner choice: (a) re-run `apply` after each reboot and rely on `check`, or (b)
  later install a reviewed oneshot unit `After=docker.service` that runs `apply` with the frozen rule-set hash. (b) is
  not provided because it is an automatic apply.
- Drops are logged, rate-limited, with prefix `teka-egress-drop:` (`journalctl -k | grep teka-egress-drop`). The
  lines hold IPs and ports only.

## 3. PostgreSQL access (`deploy/ovh/db/pg_hba.teka.conf`, main team) — read-only verification

```sh
# DB VPS
sudo ss -ltnp | grep ':5432 '                          # 127.0.0.1:5432 and 10.20.0.2:5432 only
sudo ufw status numbered | grep 5432                   # 5432/tcp on wg0 ALLOW from 10.20.0.1 only
sudo -u postgres psql -X -f deploy/ovh/db/verify-hba.sql          # 0 error rows, the four Teka lines first
sudo -u postgres psql -XAtc "select count(*) from pg_hba_file_rules where database @> '{teka_production}' and type='host'"  # 0 (only hostssl/hostnossl-reject)
# Owner's Mac (expect FAILURE: not reachable from the Internet)
nc -z -G 5 51.222.220.79 5432; echo "rc=$? (non-zero expected)"
# WEB, after the egress network exists (no credentials sent)
sudo docker run --rm --network teka-prod-db-egress postgres:17.11-bookworm pg_isready -h 10.20.0.2 -p 5432
```

`hostnossl … reject` plus `hostssl … teka_app|teka_migrator 10.20.0.1/32 scram-sha-256`: plain TCP is refused, and
the client verifies the Teka CA with IP SAN 10.20.0.2. Defence in depth: role + password + TLS + this egress chain
(and optionally §2 isolation).

## 4. Edge: tunnel, Traefik, readiness, HSTS

### 4.1 Tunnel and route
Unchanged by design: same container alias `tootiye-prod-web` and port 3000; the cloudflared public hostname is
dashboard-managed (`https://traefik-edge:443`, RECORD). The edge-proof header (RUNBOOK §5) belongs to the main
workstream; this note does not edit it.

### 4.2 HSTS
The app sends `Strict-Transport-Security: max-age=31536000` in production only (`src/proxy.ts`, `PRODUCTION_HSTS`).
Keep it without `includeSubDomains` and without `preload`, and keep the Cloudflare **zone-level** HSTS setting OFF.
The zone `tootiye.com` also serves the corporate apex (Alwaysdata) and other hosts, so a zone-wide or preloaded policy
would bind them. Read-only check: `verify_public_edge.py` (exact header), and Cloudflare dashboard › SSL/TLS › Edge
Certificates › HSTS = off.

### 4.3 Private readiness vs edge liveness
- **Liveness** `/api/health` (no DB, release commit only): public. This is what the Better Stack monitor and the
  container healthcheck use. A DB blip never restarts the container.
- **Readiness** `/api/health/ready` (config + bounded `select 1`; 200/503): private. Add
  `traefik-teka-readiness-private.yaml` to `tootiye.yaml` (OWNER). Every request through the tunnel then gets 403,
  and no burst of public probes can queue on the pg pool. The release tools already read readiness privately:
  `sudo docker exec tootiye-prod-web node -e "fetch('http://127.0.0.1:3000/api/health/ready').then(async r=>console.log(r.status,(await r.json()).status))"`
- `verify_public_edge.py` (owner's Mac, GET only): liveness 200 + expected release + no-store; home HSTS exact + no
  `Set-Cookie`; readiness 403/404 publicly; http → https; `--also https://<tenant>/` returns < 400 for each other site.

## 5. Resend (production mail) without touching other sites

- **DNS:** sending domain `notify.tootiye.com` (compose `MAIL_FROM`). Add ONLY the records Resend's dashboard shows for
  that subdomain (DKIM `resend._domainkey.notify`, the bounce `send.notify` MX/TXT), DNS-only. Do NOT edit the apex
  `tootiye.com` SPF/MX/DMARC: they belong to the corporate site and its mail. Read-only check:
  `dig +short TXT resend._domainkey.notify.tootiye.com; dig +short MX send.notify.tootiye.com; dig +short TXT send.notify.tootiye.com; dig +short TXT _dmarc.tootiye.com`
- **Egress:** Resend is reached over public tcp/443 from `br-teka-p` only. No IP allow-list: the provider's addresses
  are not a stable published set, so pinning IPs would break mail without adding a real control. The controls are TLS
  to `api.resend.com`, a sending-only API key scoped to the domain (Resend dashboard), and the key held in
  `teka_resend_api_key` (root:1000 0440). WordPress bridges are unaffected: the rule matches `-i br-teka-p` only.
- Activation stays an owner decision (RUNBOOK §11); until then the Teka mail path fails closed.

## 6. Monitoring

| Signal | Mechanism | Change |
|---|---|---|
| Edge liveness | Better Stack « Teka Edu Production » → `https://edu.tootiye.com/api/health`, keyword `"status":"ok"` | OWNER: switch the URL from `/` (RUNBOOK §10) |
| Readiness | private, at deploy/rollback time (release tool) | none; an extra private heartbeat would be a new WEB timer (owner decision, not provided) |
| Teka DB backup | existing « OVH DB backup » heartbeat (shared unit) | none: covers Teka once included |
| Egress drops | `journalctl -k \| grep teka-egress-drop` | none |
| Host | Grafana Alloy (WEB/DB) | none |

## 7. Re-check list and unresolved host prerequisites

Read-only, before any OWNER step: `docker info` firewall backend on Docker 29.9.1; `DOCKER-USER` present; free
172.30.24.0/24 and `gw_priority` support; upstream resolvers; the MASQUERADE rule after the network is created;
`ip route get 10.20.0.2` via wg0; UFW `deny routed` coexistence with Docker's FORWARD rules (WordPress egress already
works this way); existing router/service names and TLS block in `tootiye.yaml`; cloudflared XFF shape; Cloudflare zone
HSTS state; Resend's exact DNS records for `notify.tootiye.com`; Better Stack monitor URL.

## 8. Tests (offline)

`python3 -I tests/test_egress.py` (10: render order, resolver validation, read-only plan, unmet preconditions refuse
with zero mutations, apply touches only `TEKA-EGRESS` + one `br-teka-p` jump inserted last, drift detection, failure
mid-apply leaves no jump, remove keeps other tenants' rules, mode guards, restore text) and
`python3 -I tests/test_public_edge.py` (5) run against simulations. No real firewall, Docker network or public
endpoint was touched.
