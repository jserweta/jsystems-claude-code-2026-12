import "server-only";

// AC-59 enforced in code (ADR-004 §3.1): an ambiguous time word without an explicit period
// disables the SQL tools for the turn, so the model can only ask a clarifying question.
// Matching is Unicode-aware: JS `\b` is ASCII-only and would match "maj" inside "mają".

const L = "(?<![\\p{L}\\p{N}])"; // left word boundary (letters incl. Polish diacritics)
const R = "(?![\\p{L}\\p{N}])"; // right word boundary
const re = (body: string) => new RegExp(`${L}(?:${body})${R}`, "iu");

const AMBIGUOUS = [re("ostatnio"), re("niedawno"), re("ostatnimi czasy"), re("w ostatnim czasie")];

const MONTH_FORMS = [
  "styczeń|stycznia|styczniu",
  "luty|lutego|lutym",
  "marzec|marca|marcu",
  "kwiecień|kwietnia|kwietniu",
  "maj|maja|maju",
  "czerwiec|czerwca|czerwcu",
  "lipiec|lipca|lipcu",
  "sierpień|sierpnia|sierpniu",
  "wrzesień|września|wrześniu",
  "październik|października|październiku",
  "listopad|listopada|listopadzie",
  "grudzień|grudnia|grudniu",
].join("|");

const EXPLICIT = [
  re(MONTH_FORMS),
  re("(?:19|20)\\d{2}"), // a year
  re("\\d{4}-\\d{2}(?:-\\d{2})?"), // an ISO date or month
  re("\\d{1,2}[./]\\d{1,2}(?:[./]\\d{2,4})?"), // a dotted / slashed date
  re("q[1-4]"), // Q1–Q4
  re("(?:pierwsz\\p{L}*|drug\\p{L}*|trzec\\p{L}*|czwart\\p{L}*|i|ii|iii|iv|ostatni\\p{L}*\\s+pełn\\p{L}*|ostatni\\p{L}*|poprzedni\\p{L}*|bieżąc\\p{L}*|tym)\\s+kwarta\\p{L}*"),
  re("kwarta\\p{L}*\\s+(?:19|20)\\d{2}"),
  re("ostatni\\p{L}*\\s+\\d+\\s+(?:dni\\p{L}*|dzie\\p{L}*|tygod\\p{L}*|miesi\\p{L}*|lat\\p{L}*|rok\\p{L}*)"),
  re("ostatni\\p{L}*\\s+(?:miesiąc\\p{L}*|miesiac\\p{L}*|tydzień|tydzien|rok\\p{L}*)"),
  re("w tym (?:roku|miesiącu|miesiacu|tygodniu)"),
  re("od\\s+(?:początku|poczatku)"),
];

/** True when the message uses an ambiguous period word and names no explicit period. */
export function detectAmbiguousPeriod(text: string): boolean {
  if (!AMBIGUOUS.some((r) => r.test(text))) return false;
  return !EXPLICIT.some((r) => r.test(text));
}
