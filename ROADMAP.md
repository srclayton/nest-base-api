# Roadmap

`nest-base-api` is a template. Each milestone is a shippable state of the base; a project forks from the latest one.

Milestones are built on `feature/<slug>` branches from `development` (see `AGENTS.md`). `main` moves only when a milestone is released.

| Milestone | State | Exit criteria |
| --- | --- | --- |
| **M0 — Foundation** | in progress | History restored, Yarn is the lockfile, `.specs/`, `AGENTS.md` and `ROADMAP.md` committed |
| **M1 — Safe to build on** | done | A non-admin cannot create, delete or promote users; a user edits only their own profile; an empty database migrates; a seeded admin can log in |
| **M2 — Hardened auth** | in progress | The `role` is a controlled enum of `user` and `admin`; successful logins record `lastLoginAt` (`m2-enum-and-last-login`). OTP expiry, rate limits and enumeration-safe responses remain |
| **M3 — Scale-ready** | triggered | The role is read from Redis with correct invalidation and a database fallback |
| **M4 — Operations** | out of scope | Health check, structured logs, CI |

## M3 trigger

Redis is introduced when either condition holds:

- the API runs more than one instance, so in-process throttling and caches diverge;
- a measurement shows the per-request role query costs more than the cache it replaces.

Until then the database is read per authenticated request.

## M4 trigger

Before the first production deployment of a project that forks this base.
