# Kanon: Filler Tracking and Skipping for Jellyfin

![Kanon: filler tracking and skipping for Jellyfin](Images/banner.png)

Kanon marks anime episodes as **Manga Canon**, **Anime Canon**, **Mixed Canon/Filler** or **Filler**, and can skip filler for you. Choose interactive arc skipping in Jellyfin Web, native Media Segment Actions, or a no-filler playlist.

Kanon is a fork of [Ronin](https://github.com/ahza-code/jellyfin-plugin-ronin) by [ahza-code](https://github.com/ahza-code). See [Changes from Ronin](#changes-from-ronin).

## Requirements

- Jellyfin `12.4` or newer.
- An anime library that has been scanned. It can use TMDB (the default), TheTVDB or AniDB metadata.
- Optional: [File Transformation](https://github.com/IAmParadox27/jellyfin-plugin-file-transformation) by [IAmParadox27](https://github.com/IAmParadox27). Required for interactive arc skipping and thumbnail badges. Native segment skipping, tagging and playlists work without it.

## Installation

This checkout adds interactive skipping. Build it with `dotnet publish Jellyfin.Plugin.Kanon -c Release`. The catalog instructions below install the **upstream** plugin, not this version. Do not load both versions at once.

### Upstream catalog

1. Add this manifest URL under Dashboard → Plugins → Repositories:
   ```text
   https://raw.githubusercontent.com/DrLatBC/jellyfin-plugin-kanon/main/manifest.json
   ```
2. Install **Kanon** from the Catalog.
3. Restart Jellyfin.

## Getting started

Run these from Dashboard → Scheduled Tasks → Kanon, in this order:

1. **Update Anime Canon/Filler Metadata Tags.** This looks up every anime series and tags each episode (see [Filler data](#filler-data)).
2. **Update Filler Skip Segments.** Only for native segment mode or clearing existing Kanon segments when switching modes.
3. **Build No-Filler Playlists.** Optional.

![Kanon's scheduled tasks](Images/screenshots/tasks.png)

## Features

### Canon and filler tags

Each episode gets one tag: `Manga Canon`, `Anime Canon`, `Mixed Canon/Filler` or `Filler`. Tags are ordinary Jellyfin tags, so you can filter on them anywhere. If File Transformation is installed, they also show as badges on episode pages and in season lists.

![Canon, mixed and filler badges in a season list](Images/screenshots/season-badges.jpg)

![A filler badge on an episode page](Images/screenshots/episode-badge.jpg)

### Filler data

Kanon has two sources:

- [FillerLists](https://fillerlists.com/data) covers a set of long-running series (Naruto, Naruto Shippuden, One Piece, Bleach, Dragon Ball and others). Series are matched by their TMDB, TheTVDB or IMDb id, and each label is checked against two independent sources.
- [Anime Filler List](https://www.animefillerlist.com) covers everything else. Series are matched by name, trying the original title too, so translated names on non-English servers still match.

By default Kanon uses FillerLists where it has the series and Anime Filler List otherwise; **Filler data source** in the settings can switch to Anime Filler List only. The two classify some episodes differently: FillerLists calls far fewer episodes mixed. An episode keeps its tag once set, so after switching run **Reset Anime Canon/Filler Metadata Tags** and then the update task.

Episodes are matched to their list by title and original air date, because lists and metadata providers don't always number a show the same way: Anime Filler List's Pokémon numbers drift by up to 21 from TheTVDB's.

When title and date don't settle it, Kanon falls back to the absolute episode number. It uses TheTVDB or AniDB when the series has those IDs. Otherwise it reads the library's own numbering: TMDB numbers long anime continuously (Naruto season 2 starts at episode 53), and seasons that restart at 1 are added up. A number is only used if the title or date agrees with it, or if the list's numbering lines up with the rest of the series. Otherwise the episode stays untagged. This also keeps out lists that belong to another show with a similar name.

Episodes tagged by an older version keep their tags. To match them again, run **Reset Anime Canon/Filler Metadata Tags** and then the update task.

### Interactive filler skipping

With File Transformation installed, leave all three Kanon segment choices at **Don't mark** (the new default). When migrating from native mode, run **Update Filler Skip Segments** to clear old Kanon segments and reload the web client. Leave Intro Skipper settings alone.

Under **Settings → Playback → Kanon**, choose Ask (default), Automatically skip, or Never skip. Preferences are per user and device. Mixed episodes are protected unless you opt in.

- In the last 45 seconds before filler, selecting the arc button removes just that run from the queue. The current episode finishes normally. Automatic mode waits for this window before removing the run. Kanon checks the destination’s saved position when applying a skip and passes it to the local player for unfinished episodes.
- During filler, the first 15 and last 45 seconds offer a jump to the next episode or past the run. In TV layout, opening the playback controls also shows these choices above the toolbar. Up/Down keeps the prompt available for five more seconds. Back dismisses it for this episode; ignoring it does nothing.
- Intro and credits controls stay independent. Use Up/Down and OK to choose a button, or Back to dismiss Kanon.
- Kanon requires a sorted local queue with repeat off, consecutive tagged episodes in one season and a known destination. It doesn't change watch history or seek to the end. Jellyfin still records normal playback and decides resume, completion and Next Up.

### Native segment skipping (alternative)

Assigning **any** Kanon segment type disables interactive skipping. For example, set Filler to Commercial, then run **Update Filler Skip Segments**.

Kanon is a media segment provider, just like intro skippers. It covers each filler episode with one segment that runs from start to end. Each user chooses what happens to it under **Settings → Playback → Media Segment Actions**:

- **Skip**: the player jumps to the end and autoplay moves on to the next episode.
- **Ask to skip**: a skip button appears when the episode starts.
- **None**: the episode plays normally.

In Kanon's settings, choose which segment type covers each class of episode:

| Episode class | Default |
|---|---|
| Filler | not marked |
| Mixed Canon/Filler | not marked |
| Anime Canon | not marked |

Give mixed episodes a different type, such as Recap, to act on them separately (for example: skip filler, ask on mixed). Run **Update Filler Skip Segments** again after changing these settings. Segments from other providers, such as intros and credits, are never touched.

Skipping works in any Jellyfin client that supports media segments.

In the web client, and the phone apps built on it, Kanon also takes episodes set to **Skip** out of the play queue when playback starts. Long runs of filler are then passed over entirely instead of each one loading and skipping in turn. This needs File Transformation.

![Kanon's settings: badges, anime identification and filler skipping](Images/screenshots/settings.png)

### No-filler playlists

**Build No-Filler Playlists** creates a public playlist for each tagged series, for example `Naruto (No Filler)`. It contains every episode except filler, in order. Turn on **Leave mixed canon/filler episodes out of playlists** to leave mixed episodes out too. Re-running it rebuilds the playlists.

### Anime identification

Kanon only processes series it identifies as anime. There are four identification modes:

- **Genre or Tag** (default): the series has an `Anime` genre or the target tag. TMDB files anime under "Animation", but adds an `anime` keyword tag, so TMDB libraries work without any setup.
- **Genre**: only series with an `Anime` genre.
- **Tag**: only series with the target tag (default `Anime`, case-insensitive). This is useful for limiting Kanon to particular shows.
- **Genre and Tag**: the series needs both.

**Anime libraries:** tick one or more libraries in Kanon's settings, and every series in them counts as anime, whatever its genres and tags. This suits libraries matched by Shoko, AniDB or similar providers, which rarely label anime with an "Anime" genre or tag. Series outside the ticked libraries are still matched by the mode above.

Kanon never moves, renames or re-seasons episodes. It only adds tags, skip segments and playlists.

## Changes from Ronin

- Builds against Jellyfin 12.4 and .NET 10.
- Filler skipping through media segments, with a segment type setting for each episode class.
- No-filler playlists.
- Absolute episode numbers from the library's own numbering, so TMDB libraries work without TheTVDB or AniDB.
- Anime identification defaults to Genre or Tag, so TMDB libraries are found.
- Whole libraries can be marked as anime ([Ronin #5](https://github.com/ahza-code/jellyfin-plugin-ronin/issues/5)).
- FillerLists, matched by series id, as the first filler source ([Ronin #7](https://github.com/ahza-code/jellyfin-plugin-ronin/issues/7)).
- Original titles are tried when matching, for non-English servers ([Ronin #6](https://github.com/ahza-code/jellyfin-plugin-ronin/issues/6)).
- Badges work on servers with a base URL ([Ronin #3](https://github.com/ahza-code/jellyfin-plugin-ronin/issues/3)).
- Ronin's season re-organisation tasks (Aired Seasons and Force Single Season) are removed. Kanon leaves the library layout alone.
- Renamed, with a new plugin ID, so it installs alongside or instead of Ronin without conflicts.

## Releasing

Push an annotated tag with a four-part version:

```bash
git tag -a v1.0.0.0 -m "What changed in this release"
git push origin v1.0.0.0
```

The Release workflow then:
1. builds the plugin;
2. attaches `kanon_<version>.zip` to a GitHub release, using the tag message as the release notes;
3. adds the version to `manifest.json` with its checksum and target Jellyfin version, which it reads from the `Jellyfin.Controller` package version.

## Local checks

Run `node --test tests/kanon.test.cjs` for queue decisions. With Playwright, Chromium and WebKit available, run `node --test tests/player.test.cjs` for the mocked web player. These checks don't exercise a real Jellyfin server or TV.

## Jellyswarrm web client

For builds supporting `JELLYSWARRM_WEB_CUSTOM_DIR`, run
`python3 scripts/build-jellyswarrm.py /path/to/new-directory`. Mount the output
read-only at that setting and restart Jellyswarrm. Rebuild into a new directory
to refresh the dated FillerLists snapshot. Both files are public: keep secrets
out and restrict write access. The script uses no Jellyfin credentials.

Existing Kanon tags win. For untagged episodes, badges and interactive queue
planning use the current viewer's series metadata. A unique matching catalog
series, consistent provider IDs, absolute episode number and unique original
air date are required. Specials, multi-episode files, unknown classifications
and unsupported shows are left alone. Inferred tags exist only in the client;
nothing is written to shared libraries.

## License

Kanon is licensed under the **GNU General Public License v3.0**, the same licence as Ronin. See [LICENSE](LICENSE).

Original work: Copyright (c) ahza-code, [Ronin](https://github.com/ahza-code/jellyfin-plugin-ronin).
Modifications: Copyright (c) DrLatBC.

Anime filler data from [FillerLists](https://fillerlists.com/data) and its sources, under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), and from [Anime Filler List](https://www.animefillerlist.com).
