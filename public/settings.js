// The Settings section: load and save account preferences.
// dashboard.js calls createSettings() once and passes in shared helpers.
window.createSettings = function (helpers) {
  "use strict";

  const form = document.getElementById("settings-form");
  const emailInput = document.getElementById("settings-email");
  const phoneInput = document.getElementById("settings-phone-number");
  const reminderDaysInput = document.getElementById("settings-reminder-days");
  const homeCurrencyInput = document.getElementById("settings-home-currency");
  const saveButton = document.getElementById("settings-save");
  const testTextButton = document.getElementById("settings-test-text");
  const message = document.getElementById("settings-message");
  const error = document.getElementById("settings-error");

  let loadedForToken = null;
  let loadingForToken = null;
  let savedPhoneNumber = null;
  saveButton.disabled = true;
  testTextButton.disabled = true;

  function showMessage(text) {
    message.textContent = text;
  }

  function showError(text) {
    error.textContent = text;
    error.hidden = text === "";
  }

  function clearMessages() {
    showMessage("");
    showError("");
  }

  function sanitizePhoneNumber(rawPhoneNumber) {
    const withoutFormatting = rawPhoneNumber.replace(/[\s\-().]/g, "");
    if (withoutFormatting === "") {
      return null;
    }
    if (/^\d{10}$/.test(withoutFormatting)) {
      return "+1" + withoutFormatting;
    }
    return withoutFormatting;
  }

  function applyProfile(me) {
    emailInput.value = me.email;
    phoneInput.value = me.phoneNumber ?? "";
    reminderDaysInput.value = String(me.reminderDaysBefore);
    homeCurrencyInput.value = me.homeCurrency;
    savedPhoneNumber = me.phoneNumber;
  }

  async function load() {
    const token = helpers.getToken();
    if (!token || loadedForToken === token || loadingForToken === token) {
      return;
    }

    loadingForToken = token;
    saveButton.disabled = true;
    testTextButton.disabled = true;

    try {
      const data = await helpers.api("/api/me");
      if (helpers.getToken() !== token) {
        return;
      }
      applyProfile(data.user);
      loadedForToken = token;
      saveButton.disabled = false;
      testTextButton.disabled = false;
      showError("");
    } catch (err) {
      if (helpers.getToken() !== token) {
        return;
      }
      loadedForToken = null;
      saveButton.disabled = true;
      testTextButton.disabled = true;
      showError(err instanceof Error ? err.message : "Request failed");
    } finally {
      if (loadingForToken === token) {
        loadingForToken = null;
      }
    }
  }

  async function handleSave(event) {
    event.preventDefault();
    const token = helpers.getToken();
    if (!token) {
      return;
    }

    clearMessages();
    saveButton.disabled = true;

    const reminderDays = Number(reminderDaysInput.value);
    if (
      !Number.isInteger(reminderDays) ||
      reminderDays < 1 ||
      reminderDays > 14
    ) {
      showError("Reminder days must be between 1 and 14.");
      saveButton.disabled = false;
      return;
    }

    const payload = {
      phoneNumber: sanitizePhoneNumber(phoneInput.value),
      reminderDaysBefore: reminderDays,
      homeCurrency: homeCurrencyInput.value,
    };

    try {
      await helpers.api("/api/me", {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      if (helpers.getToken() !== token) {
        return;
      }
      savedPhoneNumber = payload.phoneNumber;
      await helpers.refresh();
      if (helpers.getToken() !== token) {
        return;
      }
      showMessage("Settings saved.");
      showError("");
    } catch (err) {
      if (helpers.getToken() !== token) {
        return;
      }
      showError(err instanceof Error ? err.message : "Request failed");
    } finally {
      saveButton.disabled = loadedForToken !== token;
    }
  }

  async function handleTestText() {
    const token = helpers.getToken();
    if (!token) {
      return;
    }

    clearMessages();
    if (sanitizePhoneNumber(phoneInput.value) !== savedPhoneNumber) {
      showError("Save your phone number first.");
      return;
    }

    testTextButton.disabled = true;

    try {
      await helpers.api("/api/me/test-text", {
        method: "POST",
      });
      if (helpers.getToken() !== token) {
        return;
      }
      showMessage("Test text sent. It may take a minute to arrive.");
      showError("");
    } catch (err) {
      if (helpers.getToken() !== token) {
        return;
      }
      showError(err instanceof Error ? err.message : "Request failed");
    } finally {
      if (helpers.getToken() === token) {
        testTextButton.disabled = false;
      }
    }
  }

  function clear() {
    loadedForToken = null;
    loadingForToken = null;
    savedPhoneNumber = null;
    form.reset();
    emailInput.value = "";
    homeCurrencyInput.value = "USD";
    saveButton.disabled = true;
    testTextButton.disabled = true;
    clearMessages();
  }

  form.addEventListener("submit", function (event) {
    void handleSave(event);
  });
  testTextButton.addEventListener("click", function () {
    void handleTestText();
  });

  return { load: load, clear: clear };
};
