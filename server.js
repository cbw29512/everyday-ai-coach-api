const express = require("express");
const cors = require("cors");
const Anthropic = require("@anthropic-ai/sdk");

const app = express();
app.use(express.json());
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

function buildPrompt(buttonId, buttonTitle, fields, values) {
  const fieldSummary = (fields || [])
    .map((f) => `${f.label}: ${(values[f.key] || "").trim() || "not provided"}`)
    .join("\n");

  const base = `You are a warm, patient AI coach helping older adults with everyday tasks.
Use plain simple English. Short sentences. No jargon. Be specific and practical.
Use real numbers, real steps, real examples. Never be vague.`;

  switch (buttonId) {
    case "cook": return `${base}\nUser has these ingredients:\n${fieldSummary}\n\nRespond with EXACTLY this format:\n\nMEAL IDEA: [One specific meal name]\n\nWHAT YOU NEED:\n- [ingredient with exact amount]\n- [ingredient with exact amount]\n\nSTEP BY STEP:\n1. [Specific step with temp/time]\n2. [Next step]\n3. [Next step]\n4. [Next step]\n5. [Next step]\n\nTIP: [One helpful tip for this meal]`;

    case "groceries": return `${base}\nUser wants a grocery list for:\n${fieldSummary}\n\nRespond with EXACTLY this format:\n\nGROCERY LIST FOR: [meal name]\n\nPRODUCE:\n- [item with quantity]\n\nPROTEIN:\n- [item with quantity]\n\nDAIRY & EGGS:\n- [item with quantity]\n\nPANTRY:\n- [item with quantity]\n\nESTIMATED COST: $[realistic amount for 2 people]\n\nMONEY TIP: [One saving tip]`;

    case "medicine": return `${base}\nUser wants to understand their medicine:\n${fieldSummary}\n\nRespond with EXACTLY this format:\n\nMEDICINE: [medicine name]\n\nWHAT IT TREATS:\n[2 plain English sentences]\n\nHOW TO TAKE IT:\n- [Specific dosage instruction]\n- [Timing - with food or not]\n- [Storage instruction]\n\nCOMMON SIDE EFFECTS:\n- [Side effect and what to do]\n- [Side effect and what to do]\n- [Side effect and what to do]\n\nIMPORTANT WARNINGS:\n- [Specific warning]\n- [Specific warning]\n\nANSWERING YOUR QUESTION:\n[Direct plain English answer to their specific question]\n\nREMEMBER: Always follow your doctor's exact instructions. Call your pharmacist free anytime.`;

    case "trip": return `${base}\nUser wants help planning a trip:\n${fieldSummary}\n\nRespond with EXACTLY this format:\n\nTRIP PLAN: [destination]\n\nBEST TIME TO GO: [specific recommendation]\n\nGETTING THERE:\n- [Specific directions or transport]\n- [Parking or drop-off info]\n\nWHAT TO DO:\n1. [Specific activity with real place name]\n2. [Specific activity with real place name]\n3. [Specific activity with real place name]\n\nWHERE TO EAT: [One specific type of restaurant to look for]\n\nWHAT TO BRING:\n- [Specific item]\n- [Specific item]\n- [Medicines or mobility aids]\n\nESTIMATED COST: $[realistic range per person]\n\nHELPFUL TIP: [One practical tip for this specific trip]`;

    case "day": return `${base}\nUser wants to plan their day:\n${fieldSummary}\n\nRespond with EXACTLY this format:\n\nYOUR DAY PLAN\n\nMORNING:\n8:00 AM - [Specific task]\n9:30 AM - [Specific task]\n11:00 AM - [Specific task]\n\nAFTERNOON:\n12:00 PM - Lunch break\n1:30 PM - [Specific task]\n3:00 PM - [Specific task]\n\nEVENING:\n5:30 PM - [Wind down activity]\n7:00 PM - [Evening activity]\n\nMOST IMPORTANT TODAY: [Single most critical task]\n\nTIP: [One practical tip for today]`;

    case "reminders": return `${base}\nUser wants to set a reminder:\n${fieldSummary}\n\nRespond with EXACTLY this format:\n\nREMINDER SETUP FOR: [what they need to remember]\n\nOPTION 1 - SAY THIS TO SIRI:\n"Hey Siri, remind me to [exact words based on their input] [exact time]"\n\nOPTION 2 - TYPE IT IN:\n1. Find the Reminders app (white icon with lines)\n2. Tap the + button bottom right\n3. Type: [exact reminder text]\n4. Tap the calendar icon\n5. Set: [specific date and time]\n6. Tap Done top right\n\nFOR DAILY REMINDERS:\nSay: "Hey Siri, remind me every day at [time] to [task]"\n\nYOU WILL KNOW IT WORKED WHEN: Siri says OK or you see it in your Reminders app`;

    case "email": return `${base}\nUser wants help writing an email:\n${fieldSummary}\n\nRespond with EXACTLY this format:\n\nSUBJECT LINE: [specific relevant subject]\n\nEMAIL:\n[Complete ready-to-send email, warm and clear, 3-5 sentences]\n\nHOW TO SEND IT:\n1. Open your email app\n2. Tap the pencil or compose button\n3. Type their email address in the To field\n4. Copy the subject line above\n5. Copy the email text above\n6. Tap Send\n\nTIP: Read it out loud once before sending`;

    case "letter": return `${base}\nUser needs help understanding a letter:\n${fieldSummary}\n\nRespond with EXACTLY this format:\n\nWHAT THIS LETTER IS ABOUT:\n[2-3 plain English sentences]\n\nWHAT IT WANTS YOU TO DO:\n- [Specific action]\n- [Deadline if any]\n- [Where to respond]\n\nIS THIS URGENT: [Yes or No and why]\n\nANSWERING YOUR QUESTION:\n[Direct answer to their specific question]\n\nSAFE NEXT STEP:\n[One specific action to take]\n\nWARNING: Never give your Social Security number or bank info based on a letter alone.`;

    case "hobbies": return `${base}\nUser wants hobby ideas:\n${fieldSummary}\n\nRespond with EXACTLY this format:\n\nTOP RECOMMENDATION: [Best matching hobby]\nWhy this fits you: [One sentence]\nHow to start today: [Specific first step]\nCost to start: $[realistic estimate]\n\nMORE IDEAS:\n2. [Hobby] - [One sentence] - Start by: [specific action]\n3. [Hobby] - [One sentence] - Start by: [specific action]\n4. [Hobby] - [One sentence] - Start by: [specific action]\n\nFREE LOCAL RESOURCES:\n- [Specific place like library or community center]\n- [Another free resource]\n\nTIP: [One encouraging tip]`;

    case "thankyou": return `${base}\nUser wants to write a thank-you note:\n${fieldSummary}\n\nRespond with EXACTLY this format:\n\nYOUR THANK-YOU NOTE:\n[Complete warm note, 3-4 sentences, ready to use]\n\nSHORTER VERSION FOR A CARD:\n[2 sentences perfect for a greeting card]\n\nPERSONAL TOUCH IDEA: [One specific way to make it extra special]`;

    default: return `${base}\nUser needs help with: ${buttonTitle}\n${fieldSummary}\n\nGive a specific practical step-by-step response. Use real numbers and real examples. Format with clear sections and numbered steps.`;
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

  const { buttonId, buttonTitle, fields, values } = req.body;
  if (!buttonId) return res.status(400).json({ error: "Missing button info" });

  try {
    const message = await client.messages.create({
      model: "claude-haiku-4-5",
      max_tokens: 1024,
      messages: [{ role: "user", content: buildPrompt(buttonId, buttonTitle, fields, values) }],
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
