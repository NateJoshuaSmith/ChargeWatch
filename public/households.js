// The Households section of the dashboard: members, shared subscriptions and live updates.
// dashboard.js calls createHouseholds() once and passes in the helpers it already has.
window.createHouseholds = function (helpers) {
  "use strict";

  const LIVE_MESSAGES = {
    "subscription:created": "A shared subscription was just added.",
    "subscription:deleted": "A shared subscription was just deleted.",
    "member:joined": "Someone just joined a household.",
    "member:removed": "A member was just removed from a household.",
  };

  const liveStatus = document.getElementById("live-status");
  const liveMessage = document.getElementById("live-message");
  const householdsError = document.getElementById("households-error");
  const householdsEmpty = document.getElementById("households-empty");
  const householdsList = document.getElementById("households-list");
  const createForm = document.getElementById("create-household-form");
  const joinForm = document.getElementById("join-household-form");
  const shareSelect = document.getElementById("add-household");

  let socket = null;
  let householdIds = [];
  let joinedIds = [];
  let latestLoad = 0;
  let refreshTimer = null;

  function showError(message) {
    householdsError.textContent = message;
    householdsError.hidden = message === "";
  }

  function addElement(parent, tag, className, text) {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    parent.appendChild(element);
    return element;
  }

  // Loading

  async function load() {
    latestLoad += 1;
    const thisLoad = latestLoad;

    try {
      const list = (await helpers.api("/api/households")).households;
      const details = await Promise.all(list.map(loadOne));

      // Ignore this answer if a newer load or a sign out happened meanwhile.
      if (thisLoad !== latestLoad) {
        return;
      }

      showError("");
      render(details);
      updateShareOptions(list);
      householdIds = list.map(function (household) {
        return household.id;
      });
      connectLive();
    } catch (err) {
      if (thisLoad === latestLoad) {
        showError(err.message);
      }
    }
  }

  async function loadOne(item) {
    const path = "/api/households/" + item.id;
    const results = await Promise.all([
      helpers.api(path),
      helpers.api(path + "/subscriptions"),
    ]);
    return {
      household: results[0].household,
      subscriptions: results[1].subscriptions,
    };
  }

  // Drawing

  function render(details) {
    householdsList.textContent = "";
    householdsEmpty.hidden = details.length > 0;

    for (const detail of details) {
      householdsList.appendChild(
        renderHousehold(detail.household, detail.subscriptions),
      );
    }
  }

  function renderHousehold(household, subscriptions) {
    const isOwner = household.role === "OWNER";
    const card = document.createElement("article");
    card.className = "household";

    addElement(card, "h3", "household-name", household.name);
    addElement(
      card,
      "p",
      "household-note",
      isOwner
        ? "You are the owner. Invite code: " + household.inviteCode
        : "You are a member.",
    );

    addElement(card, "h4", "household-heading", "Members");
    const members = addElement(card, "ul", "household-items", "");
    for (const member of household.members) {
      const ownerLabel = member.role === "OWNER" ? " (owner)" : "";
      const row = addRow(members, member.email + ownerLabel, "");
      if (isOwner && member.role !== "OWNER") {
        addDeleteButton(row, "Remove", member.email, function () {
          return removeMember(household.id, member);
        });
      }
    }

    addElement(card, "h4", "household-heading", "Shared subscriptions");
    if (subscriptions.length === 0) {
      addElement(card, "p", "status-message", "Nothing shared yet.");
      return card;
    }

    const shared = addElement(card, "ul", "household-items", "");
    for (const subscription of subscriptions) {
      const row = addRow(
        shared,
        subscription.name,
        helpers.formatMoney(subscription.amountCents, subscription.currency) +
          " · " +
          helpers.formatDisplayDate(subscription.nextRenewalDate) +
          " · added by " +
          subscription.addedBy.email,
      );
      if (isOwner) {
        addDeleteButton(row, "Delete", subscription.name, function () {
          return deleteShared(household.id, subscription);
        });
      }
    }

    return card;
  }

  function addRow(list, title, note) {
    const row = addElement(list, "li", "household-item", "");
    const text = addElement(row, "div", "household-item-text", "");
    addElement(text, "span", "", title);
    if (note !== "") {
      addElement(text, "span", "household-note", note);
    }
    return row;
  }

  function addDeleteButton(row, label, target, action) {
    const button = addElement(row, "button", "delete-button", label);
    button.type = "button";
    button.setAttribute("aria-label", label + " " + target);
    button.addEventListener("click", function () {
      void runAction(button, action);
    });
  }

  // Lets the Add subscription form share with any household you belong to.
  function updateShareOptions(households) {
    const selected = shareSelect.value;
    shareSelect.textContent = "";
    shareSelect.add(new Option("Only me", ""));
    for (const household of households) {
      shareSelect.add(new Option(household.name, household.id));
    }

    const stillThere = households.some(function (household) {
      return household.id === selected;
    });
    shareSelect.value = stillThere ? selected : "";
  }

  // Actions

  // The button stays disabled while the request runs, so a double click can't send it twice.
  async function runAction(button, action) {
    const token = helpers.getToken();
    showError("");
    button.disabled = true;
    try {
      const changed = await action();
      // Do nothing more if the person signed out while the request was running.
      if (changed && helpers.getToken() === token) {
        await helpers.refresh();
      }
    } catch (err) {
      if (helpers.getToken() === token) {
        showError(err.message);
      }
    } finally {
      button.disabled = false;
    }
  }

  async function removeMember(householdId, member) {
    if (!window.confirm("Remove " + member.email + " from this household?")) {
      return false;
    }
    await helpers.api(
      "/api/households/" + householdId + "/members/" + member.userId,
      { method: "DELETE" },
    );
    return true;
  }

  async function deleteShared(householdId, subscription) {
    const question =
      'Delete "' + subscription.name + '" for everyone? This cannot be undone.';
    if (!window.confirm(question)) {
      return false;
    }
    await helpers.api(
      "/api/households/" + householdId + "/subscriptions/" + subscription.id,
      { method: "DELETE" },
    );
    return true;
  }

  function handleForm(form, path, fieldName) {
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      const button = form.querySelector("button");
      const value = form.elements[fieldName].value.trim();

      void runAction(button, async function () {
        await helpers.api(path, {
          method: "POST",
          body: JSON.stringify({ [fieldName]: value }),
        });
        form.reset();
        return true;
      });
    });
  }

  // Live updates

  function connectLive() {
    // The page still works without live updates if the Socket.IO script didn't load.
    if (typeof window.io !== "function") {
      return;
    }

    if (socket !== null) {
      joinRooms();
      return;
    }

    socket = window.io({ auth: { token: helpers.getToken() } });

    // "connect" also fires after a lost connection comes back, so rooms are joined again.
    socket.on("connect", function () {
      liveStatus.textContent = "Live updates on";
      joinedIds = [];
      joinRooms();
    });
    socket.on("disconnect", function () {
      liveStatus.textContent = "Live updates off";
    });

    for (const eventName of Object.keys(LIVE_MESSAGES)) {
      socket.on(eventName, function () {
        liveMessage.textContent = LIVE_MESSAGES[eventName];
        refreshSoon();
      });
    }
  }

  // Joins only new rooms, then refreshes to catch anything that changed before joining.
  function joinRooms() {
    if (!socket.connected) {
      return;
    }

    // Forget households you were removed from, so joining them again works.
    joinedIds = joinedIds.filter(function (id) {
      return householdIds.includes(id);
    });

    for (const householdId of householdIds) {
      if (!joinedIds.includes(householdId)) {
        joinedIds.push(householdId);
        socket.emit("household:join", { householdId }, refreshSoon);
      }
    }
  }

  // Several events close together cause only one refresh.
  function refreshSoon() {
    window.clearTimeout(refreshTimer);
    refreshTimer = window.setTimeout(function () {
      void helpers.refresh(true);
    }, 200);
  }

  // Called on sign out, so the next person on this tab sees nothing from the last one.
  function clear() {
    latestLoad += 1;
    window.clearTimeout(refreshTimer);
    if (socket !== null) {
      socket.disconnect();
      socket = null;
    }
    householdIds = [];
    joinedIds = [];
    householdsList.textContent = "";
    householdsEmpty.hidden = true;
    liveStatus.textContent = "";
    liveMessage.textContent = "";
    updateShareOptions([]);
    showError("");
    createForm.reset();
    joinForm.reset();
  }

  handleForm(createForm, "/api/households", "name");
  handleForm(joinForm, "/api/households/join", "inviteCode");

  return { load, clear };
};
