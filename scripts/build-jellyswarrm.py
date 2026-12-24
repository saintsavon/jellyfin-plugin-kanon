"""Build public Jellyswarrm web assets; no Jellyfin credentials or library data."""
import json
import re
import sys
from collections import Counter
from datetime import date
from pathlib import Path
from urllib.request import Request, urlopen

BASE = 'https://fillerlists.com/data/'
TAGS = {'canon': 'Manga Canon', 'mixed': 'Mixed Canon/Filler',
        'filler': 'Filler', 'anime-canon': 'Anime Canon'}
INJECT = Path(__file__).resolve().parents[1] / 'Jellyfin.Plugin.Kanon' / 'Inject'


def load(slug):
    if not re.fullmatch('[a-z0-9-]+', slug):
        raise ValueError('Invalid catalog slug')
    request = Request(BASE + slug + '.json', headers={
        'User-Agent': 'Kanon/1.0 (+https://github.com/DrLatBC/jellyfin-plugin-kanon)'})
    with urlopen(request, timeout=20) as response:
        return json.load(response)


def compact(show):
    data = load(show['show'])
    if data['ids'] != show['ids'] or data['show'] != show['show']:
        raise ValueError('Catalog changed during download')
    ids = {k.capitalize(): str(show['ids'][k]) for k in ('tvdb', 'tmdb', 'imdb') if show['ids'].get(k)}
    episodes = {}
    dates = Counter(ep.get('airdate') for ep in data['episodes'])
    seen = set()
    for episode in data['episodes']:
        n = episode['n']
        if type(n) is not int or n < 1 or n in seen:
            raise ValueError('Invalid or ambiguous episode number')
        seen.add(n)
        tag = TAGS.get(episode['type'])
        if tag and episode.get('airdate') and dates[episode['airdate']] == 1:
            episodes[n] = [date.fromisoformat(episode['airdate']).isoformat(), tag]
    return {'ids': ids, 'episodes': episodes}


if __name__ == '__main__':
    dest = Path(sys.argv[1])
    index = load('shows')
    if index['licence']['name'] != 'CC BY-SA 4.0' or not index['shows']:
        raise ValueError('Unexpected license or empty catalog')
    catalog = [compact(show) for show in index['shows']]
    config = {'KANON_SHOW_EPISODE_BADGES': True, 'KANON_SHOW_SEASON_LIST_BADGES': True,
              'KANON_ENABLE_BADGE_COLORS': True, 'KANON_SEGMENT_TYPES': {}, 'KANON_CATALOG': catalog}
    header = ('// Adapted anime filler data from FillerLists (https://fillerlists.com/data) and its sources.\n'
              '// Data: CC BY-SA 4.0 https://creativecommons.org/licenses/by-sa/4.0/ — IDs, dates and mapped tags only.\n'
              f'// Source updated {date.fromisoformat(index["updated"])}\n')
    js = header + 'window.KanonVariables=' + json.dumps(config, separators=(',', ':')) + ';\n'
    js += (INJECT / 'kanon.js').read_text(encoding='utf-8')
    dest.mkdir(parents=True, exist_ok=False)
    (dest / 'custom.js').write_text(js, encoding='utf-8')
    (dest / 'custom.css').write_bytes((INJECT / 'kanon.css').read_bytes())
    print(len(catalog), 'series;', sum(len(show['episodes']) for show in catalog), 'classified episodes')
