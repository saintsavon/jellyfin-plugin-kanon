#:project ../Jellyfin.Plugin.Kanon/Jellyfin.Plugin.Kanon.csproj
#:property PublishAot=false

// Run with: dotnet run tests/matcher.test.cs
using System;
using System.Collections.Generic;
using System.Linq;
using Jellyfin.Plugin.Kanon.Helpers;

static DateTime D(string date) => DateTime.Parse(date, System.Globalization.CultureInfo.InvariantCulture);
int failed = 0;
void Check(string name, string? expected, string? actual)
{
    if (expected == actual) return;
    failed++;
    Console.WriteLine($"FAIL {name}: expected {expected ?? "untagged"}, got {actual ?? "untagged"}");
}

// Anime Filler List leaves out some specials, so its numbers drift from TheTVDB's.
var list = new Dictionary<int, FillerEntry>
{
    [36] = new("The Bridge Bike Gang", D("1997-12-09"), "Filler"),
    [37] = new("Ditto's Mysterious Mansion", D("1997-12-16"), "Manga Canon"),
    [38] = new("Pikachu's Goodbye", D("1998-04-16"), "Anime Canon"),
    [39] = new("The Battling Eevee Brothers", D("1998-04-16"), "Filler"),
    [229] = new("Fit to be Tyrogued", D("2002-01-24"), "Mixed Canon/Filler"),
    [609] = new("The Needs of the Three!", D("2009-11-12"), "Manga Canon"),
    [700] = new("Reunion", D("2012-01-05"), "Filler"),
    [701] = new("Reunion", D("2012-06-07"), "Manga Canon"),
};
var library = new LibraryEpisode[]
{
    new("The Bridge Bike Gang", null, D("1997-12-09"), 38),
    new("Ditto's Mysterious Mansion", null, D("1997-12-16"), 39),
    new("Pikachu's Goodbye", null, D("1998-04-16"), 40),
    new("The Battling Eevee Brothers", null, D("1998-04-16"), 41),
    new("A Tyrogue Full of Trouble", null, D("2002-01-24"), 238),
    new("Reunion", null, D("2012-06-07"), 713),
};
var matcher = new EpisodeMatcher(list, library);

Check("title beats a drifted number", "Filler", matcher.Match("The Bridge Bike Gang", null, D("1997-12-09"), 38));
Check("accents, case and punctuation", "Manga Canon", matcher.Match("DITTO’S Mystérious Mansion", null, D("1997-12-16"), null));
Check("original title", "Filler", matcher.Match("La banda", "The Bridge Bike Gang", null, null));
Check("unique title aired elsewhere on another day", "Manga Canon", matcher.Match("The Needs of the Three!", null, D("2010-02-06"), 610));
Check("translated title, unique air date", "Mixed Canon/Filler", matcher.Match("A Tyrogue Full of Trouble", null, D("2002-01-24"), 230));
Check("two episodes on one day, by title", "Anime Canon", matcher.Match("Pikachu's Good-bye!", null, D("1998-04-16"), 39));
Check("two episodes on one day, unknown title", null, matcher.Match("Something Else", null, D("1998-04-16"), null));
Check("repeated title, by date", "Manga Canon", matcher.Match("Reunion", null, D("2012-06-07"), null));
Check("repeated title, no date", null, matcher.Match("Reunion", null, null, null));
Check("number contradicted by title and date", null, matcher.Match("The School of Hard Knocks", null, D("1997-07-15"), 36));
Check("number with a nearby date", "Manga Canon", matcher.Match("Untranslated", null, D("1997-12-17"), 37));
Check("number on a list that drifts, episode has no metadata", null, matcher.Match("Episode 36", null, null, 36));
Check("number, episode has a real but different title and no date", null, matcher.Match("The School of Hard Knocks", null, null, 36));
Check("nothing known", null, matcher.Match(null, null, null, null));

// Lists without titles and dates behave as before.
var bare = new EpisodeMatcher(new Dictionary<int, FillerEntry> { [5] = new(null, null, "Filler") }, []);
Check("bare list uses the number", "Filler", bare.Match("Any Title", null, D("2001-01-01"), 5));

// Hunter x Hunter: numbers line up, but half the library has streaming dates and placeholder titles.
var hunter = new Dictionary<int, FillerEntry>
{
    [1] = new("Departure × And × Friends", D("2011-10-02"), "Manga Canon"),
    [2] = new("Test × Of × Tests", D("2011-10-09"), "Manga Canon"),
    [3] = new("Rivals × For × Survival", D("2011-10-16"), "Manga Canon"),
    [59] = new("Bid × And × Haste", D("2012-12-16"), "Filler"),
};
var aligned = new EpisodeMatcher(hunter,
[
    new("Departure x And x Friends", null, D("2011-10-02"), 1),
    new("Test x of x Tests", null, D("2011-10-09"), 2),
    new("Rivals x For x Survival", null, D("2011-10-16"), 3),
    new("Hunter x Hunter", null, D("2019-07-25"), 59),
]);
Check("aligned numbering survives poor metadata", "Filler", aligned.Match("Hunter x Hunter", null, D("2019-07-25"), 59));

// Digimon Adventure (2020) finds the 1999 series' list: same numbers, nothing else in common.
var wrongShow = new EpisodeMatcher(
    new Dictionary<int, FillerEntry> { [1] = new("And so it begins...", D("1999-03-07"), "Manga Canon") },
    [new("Tokyo: Digital Crisis!", null, D("2020-04-05"), 1)]);
Check("another show's list", null, wrongShow.Match("Tokyo: Digital Crisis!", null, D("2020-04-05"), 1));

// A library without any titles or dates still gets tags by number.
var untitled = new EpisodeMatcher(hunter, [new("Episode 59", null, null, 59)]);
Check("library without metadata", "Filler", untitled.Match("Episode 59", null, null, 59));

// A list date shared by two library episodes can't identify either of them.
var shared = new EpisodeMatcher(
    new Dictionary<int, FillerEntry> { [10] = new("First Half", D("2001-01-01"), "Filler") },
    [new("First Part", null, D("2001-01-01"), 11), new("Second Part", null, D("2001-01-01"), 12)]);
Check("date shared in the library", null, shared.Match("Second Part", null, D("2001-01-01"), null));

Console.WriteLine(failed == 0 ? "matcher: all checks passed" : $"matcher: {failed} failed");
return failed == 0 ? 0 : 1;
