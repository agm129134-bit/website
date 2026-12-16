// ==================== 登入／註冊／忘記密碼頁主邏輯（自 login.html 抽離） ====================
// 驗證資料一律透過 fetch 呼叫後端 API，前端不保存密碼。
// 同時將 switchAuthMode 與 guestLogin 登記至 WLActions，以符合嚴格版 CSP（無內嵌事件）。

// 1. 雙重守衛：檢查 30 天記住登入 (localStorage) 與會話 (sessionStorage)，有效則立即直通首頁
(function checkAlreadyLoggedIn() {
    try {
        const isValidLogin = (u) => !!(u && u.username && (u.token || u.username === 'guest' || u.username === '訪客'));
        let current = sessionStorage.getItem('currentUser');
        if (current && !isValidLogin(JSON.parse(current))) { sessionStorage.removeItem('currentUser'); current = null; }
        if (!current) {
            const remembered = JSON.parse(localStorage.getItem('rememberedUser') || 'null');
            if (remembered && isValidLogin(remembered.user) && (!remembered.expiresAt || Date.now() < remembered.expiresAt)) {
                sessionStorage.setItem('currentUser', JSON.stringify(remembered.user));
                current = JSON.stringify(remembered.user);
            } else if (remembered && remembered.expiresAt && Date.now() >= remembered.expiresAt) {
                localStorage.removeItem('rememberedUser');
            }
        }
        if (current) {
            const userObj = JSON.parse(current);
            if (userObj && userObj.username) {
                window.location.replace('index.html');
                return;
            }
        }
    // 若 sessionStorage 內容壞掉，清除它，避免卡在錯誤狀態
    } catch (e) {
        sessionStorage.removeItem('currentUser');
    }

    // 若無有效免登憑證，自動回填使用者帳號以提升 UX
    // web_library_user 是登入成功且勾選「記住我」時存下的帳號名稱
    try {
        const savedUser = localStorage.getItem('web_library_user');
        const usernameInput = document.getElementById('usernameInput');
        if (savedUser && usernameInput && !usernameInput.value) {
            usernameInput.value = savedUser;
        }
    } catch (e) {}
})();

/**
 * 切換顯示登入／註冊／忘記密碼其中一張表單
 * @param {'login'|'register'|'forgot'} mode 要顯示的模式
 * 作法：用 Bootstrap 的 d-none class 隱藏／顯示表單，並用 GSAP 做淡入，再把游標移到該表單的第一個輸入框
 */
function switchAuthMode(mode) {
    hideAlert();
    const isLogin = mode === 'login';
    const isForgot = mode === 'forgot';
    const tabLogin = document.getElementById('tabLoginBtn');
    const tabReg = document.getElementById('tabRegisterBtn');
    const loginForm = document.getElementById('loginForm');
    const regForm = document.getElementById('registerForm');
    const forgotForm = document.getElementById('forgotForm');

    if (isForgot) {
        if (tabLogin) tabLogin.classList.remove('active');
        if (tabReg) tabReg.classList.remove('active');
        if (loginForm) loginForm.classList.add('d-none');
        if (regForm) regForm.classList.add('d-none');
        if (forgotForm) forgotForm.classList.remove('d-none');
        document.getElementById('forgotUsernameInput')?.focus();
        if (typeof gsap !== 'undefined' && forgotForm) {
            gsap.fromTo(forgotForm, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.25, ease: "power2.out" });
        }
        return;
    }

    if (forgotForm) forgotForm.classList.add('d-none');

    if (isLogin) {
        tabLogin?.classList.add('active');
        tabReg?.classList.remove('active');
        loginForm?.classList.remove('d-none');
        regForm?.classList.add('d-none');
        document.getElementById('usernameInput')?.focus();

        if (typeof gsap !== 'undefined' && loginForm) {
            gsap.fromTo(loginForm, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.25, ease: "power2.out" });
        }
    } else {
        tabReg?.classList.add('active');
        tabLogin?.classList.remove('active');
        loginForm?.classList.add('d-none');
        regForm?.classList.remove('d-none');
        document.getElementById('regUsernameInput')?.focus();

        if (typeof gsap !== 'undefined' && regForm) {
            gsap.fromTo(regForm, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.25, ease: "power2.out" });
        }
    }
}

/**
 * 幫密碼欄位綁定「眼睛」按鈕：點一下在 password（隱藏）與 text（顯示）之間切換
 * @param {string} btnId 按鈕的 id
 * @param {string} inputId 密碼輸入框的 id
 * @param {string} iconId 眼睛圖示的 id（顯示時換成睜眼圖示）
 */
function setupPasswordToggle(btnId, inputId, iconId) {
    const btn = document.getElementById(btnId);
    const input = document.getElementById(inputId);
    const icon = document.getElementById(iconId);
    if (!btn || !input || !icon) return;

    btn.addEventListener('click', () => {
        const isPassword = input.type === 'password';
        input.type = isPassword ? 'text' : 'password';
        icon.className = isPassword ? 'bi bi-eye text-primary' : 'bi bi-eye-slash text-secondary';
    });
}
// 四個密碼欄位都綁上眼睛按鈕（登入、註冊、忘記密碼的新密碼與確認密碼）
setupPasswordToggle('togglePasswordBtn', 'passwordInput', 'togglePasswordIcon');
setupPasswordToggle('toggleRegPasswordBtn', 'regPasswordInput', 'toggleRegPasswordIcon');
setupPasswordToggle('toggleForgotPwdBtn', 'forgotPasswordInput', 'toggleForgotPwdIcon');
setupPasswordToggle('toggleForgotConfirmPwdBtn', 'forgotConfirmPasswordInput', 'toggleForgotConfirmPwdIcon');

/**
 * 顯示紅色錯誤提示框並播放小縮放動畫
 * @param {string} msg 要顯示的訊息
 */
function showAlert(msg) {
    const alertBox = document.getElementById('loginAlertBox');
    const alertText = document.getElementById('loginAlertText');
    if (alertText) alertText.textContent = msg; // 伺服器錯誤訊息當純文字顯示，避免 XSS
    if (alertBox) {
        alertBox.classList.remove('d-none');
        if (typeof gsap !== 'undefined') {
            gsap.fromTo(alertBox, { scale: 0.95, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.2, ease: "power2.out" });
        }
    }
}

// 隱藏錯誤提示框，每次重新送出表單或切換模式前都會先呼叫
function hideAlert() {
    const alertBox = document.getElementById('loginAlertBox');
    if (alertBox) alertBox.classList.add('d-none');
}

/**
 * 顯示上方 Toast 小通知
 * @param {string} message 訊息文字
 * @param {string} iconClass 圖示的 Bootstrap Icons class（預設綠色勾勾）
 */
function showToast(message, iconClass = "bi-check-circle-fill text-success") {
    const toastEl = document.getElementById('loginToast');
    const toastMsg = document.getElementById('toastMessage');
    // 訊息可能含使用者暱稱等資料，用 textContent 放進 span，避免被當成 HTML 執行 (XSS)
    if (toastMsg) {
        toastMsg.innerHTML = `<i class="bi ${iconClass} fs-5"></i> <span></span>`;
        toastMsg.querySelector('span').textContent = message;
    }
    if (toastEl && typeof bootstrap !== 'undefined') {
        const toast = new bootstrap.Toast(toastEl, { delay: 2600 });
        toast.show();
    }
}

/**
 * 訪客登入：直接在 sessionStorage 放一個 guest 身分，不需呼叫後端也不會寫入 localStorage
 * 關閉瀏覽器分頁後訪客狀態就消失，0.5 秒後導向首頁
 */
function guestLogin() {
    const guestUser = {
        username: "guest",
        name: "訪客使用者",
        role: "訪客",
        loginTime: new Date().toISOString()
    };
    sessionStorage.setItem('currentUser', JSON.stringify(guestUser));
    showToast("以訪客身分登入，正在跳轉...", "bi-person-check text-info");
    setTimeout(() => {
        window.location.href = 'index.html';
    }, 500);
}

// ==================== 登入表單提交處理 (向 NeDB 後端驗證加鹽雜湊密碼) ====================
const loginForm = document.getElementById('loginForm');
if (loginForm) {
    loginForm.addEventListener('submit', async function (e) {
        e.preventDefault();
        hideAlert();

        const username = document.getElementById('usernameInput')?.value.trim();
        const password = document.getElementById('passwordInput')?.value.trim();

        if (!username) {
            showAlert('請輸入使用者帳號');
            document.getElementById('usernameInput')?.focus();
            return;
        }

        if (!password) {
            showAlert('請輸入登入密碼');
            document.getElementById('passwordInput')?.focus();
            return;
        }

        const submitBtn = document.getElementById('submitLoginBtn');
        const spinner = document.getElementById('submitSpinner');
        const btnText = document.getElementById('submitBtnText');
        if (submitBtn) submitBtn.disabled = true;
        if (spinner) spinner.classList.remove('d-none');
        if (btnText) btnText.textContent = "驗證中...";

        try {
            const res = await fetch('/api/user/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, password })
            });
            const data = await res.json();

            if (!res.ok || !data.success) {
                if (submitBtn) submitBtn.disabled = false;
                if (spinner) spinner.classList.add('d-none');
                if (btnText) btnText.innerHTML = '<i class="bi bi-box-arrow-in-right"></i> 立即登入';
                showAlert(data.error || '登入失敗，請確認帳號與密碼');
                return;
            }

            if (btnText) btnText.textContent = "驗證成功，正在進入...";
            const user = { ...data.user, token: data.token };
            sessionStorage.setItem('currentUser', JSON.stringify(user));

            const rememberMe = document.getElementById('rememberMeCheckbox')?.checked;
            if (rememberMe) {
                const expiresAt = Date.now() + 30 * 24 * 60 * 60 * 1000; // 30 天效期
                localStorage.setItem('rememberedUser', JSON.stringify({ user, expiresAt }));
                localStorage.setItem('web_library_user', user.username || 'guest');
            } else {
                localStorage.removeItem('rememberedUser');
                localStorage.removeItem('currentUser');
            }

            showToast(`歡迎回來，${user.name || user.username}！`, "bi-check-circle-fill text-success");
            setTimeout(() => {
                window.location.href = 'index.html';
            }, 400);
        } catch (err) {
            if (submitBtn) submitBtn.disabled = false;
            if (spinner) spinner.classList.add('d-none');
            if (btnText) btnText.innerHTML = '<i class="bi bi-box-arrow-in-right"></i> 立即登入';
            showAlert('無法連線至伺服器驗證，請確認後端服務是否已啟動');
        }
    });
}

// ==================== 註冊表單提交處理 (NeDB 加鹽雜湊持久化) ====================
const registerForm = document.getElementById('registerForm');
if (registerForm) {
    registerForm.addEventListener('submit', async function (e) {
        e.preventDefault();
        hideAlert();

        const regUsername = document.getElementById('regUsernameInput')?.value.trim();
        const regName = document.getElementById('regNameInput')?.value.trim() || regUsername;
        const regPassword = document.getElementById('regPasswordInput')?.value.trim();
        const regConfirmPassword = document.getElementById('regConfirmPasswordInput')?.value.trim();

        if (!regUsername) {
            showAlert('請設定使用者帳號');
            document.getElementById('regUsernameInput')?.focus();
            return;
        }

        if (regUsername.length < 3) {
            showAlert('帳號長度不得少於 3 個字元');
            document.getElementById('regUsernameInput')?.focus();
            return;
        }

        if (!/^[a-zA-Z0-9_一-龥]+$/.test(regUsername)) {
            showAlert('帳號僅支援中英文字母、數字與底線');
            document.getElementById('regUsernameInput')?.focus();
            return;
        }

        if (!regPassword) {
            showAlert('請設定登入密碼');
            document.getElementById('regPasswordInput')?.focus();
            return;
        }

        if (regPassword.length < 3) {
            showAlert('密碼長度不得少於 3 碼');
            document.getElementById('regPasswordInput')?.focus();
            return;
        }

        if (regPassword !== regConfirmPassword) {
            showAlert('兩次輸入的密碼不一致，請重新確認！');
            document.getElementById('regConfirmPasswordInput')?.focus();
            return;
        }

        const submitRegBtn = document.getElementById('submitRegBtn');
        const submitRegSpinner = document.getElementById('submitRegSpinner');
        const submitRegBtnText = document.getElementById('submitRegBtnText');
        if (submitRegBtn) submitRegBtn.disabled = true;
        if (submitRegSpinner) submitRegSpinner.classList.remove('d-none');
        if (submitRegBtnText) submitRegBtnText.textContent = "註冊中...";

        try {
            const res = await fetch('/api/user/register', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    username: regUsername,
                    name: regName,
                    password: regPassword,
                    role: '註冊會員'
                })
            });
            const data = await res.json();

            if (!res.ok || !data.success) {
                if (submitRegBtn) submitRegBtn.disabled = false;
                if (submitRegSpinner) submitRegSpinner.classList.add('d-none');
                if (submitRegBtnText) submitRegBtnText.innerHTML = '<i class="bi bi-person-plus-fill"></i> 立即註冊帳號';
                showAlert(data.error || '註冊失敗，請更換帳號');
                return;
            }

            const user = { ...data.user, token: data.token };
            // 新帳號：清掉同名舊帳號殘留的頭像 / 偏好快取，避免出現之前帳號的頭像
            ['web_library_custom_avatar_', 'web_library_default_sort_', 'web_library_default_category_']
                .forEach(k => sessionStorage.removeItem(k + String(user.username || '').toLowerCase()));
            sessionStorage.setItem('currentUser', JSON.stringify(user));

            showToast(`🎉 註冊成功！歡迎加入，${user.name || user.username}！`, "bi-check-circle-fill text-success");
            setTimeout(() => {
                window.location.href = 'index.html';
            }, 500);
        } catch (err) {
            if (submitRegBtn) submitRegBtn.disabled = false;
            if (submitRegSpinner) submitRegSpinner.classList.add('d-none');
            if (submitRegBtnText) submitRegBtnText.innerHTML = '<i class="bi bi-person-plus-fill"></i> 立即註冊帳號';
            showAlert('無法連線至伺服器註冊，請稍候再試');
        }
    });
}

// ==================== 忘記密碼表單提交處理 (NeDB 安全重設與同密碼彩蛋) ====================
let pendingEasterEggUser = null;

const forgotForm = document.getElementById('forgotForm');
if (forgotForm) {
    forgotForm.addEventListener('submit', async function (e) {
        e.preventDefault();
        hideAlert();

        const username = (document.getElementById('forgotUsernameInput')?.value || '').trim();
        const newPassword = (document.getElementById('forgotPasswordInput')?.value || '').trim();
        const confirmPassword = (document.getElementById('forgotConfirmPasswordInput')?.value || '').trim();

        if (!username) {
            showAlert('請輸入要重設密碼的使用者帳號');
            document.getElementById('forgotUsernameInput')?.focus();
            return;
        }

        if (!newPassword) {
            showAlert('請設定全新密碼');
            document.getElementById('forgotPasswordInput')?.focus();
            return;
        }

        if (newPassword.length < 3) {
            showAlert('新密碼長度不得少於 3 碼');
            document.getElementById('forgotPasswordInput')?.focus();
            return;
        }

        if (newPassword !== confirmPassword) {
            showAlert('兩次輸入的新密碼不一致，請重新確認！');
            document.getElementById('forgotConfirmPasswordInput')?.focus();
            return;
        }

        const submitForgotBtn = document.getElementById('submitForgotBtn');
        const submitForgotSpinner = document.getElementById('submitForgotSpinner');
        const submitForgotBtnText = document.getElementById('submitForgotBtnText');
        if (submitForgotBtn) submitForgotBtn.disabled = true;
        if (submitForgotSpinner) submitForgotSpinner.classList.remove('d-none');
        if (submitForgotBtnText) submitForgotBtnText.textContent = "處理中...";

        try {
            const res = await fetch('/api/user/reset-password', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username, newPassword })
            });
            const data = await res.json();

            if (submitForgotBtn) submitForgotBtn.disabled = false;
            if (submitForgotSpinner) submitForgotSpinner.classList.add('d-none');
            if (submitForgotBtnText) submitForgotBtnText.innerHTML = '<i class="bi bi-shield-lock-fill"></i> 立即重設密碼';

            if (!res.ok || !data.success) {
                showAlert(data.error || '密碼重設失敗');
                return;
            }

            if (data.isSamePassword || data.samePassword) {
                pendingEasterEggUser = data.token ? { ...data.user, token: data.token } : null;
                const easterEggModalEl = document.getElementById('samePasswordEasterEggModal');
                if (easterEggModalEl && typeof bootstrap !== 'undefined') {
                    const easterEggModal = bootstrap.Modal.getOrCreateInstance(easterEggModalEl);
                    easterEggModal.show();
                } else {
                    showAlert('🎉 哈哈！你用了跟之前一模一樣的密碼！密碼已完成刷新。');
                }
            } else {
                showToast('🎉 密碼重設成功！請使用新密碼登入。', 'bi-check-circle-fill text-success');
                switchAuthMode('login');
                const userInput = document.getElementById('usernameInput');
                const pwdInput = document.getElementById('passwordInput');
                if (userInput) userInput.value = username;
                if (pwdInput) {
                    pwdInput.value = newPassword;
                    pwdInput.focus();
                }
            }
        } catch (err) {
            if (submitForgotBtn) submitForgotBtn.disabled = false;
            if (submitForgotSpinner) submitForgotSpinner.classList.add('d-none');
            if (submitForgotBtnText) submitForgotBtnText.innerHTML = '<i class="bi bi-shield-lock-fill"></i> 立即重設密碼';
            showAlert('連線至伺服器失敗，請確認服務已啟動');
        }
    });
}

// 彩蛋 Modal「好啦！直接幫我登入」按鈕處理
const easterEggBtn = document.getElementById('easterEggConfirmBtn');
if (easterEggBtn) {
    easterEggBtn.addEventListener('click', function () {
        const easterEggModalEl = document.getElementById('samePasswordEasterEggModal');
        if (easterEggModalEl && typeof bootstrap !== 'undefined') {
            const inst = bootstrap.Modal.getInstance(easterEggModalEl);
            if (inst) inst.hide();
        }
        const targetUser = pendingEasterEggUser;
        if (!targetUser || !targetUser.token) {
            switchAuthMode('login');
            showAlert('請使用帳號密碼登入');
            return;
        }
        sessionStorage.setItem('currentUser', JSON.stringify({ ...targetUser, loginTime: new Date().toISOString() }));
        showToast(`🎉 歡迎回來，${targetUser.name || targetUser.username}！正在為您自動登入...`, 'bi-check-circle-fill text-success');
        setTimeout(() => {
            window.location.href = 'index.html';
        }, 500);
    });
}

// 登記給嚴格版 CSP 事件分派器使用的動作函式
if (window.WLActions) {
    window.WLActions.register({
        switchAuthMode,
        guestLogin
    });
}
