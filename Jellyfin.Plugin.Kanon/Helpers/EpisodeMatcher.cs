using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;

namespace Jellyfin.Plugin.Kanon.Helpers;

/// <summary>
/// One episode on a filler list.
/// </summary>
/// <param name="Title">The list's title, if it has one.</param>
/// <param name="AirDate">The original air date, if the list has one.</param>
/// <param name="Type">The tag to apply, or null when the list has no verdict.</param>
public sealed record FillerEntry(string? Title, DateTime? AirDate, string? Type);

/// <summary>
/// One episode of the series in the library.
/// </summary>
/// <param name="Title">The title.</param>
/// <param name="OriginalTitle">The original title.</param>
/// <param name="AirDate">The air date.</param>
/// <param name="Number">The absolute number from the library's own numbering.</param>
public sealed record LibraryEpisode(string? Title, string? OriginalTitle, DateTime? AirDate, int? Number);

/// <summary>
/// Finds an episode on its filler list. Lists and metadata providers number long shows differently
/// (Pokémon's drift by up to 21), and a list found by name can belong to another show. So title and
/// air date come first, and a number needs their support or a list whose numbering fits the library.
/// </summary>
public sealed class EpisodeMatcher
{
    private const double SimilarTitle = 0.6;
    // Low on purpose: one missing special shifts every later library number, while drifting lists stay near zero.
    private const double AlignedShare = 0.25;
    private static readonly TimeSpan NearDate = TimeSpan.FromDays(3);

    private readonly IReadOnlyDictionary<int, FillerEntry> _entries;
    private readonly ILookup<string, FillerEntry> _byTitle;
    private readonly ILookup<DateTime, FillerEntry> _byDate;
    private readonly Dictionary<DateTime, int> _libraryDates;
    private readonly bool _anyFound;
    private readonly bool _aligned;

    /// <summary>
    /// Initializes a new instance of the <see cref="EpisodeMatcher"/> class.
    /// </summary>
    /// <param name="entries">The filler list, keyed by its own episode numbers.</param>
    /// <param name="library">Every episode of the series in the library.</param>
    public EpisodeMatcher(IReadOnlyDictionary<int, FillerEntry> entries, IReadOnlyCollection<LibraryEpisode> library)
    {
        ArgumentNullException.ThrowIfNull(entries);
        ArgumentNullException.ThrowIfNull(library);
        _entries = entries;
        _byTitle = entries.Values.Where(e => Normalize(e.Title).Length > 0).ToLookup(e => Normalize(e.Title), StringComparer.Ordinal);
        _byDate = entries.Values.Where(e => e.AirDate.HasValue).ToLookup(e => e.AirDate!.Value.Date);
        _libraryDates = library.Where(e => e.AirDate.HasValue).GroupBy(e => e.AirDate!.Value.Date).ToDictionary(g => g.Key, g => g.Count());

        var found = library.Select(e => (e.Number, Entry: Find(e.Title, e.OriginalTitle, e.AirDate))).Where(e => e.Entry != null).ToList();
        _anyFound = found.Count > 0;
        _aligned = found.Count(e => e.Number is { } n && entries.TryGetValue(n, out var entry) && entry == e.Entry) > found.Count * AlignedShare;
    }

    /// <summary>
    /// Matches by title and air date alone, which needs no lookups elsewhere.
    /// </summary>
    /// <param name="title">The episode's title.</param>
    /// <param name="originalTitle">The episode's original title.</param>
    /// <param name="airDate">The episode's air date.</param>
    /// <returns>The entry, or null when nothing matches it clearly.</returns>
    public FillerEntry? Find(string? title, string? originalTitle, DateTime? airDate)
    {
        var titles = Titles(title, originalTitle);
        var sameTitle = titles.SelectMany(t => _byTitle[t]).Distinct().ToList();
        if (sameTitle.Count == 1)
        {
            return sameTitle[0];
        }

        if (airDate is not { } date)
        {
            return null;
        }

        var sameDay = _byDate[date.Date].ToList();
        var similar = (sameTitle.Count > 1 ? sameDay.Intersect(sameTitle) : sameDay.Where(e => Similar(titles, e))).ToList();
        if (similar.Count == 1)
        {
            return similar[0];
        }

        // Titles differ between translations; a day with a single episode on both sides doesn't need them.
        return sameDay.Count == 1 && _libraryDates.GetValueOrDefault(date.Date) <= 1 ? sameDay[0] : null;
    }

    /// <summary>
    /// Matches by title and air date, then by episode number if something supports it.
    /// </summary>
    /// <param name="title">The episode's title.</param>
    /// <param name="originalTitle">The episode's original title.</param>
    /// <param name="airDate">The episode's air date.</param>
    /// <param name="number">The absolute episode number, if known.</param>
    /// <returns>The tag to apply, or null to leave the episode untagged.</returns>
    public string? Match(string? title, string? originalTitle, DateTime? airDate, int? number)
    {
        var found = Find(title, originalTitle, airDate);
        if (found != null)
        {
            return found.Type;
        }

        if (number is not { } n || !_entries.TryGetValue(n, out var entry))
        {
            return null;
        }

        var hasTitle = Normalize(entry.Title).Length > 0;
        if (_aligned || (!hasTitle && !entry.AirDate.HasValue))
        {
            return entry.Type;
        }

        var titles = Titles(title, originalTitle).Where(t => !IsPlaceholder(t)).ToList();
        if (titles.Count == 0 && !airDate.HasValue)
        {
            // Nothing to compare. Fine for a library without metadata, not for a list known to drift.
            return _anyFound ? null : entry.Type;
        }

        var near = airDate.HasValue && entry.AirDate.HasValue && (airDate.Value.Date - entry.AirDate.Value.Date).Duration() <= NearDate;
        return near || Similar(titles, entry) ? entry.Type : null;
    }

    private static List<string> Titles(params string?[] titles)
        => titles.Select(Normalize).Where(t => t.Length > 0).Distinct(StringComparer.Ordinal).ToList();

    private static bool IsPlaceholder(string normalized)
        => normalized.StartsWith("episode", StringComparison.Ordinal) && normalized[7..].All(char.IsAsciiDigit);

    private static string Normalize(string? text)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return string.Empty;
        }

        var result = new StringBuilder(text.Length);
        foreach (var c in text.Normalize(NormalizationForm.FormD))
        {
            if (char.IsLetterOrDigit(c) && CharUnicodeInfo.GetUnicodeCategory(c) != UnicodeCategory.NonSpacingMark)
            {
                result.Append(char.ToLowerInvariant(c));
            }
        }

        return result.ToString();
    }

    private static bool Similar(IEnumerable<string> titles, FillerEntry entry)
    {
        var other = Normalize(entry.Title);
        return titles.Any(t => Similarity(t, other) >= SimilarTitle);
    }

    // Dice coefficient over letter pairs.
    private static double Similarity(string a, string b)
    {
        if (a.Length < 2 || b.Length < 2)
        {
            return string.Equals(a, b, StringComparison.Ordinal) ? 1 : 0;
        }

        var pairs = Enumerable.Range(0, a.Length - 1).GroupBy(i => a.Substring(i, 2), StringComparer.Ordinal).ToDictionary(g => g.Key, g => g.Count(), StringComparer.Ordinal);
        int shared = 0;
        for (int i = 0; i < b.Length - 1; i++)
        {
            var pair = b.Substring(i, 2);
            if (pairs.TryGetValue(pair, out var left) && left > 0)
            {
                pairs[pair] = left - 1;
                shared++;
            }
        }

        return 2.0 * shared / (a.Length + b.Length - 2);
    }
}
