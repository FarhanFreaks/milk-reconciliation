
import test from "node:test";
import assert from "node:assert/strict";

import {
  hashPassword,
  verifyPassword,
  validatePassword,
} from "../../src/services/passwordService.js";

test("Correct password is accepted and wrong password is rejected", async () => {
  const password = "DairyTrack@2026";
  const hash = await hashPassword(password);

  assert.notEqual(hash, password);

  assert.equal(
    await verifyPassword(password, hash),
    true
  );

  assert.equal(
    await verifyPassword("WrongPassword", hash),
    false
  );
});

test("Identical passwords produce different hashes", async () => {
  const first = await hashPassword("DairyTrack@2026");
  const second = await hashPassword("DairyTrack@2026");

  assert.notEqual(first, second);
});

test("Invalid password hashes are rejected", async () => {
  assert.equal(
    await verifyPassword("DairyTrack@2026", "disabled"),
    false
  );
});

test("Password policy is enforced", () => {
  assert.throws(() =>
    validatePassword("abc123", "owner")
  );

  assert.throws(() =>
    validatePassword("a".repeat(73), "owner")
  );

  assert.throws(() =>
    validatePassword("deliveryman1", "deliveryman1")
  );

  assert.throws(() =>
    validatePassword("Milk@2026", "owner", "Milk@2026")
  );

  assert.doesNotThrow(() =>
    validatePassword("Milk@2027", "owner")
  );
});
