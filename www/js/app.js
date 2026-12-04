// État courant de l'interface en mémoire (synchronisé avec IndexedDB)
const appState = {
  settings: null,
  entities: [],
  motifs: [],
  expenses: [],
  activeTab: "expense",
  period: {
    mode: "month", // "month" | "custom" | "all"
    month: getCurrentMonthValue(),
    startDate: getFirstDayOfCurrentMonth(),
    endDate: getTodayDateValue()
  },
  historyFilters: {
    entityName: "",
    currency: ""
  }
};

/**
 * Retourne la date du jour au format "YYYY-MM-DD".
 */
function getTodayDateValue() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

/**
 * Retourne le premier jour du mois courant au format "YYYY-MM-DD".
 */
function getFirstDayOfCurrentMonth() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  return `${year}-${month}-01`;
}

/**
 * Retourne le mois courant au format "YYYY-MM".
 */
function getCurrentMonthValue() {
  return getTodayDateValue().slice(0, 7);
}

/**
 * Décale un mois "YYYY-MM" d'un certain nombre de mois (-1 ou +1).
 */
function shiftMonthValue(monthStr, deltaMonths) {
  const [yearStr, monthStrPart] = String(monthStr || getCurrentMonthValue()).split("-");
  const dateObj = new Date(Number(yearStr), Number(monthStrPart) - 1 + deltaMonths, 1);
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

/**
 * Formate un montant selon la devise choisie ("CDF" ou "USD").
 */
function formatMoney(amount, currency) {
  const numeric = Number(amount) || 0;
  if (currency === "USD") {
    return `$${numeric.toLocaleString("en-US", {
      minimumFractionDigits: numeric % 1 === 0 ? 0 : 2,
      maximumFractionDigits: 2
    })}`;
  }
  return `${numeric.toLocaleString("fr-CD", {
    maximumFractionDigits: 0
  })} FC`;
}

/**
 * Affiche un message court en haut de l'écran.
 */
function showToast(message) {
  const banner = document.getElementById("toastBanner");
  if (!banner) return;

  banner.textContent = message;
  banner.classList.remove("hidden");

  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    banner.classList.add("hidden");
  }, 2800);
}

/**
 * Met à jour l'indicateur réseau (hors ligne / en ligne).
 */
function updateNetworkBadge() {
  const badge = document.getElementById("offlineStatusBadge");
  if (!badge) return;

  if (navigator.onLine) {
    badge.textContent = "En ligne • Local OK";
    badge.classList.remove("muted");
  } else {
    badge.textContent = "Hors ligne OK";
    badge.classList.remove("muted");
  }
}

/**
 * Change l'onglet actif dans la barre de navigation inférieure.
 */
function switchTab(tabName) {
  appState.activeTab = tabName;

  document.querySelectorAll(".tab-panel").forEach((panel) => {
    panel.classList.toggle("active", panel.id === `tab-${tabName}`);
  });

  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tabName);
  });

  if (tabName === "reports") {
    renderReportsTab();
  } else if (tabName === "history") {
    renderHistoryTab();
  } else if (tabName === "settings") {
    renderSettingsTab();
  } else {
    renderExpenseTab();
  }
}

/**
 * Recharge les données principales depuis IndexedDB.
 */
async function refreshAllData() {
  const [settings, entities, motifs, expenses] = await Promise.all([
    getSettings(),
    getEntities(),
    getMotifs(),
    getAllExpenses()
  ]);

  appState.settings = settings;
  appState.entities = entities;
  appState.motifs = motifs;
  appState.expenses = expenses;

  const headerTitle = document.getElementById("headerRegisterTitle");
  if (headerTitle) {
    headerTitle.textContent = settings.registerName || "Juwayote";
  }
}

/**
 * Remplit les sélecteurs d'entités et de motifs dans le formulaire de saisie.
 */
function renderExpenseTab() {
  const entitySelect = document.getElementById("expenseEntitySelect");
  const motifSelect = document.getElementById("expenseMotifSelect");
  const dateInput = document.getElementById("expenseDateInput");

  if (dateInput && !dateInput.value) {
    dateInput.value = getTodayDateValue();
  }

  // Liste des entités / personnes physiques
  const currentEntityValue = entitySelect.value;
  entitySelect.innerHTML = "";
  if (appState.entities.length === 0) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = "Aucune entité — clique sur + Ajouter";
    entitySelect.appendChild(opt);
  } else {
    for (const entity of appState.entities) {
      const opt = document.createElement("option");
      opt.value = entity.id;
      opt.dataset.name = entity.name;
      opt.textContent = entity.name;
      entitySelect.appendChild(opt);
    }
    if (currentEntityValue) {
      entitySelect.value = currentEntityValue;
    }
  }

  // Liste des motifs enregistrés + option "Motif personnalisé"
  const currentMotifValue = motifSelect.value;
  motifSelect.innerHTML = "";
  for (const motif of appState.motifs) {
    const opt = document.createElement("option");
    opt.value = motif.id;
    opt.dataset.label = motif.label;
    opt.textContent = motif.label;
    motifSelect.appendChild(opt);
  }

  const customOption = document.createElement("option");
  customOption.value = "__custom__";
  customOption.textContent = "✍️ Motif personnalisé (saisie libre)...";
  motifSelect.appendChild(customOption);

  if (currentMotifValue) {
    motifSelect.value = currentMotifValue;
  }

  toggleCustomMotifBox();
  renderRecentExpenses();
}

/**
 * Affiche ou masque le champ de saisie d'un motif personnalisé.
 */
function toggleCustomMotifBox() {
  const motifSelect = document.getElementById("expenseMotifSelect");
  const box = document.getElementById("customMotifContainer");
  if (!motifSelect || !box) return;

  const isCustom = motifSelect.value === "__custom__" || appState.motifs.length === 0;
  box.classList.toggle("hidden", !isCustom);
}

/**
 * Affiche les 5 dernières sorties d'argent sous le formulaire de saisie.
 */
function renderRecentExpenses() {
  const listEl = document.getElementById("recentExpensesList");
  if (!listEl) return;

  const recent = appState.expenses.slice(0, 5);
  if (recent.length === 0) {
    listEl.innerHTML = '<li class="empty-state">Aucune dépense enregistrée pour le moment.</li>';
    return;
  }

  listEl.innerHTML = recent
    .map(
      (item) => `
      <li class="expense-item">
        <div class="expense-main">
          <div class="expense-title">${escapeHtml(item.entityName)} • ${escapeHtml(item.motifLabel)}</div>
          <div class="expense-sub">${escapeHtml(item.date)}${item.note ? " — " + escapeHtml(item.note) : ""}</div>
        </div>
        <div class="expense-amount">${formatMoney(item.amount, item.currency)}</div>
      </li>
    `
    )
    .join("");
}

/**
 * Affiche le Dashboard : totaux CDF/USD et classements des entités et motifs.
 */
function renderReportsTab() {
  const monthInput = document.getElementById("reportMonthInput");
  const monthBar = document.getElementById("monthPeriodControls");
  const customBar = document.getElementById("customPeriodControls");
  const startInput = document.getElementById("customStartDateInput");
  const endInput = document.getElementById("customEndDateInput");

  if (monthInput) monthInput.value = appState.period.month;
  if (startInput && !startInput.value) startInput.value = appState.period.startDate;
  if (endInput && !endInput.value) endInput.value = appState.period.endDate;

  document.querySelectorAll(".period-mode-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.periodMode === appState.period.mode);
  });

  if (monthBar) monthBar.classList.toggle("hidden", appState.period.mode !== "month");
  if (customBar) customBar.classList.toggle("hidden", appState.period.mode !== "custom");

  const filtered = filterExpensesByPeriod(appState.expenses, appState.period);
  const rate = appState.settings ? appState.settings.exchangeRateCdfPerUsd : null;
  const summary = buildReportSummary(filtered, rate);

  document.getElementById("totalCdfValue").textContent = formatMoney(summary.totalCdf, "CDF");
  document.getElementById("totalUsdValue").textContent = formatMoney(summary.totalUsd, "USD");

  const combinedBanner = document.getElementById("combinedTotalBanner");
  const combinedValueEl = document.getElementById("combinedCdfValue");
  if (summary.combinedEstimatedCdf !== null && combinedBanner && combinedValueEl) {
    combinedValueEl.textContent = formatMoney(summary.combinedEstimatedCdf, "CDF");
    combinedBanner.classList.remove("hidden");
  } else if (combinedBanner) {
    combinedBanner.classList.add("hidden");
  }

  // Classement des personnes / entités
  document.getElementById("entityCountBadge").textContent = String(summary.entityRanking.length);
  renderRankingList(
    document.getElementById("entityRankingList"),
    summary.entityRanking,
    "name",
    "Aucune dépense par personne ou entité sur cette période."
  );

  // Classement des motifs
  document.getElementById("motifCountBadge").textContent = String(summary.motifRanking.length);
  renderRankingList(
    document.getElementById("motifRankingList"),
    summary.motifRanking,
    "label",
    "Aucun motif enregistré sur cette période."
  );
}

/**
 * Génère l'affichage d'un classement décroissant avec barre proportionnelle.
 */
function renderRankingList(container, items, labelKey, emptyMessage) {
  if (!container) return;

  if (!items || items.length === 0) {
    container.innerHTML = `<div class="empty-state">${escapeHtml(emptyMessage)}</div>`;
    return;
  }

  const maxScore = items[0].score || 1;

  container.innerHTML = items
    .map((entry, index) => {
      const percentWidth = Math.max(4, Math.min(100, Math.round((entry.score / maxScore) * 100)));
      const parts = [];
      if (entry.cdf > 0) parts.push(formatMoney(entry.cdf, "CDF"));
      if (entry.usd > 0) parts.push(formatMoney(entry.usd, "USD"));
      const amountSummary = parts.join(" + ") || "0 FC";

      return `
        <div class="rank-item">
          <div class="rank-top">
            <span class="rank-title">#${index + 1} ${escapeHtml(entry[labelKey])}</span>
            <span class="rank-amounts">${escapeHtml(amountSummary)}</span>
          </div>
          <div class="rank-bar-track">
            <div class="rank-bar-fill" style="width: ${percentWidth}%;"></div>
          </div>
          <div class="rank-meta">${entry.count} opération(s)</div>
        </div>
      `;
    })
    .join("");
}

/**
 * Affiche l'historique filtrable des dépenses avec possibilité de suppression.
 */
function renderHistoryTab() {
  const entityFilterSelect = document.getElementById("historyEntityFilter");
  const currencyFilterSelect = document.getElementById("historyCurrencyFilter");
  const listEl = document.getElementById("historyList");
  const countEl = document.getElementById("historyCountLabel");

  if (entityFilterSelect) {
    const selected = appState.historyFilters.entityName;
    entityFilterSelect.innerHTML = '<option value="">Toutes les entités</option>';
    for (const entity of appState.entities) {
      const opt = document.createElement("option");
      opt.value = entity.name;
      opt.textContent = entity.name;
      entityFilterSelect.appendChild(opt);
    }
    entityFilterSelect.value = selected;
  }

  if (currencyFilterSelect) {
    currencyFilterSelect.value = appState.historyFilters.currency;
  }

  const filtered = appState.expenses.filter((item) => {
    if (
      appState.historyFilters.entityName &&
      item.entityName !== appState.historyFilters.entityName
    ) {
      return false;
    }
    if (
      appState.historyFilters.currency &&
      item.currency !== appState.historyFilters.currency
    ) {
      return false;
    }
    return true;
  });

  if (countEl) {
    countEl.textContent = `${filtered.length} ligne(s)`;
  }

  if (!listEl) return;

  if (filtered.length === 0) {
    listEl.innerHTML = '<li class="empty-state">Aucune sortie d\'argent ne correspond à ce filtre.</li>';
    return;
  }

  listEl.innerHTML = filtered
    .map(
      (item) => `
      <li class="expense-item">
        <div class="expense-main">
          <div class="expense-title">${escapeHtml(item.entityName)} • ${escapeHtml(item.motifLabel)}</div>
          <div class="expense-sub">${escapeHtml(item.date)}${item.note ? " — " + escapeHtml(item.note) : ""}</div>
        </div>
        <div class="expense-right">
          <span class="expense-amount">${formatMoney(item.amount, item.currency)}</span>
          <button
            type="button"
            class="delete-icon-btn"
            data-delete-expense="${escapeHtml(item.id)}"
            title="Supprimer cette dépense"
          >×</button>
        </div>
      </li>
    `
    )
    .join("");
}

/**
 * Affiche l'onglet Paramètres : espace IndexedDB, entités, motifs, cloud et JSON.
 */
async function renderSettingsTab() {
  const settings = appState.settings || {};
  document.getElementById("settingsRegisterName").value = settings.registerName || "";
  document.getElementById("settingsOwnerName").value = settings.ownerName || "";
  document.getElementById("settingsExchangeRate").value = settings.exchangeRateCdfPerUsd || "";

  // Puces des entités
  const entitiesChips = document.getElementById("settingsEntitiesChips");
  entitiesChips.innerHTML = appState.entities
    .map(
      (ent) => `
      <span class="chip">
        ${escapeHtml(ent.name)}
        <button type="button" data-delete-entity="${escapeHtml(ent.id)}" title="Supprimer">×</button>
      </span>
    `
    )
    .join("");

  // Puces des motifs
  const motifsChips = document.getElementById("settingsMotifsChips");
  motifsChips.innerHTML = appState.motifs
    .map(
      (m) => `
      <span class="chip">
        ${escapeHtml(m.label)}
        <button type="button" data-delete-motif="${escapeHtml(m.id)}" title="Supprimer">×</button>
      </span>
    `
    )
    .join("");

  // État du stockage persistant et estimation de l'espace local
  const quotaInfo = await getStorageQuotaInfo();
  const isPersisted = await requestPersistentStorage();
  const persistenceBadge = document.getElementById("persistenceBadge");
  const quotaText = document.getElementById("storageQuotaText");

  if (persistenceBadge) {
    persistenceBadge.textContent = isPersisted ? "Persistant activé" : "Stockage local";
  }
  if (quotaText) {
    quotaText.textContent = `Utilisé : ${formatBytes(quotaInfo.usageBytes)} / Quota estimé : ${formatBytes(quotaInfo.quotaBytes)} (Objectif : jusqu'à 1 Go+ selon l'espace libre)`;
  }

  // Statut Cloud Firebase
  const cloudBadge = document.getElementById("cloudStatusBadge");
  if (cloudBadge) {
    if (!isFirebaseConfigured()) {
      cloudBadge.textContent = "Non configuré";
      cloudBadge.classList.add("muted");
    } else {
      cloudBadge.textContent = "Prêt";
      cloudBadge.classList.remove("muted");
    }
  }
}

/**
 * Échappe les caractères spéciaux HTML pour éviter toute injection dans le DOM.
 */
function escapeHtml(text) {
  return String(text || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/**
 * Branche tous les écouteurs d'événements de l'interface.
 */
function attachEventListeners() {
  // Formulaire de configuration initiale (Onboarding)
  document.getElementById("onboardingForm").addEventListener("submit", async (event) => {
    event.preventDefault();

    const registerName = document.getElementById("registerNameInput").value;
    const ownerName = document.getElementById("ownerNameInput").value;
    const entitiesRaw = document.getElementById("initialEntitiesInput").value;
    const motifsRaw = document.getElementById("initialMotifsInput").value;

    await completeInitialOnboarding({
      registerName,
      ownerName,
      entityNames: [entitiesRaw],
      motifLabels: [motifsRaw]
    });

    await refreshAllData();
    document.getElementById("onboardingView").classList.add("hidden");
    document.getElementById("mainAppShell").classList.remove("hidden");
    renderExpenseTab();
    showToast("Karibu ! Configuration enregistrée dans la base locale.");
  });

  // Navigation par onglets
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.tab));
  });

  document.querySelectorAll("[data-jump-tab]").forEach((btn) => {
    btn.addEventListener("click", () => switchTab(btn.dataset.jumpTab));
  });

  // Motif personnalisé lors de la saisie d'une dépense
  document.getElementById("expenseMotifSelect").addEventListener("change", toggleCustomMotifBox);

  // Ajout rapide d'une entité depuis l'écran de saisie
  document.getElementById("quickAddEntityBtn").addEventListener("click", () => {
    document.getElementById("quickEntityBox").classList.toggle("hidden");
  });

  document.getElementById("saveQuickEntityBtn").addEventListener("click", async () => {
    const input = document.getElementById("quickEntityNameInput");
    const name = input.value.trim();
    if (!name) return;

    const created = await addEntity(name);
    input.value = "";
    document.getElementById("quickEntityBox").classList.add("hidden");
    await refreshAllData();
    renderExpenseTab();
    document.getElementById("expenseEntitySelect").value = created.id;
    showToast(`Entité "${created.name}" ajoutée.`);
  });

  // Soumission d'une nouvelle sortie d'argent
  document.getElementById("expenseForm").addEventListener("submit", async (event) => {
    event.preventDefault();

    const amount = document.getElementById("expenseAmountInput").value;
    const currency = document.getElementById("expenseCurrencySelect").value;
    const entitySelect = document.getElementById("expenseEntitySelect");
    const selectedEntityOption = entitySelect.options[entitySelect.selectedIndex];
    const entityId = entitySelect.value;
    const entityName = selectedEntityOption ? selectedEntityOption.dataset.name || selectedEntityOption.textContent : "";

    const motifSelect = document.getElementById("expenseMotifSelect");
    const selectedMotifOption = motifSelect.options[motifSelect.selectedIndex];
    const isCustomMode = motifSelect.value === "__custom__" || appState.motifs.length === 0;
    const customMotif = isCustomMode ? document.getElementById("customMotifInput").value : "";
    const saveCustomAsMotif = document.getElementById("saveCustomMotifCheckbox").checked;
    const motifId = isCustomMode ? "custom" : motifSelect.value;
    const motifLabel = isCustomMode
      ? customMotif
      : (selectedMotifOption && (selectedMotifOption.dataset.label || selectedMotifOption.textContent)) || "";

    const date = document.getElementById("expenseDateInput").value;
    const note = document.getElementById("expenseNoteInput").value;

    try {
      await addExpense({
        amount,
        currency,
        entityId,
        entityName,
        motifId,
        motifLabel,
        customMotif,
        saveCustomAsMotif,
        date,
        note
      });

      document.getElementById("expenseAmountInput").value = "";
      document.getElementById("customMotifInput").value = "";
      document.getElementById("expenseNoteInput").value = "";

      await refreshAllData();
      renderExpenseTab();
      showToast("Asante ! Dépense enregistrée en local.");
    } catch (error) {
      showToast(error.message || "Erreur lors de l'enregistrement.");
    }
  });

  // Modes de période dans Rapports (Mois / Période libre / Tout)
  document.querySelectorAll(".period-mode-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      appState.period.mode = btn.dataset.periodMode;
      renderReportsTab();
    });
  });

  document.getElementById("prevMonthBtn").addEventListener("click", () => {
    appState.period.month = shiftMonthValue(appState.period.month, -1);
    renderReportsTab();
  });

  document.getElementById("nextMonthBtn").addEventListener("click", () => {
    appState.period.month = shiftMonthValue(appState.period.month, 1);
    renderReportsTab();
  });

  document.getElementById("reportMonthInput").addEventListener("change", (event) => {
    if (event.target.value) {
      appState.period.month = event.target.value;
      renderReportsTab();
    }
  });

  document.getElementById("customStartDateInput").addEventListener("change", (event) => {
    appState.period.startDate = event.target.value;
    renderReportsTab();
  });

  document.getElementById("customEndDateInput").addEventListener("change", (event) => {
    appState.period.endDate = event.target.value;
    renderReportsTab();
  });

  // Filtres et suppression dans l'historique
  document.getElementById("historyEntityFilter").addEventListener("change", (event) => {
    appState.historyFilters.entityName = event.target.value;
    renderHistoryTab();
  });

  document.getElementById("historyCurrencyFilter").addEventListener("change", (event) => {
    appState.historyFilters.currency = event.target.value;
    renderHistoryTab();
  });

  document.getElementById("historyList").addEventListener("click", async (event) => {
    const deleteBtn = event.target.closest("[data-delete-expense]");
    if (!deleteBtn) return;

    const expenseId = deleteBtn.dataset.deleteExpense;
    await deleteExpense(expenseId);
    await refreshAllData();
    renderHistoryTab();
    renderRecentExpenses();
    showToast("Sortie supprimée.");
  });

  // Paramètres : mise à jour registre et taux de change
  document.getElementById("settingsRegisterForm").addEventListener("submit", async (event) => {
    event.preventDefault();
    const registerName = document.getElementById("settingsRegisterName").value;
    const ownerName = document.getElementById("settingsOwnerName").value;
    const rateRaw = document.getElementById("settingsExchangeRate").value;
    const rateValue = rateRaw ? Number(rateRaw) : null;

    await saveSettings({
      registerName: normalizeLabel(registerName) || "Juwayote",
      ownerName: normalizeLabel(ownerName),
      exchangeRateCdfPerUsd: rateValue && rateValue > 0 ? rateValue : null
    });

    await refreshAllData();
    renderSettingsTab();
    showToast("Paramètres enregistrés.");
  });

  // Ajout / suppression d'entités dans Paramètres
  document.getElementById("addEntityBtn").addEventListener("click", async () => {
    const input = document.getElementById("newEntityInput");
    if (!input.value.trim()) return;
    await addEntity(input.value);
    input.value = "";
    await refreshAllData();
    renderSettingsTab();
    showToast("Entité ajoutée.");
  });

  document.getElementById("settingsEntitiesChips").addEventListener("click", async (event) => {
    const btn = event.target.closest("[data-delete-entity]");
    if (!btn) return;
    await deleteEntity(btn.dataset.deleteEntity);
    await refreshAllData();
    renderSettingsTab();
    showToast("Entité supprimée.");
  });

  // Ajout / suppression de motifs dans Paramètres
  document.getElementById("addMotifBtn").addEventListener("click", async () => {
    const input = document.getElementById("newMotifInput");
    if (!input.value.trim()) return;
    await addMotif(input.value);
    input.value = "";
    await refreshAllData();
    renderSettingsTab();
    showToast("Motif ajouté.");
  });

  document.getElementById("settingsMotifsChips").addEventListener("click", async (event) => {
    const btn = event.target.closest("[data-delete-motif]");
    if (!btn) return;
    await deleteMotif(btn.dataset.deleteMotif);
    await refreshAllData();
    renderSettingsTab();
    showToast("Motif supprimé.");
  });

  // Actions Cloud Firebase
  document.getElementById("cloudSignInBtn").addEventListener("click", async () => {
    const email = document.getElementById("cloudEmailInput").value;
    const password = document.getElementById("cloudPasswordInput").value;
    try {
      const user = await signInOrRegisterWithEmail(email, password);
      document.getElementById("cloudSignOutBtn").classList.remove("hidden");
      showToast(`Connecté : ${user.email}`);
    } catch (error) {
      showToast(error.message || "Connexion Cloud impossible.");
    }
  });

  document.getElementById("cloudSignOutBtn").addEventListener("click", async () => {
    await signOutCloud();
    document.getElementById("cloudSignOutBtn").classList.add("hidden");
    showToast("Déconnecté du Cloud.");
  });

  document.getElementById("cloudBackupBtn").addEventListener("click", async () => {
    try {
      const result = await backupRegisterToCloud();
      showToast(`Sauvegarde Cloud réussie (${result.expensesCount} lignes).`);
    } catch (error) {
      showToast(error.message || "Échec de la sauvegarde Cloud.");
    }
  });

  document.getElementById("cloudRestoreBtn").addEventListener("click", async () => {
    try {
      await restoreRegisterFromCloud("replace");
      await refreshAllData();
      renderSettingsTab();
      renderExpenseTab();
      showToast("Données restaurées depuis le Cloud !");
    } catch (error) {
      showToast(error.message || "Échec de la restauration Cloud.");
    }
  });

  // Export et Import JSON local
  document.getElementById("exportJsonBtn").addEventListener("click", async () => {
    const backup = await exportFullBackupData();
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `juwayote-backup-${getTodayDateValue()}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast("Fichier JSON exporté.");
  });

  document.getElementById("importJsonInput").addEventListener("change", async (event) => {
    const file = event.target.files && event.target.files[0];
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      await importFullBackupData(parsed, "replace");
      await refreshAllData();
      renderSettingsTab();
      renderExpenseTab();
      showToast("Sauvegarde JSON importée avec succès.");
    } catch (error) {
      showToast(error.message || "Fichier JSON invalide.");
    } finally {
      event.target.value = "";
    }
  });

  // Écouteur d'état réseau
  window.addEventListener("online", updateNetworkBadge);
  window.addEventListener("offline", updateNetworkBadge);
}

/**
 * Point d'entrée principal de Juwayote au chargement de la page.
 */
async function initJuwayoteApp() {
  updateNetworkBadge();
  attachEventListeners();

  try {
    await requestPersistentStorage();
    await refreshAllData();

    if (!appState.settings || !appState.settings.onboardingCompleted) {
      document.getElementById("onboardingView").classList.remove("hidden");
      document.getElementById("mainAppShell").classList.add("hidden");
    } else {
      document.getElementById("onboardingView").classList.add("hidden");
      document.getElementById("mainAppShell").classList.remove("hidden");
      renderExpenseTab();
    }

    // Initialise le module Cloud uniquement si des clés sont présentes (sans bloquer hors ligne)
    await initCloudSync((user) => {
      const signOutBtn = document.getElementById("cloudSignOutBtn");
      if (signOutBtn) {
        signOutBtn.classList.toggle("hidden", !user);
      }
    });
  } catch (error) {
    console.error("Failed to initialize Juwayote:", error);
    showToast("Erreur d'initialisation de la base locale.");
  }
}

document.addEventListener("DOMContentLoaded", initJuwayoteApp);