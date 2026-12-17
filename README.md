# Channel Watcher Firefox extension

Channel Watcher is self-contained. It adds a **Channel Watcher** destination under YouTube’s **You** sidebar section and manages its own API key, channel list, filters, and date window in Firefox. It does not need the macOS Channel Watch app or a native messaging host.

## Install for local development

1. In Firefox, open `about:debugging#/runtime/this-firefox`.
2. Choose **Load Temporary Add-on…** and select this folder’s `manifest.json`.
3. Open the extension’s settings from `about:addons`, or click **Channel Watcher** in YouTube and choose **Settings**.
4. Enter a YouTube Data API v3 key and add channels by channel URL, `@handle`, or channel ID. Reload YouTube.

The temporary add-on is removed when Firefox restarts. Load it again through `about:debugging` after a restart. No installer script or Firefox restart for native host registration is needed.

## Settings and use

- Add multiple include keyword searches per channel, each checked against the title, description, or both. Searches are independent: any matching search includes the video, unless an excluded keyword matches its selected fields.
- Choose whether to include regular videos, Shorts, or both for each channel.
- Assign multiple tags to each channel. Reuse tags already assigned elsewhere from the suggestions in settings. The video overview shows all uploads by default; selecting one or more tag filters shows videos from channels with any selected tag.
- Set a default date window from 1 to 365 days. **Load more · 7 days older** adds the next seven days.
- Switch between the horizontal list and thumbnail card grid using the view controls at the top right. The choice is saved in this Firefox profile.
- Export or import a JSON backup of your channels, tags, multiple keyword searches and their fields, excluded keywords and their fields, video/Shorts options, date window, and view choice from extension settings. Older backups with one shared keyword group are imported as a single search. The API key is excluded from backups and preserved when importing.
- The video list includes upload age, view count, length, description, and a **NEW** badge for uploads from today. Selecting a video opens its YouTube watch page.
- **Watch later** opens the matching video in a background tab and uses YouTube’s own Save menu. You must be signed in to YouTube in Firefox. YouTube’s public Data API does not support writing to the built-in Watch Later playlist, so this action follows the site UI and may need updates if YouTube changes that UI.

The API key is saved in Firefox extension storage for this Firefox profile and sent to YouTube Data API requests. It is not embedded in the extension files. Shorts are estimated from video length (180 seconds or less), since the API does not provide a Shorts flag.
