const LOCAL_KEY = "lingqweb_words_v1";
const LESSONS_KEY = "lingqweb_lessons_v1";
const CFG_KEY = "lingqweb_sb_cfg_v1";

let words = loadLocalWords();
let lessonsCache = loadLocalLessons();
let activeWord = null;
let forceNewLesson = false;

const el = (id) => document.getElementById(id);

function loadLocalWords() {
  try { return JSON.parse(localStorage.getItem(LOCAL_KEY) || "{}"); }
  catch { return {}; }
}

function saveLocalWords() {
  localStorage.setItem(LOCAL_KEY, JSON.stringify(words));
}

function loadLocalLessons() {
  try { return JSON.parse(localStorage.getItem(LESSONS_KEY) || "[]"); }
  catch { return []; }
}

function saveLocalLessons() {
  localStorage.setItem(LESSONS_KEY, JSON.stringify(lessonsCache));
}

function getConfig() {
  try { return JSON.parse(localStorage.getItem(CFG_KEY) || "null"); }
  catch { return null; }
}

function setStatus(msg) {
  el("status").textContent = msg;
}

async function sbRequest(path, method = "GET", body = null, extraHeaders = {}) {
  const cfg = getConfig();
  if (!cfg?.url || !cfg?.key) return null;
  const headers = {
    apikey: cfg.key,
    Authorization: `Bearer ${cfg.key}`,
    "Content-Type": "application/json",
    Prefer: "resolution=merge-duplicates,return=representation",
    ...extraHeaders
  };
  if (headers.Prefer === "") delete headers.Prefer;

  const res = await fetch(`${cfg.url.replace(/\/+$/, "")}/rest/v1/${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : null
  });
  if (!res.ok) throw new Error(`Supabase ${res.status}`);
  if (method === "DELETE" || res.status === 204) return null;
  return res.json();
}

async function syncFromSupabase() {
  const cfg = getConfig();
  if (!cfg?.url || !cfg?.key) {
    setStatus("Modo local (sin Supabase)");
    renderVocabList();
    return;
  }
  try {
    const rows = await sbRequest("lingq_words?select=*");
    words = Object.fromEntries(rows.map((r) => [r.word, r]));
    saveLocalWords();
    setStatus(`Sincronizado (${rows.length} palabras)`);
    renderReader(el("lessonText").value);
    renderVocabList();
  } catch (err) {
    setStatus(`Error Supabase: ${err.message}`);
    renderVocabList();
  }
}

async function upsertWord(entry) {
  words[entry.word] = entry;
  saveLocalWords();
  renderReader(el("lessonText").value);
  renderVocabList();

  const cfg = getConfig();
  if (!cfg?.url || !cfg?.key) return;
  try {
    await sbRequest("lingq_words?on_conflict=word", "POST", [entry]);
    setStatus("Guardado en Supabase");
  } catch (err) {
    setStatus(`Guardado local; error nube: ${err.message}`);
  }
}

async function deleteWord(cleanWord) {
  delete words[cleanWord];
  saveLocalWords();
  renderReader(el("lessonText")?.value || "");
  renderVocabList();

  if (activeWord === cleanWord) {
    activeWord = null;
    el("panel")?.classList.add("hidden");
  }

  const cfg = getConfig();
  if (!cfg?.url || !cfg?.key) return;
  try {
    await sbRequest(
      `lingq_words?word=eq.${encodeURIComponent(cleanWord)}`,
      "DELETE",
      null,
      { Prefer: "" }
    );
    setStatus(`Sincronizado (${Object.keys(words).length} palabras)`);
  } catch (err) {
    setStatus(`Borrado local; error nube: ${err.message}`);
  }
}

function renderVocabList() {
  const listEl = el("vocabList");
  const countEl = el("vocabCount");
  if (!listEl) return;

  const query = (el("vocabSearch")?.value || "").trim().toLowerCase();
  const filter = el("vocabFilter")?.value || "all";

  const entries = Object.values(words)
    .filter((item) => {
      const level = Number(item.level ?? 1);
      if (filter === "5" && level !== 5) return false;
      if (filter === "learning" && level === 5) return false;
      if (!query) return true;
      return (
        (item.word || "").toLowerCase().includes(query) ||
        (item.translation || "").toLowerCase().includes(query)
      );
    })
    .sort((a, b) => (a.word || "").localeCompare(b.word || ""));

  if (countEl) countEl.textContent = String(Object.keys(words).length);

  if (entries.length === 0) {
    listEl.innerHTML = `<p class="muted">No hay palabras que coincidan.</p>`;
    return;
  }

  listEl.innerHTML = "";
  for (const item of entries) {
    const row = document.createElement("div");
    row.className = "vocab-row";
    row.innerHTML = `
      <button type="button" class="vocab-word lvl-${item.level ?? 1}">${item.word}</button>
      <span class="vocab-meta">Nv.${item.level ?? 1}${item.translation ? ` · ${item.translation}` : ""}</span>
      <button type="button" class="vocab-del" title="Borrar palabra">✕</button>
    `;
    row.querySelector(".vocab-word").addEventListener("click", () => openPanel(item.word));
    row.querySelector(".vocab-del").addEventListener("click", () => deleteWord(item.word));
    listEl.appendChild(row);
  }
}

function normalizeWord(raw) {
  return raw.toLowerCase().replace(/^[^a-z']+|[^a-z']+$/gi, "");
}

function renderReader(text) {
  const container = el("reader");
  container.innerHTML = "";
  const parts = text.split(/(\s+)/);
  for (const part of parts) {
    if (/^\s+$/.test(part)) {
      container.append(document.createTextNode(part));
      continue;
    }
    const clean = normalizeWord(part);
    if (!clean) {
      container.append(document.createTextNode(part));
      continue;
    }
    const level = words[clean]?.level ?? 1;
    const span = document.createElement("span");
    span.className = `token lvl-${level}`;
    span.textContent = part;
    span.addEventListener("click", () => openPanel(clean));
    container.append(span);
  }
}

function openPanel(cleanWord) {
  activeWord = cleanWord;
  const entry = words[cleanWord] || { word: cleanWord, level: 1, translation: "", notes: "" };
  el("selectedWord").textContent = cleanWord;
  el("wordLevel").value = String(entry.level);
  el("wordTranslation").value = entry.translation || "";
  el("wordNotes").value = entry.notes || "";
  el("panel").classList.remove("hidden");
}

function renderLessonSelect(selectedId = "") {
  const sel = el("lessonSelect");
  if (!sel) return;
  sel.innerHTML = `<option value="">— Lecciones guardadas —</option>`;
  for (const item of lessonsCache) {
    const opt = document.createElement("option");
    opt.value = item.id;
    opt.textContent = item.title || "(Sin título)";
    if (item.id === selectedId) opt.selected = true;
    sel.appendChild(opt);
  }
}

function setLessonAudio(url = "") {
  const cleanUrl = (url || "").trim();
  const input = el("lessonAudio");
  const player = el("lessonAudioPlayer");
  if (input) input.value = cleanUrl;
  if (!player) return;

  if (!cleanUrl) {
    player.removeAttribute("src");
    player.load();
    player.classList.add("hidden");
    return;
  }

  player.src = cleanUrl;
  player.classList.remove("hidden");
}

async function fetchLessonsFromSupabase() {
  renderLessonSelect(el("lessonSelect")?.value || "");
  const cfg = getConfig();
  if (!cfg?.url || !cfg?.key) return;
  try {
    const rows = await sbRequest(
      "lingq_lessons?select=id,title,content,audio_url,created_at&order=created_at.desc",
      "GET",
      null,
      { Prefer: "" }
    );
    if (Array.isArray(rows)) {
      lessonsCache = rows;
      saveLocalLessons();
      renderLessonSelect(el("lessonSelect")?.value || "");
    }
  } catch (err) {
    console.warn("No se pudieron cargar lecciones de Supabase:", err);
  }
}

async function saveCurrentLesson() {
  const title = (el("lessonTitle")?.value || "").trim() || "Lección sin título";
  const content = (el("lessonText")?.value || "").trim();
  if (!content) return;

  const currentId = forceNewLesson ? "" : (el("lessonSelect")?.value || "");
  const id = currentId || `lesson_${Date.now()}`;
  forceNewLesson = false;

  const audioUrl = (el("lessonAudio")?.value || "").trim();
  const payload = { id, title, content, audio_url: audioUrl };

  const cfg = getConfig();
  if (cfg?.url && cfg?.key) {
    await sbRequest("lingq_lessons?on_conflict=id", "POST", [payload]);
  }

  const idx = lessonsCache.findIndex((x) => x.id === id);
  if (idx >= 0) lessonsCache[idx] = { ...lessonsCache[idx], ...payload };
  else lessonsCache.unshift(payload);

  saveLocalLessons();
  renderLessonSelect(id);
}

async function deleteSelectedLesson() {
  const id = el("lessonSelect")?.value || "";
  if (!id) return;

  const cfg = getConfig();
  if (cfg?.url && cfg?.key) {
    await sbRequest(`lingq_lessons?id=eq.${encodeURIComponent(id)}`, "DELETE", null, { Prefer: "" });
  }

  lessonsCache = lessonsCache.filter((x) => x.id !== id);
  saveLocalLessons();
  renderLessonSelect("");
  el("lessonTitle").value = "";
  el("lessonText").value = "";
  el("reader").innerHTML = "";
  setLessonAudio("");
}

el("saveCfgBtn").addEventListener("click", async () => {
  const url = el("sbUrl").value.trim();
  const key = el("sbKey").value.trim();
  localStorage.setItem(CFG_KEY, JSON.stringify({ url, key }));
  await syncFromSupabase();
  await fetchLessonsFromSupabase();
});

el("saveWordBtn").addEventListener("click", async () => {
  if (!activeWord) return;
  await upsertWord({
    word: activeWord,
    level: Number(el("wordLevel").value),
    translation: el("wordTranslation").value.trim(),
    notes: el("wordNotes").value.trim(),
    updated_at: new Date().toISOString()
  });
});

el("speakBtn").addEventListener("click", () => {
  if (!activeWord || !("speechSynthesis" in window)) return;
  const u = new SpeechSynthesisUtterance(activeWord);
  u.lang = "en-US";
  speechSynthesis.speak(u);
});

el("renderBtn").addEventListener("click", () => renderReader(el("lessonText").value));

el("vocabSearch")?.addEventListener("input", renderVocabList);
el("vocabFilter")?.addEventListener("change", renderVocabList);

el("lessonAudio")?.addEventListener("change", (e) => {
  setLessonAudio(e.target.value);
});

el("newLessonBtn")?.addEventListener("click", () => {
  forceNewLesson = true;
  activeWord = null;
  if (el("lessonSelect")) el("lessonSelect").value = "";
  if (el("lessonTitle")) el("lessonTitle").value = "";
  if (el("lessonText")) el("lessonText").value = "";
  if (el("reader")) el("reader").innerHTML = "";
  if (el("panel")) el("panel").classList.add("hidden");
  setLessonAudio("");
  el("lessonTitle")?.focus();
});

el("saveLessonBtn")?.addEventListener("click", () => {
  saveCurrentLesson().catch((e) => alert("Error al guardar lección: " + e.message));
});

el("deleteLessonBtn")?.addEventListener("click", () => {
  deleteSelectedLesson().catch((e) => alert("Error al borrar lección: " + e.message));
});

el("lessonSelect")?.addEventListener("change", (e) => {
  forceNewLesson = false;
  const found = lessonsCache.find((x) => x.id === e.target.value);
  if (!found) {
    setLessonAudio("");
    return;
  }
  el("lessonTitle").value = found.title || "";
  el("lessonText").value = found.content || "";
  setLessonAudio(found.audio_url || "");
  renderReader(found.content || "");
});

el("exportBtn").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify({ words, lessons: lessonsCache }, null, 2)], {
    type: "application/json"
  });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "lingqweb-backup.json";
  a.click();
});

el("importInput").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const data = JSON.parse(await file.text());
  if (data?.words && typeof data.words === "object") {
    for (const [k, v] of Object.entries(data.words)) {
      await upsertWord({ ...v, word: k, updated_at: new Date().toISOString() });
    }
  }
  if (Array.isArray(data?.lessons)) {
    const cfg = getConfig();
    for (const item of data.lessons) {
      if (!item?.id || !item?.content) continue;
      const payload = {
        id: String(item.id),
        title: String(item.title || "Lección sin título"),
        content: String(item.content),
        audio_url: String(item.audio_url || "")
      };
      if (cfg?.url && cfg?.key) {
        await sbRequest("lingq_lessons?on_conflict=id", "POST", [payload]);
      }
      const idx = lessonsCache.findIndex((x) => x.id === payload.id);
      if (idx >= 0) lessonsCache[idx] = { ...lessonsCache[idx], ...payload };
      else lessonsCache.push(payload);
    }
    saveLocalLessons();
    renderLessonSelect(el("lessonSelect")?.value || "");
  }
});

const DEFAULT_CFG = {
  url: "https://dzqortvxwxazwulwpall.supabase.co",
  key: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImR6cW9ydHZ4d3hhend1bHdwYWxsIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTgzODI4OTcsImV4cCI6MjExMzk1ODg5N30.q--fcOSS50Aom98h1DWFJYBntvwwT7bZZb5DVpc5JEA"
};

const savedCfg = getConfig();
const activeCfg = (savedCfg && savedCfg.url && savedCfg.key) ? savedCfg : DEFAULT_CFG;

if (!savedCfg || !savedCfg.url || !savedCfg.key) {
  localStorage.setItem(CFG_KEY, JSON.stringify(activeCfg));
}

el("sbUrl").value = activeCfg.url;
el("sbKey").value = activeCfg.key;
el("lessonText").value = "Reading every day builds real vocabulary in context.";
setLessonAudio("");
renderReader(el("lessonText").value);
renderVocabList();
syncFromSupabase();
fetchLessonsFromSupabase();
