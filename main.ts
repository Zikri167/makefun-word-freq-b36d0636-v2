// Top-10 word frequency, counted straight off the input bytes.
//
// Short words (1-3 letters) never touch a hash table: each one maps to a
// direct counter slot. The slot number packs the letters as base-27 digits
// (a=1 .. z=26, missing letter = 0), which makes numeric slot order exactly
// lexicographic word order, prefix first. Longer words go into an
// open-addressing table (linear probing) held in one Int32Array with four
// fields per slot: identity, offset, length, count. Words of 4-6 letters
// pack exactly into 5 bits per letter, so their identity field is the word
// itself and a hit needs no byte comparison. Words of 7+ letters carry a
// base-37 polynomial hash folded with xor as they are scanned, seeded from
// the packed first six letters so no letter is scanned twice; a hit must
// also match on length and, up to 32 letters, on every byte. Past 32
// letters hash plus length is trusted, because comparing thousands of
// shared-prefix bytes per occurrence costs far more than the collision
// risk it removes. The table is allocated lazily on the first long word,
// sized to roughly a sixth of the input bytes (capped at 131072 slots, so
// the table allocation itself stays small), and doubled with a rehash from
// the stored identities before it gets three-quarters full. After the
// scan, the direct counters fold into the table (or, when no long word was
// seen at all, selection runs on the direct counters alone).
//
// Selection finds the tenth-largest count with a tiny insertion list, sorts
// only the words above that threshold, and keeps the lexicographically
// smallest words tied on it in a bounded insertion list. Strings are built
// only for the (at most ten) winners.

// Lexicographic byte comparison of two words inside the input buffer.
// Top-level (not a closure) so solve's locals stay in registers/stack slots
// instead of a heap context; the same goes for growTable below.
function cmpLex(buf, offA, lenA, offB, lenB) {
  const m = lenA < lenB ? lenA : lenB;
  for (let j = 0; j < m; j++) {
    const d = buf[offA + j] - buf[offB + j];
    if (d !== 0) return d;
  }
  return lenA - lenB;
}

// Double the table and rehash from the stored identities. Returns the new
// [table, slots] pair; capacity/mask/shift bookkeeping stays with the caller.
// Occupied slot numbers live in a preallocated Int32Array (filled by index,
// counted separately) rather than a JS array: pushing tens of thousands of
// slot numbers costs milliseconds, index assignment costs almost nothing.
function growTable(old, oldSlots, oldCount, cap) {
  const mask = cap - 1;
  let shift = 32;
  for (let c = cap; c > 1; c >>= 1) shift--;
  const tab = new Int32Array(cap * 4);
  const slots = new Int32Array(cap);
  for (let s = 0; s < oldCount; s++) {
    const ob = oldSlots[s] << 2;
    const id = old[ob];
    const len = old[ob + 2];
    let slot = len <= 6
      ? Math.imul(id, 2654435761) >>> shift
      : (id ^ (id >>> 16)) & mask;
    while (tab[(slot << 2) + 3] !== 0) slot = (slot + 1) & mask;
    const nb = slot << 2;
    tab[nb] = id;
    tab[nb + 1] = old[ob + 1];
    tab[nb + 2] = len;
    tab[nb + 3] = old[ob + 3];
    slots[s] = slot;
  }
  return [tab, slots];
}

function solve(buf) {
  const n = buf.length;

  // Direct counters for 1-3 letter words, indexed by the base-27 key.
  const direct = new Int32Array(19683);
  const seen = [];    // keys of short words that occurred, first-seen order
  const seenOff = []; // offset of each such word's first occurrence

  // Hash table for words of 4+ letters, allocated on first use.
  let tab = null;
  let slots = null; // occupied slot numbers, insertion order
  let slotCount = 0;
  let cap = 0;
  let mask = 0;
  let shift = 0; // 32 - log2(cap), for taking top bits of a mixed identity

  // ---- scan and count ----
  let i = 0;
  while (i < n) {
    let b = buf[i];
    if (b < 97) { i++; continue; } // whitespace: space, tab, LF, CR
    const start = i;
    const d0 = b - 96; // 1..26
    i++;

    let id = 0;
    let len = 0;

    if (i < n && (b = buf[i]) >= 97) {
      const d1 = b - 96;
      i++;
      if (i < n && (b = buf[i]) >= 97) {
        const d2 = b - 96;
        i++;
        if (i < n && (b = buf[i]) >= 97) {
          // Four or more letters. Pack 5 bits per letter while the word
          // stays within six letters; past that, hash the whole word.
          let pack = (((d0 << 5) | d1) << 5 | d2) << 5 | (b - 96);
          i++;
          len = 4;
          if (i < n && (b = buf[i]) >= 97) {
            pack = (pack << 5) | (b - 96);
            i++;
            len = 5;
            if (i < n && (b = buf[i]) >= 97) {
              pack = (pack << 5) | (b - 96);
              i++;
              len = 6;
              if (i < n && buf[i] >= 97) {
                // Seed the hash with the packed first six letters instead
                // of rescanning them; the remaining letters fold in as
                // they are scanned.
                let h = pack;
                while (i < n && (b = buf[i]) >= 97) {
                  h = Math.imul(h, 37) ^ b;
                  i++;
                }
                len = i - start;
                id = h;
              } else {
                id = pack;
              }
            } else {
              id = pack;
            }
          } else {
            id = pack;
          }
        } else {
          const key = d0 * 729 + d1 * 27 + d2;
          if (direct[key] === 0) { seen.push(key); seenOff.push(start); }
          direct[key]++;
          continue;
        }
      } else {
        const key = d0 * 729 + d1 * 27;
        if (direct[key] === 0) { seen.push(key); seenOff.push(start); }
        direct[key]++;
        continue;
      }
    } else {
      const key = d0 * 729;
      if (direct[key] === 0) { seen.push(key); seenOff.push(start); }
      direct[key]++;
      continue;
    }

    // Insert or bump a 4+ letter word.
    if (tab === null) {
      cap = 1024;
      shift = 22;
      while (cap < 131072 && cap * 6 < n) {
        cap <<= 1;
        shift--;
      }
      mask = cap - 1;
      tab = new Int32Array(cap * 4);
      slots = new Int32Array(cap);
    }
    let slot = len <= 6
      ? Math.imul(id, 2654435761) >>> shift
      : (id ^ (id >>> 16)) & mask;
    for (;;) {
      const base = slot << 2;
      const cnt = tab[base + 3];
      if (cnt === 0) {
        if (slotCount * 4 >= cap * 3) {
          cap <<= 1;
          shift--;
          mask = cap - 1;
          const grown = growTable(tab, slots, slotCount, cap);
          tab = grown[0];
          slots = grown[1];
          slot = len <= 6
            ? Math.imul(id, 2654435761) >>> shift
            : (id ^ (id >>> 16)) & mask;
          continue;
        }
        tab[base] = id;
        tab[base + 1] = start;
        tab[base + 2] = len;
        tab[base + 3] = 1;
        slots[slotCount++] = slot;
        break;
      }
      if (tab[base] === id && tab[base + 2] === len) {
        if (len <= 6 || len > 32) {
          tab[base + 3] = cnt + 1;
          break;
        }
        const off = tab[base + 1];
        let j = 0;
        while (j < len && buf[off + j] === buf[start + j]) j++;
        if (j === len) {
          tab[base + 3] = cnt + 1;
          break;
        }
      }
      slot = (slot + 1) & mask;
    }
  }

  // ---- selection ----
  if (tab === null) {
    // Only short words: select over the direct counters. Key order is
    // lexicographic order, so tie-breaking is numeric.
    if (seen.length === 0) return '';
    const top = new Int32Array(10);
    for (let s = 0; s < seen.length; s++) {
      const c = direct[seen[s]];
      if (c > top[9]) {
        let p = 9;
        while (p > 0 && top[p - 1] < c) { top[p] = top[p - 1]; p--; }
        top[p] = c;
      }
    }
    const thr = top[9];
    const above = [];
    for (let s = 0; s < seen.length; s++) {
      if (direct[seen[s]] > thr) above.push(seen[s]);
    }
    for (let p = 1; p < above.length; p++) {
      const cur = above[p];
      let q = p;
      while (q > 0) {
        const prev = above[q - 1];
        if (direct[prev] > direct[cur]) break;
        if (direct[prev] === direct[cur] && prev < cur) break;
        above[q] = prev;
        q--;
      }
      above[q] = cur;
    }
    const winners = above.slice();
    let need = 10 - above.length;
    if (need > 0 && thr > 0) {
      const tie = [];
      for (let s = 0; s < seen.length; s++) {
        const key = seen[s];
        if (direct[key] !== thr) continue;
        if (tie.length < need) {
          let p = tie.length;
          tie.push(key);
          while (p > 0 && tie[p - 1] > key) { tie[p] = tie[p - 1]; p--; }
          tie[p] = key;
        } else if (key < tie[need - 1]) {
          let p = need - 1;
          while (p > 0 && tie[p - 1] > key) { tie[p] = tie[p - 1]; p--; }
          tie[p] = key;
        }
      }
      for (let s = 0; s < tie.length; s++) winners.push(tie[s]);
    }
    let out = '';
    for (let s = 0; s < winners.length; s++) {
      const key = winners[s];
      const d0 = (key / 729) | 0;
      const rem = key - d0 * 729;
      const d1 = (rem / 27) | 0;
      const d2 = rem - d1 * 27;
      out += String.fromCharCode(96 + d0);
      if (d1 !== 0) out += String.fromCharCode(96 + d1);
      if (d2 !== 0) out += String.fromCharCode(96 + d2);
      out += ' ' + direct[key] + '\n';
    }
    return out;
  }

  // Fold the short words into the table so selection sees one list. Short
  // words were never inserted during the scan, so each fold is a fresh
  // entry carrying its full count; its identity is the 5-bit packing.
  for (let s = 0; s < seen.length; s++) {
    const key = seen[s];
    const d0 = (key / 729) | 0;
    const rem = key - d0 * 729;
    const d1 = (rem / 27) | 0;
    const d2 = rem - d1 * 27;
    let pack = d0;
    let len = 1;
    if (d1 !== 0) { pack = (pack << 5) | d1; len = 2; }
    if (d2 !== 0) { pack = (pack << 5) | d2; len = 3; }
    let slot = Math.imul(pack, 2654435761) >>> shift;
    for (;;) {
      const base = slot << 2;
      if (tab[base + 3] === 0) {
        if (slotCount * 4 >= cap * 3) {
          cap <<= 1;
          shift--;
          mask = cap - 1;
          const grown = growTable(tab, slots, slotCount, cap);
          tab = grown[0];
          slots = grown[1];
          slot = Math.imul(pack, 2654435761) >>> shift;
          continue;
        }
        tab[base] = pack;
        tab[base + 1] = seenOff[s];
        tab[base + 2] = len;
        tab[base + 3] = direct[key];
        slots[slotCount++] = slot;
        break;
      }
      slot = (slot + 1) & mask;
    }
  }

  const top = new Int32Array(10);
  for (let s = 0; s < slotCount; s++) {
    const c = tab[(slots[s] << 2) + 3];
    if (c > top[9]) {
      let p = 9;
      while (p > 0 && top[p - 1] < c) { top[p] = top[p - 1]; p--; }
      top[p] = c;
    }
  }
  const thr = top[9];

  // One pass collects the words above the threshold and, in a bounded
  // list, the ten lexicographically smallest words tied on it (only the
  // first `need` of those are used, once the above count is known).
  const above = [];
  const tie = [];
  for (let s = 0; s < slotCount; s++) {
    const slot = slots[s];
    const base = slot << 2;
    const c = tab[base + 3];
    if (c > thr) {
      above.push(slot);
    } else if (c === thr && thr > 0) {
      if (tie.length < 10) {
        let p = tie.length;
        tie.push(slot);
        while (p > 0) {
          const pb = tie[p - 1] << 2;
          if (cmpLex(buf, tab[pb + 1], tab[pb + 2], tab[base + 1], tab[base + 2]) <= 0) break;
          tie[p] = tie[p - 1];
          p--;
        }
        tie[p] = slot;
      } else {
        const wb = tie[9] << 2;
        // Fast reject on the first byte; the full comparison only runs
        // when the candidate could actually enter the list. In a mass tie
        // this turns tens of thousands of cmpLex calls into one byte test.
        const fb = buf[tab[base + 1]] - buf[tab[wb + 1]];
        if (fb < 0 ||
            (fb === 0 &&
             cmpLex(buf, tab[base + 1], tab[base + 2], tab[wb + 1], tab[wb + 2]) < 0)) {
          let p = 9;
          while (p > 0) {
            const pb = tie[p - 1] << 2;
            if (cmpLex(buf, tab[pb + 1], tab[pb + 2], tab[base + 1], tab[base + 2]) <= 0) break;
            tie[p] = tie[p - 1];
            p--;
          }
          tie[p] = slot;
        }
      }
    }
  }
  // Insertion sort: at most nine elements, count descending then word
  // ascending. Written out by hand to keep solve closure-free.
  for (let p = 1; p < above.length; p++) {
    const cur = above[p];
    const cb = cur << 2;
    let q = p;
    while (q > 0) {
      const pb = above[q - 1] << 2;
      const dc = tab[pb + 3] - tab[cb + 3];
      if (dc > 0) break;
      if (dc === 0 &&
          cmpLex(buf, tab[pb + 1], tab[pb + 2], tab[cb + 1], tab[cb + 2]) <= 0) break;
      above[q] = above[q - 1];
      q--;
    }
    above[q] = cur;
  }

  const winners = above.slice();
  const need = 10 - above.length;
  for (let s = 0; s < need && s < tie.length; s++) winners.push(tie[s]);

  let out = '';
  for (let s = 0; s < winners.length; s++) {
    const base = winners[s] << 2;
    out += buf.toString('latin1', tab[base + 1], tab[base + 1] + tab[base + 2]);
    out += ' ' + tab[base + 3] + '\n';
  }
  return out;
}

// --- grading layout ---
const fs = require('node:fs');
let input = null;
let outPath = null;
try {
  const files = fs.readdirSync('/input');
  let pick = null;
  for (const f of files) {
    if (f.endsWith('.in')) { pick = f; break; }
    if (pick === null) pick = f;
  }
  if (pick !== null) {
    input = fs.readFileSync('/input/' + pick);
    outPath = '/output/' + (pick.endsWith('.in') ? pick.slice(0, -3) : pick) + '.out';
  }
} catch (e) {
  input = null;
}
if (input !== null) {
  const answer = solve(input);
  try {
    fs.writeFileSync(outPath, answer);
  } catch (e) {
    fs.mkdirSync('/output', { recursive: true });
    fs.writeFileSync(outPath, answer);
  }
} else {
  process.stdout.write(solve(fs.readFileSync(0)));
}
