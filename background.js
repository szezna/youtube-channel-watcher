const API_ROOT = "https://www.googleapis.com/youtube/v3/";
const DEFAULT_SETTINGS = { apiKey: "", daysBack: 7, channels: [], viewMode: "list", selectedTags: [] };
const pendingWatchLater = new Map();

browser.runtime.onMessage.addListener((message, sender) => {
  if (message?.type === "CHANNEL_WATCHER_GET_VIDEOS") return getVideos(message.extraDays);
  if (message?.type === "CHANNEL_WATCHER_GET_VIEW_MODE") return getViewMode();
  if (message?.type === "CHANNEL_WATCHER_SET_VIEW_MODE") return setViewMode(message.viewMode);
  if (message?.type === "CHANNEL_WATCHER_GET_TAG_FILTER") return getTagFilter();
  if (message?.type === "CHANNEL_WATCHER_SET_TAG_FILTER") return setTagFilter(message.tags);
  if (message?.type === "CHANNEL_WATCHER_RESOLVE_CHANNEL") return resolveChannel(message.input);
  if (message?.type === "CHANNEL_WATCHER_OPEN_OPTIONS") return browser.runtime.openOptionsPage();
  if (message?.type === "CHANNEL_WATCHER_START_WATCH_LATER") return startWatchLater(message, sender);
  if (message?.type === "CHANNEL_WATCHER_WATCH_LATER_RESULT") return finishWatchLater(message, sender);
  return undefined;
});

browser.tabs.onRemoved.addListener((tabId) => {
  for (const [requestId, pending] of pendingWatchLater) {
    if (pending.tabId === tabId) {
      finishWatchLater({ requestId, success: false, message: "The YouTube save tab closed before the save was confirmed." }, { tab: { id: tabId } });
      break;
    }
  }
});

async function startWatchLater(message, sender) {
  if (!sender.tab?.id) throw new Error("Open Channel Watcher in a YouTube tab and try again.");
  const videoId = String(message.videoId || "");
  if (!/^[\w-]{11}$/.test(videoId)) throw new Error("This video has an invalid YouTube ID.");
  const requestId = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const destination = new URL(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`);
  destination.searchParams.set("cwWatchLaterRequest", requestId);
  const tab = await browser.tabs.create({ url: "about:blank", active: false });
  const timeout = setTimeout(() => finishWatchLater({ requestId, success: false, message: "YouTube did not finish the save action. Try again." }, { tab: { id: tab.id } }), 45_000);
  pendingWatchLater.set(requestId, { sourceTabId: sender.tab.id, tabId: tab.id, videoId, timeout });
  await browser.tabs.update(tab.id, { url: destination.href });
  return { requestId };
}

async function finishWatchLater(message, sender) {
  const pending = pendingWatchLater.get(message.requestId);
  if (!pending || sender.tab?.id !== pending.tabId) return;
  pendingWatchLater.delete(message.requestId);
  clearTimeout(pending.timeout);
  try {
    await browser.tabs.sendMessage(pending.sourceTabId, {
      type: "CHANNEL_WATCHER_WATCH_LATER_COMPLETE",
      videoId: pending.videoId,
      success: Boolean(message.success),
      message: String(message.message || "")
    });
  } catch (_) {}
  try { await browser.tabs.remove(pending.tabId); } catch (_) {}
}

async function getSettings() {
  const saved = await browser.storage.local.get("settings");
  return { ...DEFAULT_SETTINGS, ...(saved.settings || {}) };
}

async function getViewMode() {
  const settings = await getSettings();
  return settings.viewMode === "cards" ? "cards" : "list";
}

async function setViewMode(viewMode) {
  const settings = await getSettings();
  settings.viewMode = viewMode === "cards" ? "cards" : "list";
  await browser.storage.local.set({ settings });
  return settings.viewMode;
}

async function getTagFilter() {
  const settings = await getSettings();
  return Array.isArray(settings.selectedTags) ? settings.selectedTags : [];
}

async function setTagFilter(tags) {
  const settings = await getSettings();
  settings.selectedTags = [...new Set((Array.isArray(tags) ? tags : []).filter((tag) => typeof tag === "string" && tag.trim()).map((tag) => tag.trim()))];
  await browser.storage.local.set({ settings });
  return settings.selectedTags;
}

async function apiRequest(path, parameters, apiKey) {
  const query = new URLSearchParams({ ...parameters, key: apiKey });
  const response = await fetch(`${API_ROOT}${path}?${query}`);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body?.error?.message || `YouTube API request failed (HTTP ${response.status}).`);
  return body;
}

function channelQuery(input) {
  const value = input.trim();
  if (!value) throw new Error("Enter a YouTube channel ID, handle, or URL.");

  const id = value.match(/(?:youtube\.com\/channel\/)?(UC[A-Za-z0-9_-]{22})/);
  if (id) return { id: id[1] };

  const user = value.match(/youtube\.com\/user\/([^/?#]+)/i);
  if (user) return { forUsername: user[1] };

  const handle = value.match(/(?:youtube\.com\/)?@([^/?#]+)/i);
  if (handle) return { forHandle: handle[1] };

  return { forHandle: value.replace(/^@/, "") };
}

async function resolveChannel(input) {
  const settings = await getSettings();
  if (!settings.apiKey.trim()) throw new Error("Add your YouTube Data API key in extension settings first.");
  const query = channelQuery(String(input || ""));
  const response = await apiRequest("channels", {
    part: "snippet,contentDetails",
    maxResults: "1",
    ...query
  }, settings.apiKey.trim());
  const item = response.items?.[0];
  const uploadsPlaylistID = item?.contentDetails?.relatedPlaylists?.uploads;
  if (!item || !uploadsPlaylistID) throw new Error("Could not find that channel. Check the ID, handle, or URL.");
  return {
    id: item.id,
    title: item.snippet?.title || "YouTube channel",
    channelIconURL: channelThumbnail(item.snippet?.thumbnails),
    uploadsPlaylistID,
    keywordRules: [],
    excludedKeywords: [],
    excludedKeywordFields: { title: true, description: true },
    includeVideos: true,
    includeShorts: true
  };
}

function channelThumbnail(thumbnails) {
  return thumbnails?.high?.url || thumbnails?.medium?.url || thumbnails?.default?.url || null;
}

async function ensureChannelIcons(channels, apiKey) {
  const missing = channels.filter((channel) => !channel.channelIconURL);
  let changed = false;
  for (let start = 0; start < missing.length; start += 50) {
    try {
      const response = await apiRequest("channels", {
        part: "snippet",
        id: missing.slice(start, start + 50).map((channel) => channel.id).join(",")
      }, apiKey);
      const icons = new Map((response.items || []).map((item) => [item.id, channelThumbnail(item.snippet?.thumbnails)]));
      for (const channel of missing.slice(start, start + 50)) {
        const iconURL = icons.get(channel.id);
        if (iconURL) {
          channel.channelIconURL = iconURL;
          changed = true;
        }
      }
    } catch (error) {
      console.warn("Channel Watcher could not load channel icons:", error);
      break;
    }
  }
  if (changed) await browser.storage.local.set({ settings: { ...await getSettings(), channels } });
}

function parseDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

function parseDuration(value) {
  const match = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/.exec(value || "");
  if (!match) return null;
  return Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0);
}

function videoMatches(channel, video) {
  const legacyFields = channel.keywordFields || {};
  const allText = { title: (video.title || "").toLocaleLowerCase(), description: (video.description || "").toLocaleLowerCase() };
  const containsAny = (terms, fields) => {
    const searchableText = [
      fields.title === false ? "" : allText.title,
      fields.description === false ? "" : allText.description
    ].join("\n");
    return terms.some((term) => searchableText.includes(term));
  };

  const rules = Array.isArray(channel.keywordRules)
    ? channel.keywordRules
    : ((channel.keywords || []).length ? [{ keywords: channel.keywords, fields: legacyFields }] : []);
  const activeRules = rules.map((rule) => ({
    terms: (rule.keywords || []).map((term) => term.trim().toLocaleLowerCase()).filter(Boolean),
    fields: rule.fields || { title: true, description: true }
  })).filter((rule) => rule.terms.length > 0);

  const excluded = (channel.excludedKeywords || []).map((term) => term.trim().toLocaleLowerCase()).filter(Boolean);
  const excludedFields = channel.excludedKeywordFields || legacyFields;
  if (containsAny(excluded, excludedFields)) return false;
  if (!activeRules.length) return true;
  return activeRules.some((rule) => containsAny(rule.terms, rule.fields));
}

function ageText(publishedAt, now) {
  const hoursTotal = Math.max(0, Math.floor((now.getTime() - publishedAt.getTime()) / 3_600_000));
  const days = Math.floor(hoursTotal / 24);
  const hours = hoursTotal % 24;
  const parts = [];
  if (days) parts.push(`${days} ${days === 1 ? "day" : "days"}`);
  if (hours) parts.push(`${hours} ${hours === 1 ? "hour" : "hours"}`);
  return parts.length ? `${parts.join(", ")} ago` : "Less than an hour ago";
}

async function listChannelUploads(channel, from, through, apiKey) {
  const uploads = [];
  let pageToken;
  while (true) {
    const query = { part: "snippet,contentDetails", playlistId: channel.uploadsPlaylistID, maxResults: "50" };
    if (pageToken) query.pageToken = pageToken;
    const page = await apiRequest("playlistItems", query, apiKey);
    let reachedCutoff = false;
    for (const item of page.items || []) {
      const snippet = item.snippet || {};
      const publishedAt = parseDate(snippet.publishedAt);
      if (!publishedAt) continue;
      if (publishedAt < from) { reachedCutoff = true; continue; }
      if (publishedAt > through) continue;
      const id = item.contentDetails?.videoId || snippet.resourceId?.videoId;
      if (!id) continue;
      const thumbnail = snippet.thumbnails?.high?.url || snippet.thumbnails?.medium?.url || snippet.thumbnails?.default?.url;
      uploads.push({
        id,
        title: snippet.title || "Untitled video",
        channelTitle: snippet.channelTitle || channel.title,
        channelIconURL: channel.channelIconURL || null,
        channelTags: Array.isArray(channel.tags) ? [...channel.tags] : [],
        channelID: channel.id,
        publishedAt: publishedAt.toISOString(),
        thumbnailURL: thumbnail || null,
        url: `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`,
        description: "",
        viewCount: null,
        durationSeconds: null
      });
    }
    if (reachedCutoff || !page.nextPageToken) break;
    pageToken = page.nextPageToken;
  }
  return uploads;
}

async function attachDetails(videos, apiKey) {
  for (let start = 0; start < videos.length; start += 50) {
    const group = videos.slice(start, start + 50);
    const response = await apiRequest("videos", {
      part: "snippet,contentDetails,statistics",
      id: group.map((video) => video.id).join(",")
    }, apiKey);
    const details = new Map((response.items || []).map((item) => [item.id, item]));
    for (const video of group) {
      const item = details.get(video.id);
      if (!item) continue;
      video.description = item.snippet?.description || "";
      const count = item.statistics?.viewCount;
      video.viewCount = count == null ? null : Number(count);
      video.durationSeconds = parseDuration(item.contentDetails?.duration);
    }
  }
}

async function getVideos(extraDays = 0) {
  const settings = await getSettings();
  if (!settings.apiKey.trim()) throw new Error("Add your YouTube Data API key in extension settings to get started.");
  if (!settings.channels.length) throw new Error("Add at least one channel in Channel Watcher settings to get started.");

  const addedDays = Math.min(3650, Math.max(0, Number(extraDays) || 0));
  const daysBack = Math.min(365, Math.max(1, Number(settings.daysBack) || 7));
  const now = new Date();
  const cutoff = new Date(now.getTime() - (daysBack + addedDays) * 86_400_000);
  const videos = [];
  await ensureChannelIcons(settings.channels, settings.apiKey.trim());
  for (const channel of settings.channels) videos.push(...await listChannelUploads(channel, cutoff, now, settings.apiKey.trim()));

  const unique = [...new Map(videos.map((video) => [video.id, video])).values()];
  await attachDetails(unique, settings.apiKey.trim());
  const filtered = unique.filter((video) => {
    const channel = settings.channels.find((item) => item.id === video.channelID);
    if (!channel || !videoMatches(channel, video)) return false;
    const isShort = video.durationSeconds != null && video.durationSeconds <= 180;
    return isShort ? channel.includeShorts !== false : channel.includeVideos !== false;
  });
  filtered.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  for (const video of filtered) {
    const published = new Date(video.publishedAt);
    video.uploadAge = ageText(published, now);
    video.isNewToday = published.toDateString() === now.toDateString();
  }
  const tagMap = new Map();
  for (const channel of settings.channels) {
    for (const tag of Array.isArray(channel.tags) ? channel.tags : []) {
      const clean = typeof tag === "string" ? tag.trim() : "";
      if (clean && !tagMap.has(clean.toLocaleLowerCase())) tagMap.set(clean.toLocaleLowerCase(), clean);
    }
  }
  const availableTags = [...tagMap.values()].sort((a, b) => a.localeCompare(b));
  return { videos: filtered, daysBack: daysBack + addedDays, channelCount: settings.channels.length, total: filtered.length, availableTags };
}
