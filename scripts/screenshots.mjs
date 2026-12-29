// Takes the portfolio screenshots against the live demo (or BASE_URL).
//   npm run screenshots -- --public   landing and public booking page only
//   npm run screenshots               opens Chrome, waits for you to sign in, then does the rest
// The password is typed by you in the browser: the script never reads or stores it.
import { mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const BASE = process.env.BASE_URL ?? "https://bookflow-ai-sepia.vercel.app";
const OUT = "docs/screenshots";
const publicOnly = process.argv.includes("--public");
const DESKTOP = { width: 1440, height: 900 };
mkdirSync(OUT, { recursive: true });

// A temporary profile keeps the demo session, so a second run doesn't ask for it again.
const context = await chromium.launchPersistentContext(join(tmpdir(), "bookflow-screenshots"), {
  channel: "chrome",
  headless: publicOnly,
  viewport: DESKTOP,
  deviceScaleFactor: 2,
  locale: "en-US",
  colorScheme: "light",
});
await context.addInitScript(() => {
  localStorage.setItem("bf-lang", "en");
  localStorage.setItem("bf-theme", "light");
});
const page = await context.newPage();
page.setDefaultTimeout(15_000);

async function open(path) {
  await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(3500); // data, fonts and chart animations
}
async function shot(name) {
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log("saved", `${OUT}/${name}.png`);
}

// 4:3 cover image for the portfolio card, built from the real captures.
async function cover() {
  const img = (name) =>
    `data:image/png;base64,${readFileSync(`${OUT}/${name}.png`).toString("base64")}`;
  await page.setViewportSize({ width: 1200, height: 900 });
  await page.setContent(`<style>
    body{margin:0;width:1200px;height:900px;overflow:hidden;position:relative;background:#1b4fc4;color:#fff;font-family:"Segoe UI",system-ui,sans-serif}
    h1{position:absolute;left:64px;top:48px;margin:0;font-size:68px;line-height:1.05;letter-spacing:-.02em}
    p{position:absolute;left:64px;top:140px;margin:0;font-size:30px;width:700px;line-height:1.35}
    small{position:absolute;left:64px;bottom:44px;font-size:23px}
    .d{position:absolute;left:64px;top:262px;width:880px;border-radius:14px;box-shadow:0 24px 60px rgba(0,0,0,.35)}
    .c{position:absolute;right:56px;top:150px;width:370px;border-radius:32px;box-shadow:0 24px 60px rgba(0,0,0,.45)}
  </style><h1>BookFlow AI</h1><p>AI booking agent for WhatsApp, with a live calendar and dashboard</p>
  <img class="d" src="${img("dashboard")}"><img class="c" src="${img("chat-phone")}">
  <small>React · TypeScript · Supabase · LLM tool use</small>`);
  await page.waitForTimeout(500);
  await shot("cover");
}

if (publicOnly) {
  await open("/");
  await shot("landing");
  await open("/b/barberia-don-pepe");
  await page.getByRole("button", { name: /Corte clásico/ }).click();
  await page.waitForTimeout(1000);
  await page
    .getByRole("button", { name: /Carlos/ })
    .first()
    .click();
  await page.waitForTimeout(1500);
  const tomorrow = new Date(Date.now() + 86_400_000).toLocaleDateString("en-US", {
    weekday: "short",
    timeZone: "America/La_Paz",
  });
  await page
    .getByRole("option", { name: new RegExp(tomorrow, "i") })
    .first()
    .click();
  await page.waitForTimeout(3000);
  await shot("public-booking");
} else {
  await open("/app");
  if (new URL(page.url()).pathname === "/login") {
    await page.locator("input[type=email]").fill("owner@donpepe.demo");
    await page.locator("input[type=password]").focus();
    await page.bringToFront();
    console.log("Sign in as owner@donpepe.demo in the Chrome window (20 minutes)...");
    await page.waitForURL((url) => url.pathname.startsWith("/app"), { timeout: 1_200_000 });
  }
  console.log("Signed in. Do not touch the window, it closes by itself.");

  // A fresh simulated customer books in English.
  await open("/app/simulator");
  await page.getByRole("button", { name: /new customer/i }).click();
  const input = page.locator("form input").last();
  for (const text of [
    "Hi DONPEPE! Do you take cards? I'd like a classic haircut tomorrow afternoon",
    "The first time works. My name is Alex Morgan, any barber is fine",
    "Yes, please confirm it",
  ]) {
    await input.fill(text);
    await input.press("Enter");
    await page.waitForTimeout(1500);
    await page.waitForFunction(
      () => !document.querySelector("form:last-of-type input")?.disabled,
      null,
      {
        timeout: 60_000,
      },
    );
    await page.waitForTimeout(2500);
    const chat = await page.locator(".border-neutral-900").first().innerText();
    if (/Disculpa, tuve|Sorry, I had a problem/.test(chat)) {
      await context.close();
      throw new Error("The bot was not available: run the script again in a few minutes.");
    }
  }
  await page
    .locator(".border-neutral-900 .overflow-y-auto")
    .evaluate((el) => (el.scrollTop = el.scrollHeight));
  await shot("whatsapp-agent");
  await page
    .locator(".border-neutral-900")
    .first()
    .screenshot({ path: `${OUT}/chat-phone.png` });

  await open("/app");
  await shot("dashboard");
  await open("/app/calendar");
  const calendar = page.getByRole("button", { name: /^calendar$/i });
  if (await calendar.count()) await calendar.first().click();
  await page.waitForTimeout(2000);
  await shot("calendar");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => localStorage.setItem("bf-agenda-view", "list"));
  await open("/app/calendar");
  await shot("mobile-agenda");
  await cover();
}
await context.close();
console.log("Done.");
