"use strict";

/* ============================================================
   js/auth.js — 認證系統（首次設密碼、登入/登出、改密碼）、王國同步與 Presence
============================================================ */
(function (App) {
  const { $, esc, state, CONFIG } = App;
  let authPending = { username: "", mode: "login", displayName: "", role: "student" };
  let tabSessionId = null;

  // 無痛承接舊版登入 Token（支援 star_sector_session_v1 與 island_quest_session_v2）
  if (!state.token) {
    const legacy =
      localStorage.getItem("star_sector_session_v1") ||
      localStorage.getItem("island_quest_session_v2");
    if (legacy) {
      state.token = legacy;
      localStorage.setItem(App.SESSION_STORAGE_KEY, legacy);
    }
  }

  App.setBootSplash = function (pct, text) {
    const fill = $("#bootProgressFill");
    const status = $("#bootStatusText");
    if (fill && typeof pct === "number") {
      fill.style.width = `${Math.max(5, Math.min(100, pct))}%`;
    }
    if (status && typeof text === "string") {
      status.textContent = text;
    }
  };

  App.hideBootSplash = function (delayMs = 180) {
    const el = $("#bootSplash");
    if (!el || el.classList.contains("fade-out")) return;
    setTimeout(() => {
      el.classList.add("fade-out");
      setTimeout(() => {
        el.style.display = "none";
      }, 380);
    }, delayMs);
  };

  App.applySessionPayload = function (res) {
    if (res.token) {
      state.token = res.token;
      localStorage.setItem(App.SESSION_STORAGE_KEY, res.token);
    }
    const p = res.player || {};
    state.playerId = p.id || null;
    state.username = p.username || "";
    state.name = res.kingdom?.kingdom_name || res.kingdom?.name || p.display_name || p.username || "";
    state.className = p.class_name || res.kingdom?.class_name || "";
    state.role = p.role || "student";
    state.kingdom = res.kingdom || null;
    state.unreadBattles = Number(res.unread_battles ?? res.kingdom?.unread_battles ?? 0);
    state.categories = Array.isArray(res.categories) ? res.categories : [];
    state.quizVersion = String(res.quiz_version || "");
    state.assignments = Array.isArray(res.assignments) ? res.assignments : [];
    state.announcements = Array.isArray(res.announcements) ? res.announcements : [];
    state.pendingProposals = Number(res.pending_guild_proposals_count || 0);
    state.recentAttacks = Array.isArray(res.recent_attacks) ? res.recent_attacks : [];
    if (res.guilds) state.guilds = res.guilds;

    if (state.kingdom && state.playerId) {
      App.worldKingdoms = App.worldKingdoms || {};
      App.worldKingdoms[state.playerId] = state.kingdom;
    }

    const overlay = $("#authOverlay");
    if (overlay) overlay.classList.add("hidden");
    if (App.updateHUD) App.updateHUD();
    if (App.openAnnouncementsModal && state.announcements.length > 0) {
      setTimeout(() => {
        if (App.openAnnouncementsModal) App.openAnnouncementsModal(true);
      }, 520);
    } else if (App.maybeShowOnboarding && App.maybeShowOnboarding(520)) {
      // 新手導覽已自動排程顯示
    } else if (App.checkOfflineAttackAlert && state.recentAttacks.length > 0) {
      const attacks = state.recentAttacks;
      setTimeout(() => {
        if (App.checkOfflineAttackAlert) App.checkOfflineAttackAlert(attacks);
      }, 620);
    }
  };

  App.loadWorldKingdoms = async function () {
    const res = await App.api("get_world_kingdoms");
    const map = {};
    const list = Array.isArray(res.kingdoms)
      ? res.kingdoms
      : (res.kingdoms && typeof res.kingdoms === "object" ? Object.values(res.kingdoms) : []);

    for (const k of list) {
      if (k && k.account_id) {
        map[k.account_id] = k;
      }
    }
    App.worldKingdoms = map;

    if (state.playerId && map[state.playerId]) {
      state.kingdom = map[state.playerId];
      if (state.kingdom.kingdom_name || state.kingdom.name) {
        state.name = state.kingdom.kingdom_name || state.kingdom.name;
      }
      if (state.kingdom.class_name) state.className = state.kingdom.class_name;
    }
    if (res.guilds) state.guilds = res.guilds;

    if (App.rebuildTileIndex) App.rebuildTileIndex();
    if (App.updateHUD) App.updateHUD();
    if (App.renderMap) App.renderMap();
    return map;
  };

  App.initPresence = function () {
    if (!window.supabase || !App.SUPABASE_URL || !App.SUPABASE_PUBLISHABLE_KEY) {
      App.setConnection("已連線・六角王國", true);
      return;
    }
    if (!App.supabaseClient) {
      App.supabaseClient = window.supabase.createClient(
        App.SUPABASE_URL,
        App.SUPABASE_PUBLISHABLE_KEY,
        { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
      );
    }

    App.setConnection("已連線・六角王國", true);

    if (!App.presenceChannel) {
      tabSessionId = `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      App.presenceChannel = App.supabaseClient.channel("hex-realm-presence", {
        config: { presence: { key: tabSessionId } }
      });
      App.presenceChannel.on("presence", { event: "sync" }, () => {
        const count = Object.keys(App.presenceChannel.presenceState()).length;
        state.onlineCount = count;
        const el = $("#onlineCount");
        if (el) el.textContent = `在線 ${count}/${CONFIG.MAX_ONLINE || 200}`;
      });
      App.presenceChannel.subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          App.setConnection("已連線・六角王國", true);
          await App.presenceChannel.track({
            user_id: state.playerId,
            name: state.name,
            role: state.role,
            joined_at: new Date().toISOString()
          }).catch(() => {});
        }
      });
    }
  };

  App.showAuthStep1 = function () {
    const s1 = $("#authStep1");
    const sp = $("#authStepPassword");
    if (s1) s1.style.display = "block";
    if (sp) sp.style.display = "none";
    if ($("#authMsg1")) $("#authMsg1").textContent = "";
    if ($("#authMsg2")) $("#authMsg2").textContent = "";
    if ($("#loginPassword")) $("#loginPassword").value = "";
    if ($("#loginPasswordConfirm")) $("#loginPasswordConfirm").value = "";
    if ($("#loginUsername")) $("#loginUsername").focus();
  };

  App.handleCheckAccount = async function () {
    const username = ($("#loginUsername")?.value || "").trim().toLowerCase();
    const msg1 = $("#authMsg1");
    if (msg1) msg1.textContent = "";
    if (!/^[a-z0-9_]{3,20}$/.test(username)) {
      if (msg1) msg1.textContent = "帳號須為 3～20 個英文、數字或底線";
      return;
    }
    const btn = $("#btnCheckAccount");
    if (btn) btn.disabled = true;
    try {
      const res = await App.api("check_account", { username });
      if (res.status === "not_found") {
        if (msg1) msg1.textContent = "找不到此帳號，請確認拼字或向管理員申請建立帳號。";
        return;
      }
      if (res.status === "disabled") {
        if (msg1) msg1.textContent = "此帳號已被管理員停用。";
        return;
      }
      authPending = {
        username,
        mode: res.status === "needs_password" ? "setup" : "login",
        displayName: res.display_name || username,
        role: res.role || "student"
      };
      $("#authStep1").style.display = "none";
      $("#authStepPassword").style.display = "block";
      if ($("#authMsg2")) $("#authMsg2").textContent = "";
      const roleLabel = authPending.role === "admin"
        ? "👑 管理員"
        : authPending.role === "teacher"
          ? "👩‍🏫 教師"
          : "🏰 領主";

      if (authPending.mode === "setup") {
        $("#authWelcome").innerHTML = `👋 歡迎 ${esc(authPending.displayName)}（${roleLabel}）！<br><small style="color:#d97706">這是您首次登入（或密碼已重設），請設定專屬密碼：</small>`;
        $("#loginPasswordLabel").textContent = "設定新密碼（至少 6 碼）";
        $("#confirmPasswordWrap").style.display = "grid";
        $("#btnSubmitAuth").textContent = "設定密碼並進入王國";
      } else {
        $("#authWelcome").innerHTML = `歡迎回到王國，${esc(authPending.displayName)}（${roleLabel}）`;
        $("#loginPasswordLabel").textContent = "請輸入密碼";
        $("#confirmPasswordWrap").style.display = "none";
        $("#btnSubmitAuth").textContent = "登入王國";
      }
      $("#loginPassword").focus();
    } catch (err) {
      if (msg1) msg1.textContent = err.message;
    } finally {
      if (btn) btn.disabled = false;
    }
  };

  App.handleSubmitAuth = async function () {
    const password = $("#loginPassword")?.value || "";
    const confirmPwd = $("#loginPasswordConfirm")?.value || "";
    const msg2 = $("#authMsg2");
    if (msg2) msg2.textContent = "";

    if (password.length < 6) {
      if (msg2) msg2.textContent = "密碼長度至少需要 6 個字元";
      return;
    }
    if (authPending.mode === "setup" && password !== confirmPwd) {
      if (msg2) msg2.textContent = "兩次輸入的密碼不一致，請重新確認";
      return;
    }

    const btn = $("#btnSubmitAuth");
    if (btn) btn.disabled = true;
    try {
      const action = authPending.mode === "setup" ? "setup_password" : "login";
      const res = await App.api(action, { username: authPending.username, password });
      App.applySessionPayload(res);
      App.setConnection("載入王國版圖…", false);
      await Promise.all([
        App.loadWorldKingdoms(),
        App.syncQuizBankCache ? App.syncQuizBankCache(res.quiz_version).catch(() => {}) : Promise.resolve()
      ]);
      App.initPresence();
      if (App.centerOnHome) App.centerOnHome();
    } catch (err) {
      if (msg2) msg2.textContent = err.message;
    } finally {
      if (btn) btn.disabled = false;
    }
  };

  App.tryRestoreSession = async function () {
    App.setBootSplash(24, "檢查領主登入狀態…");
    if (!state.token) {
      App.setBootSplash(100, "歡迎來到六角王國");
      const overlay = $("#authOverlay");
      if (overlay) overlay.classList.remove("hidden");
      App.hideBootSplash(220);
      setTimeout(() => App.showAuthStep1(), 240);
      return;
    }
    App.setConnection("驗證領主權限…", false);
    App.setBootSplash(42, "驗證領主憑證中…");
    try {
      const res = await App.api("me");
      App.applySessionPayload(res);
      App.setBootSplash(68, "載入世界版圖與本機題庫…");
      await Promise.all([
        App.loadWorldKingdoms(),
        App.syncQuizBankCache ? App.syncQuizBankCache(res.quiz_version).catch(() => {}) : Promise.resolve()
      ]);
      App.initPresence();
      if (App.centerOnHome) App.centerOnHome();
      App.setBootSplash(100, "王國就緒，歡迎歸來！");
      App.hideBootSplash(200);
    } catch {
      state.token = "";
      localStorage.removeItem(App.SESSION_STORAGE_KEY);
      localStorage.removeItem("star_sector_session_v1");
      localStorage.removeItem("island_quest_session_v2");
      App.setConnection("待登入…", false);
      App.setBootSplash(100, "請重新登入王國");
      const overlay = $("#authOverlay");
      if (overlay) overlay.classList.remove("hidden");
      App.hideBootSplash(220);
      setTimeout(() => App.showAuthStep1(), 240);
    }
  };

  App.openChangeOwnPassword = function () {
    App.openModal("🔑 修改我的密碼", `
      <div class="field"><label>目前密碼</label><input id="curPwd" type="password" maxlength="128"></div>
      <div class="field"><label>新密碼（至少 6 碼）</label><input id="newPwd1" type="password" maxlength="128"></div>
      <div class="field"><label>確認新密碼</label><input id="newPwd2" type="password" maxlength="128"></div>
      <div id="pwdChangeMsg" class="auth-msg"></div>
      <button class="primary" id="btnDoChangePwd">更新密碼</button>
    `);
    $("#btnDoChangePwd").onclick = async () => {
      const msg = $("#pwdChangeMsg");
      const cur = $("#curPwd").value, p1 = $("#newPwd1").value, p2 = $("#newPwd2").value;
      if (p1.length < 6) { msg.classList.remove("ok"); msg.textContent = "新密碼長度至少需 6 碼"; return; }
      if (p1 !== p2) { msg.classList.remove("ok"); msg.textContent = "兩次輸入的新密碼不一致"; return; }
      try {
        await App.api("change_own_password", { current_password: cur, new_password: p1 });
        msg.classList.add("ok");
        msg.textContent = "✅ 密碼已更新成功！";
        setTimeout(App.closeModal, 900);
      } catch (err) {
        msg.classList.remove("ok");
        msg.textContent = err.message;
      }
    };
  };

  App.handleLogout = async function () {
    const ok = App.confirmModal
      ? await App.confirmModal("確定要登出目前帳號嗎？", { title: "登出確認", okText: "登出", danger: true })
      : confirm("確定要登出目前帳號嗎？");
    if (!ok) return;
    try { await App.api("logout"); } catch {}

    if (state.siege?.timerId) {
      clearInterval(state.siege.timerId);
    }
    state.siege = null;
    const siegeBar = $("#siegeBar");
    if (siegeBar) siegeBar.classList.add("hidden");

    if (App.presenceChannel && App.supabaseClient) {
      await App.presenceChannel.untrack().catch(() => {});
      await App.supabaseClient.removeChannel(App.presenceChannel).catch(() => {});
      App.presenceChannel = null;
    }

    state.token = "";
    state.playerId = null;
    state.username = "";
    state.name = "";
    state.className = "";
    state.role = "student";
    state.kingdom = null;
    state.selected = null;
    state.assignments = [];
    state.announcements = [];
    state.pendingProposals = 0;
    state.recentAttacks = [];
    localStorage.removeItem(App.SESSION_STORAGE_KEY);
    localStorage.removeItem("star_sector_session_v1");
    localStorage.removeItem("island_quest_session_v2");

    if (App.closeTileCard) App.closeTileCard();
    App.setConnection("已登出", false);
    const onlineEl = $("#onlineCount");
    if (onlineEl) onlineEl.textContent = `在線 0/${CONFIG.MAX_ONLINE || 200}`;
    if (App.updateHUD) App.updateHUD();
    const overlay = $("#authOverlay");
    if (overlay) overlay.classList.remove("hidden");
    App.showAuthStep1();
  };
})(window.HexRealm);
