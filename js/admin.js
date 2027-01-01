"use strict";

/* ============================================================
   js/admin.js — 管理員後台 & 教師班級作業台（使用者清單、新增、批量新增、JSON 題庫、錯題統計、系統額度）
============================================================ */
(function (App) {
  const { $, esc, state } = App;
  let adminAccountsCache = [];
  let selectedAccountIds = new Set();
  let adminAccClassFilter = "all";
  let adminQuizRankCache = [];
  let adminQuizRankToday = "";
  let adminQuizRankClass = "all";
  let adminQuizRankSort = "correct";
  let adminQuizRankIncludeStaff = false;
  let adminQuizRankKeyword = "";
  let adminQuestionsCache = [];
  let adminQCategory = "all";
  let parsedImportData = null;
  let bulkUsersDraft = [];
  let adminAnnouncementsCache = [];

  function normalizeRole(raw) {
    const s = String(raw ?? "student").trim().toLowerCase();
    if (s === "admin" || s === "管理員") return "admin";
    if (s === "teacher" || s === "教師" || s === "老師") return "teacher";
    return "student";
  }

  App.openAdminPanel = function (tab = "accounts") {
    if (state.role !== "admin") return;
    App.openModal(
      "🛠 管理員後台",
      `<div class="tabs">
        <button class="tab-btn ${tab === "accounts" ? "active" : ""}" id="tabAccounts">👥 使用者清單</button>
        <button class="tab-btn ${tab === "quiz_rank" ? "active" : ""}" id="tabQuizRank">🏆 學校答題排行</button>
        <button class="tab-btn ${tab === "add_user" ? "active" : ""}" id="tabAddUser">➕ 增加使用者</button>
        <button class="tab-btn ${tab === "bulk_users" ? "active" : ""}" id="tabBulkUsers">📥 批量增加使用者</button>
        <button class="tab-btn ${tab === "questions" ? "active" : ""}" id="tabQuestions">📚 題庫管理（JSON）</button>
        <button class="tab-btn ${tab === "quota" ? "active" : ""}" id="tabQuota">📊 系統額度</button>
        <button class="tab-btn ${tab === "stats" ? "active" : ""}" id="tabStats">📈 錯題統計</button>
        <button class="tab-btn ${tab === "announcements" ? "active" : ""}" id="tabAnnouncements">📢 公告管理</button>
       </div>
       <div id="adminBody"><p class="info-text">載入資料中…</p></div>`,
      true
    );
    $("#tabAccounts").onclick = () => App.openAdminPanel("accounts");
    $("#tabQuizRank").onclick = () => App.openAdminPanel("quiz_rank");
    $("#tabAddUser").onclick = () => App.openAdminPanel("add_user");
    $("#tabBulkUsers").onclick = () => App.openAdminPanel("bulk_users");
    $("#tabQuestions").onclick = () => App.openAdminPanel("questions");
    $("#tabQuota").onclick = () => App.openAdminPanel("quota");
    $("#tabStats").onclick = () => App.openAdminPanel("stats");
    $("#tabAnnouncements").onclick = () => App.openAdminPanel("announcements");

    if (tab === "accounts") loadAdminAccounts();
    else if (tab === "quiz_rank") loadAdminQuizLeaderboard();
    else if (tab === "add_user") renderAdminAddUser();
    else if (tab === "bulk_users") renderAdminBulkUsers();
    else if (tab === "questions") loadAdminQuestions("#adminBody");
    else if (tab === "stats") loadQuizStats("#adminBody");
    else if (tab === "announcements") loadAdminAnnouncements();
    else loadAdminQuota();
  };

  /* -------------------- 1B. 學校答題排行榜（僅管理員可見） -------------------- */
  async function loadAdminQuizLeaderboard() {
    if (state.role !== "admin") return;
    $("#adminBody").innerHTML = `<p class="info-text">載入全校答題統計與排行榜中…</p>`;
    try {
      const res = await App.api("admin_quiz_leaderboard");
      adminQuizRankCache = Array.isArray(res.rows) ? res.rows : [];
      adminQuizRankToday = String(res.today || "");
      renderAdminQuizLeaderboard();
    } catch (err) {
      $("#adminBody").innerHTML = `<p class="info-text" style="color:#dc2626">${esc(err.message)}</p>`;
    }
  }

  function formatQuizTime(iso) {
    if (!iso) return "尚未作答";
    try {
      const d = new Date(iso);
      if (Number.isNaN(d.getTime())) return "尚未作答";
      const mm = String(d.getMonth() + 1).padStart(2, "0");
      const dd = String(d.getDate()).padStart(2, "0");
      const hh = String(d.getHours()).padStart(2, "0");
      const mi = String(d.getMinutes()).padStart(2, "0");
      return `${mm}/${dd} ${hh}:${mi}`;
    } catch {
      return "尚未作答";
    }
  }

  function exportQuizLeaderboardCSV(list) {
    const headers = ["名次", "班級", "帳號", "姓名", "身分", "累計答對題數", "總作答題數", "正確率(%)", "今日答對", "最後作答時間"];
    const escCsv = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [headers.map(escCsv).join(",")];
    list.forEach((r, idx) => {
      const roleLabel = r.role === "admin" ? "管理員" : r.role === "teacher" ? "教師" : "學員";
      lines.push([
        idx + 1,
        r.class_name || "未分班",
        r.username,
        r.display_name || r.username,
        roleLabel,
        r.quiz_total_correct || 0,
        r.quiz_total_attempts || 0,
        r.quiz_total_attempts > 0 ? `${r.accuracy}%` : "-",
        r.today_correct || 0,
        r.last_quiz_at ? new Date(r.last_quiz_at).toLocaleString("zh-TW", { hour12: false }) : "尚未作答"
      ].map(escCsv).join(","));
    });
    const bom = "\uFEFF";
    const blob = new Blob([bom + lines.join("\r\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const clsTag = adminQuizRankClass === "all" ? "全校" : adminQuizRankClass;
    const dateTag = adminQuizRankToday || new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `六角王國_答題排行榜_${clsTag}_${dateTag}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    App.toast?.(`已匯出「${clsTag}」答題排行榜（共 ${list.length} 人）`, "ok");
  }

  function renderAdminQuizLeaderboard() {
    if (state.role !== "admin") return;
    const basePool = adminQuizRankIncludeStaff
      ? adminQuizRankCache.slice()
      : adminQuizRankCache.filter((r) => r.role === "student");

    const classes = Array.from(new Set(basePool.map((r) => r.class_name || "未分班"))).sort();
    if (adminQuizRankClass !== "all" && !classes.includes(adminQuizRankClass)) {
      adminQuizRankClass = "all";
    }

    const kw = adminQuizRankKeyword.trim().toLowerCase();
    const filtered = basePool.filter((r) => {
      if (adminQuizRankClass !== "all" && (r.class_name || "未分班") !== adminQuizRankClass) return false;
      if (!kw) return true;
      return (
        String(r.username || "").toLowerCase().includes(kw) ||
        String(r.display_name || "").toLowerCase().includes(kw) ||
        String(r.class_name || "").toLowerCase().includes(kw)
      );
    });

    filtered.sort((a, b) => {
      if (adminQuizRankSort === "today") {
        if (b.today_correct !== a.today_correct) return b.today_correct - a.today_correct;
        if (b.quiz_total_correct !== a.quiz_total_correct) return b.quiz_total_correct - a.quiz_total_correct;
      } else if (adminQuizRankSort === "accuracy") {
        const aHas = a.quiz_total_attempts > 0 ? 1 : 0;
        const bHas = b.quiz_total_attempts > 0 ? 1 : 0;
        if (bHas !== aHas) return bHas - aHas;
        if (b.accuracy !== a.accuracy) return b.accuracy - a.accuracy;
        if (b.quiz_total_correct !== a.quiz_total_correct) return b.quiz_total_correct - a.quiz_total_correct;
      } else {
        if (b.quiz_total_correct !== a.quiz_total_correct) return b.quiz_total_correct - a.quiz_total_correct;
        if (b.accuracy !== a.accuracy) return b.accuracy - a.accuracy;
      }
      return String(a.username).localeCompare(String(b.username));
    });

    // 計算統計摘要
    const totalCorrectSum = filtered.reduce((s, r) => s + (r.quiz_total_correct || 0), 0);
    const totalAttemptsSum = filtered.reduce((s, r) => s + (r.quiz_total_attempts || 0), 0);
    const todayCorrectSum = filtered.reduce((s, r) => s + (r.today_correct || 0), 0);
    const activeLearners = filtered.filter((r) => (r.quiz_total_correct || 0) > 0).length;
    const avgAcc = totalAttemptsSum > 0 ? Math.round((totalCorrectSum / totalAttemptsSum) * 1000) / 10 : 0;
    const maxCorrect = Math.max(1, ...filtered.map((r) => r.quiz_total_correct || 0));

    // 班級彙總（全校檢視時顯示各班競賽對比）
    const classMap = new Map();
    for (const r of basePool) {
      const cls = r.class_name || "未分班";
      if (!classMap.has(cls)) {
        classMap.set(cls, { cls, members: 0, active: 0, correct: 0, attempts: 0, today: 0 });
      }
      const c = classMap.get(cls);
      c.members++;
      if ((r.quiz_total_correct || 0) > 0) c.active++;
      c.correct += r.quiz_total_correct || 0;
      c.attempts += r.quiz_total_attempts || 0;
      c.today += r.today_correct || 0;
    }
    const classStats = Array.from(classMap.values()).sort((a, b) => b.correct - a.correct);

    // Top 3 頒獎台
    const top3 = filtered.slice(0, 3);
    const medals = ["🥇", "🥈", "🥉"];
    const podiumCls = ["rank-1", "rank-2", "rank-3"];
    const podiumHtml = top3.length > 0
      ? `<div class="school-podium">
          ${top3.map((r, i) => `
            <div class="podium-card ${podiumCls[i]}">
              <div class="podium-medal">${medals[i]} 第 ${i + 1} 名</div>
              <div class="podium-name">${esc(r.display_name)}</div>
              <div class="podium-sub">${esc(r.class_name)} · ${esc(r.username)}</div>
              <div class="podium-score"><b>${(r.quiz_total_correct || 0).toLocaleString()}</b> 題</div>
              <div class="podium-meta">正確率 ${r.quiz_total_attempts > 0 ? `${r.accuracy}%` : "—"} · 今日 +${r.today_correct || 0}</div>
            </div>
          `).join("")}
        </div>`
      : "";

    // 班級總覽橫條
    const classSummaryHtml = classStats.length > 1
      ? `<div class="school-class-strip">
          ${classStats.map((c, idx) => {
            const avgPer = c.members > 0 ? Math.round((c.correct / c.members) * 10) / 10 : 0;
            const cAcc = c.attempts > 0 ? Math.round((c.correct / c.attempts) * 100) : 0;
            const isSel = adminQuizRankClass === c.cls;
            return `
              <button type="button" class="class-stat-chip ${isSel ? "active" : ""}" data-qrank-cls="${esc(c.cls)}">
                <div class="csc-top"><span>#${idx + 1} ${esc(c.cls)}</span><b>${c.correct.toLocaleString()} 題</b></div>
                <div class="csc-sub">${c.members}人 · 人均 ${avgPer}題 · 正確率 ${cAcc}%</div>
              </button>
            `;
          }).join("")}
        </div>`
      : "";

    const classOpts = [`<option value="all" ${adminQuizRankClass === "all" ? "selected" : ""}>全部班級（全校）</option>`]
      .concat(classes.map((c) => `<option value="${esc(c)}" ${adminQuizRankClass === c ? "selected" : ""}>${esc(c)}</option>`))
      .join("");

    const rowsHtml = filtered.map((r, idx) => {
      const rank = idx + 1;
      const rankCell = rank <= 3
        ? `<span class="rank-medal-badge r${rank}">${medals[rank - 1]} ${rank}</span>`
        : `<span class="rank-num-badge">#${rank}</span>`;
      const pct = Math.min(100, Math.round(((r.quiz_total_correct || 0) / maxCorrect) * 100));
      const accColor = r.quiz_total_attempts === 0 ? "#94a3b8" : r.accuracy >= 80 ? "#059669" : r.accuracy >= 60 ? "#2563eb" : "#d97706";
      const roleTag = r.role === "admin"
        ? ` <span class="pill admin" style="font-size:10px;padding:1px 6px">管理員</span>`
        : r.role === "teacher"
          ? ` <span class="pill" style="font-size:10px;padding:1px 6px;background:#eef2ff;color:#4338ca">教師</span>`
          : "";
      return `<tr>
        <td style="text-align:center;width:64px">${rankCell}</td>
        <td><span class="pill student">${esc(r.class_name)}</span></td>
        <td><b>${esc(r.display_name)}</b>${roleTag}<br><small style="color:#64748b">${esc(r.username)}${r.is_active ? "" : "（停用）"}</small></td>
        <td style="min-width:150px">
          <div style="display:flex;align-items:baseline;justify-content:space-between;gap:6px">
            <b style="font-size:15px;color:#0f172a">${(r.quiz_total_correct || 0).toLocaleString()} 題</b>
            <small style="color:#64748b">/ ${(r.quiz_total_attempts || 0).toLocaleString()} 次</small>
          </div>
          <div class="qrank-bar"><div class="qrank-bar-fill" style="width:${pct}%"></div></div>
        </td>
        <td style="font-weight:800;color:${accColor}">${r.quiz_total_attempts > 0 ? `${r.accuracy}%` : "—"}</td>
        <td>${r.today_correct > 0 ? `<span class="pill ok">+${r.today_correct} 題</span>` : `<span style="color:#94a3b8">0</span>`}</td>
        <td><small style="color:#64748b">${esc(formatQuizTime(r.last_quiz_at))}</small></td>
      </tr>`;
    }).join("");

    $("#adminBody").innerHTML = `
      <div class="admin-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px">
          <div>
            <h3 style="margin:0;display:flex;align-items:center;gap:8px">🏆 學校答題排行榜 <span class="pill admin">🔒 僅管理員可見</span></h3>
            <p class="info-text" style="margin:4px 0 0">即時統計每位學生的累計答對題數、正確率與今日進度（涵蓋主答題、升級擴張、加速與攻城全部題目）</p>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button type="button" class="secondary sm-btn" id="btnRefreshQuizRank">🔄 重新整理</button>
            <button type="button" class="primary sm-btn" id="btnExportQuizCsv" ${filtered.length === 0 ? "disabled" : ""}>📥 匯出 Excel (CSV)</button>
          </div>
        </div>

        <div class="school-kpi-grid">
          <div class="school-kpi"><small>累計答對總題數</small><b>${totalCorrectSum.toLocaleString()}</b><span>題</span></div>
          <div class="school-kpi"><small>今日答對 (${esc(adminQuizRankToday || "今日")})</small><b>+${todayCorrectSum.toLocaleString()}</b><span>題</span></div>
          <div class="school-kpi"><small>有作答人數</small><b>${activeLearners}</b><span>/ ${filtered.length} 人</span></div>
          <div class="school-kpi"><small>整體平均正確率</small><b>${avgAcc}%</b><span>(${totalAttemptsSum.toLocaleString()}次)</span></div>
        </div>

        ${classSummaryHtml}
        ${podiumHtml}

        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:12px 0">
          <select id="qRankClassFilter" style="padding:6px 10px;border:1px solid #cbd5e1;border-radius:10px;background:#fff;color:#0f172a">${classOpts}</select>
          <select id="qRankSortSelect" style="padding:6px 10px;border:1px solid #cbd5e1;border-radius:10px;background:#fff;color:#0f172a">
            <option value="correct" ${adminQuizRankSort === "correct" ? "selected" : ""}>依「累計答對題數」排序</option>
            <option value="today" ${adminQuizRankSort === "today" ? "selected" : ""}>依「今日答對題數」排序</option>
            <option value="accuracy" ${adminQuizRankSort === "accuracy" ? "selected" : ""}>依「正確率」排序</option>
          </select>
          <input id="qRankSearch" value="${esc(adminQuizRankKeyword)}" placeholder="搜尋學生姓名、帳號或班級…" style="padding:6px 10px;border:1px solid #cbd5e1;border-radius:10px;background:#fff;color:#0f172a;width:200px">
          <label style="display:inline-flex;align-items:center;gap:5px;font-size:12.5px;color:#475569;cursor:pointer;margin-left:auto">
            <input type="checkbox" id="qRankIncludeStaff" ${adminQuizRankIncludeStaff ? "checked" : ""}> 包含教師／管理員
          </label>
        </div>

        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th style="text-align:center">名次</th>
                <th>班級</th>
                <th>學生姓名 / 帳號</th>
                <th>累計答對 / 總作答</th>
                <th>正確率</th>
                <th>今日答對</th>
                <th>最後作答</th>
              </tr>
            </thead>
            <tbody>${rowsHtml || '<tr><td colspan="7" style="text-align:center;color:#64748b">目前沒有符合篩選條件的帳號資料</td></tr>'}</tbody>
          </table>
        </div>
      </div>
    `;

    $("#btnRefreshQuizRank").onclick = () => loadAdminQuizLeaderboard();
    $("#btnExportQuizCsv").onclick = () => exportQuizLeaderboardCSV(filtered);
    $("#qRankClassFilter").onchange = (e) => {
      adminQuizRankClass = e.target.value;
      renderAdminQuizLeaderboard();
    };
    $("#qRankSortSelect").onchange = (e) => {
      adminQuizRankSort = e.target.value;
      renderAdminQuizLeaderboard();
    };
    $("#qRankIncludeStaff").onchange = (e) => {
      adminQuizRankIncludeStaff = e.target.checked;
      renderAdminQuizLeaderboard();
    };
    $("#qRankSearch").oninput = (e) => {
      const pos = e.target.selectionStart;
      adminQuizRankKeyword = e.target.value;
      renderAdminQuizLeaderboard();
      const inp = $("#qRankSearch");
      if (inp) {
        inp.focus();
        inp.setSelectionRange(pos, pos);
      }
    };
    document.querySelectorAll("[data-qrank-cls]").forEach((btn) => {
      btn.onclick = () => {
        const cls = btn.dataset.qrankCls;
        adminQuizRankClass = adminQuizRankClass === cls ? "all" : cls;
        renderAdminQuizLeaderboard();
      };
    });
  }

  /* -------------------- 1. 使用者清單 -------------------- */
  async function loadAdminAccounts() {
    try {
      const res = await App.api("admin_list_accounts");
      adminAccountsCache = res.accounts || [];
      const validIds = new Set(adminAccountsCache.map((a) => a.id));
      selectedAccountIds.forEach((id) => { if (!validIds.has(id) || id === state.playerId) selectedAccountIds.delete(id); });
      renderAdminAccounts();
    } catch (err) {
      $("#adminBody").innerHTML = `<p class="info-text" style="color:#dc2626">${esc(err.message)}</p>`;
    }
  }

  function renderAdminAccounts(keyword = "") {
    const kw = keyword.trim().toLowerCase();
    const classes = Array.from(new Set(adminAccountsCache.map((a) => (a.class_name || "").trim() || "未分班"))).sort();
    if (adminAccClassFilter !== "all" && !classes.includes(adminAccClassFilter)) adminAccClassFilter = "all";

    const filtered = adminAccountsCache.filter((a) => {
      const cls = (a.class_name || "").trim() || "未分班";
      if (adminAccClassFilter !== "all" && cls !== adminAccClassFilter) return false;
      if (!kw) return true;
      return (
        a.username.toLowerCase().includes(kw) ||
        (a.display_name || "").toLowerCase().includes(kw) ||
        (a.class_name || "").toLowerCase().includes(kw)
      );
    });

    const selectableFiltered = filtered.filter((a) => a.id !== state.playerId);
    const allFilteredSelected = selectableFiltered.length > 0 && selectableFiltered.every((a) => selectedAccountIds.has(a.id));

    const classOpts = [`<option value="all" ${adminAccClassFilter === "all" ? "selected" : ""}>全部班級</option>`]
      .concat(classes.map((c) => `<option value="${esc(c)}" ${adminAccClassFilter === c ? "selected" : ""}>${esc(c)}</option>`))
      .join("");

    const rowsHtml = filtered.map((a) => {
      const isSelf = a.id === state.playerId;
      const checked = !isSelf && selectedAccountIds.has(a.id);
      const pwdBadge = a.must_set_password
        ? `<span class="pill warn">⏳ 待首次設密碼</span>`
        : `<span class="pill ok">✅ 已設密碼</span>`;
      const roleBadge = a.role === "admin"
        ? `<span class="pill admin">👑 管理員</span>`
        : a.role === "teacher"
          ? `<span class="pill" style="background:#eef2ff;color:#4338ca">👩‍🏫 教師</span>`
          : `<span class="pill student">🏰 學員</span>`;
      const statusBadge = a.is_active ? "" : ` <span class="pill off">已停用</span>`;
      const k = App.worldKingdoms?.[a.id];
      const territories = Number(a.territories ?? (k?.tiles ? Object.keys(k.tiles).length : 0));
      const trophies = Number(a.trophies ?? k?.trophies ?? 0);
      const qCorrect = Number(a.quiz_total_correct ?? 0);
      const qAttempts = Number(a.quiz_total_attempts ?? 0);
      return `<tr>
        <td style="text-align:center;width:36px">
          <input type="checkbox" class="acc-chk" data-sel-acc="${a.id}" ${checked ? "checked" : ""} ${isSelf ? "disabled title='無法刪除自己的帳號'" : ""} style="width:16px;height:16px;cursor:${isSelf ? "not-allowed" : "pointer"}">
        </td>
        <td><b>${esc(a.username)}</b>${isSelf ? " <small>(你)</small>" : ""}</td>
        <td>${esc(a.display_name || a.username)}<br><small style="color:#64748b">${esc(a.class_name || "未填班級")}</small></td>
        <td>${roleBadge}${statusBadge}</td>
        <td>${pwdBadge}</td>
        <td><b style="color:#059669">✓ 答對 ${qCorrect.toLocaleString()} 題</b>${qAttempts > 0 ? ` <small style="color:#64748b">(${Math.round((qCorrect / qAttempts) * 100)}%)</small>` : ""}<br><small style="color:#64748b">⬡ ${territories} 格 · 🏆 ${trophies.toLocaleString()}</small></td>
        <td>
         <div class="actions-inline">
          <button class="secondary sm-btn" data-act="setpwd" data-id="${a.id}" data-user="${esc(a.username)}">🔑 改密碼</button>
          ${!isSelf ? `<button class="secondary sm-btn" data-act="resetpwd" data-id="${a.id}" data-user="${esc(a.username)}">🔄 重設首次登入</button>` : ""}
          ${!isSelf ? `<button class="secondary sm-btn" data-act="toggle" data-id="${a.id}" data-active="${a.is_active ? "1" : "0"}">${a.is_active ? "停用" : "啟用"}</button>` : ""}
          ${!isSelf ? `<button class="danger sm-btn" data-act="del" data-id="${a.id}" data-user="${esc(a.username)}">刪除</button>` : ""}
         </div>
        </td>
      </tr>`;
    }).join("");

    const selCount = selectedAccountIds.size;

    $("#adminBody").innerHTML = `
      <div class="admin-card">
       <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;margin-bottom:10px;flex-wrap:wrap">
        <h3 style="margin:0">使用者帳號清單（共 ${adminAccountsCache.length} 位${filtered.length !== adminAccountsCache.length ? `，篩選 ${filtered.length} 位` : ""}）</h3>
        <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
         <select id="accClassFilter" style="padding:6px 10px;border:1px solid #cbd5e1;border-radius:8px;background:#ffffff;color:#0f172a">${classOpts}</select>
         <input id="accSearch" value="${esc(keyword)}" placeholder="搜尋帳號、姓名或班級…" style="padding:6px 10px;border:1px solid #cbd5e1;border-radius:8px;background:#ffffff;color:#0f172a;width:185px">
         <button class="danger sm-btn" id="btnBulkDeleteUsers" ${selCount === 0 ? "disabled" : ""}>🗑️ 批量刪除已選 (${selCount})</button>
         <button class="primary sm-btn" id="jumpAddUser">➕ 增加使用者</button>
         <button class="secondary sm-btn" id="jumpBulkUsers">📥 批量增加</button>
        </div>
       </div>
       <div class="table-wrap" style="max-height:420px">
        <table>
         <thead><tr>
          <th style="text-align:center;width:36px"><input type="checkbox" id="accSelectAll" ${allFilteredSelected ? "checked" : ""} ${selectableFiltered.length === 0 ? "disabled" : ""} title="全選／取消全選目前清單" style="width:16px;height:16px;cursor:pointer"></th>
          <th>帳號</th><th>姓名／班級</th><th>角色</th><th>密碼狀態</th><th>王國戰績</th><th>操作</th>
         </tr></thead>
         <tbody>${rowsHtml || `<tr><td colspan="7" style="text-align:center;padding:18px;color:#64748b">沒有符合的帳號</td></tr>`}</tbody>
        </table>
       </div>
      </div>
    `;

    const syncBulkBtn = () => {
      const btn = $("#btnBulkDeleteUsers");
      if (btn) {
        btn.textContent = `🗑️ 批量刪除已選 (${selectedAccountIds.size})`;
        btn.disabled = selectedAccountIds.size === 0;
      }
      const master = $("#accSelectAll");
      if (master) {
        master.checked = selectableFiltered.length > 0 && selectableFiltered.every((a) => selectedAccountIds.has(a.id));
      }
    };

    $("#accClassFilter").onchange = (e) => {
      adminAccClassFilter = e.target.value;
      renderAdminAccounts($("#accSearch").value);
    };
    $("#accSearch").oninput = (e) => renderAdminAccounts(e.target.value);
    $("#jumpAddUser").onclick = () => App.openAdminPanel("add_user");
    $("#jumpBulkUsers").onclick = () => App.openAdminPanel("bulk_users");

    $("#accSelectAll").onchange = (e) => {
      const checked = e.target.checked;
      selectableFiltered.forEach((a) => {
        if (checked) selectedAccountIds.add(a.id);
        else selectedAccountIds.delete(a.id);
      });
      document.querySelectorAll("[data-sel-acc]").forEach((cb) => {
        if (!cb.disabled) cb.checked = checked;
      });
      syncBulkBtn();
    };

    document.querySelectorAll("[data-sel-acc]").forEach((cb) => {
      cb.onchange = () => {
        const id = cb.dataset.selAcc;
        if (cb.checked) selectedAccountIds.add(id);
        else selectedAccountIds.delete(id);
        syncBulkBtn();
      };
    });

    $("#btnBulkDeleteUsers").onclick = async () => {
      const ids = Array.from(selectedAccountIds).filter((id) => id !== state.playerId);
      if (ids.length === 0) return;
      const names = adminAccountsCache
        .filter((a) => ids.includes(a.id))
        .map((a) => a.username);
      const preview = names.slice(0, 8).join("、") + (names.length > 8 ? `…等共 ${names.length} 位` : "");
      if (!confirm(`⚠️ 確定要永久刪除已勾選的 ${ids.length} 位使用者（含其王國與登入資料）嗎？\n\n帳號：${preview}\n\n此操作無法復原！`)) return;
      const btn = $("#btnBulkDeleteUsers");
      btn.disabled = true;
      btn.textContent = "刪除中…";
      try {
        const res = await App.api("admin_bulk_delete_accounts", { account_ids: ids });
        selectedAccountIds.clear();
        (App.toast || alert)(`✅ 已成功批量刪除 ${res.deleted_count} 位使用者！`);
        await loadAdminAccounts();
        if (App.loadWorldKingdoms) App.loadWorldKingdoms().catch(() => {});
      } catch (err) {
        (App.toast || alert)(err.message);
        syncBulkBtn();
      }
    };

    document.querySelectorAll("[data-act]").forEach((btn) => {
      btn.onclick = async () => {
        const { act, id, user, active } = btn.dataset;
        try {
          if (act === "setpwd") {
            const np = prompt(`請輸入帳號「${user}」的新密碼（至少 6 碼）：`);
            if (np === null) return;
            if (np.length < 6) { (App.toast || alert)("密碼長度至少需 6 個字元"); return; }
            await App.api("admin_set_password", { account_id: id, new_password: np });
            (App.toast || alert)(`已成功修改「${user}」的密碼！`);
            await loadAdminAccounts();
          } else if (act === "resetpwd") {
            if (!confirm(`確定要清除「${user}」的密碼，讓該帳號下次登入時自行重設密碼嗎？`)) return;
            await App.api("admin_set_password", { account_id: id, force_first_login: true });
            (App.toast || alert)(`已重設「${user}」為首次登入狀態！`);
            await loadAdminAccounts();
          } else if (act === "toggle") {
            await App.api("admin_update_account", { account_id: id, is_active: active !== "1" });
            await loadAdminAccounts();
          } else if (act === "del") {
            if (!confirm(`確定要永久刪除帳號「${user}」嗎？`)) return;
            await App.api("admin_delete_account", { account_id: id });
            selectedAccountIds.delete(id);
            await loadAdminAccounts();
          }
        } catch (err) {
          (App.toast || alert)(err.message);
        }
      };
    });
  }

  /* -------------------- 2. 單筆增加使用者 -------------------- */
  function renderAdminAddUser() {
    const createdThisSession = [];
    $("#adminBody").innerHTML = `
      <div class="admin-card">
       <h3>➕ 增加單筆使用者（學員／教師／管理員）</h3>
       <p class="info-text" style="margin-top:0;font-size:13px">
        初始密碼建議<b>留空</b>：該使用者第一次登入輸入帳號時，系統會自動引導其設定專屬密碼。
       </p>
       <div class="row-grid">
        <div class="field"><label>登入帳號（3～20 碼英文、數字或底線）*</label><input id="newAccUser" placeholder="例如 80805 或 s80101" maxlength="20"></div>
        <div class="field"><label>顯示姓名</label><input id="newAccName" placeholder="例如 王小明" maxlength="30"></div>
        <div class="field"><label>所屬班級（強制班級公會）</label><input id="newAccClass" placeholder="例如 808班" maxlength="30"></div>
        <div class="field"><label>身分角色</label><select id="newAccRole"><option value="student">🏰 學員</option><option value="teacher">👩‍🏫 教師（可出該班作業）</option><option value="admin">👑 管理員</option></select></div>
        <div class="field"><label>初始密碼（留空＝首次登入自設）</label><input id="newAccPwd" type="password" placeholder="留空最方便" maxlength="128"></div>
       </div>
       <div style="display:flex;align-items:center;gap:10px;margin-top:12px;flex-wrap:wrap">
        <button class="primary" id="btnCreateAcc">➕ 立即建立使用者</button>
        <button class="secondary" id="btnGoListAfterAdd">查看使用者清單</button>
        <span id="createAccMsg" style="font-size:13px;font-weight:800"></span>
       </div>
       <div id="recentCreatedBox" style="margin-top:12px"></div>
      </div>
    `;

    $("#btnGoListAfterAdd").onclick = () => App.openAdminPanel("accounts");
    $("#btnCreateAcc").onclick = async () => {
      const msg = $("#createAccMsg");
      msg.style.color = "#dc2626"; msg.textContent = "";
      const username = $("#newAccUser").value.trim().toLowerCase();
      if (!/^[a-z0-9_]{3,20}$/.test(username)) {
        msg.textContent = "帳號必須為 3～20 個英文、數字或底線";
        return;
      }
      $("#btnCreateAcc").disabled = true;
      try {
        const res = await App.api("admin_create_account", {
          username,
          display_name: $("#newAccName").value,
          class_name: $("#newAccClass").value,
          role: $("#newAccRole").value,
          initial_password: $("#newAccPwd").value
        });
        const acc = res.account;
        createdThisSession.unshift(acc);
        msg.style.color = "#16a34a";
        msg.textContent = `✅ 已建立帳號「${acc.username}」（${acc.must_set_password ? "首次登入自設密碼" : "已設初始密碼"}）`;
        $("#newAccUser").value = ""; $("#newAccName").value = ""; $("#newAccPwd").value = "";
        $("#newAccUser").focus();
        $("#recentCreatedBox").innerHTML = `
          <div style="font-weight:800;font-size:13px;margin-bottom:6px;color:#0f172a">本次已建立（${createdThisSession.length} 筆）：</div>
          <div class="table-wrap" style="max-height:180px">
           <table>
            <thead><tr><th>帳號</th><th>姓名</th><th>班級</th><th>角色</th><th>密碼狀態</th></tr></thead>
            <tbody>${createdThisSession.map((a) => `<tr><td><b>${esc(a.username)}</b></td><td>${esc(a.display_name)}</td><td>${esc(a.class_name || "—")}</td><td>${a.role === "admin" ? "👑 管理員" : a.role === "teacher" ? "👩‍🏫 教師" : "🏰 學員"}</td><td>${a.must_set_password ? "⏳ 首次登入自設" : "✅ 已設密碼"}</td></tr>`).join("")}</tbody>
           </table>
          </div>`;
      } catch (err) {
        msg.textContent = err.message;
      } finally {
        $("#btnCreateAcc").disabled = false;
      }
    };
  }

  /* -------------------- 3. 批量增加使用者 -------------------- */
  function downloadBulkUserSample(type) {
    if (type === "csv") {
      const csv = "\uFEFFusername,display_name,class_name,role,initial_password\r\n80801,王小明,808班,student,\r\n80802,陳小華,808班,student,\r\n80803,林小美,808班,student,123456\r\n";
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a"); a.href = url; a.download = "students_sample.csv"; a.click();
      URL.revokeObjectURL(url);
    } else {
      const sample = [
        { username: "80801", display_name: "王小明", class_name: "808班", role: "student" },
        { username: "80802", display_name: "陳小華", class_name: "808班", role: "student" },
        { username: "80803", display_name: "林小美", class_name: "808班", role: "student", initial_password: "" }
      ];
      const blob = new Blob([JSON.stringify(sample, null, 2)], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a"); a.href = url; a.download = "students_sample.json"; a.click();
      URL.revokeObjectURL(url);
    }
  }

  function parseBulkUsersText(rawText) {
    const trimmed = rawText.replace(/^\uFEFF/, "").trim();
    if (!trimmed) return [];
    if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
      const parsed = JSON.parse(trimmed);
      const arr = Array.isArray(parsed)
        ? parsed
        : (Array.isArray(parsed.accounts) ? parsed.accounts : Array.isArray(parsed.users) ? parsed.users : []);
      return arr.filter((x) => x && typeof x === "object").map((r) => ({
        username: String(r.username ?? r.account ?? "").trim().toLowerCase(),
        display_name: String(r.display_name ?? r.name ?? "").trim(),
        class_name: String(r.class_name ?? r.className ?? r.class ?? "").trim(),
        role: normalizeRole(r.role),
        initial_password: String(r.initial_password ?? r.password ?? "").trim()
      }));
    }
    const lines = trimmed.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const result = [];
    lines.forEach((line, idx) => {
      const parts = line.split(/[,\t，]+/).map((s) => s.trim().replace(/^"|"$/g, ""));
      const first = (parts[0] || "").toLowerCase();
      if (idx === 0 && ["username", "account", "帳號", "登入帳號", "學號"].includes(first)) return;
      result.push({
        username: first,
        display_name: parts[1] || first,
        class_name: parts[2] || "",
        role: normalizeRole(parts[3]),
        initial_password: parts[4] || ""
      });
    });
    return result;
  }

  function renderAdminBulkUsers() {
    bulkUsersDraft = [];
    $("#adminBody").innerHTML = `
      <div class="admin-card">
       <h3>🔢 方式一：依班級座號一鍵產生整班帳號</h3>
       <div class="row-grid">
        <div class="field" style="margin:0"><label>帳號前綴（例如 808）</label><input id="genPrefix" value="808" maxlength="14"></div>
        <div class="field" style="margin:0"><label>起始座號</label><input id="genStart" type="number" value="1" min="1" max="999"></div>
        <div class="field" style="margin:0"><label>結束座號</label><input id="genEnd" type="number" value="30" min="1" max="999"></div>
        <div class="field" style="margin:0"><label>座號位數</label><select id="genPad"><option value="2" selected>2 位（01～30）</option><option value="3">3 位（001～030）</option><option value="1">不補零（1～30）</option></select></div>
        <div class="field" style="margin:0"><label>班級名稱</label><input id="genClass" value="808班" maxlength="30"></div>
       </div>
       <div style="margin-top:10px;display:flex;gap:8px;align-items:center;flex-wrap:wrap">
        <button class="secondary" id="btnGenSeq">✨ 產生清單到下方預覽</button>
        <small style="color:#64748b">所有帳號預設為「首次登入自行設定密碼」。</small>
       </div>
      </div>

      <div class="admin-card">
       <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">
        <h3 style="margin:0">📄 方式二／三：上傳 CSV / JSON 檔案或直接貼上清單</h3>
        <div class="actions-inline">
         <button class="secondary sm-btn" id="btnSampleUserCsv">⬇ 下載 CSV 範例</button>
         <button class="secondary sm-btn" id="btnSampleUserJson">⬇ 下載 JSON 範例</button>
        </div>
       </div>
       <div class="field" style="margin-top:0">
        <label>選擇 .csv / .txt / .json 檔案（Excel 另存 UTF-8 CSV 即可）</label>
        <input type="file" id="bulkUserFile" accept=".csv,.txt,.json,text/csv,application/json">
       </div>
       <div class="field">
        <label>批次清單內容（每行一筆，支援逗號或 Excel 貼上：<code>帳號,姓名,班級</code> 或 <code>帳號,姓名,班級,角色,初始密碼</code>）</label>
        <textarea id="bulkAccText" rows="5" placeholder="80801,王小明,808班&#10;80802,陳小華,808班&#10;80803,林小美,808班"></textarea>
       </div>
       <div id="bulkPreviewWrap" style="margin:10px 0"></div>
       <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <button class="primary" id="btnRunBulkUsers">📥 確認批量建立使用者</button>
        <button class="secondary" id="btnBulkClear">清空內容</button>
        <span id="bulkAccMsg" style="font-size:13px;font-weight:800"></span>
       </div>
       <div id="bulkResultBox" style="margin-top:10px"></div>
      </div>
    `;

    function refreshBulkPreview() {
      const wrap = $("#bulkPreviewWrap"), msg = $("#bulkAccMsg"), raw = $("#bulkAccText").value;
      if (!raw.trim()) { bulkUsersDraft = []; wrap.innerHTML = ""; return; }
      try {
        bulkUsersDraft = parseBulkUsersText(raw);
        const seen = new Set();
        let validCount = 0, badCount = 0;
        const rows = bulkUsersDraft.slice(0, 100).map((u, idx) => {
          let err = "";
          if (!/^[a-z0-9_]{3,20}$/.test(u.username)) err = "帳號格式不符";
          else if (seen.has(u.username)) err = "清單內重複";
          else if (u.initial_password && u.initial_password.length < 6) err = "密碼少於 6 碼";
          seen.add(u.username);
          if (err) badCount++; else validCount++;
          return `<tr>
            <td>${idx + 1}</td><td><b>${esc(u.username || "(空)")}</b></td>
            <td>${esc(u.display_name || u.username)}</td><td>${esc(u.class_name || "—")}</td>
            <td>${u.role === "admin" ? "👑 管理員" : u.role === "teacher" ? "👩‍🏫 教師" : "🏰 學員"}</td>
            <td>${u.initial_password ? "指定初始密碼" : "首次登入自設"}</td>
            <td>${err ? `<span class="pill off">${err}</span>` : `<span class="pill ok">可建立</span>`}</td>
          </tr>`;
        }).join("");
        const more = bulkUsersDraft.length > 100
          ? `<tr><td colspan="7" style="text-align:center;color:#64748b">… 僅預覽前 100 筆（共 ${bulkUsersDraft.length} 筆）</td></tr>`
          : "";
        wrap.innerHTML = `
          <div style="font-size:13px;font-weight:800;margin-bottom:6px;color:#0f172a">
           匯入預覽：共 ${bulkUsersDraft.length} 筆（格式正確 ${validCount} 筆${badCount ? `，有誤 ${badCount} 筆` : ""}）
          </div>
          <div class="table-wrap" style="max-height:190px">
           <table><thead><tr><th>#</th><th>帳號</th><th>姓名</th><th>班級</th><th>角色</th><th>密碼方式</th><th>檢查</th></tr></thead><tbody>${rows}${more}</tbody></table>
          </div>`;
        msg.textContent = "";
      } catch (err) {
        bulkUsersDraft = []; wrap.innerHTML = "";
        msg.style.color = "#dc2626"; msg.textContent = `解析失敗：${err.message}`;
      }
    }

    $("#btnSampleUserCsv").onclick = () => downloadBulkUserSample("csv");
    $("#btnSampleUserJson").onclick = () => downloadBulkUserSample("json");
    $("#bulkAccText").oninput = refreshBulkPreview;
    $("#btnBulkClear").onclick = () => {
      $("#bulkAccText").value = "";
      $("#bulkResultBox").innerHTML = "";
      $("#bulkAccMsg").textContent = "";
      refreshBulkPreview();
    };

    $("#btnGenSeq").onclick = () => {
      const prefix = $("#genPrefix").value.trim().toLowerCase().replace(/[^a-z0-9_]/g, "");
      const start = Math.max(1, Number($("#genStart").value) || 1);
      const end = Math.max(start, Math.min(start + 299, Number($("#genEnd").value) || start));
      const pad = Number($("#genPad").value) || 2;
      const cls = $("#genClass").value.trim();
      const lines = [];
      for (let i = start; i <= end; i++) {
        const num = pad > 1 ? String(i).padStart(pad, "0") : String(i);
        lines.push(`${prefix}${num},${cls ? `${cls} ${num}號` : `${num}號`},${cls}`);
      }
      $("#bulkAccText").value = lines.join("\n");
      refreshBulkPreview();
    };

    $("#bulkUserFile").onchange = async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try { $("#bulkAccText").value = await file.text(); refreshBulkPreview(); }
      catch (err) { $("#bulkAccMsg").style.color = "#dc2626"; $("#bulkAccMsg").textContent = `讀檔失敗：${err.message}`; }
    };

    $("#btnRunBulkUsers").onclick = async () => {
      const msg = $("#bulkAccMsg"), box = $("#bulkResultBox");
      refreshBulkPreview();
      if (!bulkUsersDraft.length) { msg.style.color = "#dc2626"; msg.textContent = "請先產生、上傳或貼上使用者清單"; return; }
      $("#btnRunBulkUsers").disabled = true;
      msg.style.color = "#d97706"; msg.textContent = `正在建立 ${bulkUsersDraft.length} 筆帳號…`;
      try {
        const res = await App.api("admin_bulk_create_accounts", { accounts: bulkUsersDraft });
        msg.style.color = "#16a34a";
        msg.textContent = `✅ 完成！成功建立 ${res.created_count} 筆，略過 ${res.skipped_count || 0} 筆。`;
        const skipHtml = (res.skipped && res.skipped.length)
          ? `<div style="margin-top:8px;font-size:12px;color:#b91c1c"><b>略過明細：</b><br>${res.skipped.map((s) => `• ${esc(s.username)}：${esc(s.reason)}`).join("<br>")}</div>`
          : "";
        box.innerHTML = `<div class="auth-hint" style="margin-top:0"><b>批量建立結果：</b>成功建立 <b>${res.created_count}</b> 位使用者！ <button class="secondary sm-btn" id="btnViewAllAfterBulk" style="margin-left:8px">前往使用者清單</button>${skipHtml}</div>`;
        $("#btnViewAllAfterBulk").onclick = () => App.openAdminPanel("accounts");
      } catch (err) {
        msg.style.color = "#dc2626"; msg.textContent = err.message;
      } finally {
        $("#btnRunBulkUsers").disabled = false;
      }
    };
  }

  /* -------------------- 4. JSON 題庫管理 -------------------- */
  async function loadAdminQuestions(targetSelector = "#adminBody") {
    const container = $(targetSelector);
    if (!container) return;
    try {
      const res = await App.api("admin_list_questions", { category: adminQCategory });
      adminQuestionsCache = res.questions || [];
      state.categories = res.categories || [];
      renderAdminQuestions(targetSelector);
    } catch (err) {
      container.innerHTML = `<p class="info-text" style="color:#dc2626">${esc(err.message)}</p>`;
    }
  }

  function downloadSampleJson() {
    const sample = [
      { category: "自然科學", difficulty: "easy", question: "太陽系中體積最大的行星是哪一顆？", options: ["地球", "火星", "木星", "土星"], correct_index: 2, explanation: "木星是太陽系體積與質量最大的行星。" },
      { category: "國中數學", difficulty: "normal", question: "直角三角形兩股長為 3 與 4，斜邊長為多少？", options: ["5", "6", "7", "8"], correct_index: 0, explanation: "依畢氏定理 √(3²+4²) = 5。" },
      { category: "英文單字", difficulty: "normal", question: "「library」的中文意思是？", options: ["體育館", "圖書館", "實驗室", "餐廳"], answer: "B", explanation: "library 是圖書館。" }
    ];
    const blob = new Blob([JSON.stringify(sample, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = "hex_realm_questions_sample.json"; a.click();
    URL.revokeObjectURL(url);
  }

  function renderAdminQuestions(targetSelector = "#adminBody") {
    const container = $(targetSelector);
    if (!container) return;
    parsedImportData = null;
    const catOptions = [`<option value="all" ${adminQCategory === "all" ? "selected" : ""}>全部分類</option>`]
      .concat((state.categories || []).map((c) => `<option value="${esc(c)}" ${adminQCategory === c ? "selected" : ""}>${esc(c)}</option>`)).join("");

    const letters = "ABCDEF";
    const listHtml = adminQuestionsCache.map((q) => `
      <div class="q-item">
       <div style="display:flex;justify-content:space-between;gap:8px;align-items:center">
        <div><span class="pill student">${esc(q.category)}</span> <span class="pill ok">${esc(q.difficulty)}</span> ${q.audio_url ? `<button type="button" class="secondary sm-btn" style="padding:2px 8px;font-size:11px;margin-right:4px" data-play-qaudio="${esc(q.audio_url)}">🔊 試聽</button>` : ""}<b>#${q.id} ${esc(q.question)}</b></div>
        <button class="danger sm-btn" data-delq="${q.id}">刪除</button>
       </div>
       <div style="font-size:12px;color:#334155">
        ${(q.options || []).map((opt, idx) => `<span style="margin-right:10px;${idx === q.correct_index ? "color:#15803d;font-weight:900" : ""}">${letters[idx] || idx}. ${esc(opt)}${idx === q.correct_index ? " ✓" : ""}</span>`).join("")}
       </div>
       ${q.explanation ? `<div style="font-size:12px;color:#64748b">解析：${esc(q.explanation)}</div>` : ""}
      </div>
    `).join("");

    container.innerHTML = `
      <div class="admin-card">
       <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px">
        <h3 style="margin:0">📤 JSON 批次匯入題庫</h3>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button type="button" class="primary sm-btn" id="btnLoadMoeBank">🔊 載入教育部 100% 台語漢字語音範例（80題）</button>
          <button class="secondary sm-btn" id="btnDownloadSample">⬇ 下載 JSON 範例檔</button>
        </div>
       </div>
       <div class="row-grid">
        <div class="field" style="margin:0"><label>選擇 .json 題庫檔案</label><input type="file" id="jsonFileInput" accept=".json,application/json"></div>
        <div class="field" style="margin:0"><label>匯入模式</label><select id="importMode"><option value="append">追加到現有題庫</option><option value="replace">覆蓋全部題庫（清空舊題）</option></select></div>
        <div class="field" style="margin:0"><label>預設分類</label><input id="importDefaultCat" value="自訂題庫" maxlength="40"></div>
       </div>
       <div class="field" style="margin-top:8px">
        <label>或直接貼上 JSON（支援 <code>[{question, options, correct_index, explanation, category, audio_url}]</code>）</label>
        <textarea id="jsonPasteInput" rows="4" placeholder='[{"category":"台語對話｜交際寒暄","question":"聽語音，揀出空缺的台語漢字：「恁（　　）今年幾歲矣？」","options":["小弟","先生","同學","朋友"],"correct_index":0,"explanation":"完整句子：恁小弟今年幾歲矣？","audio_url":"audio/quiz/moe_45957.mp3"}]'></textarea>
       </div>
       <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
        <button class="primary" id="btnRunImport">開始匯入題庫</button>
        <span id="importStatus" style="font-size:13px;font-weight:800"></span>
       </div>
      </div>

      <div class="admin-card">
       <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">
        <h3 style="margin:0">資料庫題庫列表（目前顯示 ${adminQuestionsCache.length} 題）</h3>
        <div style="display:flex;gap:8px;align-items:center">
         <select id="adminQFilter" style="padding:6px 10px;border:1px solid #cbd5e1;border-radius:8px;background:#ffffff;color:#0f172a">${catOptions}</select>
         <button class="danger sm-btn" id="btnClearQ">清空此分類</button>
        </div>
       </div>
       <div class="table-wrap" style="max-height:300px">
        ${listHtml || `<p class="info-text" style="text-align:center;padding:18px;color:#64748b">目前沒有題目，請使用上方 JSON 工具匯入題庫。</p>`}
       </div>
      </div>
    `;

    $("#btnDownloadSample").onclick = downloadSampleJson;
    const btnMoe = $("#btnLoadMoeBank");
    if (btnMoe) {
      btnMoe.onclick = async () => {
        const st = $("#importStatus");
        btnMoe.disabled = true;
        try {
          const resp = await fetch("audio/taigi_moe_starter_bank.json?v=20270101b");
          if (!resp.ok) throw new Error("找不到教育部台語範例題庫檔案");
          const text = await resp.text();
          parsedImportData = JSON.parse(text);
          $("#jsonPasteInput").value = text;
          if (st) {
            st.style.color = "#16a34a";
            st.textContent = `✅ 已載入教育部 100% 台語漢字＋真人語音題庫（${parsedImportData.length} 題），點「開始匯入題庫」即可寫入！`;
          }
          App.toast?.(`已載入 ${parsedImportData.length} 題教育部台語語音題庫，請點「開始匯入題庫」寫入資料庫！`, "ok");
        } catch (err) {
          if (st) { st.style.color = "#dc2626"; st.textContent = err.message; }
          App.toast?.(err.message, "error");
        } finally {
          btnMoe.disabled = false;
        }
      };
    }
    container.querySelectorAll("[data-play-qaudio]").forEach((btn) => {
      btn.onclick = () => App.quizAudio?.play?.(btn.dataset.playQaudio, btn);
    });
    $("#adminQFilter").onchange = (e) => { adminQCategory = e.target.value; loadAdminQuestions(targetSelector); };
    $("#jsonFileInput").onchange = async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const st = $("#importStatus");
      try {
        const text = await file.text();
        $("#jsonPasteInput").value = text;
        parsedImportData = JSON.parse(text);
        const count = Array.isArray(parsedImportData)
          ? parsedImportData.length
          : Array.isArray(parsedImportData?.questions)
            ? parsedImportData.questions.length
            : Object.values(parsedImportData || {}).flat().length;
        st.style.color = "#16a34a"; st.textContent = `✅ 已讀取「${file.name}」（約 ${count} 題），點「開始匯入題庫」寫入。`;
      } catch (err) {
        parsedImportData = null; st.style.color = "#dc2626"; st.textContent = `JSON 解析失敗：${err.message}`;
      }
    };
    $("#btnRunImport").onclick = async () => {
      const st = $("#importStatus"), mode = $("#importMode").value;
      if (mode === "replace" && !confirm("確定要清空現有全部題庫並以本次 JSON 覆蓋嗎？")) return;
      let data = parsedImportData;
      const rawText = $("#jsonPasteInput").value.trim();
      if (!data && rawText) {
        try { data = JSON.parse(rawText); }
        catch (err) { st.style.color = "#dc2626"; st.textContent = `JSON 格式錯誤：${err.message}`; return; }
      }
      if (!data) { st.style.color = "#dc2626"; st.textContent = "請先選擇 JSON 檔案或貼上內容"; return; }
      st.style.color = "#d97706"; st.textContent = "匯入中…"; $("#btnRunImport").disabled = true;
      try {
        const res = await App.api("admin_import_questions", {
          questions: data,
          mode,
          default_category: $("#importDefaultCat").value.trim() || "自訂題庫"
        });
        (App.toast || alert)(`匯入完成！成功匯入 ${res.imported_count} 題${res.skipped_count ? `，略過 ${res.skipped_count} 題` : ""}。`);
        adminQCategory = "all";
        await loadAdminQuestions(targetSelector);
      } catch (err) {
        st.style.color = "#dc2626"; st.textContent = err.message;
      } finally {
        $("#btnRunImport").disabled = false;
      }
    };
    $("#btnClearQ").onclick = async () => {
      if (!confirm(`確定要清空${adminQCategory === "all" ? "全部題庫" : `「${adminQCategory}」分類`}嗎？`)) return;
      await App.api("admin_clear_questions", { category: adminQCategory });
      await loadAdminQuestions(targetSelector);
    };
    document.querySelectorAll("[data-delq]").forEach((btn) => {
      btn.onclick = async () => {
        await App.api("admin_delete_question", { question_id: Number(btn.dataset.delq) });
        await loadAdminQuestions(targetSelector);
      };
    });
  }

  /* -------------------- 5. 📊 Supabase 免費額度與系統監控 -------------------- */
  function fmtBytes(b) {
    const n = Number(b || 0);
    if (n >= 1073741824) return `${(n / 1073741824).toFixed(2)} GB`;
    if (n >= 1048576) return `${(n / 1048576).toFixed(2)} MB`;
    if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${n} B`;
  }

  async function loadAdminQuota() {
    try {
      const res = await App.api("admin_system_usage");
      const u = res.usage || {};
      const dbPct = Math.min(100, (Number(u.db_size_bytes || 0) / Number(u.db_limit_bytes || 524288000)) * 100);
      const callsPct = Math.min(100, (Number(u.edge_calls || 0) / Number(u.edge_calls_limit || 500000)) * 100);
      const egressPct = Math.min(100, (Number(u.estimated_egress_bytes || 0) / Number(u.egress_limit_bytes || 5368709120)) * 100);
      const onlineNow = state.onlineCount || 0;
      const onlinePct = Math.min(100, (onlineNow / Number(u.realtime_conn_limit || 200)) * 100);

      const dbRem = Math.max(0, Number(u.db_limit_bytes || 524288000) - Number(u.db_size_bytes || 0));
      const callsRem = Math.max(0, Number(u.edge_calls_limit || 500000) - Number(u.edge_calls || 0));
      const egressRem = Math.max(0, Number(u.egress_limit_bytes || 5368709120) - Number(u.estimated_egress_bytes || 0));

      const tableRows = (u.tables || []).map((t) => `<tr>
        <td><code>public.${esc(t.name)}</code></td>
        <td>約 ${Math.max(0, Number(t.rows || 0)).toLocaleString()} 筆</td>
        <td>${fmtBytes(t.bytes)}</td>
      </tr>`).join("");

      const lastAct = u.last_activity_at ? new Date(u.last_activity_at).toLocaleString("zh-TW") : "剛剛";

      $("#adminBody").innerHTML = `
        <div class="admin-card">
         <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px">
          <h3 style="margin:0">📊 Supabase Free 方案額度監控（統計月份：${esc(u.year_month || "本月")}）</h3>
          <div class="actions-inline">
           <button class="secondary sm-btn" id="btnRefreshQuota">🔄 重新整理</button>
           <a class="primary sm-btn" href="${App.SUPABASE_USAGE_URL}" target="_blank" rel="noopener" style="text-decoration:none">🔗 開啟 Supabase 官方用量總覽</a>
          </div>
         </div>

         <div class="quota-grid">
          <div class="quota-box">
           <div class="quota-label">🗄️ 資料庫容量（即時精準）</div>
           <div class="quota-val">${fmtBytes(u.db_size_bytes)} / 500 MB</div>
           <div class="quota-bar ${dbPct > 80 ? "warn" : ""}"><div style="width:${Math.max(1.5, dbPct).toFixed(1)}%"></div></div>
           <div class="quota-sub">已用 ${dbPct.toFixed(1)}%｜剩餘約 <b>${fmtBytes(dbRem)}</b></div>
          </div>

          <div class="quota-box">
           <div class="quota-label">⚡ 本月 API 呼叫（系統追蹤）</div>
           <div class="quota-val">${Number(u.edge_calls || 0).toLocaleString()} / 500,000</div>
           <div class="quota-bar ${callsPct > 80 ? "warn" : ""}"><div style="width:${Math.max(1.5, callsPct).toFixed(1)}%"></div></div>
           <div class="quota-sub">已用 ${callsPct.toFixed(2)}%｜剩餘約 <b>${callsRem.toLocaleString()} 次</b></div>
          </div>

          <div class="quota-box">
           <div class="quota-label">🌐 本月預估 API 流量（系統追蹤）</div>
           <div class="quota-val">${fmtBytes(u.estimated_egress_bytes)} / 5 GB</div>
           <div class="quota-bar ${egressPct > 80 ? "warn" : ""}"><div style="width:${Math.max(1.5, egressPct).toFixed(1)}%"></div></div>
           <div class="quota-sub">剩餘約 <b>${fmtBytes(egressRem)}</b>（完整含 Realtime 流量請看官方頁）</div>
          </div>

          <div class="quota-box">
           <div class="quota-label">📡 目前同時在線連線</div>
           <div class="quota-val">${onlineNow} / 200 人</div>
           <div class="quota-bar ${onlinePct > 80 ? "warn" : ""}"><div style="width:${Math.max(1.5, onlinePct).toFixed(1)}%"></div></div>
           <div class="quota-sub">免費版峰值同時在線上限 200 人</div>
          </div>
         </div>

         <div class="auth-hint" style="margin-top:0">
          ⏱️ <b>免費版防休眠狀態：</b>最後資料庫活動時間為 <b>${esc(lastAct)}</b>。Supabase Free 專案若連續 <b>7 天</b>完全無活動會自動暫停，只要期間有人登入即可維持活躍。
         </div>
        </div>

        <div class="admin-card">
         <h3>🗂️ 各資料表空間明細</h3>
         <div class="table-wrap" style="max-height:240px">
          <table>
           <thead><tr><th>資料表</th><th>預估筆數</th><th>佔用空間（含索引）</th></tr></thead>
           <tbody>${tableRows}</tbody>
          </table>
         </div>
        </div>
      `;
      $("#btnRefreshQuota").onclick = loadAdminQuota;
    } catch (err) {
      $("#adminBody").innerHTML = `<p class="info-text" style="color:#dc2626">${esc(err.message)}</p>`;
    }
  }

  /* -------------------- 6. 📈 錯題統計（管理員／教師共用） -------------------- */
  async function loadQuizStats(targetContainerSelector = "#adminBody") {
    const container = $(targetContainerSelector);
    if (!container) return;
    container.innerHTML = `<p class="info-text">載入錯題統計中…</p>`;
    try {
      const res = await App.api("get_quiz_stats");
      const summary = res.summary || res || {};
      const rawList = Array.isArray(res.questions) ? res.questions : (Array.isArray(res.stats) ? res.stats : []);

      const normalized = rawList.map((q) => {
        const attempts = Number(q.attempts ?? q.total_attempts ?? 0);
        const correct = Number(q.correct ?? q.correct_count ?? q.correct_attempts ?? 0);
        const wrong = Number(q.wrong ?? q.wrong_count ?? Math.max(0, attempts - correct));
        const rate = attempts > 0
          ? Math.round((correct / attempts) * 1000) / 10
          : (q.accuracy != null ? Number(q.accuracy) : (q.accuracy_rate != null ? Number(q.accuracy_rate) : 0));
        return {
          id: q.id ?? q.question_id,
          category: q.category || "未分類",
          question: q.question || "",
          attempts,
          correct,
          wrong,
          rate
        };
      });

      const totalAttempts = Number(
        summary.total_attempts ?? res.total_attempts ?? normalized.reduce((s, q) => s + q.attempts, 0)
      );
      const totalCorrect = Number(
        summary.total_correct ?? res.total_correct ?? normalized.reduce((s, q) => s + q.correct, 0)
      );
      const avgRate = summary.avg_accuracy != null
        ? Number(summary.avg_accuracy)
        : (summary.overall_accuracy != null
          ? Number(summary.overall_accuracy)
          : (totalAttempts > 0 ? Math.round((totalCorrect / totalAttempts) * 1000) / 10 : 0));
      const activeQuestions = Number(
        summary.active_questions ?? summary.total_questions ?? res.active_questions ?? res.total_questions ?? normalized.length
      );

      const hardest = normalized
        .filter((q) => q.attempts > 0)
        .sort((a, b) => a.rate - b.rate || b.wrong - a.wrong || b.attempts - a.attempts)
        .slice(0, 30);

      const rowsHtml = hardest.map((q, idx) => {
        const barColor = q.rate < 50 ? "#ef4444" : q.rate < 75 ? "#f59e0b" : "#10b981";
        return `<tr>
          <td>#${idx + 1}</td>
          <td><span class="pill student">${esc(q.category)}</span></td>
          <td style="max-width:340px;white-space:normal;line-height:1.45"><b>#${esc(q.id)}</b> ${esc(q.question)}</td>
          <td>${q.attempts.toLocaleString()} 次<br><small style="color:#64748b">對 ${q.correct} / 錯 ${q.wrong}</small></td>
          <td style="min-width:130px">
            <div style="display:flex;align-items:center;gap:8px">
              <div class="stat-bar-wrap" style="flex:1"><div class="stat-bar-fill" style="width:${Math.max(2, Math.min(100, q.rate)).toFixed(1)}%;background:${barColor}"></div></div>
              <b style="min-width:44px;text-align:right;color:${barColor}">${q.rate.toFixed(1)}%</b>
            </div>
          </td>
        </tr>`;
      }).join("");

      container.innerHTML = `
        <div class="admin-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:10px">
            <h3 style="margin:0">📈 全站答題與錯題統計</h3>
            <button type="button" class="secondary sm-btn" id="btnRefreshQuizStats">🔄 重新整理</button>
          </div>
          <div class="quota-grid" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr))">
            <div class="quota-box">
              <div class="quota-label">📝 總答題次數</div>
              <div class="quota-val">${totalAttempts.toLocaleString()} 次</div>
            </div>
            <div class="quota-box">
              <div class="quota-label">🎯 全體平均答對率</div>
              <div class="quota-val" style="color:${avgRate < 60 ? "#dc2626" : "#059669"}">${avgRate.toFixed(1)}%</div>
            </div>
            <div class="quota-box">
              <div class="quota-label">📚 啟用題數</div>
              <div class="quota-val">${activeQuestions.toLocaleString()} 題</div>
            </div>
          </div>
        </div>

        <div class="admin-card">
          <h3 style="margin-top:0">🔥 最易答錯題目 Top 30（依答對率由低到高）</h3>
          <div class="table-wrap" style="max-height:380px">
            <table>
              <thead><tr><th>排名</th><th>分類</th><th>題目內容</th><th>作答次數</th><th>答對率</th></tr></thead>
              <tbody>${rowsHtml || `<tr><td colspan="5" style="text-align:center;padding:18px;color:#64748b">目前尚無作答紀錄，待學生開始答題後將自動統計錯題率。</td></tr>`}</tbody>
            </table>
          </div>
        </div>
      `;
      const refBtn = $("#btnRefreshQuizStats");
      if (refBtn) refBtn.onclick = () => loadQuizStats(targetContainerSelector);
    } catch (err) {
      container.innerHTML = `<p class="info-text" style="color:#dc2626">${esc(err.message)}</p>`;
    }
  }

  /* -------------------- 6.5. 📢 公告管理（Markdown） -------------------- */
  async function loadAdminAnnouncements(editItem = null) {
    const container = $("#adminBody");
    if (!container) return;
    container.innerHTML = `<p class="info-text">載入系統公告中…</p>`;
    try {
      const res = await App.api("admin_list_announcements");
      adminAnnouncementsCache = Array.isArray(res.announcements) ? res.announcements : [];
      state.announcements = adminAnnouncementsCache.filter((a) => a.is_active !== false);
      renderAdminAnnouncements(editItem);
    } catch (err) {
      container.innerHTML = `<p class="info-text" style="color:#dc2626">${esc(err.message)}</p>`;
    }
  }

  function renderAdminAnnouncements(editItem = null) {
    const container = $("#adminBody");
    if (!container) return;
    const isEditing = Boolean(editItem && editItem.id);
    const titleVal = isEditing ? (editItem.title || "") : "";
    const contentVal = isEditing ? (editItem.content_md || "") : "";
    const pinnedChecked = isEditing ? Boolean(editItem.is_pinned) : false;
    const activeChecked = isEditing ? Boolean(editItem.is_active) : true;

    const listHtml = adminAnnouncementsCache.map((a) => {
      const dateStr = a.updated_at || a.created_at
        ? new Date(a.updated_at || a.created_at).toLocaleString("zh-TW", {
            year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit"
          })
        : "";
      const plainSnippet = String(a.content_md || "").replace(/\s+/g, " ").trim();
      const snippet = plainSnippet.length > 90 ? `${plainSnippet.slice(0, 90)}…` : plainSnippet;
      const isActive = a.is_active !== false;
      return `
        <div class="announce-card ${a.is_pinned ? "pinned" : ""}" style="margin-bottom:10px;padding:12px 14px">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap">
            <div style="flex:1;min-width:220px">
              <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                ${a.is_pinned ? `<span class="pill warn">📌 置頂</span>` : ""}
                <span class="pill ${isActive ? "ok" : "off"}">${isActive ? "✅ 顯示中" : "隱藏"}</span>
                <b style="font-size:15px">${esc(a.title)}</b>
                ${dateStr ? `<span class="announce-date">${esc(dateStr)}</span>` : ""}
              </div>
              <p style="margin:6px 0 0;font-size:12.5px;color:#475569;line-height:1.5">${esc(snippet || "（無內文）")}</p>
            </div>
            <div class="actions-inline">
              <button type="button" class="secondary sm-btn" data-ann-edit="${esc(a.id)}">✏️ 編輯</button>
              <button type="button" class="secondary sm-btn" data-ann-toggle="${esc(a.id)}">${isActive ? "🙈 隱藏" : "👁️ 顯示"}</button>
              <button type="button" class="danger sm-btn" data-ann-del="${esc(a.id)}">🗑️ 刪除</button>
            </div>
          </div>
        </div>
      `;
    }).join("");

    container.innerHTML = `
      <div class="admin-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px">
          <h3 style="margin:0">${isEditing ? "✏️ 編輯 Markdown 公告" : "📢 建立 Markdown 公告"}</h3>
          <button type="button" class="secondary sm-btn" id="btnAnnPreview">👁️ 即時預覽</button>
        </div>

        <div class="field" style="margin-bottom:10px">
          <label for="annTitle">公告標題（最多 80 字）*</label>
          <input id="annTitle" maxlength="80" placeholder="例如：本週期中考加分活動開跑！" value="${esc(titleVal)}">
        </div>

        <div style="display:flex;gap:16px;flex-wrap:wrap;align-items:center;margin-bottom:10px">
          <label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:700;cursor:pointer">
            <input id="annPinned" type="checkbox" ${pinnedChecked ? "checked" : ""} style="width:16px;height:16px">
            📌 置頂
          </label>
          <label style="display:inline-flex;align-items:center;gap:6px;font-size:13px;font-weight:700;cursor:pointer">
            <input id="annActive" type="checkbox" ${activeChecked ? "checked" : ""} style="width:16px;height:16px">
            👁️ 啟用顯示（學生進入必看）
          </label>
        </div>

        <div class="field" style="margin-bottom:10px">
          <label for="annContentMd">公告內文（支援 Markdown）*</label>
          <textarea id="annContentMd" rows="6" placeholder="# 標題 / **粗體** / - 清單 / [連結](https://...)">${esc(contentVal)}</textarea>
        </div>

        <div id="annPreviewBox" class="announce-card" style="display:none;background:#f8fafc;margin-bottom:10px">
          <div style="font-size:12px;font-weight:800;color:#64748b;margin-bottom:8px">👁️ Markdown 即時預覽</div>
          <div id="annPreviewBody" class="md-body"></div>
        </div>

        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
          <button type="button" class="primary" id="btnAnnSave">${isEditing ? "💾 更新公告" : "📤 發佈公告"}</button>
          ${isEditing ? `<button type="button" class="secondary" id="btnAnnCancelEdit">取消編輯</button>` : ""}
          <span id="annFormMsg" style="font-size:13px;font-weight:800"></span>
        </div>
      </div>

      <div class="admin-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap">
          <h3 style="margin:0">📋 所有系統公告（共 ${adminAnnouncementsCache.length} 則）</h3>
          <button type="button" class="secondary sm-btn" id="btnAnnRefresh">🔄 重新整理</button>
        </div>
        ${listHtml || `<p class="info-text" style="text-align:center;color:#64748b;padding:16px">目前尚未建立任何系統公告。</p>`}
      </div>
    `;

    let previewOpen = false;
    const syncPreview = () => {
      if (!previewOpen) return;
      const mdText = $("#annContentMd")?.value || "";
      const previewBody = $("#annPreviewBody");
      if (previewBody) {
        previewBody.innerHTML = App.renderMarkdown(mdText) || `<p style="color:#94a3b8">（尚無內容可預覽）</p>`;
      }
    };

    $("#btnAnnPreview").onclick = () => {
      previewOpen = !previewOpen;
      const box = $("#annPreviewBox");
      if (box) box.style.display = previewOpen ? "block" : "none";
      $("#btnAnnPreview").textContent = previewOpen ? "🙈 隱藏預覽" : "👁️ 即時預覽";
      syncPreview();
    };
    $("#annContentMd").oninput = syncPreview;
    $("#btnAnnRefresh").onclick = () => loadAdminAnnouncements(null);

    if ($("#btnAnnCancelEdit")) {
      $("#btnAnnCancelEdit").onclick = () => renderAdminAnnouncements(null);
    }

    $("#btnAnnSave").onclick = async () => {
      const msg = $("#annFormMsg");
      msg.style.color = "#dc2626";
      msg.textContent = "";
      const title = ($("#annTitle")?.value || "").trim();
      const contentMd = ($("#annContentMd")?.value || "").trim();
      if (!title) { msg.textContent = "請輸入公告標題"; return; }
      if (!contentMd) { msg.textContent = "請輸入公告內文"; return; }

      const btn = $("#btnAnnSave");
      btn.disabled = true;
      try {
        const payload = {
          title,
          content_md: contentMd,
          is_pinned: Boolean($("#annPinned")?.checked),
          is_active: Boolean($("#annActive")?.checked)
        };
        if (isEditing) {
          payload.id = editItem.id;
          payload.announcement_id = editItem.id;
        }
        await App.api("admin_save_announcement", payload);
        await loadAdminAnnouncements(null);
      } catch (err) {
        msg.textContent = err.message;
        btn.disabled = false;
      }
    };

    document.querySelectorAll("[data-ann-edit]").forEach((btn) => {
      btn.onclick = () => {
        const target = adminAnnouncementsCache.find((x) => String(x.id) === String(btn.dataset.annEdit));
        if (target) {
          renderAdminAnnouncements(target);
          const titleInput = $("#annTitle");
          if (titleInput) titleInput.focus();
        }
      };
    });

    document.querySelectorAll("[data-ann-toggle]").forEach((btn) => {
      btn.onclick = async () => {
        const target = adminAnnouncementsCache.find((x) => String(x.id) === String(btn.dataset.annToggle));
        if (!target) return;
        btn.disabled = true;
        try {
          await App.api("admin_save_announcement", {
            id: target.id,
            announcement_id: target.id,
            title: target.title,
            content_md: target.content_md,
            is_pinned: Boolean(target.is_pinned),
            is_active: !(target.is_active !== false)
          });
          await loadAdminAnnouncements(null);
        } catch (err) {
          (App.toast || alert)(err.message);
          btn.disabled = false;
        }
      };
    });

    document.querySelectorAll("[data-ann-del]").forEach((btn) => {
      btn.onclick = async () => {
        const id = btn.dataset.annDel;
        if (!confirm("確定要永久刪除此則公告嗎？")) return;
        btn.disabled = true;
        try {
          await App.api("admin_delete_announcement", { id, announcement_id: id });
          await loadAdminAnnouncements(null);
        } catch (err) {
          (App.toast || alert)(err.message);
          btn.disabled = false;
        }
      };
    });
  }

  /* -------------------- 7. 👩‍🏫 教師班級作業台 -------------------- */
  App.openTeacherPanel = function (tab = "assignments") {
    if (state.role !== "teacher" && state.role !== "admin") return;
    App.openModal(
      "👩‍🏫 教師班級作業台",
      `<div class="tabs">
        <button class="tab-btn ${tab === "assignments" ? "active" : ""}" id="tTabAssign">📝 班級作業</button>
        <button class="tab-btn ${tab === "stats" ? "active" : ""}" id="tTabStats">📈 錯題統計</button>
        <button class="tab-btn ${tab === "questions" ? "active" : ""}" id="tTabQuestions">📚 題庫管理</button>
       </div>
       <div id="teacherBody"><p class="info-text">載入資料中…</p></div>`,
      true
    );
    $("#tTabAssign").onclick = () => App.openTeacherPanel("assignments");
    $("#tTabStats").onclick = () => App.openTeacherPanel("stats");
    $("#tTabQuestions").onclick = () => App.openTeacherPanel("questions");

    if (tab === "assignments") loadTeacherAssignments();
    else if (tab === "stats") loadQuizStats("#teacherBody");
    else loadAdminQuestions("#teacherBody");
  };

  async function loadTeacherAssignments() {
    const container = $("#teacherBody");
    if (!container) return;
    container.innerHTML = `<p class="info-text">載入班級作業中…</p>`;
    try {
      const res = await App.api("teacher_list_assignments");
      const assignments = Array.isArray(res.assignments) ? res.assignments : [];
      const availClasses = Array.isArray(res.available_classes) ? res.available_classes : [];
      if (Array.isArray(res.categories) && res.categories.length) {
        state.categories = res.categories;
      }

      const isTeacher = state.role === "teacher";
      const lockedClass = (state.className || "").trim();
      const missingTeacherClass = isTeacher && !lockedClass;

      const catOpts = [`<option value="all">全部分類（不限科目）</option>`]
        .concat((state.categories || []).map((c) => `<option value="${esc(c)}">${esc(c)}</option>`))
        .join("");

      const classFieldHtml = isTeacher
        ? `<div class="field" style="margin:0">
             <label>指派班級（教師鎖定）*</label>
             <input id="taClass" value="${esc(lockedClass)}" readonly style="background:#f1f5f9;color:#475569;cursor:not-allowed">
           </div>`
        : `<div class="field" style="margin:0">
             <label>指派班級*</label>
             <input id="taClass" list="taAvailClasses" placeholder="例如 808班" value="${esc(availClasses[0] || lockedClass)}" maxlength="30">
             <datalist id="taAvailClasses">${availClasses.map((c) => `<option value="${esc(c)}"></option>`).join("")}</datalist>
           </div>`;

      const listHtml = assignments.map((a) => {
        const students = Array.isArray(a.students) ? a.students : [];
        const target = Math.max(1, Number(a.target_correct || 1));
        const totalStudents = Number(a.total_students ?? students.length);
        const completedCount = Number(
          a.completed_count ?? students.filter((s) => Boolean(s.completed || s.claimed_at || Number(s.correct_count ?? s.progress ?? 0) >= target)).length
        );
        const dueStr = a.due_at ? new Date(a.due_at).toLocaleString("zh-TW", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
        const catLabel = (!a.category || a.category === "all") ? "全部分類" : a.category;

        const stuRows = students.map((s) => {
          const prog = Number(s.correct_count ?? s.progress ?? 0);
          const done = Boolean(s.completed || s.claimed_at || prog >= target);
          const statusHtml = s.claimed_at
            ? `<span class="pill ok">✅ 已完成（已領獎）</span>`
            : done
              ? `<span class="pill ok">✅ 已完成</span>`
              : `<span class="pill warn">⏳ 進行中</span>`;
          return `<tr>
            <td><b>${esc(s.display_name || s.username)}</b></td>
            <td><code>${esc(s.username)}</code></td>
            <td>${Math.min(prog, target)} / ${target} 題</td>
            <td>${statusHtml}</td>
          </tr>`;
        }).join("");

        return `
          <div class="assign-card" style="margin-bottom:10px">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap">
              <div>
                <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap">
                  <b style="font-size:15px">${esc(a.title)}</b>
                  <span class="pill admin">${esc(a.class_name)}</span>
                  <span class="pill student">${esc(catLabel)}</span>
                  <span class="pill ok">已完成 ${completedCount} / ${totalStudents} 人</span>
                </div>
                <div style="font-size:12px;color:#475569;margin-top:6px;display:flex;gap:8px;flex-wrap:wrap;align-items:center">
                  <span>🎯 目標答對 <b>${target}</b> 題</span>
                  <span>🎁 獎勵：🌾+${Number(a.reward_food || 0)} 🪙+${Number(a.reward_gold || 0)} ⚔️+${Number(a.reward_soldiers || 0)}</span>
                  ${dueStr ? `<span>⏰ 截止：${esc(dueStr)}</span>` : ""}
                </div>
              </div>
              <button type="button" class="danger sm-btn" data-del-assign="${esc(a.id)}">🗑️ 刪除作業</button>
            </div>
            <details style="margin-top:8px">
              <summary style="cursor:pointer;font-size:13px;font-weight:700;color:#2563eb;user-select:none">👥 檢視全班完成進度（${totalStudents} 位學員）</summary>
              <div class="table-wrap" style="max-height:240px;margin-top:8px">
                <table>
                  <thead><tr><th>姓名</th><th>帳號</th><th>進度</th><th>狀態</th></tr></thead>
                  <tbody>${stuRows || `<tr><td colspan="4" style="text-align:center;padding:12px;color:#64748b">此班級目前沒有學員</td></tr>`}</tbody>
                </table>
              </div>
            </details>
          </div>
        `;
      }).join("");

      container.innerHTML = `
        <div class="admin-card">
          <h3 style="margin-top:0">➕ 派發新班級作業</h3>
          ${missingTeacherClass ? `<div class="auth-hint" style="background:#fef2f2;border-color:#fca5a5;color:#991b1b;margin-bottom:10px">⚠️ 您的教師帳號尚未設定所屬班級，請聯絡管理員設定班級後即可派發作業。</div>` : ""}
          <div class="row-grid">
            ${classFieldHtml}
            <div class="field" style="margin:0"><label>作業名稱*</label><input id="taTitle" placeholder="例如：自然第三單元複習" maxlength="60"></div>
            <div class="field" style="margin:0"><label>指定題庫分類</label><select id="taCategory">${catOpts}</select></div>
            <div class="field" style="margin:0"><label>目標答對題數</label><input id="taTarget" type="number" value="10" min="1" max="100"></div>
          </div>
          <div class="row-grid" style="margin-top:8px">
            <div class="field" style="margin:0"><label>獎勵糧食 🌾</label><input id="taFood" type="number" value="150" min="0" max="5000"></div>
            <div class="field" style="margin:0"><label>獎勵金幣 🪙</label><input id="taGold" type="number" value="150" min="0" max="5000"></div>
            <div class="field" style="margin:0"><label>獎勵士兵 ⚔️</label><input id="taSoldiers" type="number" value="12" min="0" max="200"></div>
            <div class="field" style="margin:0"><label>截止時間（選填）</label><input id="taDue" type="datetime-local"></div>
          </div>
          <div style="display:flex;align-items:center;gap:10px;margin-top:12px;flex-wrap:wrap">
            <button type="button" class="primary" id="btnCreateAssign" ${missingTeacherClass ? "disabled" : ""}>📤 派發班級作業</button>
            <span id="taMsg" style="font-size:13px;font-weight:800"></span>
          </div>
        </div>

        <div class="admin-card">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap">
            <h3 style="margin:0">📋 已派發的班級作業（共 ${assignments.length} 項）</h3>
            <button type="button" class="secondary sm-btn" id="btnRefreshAssign">🔄 重新整理</button>
          </div>
          ${listHtml || `<p class="info-text" style="text-align:center;color:#64748b;padding:16px">目前尚未派發任何班級作業。</p>`}
        </div>
      `;

      $("#btnRefreshAssign").onclick = loadTeacherAssignments;

      $("#btnCreateAssign").onclick = async () => {
        const msg = $("#taMsg");
        msg.style.color = "#dc2626";
        msg.textContent = "";
        const className = ($("#taClass")?.value || "").trim();
        const title = ($("#taTitle")?.value || "").trim();
        if (!className) { msg.textContent = "請填寫指派班級"; return; }
        if (!title) { msg.textContent = "請填寫作業名稱"; return; }
        const dueRaw = $("#taDue")?.value || "";
        const btn = $("#btnCreateAssign");
        btn.disabled = true;
        try {
          await App.api("teacher_create_assignment", {
            class_name: className,
            title,
            category: $("#taCategory").value || "all",
            target_correct: Math.max(1, Number($("#taTarget").value) || 10),
            reward_food: Math.max(0, Number($("#taFood").value) || 0),
            reward_gold: Math.max(0, Number($("#taGold").value) || 0),
            reward_soldiers: Math.max(0, Number($("#taSoldiers").value) || 0),
            due_at: dueRaw ? new Date(dueRaw).toISOString() : null
          });
          await loadTeacherAssignments();
        } catch (err) {
          msg.textContent = err.message;
          btn.disabled = false;
        }
      };

      document.querySelectorAll("[data-del-assign]").forEach((btn) => {
        btn.onclick = async () => {
          if (!confirm("確定要刪除此班級作業嗎？學生未領取的進度將一併移除。")) return;
          btn.disabled = true;
          try {
            await App.api("teacher_delete_assignment", { assignment_id: btn.dataset.delAssign });
            await loadTeacherAssignments();
          } catch (err) {
            (App.toast || alert)(err.message);
            btn.disabled = false;
          }
        };
      });
    } catch (err) {
      container.innerHTML = `<p class="info-text" style="color:#dc2626">${esc(err.message)}</p>`;
    }
  }

  /* -------------------- 8. 💻 管理員駭客風外掛終端 (GOD MODE) -------------------- */
  App.openHackerConsole = async function () {
    if (state.role !== "admin") return;
    if (App.loadWorldKingdoms) await App.loadWorldKingdoms().catch(() => {});
    const kingdoms = Object.values(App.worldKingdoms || {}).sort((a, b) =>
      String(a.name || a.kingdom_name || "").localeCompare(String(b.name || b.kingdom_name || ""))
    );

    const selQ = state.selected ? state.selected.q : (state.kingdom?.capital_q ?? 0);
    const selR = state.selected ? state.selected.r : (state.kingdom?.capital_r ?? 0);
    const curOwnerId = App.tileOwnerIndex?.[App.tileKey(selQ, selR)] || "";
    const curTile = curOwnerId ? App.worldKingdoms?.[curOwnerId]?.tiles?.[App.tileKey(selQ, selR)] : null;

    const kOpts = kingdoms.map((k) =>
      `<option value="${esc(k.account_id)}">${esc(k.kingdom_name || k.name || k.username || k.account_id.slice(0, 6))} (${esc(k.class_name || "未分班")} · ⬡${Object.keys(k.tiles || {}).length})</option>`
    ).join("");
    const ownerOpts = `<option value="">[無主荒地 / 強制回收]</option>` + kOpts;

    App.openModal(
      "💻 ROOT@HEX-REALM :: GOD_MODE_TERMINAL",
      `<div class="hk-terminal">
        <div class="hk-banner">
          [ACCESS GRANTED :: ADMIN OVERRIDE] 直接寫入 Supabase 資料庫，修改後即時同步全服大地圖。
        </div>

        <div class="hk-box">
          <h3 style="margin-top:0">01 // 竄改玩家資源與王國狀態</h3>
          <div class="field" style="margin-bottom:8px">
            <label>TARGET_KINGDOM（選擇目標玩家王國）</label>
            <select id="hkPlayerSel">${kOpts || `<option value="">尚無王國</option>`}</select>
          </div>
          <div class="row-grid">
            <div class="field"><label>🪙 金幣 (gold)</label><input id="hkGold" type="number" min="0" value="0"></div>
            <div class="field"><label>🌾 糧食 (food)</label><input id="hkFood" type="number" min="0" value="0"></div>
            <div class="field"><label>⚔️ 士兵 (soldiers)</label><input id="hkSoldiers" type="number" min="0" value="0"></div>
            <div class="field"><label>🏆 獎盃 (trophies)</label><input id="hkTrophies" type="number" min="0" value="0"></div>
            <div class="field"><label>🔥 連勝 (streak)</label><input id="hkStreak" type="number" min="0" value="0"></div>
            <div class="field"><label>🛡️ 護盾分鐘 (0=移除)</label><input id="hkShield" type="number" min="0" placeholder="留空不改"></div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
            <button type="button" class="hk-btn solid" id="hkApplyPlayer">⚡ 寫入資源修改</button>
            <button type="button" class="hk-btn" id="hkPresetRich">+9999 糧金</button>
            <button type="button" class="hk-btn" id="hkPresetArmy">+200 士兵</button>
            <button type="button" class="hk-btn" id="hkInstantAll">⏱️ 全建築瞬間完工</button>
            <button type="button" class="hk-btn" id="hkClearShield">🧹 清除護盾</button>
            <button type="button" class="hk-btn danger" id="hkWipeKingdom">☢️ 直接滅國</button>
          </div>
        </div>

        <div class="hk-box">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:8px">
            <h3 style="margin:0">02 // 竄改任意土地座標狀態 (HEX_OVERRIDE)</h3>
            <button type="button" class="hk-btn" id="hkUseSelected">🎯 帶入地圖選中格 (${selQ}, ${selR})</button>
          </div>
          <div class="row-grid">
            <div class="field"><label>座標 Q</label><input id="hkTileQ" type="number" value="${selQ}"></div>
            <div class="field"><label>座標 R</label><input id="hkTileR" type="number" value="${selR}"></div>
            <div class="field"><label>擁有者 (owner)</label><select id="hkTileOwner">${ownerOpts}</select></div>
            <div class="field"><label>建築類型 (type)</label>
              <select id="hkTileType">
                <option value="empty">🌿 空地 (empty)</option>
                <option value="capital">👑 首都主堡 (capital)</option>
                <option value="house">🏠 民宅 (house)</option>
                <option value="farm">🌾 農田 (farm)</option>
                <option value="mine">⛏️ 金礦 (mine)</option>
                <option value="barracks">⚔️ 兵營 (barracks)</option>
                <option value="wall">🧱 城牆 (wall)</option>
                <option value="tower">🏰 箭塔堡壘 (tower)</option>
              </select>
            </div>
            <div class="field"><label>建築等級 (lv)</label>
              <select id="hkTileLv"><option value="1">Lv.1</option><option value="2">Lv.2</option><option value="3">Lv.3</option><option value="4">Lv.4</option><option value="5">Lv.5</option></select>
            </div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px">
            <button type="button" class="hk-btn solid" id="hkApplyTile">🗺️ 立即覆寫此格狀態</button>
            <button type="button" class="hk-btn" id="hkJumpTile">📍 鏡頭飛到此座標</button>
          </div>
        </div>

        <div class="hk-log" id="hkLog">
          <div>[SYS] GOD_MODE_TERMINAL READY. Awaiting root command...</div>
        </div>
      </div>`,
      true
    );

    const logLine = (msg, isErr = false) => {
      const box = $("#hkLog");
      if (!box) return;
      const ts = new Date().toLocaleTimeString("zh-TW", { hour12: false });
      const div = document.createElement("div");
      if (isErr) div.className = "err";
      div.textContent = `[${ts}] ${msg}`;
      box.prepend(div);
    };

    const fillPlayerFields = (accId) => {
      const k = App.worldKingdoms?.[accId];
      if (!k) return;
      if ($("#hkGold")) $("#hkGold").value = String(Math.round(k.gold || 0));
      if ($("#hkFood")) $("#hkFood").value = String(Math.round(k.food || 0));
      if ($("#hkSoldiers")) $("#hkSoldiers").value = String(Math.round(k.soldiers || 0));
      if ($("#hkTrophies")) $("#hkTrophies").value = String(Math.round(k.trophies || 0));
      if ($("#hkStreak")) $("#hkStreak").value = String(Math.round(k.streak || 0));
      if ($("#hkShield")) $("#hkShield").value = "";
    };

    const fillTileFields = (q, r) => {
      const tk = App.tileKey(q, r);
      const oid = App.tileOwnerIndex?.[tk] || "";
      const t = oid ? App.worldKingdoms?.[oid]?.tiles?.[tk] : null;
      if ($("#hkTileQ")) $("#hkTileQ").value = String(q);
      if ($("#hkTileR")) $("#hkTileR").value = String(r);
      if ($("#hkTileOwner")) $("#hkTileOwner").value = oid;
      if ($("#hkTileType")) $("#hkTileType").value = t?.type && t.type !== "expanding" ? t.type : "empty";
      if ($("#hkTileLv")) $("#hkTileLv").value = String(Math.max(1, Math.min(5, Number(t?.lv || 1))));
    };

    if ($("#hkPlayerSel")) {
      if (state.playerId && App.worldKingdoms?.[state.playerId]) $("#hkPlayerSel").value = state.playerId;
      fillPlayerFields($("#hkPlayerSel").value);
      $("#hkPlayerSel").onchange = (e) => fillPlayerFields(e.target.value);
    }
    fillTileFields(selQ, selR);

    $("#hkUseSelected").onclick = () => {
      const q = state.selected ? state.selected.q : 0;
      const r = state.selected ? state.selected.r : 0;
      fillTileFields(q, r);
      logLine(`LOADED_TILE (${q}, ${r})`);
    };

    $("#hkJumpTile").onclick = () => {
      const q = Number($("#hkTileQ").value || 0);
      const r = Number($("#hkTileR").value || 0);
      App.closeModal();
      if (App.centerOnTile) App.centerOnTile(q, r);
    };

    const runGodKingdom = async (payload, desc) => {
      const accId = $("#hkPlayerSel")?.value;
      if (!accId) { logLine("ERR: 未選擇目標王國", true); return; }
      try {
        const t0 = performance.now();
        const res = await App.api("admin_god_update_kingdom", { account_id: accId, ...payload });
        if (res && res.kingdom) {
          if (App.worldKingdoms) App.worldKingdoms[accId] = { ...(App.worldKingdoms[accId] || {}), ...res.kingdom };
          if (accId === state.playerId) state.kingdom = { ...(state.kingdom || {}), ...res.kingdom };
          if (App.updateHUD) App.updateHUD();
        }
        if (App.loadWorldKingdoms) await App.loadWorldKingdoms();
        fillPlayerFields(accId);
        logLine(`OK :: ${desc} (${Math.round(performance.now() - t0)}ms)`);
        App.sfx?.correct?.();
      } catch (err) {
        logLine(`ERR :: ${err.message}`, true);
      }
    };

    $("#hkApplyPlayer").onclick = () => {
      const payload = {
        gold: Number($("#hkGold").value),
        food: Number($("#hkFood").value),
        soldiers: Number($("#hkSoldiers").value),
        trophies: Number($("#hkTrophies").value),
        streak: Number($("#hkStreak").value)
      };
      if ($("#hkShield").value.trim() !== "") payload.shield_minutes = Number($("#hkShield").value);
      runGodKingdom(payload, `SET gold=${payload.gold} food=${payload.food} soldiers=${payload.soldiers} trophies=${payload.trophies}`);
    };

    $("#hkPresetRich").onclick = () => {
      const g = Number($("#hkGold").value || 0) + 9999;
      const f = Number($("#hkFood").value || 0) + 9999;
      runGodKingdom({ gold: g, food: f }, `INJECT +9999 gold/food -> (${g}, ${f})`);
    };

    $("#hkPresetArmy").onclick = () => {
      const s = Number($("#hkSoldiers").value || 0) + 200;
      runGodKingdom({ soldiers: s }, `INJECT +200 soldiers -> ${s}`);
    };

    $("#hkInstantAll").onclick = () => runGodKingdom({ instant_finish_all: true }, "INSTANT_COMPLETE all busy tiles");
    $("#hkClearShield").onclick = () => runGodKingdom({ shield_minutes: 0 }, "CLEAR shield_until");
    $("#hkWipeKingdom").onclick = () => {
      if (!confirm("⚠️ 確定要直接滅掉此玩家的王國嗎？")) return;
      runGodKingdom({ wipe_kingdom: true }, "WIPE_KINGDOM executed");
    };

    $("#hkApplyTile").onclick = async () => {
      const q = Number($("#hkTileQ").value);
      const r = Number($("#hkTileR").value);
      const owner_id = $("#hkTileOwner").value;
      const type = $("#hkTileType").value;
      const lv = Number($("#hkTileLv").value || 1);
      try {
        const t0 = performance.now();
        await App.api("admin_god_edit_tile", { q, r, owner_id, type, lv, clear_busy: true });
        if (App.loadWorldKingdoms) await App.loadWorldKingdoms();
        logLine(`OK :: TILE (${q},${r}) -> owner=${owner_id ? owner_id.slice(0, 6) : "NEUTRAL"} type=${type} lv=${lv} (${Math.round(performance.now() - t0)}ms)`);
        App.sfx?.build?.();
      } catch (err) {
        logLine(`ERR :: ${err.message}`, true);
      }
    };
  };
})(window.HexRealm);
