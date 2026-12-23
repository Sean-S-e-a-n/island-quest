"use strict";

/* ============================================================
   js/auth.js — 認證系統（首次設密碼、登入/登出、改密碼）與 Realtime
============================================================ */
(function (App) {
  const { $, esc, state, CONFIG } = App;
  let authPending = { username: "", mode: "login", displayName: "", role: "student" };
  let tabSessionId = null;

  // 無痛承接舊版登入 Token，避免升級後強制被踢出登入
  if (!state.token) {
    const legacy = localStorage.getItem("island_quest_session_v2");
    if (legacy) {
      state.token = legacy;
      localStorage.setItem(App.SESSION_STORAGE_KEY, legacy);
    }
  }

  App.applySessionPayload = function (res) {
    if (res.token) {
      state.token = res.token;
      localStorage.setItem(App.SESSION_STORAGE_KEY, res.token);
    }
    state.playerId = res.player.id;
    state.username = res.player.username;
    state.name = res.world_player?.name || res.player.display_name || res.player.username;
    state.className = res.player.class_name || res.world_player?.className || "";
    state.role = res.player.role || "student";
    state.avatar = Number(res.world_player?.avatar ?? 0);
    state.coins = Number(res.world_player?.coins ?? CONFIG.START_COINS);
    state.energy = Number(res.world_player?.energy ?? CONFIG.START_ENERGY);
    state.territories = Number(res.world_player?.territories ?? 1);
    state.correctStreak = Number(res.world_player?.streak ?? 0);
    state.homeTile = res.world_player?.homeTile || null;
    state.categories = Array.isArray(res.categories) ? res.categories : [];
    if (res.guilds) state.guilds = res.guilds;

    $("#authOverlay").classList.add("hidden");
    App.updateHUD();
  };

  App.loadWorldData = async function () {
    const [{ data: tiles, error: tErr }, { data: players, error: pErr }] = await Promise.all([
      App.supabaseClient.from("world_tiles").select("tile_key, tile").eq("world_id", App.WORLD_ID),
      App.supabaseClient.from("world_players").select("user_id, data").eq("world_id", App.WORLD_ID)
    ]);
    if (tErr) throw tErr;
    if (pErr) throw pErr;

    App.remoteTiles = {};
    for (const row of tiles || []) App.remoteTiles[row.tile_key] = row.tile;
    App.remotePlayers = {};
    for (const row of players || []) App.remotePlayers[row.user_id] = row.data || {};

    App.recountMyTerritories(false);
    App.updateHUD();
    App.renderMap();
  };

  App.initWorldRealtime = async function () {
    if (!App.supabaseClient) {
      App.supabaseClient = window.supabase.createClient(
        App.SUPABASE_URL,
        App.SUPABASE_PUBLISHABLE_KEY,
        { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }
      );
    }
    await App.loadWorldData();

    if (!App.realtimeChannel) {
      App.realtimeChannel = App.supabaseClient
        .channel("star-sector-db-v1")
        .on("postgres_changes", { event: "*", schema: "public", table: "world_tiles", filter: `world_id=eq.${App.WORLD_ID}` }, (payload) => {
          const row = payload.new || payload.old;
          if (!row?.tile_key) return;
          if (payload.eventType === "DELETE") delete App.remoteTiles[row.tile_key];
          else App.remoteTiles[row.tile_key] = row.tile;
          App.recountMyTerritories(false);
          App.updateHUD();
          App.renderMap();
          if (state.selected && App.tileKey(state.selected.q, state.selected.r) === row.tile_key) {
            const refreshed = App.getTile(state.selected.q, state.selected.r);
            if (refreshed) {
              state.selected = refreshed;
              App.openSectorCard(refreshed);
            }
          }
        })
        .on("postgres_changes", { event: "*", schema: "public", table: "world_players", filter: `world_id=eq.${App.WORLD_ID}` }, (payload) => {
          const row = payload.new || payload.old;
          if (!row?.user_id) return;
          if (payload.eventType === "DELETE") delete App.remotePlayers[row.user_id];
          else App.remotePlayers[row.user_id] = row.data || {};
          App.renderMap();
        })
        .subscribe((status) => {
          if (status === "SUBSCRIBED") App.setConnection("已連線・共同星域", true);
        });
    }

    if (!App.presenceChannel) {
      tabSessionId = `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
      App.presenceChannel = App.supabaseClient.channel("world-main-presence", {
        config: { presence: { key: tabSessionId } }
      });
      App.presenceChannel.on("presence", { event: "sync" }, () => {
        const count = Object.keys(App.presenceChannel.presenceState()).length;
        state.onlineCount = count;
        $("#onlineCount").textContent = `在線 ${count}/${CONFIG.MAX_ONLINE}`;
      });
      App.presenceChannel.subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          await App.presenceChannel.track({
            user_id: state.playerId,
            name: state.name,
            role: state.role,
            joined_at: new Date().toISOString()
          });
        }
      });
    }
  };

  App.showAuthStep1 = function () {
    $("#authStep1").style.display = "block";
    $("#authStepPassword").style.display = "none";
    $("#authMsg1").textContent = "";
    $("#authMsg2").textContent = "";
    $("#loginPassword").value = "";
    $("#loginPasswordConfirm").value = "";
    $("#loginUsername").focus();
  };

  App.handleCheckAccount = async function () {
    const username = $("#loginUsername").value.trim().toLowerCase();
    $("#authMsg1").textContent = "";
    if (!/^[a-z0-9_]{3,20}$/.test(username)) {
      $("#authMsg1").textContent = "帳號須為 3～20 個英文、數字或底線";
      return;
    }
    $("#btnCheckAccount").disabled = true;
    try {
      const res = await App.api("check_account", { username });
      if (res.status === "not_found") {
        $("#authMsg1").textContent = "找不到此帳號，請確認拼字或向管理員申請建立帳號。";
        return;
      }
      if (res.status === "disabled") {
        $("#authMsg1").textContent = "此帳號已被管理員停用。";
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
      $("#authMsg2").textContent = "";
      const roleLabel = authPending.role === "admin" ? "👑 管理員" : "👨‍🚀 學員";

      if (authPending.mode === "setup") {
        $("#authWelcome").innerHTML = `👋 歡迎 ${esc(authPending.displayName)}（${roleLabel}）！<br><small style="color:#fbbf24">這是您首次登入（或密碼已重設），請設定專屬密碼：</small>`;
        $("#loginPasswordLabel").textContent = "設定新密碼（至少 6 碼）";
        $("#confirmPasswordWrap").style.display = "grid";
        $("#btnSubmitAuth").textContent = "設定密碼並進入星域";
      } else {
        $("#authWelcome").innerHTML = `歡迎歸隊，${esc(authPending.displayName)}（${roleLabel}）`;
        $("#loginPasswordLabel").textContent = "請輸入密碼";
        $("#confirmPasswordWrap").style.display = "none";
        $("#btnSubmitAuth").textContent = "登入星域";
      }
      $("#loginPassword").focus();
    } catch (err) {
      $("#authMsg1").textContent = err.message;
    } finally {
      $("#btnCheckAccount").disabled = false;
    }
  };

  App.handleSubmitAuth = async function () {
    const password = $("#loginPassword").value;
    const confirmPwd = $("#loginPasswordConfirm").value;
    $("#authMsg2").textContent = "";

    if (password.length < 6) {
      $("#authMsg2").textContent = "密碼長度至少需要 6 個字元";
      return;
    }
    if (authPending.mode === "setup" && password !== confirmPwd) {
      $("#authMsg2").textContent = "兩次輸入的密碼不一致，請重新確認";
      return;
    }

    $("#btnSubmitAuth").disabled = true;
    try {
      const action = authPending.mode === "setup" ? "setup_password" : "login";
      const res = await App.api(action, { username: authPending.username, password });
      App.applySessionPayload(res);
      App.setConnection("同步星域資料…", false);
      await App.initWorldRealtime();
      App.centerOnHome();
    } catch (err) {
      $("#authMsg2").textContent = err.message;
    } finally {
      $("#btnSubmitAuth").disabled = false;
    }
  };

  App.tryRestoreSession = async function () {
    if (!state.token) {
      $("#authOverlay").classList.remove("hidden");
      App.showAuthStep1();
      return;
    }
    App.setConnection("驗證指揮官權限…", false);
    try {
      const res = await App.api("me");
      App.applySessionPayload(res);
      await App.initWorldRealtime();
      App.centerOnHome();
    } catch {
      state.token = "";
      localStorage.removeItem(App.SESSION_STORAGE_KEY);
      localStorage.removeItem("island_quest_session_v2");
      App.setConnection("待登入…", false);
      $("#authOverlay").classList.remove("hidden");
      App.showAuthStep1();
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
      if (p1.length < 6) { msg.textContent = "新密碼長度至少需 6 碼"; return; }
      if (p1 !== p2) { msg.textContent = "兩次輸入的新密碼不一致"; return; }
      try {
        await App.api("change_own_password", { current_password: cur, new_password: p1 });
        msg.classList.add("ok"); msg.textContent = "✅ 密碼已更新成功！";
        setTimeout(App.closeModal, 900);
      } catch (err) {
        msg.classList.remove("ok"); msg.textContent = err.message;
      }
    };
  };

  App.handleLogout = async function () {
    if (!confirm("確定要登出目前帳號嗎？")) return;
    try { await App.api("logout"); } catch {}
    if (App.presenceChannel) {
      await App.presenceChannel.untrack().catch(() => {});
      await App.supabaseClient.removeChannel(App.presenceChannel).catch(() => {});
      App.presenceChannel = null;
    }
    if (App.realtimeChannel) {
      await App.supabaseClient.removeChannel(App.realtimeChannel).catch(() => {});
      App.realtimeChannel = null;
    }
    state.token = "";
    state.playerId = null;
    state.username = "";
    state.role = "student";
    state.homeTile = null;
    state.selected = null;
    localStorage.removeItem(App.SESSION_STORAGE_KEY);
    localStorage.removeItem("island_quest_session_v2");
    App.closeSectorCard();
    App.setConnection("已登出", false);
    $("#onlineCount").textContent = `在線 0/${CONFIG.MAX_ONLINE}`;
    App.updateHUD();
    $("#authOverlay").classList.remove("hidden");
    App.showAuthStep1();
  };
})(window.StarSector);
