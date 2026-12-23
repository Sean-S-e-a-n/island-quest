"use strict";

/* ============================================================
   js/main.js — 應用程式啟動入口與全域事件綁定
============================================================ */
(function (App) {
  const { $, esc, state, CONFIG } = App;

  function init() {
    App.initMapCanvas();
    App.bindMapInteractions();

    // 登入流程按鈕
    $("#btnCheckAccount").onclick = App.handleCheckAccount;
    $("#loginUsername").addEventListener("keydown", (e) => { if (e.key === "Enter") App.handleCheckAccount(); });
    $("#btnBackStep1").onclick = App.showAuthStep1;
    $("#btnSubmitAuth").onclick = App.handleSubmitAuth;
    $("#loginPassword").addEventListener("keydown", (e) => { if (e.key === "Enter") App.handleSubmitAuth(); });
    $("#loginPasswordConfirm").addEventListener("keydown", (e) => { if (e.key === "Enter") App.handleSubmitAuth(); });

    // 頂部導覽列
    $("#btnQuickAddUser").onclick = () => App.openAdminPanel("add_user");
    $("#btnQuickBulkUser").onclick = () => App.openAdminPanel("bulk_users");
    $("#btnAdminPanel").onclick = () => App.openAdminPanel("accounts");
    $("#btnClaimIncome").onclick = App.handleClaimIncome;
    $("#btnGuilds").onclick = () => App.openGuildsModal("my");
    $("#btnLeaderboard").onclick = () => App.openLeaderboardModal("class");
    $("#btnSettings").onclick = App.openSettingsModal;
    $("#btnGuide").onclick = App.openGuideModal;
    $("#btnChangePwd").onclick = App.openChangeOwnPassword;
    $("#logout").onclick = App.handleLogout;

    // 右上星圖控制
    $("#btnToggleView").onclick = () => {
      state.viewMode = state.viewMode === "tactical" ? "class" : "tactical";
      App.updateHUD();
      App.renderMap();
    };
    $("#goHome").onclick = App.centerOnHome;
    $("#zoomIn").onclick = () => { App.view.scale = Math.min(CONFIG.ZOOM_MAX, App.view.scale * 1.15); App.renderMap(); };
    $("#zoomOut").onclick = () => { App.view.scale = Math.max(CONFIG.ZOOM_MIN, App.view.scale / 1.15); App.renderMap(); };

    // 指揮官狀態卡互動
    $("#editPlayer").onclick = () => {
      App.openModal("修改指揮官名稱", `<div class="field"><label>顯示名稱</label><input id="newName" maxlength="30" value="${esc(state.name)}"></div><button class="primary" id="savePlayer">儲存</button>`);
      $("#savePlayer").onclick = async () => {
        state.name = $("#newName").value.trim() || state.username;
        App.updateHUD();
        await App.savePlayerState().catch(console.error);
        App.closeModal();
      };
    };
    $("#playerAvatar").onclick = () => {
      state.avatar = (state.avatar + 1) % 5;
      App.updateHUD();
      App.savePlayerState().catch(console.error);
    };

    // 星區戰術卡 & 彈窗關閉
    $("#closeSectorCard").onclick = App.closeSectorCard;
    $("#closeModal").onclick = App.closeModal;
    $("#modal").addEventListener("click", (e) => { if (e.target === $("#modal")) App.closeModal(); });

    window.addEventListener("resize", App.resizeMap);
    App.resizeMap();
    App.updateHUD();
    App.tryRestoreSession();
    setInterval(App.tickEnergyAndIncome, 10000);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})(window.StarSector);
