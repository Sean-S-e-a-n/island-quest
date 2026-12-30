"use strict";

/* ============================================================
   js/icons.js — Apple SF Symbols 風格極簡線性／柔雙色 SVG 圖示
   無漸層、無立體反光、統一 1.75px 圓頭幾何線條
   《六角王國｜HEX REALM》
============================================================ */
window.HexRealm = window.HexRealm || {};

(function (App) {
  const SPRITE_ID = "hexIconSprite";

  const SPRITE_MARKUP = `
<svg id="${SPRITE_ID}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" style="position:absolute;width:0;height:0;overflow:hidden;pointer-events:none">

  <!-- 品牌極簡六角皇冠標誌（開機＆登入） -->
  <symbol id="ico-brand" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
    <path d="M12 2.5L20 7.1v9.8L12 21.5 4 16.9V7.1z" fill="currentColor" fill-opacity="0.12"/>
    <path d="M7.5 14.5l1-5 3.5 2.5 3.5-2.5 1 5z"/>
    <path d="M7.5 14.5h9"/>
  </symbol>

  <!-- ==================== 5 大資源列（柔雙色極簡線條） ==================== -->
  <!-- 1. 人口 -->
  <symbol id="ico-pop" viewBox="0 0 24 24" fill="none" stroke="#2563eb" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="9.5" cy="8" r="3.2" fill="#2563eb" fill-opacity="0.13"/>
    <path d="M3.5 19.5c0-3 2.7-5 6-5s6 2 6 5"/>
    <path d="M15.8 5.5a2.8 2.8 0 0 1 0 5.4"/>
    <path d="M17.5 14.7c1.8.6 3 2.2 3 4.8"/>
  </symbol>

  <!-- 2. 糧食 -->
  <symbol id="ico-food" viewBox="0 0 24 24" fill="none" stroke="#16a34a" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    <path d="M12 20.5V7"/>
    <path d="M12 14c-3.8 0-6.5-2.4-6.5-6 3.6 0 6.5 2.4 6.5 6z" fill="#16a34a" fill-opacity="0.14"/>
    <path d="M12 11c3.8 0 6.5-2.4 6.5-6-3.6 0-6.5 2.4-6.5 6z" fill="#16a34a" fill-opacity="0.14"/>
    <path d="M12 18c-3 0-5.2-1.8-5.5-4.5"/>
    <path d="M12 16.5c3 0 5.2-1.8 5.5-4.5"/>
  </symbol>

  <!-- 3. 金幣（極簡六角幣） -->
  <symbol id="ico-gold" viewBox="0 0 24 24" fill="none" stroke="#d97706" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    <path d="M12 2.8l7.6 4.4v9.6L12 21.2 4.4 16.8V7.2z" fill="#f59e0b" fill-opacity="0.15"/>
    <path d="M12 8.2L15.2 12 12 15.8 8.8 12z"/>
  </symbol>

  <!-- 4. 兵力（極簡雙劍） -->
  <symbol id="ico-soldiers" viewBox="0 0 24 24" fill="none" stroke="#dc2626" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    <path d="M5 5l12 12"/>
    <path d="M19 5L7 17"/>
    <path d="M4.5 14.5l5 5"/>
    <path d="M19.5 14.5l-5 5"/>
    <path d="M4 20l2.2-2.2M20 20l-2.2-2.2"/>
  </symbol>

  <!-- 5. 榮譽獎盃 -->
  <symbol id="ico-trophies" viewBox="0 0 24 24" fill="none" stroke="#d97706" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    <path d="M7 4h10v5a5 5 0 0 1-10 0V4z" fill="#f59e0b" fill-opacity="0.14"/>
    <path d="M7 6H4.5a1.5 1.5 0 0 0 0 3H7"/>
    <path d="M17 6h2.5a1.5 1.5 0 0 1 0 3H17"/>
    <path d="M12 14v5"/>
    <path d="M8.5 19.5h7"/>
  </symbol>

  <!-- ==================== 7 種建築（極簡建築線條） ==================== -->
  <!-- 6. 首都主堡 -->
  <symbol id="ico-b-capital" viewBox="0 0 24 24" fill="none" stroke="#2563eb" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
    <path d="M4 20V9h3.5V6h2v2h5V6h2v3H20v11z" fill="#2563eb" fill-opacity="0.11"/>
    <path d="M9.5 20v-4.5a2.5 2.5 0 0 1 5 0V20"/>
    <path d="M12 6V3.5"/>
    <path d="M12 3.5l3 1-3 1"/>
  </symbol>

  <!-- 7. 民宅 -->
  <symbol id="ico-b-house" viewBox="0 0 24 24" fill="none" stroke="#ea580c" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
    <path d="M3.5 11.2L12 4.2l8.5 7"/>
    <path d="M5.5 9.8V19.5h13V9.8" fill="#ea580c" fill-opacity="0.11"/>
    <path d="M10 19.5v-5h4v5"/>
  </symbol>

  <!-- 8. 農田風車 -->
  <symbol id="ico-b-farm" viewBox="0 0 24 24" fill="none" stroke="#16a34a" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
    <path d="M8.5 20l1.5-9h4l1.5 9z" fill="#16a34a" fill-opacity="0.12"/>
    <path d="M6.5 4.5l11 11"/>
    <path d="M17.5 4.5l-11 11"/>
    <circle cx="12" cy="10" r="1.4" fill="#16a34a"/>
    <path d="M5 20h14"/>
  </symbol>

  <!-- 9. 金礦（極簡礦石晶體） -->
  <symbol id="ico-b-mine" viewBox="0 0 24 24" fill="none" stroke="#d97706" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
    <path d="M6.5 4.5h11l3 5.5L12 20 3.5 10z" fill="#f59e0b" fill-opacity="0.13"/>
    <path d="M3.5 10h17"/>
    <path d="M9.5 4.5L8 10l4 10 4-10-1.5-5.5"/>
  </symbol>

  <!-- 10. 兵營（極簡盾牌） -->
  <symbol id="ico-b-barracks" viewBox="0 0 24 24" fill="none" stroke="#dc2626" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
    <path d="M12 3l7.5 3v5.5c0 4.8-3.1 8.4-7.5 9.8-4.4-1.4-7.5-5-7.5-9.8V6z" fill="#dc2626" fill-opacity="0.11"/>
    <path d="M12 7.5v8"/>
    <path d="M9 11.5h6"/>
  </symbol>

  <!-- 11. 箭塔 -->
  <symbol id="ico-b-tower" viewBox="0 0 24 24" fill="none" stroke="#475569" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
    <path d="M7 20l1.2-11h7.6L17 20z" fill="#64748b" fill-opacity="0.12"/>
    <path d="M6 5h2.5v2h2.5V5h2v2h2.5V5H18v4H6z"/>
    <path d="M12 12.5v3"/>
    <path d="M5.5 20h13"/>
  </symbol>

  <!-- 12. 城牆 -->
  <symbol id="ico-b-wall" viewBox="0 0 24 24" fill="none" stroke="#64748b" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
    <path d="M3.5 6h3.5v2.5h3.2V6h3.6v2.5H17V6h3.5v13.5h-17z" fill="#64748b" fill-opacity="0.11"/>
    <path d="M3.5 14h17"/>
    <path d="M9.5 14v5.5M14.5 14v5.5M12 8.5V14"/>
  </symbol>

  <!-- 空地六角 -->
  <symbol id="ico-terrain-grass" viewBox="0 0 24 24" fill="none" stroke="#16a34a" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
    <path d="M12 3.2l7.6 4.4v8.8L12 20.8 4.4 16.4V7.6z" fill="#16a34a" fill-opacity="0.11"/>
  </symbol>

  <!-- ==================== 核心按鈕＆選單（純淨 SF 線條風） ==================== -->
  <!-- 13. 答題 -->
  <symbol id="ico-quiz" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    <path d="M3.5 6.5c2.4-.9 5.5-.7 8.5 1 3-1.7 6.1-1.9 8.5-1v11.2c-2.4-.9-5.5-.7-8.5 1-3-1.7-6.1-1.9-8.5-1z" fill="currentColor" fill-opacity="0.12"/>
    <path d="M12 7.5v11.2"/>
  </symbol>

  <!-- 14. 作業 -->
  <symbol id="ico-assign" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
    <rect x="5" y="4.5" width="14" height="16.5" rx="2.5" fill="currentColor" fill-opacity="0.08"/>
    <path d="M9 4.5V3.5a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 3.5v1"/>
    <path d="M8.5 11.5l1.5 1.5 3-3"/>
    <path d="M8.5 16.5h7"/>
  </symbol>

  <!-- 15. 世界與排行 -->
  <symbol id="ico-world" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="12" cy="12" r="8.8" fill="currentColor" fill-opacity="0.08"/>
    <ellipse cx="12" cy="12" rx="4" ry="8.8"/>
    <path d="M3.5 12h17"/>
  </symbol>

  <!-- 16. 公會 -->
  <symbol id="ico-guild" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
    <path d="M12 3.2l7 2.8v5.2c0 4.5-2.9 7.9-7 9.4-4.1-1.5-7-4.9-7-9.4V6z" fill="currentColor" fill-opacity="0.09"/>
    <path d="M9 12l2 2 4-4"/>
  </symbol>

  <!-- 17. 商城 -->
  <symbol id="ico-shop" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
    <path d="M6 8.5h12l1 11a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19.5z" fill="currentColor" fill-opacity="0.09"/>
    <path d="M9 8.5V6.5a3 3 0 0 1 6 0v2"/>
  </symbol>

  <!-- 18. 公告 -->
  <symbol id="ico-announce" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
    <path d="M4.5 10h3.5l8.5-4.5v13L8 14H4.5a1.5 1.5 0 0 1-1.5-1.5v-1A1.5 1.5 0 0 1 4.5 10z" fill="currentColor" fill-opacity="0.09"/>
    <path d="M7.5 14l1.5 5"/>
    <path d="M19.5 9.5a3.5 3.5 0 0 1 0 5"/>
  </symbol>

  <!-- 19. 每日任務 -->
  <symbol id="ico-daily" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
    <path d="M12 3.5l2.5 5.1 5.6.8-4 4 .9 5.6-5-2.6-5 2.6.9-5.6-4-4 5.6-.8z" fill="currentColor" fill-opacity="0.1"/>
  </symbol>

  <!-- 20. 戰報 -->
  <symbol id="ico-logs" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
    <rect x="5" y="3.5" width="14" height="17" rx="2.5" fill="currentColor" fill-opacity="0.08"/>
    <path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4.5"/>
  </symbol>

  <!-- 21. 玩法說明（指南針） -->
  <symbol id="ico-guide" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="12" cy="12" r="8.8" fill="currentColor" fill-opacity="0.08"/>
    <path d="M15.6 8.4l-2.1 5.1-5.1 2.1 2.1-5.1z"/>
  </symbol>

  <!-- 22. 回主堡（極簡皇冠） -->
  <symbol id="ico-home" viewBox="0 0 24 24" fill="none" stroke="#d97706" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    <path d="M4 17.5L5.5 8l4.5 3.5L12 6l2 5.5L18.5 8 20 17.5z" fill="#f59e0b" fill-opacity="0.15"/>
    <path d="M4 17.5h16"/>
  </symbol>

  <!-- 23. 日夜光影：循環 / 白天 / 夕陽 / 星夜 -->
  <symbol id="ico-time-cycle" viewBox="0 0 24 24" fill="none" stroke="#334155" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="12" cy="12" r="8.5"/>
    <path d="M12 3.5a8.5 8.5 0 0 0 0 17z" fill="#f59e0b" fill-opacity="0.28" stroke="none"/>
    <path d="M12 3.5v17"/>
  </symbol>
  <symbol id="ico-time-day" viewBox="0 0 24 24" fill="none" stroke="#d97706" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="12" cy="12" r="4.2" fill="#f59e0b" fill-opacity="0.18"/>
    <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4"/>
  </symbol>
  <symbol id="ico-time-sunset" viewBox="0 0 24 24" fill="none" stroke="#ea580c" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    <path d="M6.5 16a5.5 5.5 0 0 1 11 0" fill="#fb923c" fill-opacity="0.18"/>
    <path d="M3.5 16h17"/>
    <path d="M7.5 19.5h9"/>
    <path d="M12 5.5v2M6.2 8.2l1.4 1.4M17.8 8.2l-1.4 1.4"/>
  </symbol>
  <symbol id="ico-time-night" viewBox="0 0 24 24" fill="none" stroke="#4f46e5" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
    <path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a8 8 0 1 0 9.5 9.5z" fill="#6366f1" fill-opacity="0.16"/>
  </symbol>

  <!-- 24. 設定齒輪 -->
  <symbol id="ico-settings" viewBox="0 0 24 24" fill="none" stroke="#334155" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
    <circle cx="12" cy="12" r="3" fill="#64748b" fill-opacity="0.12"/>
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09c-.66 0-1.25.4-1.51 1z"/>
  </symbol>

  <!-- 25. 教師 / 管理 / 駭客 / 選單 -->
  <symbol id="ico-teacher" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
    <path d="M2.5 9.5L12 5l9.5 4.5L12 14z" fill="currentColor" fill-opacity="0.1"/>
    <path d="M6.5 11.5v4.5c0 1.7 2.5 3 5.5 3s5.5-1.3 5.5-3v-4.5"/>
  </symbol>
  <symbol id="ico-admin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
    <path d="M4 7h10M18 7h2M4 17h4M12 17h8"/>
    <circle cx="16" cy="7" r="2"/>
    <circle cx="10" cy="17" r="2"/>
  </symbol>
  <symbol id="ico-hacker" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
    <rect x="3" y="4.5" width="18" height="15" rx="2.5" fill="currentColor" fill-opacity="0.1"/>
    <path d="M7.5 9.5l3 2.5-3 2.5"/>
    <path d="M12.5 14.5h4"/>
  </symbol>
  <symbol id="ico-menu" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round">
    <path d="M4.5 7h15M4.5 12h15M4.5 17h15"/>
  </symbol>
</svg>`;

  function injectSprite() {
    if (document.getElementById(SPRITE_ID)) return;
    const host = document.createElement("div");
    host.innerHTML = SPRITE_MARKUP.trim();
    const svg = host.firstElementChild;
    if (svg && document.body) {
      document.body.insertBefore(svg, document.body.firstChild);
    }
  }

  const FACILITY_ICON_MAP = {
    capital: "b-capital",
    house: "b-house",
    farm: "b-farm",
    mine: "b-mine",
    barracks: "b-barracks",
    tower: "b-tower",
    wall: "b-wall",
    empty: "terrain-grass"
  };

  App.icon = function (name, extraClass = "") {
    const safeName = String(name || "").replace(/[^a-z0-9_-]/gi, "");
    if (!safeName) return "";
    const cls = extraClass ? `ui-ico ${extraClass}` : "ui-ico";
    return `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true"><use href="#ico-${safeName}"/></svg>`;
  };

  App.facilityIcon = function (type, extraClass = "ui-ico-md") {
    const id = FACILITY_ICON_MAP[type] || "terrain-grass";
    return App.icon(id, extraClass);
  };

  App.timeIconSvg = function (mode) {
    if (mode === "day") return App.icon("time-day", "ui-ico-ctrl");
    if (mode === "sunset") return App.icon("time-sunset", "ui-ico-ctrl");
    if (mode === "night") return App.icon("time-night", "ui-ico-ctrl");
    return App.icon("time-cycle", "ui-ico-ctrl");
  };

  App.hydrateIcons = function (root) {
    injectSprite();
    const scope = root || document;
    scope.querySelectorAll("[data-ico]").forEach((el) => {
      const name = el.getAttribute("data-ico");
      const cls = el.getAttribute("data-ico-cls") || "";
      if (name) el.innerHTML = App.icon(name, cls);
    });
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => App.hydrateIcons(), { once: true });
  } else {
    App.hydrateIcons();
  }
})(window.HexRealm);
