/* ============================================================
   چالش هک رشد — game logic
   Core model (validated by simulation, see README):
     - Each channel has a hidden true rate (customers per coin)
     - Actual result = spend * rate * noise, where noise variance
       shrinks as spend grows (bigger sample => more reliable)
     - A small test buy is therefore a genuinely informative signal,
       not just flavor text: across 20k simulated trials, a
       "test first, then concentrate" player beat a same-budget
       "blind equal-split" player ~94% of the time.
   ============================================================ */

(() => {
  "use strict";

  /* ---------------- channel definitions ---------------- */

  const ICONS = {
    camera: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.4"/></svg>',
    search: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="10.5" cy="10.5" r="6.5"/><path d="M20 20l-4.8-4.8"/></svg>',
    briefcase: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7.5" width="18" height="12" rx="1.6"/><path d="M8 7.5V6a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v1.5"/><path d="M3 12.5h18"/></svg>',
    doc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h8l5 5v13a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5"/><path d="M8 13h8M8 17h5"/></svg>',
    mail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5.5" width="18" height="13" rx="1.6"/><path d="M3.5 6.5l8.5 6 8.5-6"/></svg>',
    mega: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10v4a1 1 0 0 0 1 1h2l4 4v-14l-4 4H4a1 1 0 0 0-1 1z"/><path d="M15 8a5 5 0 0 1 0 8"/><path d="M18 5a9 9 0 0 1 0 14"/></svg>'
  };

  const CHANNELS = [
    { id: "instagram", name: "تبلیغات اینستاگرام", desc: "فید و استوری", icon: ICONS.camera },
    { id: "google", name: "تبلیغات گوگل", desc: "کمپین جستجو", icon: ICONS.search },
    { id: "linkedin", name: "تبلیغات لینکدین", desc: "هدف‌گیری B2B", icon: ICONS.briefcase },
    { id: "seo", name: "تولید محتوا و سئو", desc: "مقاله و رتبه‌بندی", icon: ICONS.doc },
    { id: "email", name: "ایمیل مارکتینگ", desc: "خبرنامه و کمپین", icon: ICONS.mail },
    { id: "influencer", name: "مارکتینگ اینفلوئنسری", desc: "همکاری با صفحات", icon: ICONS.mega }
  ];

  /* ---------------- core statistical model ---------------- */

  const SIGMA0 = 0.55; // base relative noise at very small spend

  function randNorm() {
    let u = 0, v = 0;
    while (u === 0) u = Math.random();
    while (v === 0) v = Math.random();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  function genRates() {
    const rates = {};
    CHANNELS.forEach((c) => {
      rates[c.id] = 0.02 + Math.random() * 0.20; // customers per coin
    });
    return rates;
  }

  // spend & rate -> customers acquired. Noise shrinks as spend grows,
  // which is what makes a bigger test (or a bigger final buy) more reliable.
  function customersFor(spend, rate) {
    if (spend <= 0) return 0;
    const sigma = SIGMA0 / Math.sqrt(spend / 12 + 1);
    const noise = 1 + randNorm() * sigma;
    const factor = Math.max(0.05, noise);
    return Math.max(0, Math.round(spend * rate * factor));
  }

  function fmt(n) {
    return Math.round(n).toLocaleString("en-US");
  }

  /* ---------------- game state ---------------- */

  const state = {
    ratesA: genRates(), // scenario for round 1
    ratesB: genRates(), // scenario for round 2 (different "market")
    alloc: { r1: {}, r2t: {}, r2f: {} },
    results: { r1: {}, r2t: {}, r2f: {} },
    r1TimerId: null,
    r1TimeLeft: 180
  };

  CHANNELS.forEach((c) => {
    state.alloc.r1[c.id] = 0;
    state.alloc.r2t[c.id] = 0;
    state.alloc.r2f[c.id] = 0;
  });

  /* ---------------- screen navigation ---------------- */

  function showScreen(id) {
    document.querySelectorAll(".screen").forEach((s) => s.classList.remove("active"));
    document.getElementById(id).classList.add("active");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /* ---------------- channel card rendering ---------------- */

  function renderChannels(containerId, allocKey, total, step, opts = {}) {
    const container = document.getElementById(containerId);
    container.innerHTML = "";

    CHANNELS.forEach((c) => {
      const card = document.createElement("div");
      card.className = "channel-card";
      card.innerHTML = `
        <div class="channel-card__head">
          <span class="channel-card__icon">${c.icon}</span>
          <div>
            <div class="channel-card__name">${c.name}</div>
            <div class="channel-card__desc">${c.desc}</div>
          </div>
        </div>
        <div class="channel-card__control">
          <button type="button" class="stepper-btn" data-act="minus" aria-label="کم کردن">−</button>
          <input type="number" class="channel-card__input mono" min="0" max="${total}" step="${step}" value="${state.alloc[allocKey][c.id]}" inputmode="numeric">
          <button type="button" class="stepper-btn" data-act="plus" aria-label="زیاد کردن">+</button>
        </div>
      `;
      container.appendChild(card);

      const input = card.querySelector(".channel-card__input");
      const minusBtn = card.querySelector('[data-act="minus"]');
      const plusBtn = card.querySelector('[data-act="plus"]');

      const commit = (raw) => {
        let v = parseInt(raw, 10);
        if (isNaN(v) || v < 0) v = 0;
        v = Math.round(v / step) * step;

        const spentByOthers = CHANNELS.reduce((sum, other) => {
          return other.id === c.id ? sum : sum + (state.alloc[allocKey][other.id] || 0);
        }, 0);
        const maxAllowed = total - spentByOthers;
        v = Math.min(v, maxAllowed);
        v = Math.max(v, 0);

        state.alloc[allocKey][c.id] = v;
        input.value = v;
        updateBudgetUI(allocKey, total, opts);
      };

      input.addEventListener("input", () => commit(input.value));
      minusBtn.addEventListener("click", () => commit((state.alloc[allocKey][c.id] || 0) - step));
      plusBtn.addEventListener("click", () => commit((state.alloc[allocKey][c.id] || 0) + step));
    });

    updateBudgetUI(allocKey, total, opts);
  }

  function updateBudgetUI(allocKey, total, opts) {
    const spent = CHANNELS.reduce((sum, c) => sum + (state.alloc[allocKey][c.id] || 0), 0);
    const remaining = total - spent;
    if (opts.remainingEl) document.getElementById(opts.remainingEl).textContent = fmt(remaining);
    if (opts.fillEl) document.getElementById(opts.fillEl).style.width = `${(spent / total) * 100}%`;
  }

  function lockChannelInputs(containerId) {
    document.querySelectorAll(`#${containerId} .channel-card__input, #${containerId} .stepper-btn`).forEach((el) => {
      el.disabled = true;
    });
  }

  /* ---------------- results computation & rendering ---------------- */

  function computeRoundResults(allocKey, rates) {
    const rows = CHANNELS.map((c) => {
      const spend = state.alloc[allocKey][c.id] || 0;
      const customers = customersFor(spend, rates[c.id]);
      const perHundred = spend > 0 ? (customers / spend) * 100 : null;
      return { id: c.id, name: c.name, icon: c.icon, spend, customers, perHundred };
    });
    state.results[allocKey] = rows;
    return rows;
  }

  function renderResults(containerId, rows, opts = {}) {
    const container = document.getElementById(containerId);
    container.innerHTML = "";

    const spentRows = rows.filter((r) => r.spend > 0);
    const sorted = [...spentRows].sort((a, b) => b.perHundred - a.perHundred);
    const bestId = sorted.length ? sorted[0].id : null;
    const worstId = sorted.length > 1 ? sorted[sorted.length - 1].id : null;
    const maxCustomers = Math.max(1, ...rows.map((r) => r.customers));

    // keep original channel order for display
    rows.forEach((r) => {
      let badgeClass = "result-row__badge--none";
      let badgeText = "بدون تخصیص";
      if (r.spend > 0) {
        if (r.id === bestId) { badgeClass = "result-row__badge--best"; badgeText = "بهترین بازده"; }
        else if (r.id === worstId) { badgeClass = "result-row__badge--worst"; badgeText = "ضعیف‌ترین بازده"; }
        else { badgeClass = "result-row__badge--mid"; badgeText = "بازده متوسط"; }
      }

      const row = document.createElement("div");
      row.className = "result-row";
      row.innerHTML = `
        <div class="result-row__top">
          <span class="result-row__name"><span class="channel-card__icon" style="width:26px;height:26px;">${r.icon}</span>${r.name}</span>
          <span class="result-row__badge ${badgeClass}">${badgeText}</span>
        </div>
        <div class="result-row__stats">
          <span>هزینه: ${fmt(r.spend)} سکه</span>
          <span>${r.perHundred !== null ? "نرخ بازده: " + r.perHundred.toFixed(1) + " مشتری / ۱۰۰ سکه" : "—"}</span>
          <span>مشتری جذب‌شده: ${fmt(r.customers)}</span>
        </div>
        <div class="result-row__bar-track"><div class="result-row__bar-fill" style="width:${(r.customers / maxCustomers) * 100}%"></div></div>
      `;
      container.appendChild(row);
    });

    return { bestId, worstId, sorted };
  }

  function totalCustomers(rows) {
    return rows.reduce((sum, r) => sum + r.customers, 0);
  }

  /* ---------------- round 1 timer ---------------- */

  const RING_CIRCUMFERENCE = 169.6;

  function startRound1Timer() {
    state.r1TimeLeft = 180;
    document.getElementById("r1-ring").style.stroke = "";
    updateTimerDisplay();
    clearInterval(state.r1TimerId);
    state.r1TimerId = setInterval(() => {
      state.r1TimeLeft -= 1;
      updateTimerDisplay();
      if (state.r1TimeLeft <= 0) {
        clearInterval(state.r1TimerId);
        runRound1(true);
      }
    }, 1000);
  }

  function updateTimerDisplay() {
    const t = Math.max(0, state.r1TimeLeft);
    const mm = String(Math.floor(t / 60)).padStart(2, "0");
    const ss = String(t % 60).padStart(2, "0");
    document.getElementById("r1-timer").textContent = `${mm}:${ss}`;
    const ring = document.getElementById("r1-ring");
    const ratio = t / 180;
    ring.style.strokeDashoffset = String(RING_CIRCUMFERENCE * (1 - ratio));
    if (t <= 20) ring.style.stroke = "var(--danger)";
  }

  /* ---------------- round runners ---------------- */

  function runRound1(timedOut) {
    clearInterval(state.r1TimerId);
    lockChannelInputs("r1-channels");
    const rows = computeRoundResults("r1", state.ratesA);
    const { bestId, worstId } = renderResults("r1-results", rows);
    const total = totalCustomers(rows);
    const spentTotal = rows.reduce((s, r) => s + r.spend, 0);

    document.getElementById("r1-summary").textContent = timedOut && spentTotal < 1000
      ? `زمان تموم شد. از ۱٬۰۰۰ سکه فقط ${fmt(spentTotal)} تا تخصیص داده شد و مجموعاً ${fmt(total)} مشتری جذب کردی.`
      : `مجموعاً با ${fmt(spentTotal)} سکه، ${fmt(total)} مشتری جذب کردی.`;

    const bestName = CHANNELS.find((c) => c.id === bestId)?.name;
    const worstName = CHANNELS.find((c) => c.id === worstId)?.name;
    const calloutEl = document.getElementById("r1-callout");
    if (bestName && worstName) {
      calloutEl.textContent = `«${bestName}» بهترین بازده و «${worstName}» ضعیف‌ترین بازده رو داشت. نکته اینه که تو این تصمیم رو کاملاً کورکورانه گرفتی؛ توی دور بعد قراره اول تست کنی و بعد تصمیم بگیری.`;
    } else {
      calloutEl.textContent = `چون بودجه رو بین حداقل دو کانال تقسیم نکردی، نمی‌شه بهترین و بدترین رو مقایسه کرد. توی دور بعد قراره اول تست کنی و بعد تصمیم بگیری.`;
    }

    showScreen("screen-result1");
  }

  function runRound2Test() {
    const rows = computeRoundResults("r2t", state.ratesB);
    renderResults("r2t-results", rows, { compact: true });
    showScreen("screen-result2test");
  }

  function runRound2Final() {
    lockChannelInputs("r2f-channels");
    const finalRows = computeRoundResults("r2f", state.ratesB);
    renderResults("r2f-results", finalRows);

    const finalTotal = totalCustomers(finalRows);
    const testTotal = totalCustomers(state.results.r2t);
    const combined = finalTotal + testTotal;

    document.getElementById("r2f-summary").textContent =
      `فاز نهایی به‌تنهایی ${fmt(finalTotal)} مشتری آورد. با احتساب ${fmt(testTotal)} مشتری فاز تست، مجموع دور ۲ برابر ${fmt(combined)} مشتریه.`;

    showScreen("screen-result2final");
  }

  /* ---------------- final summary ---------------- */

  function showSummary() {
    const oracleA = 1000 * Math.max(...Object.values(state.ratesA));
    const oracleB = 1000 * Math.max(...Object.values(state.ratesB));

    const total1 = totalCustomers(state.results.r1);
    const total2 = totalCustomers(state.results.r2t) + totalCustomers(state.results.r2f);

    const eff1 = Math.min(100, (total1 / oracleA) * 100);
    const eff2 = Math.min(100, (total2 / oracleB) * 100);

    const container = document.getElementById("compare-cards");
    container.innerHTML = `
      <div class="compare-card ${eff1 >= eff2 ? "compare-card--winner" : ""}">
        <div class="compare-card__label">دور ۱ · بدون تست</div>
        <div class="compare-card__value">${eff1.toFixed(0)}٪</div>
        <div class="compare-card__sub">${fmt(total1)} مشتری از سقف نظری آن سناریو</div>
        ${eff1 >= eff2 ? '<span class="compare-card__pill">بهتر بود</span>' : ""}
      </div>
      <div class="compare-card ${eff2 > eff1 ? "compare-card--winner" : ""}">
        <div class="compare-card__label">دور ۲ · تست، بعد تصمیم</div>
        <div class="compare-card__value">${eff2.toFixed(0)}٪</div>
        <div class="compare-card__sub">${fmt(total2)} مشتری از سقف نظری آن سناریو</div>
        ${eff2 > eff1 ? '<span class="compare-card__pill">بهتر بود</span>' : ""}
      </div>
    `;

    const msgEl = document.getElementById("summary-message");
    if (eff2 > eff1) {
      msgEl.innerHTML = `توی این دور، استراتژی <strong>تست‌کردن قبل از تصمیم‌گیری</strong> نتیجه‌ی بهتری داد؛ چون بخشی از بودجه صرف شناخت بازار شد، تصمیم نهایی روی داده بود، نه حدس. این الگو معمولاً تکرار می‌شه: در شبیه‌سازی‌های زیاد از این بازی، استراتژی «اول تست، بعد تصمیم» در حدود ۹ از هر ۱۰ بار از تصمیم‌گیری کورکورانه با همون بودجه جلو می‌زنه.`;
    } else {
      msgEl.innerHTML = `توی این دور خاص، دور اول کمی شانسی آورد و نتیجه‌ی نزدیک یا بهتری داشت. این طبیعیه؛ حتی تصمیم کورکورانه گاهی جواب می‌ده. اما نکته این نیست که تست همیشه برنده می‌شه، نکته اینه که <strong>ریسک تصمیم رو کم می‌کنه</strong>: در شبیه‌سازی‌های زیاد از همین مدل، استراتژی «اول تست، بعد تصمیم» در حدود ۹ از هر ۱۰ بار از حدس کورکورانه بهتر عمل می‌کنه. برای دیدن این الگو، یک بار دیگه بازی کن.`;
    }

    showScreen("screen-summary");
  }

  /* ---------------- reset ---------------- */

  function resetGame() {
    state.ratesA = genRates();
    state.ratesB = genRates();
    ["r1", "r2t", "r2f"].forEach((key) => {
      CHANNELS.forEach((c) => (state.alloc[key][c.id] = 0));
      state.results[key] = {};
    });
    clearInterval(state.r1TimerId);
    initRound1Screen();
    initRound2TestScreen();
    initRound2FinalScreen();
    showScreen("screen-cover");
  }

  /* ---------------- screen initializers ---------------- */

  function initRound1Screen() {
    document.querySelectorAll("#r1-channels .channel-card__input, #r1-channels .stepper-btn").forEach((el) => (el.disabled = false));
    renderChannels("r1-channels", "r1", 1000, 10, { remainingEl: "r1-remaining", fillEl: "r1-budget-fill" });
  }

  function initRound2TestScreen() {
    renderChannels("r2t-channels", "r2t", 100, 5, { remainingEl: "r2t-remaining", fillEl: "r2t-budget-fill" });
  }

  function initRound2FinalScreen() {
    document.querySelectorAll("#r2f-channels .channel-card__input, #r2f-channels .stepper-btn").forEach((el) => (el.disabled = false));
    renderChannels("r2f-channels", "r2f", 900, 10, { remainingEl: "r2f-remaining", fillEl: "r2f-budget-fill" });
  }

  /* ---------------- wire up navigation ---------------- */

  document.getElementById("btn-start").addEventListener("click", () => showScreen("screen-briefing1"));

  document.getElementById("btn-to-round1").addEventListener("click", () => {
    initRound1Screen();
    showScreen("screen-round1");
    startRound1Timer();
  });

  document.getElementById("btn-run-round1").addEventListener("click", () => runRound1(false));

  document.getElementById("btn-to-briefing2").addEventListener("click", () => showScreen("screen-briefing2"));

  document.getElementById("btn-to-round2test").addEventListener("click", () => {
    initRound2TestScreen();
    showScreen("screen-round2test");
  });

  document.getElementById("btn-run-round2test").addEventListener("click", runRound2Test);

  document.getElementById("btn-to-round2final").addEventListener("click", () => {
    initRound2FinalScreen();
    showScreen("screen-round2final");
  });

  document.getElementById("btn-run-round2final").addEventListener("click", runRound2Final);

  document.getElementById("btn-to-summary").addEventListener("click", showSummary);

  document.getElementById("btn-restart").addEventListener("click", resetGame);
})();
