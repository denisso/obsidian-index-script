// MOC v3.3 — _scripts/moc/view.js
// Вызов из index moc:  await dv.view("_scripts/moc")
// Спецификация: moc-v3-spec.md. Скрипт только читает vault, ничего не меняет.

// Настройки: ключи moc-ignore и moc-sort во frontmatter current moc (не наследуются).

// ---------- Helpers (pure) ----------
const up = f => f.includes("/") ? f.slice(0, f.lastIndexOf("/")) : "";
const inSubtree = (f, base) => base === "" || f === base || f.startsWith(base + "/");
const relPath = (f, base) => f === base ? "" : base === "" ? f : f.slice(base.length + 1);
const byText = (a, b) => a.localeCompare(b);

// Значение frontmatter -> список строк (список или строка через запятую).
const listOf = v => (Array.isArray(v) ? v : v == null ? [] : [v])
  .flatMap(s => String(s).split(","))
  .map(s => s.trim())
  .filter(Boolean);

// Роли заметки: ключ `types` (список или строка через запятую), регистр не важен.
// index moc = заметка, у которой types содержит "moc".
const ROLE_KEY = "types";
const rolesOf = fm => listOf(fm?.[ROLE_KEY]).map(s => s.toLowerCase());
const fmOfFile = file => app.metadataCache.getFileCache(file)?.frontmatter ?? null;
const fileHasMoc = file => rolesOf(fmOfFile(file)).includes("moc");
const pathHasMoc = path => {
  const f = app.vault.getAbstractFileByPath(path);
  return !!f && fileHasMoc(f);
};
const frontmatterOf = path => {
  const f = app.vault.getAbstractFileByPath(path);
  return (f && fmOfFile(f)) || null;
};

// ---------- Current moc ----------
const cur = dv.current();
const F = cur.file.folder;
const curHasMoc = pathHasMoc(cur.file.path);
const curFm = frontmatterOf(cur.file.path);

// moc-ignore: пути от корня vault. Действует только на таблицы этого current moc.
const IGNORE = listOf(curFm?.["moc-ignore"])
  .map(s => s.replace(/^\/+|\/+$/g, ""))
  .filter(Boolean);
const isIgnored = f => IGNORE.some(p => f === p || f.startsWith(p + "/"));

// moc-sort: оси значений; для каждой оси берётся первое валидное значение.
// Сейчас одна ось: порядок заметок. Нет ключа / пусто / невалидно -> name-asc.
const NOTE_SORT_VALUES = ["name-asc", "name-desc", "date-asc", "date-desc"];
const NOTE_SORT = listOf(curFm?.["moc-sort"])
  .map(s => s.toLowerCase())
  .find(s => NOTE_SORT_VALUES.includes(s)) ?? "name-asc";

// ---------- Candidates: поддерево папки current moc ----------
const source = F === "" ? dv.pages() : dv.pages(`"${F}"`);
const cands = source.array()
  .filter(p => p.file.path !== cur.file.path && inSubtree(p.file.folder, F) && !isIgnored(p.file.folder))
  .map(p => ({
    p,
    path: p.file.path,
    name: p.file.name,
    folder: p.file.folder,
    isMoc: pathHasMoc(p.file.path),
  }));

// ---------- Ownership ----------
const indexFolders = new Set([F]);
cands.forEach(c => { if (c.isMoc) indexFolders.add(c.folder); });

// ближайший index moc вверх по папкам, но не выше F
const ownerOf = c => {
  if (c.isMoc && c.folder === F) return null; // другой index moc в той же папке: не наш
  let f = c.isMoc ? up(c.folder) : c.folder;
  while (f !== F && f !== "") {
    if (indexFolders.has(f)) return f;
    f = up(f);
  }
  return F;
};
const owned = cands.filter(c => ownerOf(c) === F);

// ---------- multiply mocs ----------
const mocCountIn = new Map();
cands.filter(c => c.isMoc).forEach(c => mocCountIn.set(c.folder, (mocCountIn.get(c.folder) ?? 0) + 1));
const isMultiple = c => (mocCountIn.get(c.folder) ?? 0) > 1;
const siblingMocs = cands.filter(c => c.isMoc && c.folder === F);
const curMultiple = curHasMoc && siblingMocs.length > 0;

// ---------- Parent moc ----------
const mocFilesIn = folder => {
  const af = folder === "" ? app.vault.getRoot() : app.vault.getAbstractFileByPath(folder);
  return (af?.children ?? [])
    .filter(k => k.extension === "md" && fileHasMoc(k))
    .sort((a, b) => byText(a.name, b.name));
};
let parentFiles = [];
if (F !== "") {
  for (let a = up(F); ; a = up(a)) {
    parentFiles = mocFilesIn(a);
    if (parentFiles.length || a === "") break;
  }
}

// ---------- Dates ----------
const DT = dv.luxon.DateTime;
const toDT = v => {
  if (!v) return null;
  if (DT.isDateTime(v)) return v;
  if (v instanceof Date) return DT.fromJSDate(v);
  if (typeof v === "string") {
    const d = DT.fromISO(v);
    return d.isValid ? d : null;
  }
  return null;
};
const updatedOf = c => toDT(c.p.updated) ?? toDT(c.p.file.mtime);
const dateMs = c => updatedOf(c)?.toMillis() ?? 0;

// ---------- Sorting ----------
const byName = (a, b) => byText(a.name, b.name);

// Notes: сначала заметки на "_" (по имени asc, независимо от moc-sort),
// затем выбранный порядок; tiebreaker всегда name-asc.
const isPinned = c => c.name.startsWith("_");
const noteCmp = (() => {
  const dir = NOTE_SORT.endsWith("-desc") ? -1 : 1;
  const main = NOTE_SORT.startsWith("date")
    ? (a, b) => dir * (dateMs(a) - dateMs(b))
    : (a, b) => dir * byName(a, b);
  return (a, b) => {
    const pa = isPinned(a), pb = isPinned(b);
    if (pa !== pb) return pa ? -1 : 1;
    if (pa) return byName(a, b);
    return main(a, b) || byName(a, b);
  };
})();

// ---------- Grouping ----------
const groupByFolder = (list, cmp) => {
  const m = new Map();
  for (const c of list) {
    const r = relPath(c.folder, F);
    if (!m.has(r)) m.set(r, []);
    m.get(r).push(c);
  }
  const groups = [...m.entries()].sort((a, b) => a[0] === "" ? -1 : b[0] === "" ? 1 : byText(a[0], b[0]));
  groups.forEach(([, items]) => items.sort(cmp));
  return groups;
};

// ---------- DOM ----------
const mk = (tag, attrs = {}, text) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (text !== undefined) e.textContent = text;
  return e;
};
const esc = s => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const MARK_STYLE = "color:red;cursor:help";
const markHtml = tip => `<span title="${esc(tip)}" style="${MARK_STYLE}">❗</span>`;
const markEl = tip => mk("span", { title: tip, style: MARK_STYLE }, "❗");
const SPAN_STYLE = "background:var(--background-secondary);color:var(--text-muted);font-size:0.9em;font-weight:600";

// Ссылка рендерится тем же путём, что и в таблицах Dataview (клик, hover-превью);
// если dv.el недоступен, используется обычный internal-link.
const linkNode = c => {
  let node = null;
  try { node = dv.el("span", dv.fileLink(c.path, false, c.name)); } catch (e) { node = null; }
  if (!(node instanceof HTMLElement)) {
    node = mk("a", { class: "internal-link", "data-href": c.path, href: c.path }, c.name);
  }
  return node;
};
const nameCell = (c, multiple) => {
  const w = mk("span");
  w.appendChild(linkNode(c));
  if (multiple) {
    w.appendChild(document.createTextNode(" "));
    w.appendChild(markEl("multiply mocs"));
  }
  return w;
};
const descCell = c => document.createTextNode(c.p.description == null ? "" : String(c.p.description));
const updCell = c => document.createTextNode(updatedOf(c)?.toFormat("yyyy-MM-dd") ?? "");

const buildTable = (headers, groups, cellsOf) => {
  const table = mk("table", { class: "table-view-table" });
  const thead = mk("thead", { class: "table-view-thead" });
  const htr = mk("tr", { class: "table-view-tr-header" });
  headers.forEach(h => htr.appendChild(mk("th", { class: "table-view-th" }, h)));
  thead.appendChild(htr);
  table.appendChild(thead);
  const tbody = mk("tbody", { class: "table-view-tbody" });
  for (const [rel, items] of groups) {
    if (rel !== "") {
      const sr = mk("tr");
      sr.appendChild(mk("td", { colspan: String(headers.length), style: SPAN_STYLE }, rel));
      tbody.appendChild(sr);
    }
    for (const c of items) {
      const r = mk("tr");
      cellsOf(c).forEach(cell => {
        const td = mk("td");
        td.appendChild(cell);
        r.appendChild(td);
      });
      tbody.appendChild(r);
    }
  }
  table.appendChild(tbody);
  return table;
};

// ---------- Output: warnings -> Parent -> Child moc -> Notes ----------
if (!curHasMoc) {
  const legacy = Object.prototype.hasOwnProperty.call(curFm ?? {}, "moc");
  dv.paragraph(legacy
    ? "⚠ Найден старый ключ `moc`, а `types` не содержит `moc`. Замените на `types: [moc]`. Таблицы построены так, как будто заметка является index moc."
    : "⚠ Скрипт запущен в заметке, где `types` не содержит `moc`: заметка не является index moc. Таблицы построены так, как будто является.");
}
if (curMultiple) {
  dv.paragraph(markHtml("multiply mocs: " + siblingMocs.map(c => c.name).join(", ")));
}

if (parentFiles.length) {
  const pf = parentFiles[0];
  const mark = parentFiles.length > 1 ? " " + markHtml("multiply mocs") : "";
  dv.paragraph(`Parent: [[${pf.path.replace(/\.md$/, "")}|${pf.basename}]]${mark}`);
}

const childMocs = owned.filter(c => c.isMoc);
if (childMocs.length) {
  dv.header(4, "Child moc");
  dv.container.appendChild(buildTable(
    ["Заметка", "Описание"],
    groupByFolder(childMocs, byName),
    c => [nameCell(c, isMultiple(c)), descCell(c)]
  ));
}

const notes = owned.filter(c => !c.isMoc);
if (notes.length) {
  dv.header(4, "Notes");
  dv.container.appendChild(buildTable(
    ["Заметка", "Описание", "updated"],
    groupByFolder(notes, noteCmp),
    c => [nameCell(c, false), descCell(c), updCell(c)]
  ));
}
