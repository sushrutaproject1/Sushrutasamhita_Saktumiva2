/* The search page. Everything runs in the browser, on the files that
   build-search-index makes (search/index/<sthāna>.json):

   { pages:    [[text id, address of the reading page], ...],
     passages: [["SS.5.1.4", [entry, ...]], ...] }
   entry = [index in pages, text, folio or page where it starts,
            [[offset, folio and line that begins there], ...],
            text before the scribe's correction, if different,
            1 if the text has no number of its own (e.g. a colophon)]      */
(function () {
  "use strict";

  var DATA = window.SEARCH_DATA || { sthanas: [], texts: [] };
  var ROOT = window.SEARCH_ROOT;
  var STEP = 200;          // passages shown at a time
  var LONG = 320;          // longer texts are shown as an extract
  var CONTEXT = 110;       // letters each side of a hit in an extract

  var $ = function (id) { return document.getElementById(id); };
  var form = $("search-form"), qInput = $("q"), sthanaSel = $("sthana");
  var spellBox = $("spelling"), foldBox = $("fold");
  var statusEl = $("search-status"), resultsEl = $("search-results"), hintEl = $("search-hint");
  var textBoxes = Array.prototype.slice.call(form.querySelectorAll('input[name="text"]'));
  var TEXT = {}, RANK = {};
  DATA.texts.forEach(function (t, i) { TEXT[t.id] = t; RANK[t.id] = i; });

  /* ---- Letters ----------------------------------------------------- */

  // Removes diacritics, one letter for one letter, so that positions in
  // the result are positions in the original.
  function foldText(s) {
    return s.replace(/[^\x00-\x7f]/g, function (c) {
      var f = c.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      return f.length === 1 ? f : c;
    });
  }

  // Spelling differences to ignore, applied in this order. The first four
  // clean the text; the others follow the collation filters used for the
  // edition's apparatus (editor.config.json), and the script notes in the
  // manuscript files (b/v and ś/s are not distinguished).
  var RULES = [
    [/m\u0310|ṁ/g, "ṃ"], [/[ᳵᳶ]/g, "ḥ"], [/ê/g, "e"], [/ô/g, "o"], [/î/g, "i"], [/û/g, "u"], [/ẏ/g, "y"],
    [/['’‘]/g, ""],                                     // avagraha
    [/[^\p{L}\p{M}…]+/gu, " "],                         // daṇḍas, numbers, signs
    [/([kgcjṭḍtdpb])\1(?=h)/g, "$1"],                   // arddha = ardha, gacchati = gachati
    [/(?<=r ?)([kgcjṭḍṇtdnpbmyvlśs])\1/g, "$1"],        // sarvva = sarva
    [/tt(?=[rvy])/g, "t"],                              // mūttra = mūtra, tattva = tatva
    [/m(?= )/g, "ṃ"],                                   // final m
    [/[mnṅñṇ](?= ?[kgcjṭḍtdpbśṣs])/g, "ṃ"],             // sañjñā = saṃjñā
    [/[mn](?= ?[mn])/g, "ṃ"],                           // sannipāta = saṃnipāta
    [/b(?!h)/g, "v"], [/ś/g, "s"],
    [/s(?= ?s)|ṣ(?= ?ṣ)/g, "ḥ"],                        // nissāra = niḥsāra
    [/ /g, ""]
  ];

  // Returns the simplified text, and for each of its letters the place in
  // the original where it starts (from) and ends (to).
  function simplify(s) {
    var from = [], to = [], i;
    var t = s.toLowerCase();
    if (t.length !== s.length) t = s;
    for (i = 0; i < t.length; i++) { from.push(i); to.push(i + 1); }
    RULES.forEach(function (rule) {
      var re = rule[0], out = "", f = [], e = [], last = 0, m, k, r;
      re.lastIndex = 0;
      while ((m = re.exec(t)) !== null) {
        for (k = last; k < m.index; k++) { f.push(from[k]); e.push(to[k]); }
        r = rule[1] === "$1" ? m[1] : rule[1];
        out += t.slice(last, m.index) + r;
        last = m.index + m[0].length;
        if (r) { f.push(from[m.index]); e.push(to[last - 1]); }
      }
      if (!last) return;
      for (k = last; k < t.length; k++) { f.push(from[k]); e.push(to[k]); }
      t = out + t.slice(last);
      from = f; to = e;
    });
    return { text: t, from: from, to: to };
  }

  function escapeRegex(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }

  function buildRegex(o) {
    var q = o.q.normalize("NFC");
    if (o.mode === "regex") return new RegExp(o.fold ? foldText(q) : q, "gi");
    if (!o.spelling) return new RegExp(escapeRegex(o.fold ? foldText(q) : q), "gi");
    var s = simplify(q).text;
    if (!s) return null;
    // A nasal at the end of the query: what follows it in the text is not
    // known, so any nasal will do.
    var nasal = /[mnṃṅñṇ]$/.test(s);
    if (nasal) s = s.slice(0, -1);
    s = escapeRegex(s) + (nasal ? "[mnṃṅñṇ]" : "");
    return new RegExp(o.fold ? foldText(s) : s, "gi");
  }

  /* ---- Searching --------------------------------------------------- */

  var simplified = new Map();      // text -> simplify(text), kept between searches

  // All hits in a text, as [start, end] in the original
  function hitsIn(text, re, o) {
    var hay = text, s = null, hits = [], m;
    if (o.spelling && o.mode === "plain") {
      s = simplified.get(text);
      if (!s) simplified.set(text, s = simplify(text));
      hay = s.text;
    }
    if (o.fold) hay = foldText(hay);
    re.lastIndex = 0;
    while ((m = re.exec(hay)) !== null) {
      if (!m[0].length) { re.lastIndex++; continue; }
      var a = m.index, b = a + m[0].length;
      hits.push(s ? [s.from[a], s.to[b - 1]] : [a, b]);
    }
    return hits;
  }

  function searchSthana(data, re, o) {
    var found = [];
    data.passages.forEach(function (p) {
      var rows = [];
      p[1].forEach(function (entry) {
        var tid = data.pages[entry[0]][0];
        if (o.texts.indexOf(tid) < 0) return;
        var hits = hitsIn(entry[1], re, o), before = false;
        if (!hits.length && entry[4]) {
          hits = hitsIn(entry[4], re, o);
          before = true;
        }
        if (hits.length) rows.push({ entry: entry, tid: tid, hits: hits, before: before });
      });
      if (rows.length) found.push({ id: p[0], all: p[1], rows: rows, data: data });
    });
    return found;
  }

  var loading = {};
  function load(s) {
    if (!loading[s.code]) {
      loading[s.code] = fetch(ROOT + "search/index/" + s.code + ".json?v=" + s.v, { cache: "force-cache" })
        .then(function (r) {
          if (!r.ok) throw new Error("HTTP " + r.status);
          return r.json();
        });
      loading[s.code].catch(function () { delete loading[s.code]; });
    }
    return loading[s.code];
  }

  /* ---- Showing results --------------------------------------------- */

  function esc(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  function count(n, one, many) { return n.toLocaleString("en") + " " + (n === 1 ? one : many); }

  function marked(text, hits) {
    var whole = text.length <= LONG || !hits.length, html = "", pos = 0;
    hits.forEach(function (h, i) {
      if (!whole) {
        var from = Math.max(pos, h[0] - CONTEXT);
        if (from > pos) {
          var sp = text.indexOf(" ", from);
          from = sp >= 0 && sp < h[0] ? sp + 1 : from;
          html += (i ? esc(text.slice(pos, Math.min(from, pos + CONTEXT))) : "") + " … ";
          pos = from;
        }
      }
      html += esc(text.slice(pos, h[0])) + "<mark>" + esc(text.slice(h[0], h[1])) + "</mark>";
      pos = h[1];
    });
    var end = whole ? text.length : Math.min(text.length, pos + CONTEXT);
    if (end < text.length && text.indexOf(" ", end) > 0) end = text.indexOf(" ", end);
    return html + esc(text.slice(pos, end)) + (end < text.length ? " …" : "");
  }

  function placeOf(entry, offset) {
    var place = entry[2] || "";
    (entry[3] || []).forEach(function (b) { if (b[0] <= offset) place = b[1]; });
    return place;
  }

  function rowHtml(data, entry, hits, before, id) {
    var page = data.pages[entry[0]], t = TEXT[page[0]];
    var isNote = page[0] === "notes";
    var place = placeOf(entry, before || !hits.length ? 0 : hits[0][0]);
    var extra = (before ? "before correction" : "") + (entry[5] ? "follows this passage" : "");
    return '<li><a class="sig" href="' + esc(ROOT + page[1] + "#" + id) + '" title="' + esc(t.name) +
      ": open " + esc(id) + '">' + esc(t.siglum) + '</a><span class="reading' + (isNote ? " reading-note" : "") + '"' +
      (isNote ? "" : ' lang="sa-Latn"') + ">" + marked(before ? entry[4] : entry[1], hits) +
      (extra ? ' <i lang="en">(' + extra + ")</i>" : "") +
      (place ? ' <span class="place" lang="en">' + esc(place) + "</span>" : "") + "</span></li>";
  }

  function passageHtml(f, i) {
    var others = f.all.length - f.rows.length;
    return '<div class="passage"><h4>' + esc(f.id.replace(/^SS\./, "")) +
      (others ? ' <button type="button" class="others" data-i="' + i + '">Show all versions</button>' : "") +
      '</h4><ul>' + f.rows.map(function (r) { return rowHtml(f.data, r.entry, r.hits, r.before, f.id); }).join("") +
      "</ul></div>";
  }

  var found = [], shown = STEP;

  function draw(o, done, of, failed) {
    found = [];
    var perText = {}, total = 0;
    o.results.forEach(function (r) { if (r) found = found.concat(r); });
    found.forEach(function (f) {
      f.rows.forEach(function (r) {
        perText[r.tid] = (perText[r.tid] || 0) + r.hits.length;
        total += r.hits.length;
      });
    });
    var ignoring = [];
    if (o.spelling && o.mode === "plain") ignoring.push("scribal spelling");
    if (o.fold) ignoring.push("diacritics");
    statusEl.textContent = (done < of ? "Loading… " : "") +
      (total ? count(total, "match", "matches") + " in " + count(found.length, "passage", "passages")
             : done < of ? "" : "No matches") +
      (total || done === of ? (ignoring.length ? ", ignoring " + ignoring.join(" and ") : "") + "." : "") +
      (failed.length ? " Could not load: " + failed.join(", ") + "." : "");

    var html = "";
    if (total) {
      html += '<ul class="tally" aria-label="Matches by text">' + Object.keys(perText)
        .sort(function (a, b) { return RANK[a] - RANK[b]; })
        .map(function (id) {
          return '<li title="' + esc(TEXT[id].name) + '"><span class="sig">' + esc(TEXT[id].siglum) + "</span> " +
            perText[id].toLocaleString("en") + "</li>";
        }).join("") + "</ul>";
    }
    var sthana = "", chapter = "";
    found.slice(0, shown).forEach(function (f, i) {
      var p = f.id.split(".");
      if (p[1] !== sthana) {
        sthana = p[1]; chapter = "";
        var s = DATA.sthanas.filter(function (x) { return x.code === sthana; })[0];
        html += "<h2>" + esc(s ? s.name : sthana) + "</h2>";
      }
      if (p[2] !== chapter) {
        chapter = p[2];
        html += "<h3>" + (/^\d+$/.test(chapter) ? "Adhyāya " + chapter : "Colophon") + "</h3>";
      }
      html += passageHtml(f, i);
    });
    if (found.length > shown) {
      html += '<p><button type="button" id="more">Show more (' + (found.length - shown).toLocaleString("en") +
        " passages left)</button></p>";
    }
    resultsEl.innerHTML = html;
  }

  var serial = 0, current = null;

  function run(o) {
    var mine = ++serial, re, failed = [], done = 0;
    current = null; found = []; shown = STEP;
    resultsEl.innerHTML = ""; statusEl.textContent = "";
    if (!o.q) return;
    if (!o.texts.length) { statusEl.textContent = "Tick at least one text."; return; }
    try { re = buildRegex(o); } catch (err) { statusEl.textContent = err.message; return; }
    if (!re) { statusEl.textContent = "Type at least one letter, or untick “Scribal spelling and word spaces”."; return; }
    var list = DATA.sthanas.filter(function (s) { return !o.sthana || s.code === o.sthana; });
    o.results = [];
    current = function () { draw(o, done, list.length, failed); };
    statusEl.textContent = "Loading…";
    list.forEach(function (s, i) {
      load(s).then(function (data) {
        if (mine === serial) o.results[i] = searchSthana(data, re, o);
      }).catch(function () { failed.push(s.name); }).then(function () {
        if (mine !== serial) return;
        done++;
        current();
      });
    });
  }

  resultsEl.addEventListener("click", function (e) {
    var b = e.target;
    if (b.id === "more") { shown += STEP; current(); return; }
    if (!b.classList.contains("others")) return;
    var f = found[+b.getAttribute("data-i")];
    b.parentNode.parentNode.querySelector("ul").innerHTML = f.all.map(function (entry) {
      var r = f.rows.filter(function (x) { return x.entry === entry; })[0];
      return rowHtml(f.data, entry, r ? r.hits : [], r ? r.before : false, f.id);
    }).join("");
    b.remove();
  });

  /* ---- The form ---------------------------------------------------- */

  function getMode() { return form.querySelector('input[name="mode"]:checked').value; }

  function hint() {
    var regex = getMode() === "regex", bits = [];
    spellBox.disabled = regex;
    if (regex) bits.push("JavaScript regular expressions, e.g. vāt[aā] or pit+a. The texts are searched exactly as spelled.");
    else if (spellBox.checked) bits.push("sarva also finds sarvva, saṃjñā finds sañjñā, bala finds vala, śoṇita finds sonita.");
    if (foldBox.checked) bits.push("dosa also finds doṣa.");
    hintEl.textContent = bits.join(" ");
  }

  function setTexts(on) { textBoxes.forEach(function (b) { b.checked = on; }); }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    var o = {
      q: qInput.value.trim().replace(/\s+/g, " "), mode: getMode(), sthana: sthanaSel.value,
      spelling: spellBox.checked, fold: foldBox.checked,
      texts: textBoxes.filter(function (b) { return b.checked; }).map(function (b) { return b.value; })
    };
    var p = new URLSearchParams();
    p.set("q", o.q);
    if (o.sthana) p.set("sthana", o.sthana);
    if (o.mode === "regex") p.set("mode", "regex");
    if (!o.spelling) p.set("spelling", "exact");
    if (o.fold) p.set("fold", "1");
    if (o.texts.length < textBoxes.length) p.set("texts", o.texts.join(","));
    history.replaceState(null, "", "?" + p);
    run(o);
  });
  form.addEventListener("change", hint);
  $("texts-all").addEventListener("click", function () { setTexts(true); });
  $("texts-none").addEventListener("click", function () { setTexts(false); });

  // From the address: links, bookmarks and the search box on the home page
  var params = new URLSearchParams(location.search);
  qInput.value = params.get("q") || "";
  sthanaSel.value = params.get("sthana") || "";
  if (sthanaSel.selectedIndex < 0) sthanaSel.value = "";
  if (params.get("mode") === "regex") form.querySelector('input[value="regex"]').checked = true;
  spellBox.checked = params.get("spelling") !== "exact";
  foldBox.checked = params.get("fold") === "1";
  if (params.has("texts")) {
    var want = params.get("texts").split(",");
    textBoxes.forEach(function (b) { b.checked = want.indexOf(b.value) >= 0; });
  }
  hint();
  if (qInput.value.trim()) form.requestSubmit();
  else {
    qInput.focus();
    DATA.sthanas.forEach(function (s) { load(s).catch(function () {}); });
  }
})();
