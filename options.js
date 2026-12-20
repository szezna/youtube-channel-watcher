const DEFAULT_SETTINGS = { apiKey: "", daysBack: 7, channels: [] };
const apiKeyInput = document.getElementById("api-key");
const daysInput = document.getElementById("days-back");
const channelList = document.getElementById("channel-list");
const countBadge = document.getElementById("channel-count");
const emptyState = document.getElementById("empty-state");
const status = document.getElementById("save-status");
const errorNode = document.getElementById("form-error");
const backupStatus = document.getElementById("backup-status");
let settings = { ...DEFAULT_SETTINGS };
let saveTimer;

function parseTerms(value) {
  return value.split(/[\n,;]/).map((term) => term.trim()).filter(Boolean);
}

function formatTerms(value) {
  return (value || []).join(", ");
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

async function loadSettings() {
  const saved = await browser.storage.local.get("settings");
  settings = { ...DEFAULT_SETTINGS, ...(saved.settings || {}) };
  apiKeyInput.value = settings.apiKey || "";
  daysInput.value = String(settings.daysBack || 7);
  renderChannels();
}

function collectSettings() {
  settings.apiKey = apiKeyInput.value.trim();
  settings.daysBack = Math.min(365, Math.max(1, Number(daysInput.value) || 7));
  daysInput.value = String(settings.daysBack);
  return settings;
}

async function saveSettings(showStatus = true) {
  collectSettings();
  await browser.storage.local.set({ settings });
  if (showStatus) {
    status.textContent = "Saved in this Firefox profile.";
    status.classList.add("saved");
    window.setTimeout(() => status.classList.remove("saved"), 1200);
  }
}

function scheduleSave() {
  status.textContent = "Saving…";
  window.clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => saveSettings(), 450);
}

function renderChannels() {
  channelList.replaceChildren();
  countBadge.textContent = String(settings.channels.length);
  emptyState.hidden = settings.channels.length > 0;
  settings.channels.forEach((channel, index) => channelList.append(renderChannel(channel, index)));
}

function getUsedTags() {
  const tags = new Map();
  for (const channel of settings.channels) {
    for (const tag of Array.isArray(channel.tags) ? channel.tags : []) {
      const clean = typeof tag === "string" ? tag.trim() : "";
      if (clean && !tags.has(clean.toLocaleLowerCase())) tags.set(clean.toLocaleLowerCase(), clean);
    }
  }
  return [...tags.values()].sort((a, b) => a.localeCompare(b));
}

function keywordRulesFor(channel) {
  if (Array.isArray(channel.keywordRules)) return channel.keywordRules;
  const keywords = Array.isArray(channel.keywords) ? channel.keywords : [];
  return keywords.length ? [{ keywords, fields: channel.keywordFields || { title: true, description: true } }] : [];
}

function excludedFieldsFor(channel) {
  return channel.excludedKeywordFields || channel.keywordFields || { title: true, description: true };
}

function renderChannel(channel, index) {
  const card = document.createElement("article");
  card.className = "channel-card";
  card.dataset.channelId = channel.id;

  const top = document.createElement("div");
  top.className = "channel-top";
  const identity = document.createElement("div");
  identity.className = "channel-identity";
  const kicker = element("span", "channel-kicker", `CHANNEL ${String(index + 1).padStart(2, "0")}`);
  const title = document.createElement("div");
  title.className = "channel-title";
  title.textContent = channel.title;
  title.title = channel.title;
  const id = document.createElement("div");
  id.className = "channel-id";
  id.textContent = channel.id;
  identity.append(kicker, title, id);
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "remove-channel";
  remove.dataset.action = "remove";
  remove.textContent = "Remove";
  top.append(identity, remove);

  const searches = document.createElement("div");
  searches.className = "keyword-searches";
  const searchesHeader = document.createElement("div");
  searchesHeader.className = "keyword-searches-header";
  const searchesTitle = document.createElement("span");
  searchesTitle.className = "rule-label";
  searchesTitle.textContent = "Include keyword searches";
  const addSearch = document.createElement("button");
  addSearch.type = "button";
  addSearch.className = "quiet-button add-keyword-search";
  addSearch.dataset.action = "add-keyword-search";
  addSearch.textContent = "Add search";
  searchesHeader.append(searchesTitle, addSearch);
  searches.append(searchesHeader);
  const keywordRules = keywordRulesFor(channel);
  if (!keywordRules.length) searches.append(element("p", "keyword-search-empty", "No include searches. All uploads are eligible unless excluded below."));
  keywordRules.forEach((rule, index) => searches.append(renderKeywordRule(rule, index)));

  const exclusions = document.createElement("div");
  exclusions.className = "channel-exclusions";
  exclusions.append(ruleField("Exclude any of these keywords", "channel-excluded", formatTerms(channel.excludedKeywords)));
  const excludedFields = document.createElement("div");
  excludedFields.className = "excluded-fields";
  const exclusionLabel = element("span", "rule-label", "Check exclusions in:");
  excludedFields.append(exclusionLabel,
    keywordScopeCheckbox(excludedFieldsFor(channel), "title", "Title", "data-exclude-field"),
    keywordScopeCheckbox(excludedFieldsFor(channel), "description", "Description", "data-exclude-field"));
  exclusions.append(excludedFields);

  const tags = document.createElement("div");
  tags.className = "channel-tags-editor";
  tags.append(element("span", "rule-label", "Channel tags"));
  const chips = document.createElement("div");
  chips.className = "channel-tag-list";
  for (const [index, tag] of (Array.isArray(channel.tags) ? channel.tags : []).entries()) {
    const chip = element("span", "channel-tag-chip");
    chip.append(element("span", "", tag));
    const removeTag = element("button", "channel-tag-remove", "×");
    removeTag.type = "button";
    removeTag.dataset.action = "remove-channel-tag";
    removeTag.dataset.tagIndex = String(index);
    removeTag.setAttribute("aria-label", `Remove ${tag} tag`);
    chip.append(removeTag);
    chips.append(chip);
  }
  if (!chips.childElementCount) chips.append(element("span", "channel-tag-empty", "No tags yet"));
  tags.append(chips);
  const tagEntry = document.createElement("div");
  tagEntry.className = "channel-tag-entry";
  const tagInput = document.createElement("input");
  tagInput.type = "text";
  tagInput.dataset.channelTagInput = "true";
  tagInput.placeholder = "Type or choose an existing tag";
  tagInput.setAttribute("aria-label", `Add a tag to ${channel.title}`);
  const tagPicker = document.createElement("div");
  tagPicker.className = "channel-tag-picker";
  tagPicker.hidden = true;
  const reusableTags = getUsedTags().filter((tag) => !(channel.tags || []).some((saved) => saved.toLocaleLowerCase() === tag.toLocaleLowerCase()));
  if (reusableTags.length) {
    tagPicker.append(element("span", "channel-tag-picker-label", "Available tags"));
    const choices = document.createElement("div");
    choices.className = "channel-tag-choices";
    for (const tag of reusableTags) {
      const choice = element("button", "channel-tag-choice", tag);
      choice.type = "button";
      choice.dataset.action = "select-channel-tag";
      choice.dataset.tagValue = tag;
      choices.append(choice);
    }
    tagPicker.append(choices);
  } else {
    tagPicker.append(element("span", "channel-tag-picker-empty", "No reusable tags yet. Add a new tag below."));
  }
  const addTag = element("button", "quiet-button add-channel-tag", "Add tag");
  addTag.type = "button";
  addTag.dataset.action = "add-channel-tag";
  tagEntry.append(tagInput, addTag);
  tagInput.addEventListener("focus", () => { tagPicker.hidden = false; });
  tagInput.addEventListener("input", () => {
    const query = tagInput.value.trim().toLocaleLowerCase();
    for (const choice of tagPicker.querySelectorAll(".channel-tag-choice")) {
      choice.hidden = Boolean(query) && !choice.textContent.toLocaleLowerCase().includes(query);
    }
  });
  tagPicker.addEventListener("mousedown", (event) => event.preventDefault());
  tags.addEventListener("focusout", (event) => {
    if (!tags.contains(event.relatedTarget)) tagPicker.hidden = true;
  });
  tags.append(tagEntry, tagPicker);
  tags.append(element("p", "channel-tag-help", "Type a tag and press Enter. Suggestions include tags already used on other channels."));

  const types = document.createElement("div");
  types.className = "channel-types";
  types.append(typeCheckbox(channel, "includeVideos", "Videos"), typeCheckbox(channel, "includeShorts", "Shorts"));
  card.append(top, searches, exclusions, tags, types);
  return card;
}

function renderKeywordRule(rule, index) {
  const row = document.createElement("div");
  row.className = "keyword-rule";
  row.dataset.ruleIndex = String(index);
  const termsField = document.createElement("label");
  const label = element("span", "rule-label", `Search ${index + 1} · any keyword`);
  const input = document.createElement("textarea");
  input.dataset.keywordRuleTerms = "true";
  input.placeholder = "Separate multiple words with commas";
  input.value = formatTerms(rule.keywords);
  termsField.append(label, input);
  const controls = document.createElement("div");
  controls.className = "keyword-rule-controls";
  const fieldLabel = element("span", "rule-label", "Included in:");
  controls.append(fieldLabel,
    keywordScopeCheckbox(rule.fields || {}, "title", "Title", "data-rule-field"),
    keywordScopeCheckbox(rule.fields || {}, "description", "Description", "data-rule-field"));
  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "remove-channel remove-keyword-search";
  remove.dataset.action = "remove-keyword-search";
  remove.textContent = "Remove";
  row.append(termsField, controls, remove);
  return row;
}

function ruleField(label, rule, value) {
  const wrapper = document.createElement("label");
  const title = document.createElement("span");
  title.className = "rule-label";
  title.textContent = label;
  const input = document.createElement("textarea");
  input.dataset.rule = rule;
  input.placeholder = "Separate multiple words with commas";
  input.value = value;
  wrapper.append(title, input);
  return wrapper;
}

function typeCheckbox(channel, key, label) {
  const wrapper = document.createElement("label");
  wrapper.className = "check-row";
  const input = document.createElement("input");
  input.type = "checkbox";
  input.checked = channel[key] !== false;
  input.dataset.type = key;
  const text = document.createElement("span");
  text.textContent = label;
  wrapper.append(input, text);
  return wrapper;
}

function keywordScopeCheckbox(fields, key, label, dataAttribute = "data-rule-field") {
  const wrapper = document.createElement("label");
  wrapper.className = "check-row";
  const input = document.createElement("input");
  input.type = "checkbox";
  input.checked = fields[key] !== false;
  input.setAttribute(dataAttribute, key);
  const text = document.createElement("span");
  text.textContent = label;
  wrapper.append(input, text);
  return wrapper;
}

function applyChannelEdits() {
  for (const card of channelList.querySelectorAll(".channel-card")) {
    const channel = settings.channels.find((item) => item.id === card.dataset.channelId);
    if (!channel) continue;
    channel.keywordRules = [...card.querySelectorAll(".keyword-rule")].map((row) => ({
      keywords: parseTerms(row.querySelector("[data-keyword-rule-terms]").value),
      fields: {
        title: row.querySelector('[data-rule-field="title"]').checked,
        description: row.querySelector('[data-rule-field="description"]').checked
      }
    })).filter((rule) => rule.keywords.length > 0);
    channel.excludedKeywords = parseTerms(card.querySelector('[data-rule="channel-excluded"]').value);
    channel.excludedKeywordFields = {
      title: card.querySelector('[data-exclude-field="title"]').checked,
      description: card.querySelector('[data-exclude-field="description"]').checked
    };
    delete channel.keywords;
    delete channel.keywordFields;
    for (const checkbox of card.querySelectorAll("[data-type]")) channel[checkbox.dataset.type] = checkbox.checked;
  }
}

function commitChannelTag(card, input) {
  const channel = settings.channels.find((item) => item.id === card.dataset.channelId);
  const tag = input.value.trim().replace(/[,;]+$/, "").trim();
  if (!channel || !tag) return false;
  const tags = Array.isArray(channel.tags) ? channel.tags : [];
  if (tags.some((saved) => saved.toLocaleLowerCase() === tag.toLocaleLowerCase())) {
    input.value = "";
    return false;
  }
  channel.tags = [...tags, tag];
  return true;
}

function focusChannelTagInput(channelId) {
  channelList.querySelector(`.channel-card[data-channel-id="${CSS.escape(channelId)}"] [data-channel-tag-input]`)?.focus();
}

document.getElementById("save-settings").addEventListener("click", async () => {
  applyChannelEdits();
  await saveSettings();
});

apiKeyInput.addEventListener("input", scheduleSave);
daysInput.addEventListener("change", scheduleSave);
channelList.addEventListener("input", (event) => {
  if (event.target.matches("textarea")) {
    applyChannelEdits();
    scheduleSave();
  }
});
channelList.addEventListener("change", (event) => {
  if (event.target.matches("[data-channel-tag-input]")) {
    const card = event.target.closest(".channel-card");
    if (commitChannelTag(card, event.target)) {
      renderChannels();
      scheduleSave();
    }
    return;
  }
  if (event.target.matches("input[type=checkbox]")) {
    if (event.target.matches("[data-rule-field]")) {
      const row = event.target.closest(".keyword-rule");
      const hasAnyField = [...row.querySelectorAll("[data-rule-field]")].some((checkbox) => checkbox.checked);
      if (!hasAnyField) {
        event.target.checked = true;
        status.textContent = "Keep title or description enabled for each search.";
        return;
      }
    }
    applyChannelEdits();
    scheduleSave();
  }
});
channelList.addEventListener("keydown", (event) => {
  if (!event.target.matches("[data-channel-tag-input]") || !["Enter", ","].includes(event.key)) return;
  event.preventDefault();
  const card = event.target.closest(".channel-card");
  if (commitChannelTag(card, event.target)) {
    renderChannels();
    scheduleSave();
    focusChannelTagInput(card.dataset.channelId);
  }
});
channelList.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const card = button.closest(".channel-card");
  if (button.dataset.action === "add-channel-tag") {
    const input = card.querySelector("[data-channel-tag-input]");
    if (commitChannelTag(card, input)) {
      const channelId = card.dataset.channelId;
      renderChannels();
      await saveSettings();
      focusChannelTagInput(channelId);
    }
  } else if (button.dataset.action === "select-channel-tag") {
    const input = card.querySelector("[data-channel-tag-input]");
    input.value = button.dataset.tagValue;
    if (commitChannelTag(card, input)) {
      const channelId = card.dataset.channelId;
      renderChannels();
      await saveSettings();
      focusChannelTagInput(channelId);
    }
  } else if (button.dataset.action === "remove-channel-tag") {
    const channel = settings.channels.find((item) => item.id === card.dataset.channelId);
    channel.tags.splice(Number(button.dataset.tagIndex), 1);
    renderChannels();
    await saveSettings();
  } else if (button.dataset.action === "add-keyword-search") {
    applyChannelEdits();
    const channel = settings.channels.find((item) => item.id === card.dataset.channelId);
    channel.keywordRules ||= [];
    channel.keywordRules.push({ keywords: [], fields: { title: true, description: true } });
    renderChannels();
    await saveSettings();
    channelList.querySelector(`.channel-card[data-channel-id="${CSS.escape(channel.id)}"] .keyword-rule:last-child [data-keyword-rule-terms]`)?.focus();
  } else if (button.dataset.action === "remove-keyword-search") {
    button.closest(".keyword-rule").remove();
    applyChannelEdits();
    renderChannels();
    await saveSettings();
  } else if (button.dataset.action === "remove") {
    applyChannelEdits();
    settings.channels = settings.channels.filter((channel) => channel.id !== card.dataset.channelId);
    renderChannels();
    await saveSettings();
  }
});

document.getElementById("toggle-key").addEventListener("click", (event) => {
  const shown = apiKeyInput.type === "text";
  apiKeyInput.type = shown ? "password" : "text";
  event.currentTarget.textContent = shown ? "Show" : "Hide";
});

document.getElementById("export-settings").addEventListener("click", async () => {
  try {
    applyChannelEdits();
    await saveSettings(false);
    const exportData = {
      format: "channel-watcher-extension-settings",
      version: 3,
      exportedAt: new Date().toISOString(),
      settings: {
        daysBack: settings.daysBack,
        viewMode: settings.viewMode === "cards" ? "cards" : "list",
        selectedTags: [...(settings.selectedTags || [])],
        channels: settings.channels.map((channel) => ({
          id: channel.id,
          title: channel.title,
          uploadsPlaylistID: channel.uploadsPlaylistID,
          tags: [...(channel.tags || [])],
          keywordRules: keywordRulesFor(channel).map((rule) => ({
            keywords: [...(rule.keywords || [])],
            fields: { title: rule.fields?.title !== false, description: rule.fields?.description !== false }
          })),
          excludedKeywords: [...(channel.excludedKeywords || [])],
          excludedKeywordFields: {
            title: excludedFieldsFor(channel).title !== false,
            description: excludedFieldsFor(channel).description !== false
          },
          includeVideos: channel.includeVideos !== false,
          includeShorts: channel.includeShorts !== false
        }))
      }
    };
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `channel-watcher-settings-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    backupStatus.textContent = "Settings exported. Your API key was not included.";
  } catch (error) {
    backupStatus.textContent = error?.message || "Could not export settings.";
  }
});

const importFile = document.getElementById("import-file");
document.getElementById("import-settings").addEventListener("click", () => importFile.click());

function normalizeImportedSettings(data) {
  if (!data || data.format !== "channel-watcher-extension-settings" || ![1, 2, 3].includes(data.version)) {
    throw new Error("This file is not a supported Channel Watcher settings export.");
  }
  const imported = data.settings;
  if (!imported || !Array.isArray(imported.channels)) throw new Error("The settings file is missing its channel list.");

  const seen = new Set();
  const channels = imported.channels.map((channel, index) => {
    if (!channel || typeof channel !== "object" || typeof channel.id !== "string" || !channel.id.trim() ||
        typeof channel.title !== "string" || !channel.title.trim() ||
        typeof channel.uploadsPlaylistID !== "string" || !channel.uploadsPlaylistID.trim()) {
      throw new Error(`Channel ${index + 1} is missing its ID, name, or uploads playlist.`);
    }
    if (seen.has(channel.id)) throw new Error(`The settings file contains the channel “${channel.title}” more than once.`);
    seen.add(channel.id);
    for (const field of ["keywords", "excludedKeywords", "tags"]) {
      if (channel[field] !== undefined && (!Array.isArray(channel[field]) || channel[field].some((term) => typeof term !== "string"))) {
        throw new Error(`The ${field === "tags" ? "tags" : field === "keywords" ? "include" : "exclude"} for “${channel.title}” are invalid.`);
      }
    }
    if (channel.keywordFields !== undefined && (typeof channel.keywordFields !== "object" || channel.keywordFields === null ||
        (channel.keywordFields.title !== undefined && typeof channel.keywordFields.title !== "boolean") ||
        (channel.keywordFields.description !== undefined && typeof channel.keywordFields.description !== "boolean"))) {
      throw new Error(`The keyword fields for “${channel.title}” are invalid.`);
    }
    const legacyFields = {
      title: channel.keywordFields?.title !== false,
      description: channel.keywordFields?.description !== false
    };
    if (channel.keywordRules !== undefined && (!Array.isArray(channel.keywordRules) || channel.keywordRules.some((rule) =>
      !rule || typeof rule !== "object" || !Array.isArray(rule.keywords) || rule.keywords.some((term) => typeof term !== "string") ||
      (rule.fields !== undefined && (typeof rule.fields !== "object" || rule.fields === null ||
        (rule.fields.title !== undefined && typeof rule.fields.title !== "boolean") ||
        (rule.fields.description !== undefined && typeof rule.fields.description !== "boolean")))))) {
      throw new Error(`The keyword searches for “${channel.title}” are invalid.`);
    }
    if (channel.excludedKeywordFields !== undefined && (typeof channel.excludedKeywordFields !== "object" || channel.excludedKeywordFields === null ||
        (channel.excludedKeywordFields.title !== undefined && typeof channel.excludedKeywordFields.title !== "boolean") ||
        (channel.excludedKeywordFields.description !== undefined && typeof channel.excludedKeywordFields.description !== "boolean"))) {
      throw new Error(`The excluded keyword fields for “${channel.title}” are invalid.`);
    }
    const keywordRules = channel.keywordRules
      ? channel.keywordRules.map((rule) => ({
        keywords: rule.keywords.map((term) => term.trim()).filter(Boolean),
        fields: { title: rule.fields?.title !== false, description: rule.fields?.description !== false }
      })).filter((rule) => rule.keywords.length)
      : ((channel.keywords || []).some((term) => term.trim()) ? [{
        keywords: channel.keywords.map((term) => term.trim()).filter(Boolean),
        fields: legacyFields
      }] : []);
    if (keywordRules.some((rule) => !rule.fields.title && !rule.fields.description)) {
      throw new Error(`Enable title or description for each keyword search for “${channel.title}”.`);
    }
    return {
      id: channel.id.trim(),
      title: channel.title.trim(),
      uploadsPlaylistID: channel.uploadsPlaylistID.trim(),
      tags: [...new Map((channel.tags || []).map((tag) => tag.trim()).filter(Boolean).map((tag) => [tag.toLocaleLowerCase(), tag])).values()],
      keywordRules,
      excludedKeywords: (channel.excludedKeywords || []).map((term) => term.trim()).filter(Boolean),
      excludedKeywordFields: {
        title: (channel.excludedKeywordFields || legacyFields).title !== false,
        description: (channel.excludedKeywordFields || legacyFields).description !== false
      },
      includeVideos: channel.includeVideos !== false,
      includeShorts: channel.includeShorts !== false
    };
  });
  if (imported.selectedTags !== undefined && (!Array.isArray(imported.selectedTags) || imported.selectedTags.some((tag) => typeof tag !== "string"))) {
    throw new Error("The selected tag filters are invalid.");
  }
  const daysBack = Number(imported.daysBack);
  return {
    channels,
    selectedTags: (imported.selectedTags || []).map((tag) => tag.trim()).filter(Boolean),
    daysBack: Number.isFinite(daysBack) ? Math.min(365, Math.max(1, Math.round(daysBack))) : 7,
    viewMode: imported.viewMode === "cards" ? "cards" : "list"
  };
}

importFile.addEventListener("change", async () => {
  const file = importFile.files?.[0];
  if (!file) return;
  backupStatus.textContent = "";
  window.clearTimeout(saveTimer);
  try {
    const imported = normalizeImportedSettings(JSON.parse(await file.text()));
    const countLabel = `${imported.channels.length} channel${imported.channels.length === 1 ? "" : "s"}`;
    const confirmed = window.confirm(`Import ${countLabel} and replace the saved channels, filters, date window, and view choice? Your API key will stay unchanged.`);
    if (!confirmed) {
      backupStatus.textContent = "Import canceled. Your settings were not changed.";
      return;
    }
    applyChannelEdits();
    settings = { ...settings, ...imported, apiKey: apiKeyInput.value.trim() };
    daysInput.value = String(settings.daysBack);
    renderChannels();
    await browser.storage.local.set({ settings });
    backupStatus.textContent = `Imported ${countLabel}. Your API key was preserved.`;
    status.textContent = "Imported settings saved in this Firefox profile.";
  } catch (error) {
    backupStatus.textContent = error?.message || "Could not import settings.";
  } finally {
    importFile.value = "";
  }
});

document.querySelectorAll(".add-channel-row").forEach((form) => form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const input = form.querySelector("input");
  const addButton = form.querySelector("button");
  const formError = form.id === "add-channel-form" ? errorNode : document.getElementById("bottom-form-error");
  const value = input.value.trim();
  formError.hidden = true;
  if (!value) return;

  addButton.disabled = true;
  addButton.textContent = "Looking up…";
  try {
    await saveSettings(false);
    const channel = await browser.runtime.sendMessage({ type: "CHANNEL_WATCHER_RESOLVE_CHANNEL", input: value });
    if (settings.channels.some((saved) => saved.id === channel.id)) throw new Error("That channel is already in your list.");
    settings.channels.push(channel);
    input.value = "";
    renderChannels();
    await saveSettings();
  } catch (error) {
    formError.textContent = error?.message || "Could not add that channel.";
    formError.hidden = false;
  } finally {
    addButton.disabled = false;
    addButton.textContent = "Add channel";
  }
}));

loadSettings().catch((error) => {
  errorNode.textContent = error?.message || "Could not load extension settings.";
  errorNode.hidden = false;
});
