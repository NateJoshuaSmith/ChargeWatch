// The Linked bank section: Plaid Link and finding subscriptions from transactions.
// dashboard.js calls createBank() once and passes in the helpers it already has.
window.createBank = function (helpers) {
  "use strict";

  const linkedBank = document.getElementById("linked-bank");
  const linkBankButton = document.getElementById("link-bank");
  const findButton = document.getElementById("find-subscriptions");
  const bankMessage = document.getElementById("bank-message");
  const bankError = document.getElementById("bank-error");

  let latestLoad = 0;

  function showMessage(message) {
    bankMessage.textContent = message;
  }

  function showError(message) {
    bankError.textContent = message;
    bankError.hidden = message === "";
  }

  function clearMessages() {
    showMessage("");
    showError("");
  }

  function renderBank(bank) {
    linkedBank.textContent = "";

    if (bank === null) {
      const empty = document.createElement("p");
      empty.textContent = "No bank linked yet.";
      linkedBank.appendChild(empty);
      return;
    }

    if (bank.institutionName === null || bank.institutionName === "") {
      const missing = document.createElement("p");
      missing.textContent = "Bank linked. Link it again to see its details.";
      linkedBank.appendChild(missing);
      return;
    }

    const name = document.createElement("p");
    name.textContent = bank.institutionName;
    linkedBank.appendChild(name);

    const accounts = bank.accounts || [];
    for (let i = 0; i < accounts.length; i += 1) {
      const account = accounts[i];
      const line = document.createElement("p");
      if (account.mask) {
        line.textContent = account.name + " ••" + account.mask;
      } else {
        line.textContent = account.name;
      }
      linkedBank.appendChild(line);
    }
  }

  async function load() {
    const token = helpers.getToken();
    latestLoad += 1;
    const thisLoad = latestLoad;

    try {
      const data = await helpers.api("/api/plaid/bank");
      if (helpers.getToken() !== token || thisLoad !== latestLoad) {
        return;
      }
      showError("");
      renderBank(data.bank);
    } catch (err) {
      if (helpers.getToken() === token && thisLoad === latestLoad) {
        showError(err instanceof Error ? err.message : "Request failed");
      }
    }
  }

  // The button stays disabled while the request runs, so a double click can't send it twice.
  async function runAction(button, action) {
    const token = helpers.getToken();
    clearMessages();
    button.disabled = true;
    try {
      await action(token);
    } catch (err) {
      if (helpers.getToken() === token) {
        showError(err instanceof Error ? err.message : "Request failed");
      }
    } finally {
      button.disabled = false;
    }
  }

  async function saveBank(publicToken, token) {
    await helpers.api("/api/plaid/exchange", {
      method: "POST",
      body: JSON.stringify({ publicToken: publicToken }),
    });
    if (helpers.getToken() !== token) {
      return;
    }
    showMessage(
      "Bank linked. Wait a few seconds, then choose Find subscriptions.",
    );
    await load();
  }

  async function linkBank(token) {
    if (window.Plaid === undefined) {
      throw new Error("Could not load Plaid. Refresh and try again.");
    }

    const data = await helpers.api("/api/plaid/link-token", { method: "POST" });
    if (helpers.getToken() !== token) {
      return;
    }

    const handler = window.Plaid.create({
      token: data.linkToken,
      onSuccess: function (publicToken) {
        if (helpers.getToken() !== token) {
          return;
        }
        void runAction(linkBankButton, function (actionToken) {
          return saveBank(publicToken, actionToken);
        });
      },
      onExit: function (err) {
        if (err && helpers.getToken() === token) {
          showError("Could not link the bank. Try again.");
        }
      },
    });
    handler.open();
  }

  async function findSubscriptions(token) {
    const result = await helpers.api("/api/plaid/sync", { method: "POST" });
    if (helpers.getToken() !== token) {
      return;
    }

    await helpers.refresh();
    if (helpers.getToken() !== token) {
      return;
    }

    if (result.added > 0) {
      showMessage(
        "Added " +
          String(result.added) +
          (result.added === 1 ? " subscription." : " subscriptions."),
      );
    } else {
      showMessage("No new subscriptions found.");
    }
  }

  function clear() {
    latestLoad += 1;
    clearMessages();
    linkedBank.textContent = "";
  }

  linkBankButton.addEventListener("click", function () {
    void runAction(linkBankButton, linkBank);
  });
  findButton.addEventListener("click", function () {
    void runAction(findButton, findSubscriptions);
  });

  return { load: load, clear: clear };
};
