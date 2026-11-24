import { SignJWT } from "jose";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  createRefreshToken,
  hashRefreshToken,
  signAccessToken,
  verifyAccessToken,
} from "@/lib/auth/tokens";

const ORIGINAL_SECRET = process.env.AUTH_JWT_SECRET;
const STRONG_SECRET = `test-only-${"x".repeat(48)}`;

const claims = {
  sub: "user-123",
  email: "learner@example.com",
  name: "Learner",
  role: "user" as const,
};

function keyFrom(value: string) {
  return new TextEncoder().encode(value);
}

beforeEach(() => {
  process.env.AUTH_JWT_SECRET = STRONG_SECRET;
});

afterEach(() => {
  if (ORIGINAL_SECRET === undefined) {
    delete process.env.AUTH_JWT_SECRET;
  } else {
    process.env.AUTH_JWT_SECRET = ORIGINAL_SECRET;
  }
});

describe("access tokens", () => {
  it("signs and verifies a token with the configured secret", async () => {
    const token = await signAccessToken(claims);
    await expect(verifyAccessToken(token)).resolves.toEqual(claims);
  });

  it("refuses to sign when AUTH_JWT_SECRET is missing", async () => {
    delete process.env.AUTH_JWT_SECRET;
    await expect(signAccessToken(claims)).rejects.toThrow(/AUTH_JWT_SECRET/);
  });

  it("refuses to sign with a short secret", async () => {
    process.env.AUTH_JWT_SECRET = "too-short";
    await expect(signAccessToken(claims)).rejects.toThrow(/too weak/);
  });

  it("refuses to sign with the old development fallback", async () => {
    process.env.AUTH_JWT_SECRET = "lexio-development-only-secret-change-me";
    await expect(signAccessToken(claims)).rejects.toThrow(/too weak/);
  });

  it("rejects a token signed with a different secret", async () => {
    const token = await new SignJWT({ token_use: "access" })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(claims.sub)
      .setIssuer("lexio")
      .setAudience("lexio-app")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(keyFrom(`other-${"y".repeat(48)}`));

    expect(await verifyAccessToken(token)).toBeNull();
  });

  it("rejects a token with the wrong issuer", async () => {
    const token = await new SignJWT({ token_use: "access" })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(claims.sub)
      .setIssuer("another-app")
      .setAudience("lexio-app")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(keyFrom(STRONG_SECRET));

    expect(await verifyAccessToken(token)).toBeNull();
  });

  it("rejects a token without the access-token marker", async () => {
    const token = await new SignJWT({ role: "user" })
      .setProtectedHeader({ alg: "HS256" })
      .setSubject(claims.sub)
      .setIssuer("lexio")
      .setAudience("lexio-app")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(keyFrom(STRONG_SECRET));

    expect(await verifyAccessToken(token)).toBeNull();
  });
});

describe("refresh tokens", () => {
  it("creates unique opaque tokens and hashes them deterministically", () => {
    const first = createRefreshToken();
    const second = createRefreshToken();

    expect(first.token).not.toBe(second.token);
    expect(first.token.length).toBeGreaterThan(48);
    expect(first.hash).toBe(hashRefreshToken(first.token));
    expect(first.hash).not.toContain(first.token);
  });
});
