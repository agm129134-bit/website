/**
 * Web Library 圖書館風格設計稿 — 共用假資料與核心工具模組
 * 說明：
 * 1. 全離線運作：內建 12 筆真實感繁體中文書籤，涵蓋 6 大分類（動畫、一般網頁、影片、漫畫/小說、資源/其他、筆記）。
 * 2. 封面採用純離線內嵌 SVG Data URI（7 筆有精緻設計封面、5 筆無封面），不連任何外部圖床或 CDN。
 * 3. 統計口徑完全對齊正式站 js/app.js：
 *    - 開源與一般網頁 = web + note
 *    - 影片與影音串流 = video
 *    - 動畫、漫畫與資源 = anime + manga + other
 */
(function (global) {
  "use strict";

  // 將簡易幾何與排版構成的 SVG 轉為離線可用的 Data URI，確保無網路環境與截圖時 100% 穩定顯示
  function makeSvgCover(opts) {
    const {
      bg1,
      bg2,
      accent,
      ink = "#F8F5EE",
      motif = "arch",
      kicker = "",
      title = "",
      sub = "",
    } = opts;

    let art = "";
    if (motif === "arch") {
      art = `
        <path d="M90 250 V125 A90 90 0 0 1 270 125 V250 Z" fill="none" stroke="${accent}" stroke-width="2.5" opacity="0.85"/>
        <path d="M112 250 V132 A68 68 0 0 1 248 132 V250 Z" fill="${accent}" opacity="0.16"/>
        <circle cx="180" cy="112" r="26" fill="${accent}" opacity="0.9"/>
        <circle cx="192" cy="106" r="22" fill="${bg2}"/>
        <line x1="60" y1="220" x2="300" y2="220" stroke="${ink}" stroke-width="1" opacity="0.35"/>`;
    } else if (motif === "pot") {
      art = `
        <circle cx="180" cy="130" r="68" fill="${accent}" opacity="0.22"/>
        <rect x="116" y="136" width="128" height="66" rx="26" fill="none" stroke="${accent}" stroke-width="3"/>
        <path d="M135 120 Q150 92 165 112 T195 104 T225 118" fill="none" stroke="${ink}" stroke-width="2.5" opacity="0.75"/>
        <circle cx="146" cy="164" r="7" fill="${accent}"/>
        <circle cx="180" cy="172" r="9" fill="${ink}" opacity="0.8"/>
        <circle cx="212" cy="162" r="6" fill="${accent}"/>`;
    } else if (motif === "wave") {
      art = `
        <path d="M24 195 C88 120, 145 230, 212 140 C252 86, 298 118, 336 74" fill="none" stroke="${accent}" stroke-width="4"/>
        <path d="M24 218 C96 152, 160 248, 224 166 C268 112, 304 148, 336 112" fill="none" stroke="${ink}" stroke-width="1.5" opacity="0.45"/>
        <circle cx="114" cy="170" r="8" fill="${accent}"/>
        <circle cx="212" cy="140" r="10" fill="${ink}"/>
        <circle cx="294" cy="103" r="7" fill="${accent}"/>`;
    } else if (motif === "grid") {
      art = `
        <rect x="44" y="48" width="124" height="164" fill="none" stroke="${ink}" stroke-width="1.5" opacity="0.35"/>
        <rect x="64" y="68" width="84" height="106" fill="${accent}" opacity="0.88"/>
        <line x1="194" y1="74" x2="312" y2="74" stroke="${ink}" stroke-width="2" opacity="0.85"/>
        <line x1="194" y1="96" x2="290" y2="96" stroke="${ink}" stroke-width="1.2" opacity="0.5"/>
        <line x1="194" y1="114" x2="306" y2="114" stroke="${ink}" stroke-width="1.2" opacity="0.5"/>
        <line x1="194" y1="132" x2="274" y2="132" stroke="${ink}" stroke-width="1.2" opacity="0.5"/>
        <rect x="194" y="164" width="64" height="48" fill="none" stroke="${accent}" stroke-width="2"/>`;
    } else if (motif === "signal") {
      art = `
        <circle cx="180" cy="126" r="24" fill="${accent}"/>
        <polygon points="173,115 194,126 173,137" fill="${bg1}"/>
        <circle cx="180" cy="126" r="52" fill="none" stroke="${accent}" stroke-width="1.8" stroke-dasharray="6 6" opacity="0.85"/>
        <circle cx="180" cy="126" r="82" fill="none" stroke="${ink}" stroke-width="1.2" opacity="0.35"/>
        <rect x="48" y="198" width="264" height="6" rx="3" fill="${ink}" opacity="0.22"/>
        <rect x="48" y="198" width="168" height="6" rx="3" fill="${accent}"/>`;
    } else if (motif === "diary") {
      art = `
        <rect x="68" y="42" width="112" height="168" rx="4" fill="${ink}" opacity="0.12" stroke="${ink}" stroke-width="1.4"/>
        <rect x="180" y="42" width="112" height="168" rx="4" fill="${accent}" opacity="0.24" stroke="${accent}" stroke-width="1.6"/>
        <line x1="90" y1="84" x2="158" y2="84" stroke="${ink}" stroke-width="1.4" opacity="0.65"/>
        <line x1="90" y1="106" x2="152" y2="106" stroke="${ink}" stroke-width="1.4" opacity="0.45"/>
        <line x1="90" y1="128" x2="146" y2="128" stroke="${ink}" stroke-width="1.4" opacity="0.45"/>
        <circle cx="236" cy="118" r="28" fill="${accent}" opacity="0.85"/>`;
    } else if (motif === "type") {
      art = `
        <line x1="36" y1="68" x2="324" y2="68" stroke="${ink}" stroke-width="1" opacity="0.28"/>
        <line x1="36" y1="186" x2="324" y2="186" stroke="${ink}" stroke-width="1" opacity="0.28"/>
        <line x1="180" y1="36" x2="180" y2="218" stroke="${accent}" stroke-width="1" stroke-dasharray="4 4" opacity="0.6"/>
        <text x="180" y="160" text-anchor="middle" font-family="Noto Serif TC, PMingLiU, Georgia, serif" font-size="108" font-weight="700" fill="${ink}" opacity="0.92">永</text>
        <rect x="114" y="68" width="132" height="118" fill="none" stroke="${accent}" stroke-width="1.8" opacity="0.8"/>`;
    }

    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 250" width="360" height="250">
      <defs>
        <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="${bg1}"/>
          <stop offset="100%" stop-color="${bg2}"/>
        </linearGradient>
      </defs>
      <rect width="360" height="250" fill="url(#g)"/>
      ${art}
      <text x="24" y="30" font-family="ui-monospace, Consolas, monospace" font-size="11" letter-spacing="2" fill="${accent}">${kicker}</text>
      <text x="24" y="236" font-family="Noto Serif TC, PMingLiU, Georgia, serif" font-size="13" fill="${ink}" opacity="0.92">${title}</text>
      <text x="336" y="236" text-anchor="end" font-family="ui-monospace, Consolas, monospace" font-size="10" fill="${ink}" opacity="0.6">${sub}</text>
    </svg>`;

    return "data:image/svg+xml;charset=UTF-8," + encodeURIComponent(svg);
  }

  const CATEGORY_META = {
    all: {
      key: "all",
      label: "全部收藏",
      shortLabel: "全部",
      dewey: "000–999",
      accentLight: "#2C241E",
      accentDark: "#E6D5BC",
    },
    anime: {
      key: "anime",
      label: "動畫",
      shortLabel: "動畫",
      dewey: "791.4",
      accentLight: "#B83A2D",
      accentDark: "#EC6E60",
    },
    web: {
      key: "web",
      label: "一般網頁",
      shortLabel: "一般網頁",
      dewey: "004.6",
      accentLight: "#1F4E79",
      accentDark: "#6AA4DE",
    },
    video: {
      key: "video",
      label: "影片",
      shortLabel: "影片",
      dewey: "791.8",
      accentLight: "#B36A14",
      accentDark: "#E5A54B",
    },
    manga: {
      key: "manga",
      label: "漫畫/小說",
      shortLabel: "漫畫/小說",
      dewey: "808.8",
      accentLight: "#5D3F8A",
      accentDark: "#A789DB",
    },
    other: {
      key: "other",
      label: "資源/其他",
      shortLabel: "資源/其他",
      dewey: "025.4",
      accentLight: "#21694B",
      accentDark: "#58BA8E",
    },
    note: {
      key: "note",
      label: "筆記",
      shortLabel: "筆記",
      dewey: "091.0",
      accentLight: "#875334",
      accentDark: "#D4956A",
    },
  };

  const CATEGORY_ORDER = ["all", "anime", "web", "video", "manga", "other", "note"];

  // 12 筆真實感繁體中文假書籤（6 類皆有分佈，7 筆有封面、5 筆無封面）
  const MOCK_BOOKMARKS = [
    {
      id: "bm-01",
      title: "葬送的芙莉蓮 — 巴哈姆特動畫瘋全集典藏",
      domain: "ani.gamer.com.tw",
      url: "https://ani.gamer.com.tw/animeVideo.php?sn=35128",
      category: "anime",
      tags: ["奇幻", "新番", "已在看"],
      clicks: 128,
      pinned: true,
      createdAt: "2026-12-08T21:15:00+08:00",
      callNo: "791.4 / F89",
      pages: 340,
      spineTone: "#2D4F4A",
      spineText: "#F2E9D8",
      desc: "勇者一行人討伐魔王之後的漫長旅途。配樂、鏡頭留白與時間流動的細膩敘事，值得反覆重看第 1、10 與 28 話。",
      cover: makeSvgCover({
        bg1: "#1D3633",
        bg2: "#0E1C1B",
        accent: "#D9B46C",
        motif: "arch",
        kicker: "ANIME · 791.4",
        title: "葬送的芙莉蓮",
        sub: "EP 01–28",
      }),
    },
    {
      id: "bm-02",
      title: "MDN Web Docs — CSS Grid 與 Subgrid 完整版面手冊",
      domain: "developer.mozilla.org",
      url: "https://developer.mozilla.org/zh-TW/docs/Web/CSS/CSS_grid_layout",
      category: "web",
      tags: ["前端", "CSS", "參考文件"],
      clicks: 96,
      pinned: true,
      createdAt: "2026-12-07T14:20:00+08:00",
      callNo: "004.6 / M36",
      pages: 420,
      spineTone: "#1E3F5E",
      spineText: "#F4F1EA",
      desc: "最常翻查的版面規格手冊，收錄 minmax、auto-fit、子格線對齊與響應式容器查詢範例，開發設計稿必備案頭書。",
      cover: "",
    },
    {
      id: "bm-03",
      title: "思源宋體 Source Han Serif — 開源繁體漢字字型計畫",
      domain: "github.com",
      url: "https://github.com/adobe-fonts/source-han-serif",
      category: "other",
      tags: ["字型", "開源", "設計"],
      clicks: 112,
      pinned: false,
      createdAt: "2026-12-06T18:40:00+08:00",
      callNo: "025.4 / S68",
      pages: 290,
      spineTone: "#265943",
      spineText: "#F5F0E4",
      desc: "Adobe 與 Google 合作開發的泛中日韓開源明體字族，提供七種字重，適合書籍排版、文學長文與圖書館介面標題。",
      cover: makeSvgCover({
        bg1: "#1F3B2E",
        bg2: "#101E18",
        accent: "#C9A25B",
        motif: "type",
        kicker: "TYPOGRAPHY · 025.4",
        title: "思源宋體漢字典藏",
        sub: "OTF / WOFF2",
      }),
    },
    {
      id: "bm-04",
      title: "【設計深度解析】日本書籍裝幀師如何運用紙張肌理與留白",
      domain: "youtube.com",
      url: "https://www.youtube.com/watch?v=book-binding-craft",
      category: "video",
      tags: ["設計", "裝幀", "長片"],
      clicks: 84,
      pinned: false,
      createdAt: "2026-12-05T22:10:00+08:00",
      callNo: "791.8 / K42",
      pages: 210,
      spineTone: "#8D521B",
      spineText: "#FDF7EC",
      desc: "拆解實體書的書脊比例、扉頁節奏與手工棉紙觸感，對將數位介面轉譯為「有溫度的閱覽體驗」極有啟發。",
      cover: makeSvgCover({
        bg1: "#452815",
        bg2: "#20120A",
        accent: "#E39F4B",
        motif: "grid",
        kicker: "VIDEO · 42:18",
        title: "書籍裝幀與留白課",
        sub: "HD 1080P",
      }),
    },
    {
      id: "bm-05",
      title: "異國日記 — 山下知子全十一卷閱讀書單與章節摘錄",
      domain: "mangadex.org",
      url: "https://mangadex.org/title/ikoku-nikki",
      category: "manga",
      tags: ["日常", "治癒", "已讀過"],
      clicks: 89,
      pinned: false,
      createdAt: "2026-12-04T19:05:00+08:00",
      callNo: "808.8 / Y28",
      pages: 310,
      spineTone: "#523B72",
      spineText: "#F7F2FA",
      desc: "內向小說家槙生與十五歲外甥女朝的同居生活。以極為克制且誠實的台詞描寫孤獨、悲傷與彼此保留邊界的溫柔。",
      cover: makeSvgCover({
        bg1: "#312346",
        bg2: "#181024",
        accent: "#D3A4D9",
        motif: "diary",
        kicker: "MANGA · VOL 1–11",
        title: "異國日記全卷摘錄",
        sub: "已完成",
      }),
    },
    {
      id: "bm-06",
      title: "GSAP 3.12 動畫時間軸與 ScrollTrigger 互動速查",
      domain: "gsap.com",
      url: "https://gsap.com/docs/v3/GSAP/Timeline/",
      category: "web",
      tags: ["前端", "動畫", "開源"],
      clicks: 71,
      pinned: false,
      createdAt: "2026-12-03T11:30:00+08:00",
      callNo: "004.6 / G72",
      pages: 260,
      spineTone: "#2B4C6F",
      spineText: "#F2F5F8",
      desc: "整理 Timeline 標籤對齊、彈性緩動曲線、Flip 狀態過渡與 matchMedia 減少動態效果（reduced-motion）最佳實踐。",
      cover: makeSvgCover({
        bg1: "#182D42",
        bg2: "#0B1622",
        accent: "#6BB7E0",
        motif: "wave",
        kicker: "WEB DOCS · GSAP 3",
        title: "動態節奏與時間軸",
        sub: "LOCAL VENDOR",
      }),
    },
    {
      id: "bm-07",
      title: "迷宮飯 — Bangumi 番組計畫條目與分集製作考據",
      domain: "bgm.tv",
      url: "https://bgm.tv/subject/395499",
      category: "anime",
      tags: ["美食", "奇幻", "已看過"],
      clicks: 63,
      pinned: false,
      createdAt: "2026-12-02T23:00:00+08:00",
      callNo: "791.4 / D91",
      pages: 280,
      spineTone: "#8E3128",
      spineText: "#FAF1E6",
      desc: "Trigger 改編九井諒子原作。魔物生態鏈設定嚴謹得像百科全書，每集料理作畫與角色表情細節都讓人欲罷不能。",
      cover: makeSvgCover({
        bg1: "#52211C",
        bg2: "#260E0C",
        accent: "#E3A658",
        motif: "pot",
        kicker: "BANGUMI · 8.6",
        title: "迷宮飯生態與料理",
        sub: "24 話完結",
      }),
    },
    {
      id: "bm-08",
      title: "【Alt+N 筆記】期末專題版面結構重構與圖書館色票備忘",
      domain: "local.note",
      url: "#note-library-redesign",
      category: "note",
      tags: ["筆記", "設計", "前端"],
      clicks: 47,
      pinned: true,
      createdAt: "2026-12-09T09:45:00+08:00",
      callNo: "091.0 / N08",
      pages: 150,
      spineTone: "#7A4C30",
      spineText: "#FCF6EC",
      desc: "重點提醒：只換顏色與襯線字不夠，要從「閱讀行為」重新定義資訊層級——書脊抽閱、疊紙掀頁、目錄抽屜三條路線各自獨立驗證。",
      cover: "",
    },
    {
      id: "bm-09",
      title: "從零打造低延遲影音串流與彈幕同步架構實戰",
      domain: "bilibili.com",
      url: "https://www.bilibili.com/video/BV1webLibraryDemo",
      category: "video",
      tags: ["影音", "前端", "技術"],
      clicks: 39,
      pinned: false,
      createdAt: "2026-11-29T16:50:00+08:00",
      callNo: "791.8 / S84",
      pages: 195,
      spineTone: "#7A5220",
      spineText: "#FAF4E8",
      desc: "涵蓋 HLS 切片快取、Canvas 彈幕渲染節流與時間軸尋址校準，適合拿來對照優化本站 ACG 動漫劇院播放器。",
      cover: makeSvgCover({
        bg1: "#332615",
        bg2: "#171109",
        accent: "#E09A43",
        motif: "signal",
        kicker: "STREAMING · 58:04",
        title: "低延遲串流與彈幕",
        sub: "TECH TALK",
      }),
    },
    {
      id: "bm-10",
      title: "成為小說家吧：王立古書修復室的司書日誌（連載中）",
      domain: "syosetu.com",
      url: "https://ncode.syosetu.com/n8821lib/",
      category: "manga",
      tags: ["輕小說", "奇幻", "在讀"],
      clicks: 31,
      pinned: false,
      createdAt: "2026-11-26T20:12:00+08:00",
      callNo: "808.8 / R45",
      pages: 380,
      spineTone: "#45335E",
      spineText: "#F2ECF7",
      desc: "描寫古書修復師透過修補破損書頁、辨識浮水印與蟲蛀痕跡，一步步拼湊百年歷史謎團的慢節奏奇幻小說。",
      cover: "",
    },
    {
      id: "bm-11",
      title: "台灣百年歷史地圖與公共領域古籍掃描開放典藏",
      domain: "drive.google.com",
      url: "https://drive.google.com/drive/folders/tw-public-archive",
      category: "other",
      tags: ["典藏", "研究", "開源"],
      clicks: 24,
      pinned: false,
      createdAt: "2026-11-22T10:05:00+08:00",
      callNo: "025.4 / T92",
      pages: 230,
      spineTone: "#2F5B48",
      spineText: "#F3EFE6",
      desc: "收錄日治時期以降測繪地形圖與地方誌掃描影像，高解析度素材適合用於專題背景研究與歷史排版參考。",
      cover: "",
    },
    {
      id: "bm-12",
      title: "Awesome Minimal Web Architecture — 無框架原生介面案例庫",
      domain: "github.com",
      url: "https://github.com/topics/editorial-web-design",
      category: "web",
      tags: ["開源", "設計", "參考文件"],
      clicks: 58,
      pinned: false,
      createdAt: "2026-11-18T15:30:00+08:00",
      callNo: "004.6 / A95",
      pages: 240,
      spineTone: "#23425E",
      spineText: "#F3EFE6",
      desc: "精選以原生 HTML/CSS 打造的出版感、檔案館感與工作室級作品集網站，附排版比例與互動節奏筆記。",
      cover: "",
    },
  ];

  // 計算三張統計數字（與正式站 js/app.js updateStats 完全一致）
  function computeStats(bookmarks) {
    const counts = {
      all: bookmarks.length,
      anime: 0,
      web: 0,
      video: 0,
      manga: 0,
      other: 0,
      note: 0,
    };
    bookmarks.forEach((b) => {
      if (counts[b.category] !== undefined) counts[b.category] += 1;
    });
    return {
      counts,
      statWeb: counts.web + counts.note, // 開源與一般網頁
      statVideo: counts.video, // 影片與影音串流
      statRes: counts.anime + counts.manga + counts.other, // 動畫、漫畫與資源
      totalClicks: bookmarks.reduce((sum, b) => sum + (Number(b.clicks) || 0), 0),
    };
  }

  // 收集全部不重複標籤（依出現次數由多到少排序）
  function collectTags(bookmarks) {
    const map = new Map();
    bookmarks.forEach((b) => {
      (b.tags || []).forEach((t) => {
        const key = String(t).trim();
        if (!key) return;
        map.set(key, (map.get(key) || 0) + 1);
      });
    });
    return Array.from(map.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "zh-Hant"))
      .map(([tag, count]) => ({ tag, count }));
  }

  // 篩選與排序（對齊正式站 5 種排序）
  function filterAndSort(bookmarks, state) {
    let list = bookmarks.slice();

    if (state.category && state.category !== "all") {
      list = list.filter((b) => b.category === state.category);
    }

    if (state.tag && state.tag !== "all") {
      list = list.filter(
        (b) => Array.isArray(b.tags) && b.tags.includes(state.tag)
      );
    }

    const q = (state.query || "").trim().toLowerCase();
    if (q) {
      list = list.filter((b) => {
        const inTitle = (b.title || "").toLowerCase().includes(q);
        const inDomain = (b.domain || "").toLowerCase().includes(q);
        const inDesc = (b.desc || "").toLowerCase().includes(q);
        const inCallNo = (b.callNo || "").toLowerCase().includes(q);
        const inTags = (b.tags || []).some((t) => t.toLowerCase().includes(q));
        return inTitle || inDomain || inDesc || inCallNo || inTags;
      });
    }

    switch (state.sort) {
      case "clicks":
        list.sort((a, b) => (b.clicks || 0) - (a.clicks || 0));
        break;
      case "title":
        list.sort((a, b) => a.title.localeCompare(b.title, "zh-Hant"));
        break;
      case "pinned":
        list.sort(
          (a, b) =>
            (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0) ||
            new Date(b.createdAt) - new Date(a.createdAt)
        );
        break;
      case "time-asc":
        list.sort((a, b) => new Date(a.createdAt) - new Date(b.createdAt));
        break;
      case "newest":
      default:
        list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
        break;
    }

    // 最新收藏與置頂優先維持置頂在前；人氣、標題、舊到新則依排序條件直覺呈現
    if (state.sort === "newest" || state.sort === "pinned") {
      list.sort((a, b) => (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0));
    }

    return list;
  }

  function escapeHtml(str) {
    if (str == null) return "";
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function formatDate(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}.${m}.${day}`;
  }

  function prefersReducedMotion() {
    return (
      typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }

  global.WL_MOCK = {
    BOOKMARKS: MOCK_BOOKMARKS,
    CATEGORY_META,
    CATEGORY_ORDER,
    computeStats,
    collectTags,
    filterAndSort,
    escapeHtml,
    formatDate,
    prefersReducedMotion,
  };
})(window);
