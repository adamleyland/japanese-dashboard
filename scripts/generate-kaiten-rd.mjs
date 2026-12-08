/**
 * Reusable Retro Diffusion Pixel-Art & Animation Asset Pipeline for KaitenKotoba
 *
 * Usage:
 *   node scripts/generate-kaiten-rd.mjs --check               (FREE dry-run cost check)
 *   node scripts/generate-kaiten-rd.mjs                       (generate all missing/targeted assets)
 *   node scripts/generate-kaiten-rd.mjs --only=exterior-day   (generate a single asset)
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const SPRITE_DIR = path.join(ROOT, "public", "sprites", "kaiten");

function loadEnvLocal() {
  const envPath = path.join(ROOT, ".env.local");
  if (!fs.existsSync(envPath)) return {};
  const out = {};
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return out;
}

const env = loadEnvLocal();
const TOKEN = env.RETRO_DIFFUSION_API_KEY || process.env.RETRO_DIFFUSION_API_KEY;
if (!TOKEN) {
  console.error("Missing RETRO_DIFFUSION_API_KEY in .env.local");
  process.exit(1);
}

function readB64(filePath) {
  return fs.readFileSync(filePath).toString("base64");
}

async function callRd(payload) {
  const res = await fetch("https://api.retrodiffusion.ai/v1/inferences", {
    method: "POST",
    headers: {
      "X-RD-Token": TOKEN,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: ${text.slice(0, 400)}`);
  }
  return json;
}

function saveOutputImage(json, destPath) {
  const b64 = json?.base64_images?.[0] || json?.output_images?.[0];
  if (!b64) throw new Error("No base64 image returned from Retro Diffusion");
  const cleanB64 = String(b64).replace(/^data:image\/\w+;base64,/, "");
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.writeFileSync(destPath, Buffer.from(cleanB64, "base64"));
}

const args = process.argv.slice(2);
const checkOnly = args.includes("--check");
const onlyArg = args.find((a) => a.startsWith("--only="))?.slice(7) || "";
const skipExisting = args.includes("--skip-existing");

function buildJobs() {
  const exteriorNightPath = path.join(SPRITE_DIR, "exterior-night.png");
  const chefCookPath = path.join(SPRITE_DIR, "chibi", "chef-cook-sheet.png");
  const interiorNightPath = path.join(SPRITE_DIR, "interior-night-bg.png");
  const chefFrame0Path =
    "C:\\Users\\Adam\\.gemini\\antigravity\\brain\\36c862a3-b2af-424b-aaec-73f881dd29ef\\scratch\\chef-frame0.png";

  return [
    {
      id: "exterior-day",
      dest: path.join(SPRITE_DIR, "exterior-day.png"),
      buildPayload: () => ({
        prompt:
          "bright sunny daytime pixel art version of this exact two-story traditional Japanese sushi restaurant exterior, exact same building geometry, exact same sliding wooden shoji doors in the center, exact same cream noren curtains, exact same vending machine on the right, exact same wooden A-frame menu board and potted plants on the left, exact same tabby cat and cobblestone sidewalk, bright clear blue sky with fluffy white clouds, warm sunlit cedar wood, paper lanterns switched off during daytime, vibrant Stardew Valley / 16-bit pixel art, crisp clean edges, no border bars",
        prompt_style: "rd_pro__default",
        input_image: readB64(exteriorNightPath),
        strength: 0.56,
        width: 224,
        height: 192,
        num_images: 1,
      }),
    },
    {
      id: "interior-night-bg",
      dest: path.join(SPRITE_DIR, "interior-night-bg.png"),
      buildPayload: () => ({
        prompt:
          "straight-on flat front-facing 2D side-view Japanese conveyor-belt kaiten sushi bar interior, zero diagonal perspective, completely straight horizontal layout: upper half is warm dark cedar back wall with wooden menu plaques, sake bottles on shelves, hanging glowing warm red and amber paper chochin lanterns, and a shoji window showing twilight starry Tokyo skyline; middle horizontal band across full width is a clean straight pale hinoki wood sushi counter with an empty open space behind it for a chef and a sleek horizontal conveyor belt track right in front of the counter; lower foreground is dark polished wooden floor with four evenly spaced round wooden bar stools facing the counter and a wooden sliding entrance door on the far right edge, empty restaurant with no people, cozy warm 16-bit pixel art",
        prompt_style: "rd_pro__default",
        width: 256,
        height: 160,
        num_images: 1,
      }),
    },
    {
      id: "interior-day-bg",
      dest: path.join(SPRITE_DIR, "interior-day-bg.png"),
      buildPayload: () => ({
        prompt:
          "bright sunlit daytime pixel art version of this exact straight-on 2D Japanese conveyor-belt sushi bar interior, exact same wooden back wall, exact same horizontal hinoki counter, exact same conveyor belt track and four wooden bar stools in exact same positions, bright blue daytime sky and warm sunbeams streaming through the shoji window, unlit paper lanterns, airy warm sunlit cedar wood, empty restaurant with no people",
        prompt_style: "rd_pro__default",
        input_image: fs.existsSync(interiorNightPath) ? readB64(interiorNightPath) : readB64(exteriorNightPath),
        strength: 0.52,
        width: 256,
        height: 160,
        num_images: 1,
      }),
    },
    {
      id: "chef-fail-sheet",
      dest: path.join(SPRITE_DIR, "chibi", "chef-fail-sheet.png"),
      buildPayload: () => ({
        prompt:
          "pixel art animation of this exact sushi chef wearing sunglasses and white headband behind wooden sushi counter reacting in shock and throwing a spoiled green sushi dish to the left into the trash, front view, cohesive 16-bit sushi bar pixel art",
        prompt_style: "rd_animation__any_animation",
        input_image: fs.existsSync(chefFrame0Path) ? readB64(chefFrame0Path) : undefined,
        width: 64,
        height: 64,
        num_images: 1,
        return_spritesheet: true,
      }),
    },
    {
      id: "upgrade-koi-tank",
      dest: path.join(SPRITE_DIR, "upgrade-koi-tank.png"),
      buildPayload: () => ({
        prompt:
          "cozy 16-bit pixel art rectangular wall-mounted glowing blue Japanese koi fish aquarium tank in a dark cedar wood frame with bright orange and white koi fish swimming and green aquatic plants, front view, transparent background",
        prompt_style: "rd_plus__default",
        width: 96,
        height: 64,
        num_images: 1,
        remove_bg: true,
      }),
    },
    {
      id: "upgrade-neon-sign",
      dest: path.join(SPRITE_DIR, "upgrade-neon-sign.png"),
      buildPayload: () => ({
        prompt:
          "cozy 16-bit pixel art glowing warm amber and red Japanese izakaya wooden signboard with glowing kanji neon trim and two tiny warm bulbs, front view, transparent background",
        prompt_style: "rd_plus__default",
        width: 96,
        height: 64,
        num_images: 1,
        remove_bg: true,
      }),
    },
  ];
}

const jobs = buildJobs().filter((j) => (!onlyArg || j.id === onlyArg) && (!skipExisting || !fs.existsSync(j.dest)));
let totalCost = 0;

for (const job of jobs) {
  const payload = job.buildPayload();
  if (checkOnly) {
    const res = await callRd({ ...payload, check_cost: true });
    const cost = Number(res?.balance_cost ?? res?.balance_cost_if_balance ?? 0);
    totalCost += cost;
    console.log(`[CHECK] ${job.id}: $${cost.toFixed(2)} (remaining: $${Number(res?.remaining_balance || 0).toFixed(2)})`);
  } else {
    console.log(`[GEN] Generating ${job.id}...`);
    const res = await callRd(payload);
    const cost = Number(res?.balance_cost ?? 0);
    totalCost += cost;
    saveOutputImage(res, job.dest);
    console.log(
      `[OK] Saved ${path.relative(ROOT, job.dest)} (cost: $${cost.toFixed(2)}, remaining: $${Number(res?.remaining_balance || 0).toFixed(2)})`,
    );
  }
}

console.log(`Total ${checkOnly ? "estimated" : "actual"} cost: $${totalCost.toFixed(2)}`);
