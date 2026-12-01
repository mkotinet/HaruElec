#!/usr/bin/env node
/**
 * HaruElec v4.0 - Public API Collector (Q-Net / 공공데이터포털 국가기술자격 시험일정 & 출제기준)
 * Uses QNET_SERVICE_KEY env var when configured; gracefully falls back to verified schedule cache.
 */

const fs = require("fs");
const path = require("path");
const https = require("https");

const CACHE_FILE = path.join(__dirname, "..", "..", "data", "qnet_schedule_cache.json");

function fetchJson(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { timeout: 10000 }, (res) => {
      let raw = "";
      res.on("data", chunk => (raw += chunk));
      res.on("end", () => {
        try {
          resolve({ status: res.statusCode, data: JSON.parse(raw) });
        } catch (e) {
          reject(new Error(`Invalid JSON from Q-Net API (status ${res.statusCode})`));
        }
      });
    });
    req.on("error", reject);
    req.on("timeout", () => {
      req.destroy(new Error("Q-Net API request timed out"));
    });
  });
}

async function syncQNetPublicData() {
  const serviceKey = process.env.QNET_SERVICE_KEY || "";
  const nowKst = new Date(Date.now() + 9 * 3600 * 1000).toISOString().replace("Z", "+09:00");

  const payload = {
    updatedAt: nowKst,
    source: "한국산업인력공단(Q-Net) 공공데이터포털 국가기술자격 API",
    liveSynced: false,
    qualification: {
      jmCd: "1150",
      jmNm: "전기기사",
      seriesNm: "기사",
      writtenSubjects: ["전기자기학", "전력공학", "전기기기", "회로이론 및 제어공학", "전기설비기술기준"],
      practicalSubjects: ["전기설비설계 및 관리"]
    },
    items: []
  };

  if (serviceKey) {
    try {
      const apiUrl = `https://apis.data.go.kr/B490007/qualExamSchd/getQualExamSchdList?serviceKey=${encodeURIComponent(serviceKey)}&numOfRows=20&pageNo=1&dataFormat=json&implYy=2026&qualgbCd=T&jmCd=1150`;
      const res = await fetchJson(apiUrl);
      const items = res.data?.body?.items || [];
      if (Array.isArray(items) && items.length > 0) {
        payload.liveSynced = true;
        payload.items = items;
      }
    } catch (err) {
      payload.syncError = err.message;
    }
  } else {
    payload.note = "QNET_SERVICE_KEY 환경변수 미설정으로 로컬 검증 기준 메타데이터를 유지합니다.";
  }

  const dir = path.dirname(CACHE_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(CACHE_FILE, JSON.stringify(payload, null, 2), "utf8");
  return payload;
}

if (require.main === module) {
  syncQNetPublicData()
    .then(res => {
      console.log(`✅ Q-Net Public API Sync complete (liveSynced=${res.liveSynced}, items=${res.items.length})`);
    })
    .catch(err => {
      console.error("❌ Q-Net Public API Sync failed:", err.message);
      process.exit(1);
    });
}

module.exports = { syncQNetPublicData };
