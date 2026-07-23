"use strict";

const crypto = require("crypto");

const DEVICE_ID_PATTERN = /^[A-Za-z0-9._:-]{8,100}$/;
const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const TIERS = new Set(["basic", "standard", "premium", "family"]);

function safeEqual(left, right) {
  if (typeof left !== "string" || typeof right !== "string") return false;
  const leftBuffer = Buffer.from(left, "utf8");
  const rightBuffer = Buffer.from(right, "utf8");
  if (leftBuffer.length !== rightBuffer.length) return false;
  return crypto.timingSafeEqual(leftBuffer, rightBuffer);
}

function requireSharedSecret(environmentName) {
  return function authenticate(req, res, next) {
    const expected = process.env[environmentName];
    const supplied = req.headers["x-api-secret"];
    if (!expected) {
      return res.status(503).json({ error: "service_not_configured" });
    }
    if (!safeEqual(supplied, expected)) {
      return res.status(401).json({ error: "unauthorized" });
    }
    return next();
  };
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
  requireSharedSecret,
  safeEqual,
  validCreditGrant,
  validDeviceId,
  validImage,
  validTier,
};
