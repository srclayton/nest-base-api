# Roadmap

`nest-base-api` is a template. Each milestone is a shippable state of the base; a project forks from the latest one.

Milestones are built on `feature/<slug>` branches from `development` (see `AGENTS.md`). `main` moves only when a milestone is released.

| Milestone | State | Exit criteria |
| --- | --- | --- |
| **M0 — Foundation** | done | History restored, Yarn is the lockfile, `.specs/`, `AGENTS.md` and `ROADMAP.md` committed |
| **M1 — Safe to build on** | done | A non-admin cannot create, delete or promote users; a user edits only their own profile; an empty database migrates; a seeded admin can log in |
| **M2 — Hardened auth** | done | `role` is a controlled enum (`user`/`admin`), successful logins record `lastLoginAt` (`m2-enum-and-last-login`), responses are enumeration-safe (`AD-004`), OTPs expire via `OTP_TTL_MINUTES`, per-IP in-memory rate limits run globally and on auth endpoints (`AD-005`), and runtime env vars are validated at boot (`AD-009`, `m2-hardened-auth`) |
| **M3 — Scale-ready** | done | The role is read from Redis with correct invalidation and a database fallback; rate limiting moves to Redis as primary store with in-memory fallback |
| **M4 — Operations** | done | Health check, structured logs, CI |
| **M5a — Log integrity & request context** | planned | `AsyncLocalStorage` + Fastify `onRequest` hook (`request_id`, `correlation_id`, `origin`, `ip`, PII-minimal `actor`), `TRUST_PROXY`/`SERVICE_NAME`/`DB_LOGGING` in `.env` (`AD-009`), singleton race fixes in `AuthGuard` and exception filters, TypeORM NDJSON logger adapter (no plain-text SQL breaking NDJSON), monotonic `duration_ms` (`hrtime.bigint`), distinct `fatal` level, `category` (`operational`/`audit`/`business`), `BigInt`-safe serialization, and expanded secret/PII redaction (`AD-011`) |
| **M5b — Container log pipeline** | planned | Multi-stage `Dockerfile`, Compose `api` service with `json-file` log rotation (`max-size`/`max-file`), and optional lightweight self-hosted Grafana Loki + Alloy Compose profile collecting container NDJSON streams with differentiated retention for `audit` vs `operational` (`AD-011`) |

## M3 trigger

Redis is introduced when either condition holds:

- the API runs more than one instance, so in-process throttling and caches diverge;
- a measurement shows the per-request role query costs more than the cache it replaces.

Until then the database is read per authenticated request.

## M4 trigger

Before the first production deployment of a project that forks this base.

## M5 trigger

- **M5a**: Immediate next milestone (closes NDJSON corruption from TypeORM `logging: true`, missing actor/request context, guard/filter singleton races, and `Date.now()` negative durations).
- **M5b**: Before running the API in containers or deploying to production.
