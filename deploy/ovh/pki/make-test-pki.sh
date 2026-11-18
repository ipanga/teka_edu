#!/bin/sh
# DISPOSABLE TEST PKI ONLY (OVH production readiness rehearsal and unit fixtures). Never production material.
# Creates, in the current directory (must be empty except this script's outputs):
#   test-ca.pem / test-ca.key          a throwaway CA, CN "Teka Edu TEST CA (disposable)"
#   test-server.pem / test-server.key  a PostgreSQL server certificate with IP SAN 10.20.0.2 only (the pinned address)
#   test-wrong-ip.pem / .key           a server certificate for 10.20.0.9 (identity mismatch control)
#   test-leaf-not-ca.pem               a self-signed CA:FALSE certificate (CA-bundle refusal control)
#   test-other-ca.pem / .key           an unrelated CA (untrusted-chain control)
# Run offline, e.g.: docker run --rm --network none -v "$PWD:/work" -w /work --entrypoint sh postgres:17.11-bookworm make-test-pki.sh
set -eu
umask 077
days=3650
subj_ca="/CN=Teka Edu TEST CA (disposable)"
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -keyout test-ca.key -out test-ca.pem -days "$days" \
  -subj "$subj_ca" -addext "basicConstraints=critical,CA:TRUE,pathlen:0" -addext "keyUsage=critical,keyCertSign,cRLSign" >/dev/null 2>&1
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -keyout test-other-ca.key -out test-other-ca.pem -days "$days" \
  -subj "/CN=Unrelated TEST CA (disposable)" -addext "basicConstraints=critical,CA:TRUE,pathlen:0" -addext "keyUsage=critical,keyCertSign,cRLSign" >/dev/null 2>&1

leaf() { # name ip
  openssl req -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -keyout "$1.key" -out "$1.csr" -subj "/CN=teka-postgres-test" >/dev/null 2>&1
  printf 'basicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\nsubjectAltName=IP:%s\n' "$2" > "$1.ext"
  openssl x509 -req -in "$1.csr" -CA test-ca.pem -CAkey test-ca.key -CAcreateserial -out "$1.pem" -days "$days" -extfile "$1.ext" >/dev/null 2>&1
  rm -f "$1.csr" "$1.ext"
}
leaf test-server 10.20.0.2
leaf test-wrong-ip 10.20.0.9
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -keyout /dev/null -out test-leaf-not-ca.pem -days "$days" \
  -subj "/CN=Teka Edu TEST leaf (not a CA)" -addext "basicConstraints=critical,CA:FALSE" >/dev/null 2>&1
rm -f test-ca.srl
# PostgreSQL requires the key to be readable by its own user only.
chmod 600 ./*.key
chmod 644 ./*.pem
ls -1
