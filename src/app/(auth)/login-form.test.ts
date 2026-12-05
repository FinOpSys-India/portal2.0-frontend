/**
 * The sign-in error line must not tell a registered address from an unknown one.
 * Run: npx tsx "src/app/(auth)/login-form.test.ts"
 *
 * The backend answers a real account's wrong password with the tries it has
 * left and, past them, 423 ACCOUNT_LOCKED; an unknown address gets a bare
 * INVALID_CREDENTIALS. Every one of those has to read the same on screen.
 */
import assert from "node:assert/strict";

async function main() {
  const { ApiError } = await import("@/lib/http");
  const { loginFailure } = await import("./login-form");

  const unknown = new ApiError("Invalid email or password.", 401, "INVALID_CREDENTIALS");
  const wrong = new ApiError("… 2 attempts left …", 401, "INVALID_CREDENTIALS", undefined, {
    attemptsRemaining: 2,
  });
  const locked = new ApiError("Locked.", 423, "ACCOUNT_LOCKED", undefined, {
    retryAfterSeconds: 900,
  });

  const line = loginFailure(unknown);
  assert.equal(line, "The email address or password is incorrect.");
  assert.equal(loginFailure(wrong), line);
  assert.equal(loginFailure(locked), line);

  const quiet = console.error;
  console.error = () => {};
  try {
    // Never the raw server text.
    assert.equal(
      loginFailure(new ApiError("An unexpected error occurred.", 500, "INTERNAL_ERROR")),
      "We couldn’t sign you in. Try again.",
    );
  } finally {
    console.error = quiet;
  }
  console.log("login-form: ok");
}

void main();
