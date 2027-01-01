"use strict";

/* ============================================================
   js/speech_score.js — 純瀏覽器端台語口說聲學比對引擎
   Web Audio API + VAD + 13維 CMN-MFCC + 說話者正規化 F0 聲調輪廓 + DTW
   0 伺服器費用、0 音檔外流、電腦與手機皆可在 < 50ms 內完成評分
   《六角王國｜HEX REALM》
============================================================ */
window.HexRealm = window.HexRealm || {};

(function (App) {
  const TARGET_SR = 16000;
  const FRAME_SIZE = 512;       // 32ms @ 16kHz (2的次方利於快速 FFT)
  const HOP_SIZE = 256;         // 16ms hop
  const NUM_MEL = 24;
  const NUM_MFCC = 13;
  const PASS_SCORE = 65;

  const refFeatureCache = new Map();
  let sharedCtx = null;

  function getAudioCtx() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) throw new Error("此瀏覽器不支援 Web Audio API");
    if (!sharedCtx) sharedCtx = new Ctx();
    if (sharedCtx.state === "suspended" && sharedCtx.resume) {
      sharedCtx.resume().catch(() => {});
    }
    return sharedCtx;
  }

  /* -------------------- 預先計算窗函數、Mel 濾波器與 DCT 表 -------------------- */
  const HAMMING = new Float32Array(FRAME_SIZE);
  for (let i = 0; i < FRAME_SIZE; i++) {
    HAMMING[i] = 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (FRAME_SIZE - 1));
  }

  function hzToMel(hz) { return 2595 * Math.log10(1 + hz / 700); }
  function melToHz(mel) { return 700 * (Math.pow(10, mel / 2595) - 1); }

  const N_BINS = (FRAME_SIZE >> 1) + 1;
  const MEL_FILTERS = (() => {
    const lowMel = hzToMel(180);
    const highMel = hzToMel(6800);
    const pts = new Float32Array(NUM_MEL + 2);
    for (let i = 0; i < NUM_MEL + 2; i++) {
      const m = lowMel + ((highMel - lowMel) * i) / (NUM_MEL + 1);
      pts[i] = Math.floor(((FRAME_SIZE + 1) * melToHz(m)) / TARGET_SR);
    }
    const filters = [];
    for (let m = 1; m <= NUM_MEL; m++) {
      const f = new Float32Array(N_BINS);
      const left = Math.max(0, pts[m - 1]);
      const center = Math.max(left + 1, pts[m]);
      const right = Math.min(N_BINS - 1, Math.max(center + 1, pts[m + 1]));
      for (let k = left; k < center; k++) f[k] = (k - left) / (center - left);
      for (let k = center; k <= right; k++) f[k] = (right - k) / (right - center);
      filters.push(f);
    }
    return filters;
  })();

  const DCT_COS = (() => {
    const tbl = [];
    for (let c = 0; c < NUM_MFCC; c++) {
      const row = new Float32Array(NUM_MEL);
      for (let m = 0; m < NUM_MEL; m++) {
        row[m] = Math.cos((Math.PI * c * (m + 0.5)) / NUM_MEL);
      }
      tbl.push(row);
    }
    return tbl;
  })();

  /* -------------------- 原地 Radix-2 FFT -------------------- */
  function fftInPlace(re, im) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        let t = re[i]; re[i] = re[j]; re[j] = t;
        t = im[i]; im[i] = im[j]; im[j] = t;
      }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = (-2 * Math.PI) / len;
      const wlenRe = Math.cos(ang);
      const wlenIm = Math.sin(ang);
      const half = len >> 1;
      for (let i = 0; i < n; i += len) {
        let wRe = 1;
        let wIm = 0;
        for (let j = 0; j < half; j++) {
          const uRe = re[i + j];
          const uIm = im[i + j];
          const vRe = re[i + j + half] * wRe - im[i + j + half] * wIm;
          const vIm = re[i + j + half] * wIm + im[i + j + half] * wRe;
          re[i + j] = uRe + vRe;
          im[i + j] = uIm + vIm;
          re[i + j + half] = uRe - vRe;
          im[i + j + half] = uIm - vIm;
          const nextWRe = wRe * wlenRe - wIm * wlenIm;
          wIm = wRe * wlenIm + wIm * wlenRe;
          wRe = nextWRe;
        }
      }
    }
  }

  /* -------------------- 重採樣至 16kHz 單聲道 ＋ VAD 去空白 -------------------- */
  function resampleTo16kMono(audioBuffer) {
    const ch0 = audioBuffer.getChannelData(0);
    const ch1 = audioBuffer.numberOfChannels > 1 ? audioBuffer.getChannelData(1) : null;
    const srcLen = ch0.length;
    const srcSr = audioBuffer.sampleRate;
    const ratio = srcSr / TARGET_SR;
    const dstLen = Math.max(1, Math.floor(srcLen / ratio));
    const out = new Float32Array(dstLen);
    let sum = 0;
    for (let i = 0; i < dstLen; i++) {
      const pos = i * ratio;
      const idx = Math.floor(pos);
      const frac = pos - idx;
      const nextIdx = Math.min(srcLen - 1, idx + 1);
      const s0 = ch1 ? 0.5 * (ch0[idx] + ch1[idx]) : ch0[idx];
      const s1 = ch1 ? 0.5 * (ch0[nextIdx] + ch1[nextIdx]) : ch0[nextIdx];
      const v = s0 + (s1 - s0) * frac;
      out[i] = v;
      sum += v;
    }
    // 去除直流偏移並正規化峰值
    const mean = sum / dstLen;
    let peak = 0;
    for (let i = 0; i < dstLen; i++) {
      out[i] -= mean;
      const a = Math.abs(out[i]);
      if (a > peak) peak = a;
    }
    return { pcm: out, peak };
  }

  function trimSilence(pcm, rawPeak) {
    if (rawPeak < 0.008 || pcm.length < FRAME_SIZE * 2) {
      return { trimmed: new Float32Array(0), activeSec: 0, peak: rawPeak };
    }
    const norm = new Float32Array(pcm.length);
    const inv = 1 / rawPeak;
    for (let i = 0; i < pcm.length; i++) norm[i] = pcm[i] * inv;

    const win = 256;
    const nWin = Math.floor(norm.length / win);
    const rmsList = new Float32Array(nWin);
    let maxRms = 0;
    for (let w = 0; w < nWin; w++) {
      let e = 0;
      const off = w * win;
      for (let k = 0; k < win; k++) e += norm[off + k] * norm[off + k];
      const r = Math.sqrt(e / win);
      rmsList[w] = r;
      if (r > maxRms) maxRms = r;
    }
    const thresh = Math.max(0.035, maxRms * 0.14);
    let startW = 0;
    let endW = nWin - 1;
    while (startW < nWin && rmsList[startW] < thresh) startW++;
    while (endW > startW && rmsList[endW] < thresh) endW--;

    if (endW - startW < 4) {
      return { trimmed: new Float32Array(0), activeSec: 0, peak: rawPeak };
    }
    const padStart = Math.max(0, (startW - 2) * win);
    const padEnd = Math.min(norm.length, (endW + 3) * win);
    const trimmed = norm.subarray(padStart, padEnd);
    return {
      trimmed,
      activeSec: trimmed.length / TARGET_SR,
      peak: rawPeak
    };
  }

  /* -------------------- 聲學特徵提取（CMN-MFCC + 2階低通 YIN F0 + 能量包絡） -------------------- */
  function estimatePitchHz(frame) {
    const minLag = Math.floor(TARGET_SR / 420); // ~38
    const maxLag = Math.min((FRAME_SIZE >> 1) - 2, Math.floor(TARGET_SR / 82)); // ~195
    // 2階低通濾波（~420Hz），大幅抑制母音共振峰干擾
    const lp = new Float32Array(FRAME_SIZE);
    const alpha = 0.15;
    lp[0] = frame[0];
    for (let i = 1; i < FRAME_SIZE; i++) lp[i] = lp[i - 1] + alpha * (frame[i] - lp[i - 1]);
    let energy = lp[0] * lp[0];
    for (let i = 1; i < FRAME_SIZE; i++) {
      lp[i] = lp[i - 1] + alpha * (lp[i] - lp[i - 1]);
      energy += lp[i] * lp[i];
    }
    if (energy < 0.0015) return 0;

    // YIN 累積平均正規化差分函數（CMNDF）：業界最抗倍頻誤判的基頻演算法
    const half = FRAME_SIZE >> 1;
    const diff = new Float32Array(maxLag + 1);
    for (let tau = 1; tau <= maxLag; tau++) {
      let s = 0;
      for (let i = 0; i < half; i++) {
        const d = lp[i] - lp[i + tau];
        s += d * d;
      }
      diff[tau] = s;
    }

    const cmndf = new Float32Array(maxLag + 1);
    cmndf[0] = 1;
    let runningSum = 0;
    for (let tau = 1; tau <= maxLag; tau++) {
      runningSum += diff[tau];
      cmndf[tau] = runningSum > 1e-12 ? (diff[tau] * tau) / runningSum : 1;
    }

    // 尋找第一個低於門檻 0.22 的局部谷值；否則取全域最小谷值（須 < 0.35）
    let bestTau = 0;
    for (let tau = minLag; tau < maxLag; tau++) {
      if (cmndf[tau] < 0.22) {
        while (tau + 1 < maxLag && cmndf[tau + 1] < cmndf[tau]) tau++;
        bestTau = tau;
        break;
      }
    }
    if (!bestTau) {
      let minV = 0.35;
      for (let tau = minLag; tau <= maxLag; tau++) {
        if (cmndf[tau] < minV) {
          minV = cmndf[tau];
          bestTau = tau;
        }
      }
    }
    return bestTau > 0 ? TARGET_SR / bestTau : 0;
  }

  function extractFeatures(pcm) {
    const nFrames = Math.max(0, Math.floor((pcm.length - FRAME_SIZE) / HOP_SIZE) + 1);
    const maxFrames = Math.min(nFrames, 260); // 最多 4.1 秒精細比對，確保手機極速
    const step = nFrames > maxFrames ? nFrames / maxFrames : 1;

    const mfccs = [];
    const rawF0 = [];
    const energies = [];

    const re = new Float32Array(FRAME_SIZE);
    const im = new Float32Array(FRAME_SIZE);
    const rawFrame = new Float32Array(FRAME_SIZE);
    const power = new Float32Array(N_BINS);
    const logMel = new Float32Array(NUM_MEL);

    for (let idx = 0; idx < maxFrames; idx++) {
      const fIdx = Math.min(nFrames - 1, Math.floor(idx * step));
      const off = fIdx * HOP_SIZE;

      let e = 0;
      for (let i = 0; i < FRAME_SIZE; i++) {
        const cur = pcm[off + i] || 0;
        const prev = i > 0 ? (pcm[off + i - 1] || 0) : cur;
        rawFrame[i] = cur;
        e += cur * cur;
        // 預加重（Pre-emphasis 0.95）凸顯子音與母音共振峰
        re[i] = (cur - 0.95 * prev) * HAMMING[i];
        im[i] = 0;
      }
      const rms = Math.sqrt(e / FRAME_SIZE);
      energies.push(rms);

      const hz = rms > 0.04 ? estimatePitchHz(rawFrame) : 0;
      rawF0.push(hz > 0 ? 12 * Math.log2(hz / 100) : null); // 轉半音尺度

      fftInPlace(re, im);
      for (let k = 0; k < N_BINS; k++) {
        power[k] = re[k] * re[k] + im[k] * im[k];
      }
      for (let m = 0; m < NUM_MEL; m++) {
        const filt = MEL_FILTERS[m];
        let acc = 1e-9;
        for (let k = 0; k < N_BINS; k++) acc += power[k] * filt[k];
        logMel[m] = Math.log(acc);
      }

      // 捨棄第 0 維（能量項），取 1..12 維音色 MFCC
      const vec = new Float32Array(NUM_MFCC - 1);
      for (let c = 1; c < NUM_MFCC; c++) {
        const cosRow = DCT_COS[c];
        let v = 0;
        for (let m = 0; m < NUM_MEL; m++) v += logMel[m] * cosRow[m];
        vec[c - 1] = v;
      }
      mfccs.push(vec);
    }

    // 倒譜均值正規化（CMN）：消除不同麥克風頻響差異
    const dim = NUM_MFCC - 1;
    const mean = new Float32Array(dim);
    for (let i = 0; i < mfccs.length; i++) {
      for (let d = 0; d < dim; d++) mean[d] += mfccs[i][d];
    }
    const count = Math.max(1, mfccs.length);
    for (let d = 0; d < dim; d++) mean[d] /= count;
    for (let i = 0; i < mfccs.length; i++) {
      let sq = 0;
      for (let d = 0; d < dim; d++) {
        mfccs[i][d] -= mean[d];
        sq += mfccs[i][d] * mfccs[i][d];
      }
      const norm = Math.sqrt(sq) + 1e-6;
      for (let d = 0; d < dim; d++) mfccs[i][d] /= norm;
    }

    // 說話者無關相對音高（扣除個人中位數半音，男女童高音低音完全公平！）
    const voicedVals = rawF0.filter((v) => v !== null).sort((a, b) => a - b);
    const medPitch = voicedVals.length > 0 ? voicedVals[Math.floor(voicedVals.length / 2)] : 0;
    const relPitch = rawF0.map((v) => (v === null ? null : v - medPitch));

    // 估算音節能量波峰數
    let maxE = 1e-6;
    for (let i = 0; i < energies.length; i++) if (energies[i] > maxE) maxE = energies[i];
    const normE = energies.map((v) => v / maxE);
    let peaks = 0;
    let lastPeak = -6;
    for (let i = 2; i < normE.length - 2; i++) {
      if (
        normE[i] > 0.28 &&
        normE[i] >= normE[i - 1] &&
        normE[i] >= normE[i + 1] &&
        i - lastPeak >= 5
      ) {
        peaks++;
        lastPeak = i;
      }
    }

    return {
      mfccs,
      relPitch,
      normE,
      peaks: Math.max(1, peaks),
      durationSec: pcm.length / TARGET_SR
    };
  }

  /* -------------------- DTW 動態時間校準與三維評分 -------------------- */
  function cosineDist(a, b) {
    let dot = 0;
    for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
    return 1 - Math.max(-1, Math.min(1, dot));
  }

  function compareFeatures(ref, usr) {
    const N = ref.mfccs.length;
    const M = usr.mfccs.length;
    if (N < 6 || M < 6) {
      return {
        score: 0,
        mfccScore: 0,
        toneScore: 0,
        rhythmScore: 0,
        passed: false,
        feedback: "錄音過短，請把整句台語完整唸出來！"
      };
    }

    const INF = 1e9;
    const band = Math.max(Math.abs(N - M) + 8, Math.ceil(Math.max(N, M) * 0.32));
    const dp = new Float32Array((N + 1) * (M + 1)).fill(INF);
    const bt = new Uint8Array((N + 1) * (M + 1)); // 1=diag, 2=up, 3=left
    dp[0] = 0;

    for (let i = 1; i <= N; i++) {
      const jCenter = Math.round((i * M) / N);
      const jStart = Math.max(1, jCenter - band);
      const jEnd = Math.min(M, jCenter + band);
      const rowOff = i * (M + 1);
      const prevOff = (i - 1) * (M + 1);
      for (let j = jStart; j <= jEnd; j++) {
        const d = cosineDist(ref.mfccs[i - 1], usr.mfccs[j - 1]);
        const cDiag = dp[prevOff + j - 1];
        const cUp = dp[prevOff + j];
        const cLeft = dp[rowOff + j - 1];
        let best = cDiag;
        let dir = 1;
        if (cUp < best) { best = cUp; dir = 2; }
        if (cLeft < best) { best = cLeft; dir = 3; }
        dp[rowOff + j] = d + best;
        bt[rowOff + j] = dir;
      }
    }

    // 回溯最佳對齊路徑，同時計算音色距離、聲調半音誤差、能量節奏相關度
    let i = N;
    let j = M;
    let pathLen = 0;
    let mfccCostSum = 0;
    let pitchDiffSum = 0;
    let pitchPairs = 0;
    let energyDiffSum = 0;

    while (i > 0 && j > 0 && pathLen < (N + M) * 2) {
      mfccCostSum += cosineDist(ref.mfccs[i - 1], usr.mfccs[j - 1]);
      const pRef = ref.relPitch[i - 1];
      const pUsr = usr.relPitch[j - 1];
      if (pRef !== null && pUsr !== null) {
        pitchDiffSum += Math.min(12, Math.abs(pRef - pUsr));
        pitchPairs++;
      }
      energyDiffSum += Math.abs(ref.normE[i - 1] - usr.normE[j - 1]);
      pathLen++;

      const dir = bt[i * (M + 1) + j];
      if (dir === 1) { i--; j--; }
      else if (dir === 2) { i--; }
      else if (dir === 3) { j--; }
      else { i--; j--; }
    }

    const avgMfccDist = mfccCostSum / Math.max(1, pathLen);
    // 同句不同男女聲唸：CMN-MFCC 餘弦距離約 0.22~0.55；亂唸或不同句約 0.78~1.15
    const mfccRaw = Math.max(0, Math.min(1, 1 - Math.max(0, avgMfccDist - 0.14) / 0.88));
    const mfccScore = Math.round(Math.pow(mfccRaw, 0.78) * 100);

    // 聲調曲線：同聲調平均半音差約 1.2~3.5；亂唸約 5.5~9+
    let toneScore = 58;
    if (pitchPairs >= 4) {
      const avgSemi = pitchDiffSum / pitchPairs;
      toneScore = Math.max(0, Math.min(100, Math.round(100 * (1 - Math.max(0, avgSemi - 0.8) / 6.2))));
    } else {
      toneScore = 40;
    }

    // 節奏與完整度（時長比＋音節波峰比＋能量對齊）
    const durRatio = Math.min(ref.durationSec, usr.durationSec) / Math.max(ref.durationSec, usr.durationSec, 0.01);
    const peakRatio = Math.min(ref.peaks, usr.peaks) / Math.max(ref.peaks, usr.peaks, 1);
    const envScore = Math.max(0, 1 - (energyDiffSum / Math.max(1, pathLen)) * 1.45);
    const rhythmScore = Math.max(0, Math.min(100, Math.round((durRatio * 0.45 + peakRatio * 0.30 + envScore * 0.25) * 100)));

    // 嚴重過短防作弊懲罰（若只唸不到一半長度直接壓分）
    const lengthPenalty = usr.durationSec < ref.durationSec * 0.45 ? 0.62 : 1.0;
    const score = Math.max(
      0,
      Math.min(100, Math.round((mfccScore * 0.45 + toneScore * 0.35 + rhythmScore * 0.20) * lengthPenalty))
    );
    const passed = score >= PASS_SCORE;

    let feedback = "";
    if (score >= 86) feedback = "發音超道地！聲調與咬字都很到位！";
    else if (score >= 74) feedback = "唸得很順！聲調起伏跟範本相當接近。";
    else if (passed) feedback = "過關！再多聽一次官方示範，聲調會更自然。";
    else if (usr.durationSec < ref.durationSec * 0.5) feedback = "唸得太短囉，請把整句完整唸完再試一次！";
    else if (toneScore < mfccScore - 10) feedback = "聲調高低起伏還差一點，先聽一次官方語音再跟讀看看！";
    else feedback = "咬字或節奏跟範本有點差距，靠近麥克風慢慢唸一次吧！";

    return { score, mfccScore, toneScore, rhythmScore, passed, feedback };
  }

  /* -------------------- 載入標準音檔特徵（帶記憶體快取） -------------------- */
  async function getRefFeatures(audioUrl) {
    const key = String(audioUrl || "").trim();
    if (!key) throw new Error("此題沒有官方參考音檔");
    if (refFeatureCache.has(key)) return refFeatureCache.get(key);

    const resp = await fetch(key);
    if (!resp.ok) throw new Error("無法讀取參考音檔");
    const arrBuf = await resp.arrayBuffer();
    const ctx = getAudioCtx();
    const decoded = await ctx.decodeAudioData(arrBuf.slice(0));
    const { pcm, peak } = resampleTo16kMono(decoded);
    const { trimmed } = trimSilence(pcm, peak);
    const feats = extractFeatures(trimmed.length > FRAME_SIZE ? trimmed : pcm);
    refFeatureCache.set(key, feats);
    return feats;
  }

  /* -------------------- 錄音管理器（含即時音量條＋安全釋放麥克風） -------------------- */
  let activeRecorder = null;
  let activeStream = null;
  let levelRafId = 0;
  let activeAnalyser = null;

  function stopMicHardware() {
    if (levelRafId) {
      cancelAnimationFrame(levelRafId);
      levelRafId = 0;
    }
    activeAnalyser = null;
    if (activeRecorder && activeRecorder.state !== "inactive") {
      try { activeRecorder.stop(); } catch (_) {}
    }
    activeRecorder = null;
    if (activeStream) {
      activeStream.getTracks().forEach((t) => {
        try { t.stop(); } catch (_) {}
      });
      activeStream = null;
    }
    App.bgm?.setDuck?.(false);
  }

  App.speech = {
    PASS_SCORE,
    isSupported: () => Boolean(
      navigator.mediaDevices &&
      typeof navigator.mediaDevices.getUserMedia === "function" &&
      typeof window.MediaRecorder === "function"
    ),
    cancel: stopMicHardware,
    preloadRef: (audioUrl) => getRefFeatures(audioUrl).catch(() => null),

    startRecording: async function ({ onLevel, maxMs = 7000 } = {}) {
      stopMicHardware();
      App.quizAudio?.stop?.();
      if (!App.speech.isSupported()) {
        throw new Error("目前瀏覽器不支援麥克風錄音功能，請使用 Chrome / Edge / Safari 並允許麥克風權限。");
      }

      let stream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
          }
        });
      } catch (err) {
        if (err && (err.name === "NotAllowedError" || err.name === "PermissionDeniedError")) {
          throw new Error("未取得麥克風權限，請在瀏覽器網址列允許使用麥克風後再試一次。");
        }
        if (err && err.name === "NotFoundError") {
          throw new Error("找不到可用的麥克風裝置。");
        }
        throw new Error("無法啟動麥克風：" + (err?.message || "請稍後再試"));
      }

      activeStream = stream;
      App.bgm?.setDuck?.(true);

      // 即時麥克風音量回報（給前端聲波動畫）
      try {
        const ctx = getAudioCtx();
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        activeAnalyser = analyser;
        const buf = new Uint8Array(analyser.frequencyBinCount);
        const pollLevel = () => {
          if (!activeAnalyser) return;
          activeAnalyser.getByteTimeDomainData(buf);
          let sum = 0;
          for (let i = 0; i < buf.length; i++) {
            const v = (buf[i] - 128) / 128;
            sum += v * v;
          }
          const rms = Math.min(1, Math.sqrt(sum / buf.length) * 3.8);
          if (typeof onLevel === "function") onLevel(rms);
          levelRafId = requestAnimationFrame(pollLevel);
        };
        levelRafId = requestAnimationFrame(pollLevel);
      } catch (_) {}

      const chunks = [];
      const mimeTypes = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
      let chosenMime = "";
      for (const m of mimeTypes) {
        if (window.MediaRecorder.isTypeSupported && window.MediaRecorder.isTypeSupported(m)) {
          chosenMime = m;
          break;
        }
      }
      const rec = chosenMime ? new MediaRecorder(stream, { mimeType: chosenMime }) : new MediaRecorder(stream);
      activeRecorder = rec;
      rec.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };

      let stopResolve = null;
      const donePromise = new Promise((resolve) => { stopResolve = resolve; });
      rec.onstop = () => {
        const blob = new Blob(chunks, { type: rec.mimeType || chosenMime || "audio/webm" });
        stopMicHardware();
        if (stopResolve) stopResolve(blob);
      };

      rec.start(100);
      const autoTimer = setTimeout(() => {
        if (rec.state !== "inactive") {
          try { rec.stop(); } catch (_) {}
        }
      }, maxMs);

      return {
        stop: () => {
          clearTimeout(autoTimer);
          if (rec.state !== "inactive") {
            try { rec.stop(); } catch (_) {}
          }
          return donePromise;
        }
      };
    },

    evaluateBlob: async function (blob, refAudioUrl) {
      if (!blob || blob.size < 400) {
        return {
          score: 0, mfccScore: 0, toneScore: 0, rhythmScore: 0, passed: false,
          feedback: "沒有錄到有效聲音，請按住或點開麥克風唸完一整句！"
        };
      }
      const [refFeats, usrArrBuf] = await Promise.all([
        getRefFeatures(refAudioUrl),
        blob.arrayBuffer()
      ]);
      const ctx = getAudioCtx();
      const decoded = await ctx.decodeAudioData(usrArrBuf.slice(0));
      const { pcm, peak } = resampleTo16kMono(decoded);
      const { trimmed, activeSec } = trimSilence(pcm, peak);

      if (activeSec < 0.35 || trimmed.length < FRAME_SIZE * 2) {
        return {
          score: 0, mfccScore: 0, toneScore: 0, rhythmScore: 0, passed: false,
          feedback: "沒偵測到清楚的語音，請靠近麥克風再唸一次！"
        };
      }
      const usrFeats = extractFeatures(trimmed);
      return compareFeatures(refFeats, usrFeats);
    },

    // 供單元測試與診斷用
    _internal: { extractFeatures, compareFeatures, trimSilence }
  };
})(window.HexRealm);
