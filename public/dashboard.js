(function () {
  "use strict";

  const TOKEN_KEY = "chargewatch_token";
  const WAKE_MS = 3000;

  const authView = document.getElementById("auth-view");
  const dashboardView = document.getElementById("dashboard-view");
  const signOutButton = document.getElementById("sign-out");
  const wakeMessage = document.getElementById("wake-message");
  const globalError = document.getElementById("global-error");

  const authForm = document.getElementById("auth-form");
  const authTitle = document.getElementById("auth-title");
  const authSubmit = document.getElementById("auth-submit");
  const authToggle = document.getElementById("auth-toggle");
  const authError = document.getElementById("auth-error");
  const authEmail = document.getElementById("auth-email");
  const authPassword = document.getElementById("auth-password");

  const dashboardLoading = document.getElementById("dashboard-loading");
  const summaryError = document.getElementById("summary-error");
  const summaryContent = document.getElementById("summary-content");
  const monthlyTotalEl = document.getElementById("monthly-total");
  const yearlyTotalEl = document.getElementById("yearly-total");
  const activeCountEl = document.getElementById("active-count");
  const trialCountEl = document.getElementById("trial-count");
  const nextRenewalEl = document.getElementById("next-renewal");

  const categoryBars = document.getElementById("category-bars");
  const categoryEmpty = document.getElementById("category-empty");
  const upcomingList = document.getElementById("upcoming-list");
  const upcomingEmpty = document.getElementById("upcoming-empty");

  const subscriptionsError = document.getElementById("subscriptions-error");
  const subscriptionsMessage = document.getElementById("subscriptions-message");
  const subscriptionsEmpty = document.getElementById("subscriptions-empty");
  const subscriptionsTable = document.getElementById("subscriptions-table");
  const subscriptionsBody = document.getElementById("subscriptions-body");

  const addForm = document.getElementById("add-form");
  const addError = document.getElementById("add-error");
  const addSubmit = addForm.querySelector('button[type="submit"]');

  let registerMode = false;
  let slowRequestCount = 0;
  let latestLoad = 0;

  const households = window.createHouseholds({
    api: api,
    getToken: getToken,
    formatMoney: formatMoney,
    formatDisplayDate: formatDisplayDate,
    refresh: loadDashboard,
  });

  const bank = window.createBank({
    api: api,
    getToken: getToken,
    refresh: loadDashboard,
  });

  const settings = window.createSettings({
    api: api,
    getToken: getToken,
    refresh: loadDashboard,
  });

  function getToken() {
    return sessionStorage.getItem(TOKEN_KEY);
  }

  function setToken(token) {
    sessionStorage.setItem(TOKEN_KEY, token);
  }

  function clearToken() {
    sessionStorage.removeItem(TOKEN_KEY);
  }

  function showWakeMessage(visible) {
    wakeMessage.hidden = !visible;
  }

  function beginSlowWatch() {
    let markedSlow = false;
    const timer = window.setTimeout(function () {
      markedSlow = true;
      slowRequestCount += 1;
      showWakeMessage(true);
    }, WAKE_MS);

    return function endSlowWatch() {
      window.clearTimeout(timer);
      if (markedSlow) {
        slowRequestCount -= 1;
        if (slowRequestCount <= 0) {
          slowRequestCount = 0;
          showWakeMessage(false);
        }
      }
    };
  }

  function readErrorMessage(data) {
    if (data && typeof data.error === "string" && data.error.length > 0) {
      return data.error;
    }
    return "Request failed";
  }

  async function api(path, options) {
    const opts = options || {};
    const headers = Object.assign({}, opts.headers || {});
    const token = getToken();

    if (token) {
      headers.Authorization = "Bearer " + token;
    }

    if (opts.body !== undefined && headers["Content-Type"] === undefined) {
      headers["Content-Type"] = "application/json";
    }

    const endSlowWatch = beginSlowWatch();

    try {
      let response;
      try {
        response = await fetch(
          path,
          Object.assign({}, opts, { headers: headers }),
        );
      } catch (_err) {
        throw new Error("Could not reach the server. Try again.");
      }

      if (response.status === 401) {
        clearToken();
        showAuth();
        clearDashboardData();
        let message = "Authentication required.";
        try {
          const data = await response.json();
          message = readErrorMessage(data);
        } catch (_err) {
          // Keep the default message when the body is empty or not JSON.
        }
        throw new Error(message);
      }

      if (response.status === 204) {
        return null;
      }

      let data = null;
      try {
        data = await response.json();
      } catch (_err) {
        if (!response.ok) {
          throw new Error("Request failed");
        }
        return null;
      }

      if (!response.ok) {
        throw new Error(readErrorMessage(data));
      }

      return data;
    } finally {
      endSlowWatch();
    }
  }

  function formatMoney(cents, currency) {
    const amount = cents / 100;
    try {
      return new Intl.NumberFormat(undefined, {
        style: "currency",
        currency: currency,
      }).format(amount);
    } catch (_err) {
      return amount.toFixed(2) + " " + currency;
    }
  }

  function utcTodayStart() {
    const now = new Date();
    return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  }

  function parseUtcDate(value) {
    const parts = value.split("-");
    const year = Number(parts[0]);
    const month = Number(parts[1]);
    const day = Number(parts[2]);
    return Date.UTC(year, month - 1, day);
  }

  function daysUntil(dateValue) {
    const diff = parseUtcDate(dateValue) - utcTodayStart();
    return Math.round(diff / 86400000);
  }

  function formatEnumLabel(value) {
    if (!value) {
      return value;
    }
    return value.charAt(0).toUpperCase() + value.slice(1).toLowerCase();
  }

  function formatDisplayDate(dateValue) {
    return new Intl.DateTimeFormat(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(parseUtcDate(dateValue)));
  }

  function setText(element, text) {
    element.textContent = text;
  }

  function clearChildren(element) {
    element.textContent = "";
  }

  function showAuthError(message) {
    if (message) {
      setText(authError, message);
      authError.hidden = false;
    } else {
      authError.hidden = true;
      setText(authError, "");
    }
  }

  function showGlobalError(message) {
    if (message) {
      setText(globalError, message);
      globalError.hidden = false;
    } else {
      globalError.hidden = true;
      setText(globalError, "");
    }
  }

  function updateAuthMode() {
    if (registerMode) {
      setText(authTitle, "Create account");
      setText(authSubmit, "Submit");
      setText(authToggle, "Back");
      authPassword.setAttribute("autocomplete", "new-password");
    } else {
      setText(authTitle, "Sign in");
      setText(authSubmit, "Sign in");
      setText(authToggle, "Create account");
      authPassword.setAttribute("autocomplete", "current-password");
    }
  }

  function showAuth() {
    authView.hidden = false;
    dashboardView.hidden = true;
    signOutButton.hidden = true;
    showGlobalError("");
  }

  function showDashboard() {
    authView.hidden = true;
    dashboardView.hidden = false;
    signOutButton.hidden = false;
    showAuthError("");
  }

  function countByStatus(subscriptions, status) {
    let count = 0;
    for (let i = 0; i < subscriptions.length; i += 1) {
      if (subscriptions[i].status === status) {
        count += 1;
      }
    }
    return count;
  }

  function findNextRenewal(subscriptions) {
    let soonest = null;
    for (let i = 0; i < subscriptions.length; i += 1) {
      const sub = subscriptions[i];
      if (sub.status !== "ACTIVE" && sub.status !== "TRIAL") {
        continue;
      }
      if (daysUntil(sub.nextRenewalDate) < 0) {
        continue;
      }
      if (soonest === null || sub.nextRenewalDate < soonest) {
        soonest = sub.nextRenewalDate;
      }
    }
    return soonest;
  }

  function renderSummaryStats(summary, subscriptions) {
    const currency = summary.homeCurrency;
    const monthly = summary.monthlyTotalCents;
    setText(monthlyTotalEl, formatMoney(monthly, currency));
    setText(yearlyTotalEl, formatMoney(monthly * 12, currency));
    setText(activeCountEl, String(countByStatus(subscriptions, "ACTIVE")));
    setText(trialCountEl, String(countByStatus(subscriptions, "TRIAL")));

    const next = findNextRenewal(subscriptions);
    setText(nextRenewalEl, next === null ? "None" : formatDisplayDate(next));
  }

  function clearSummaryStats() {
    setText(monthlyTotalEl, "—");
    setText(yearlyTotalEl, "—");
    setText(activeCountEl, "—");
    setText(trialCountEl, "—");
    setText(nextRenewalEl, "—");
  }

  function renderCategoryBars(byCategory, monthlyTotalCents, currency) {
    clearChildren(categoryBars);

    const sorted = byCategory.slice().sort(function (a, b) {
      return b.monthlyAmountCents - a.monthlyAmountCents;
    });

    if (sorted.length === 0) {
      categoryEmpty.hidden = false;
      return;
    }

    categoryEmpty.hidden = true;
    const largest = sorted[0].monthlyAmountCents || 1;

    for (let i = 0; i < sorted.length; i += 1) {
      const item = sorted[i];
      const share =
        monthlyTotalCents > 0
          ? (item.monthlyAmountCents / monthlyTotalCents) * 100
          : 0;
      const widthPercent = (item.monthlyAmountCents / largest) * 100;

      const row = document.createElement("div");
      row.className = "bar-row";
      row.tabIndex = 0;

      const label = document.createElement("span");
      label.className = "bar-label";
      setText(label, item.category);

      const track = document.createElement("div");
      track.className = "bar-track";

      const fill = document.createElement("div");
      fill.className = "bar-fill";
      fill.style.width = widthPercent.toFixed(2) + "%";
      track.appendChild(fill);

      const amount = document.createElement("span");
      amount.className = "bar-amount";
      setText(amount, formatMoney(item.monthlyAmountCents, currency));

      const shareEl = document.createElement("span");
      shareEl.className = "bar-share";
      setText(shareEl, share.toFixed(1) + "% of total");

      row.appendChild(label);
      row.appendChild(track);
      row.appendChild(amount);
      row.appendChild(shareEl);
      categoryBars.appendChild(row);
    }
  }

  function renderUpcoming(upcomingRenewals) {
    clearChildren(upcomingList);

    if (!upcomingRenewals || upcomingRenewals.length === 0) {
      upcomingEmpty.hidden = false;
      return;
    }

    upcomingEmpty.hidden = true;

    for (let i = 0; i < upcomingRenewals.length; i += 1) {
      const item = upcomingRenewals[i];
      const days = daysUntil(item.nextRenewalDate);
      let daysLabel = days + " days left";
      if (days === 0) {
        daysLabel = "Today";
      } else if (days === 1) {
        daysLabel = "1 day left";
      }

      const li = document.createElement("li");
      li.className = "upcoming-item";

      const name = document.createElement("span");
      setText(name, item.name);

      const meta = document.createElement("span");
      meta.className = "upcoming-meta";
      setText(
        meta,
        formatDisplayDate(item.nextRenewalDate) +
          " · " +
          daysLabel +
          " · " +
          formatMoney(item.amountCents, item.currency),
      );

      li.appendChild(name);
      li.appendChild(meta);
      upcomingList.appendChild(li);
    }
  }

  function renderSubscriptions(subscriptions) {
    clearChildren(subscriptionsBody);
    subscriptionsError.hidden = true;
    setText(subscriptionsError, "");

    if (subscriptions.length === 0) {
      subscriptionsTable.hidden = true;
      subscriptionsEmpty.hidden = false;
      return;
    }

    subscriptionsEmpty.hidden = true;
    subscriptionsTable.hidden = false;

    for (let i = 0; i < subscriptions.length; i += 1) {
      const sub = subscriptions[i];
      const tr = document.createElement("tr");
      if (sub.status === "CANCELED") {
        tr.className = "is-canceled";
      }

      appendCell(tr, sub.name);
      appendCell(
        tr,
        sub.category === null || sub.category === "" ? "—" : sub.category,
      );
      appendCell(tr, formatMoney(sub.amountCents, sub.currency));
      appendCell(tr, formatEnumLabel(sub.billingCycle));
      appendCell(tr, formatDisplayDate(sub.nextRenewalDate));
      appendCell(tr, formatEnumLabel(sub.status));

      const actionCell = document.createElement("td");
      if (sub.householdId) {
        const shared = document.createElement("span");
        shared.className = "shared-label";
        setText(shared, "Shared");
        actionCell.appendChild(shared);
      } else {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "delete-button";
        setText(button, "Delete");
        button.addEventListener("click", function () {
          void deleteSubscription(sub.id, sub.name);
        });
        actionCell.appendChild(button);
      }
      if (sub.status !== "CANCELED") {
        const remindButton = document.createElement("button");
        remindButton.type = "button";
        remindButton.className = "button button-quiet";
        setText(remindButton, "Text me");
        remindButton.addEventListener("click", function () {
          void sendReminder(sub.id, remindButton);
        });
        actionCell.appendChild(remindButton);
      }
      tr.appendChild(actionCell);
      subscriptionsBody.appendChild(tr);
    }
  }

  function appendCell(row, text) {
    const td = document.createElement("td");
    setText(td, text);
    row.appendChild(td);
  }

  function setSummaryFailure(message) {
    setText(summaryError, message);
    summaryError.hidden = false;
    clearSummaryStats();
    clearChildren(categoryBars);
    categoryEmpty.hidden = true;
    clearChildren(upcomingList);
    upcomingEmpty.hidden = true;
  }

  function setSummarySuccess(summary, subscriptions) {
    summaryError.hidden = true;
    setText(summaryError, "");
    summaryContent.hidden = false;
    renderSummaryStats(summary, subscriptions);
    renderCategoryBars(
      summary.byCategory || [],
      summary.monthlyTotalCents,
      summary.homeCurrency,
    );
    renderUpcoming(summary.upcomingRenewals || []);
  }

  // quiet is true for live updates, so the loading message doesn't flash.
  async function loadDashboard(quiet) {
    // An add or delete can finish after signing out. Stay on the sign in form then.
    if (!getToken()) {
      return;
    }

    latestLoad += 1;
    const thisLoad = latestLoad;

    showDashboard();
    showGlobalError("");
    dashboardLoading.hidden = quiet === true;
    summaryError.hidden = true;
    subscriptionsError.hidden = true;

    void households.load();
    void bank.load();
    void settings.load();
    const listPromise = settle(api("/api/subscriptions"));
    const summaryPromise = settle(api("/api/subscriptions/summary"));
    const listResult = await listPromise;
    const summaryResult = await summaryPromise;

    // Ignore this answer if a newer load or a sign out happened meanwhile.
    if (thisLoad !== latestLoad) {
      return;
    }
    dashboardLoading.hidden = true;

    let subscriptions = [];
    if (listResult.ok) {
      subscriptions =
        (listResult.value && listResult.value.subscriptions) || [];
      renderSubscriptions(subscriptions);
    } else {
      clearChildren(subscriptionsBody);
      subscriptionsTable.hidden = true;
      subscriptionsEmpty.hidden = true;
      setText(subscriptionsError, listResult.error);
      subscriptionsError.hidden = false;
    }

    if (!summaryResult.ok) {
      setSummaryFailure(summaryResult.error);
      if (listResult.ok) {
        setText(activeCountEl, String(countByStatus(subscriptions, "ACTIVE")));
        setText(trialCountEl, String(countByStatus(subscriptions, "TRIAL")));
        const next = findNextRenewal(subscriptions);
        setText(
          nextRenewalEl,
          next === null ? "None" : formatDisplayDate(next),
        );
      }
      return;
    }

    if (listResult.ok) {
      setSummarySuccess(summaryResult.value, subscriptions);
    } else {
      setSummarySuccess(summaryResult.value, []);
      setText(activeCountEl, "—");
      setText(trialCountEl, "—");
      setText(nextRenewalEl, "—");
    }
  }

  async function settle(promise) {
    try {
      const value = await promise;
      return { ok: true, value: value };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Request failed",
      };
    }
  }

  async function handleAuthSubmit(event) {
    event.preventDefault();
    showAuthError("");

    const email = authEmail.value.trim();
    const password = authPassword.value;
    const path = registerMode ? "/api/auth/register" : "/api/auth/login";

    authSubmit.disabled = true;

    try {
      const data = await api(path, {
        method: "POST",
        body: JSON.stringify({ email: email, password: password }),
      });
      setToken(data.token);
      authForm.reset();
      // Show the sign in form, not the create account form, after signing out.
      registerMode = false;
      updateAuthMode();
      await loadDashboard();
    } catch (err) {
      showAuthError(err instanceof Error ? err.message : "Request failed");
    } finally {
      authSubmit.disabled = false;
    }
  }

  function handleAuthToggle() {
    registerMode = !registerMode;
    showAuthError("");
    updateAuthMode();
    authEmail.focus();
  }

  function clearDashboardData() {
    latestLoad += 1;
    dashboardLoading.hidden = true;
    households.clear();
    bank.clear();
    settings.clear();
    clearChildren(subscriptionsBody);
    clearChildren(categoryBars);
    clearChildren(upcomingList);
    setText(subscriptionsMessage, "");
    clearSummaryStats();
  }

  function handleSignOut() {
    clearToken();
    showAuth();
    clearDashboardData();
  }

  function priceToCents(rawPrice) {
    const value = Number(rawPrice);
    if (!Number.isFinite(value)) {
      return null;
    }
    return Math.round(value * 100);
  }

  async function handleAddSubmit(event) {
    event.preventDefault();
    addError.hidden = true;
    setText(addError, "");

    const name = document.getElementById("add-name").value.trim();
    const priceRaw = document.getElementById("add-price").value;
    const currency = document
      .getElementById("add-currency")
      .value.trim()
      .toUpperCase();
    const billingCycle = document.getElementById("add-billing-cycle").value;
    const nextRenewalDate = document.getElementById("add-next-renewal").value;
    const category = document.getElementById("add-category").value.trim();
    const status = document.getElementById("add-status").value;
    const householdId = document.getElementById("add-household").value;

    const amountCents = priceToCents(priceRaw);
    if (amountCents === null || amountCents <= 0) {
      setText(addError, "Enter a valid price.");
      addError.hidden = false;
      return;
    }

    const body = {
      name: name,
      amountCents: amountCents,
      currency: currency,
      billingCycle: billingCycle,
      nextRenewalDate: nextRenewalDate,
      status: status,
    };

    if (category.length > 0) {
      body.category = category;
    }
    if (householdId !== "") {
      body.householdId = householdId;
    }

    addSubmit.disabled = true;
    try {
      await api("/api/subscriptions", {
        method: "POST",
        body: JSON.stringify(body),
      });
      addForm.reset();
      document.getElementById("add-currency").value = "USD";
      document.getElementById("add-billing-cycle").value = "MONTHLY";
      document.getElementById("add-status").value = "ACTIVE";
      await loadDashboard();
    } catch (err) {
      setText(addError, err instanceof Error ? err.message : "Request failed");
      addError.hidden = false;
    } finally {
      addSubmit.disabled = false;
    }
  }

  async function deleteSubscription(id, name) {
    const confirmed = window.confirm(
      'Delete "' + name + '"? This cannot be undone.',
    );
    if (!confirmed) {
      return;
    }

    try {
      await api("/api/subscriptions/" + encodeURIComponent(id), {
        method: "DELETE",
      });
      await loadDashboard();
    } catch (err) {
      showGlobalError(err instanceof Error ? err.message : "Request failed");
    }
  }

  async function sendReminder(subscriptionId, button) {
    const token = getToken();
    if (!token) {
      return;
    }

    setText(subscriptionsMessage, "");
    subscriptionsError.hidden = true;
    setText(subscriptionsError, "");
    button.disabled = true;

    try {
      await api(
        "/api/subscriptions/" + encodeURIComponent(subscriptionId) + "/remind",
        { method: "POST" },
      );
      if (getToken() !== token) {
        return;
      }
      setText(subscriptionsMessage, "Reminder sent.");
    } catch (err) {
      if (getToken() !== token) {
        return;
      }
      setText(
        subscriptionsError,
        err instanceof Error ? err.message : "Request failed",
      );
      subscriptionsError.hidden = false;
    } finally {
      button.disabled = false;
    }
  }

  function init() {
    updateAuthMode();
    authForm.addEventListener("submit", function (event) {
      void handleAuthSubmit(event);
    });
    authToggle.addEventListener("click", handleAuthToggle);
    signOutButton.addEventListener("click", handleSignOut);
    addForm.addEventListener("submit", function (event) {
      void handleAddSubmit(event);
    });

    if (getToken()) {
      void loadDashboard();
    } else {
      showAuth();
    }
  }

  init();
})();
