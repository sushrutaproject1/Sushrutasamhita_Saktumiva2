/*
 * The English translation on the provisional edition pages, in a window that
 * stays closed until the reader presses its button. render-html adds this
 * file to every page made with edition.xsl. The TEI files are not involved.
 *
 * The text comes from assets/translation/, see make-translation-files. The
 * button appears only if one of the chapters on the page is there.
 *
 * The window shows the passage near the top of the screen and changes as the
 * reader scrolls. Clicking on a passage shows that one, until it is out of
 * sight.
 */
const DATA = new URL('../translation/', import.meta.url);

const CSS = `
#translationbutton {
    box-sizing: border-box;
    width: 34px;
    height: 36px;
    padding: 0;
    font: 600 0.95em/1 Brill, Georgia, serif;
    color: inherit;
    background: rgba(255,255,248,0.6);
    border: 1px solid transparent;
    border-radius: 0.2rem;
    box-shadow: -2px 3px 6px rgba(0,0,0,0.4);
    cursor: pointer;
}
#translationbutton[aria-expanded="true"] { background: #ffe0b3; }
@media (hover: hover) and (pointer: fine) { #translationbutton:hover { background: #ff9900; } }
#translationwindow {
    position: fixed;
    z-index: 50;
    right: 16px;
    bottom: 16px;
    width: 440px;
    height: 46vh;
    min-width: 260px;
    min-height: 140px;
    max-width: calc(100vw - 16px);
    max-height: calc(100vh - 16px);
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    resize: both;
    background: #fffff8;
    color: #111;
    border: 1px solid #bbb;
    border-radius: 4px;
    box-shadow: 0 4px 18px rgba(0,0,0,0.25);
    font: 1.1rem/1.45 Brill, Palatino, Georgia, serif;
    hyphens: manual;
}
#translationwindow[hidden] { display: none; }
#translationwindow header {
    display: flex;
    align-items: baseline;
    gap: 0.6em;
    padding: 0.35em 0.4em 0.35em 0.9em;
    border-bottom: 1px solid #ddd;
    cursor: move;
    touch-action: none;
    user-select: none;
}
#translationwindow header b { flex: 1; font-weight: 600; }
#translationwindow header button { font: inherit; line-height: 1; padding: 0.2em 0.5em; border: 0; background: none; color: inherit; cursor: pointer; }
#translationtext { flex: 1; min-height: 0; overflow-y: auto; overflow-wrap: break-word; padding: 0.6em 0.9em; }
#translationtext p { margin: 0 0 0.5em; }
#translationtext .t-quote { margin-left: 1.6em; }
#translationtext .t-li { margin-left: 1.2em; }
#translationtext .t-li::before { content: '•'; float: left; margin-left: -1em; }
#translationtext .t-heading { font-style: italic; color: #666; }
#translationtext .t-label, #translationtext .t-muted { color: #666; }
#translationtext .t-label { font-size: 0.85em; }
#translationtext .t-em, #translationtext .t-dev { font-style: italic; }
#translationtext .t-b { font-weight: 600; }
#translationtext [title] { cursor: help; }
#translationtext .t-fn { font: inherit; font-size: 0.72em; line-height: 1; position: relative; top: -0.4em; padding: 0 2px; border: 0; background: none; color: #a94700; cursor: pointer; }
#translationtext .t-notes { border-top: 1px solid #ddd; margin-top: 0.8em; padding-top: 0.6em; font-size: 0.88em; }
#translationtext .t-note { display: grid; grid-template-columns: 1.7em 1fr; }
#translationtext .t-note > span { color: #a94700; }
#translationtext .t-note.lit { background: #ffe0b3; }
.text-block.translated-here { box-shadow: -8px 0 0 -5px #ff9900; }
@media (max-width: 700px) {
    #translationwindow { left: 0 !important; top: auto !important; right: 0; bottom: 0; width: 100% !important; max-width: none; height: 40vh !important; resize: none; border-radius: 0; }
    #translationwindow header { cursor: default; }
}
@media print { #translationwindow { display: none; } }`;

const el = (tag, props = {}, ...children) => {
    const e = document.createElement(tag);
    for(const [k, v] of Object.entries(props)) if(v !== null) e.setAttribute(k, v);
    e.append(...children);
    return e;
};
const getJSON = async name => {
    const r = await fetch(new URL(name, DATA));
    if(!r.ok) throw new Error(`${name}: ${r.status}`);
    return r.json();
};
const chapterOf = id => id.match(/^SS\.(\d+\.\d+)\./)?.[1];

// ---- the translation: nested lists of text, never HTML
const run = (r, notes) => {
    if(typeof r === 'string') return r;
    const [cls, inner, title] = r;
    if(cls === 'br') return el('br');
    if(cls === 'fn') {
        const b = el('button', { class: 't-fn', type: 'button', 'aria-label': `Note ${inner}` }, String(inner));
        b.addEventListener('click', () => {
            for(const n of notes) n.classList.remove('lit');
            notes[inner - 1].classList.add('lit');
            notes[inner - 1].scrollIntoView({ block: 'nearest' });
        });
        return b;
    }
    return el(cls === 'sup' ? 'sup' : 'span', { class: cls ? `t-${cls}` : null, title: title || null },
        ...inner.map(x => run(x, notes)));
};
const block = (b, notes) => el('p', { class: `t-${b.kind}` }, ...b.runs.map(r => run(r, notes)));

const showItem = it => {
    const notes = it.notes.map((n, i) => el('div', { class: 't-note' },
        el('span', {}, String(i + 1)), el('div', {}, ...n.map(b => block(b, [])))));
    const out = it.headings.map(h => el('p', { class: 't-heading' }, ...h.map(r => run(r, []))));
    // where the translation takes several passages together
    if(it.label) out.push(el('p', { class: 't-label' }, `Passages ${it.label}`));
    out.push(...it.blocks.map(b => block(b, notes)));
    if(notes.length) out.push(el('div', { class: 't-notes' }, ...notes));
    return out;
};

const init = async () => {
    const container = document.getElementById('recordcontainer');
    const buttons = document.getElementById('buttoncontainer');
    if(!container || !buttons) return;
    const passages = [...container.querySelectorAll('.text-block[id^="SS."]')];
    let chapters;
    try { chapters = new Set((await getJSON('index.json')).chapters); }
    catch { return; }
    if(!passages.some(p => chapters.has(chapterOf(p.id)))) return;

    document.head.append(el('style', {}, CSS));
    const button = el('button', { id: 'translationbutton', type: 'button', lang: 'en', title: 'English translation',
        'aria-label': 'English translation', 'aria-expanded': 'false', 'aria-controls': 'translationwindow' }, 'En');
    const name = el('b');
    const close = el('button', { type: 'button', 'aria-label': 'Close the translation' }, '×');
    const head = el('header', {}, name, close);
    const text = el('div', { id: 'translationtext', tabindex: '0' });
    const win = el('section', { id: 'translationwindow', lang: 'en', 'aria-label': 'English translation', hidden: '' }, head, text);
    buttons.append(button);
    document.body.append(win);

    // ---- which passage
    const files = new Map();
    const chapter = c => {
        if(!files.has(c)) files.set(c, getJSON(`${c}.json`).catch(e => { files.delete(c); throw e; }));
        return files.get(c);
    };
    let current = null, clicked = null;
    const show = async p => {
        if(p === current) return;
        current?.classList.remove('translated-here');
        current = p;
        p.classList.add('translated-here');
        const c = chapterOf(p.id);
        let content;
        if(!chapters.has(c)) content = [el('p', { class: 't-muted' }, 'The translation of this chapter is not online yet.')];
        else try {
            const data = await chapter(c);
            const items = data.passages[p.id];
            content = items ? items.flatMap(n => showItem(data.items[n])) :
                [el('p', { class: 't-muted' }, 'There is no translation of this passage.')];
        }
        catch { content = [el('p', { class: 't-muted' }, 'The translation could not be loaded.')]; }
        if(current !== p) return; // the reader has gone on meanwhile
        name.textContent = `Draft translation, ${p.id.replace(/^SS\./, '')}`;
        text.replaceChildren(...content);
        text.scrollTop = 0;
    };
    const visible = p => {
        const r = p.getBoundingClientRect();
        return r.bottom > 0 && r.top < innerHeight;
    };
    const follow = () => {
        if(win.hidden) return;
        if(clicked && visible(clicked)) return;
        clicked = null;
        // the first passage that ends below a line near the top of the screen;
        // they are in order, so this can go by halves
        const line = innerHeight * 0.12;
        let a = 0, b = passages.length - 1;
        while(a < b) {
            const m = (a + b) >> 1;
            if(passages[m].getBoundingClientRect().bottom > line) b = m;
            else a = m + 1;
        }
        show(passages[a]);
    };
    let waiting = false;
    const later = () => {
        if(waiting) return;
        waiting = true;
        requestAnimationFrame(() => { waiting = false; follow(); });
    };
    // the page scrolls in #recordcontainer or as a whole, depending on its width
    document.addEventListener('scroll', e => { if(!win.contains(e.target)) later(); }, { capture: true, passive: true });
    addEventListener('resize', later);
    container.addEventListener('click', e => {
        const p = e.target.closest('.text-block[id^="SS."]');
        if(win.hidden || !p) return;
        clicked = p;
        show(p);
    });

    // ---- opening, closing, moving
    const toggle = open => {
        win.hidden = !open;
        button.setAttribute('aria-expanded', String(open));
        if(open) follow();
        else {
            current?.classList.remove('translated-here');
            current = clicked = null;
        }
    };
    button.addEventListener('click', () => toggle(win.hidden));
    close.addEventListener('click', () => { toggle(false); button.focus(); });
    win.addEventListener('keydown', e => { if(e.key === 'Escape') { toggle(false); button.focus(); } });
    head.addEventListener('pointerdown', e => {
        if(e.target === close || e.button) return;
        const r = win.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
        const move = m => {
            win.style.right = win.style.bottom = 'auto';
            win.style.left = `${Math.max(0, Math.min(m.clientX - dx, innerWidth - 80))}px`;
            win.style.top = `${Math.max(0, Math.min(m.clientY - dy, innerHeight - 40))}px`;
        };
        head.setPointerCapture(e.pointerId);
        head.addEventListener('pointermove', move);
        head.addEventListener('lostpointercapture', () => head.removeEventListener('pointermove', move), { once: true });
    });
};

// after script-menu.mjs, which also waits for TSTViewer.init
if(document.readyState === 'complete') init();
else addEventListener('load', () => setTimeout(init));
