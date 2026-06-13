// Everyday AI Coach — Backend Server (Production Hardened)
const express = require("express");
const cors = require("cors");
const rateLimit = require("express-rate-limit");
const Anthropic = require("@anthropic-ai/sdk");

const app = express();

const API_SECRET = process.env.API_SECRET;
if (!API_SECRET) {
  console.error("FATAL: API_SECRET environment variable not set");
  process.exit(1);
}

app.use(cors({
  origin: (origin, callback) => {
    if (!origin || origin === "https://everydayaicoach.app") {
      callback(null, true);
    } else {
      callback(new Error("Not allowed by CORS"));
    }
  },
  methods: ["GET", "POST"],
  allowedHeaders: ["Content-Type", "x-device-id", "x-tier", "x-api-secret"],
}));

app.disable("x-powered-by");
app.use(express.json({ limit: "50kb" }));

const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "too_many_requests", message: "Too many requests. Please wait a few minutes." },
});

const askLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "too_many_requests", message: "Slow down — too many requests per minute." },
});

app.use(globalLimiter);

function requireSecret(req, res, next) {
  const secret = req.headers["x-api-secret"];
  if (!secret || secret !== API_SECRET) {
    return res.status(401).json({ error: "unauthorized", message: "Unauthorized." });
  }
  next();
}

function sanitizeValues(values) {
  if (!values || typeof values !== "object") return {};
  const clean = {};
  for (const [k, v] of Object.entries(values)) {
    if (typeof v === "string") clean[k] = v.slice(0, 1000);
  }
  return clean;
}

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const deviceCredits = new Map();
const deviceTiers = new Map();

app.post("/grant-credits", requireSecret, (req, res) => {
  const { deviceId, tier, credits } = req.body;
  if (!deviceId || !credits || typeof credits !== "number") {
    return res.status(400).json({ error: "Missing deviceId or credits" });
  }
  const current = deviceCredits.get(deviceId) || 0;
  deviceCredits.set(deviceId, current + credits);
  deviceTiers.set(deviceId, tier || "standard");
  if (deviceCredits.size > 10000) {
    const firstKey = deviceCredits.keys().next().value;
    deviceCredits.delete(firstKey);
    deviceTiers.delete(firstKey);
  }
  res.json({ success: true, deviceId, newBalance: current + credits });
});

app.get("/", (req, res) => {
  res.json({ status: "Everyday AI Coach API is running" });
});

app.get("/usage", requireSecret, (req, res) => {
  const deviceId = req.headers["x-device-id"];
  if (!deviceId || typeof deviceId !== "string" || deviceId.length > 100) {
    return res.status(400).json({ error: "Invalid device ID" });
  }
  const credits = deviceCredits.get(deviceId) ?? 0;
  const tier = deviceTiers.get(deviceId) || "basic";
  res.json({ credits, tier });
});

app.post("/ask", requireSecret, askLimiter, async (req, res) => {
  const deviceId = req.headers["x-device-id"];
  if (!deviceId || typeof deviceId !== "string" || deviceId.length > 100) {
    return res.status(400).json({ error: "Invalid device ID" });
  }
  const credits = deviceCredits.get(deviceId) ?? 0;
  if (credits <= 0) {
    return res.status(429).json({
      error: "no_credits",
      message: "You have no credits remaining. Please buy more credits to continue.",
    });
  }
  const { buttonId, buttonTitle, fields, values, imageBase64, imageType } = req.body;
  if (!buttonId || typeof buttonId !== "string" || buttonId.length > 50) {
    return res.status(400).json({ error: "Invalid button info" });
  }
  if (!buttonTitle || typeof buttonTitle !== "string" || buttonTitle.length > 100) {
    return res.status(400).json({ error: "Invalid button title" });
  }
  const creditCost = imageBase64 ? 2 : 1;
  if (credits < creditCost) {
    return res.status(429).json({
      error: "no_credits",
      message: imageBase64
        ? "Photos use 2 credits. You only have " + credits + " credit left."
        : "You have no credits remaining. Please buy more credits to continue.",
    });
  }
  const safeValues = sanitizeValues(values);
  const prompt = buildPrompt(buttonId, buttonTitle, fields || [], safeValues);
  try {
    let content;
    if (imageBase64 && typeof imageBase64 === "string" && imageBase64.length < 5000000) {
      content = [
        { type: "image", source: { type: "base64", media_type: imageType || "image/jpeg", data: imageBase64 } },
        { type: "text", text: prompt }
      ];
    } else {
      content = prompt;
    }
    const message = await client.messages.create({
      model: "claude-haiku-4-5",
      max_tokens: 1024,
      messages: [{ role: "user", content }],
    });
    const messageContent = message.content?.[0];
    const answer = messageContent?.text || "Sorry, I could not generate a response. Please try again.";
    const newBalance = credits - creditCost;
    deviceCredits.set(deviceId, newBalance);
    res.json({ answer, credits: newBalance });
  } catch (err) {
    console.error("Claude API error:", err?.status, err?.message);
    res.status(500).json({ error: "ai_error", message: "The AI had a problem. Please try again in a moment." });
  }
});

function buildPrompt(buttonId, buttonTitle, fields, values) {
  const fieldSummary = fields
    .map((f) => `${f.label}: ${(values[f.key] || "").trim() || "not provided"}`)
    .join("\n");
  const base = `You are a warm, patient AI coach helping older adults with everyday tasks. Always respond in plain, simple English. Use short sentences. No jargon. Be specific and practical.`;
  switch (buttonId) {
    case "cook": return `${base}\n\nHelp cook with: ${fieldSummary}\n\nMEAL IDEA: [name]\nWHAT YOU NEED:\n- [ingredient with amount]\nSTEP BY STEP:\n1. [step]\nTIP: [tip]`;
    case "groceries": return `${base}\n\nGrocery list for: ${fieldSummary}\n\nGROCERY LIST FOR: [meal]\nPRODUCE:\n- [item]\nPROTEIN:\n- [item]\nDAIRY & EGGS:\n- [item]\nPANTRY:\n- [item]\nESTIMATED COST: $[amount]\nTIP: [tip]`;
    case "medicine": return `${base}\n\nExplain medicine: ${fieldSummary}\n\nMEDICINE: [name]\nWHAT IT IS FOR: [explanation]\nHOW TO TAKE IT:\n- [instruction]\nCOMMON SIDE EFFECTS:\n- [effect]\nIMPORTANT WARNINGS:\n- [warning]\nANSWERING YOUR QUESTION: [answer]\nREMEMBER: Always follow your doctor's exact instructions.`;
    case "trip": return `${base}\n\nPlan trip: ${fieldSummary}\n\nTRIP PLAN: [destination]\nGETTING THERE:\n- [directions]\nWHAT TO DO:\n1. [activity]\nWHERE TO EAT: [recommendation]\nWHAT TO BRING:\n- [item]\nESTIMATED COST: $[range]\nTIP: Tell someone where you are going.`;
    case "email": return `${base}\n\nWrite email: ${fieldSummary}\n\nSUBJECT LINE: [subject]\nEMAIL:\n[complete email]\nHOW TO SEND:\n1. Open email app\n2. Tap compose\n3. Enter their address\n4. Copy subject and email above\n5. Tap Send`;
    case "letter": return `${base}\n\nExplain letter: ${fieldSummary}\n\nWHAT THIS LETTER IS ABOUT: [explanation]\nWHAT IT WANTS YOU TO DO:\n- [action]\nIS THIS URGENT? [yes/no]\nSAFE NEXT STEP: [action]\nWARNING: Never give your Social Security number or bank info based on a letter alone.`;
    case "reminders": return `${base}\n\nSet reminder: ${fieldSummary}\n\nOPTION 1 - SIRI: Say "Hey Siri, remind me to [task] at [time]"\nOPTION 2 - TYPE IT:\n1. Open Reminders app\n2. Tap +\n3. Type: [reminder]\n4. Set date and time\n5. Tap Done`;
    case "hobbies": return `${base}\n\nHobby ideas for: ${fieldSummary}\n\nTOP RECOMMENDATION: [hobby]\nWhy: [reason]\nHow to start: [first step]\nCost: $[estimate]\nMORE IDEAS:\n2. [hobby] - [description]\n3. [hobby] - [description]\nFREE RESOURCES:\n- [resource]`;
    case "thankyou": return `${base}\n\nWrite thank-you: ${fieldSummary}\n\nYOUR THANK-YOU NOTE:\n[complete note]\nHANDWRITTEN VERSION:\n[short version]`;
    case "day": return `${base}\n\nPlan day: ${fieldSummary}\n\nYOUR DAY PLAN\nMORNING:\n[time] - [task]\nAFTERNOON:\n[time] - [task]\nEVENING:\n[time] - [task]\nMOST IMPORTANT TODAY: [task]`;
    default: return `${base}\n\nHelp with ${buttonTitle}:\n${fieldSummary}\n\nGive a specific practical step-by-step response with clear sections.`;
  }
}

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Everyday AI Coach API running on port ${PORT}`));
