# Fastest Top-10 Word Frequency Sprint

[![make.fun](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![rank](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/Zikri167/makefun-word-freq-b36d0636-v2/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![reward](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/Zikri167/makefun-word-freq-b36d0636-v2/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)

Entry for the make.fun bounty at https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636

The counting pass works directly on the input Buffer, one byte at a time,
and splits words into three lanes by length. Words of one to three letters
land in a flat array of direct counters: their slot number packs the
letters as base-27 digits, so slot order is already lexicographic order
and no hashing, probing, or string building happens for them at all.
Words of four to six letters pack exactly into five bits per letter and
use that packing as their identity in a custom open-addressing hash table,
so a repeat is confirmed by a single integer comparison. Only words of
seven letters or more pay for a rolling base-37 hash, and their table hits
are verified byte by byte up to 32 letters; beyond that, hash plus length
stands in for the word, since re-comparing thousands of shared-prefix
bytes on every occurrence would dominate the run. The table itself is one
Int32Array (identity, offset, length, count per slot), allocated lazily
the first time a long word appears, kept deliberately small, and doubled
with a rehash before it gets three-quarters full. When the scan ends, the
short-word counters fold into the table; if the text held nothing but
short words, no table is ever built
and selection runs on the direct counters alone.

Picking the winners avoids sorting the vocabulary. A ten-slot insertion
list finds the tenth-largest count, only the words above that threshold
get sorted, and the places left over go to the lexicographically smallest
words tied on the threshold, tracked with a bounded insertion list that
compares bytes in place. At most ten strings are ever materialised: the
answer lines themselves.

Run it with:

    node main.ts

In the grading layout it reads the single input file from /input and
writes the matching .out file to /output. With no /input directory it
falls back to reading stdin and writing stdout, which is handy for local
checks such as piping a sample file through it.
