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
- **The roadmap lives in `ROADMAP.md`.** One milestone per feature branch and pull request; never bundle two milestones.
- **Schema changes only through TypeORM migrations.** `synchronize` stays `false`.
- **Authorization:** an admin manages users; a user edits only their own `name` and `email`. The `role` column is authoritative.
- **Auth failures are enumeration-safe:** never reveal whether an account exists.
- **Tests:** behaviour is proved by e2e against PostgreSQL; unit tests cover only pure logic.

## Branching

A simplified git-flow. Two long-lived branches and short-lived work branches.

```
main ────────●───────────────●────  releases and hotfixes
              \             / \
               \           /   hotfix/<slug>
                development ─────  integration, daily work
                  \       /
                   feature/<slug>
```

| Branch | Created from | Merged into | Purpose |
| --- | --- | --- | --- |
| `main` | — | — | released state; never committed to directly |
| `development` | `main` | `main` (release) | integration line and default working branch |
| `feature/<slug>` | `development` | `development` | one spec, or one coherent slice of it |
| `hotfix/<slug>` | `main` | `main` and `development` | fix a bug in a released version |

Rules:

- The slug mirrors the spec folder: `feature/m1-safe-foundation`.
- Start with `git switch -c feature/<slug> development`; close with `git switch development && git merge --no-ff feature/<slug>`.
- A feature branch lives for one spec. If the spec has independent deliverables, split them into separate branches.
- A hotfix is merged into `main` **and** `development`, so the next release does not reintroduce the bug.
- Delete a work branch after it is merged.
- Trivial chores (docs, dependency bumps, tooling) may be committed straight to `development`; anything with a spec gets a `feature/` branch.
- A release is a merge of `development` into `main`; `main` stays deployable at every commit.

## AI workflow

The spec-driven workflow (Specify → Design → Tasks → Execute) is provided by the agent environment, not vendored in this repository. This file is the contract a forked project inherits.
