"use strict";

/* ============================================================
   js/main.js — 《六角王國｜HEX REALM》應用程式啟動入口與全域事件綁定
============================================================ */
(function (App) {
  const { $, esc, state, CONFIG } = App;

  const BANNER_COLORS = App.BANNER_COLORS || [
    "#2563eb", "#dc2626", "#7c3aed", "#d97706",
    "#0d9488", "#db2777", "#4f46e5", "#ea580c"
  ];

  function bindClick(selector, handler) {
    const el = $(selector);
    if (el) el.onclick = handler;
  }

  function handleCloseModalSafe() {
    if (state.quiz && typeof state.quiz.onClose === "function") {
      try { state.quiz.onClose(); } catch {}
    }
    if (App.closeModal) App.closeModal();
  }

  function init() {
    if (App.initMapCanvas) App.initMapCanvas();
    if (App.bindMapInteractions) App.bindMapInteractions();

    // 登入流程
    bindClick("#btnCheckAccount", App.handleCheckAccount);
    const uInput = $("#loginUsername");
    if (uInput) uInput.addEventListener("keydown", (e) => { if (e.key === "Enter") App.handleCheckAccount(); });
    bindClick("#btnBackStep1", App.showAuthStep1);
    bindClick("#btnSubmitAuth", App.handleSubmitAuth);
    const pInput = $("#loginPassword");
    if (pInput) pInput.addEventListener("keydown", (e) => { if (e.key === "Enter") App.handleSubmitAuth(); });
    const pcInput = $("#loginPasswordConfirm");
    if (pcInput) pcInput.addEventListener("keydown", (e) => { if (e.key === "Enter") App.handleSubmitAuth(); });

    // 左上角可收合絲滑主選單控制
    const menuBtn = $("#btnMenuToggle");
    const navDrawer = $("#navDrawer");
    const setDrawerOpen = (open) => {
      if (!menuBtn || !navDrawer) return;
      menuBtn.classList.toggle("open", open);
      navDrawer.classList.toggle("open", open);
      menuBtn.setAttribute("aria-expanded", open ? "true" : "false");
      navDrawer.setAttribute("aria-hidden", open ? "false" : "true");
    };
    if (menuBtn && navDrawer) {
      menuBtn.onclick = (e) => {
        e.stopPropagation();
        App.sfx?.click?.();
        setDrawerOpen(!navDrawer.classList.contains("open"));
      };
      navDrawer.addEventListener("click", (e) => {
        if (e.target.closest("button")) setDrawerOpen(false);
      });
      document.addEventListener("pointerdown", (e) => {
        if (navDrawer.classList.contains("open") && !e.target.closest("#topbar")) setDrawerOpen(false);
      });
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && navDrawer.classList.contains("open")) setDrawerOpen(false);
      });
    }

    // 頂部導覽列（收合於左上角選單內）
    bindClick("#btnAdminPanel", () => App.openAdminPanel("accounts"));
    bindClick("#btnHackerConsole", () => App.openHackerConsole && App.openHackerConsole());
    bindClick("#btnTeacherPanel", () => App.openTeacherPanel("assignments"));
    bindClick("#btnAnnouncements", () => App.openAnnouncementsModal(false));
    bindClick("#btnAssignments", () => App.openAssignmentsModal());
    bindClick("#btnDailyQuests", () => App.openDailyQuestsModal("quests"));
    bindClick("#btnShop", () => App.openShopModal());
    bindClick("#btnBattleLogs", () => App.openBattleLogsModal());
    bindClick("#btnGuilds", () => App.openGuildsModal("my"));
    bindClick("#btnLeaderboard", () => App.openLeaderboardModal("world"));
    bindClick("#btnGuide", () => App.openGuideModal());
    bindClick("#btnChangePwd", App.openChangeOwnPassword);
    bindClick("#logout", App.handleLogout);

    // 音效靜音切換
    const muteBtn = $("#btnToggleMute");
    if (muteBtn) {
      const syncMuteIcon = () => {
        const muted = Boolean(App.sfx?.isMuted?.());
        muteBtn.textContent = muted ? "🔇 靜音" : "🔊 音效";
        muteBtn.title = muted ? "取消靜音" : "切換靜音";
      };
      syncMuteIcon();
      muteBtn.onclick = () => {
        if (App.sfx?.toggleMute) App.sfx.toggleMute();
        syncMuteIcon();
        if (!App.sfx?.isMuted?.()) App.sfx?.click?.();
      };
    }

    // 背景音樂開關
    const bgmBtn = $("#btnToggleBgm");
    if (bgmBtn) {
      const syncBgmUI = () => {
        const on = Boolean(App.bgm?.isOn?.());
        bgmBtn.textContent = on ? "🎵 音樂" : "🔕 關樂";
        bgmBtn.title = on ? "關閉背景音樂" : "開啟背景音樂";
        bgmBtn.style.opacity = on ? "1" : "0.65";
      };
      syncBgmUI();
      if (App.bgm?.onChange) App.bgm.onChange(syncBgmUI);
      bgmBtn.onclick = () => {
        if (App.bgm?.toggle) App.bgm.toggle();
        syncBgmUI();
      };
    }

    // 資源列核心動作
    bindClick("#btnHomeQuiz", App.openHomeQuizModal);

    // 攻城列操作
    bindClick("#btnSiegeQuizBoost", App.triggerSiegeQuizBoost);
    bindClick("#btnSiegeRetreat", async () => {
      if (!state.siege) return;
      const cap = state.siege.broken ? state.siege.broken.size : 0;
      const msg = cap > 0
        ? `已攻下 ${cap} 格目標土地，確定立刻收兵並將領土劃入王國版圖嗎？`
        : "目前尚未奪下任何土地，確定要撤軍嗎？";
      const ok = App.confirmModal
        ? await App.confirmModal(msg, {
          title: cap > 0 ? "收兵奪地確認" : "撤軍確認",
          okText: cap > 0 ? "收兵奪地" : "確定撤軍",
          danger: cap === 0
        })
        : confirm(msg);
      if (ok) {
        App.finishSiegeEarly(true, cap > 0 ? "partial" : "defeat");
      }
    });

    // 右上精簡控制列（👑 回首都、🌗 日夜光影、⚙️ 設定浮層）
    const btn3dTime = $("#btn3dTime");
    const settingsBtn = $("#btnMapSettings");
    const settingsPop = $("#mapSettingsPopover");
    const setSettingsOpen = (open) => {
      if (!settingsBtn || !settingsPop) return;
      settingsPop.classList.toggle("hidden", !open);
      settingsBtn.setAttribute("aria-expanded", open ? "true" : "false");
    };
    if (settingsBtn && settingsPop) {
      settingsBtn.onclick = (e) => {
        e.stopPropagation();
        App.sfx?.click?.();
        setSettingsOpen(settingsPop.classList.contains("hidden"));
      };
      document.addEventListener("pointerdown", (e) => {
        if (!settingsPop.classList.contains("hidden") && !e.target.closest("#mapControls")) {
          setSettingsOpen(false);
        }
      });
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape" && !settingsPop.classList.contains("hidden")) setSettingsOpen(false);
      });
    }

    const getTimeIcon = () => {
      const tod = App.get3DTimeOfDay ? App.get3DTimeOfDay() : "cycle";
      if (tod === "cycle") return "🌗";
      if (tod === "sunset" || tod === "dusk") return "🌇";
      if (tod === "night") return "🌙";
      return "☀️";
    };
    const getTimeLabel = () => {
      const tod = App.get3DTimeOfDay ? App.get3DTimeOfDay() : "cycle";
      if (tod === "cycle") return "🌗 日夜循環 (20分/天)";
      if (tod === "sunset" || tod === "dusk") return "🌇 強制：黃金夕陽";
      if (tod === "night") return "🌙 強制：星夜城堡";
      return "☀️ 強制：晴朗日光";
    };
    const showTimeToast = () => {
      let toast = $("#timeModeToast");
      if (!toast) {
        toast = document.createElement("div");
        toast.id = "timeModeToast";
        toast.style.cssText =
          "position:fixed;top:72px;left:50%;transform:translateX(-50%);z-index:260;padding:8px 16px;border-radius:16px;background:rgba(15,23,42,0.84);color:#f8fafc;font-size:13px;font-weight:800;backdrop-filter:blur(14px);box-shadow:0 8px 24px rgba(0,0,0,0.22);pointer-events:none;transition:opacity 0.25s ease;";
        document.body.appendChild(toast);
      }
      toast.textContent = getTimeLabel();
      toast.style.opacity = "1";
      clearTimeout(toast._t);
      toast._t = setTimeout(() => { toast.style.opacity = "0"; }, 1700);
    };
    const sync3dTimeIcon = () => {
      if (btn3dTime) {
        const m = App.get3DTimeOfDay ? App.get3DTimeOfDay() : "cycle";
        if (App.timeIconSvg) {
          btn3dTime.innerHTML = App.timeIconSvg(m);
        } else {
          btn3dTime.textContent = getTimeIcon();
        }
        btn3dTime.title = `${getTimeLabel()}（點擊切換循環／強制固定時段）`;
      }
    };
    const syncModeBtns = () => {
      const cur = App.getRenderMode ? App.getRenderMode() : "3d";
      document.querySelectorAll("[data-rmode]").forEach((b) => {
        b.classList.toggle("active", b.dataset.rmode === cur);
      });
      if (btn3dTime) btn3dTime.style.display = cur === "3d" ? "" : "none";
      sync3dTimeIcon();
    };
    if (btn3dTime) {
      btn3dTime.onclick = () => {
        App.cycle3DTimeOfDay?.();
        sync3dTimeIcon();
        showTimeToast();
        App.sfx?.click?.();
      };
    }
    bindClick("#btnPhotoShot", () => {
      setSettingsOpen(false);
      App.captureKingdomPhoto?.();
      App.sfx?.click?.();
    });
    document.querySelectorAll("[data-rmode]").forEach((btn) => {
      btn.onclick = () => {
        const target = btn.dataset.rmode === "2d" ? "2d" : "3d";
        if (App.setRenderMode) App.setRenderMode(target);
        syncModeBtns();
        App.sfx?.click?.();
      };
    });
    syncModeBtns();

    bindClick("#goHome", () => { if (App.centerOnHome) App.centerOnHome(); });
    bindClick("#btnRefreshWorld", async () => {
      const btn = $("#btnRefreshWorld");
      if (btn) btn.disabled = true;
      try {
        await App.handleClaimSync?.();
        await App.loadWorldKingdoms();
      } catch (err) {
        (App.toast || alert)(err.message, "error");
      } finally {
        if (btn) btn.disabled = false;
      }
    });
    bindClick("#zoomIn", () => {
      const zMax = CONFIG.ZOOM_MAX || 1.9;
      App.view.zoom = Math.min(zMax, App.view.zoom * 1.15);
      if (App.renderMap) App.renderMap();
    });
    bindClick("#zoomOut", () => {
      const zMin = CONFIG.ZOOM_MIN || 0.38;
      App.view.zoom = Math.max(zMin, App.view.zoom / 1.15);
      if (App.renderMap) App.renderMap();
    });

    // 手機／平板底部懸浮 Dock 與精簡九宮格選單
    bindClick("#mobQuiz", () => { App.sfx?.click?.(); App.openHomeQuizModal(); });
    bindClick("#mobAssign", () => { App.sfx?.click?.(); App.openAssignmentsModal(); });
    bindClick("#mobWorld", () => { App.sfx?.click?.(); App.openLeaderboardModal("world"); });
    bindClick("#mobGuild", () => { App.sfx?.click?.(); App.openGuildsModal("my"); });
    bindClick("#mobMore", () => {
      App.sfx?.click?.();
      const isAdmin = state.role === "admin";
      const isTeacher = state.role === "teacher" || isAdmin;
      const muted = Boolean(App.sfx?.isMuted?.());
      const bgmOn = Boolean(App.bgm?.isOn?.());
      const curMode = App.getRenderMode ? App.getRenderMode() : "3d";
      const unread = Number(state.unreadBattles || 0);
      const dailyClaimable = Number($("#dailyQuestBadge")?.textContent || 0);
      const timeIcon = getTimeIcon();
      const myName = state.kingdom?.kingdom_name || state.kingdom?.name || state.name || state.username || "領主";

      App.openModal("☰ 王國選單", `
        <div class="mob-profile-strip">
          <div>
            <b>${esc(myName)}</b>
            <small>${esc(state.className || "未分班")} · ⬡ ${Object.keys(state.kingdom?.tiles || {}).length} 格 · 🔥 ${Number(state.kingdom?.streak || 0)}</small>
          </div>
          <button type="button" class="secondary sm-btn" id="mobEditName">✏️ 改名</button>
        </div>

        <div class="mob-view-strip">
          <div class="mob-seg" style="flex:1">
            <button type="button" class="mob-seg-btn ${curMode === "3d" ? "active" : ""}" data-mob-rmode="3d">3D 精緻</button>
            <button type="button" class="mob-seg-btn ${curMode === "2d" ? "active" : ""}" data-mob-rmode="2d">2D 極速</button>
          </div>
        </div>

        <div class="mob-grid">
          <button type="button" class="mob-tile" id="mobDailyQuests"><span>🏅</span><b>每日任務${dailyClaimable > 0 ? ` (${dailyClaimable})` : ""}</b></button>
          <button type="button" class="mob-tile accent" id="mobShop"><span>🛍️</span><b>商城</b></button>
          ${curMode === "3d" ? `<button type="button" class="mob-tile" id="mob3dTime"><span>${timeIcon}</span><b>光影</b></button>` : ""}
          <button type="button" class="mob-tile" id="mobPhotoShot"><span>📷</span><b>拍王國</b></button>
          <button type="button" class="mob-tile" id="mobGoHome"><span>👑</span><b>回首都</b></button>
          <button type="button" class="mob-tile" id="mobRefresh"><span>🔄</span><b>刷新同步</b></button>
          <button type="button" class="mob-tile" id="mobAnnounce"><span>📢</span><b>公告</b></button>
          <button type="button" class="mob-tile" id="mobBattles"><span>📜</span><b>戰報${unread > 0 ? ` (${unread})` : ""}</b></button>
          <button type="button" class="mob-tile" id="mobGuide"><span>📖</span><b>玩法說明</b></button>
          <button type="button" class="mob-tile" id="mobSfx"><span>${muted ? "🔇" : "🔊"}</span><b>${muted ? "已靜音" : "音效開"}</b></button>
          <button type="button" class="mob-tile" id="mobBgm"><span>${bgmOn ? "🎵" : "🔕"}</span><b>${bgmOn ? "音樂開" : "音樂關"}</b></button>
          <button type="button" class="mob-tile" id="mobPwd"><span>🔑</span><b>改密碼</b></button>
          ${isTeacher ? `<button type="button" class="mob-tile accent" id="mobTeacher"><span>👩‍🏫</span><b>教師作業台</b></button>` : ""}
          ${isAdmin ? `<button type="button" class="mob-tile accent" id="mobAdmin"><span>🛠</span><b>管理後台</b></button>` : ""}
          ${isAdmin ? `<button type="button" class="mob-tile" id="mobHacker" style="background:#06140e;border-color:#00ff88;color:#00ff88"><span>💻</span><b style="color:#00ff88">外掛終端</b></button>` : ""}
          <button type="button" class="mob-tile danger-tile" id="mobLogout"><span>🚪</span><b>登出</b></button>
        </div>
      `);

      bindClick("#mobDailyQuests", () => App.openDailyQuestsModal("quests"));
      bindClick("#mobShop", () => App.openShopModal());
      bindClick("#mob3dTime", () => {
        App.cycle3DTimeOfDay?.();
        sync3dTimeIcon();
        showTimeToast();
        App.sfx?.click?.();
        const el = $("#mob3dTime");
        if (el) el.innerHTML = `<span>${getTimeIcon()}</span><b>光影</b>`;
      });
      bindClick("#mobPhotoShot", () => {
        App.closeModal();
        App.sfx?.click?.();
        setTimeout(() => App.captureKingdomPhoto?.(), 160);
      });
      bindClick("#mobEditName", () => { App.closeModal(); setTimeout(() => $("#editPlayer")?.click(), 170); });
      bindClick("#mobGoHome", () => { App.closeModal(); App.centerOnHome?.(); });
      bindClick("#mobRefresh", async () => {
        App.closeModal();
        await App.handleClaimSync?.().catch(() => {});
        await App.loadWorldKingdoms?.().catch(() => {});
      });
      bindClick("#mobAnnounce", () => App.openAnnouncementsModal(false));
      bindClick("#mobBattles", () => App.openBattleLogsModal());
      bindClick("#mobGuide", () => App.openGuideModal());
      bindClick("#mobPwd", () => App.openChangeOwnPassword());
      bindClick("#mobTeacher", () => App.openTeacherPanel("assignments"));
      bindClick("#mobAdmin", () => App.openAdminPanel("accounts"));
      bindClick("#mobHacker", () => App.openHackerConsole && App.openHackerConsole());
      bindClick("#mobLogout", () => { App.closeModal(); App.handleLogout(); });

      bindClick("#mobSfx", () => {
        App.sfx?.toggleMute?.();
        const m = Boolean(App.sfx?.isMuted?.());
        const el = $("#mobSfx");
        if (el) el.innerHTML = `<span>${m ? "🔇" : "🔊"}</span><b>${m ? "已靜音" : "音效開"}</b>`;
        if ($("#btnToggleMute")) $("#btnToggleMute").textContent = m ? "🔇 靜音" : "🔊 音效";
      });
      bindClick("#mobBgm", () => {
        App.bgm?.toggle?.();
        const on = Boolean(App.bgm?.isOn?.());
        const el = $("#mobBgm");
        if (el) el.innerHTML = `<span>${on ? "🎵" : "🔕"}</span><b>${on ? "音樂開" : "音樂關"}</b>`;
        if ($("#btnToggleBgm")) $("#btnToggleBgm").textContent = on ? "🎵 音樂" : "🔕 關樂";
      });

      document.querySelectorAll("[data-mob-rmode]").forEach((b) => {
        b.onclick = () => {
          const m = b.dataset.mobRmode === "2d" ? "2d" : "3d";
          App.setRenderMode?.(m);
          syncModeBtns();
          const curM = App.getRenderMode?.() || m;
          document.querySelectorAll("[data-mob-rmode]").forEach((x) => x.classList.toggle("active", x.dataset.mobRmode === curM));
        };
      });
    });

    // 王國名稱與旗幟顏色編輯
    bindClick("#editPlayer", () => {
      const curName = state.kingdom?.kingdom_name || state.kingdom?.name || state.name || state.username;
      App.openModal("✏️ 編輯王國名稱", `
        <div class="field"><label>王國顯示名稱</label><input id="newKingdomName" maxlength="30" value="${esc(curName)}"></div>
        <button type="button" class="primary" id="saveKingdomName">儲存</button>
      `);
      bindClick("#saveKingdomName", async () => {
        const nextName = ($("#newKingdomName")?.value || "").trim() || state.username;
        state.name = nextName;
        if (state.kingdom) {
          state.kingdom.name = nextName;
          state.kingdom.kingdom_name = nextName;
        }
        App.updateHUD();
        if (App.renderMap) App.renderMap();
        try {
          await App.api("rename_kingdom", {
            name: nextName,
            kingdom_name: nextName,
            color: state.kingdom?.banner_color || state.kingdom?.color,
            banner_color: state.kingdom?.banner_color || state.kingdom?.color
          });
        } catch {}
        App.closeModal();
      });
    });

    bindClick("#kingdomBannerDot", async () => {
      if (!state.kingdom) return;
      const cur = state.kingdom.banner_color || state.kingdom.color || BANNER_COLORS[0];
      const idx = BANNER_COLORS.indexOf(cur);
      const nextColor = BANNER_COLORS[(idx + 1) % BANNER_COLORS.length];
      state.kingdom.color = nextColor;
      state.kingdom.banner_color = nextColor;
      App.updateHUD();
      if (App.renderMap) App.renderMap();
      try {
        await App.api("rename_kingdom", {
          name: state.kingdom.kingdom_name || state.kingdom.name,
          kingdom_name: state.kingdom.kingdom_name || state.kingdom.name,
          color: nextColor,
          banner_color: nextColor
        });
      } catch {}
    });

    // 領地卡片與彈窗關閉
    bindClick("#closeSectorCard", App.closeTileCard);
    bindClick("#closeModal", handleCloseModalSafe);
    const modal = $("#modal");
    if (modal) {
      modal.addEventListener("click", (e) => {
        if (e.target === modal) handleCloseModalSafe();
      });
    }

    // 全域鍵盤快捷操控：Esc 關閉浮層、Space 回主堡、2D 模式下 WASD/方向鍵與 +/- 操作
    window.addEventListener("keydown", (e) => {
      if (document.getElementById("glassConfirmOverlay")) return;
      const ae = document.activeElement;
      const inInput = ae && (ae.tagName === "INPUT" || ae.tagName === "TEXTAREA" || ae.tagName === "SELECT" || ae.isContentEditable);

      if (e.key === "Escape") {
        if (modal && !modal.classList.contains("hidden")) {
          e.preventDefault();
          handleCloseModalSafe();
          return;
        }
        if (settingsPop && !settingsPop.classList.contains("hidden")) {
          e.preventDefault();
          setSettingsOpen(false);
          return;
        }
        const drawer = $("#navDrawer");
        if (drawer && drawer.classList.contains("open")) {
          e.preventDefault();
          setDrawerOpen(false);
          return;
        }
        const sec = $("#sectorCard");
        if (sec && !sec.classList.contains("hidden")) {
          e.preventDefault();
          App.closeTileCard?.();
        }
        return;
      }

      if (inInput || e.ctrlKey || e.metaKey || e.altKey) return;
      const authOv = $("#authOverlay");
      if (authOv && !authOv.classList.contains("hidden")) return;
      if (modal && !modal.classList.contains("hidden")) return;

      if (e.code === "Space") {
        e.preventDefault();
        App.centerOnHome?.();
        return;
      }

      // 2D 視角鍵盤平移與縮放（3D 視角由 map3d.js 以 60fps 慣性處理）
      if (App.getRenderMode && App.getRenderMode() === "2d") {
        const step = 96 / (App.view?.zoom || 1);
        let moved2d = false;
        if (e.code === "KeyW" || e.code === "ArrowUp") { App.view.y -= step; moved2d = true; }
        else if (e.code === "KeyS" || e.code === "ArrowDown") { App.view.y += step; moved2d = true; }
        else if (e.code === "KeyA" || e.code === "ArrowLeft") { App.view.x -= step; moved2d = true; }
        else if (e.code === "KeyD" || e.code === "ArrowRight") { App.view.x += step; moved2d = true; }
        else if (e.code === "Equal" || e.code === "NumpadAdd") {
          App.view.zoom = Math.min(CONFIG.ZOOM_MAX, App.view.zoom * 1.15);
          moved2d = true;
        } else if (e.code === "Minus" || e.code === "NumpadSubtract") {
          App.view.zoom = Math.max(CONFIG.ZOOM_MIN, App.view.zoom * 0.87);
          moved2d = true;
        }
        if (moved2d) {
          if (e.code.startsWith("Arrow")) e.preventDefault();
          App.renderMap?.();
        }
      }
    });

    if (App.resizeMap) App.resizeMap();
    App.updateHUD();
    App.tryRestoreSession();
    setInterval(App.tickResources, 1000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})(window.HexRealm);
