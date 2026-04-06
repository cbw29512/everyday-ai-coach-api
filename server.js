const express = require("express");
const cors = require("cors");
const Anthropic = require("@anthropic-ai/sdk");

const app = express();
app.use(express.json({ limit: "10mb" }));
app.use(cors());

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
const API_SECRET = process.env.API_SECRET;

const deviceUsage = new Map();
const LIMITS = { basic: 50, premium: 200, family: 100 };
const PHOTO_TIERS = ["premium", "family"];

function verifySecret(req, res, next) {
  if (req.path === "/") return next();
  const secret = req.headers["x-api-secret"];
  if (!API_SECRET || !secret || secret !== API_SECRET) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  next();
}
app.use(verifySecret);

function getTodayKey(deviceId) {
  const today = new Date().toISOString().split("T")[0];
  return `${deviceId}:${today}`;
}

function getUsage(deviceId, tier) {
  const key = getTodayKey(deviceId);
  const usage = deviceUsage.get(key) || 0;
  const limit = LIMITS[tier] || LIMITS.basic;
  return { usage, limit, remaining: Math.max(0, limit - usage) };
}

function incrementUsage(deviceId) {
  const key = getTodayKey(deviceId);
  const current = deviceUsage.get(key) || 0;
  deviceUsage.set(key, current + 1);
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 2);
  const cutoff = yesterday.toISOString().split("T")[0];
  for (const [k] of deviceUsage) {
    if (k.split(":")[1] < cutoff) deviceUsage.delete(k);
  }
}

function sanitizeInput(str, maxLength = 1000) {
  if (!str) return "";
  return String(str).slice(0, maxLength).trim();
}

function buildPrompt(buttonId, buttonTitle, fields, values, hasImage) {
  const fieldSummary = (fields || [])
    .map((f) => `${f.label}: ${sanitizeInput(values[f.key]) || "not provided"}`)
    .join("\n");

  const base = `You are a warm, patient AI coach helping older adults with everyday tasks.
Use plain simple English. Short sentences. No jargon. Be specific and practical.
Use real numbers, real steps, real examples. Never be vague.
Always end with a SAFETY TIP relevant to adults over 50 from AARP, CDC, NIH, or Mayo Clinic.`;

  const imageNote = hasImage ? "The user has provided a photo. Analyze it carefully and use what you see." : "";

  switch (buttonId) {
    case "plant": return `${base}
${imageNote}
The user wants to identify a plant from the photo.

Respond with EXACTLY this format:

PLANT IDENTIFIED: [Common name and scientific name]

DESCRIPTION:
[2-3 sentences describing what this plant looks like]

IS IT SAFE?
[Is it toxic to humans or pets? Be very specific]

CARE TIPS:
- [Watering instructions]
- [Sunlight needs]
- [Soil or growing tips]

FUN FACT: [One interesting fact about this plant]

WHERE YOU MIGHT FIND IT: [Natural habitat or common garden use]

SAFETY TIP: [One gardening or plant safety tip for older adults from CDC or Mayo Clinic]`;

    case "bird": return `${base}
${imageNote}
The user wants to identify a bird from the photo.

Respond with EXACTLY this format:

BIRD IDENTIFIED: [Common name and scientific name]

DESCRIPTION:
[2-3 sentences describing this bird's appearance]

WHERE IT LIVES: [Region and habitat]

WHAT IT EATS: [Diet description]

INTERESTING BEHAVIORS:
- [Behavior 1]
- [Behavior 2]

BEST TIME TO SEE IT: [Season and time of day]

BIRDWATCHING TIP: [One tip for attracting or spotting this bird]

FUN FACT: [One fascinating fact about this bird]

SAFETY TIP: [One outdoor safety tip for birdwatching adults 50+ from AARP or CDC]`;

    case "cook": return `${base}
${imageNote}
User wants help cooking. ${hasImage ? "Look at the photo and identify the ingredients you can see." : `They have: ${fieldSummary}`}
Keep it simple — 5 ingredients max and 5 steps unless they ask for more.

Respond with EXACTLY this format:

MEAL IDEA: [One specific simple meal name]

WHAT YOU NEED:
- [ingredient with exact amount]
- [ingredient with exact amount]
- [ingredient with exact amount]

STEP BY STEP:
1. [Specific step with temp and time]
2. [Next step]
3. [Next step]
4. [Next step]
5. [Next step]

TIP: [One helpful cooking tip]

SAFETY TIP: [One food safety tip for older adults from CDC or Mayo Clinic]`;

    case "groceries": return `${base}
${imageNote}
User wants a grocery list. ${hasImage ? "Look at the photo to understand what they want." : `They want: ${fieldSummary}`}

Respond with EXACTLY this format:

GROCERY LIST FOR: [meal or purpose]

PRODUCE:
- [item with quantity]

PROTEIN:
- [item with quantity]

DAIRY & EGGS:
- [item with quantity]

PANTRY:
- [item with quantity]

ESTIMATED COST: $[realistic amount for 2 people]

MONEY TIP: [One saving tip]

SAFETY TIP: [One nutrition tip for adults 50+ from NIH or Mayo Clinic]`;

    case "medicine": return `${base}
${imageNote}
User wants to understand their medicine. ${hasImage ? "Read the medicine bottle label in the photo carefully." : `Medicine info: ${fieldSummary}`}

Respond with EXACTLY this format:

MEDICINE: [medicine name]

WHAT IT TREATS:
[2 plain English sentences]

HOW TO TAKE IT:
- [Specific dosage]
- [With food or without]
- [Best time of day]
- [Storage instruction]

COMMON SIDE EFFECTS:
- [Side effect and what to do]
- [Side effect and what to do]
- [Side effect and what to do]

DO NOT TAKE WITH:
- [Food or drink to avoid]
- [Other medicines to be careful with]

SET A REMINDER:
Say this to Siri: "Hey Siri, remind me every day at [best time] to take my [medicine name]"

WHEN TO CALL YOUR DOCTOR OR PHARMACIST:
- [Specific symptom that needs attention]
- [Specific concern to watch for]

ANSWERING YOUR QUESTION:
[Direct plain English answer]

REMEMBER: Always follow your doctor's exact instructions. Your pharmacist is free to call anytime.

SAFETY TIP: [One medication safety tip for older adults from AARP or Mayo Clinic]`;

    case "trip": return `${base}
${imageNote}
User wants help planning a trip. ${fieldSummary}

Respond with EXACTLY this format:

TRIP PLAN: [destination]

BEST TIME TO GO: [specific recommendation]

GETTING THERE:
- [Specific directions or transport]
- [Parking or drop-off info]

WHAT TO DO:
1. [Specific activity with real place name]
2. [Specific activity with real place name]
3. [Specific activity with real place name]

WHERE TO EAT: [One specific type of restaurant]

WHAT TO BRING:
- [Specific item]
- [Medicines and medical ID]
- [Emergency contact info]

ESTIMATED COST: $[realistic range per person]

BEFORE YOU LEAVE — TELL SOMEONE:
- Where you are going: [destination]
- When you plan to return: [estimated time]
- Your phone number

SAFETY TIP: [One travel safety tip for adults 50+ from AARP or CDC]`;

    case "day": return `${base}
${imageNote}
User wants to plan their day. ${fieldSummary}

Respond with EXACTLY this format:

YOUR DAY PLAN

MORNING:
8:00 AM - [Specific task]
9:30 AM - [Specific task]
11:00 AM - [Specific task]

AFTERNOON:
12:00 PM - Lunch and rest
1:30 PM - [Specific task]
3:00 PM - [Specific task]

EVENING:
5:30 PM - [Wind down activity]
7:00 PM - [Relaxing activity]

MOST IMPORTANT TODAY: [Single most critical task]

TIP: [One practical tip for today]

SAFETY TIP: [One daily wellness tip for adults 50+ from Mayo Clinic or NIH]`;

    case "reminders": return `${base}
${imageNote}
User wants to set a reminder. ${fieldSummary}

Respond with EXACTLY this format:

REMINDER SETUP FOR: [what they need to remember]

OPTION 1 - SAY THIS TO SIRI RIGHT NOW:
Press and hold the side button on your iPhone, then say:
"Hey Siri, remind me to [exact words] at [exact time]"

FOR DAILY REMINDERS SAY:
"Hey Siri, remind me every day at [time] to [task]"

OPTION 2 - TYPE IT IN:
1. Find the Reminders app - white icon with lines
2. Tap the + button at the bottom
3. Type: [exact reminder text]
4. Tap the i button next to it
5. Turn on Remind me on a day
6. Set the date: [specific date]
7. Set the time: [specific time]
8. Tap Done in the top right corner

YOU WILL KNOW IT WORKED WHEN:
Siri says OK or you see it in your Reminders app.

SAFETY TIP: [One health reminder tip for adults 50+ from AARP or Mayo Clinic]`;

    case "email": return `${base}
${imageNote}
User wants help writing an email. ${fieldSummary}

Respond with EXACTLY this format:

SUBJECT LINE: [specific relevant subject]

YOUR EMAIL:
[Complete ready-to-send email, 3-5 sentences]

HOW TO SEND IT - ONE STEP AT A TIME:

STEP 1: Open your email app
Look for the Mail app - it looks like an envelope. Tap it once.

STEP 2: Start a new email
Look for a pencil icon or Compose button. Tap it once.

STEP 3: Add who you are sending to
Tap the To field. Type their email address carefully.

STEP 4: Add the subject
Tap the Subject field. Type: [subject line from above]

STEP 5: Add your message
Tap the big empty area. Type or paste your email from above.

STEP 6: Send it
Look for a Send button - usually an arrow pointing up. Tap it once.

TIP: Read your email out loud once before sending.

SAFETY TIP: [One email scam warning for adults 50+ from AARP or FTC]`;

    case "letter": return `${base}
${imageNote}
User needs help understanding a letter. ${hasImage ? "Read the document in the photo carefully." : `Letter content: ${fieldSummary}`}
Always check for scam signs first.

Respond with EXACTLY this format:

SUMMARY IN PLAIN ENGLISH:
[2-3 simple sentences explaining what this letter says]

WHAT IT WANTS YOU TO DO:
- [Specific action]
- [Deadline if any]
- [Where to respond]

SCAM CHECK - RED FLAGS:
[Look carefully for: urgency, money requests, personal info requests, threats, suspicious sender]
- [Red flag if any, or "No obvious red flags found"]

IS THIS LEGITIMATE OR SUSPICIOUS?
[Your honest assessment]

IS THIS URGENT: [Yes or No and why]

SAFE NEXT STEP:
[One specific safe action - always verify independently]

WARNING: Never give your Social Security number, Medicare number, bank account, or passwords based on any letter. Always call the organization back using a number from their official website.

SAFETY TIP: [One scam prevention tip for adults 50+ from AARP or FTC]`;

    case "hobbies": return `${base}
${imageNote}
User wants hobby ideas. ${fieldSummary}
Suggest things that are easy, safe, and social for older adults.

Respond with EXACTLY this format:

HOBBY IDEAS FOR YOU

TOP RECOMMENDATION: [Best matching hobby for older adults]
Why this fits you: [One sentence]
How to start this week: [Specific first step]
Cost to start: $[realistic estimate]

MORE IDEAS:
2. [Hobby] - [One sentence] - Start by: [specific action]
3. [Hobby] - [One sentence] - Start by: [specific action]
4. [Hobby] - [One sentence] - Start by: [specific action]

FREE LOCAL RESOURCES:
- Your local library - free classes and clubs for adults
- Senior center - social activities and programs
- Parks and recreation - free or low cost activities

BEFORE YOU GO OUT:
Always tell a trusted friend or family member where you are going and when you plan to be back.

SAFETY TIP: [One social wellness tip for adults 50+ from AARP or CDC]`;

    case "thankyou": return `${base}
${imageNote}
User wants to write a thank-you note. ${fieldSummary}

Respond with EXACTLY this format:

YOUR THANK-YOU NOTE:
[Complete warm note, 3-4 sentences, ready to use]

SHORTER VERSION FOR A CARD:
[2 sentences perfect for a greeting card]

PERSONAL TOUCH IDEA: [One specific way to make it extra special]

SAFETY TIP: [One positive social connection tip for adults 50+ from AARP or Mayo Clinic]`;

    default: return `${base}
${imageNote}
User needs help with: ${buttonTitle}
${fieldSummary}

Give a specific practical step-by-step response in plain English.
Use real numbers and real examples.
Format with clear sections and numbered steps.
End with a SAFETY TIP for adults 50+ from AARP, CDC, NIH, or Mayo Clinic.`;
  }
}

app.get("/", (req, res) => {
  res.json({ status: "Everyday AI Coach API is running" });
});

app.get("/usage", (req, res) => {
  const deviceId = req.headers["x-device-id"];
  const tier = req.headers["x-tier"] || "basic";
  if (!deviceId) return res.status(400).json({ error: "Missing device ID" });
  res.json(getUsage(deviceId, tier));
});

app.post("/ask", async (req, res) => {
  const deviceId = req.headers["x-device-id"];
  const tier = req.headers["x-tier"] || "basic";
  if (!deviceId) return res.status(400).json({ error: "Missing device ID" });

  const { remaining } = getUsage(deviceId, tier);
  if (remaining <= 0) {
    return res.status(429).json({
      error: "daily_limit_reached",
      message: tier === "basic"
        ? "You have used all 50 of your requests for today. Upgrade to Premium for 200 requests per day, or come back tomorrow."
        : "You have used all 200 of your Premium requests for today. Come back tomorrow or contact us for special pricing.",
    });
  }

  const { buttonId, buttonTitle, fields, values, imageBase64, imageType } = req.body;
  if (!buttonId) return res.status(400).json({ error: "Missing button info" });

  // Block photos for Basic tier
  if (imageBase64 && !PHOTO_TIERS.includes(tier)) {
    return res.status(403).json({
      error: "premium_required",
      message: "📷 Photo analysis is a Premium feature. Upgrade to Premium for $14.99/month to analyze photos, identify plants and birds, read medicine labels, and more.",
    });
  }

  // Limit image size to 4MB base64
  if (imageBase64 && imageBase64.length > 5500000) {
    return res.status(400).json({ error: "Image too large. Please use a smaller photo." });
  }

  const sanitizedValues = {};
  if (values) {
    for (const [k, v] of Object.entries(values)) {
      sanitizedValues[k] = sanitizeInput(v);
    }
  }

  try {
    const prompt = buildPrompt(buttonId, buttonTitle, fields, sanitizedValues, !!imageBase64);

    let messages;
    if (imageBase64) {
      messages = [{
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: imageType || "image/jpeg", data: imageBase64 } },
          { type: "text", text: prompt },
        ],
      }];
    } else {
      messages = [{ role: "user", content: prompt }];
    }

    // Use Haiku for everything — fast and affordable
    const message = await client.messages.create({
      model: "claude-haiku-4-5",
      max_tokens: 1500,
      messages,
    });

    const answer = message.content[0]?.text || "Sorry, I could not generate a response. Please try again.";
    incrementUsage(deviceId);
    const usage = getUsage(deviceId, tier);

    res.json({ answer, ...usage });
  } catch (err) {
    console.error("Claude API error:", err);
    res.status(500).json({ error: "ai_error", message: "The AI had a problem. Please try again." });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`Everyday AI Coach API running on port ${PORT}`));
