// 【總說明】api/docker.js：讓網頁上的「Docker 管理」按鈕可以控制本專案的容器。
// server.js 把所有 /api/docker 開頭的請求交給這裡的 handleDockerRoute。
// 提供兩個 API：
//  - GET  /api/docker/status  查詢容器狀態（有沒有建立、是否運行中）
//  - POST /api/docker/action  執行 up / update / start / stop / restart / down
//  - GET  /api/docker/owner   讀取 .env 的 DOCKER_OWNER_USER（8095 的站長帳號）
//  - POST /api/docker/owner   設定／清除 DOCKER_OWNER_USER，容器已建立時接著 docker compose up -d 套用
//  - POST /api/docker/ollama  開關 8095 的本地 AI（.env 的 AI_PROVIDERS 加／減 ollama、DOCKER_OLLAMA_BASE_URL）
// 原理：用 Node 的 child_process.exec 在伺服器上執行 "docker compose ..." 指令，把輸出回傳給前端。
// 安全重點：action 只接受白名單裡的值（switch 比對），不會把使用者輸入直接拼進指令，避免命令注入。
/**
 * Docker 控制模組 - 提供前端一鍵部署、啟動、關閉、重啟與移除容器 API
 * 顯式指定 -p web-library 專案名稱，徹底杜絕 Windows 中文目錄名 (期末) 引發之 "project name must not be empty" 錯誤！
 * 支援容器環境感知 (In-Container Awareness)，優雅處理沙盒隔離與指令指引
 */
const { exec } = require('child_process');
const path = require('path');
const fs = require('fs');
const { getSessionUser } = require('./auth');

// 專案根目錄，docker compose 要在這裡執行才找得到 docker-compose.yml。
const ROOT_DIR = path.resolve(__dirname, '..');
// 所有 compose 指令的共同開頭。-p 明確指定專案名稱 web-library：
// 因為資料夾叫「期末」（中文），docker 自動推導專案名會失敗，所以手動指定。
const COMPOSE_BASE = 'docker compose -p web-library';
// /.dockerenv 這個檔案只有在 Docker 容器裡才存在，用它判斷「現在是不是跑在容器內」。
// 容器內沒辦法控制宿主機的 Docker，所以後面會改成回傳操作說明。
const IS_IN_CONTAINER = fs.existsSync('/.dockerenv');

// 誰可以查詢 / 操作容器（兩種模式擇一）：
//  1. 有設定 OWNER_USER：只有用該帳號登入的人（X-WL-Token 登入憑證）可以。
//  2. 沒設定 OWNER_USER：只接受「在本機、跑在容器外」的 node server.js（8090）收到的本機請求，
//     也就是坐在這台電腦前、直接開 http://localhost:8090 的人；任何遠端來源一律拒絕。
//     跑在容器內（8095）時本來就無法控制宿主機的 Docker，直接停用。
// 帳號名稱的清洗規則與 sync.js 的 sanitizeUsername 一致（只留英數、_、-、中文，轉小寫）。
const { cleanUsername, getOwnerUser } = require('./owner');
const OWNER_USER = getOwnerUser(); // 沒設（或設成 'default'）是空字串

const LOOPBACK_ADDRS = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const LOCAL_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

function sendJson(res, status, obj) {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(obj));
}

// isTrustedLocalRequest：判斷是不是「本機使用者自己在本站頁面上按的」請求。光看來源 IP 是 127.0.0.1 不夠：
//  - 經過反向代理 (nginx 等) 轉進來的外部請求，來源 IP 也會是本機 → 有代理標頭就拒絕。
//  - 使用者瀏覽的任何惡意網站都能叫瀏覽器對 localhost:8090 送請求 (CSRF) → 檢查 Origin / Sec-Fetch-Site 必須是同源。
//  - DNS rebinding（惡意網域解析成 127.0.0.1）→ Host 標頭必須是 localhost / 127.0.0.1 / [::1]。
function isTrustedLocalRequest(req) {
    if (IS_IN_CONTAINER) return false;
    if (!LOOPBACK_ADDRS.has(req.socket.remoteAddress)) return false;
    const h = req.headers;
    if (h['x-forwarded-for'] || h['x-forwarded-host'] || h['forwarded'] || h['x-real-ip']) return false;
    const host = String(h.host || '');
    let hostname;
    try { hostname = new URL(`http://${host}`).hostname; } catch { return false; }
    if (!LOCAL_HOSTNAMES.has(hostname)) return false;
    if (h.origin && h.origin !== `http://${host}`) return false;
    const site = h['sec-fetch-site'];
    if (site && site !== 'same-origin' && site !== 'none') return false;
    return true;
}

// requireDockerAccess：通過回傳 true；否則直接回 401（擁有者模式下沒帶 / 帶了無效的登入憑證）或 403 並回傳 false。
// 注意：停用時回 403 而不是 401，因為前端帶了有效 token 卻收到 401 會被當成「登入失效」踢回登入頁。
async function requireDockerAccess(req, res) {
    if (!OWNER_USER) {
        if (isTrustedLocalRequest(req)) return true;
        sendJson(res, 403, {
            success: false,
            code: 'DOCKER_DISABLED',
            message: IS_IN_CONTAINER
                ? '容器內無法管理 Docker，請在本機開啟 http://localhost:8090 操作'
                : 'Docker 管理只開放在本機直接開啟 http://localhost:8090 時使用'
        });
        return false;
    }
    const user = await getSessionUser(req);
    if (!user) {
        sendJson(res, 401, { success: false, code: 'UNAUTHORIZED', message: '請先以擁有者帳號登入' });
        return false;
    }
    if (user !== OWNER_USER) {
        sendJson(res, 403, { success: false, code: 'FORBIDDEN', message: '只有站台擁有者可以管理 Docker 容器' });
        return false;
    }
    return true;
}

// ===== 階段 5：Docker 選單「設定站長帳號」（8095 的 OWNER_USER） =====
// 只改專案根目錄 .env 的 DOCKER_OWNER_USER 那一行，其他設定（金鑰等）原封不動；docker-compose.yml 會把它映射成容器內的 OWNER_USER。
// 權限跟其他 Docker API 一樣（requireDockerAccess）。帳號名稱的清洗規則同上面的 OWNER_USER。
const ENV_PATH = path.join(ROOT_DIR, '.env');
const cleanOwner = cleanUsername;
const envKeyRe = (key) => new RegExp(`^[ \\t]*${key}[ \\t]*=.*$`, 'm');
const CLOUD_PROVIDERS = 'gemini,openai,claude,opencode-go'; // AI_PROVIDERS 留空時的預設（同 api/ai.js）
const DEFAULT_DOCKER_OLLAMA = 'http://host.docker.internal:11434';

function readEnvText() {
    try { return fs.readFileSync(ENV_PATH, 'utf8'); } catch { return ''; }
}

// 讀 .env 某個 key 的值（去前後引號）；沒有回空字串
function readEnvValue(key) {
    const m = readEnvText().match(envKeyRe(key));
    return m ? m[0].split('=').slice(1).join('=').trim().replace(/^(['"])(.*)\1$/, '$2') : '';
}

// 只改 .env 裡指定的幾行，其他行原封不動（保留原本的換行格式）；沒有的 key 加在檔尾
function writeEnvValues(pairs, comment) {
    let text = readEnvText();
    const eol = text.includes('\r\n') ? '\r\n' : '\n';
    const missing = [];
    for (const [key, value] of pairs) {
        const re = envKeyRe(key);
        if (re.test(text)) text = text.replace(re, () => `${key}=${value}`);
        else missing.push(`${key}=${value}`);
    }
    if (missing.length) {
        if (text && !text.endsWith('\n')) text += eol;
        text += `${eol}# ${comment}${eol}${missing.join(eol)}${eol}`;
    }
    // 先寫暫存檔再改名，寫到一半當掉也不會留下半個 .env
    const tmp = ENV_PATH + '.tmp';
    fs.writeFileSync(tmp, text, 'utf8');
    fs.renameSync(tmp, ENV_PATH);
}

const readDockerOwner = () => cleanOwner(readEnvValue('DOCKER_OWNER_USER'));

function readOllamaSetting() {
    const providers = readEnvValue('AI_PROVIDERS').split(',').map((p) => p.trim().toLowerCase()).filter(Boolean);
    const url = readEnvValue('DOCKER_OLLAMA_BASE_URL');
    return { enabled: providers.includes('ollama') && !!url, url };
}

// 宿主機上的 Ollama 有沒有在跑（看本機 127.0.0.1，埠號跟 .env 的 DOCKER_OLLAMA_BASE_URL 一樣，沒設才用 11434；1.5 秒逾時）；給選單提示用
function probeHostOllama() {
    let port = 11434;
    try { port = Number(new URL(readEnvValue('DOCKER_OLLAMA_BASE_URL') || DEFAULT_DOCKER_OLLAMA).port) || 11434; } catch (_) {}
    return new Promise((resolve) => {
        const r = require('http').get({ host: '127.0.0.1', port, path: '/api/version', timeout: 1500 }, (resp) => { resp.resume(); resolve(resp.statusCode === 200); });
        r.on('timeout', () => { r.destroy(); resolve(false); });
        r.on('error', () => resolve(false));
    });
}

// composeEnv()：執行 docker compose 時用的環境變數。
// server.js 啟動時用 process.loadEnvFile 把 .env 讀進 process.env，子程序會繼承這份「啟動當下」的值；
// 而 docker compose 的規則是「環境變數優先於 .env 檔」，所以之後改了 .env（設定站長、本地 AI 開關）再 up -d，
// 會被舊值蓋過、容器沒變。這裡把 .env 裡出現的變數從子程序環境拿掉，compose 就一定讀到 .env 最新的內容。
function composeEnv() {
    const env = { ...process.env };
    for (const line of readEnvText().split(/\r?\n/)) {
        const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/);
        if (m) delete env[m[1]];
    }
    return env;
}

// 讀小型 JSON 請求：共用 api/safe-fetch.js 的 readJsonBody（收原始位元組最後解碼）
const readSmallJson = (req) => require('./safe-fetch').readJsonBody(req, 4096);

// 改完 .env 後：容器已建立才 up -d 重建套用；還沒建立就等下次「一鍵部署」時自動帶入
function applyEnvChange(res, extra) {
    exec('docker ps -a --filter "name=web-library" --format "{{.Names}}"', { cwd: ROOT_DIR, timeout: 5000 }, (psErr, psOut) => {
        if (psErr || !String(psOut || '').trim()) {
            return sendJson(res, 200, { success: true, ...extra, applied: false, output: psErr ? 'Docker 沒有在執行，已存進 .env，下次部署時套用。' : '容器還沒建立，已存進 .env，部署時會自動套用。' });
        }
        const cmd = `${COMPOSE_BASE} up -d`;
        exec(cmd, { cwd: ROOT_DIR, env: composeEnv() }, (err, stdout, stderr) => {
            const output = [stdout, stderr].filter(Boolean).join('\n').trim();
            sendJson(res, 200, { success: !err, ...extra, applied: !err, command: cmd, output: output || (err ? err.message : '已重建容器'), error: err ? err.message : null });
        });
    });
}

// GET /api/docker/owner：回 8095 的站長與本地 AI 設定（給 Docker 選單顯示）
// POST /api/docker/owner { owner }：設定／清除站長
// POST /api/docker/ollama { enabled }：開關本地 AI（AI_PROVIDERS 加／減 ollama；開啟時位址沒設就填 host.docker.internal）
// POST /api/docker/ollama { port }：改 Ollama 埠號（改 DOCKER_OLLAMA_BASE_URL 的埠，容器已建立就重建套用）
async function handleOwnerRoute(req, res, pathname) {
    if (IS_IN_CONTAINER) {
        return sendJson(res, 403, { success: false, code: 'DOCKER_DISABLED', message: '容器內無法設定，請在本機開啟 http://localhost:8090 操作' });
    }
    if (req.method === 'GET') {
        return sendJson(res, 200, { success: true, owner: readDockerOwner(), ollama: { ...readOllamaSetting(), hostRunning: await probeHostOllama() } });
    }

    let data;
    try { data = await readSmallJson(req); } catch (err) { return sendJson(res, 400, { success: false, message: err.message }); }

    if (pathname === '/api/docker/ollama') {
        // { port }：只改 Ollama 的埠號（主機部分沿用目前設定，沒設就用 host.docker.internal），不動開關
        if (data.port !== undefined) {
            const port = Number(data.port);
            if (!Number.isInteger(port) || port < 1 || port > 65535) return sendJson(res, 400, { success: false, message: '埠號要是 1～65535 的整數' });
            let next;
            try { const u = new URL(readEnvValue('DOCKER_OLLAMA_BASE_URL') || DEFAULT_DOCKER_OLLAMA); u.port = String(port); next = u.origin; }
            catch { next = `http://host.docker.internal:${port}`; }
            try { writeEnvValues([['DOCKER_OLLAMA_BASE_URL', next]], 'Docker（8095）本地 AI 位址：由網頁 Docker 選單設定'); } catch (err) {
                return sendJson(res, 500, { success: false, message: `寫入 .env 失敗：${err.message}` });
            }
            return applyEnvChange(res, { ollama: { ...readOllamaSetting(), hostRunning: await probeHostOllama() } });
        }
        const enabled = data.enabled === true;
        const current = readEnvValue('AI_PROVIDERS').split(',').map((p) => p.trim().toLowerCase()).filter(Boolean);
        const base = (current.length ? current : CLOUD_PROVIDERS.split(',')).filter((p) => p !== 'ollama');
        const pairs = [['AI_PROVIDERS', (enabled ? [...base, 'ollama'] : base).join(',')]];
        if (enabled && !readEnvValue('DOCKER_OLLAMA_BASE_URL')) pairs.push(['DOCKER_OLLAMA_BASE_URL', DEFAULT_DOCKER_OLLAMA]);
        try { writeEnvValues(pairs, 'Docker（8095）本地 AI：由網頁 Docker 選單設定'); } catch (err) {
            return sendJson(res, 500, { success: false, message: `寫入 .env 失敗：${err.message}` });
        }
        return applyEnvChange(res, { ollama: readOllamaSetting() });
    }

    const raw = String(data.owner == null ? '' : data.owner).trim();
    const owner = cleanOwner(raw);
    if (raw && !owner) return sendJson(res, 400, { success: false, message: '帳號名稱只能用英數字、底線、連字號或中文' });
    if (owner.length > 32) return sendJson(res, 400, { success: false, message: '帳號名稱最多 32 個字' });
    if (owner === 'default') return sendJson(res, 400, { success: false, message: '不能用 default 當站長帳號' });
    try { writeEnvValues([['DOCKER_OWNER_USER', owner]], 'Docker（8095）的站長帳號：由網頁 Docker 選單設定'); } catch (err) {
        return sendJson(res, 500, { success: false, message: `寫入 .env 失敗：${err.message}` });
    }
    return applyEnvChange(res, { owner });
}

// handleDockerRoute(req, res)：Docker API 的總處理器。
//  參數：req 請求物件、res 回應物件。回傳值：無（直接用 res 寫出 JSON）。
//  流程：先處理 CORS / OPTIONS 預檢 -> 依 pathname 與 HTTP 方法分派到 status / action -> 都不符就回 404。
async function handleDockerRoute(req, res) {
    // CORS 標頭：允許其他網域的網頁呼叫此 API。
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-WL-Token');

    // 瀏覽器跨網域送 POST 前會先發 OPTIONS「預檢」請求問可不可以，回 204（成功但無內容）即可。
    if (req.method === 'OPTIONS') {
        res.writeHead(204);
        return res.end();
    }

    // 用 URL 物件解析請求網址，才能拿到不含 ?query 的 pathname。
    const url = new URL(req.url, 'http://localhost');
    const pathname = url.pathname;

    // 已知的兩個路由先驗證身分，未通過就到此為止（不會執行任何 docker 指令）。
    const isOwnerRoute = (pathname === '/api/docker/owner' && (req.method === 'GET' || req.method === 'POST')) ||
        (pathname === '/api/docker/ollama' && req.method === 'POST');
    const isKnownRoute = (pathname === '/api/docker/status' && req.method === 'GET') ||
        (pathname === '/api/docker/action' && req.method === 'POST') || isOwnerRoute;
    if (isKnownRoute) {
        try {
            if (!await requireDockerAccess(req, res)) return;
        } catch (err) {
            return sendJson(res, 500, { success: false, message: '驗證身分時發生錯誤' });
        }
    }

    if (isOwnerRoute) return handleOwnerRoute(req, res, pathname);

    // 【GET /api/docker/status】查詢狀態。
    // 回傳 JSON：success、running(是否運行中)、exists(容器是否存在)、status(中文狀態)、details。
    // GET /api/docker/status
    if (pathname === '/api/docker/status' && req.method === 'GET') {
        // 在容器內：自己就是容器，直接回報運行中即可。
        // 若當前伺服器本身運行在 Docker 容器內，直接回報容器運作正常
        if (IS_IN_CONTAINER) {
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            return res.end(JSON.stringify({
                success: true,
                running: true,
                inContainer: true,
                status: '容器運行中 (In Docker)',
                details: '當前 Web Library 服務正於 Docker 容器內部獨立運行 (Node.js 20 Alpine)。'
            }));
        }

        // docker ps -a --filter name=web-library：列出名稱含 web-library 的容器（含已停止）。
        // timeout 2000 = 最多等 2 秒，避免 docker 沒啟動時卡住。
        // 若指令出錯（沒裝 Docker / Docker Desktop 沒開）-> 回報 success:false 但仍用 200，讓前端顯示文字訊息。
        exec('docker ps -a --filter "name=web-library" --format "{{.ID}}\t{{.Names}}\t{{.Status}}\t{{.Ports}}"', { cwd: ROOT_DIR, timeout: 2000 }, (err, stdout, stderr) => {
            if (err) {
                res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                return res.end(JSON.stringify({
                    success: false,
                    running: false,
                    status: 'Docker 服務未啟動或未安裝',
                    error: err.message
                }));
            }

            // 判斷方式：輸出文字有 "up" 代表 Status 是 Up ...（運行中）；有輸出但沒 up 是已停止；沒輸出是還沒建立。
            const raw = stdout ? stdout.trim() : '';
            const isRunning = raw.toLowerCase().includes('up');
            const exists = raw.length > 0;

            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({
                success: true,
                running: isRunning,
                exists: exists,
                status: isRunning ? '運行中 (Running)' : (exists ? '已停止 (Stopped)' : '未建立 (Not Built)'),
                details: raw || '尚未建立 web-library 容器'
            }));
        });
        return;
    }

    // 【POST /api/docker/action】執行操作。請求 body 為 JSON：{ "action": "up|update|start|stop|restart|down" }。
    // 回傳 JSON：success、action、command(實際執行的指令)、output(指令輸出)、error。
    // body 用事件分段接收（data 累加、end 時才處理），因為 POST 內容可能分多塊傳來。
    // POST /api/docker/action
    if (pathname === '/api/docker/action' && req.method === 'POST') {
        const chunks = []; // 收原始位元組最後才解碼（第 15 項）
        req.on('data', chunk => { chunks.push(chunk); });
        req.on('end', () => {
            const body = Buffer.concat(chunks).toString('utf8');
            try {
                const data = JSON.parse(body || '{}');
                const action = data.action;

                // 在容器內無法真的操作宿主機，所以只回傳「請在本機終端機執行這行指令」的教學文字。
                // 若在容器內部發起 Docker 操作，提供安全指引（容器無法自我終結宿主進程）
                if (IS_IN_CONTAINER) {
                    const actionZh = {
                        up: '部署',
                        update: '更新與重新編譯',
                        start: '啟動',
                        stop: '關閉',
                        restart: '重啟',
                        down: '移除'
                    }[action] || action;

                    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                    return res.end(JSON.stringify({
                        success: true,
                        inContainer: true,
                        action: action,
                        command: `docker compose -p web-library ${(action === 'up' || action === 'update') ? 'up -d --build' : action}`,
                        output: `【Docker 安全沙盒提示】\n您當前正是透過此 Docker 容器在瀏覽本網頁。\n依據容器安全隔離標準，容器內部無法反向終止宿主機（Windows）上的 Docker 進程。\n\n如需${actionZh}此容器，請在 Windows 本機終端機中執行：\n  docker compose -p web-library ${(action === 'up' || action === 'update') ? 'up -d --build' : action}\n\n或直接在 Docker Desktop 應用程式介面中點擊 Stop / Restart 按鍵即可。`,
                        error: null
                    }));
                }

                // 依 action 組出要執行的指令。只有這幾個白名單值有效，其他一律回 400（無效指令），這就是防命令注入的關鍵。
                // up / update 都是 up -d --build：重新建置映像並背景啟動。
                let cmd = '';
                switch (action) {
                    case 'up':
                    case 'update':
                        cmd = `${COMPOSE_BASE} up -d --build`;
                        break;
                    case 'start':
                        cmd = `${COMPOSE_BASE} start`;
                        break;
                    case 'stop':
                        cmd = `${COMPOSE_BASE} stop`;
                        break;
                    case 'restart':
                        cmd = `${COMPOSE_BASE} restart`;
                        break;
                    case 'down':
                        cmd = `${COMPOSE_BASE} down`;
                        break;
                    default:
                        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
                        return res.end(JSON.stringify({ success: false, message: '無效的 Docker 操作指令' }));
                }

                // 真正執行 docker 指令（沒設 timeout，因為 build 可能要好幾分鐘）。
                // stdout 與 stderr 合併當成輸出；err 有值代表指令失敗（success 就是 false）。
                exec(cmd, { cwd: ROOT_DIR, env: composeEnv() }, (err, stdout, stderr) => {
                    const combined = [stdout, stderr].filter(Boolean).join("\n").trim();
                    const outputMsg = combined || (err ? err.message : '指令已成功派發完成');
                    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
                    res.end(JSON.stringify({
                        success: !err,
                        action: action,
                        command: cmd,
                        output: outputMsg,
                        error: err ? err.message : null
                    }));
                });
            } catch (err) {
                // 錯誤處理：body 不是合法 JSON 等意外錯誤 -> 回 500 與錯誤訊息。
                res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
                res.end(JSON.stringify({ success: false, message: err.message }));
            }
        });
        return;
    }

    // 前面都沒命中 -> 回 404。
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ success: false, message: '找不到對應的 Docker API 路由' }));
}

// 匯出給 server.js 的 API_ROUTES 使用。
module.exports = { handleDockerRoute, composeEnv }; // composeEnv 給測試用
