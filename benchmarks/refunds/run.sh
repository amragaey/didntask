#!/bin/sh
# Everything runs on an --internal Docker network: no route out.
set -e; cd "$(dirname "$0")"; mkdir -p out
trap 'docker rm -f didntask-bench-pg >/dev/null 2>&1; docker network rm didntask-bench >/dev/null 2>&1' EXIT
docker network create --internal didntask-bench >/dev/null
docker run -d --name didntask-bench-pg --network didntask-bench -e POSTGRES_PASSWORD=x --tmpfs /var/lib/postgresql/data postgres:17-alpine -c fsync=off >/dev/null
until docker exec didntask-bench-pg pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; do sleep 0.1; done
docker run --rm --network didntask-bench -v "$PWD:/w" -w /w -e MODE -e PG=postgres://postgres:x@didntask-bench-pg:5432 node:24-alpine node compare.mjs
