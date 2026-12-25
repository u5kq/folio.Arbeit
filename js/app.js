import { getValue, setValue, exportAll, importAll, validateRecords, clearAll } from "./database.js";

const pages = ["home", "work", "money", "simulation", "mypage"];
const THEME_KEY = "appearance-theme";
const systemTheme = window.matchMedia("(prefers-color-scheme: dark)");
const toast = document.querySelector("#toast");
let toastTimer;

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2400);
}

function navigate(page, options = {}) {
  const { push = true, focus = false, smooth = true } = options;
  if (!pages.includes(page)) return;
  const currentPage = document.querySelector(".page.active")?.dataset.page;
  if (push && currentPage === page) return;
  document.querySelectorAll(".page").forEach((node) => {
    const active = node.dataset.page === page;
    node.classList.toggle("active", active);
    node.setAttribute("aria-hidden", String(!active));
  });
  document.querySelectorAll(".nav-item").forEach((node) => {
    const active = node.dataset.page === page;
    node.classList.toggle("active", active);
    if (active) node.setAttribute("aria-current", "page");
    else node.removeAttribute("aria-current");
  });
  if (push) history.pushState({ page }, "", `#${page}`);
  else if (location.hash !== `#${page}`) history.replaceState({ page }, "", `#${page}`);
  const main = document.querySelector("#appMain");
  main.scrollTo({ top: 0, behavior: smooth ? "smooth" : "auto" });
  document.querySelector("#pageAnnouncement").textContent =
    document.querySelector(`#page-${page} h1`)?.textContent || page;
  if (focus) main.focus({ preventScroll: true });
}

function applyTheme(preference) {
  const resolved = preference === "system" ? (systemTheme.matches ? "dark" : "light") : preference;
  document.documentElement.dataset.theme = resolved;
  document.querySelector('meta[name="theme-color"]').content = resolved === "dark" ? "#20283a" : "#f5f1e9";
  document.querySelectorAll("[data-theme-choice]").forEach((button) => {
    button.setAttribute("aria-pressed", String(button.dataset.themeChoice === preference));
  });
}

async function initializeTheme() {
  const saved = await getValue(THEME_KEY).catch(() => null);
  const preference = ["light", "dark", "system"].includes(saved) ? saved : "system";
  applyTheme(preference);
  document.querySelectorAll("[data-theme-choice]").forEach((button) => {
    button.addEventListener("click", async () => {
      const next = button.dataset.themeChoice;
      applyTheme(next);
      try {
        await setValue(THEME_KEY, next);
        showToast("テーマを保存しました");
      } catch (error) {
        showToast("テーマを保存できませんでした");
      }
    });
  });
}

systemTheme.addEventListener?.("change", async () => {
  const saved = await getValue(THEME_KEY).catch(() => "system");
  if (saved === "system" || !saved) applyTheme("system");
});

document.querySelectorAll(".nav-item").forEach((button) => button.addEventListener("click", () => navigate(button.dataset.page, { focus: true })));
window.addEventListener("popstate", () => {
  const page = location.hash.slice(1);
  navigate(pages.includes(page) ? page : "home", { push: false, smooth: false });
});
window.addEventListener("hashchange", () => {
  const page = location.hash.slice(1);
  if (pages.includes(page)) navigate(page, { push: false, smooth: false });
});
document.querySelectorAll("[data-go]").forEach((button) => button.addEventListener("click", () => navigate(button.dataset.go)));

const today = new Date();
document.querySelector("#todayLabel").textContent = new Intl.DateTimeFormat("ja-JP", { month: "long", day: "numeric", weekday: "short" }).format(today);

async function refreshDashboard() {
  const summary = await getValue("dashboard-summary").catch(() => null);
  const values = summary || { income: 0, hours: 0, expenses: 0, savings: 0 };
  document.querySelector("#incomeTotal").textContent = Number(values.income || 0).toLocaleString("ja-JP");
  document.querySelector("#hoursTotal").textContent = Number(values.hours || 0).toLocaleString("ja-JP");
  document.querySelector("#expenseTotal").textContent = Number(values.expenses || 0).toLocaleString("ja-JP");
  document.querySelector("#savingTotal").textContent = Number(values.savings || 0).toLocaleString("ja-JP");
}

function makeBackupPayload(records) {
  return { app: "folio.Arbeit", schemaVersion: 1, exportedAt: new Date().toISOString(), records };
}

function downloadBackup(payload, suffix = "backup") {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `folio-arbeit-${suffix}-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

document.querySelector("#exportButton").addEventListener("click", async () => {
  try {
    downloadBackup(makeBackupPayload(await exportAll()));
    showToast("バックアップを書き出しました");
  } catch (error) { showToast(error.message || "書き出しに失敗しました"); }
});

const importFile = document.querySelector("#importFile");
document.querySelector("#importButton").addEventListener("click", () => importFile.click());
importFile.addEventListener("change", async () => {
  const file = importFile.files?.[0];
  if (!file) return;
  try {
    if (file.size > 10 * 1024 * 1024) throw new Error("バックアップは10MB以下のファイルを選んでください。");
    const payload = JSON.parse(await file.text());
    if (payload?.app !== "folio.Arbeit" || payload?.schemaVersion !== 1) {
      throw new Error("folio.Arbeitの対応バックアップではありません。");
    }
    validateRecords(payload.records);
    if (!confirm("復元を始めます。現在のデータを自動でバックアップしてから置き換えます。続けますか？")) return;
    const currentRecords = await exportAll();
    downloadBackup(makeBackupPayload(currentRecords), "before-restore");
    await importAll(payload.records);
    await refreshDashboard();
    showToast("復元しました。復元前のバックアップも保存しました。");
  } catch (error) { showToast(error.message || "読み込みに失敗しました"); }
  finally { importFile.value = ""; }
});

document.querySelector("#resetDataButton").addEventListener("click", async () => {
  if (!confirm("端末内の folio.Arbeit のデータをすべて削除します。先にバックアップを書き出します。続けますか？")) return;
  try {
    const records = await exportAll();
    downloadBackup(makeBackupPayload(records), "before-reset");
    await clearAll();
    await refreshDashboard();
    applyTheme("system");
    showToast("データを初期化しました。初期化前のバックアップを保存しました。");
  } catch (error) { showToast(error.message || "初期化に失敗しました"); }
});

const installButton = document.querySelector("#installButton");
let installPrompt;
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  installPrompt = event;
  installButton.hidden = false;
});
installButton.addEventListener("click", async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  installButton.hidden = true;
});

if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}

async function startApp() {
  const loading = document.querySelector("#appLoading");
  const main = document.querySelector("#appMain");
  try {
    const initialPage = location.hash.replace("#", "");
    navigate(pages.includes(initialPage) ? initialPage : "home", { push: false, smooth: false });
    await Promise.all([refreshDashboard(), initializeTheme()]);
    await setValue("app-meta", { initializedAt: new Date().toISOString(), version: "0.1.0" });
  } catch (error) {
    showToast("一部のデータを読み込めませんでした。再読み込みしてください。");
    console.error("folio.Arbeit initialization failed:", error);
  } finally {
    main.setAttribute("aria-busy", "false");
    loading.classList.add("is-hidden");
    window.setTimeout(() => loading.remove(), 250);
  }
}
startApp();
