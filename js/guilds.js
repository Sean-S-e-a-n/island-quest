"use strict";

/* ============================================================
   js/guilds.js — 強制班級公會 ＋ 分享碼自訂公會（最多3個、不限人數、跨班同盟）
============================================================ */
(function (App) {
  const { $, esc, state, CONFIG } = App;

  App.refreshGuilds = async function () {
    const res = await App.api("get_guilds_overview");
    if (res.guilds) state.guilds = res.guilds;
    App.updateHUD();
    App.renderMap();
    return state.guilds;
  };

  App.openGuildsModal = async function (tab = "my") {
    App.openModal(
      "🤝 星際公會與外交同盟",
      `<div class="tabs">
         <button class="tab-btn ${tab === "my" ? "active" : ""}" id="gTabMy">🛡️ 我的公會 (${(state.guilds.my_guilds || []).length}/${CONFIG.MAX_CUSTOM_GUILDS})</button>
         <button class="tab-btn ${tab === "allies" ? "active" : ""}" id="gTabAllies">🤝 同盟名單 (${(state.guilds.ally_ids || []).length} 人)</button>
       </div>
       <div id="guildBody"><p class="info-text">載入公會與外交資料中…</p></div>`,
      true
    );
    $("#gTabMy").onclick = () => App.openGuildsModal("my");
    $("#gTabAllies").onclick = () => App.openGuildsModal("allies");

    try {
      await App.refreshGuilds();
      if (tab === "my") renderMyGuildsTab();
      else renderAlliesTab();
    } catch (err) {
      $("#guildBody").innerHTML = `<p class="info-text" style="color:#fb7185">${esc(err.message)}</p>`;
    }
  };

  function renderMyGuildsTab() {
    const myGuilds = state.guilds.my_guilds || [];
    const canJoinMore = myGuilds.length < CONFIG.MAX_CUSTOM_GUILDS;

    const guildsHtml = myGuilds.map((g) => `
      <div class="guild-card" style="border-left:4px solid ${esc(g.color || "#38bdf8")}">
       <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        <div>
         <b style="font-size:16px;color:#f8fafc">${esc(g.name)}</b>
         <span class="pill ${g.my_role === "leader" ? "admin" : "student"}" style="margin-left:6px">${g.my_role === "leader" ? "會長" : "成員"}</span>
         <span class="pill ok" style="margin-left:4px">${g.member_count} 位成員（不限人數）</span>
        </div>
        <div class="actions-inline">
         <span class="invite-code-box" title="把此分享碼交給其他同學即可加入">
          <span>${esc(g.invite_code)}</span>
          <button class="secondary sm-btn" data-copycode="${esc(g.invite_code)}">複製分享碼</button>
         </span>
         <button class="danger sm-btn" data-leaveguild="${esc(g.id)}" data-gname="${esc(g.name)}">退出公會</button>
        </div>
       </div>
       <div style="margin-top:8px;font-size:12px;color:#cbd5e1">
        成員：${(g.members || []).map((m) => `<span class="pill student" style="margin:2px 4px 2px 0">${esc(m.display_name)}${m.class_name ? `(${esc(m.class_name)})` : ""}</span>`).join("")}
       </div>
      </div>
    `).join("");

    $("#guildBody").innerHTML = `
      <div class="admin-card">
       <h3>🏫 強制班級公會（系統綁定）</h3>
       <p class="info-text" style="margin:0">
        目前所屬班級：<span class="pill admin" style="font-size:13px">${esc(state.className || "未分班")}</span>
        <br><small style="color:#94a3b8">• 班級公會代表全班參與「班級星域爭霸榜」競爭，無法退出。<br>• <b>攻防規則</b>：同班同學若沒有加入同一個自訂公會，仍可互相切磋搶地；凡加入<b>同一個自訂公會</b>即成為盟友，彼此<b>禁止互打且軌道脈衝砲不誤傷</b>。</small>
       </p>
      </div>

      <div class="admin-card">
       <h3>🛡️ 我加入的自訂公會（${myGuilds.length} / ${CONFIG.MAX_CUSTOM_GUILDS}，可跨班、成員不限人數）</h3>
       ${guildsHtml || `<p class="info-text" style="color:#94a3b8">尚未加入任何自訂公會。你可以在下方輸入 6 碼分享碼加入好友公會，或自己創立一個新公會！</p>`}
      </div>

      <div class="row-grid">
       <div class="admin-card" style="margin:0">
        <h3>🔑 輸入分享碼加入自訂公會</h3>
        <div class="field" style="margin-top:4px">
         <label>6 碼公會分享碼</label>
         <input id="joinGuildCode" maxlength="6" placeholder="例如 ST7K2M" style="text-transform:uppercase;letter-spacing:2px;font-weight:800">
        </div>
        <button class="primary" id="btnJoinGuild" ${canJoinMore ? "" : "disabled"}>加入公會</button>
        <div id="joinGuildMsg" class="auth-msg"></div>
       </div>

       <div class="admin-card" style="margin:0">
        <h3>✨ 創立新自訂公會（花費 ${CONFIG.GUILD_CREATE_COST} 信用點）</h3>
        <div class="row-grid">
         <div class="field" style="margin:4px 0"><label>公會名稱（2～24 字）</label><input id="newGuildName" maxlength="24" placeholder="例如 獵戶座聯盟"></div>
         <div class="field" style="margin:4px 0"><label>公會徽章色</label><input id="newGuildColor" type="color" value="#38bdf8" style="height:40px;padding:3px"></div>
        </div>
        <button class="emerald-btn" id="btnCreateGuild" ${canJoinMore ? "" : "disabled"}>創立並產生分享碼</button>
        <div id="createGuildMsg" class="auth-msg"></div>
       </div>
      </div>
    `;

    document.querySelectorAll("[data-copycode]").forEach((btn) => {
      btn.onclick = async () => {
        try {
          await navigator.clipboard.writeText(btn.dataset.copycode);
          btn.textContent = "已複製 ✓";
          setTimeout(() => { btn.textContent = "複製分享碼"; }, 1200);
        } catch {
          prompt("請手動複製分享碼：", btn.dataset.copycode);
        }
      };
    });

    document.querySelectorAll("[data-leaveguild]").forEach((btn) => {
      btn.onclick = async () => {
        if (!confirm(`確定要退出自訂公會「${btn.dataset.gname}」嗎？退出後將解除與該公會成員的互不侵犯同盟。`)) return;
        try {
          const res = await App.api("leave_guild", { guild_id: btn.dataset.leaveguild });
          if (res.guilds) state.guilds = res.guilds;
          App.updateHUD();
          App.renderMap();
          App.openGuildsModal("my");
        } catch (err) {
          alert(err.message);
        }
      };
    });

    $("#btnJoinGuild").onclick = async () => {
      const msg = $("#joinGuildMsg");
      msg.textContent = "";
      try {
        const res = await App.api("join_guild", { invite_code: $("#joinGuildCode").value });
        if (res.guilds) state.guilds = res.guilds;
        App.updateHUD();
        App.renderMap();
        alert(`🎉 已成功加入公會「${res.joined_guild}」！`);
        App.openGuildsModal("my");
      } catch (err) {
        msg.textContent = err.message;
      }
    };

    $("#btnCreateGuild").onclick = async () => {
      const msg = $("#createGuildMsg");
      msg.textContent = "";
      try {
        const res = await App.api("create_guild", {
          name: $("#newGuildName").value,
          color: $("#newGuildColor").value
        });
        if (Number.isFinite(res.coins)) state.coins = res.coins;
        if (res.guilds) state.guilds = res.guilds;
        App.updateHUD();
        App.renderMap();
        alert(`🎉 公會「${res.guild.name}」建立成功！\n分享碼：${res.guild.invite_code}\n快把這組 6 碼分享給好友加入吧！`);
        App.openGuildsModal("my");
      } catch (err) {
        msg.textContent = err.message;
      }
    };
  }

  function renderAlliesTab() {
    const allyMap = state.guilds.ally_guild_map || {};
    const ids = Object.keys(allyMap);
    const rows = ids.map((uid) => {
      const name = App.getPlayerDisplayName(uid);
      const cls = App.getPlayerClassName(uid);
      const guilds = allyMap[uid] || [];
      return `<tr>
        <td><b>🤝 ${esc(name)}</b></td>
        <td>${esc(cls)}</td>
        <td>${guilds.map((g) => `<span class="pill student" style="margin-right:4px">${esc(g)}</span>`).join("")}</td>
        <td><span class="pill ok">互不攻擊・砲塔不誤傷</span></td>
      </tr>`;
    }).join("");

    $("#guildBody").innerHTML = `
      <div class="admin-card">
       <h3>🤝 目前有效的外交盟友（共 ${ids.length} 位）</h3>
       <p class="info-text" style="margin-top:0;font-size:13px">只要與對方處於任一個共同自訂公會，星圖上會標示 <b>🤝</b>，雙方無法互相攻擊，軌道脈衝砲也不會對其造成傷害。</p>
       <div class="table-wrap">
        <table>
         <thead><tr><th>盟友指揮官</th><th>所屬班級</th><th>共同自訂公會</th><th>外交狀態</th></tr></thead>
         <tbody>${rows || `<tr><td colspan="4" style="text-align:center;padding:18px;color:#94a3b8">目前還沒有盟友，快加入或建立自訂公會吧！</td></tr>`}</tbody>
        </table>
       </div>
      </div>
    `;
  }
})(window.StarSector);
