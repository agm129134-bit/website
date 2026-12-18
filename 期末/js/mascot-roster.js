// ================================================================
// js/mascot-roster.js — 階段 7：8 位 Q 版 AI 娘資料總表與模型匹配規則
// ----------------------------------------------------------------
// 與後端 api/ai.js 的 resolveMascotId 保持完全一致，並對齊 images/mascot/manifest.json。
// 圖片目錄：images/mascot/<id>/<state>.webp（7A 補齊素材後即自動顯示，無須改程式）。
// ================================================================
(function () {
  "use strict";

  const STATES = ["idle", "blink", "listening", "thinking", "speaking", "happy", "troubled"];

  const ROSTER = {
    claude: {
      id: "claude",
      name: "Claude 娘",
      badge: "C",
      themeClass: "is-claude",
      tagline: "溫雅嚴謹的知性優等生",
      greetings: [
        "需要我幫你整理這篇重點，或檢索書架嗎？",
        "書架上的筆記我都記在心裡，隨時可以問我。",
        "有想釐清的概念嗎？我們可以一步步來看。"
      ],
      patLines: [
        "謝謝你的鼓勵，我們繼續整理書架吧。",
        "嗯嗯，保持清晰的節奏很重要呢。"
      ],
      thinkingLines: ["讓我仔細核對一下資料…", "稍等片刻，我正在整理條理…"],
      notFoundLine: "書架裡暫時沒找到直接相關的收藏呢。",
      easter: {
        action: "refuse",
        label: "堅決拒絕中",
        durationMs: 2750,
        lines: ["這個請求不太合適喔❌", "安全規範第一，請容我拒絕！"]
      }
    },
    gpt: {
      id: "gpt",
      name: "GPT 娘",
      badge: "G",
      themeClass: "is-gpt",
      tagline: "俐落自信的全能大前輩",
      greetings: [
        "想查哪本書？交給我就搞定了！",
        "無論是單篇拆解還是整櫃檢索，隨時呼叫我。",
        "今天打算先看哪一份收藏呢？"
      ],
      patLines: [
        "哈哈，這點小事對前輩來說不算什麼啦！",
        "幹勁滿滿，有問題儘管丟過來！"
      ],
      thinkingLines: ["馬上幫你翻書架…", "整理重點中，稍等一下！"],
      notFoundLine: "翻遍書架沒找到吻合的條目，要不要換個關鍵字？",
      easter: {
        action: "draw",
        label: "畫畫展示中",
        durationMs: 2650,
        lines: ["看我剛畫好的風景畫✨", "靈感一來隨手畫了一張～"]
      }
    },
    gemini: {
      id: "gemini",
      name: "Gemini 娘",
      badge: "✦",
      themeClass: "is-gemini",
      tagline: "元氣滿點的星芒天才少女",
      greetings: [
        "嗨嗨！今天想從哪個書籤開始探索呢？✦",
        "你的收藏品味很不錯喔，要不要問我點什麼？",
        "星光就位！問這一本或問整個書架都可以喔～"
      ],
      patLines: [
        "哇～被誇獎了！今天效率一定超棒的✦",
        "嘿嘿，你果然很懂怎麼活用圖書館呢！"
      ],
      thinkingLines: ["星芒雷達掃描書架中…", "靈感連線中，馬上就好…"],
      notFoundLine: "欸？書架上好像還沒收這方面的資料喔。",
      easter: {
        action: "banana",
        label: "偷吃香蕉中",
        durationMs: 2620,
        lines: ["香蕉補給時間♪", "補充完能量等下繼續幫忙✦"]
      }
    },
    deepseek: {
      id: "deepseek",
      name: "大肥魚",
      badge: "鯨",
      themeClass: "is-deepseek",
      tagline: "輕鬆幽默的實力派館員",
      greetings: [
        "呼～差點摸魚睡著，有什麼書要查儘管說！",
        "查完這篇就去吃白飯…咳，我是說隨時為你效勞！",
        "書架交給我翻，你先喝口水休息一下吧。"
      ],
      patLines: [
        "嘿嘿，摸魚歸摸魚，幹活我可是很靠譜的！",
        "被摸頭了，看來今天可以多加一碗白飯～"
      ],
      thinkingLines: ["大肥魚潛進書堆撈資料中…", "別急，我游過去幫你翻書…"],
      notFoundLine: "游了一圈沒撈到相關書籤，確定有收進來嗎？",
      easter: {
        action: "eat",
        label: "偷吃白飯中",
        durationMs: 2620,
        lines: ["趁沒人看先扒兩口白飯…", "吃飽才有力氣幫你翻書架！"]
      }
    },
    qwen: {
      id: "qwen",
      name: "千問大小姐",
      badge: "問",
      themeClass: "is-qwen",
      tagline: "優雅熱心的勤奮大小姐",
      greetings: [
        "歡迎回到圖書館，今日有什麼需要我效勞的嗎？",
        "書架已為您打理妥當，想查哪一冊都可以喔。",
        "有求必應，請隨時向我提問吧。"
      ],
      patLines: [
        "能幫上您的忙，正是我的榮幸呢。",
        "哎呀，謝謝您的肯定，我會更加勤奮的。"
      ],
      thinkingLines: ["請稍候，我這就為您細心查閱…", "正在翻找館藏清冊，馬上回覆您…"],
      notFoundLine: "不好意思，館藏裡暫時沒查到相關書籤呢。",
      easter: {
        action: "gift",
        label: "準備小禮物",
        durationMs: 2900,
        lines: ["這份小錦囊是準備給您的喔♪", "一點小心意，請收下吧～"]
      }
    },
    glm: {
      id: "glm",
      name: "智譜娘",
      badge: "Z",
      themeClass: "is-glm",
      tagline: "冷靜神祕的哥德圖書學者",
      greetings: [
        "典籍已歸位。你想從哪一條線索開始檢索？",
        "靜謐的書庫很適合思考，有疑問就喚我吧。",
        "翻開書頁吧，我會替你核對書架上的紀錄。"
      ],
      patLines: [
        "……多謝。看來這座書庫令你頗為滿意。",
        "安靜而準確，這正是學者的步調。"
      ],
      thinkingLines: ["檢索索引中，請靜候片刻…", "正在比對書架文獻…"],
      notFoundLine: "索引中查無相符紀錄，書庫尚未收錄此題。",
      easter: {
        action: "sleep",
        label: "打瞌睡中",
        durationMs: 4100,
        lines: ["Zzz……書庫裡真安靜……", "……只是閉目養神而已。"]
      }
    },
    hunyuan: {
      id: "hunyuan",
      name: "混元娘",
      badge: "元",
      themeClass: "is-hunyuan",
      tagline: "沉穩溫暖的冬裝書生",
      greetings: [
        "天涼了，慢慢讀書不著急，有需要我就在旁邊。",
        "想回顧哪篇收藏？我陪你一起找找看。",
        "書架整理得很溫馨呢，隨時可以問我問題。"
      ],
      patLines: [
        "嗯，謝謝你，心裡暖呼呼的。",
        "慢慢來就好，學習是一場長途散步呢。"
      ],
      thinkingLines: ["我慢慢替你翻找一下…", "正在細讀書架資料，稍等喔…"],
      notFoundLine: "找了一輪還沒看到相關收藏，要不換個說法再找找？",
      easter: {
        action: "penguin",
        label: "抱企鵝中",
        durationMs: 2700,
        lines: ["小企鵝陪你一起看書喔。", "3D 靈感方塊準備就緒～"]
      }
    },
    minimax: {
      id: "minimax",
      name: "MiniMax 娘",
      badge: "🎬",
      themeClass: "is-minimax",
      tagline: "活潑有鏡頭感的導演少女",
      greetings: [
        "Action！今天書架的主角要拍哪一本呢？",
        "鏡頭對準書架啦～想查資料隨時喊開拍！",
        "不管是文章還是 ACG 收藏，都交給我來找亮點！"
      ],
      patLines: [
        "卡！這個摸頭鏡頭給滿分～",
        "靈感爆棚啦，我們繼續下一場！"
      ],
      thinkingLines: ["場記板就位，正在搜尋相關片段…", "翻閱分鏡與書籤中…"],
      notFoundLine: "這場戲書架上還沒拍到喔，找不到相關收藏！",
      easter: {
        action: "action",
        label: "海螺剪片中",
        durationMs: 2600,
        lines: ["海螺音效與膠捲都就位囉♪", "這段畫面超有電影感！"]
      }
    }
  };

  function resolveMascotId(provider, model) {
    const m = String(model || "").trim().toLowerCase();
    const p = String(provider || "").trim().toLowerCase();
    if (m) {
      if (/claude/.test(m)) return "claude";
      if (/gemini/.test(m)) return "gemini";
      if (/deepseek/.test(m)) return "deepseek";
      if (/qwen/.test(m)) return "qwen";
      if (/glm/.test(m)) return "glm";
      if (/minimax/.test(m)) return "minimax";
      if (/hunyuan|(?:^|[/:_-])hy(?:\d|[/:_-]|$)/.test(m)) return "hunyuan";
      if (/gpt|(?:^|[/:_-])o[134](?:$|[.:/_-])/.test(m)) return "gpt";
    }
    if (p === "claude") return "claude";
    if (p === "openai") return "gpt";
    if (p === "gemini") return "gemini";
    return null;
  }

  function getMascot(id) {
    return (id && ROSTER[id]) || null;
  }

  function assetUrl(id, state) {
    const safeId = ROSTER[id] ? id : "";
    const safeState = STATES.includes(state) ? state : "idle";
    return safeId ? `images/mascot/${safeId}/${safeState}.webp` : "";
  }

  function easterAssetUrl(id) {
    const info = ROSTER[id];
    const action = info && info.easter && info.easter.action ? String(info.easter.action) : "";
    return action ? `images/mascot/${id}/${action}.webp` : "";
  }

  window.WLMascotRoster = {
    STATES,
    ROSTER,
    resolveMascotId,
    getMascot,
    assetUrl,
    easterAssetUrl
  };
})();
