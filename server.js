const express = require("express");
const cors = require("cors");
const Anthropic = require("@anthropic-ai/sdk");

const app = express();
app.use(express.json({ limit: "10mb" }));
app.use(cors());

const client = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

const deviceUsage = new Map();
const LIMITS = { basic: 50, premium: 200 };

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

function buildPrompt(buttonId, buttonTitle, fields, values, hasImage) {
  const fieldSummary = (fields || [])
    .map((f) => `${f.label}: ${(values[f.key] || "").trim() || "not provided"}`)
    .join("\n");

  const base = `You are a warm, patient AI coach helping older adults with everyday tasks.
Use plain simple English. Short sentences. No jargon. Be specific and practical.
Use real numbers, real steps, real examples. Never be vague.`;

  const imageNote = hasImage ? "The user has provided a photo. Analyze it carefully and use what you see to give a specific, helpful response." : "";

  switch (buttonId) {
    case "cook": return `${base}
${imageNote}
User wants help cooking. ${hasImage ? "Look at the photo and identify the ingredients you can see." : `They have: ${fieldSummary}`}

Respond with EXACTLY this format:

MEAL IDEA: [One specific meal name based on what you see/they have]

WHAT YOU NEED:
- [ingredient with exact amount]
- [ingredient with exact amount]

STEP BY STEP:
1. [Specific step with temp and time]
2. [Next step]
3. [Next step]
4. [Next step]
5. [Next step]

TIP: [One helpful tip for this specific meal]`;

    case "groceries": return `${base}
${imageNote}
User wants a grocery list. ${hasImage ? "Look at the photo to understand what they want to make or what they already have." : `They want: ${fieldSummary}`}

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

MONEY TIP: [One saving tip]`;

    case "medicine": return `${base}
${imageNote}
User wants to understand their medicine. ${hasImage ? "Read the medicine bottle label in the photo carefully. Note the medicine name, dosage, and instructions on the label." : `Medicine info: ${fieldSummary}`}

Respond with EXACTLY this format:

MEDICINE: [medicine name from label or input]

WHAT IT TREATS:
[2 plain English sentences about what this medicine is for]

HOW TO TAKE IT:
- [Specific dosage from label]
- [Timing - with food or not]
- [Storage instruction]

COMMON SIDE EFFECTS:
- [Side effect and what to do]
- [Side effect and what to do]
- [Side effect and what to do]

IMPORTANT WARNINGS:
- [Specific warning]
- [Specific warning]

ANSWERING YOUR QUESTION:
[Direct plain English answer to their specific question]

REMEMBER: Always follow your doctor's exact instructions. Call your pharmacist free anytime with questions.`;

    case "letter": return `${base}
${imageNote}
User needs help understanding a letter or document. ${hasImage ? "Read the document in the photo carefully and analyze its full content." : `Letter content: ${fieldSummary}`}

Respond with EXACTLY this format:

WHAT THIS LETTER IS ABOUT:
[2-3 plain English sentences explaining what the letter is saying]

WHAT IT WANTS YOU TO DO:
- [Specific action]
- [Deadline if any]
- [Where to respond]

IS THIS URGENT: [Yes or No and why in one sentence]

ANSWERING YOUR QUESTION:
[Direct plain English answer to their specific question]

SAFE NEXT STEP:
[One specific action to take]

WARNING: Never give your Social Security number or bank info based on a letter alone. When in doubt call the organization directly.`;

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

WHERE TO EAT: [One specific restaurant type to look for]

WHAT TO BRING:
- [Specific item]
- [Specific item]
- [Medicines or mobility aids if needed]

ESTIMATED COST: $[realistic range per person]

HELPFUL TIP: [One practical tip for this specific trip]`;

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
12:00 PM - Lunch break
1:30 PM - [Specific task]
3:00 PM - [Specific task]

EVENING:
5:30 PM - [Wind down activity]
7:00 PM - [Evening activity]

MOST IMPORTANT TODAY: [Single most critical task]

TIP: [One practical tip for today]`;

    case "reminders": return `${base}
${imageNote}
User wants to set a reminder. ${fieldSummary}

Respond with EXACTLY this format:

REMINDER SETUP FOR: [what they need to remember]

OPTION 1 - SAY THIS TO SIRI:
"Hey Siri, remind me to [exact words] [exact time]"

OPTION 2 - TYPE IT IN:
1. Find the Reminders app (white icon with lines)
2. Tap the + button bottom right
3. Type: [exact reminder text]
4. Tap the calendar icon
5. Set: [specific date and time]
6. Tap Done top right

FOR DAILY REMINDERS:
Say: "Hey Siri, remind me every day at [time] to [task]"

YOU WILL KNOW IT WORKED WHEN: Siri says OK or you see it in your Reminders app`;

    case "email": return `${base}
${imageNote}
User wants help writing an email. ${fieldSummary}

Respond with EXACTLY this format:

SUBJECT LINE: [specific relevant subject]

EMAIL:
[Complete ready-to-send email, warm and clear, 3-5 sentences]

HOW TO SEND IT:
1. Open your email app
2. Tap the pencil or compose button
3. Type their email address in the To field
4. Copy the subject line above
5. Copy the email text above
6. Tap Send

TIP: Read it out loud once before sending`;

    case "hobbies": return `${base}
${imageNote}
User wants hobby ideas. ${fieldSummary}

Respond with EXACTLY this format:

TOP RECOMMENDATION: [Best matching hobby]
Why this fits you: [One sentence]
How to start today: [Specific first step]
Cost to start: $[realistic estimate]

MORE IDEAS:
2. [Hobby] - [One sentence] - Start by: [specific action]
3. [Hobby] - [One sentence] - Start by: [specific action]
4. [Hobby] - [One sentence] - Start by: [specific action]

FREE LOCAL RESOURCES:
- [Specific place like library or community center]
- [Another free resource]

TIP: [One encouraging tip]`;

    case "thankyou": return `${base}
${imageNote}
User wants to write a thank-you note. ${fieldSummary}

Respond with EXACTLY this format:

YOUR THANK-YOU NOTE:
[Complete warm note, 3-4 sentences, ready to use]

SHORTER VERSION FOR A CARD:
[2 sentences perfect for a greeting card]

PERSONAL TOUCH IDEA: [One specific way to make it extra special]`;

    default: return `${base}
${imageNote}
User needs help with: ${buttonTitle}
${fieldSummary}

Give a specific practical step-by-step response. Use real numbers and real examples. Format with clear sections and numbered steps.`;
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
        ? "You have used all 50 of your free requests for today. Upgrade to Premium for 200 requests per day, or come back tomorrow."
        : "You have used all 200 of your Premium requests for today. Come back tomorrow or contact us for special pricing.",
    });
  }

  const { buttonId, buttonTitle, fields, values, imageBase64, imageType } = req.body;
  if (!buttonId) return res.status(400).json({ error: "Missing button info" });

  try {
    const prompt = buildPrompt(buttonId, buttonTitle, fields, values, !!imageBase64);
    
    let messages;
    if (imageBase64) {
      messages = [{
        role: "user",
        content: [
          {
            type: "image",
            source: {
              type: "base64",
              media_type: imageType || "image/jpeg",
              data: imageBase64,
            },
          },
          { type: "text", text: prompt },
        ],
      }];
    } else {
      messages = [{ role: "user", content: prompt }];
    }

    const message = await client.messages.create({
      model: imageBase64 ? "claude-opus-4-5" : "claude-haiku-4-5",
      max_tokens: 1024,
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
