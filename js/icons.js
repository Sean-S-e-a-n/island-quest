"use strict";

/* ============================================================
   js/icons.js — 統一蘋果微立體漸層 SVG 客製圖示系統
   《六角王國｜HEX REALM》
============================================================ */
window.HexRealm = window.HexRealm || {};

(function (App) {
  const SPRITE_ID = "hexIconSprite";

  const SPRITE_MARKUP = `
<svg id="${SPRITE_ID}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" style="position:absolute;width:0;height:0;overflow:hidden;pointer-events:none">
  <defs>
    <!-- 共用微立體漸層色票 -->
    <linearGradient id="hg-gold" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#fef08a"/>
      <stop offset="48%" stop-color="#f59e0b"/>
      <stop offset="100%" stop-color="#b45309"/>
    </linearGradient>
    <linearGradient id="hg-gold-soft" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#fde68a"/>
      <stop offset="100%" stop-color="#d97706"/>
    </linearGradient>
    <linearGradient id="hg-blue" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#60a5fa"/>
      <stop offset="55%" stop-color="#2563eb"/>
      <stop offset="100%" stop-color="#1e3a8a"/>
    </linearGradient>
    <linearGradient id="hg-sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#7dd3fc"/>
      <stop offset="100%" stop-color="#0284c7"/>
    </linearGradient>
    <linearGradient id="hg-green" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#6ee7b7"/>
      <stop offset="55%" stop-color="#10b981"/>
      <stop offset="100%" stop-color="#047857"/>
    </linearGradient>
    <linearGradient id="hg-red" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#fca5a5"/>
      <stop offset="45%" stop-color="#ef4444"/>
      <stop offset="100%" stop-color="#991b1b"/>
    </linearGradient>
    <linearGradient id="hg-steel" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#f8fafc"/>
      <stop offset="50%" stop-color="#cbd5e1"/>
      <stop offset="100%" stop-color="#64748b"/>
    </linearGradient>
    <linearGradient id="hg-stone" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#e2e8f0"/>
      <stop offset="60%" stop-color="#94a3b8"/>
      <stop offset="100%" stop-color="#475569"/>
    </linearGradient>
    <linearGradient id="hg-wood" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#fcd34d"/>
      <stop offset="40%" stop-color="#d97706"/>
      <stop offset="100%" stop-color="#78350f"/>
    </linearGradient>
    <linearGradient id="hg-roof" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#fb923c"/>
      <stop offset="50%" stop-color="#ea580c"/>
      <stop offset="100%" stop-color="#9a3412"/>
    </linearGradient>
    <linearGradient id="hg-purple" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#d8b4fe"/>
      <stop offset="52%" stop-color="#8b5cf6"/>
      <stop offset="100%" stop-color="#4c1d95"/>
    </linearGradient>
    <linearGradient id="hg-indigo" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#818cf8"/>
      <stop offset="55%" stop-color="#4f46e5"/>
      <stop offset="100%" stop-color="#1e1b4b"/>
    </linearGradient>
    <linearGradient id="hg-sunset" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#fde047"/>
      <stop offset="55%" stop-color="#f97316"/>
      <stop offset="100%" stop-color="#be185d"/>
    </linearGradient>
    <linearGradient id="hg-cream" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="100%" stop-color="#e2e8f0"/>
    </linearGradient>
  </defs>

  <!-- ==================== 5 大資源列圖示 ==================== -->
  <!-- 1. 人口 -->
  <symbol id="ico-pop" viewBox="0 0 24 24">
    <circle cx="16.4" cy="8.2" r="3" fill="url(#hg-sky)" opacity="0.9"/>
    <path d="M13.8 18.8c0-2.6 2.1-4.5 4.7-4.5 1.9 0 3.5 1.1 4 2.8.2.7-.3 1.7-1.1 1.7h-7.6z" fill="url(#hg-sky)" opacity="0.88"/>
    <circle cx="9.2" cy="7.4" r="3.9" fill="url(#hg-blue)"/>
    <circle cx="8.1" cy="6.2" r="1.15" fill="#ffffff" opacity="0.45"/>
    <path d="M2.6 19.3c0-3.5 3-6.1 6.6-6.1s6.6 2.6 6.6 6.1c0 .9-.7 1.7-1.7 1.7H4.3c-1 0-1.7-.8-1.7-1.7z" fill="url(#hg-blue)"/>
    <path d="M5.2 17.5c.8-1.6 2.3-2.5 4-2.5 1.2 0 2.2.4 3 1.1" fill="none" stroke="#ffffff" stroke-width="1.1" stroke-linecap="round" opacity="0.38"/>
  </symbol>

  <!-- 2. 糧食 -->
  <symbol id="ico-food" viewBox="0 0 24 24">
    <path d="M12 21.5V6.5" stroke="#b45309" stroke-width="2" stroke-linecap="round"/>
    <path d="M12 19.5c-3.8-.4-6.4-2.4-7-5.6 3.1.2 5.4 1.6 7 3.8z" fill="url(#hg-green)"/>
    <path d="M12 19.5c3.8-.4 6.4-2.4 7-5.6-3.1.2-5.4 1.6-7 3.8z" fill="url(#hg-green)" opacity="0.88"/>
    <ellipse cx="9.2" cy="13.2" rx="2.9" ry="1.65" transform="rotate(-34 9.2 13.2)" fill="url(#hg-gold)"/>
    <ellipse cx="14.8" cy="13.2" rx="2.9" ry="1.65" transform="rotate(34 14.8 13.2)" fill="url(#hg-gold)"/>
    <ellipse cx="9.4" cy="9.4" rx="2.75" ry="1.55" transform="rotate(-34 9.4 9.4)" fill="url(#hg-gold)"/>
    <ellipse cx="14.6" cy="9.4" rx="2.75" ry="1.55" transform="rotate(34 14.6 9.4)" fill="url(#hg-gold)"/>
    <ellipse cx="12" cy="5.4" rx="1.85" ry="3.2" fill="url(#hg-gold)"/>
    <ellipse cx="11.4" cy="4.6" rx="0.55" ry="1.2" fill="#ffffff" opacity="0.55"/>
  </symbol>

  <!-- 3. 金幣（六角皇家金幣） -->
  <symbol id="ico-gold" viewBox="0 0 24 24">
    <polygon points="12,1.8 20.8,6.9 20.8,17.1 12,22.2 3.2,17.1 3.2,6.9" fill="url(#hg-gold)" stroke="#92400e" stroke-width="0.9" stroke-linejoin="round"/>
    <polygon points="12,4.1 18.8,8.05 18.8,15.95 12,19.9 5.2,15.95 5.2,8.05" fill="url(#hg-gold-soft)" stroke="#fef9c3" stroke-width="0.85" stroke-linejoin="round" opacity="0.95"/>
    <path d="M12 7.2l1.35 2.75 3.05.44-2.2 2.15.52 3.03L12 14.15l-2.72 1.42.52-3.03-2.2-2.15 3.05-.44z" fill="#fffbeb" opacity="0.95"/>
    <path d="M5.6 8.2L12 4.5l4.2 2.4" fill="none" stroke="#ffffff" stroke-width="1.2" stroke-linecap="round" opacity="0.55"/>
  </symbol>

  <!-- 4. 兵力（雙劍交鋒） -->
  <symbol id="ico-soldiers" viewBox="0 0 24 24">
    <!-- 左往右劍刃 -->
    <path d="M4.2 4.2l4.4 1.1 9.6 9.6-2.4 2.4-9.6-9.6z" fill="url(#hg-steel)" stroke="#475569" stroke-width="0.7" stroke-linejoin="round"/>
    <!-- 右往左劍刃 -->
    <path d="M19.8 4.2l-4.4 1.1-9.6 9.6 2.4 2.4 9.6-9.6z" fill="url(#hg-steel)" stroke="#475569" stroke-width="0.7" stroke-linejoin="round"/>
    <path d="M18.4 5.5l-9.2 9.2" stroke="#ffffff" stroke-width="1.1" stroke-linecap="round" opacity="0.75"/>
    <!-- 雙護手與劍柄 -->
    <path d="M4.4 14.2l5.4 5.4" stroke="url(#hg-gold)" stroke-width="2.3" stroke-linecap="round"/>
    <path d="M19.6 14.2l-5.4 5.4" stroke="url(#hg-gold)" stroke-width="2.3" stroke-linecap="round"/>
    <path d="M5.6 18.4L3.8 20.2M18.4 18.4l1.8 1.8" stroke="#991b1b" stroke-width="2.5" stroke-linecap="round"/>
    <circle cx="3.6" cy="20.4" r="1.25" fill="url(#hg-gold)"/>
    <circle cx="20.4" cy="20.4" r="1.25" fill="url(#hg-gold)"/>
  </symbol>

  <!-- 5. 榮譽獎盃 -->
  <symbol id="ico-trophies" viewBox="0 0 24 24">
    <path d="M6.4 5.2H3.6c-.4 0-.7.3-.7.7v1.7c0 2.5 1.8 4.5 4.2 4.8" fill="none" stroke="url(#hg-gold)" stroke-width="2" stroke-linecap="round"/>
    <path d="M17.6 5.2h2.8c.4 0 .7.3.7.7v1.7c0 2.5-1.8 4.5-4.2 4.8" fill="none" stroke="url(#hg-gold)" stroke-width="2" stroke-linecap="round"/>
    <path d="M6.2 3.5h11.6v5.2c0 3.3-2.5 5.9-5.8 5.9s-5.8-2.6-5.8-5.9V3.5z" fill="url(#hg-gold)" stroke="#92400e" stroke-width="0.7" stroke-linejoin="round"/>
    <path d="M8.3 5.3v3.3c0 1.4.7 2.6 1.8 3.3" fill="none" stroke="#ffffff" stroke-width="1.3" stroke-linecap="round" opacity="0.55"/>
    <rect x="10.4" y="14.2" width="3.2" height="3.8" rx="0.6" fill="url(#hg-gold)"/>
    <path d="M7.2 18h9.6c.7 0 1.2.5 1.2 1.2v1.3H6v-1.3c0-.7.5-1.2 1.2-1.2z" fill="url(#hg-blue)" stroke="#1e3a8a" stroke-width="0.6"/>
    <circle cx="12" cy="8.5" r="1.45" fill="#fffbeb" opacity="0.9"/>
  </symbol>

  <!-- ==================== 7 種建築客製圖示 ==================== -->
  <!-- 6. 首都主堡 -->
  <symbol id="ico-b-capital" viewBox="0 0 24 24">
    <!-- 雙側圓塔 -->
    <rect x="3" y="10.5" width="4.5" height="10" rx="0.8" fill="url(#hg-stone)" stroke="#475569" stroke-width="0.6"/>
    <rect x="16.5" y="10.5" width="4.5" height="10" rx="0.8" fill="url(#hg-stone)" stroke="#475569" stroke-width="0.6"/>
    <polygon points="5.25,6.2 2.2,10.8 8.3,10.8" fill="url(#hg-blue)"/>
    <polygon points="18.75,6.2 15.7,10.8 21.8,10.8" fill="url(#hg-blue)"/>
    <!-- 中央大堡 -->
    <rect x="7" y="8.6" width="10" height="11.9" rx="0.9" fill="url(#hg-cream)" stroke="#64748b" stroke-width="0.7"/>
    <polygon points="12,2.2 6.2,9 17.8,9" fill="url(#hg-blue)" stroke="#1e3a8a" stroke-width="0.6" stroke-linejoin="round"/>
    <!-- 皇冠尖頂 -->
    <path d="M9.6 5.2L10.8 3l1.2 1.4L13.2 3l1.2 2.2z" fill="url(#hg-gold)"/>
    <!-- 黃金拱門與亮窗 -->
    <path d="M9.7 20.5v-4.2a2.3 2.3 0 0 1 4.6 0v4.2z" fill="url(#hg-gold)" stroke="#92400e" stroke-width="0.6"/>
    <rect x="10.9" y="10.8" width="2.2" height="2.4" rx="1" fill="#38bdf8"/>
  </symbol>

  <!-- 7. 民宅 -->
  <symbol id="ico-b-house" viewBox="0 0 24 24">
    <rect x="16" y="4.5" width="2.6" height="5" rx="0.5" fill="url(#hg-stone)"/>
    <rect x="5" y="10.5" width="14" height="10" rx="1.4" fill="url(#hg-cream)" stroke="#94a3b8" stroke-width="0.7"/>
    <path d="M2.6 11.4L12 3.6l9.4 7.8c.5.4.2 1.2-.5 1.2H3.1c-.7 0-1-.8-.5-1.2z" fill="url(#hg-roof)" stroke="#9a3412" stroke-width="0.65" stroke-linejoin="round"/>
    <path d="M5.2 10.6L12 5l4.2 3.5" fill="none" stroke="#ffffff" stroke-width="1" stroke-linecap="round" opacity="0.4"/>
    <rect x="7.4" y="13.2" width="3.8" height="3.6" rx="0.8" fill="#fef08a" stroke="#d97706" stroke-width="0.7"/>
    <path d="M13 20.5v-5.2c0-.8.6-1.4 1.4-1.4h1.4c.8 0 1.4.6 1.4 1.4v5.2z" fill="url(#hg-wood)"/>
  </symbol>

  <!-- 8. 農田風車 -->
  <symbol id="ico-b-farm" viewBox="0 0 24 24">
    <ellipse cx="12" cy="19.8" rx="9.5" ry="2.2" fill="url(#hg-green)"/>
    <path d="M8.5 19.6L9.8 9.2h4.4l1.3 10.4z" fill="url(#hg-cream)" stroke="#94a3b8" stroke-width="0.65"/>
    <path d="M9.4 9.5a2.6 2.6 0 0 1 5.2 0z" fill="url(#hg-roof)"/>
    <!-- 四片金黃風車葉 -->
    <g stroke="#92400e" stroke-width="0.55" stroke-linejoin="round">
      <rect x="11.1" y="2.2" width="1.8" height="6.8" rx="0.6" transform="rotate(45 12 9.4)" fill="url(#hg-gold)"/>
      <rect x="11.1" y="9.8" width="1.8" height="6.8" rx="0.6" transform="rotate(45 12 9.4)" fill="url(#hg-gold)"/>
      <rect x="4.8" y="8.5" width="6.8" height="1.8" rx="0.6" transform="rotate(45 12 9.4)" fill="url(#hg-gold)"/>
      <rect x="12.4" y="8.5" width="6.8" height="1.8" rx="0.6" transform="rotate(45 12 9.4)" fill="url(#hg-gold)"/>
    </g>
    <circle cx="12" cy="9.4" r="1.6" fill="url(#hg-wood)" stroke="#fef08a" stroke-width="0.7"/>
    <path d="M10.8 19.6v-3a1.2 1.2 0 0 1 2.4 0v3z" fill="url(#hg-wood)"/>
  </symbol>

  <!-- 9. 金礦 -->
  <symbol id="ico-b-mine" viewBox="0 0 24 24">
    <path d="M2.5 19.5L7.6 7.4c.5-1.1 1.6-1.8 2.8-1.8h3.2c1.2 0 2.3.7 2.8 1.8l5.1 12.1c.3.7-.2 1.5-1 1.5H3.5c-.8 0-1.3-.8-1-1.5z" fill="url(#hg-stone)" stroke="#334155" stroke-width="0.7"/>
    <!-- 坑道拱門 -->
    <path d="M8.2 21v-6.4a3.8 3.8 0 0 1 7.6 0V21z" fill="#1e293b" stroke="url(#hg-wood)" stroke-width="1.6"/>
    <!-- 閃耀金礦晶簇 -->
    <polygon points="6.2,11.6 8.2,8.5 9.8,11.2 7.8,12.8" fill="url(#hg-gold)"/>
    <polygon points="15.2,9.2 17.6,7.2 18.8,10.5 16.2,11.4" fill="url(#hg-gold)"/>
    <polygon points="10.4,19.4 12,15.6 14.1,18.2 12.8,20.4" fill="url(#hg-gold)"/>
    <circle cx="17.2" cy="8.8" r="0.9" fill="#ffffff" opacity="0.8"/>
  </symbol>

  <!-- 10. 兵營 -->
  <symbol id="ico-b-barracks" viewBox="0 0 24 24">
    <!-- 盾徽本體 -->
    <path d="M12 2.4l7.6 2.8v6.1c0 5-3.2 8.7-7.6 10.4-4.4-1.7-7.6-5.4-7.6-10.4V5.2L12 2.4z" fill="url(#hg-red)" stroke="#7f1d1d" stroke-width="0.85" stroke-linejoin="round"/>
    <path d="M12 4.3l5.8 2.1v4.8c0 3.9-2.4 6.8-5.8 8.2-3.4-1.4-5.8-4.3-5.8-8.2V6.4L12 4.3z" fill="none" stroke="#fecaca" stroke-width="0.75" opacity="0.6"/>
    <!-- 盾內銀劍 -->
    <path d="M12 6.2l1.2 2v7.2h-2.4V8.2z" fill="url(#hg-steel)"/>
    <rect x="8.8" y="13.8" width="6.4" height="1.6" rx="0.7" fill="url(#hg-gold)"/>
    <rect x="11.1" y="15.2" width="1.8" height="2.4" rx="0.5" fill="url(#hg-gold)"/>
  </symbol>

  <!-- 11. 箭塔 -->
  <symbol id="ico-b-tower" viewBox="0 0 24 24">
    <path d="M7.8 21l1.2-12h6l1.2 12z" fill="url(#hg-stone)" stroke="#475569" stroke-width="0.7"/>
    <!-- 塔頂垛口 -->
    <path d="M5.6 5.2h2.6v2h2.3v-2h3v2h2.3v-2h2.6v4.6H5.6z" fill="url(#hg-cream)" stroke="#475569" stroke-width="0.7" stroke-linejoin="round"/>
    <!-- 塔旗 -->
    <path d="M12 2.2v3.2" stroke="#475569" stroke-width="1.2" stroke-linecap="round"/>
    <path d="M12 2.2l4.4 1.3-4.4 1.4z" fill="url(#hg-red)"/>
    <!-- 射擊箭孔 -->
    <rect x="11" y="11.8" width="2" height="4.2" rx="1" fill="#0f172a"/>
    <rect x="10.2" y="13.1" width="3.6" height="1.2" rx="0.6" fill="#0f172a"/>
    <rect x="6.5" y="20" width="11" height="1.8" rx="0.7" fill="#64748b"/>
  </symbol>

  <!-- 12. 城牆 -->
  <symbol id="ico-b-wall" viewBox="0 0 24 24">
    <path d="M2.6 6.2h3.8v2.6h3.7V6.2h3.8v2.6h3.7V6.2h3.8v13.6c0 .8-.6 1.4-1.4 1.4H4c-.8 0-1.4-.6-1.4-1.4V6.2z" fill="url(#hg-stone)" stroke="#475569" stroke-width="0.75" stroke-linejoin="round"/>
    <!-- 石磚接縫與亮面 -->
    <path d="M3 12.5h18M3 16.8h18M9 12.5v4.3M15 12.5v4.3M12 8.8v3.7M6.5 16.8v4.2M17.5 16.8v4.2" stroke="#475569" stroke-width="0.75" opacity="0.55"/>
    <rect x="3.5" y="9.4" width="17" height="1.1" rx="0.5" fill="#ffffff" opacity="0.45"/>
  </symbol>

  <!-- 空地/草原 -->
  <symbol id="ico-terrain-grass" viewBox="0 0 24 24">
    <polygon points="12,3 20,7.6 20,16.4 12,21 4,16.4 4,7.6" fill="url(#hg-green)" stroke="#047857" stroke-width="0.8"/>
    <path d="M8.5 14.5c.4-2.5 1.8-4.5 3.5-5.5-.2 2.2.4 4 1.5 5.5" fill="none" stroke="#ecfdf5" stroke-width="1.5" stroke-linecap="round"/>
    <path d="M12.2 14.8c1-1.8 2.2-2.9 3.6-3.4" fill="none" stroke="#ecfdf5" stroke-width="1.4" stroke-linecap="round"/>
  </symbol>

  <!-- ==================== 核心按鈕＆導覽圖示 ==================== -->
  <!-- 13. 答題（智慧法典） -->
  <symbol id="ico-quiz" viewBox="0 0 24 24">
    <path d="M3.2 6.2c2.8-1 6-.8 8.8.8 2.8-1.6 6-1.8 8.8-.8.5.2.8.6.8 1.2v10.8c0 .8-.7 1.3-1.4 1.1-2.5-.8-5.4-.6-8.2.9-2.8-1.5-5.7-1.7-8.2-.9-.7.2-1.4-.3-1.4-1.1V7.4c0-.6.3-1 .8-1.2z" fill="url(#hg-green)" stroke="#065f46" stroke-width="0.7" stroke-linejoin="round"/>
    <path d="M12 7v12.8" stroke="#ecfdf5" stroke-width="1.2" opacity="0.8"/>
    <path d="M5.5 9.8h4M5.5 12.6h4M14.5 9.8h4M14.5 12.6h4" stroke="#ffffff" stroke-width="1.35" stroke-linecap="round" opacity="0.85"/>
    <path d="M17.5 2.4l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z" fill="url(#hg-gold)"/>
  </symbol>

  <!-- 14. 作業 -->
  <symbol id="ico-assign" viewBox="0 0 24 24">
    <rect x="4.5" y="4.2" width="15" height="17.2" rx="2.4" fill="url(#hg-cream)" stroke="#64748b" stroke-width="0.85"/>
    <rect x="8.2" y="2.4" width="7.6" height="3.6" rx="1.4" fill="url(#hg-indigo)"/>
    <path d="M7.6 10.6l1.4 1.4 2.8-3" fill="none" stroke="#10b981" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M13.2 10.6h3.8M7.6 15.2h9.4M7.6 18h6.4" stroke="#64748b" stroke-width="1.5" stroke-linecap="round"/>
  </symbol>

  <!-- 15. 世界與排行 -->
  <symbol id="ico-world" viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="9.2" fill="url(#hg-sky)" stroke="#0369a1" stroke-width="0.8"/>
    <path d="M6.2 8.2c2.2-.8 4.4-.2 5.2 1.4.6 1.2-.8 2.4-1.2 3.8-.3 1.2.8 2.4.2 3.6-1.8-.4-4.2-2.4-4.9-5.2-.3-1.3.1-2.6.7-3.6z" fill="url(#hg-green)"/>
    <path d="M14.4 6.2c2.1.6 3.9 2.2 4.6 4.4-1.4.6-2.8.4-3.6 1.6-.6.9.2 2.4-.8 3.5-1.2-.4-2.1-1.9-1.6-3.7.4-1.5 1.8-2.2 1.4-3.8-.1-.7-.2-1.4 0-2z" fill="url(#hg-green)"/>
    <ellipse cx="12" cy="12" rx="9" ry="3.4" transform="rotate(-18 12 12)" fill="none" stroke="#fef08a" stroke-width="1.1" opacity="0.72"/>
  </symbol>

  <!-- 16. 公會（同盟雙盾） -->
  <symbol id="ico-guild" viewBox="0 0 24 24">
    <path d="M15.4 4.2l5.2 2v4.6c0 3.7-2.2 6.5-5.2 7.9-3-1.4-5.2-4.2-5.2-7.9V6.2z" fill="url(#hg-purple)" stroke="#4c1d95" stroke-width="0.75" opacity="0.92"/>
    <path d="M9.4 5.2l5.8 2.2v5c0 4.1-2.5 7.2-5.8 8.6-3.3-1.4-5.8-4.5-5.8-8.6v-5z" fill="url(#hg-blue)" stroke="#1e3a8a" stroke-width="0.8"/>
    <path d="M9.4 9.2l.95 1.95 2.15.32-1.55 1.5.36 2.15-1.91-1-1.91 1 .36-2.15-1.55-1.5 2.15-.32z" fill="url(#hg-gold)"/>
  </symbol>

  <!-- 17. 商城 -->
  <symbol id="ico-shop" viewBox="0 0 24 24">
    <path d="M8.4 8.2V6.6a3.6 3.6 0 0 1 7.2 0v1.6" fill="none" stroke="url(#hg-gold)" stroke-width="2" stroke-linecap="round"/>
    <path d="M4.6 8.2h14.8l1.2 11.4c.1 1-.7 1.8-1.7 1.8H5.1c-1 0-1.8-.8-1.7-1.8z" fill="url(#hg-gold)" stroke="#92400e" stroke-width="0.75" stroke-linejoin="round"/>
    <polygon points="12,11.2 15.2,14.6 12,18 8.8,14.6" fill="url(#hg-purple)" stroke="#ffffff" stroke-width="0.7"/>
  </symbol>

  <!-- 18. 公告 -->
  <symbol id="ico-announce" viewBox="0 0 24 24">
    <path d="M4 10.2h4.2l8.6-4.4c.7-.3 1.4.2 1.4.9v10.6c0 .7-.7 1.2-1.4.9l-8.6-4.4H4c-.8 0-1.4-.6-1.4-1.4v-.8c0-.8.6-1.4 1.4-1.4z" fill="url(#hg-blue)" stroke="#1e3a8a" stroke-width="0.7" stroke-linejoin="round"/>
    <path d="M7.2 13.8l1.4 5.2c.2.6.8 1 1.4.8l1-.3c.6-.2.9-.8.7-1.4l-1-3.4" fill="url(#hg-gold)"/>
    <path d="M20 9.2c1 .9 1.5 1.8 1.5 2.8s-.5 1.9-1.5 2.8" fill="none" stroke="#f59e0b" stroke-width="1.8" stroke-linecap="round"/>
  </symbol>

  <!-- 19. 每日任務 -->
  <symbol id="ico-daily" viewBox="0 0 24 24">
    <circle cx="12" cy="10.2" r="6.8" fill="url(#hg-gold)" stroke="#92400e" stroke-width="0.75"/>
    <path d="M8.6 16.2L7 21.8l5-2 5 2-1.6-5.6" fill="url(#hg-red)"/>
    <path d="M12 6.4l1.1 2.3 2.5.36-1.8 1.75.43 2.48L12 12.1l-2.23 1.19.43-2.48-1.8-1.75 2.5-.36z" fill="#fffbeb"/>
  </symbol>

  <!-- 20. 戰報 -->
  <symbol id="ico-logs" viewBox="0 0 24 24">
    <path d="M6.2 4h11.6c1 0 1.8.8 1.8 1.8V18c0 1.1-.9 2-2 2H6.4c-1.1 0-2-.9-2-2V5.8c0-1 .8-1.8 1.8-1.8z" fill="url(#hg-cream)" stroke="#b45309" stroke-width="0.9"/>
    <rect x="3.2" y="3.5" width="17.6" height="2.8" rx="1.4" fill="url(#hg-gold)"/>
    <rect x="3.2" y="18.2" width="17.6" height="2.6" rx="1.3" fill="url(#hg-gold)"/>
    <path d="M8 9.6h8M8 12.6h8M8 15.6h5.2" stroke="#92400e" stroke-width="1.45" stroke-linecap="round"/>
  </symbol>

  <!-- 21. 玩法說明（指南針） -->
  <symbol id="ico-guide" viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="9.2" fill="url(#hg-cream)" stroke="url(#hg-gold)" stroke-width="1.8"/>
    <polygon points="15.8,8.2 13.6,13.6 8.2,15.8 10.4,10.4" fill="url(#hg-red)"/>
    <polygon points="8.2,15.8 13.6,13.6 10.4,10.4" fill="url(#hg-blue)"/>
    <circle cx="12" cy="12" r="1.4" fill="#ffffff" stroke="#1e293b" stroke-width="0.7"/>
  </symbol>

  <!-- 22. 回主堡（皇冠） -->
  <symbol id="ico-home" viewBox="0 0 24 24">
    <path d="M3.2 17.5L4.8 7.8l4.7 4.1L12 5.4l2.5 6.5 4.7-4.1 1.6 9.7c.1.8-.5 1.5-1.3 1.5H4.5c-.8 0-1.4-.7-1.3-1.5z" fill="url(#hg-gold)" stroke="#92400e" stroke-width="0.75" stroke-linejoin="round"/>
    <circle cx="12" cy="5.2" r="1.3" fill="#fef08a"/>
    <circle cx="4.8" cy="7.5" r="1.15" fill="#fef08a"/>
    <circle cx="19.2" cy="7.5" r="1.15" fill="#fef08a"/>
    <circle cx="12" cy="14.8" r="1.4" fill="url(#hg-blue)"/>
  </symbol>

  <!-- 23. 日夜光影：循環 / 白天 / 夕陽 / 星夜 -->
  <symbol id="ico-time-cycle" viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="8.8" fill="url(#hg-indigo)" stroke="#475569" stroke-width="0.7"/>
    <path d="M12 3.2a8.8 8.8 0 0 0 0 17.6z" fill="url(#hg-gold)"/>
    <circle cx="15.4" cy="9.2" r="1.1" fill="#fde047"/>
    <circle cx="16.4" cy="14.4" r="0.8" fill="#e0e7ff"/>
  </symbol>
  <symbol id="ico-time-day" viewBox="0 0 24 24">
    <circle cx="12" cy="12" r="4.8" fill="url(#hg-gold)"/>
    <g stroke="#f59e0b" stroke-width="2" stroke-linecap="round">
      <line x1="12" y1="2.6" x2="12" y2="5.1"/>
      <line x1="12" y1="18.9" x2="12" y2="21.4"/>
      <line x1="2.6" y1="12" x2="5.1" y2="12"/>
      <line x1="18.9" y1="12" x2="21.4" y2="12"/>
      <line x1="5.4" y1="5.4" x2="7.2" y2="7.2"/>
      <line x1="16.8" y1="16.8" x2="18.6" y2="18.6"/>
      <line x1="18.6" y1="5.4" x2="16.8" y2="7.2"/>
      <line x1="7.2" y1="16.8" x2="5.4" y2="18.6"/>
    </g>
  </symbol>
  <symbol id="ico-time-sunset" viewBox="0 0 24 24">
    <path d="M5.4 16a6.6 6.6 0 0 1 13.2 0z" fill="url(#hg-sunset)"/>
    <path d="M3 16.8h18" stroke="#f97316" stroke-width="2" stroke-linecap="round"/>
    <path d="M6.2 19.8h11.6" stroke="#c084fc" stroke-width="1.8" stroke-linecap="round"/>
  </symbol>
  <symbol id="ico-time-night" viewBox="0 0 24 24">
    <path d="M18.6 15.2A7.8 7.8 0 0 1 8.8 5.4a8.2 8.2 0 1 0 9.8 9.8z" fill="url(#hg-indigo)" stroke="#818cf8" stroke-width="0.7"/>
    <path d="M16.8 5.2l.6 1.5 1.5.6-1.5.6-.6 1.5-.6-1.5-1.5-.6 1.5-.6z" fill="#fde047"/>
  </symbol>

  <!-- 24. 設定齒輪 -->
  <symbol id="ico-settings" viewBox="0 0 24 24">
    <path d="M10.3 2.8h3.4l.6 2.3c.6.2 1.2.4 1.7.8l2.1-1.1 2.4 2.4-1.1 2.1c.3.5.6 1.1.8 1.7l2.3.6v3.4l-2.3.6c-.2.6-.4 1.2-.8 1.7l1.1 2.1-2.4 2.4-2.1-1.1c-.5.3-1.1.6-1.7.8l-.6 2.3h-3.4l-.6-2.3c-.6-.2-1.2-.4-1.7-.8l-2.1 1.1-2.4-2.4 1.1-2.1c-.3-.5-.6-1.1-.8-1.7l-2.3-.6v-3.4l2.3-.6c.2-.6.4-1.2.8-1.7L3.5 7.2l2.4-2.4 2.1 1.1c.5-.3 1.1-.6 1.7-.8z" fill="url(#hg-steel)" stroke="#475569" stroke-width="0.8" stroke-linejoin="round"/>
    <circle cx="12" cy="12" r="3.6" fill="url(#hg-blue)" stroke="#ffffff" stroke-width="1"/>
  </symbol>

  <!-- 25. 教師 / 管理 / 駭客 -->
  <symbol id="ico-teacher" viewBox="0 0 24 24">
    <polygon points="12,3.8 22,8.8 12,13.8 2,8.8" fill="url(#hg-indigo)"/>
    <path d="M6.2 11.4v4.8c0 1.8 2.6 3.2 5.8 3.2s5.8-1.4 5.8-3.2v-4.8L12 14.3z" fill="url(#hg-blue)"/>
    <path d="M20 9.8v5.8" stroke="url(#hg-gold)" stroke-width="1.6" stroke-linecap="round"/>
    <circle cx="20" cy="16.4" r="1.2" fill="url(#hg-gold)"/>
  </symbol>
  <symbol id="ico-admin" viewBox="0 0 24 24">
    <path d="M14.7 6.3a4.6 4.6 0 0 0-5.9 5.9L3.6 17.4a2 2 0 1 0 2.8 2.8l5.2-5.2a4.6 4.6 0 0 0 5.9-5.9l-2.5 2.5-2.8-2.8z" fill="url(#hg-steel)" stroke="#475569" stroke-width="0.8" stroke-linejoin="round"/>
    <circle cx="5.1" cy="18.9" r="0.9" fill="url(#hg-blue)"/>
  </symbol>
  <symbol id="ico-hacker" viewBox="0 0 24 24">
    <rect x="2.6" y="4.2" width="18.8" height="15.6" rx="2.8" fill="#0f172a" stroke="#22c55e" stroke-width="1.3"/>
    <path d="M6.6 9.5l3.2 2.5-3.2 2.5" fill="none" stroke="#4ade80" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
    <line x1="11.5" y1="14.6" x2="17.2" y2="14.6" stroke="#4ade80" stroke-width="1.8" stroke-linecap="round"/>
  </symbol>
  <symbol id="ico-menu" viewBox="0 0 24 24">
    <rect x="3.5" y="5.5" width="17" height="2.4" rx="1.2" fill="currentColor"/>
    <rect x="3.5" y="10.8" width="17" height="2.4" rx="1.2" fill="currentColor"/>
    <rect x="3.5" y="16.1" width="17" height="2.4" rx="1.2" fill="currentColor"/>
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
