# m2-hardened-auth Context

**Gathered:** 2026-12-21
**Spec:** `.specs/features/m2-hardened-auth/spec.md`
**Status:** Ready for spec approval

---

## Feature Boundary

Closes **M2 — Hardened auth** in a single spec covering the three remaining items from `ROADMAP.md`:

1. Enumeration-safe authentication responses (`AD-004`) on `/auth/login` and `/auth/forgotPassword`.
2. OTP expiration (TTL) and rejection on both login and password change.
4. Startup environment configuration validation (`ConfigModule` + Zod) ensuring all required `.env` variables are present and valid before serving traffic (`AD-009`).

Out of scope: Redis role cache or distributed throttling (M3), health check/structured logs/CI (M4), password policy changes, refresh-token rotation, account lockout, and domain endpoints.

---

## Implementation Decisions

### Scope of the milestone

- Single spec `m2-hardened-auth` covering enumeration-safe responses, OTP expiry, and rate limits to close M2 in one milestone.
- User chose: "(Recommended) Uma única spec `m2-hardened-auth` cobrindo enumeration-safe (AD-004), expiração de OTP e rate limits (AD-005) — fecha o M2 inteiro em um milestone".

### Enumeration-safe responses (AD-004)

- `POST /auth/login` returns `401` with `{ statusCode: 401, message: "Invalid credentials" }` for nonexistent username, wrong password/OTP, and inactive user (`isActive: false`).
- `POST /auth/forgotPassword` always returns `202` with a generic message and no IDs (`oneTimePasswordId` or `emailId`), including when the account does not exist or when email delivery fails for an existing account.
- User chose: "(Recommended) Login: 401 `{ statusCode: 401, message: "Invalid credentials" }` também para usuário inativo; forgotPassword: sempre 202 com mensagem genérica sem IDs (inclusive se o envio falhar para conta existente)".

### OTP expiry and lifecycle

- OTP TTL is configured via `.env` (`OTP_TTL_MINUTES`, default `15`) — `expiresAt = createdAt + OTP_TTL_MINUTES * 60s` (`AD-009`).
- Keep the existing flow where an OTP remains active after `POST /auth/login` (`otp: true`) until `POST /auth/changePassword` consumes and deletes it.
- Reject expired OTPs on both `POST /auth/login` and `POST /auth/changePassword`.
- User chose: "(Recommended) TTL de 15 minutos, mantendo o OTP ativo após login (`otp: true`) até o `changePassword`, e rejeitando expirado tanto no login quanto na troca de senha", then refined: "Ótimo, mas vamos incluir os minutos via .env. Toda constante no projeto deve ser extraida do .env, vale adicionar na memória do projeto."

### Environment-driven constants and validation (AD-009)

- All configurable constants (OTP TTL, rate-limit max requests and windows) are read from environment variables and documented in `.env.example` — no hardcoded fallback defaults for required variables.
- Recorded as `AD-009` in `.specs/STATE.md`.
- User requested: "Ultimo ponto, como vamos colocar todas as conts em .env. Precisamos de um "config" que valide todas as variuveis do .env para validar se estão presentes."
- Validate all runtime environment variables at application boot via NestJS `ConfigModule` + Zod, failing fast with the list of missing/invalid variable names (without logging secret values).
- `EMAIL_CCO_ADDRESS` remains optional (already `|| null` in `auth.controller.ts`), and `ADMIN_*` remain seed-CLI-only (validated in `admin.seed.ts`).

### Rate limiting (AD-005)

- Keep strictly in-memory per-IP rate limiting in M2 (`AD-005`); defer Redis-primary with in-memory fallback to M3.
- User chose: "(Recommended) Manter apenas memória no M2 (AD-005) e deixar Redis-primário + fallback em memória para o M3".
- Include a generous global per-IP rate limit in addition to tighter limits on `login` and `forgotPassword`, all configured via `.env` (`AD-009`):
  - `RATE_LIMIT_GLOBAL_MAX` (`100`) / `RATE_LIMIT_GLOBAL_WINDOW_SECONDS` (`60`)
  - `LOGIN_RATE_LIMIT_MAX` (`5`) / `LOGIN_RATE_LIMIT_WINDOW_SECONDS` (`60`)
  - `FORGOT_PASSWORD_RATE_LIMIT_MAX` (`3`) / `FORGOT_PASSWORD_RATE_LIMIT_WINDOW_SECONDS` (`60`)
- User chose: "(Recommended) Incluir limite global generoso via .env (`RATE_LIMIT_GLOBAL_MAX=100`, `RATE_LIMIT_GLOBAL_WINDOW_SECONDS=60`) além de `login` e `forgotPassword`".
- Exceeding any limit returns `429` with a `Retry-After` header.

### Branch alignment

- Fast-forward `development` to `main` (`07ccfe2`) locally and cut `feature/m2-hardened-auth` from `development`, preserving `AD-008`.
- User chose: "(Recommended) Avançar `development` para incluir o release e os commits de docs de `main` e criar `feature/<slug>` a partir de `development` (mantendo AD-008)".

### Agent's Discretion

- Exact wording of the generic `202` message body for `forgotPassword` (default logged in `spec.md`: `{ statusCode: 202, message: "If the account exists, a temporary password has been sent." }`).
- Exact wording/status code on `changePassword` when an OTP is expired (default logged in `spec.md`: `401` `{ statusCode: 401, message: "Invalid credentials" }`, matching login).

### Declined / Undiscussed Gray Areas → Assumptions

- None declined. All five questions were answered directly; minor defaults are logged in `spec.md` under Assumptions & Open Questions.

---

## Specific References

- `AD-004` and `AD-005` in `.specs/STATE.md`.
- Existing `OneTimePassword` flow in `src/auth/auth.controller.ts` and `src/auth/auth.service.ts`.

---

## Deferred Ideas

- Standardizing `POST /auth/changePassword` error codes (`404`/`403` → `401`) outside OTP expiry, if desired in a later cleanup.
- Distributed rate limiting backed by Redis (tracked under M3).
- Structured security logging / metrics for auth failures and rate-limit hits (tracked under M4).
