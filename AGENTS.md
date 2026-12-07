# AGENTS.md

This repository is **nest-base-api**: a reusable NestJS base API. It is a template, not a product. Projects fork it into their own history; improvements that belong to every project are made here.

## Stack

- NestJS 10 on Fastify, TypeScript
- TypeORM 0.3 + PostgreSQL
- Redis — introduced in M3, role cache only
- JWT (RS256) in httpOnly cookies
- Yarn 1.x; `yarn.lock` is the lockfile
- Jest (unit) and Jest + supertest (e2e)

## Commands

| Command | Purpose |
| --- | --- |
| `yarn` | install dependencies |
| `yarn start:dev` | run with watch |
| `yarn build` | compile |
| `yarn test` | unit tests |
| `yarn test:e2e` | e2e against the PostgreSQL from `docker-compose.yml` |
| `yarn migration:run` | apply migrations; `synchronize` is never used |
| `yarn seed:admin` | create the first admin from `ADMIN_*` env vars |

Copy `.env.example` to `.env` and fill the keys. Never commit `.env`.

## Conventions

- **Specs live in `.specs/`.** One folder per milestone: `.specs/features/<name>/spec.md`. Acceptance criteria are EARS with `BASE-NN` IDs, and every criterion has a test.
- **Decisions live in `.specs/STATE.md`** as `AD-NNN`. Read them before designing; supersede entries, never delete them.
- **The roadmap lives in `ROADMAP.md`.** One milestone per branch and pull request; never bundle two milestones.
- **Schema changes only through TypeORM migrations.** `synchronize` stays `false`.
- **Authorization:** an admin manages users; a user edits only their own `name` and `email`. The `role` column is authoritative.
- **Auth failures are enumeration-safe:** never reveal whether an account exists.
- **Tests:** behaviour is proved by e2e against PostgreSQL; unit tests cover only pure logic.

## AI workflow

The spec-driven workflow (Specify → Design → Tasks → Execute) is provided by the agent environment, not vendored in this repository. This file is the contract a forked project inherits.
