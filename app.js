const LOCAL_KEY = "lingqweb_words_v1";
const CFG_KEY = "lingqweb_sb_cfg_v1";

let words = loadLocalWords();
let activeWord = null;

const el = (id) => document.getElementById(id);

function loadLocalWords() {
  try { return JSON.parse(localStorage.getItem(LOCAL_KEY) || "{}"); }
  catch { return {}; }
}

function saveLocalWords() {
  localStorage.setItem(LOCAL_KEY, JSON.stringify(words));
}

function getConfig() {
  try { return JSON.parse(localStorage.getItem(CFG_KEY) || "null"); }
  catch { return null; }
}

function setStatus(msg) {
  el("status").textContent = msg;
}

async function sbRequest(path, method = "GET", body = null) {
  const cfg = getConfig();
  if (!cfg?.url || !cfg?.key) return null;
  const res = await fetch(`${cfg.url.replace(/\/+$/, "")}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: cfg.key,
      Authorization: `Bearer ${cfg.key}`,
      "Content-Type": "application/json",
      Prefer: "resolution=merge-duplicates,return=representation"
    },
    body: body ? JSON.stringify(body) : null
  });
  if (!res.ok) throw new Error(`Supabase ${res.status}`);
  return method === "GET" ? res.json() : res.json();
}

async function syncFromSupabase() {
  const cfg = getConfig();
  if (!cfg?.url || !cfg?.key) {
    setStatus("Modo local (sin Supabase)");
    return;
  }
  try {
    const rows = await sbRequest("lingq_words?select=*");
    words = Object.fromEntries(rows.map((r) => [r.word, r]));
    saveLocalWords();
    setStatus(`Sincronizado (${rows.length} palabras)`);
    renderReader(el("lessonText").value);
  } catch (err) {
    setStatus(`Error Supabase: ${err.message}`);
  }
}

async function upsertWord(entry) {
  words[entry.word] = entry;
  saveLocalWords();
  renderReader(el("lessonText").value);

  const cfg = getConfig();
  if (!cfg?.url || !cfg?.key) return;
  try {
    await sbRequest("lingq_words?on_conflict=word", "POST", [entry]);
    setStatus("Guardado en Supabase");
  } catch (err) {
    setStatus(`Guardado local; error nube: ${err.message}`);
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

el("saveCfgBtn").addEventListener("click", async () => {
  const url = el("sbUrl").value.trim();
  const key = el("sbKey").value.trim();
  localStorage.setItem(CFG_KEY, JSON.stringify({ url, key }));
  await syncFromSupabase();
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

el("exportBtn").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify({ words }, null, 2)], { type: "application/json" });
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
renderReader(el("lessonText").value);
syncFromSupabase();
