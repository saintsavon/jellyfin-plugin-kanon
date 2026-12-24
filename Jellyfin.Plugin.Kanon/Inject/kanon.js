(function() {
    'use strict';
    const classes = ['Manga Canon', 'Anime Canon', 'Mixed Canon/Filler', 'Filler'];

    function planArc(queue, currentId, includeMixed) {
        const start = queue.findIndex(item => item.PlaylistItemId === currentId);
        const first = queue[start];
        if (!first || !first.SeriesId || !(first.ParentIndexNumber > 0) || !(first.IndexNumber > 0)) return null;

        const ids = new Set();
        const removeIds = [];
        let currentIsFiller = false;
        for (let i = start; i < queue.length; i++) {
            const item = queue[i];
            const id = item.PlaylistItemId;
            const tags = (item.Tags || []).filter(tag => classes.includes(tag));
            if (!id || ids.has(id) || tags.length !== 1 || item.Type !== 'Episode'
                || item.SeriesId !== first.SeriesId || item.ParentIndexNumber !== first.ParentIndexNumber
                || item.IndexNumber !== first.IndexNumber + (i - start)
                || (item.IndexNumberEnd && item.IndexNumberEnd !== item.IndexNumber)) return null;

            ids.add(id);
            const filler = tags[0] === 'Filler' || (includeMixed && tags[0] === 'Mixed Canon/Filler');
            if (i === start) {
                currentIsFiller = filler;
            } else if (filler) {
                removeIds.push(id);
            } else {
                const count = removeIds.length + Number(currentIsFiller);
                return count ? {
                    count, currentIsFiller, removeIds, nextId: queue[start + 1].PlaylistItemId,
                    targetId: id, targetNumber: item.IndexNumber
                } : null;
            }
        }
        return null;
    }

    function catalogTag(item, series, shows) {
        if (!series || series.Type !== 'Series' || item.SeriesId !== series.Id || item.Type !== 'Episode'
            || !(item.ParentIndexNumber > 0) || !(item.IndexNumber > 0) || getMatchingTag(item.Tags)
            || (item.IndexNumberEnd && item.IndexNumberEnd !== item.IndexNumber)) return null;
        const providers = series.ProviderIds || {};
        const matches = shows.filter(show => {
            const keys = Object.keys(show.ids).filter(key => providers[key]);
            return keys.length && keys.every(key => String(providers[key]) === show.ids[key]);
        });
        if (matches.length !== 1) return null;
        const entry = matches[0].episodes[item.IndexNumber];
        if (!entry || !item.PremiereDate || item.PremiereDate.slice(0, 10) !== entry[0]) return null;
        return classes.includes(entry[1]) ? entry[1] : null;
    }

    if (typeof window === 'undefined') {
        module.exports = { planArc, catalogTag };
        return;
    }

    let lastProcessedItemId = null;
    let mutationTimeout = null;
    const MUTATION_DEBOUNCE_MS = 50;
    const cfg = window.KanonVariables || {};

    // --- Helper Functions ---
    function getItemIdFromUrl() {
        const hash = window.location.hash;
        const match = hash.match(/#\/details\?id=([a-fA-F0-9]+)/);
        return match ? match[1] : null;
    }

    function getMatchingTag(tags) {
        if (!tags || tags.length === 0) return null;
        return tags.find(tag => classes.includes(tag)) || null;
    }

    function injectBadge(targetElement, tag) {
        const tagClass = tag
            .toLowerCase()
            .replace(/[\s/]+/g, '-')
            .trim();
        const badge = document.createElement('div');
        badge.className = `mediaInfoItem anime-tag-badge ${tagClass}`;
        // Optional color class
        if (cfg.KANON_ENABLE_BADGE_COLORS === true) {
            badge.classList.add('colored');
        }
        badge.textContent = tag;
            
        if (targetElement) {
            targetElement.appendChild(badge);
            console.log('[ KANON ]: Appended badge...');
        } else {
            console.log('[ KANON ]: Failed to target element for injection...');
        }
    }
    
    // --- API & Processors ---

    async function fetchItemData(itemId) {
        if (!window.ApiClient) {
            console.warn('[ KANON ]: ApiClient not ready yet.');
            return null;
        }
        const userId = ApiClient.getCurrentUserId();
        // ApiClient.getUrl adds the server's base URL (e.g. /jellyfin); a bare path breaks behind a reverse proxy.
        const url = ApiClient.getUrl(`Users/${userId}/Items/${itemId}`);
        try {
            return await ApiClient.getJSON(url);
        } catch (error) { return null; }
    }

    // Only enrich copies from this viewer's API. Never persist inferred tags.
    async function withCatalog(items, seriesId) {
        if (!cfg.KANON_CATALOG || !seriesId || !items.some(item =>
            item.SeriesId === seriesId && !getMatchingTag(item.Tags))) return items;
        const series = await fetchItemData(seriesId);
        return items.map(item => {
            const tag = catalogTag(item, series, cfg.KANON_CATALOG);
            return tag ? { ...item, Tags: [...(item.Tags || []), tag] } : item;
        });
    }

    // Logic for when the URL ID is a SEASON (or Series)
    async function processSeasonView(seasonId, seriesId) {
        
        const episodeElements = document.querySelectorAll('.listItem[data-type="Episode"]');
        if (episodeElements.length === 0) return; // DOM not ready yet, observer will retry

        console.log('[ KANON ]: Type is Season/Series. Processing list...');
        lastProcessedItemId = seasonId;
        
        const userId = ApiClient.getCurrentUserId();
        const url = ApiClient.getUrl(`Shows/${seriesId}/Episodes`, { seasonId: seasonId, userId: userId, Fields: 'Tags' });
        
        try {
            const response = await ApiClient.getJSON(url);
            const episodes = await withCatalog(response.Items || [], seriesId);
            if (userId !== ApiClient.getCurrentUserId() || seasonId !== getItemIdFromUrl()) return;
            
            const episodeTagMap = episodes.reduce((map, episode) => {
                const tag = getMatchingTag(episode.Tags);
                if (tag) map[episode.Id] = tag;
                return map;
            }, {});

            if (Object.keys(episodeTagMap).length === 0) {
                console.log('[ KANON ]: No episodes matched tags — skipping injection.');
                return;
            }
            
            episodeElements.forEach(el => {
                const episodeId = el.getAttribute('data-id');
                const episodeTag = episodeTagMap[episodeId];
                if (episodeTag) {
                    const target = el.querySelector('.listItemImage') || el.querySelector('.secondary.listItemMediaInfo.listItemBodyText');
                    if (target && !target.querySelector('.anime-tag-badge')) injectBadge(target, episodeTag);
                }

            });
        } catch (error) { console.error('Season fetch failed', error); }
    }

    // Logic for when the URL ID is an EPISODE
    function processEpisodeView(itemId, itemData) {

        const miscInfoElements = document.querySelectorAll('.itemMiscInfo-primary');
        if (miscInfoElements.length === 0) return; // DOM not ready yet, observer will retry

        console.log('[ KANON ]: Type is Episode. Injecting into header...');
        lastProcessedItemId = itemId;

        const matchingTag = getMatchingTag(itemData.Tags);
        if (matchingTag) {
            miscInfoElements.forEach(el => {
                const hasBadgeAlready = el.querySelector('.anime-tag-badge');
                if (el && !hasBadgeAlready) injectBadge(el, matchingTag);
            });
        }
    }

    // --- Main Dispatcher ---
    async function processPage() {
        const itemId = getItemIdFromUrl();
        if (!itemId) return;
        const existingBadges = document.querySelectorAll('.anime-tag-badge');
        if (itemId === lastProcessedItemId && existingBadges.length > 0) return;

        // 1. Fetch the Item Details to know WHAT we are looking at (Season vs Episode)
        const itemData = await fetchItemData(itemId);
        
        if (!itemData) return;

        if (existingBadges.length > 0) {
            existingBadges.forEach(el => {
                el.remove();
            });
        }

        // 2. Route based on "Type"
        if (itemData.Type === 'Episode') {
            // Honor config: skip if disabled
            if (!cfg.KANON_SHOW_EPISODE_BADGES) {
                lastProcessedItemId = itemId;
                return;
            }
            const [episode] = await withCatalog([itemData], itemData.SeriesId);
            if (itemId === getItemIdFromUrl()) processEpisodeView(itemId, episode);
        } 
        else if (itemData.Type === 'Season') {
            if (!cfg.KANON_SHOW_SEASON_LIST_BADGES) {
                lastProcessedItemId = itemId;
                return;
            }
            await processSeasonView(itemId, itemData.SeriesId);
        } else {
            // Skip any other kind of content
            lastProcessedItemId = itemId;
        }
    }

    // --- Play queue pruning ---
    // Skipping a filler episode through its media segment still loads and starts it, so a long filler
    // run crawls past one episode at a time. When playback starts, queued episodes whose segment type
    // the user has set to Skip are removed from the play queue instead, so playback runs canon to canon.

    // jellyfin-web does not expose its playback manager; reach it through the webpack module registry.
    function findPlaybackManager() {
        const chunks = self.webpackChunk;
        if (!chunks) return null;
        let require = null;
        chunks.push([['kanon-probe'], {}, function (r) { require = r; }]);
        if (!require || !require.m) return null;
        for (const id of Object.keys(require.m)) {
            if (!String(require.m[id]).includes('_playQueueManager=new')) continue;
            const exports = require(id);
            for (const key of Object.keys(exports)) {
                const value = exports[key];
                if (value && typeof value.removeFromPlaylist === 'function' && typeof value.getPlaylist === 'function') {
                    return value;
                }
            }
        }
        return null;
    }

    // Media Segment Actions are stored per user and device by jellyfin-web's userSettings.
    function segmentAction(userId, type) {
        try {
            return localStorage.getItem(userId + '-segmentTypeAction__' + type) || 'None';
        } catch (e) {
            return 'None';
        }
    }

    async function pruneQueue(playbackManager) {
        const segmentTypes = cfg.KANON_SEGMENT_TYPES || {};
        const userId = ApiClient.getCurrentUserId();
        const skipTags = Object.keys(segmentTypes).filter(tag =>
            segmentTypes[tag] && segmentAction(userId, segmentTypes[tag]) === 'Skip');
        if (skipTags.length === 0) return;

        const playlist = await playbackManager.getPlaylist();
        const currentId = playbackManager.getCurrentPlaylistItemId && playbackManager.getCurrentPlaylistItemId();
        const queued = (playlist || []).filter(item =>
            item.Type === 'Episode' && item.PlaylistItemId !== currentId);
        if (queued.length === 0) return;

        const remove = [];
        for (let i = 0; i < queued.length; i += 100) {
            const batch = queued.slice(i, i + 100);
            const result = await ApiClient.getItems(userId, { Ids: batch.map(item => item.Id).join(','), Fields: 'Tags' });
            const skip = new Set((result.Items || [])
                .filter(item => (item.Tags || []).some(tag => skipTags.includes(tag)))
                .map(item => item.Id));
            batch.forEach(item => { if (skip.has(item.Id)) remove.push(item.PlaylistItemId); });
        }

        if (remove.length > 0) {
            console.log(`[ KANON ]: Removing ${remove.length} skipped episodes from the play queue.`);
            playbackManager.removeFromPlaylist(remove);
        }
    }

    // Native whole-episode segments seek to the end. Never combine those with queue jumps.
    const interactive = !Object.values(cfg.KANON_SEGMENT_TYPES || {}).some(Boolean);

    function preferences(user) {
        try {
            return {
                mode: localStorage.getItem(user + '-kanon-mode') || 'ask',
                mixed: localStorage.getItem(user + '-kanon-mixed') === 'true'
            };
        } catch {
            return { mode: 'ask', mixed: false };
        }
    }

    function addSettings() {
        if (!interactive) return;
        const form = document.querySelector('#languagePreferencesPage .settingsContainer form');
        const user = ApiClient.getCurrentUserId();
        if (!form || !user) return;
        const existing = form.querySelector('.kanon-settings');
        if (existing && existing.dataset.user === user) return;
        if (existing) existing.remove();
        const section = document.createElement('section');
        section.className = 'verticalSection kanon-settings';
        section.dataset.user = user;
        section.innerHTML = `<h2 class="sectionTitle">Kanon</h2>
            <label for="kanon-mode">Filler episodes on this device</label>
            <select id="kanon-mode" class="emby-select emby-select-withcolor">
                <option value="ask">Ask to skip</option>
                <option value="auto">Automatically skip</option>
                <option value="never">Never skip</option>
            </select>
            <label><input id="kanon-mixed" type="checkbox"> Include mixed canon/filler episodes</label>
            <div class="fieldDescription">Changes apply immediately.</div>`;
        const prefs = preferences(user);
        const mode = section.querySelector('select');
        const mixed = section.querySelector('input');
        mode.value = prefs.mode;
        mixed.checked = prefs.mixed;
        section.onchange = () => {
            if (ApiClient.getCurrentUserId() !== user) return;
            try {
                localStorage.setItem(user + '-kanon-mode', mode.value);
                localStorage.setItem(user + '-kanon-mixed', String(mixed.checked));
            } catch {
                section.querySelector('.fieldDescription').textContent = 'Could not save playback preferences.';
            }
        };
        form.prepend(section);
    }

    function toolbarTop() {
        const controls = document.querySelector('#videoOsdPage:not(.hide) .videoOsdBottom-maincontrols:not(.hide):not(.videoOsdBottom-hidden) .osdControls');
        const rect = controls && controls.getBoundingClientRect();
        return rect && rect.height ? rect.top : null;
    }

    function showPrompt(arc, apply, dismiss, onNavigate) {
        const panel = document.createElement('div');
        panel.className = 'kanon-prompt';
        const buttons = [];
        function button(name, label, action) {
            // Jellyfin's webcomponents-lite expects a string, not { is: ... }.
            const el = document.createElement('button', 'emby-button');
            el.classList.add('emby-button', 'kanon-' + name);
            el.type = 'button';
            el.textContent = label;
            el.onclick = action;
            panel.appendChild(el);
            buttons.push(el);
        }
        if (arc.currentIsFiller && arc.count > 1) button('one', 'Skip episode', () => apply(true));
        const label = arc.count === 1 ? 'Skip filler' : 'Skip filler arc (' + arc.count + ')';
        button('arc', label + ' · Ep. ' + arc.targetNumber + ' next', () => apply(false));
        document.body.appendChild(panel);

        let native = null;
        let autoFocused = false;
        function layout() {
            const visible = document.querySelector('.skip-button:not(.hide):not(.skip-button-hidden)');
            const rect = visible && visible.getBoundingClientRect();
            const next = rect && rect.height && rect.width ? visible : null;
            const toolbar = toolbarTop();
            const limit = toolbar === null ? window.innerHeight : toolbar;
            if (next) {
                panel.style.right = Math.max(8, window.innerWidth - rect.right) + 'px';
                // Keep the TV's Up/Down order stable as the toolbar opens and closes.
                const below = rect.bottom + 8;
                const above = document.documentElement.classList.contains('layout-tv')
                    || below + panel.offsetHeight > limit - 8;
                const top = above ? Math.min(rect.top, limit) - panel.offsetHeight - 8 : below;
                panel.style.top = Math.max(8, top) + 'px';
                panel.style.bottom = 'auto';
            } else {
                panel.style.right = '';
                panel.style.top = '';
                panel.style.bottom = toolbar === null ? '' : (window.innerHeight - toolbar + 8) + 'px';
            }
            const active = document.activeElement;
            if (next && !native && autoFocused && panel.contains(active)) next.focus();
            if ((!autoFocused && active === document.body) || (native && !next && active === native)) {
                (next || buttons[0]).focus();
                autoFocused = true;
            }
            native = next;
        }
        function onKey(event) {
            const active = document.activeElement;
            if (active !== native && !panel.contains(active)) return;
            const key = event.key;
            const back = key === 'Escape' || key === 'Backspace' || key === 'GoBack' || event.keyCode === 461;
            const order = buttons.slice();
            if (native) {
                if (panel.getBoundingClientRect().top < native.getBoundingClientRect().top) order.push(native);
                else order.unshift(native);
            }
            const step = key === 'ArrowDown' ? 1 : key === 'ArrowUp' ? -1 : 0;
            const target = order[order.indexOf(active) + step];
            if (step) onNavigate();
            if (!back && !(step && target)) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            autoFocused = false;
            if (back) dismiss();
            else target.focus();
        }
        layout();
        const timer = setInterval(layout, 150);
        window.addEventListener('keydown', onKey, true);
        return () => {
            clearInterval(timer);
            window.removeEventListener('keydown', onKey, true);
            if (panel.contains(document.activeElement) && native) native.focus();
            panel.remove();
        };
    }

    function initializeSkipping() {
        const manager = findPlaybackManager();
        if (!manager || !window.Events) return;
        if (!interactive) {
            window.Events.on(manager, 'playbackstart', () => pruneQueue(manager).catch(console.error));
            return;
        }

        let generation = 0;
        let restoreOptions;
        let timer;
        let close;
        function stop() {
            generation++;
            clearInterval(timer);
            if (close) close();
            close = null;
        }

        async function start() {
            if (restoreOptions) restoreOptions();
            stop();
            const token = generation;
            const user = ApiClient.getCurrentUserId();
            const player = manager.getCurrentPlayer();
            const prefs = preferences(user);
            if (!user || prefs.mode === 'never' || !player || !player.isLocalPlayer) return;
            const id = manager.getCurrentPlaylistItemId();
            function valid() {
                return token === generation && user === ApiClient.getCurrentUserId()
                    && player === manager.getCurrentPlayer() && id === manager.getCurrentPlaylistItemId()
                    && manager.getRepeatMode() === 'RepeatNone' && manager.getQueueShuffleMode() === 'Sorted';
            }
            if (!id || !valid()) return;
            const playlist = await manager.getPlaylist();
            const index = playlist.findIndex(item => item.PlaylistItemId === id);
            if (index < 0 || index === playlist.length - 1 || playlist[index].Type !== 'Episode' || !valid()) return;
            const playing = manager.currentItem(player);
            if (!playing || playing.Id !== playlist[index].Id) return;

            // Keep playlist identity: the server returns items in arbitrary order.
            const queue = [];
            readQueue: for (let i = index; i < playlist.length; i += 100) {
                const batch = playlist.slice(i, i + 100);
                const result = await ApiClient.getItems(user, { Ids: batch.map(item => item.Id).join(','), Fields: 'Tags' });
                if (!valid()) return;
                const episodes = await withCatalog(result.Items, playing.SeriesId);
                if (!valid()) return;
                const items = new Map(episodes.map(item => [item.Id, item]));
                for (const entry of batch) {
                    const info = items.get(entry.Id);
                    if (!info) return;
                    queue.push({ ...info, PlaylistItemId: entry.PlaylistItemId });
                    if (queue.length > 1 && !(info.Tags || []).some(tag =>
                        tag === 'Filler' || (prefs.mixed && tag === 'Mixed Canon/Filler'))) break readQueue;
                }
            }
            const arc = planArc(queue, id, prefs.mixed);
            if (!arc) return;

            let pending = false;
            async function apply(one) {
                if (pending || !valid()) return;
                pending = true;
                try {
                    const offset = one ? 1 : queue.length - 1;
                    const target = queue[offset];
                    const result = await ApiClient.getItems(user, { Ids: target.Id, EnableUserData: true });
                    const fresh = result.Items.find(item => item.Id === target.Id);
                    const ticks = fresh && fresh.UserData && fresh.UserData.PlaybackPositionTicks;
                    if (!valid() || !Number.isSafeInteger(ticks) || ticks < 0
                        || (ticks > 0 && !(ticks < fresh.RunTimeTicks))) return;
                    const latest = await manager.getPlaylist();
                    if (!valid() || !queue.every((entry, offset) => {
                        const now = latest[index + offset];
                        return now && now.PlaylistItemId === entry.PlaylistItemId && now.Id === entry.Id;
                    })) return;
                    // Jellyfin reads playOptions, not UserData, when advancing the queue.
                    const entry = latest[index + offset];
                    const previous = entry.playOptions;
                    const startPositionTicks = fresh.UserData.Played ? 0 : ticks;
                    const options = { ...(previous || { fullscreen: true }), startPositionTicks };
                    function restore() {
                        if (entry.playOptions === options) entry.playOptions = previous;
                        restoreOptions = null;
                    }
                    stop();
                    entry.playOptions = options;
                    try {
                        if (arc.currentIsFiller) manager.setCurrentPlaylistItem(target.PlaylistItemId);
                        else {
                            manager.removeFromPlaylist(arc.removeIds);
                            // Autoplay reads the next item's options after playbackstop.
                            restoreOptions = restore;
                        }
                    } finally {
                        if (!restoreOptions) restore();
                    }
                } catch (error) {
                    console.error('[Kanon] Could not change playback', error);
                } finally {
                    if (generation === token) stop();
                }
            }
            if (prefs.mode === 'auto' && arc.currentIsFiller) return apply(false);

            let navigatingUntil = 0;
            function onNavigate() {
                navigatingUntil = performance.now() + 5000;
            }
            function update() {
                if (!valid()) return stop();
                const elapsed = manager.getCurrentTicks(player) / 1e7;
                const remaining = manager.duration(player) / 1e7 - elapsed;
                const ending = remaining > 0 && remaining <= 45;
                if (prefs.mode === 'auto') {
                    if (ending) apply(false);
                    return;
                }
                const tvControls = document.documentElement.classList.contains('layout-tv') && toolbarTop() !== null;
                const visible = (arc.currentIsFiller && ((elapsed >= 0 && elapsed < 15) || tvControls))
                    || ending || performance.now() < navigatingUntil;
                if (visible && !close) close = showPrompt(arc, apply, stop, onNavigate);
                if (!visible && close) {
                    close();
                    close = null;
                }
            }
            timer = setInterval(update, 500);
            update();
        }
        window.Events.on(manager, 'playbackstop', (_, info) => {
            if (restoreOptions && !(info && info.nextItem)) restoreOptions();
            stop();
        });
        window.Events.on(manager, 'playbackstart', () => start().catch(error => console.error('[Kanon]', error)));
    }

    // --- Initialization ---
    function initializeObserver() {
        initializeSkipping();
        addSettings();
        processPage(); 
        window.addEventListener('hashchange', () => {
            lastProcessedItemId = null; // Reset on navigation
            setTimeout(processPage, 50);
        });
        
        const observer = new MutationObserver(() => {
            clearTimeout(mutationTimeout);
            mutationTimeout = setTimeout(() => {
                addSettings();
                const currentId = getItemIdFromUrl();
                if (currentId) processPage();
            }, MUTATION_DEBOUNCE_MS);
        });

        observer.observe(document.body, { childList: true, subtree: true });
    }

    const waitForJellyfin = setInterval(() => {
        if (window.ApiClient && window.ApiClient.getCurrentUserId) {
            clearInterval(waitForJellyfin);
            console.log('[ KANON ]: Jellyfin Core Loaded. Initializing.');
            
            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', initializeObserver);
            } else {
                initializeObserver();
            }
        }
    }, 500); // Check every 500ms
})();