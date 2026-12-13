
import {
  randomBytes,
  scrypt,
  timingSafeEqual,
} from "node:crypto";

import { promisify } from "node:util";
import { AppError } from "../utils/errors.js";

const scryptAsync = promisify(scrypt);

const options = {
  N: 32768,
  r: 8,
  p: 3,
  maxmem: 64 * 1024 * 1024,
};

export function validatePassword(
  password,
  username,
  currentPassword
) {
  if (
    typeof password !== "string" ||
    [...password].length < 8 ||
    [...password].length > 72
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      400,
      "Password must contain 8 to 72 characters."
    );
  }

  if (
    password.toLowerCase() === username.toLowerCase()
  ) {
    throw new AppError(
      "VALIDATION_ERROR",
      400,
      "Password must not be the username."
    );
  }

  if (password === currentPassword) {
    throw new AppError(
      "VALIDATION_ERROR",
      400,
      "New password must differ from the current password."
    );
  }
}

export async function hashPassword(password) {
  const salt = randomBytes(16);

  const hash = await scryptAsync(
    password,
    salt,
    64,
    options
  );

  return `scrypt:${salt.toString("hex")}:${hash.toString("hex")}`;
}

export async function verifyPassword(password, storedHash) {
  if (
    typeof password !== "string" ||
    typeof storedHash !== "string"
  ) {
    return false;
  }

  const parts = storedHash.split(":");

  if (parts.length !== 3) {
    return false;
  }

  const [algorithm, saltHex, hashHex] = parts;

  if (
    algorithm !== "scrypt" ||
    !/^[0-9a-f]{32}$/.test(saltHex) ||
    !/^[0-9a-f]{128}$/.test(hashHex)
  ) {
    return false;
  }

  const salt = Buffer.from(saltHex, "hex");
  const storedKey = Buffer.from(hashHex, "hex");

  const calculatedKey = await scryptAsync(
    password,
    salt,
    64,
    options
  );

  return timingSafeEqual(storedKey, calculatedKey);
}
