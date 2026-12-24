const { test } = require('node:test');
const assert = require('node:assert/strict');
const { planArc, catalogTag } = require('../Jellyfin.Plugin.Kanon/Inject/kanon.js');

function episode(number, tag = 'Filler') {
    return {
        Type: 'Episode', Id: String(number), SeriesId: 'series', PlaylistItemId: 'p' + number,
        ParentIndexNumber: 2, IndexNumber: number, Tags: [tag]
    };
}

const queue = [episode(56, 'Manga Canon'), ...Array.from({ length: 15 }, (_, i) => episode(57 + i)),
    episode(72, 'Mixed Canon/Filler'), episode(73, 'Anime Canon')];

test('catalog fallback needs a unique, consistent series, number and date', () => {
    const item = { ...episode(57), Tags: [], PremiereDate: '2026-01-02T04:00:00Z' };
    const series = { Id: 'series', Type: 'Series', ProviderIds: { Tvdb: '123', Tmdb: '456' } };
    const entry = { ids: { Tvdb: '123', Tmdb: '456' }, episodes: { 57: ['2026-01-02', 'Filler'] } };
    const tag = (patch, shows = [entry]) => catalogTag({ ...item, ...patch }, series, shows);
    assert.equal(tag({}), 'Filler');
    for (const patch of [{ Tags: ['Manga Canon'] }, { ParentIndexNumber: 0 }, { IndexNumber: 58 },
        { IndexNumberEnd: 59 }, { PremiereDate: '2026-01-03' }, { SeriesId: 'other' }, { Type: 'Movie' }]) {
        assert.equal(tag(patch), null);
    }
    assert.equal(tag({}, [entry, entry]), null);
    assert.equal(tag({}, [{ ...entry, ids: { Tvdb: '123', Tmdb: '999' } }]), null);
    assert.equal(tag({}, [{ ...entry, ids: {} }]), null);
    assert.equal(catalogTag(item, null, [entry]), null);
});

test('only remove the next run and leave mixed episodes unless opted in', () => {
    const arc = planArc(queue, 'p56', false);
    assert.deepEqual(arc.removeIds, queue.slice(1, 16).map(item => item.PlaylistItemId));
    assert.equal(arc.targetId, 'p72');
    assert.equal(arc.currentIsFiller, false);
    assert.equal(planArc(queue, 'p56', true).targetId, 'p73');
});

test('mid-run and single skips retain playlist identity', () => {
    const arc = planArc(queue, 'p70', false);
    assert.equal(arc.currentIsFiller, true);
    assert.equal(arc.nextId, 'p71');
    assert.equal(arc.count, 2);
    assert.equal(planArc(queue, 'p71', false).count, 1);
    assert.equal(planArc(queue, 'p72', false), null);
    assert.equal(planArc(queue.slice(0, 16), 'p56', false), null);
});

test('no bulk jumps over ambiguous or missing episodes', () => {
    for (const patch of [{ Tags: [] }, { Tags: ['Filler', 'Anime Canon'] }, { SeriesId: 'other' },
        { ParentIndexNumber: 0 }, { IndexNumber: 99 }, { Type: 'Movie' }, { PlaylistItemId: 'p57' }]) {
        const copy = queue.slice();
        copy[3] = { ...copy[3], ...patch };
        assert.equal(planArc(copy, 'p56', false), null);
    }
});
