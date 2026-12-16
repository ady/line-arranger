(function () {
  "use strict";

  const STORAGE_KEY = "line-arranger-state-v1";

  /** @type {{inbox: {id:string, text:string}[], page: {id:string, text:string}[]}} */
  let state = loadState() || { inbox: [], page: [] };

  // Multi-select: cards selected together can be moved as a block (e.g. a
  // couplet or a whole verse). A selection only ever lives in one zone.
  const selection = new Set();
  let selectionZone = null;
  let selectionAnchor = null;
  // Set while a drag is in progress; cleared by the drop handler, so if it
  // is still set on dragend the drag was cancelled.
  let dragState = null;

  const inboxList = document.getElementById("inbox-list");
  const pageList = document.getElementById("page-list");
  const inboxCount = document.getElementById("inbox-count");
  const pageCount = document.getElementById("page-count");
  const bulkInput = document.getElementById("bulk-input");
  const quickInput = document.getElementById("quick-input");
  const toast = document.getElementById("toast");

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed.inbox) || !Array.isArray(parsed.page)) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  function makeId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  function showToast(message) {
    toast.textContent = message;
    toast.classList.add("show");
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => toast.classList.remove("show"), 1800);
  }

  function zoneArray(zone) {
    return zone === "inbox" ? state.inbox : state.page;
  }

  function findCard(id) {
    let arr = state.inbox;
    let idx = arr.findIndex((c) => c.id === id);
    if (idx !== -1) return { zone: "inbox", arr, idx };
    arr = state.page;
    idx = arr.findIndex((c) => c.id === id);
    if (idx !== -1) return { zone: "page", arr, idx };
    return null;
  }

  function render() {
    pruneSelection();
    renderList(inboxList, state.inbox, "inbox");
    renderList(pageList, state.page, "page");
    inboxCount.textContent = state.inbox.length;
    pageCount.textContent = state.page.length;
    updateSelectionUI();
  }

  // --- Selection ---

  function pruneSelection() {
    for (const id of Array.from(selection)) {
      const found = findCard(id);
      if (!found || found.zone !== selectionZone) selection.delete(id);
    }
    if (selection.size === 0) {
      selectionZone = null;
      selectionAnchor = null;
    }
  }

  function clearSelection() {
    if (selection.size === 0) return;
    selection.clear();
    selectionZone = null;
    selectionAnchor = null;
    updateSelectionUI();
  }

  // Toggles classes in place rather than re-rendering, so a double-click
  // to edit still lands on the same element.
  function updateSelectionUI() {
    document.querySelectorAll(".card").forEach((el) => {
      el.classList.toggle("selected", selection.has(el.dataset.id));
    });
    document.querySelectorAll(".selection-info").forEach((el) => {
      const active = selectionZone === el.dataset.zone && selection.size > 0;
      el.classList.toggle("hidden", !active);
      if (active) {
        el.querySelector(".selection-count").textContent = `${selection.size} selected`;
      }
    });
  }

  function handleCardClick(id, zone, shiftKey) {
    if (selectionZone !== zone) {
      selection.clear();
      selectionZone = zone;
      selectionAnchor = null;
    }
    const arr = zoneArray(zone);
    const a = selectionAnchor ? arr.findIndex((c) => c.id === selectionAnchor) : -1;
    const b = arr.findIndex((c) => c.id === id);
    if (shiftKey && a !== -1 && b !== -1) {
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      for (let i = lo; i <= hi; i++) selection.add(arr[i].id);
    } else {
      if (selection.has(id)) selection.delete(id);
      else selection.add(id);
      selectionAnchor = id;
    }
    if (selection.size === 0) {
      selectionZone = null;
      selectionAnchor = null;
    }
    updateSelectionUI();
  }

  // The ids that move together with this card, in their current order:
  // the whole selection if the card is part of it, otherwise just the card.
  function blockIdsFor(id, zone) {
    if (selection.has(id) && selectionZone === zone) {
      return zoneArray(zone).filter((c) => selection.has(c.id)).map((c) => c.id);
    }
    return [id];
  }

  function takeCards(ids) {
    const cards = [];
    for (const id of ids) {
      const found = findCard(id);
      if (found) cards.push(found.arr.splice(found.idx, 1)[0]);
    }
    return cards;
  }

  function followSelection(ids, toZone) {
    if (ids.some((id) => selection.has(id))) selectionZone = toZone;
  }

  function renderList(listEl, items, zone) {
    listEl.innerHTML = "";
    for (const item of items) {
      listEl.appendChild(createCard(item, zone));
    }
  }

  function createCard(item, zone) {
    const li = document.createElement("li");
    li.className = "card";
    li.draggable = true;
    li.dataset.id = item.id;
    li.dataset.zone = zone;
    if (selection.has(item.id)) li.classList.add("selected");

    const handle = document.createElement("span");
    handle.className = "drag-handle";
    handle.textContent = "⠿";
    li.appendChild(handle);

    const textEl = document.createElement("div");
    textEl.className = "card-text";
    textEl.textContent = item.text;
    textEl.title = "Double-click to edit";
    li.appendChild(textEl);

    textEl.addEventListener("dblclick", () => beginEdit(textEl, item, zone));

    const actions = document.createElement("div");
    actions.className = "card-actions";

    const moveBtn = document.createElement("button");
    moveBtn.className = "move-btn";
    moveBtn.textContent = zone === "inbox" ? "→" : "←";
    moveBtn.title = zone === "inbox"
      ? "Send to arrangement (moves all selected lines if this one is selected)"
      : "Send back to fragments (moves all selected lines if this one is selected)";
    moveBtn.addEventListener("click", () => {
      moveCard(item.id, zone === "inbox" ? "page" : "inbox");
    });
    actions.appendChild(moveBtn);

    const removeBtn = document.createElement("button");
    removeBtn.className = "remove-btn";
    removeBtn.textContent = "✕";
    removeBtn.title = "Delete";
    removeBtn.addEventListener("click", () => {
      removeCard(item.id);
    });
    actions.appendChild(removeBtn);

    li.appendChild(actions);

    // Click a card to select it; shift-click to select a run of cards.
    li.addEventListener("mousedown", (e) => {
      // Stop shift-click from highlighting text across cards.
      if (e.shiftKey && !textEl.isContentEditable) e.preventDefault();
    });
    li.addEventListener("click", (e) => {
      if (e.target.closest("button") || textEl.isContentEditable) return;
      handleCardClick(item.id, zone, e.shiftKey);
    });

    li.addEventListener("dragstart", (e) => {
      const ids = blockIdsFor(item.id, zone);
      dragState = { ids, draggedId: item.id };
      li.classList.add("dragging");
      if (ids.length > 1) {
        li.dataset.blockLabel = `${ids.length} lines`;
        // Hide the rest of the block once the browser has captured the
        // drag image, so the dragged card stands in for the whole block.
        setTimeout(() => {
          for (const id of ids) {
            if (id === item.id) continue;
            const el = document.querySelector(`.card[data-id="${id}"]`);
            if (el) el.classList.add("drag-hidden");
          }
        }, 0);
      }
      e.dataTransfer.setData("text/plain", item.id);
      e.dataTransfer.effectAllowed = "move";
    });
    li.addEventListener("dragend", () => {
      li.classList.remove("dragging");
      if (dragState) {
        // Drop never happened (cancelled or dropped outside a list):
        // restore the lists from state.
        dragState = null;
        render();
      }
    });

    return li;
  }

  function beginEdit(textEl, item, zone) {
    textEl.contentEditable = "true";
    textEl.classList.add("editing");
    textEl.focus();
    document.execCommand("selectAll", false, null);

    function finish(save) {
      textEl.contentEditable = "false";
      textEl.classList.remove("editing");
      textEl.removeEventListener("blur", onBlur);
      textEl.removeEventListener("keydown", onKeydown);
      if (save) {
        const newText = textEl.textContent.trim();
        if (newText) {
          const found = findCard(item.id);
          if (found) {
            found.arr[found.idx].text = newText;
            saveState();
          }
        } else {
          removeCard(item.id);
          return;
        }
      } else {
        textEl.textContent = item.text;
      }
    }

    function onBlur() {
      finish(true);
    }
    function onKeydown(e) {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        textEl.blur();
      } else if (e.key === "Escape") {
        e.preventDefault();
        finish(false);
      }
    }

    textEl.addEventListener("blur", onBlur);
    textEl.addEventListener("keydown", onKeydown);
  }

  function moveCard(id, toZone) {
    const found = findCard(id);
    if (!found || found.zone === toZone) return;
    const ids = blockIdsFor(id, found.zone);
    const cards = takeCards(ids);
    zoneArray(toZone).push(...cards);
    followSelection(ids, toZone);
    saveState();
    render();
    if (cards.length > 1) showToast(`Moved ${cards.length} lines`);
  }

  function removeCard(id) {
    const found = findCard(id);
    if (!found) return;
    found.arr.splice(found.idx, 1);
    saveState();
    render();
  }

  // Some apps (Scrivener included) put rich-text on the clipboard whose
  // plain-text flavor has already lost its paragraph breaks. When HTML is
  // available, convert its block-level boundaries back into real newlines
  // instead of trusting the plain-text flavor.
  function htmlToPlainTextWithBreaks(html) {
    const withBreaks = html
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|li|h[1-6]|tr)>/gi, "\n");
    const doc = new DOMParser().parseFromString(withBreaks, "text/html");
    return doc.body.textContent || "";
  }

  function insertTextAtCursor(textarea, text) {
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const value = textarea.value;
    textarea.value = value.slice(0, start) + text + value.slice(end);
    const pos = start + text.length;
    textarea.selectionStart = textarea.selectionEnd = pos;
  }

  bulkInput.addEventListener("paste", (e) => {
    const cd = e.clipboardData || window.clipboardData;
    if (!cd) return;
    const html = cd.getData("text/html");
    if (!html) return; // no rich-text flavor, let the default plain-text paste happen
    e.preventDefault();
    insertTextAtCursor(bulkInput, htmlToPlainTextWithBreaks(html));
  });

  function addLinesToInbox(rawText) {
    const lines = rawText
      .split(/\r\n|\r|\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);
    if (lines.length === 0) return 0;
    for (const line of lines) {
      state.inbox.push({ id: makeId(), text: line });
    }
    saveState();
    render();
    return lines.length;
  }

  // --- Drag and drop reordering within / across lists ---

  function setupDropZone(listEl, zone) {
    listEl.addEventListener("dragover", (e) => {
      e.preventDefault();
      listEl.classList.add("drag-over");
      const dragging = document.querySelector(".card.dragging");
      if (!dragging) return;
      const after = getCardAfterPoint(listEl, e.clientY);
      if (after == null) {
        listEl.appendChild(dragging);
      } else {
        listEl.insertBefore(dragging, after);
      }
    });

    listEl.addEventListener("dragleave", (e) => {
      if (e.target === listEl) listEl.classList.remove("drag-over");
    });

    listEl.addEventListener("drop", (e) => {
      e.preventDefault();
      listEl.classList.remove("drag-over");
      const draggedId = dragState ? dragState.draggedId : e.dataTransfer.getData("text/plain");
      const ids = dragState ? dragState.ids : [draggedId];
      dragState = null;
      if (!findCard(draggedId)) {
        render();
        return;
      }

      // DOM was already reordered live during dragover, so read the
      // intended position from the DOM before touching the data model:
      // count the cards before the dragged one that aren't moving with it.
      const moving = new Set(ids);
      let insertAt = -1;
      let before = 0;
      for (const el of listEl.children) {
        if (el.dataset.id === draggedId) {
          insertAt = before;
          break;
        }
        if (!moving.has(el.dataset.id)) before++;
      }

      const cards = takeCards(ids);
      const targetArr = zoneArray(zone);
      const at = insertAt < 0 ? targetArr.length : Math.min(insertAt, targetArr.length);
      targetArr.splice(at, 0, ...cards);
      followSelection(ids, zone);

      saveState();
      render();
    });
  }

  function getCardAfterPoint(listEl, y) {
    const cards = Array.from(listEl.querySelectorAll(".card:not(.dragging):not(.drag-hidden)"));
    let closest = null;
    let closestOffset = Number.NEGATIVE_INFINITY;
    for (const card of cards) {
      const rect = card.getBoundingClientRect();
      const offset = y - rect.top - rect.height / 2;
      if (offset < 0 && offset > closestOffset) {
        closestOffset = offset;
        closest = card;
      }
    }
    return closest;
  }

  function shuffleArray(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
  }

  // --- Wire up controls ---

  document.getElementById("shuffle-btn").addEventListener("click", () => {
    if (state.inbox.length < 2) return;
    shuffleArray(state.inbox);
    saveState();
    render();
    showToast("Fragments shuffled");
  });

  document.getElementById("add-bulk-btn").addEventListener("click", () => {
    const count = addLinesToInbox(bulkInput.value);
    if (count > 0) {
      bulkInput.value = "";
      showToast(`Added ${count} line${count === 1 ? "" : "s"} to fragments`);
    }
  });

  quickInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      const text = quickInput.value.trim();
      if (text) {
        state.inbox.push({ id: makeId(), text });
        saveState();
        render();
        quickInput.value = "";
      }
    }
  });

  document.getElementById("export-text-btn").addEventListener("click", () => {
    const text = state.page.map((c) => c.text).join("\n");
    downloadFile(text, "arrangement.txt", "text/plain");
  });

  document.getElementById("export-json-btn").addEventListener("click", () => {
    downloadFile(JSON.stringify(state, null, 2), "line-arranger-project.json", "application/json");
  });

  const loadChoiceOverlay = document.getElementById("load-choice-overlay");

  function applyLoadedState(parsed, mode) {
    if (mode === "replace") {
      state = parsed;
    } else {
      state = {
        inbox: state.inbox.concat(parsed.inbox.map((c) => ({ id: makeId(), text: c.text }))),
        page: state.page.concat(parsed.page.map((c) => ({ id: makeId(), text: c.text }))),
      };
    }
    saveState();
    render();
    showToast(mode === "replace" ? "Project loaded" : "Added to existing project");
  }

  document.getElementById("import-json-input").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        if (!Array.isArray(parsed.inbox) || !Array.isArray(parsed.page)) {
          throw new Error("Invalid project file");
        }
        if (state.inbox.length === 0 && state.page.length === 0) {
          applyLoadedState(parsed, "replace");
        } else {
          loadChoiceOverlay.classList.remove("hidden");
          loadChoiceOverlay._pending = parsed;
        }
      } catch (err) {
        showToast("Could not load file: " + err.message);
      }
      e.target.value = "";
    };
    reader.readAsText(file);
  });

  function closeLoadChoice() {
    loadChoiceOverlay.classList.add("hidden");
    loadChoiceOverlay._pending = null;
  }

  document.getElementById("load-choice-replace").addEventListener("click", () => {
    applyLoadedState(loadChoiceOverlay._pending, "replace");
    closeLoadChoice();
  });

  document.getElementById("load-choice-add").addEventListener("click", () => {
    applyLoadedState(loadChoiceOverlay._pending, "add");
    closeLoadChoice();
  });

  document.getElementById("load-choice-cancel").addEventListener("click", closeLoadChoice);

  loadChoiceOverlay.addEventListener("click", (e) => {
    if (e.target === loadChoiceOverlay) closeLoadChoice();
  });

  document.getElementById("clear-btn").addEventListener("click", () => {
    if (!confirm("Clear all lines from the fragments and arrangement? This cannot be undone.")) return;
    state = { inbox: [], page: [] };
    saveState();
    render();
    showToast("Cleared");
  });

  const helpOverlay = document.getElementById("help-overlay");

  function openHelp() {
    helpOverlay.classList.remove("hidden");
  }

  function closeHelp() {
    helpOverlay.classList.add("hidden");
  }

  document.getElementById("help-btn").addEventListener("click", openHelp);
  document.getElementById("close-help").addEventListener("click", closeHelp);
  helpOverlay.addEventListener("click", (e) => {
    if (e.target === helpOverlay) closeHelp();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!helpOverlay.classList.contains("hidden")) closeHelp();
    else if (!loadChoiceOverlay.classList.contains("hidden")) closeLoadChoice();
    else if (!document.querySelector(".card-text.editing")) clearSelection();
  });

  document.querySelectorAll(".clear-selection-btn").forEach((btn) => {
    btn.addEventListener("click", clearSelection);
  });

  // Clicking the empty space in a list clears the selection.
  [inboxList, pageList].forEach((listEl) => {
    listEl.addEventListener("click", (e) => {
      if (e.target === listEl) clearSelection();
    });
  });

  function downloadFile(content, filename, mime) {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  setupDropZone(inboxList, "inbox");
  setupDropZone(pageList, "page");
  render();

  const BUILD_INFO_KEY = "line-arranger-build-info-v1";
  const BUILD_INFO_TTL = 60 * 60 * 1000;
  const buildInfoEl = document.getElementById("build-info");

  function renderBuildInfo(info) {
    const date = new Date(info.date).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
    buildInfoEl.textContent = `Build ${info.sha.slice(0, 7)} · ${date}`;
  }

  function loadCachedBuildInfo() {
    try {
      const raw = localStorage.getItem(BUILD_INFO_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed.sha || !parsed.date || !parsed.fetchedAt) return null;
      return parsed;
    } catch {
      return null;
    }
  }

  function fetchBuildInfo() {
    const cached = loadCachedBuildInfo();
    if (cached) {
      renderBuildInfo(cached);
      if (Date.now() - cached.fetchedAt < BUILD_INFO_TTL) return;
    }
    fetch("https://api.github.com/repos/ady/line-arranger/commits/main")
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("bad response"))))
      .then((data) => {
        const info = { sha: data.sha, date: data.commit.committer.date, fetchedAt: Date.now() };
        localStorage.setItem(BUILD_INFO_KEY, JSON.stringify(info));
        renderBuildInfo(info);
      })
      .catch(() => {
        // Leave the cached value (if any) on screen rather than showing an error.
      });
  }

  fetchBuildInfo();
})();
