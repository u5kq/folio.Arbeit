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


function monthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}`;
}
function formatYen(value) {
  return Math.round(Number(value) || 0).toLocaleString("ja-JP");
}
function setupDashboardMonth() {
  const select = document.querySelector("#dashboardMonth");
  const now = new Date();
  for (let offset=0; offset<12; offset++) {
    const date = new Date(now.getFullYear(), now.getMonth()-offset, 1);
    const option = document.createElement("option");
    option.value = monthKey(date);
    option.textContent = new Intl.DateTimeFormat("ja-JP",{year:"numeric",month:"long"}).format(date);
    select.append(option);
  }
  select.value = monthKey(now);
  select.addEventListener("change", refreshDashboard);
}
async function refreshDashboard() {
  const month = document.querySelector("#dashboardMonth")?.value || monthKey(new Date());
  const summary = await getValue(`dashboard-summary-${month}`).catch(() => null)
    || (month === monthKey(new Date()) ? await getValue("dashboard-summary").catch(() => null) : null);
  const values = summary && typeof summary === "object" ? summary : {};
  const income = Number(values.income) || 0;
  const hours = Number(values.hours) || 0;
  const expenses = Number(values.expenses) || 0;
  const savings = Number(values.savings) || 0;
  document.querySelector("#incomeTotal").textContent = formatYen(income);
  document.querySelector("#hoursTotal").textContent = Number(hours.toFixed(1)).toLocaleString("ja-JP");
  document.querySelector("#expenseTotal").textContent = formatYen(expenses);
  document.querySelector("#savingTotal").textContent = formatYen(savings);
  const settings = await getValue("onboarding-settings").catch(() => ({})) || {};
  const goal = Number(settings.savingGoal) || 0;
  const percent = goal > 0 ? Math.min(100, Math.max(0, savings / goal * 100)) : 0;
  document.querySelector("#goalProgressText").textContent = goal > 0 ? `${Math.floor(percent)}% · ¥${formatYen(savings)} / ¥${formatYen(goal)}` : "目標未設定";
  document.querySelector("#goalProgressBar").style.width = `${percent}%`;
  document.querySelector("#goalCaption").textContent = goal > 0
    ? (savings >= goal ? "目標達成！この調子で続けよう。" : `あと ¥${formatYen(Math.max(0,goal-savings))} で目標達成。`)
    : "MY PAGEから貯金目標を設定できます。";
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

async function initializeBasicSettings() {
  const settings = await getValue("onboarding-settings").catch(() => ({})) || {};
  document.querySelector("#settingDisplayName").value = settings.displayName || "";
  document.querySelector("#settingWorkplace").value = settings.workplaceLabel || "";
  document.querySelector("#settingHourlyWage").value = settings.hourlyWage ?? "";
  document.querySelector("#settingSavingGoal").value = settings.savingGoal ?? "";
}
document.querySelector("#saveBasicSettings").addEventListener("click", async () => {
  const hourlyRaw = document.querySelector("#settingHourlyWage").value;
  const goalRaw = document.querySelector("#settingSavingGoal").value;
  const hourly = hourlyRaw === "" ? null : Number(hourlyRaw);
  const goal = goalRaw === "" ? null : Number(goalRaw);
  if ((hourly !== null && (!Number.isFinite(hourly) || hourly < 0 || hourly > 100000)) ||
      (goal !== null && (!Number.isFinite(goal) || goal < 0 || goal > 100000000))) {
    showToast("金額の入力を確認してください");
    return;
  }
  const settings = {
    displayName: document.querySelector("#settingDisplayName").value.trim().slice(0,20),
    workplaceLabel: document.querySelector("#settingWorkplace").value.trim().slice(0,30),
    hourlyWage: hourly,
    savingGoal: goal
  };
  try {
    await setValue("onboarding-settings", settings);
    await refreshDashboard();
    showToast("基本設定を保存しました");
  } catch (error) { showToast("設定を保存できませんでした"); }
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


const onboardingSteps = [
  { label: "WELCOME", title: "自分のペースで、<br>はじめよう。", description: "最初の設定をしておくと、folio.Arbeitを使いやすくできます。すべて任意で、あとから変更できます。", fields: [] },
  { label: "PROFILE", title: "表示名を決めよう。", description: "アプリ内で使うニックネームです。本名を入力する必要はありません。", fields: [{ key: "displayName", label: "ニックネーム（任意）", type: "text", placeholder: "例：Arbeitユーザー", max: 20 }] },
  { label: "WORK SETUP", title: "勤務先を登録する？", description: "今はスキップしても大丈夫。登録する場合も、勤務先の呼び名と時給だけで始められます。", fields: [{ key: "workplaceLabel", label: "勤務先の呼び名（任意）", type: "text", placeholder: "例：アルバイト先", max: 30 }, { key: "hourlyWage", label: "時給（円・任意）", type: "number", placeholder: "例：1200", min: 0, max: 100000 }] },
  { label: "GOAL SETUP", title: "貯金の目標を決めよう。", description: "目標がまだ決まっていなければ、空欄のままでOK。あとから設定できます。", fields: [{ key: "savingGoal", label: "貯金目標（円・任意）", type: "number", placeholder: "例：30000", min: 0, max: 100000000 }] },
  { label: "TAX & FAMILY", title: "制度の設定について。", description: "税金・扶養・社会保険の試算は、必要になったときに条件を確認しながら設定できます。ここでは個人情報や家族の情報を入力する必要はありません。", fields: [] },
  { label: "COMPLETE", title: "準備できました！", description: "設定はいつでもMY PAGEから見直せます。まずはHOMEから始めましょう。", fields: [] }
];
let onboardingIndex = 0;
let onboardingData = {};

function renderOnboardingStep() {
  const step = onboardingSteps[onboardingIndex];
  document.querySelector("#onboardingStepLabel").textContent = step.label;
  document.querySelector("#onboardingTitle").innerHTML = step.title;
  document.querySelector("#onboardingDescription").textContent = step.description;
  document.querySelector("#onboardingProgress").style.width = `${((onboardingIndex + 1) / onboardingSteps.length) * 100}%`;
  document.querySelector("#onboardingBack").hidden = onboardingIndex === 0;
  document.querySelector("#onboardingNext").textContent = onboardingIndex === onboardingSteps.length - 1 ? "HOMEへ進む" : onboardingIndex === 0 ? "はじめる" : "次へ";
  const fields = document.querySelector("#onboardingFields");
  fields.replaceChildren();
  for (const field of step.fields) {
    const wrap = document.createElement("label");
    wrap.className = "onboarding-field";
    const caption = document.createElement("span");
    caption.textContent = field.label;
    const input = document.createElement("input");
    input.type = field.type;
    input.name = field.key;
    input.placeholder = field.placeholder;
    input.value = onboardingData[field.key] ?? "";
    if (field.max) input.maxLength = field.max;
    if (field.min !== undefined) input.min = String(field.min);
    if (field.max !== undefined && field.type === "number") input.max = String(field.max);
    if (field.type === "number") input.inputMode = "numeric";
    input.addEventListener("input", () => { onboardingData[field.key] = input.value; });
    wrap.append(caption, input);
    fields.append(wrap);
  }
}

async function initializeOnboarding() {
  const completed = await getValue("onboarding-complete").catch(() => true);
  if (completed) return;
  const saved = await getValue("onboarding-settings").catch(() => ({}));
  onboardingData = saved && typeof saved === "object" ? { ...saved } : {};
  const overlay = document.querySelector("#onboarding");
  overlay.hidden = false;
  renderOnboardingStep();
  document.querySelector("#onboardingSkip").addEventListener("click", async () => {
    await setValue("onboarding-complete", true);
    overlay.hidden = true;
    showToast("初期設定はいつでもMY PAGEから行えます");
  });
  document.querySelector("#onboardingBack").addEventListener("click", () => {
    if (onboardingIndex > 0) { onboardingIndex -= 1; renderOnboardingStep(); }
  });
  document.querySelector("#onboardingNext").addEventListener("click", async () => {
    const current = onboardingSteps[onboardingIndex];
    for (const field of current.fields) {
      const raw = onboardingData[field.key] ?? "";
      if (raw === "") continue;
      if (field.type === "number") {
        const value = Number(raw);
        if (!Number.isFinite(value) || value < field.min || value > field.max) {
          showToast(`${field.label}の入力を確認してください`);
          return;
        }
      }
    }
    if (onboardingIndex < onboardingSteps.length - 1) {
      onboardingIndex += 1;
      renderOnboardingStep();
      return;
    }
    try {
      const normalized = { ...onboardingData };
      if (normalized.hourlyWage !== undefined && normalized.hourlyWage !== "") normalized.hourlyWage = Number(normalized.hourlyWage);
      if (normalized.savingGoal !== undefined && normalized.savingGoal !== "") normalized.savingGoal = Number(normalized.savingGoal);
      await setValue("onboarding-settings", normalized);
      await setValue("onboarding-complete", true);
      overlay.hidden = true;
      await refreshDashboard();
      showToast("初期設定を保存しました");
    } catch (error) {
      showToast("設定を保存できませんでした。もう一度お試しください。");
    }
  });
}
async function startApp() {
  const loading = document.querySelector("#appLoading");
  const main = document.querySelector("#appMain");
  try {
    const initialPage = location.hash.replace("#", "");
    navigate(pages.includes(initialPage) ? initialPage : "home", { push: false, smooth: false });
    setupDashboardMonth();
    await Promise.all([refreshDashboard(), initializeTheme(), initializeOnboarding(), initializeBasicSettings()]);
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
