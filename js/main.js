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

    // 頂部導覽列
    bindClick("#btnQuickAddUser", () => App.openAdminPanel("add_user"));
    bindClick("#btnQuickBulkUser", () => App.openAdminPanel("bulk_users"));
    bindClick("#btnAdminPanel", () => App.openAdminPanel("accounts"));
    bindClick("#btnTeacherPanel", () => App.openTeacherPanel("assignments"));
    bindClick("#btnAnnouncements", () => App.openAnnouncementsModal(false));
    bindClick("#btnAssignments", () => App.openAssignmentsModal());
    bindClick("#btnWorldList", () => App.openWorldListModal());
    bindClick("#btnBattleLogs", () => App.openBattleLogsModal());
    bindClick("#btnGuilds", () => App.openGuildsModal("my"));
    bindClick("#btnLeaderboard", () => App.openLeaderboardModal("player"));
    bindClick("#btnGuide", () => App.openGuideModal());
    bindClick("#btnChangePwd", App.openChangeOwnPassword);
    bindClick("#logout", App.handleLogout);

    // 音效靜音切換
    const muteBtn = $("#btnToggleMute");
    if (muteBtn) {
      const syncMuteIcon = () => {
        const muted = Boolean(App.sfx?.isMuted?.());
        muteBtn.textContent = muted ? "🔇" : "🔊";
        muteBtn.title = muted ? "取消靜音" : "切換靜音";
      };
      syncMuteIcon();
      muteBtn.onclick = () => {
        if (App.sfx?.toggleMute) App.sfx.toggleMute();
        syncMuteIcon();
        if (!App.sfx?.isMuted?.()) App.sfx?.click?.();
      };
    }

    // YouTube 歌單背景音樂控制
    const bgmBtn = $("#btnToggleBgm");
    const nextBgmBtn = $("#btnNextBgm");
    if (bgmBtn) {
      const syncBgmUI = () => {
        const on = Boolean(App.bgm?.isOn?.());
        bgmBtn.textContent = on ? "🎵" : "🔕";
        bgmBtn.title = on ? "關閉背景音樂" : "開啟背景音樂";
        bgmBtn.style.opacity = on ? "1" : "0.65";
        if (nextBgmBtn) nextBgmBtn.style.display = on ? "" : "none";
      };
      syncBgmUI();
      if (App.bgm?.onChange) App.bgm.onChange(syncBgmUI);
      bgmBtn.onclick = () => {
        if (App.bgm?.toggle) App.bgm.toggle();
        syncBgmUI();
      };
      if (nextBgmBtn) {
        nextBgmBtn.onclick = () => {
          if (App.bgm?.next) App.bgm.next();
          App.sfx?.click?.();
        };
      }
    }

    // 資源列與快速操作
    bindClick("#btnClaimSync", App.handleClaimSync);
    bindClick("#btnHomeQuiz", App.openHomeQuizModal);
    bindClick("#btnRecruitQuick", App.openRecruitQuickModal);

    // 攻城列操作
    bindClick("#btnSiegeQuizBoost", App.triggerSiegeQuizBoost);
    bindClick("#btnSiegeRetreat", () => {
      if (state.siege && confirm("確定要立即撤軍並結算已掠奪的戰利品嗎？")) {
        App.finishSiegeEarly(true, "retreat");
      }
    });

    // 右上地圖控制（含 2D / 2.5D 視角與左右拖曳傾斜滑桿）
    const tiltSlider = $("#tiltSlider");
    const tiltLabel = $("#tiltValueLabel");
    const syncModeBtns = () => {
      const cur = App.getRenderMode ? App.getRenderMode() : "2.5d";
      document.querySelectorAll("[data-rmode]").forEach((b) => {
        b.classList.toggle("active", b.dataset.rmode === cur);
      });
      const ty = App.getTiltY ? App.getTiltY() : (cur === "2d" ? 1.0 : 0.72);
      const pct = Math.round(ty * 100);
      if (tiltSlider) tiltSlider.value = String(pct);
      if (tiltLabel) tiltLabel.textContent = pct >= 99 ? "2D" : `${pct}%`;
    };
    document.querySelectorAll("[data-rmode]").forEach((btn) => {
      btn.onclick = () => {
        if (btn.dataset.rmode === "2.5d" && App.getTiltY && App.getTiltY() >= 0.99 && App.setTiltY) {
          App.setTiltY(0.72);
        } else if (App.setRenderMode) {
          App.setRenderMode(btn.dataset.rmode);
        }
        syncModeBtns();
        App.sfx?.click?.();
      };
    });
    if (tiltSlider) {
      tiltSlider.oninput = (e) => {
        const val = Number(e.target.value) / 100;
        if (App.setTiltY) App.setTiltY(val);
        syncModeBtns();
      };
    }
    syncModeBtns();

    bindClick("#goHome", () => { if (App.centerOnHome) App.centerOnHome(); });
    bindClick("#btnRefreshWorld", async () => {
      const btn = $("#btnRefreshWorld");
      if (btn) btn.disabled = true;
      try {
        await App.loadWorldKingdoms();
      } catch (err) {
        alert(err.message);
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
