"use strict";

const crypto = require("crypto");

const DEVICE_ID_PATTERN = /^[A-Za-z0-9._:-]{8,100}$/;
const NONCE_PATTERN = /^[A-Fa-f0-9]{64}$/;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const TIERS = new Set(["basic", "standard", "premium", "family"]);
const SESSION_TTL_SECONDS = 15 * 60;

function safeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  const leftBuffer = Buffer.from(left, "utf8");
  const rightBuffer = Buffer.from(right, "utf8");
  if (leftBuffer.length !== rightBuffer.length) return false;
  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function requireAdminSecret(req, res, next) {
  const expected = process.env.ADMIN_API_SECRET;
  const supplied = req.headers["x-api-secret"];
  if (!expected) return res.status(503).json({ error: "service_not_configured" });
  if (!safeEqual(supplied, expected)) {
    return res.status(401).json({ error: "unauthorized" });
  }
  return next();
}

function allowedOrigins() {
  return new Set(
    String(process.env.ALLOWED_ORIGINS || "https://everydayaicoach.app")
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
  );
}

function corsOrigin(origin, callback) {
  if (!origin || allowedOrigins().has(origin)) return callback(null, true);
  return callback(new Error("origin_not_allowed"));
}

function validDeviceId(value) {
  return typeof value === "string" && DEVICE_ID_PATTERN.test(value);
}

function validClientNonce(value) {
  return typeof value === "string" && NONCE_PATTERN.test(value);
}

function hashClientNonce(value) {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

function sessionSecret() {
  const secret = process.env.SESSION_SIGNING_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("SESSION_SIGNING_SECRET must be at least 32 characters");
  }
  return secret;
}

function signSessionToken(deviceId, nonceHash) {
  const payload = {
    deviceId,
    nonceHash,
    expiresAt: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = crypto
    .createHmac("sha256", sessionSecret())
    .update(encoded)
    .digest("base64url");
  return { token: `${encoded}.${signature}`, expiresIn: SESSION_TTL_SECONDS };
}

function verifySessionToken(token, expectedDeviceId) {
  if (typeof token !== "string" || !token.includes(".")) return false;
  const [encoded, suppliedSignature] = token.split(".", 2);
  const expectedSignature = crypto
    .createHmac("sha256", sessionSecret())
    .update(encoded)
    .digest("base64url");
  if (!safeEqual(suppliedSignature, expectedSignature)) return false;

  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    return (
      payload.deviceId === expectedDeviceId &&
      validDeviceId(payload.deviceId) &&
      typeof payload.nonceHash === "string" &&
      payload.expiresAt > Math.floor(Date.now() / 1000)
    );
  } catch {
    return false;
  }
}

function requireDeviceSession(req, res, next) {
  const deviceId = req.headers["x-device-id"];
  const authorization = req.headers.authorization;
  const token = typeof authorization === "string" && authorization.startsWith("Bearer ")
    ? authorization.slice(7)
    : "";
  try {
    if (!validDeviceId(deviceId) || !verifySessionToken(token, deviceId)) {
      return res.status(401).json({ error: "invalid_session" });
    }
    return next();
  } catch {
    return res.status(503).json({ error: "service_not_configured" });
  }
}

function validCreditGrant(value) {
  return Number.isSafeInteger(value) && value >= 1 && value <= 10_000;
}

function validTier(value) {
  return typeof value === "string" && TIERS.has(value);
}

function validImage(imageBase64, imageType) {
  if (imageBase64 === undefined || imageBase64 === null || imageBase64 === "") {
    return { present: false, valid: true };
  }
  const valid =
    typeof imageBase64 === "string" &&
    imageBase64.length <= 5_000_000 &&
    /^[A-Za-z0-9+/=]+$/.test(imageBase64) &&
    IMAGE_TYPES.has(imageType);
  return { present: true, valid };
}

module.exports = {
  corsOrigin,
  hashClientNonce,
  requireAdminSecret,
  requireDeviceSession,
  safeEqual,
  signSessionToken,
  validClientNonce,
  validCreditGrant,
  validDeviceId,
  validImage,
  validTier,
  verifySessionToken,
};
