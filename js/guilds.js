"use strict";

/* ============================================================
   js/guilds.js — 強制班級公會 ＋ 分享碼自訂公會（最多3個、不限人數、跨班同盟）
============================================================ */
(function (App) {
  const { $, esc, state, CONFIG } = App;

  function getKingdomName(uid) {
    if (uid === state.playerId) return state.kingdom?.kingdom_name || state.kingdom?.name || state.name || state.username;
    const k = App.worldKingdoms?.[uid];
    if (k?.kingdom_name || k?.name) return k.kingdom_name || k.name;
    if (App.getPlayerDisplayName) return App.getPlayerDisplayName(uid);
    return `王國 ${String(uid).slice(0, 4)}`;
  }

  function getKingdomClass(uid) {
    if (uid === state.playerId) return state.className || "未分班";
    const k = App.worldKingdoms?.[uid];
    if (k?.class_name) return k.class_name;
    if (App.getPlayerClassName) return App.getPlayerClassName(uid);
    return "未分班";
  }

  App.refreshGuilds = async function () {
    const res = await App.api("get_guilds_overview");
    if (res.guilds) state.guilds = res.guilds;
    if (App.updateHUD) App.updateHUD();
    if (App.renderMap) App.renderMap();
    return state.guilds;
  };

  App.openGuildsModal = async function (tab = "my") {
    const maxCustom = CONFIG.MAX_CUSTOM_GUILDS || 3;
    App.openModal(
      "🤝 王國公會與外交同盟",
      `<div class="tabs">
         <button class="tab-btn ${tab === "my" ? "active" : ""}" id="gTabMy">🛡️ 我的公會 (${(state.guilds?.my_guilds || []).length}/${maxCustom})</button>
         <button class="tab-btn ${tab === "allies" ? "active" : ""}" id="gTabAllies">🤝 同盟名單 (${(state.guilds?.ally_ids || []).length} 人)</button>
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
      $("#guildBody").innerHTML = `<p class="info-text" style="color:#dc2626">${esc(err.message)}</p>`;
    }
  };

  function renderMyGuildsTab() {
    const maxCustom = CONFIG.MAX_CUSTOM_GUILDS || 3;
    const createCost = CONFIG.GUILD_CREATE_COST ?? 200;
    const myGuilds = state.guilds?.my_guilds || [];
    const canJoinMore = myGuilds.length < maxCustom;

    const guildsHtml = myGuilds.map((g) => {
      const proposals = Array.isArray(g.proposals) ? g.proposals : [];
      const hasPendingPact = proposals.some((p) => p.kind === "defense_pact" && p.status === "pending");
      const hasCoalition = proposals.some((p) => p.kind === "coalition_war" && (p.status === "pending" || p.status === "active"));

      const pactCtrlHtml = g.defense_pact_active
        ? `<span class="pill ok">🛡️ 共同防守條約生效中（全體聯防）</span>`
        : (!hasPendingPact ? `<button type="button" class="emerald-btn sm-btn" data-propose-pact="${esc(g.id)}">🛡️ 發起共同防守條約</button>` : "");

      const warCtrlHtml = !hasCoalition
        ? `<button type="button" class="danger sm-btn" data-propose-war="${esc(g.id)}" data-gname="${esc(g.name)}">⚔️ 發起聯軍</button>`
        : "";

      const proposalsHtml = proposals.map((p) => {
        const labelHtml = p.kind === "defense_pact"
          ? `<span>🛡️ <b>共同防守條約</b> <small style="color:#64748b">（已同意 ${Number(p.approved_count || 0)}/${Number(p.required_count || 0)}）</small></span>`
          : `<span>⚔️ <b>聯軍出征 → ${esc(p.target_name || getKingdomName(p.target_account_id))}</b> <small style="color:#64748b">（總兵力 +${Number(p.total_coalition_soldiers || 0)}｜已同意 ${Number(p.approved_count || 0)}/${Number(p.required_count || 0)}）</small></span>`;

        let actionHtml = "";
        if (p.status === "pending" && !p.my_approved) {
          actionHtml = `
            <button type="button" class="emerald-btn sm-btn" data-resp-prop="${esc(p.id)}" data-dec="approve">✅ 同意簽署</button>
            <button type="button" class="secondary sm-btn" data-resp-prop="${esc(p.id)}" data-dec="reject">❌ 婉拒</button>
          `;
        } else if (p.status === "pending" && p.my_approved) {
          actionHtml = `<span class="pill off">⏳ 等待其餘成員同意</span>`;
        } else if (p.status === "active" && p.kind === "coalition_war") {
          const bonus = Math.max(0, Number(p.total_coalition_soldiers || 0) - Number((p.contributions || {})[state.playerId] || 0));
          actionHtml = `<button type="button" class="danger sm-btn" data-launch-coalition="${esc(p.id)}" data-target="${esc(p.target_account_id)}" data-bonus="${bonus}">⚔️ 發動聯軍總攻（+${bonus} 盟友兵）</button>`;
        }

        return `
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 10px;border-radius:10px;background:#f8fafc;border:1px solid #e2e8f0;font-size:13px">
            ${labelHtml}
            <div class="actions-inline">${actionHtml}</div>
          </div>
        `;
      }).join("");

      return `
      <div class="guild-card" style="border-left:4px solid ${esc(g.color || "#2563eb")}">
       <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
        <div>
         <b style="font-size:16px">${esc(g.name)}</b>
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
       <div style="margin-top:8px;font-size:12px;color:#475569">
        成員：${(g.members || []).map((m) => `<span class="pill student" style="margin:2px 4px 2px 0">${esc(m.display_name)}${m.class_name ? `(${esc(m.class_name)})` : ""}</span>`).join("")}
       </div>
       <div style="margin-top:10px;padding-top:10px;border-top:1px dashed #e2e8f0;display:flex;flex-direction:column;gap:8px">
        <div class="actions-inline" style="gap:8px">
         ${pactCtrlHtml}
         ${warCtrlHtml}
        </div>
        ${proposalsHtml}
       </div>
       <details class="guild-chat-details" data-gchat="${esc(g.id)}">
        <summary>💬 公會戰術留言板（最新 30 則）</summary>
        <div class="gchat-list" id="gchatList_${esc(g.id)}">
         <div class="gchat-empty">展開以載入最新戰術留言…</div>
        </div>
        <div class="gchat-quick">
         <button type="button" class="secondary sm-btn" data-gchat-quick="${esc(g.id)}" data-msg="📣 大家快同意聯軍！">📣 大家快同意聯軍！</button>
         <button type="button" class="secondary sm-btn" data-gchat-quick="${esc(g.id)}" data-msg="🛡️ 請求支援聯防！">🛡️ 請求支援聯防！</button>
        </div>
        <div class="gchat-bar">
         <input type="text" class="gchat-input" data-gchat-input="${esc(g.id)}" maxlength="200" placeholder="輸入戰術留言…" />
         <button type="button" class="primary sm-btn" data-gchat-send="${esc(g.id)}">發送</button>
         <button type="button" class="secondary sm-btn" data-gchat-refresh="${esc(g.id)}" title="重新整理留言" aria-label="重新整理留言">🔄</button>
        </div>
       </details>
      </div>
    `;
    }).join("");

    $("#guildBody").innerHTML = `
      <div class="admin-card">
       <h3>🏫 強制班級公會（系統綁定）</h3>
       <p class="info-text" style="margin:0">
        目前所屬班級：<span class="pill admin" style="font-size:13px">${esc(state.className || "未分班")}</span>
        <br><small style="color:#64748b">• 班級公會代表全班參與「班級爭霸榜」競爭，無法退出。<br>• <b>外交攻防規則</b>：同班同學若沒有加入同一個自訂公會，仍可互相出兵切磋；凡加入<b>同一個自訂公會</b>即成為盟友，彼此<b>禁止互打</b>。</small>
       </p>
      </div>

      <div class="admin-card">
       <h3>🛡️ 我加入的自訂公會（${myGuilds.length} / ${maxCustom}，可跨班、成員不限人數）</h3>
       ${guildsHtml || `<p class="info-text" style="color:#64748b">尚未加入任何自訂公會。你可以在下方輸入 6 碼分享碼加入好友公會，或自己創立一個新公會！</p>`}
      </div>

      <div class="row-grid">
       <div class="admin-card" style="margin:0">
        <h3>🔑 輸入分享碼加入自訂公會</h3>
        <div class="field" style="margin-top:4px">
         <label>6 碼公會分享碼</label>
         <input id="joinGuildCode" maxlength="6" placeholder="例如 HR7K2M" style="text-transform:uppercase;letter-spacing:2px;font-weight:800">
        </div>
        <button class="primary" id="btnJoinGuild" ${canJoinMore ? "" : "disabled"}>加入公會</button>
        <div id="joinGuildMsg" class="auth-msg"></div>
       </div>

       <div class="admin-card" style="margin:0">
        <h3>✨ 創立新自訂公會（花費 ${createCost} 金幣）</h3>
        <div class="row-grid">
         <div class="field" style="margin:4px 0"><label>公會名稱（2～24 字）</label><input id="newGuildName" maxlength="24" placeholder="例如 翡翠騎士團"></div>
         <div class="field" style="margin:4px 0"><label>公會徽章色</label><input id="newGuildColor" type="color" value="#2563eb" style="height:40px;padding:3px"></div>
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
        const ok = App.confirmModal
          ? await App.confirmModal(`確定要退出自訂公會「${btn.dataset.gname}」嗎？退出後將解除與該公會成員的互不侵犯同盟。`, { title: "退出公會", okText: "確定退出", danger: true })
          : confirm(`確定要退出自訂公會「${btn.dataset.gname}」嗎？退出後將解除與該公會成員的互不侵犯同盟。`);
        if (!ok) return;
        try {
          const res = await App.api("leave_guild", { guild_id: btn.dataset.leaveguild });
          if (res.guilds) state.guilds = res.guilds;
          if (App.updateHUD) App.updateHUD();
          if (App.renderMap) App.renderMap();
          App.openGuildsModal("my");
          App.toast?.(`已退出公會「${btn.dataset.gname}」`, "info");
        } catch (err) {
          App.toast?.(err.message, "error");
        }
      };
    });

    document.querySelectorAll("[data-propose-pact]").forEach((btn) => {
      btn.onclick = async () => {
        btn.disabled = true;
        try {
          const res = await App.api("propose_defense_pact", { guild_id: btn.dataset.proposePact });
          if (res.guilds) state.guilds = res.guilds;
          App.openGuildsModal("my");
        } catch (err) {
          (App.toast || alert)(err.message);
          btn.disabled = false;
        }
      };
    });

    document.querySelectorAll("[data-propose-war]").forEach((btn) => {
      btn.onclick = () => openCoalitionTargetModal(btn.dataset.proposeWar, btn.dataset.gname);
    });

    document.querySelectorAll("[data-resp-prop]").forEach((btn) => {
      btn.onclick = async () => {
        btn.disabled = true;
        try {
          const res = await App.api("respond_guild_proposal", {
            proposal_id: btn.dataset.respProp,
            decision: btn.dataset.dec
          });
          if (res.guilds) state.guilds = res.guilds;
          App.openGuildsModal("my");
        } catch (err) {
          (App.toast || alert)(err.message);
          btn.disabled = false;
        }
      };
    });

    document.querySelectorAll("[data-launch-coalition]").forEach((btn) => {
      btn.onclick = () => {
        const coalitionId = btn.dataset.launchCoalition;
        const targetId = btn.dataset.target;
        const bonusSoldiers = Math.max(0, Number(btn.dataset.bonus || 0));
        App.closeModal();
        if (App.startSiege) App.startSiege(targetId, { coalitionId, bonusSoldiers });
      };
    });

    function formatChatTime(ts) {
      if (!ts) return "";
      const d = new Date(ts);
      if (Number.isNaN(d.getTime())) return "";
      const mm = String(d.getMonth() + 1).padStart(2, "0");
      const dd = String(d.getDate()).padStart(2, "0");
      const hh = String(d.getHours()).padStart(2, "0");
      const mi = String(d.getMinutes()).padStart(2, "0");
      return `${mm}/${dd} ${hh}:${mi}`;
    }

    function renderGuildMessages(guildId, messages) {
      const box = document.getElementById(`gchatList_${guildId}`);
      if (!box) return;
      const list = Array.isArray(messages) ? messages : [];
      if (!list.length) {
        box.innerHTML = `<div class="gchat-empty">尚無戰術留言，發第一則訊息與盟友討論吧！</div>`;
        return;
      }
      box.innerHTML = list.map((m) => {
        const isMe = m.sender_id && m.sender_id === state.playerId;
        const sender = m.sender_name || getKingdomName(m.sender_id) || "盟友";
        const timeStr = formatChatTime(m.created_at);
        return `
          <div class="gchat-msg ${isMe ? "mine" : ""}">
            <div class="gchat-head">
              <b>${esc(sender)}</b>
              <small>${esc(timeStr)}</small>
            </div>
            <div class="gchat-text">${esc(m.message || "")}</div>
          </div>
        `;
      }).join("");
      box.scrollTop = box.scrollHeight;
    }

    async function loadGuildMessages(guildId) {
      const box = document.getElementById(`gchatList_${guildId}`);
      if (box) box.innerHTML = `<div class="gchat-empty">載入留言中…</div>`;
      try {
        const res = await App.api("get_guild_messages", { guild_id: guildId });
        renderGuildMessages(guildId, res.messages || []);
      } catch (err) {
        if (box) box.innerHTML = `<div class="gchat-empty" style="color:#dc2626">${esc(err.message)}</div>`;
      }
    }

    async function sendGuildMessage(guildId, rawText, inputEl) {
      const text = String(rawText || "").trim();
      if (!text) return;
      try {
        const res = await App.api("post_guild_message", { guild_id: guildId, message: text });
        App.sfx?.click?.();
        if (inputEl) inputEl.value = "";
        if (Array.isArray(res.messages)) renderGuildMessages(guildId, res.messages);
        else await loadGuildMessages(guildId);
      } catch (err) {
        (App.toast || alert)(err.message);
      }
    }

    document.querySelectorAll("details.guild-chat-details[data-gchat]").forEach((det) => {
      const gid = det.dataset.gchat;
      det.addEventListener("toggle", () => {
        if (det.open) loadGuildMessages(gid);
      });
    });

    document.querySelectorAll("[data-gchat-refresh]").forEach((btn) => {
      btn.onclick = () => {
        App.sfx?.click?.();
        loadGuildMessages(btn.dataset.gchatRefresh);
      };
    });

    document.querySelectorAll("[data-gchat-send]").forEach((btn) => {
      const gid = btn.dataset.gchatSend;
      const inputEl = document.querySelector(`[data-gchat-input="${CSS.escape(gid)}"]`);
      btn.onclick = async () => {
        btn.disabled = true;
        try { await sendGuildMessage(gid, inputEl?.value, inputEl); }
        finally { btn.disabled = false; }
      };
      if (inputEl) {
        inputEl.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            btn.click();
          }
        });
      }
    });

    document.querySelectorAll("[data-gchat-quick]").forEach((btn) => {
      btn.onclick = async () => {
        btn.disabled = true;
        try { await sendGuildMessage(btn.dataset.gchatQuick, btn.dataset.msg, null); }
        finally { btn.disabled = false; }
      };
    });

    $("#btnJoinGuild").onclick = async () => {
      const msg = $("#joinGuildMsg");
      msg.textContent = "";
      try {
        const res = await App.api("join_guild", { invite_code: $("#joinGuildCode").value });
        if (res.guilds) state.guilds = res.guilds;
        if (App.updateHUD) App.updateHUD();
        if (App.renderMap) App.renderMap();
        (App.toast || alert)(`🎉 已成功加入公會「${res.joined_guild}」！`);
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
        if (state.kingdom) {
          if (Number.isFinite(res.gold)) state.kingdom.gold = res.gold;
          else if (Number.isFinite(res.kingdom?.gold)) state.kingdom.gold = res.kingdom.gold;
          else if (Number.isFinite(res.coins)) state.kingdom.gold = res.coins;
        }
        if (res.guilds) state.guilds = res.guilds;
        if (App.updateHUD) App.updateHUD();
        if (App.renderMap) App.renderMap();
        (App.toast || alert)(`🎉 公會「${res.guild.name}」建立成功！\n分享碼：${res.guild.invite_code}\n快把這組 6 碼分享給好友加入吧！`);
        App.openGuildsModal("my");
      } catch (err) {
        msg.textContent = err.message;
      }
    };
  }

  function openCoalitionTargetModal(guildId, guildName) {
    const targets = Object.values(App.worldKingdoms || {})
      .filter((k) => k && k.account_id && k.account_id !== state.playerId && !(App.isAlly && App.isAlly(k.account_id)))
      .sort((a, b) => Number(b.trophies || 0) - Number(a.trophies || 0) || Object.keys(b.tiles || {}).length - Object.keys(a.tiles || {}).length);

    function renderTargetRows(kw) {
      const q = (kw || "").trim().toLowerCase();
      const filtered = targets.filter((k) => {
        const name = (k.kingdom_name || k.name || "").toLowerCase();
        const cls = (k.class_name || "").toLowerCase();
        return !q || name.includes(q) || cls.includes(q);
      });
      return filtered.map((k) => {
        const name = k.kingdom_name || k.name || getKingdomName(k.account_id);
        const cls = k.class_name || "未分班";
        const tiles = Object.keys(k.tiles || {}).length;
        const trophies = Number(k.trophies || 0);
        const allyDef = Math.max(0, Number(k.ally_defense_bonus || 0));
        return `<tr>
          <td>
            <span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${esc(k.banner_color || k.color || "#2563eb")};margin-right:6px"></span>
            <b>${esc(name)}</b>
            ${allyDef > 0 ? `<span class="pill ok" style="margin-left:4px">🛡️ 聯防 +${allyDef}兵</span>` : ""}
          </td>
          <td>${esc(cls)}</td>
          <td>⬡ ${tiles}</td>
          <td>🏆 ${trophies.toLocaleString()}</td>
          <td><button type="button" class="danger sm-btn" data-pick-target="${esc(k.account_id)}">⚔️ 發起聯軍提案</button></td>
        </tr>`;
      }).join("");
    }

    App.openModal(
      `⚔️ 選擇聯軍目標｜${guildName || "公會"}`,
      `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap">
         <input id="coalitionTargetSearch" placeholder="搜尋敵國名稱或班級…" style="padding:7px 11px;border:1px solid #cbd5e1;border-radius:8px;width:230px">
         <button type="button" class="secondary sm-btn" id="btnBackToGuilds">← 返回公會</button>
       </div>
       <div class="table-wrap" style="max-height:380px">
         <table>
           <thead><tr><th>目標王國</th><th>班級</th><th>領地</th><th>獎盃</th><th>操作</th></tr></thead>
           <tbody id="coalitionTargetTbody">${renderTargetRows("") || `<tr><td colspan="5" style="text-align:center;padding:18px;color:#64748b">目前沒有可發起聯軍的敵國目標</td></tr>`}</tbody>
         </table>
       </div>`,
      true
    );

    const backBtn = $("#btnBackToGuilds");
    if (backBtn) backBtn.onclick = () => App.openGuildsModal("my");

    function bindTargetBtns() {
      document.querySelectorAll("[data-pick-target]").forEach((btn) => {
        btn.onclick = async () => {
          btn.disabled = true;
          try {
            const res = await App.api("propose_coalition_war", {
              guild_id: guildId,
              target_account_id: btn.dataset.pickTarget
            });
            if (res.guilds) state.guilds = res.guilds;
            App.openGuildsModal("my");
          } catch (err) {
            (App.toast || alert)(err.message);
            btn.disabled = false;
          }
        };
      });
    }
    bindTargetBtns();

    const searchInput = $("#coalitionTargetSearch");
    if (searchInput) {
      searchInput.oninput = (e) => {
        $("#coalitionTargetTbody").innerHTML = renderTargetRows(e.target.value) || `<tr><td colspan="5" style="text-align:center;padding:18px;color:#64748b">沒有符合的敵國目標</td></tr>`;
        bindTargetBtns();
      };
    }
  }

  function renderAlliesTab() {
    const allyMap = state.guilds?.ally_guild_map || {};
    const ids = Object.keys(allyMap);
    const rows = ids.map((uid) => {
      const name = getKingdomName(uid);
      const cls = getKingdomClass(uid);
      const guilds = allyMap[uid] || [];
      return `<tr>
        <td><b>🤝 ${esc(name)}</b></td>
        <td>${esc(cls)}</td>
        <td>${guilds.map((g) => `<span class="pill student" style="margin-right:4px">${esc(g)}</span>`).join("")}</td>
        <td><span class="pill ok">互不侵犯同盟</span></td>
      </tr>`;
    }).join("");

    $("#guildBody").innerHTML = `
      <div class="admin-card">
       <h3>🤝 目前有效的外交盟友（共 ${ids.length} 位）</h3>
       <p class="info-text" style="margin-top:0;font-size:13px">只要與對方處於任一個共同自訂公會，世界地圖上會標示 <b>🤝</b>，雙方王國無法互相出兵入侵。</p>
       <div class="table-wrap">
        <table>
         <thead><tr><th>盟友王國</th><th>所屬班級</th><th>共同自訂公會</th><th>外交狀態</th></tr></thead>
         <tbody>${rows || `<tr><td colspan="4" style="text-align:center;padding:18px;color:#64748b">目前還沒有盟友，快加入或建立自訂公會吧！</td></tr>`}</tbody>
        </table>
       </div>
      </div>
    `;
  }
})(window.HexRealm);
