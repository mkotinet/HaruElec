/**
 * HaruElec v4.0 - Ego-Browser (Ego Lite v2.2.1) Domestic Question & DOM Snapshot Collector
 *
 * Run via:
 *   ego-browser nodejs < scripts/collectors/ego_snapshot_collector.mjs
 *
 * Strictly complies with AGENTS.md Rule 21 & ego-browser skill v2.2.1:
 * - Isolated taskSpace("haruelec-collector")
 * - Never bypasses login/CAPTCHA/2FA; immediately calls await task.handOff()
 * - Captures clipped DOM screenshots via Page.captureScreenshot when images/diagrams exist
 * - Ends in a separate invocation with await task.finish({ keep: [] })
 */

const fs = await import("node:fs/promises");
const path = await import("node:path");

const TARGET_URL = "https://www.comcbt.com/xe/kt";
const OUT_DIR = "/Users/kotinet/Documents/HaruElec/data/staging";
const SNAPSHOT_DIR = "/Users/kotinet/Documents/HaruElec/public/snapshots/cbt_web";
const FINISH_ONLY = false; // Set true in cleanup round to close TaskSpace cleanly

const task = await taskSpace("haruelec-collector");

if (FINISH_ONLY) {
  await task.finish({ keep: [] });
  console.log(JSON.stringify({ status: "FINISHED", spaceId: task.spaceId }));
} else {
  await fs.mkdir(OUT_DIR, { recursive: true });
  await fs.mkdir(SNAPSHOT_DIR, { recursive: true });

  const page = (await task.pages())[0] ?? task.page("p1");
  await page.goto(TARGET_URL, { waitUntil: "domcontentloaded", timeout: 30_000 });

  // 1. Check for Login / CAPTCHA / Bot Challenge Gate (Never bypass)
  const gateCheck = await page.evaluate(() => {
    const html = document.documentElement?.innerHTML || "";
    const hasCaptcha = Boolean(
      document.querySelector('iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[src*="turnstile"], .g-recaptcha, .h-captcha') ||
      /자동입력\s*방지|보안문자|로봇이\s*아닙니다/i.test(document.body?.innerText || "")
    );
    const hasLoginWall = Boolean(
      document.querySelector('input[type="password"]') &&
      !/검색|게시판/i.test(document.title || "")
    );
    return {
      title: document.title,
      url: location.href,
      hasCaptcha,
      hasLoginWall,
      textLen: (document.body?.innerText || "").length
    };
  });

  if (gateCheck.hasCaptcha || gateCheck.hasLoginWall) {
    await task.handOff();
    console.log(JSON.stringify({
      status: "HANDOFF_REQUIRED",
      spaceId: task.spaceId,
      reason: gateCheck.hasCaptcha ? "CAPTCHA_DETECTED" : "LOGIN_REQUIRED",
      url: gateCheck.url
    }));
  } else {
    // 2. Extract domestic electrical exam links & visible question blocks with images/SVG/tables
    const extracted = await page.evaluate(() => {
      const links = [...document.querySelectorAll("a[href]")]
        .map(a => ({ text: (a.textContent || "").trim(), href: a.href }))
        .filter(item => /전기기사/i.test(item.text) && item.href.startsWith("http"))
        .slice(0, 30);

      const blocks = [...document.querySelectorAll("article, .xe_content, .question-block, .read_body")]
        .slice(0, 10)
        .map((el, idx) => {
          const rect = el.getBoundingClientRect();
          const hasVisual = Boolean(el.querySelector("img, svg, canvas, table"));
          return {
            index: idx,
            text: (el.innerText || "").trim().slice(0, 1200),
            hasVisual,
            clip: hasVisual && rect.width > 40 && rect.height > 40
              ? {
                  x: Math.max(0, Math.floor(rect.left + window.scrollX)),
                  y: Math.max(0, Math.floor(rect.top + window.scrollY)),
                  width: Math.min(1200, Math.ceil(rect.width)),
                  height: Math.min(1600, Math.ceil(rect.height)),
                  scale: 2
                }
              : null
          };
        });

      return { links, blocks };
    });

    const capturedSnapshots = [];
    for (const blk of extracted.blocks) {
      if (!blk.clip) continue;
      const shot = await page.cdp("Page.captureScreenshot", {
        format: "webp",
        quality: 88,
        clip: blk.clip,
        fromSurface: true
      });
      if (shot && shot.data) {
        const fname = `ego_block_${Date.now()}_${blk.index}.webp`;
        const absPath = path.join(SNAPSHOT_DIR, fname);
        await fs.writeFile(absPath, Buffer.from(shot.data, "base64"));
        capturedSnapshots.push({
          index: blk.index,
          url: `/snapshots/cbt_web/${fname}`,
          textPreview: blk.text.slice(0, 160)
        });
      }
    }

    const outPath = path.join(OUT_DIR, "ego_discovery.json");
    await fs.writeFile(outPath, JSON.stringify({
      collectedAt: new Date().toISOString(),
      sourceUrl: gateCheck.url,
      linksFound: extracted.links,
      capturedSnapshots
    }, null, 2), "utf8");

    console.log(JSON.stringify({
      status: "COLLECTED",
      spaceId: task.spaceId,
      linksCount: extracted.links.length,
      snapshotsCount: capturedSnapshots.length,
      outPath
    }));
  }
}
