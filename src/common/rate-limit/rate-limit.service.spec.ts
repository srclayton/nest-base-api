import { RateLimitService } from './rate-limit.service';

describe('RateLimitService', () => {
  it('enforces max requests per window and computes Retry-After', () => {
    const service = new RateLimitService();
    const start = 1_000_000;

    expect(service.consume('login', '10.0.0.1', 2, 60, start)).toEqual({
      allowed: true,
      retryAfterSeconds: 0,
    });
    expect(service.consume('login', '10.0.0.1', 2, 60, start + 5_000)).toEqual({
      allowed: true,
      retryAfterSeconds: 0,
    });
    expect(service.consume('login', '10.0.0.1', 2, 60, start + 10_000)).toEqual(
      {
        allowed: false,
        retryAfterSeconds: 50,
      },
    );
  });

  it('keeps independent counters per IP and per bucket', () => {
    const service = new RateLimitService();
    const start = 1_000_000;

    expect(service.consume('login', '10.0.0.1', 1, 60, start).allowed).toBe(
      true,
    );
    expect(service.consume('login', '10.0.0.1', 1, 60, start).allowed).toBe(
      false,
    );
    expect(service.consume('login', '10.0.0.2', 1, 60, start).allowed).toBe(
      true,
    );
    expect(
      service.consume('forgotPassword', '10.0.0.1', 1, 60, start).allowed,
    ).toBe(true);
  });

  it('resets counters after the window expires or reset() is called', () => {
    const service = new RateLimitService();
    const start = 1_000_000;

    expect(service.consume('login', '10.0.0.1', 1, 60, start).allowed).toBe(
      true,
    );
    expect(service.consume('login', '10.0.0.1', 1, 60, start).allowed).toBe(
      false,
    );
    expect(
      service.consume('login', '10.0.0.1', 1, 60, start + 60_000).allowed,
    ).toBe(true);

    service.reset();
    expect(
      service.consume('login', '10.0.0.1', 1, 60, start + 60_000).allowed,
    ).toBe(true);
  });
});
