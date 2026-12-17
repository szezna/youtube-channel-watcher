(() => {
  const ROUTE = "/feed/channel-watcher";
  const GET_VIDEOS_MESSAGE = "CHANNEL_WATCHER_GET_VIDEOS";
  const PAGE_ID = "channel-watcher-page";
  const SIDEBAR_ID = "channel-watcher-guide-entry";
  const PAGE_HIDDEN_CLASS = "cw-youtube-page-hidden";
  let pageRoot = null;
  let loading = false;
  let extraDays = 0;
  let viewMode = "list";
  let latestMetadata = {};
  let videosByID = new Map();
  let availableTags = [];
  let selectedTags = [];
  let tagFilterLoaded = false;
  let observerScheduled = false;

  browser.runtime.onMessage.addListener((message) => {
    if (message?.type !== "CHANNEL_WATCHER_WATCH_LATER_COMPLETE") return undefined;
    const card = [...document.querySelectorAll(".cw-video-card")].find((item) => item.dataset.videoId === message.videoId);
    const button = card?.querySelector(".cw-watch-later");
    const status = card?.querySelector(".cw-watch-later-status");
    if (button) {
      button.disabled = Boolean(message.success);
      button.textContent = message.success ? "Added to Watch Later" : "Try again";
      button.classList.toggle("cw-saved", Boolean(message.success));
    }
    if (status) status.textContent = message.message || (message.success ? "Saved on YouTube" : "YouTube could not save this video");
    return undefined;
  });

  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };

  function getEntryTitle(entry) {
    return (entry?.querySelector("#title, yt-formatted-string.title, .title")?.textContent ||
      entry?.getAttribute("aria-label") || entry?.textContent || "").trim().toLowerCase();
  }

  function findYouSectionAnchor() {
    const entries = [...document.querySelectorAll("ytd-guide-entry-renderer")];
    const preferred = entries.find((entry) => {
      const link = entry.querySelector("a#endpoint");
      const href = link?.getAttribute("href") || "";
      const title = getEntryTitle(entry);
      return href.includes("/feed/history") || title === "history";
    });
    if (preferred) return preferred;

    return entries.find((entry) => ["your channel", "watch later", "playlists"].includes(getEntryTitle(entry))) ||
      entries.find((entry) => getEntryTitle(entry) === "you") || null;
  }

  function installSidebarLink() {
    if (document.getElementById(SIDEBAR_ID)) return;
    const reference = findYouSectionAnchor();
    if (!reference?.parentElement) return;

    const entry = element("div", "cw-guide-entry");
    entry.id = SIDEBAR_ID;
    const link = document.createElement("a");
    link.className = "cw-guide-endpoint";
    link.href = ROUTE;
    link.title = "Channel Watcher";
    link.setAttribute("aria-label", "Channel Watcher");
    const icon = element("span", "cw-guide-icon");
    icon.setAttribute("aria-hidden", "true");
    icon.innerHTML = `<svg viewBox="0 0 24 24"><path fill="currentColor" d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v13a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 18.5zm3 1v2h10v-2zm0 4v1.8h10v-1.8zm0 3.8v1.8h6v-1.8z"/></svg>`;
    const title = element("span", "cw-guide-title", "Channel Watcher");
    link.append(icon, title);
    entry.append(link);

    link.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      history.pushState({ channelWatcher: true }, "", ROUTE);
      showPage();
    }, true);

    reference.after(entry);
  }

  function getPageManager() {
    return document.querySelector("ytd-page-manager") || document.querySelector("#page-manager");
  }

  function showPage() {
    const manager = getPageManager();
    if (!manager) return;
    pageRoot = pageRoot || document.getElementById(PAGE_ID) || createPage();
    for (const child of [...manager.children]) {
      if (child !== pageRoot) child.classList.add(PAGE_HIDDEN_CLASS);
    }
    if (pageRoot.parentElement !== manager) manager.append(pageRoot);
    document.body.classList.add("cw-channel-watcher-active");
    document.getElementById(SIDEBAR_ID)?.classList.add("cw-sidebar-selected");
    if (!pageRoot.dataset.initialized) {
      renderShell();
      pageRoot.dataset.initialized = "true";
    }
    if (!pageRoot.dataset.loaded) loadVideos(0, false);
  }

  function restoreYouTube() {
    document.body.classList.remove("cw-channel-watcher-active");
    document.querySelectorAll(`.${PAGE_HIDDEN_CLASS}`).forEach((node) => node.classList.remove(PAGE_HIDDEN_CLASS));
    document.getElementById(PAGE_ID)?.remove();
    document.getElementById(SIDEBAR_ID)?.classList.remove("cw-sidebar-selected");
    pageRoot = null;
  }

  function syncRoute() {
    if (location.pathname === ROUTE) showPage();
    else restoreYouTube();
    installSidebarLink();
  }

  function createPage() {
    const root = element("main", "cw-page");
    root.id = PAGE_ID;
    root.setAttribute("aria-label", "Channel Watcher videos");
    return root;
  }

  function renderShell() {
    if (!pageRoot) return;
    pageRoot.replaceChildren();

    const header = element("header", "cw-header");
    const identity = element("div", "cw-identity");
    const mark = element("div", "cw-mark");
    mark.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v13a2.5 2.5 0 0 1-2.5 2.5h-11A2.5 2.5 0 0 1 4 18.5zm3 1v2h10v-2zm0 4v1.8h10v-1.8zm0 3.8v1.8h6v-1.8z"/></svg>`;
    const heading = element("div", "cw-heading");
    heading.append(element("h1", "", "Channel Watcher"));
    heading.append(element("p", "cw-subtitle", "New uploads from your watched channels"));
    identity.append(mark, heading);

    const refresh = element("button", "cw-refresh");
    refresh.type = "button";
    refresh.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M17.65 6.35A7.95 7.95 0 0 0 12 4a8 8 0 1 0 7.93 9h-2.02A6 6 0 1 1 12 6c1.66 0 3.14.69 4.22 1.78L13 11h7V4z"/></svg><span>Refresh</span>`;
    refresh.addEventListener("click", () => {
      extraDays = 0;
      videosByID.clear();
      loadVideos(0, false);
    });
    const actions = element("div", "cw-header-actions");
    const viewSwitcher = element("div", "cw-view-switcher");
    viewSwitcher.setAttribute("role", "group");
    viewSwitcher.setAttribute("aria-label", "Video layout");
    const listView = element("button", "cw-view-option");
    listView.type = "button";
    listView.title = "List view";
    listView.setAttribute("aria-label", "List view");
    listView.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h2v2H4zm4 0h12v2H8zM4 11h2v2H4zm4 0h12v2H8zM4 16h2v2H4zm4 0h12v2H8z" fill="currentColor"/></svg>`;
    listView.addEventListener("click", () => changeViewMode("list"));
    const cardsView = element("button", "cw-view-option");
    cardsView.type = "button";
    cardsView.title = "Card view";
    cardsView.setAttribute("aria-label", "Card view");
    cardsView.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 4h8v7H3zm10 0h8v7h-8zM3 13h8v7H3zm10 0h8v7h-8z" fill="currentColor"/></svg>`;
    cardsView.addEventListener("click", () => changeViewMode("cards"));
    viewSwitcher.append(listView, cardsView);
    const settings = element("button", "cw-settings", "Settings");
    settings.type = "button";
    settings.addEventListener("click", () => browser.runtime.sendMessage({ type: "CHANNEL_WATCHER_OPEN_OPTIONS" }));
    actions.append(viewSwitcher, settings, refresh);
    header.append(identity, actions);

    const summary = element("div", "cw-summary");
    summary.id = "cw-summary";
    const status = element("div", "cw-status");
    status.id = "cw-status";
    const tagFilter = element("div", "cw-tag-filter");
    tagFilter.id = "cw-tag-filter";
    const list = element("section", "cw-video-list");
    list.id = "cw-video-list";
    list.addEventListener("pointermove", (event) => {
      const card = event.target.closest(".cw-video-card");
      if (!card) return;
      const bounds = card.getBoundingClientRect();
      card.style.setProperty("--cw-pointer-x", `${event.clientX - bounds.left}px`);
      card.style.setProperty("--cw-pointer-y", `${event.clientY - bounds.top}px`);
    });
    const footer = element("footer", "cw-footer");
    footer.id = "cw-footer";

    tagFilter.addEventListener("click", async (event) => {
      const button = event.target.closest("[data-tag-filter], [data-clear-tag-filter]");
      if (!button) return;
      const tag = button.dataset.tagFilter;
      selectedTags = button.hasAttribute("data-clear-tag-filter") ? [] : selectedTags.includes(tag)
        ? selectedTags.filter((item) => item !== tag)
        : [...selectedTags, tag];
      renderTagFilter();
      renderVideos(false);
      try {
        selectedTags = await browser.runtime.sendMessage({ type: "CHANNEL_WATCHER_SET_TAG_FILTER", tags: selectedTags });
      } catch (_) {}
    });
    pageRoot.append(header, summary, tagFilter, status, list, footer);
    applyViewMode(viewMode);
    browser.runtime.sendMessage({ type: "CHANNEL_WATCHER_GET_VIEW_MODE" })
      .then((savedMode) => applyViewMode(savedMode))
      .catch(() => applyViewMode("list"));
  }

  function applyViewMode(mode) {
    viewMode = mode === "cards" ? "cards" : "list";
    if (!pageRoot) return;
    pageRoot.dataset.viewMode = viewMode;
    const listButton = pageRoot.querySelector('[aria-label="List view"]');
    const cardsButton = pageRoot.querySelector('[aria-label="Card view"]');
    listButton?.setAttribute("aria-pressed", String(viewMode === "list"));
    cardsButton?.setAttribute("aria-pressed", String(viewMode === "cards"));
  }

  async function changeViewMode(mode) {
    applyViewMode(mode);
    try {
      const savedMode = await browser.runtime.sendMessage({ type: "CHANNEL_WATCHER_SET_VIEW_MODE", viewMode: mode });
      applyViewMode(savedMode);
    } catch (_) {}
  }

  async function loadVideos(requestedExtraDays, append) {
    if (loading || !pageRoot) return;
    loading = true;
    extraDays = requestedExtraDays;
    const status = document.getElementById("cw-status");
    const refresh = pageRoot.querySelector(".cw-refresh");
    const loadMore = append ? pageRoot.querySelector(".cw-load-more") : null;
    if (refresh) refresh.disabled = true;
    if (loadMore) {
      loadMore.disabled = true;
      loadMore.classList.add("cw-loading");
      loadMore.textContent = "Loading older videos…";
      loadMore.setAttribute("aria-busy", "true");
    }
    if (status) {
      status.className = "cw-status cw-status-loading";
      status.textContent = append ? "Loading older uploads…" : "Checking your channels…";
    }

    try {
      const response = await browser.runtime.sendMessage({ type: GET_VIDEOS_MESSAGE, extraDays });
      for (const video of response.videos || []) videosByID.set(video.id, video);
      latestMetadata = response;
      availableTags = response.availableTags || [];
      if (!tagFilterLoaded) {
        try {
          selectedTags = await browser.runtime.sendMessage({ type: "CHANNEL_WATCHER_GET_TAG_FILTER" });
        } catch (_) { selectedTags = []; }
        tagFilterLoaded = true;
      }
      selectedTags = selectedTags.filter((tag) => availableTags.includes(tag));
      renderTagFilter();
      pageRoot.dataset.loaded = "true";
      renderVideos(append);
    } catch (error) {
      if (!append) videosByID.clear();
      renderError(error?.message || "Could not connect to Channel Watch.");
    } finally {
      loading = false;
      if (refresh) refresh.disabled = false;
      if (loadMore?.isConnected) {
        loadMore.disabled = false;
        loadMore.classList.remove("cw-loading");
        loadMore.textContent = "Load more · 7 days older";
        loadMore.removeAttribute("aria-busy");
      }
    }
  }

  function renderTagFilter() {
    const filter = document.getElementById("cw-tag-filter");
    if (!filter) return;
    filter.replaceChildren();
    filter.hidden = availableTags.length === 0;
    if (!availableTags.length) return;
    filter.append(element("span", "cw-tag-filter-label", "Filter by tag"));
    const chips = element("div", "cw-tag-filter-options");
    const allButton = element("button", "cw-tag-option", "All videos");
    allButton.type = "button";
    allButton.dataset.clearTagFilter = "true";
    allButton.setAttribute("aria-pressed", String(selectedTags.length === 0));
    chips.append(allButton);
    for (const tag of availableTags) {
      const button = element("button", "cw-tag-option", tag);
      button.type = "button";
      button.dataset.tagFilter = tag;
      button.setAttribute("aria-pressed", String(selectedTags.includes(tag)));
      chips.append(button);
    }
    filter.append(chips);
    if (selectedTags.length) filter.append(element("span", "cw-tag-filter-hint", "Matches channels with any selected tag"));
  }

  function renderVideos(append) {
    if (!pageRoot) return;
    const list = document.getElementById("cw-video-list");
    const status = document.getElementById("cw-status");
    const footer = document.getElementById("cw-footer");
    if (!list || !status || !footer) return;

    const allVideos = [...videosByID.values()].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
    const videos = selectedTags.length
      ? allVideos.filter((video) => (video.channelTags || []).some((tag) => selectedTags.includes(tag)))
      : allVideos;
    if (!append) list.replaceChildren();
    const existing = new Set([...list.querySelectorAll("[data-video-id]")].map((node) => node.dataset.videoId));
    const newVideos = videos.filter((video) => !existing.has(video.id));
    for (const video of newVideos) list.append(createVideoCard(video));

    status.className = "cw-status";
    status.textContent = `${videos.length} matching ${videos.length === 1 ? "video" : "videos"} · past ${latestMetadata.daysBack || 7} days${selectedTags.length ? ` · tags: ${selectedTags.join(", ")}` : ""}`;
    footer.replaceChildren();
    const loadMore = element("button", "cw-load-more", "Load more · 7 days older");
    loadMore.type = "button";
    loadMore.disabled = videos.length === 0 && loading;
    loadMore.addEventListener("click", () => loadVideos(extraDays + 7, true));
    footer.append(loadMore);

    if (!videos.length && !list.querySelector(".cw-empty")) {
      list.append(element("div", "cw-empty", selectedTags.length ? "No videos match the selected tags in this date range." : "No matching videos in this date range."));
    } else if (videos.length) {
      list.querySelector(".cw-empty")?.remove();
    }
  }

  function createVideoCard(video) {
    const card = element("article", "cw-video-card");
    card.dataset.videoId = video.id;
    if (video.isNewToday) card.classList.add("cw-new-today");

    const thumbnailLink = document.createElement("a");
    thumbnailLink.className = "cw-thumbnail-link";
    thumbnailLink.href = video.url;
    thumbnailLink.setAttribute("aria-label", `Open ${video.title} on YouTube`);
    const thumbnail = element("div", "cw-thumbnail");
    if (video.thumbnailURL) {
      const image = document.createElement("img");
      image.src = video.thumbnailURL;
      image.alt = "";
      image.loading = "lazy";
      thumbnail.append(image);
    } else {
      thumbnail.append(element("span", "cw-thumbnail-placeholder", "▶"));
    }
    if (video.isNewToday) thumbnail.append(element("span", "cw-new", "NEW"));
    if (video.durationSeconds != null) thumbnail.append(element("span", "cw-duration", formatDuration(video.durationSeconds)));
    thumbnailLink.append(thumbnail);

    const content = element("div", "cw-video-content");
    const titleLink = element("a", "cw-video-title", video.title || "Untitled video");
    titleLink.href = video.url;
    const channel = element("div", "cw-channel-name");
    if (video.channelIconURL) {
      const channelIcon = document.createElement("img");
      channelIcon.className = "cw-channel-icon";
      channelIcon.src = video.channelIconURL;
      channelIcon.alt = "";
      channelIcon.loading = "lazy";
      channelIcon.onerror = () => channelIcon.remove();
      channel.append(channelIcon);
    }
    channel.append(element("span", "cw-channel-title", video.channelTitle || "Unknown channel"));

    const channelTags = (video.channelTags || []).filter((tag) => typeof tag === "string" && tag.trim());
    const tags = element("div", "cw-video-tags");
    for (const tag of channelTags) tags.append(element("span", "cw-video-tag", tag));

    const metadata = element("div", "cw-video-metadata");
    metadata.append(metadataItem("clock", video.uploadAge || "", "Uploaded"));
    metadata.append(metadataItem("eye", formatViews(video.viewCount), "Views"));
    metadata.append(metadataItem("play", formatDuration(video.durationSeconds), "Length"));

    const description = element("p", "cw-description", video.description || "No description.");
    const cardActions = element("div", "cw-card-actions");
    const saveButton = element("button", "cw-watch-later", "Watch later");
    saveButton.type = "button";
    saveButton.setAttribute("aria-label", `Add ${video.title} to YouTube Watch Later`);
    const saveStatus = element("span", "cw-watch-later-status");
    saveStatus.setAttribute("role", "status");
    saveButton.addEventListener("click", async () => {
      saveButton.disabled = true;
      saveButton.textContent = "Saving…";
      saveStatus.textContent = "Using YouTube’s save menu…";
      try {
        await browser.runtime.sendMessage({ type: "CHANNEL_WATCHER_START_WATCH_LATER", videoId: video.id });
      } catch (error) {
        saveButton.disabled = false;
        saveButton.textContent = "Watch later";
        saveStatus.textContent = error?.message || "Could not open YouTube’s save menu";
      }
    });
    cardActions.append(saveButton, saveStatus);
    content.append(titleLink, channel);
    if (channelTags.length) content.append(tags);
    content.append(metadata, description, cardActions);
    card.append(thumbnailLink, content);
    return card;
  }

  function metadataItem(iconName, text, label) {
    const item = element("span", "cw-meta-item");
    const icons = {
      clock: `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20m0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16m1-13h-2v6l5 3 1-1.7-4-2.3z"/></svg>`,
      eye: `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 5c-5 0-9.3 3.1-11 7 1.7 3.9 6 7 11 7s9.3-3.1 11-7c-1.7-3.9-6-7-11-7m0 12a5 5 0 1 1 0-10 5 5 0 0 1 0 10m0-2a3 3 0 1 0 0-6 3 3 0 0 0 0 6"/></svg>`,
      play: `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M8 5v14l11-7z"/></svg>`
    };
    item.innerHTML = icons[iconName] || "";
    if (text) item.append(element("span", "", text));
    item.title = `${label}: ${text || "Unavailable"}`;
    return item;
  }

  function renderError(message) {
    const status = document.getElementById("cw-status");
    const list = document.getElementById("cw-video-list");
    const footer = document.getElementById("cw-footer");
    if (!status || !list || !footer) return;
    status.className = "cw-status cw-status-error";
    status.textContent = message;
    list.replaceChildren();
    const hint = element("div", "cw-setup-hint");
    hint.append(element("p", "", "Manage your API key and watched channels in the extension settings."));
    const openSettings = element("button", "cw-settings", "Open settings");
    openSettings.type = "button";
    openSettings.addEventListener("click", () => browser.runtime.sendMessage({ type: "CHANNEL_WATCHER_OPEN_OPTIONS" }));
    hint.append(openSettings);
    list.append(hint);
    footer.replaceChildren();
  }

  function formatDuration(seconds) {
    if (seconds == null || !Number.isFinite(Number(seconds))) return "";
    const total = Math.floor(Number(seconds));
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const remainder = total % 60;
    return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}` : `${minutes}:${String(remainder).padStart(2, "0")}`;
  }

  function formatViews(value) {
    if (value == null || !Number.isFinite(Number(value))) return "";
    return new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(Number(value));
  }

  function observeYouTube() {
    installSidebarLink();
    if (!document.body || observeYouTube.observer) return;
    observeYouTube.observer = new MutationObserver(() => {
      if (observerScheduled) return;
      observerScheduled = true;
      requestAnimationFrame(() => {
        observerScheduled = false;
        installSidebarLink();
        if (location.pathname === ROUTE && !document.getElementById(PAGE_ID)) showPage();
      });
    });
    observeYouTube.observer.observe(document.body, { childList: true, subtree: true });
  }

  function getControlLabel(node) {
    return [node.getAttribute("aria-label"), node.getAttribute("title"), node.textContent]
      .filter(Boolean).join(" ").replace(/\s+/g, " ").trim().toLocaleLowerCase();
  }

  function queryAllDeep(selector, root = document) {
    const matches = [...root.querySelectorAll(selector)];
    for (const host of root.querySelectorAll("*")) {
      if (host.shadowRoot) matches.push(...queryAllDeep(selector, host.shadowRoot));
    }
    return matches;
  }

  function isVisible(node) {
    const rect = node.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && getComputedStyle(node).visibility !== "hidden";
  }

  function findSaveControl() {
    const buttons = queryAllDeep("button, [role='button']");
    const matchesSave = (node) => {
      const label = getControlLabel(node);
      return isVisible(node) && (label.includes("save to playlist") || label === "save" || label.startsWith("save video"));
    };
    return buttons.find(matchesSave) || queryAllDeep("ytd-button-renderer, yt-button-view-model, yt-button-shape, yt-icon-button").find(matchesSave);
  }

  function findMoreActionsControl() {
    const controls = queryAllDeep("button, [role='button'], yt-button-view-model, yt-icon-button");
    return controls.find((node) => {
      const label = getControlLabel(node);
      return isVisible(node) && (label.includes("more actions") || label === "more");
    });
  }

  async function revealSaveControl() {
    const more = findMoreActionsControl();
    if (!more) return null;
    (more.matches("button, [role='button']") ? more : queryAllDeep("button, [role='button']", more)[0] || more).click();
    const deadline = Date.now() + 6_000;
    let save;
    while (Date.now() < deadline && !save) {
      save = queryAllDeep("[role='menuitem'], ytd-menu-service-item-renderer, tp-yt-paper-item, button, [role='button']")
        .find((node) => isVisible(node) && /^(save|save to playlist)$/.test(getControlLabel(node)));
      if (!save) await new Promise((resolve) => setTimeout(resolve, 250));
    }
    return save;
  }

  function findWatchLaterOption() {
    const selectors = [
      "ytd-playlist-add-to-option-renderer",
      "[role='menuitemcheckbox']",
      "[role='checkbox']",
      "tp-yt-paper-checkbox",
      "yt-list-item-view-model",
      "button",
      "yt-button-view-model"
    ].join(",");
    return queryAllDeep(selectors).find((node) => {
      if (!isVisible(node)) return false;
      const label = getControlLabel(node);
      return node.data?.playlistId === "WL" || label === "watch later" || label.startsWith("watch later ");
    });
  }

  async function saveFromYouTubeControls(requestId) {
    const deadline = Date.now() + 24_000;
    let saveControl;
    while (Date.now() < deadline && !saveControl) {
      saveControl = findSaveControl();
      if (!saveControl) await new Promise((resolve) => setTimeout(resolve, 400));
    }
    if (!saveControl) saveControl = await revealSaveControl();
    if (!saveControl) {
      browser.runtime.sendMessage({ type: "CHANNEL_WATCHER_WATCH_LATER_RESULT", requestId, success: false,
        message: "YouTube’s Save button wasn’t available. Check that you’re signed in and try again." });
      return;
    }

    const button = saveControl.matches("button, [role='button']") ? saveControl :
      queryAllDeep("button, [role='button']", saveControl)[0] || saveControl;
    button.click();
    const menuDeadline = Date.now() + 8_000;
    let option;
    while (Date.now() < menuDeadline && !option) {
      option = findWatchLaterOption();
      if (!option) await new Promise((resolve) => setTimeout(resolve, 250));
    }
    if (!option) {
      browser.runtime.sendMessage({ type: "CHANNEL_WATCHER_WATCH_LATER_RESULT", requestId, success: false,
        message: "YouTube’s save menu did not show Watch Later. Try again on YouTube." });
      return;
    }

    const checked = option.getAttribute("aria-checked") === "true" ||
      queryAllDeep("[aria-checked='true'], input:checked, tp-yt-paper-checkbox[checked]", option).length > 0;
    if (!checked) {
      const checkbox = queryAllDeep("button, [role='checkbox'], tp-yt-paper-checkbox", option)[0] || option;
      checkbox.click();
    }
    await new Promise((resolve) => setTimeout(resolve, 900));
    browser.runtime.sendMessage({ type: "CHANNEL_WATCHER_WATCH_LATER_RESULT", requestId, success: true,
      message: checked ? "Already in Watch Later" : "Saved on YouTube" });
  }

  function handleWatchLaterRequest() {
    const params = new URLSearchParams(location.search);
    const requestId = params.get("cwWatchLaterRequest");
    if (!requestId) return;
    params.delete("cwWatchLaterRequest");
    const query = params.toString();
    history.replaceState(history.state, "", `${location.pathname}${query ? `?${query}` : ""}${location.hash}`);
    saveFromYouTubeControls(requestId).catch(() => {
      browser.runtime.sendMessage({ type: "CHANNEL_WATCHER_WATCH_LATER_RESULT", requestId, success: false,
        message: "YouTube’s save menu could not be opened." });
    });
  }

  window.addEventListener("popstate", syncRoute);
  window.addEventListener("yt-navigate-finish", syncRoute);
  window.addEventListener("yt-page-data-updated", syncRoute);
  observeYouTube();
  syncRoute();
  handleWatchLaterRequest();
})();
