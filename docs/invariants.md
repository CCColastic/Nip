# Nib invariants and counterexamples

The local history through `e26c67d` has six commits. The application arrived in
`1ee55f4` and most subsequent behavior arrived together in `f253f2b`.
The download link correction in `f217f06` concerns the repository name.
There were no closed GitHub issues or pull requests in the search results.
This limits what can be reconstructed about past fixes.

## Proofs for the application model

These arguments concern successful operations, distinct card and request IDs,
finite numeric sort keys, and the stated browser and database contracts. They
do not establish correctness of the operating system, WebView, or model providers.

**Identity under save, delete and undo.** Let R be the sequence of cards with
unique IDs. Removing every element whose ID is k leaves zero occurrences of k
and preserves all other multiplicities. Save and undo then append exactly one
card with ID k. Sorting is a permutation. By induction, each completed serial
operation preserves uniqueness. SQLite enforces the base case with its primary
key. Saving a new card sets the editor's ID to the saved ID, so its next save
replaces the same card.

**Independent actions.** Let U(k,v) set only field k of an existing card to v.
For distinct fields j and k, U(j,w) and U(k,v) commute. Both compositions
set j to w, k to v, and preserve every other coordinate. The SQL update
addresses a single column. After each await, the UI merges that one field
into the current record without yielding again. Thus either completion
order yields the same values for pin, favorite and last use, provided there
is no intervening deletion, full save or competing write to the same field.

**Search order.** The sort key is the descending triple (pinned, used, updated).
For unequal triples the first unequal coordinate determines the sign of the
comparator. Equal triples retain input order under stable sort. For fixed
predicates, filtering retains the relative order of every surviving pair.
Consequently sorting once before filtering and sorting after filtering produce
the same sequence, including ties. Reusing an equal-length result whose card
references agree at every index preserves that sequence.

**Grid addressing.** For n matches and n > 0, clamping any integer selection
to [0, n−1] yields a valid index i. Euclidean division gives exactly one pair
q, r with i = 12q + r and 0 ≤ r < 12. Since i < n, group q exists and
r < min(12, n−12q). Mounting that group renders the requested card at r,
including in a partial final group. Twelve is even, so no group boundary
splits a two-card row. For n = 0 the arrow handler returns before addressing
a group and Enter has no card to copy.

**History.** Starting with empty history, prepending a nonempty term after
removing all its occurrences preserves uniqueness. Taking the first eight
cannot add duplicates or exceed the limit. Removing an entry preserves both
properties. Empty searches leave history unchanged.

**Work area.** On one axis let p be the integer origin, s > 0 the integer
extent and d the rounded size capped at s. Clamping the top-left coordinate
to [p, p+s−d] and rounding stays inside this interval because its endpoints
are integers. For a contained orb with left x and width w and a panel of
width W ≥ w, x+w−W ≤ p+s−W. Taking max(p, x+w−W) thus gives the closest
legal right alignment. On the vertical axis min(y, p+s−H) is legal because
both arguments are at least p. This assumes the work area stays fixed during
placement and the window manager honors the requested rectangle.

**Prompt substitution.** The parser requires exactly one literal marker.
Every accepted template therefore decomposes uniquely into prefix, marker
and suffix. A single literal replacement returns prefix + request + suffix.
Inserted markers are never scanned again. The blank check only uses the
trimmed value as a predicate and returns the original text on success.

**Stream ownership.** A new request assigns a distinct ID before awaiting
the model. Cancellation clears it. Each chunk, queued frame, result and
error checks that ID before writing the draft. JavaScript runs the check and
write in the same synchronous turn. Therefore no callback belonging to an
invalidated ID can write into its successor. In Rust, comparing and clearing
the active ID under one mutex prevents an older completion from clearing a
newer sender. This does not guarantee that the provider stops processing.

## Counterexamples and limits

- The old migration discarded extra JSON fields. A copy of the legacy stock
  prompt with an added `"notes": null` was deserialized as stock and replaced.
  The regression test failed on that input. The migration now rejects unknown
  fields and preserves that file byte for byte.
- A small match set does not bound search time. A missing substring in every
  body still requires a scan. Virtualization reduces mounted content, while
  the app retains all card data and one container per twelve results.
- A saved card need not remain visible. Changing its only matching label
  removes it from a filtered result. Back then returns focus to search.
- Before the change, two concurrent actions could conflict. Given two writes derived from the
  same snapshot (favorite = 0, pinned = 0), one can save (1, 0) and the other
  (0, 1). Whole-row replacement lost the first change. The regression test
  now exercises both orders and both initial flag values on in-memory SQLite.
  Two full editor saves still have last-write semantics.

## Performance results

Local Windows x64 measurements compare the frontend at `e26c67d` with the
optimized source build. Times are medians of five samples per workload.

| Measure | Baseline | Optimized |
| --- | ---: | ---: |
| Search retaining all 2,000 cards | 651.1 ms | 1.1 ms |
| Search changing the result set | 337.5 ms | 4.1 ms |
| Arrow key navigation | 590.8 ms | 0.2 ms |
| Edge renderer working set | 393.1 MB | 128.4 MB |
| Windows installer | 303.16 MB | 2.73 MB |
| Standalone executable | 19.67 MB | 6.90 MB |

The installer comparison uses the published 0.5.1 offline installer and the
new default installer, which downloads WebView2 if missing. The offline
build option retains that payload. Renderer memory fell by 67%. Production
source went from 2,740 to 2,733 lines excluding tests. The 100× memory
reduction and 50% source reduction targets remain open.

## Repeatable checks

Run `npm test` on Windows with Edge installed. It builds the frontend, checks
generated libraries against a full-list oracle, exercises the editor, and
simulates 18 monitor configurations and cancelled streams. Run
`cargo test --locked --manifest-path src-tauri/Cargo.toml` for generated
whitespace, template, migration and endpoint cases plus the eleven cloud
presets against loopback servers. The desktop bridge in the browser tests
is simulated. These finite checks complement the arguments above.

Run `node tests/benchmark.mjs dist` after building, or supply a saved baseline
build directory. The benchmark seeds 2,000 synthetic cards, disables view
transitions in both builds, measures five synchronous input-to-layout samples
per workload, and reports the test Edge renderers' summed working set after
garbage collection. It excludes painting, native desktop processes and network
time. The broad queries keep all results, while the changing queries narrow
and widen the list.
