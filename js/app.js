import { getValue, setValue, exportAll, importAll, validateRecords, clearAll } from "./database.js";
import { evaluateTaxSystems, RULES_VERSION } from "./tax-engine.js";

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
  const summary = await getValue("dashboard-summary-" + month).catch(() => null)
    || (month === monthKey(new Date()) ? await getValue("dashboard-summary").catch(() => null) : null);
  const values = summary && typeof summary === "object" ? summary : {};
  const records = await getValue("work-records").catch(() => []) || [];
  const monthRecords = records.filter(record => String(record.date || "").startsWith(month));
  const moneyRecords = await getValue("money-transactions").catch(() => []) || [];
  const monthMoney = moneyRecords.filter(record => String(record.date || "").startsWith(month));
  const actualIncome = monthMoney.filter(r => r.type === "income").reduce((sum,r) => sum + Number(r.amount || 0),0);
  const actualExpense = monthMoney.filter(r => r.type === "expense").reduce((sum,r) => sum + Number(r.amount || 0),0);
  const income = moneyRecords.length ? actualIncome : (Number(values.income) || 0);
  const hours = monthRecords.reduce((sum,record) => sum + (Number(record.actualMinutes) || 0),0) / 60;
  const savingRecords = await getValue("saving-transactions").catch(() => []) || [];
  const todayKey = localDateString();
  const balance = savingRecords.filter(r => String(r.date || "") <= todayKey)
    .reduce((sum,r) => sum + (r.type === "deposit" ? 1 : -1) * Number(r.amount || 0),0);

  // HOME monthly review: compare actual records only, keeping estimates separate.
  const [yearPart, monthPart] = month.split("-").map(Number);
  const previousMonth = monthKey(new Date(yearPart, monthPart - 2, 1));
  const previousWork = records.filter(r => String(r.date || "").startsWith(previousMonth));
  const previousMoney = moneyRecords.filter(r => String(r.date || "").startsWith(previousMonth));
  const sumMoney = (items, type) => items.filter(r => r.type === type)
    .reduce((sum, r) => sum + Math.max(0, Number(r.amount) || 0), 0);
  const sumHours = items => items.reduce((sum, r) => sum + Math.max(0, Number(r.actualMinutes) || 0), 0) / 60;
  const currentSavingsChange = savingRecords.filter(r => String(r.date || "").startsWith(month))
    .reduce((sum, r) => sum + (r.type === "deposit" ? 1 : r.type === "withdrawal" ? -1 : 0) * Math.max(0, Number(r.amount) || 0), 0);
  const previousSavingsChange = savingRecords.filter(r => String(r.date || "").startsWith(previousMonth))
    .reduce((sum, r) => sum + (r.type === "deposit" ? 1 : r.type === "withdrawal" ? -1 : 0) * Math.max(0, Number(r.amount) || 0), 0);
  const currentActualIncome = sumMoney(monthMoney, "income");
  const previousActualIncome = sumMoney(previousMoney, "income");
  const currentActualExpense = sumMoney(monthMoney, "expense");
  const previousActualExpense = sumMoney(previousMoney, "expense");
  const currentHours = sumHours(monthRecords);
  const previousHours = sumHours(previousWork);
  const deltaText = (current, previous, unit = "") => {
    if (!previous && !current) return "前月の比較データなし";
    if (!previous) return "前月の記録なし";
    const difference = current - previous;
    const sign = difference > 0 ? "+" : difference < 0 ? "−" : "±";
    return `前月比 ${sign}${unit === "時間" ? Math.abs(difference).toFixed(1) : formatYen(Math.abs(difference))}${unit}`;
  };
  document.querySelector("#monthReviewPeriod").textContent = `${month} ／ 前月 ${previousMonth}`;
  document.querySelector("#reviewIncome").textContent = "¥" + formatYen(currentActualIncome);
  document.querySelector("#reviewExpense").textContent = "¥" + formatYen(currentActualExpense);
  document.querySelector("#reviewHours").textContent = currentHours.toFixed(1) + "時間";
  document.querySelector("#reviewSavings").textContent = (currentSavingsChange > 0 ? "+" : currentSavingsChange < 0 ? "−" : "") + "¥" + formatYen(Math.abs(currentSavingsChange));
  document.querySelector("#reviewIncomeDelta").textContent = deltaText(currentActualIncome, previousActualIncome);
  document.querySelector("#reviewExpenseDelta").textContent = deltaText(currentActualExpense, previousActualExpense);
  document.querySelector("#reviewHoursDelta").textContent = deltaText(currentHours, previousHours, "時間");
  document.querySelector("#reviewSavingsDelta").textContent = `前月：${previousSavingsChange < 0 ? "−" : previousSavingsChange > 0 ? "+" : ""}¥${formatYen(Math.abs(previousSavingsChange))}`;

  document.querySelector("#incomeTotal").textContent = formatYen(income);
  document.querySelector("#hoursTotal").textContent = Number(hours.toFixed(1)).toLocaleString("ja-JP");
  document.querySelector("#expenseTotal").textContent = formatYen(moneyRecords.length ? actualExpense : (Number(values.expenses) || 0));
  document.querySelector("#savingTotal").textContent = formatYen(savingRecords.length ? balance : (Number(values.savings) || 0));
  const settings = await getValue("onboarding-settings").catch(() => ({})) || {};
  const goal = Number(settings.savingGoal) || 0;
  const currentSavings = savingRecords.length ? balance : (Number(values.savings) || 0);
  const percent = goal > 0 ? Math.min(100, Math.max(0, currentSavings / goal * 100)) : 0;
  document.querySelector("#goalProgressText").textContent = goal > 0 ? Math.floor(percent) + "% · ¥" + formatYen(currentSavings) + " / ¥" + formatYen(goal) : "目標未設定";
  document.querySelector("#goalProgressBar").style.width = percent + "%";
  document.querySelector("#goalCaption").textContent = goal > 0
    ? (currentSavings >= goal ? "目標達成！この調子で続けよう。" : "あと ¥" + formatYen(Math.max(0,goal-currentSavings)) + " で目標達成。")
    : "MY PAGEから貯金目標を設定できます。";
}


const WORKPLACES_KEY = "workplaces";
const WORK_RECORDS_KEY = "work-records";
const SHIFT_PLANS_KEY = "shift-plans";
let shiftPlansCache = [];
let scheduleWeekStart = null;
let workplacesCache = [];
let workRecordsCache = [];
let editingWorkplaceId = null;
function makeId() { return `w${Date.now().toString(36)}${Math.random().toString(36).slice(2,7)}`; }
function localDateString(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,"0")}-${String(date.getDate()).padStart(2,"0")}`;
}
function yen(value) { return `¥${Math.round(Number(value)||0).toLocaleString("ja-JP")}`; }
function calculateWork(start, end, breakMinutes, wage) {
  if (!start || !end) return null;
  const [sh,sm]=start.split(":").map(Number), [eh,em]=end.split(":").map(Number);
  let minutes=eh*60+em-(sh*60+sm);
  if (minutes===0) return null;
  if (minutes<0) minutes+=24*60;
  const pause=Number(breakMinutes);
  if (!Number.isInteger(pause)||pause<0||pause>=minutes) return null;
  const actualMinutes=minutes-pause;
  return {actualMinutes,estimatedPay:Math.round(actualMinutes/60*Number(wage))};
}
async function loadWorkData() {
  workplacesCache=await getValue(WORKPLACES_KEY).catch(()=>[])||[];
  workRecordsCache=await getValue(WORK_RECORDS_KEY).catch(()=>[])||[];
  shiftPlansCache=await getValue(SHIFT_PLANS_KEY).catch(()=>[])||[];
  if(!Array.isArray(shiftPlansCache))shiftPlansCache=[];
  if(!Array.isArray(workplacesCache)) workplacesCache=[];
  if(!Array.isArray(workRecordsCache)) workRecordsCache=[];
}
function dateKey(date){return localDateString(date);}
function startOfWeek(date){const d=new Date(date.getFullYear(),date.getMonth(),date.getDate());d.setDate(d.getDate()-((d.getDay()+6)%7));return d;}
function shiftPlanCalculation(plan){const place=workplacesCache.find(p=>p.id===plan.workplaceId);return calculateWork(plan.start,plan.end,plan.breakMinutes,place?.hourlyWage||plan.hourlyWage||0);}
function renderShiftPlans(){
  if(!scheduleWeekStart)scheduleWeekStart=startOfWeek(new Date());
  const grid=document.querySelector("#scheduleWeekGrid");
  const label=document.querySelector("#scheduleWeekLabel");
  const summary=document.querySelector("#scheduleWeekSummary");
  const list=document.querySelector("#shiftPlanList");
  const placeSelect=document.querySelector("#shiftPlanPlace");
  if(!grid||!label||!summary||!list||!placeSelect)return;
  const selected=placeSelect.value;
  placeSelect.replaceChildren();
  const first=document.createElement("option");first.value="";first.textContent="勤務先を選択";placeSelect.append(first);
  workplacesCache.forEach(place=>{const option=document.createElement("option");option.value=place.id;option.textContent=place.name;placeSelect.append(option);});
  if(workplacesCache.some(p=>p.id===selected))placeSelect.value=selected;
  const weekEnd=new Date(scheduleWeekStart);weekEnd.setDate(weekEnd.getDate()+6);
  label.textContent=`${scheduleWeekStart.getFullYear()}/${scheduleWeekStart.getMonth()+1}/${scheduleWeekStart.getDate()} 〜 ${weekEnd.getMonth()+1}/${weekEnd.getDate()}`;
  grid.replaceChildren();
  let totalMinutes=0,totalPay=0,count=0;
  for(let i=0;i<7;i++){
    const date=new Date(scheduleWeekStart);date.setDate(date.getDate()+i);
    const key=dateKey(date),dayPlans=shiftPlansCache.filter(p=>p.date===key).sort((a,b)=>a.start.localeCompare(b.start));
    const card=document.createElement("article");card.className="schedule-day-card"+(key===dateKey(new Date())?" is-today":"");
    const head=document.createElement("strong");head.textContent=`${["月","火","水","木","金","土","日"][i]} ${date.getMonth()+1}/${date.getDate()}`;card.append(head);
    if(!dayPlans.length){const empty=document.createElement("span");empty.className="schedule-day-empty";empty.textContent="予定なし";card.append(empty);}
    dayPlans.forEach(plan=>{
      const place=workplacesCache.find(p=>p.id===plan.workplaceId),calc=shiftPlanCalculation(plan);
      const item=document.createElement("div");item.className="schedule-day-plan";
      const name=document.createElement("b");name.textContent=place?.name||"勤務先不明";
      const time=document.createElement("span");time.textContent=`${plan.start}–${plan.end}`;
      item.append(name,time);card.append(item);
      if(calc){totalMinutes+=calc.actualMinutes;totalPay+=calc.estimatedPay;count++;}
    });
    grid.append(card);
  }
  summary.textContent=`今週の予定：${count}件 · ${(totalMinutes/60).toFixed(1)}時間 · 給与見込み ${yen(totalPay)}`;
  list.replaceChildren();
  const today=dateKey(new Date());
  const upcoming=shiftPlansCache.filter(p=>p.date>=today).sort((a,b)=>a.date.localeCompare(b.date)||a.start.localeCompare(b.start)).slice(0,30);
  if(!upcoming.length){const p=document.createElement("p");p.className="muted";p.textContent="これからのシフト予定はありません。上のフォームから登録できます。";list.append(p);}
  upcoming.forEach(plan=>{
    const row=document.createElement("article");row.className="shift-plan-row";
    const info=document.createElement("div");info.className="shift-plan-info";
    const place=workplacesCache.find(p=>p.id===plan.workplaceId),calc=shiftPlanCalculation(plan);
    const title=document.createElement("strong");title.textContent=`${plan.date} · ${place?.name||"勤務先不明"}`;
    const detail=document.createElement("span");detail.textContent=`${plan.start}〜${plan.end} · 休憩 ${plan.breakMinutes}分 · ${calc?(calc.actualMinutes/60).toFixed(1)+"時間 / "+yen(calc.estimatedPay):"再計算できません"}`;
    info.append(title,detail);
    const remove=document.createElement("button");remove.type="button";remove.className="small-action danger-action";remove.textContent="削除";
    remove.addEventListener("click",async()=>{if(!confirm("このシフト予定を削除しますか？"))return;shiftPlansCache=shiftPlansCache.filter(p=>p.id!==plan.id);await setValue(SHIFT_PLANS_KEY,shiftPlansCache);renderShiftPlans();showToast("シフト予定を削除しました");});
    row.append(info,remove);list.append(row);
  });
  const dash=document.querySelector("#shiftEmpty");
  if(dash){
    dash.replaceChildren();
    if(!upcoming.length){const span=document.createElement("span");span.className="empty-icon";span.textContent="▣";const wrap=document.createElement("div");const b=document.createElement("b");b.textContent="勤務予定はまだありません";const p=document.createElement("p");p.textContent="WORKでシフトを登録すると、ここに表示されます。";wrap.append(b,p);dash.append(span,wrap);}
    else{const wrap=document.createElement("div");const b=document.createElement("b");b.textContent="次の勤務予定";const p=document.createElement("p");p.textContent=upcoming.slice(0,3).map(plan=>{const place=workplacesCache.find(x=>x.id===plan.workplaceId);return `${plan.date} ${plan.start}〜${plan.end} · ${place?.name||"勤務先"}`;}).join(" ／ ");wrap.append(b,p);dash.append(wrap);}
  }
}
function updateShiftPlanEstimate(){
  const place=workplacesCache.find(p=>p.id===document.querySelector("#shiftPlanPlace")?.value);
  const result=calculateWork(document.querySelector("#shiftPlanStart")?.value,document.querySelector("#shiftPlanEnd")?.value,document.querySelector("#shiftPlanBreak")?.value,place?.hourlyWage||0);
  const hours=document.querySelector("#shiftPlanHours"),pay=document.querySelector("#shiftPlanPay");
  if(hours)hours.textContent=result?(result.actualMinutes/60).toFixed(2)+"時間":"—";
  if(pay)pay.textContent=result?yen(result.estimatedPay):"—";
}
function renderWorkplaces() {
  const list=document.querySelector("#workplaceList");
  list.replaceChildren();
  document.querySelector("#workplaceCount").textContent=`${workplacesCache.length}件`;
  if(!workplacesCache.length){const p=document.createElement("p");p.className="muted";p.textContent="勤務先はまだ登録されていません。下のフォームから追加できます。";list.append(p);}
  workplacesCache.forEach((place)=>{
    const row=document.createElement("div");row.className="workplace-row";
    const info=document.createElement("div");info.className="workplace-info";
    const name=document.createElement("strong");name.textContent=place.name;
    const wage=document.createElement("span");wage.textContent=`時給 ${yen(place.hourlyWage)}`;
    info.append(name,wage);
    const actions=document.createElement("div");actions.className="inline-actions";
    const edit=document.createElement("button");edit.type="button";edit.className="small-action";edit.textContent="編集";
    edit.addEventListener("click",()=>{editingWorkplaceId=place.id;document.querySelector("#workplaceName").value=place.name;document.querySelector("#workplaceWage").value=place.hourlyWage;document.querySelector("#workplaceFormTitle").textContent="勤務先を編集";document.querySelector("#saveWorkplaceButton").textContent="変更を保存";document.querySelector("#cancelWorkplaceEdit").hidden=false;document.querySelector("#workplaceName").focus();});
    const remove=document.createElement("button");remove.type="button";remove.className="small-action danger-action";remove.textContent="削除";
    remove.addEventListener("click",async()=>{if(workRecordsCache.some(r=>r.workplaceId===place.id)){showToast("勤務記録がある勤務先は削除できません。記録を先に整理してください。");return;}if(!confirm(`「${place.name}」を削除しますか？`))return;workplacesCache=workplacesCache.filter(p=>p.id!==place.id);await setValue(WORKPLACES_KEY,workplacesCache);renderWorkplaces();renderWorkplaceSelect();showToast("勤務先を削除しました");});
    actions.append(edit,remove);row.append(info,actions);list.append(row);
  });
  renderWorkplaceSelect();
}
function renderWorkplaceSelect() {
  const select=document.querySelector("#workRecordPlace"), current=select.value;
  select.replaceChildren();
  const first=document.createElement("option");first.value="";first.textContent="勤務先を選択";select.append(first);
  workplacesCache.forEach(place=>{const option=document.createElement("option");option.value=place.id;option.textContent=place.name;select.append(option);});
  if(workplacesCache.some(p=>p.id===current))select.value=current;
}
function renderWorkRecords() {
  const list=document.querySelector("#workRecordList");list.replaceChildren();
  const sorted=[...workRecordsCache].sort((a,b)=>b.date.localeCompare(a.date)||b.createdAt.localeCompare(a.createdAt));
  if(!sorted.length){const p=document.createElement("p");p.className="muted";p.textContent="勤務記録はまだありません。勤務を保存すると、ここに表示されます。";list.append(p);}
  sorted.forEach(record=>{
    const place=workplacesCache.find(p=>p.id===record.workplaceId);
    const row=document.createElement("article");row.className="work-record-item";
    const top=document.createElement("div");top.className="record-top";
    const date=document.createElement("strong");date.textContent=new Intl.DateTimeFormat("ja-JP",{month:"numeric",day:"numeric",weekday:"short"}).format(new Date(`${record.date}T12:00:00`));
    const pay=document.createElement("strong");pay.textContent=yen(record.estimatedPay);
    top.append(date,pay);
    const detail=document.createElement("p");detail.textContent=`${place?.name||"勤務先不明"} · ${record.start}〜${record.end} · 休憩 ${record.breakMinutes}分`;
    const sub=document.createElement("span");sub.className="record-sub";sub.textContent=`実働 ${(record.actualMinutes/60).toFixed(2).replace(/0+$/,"").replace(/\.$/,"")}時間 · 時給 ${yen(record.hourlyWage)}`;
    const actions=document.createElement("div");actions.className="inline-actions";
    const edit=document.createElement("button");edit.type="button";edit.className="small-action";edit.textContent="編集";edit.addEventListener("click",()=>editWorkRecord(record.id));
    const remove=document.createElement("button");remove.type="button";remove.className="small-action danger-action";remove.textContent="削除";remove.addEventListener("click",()=>deleteWorkRecord(record.id));
    actions.append(edit,remove);row.append(top,detail,sub,actions);list.append(row);
  });
  const now=new Date(), key=monthKey(now), month=workRecordsCache.filter(r=>r.date.startsWith(key));
  const minutes=month.reduce((sum,r)=>sum+r.actualMinutes,0), pay=month.reduce((sum,r)=>sum+r.estimatedPay,0);
  document.querySelector("#workMonthHours").innerHTML=`${(minutes/60).toFixed(1)}<small>時間</small>`;
  document.querySelector("#workMonthPay").textContent=yen(pay);
}
function resetWorkplaceForm(){editingWorkplaceId=null;document.querySelector("#workplaceForm").reset();document.querySelector("#workplaceFormTitle").textContent="勤務先を追加";document.querySelector("#saveWorkplaceButton").textContent="勤務先を登録";document.querySelector("#cancelWorkplaceEdit").hidden=true;}
function resetWorkRecordForm(){document.querySelector("#workRecordForm").reset();document.querySelector("#workRecordId").value="";document.querySelector("#workDate").value=localDateString();document.querySelector("#workBreak").value="0";document.querySelector("#workRecordFormTitle").textContent="勤務を記録";document.querySelector("#saveWorkRecord").textContent="勤務を保存";document.querySelector("#cancelWorkEdit").hidden=true;updateWorkEstimate();}
function updateWorkEstimate(){
  const place=workplacesCache.find(p=>p.id===document.querySelector("#workRecordPlace").value);
  const result=calculateWork(document.querySelector("#workStart").value,document.querySelector("#workEnd").value,document.querySelector("#workBreak").value,place?.hourlyWage||0);
  document.querySelector("#workCalculatedHours").textContent=result?`${(result.actualMinutes/60).toFixed(2)}時間`:"—";
  document.querySelector("#workCalculatedPay").textContent=result?yen(result.estimatedPay):"—";
}
function editWorkRecord(id){
  const record=workRecordsCache.find(r=>r.id===id);if(!record)return;
  document.querySelector("#workRecordId").value=record.id;document.querySelector("#workRecordPlace").value=record.workplaceId;document.querySelector("#workDate").value=record.date;document.querySelector("#workStart").value=record.start;document.querySelector("#workEnd").value=record.end;document.querySelector("#workBreak").value=record.breakMinutes;
  document.querySelector("#workRecordFormTitle").textContent="勤務記録を編集";document.querySelector("#saveWorkRecord").textContent="変更を保存";document.querySelector("#cancelWorkEdit").hidden=false;updateWorkEstimate();document.querySelector("#workRecordForm").scrollIntoView({behavior:"smooth",block:"start"});
}
async function deleteWorkRecord(id){
  if(!confirm("この勤務記録を削除しますか？"))return;
  workRecordsCache=workRecordsCache.filter(r=>r.id!==id);
  await setValue(WORK_RECORDS_KEY,workRecordsCache);renderWorkRecords();await refreshDashboard();updateMoneySummary();showToast("勤務記録を削除しました");
}
async function initializeWork(){
  await loadWorkData();
  const profile=await getValue("onboarding-settings").catch(()=>({}))||{};
  if(!workplacesCache.length&&profile.workplaceLabel&&Number(profile.hourlyWage)>0){
    workplacesCache=[{id:makeId(),name:String(profile.workplaceLabel).slice(0,40),hourlyWage:Number(profile.hourlyWage),createdAt:new Date().toISOString()}];
    await setValue(WORKPLACES_KEY,workplacesCache);
  }
  renderWorkplaces();renderWorkRecords();resetWorkRecordForm();
  document.querySelector("#shiftPlanDate").value=localDateString();
  renderShiftPlans();
  document.querySelector("#schedulePrevWeek").addEventListener("click",()=>{scheduleWeekStart.setDate(scheduleWeekStart.getDate()-7);renderShiftPlans();});
  document.querySelector("#scheduleNextWeek").addEventListener("click",()=>{scheduleWeekStart.setDate(scheduleWeekStart.getDate()+7);renderShiftPlans();});
  ["#shiftPlanPlace","#shiftPlanStart","#shiftPlanEnd","#shiftPlanBreak"].forEach(selector=>document.querySelector(selector).addEventListener("input",updateShiftPlanEstimate));
  document.querySelector("#shiftPlanRepeat").addEventListener("change",()=>{
    const repeating=document.querySelector("#shiftPlanRepeat").value!=="none";
    document.querySelector("#shiftRepeatUntilWrap").hidden=!repeating;
    document.querySelector("#shiftRepeatUntil").required=repeating;
    document.querySelector("#shiftRepeatHelp").textContent=repeating?"開始日から終了日まで、同じ曜日・時刻で予定を作成します。既存の同じ予定は重複登録しません。":"通常の1回登録です。繰り返しを選ぶと、終了日までの予定をまとめて作成できます（最大52件）。";
  });
  document.querySelector("#shiftPlanForm").addEventListener("submit",async event=>{
    event.preventDefault();
    const workplaceId=document.querySelector("#shiftPlanPlace").value,date=document.querySelector("#shiftPlanDate").value,start=document.querySelector("#shiftPlanStart").value,end=document.querySelector("#shiftPlanEnd").value,breakMinutes=Number(document.querySelector("#shiftPlanBreak").value);
    const place=workplacesCache.find(p=>p.id===workplaceId),calc=place&&calculateWork(start,end,breakMinutes,place.hourlyWage);
    const parsedDate=date?new Date(`${date}T12:00:00`):null;
    const validDate=!!parsedDate&&!Number.isNaN(parsedDate.getTime())&&localDateString(parsedDate)===date;
    const repeat=document.querySelector("#shiftPlanRepeat").value;
    const until=document.querySelector("#shiftRepeatUntil").value;
    const untilDate=until?new Date(`${until}T12:00:00`):null;
    const validUntil=repeat==="none"||!!untilDate&&!Number.isNaN(untilDate.getTime())&&localDateString(untilDate)===until&&until>=date;
    if(!place||!validDate||!start||!end||!Number.isInteger(breakMinutes)||breakMinutes<0||!calc||!["none","weekly","biweekly"].includes(repeat)||!validUntil){showToast("勤務先・日付・時刻・休憩時間・終了日を確認してください");return;}
    const dates=[date];
    if(repeat!=="none"){
      const cursor=new Date(parsedDate);
      const step=repeat==="weekly"?7:14;
      while(true){cursor.setDate(cursor.getDate()+step);const next=localDateString(cursor);if(next>until)break;dates.push(next);if(dates.length>52){showToast("一度に作成できる予定は最大52件です。終了日を短くしてください");return;}}
    }
    const newPlans=dates.map(day=>({id:makeId(),workplaceId,date:day,start,end,breakMinutes,hourlyWage:place.hourlyWage,createdAt:new Date().toISOString()}))
      .filter(plan=>!shiftPlansCache.some(old=>old.workplaceId===plan.workplaceId&&old.date===plan.date&&old.start===plan.start&&old.end===plan.end));
    if(!newPlans.length){showToast("同じ予定がすでに登録されています");return;}
    if(shiftPlansCache.length+newPlans.length>500){showToast("シフト予定は合計500件まで保存できます");return;}
    const previousPlans=shiftPlansCache;
    try{
      shiftPlansCache=[...shiftPlansCache,...newPlans];
      await setValue(SHIFT_PLANS_KEY,shiftPlansCache);
      renderShiftPlans();
      document.querySelector("#shiftPlanForm").reset();
      document.querySelector("#shiftPlanDate").value=date;
      document.querySelector("#shiftPlanBreak").value="0";
      document.querySelector("#shiftRepeatUntilWrap").hidden=true;
      document.querySelector("#shiftRepeatUntil").required=false;
      updateShiftPlanEstimate();
      showToast(`${newPlans.length}件のシフト予定を登録しました`);
    }catch(error){shiftPlansCache=previousPlans;showToast("シフト予定を保存できませんでした");}
  });
  document.querySelector("#workplaceForm").addEventListener("submit",async event=>{
    event.preventDefault();const name=document.querySelector("#workplaceName").value.trim(),wage=Number(document.querySelector("#workplaceWage").value);
    if(!name||!Number.isInteger(wage)||wage<1||wage>100000){showToast("勤務先名と時給を確認してください");return;}
    if(editingWorkplaceId){workplacesCache=workplacesCache.map(p=>p.id===editingWorkplaceId?{...p,name,hourlyWage:wage}:p);}
    else workplacesCache.push({id:makeId(),name,hourlyWage:wage,createdAt:new Date().toISOString()});
    try{await setValue(WORKPLACES_KEY,workplacesCache);resetWorkplaceForm();renderWorkplaces();showToast("勤務先を保存しました");}
    catch(error){showToast("勤務先を保存できませんでした");}
  });
  document.querySelector("#cancelWorkplaceEdit").addEventListener("click",resetWorkplaceForm);
  document.querySelector("#workplaceName").addEventListener("input",()=>{});
  document.querySelector("#workRecordPlace").addEventListener("change",updateWorkEstimate);
  ["#workStart","#workEnd","#workBreak"].forEach(selector=>document.querySelector(selector).addEventListener("input",updateWorkEstimate));
  document.querySelector("#workRecordForm").addEventListener("submit",async event=>{
    event.preventDefault();
    const id=document.querySelector("#workRecordId").value,place=workplacesCache.find(p=>p.id===document.querySelector("#workRecordPlace").value);
    const date=document.querySelector("#workDate").value,start=document.querySelector("#workStart").value,end=document.querySelector("#workEnd").value,breakMinutes=Number(document.querySelector("#workBreak").value);
    if(!place){showToast("勤務先を選択してください");return;}
    if(!date||!start||!end||!Number.isInteger(breakMinutes)||breakMinutes<0||breakMinutes>1440){showToast("勤務内容を確認してください");return;}
    const calc=calculateWork(start,end,breakMinutes,place.hourlyWage);
    if(!calc){showToast("休憩時間は勤務時間より短く入力してください");return;}
    const record={id:id||makeId(),workplaceId:place.id,date,start,end,breakMinutes,hourlyWage:place.hourlyWage,actualMinutes:calc.actualMinutes,estimatedPay:calc.estimatedPay,updatedAt:new Date().toISOString(),createdAt:workRecordsCache.find(r=>r.id===id)?.createdAt||new Date().toISOString()};
    const next=id?workRecordsCache.map(r=>r.id===id?record:r):[...workRecordsCache,record];
    try{await setValue(WORK_RECORDS_KEY,next);workRecordsCache=next;renderWorkRecords();resetWorkRecordForm();await refreshDashboard();updateMoneySummary();showToast(id?"勤務記録を更新しました":"勤務を記録しました");}
    catch(error){showToast("勤務記録を保存できませんでした");}
  });
  document.querySelector("#cancelWorkEdit").addEventListener("click",resetWorkRecordForm);
}



const SIMULATION_KEY = "simulation-settings";
const SIMULATION_SCENARIOS_KEY = "simulation-scenarios";
let simulationScenarios = [];
let simulationRows = [];
let simulationCurrentSavings = 0;
let simulationDateHours = {};
let simulationMonthHourOverrides = {};
let simulationSelectedDate = "";
const SIMULATION_DAYS = ["月","火","水","木","金","土","日"];
function createSimulationRow(data = {}) {
  const legacyHours = Math.min(168, Math.max(0, Number(data.hoursPerWeek) || 0));
  const dailyHours = Array.isArray(data.dailyHours) && data.dailyHours.length === 7
    ? data.dailyHours.map(value => Math.min(24, Math.max(0, Number(value) || 0)))
    : [legacyHours/5,legacyHours/5,legacyHours/5,legacyHours/5,legacyHours/5,0,0];
  return {
    id: data.id || makeId(),
    name: String(data.name || "勤務先").slice(0,40),
    hourlyWage: Math.min(100000, Math.max(0, Number(data.hourlyWage) || 0)),
    dailyHours
  };
}
function simulationRowWeeklyHours(row) {
  return row.dailyHours.reduce((sum,hours)=>sum+(Number(hours)||0),0);
}
function addSimulationRow(data = {}) {
  const row = createSimulationRow(data);
  simulationRows.push(row);
  renderSimulationRows();
  renderSimulationYearPlan();
  calculateSimulation();
}
function renderSimulationRows() {
  const container = document.querySelector("#simulationWorkplaces");
  container.replaceChildren();
  if (!simulationRows.length) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = "勤務先がまだありません。「勤務先を追加」から条件を入力してください。";
    container.append(empty);
  }
  simulationRows.forEach((row) => {
    const card = document.createElement("div");
    card.className = "simulation-workplace-row";
    card.dataset.rowId = row.id;
    const heading = document.createElement("div");
    heading.className = "simulation-row-heading";
    const name = document.createElement("label");
    name.className = "onboarding-field";
    name.textContent = "勤務先名";
    const nameInput = document.createElement("input");
    nameInput.type = "text"; nameInput.maxLength = 40; nameInput.value = row.name;
    nameInput.addEventListener("input", () => { row.name = nameInput.value; });
    name.append(nameInput);
    const remove = document.createElement("button");
    remove.type = "button"; remove.className = "small-action danger-action"; remove.textContent = "削除";
    remove.setAttribute("aria-label", row.name + "を試算から削除");
    remove.addEventListener("click", () => {
      simulationRows = simulationRows.filter(item => item.id !== row.id);
      renderSimulationRows(); renderSimulationYearPlan(); calculateSimulation();
    });
    heading.append(name, remove);
    const wageLabel = document.createElement("label");
    wageLabel.className = "onboarding-field"; wageLabel.textContent = "時給（円）";
    const wage = document.createElement("input");
    wage.type = "number"; wage.min = "0"; wage.max = "100000"; wage.step = "1"; wage.inputMode = "numeric"; wage.value = row.hourlyWage;
    wage.addEventListener("input", () => {
      if(wage.value===""){row.hourlyWage=0;calculateSimulation();return;}
      row.hourlyWage=Math.min(100000,Math.max(0,Math.round(Number(wage.value)||0)));
      wage.value=String(row.hourlyWage);
      calculateSimulation();
    });
    wageLabel.append(wage);
    const fields = document.createElement("div");
    fields.className = "simulation-day-inputs";
    SIMULATION_DAYS.forEach((day,index)=>{
      const label=document.createElement("label");
      label.className="onboarding-field";
      label.textContent=day+"曜日";
      const input=document.createElement("input");
      input.type="number";input.min="0";input.max="24";input.step="0.5";input.inputMode="decimal";input.value=row.dailyHours[index]||0;
      input.setAttribute("aria-label",row.name+" "+day+"曜日の勤務時間");
      input.addEventListener("input",()=>{
        if(input.value===""){row.dailyHours[index]=0;calculateSimulation();return;}
        row.dailyHours[index]=Math.min(24,Math.max(0,Math.round((Number(input.value)||0)*2)/2));
        input.value=String(row.dailyHours[index]);
        calculateSimulation();
      });
      label.append(input);fields.append(label);
    });
    card.append(heading,wageLabel,fields);
    container.append(card);
  });
}
function readSimulationInputs() {
  return {
    expenses: Math.max(0, Number(document.querySelector("#simulationExpenses").value) || 0),
    monthlySaving: Math.max(0, Number(document.querySelector("#simulationMonthlySaving").value) || 0),
    goal: Math.max(0, Number(document.querySelector("#simulationGoal").value) || 0)
  };
}
function getSimulationMonthKey() {
  return document.querySelector("#simulationMonth").value || localDateString().slice(0,7);
}
function getSimulationDateHours(date,row) {
  const saved=simulationDateHours[date];
  return saved && Object.prototype.hasOwnProperty.call(saved,row.id)
    ? Math.min(24,Math.max(0,Number(saved[row.id])||0))
    : row.dailyHours[new Date(date+"T12:00:00").getDay()===0?6:new Date(date+"T12:00:00").getDay()-1] || 0;
}
function getSimulationMonthPlan(monthKey) {
  const [year,month]=monthKey.split("-").map(Number);
  const days=new Date(year,month,0).getDate();
  return simulationRows.map(row=>{
    const saved=simulationMonthHourOverrides[monthKey];
    if(saved && Object.prototype.hasOwnProperty.call(saved,row.id)) {
      return {rowId:row.id,name:row.name,hours:Math.min(744,Math.max(0,Number(saved[row.id])||0)),income:Math.min(744,Math.max(0,Number(saved[row.id])||0))*row.hourlyWage};
    }
    let hours=0;
    for(let day=1;day<=days;day++) {
      const date=monthKey+"-"+String(day).padStart(2,"0");
      hours+=getSimulationDateHours(date,row);
    }
    return {rowId:row.id,name:row.name,hours,income:hours*row.hourlyWage};
  });
}
function getSimulationYearForecast() {
  const [year,month]=getSimulationMonthKey().split("-").map(Number);
  return Array.from({length:12},(_,index)=>{
    const date=new Date(year,month-1+index,1);
    const monthKey=date.getFullYear()+"-"+String(date.getMonth()+1).padStart(2,"0");
    const plan=getSimulationMonthPlan(monthKey);
    return {monthKey,label:(date.getMonth()+1)+"月",hours:plan.reduce((sum,item)=>sum+item.hours,0),income:plan.reduce((sum,item)=>sum+item.income,0),plan};
  });
}
function renderSimulationYearPlan() {
  const container=document.querySelector("#simulationYearPlan");
  if(!container)return;
  container.replaceChildren();
  getSimulationYearForecast().forEach(month=>{
    const card=document.createElement("section");card.className="simulation-year-month";
    const heading=document.createElement("div");heading.className="simulation-year-month-heading";
    const title=document.createElement("strong");title.textContent=month.monthKey.replace("-","年 ")+"月";
    const total=document.createElement("span");total.dataset.monthTotal=month.monthKey;total.textContent=yen(month.income);
    heading.append(title,total);card.append(heading);
    month.plan.forEach(item=>{
      const row=simulationRows.find(entry=>entry.id===item.rowId);
      if(!row)return;
      const label=document.createElement("label");label.className="simulation-year-input-label";
      const name=document.createElement("span");name.textContent=item.name+" · 月間時間";
      const input=document.createElement("input");input.type="number";input.min="0";input.max="744";input.step="0.5";input.inputMode="decimal";input.value=Number(item.hours.toFixed(1));input.dataset.monthKey=month.monthKey;input.dataset.rowId=item.rowId;input.setAttribute("aria-label",month.monthKey+" "+item.name+" 月間勤務時間");
      input.addEventListener("input",()=>{
        if(input.value==="")return;
        const entered=Number(input.value);
        if(!Number.isFinite(entered))return;
        const hours=Math.min(744,Math.max(0,Math.round(entered*2)/2));
        input.value=String(hours);
        if(!simulationMonthHourOverrides[month.monthKey])simulationMonthHourOverrides[month.monthKey]={};
        simulationMonthHourOverrides[month.monthKey][item.rowId]=hours;
        updateSimulationYearPlanValues();
        calculateSimulation();
      });
      label.append(name,input);card.append(label);
    });
    container.append(card);
  });
  updateSimulationYearPlanValues();
}
function updateSimulationYearPlanValues() {
  const forecast=getSimulationYearForecast();
  forecast.forEach(month=>{
    const total=document.querySelector('[data-month-total="'+month.monthKey+'"]');
    if(total)total.textContent=yen(month.income);
    month.plan.forEach(item=>{
      const input=[...document.querySelectorAll(".simulation-year-input-label input")].find(field=>field.dataset.monthKey===month.monthKey&&field.dataset.rowId===item.rowId);
      if(input&&document.activeElement!==input)input.value=Number(item.hours.toFixed(1));
      const label=input?.parentElement?.querySelector("span");
      if(label)label.textContent=item.name+" · 月間時間";
    });
  });
  const sum=forecast.reduce((value,month)=>value+month.income,0);
  const target=document.querySelector("#simulationYearPlanTotal");
  if(target)target.textContent=yen(sum);
}
function getSimulationMonthTotals() {
  const monthKey=getSimulationMonthKey();
  const [year,month]=monthKey.split("-").map(Number);
  const days=new Date(year,month,0).getDate();
  const plan=getSimulationMonthPlan(monthKey);
  const hours=plan.reduce((sum,item)=>sum+item.hours,0);
  const income=plan.reduce((sum,item)=>sum+item.income,0);
  return {hours,income,days,monthKey};
}
function calculateSimulation() {
  const validRows = simulationRows.filter(row =>
    Number.isFinite(row.hourlyWage) && row.hourlyWage >= 0 && row.hourlyWage <= 100000 &&
    Array.isArray(row.dailyHours) && row.dailyHours.length === 7 && row.dailyHours.every(hours => Number.isFinite(hours) && hours >= 0 && hours <= 24)
  );
  const weekly = validRows.reduce((sum,row) => sum + row.hourlyWage * simulationRowWeeklyHours(row), 0);
  const monthTotals=getSimulationMonthTotals();
  const monthly = monthTotals.income;
  const forecast=getSimulationYearForecast();
  const yearly = forecast.reduce((sum,month)=>sum+month.income,0);
  const inputs = readSimulationInputs();
  const remainder = monthly - inputs.expenses;
  const goalRemaining = Math.max(0, inputs.goal - simulationCurrentSavings);
  const months = inputs.monthlySaving > 0 ? Math.ceil(goalRemaining / inputs.monthlySaving) : null;
  document.querySelector("#simulationWeekly").textContent = yen(weekly);
  document.querySelector("#simulationMonthly").textContent = yen(monthly);
  document.querySelector("#simulationYearly").textContent = yen(yearly);
  document.querySelector("#simulationRemainder").textContent = yen(remainder);
  document.querySelector("#simulationCurrentSavings").textContent = yen(simulationCurrentSavings);
  document.querySelector("#simulationRemainingGoal").textContent = inputs.goal > 0 ? yen(goalRemaining) : "目標未設定";
  document.querySelector("#simulationMonthsToGoal").textContent = inputs.goal <= simulationCurrentSavings && inputs.goal > 0
    ? "目標達成済み"
    : months === null ? "貯金額を入力" : months.toLocaleString("ja-JP") + "か月";
  document.querySelector("#simulationMonthHours").textContent=monthTotals.hours.toFixed(1)+"時間";
  document.querySelector("#simulationMonthIncome").textContent=yen(monthly);
  renderSimulationProjection(forecast);
  renderTaxSystemChecks({ ...getSimulationIncomeSnapshot(), grossIncome: yearly });
  renderCalendarYearIncome();
  updateSimulationYearPlanValues();
  renderSimulationDayAnalysis();
  const advice = document.querySelector("#simulationAdvice");
  const status = document.querySelector("#simulationStatus");
  if (inputs.monthlySaving > Math.max(0,remainder)) {
    advice.textContent = "設定した毎月の貯金額が、収入見込みから支出予定を引いた金額を上回っています。支出や勤務時間などの条件を見直してみましょう。";
    status.textContent = "条件を確認";
  } else if (inputs.goal > 0 && inputs.goal <= simulationCurrentSavings) {
    advice.textContent = "設定した貯金目標に到達しています。新しい目標を設定することもできます。";
    status.textContent = "目標達成";
  } else if (weekly <= 0 && monthTotals.hours <= 0) {
    advice.textContent = "勤務先の時給と曜日ごとの勤務時間を入力すると、収入の目安を計算できます。";
    status.textContent = "入力待ち";
  } else {
    advice.textContent = "月収は選択月のカレンダーをもとにした概算です。カレンダーで入力した日付は曜日別の基本パターンより優先されます。";
    status.textContent = "試算結果";
  }
}
function getSimulationSnapshot() {
  const inputs = readSimulationInputs();
  const weekly = simulationRows.reduce((sum,row) => sum + Math.max(0,Number(row.hourlyWage)||0) * simulationRowWeeklyHours(row),0);
  const monthly = getSimulationMonthTotals().income;
  const yearly = getSimulationYearForecast().reduce((sum,month)=>sum+month.income,0);
  return { rows:simulationRows.map(row=>({...row})), dateHours:{...simulationDateHours}, monthHourOverrides:JSON.parse(JSON.stringify(simulationMonthHourOverrides)), monthKey:getSimulationMonthKey(), ...inputs, weekly, monthly, yearly,
    remainder:monthly-inputs.expenses, totalHours:simulationRows.reduce((sum,row)=>sum+simulationRowWeeklyHours(row),0) };
}
function renderSimulationDayAnalysis() {
  const totals=SIMULATION_DAYS.map((day,index)=>simulationRows.reduce((sum,row)=>sum+(Number(row.dailyHours[index])||0),0));
  const weekly=totals.reduce((sum,hours)=>sum+hours,0);
  const monthly=weekly*52/12;
  const dailyAverage=weekly/7;
  document.querySelector("#simulationDailyHours").textContent=dailyAverage.toFixed(1)+"時間";
  document.querySelector("#simulationWeeklyHours").textContent=weekly.toFixed(1)+"時間";
  document.querySelector("#simulationMonthlyHours").textContent=monthly.toFixed(1)+"時間";
  const chart=document.querySelector("#simulationDayAnalysis");
  chart.replaceChildren();
  const max=Math.max(...totals,1);
  totals.forEach((hours,index)=>{
    const item=document.createElement("div");item.className="simulation-day-column";
    const value=document.createElement("strong");value.textContent=hours.toFixed(1)+"h";
    const track=document.createElement("div");track.className="simulation-day-track";
    const bar=document.createElement("span");bar.style.height=(hours>0?Math.max(5,hours/max*100):2)+"%";track.append(bar);
    const label=document.createElement("small");label.textContent=SIMULATION_DAYS[index];
    item.append(value,track,label);chart.append(item);
  });
}
function renderSimulationCalendar() {
  const monthInput=document.querySelector("#simulationMonth");
  if(!monthInput.value) monthInput.value=localDateString().slice(0,7);
  const monthKey=getSimulationMonthKey();
  const [year,month]=monthKey.split("-").map(Number);
  const firstDay=new Date(year,month-1,1).getDay();
  const days=new Date(year,month,0).getDate();
  const calendar=document.querySelector("#simulationCalendar");
  calendar.replaceChildren();
  ["日","月","火","水","木","金","土"].forEach(day=>{
    const label=document.createElement("span");label.className="simulation-calendar-weekday";label.textContent=day;calendar.append(label);
  });
  for(let i=0;i<firstDay;i++){const blank=document.createElement("span");blank.className="simulation-calendar-blank";calendar.append(blank);}
  for(let day=1;day<=days;day++){
    const date=monthKey+"-"+String(day).padStart(2,"0");
    const button=document.createElement("button");button.type="button";button.dataset.date=date;button.className="simulation-calendar-day"+(date===simulationSelectedDate?" is-selected":"");
    const total=simulationRows.reduce((sum,row)=>sum+getSimulationDateHours(date,row),0);
    const number=document.createElement("b");number.textContent=String(day);
    const hours=document.createElement("small");hours.textContent=total.toFixed(1)+"h";
    button.append(number,hours);
    button.addEventListener("click",()=>{simulationSelectedDate=date;renderSimulationCalendar();renderSimulationSelectedInputs();});
    calendar.append(button);
  }
  if(!simulationSelectedDate.startsWith(monthKey+"-")) simulationSelectedDate=monthKey+"-01";
  renderSimulationSelectedInputs();
}
function updateSimulationCalendarDay(date) {
  const button=[...document.querySelectorAll(".simulation-calendar-day")].find(item=>item.dataset.date===date);
  if(!button)return;
  const total=simulationRows.reduce((sum,row)=>sum+getSimulationDateHours(date,row),0);
  const hours=button.querySelector("small");if(hours)hours.textContent=total.toFixed(1)+"h";
}
function renderSimulationSelectedInputs() {
  const title=document.querySelector("#simulationSelectedDate");
  const container=document.querySelector("#simulationSelectedInputs");
  if(!simulationSelectedDate){title.textContent="日付を選択してください";container.replaceChildren();return;}
  title.textContent=simulationSelectedDate+" の勤務予定";
  container.replaceChildren();
  simulationRows.forEach(row=>{
    const label=document.createElement("label");label.className="onboarding-field";
    label.textContent=row.name+"（時間）";
    const input=document.createElement("input");input.type="number";input.min="0";input.max="24";input.step="0.5";input.value=getSimulationDateHours(simulationSelectedDate,row);
    input.addEventListener("input",()=>{
      if(!simulationDateHours[simulationSelectedDate]) simulationDateHours[simulationSelectedDate]={};
      const entered=input.value===""?0:Number(input.value);
      simulationDateHours[simulationSelectedDate][row.id]=Math.min(24,Math.max(0,Math.round((entered||0)*2)/2));
      input.value=String(simulationDateHours[simulationSelectedDate][row.id]);
      const totals=getSimulationMonthTotals();
      document.querySelector("#simulationMonthHours").textContent=totals.hours.toFixed(1)+"時間";
      document.querySelector("#simulationMonthIncome").textContent=yen(totals.income);
      updateSimulationCalendarDay(simulationSelectedDate);
      calculateSimulation();
    });
    label.append(input);container.append(label);
  });
}
function renderSimulationProjection(forecast) {
  const chart=document.querySelector("#simulationProjection");
  if(!chart)return;
  chart.replaceChildren();
  const max=Math.max(...forecast.map(item=>item.income),1);
  forecast.forEach(month=>{
    const item=document.createElement("div");item.className="projection-month";
    const amount=document.createElement("span");amount.className="projection-amount";amount.textContent=yen(month.income);
    const track=document.createElement("div");track.className="projection-track";
    const bar=document.createElement("span");bar.style.height=(month.income>0?Math.max(5,month.income/max*100):3)+"%";track.append(bar);
    const label=document.createElement("small");label.textContent=month.label;
    item.append(amount,track,label);chart.append(item);
  });
}
function renderSimulationScenarios() {
  const list=document.querySelector("#simulationScenarioList");
  const compare=document.querySelector("#simulationCompare");
  const chart=document.querySelector("#simulationScenarioChart");
  list.replaceChildren(); compare.replaceChildren(); chart.replaceChildren();
  if(!simulationScenarios.length){
    const empty=document.createElement("p"); empty.className="muted"; empty.textContent="保存したシナリオはまだありません。条件を入力して保存してみましょう。"; list.append(empty);
    chart.textContent="シナリオを2件以上保存すると、月収をグラフで比較できます。";
    return;
  }
  simulationScenarios.forEach(scenario=>{
    const row=document.createElement("article"); row.className="scenario-row";
    const info=document.createElement("div"); info.className="scenario-info";
    const title=document.createElement("strong"); title.textContent=scenario.name;
    const meta=document.createElement("span"); meta.textContent="月収見込み "+yen(scenario.monthly)+" · 週 "+Number(scenario.totalHours||0).toFixed(1)+"時間";
    info.append(title,meta);
    const actions=document.createElement("div"); actions.className="inline-actions";
    const load=document.createElement("button"); load.type="button"; load.className="small-action"; load.textContent="呼び出す";
    load.addEventListener("click",()=>{
      simulationRows=scenario.rows.map(createSimulationRow);
      simulationDateHours=scenario.dateHours&&typeof scenario.dateHours==="object"?{...scenario.dateHours}:{};
      simulationMonthHourOverrides=scenario.monthHourOverrides&&typeof scenario.monthHourOverrides==="object"?JSON.parse(JSON.stringify(scenario.monthHourOverrides)):{};
      if(scenario.monthKey) document.querySelector("#simulationMonth").value=scenario.monthKey;
      document.querySelector("#simulationExpenses").value=scenario.expenses;
      document.querySelector("#simulationMonthlySaving").value=scenario.monthlySaving;
      document.querySelector("#simulationGoal").value=scenario.goal;
      renderSimulationRows(); renderSimulationYearPlan(); calculateSimulation(); showToast("シナリオを呼び出しました");
    });
    const del=document.createElement("button"); del.type="button"; del.className="small-action danger-action"; del.textContent="削除";
    del.addEventListener("click",async()=>{
      simulationScenarios=simulationScenarios.filter(item=>item.id!==scenario.id);
      try{await setValue(SIMULATION_SCENARIOS_KEY,simulationScenarios);renderSimulationScenarios();showToast("シナリオを削除しました");}
      catch(error){showToast("削除できませんでした");}
    });
    actions.append(load,del); row.append(info,actions); list.append(row);
  });
  const maxMonthly=Math.max(...simulationScenarios.map(s=>Math.max(0,Number(s.monthly)||0)),1);
  const chartTitle=document.createElement("p");chartTitle.className="form-hint";chartTitle.textContent="保存したシナリオの月収見込み（総支給額）";
  chart.append(chartTitle);
  const bars=document.createElement("div");bars.className="scenario-chart-bars";
  simulationScenarios.forEach((scenario,index)=>{
    const item=document.createElement("div");item.className="scenario-chart-item";
    const label=document.createElement("span");label.className="scenario-chart-name";label.textContent=scenario.name;
    const track=document.createElement("div");track.className="scenario-chart-track";
    const bar=document.createElement("span");bar.style.width=(Math.max(0,Number(scenario.monthly)||0)/maxMonthly*100)+"%";track.append(bar);
    const amount=document.createElement("strong");amount.textContent=yen(scenario.monthly);
    item.append(label,track,amount);bars.append(item);
  });
  chart.append(bars);
  const table=document.createElement("div"); table.className="scenario-compare-table";
  const head=document.createElement("div"); head.className="scenario-compare-head";
  ["シナリオ","月収見込み","年収見込み","週の時間","支出後"].forEach(label=>{const cell=document.createElement("span");cell.textContent=label;head.append(cell);});
  table.append(head);
  simulationScenarios.forEach(s=>{
    const line=document.createElement("div");line.className="scenario-compare-line";
    [s.name,yen(s.monthly),yen(s.yearly),Number(s.totalHours||0).toFixed(1)+"時間",yen(s.remainder)].forEach(value=>{const cell=document.createElement("span");cell.textContent=value;line.append(cell);});
    table.append(line);
  });
  compare.append(table);
}

async function initializeSimulation() {
  const saved = await getValue(SIMULATION_KEY).catch(() => null);
  document.querySelector("#simulationMonth").value=localDateString().slice(0,7);
  simulationScenarios = await getValue(SIMULATION_SCENARIOS_KEY).catch(() => []) || [];
  if (saved && Array.isArray(saved.rows)) {
    simulationRows = saved.rows.map(createSimulationRow);
    simulationDateHours=saved.dateHours&&typeof saved.dateHours==="object"?{...saved.dateHours}:{};
    simulationMonthHourOverrides=saved.monthHourOverrides&&typeof saved.monthHourOverrides==="object"?JSON.parse(JSON.stringify(saved.monthHourOverrides)):{};
    if(saved.monthKey) document.querySelector("#simulationMonth").value=saved.monthKey;
    document.querySelector("#simulationExpenses").value = saved.expenses ?? 0;
    document.querySelector("#simulationMonthlySaving").value = saved.monthlySaving ?? 0;
    document.querySelector("#simulationGoal").value = saved.goal ?? 0;
  } else {
    simulationDateHours={};
    simulationMonthHourOverrides={};
    simulationRows = workplacesCache.map(place => createSimulationRow({
      name: place.name, hourlyWage: place.hourlyWage, dailyHours: [0,0,0,0,0,0,0]
    }));
    if (!simulationRows.length) simulationRows = [createSimulationRow({name:"勤務先1",hourlyWage:1200,dailyHours:[0,0,0,0,0,0,0]})];
  }
  const savingRecords = await getValue(SAVING_KEY).catch(() => []) || [];
  const todayKey=localDateString();
  simulationCurrentSavings = savingRecords.filter(record=>String(record.date||"")<=todayKey).reduce((sum,record) =>
    sum + (record.type === "deposit" ? 1 : -1) * Number(record.amount || 0), 0);
  renderSimulationRows();
  renderSimulationScenarios();
  renderSimulationCalendar();
  renderSimulationYearPlan();
  calculateSimulation();
  ["#simulationExpenses","#simulationMonthlySaving","#simulationGoal"].forEach(selector => {
    document.querySelector(selector).addEventListener("input", calculateSimulation);
  });
  document.querySelector("#addSimulationWorkplace").addEventListener("click", () => {
    addSimulationRow({name:"勤務先"+(simulationRows.length+1),hourlyWage:1200,dailyHours:[0,0,0,0,0,0,0]});
  });
  document.querySelector("#simulationMonth").addEventListener("change",()=>{simulationSelectedDate="";renderSimulationCalendar();renderSimulationYearPlan();calculateSimulation();});
  document.querySelector("#resetSimulation").addEventListener("click", () => {
    simulationDateHours={};simulationMonthHourOverrides={};simulationSelectedDate="";
    simulationRows = workplacesCache.map(place => createSimulationRow({
      name:place.name,hourlyWage:place.hourlyWage,dailyHours:[0,0,0,0,0,0,0]
    }));
    if (!simulationRows.length) simulationRows = [createSimulationRow({name:"勤務先1",hourlyWage:1200,dailyHours:[0,0,0,0,0,0,0]})];
    document.querySelector("#simulationExpenses").value = 0;
    document.querySelector("#simulationMonthlySaving").value = 0;
    document.querySelector("#simulationGoal").value = 0;
    renderSimulationRows(); renderSimulationCalendar(); renderSimulationYearPlan(); calculateSimulation();
    showToast("初期条件に戻しました");
  });
  document.querySelector("#saveSimulationScenario").addEventListener("click", async () => {
    const nameInput=document.querySelector("#simulationScenarioName");
    const name=nameInput.value.trim();
    if(!name){showToast("シナリオ名を入力してください");nameInput.focus();return;}
    if(simulationScenarios.length>=12){showToast("保存できるシナリオは最大12件です。不要なものを削除してください");return;}
    const scenarioInputs=readSimulationInputs();
    if(scenarioInputs.expenses>100000000||scenarioInputs.monthlySaving>100000000||scenarioInputs.goal>1000000000){showToast("支出・貯金目標の金額を確認してください");return;}
    if(simulationRows.some(row=>!Number.isFinite(row.hourlyWage)||row.hourlyWage<0||row.hourlyWage>100000||!Array.isArray(row.dailyHours)||row.dailyHours.length!==7||row.dailyHours.some(hours=>!Number.isFinite(hours)||hours<0||hours>24))){showToast("時給と勤務時間を確認してください");return;}
    const snapshot=getSimulationSnapshot();
    const scenario={id:makeId(),name:name.slice(0,30),...snapshot,...scenarioInputs,createdAt:new Date().toISOString()};
    try{
      simulationScenarios=[scenario,...simulationScenarios].slice(0,12);
      await setValue(SIMULATION_SCENARIOS_KEY,simulationScenarios);
      nameInput.value="";renderSimulationScenarios();showToast("シナリオを保存しました");
    }catch(error){showToast("シナリオを保存できませんでした");}
  });
  document.querySelector("#saveSimulation").addEventListener("click", async () => {
    const inputs = readSimulationInputs();
    if (simulationRows.some(row => !Number.isFinite(row.hourlyWage) || row.hourlyWage < 0 || row.hourlyWage > 100000 ||
      !Array.isArray(row.dailyHours) || row.dailyHours.length !== 7 || row.dailyHours.some(hours => !Number.isFinite(hours) || hours < 0 || hours > 24)) ||
      inputs.expenses > 100000000 || inputs.monthlySaving > 100000000 || inputs.goal > 1000000000) {
      showToast("入力値を確認してください"); return;
    }
    try {
      await setValue(SIMULATION_KEY,{rows:simulationRows,dateHours:simulationDateHours,monthHourOverrides:simulationMonthHourOverrides,monthKey:getSimulationMonthKey(), ...inputs, updatedAt:new Date().toISOString()});
      showToast("シミュレーション条件を保存しました");
    } catch(error) { showToast("条件を保存できませんでした"); }
  });
}

const MONEY_KEY = "money-transactions";
const SAVING_KEY = "saving-transactions";
const incomeCategories = ["給与","おこづかい","臨時収入","その他"];
const expenseCategories = ["食費","交通費","趣味・娯楽","買い物","学用品","その他"];
let moneyRecordsCache = [];
let savingRecordsCache = [];
let editingMoneyId = null;
let editingSavingId = null;
function renderMoneyCategories(selected) {
  const type = document.querySelector("#moneyType").value;
  const select = document.querySelector("#moneyCategory");
  select.replaceChildren();
  (type === "income" ? incomeCategories : expenseCategories).forEach(category => {
    const option = document.createElement("option"); option.value = category; option.textContent = category; select.append(option);
  });
  if (selected && [...select.options].some(option => option.value === selected)) select.value = selected;
}
function resetMoneyForm() {
  editingMoneyId = null; document.querySelector("#moneyForm").reset();
  document.querySelector("#moneyRecordId").value = ""; document.querySelector("#moneyDate").value = localDateString();
  document.querySelector("#moneyFormTitle").textContent = "収入・支出を記録";
  document.querySelector("#saveMoneyRecord").textContent = "記録を保存";
  document.querySelector("#cancelMoneyEdit").hidden = true; renderMoneyCategories();
}
function resetSavingForm() {
  editingSavingId = null; document.querySelector("#savingForm").reset();
  document.querySelector("#savingRecordId").value = ""; document.querySelector("#savingDate").value = localDateString();
  document.querySelector("#saveSavingRecord").textContent = "貯金を保存";
  document.querySelector("#cancelSavingEdit").hidden = true;
}
function renderMoneyRecords() {
  const list = document.querySelector("#moneyRecordList"); list.replaceChildren();
  const sorted = [...moneyRecordsCache].sort((a,b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  if (!sorted.length) { const p=document.createElement("p"); p.className="muted"; p.textContent="収入・支出の記録はまだありません。"; list.append(p); }
  sorted.forEach(record => {
    const row=document.createElement("article"); row.className="money-record-item";
    const main=document.createElement("div"); main.className="money-record-main";
    const title=document.createElement("strong"); title.textContent=record.type==="income"?"収入":"支出";
    const meta=document.createElement("span"); meta.textContent=record.date+" · "+record.category+(record.note?" · "+record.note:"");
    main.append(title,meta);
    const actions=document.createElement("div"); actions.className="money-record-actions";
    const amount=document.createElement("b"); amount.className=record.type==="income"?"money-positive":"money-negative"; amount.textContent=(record.type==="income"?"+":"−")+"¥"+formatYen(record.amount);
    const edit=document.createElement("button"); edit.type="button"; edit.className="small-action"; edit.textContent="編集"; edit.addEventListener("click",()=>editMoneyRecord(record.id));
    const del=document.createElement("button"); del.type="button"; del.className="small-action danger-action"; del.textContent="削除"; del.addEventListener("click",()=>deleteMoneyRecord(record.id));
    actions.append(amount,edit,del); row.append(main,actions); list.append(row);
  });
}
function renderSavingRecords() {
  const list=document.querySelector("#savingRecordList"); list.replaceChildren();
  const sorted=[...savingRecordsCache].sort((a,b)=>b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
  if (!sorted.length) { const p=document.createElement("p"); p.className="muted"; p.textContent="貯金の記録はまだありません。"; list.append(p); }
  sorted.forEach(record => {
    const row=document.createElement("article"); row.className="money-record-item";
    const main=document.createElement("div"); main.className="money-record-main";
    const title=document.createElement("strong"); title.textContent=record.type==="deposit"?"貯金に入金":"貯金から引き出し";
    const meta=document.createElement("span"); meta.textContent=record.date+(record.note?" · "+record.note:"");
    main.append(title,meta);
    const actions=document.createElement("div"); actions.className="money-record-actions";
    const amount=document.createElement("b"); amount.className=record.type==="deposit"?"money-positive":"money-negative"; amount.textContent=(record.type==="deposit"?"+":"−")+"¥"+formatYen(record.amount);
    const edit=document.createElement("button"); edit.type="button"; edit.className="small-action"; edit.textContent="編集"; edit.addEventListener("click",()=>editSavingRecord(record.id));
    const del=document.createElement("button"); del.type="button"; del.className="small-action danger-action"; del.textContent="削除"; del.addEventListener("click",()=>deleteSavingRecord(record.id));
    actions.append(amount,edit,del); row.append(main,actions); list.append(row);
  });
}
function updateMoneySummary() {
  const key=monthKey(new Date());
  const month=moneyRecordsCache.filter(r=>r.date.startsWith(key));
  const income=month.filter(r=>r.type==="income").reduce((s,r)=>s+r.amount,0);
  const expense=month.filter(r=>r.type==="expense").reduce((s,r)=>s+r.amount,0);
  const todayKey=localDateString();
  const balance=savingRecordsCache.filter(r=>String(r.date||"")<=todayKey)
    .reduce((s,r)=>s+(r.type==="deposit"?1:-1)*r.amount,0);
  const monthSaving=savingRecordsCache.filter(r=>r.date.startsWith(key)).reduce((s,r)=>s+(r.type==="deposit"?1:-1)*r.amount,0);
  const work=workRecordsCache.filter(r=>r.date.startsWith(key));
  document.querySelector("#moneyMonthIncome").textContent=yen(income);
  document.querySelector("#moneyMonthExpense").textContent=yen(expense);
  document.querySelector("#moneySavingBalance").textContent=yen(balance);
  document.querySelector("#moneySavingChange").textContent=(monthSaving<0?"−":"+")+yen(Math.abs(monthSaving));
  document.querySelector("#moneyWorkEstimate").textContent=yen(work.reduce((s,r)=>s+r.estimatedPay,0));
  document.querySelector("#moneyWorkHours").textContent=(work.reduce((s,r)=>s+r.actualMinutes,0)/60).toFixed(1)+"時間";
}
function editMoneyRecord(id) {
  const r=moneyRecordsCache.find(x=>x.id===id); if(!r)return;
  editingMoneyId=id; document.querySelector("#moneyRecordId").value=id;
  document.querySelector("#moneyType").value=r.type; renderMoneyCategories(r.category);
  document.querySelector("#moneyAmount").value=r.amount; document.querySelector("#moneyDate").value=r.date; document.querySelector("#moneyNote").value=r.note||"";
  document.querySelector("#moneyFormTitle").textContent="収支記録を編集"; document.querySelector("#saveMoneyRecord").textContent="変更を保存";
  document.querySelector("#cancelMoneyEdit").hidden=false; document.querySelector("#moneyForm").scrollIntoView({behavior:"smooth",block:"start"});
}
function editSavingRecord(id) {
  const r=savingRecordsCache.find(x=>x.id===id); if(!r)return;
  editingSavingId=id; document.querySelector("#savingRecordId").value=id;
  document.querySelector("#savingType").value=r.type; document.querySelector("#savingAmount").value=r.amount;
  document.querySelector("#savingDate").value=r.date; document.querySelector("#savingNote").value=r.note||"";
  document.querySelector("#saveSavingRecord").textContent="変更を保存"; document.querySelector("#cancelSavingEdit").hidden=false;
  document.querySelector("#savingForm").scrollIntoView({behavior:"smooth",block:"start"});
}
async function deleteMoneyRecord(id) {
  if(!confirm("この収支記録を削除しますか？"))return;
  const next=moneyRecordsCache.filter(r=>r.id!==id);
  try { await setValue(MONEY_KEY,next); moneyRecordsCache=next; renderMoneyRecords(); updateMoneySummary(); await refreshDashboard(); showToast("収支記録を削除しました"); }
  catch(error) { showToast("削除できませんでした"); }
}
async function deleteSavingRecord(id) {
  if(!confirm("この貯金記録を削除しますか？"))return;
  const next=savingRecordsCache.filter(r=>r.id!==id);
  try { await setValue(SAVING_KEY,next); savingRecordsCache=next; renderSavingRecords(); updateMoneySummary(); await refreshDashboard(); showToast("貯金記録を削除しました"); }
  catch(error) { showToast("削除できませんでした"); }
}
async function initializeMoney() {
  moneyRecordsCache=await getValue(MONEY_KEY).catch(()=>[])||[];
  savingRecordsCache=await getValue(SAVING_KEY).catch(()=>[])||[];
  if(!Array.isArray(moneyRecordsCache))moneyRecordsCache=[];
  if(!Array.isArray(savingRecordsCache))savingRecordsCache=[];
  renderMoneyCategories(); renderMoneyRecords(); renderSavingRecords(); updateMoneySummary();
  resetMoneyForm(); resetSavingForm();
  document.querySelector("#moneyType").addEventListener("change",()=>renderMoneyCategories());
  document.querySelector("#moneyForm").addEventListener("submit",async event=>{
    event.preventDefault();
    const amount=Number(document.querySelector("#moneyAmount").value), date=document.querySelector("#moneyDate").value;
    const type=document.querySelector("#moneyType").value, category=document.querySelector("#moneyCategory").value;
    const note=document.querySelector("#moneyNote").value.trim().slice(0,80);
    if(!Number.isSafeInteger(amount)||amount<1||amount>100000000||!date){showToast("金額と日付を確認してください");return;}
    const old=moneyRecordsCache.find(r=>r.id===editingMoneyId);
    const record={id:editingMoneyId||makeId(),type,amount,date,category,note,createdAt:old?.createdAt||new Date().toISOString(),updatedAt:new Date().toISOString()};
    const next=editingMoneyId?moneyRecordsCache.map(r=>r.id===editingMoneyId?record:r):[...moneyRecordsCache,record];
    try { await setValue(MONEY_KEY,next); moneyRecordsCache=next; resetMoneyForm(); renderMoneyRecords(); updateMoneySummary(); renderCalendarYearIncome(); await refreshDashboard(); showToast("収支を保存しました"); }
    catch(error) { showToast("収支を保存できませんでした"); }
  });
  document.querySelector("#cancelMoneyEdit").addEventListener("click",resetMoneyForm);
  document.querySelector("#savingForm").addEventListener("submit",async event=>{
    event.preventDefault();
    const amount=Number(document.querySelector("#savingAmount").value), date=document.querySelector("#savingDate").value;
    const type=document.querySelector("#savingType").value, note=document.querySelector("#savingNote").value.trim().slice(0,80);
    if(!Number.isSafeInteger(amount)||amount<1||amount>100000000||!date){showToast("金額と日付を確認してください");return;}
    const old=savingRecordsCache.find(r=>r.id===editingSavingId);
    const todayKey=localDateString();
    const currentBalance=savingRecordsCache.filter(r=>String(r.date||"")<=todayKey).reduce((sum,r)=>sum+(r.type==="deposit"?1:-1)*r.amount,0);
    const oldContribution=old&&String(old.date||"")<=todayKey?(old.type==="deposit"?1:-1)*old.amount:0;
    const balanceWithoutEdited=currentBalance-oldContribution;
    if(type==="withdrawal" && amount>balanceWithoutEdited){showToast("貯金残高を超える金額は引き出せません");return;}
    const record={id:editingSavingId||makeId(),type,amount,date,note,createdAt:old?.createdAt||new Date().toISOString(),updatedAt:new Date().toISOString()};
    const next=editingSavingId?savingRecordsCache.map(r=>r.id===editingSavingId?record:r):[...savingRecordsCache,record];
    try { await setValue(SAVING_KEY,next); savingRecordsCache=next; resetSavingForm(); renderSavingRecords(); updateMoneySummary(); await refreshDashboard(); showToast("貯金を保存しました"); }
    catch(error) { showToast("貯金を保存できませんでした"); }
  });
  document.querySelector("#cancelSavingEdit").addEventListener("click",resetSavingForm);
}

const PAYROLL_KEY = "payroll-records";
const PAYROLL_EARNING_FIELDS = [
  {key:"basePay",label:"基本給"},
  {key:"transportAllowance",label:"交通費"},
  {key:"overtimeAllowance",label:"残業手当"},
  {key:"nightAllowance",label:"深夜手当"},
  {key:"holidayAllowance",label:"休日手当"},
  {key:"bonus",label:"賞与"},
  {key:"otherAllowance",label:"その他の手当"}
];
const PAYROLL_DEDUCTION_FIELDS = [
  {key:"incomeTax",label:"所得税"},
  {key:"residentTax",label:"住民税"},
  {key:"healthInsurance",label:"健康保険"},
  {key:"pension",label:"厚生年金"},
  {key:"employmentInsurance",label:"雇用保険"},
  {key:"otherDeductions",label:"その他"}
];
let payrollRecordsCache = [];
let editingPayrollId = null;
let selectedPayrollCompareIds = new Set();
const PAYROLL_ATTACHMENT_MAX_BYTES = 1572864;
const PAYROLL_ATTACHMENT_TYPES = new Set(["application/pdf","image/jpeg","image/png","image/webp"]);
function readPayrollAttachment(file) {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result||""));
    reader.onerror=()=>reject(new Error("ファイルを読み込めませんでした。"));
    reader.readAsDataURL(file);
  });
}
function isSafePayrollAttachment(attachment) {
  return !!attachment&&PAYROLL_ATTACHMENT_TYPES.has(attachment.type)&&
    Number.isInteger(attachment.size)&&attachment.size>0&&attachment.size<=PAYROLL_ATTACHMENT_MAX_BYTES&&
    typeof attachment.name==="string"&&typeof attachment.dataUrl==="string"&&
    attachment.dataUrl.startsWith("data:"+attachment.type+";base64,");
}
function payrollAttachmentLabel(attachment) {
  if(!attachment)return "ファイルは添付されていません。";
  return isSafePayrollAttachment(attachment)
    ?"添付済み："+attachment.name+" · "+(attachment.size/1024).toFixed(0)+"KB"
    :"添付データを確認できません。";
}
async function removePayrollAttachment(id) {
  const record=payrollRecordsCache.find(item=>item.id===id);
  if(!record?.attachment||!confirm("この給与明細ファイルを削除しますか？"))return;
  const next=payrollRecordsCache.map(item=>item.id===id?{...item,attachment:null,updatedAt:new Date().toISOString()}:item);
  try{await setValue(PAYROLL_KEY,next);payrollRecordsCache=next;renderPayrollRecords();showToast("添付ファイルを削除しました");}
  catch(error){showToast("添付ファイルを削除できませんでした");}
}
function getPayrollEarnings(record) {
  return PAYROLL_EARNING_FIELDS.map(field => ({
    ...field,
    value: record[field.key] === null || record[field.key] === undefined || record[field.key] === ""
      ? null : Number(record[field.key])
  }));
}
function payrollEarningsSummary(record) {
  const items=getPayrollEarnings(record),entered=items.filter(item=>item.value!==null);
  if(!entered.length)return "支給内訳未登録";
  const sum=entered.reduce((total,item)=>total+item.value,0);
  const detail=entered.map(item=>item.label+" "+yen(item.value)).join(" · ");
  if(entered.length!==items.length)return detail+" · 一部入力（"+entered.length+"/7項目）";
  const diff=Number(record.gross||0)-sum;
  return detail+" · 内訳合計 "+yen(sum)+" · 総支給額との差 "+(diff===0?"なし":(diff>0?"+":"−")+yen(Math.abs(diff)));
}
function getPayrollBreakdown(record) {
  return PAYROLL_DEDUCTION_FIELDS.map(field => ({
    ...field,
    value: record[field.key] === null || record[field.key] === undefined || record[field.key] === ""
      ? null : Number(record[field.key])
  }));
}
function payrollBreakdownSummary(record) {
  const items=getPayrollBreakdown(record),entered=items.filter(item=>item.value!==null);
  if(!entered.length)return "控除内訳未登録";
  const sum=entered.reduce((total,item)=>total+item.value,0);
  const detail=entered.map(item=>item.label+" "+yen(item.value)).join(" · ");
  if(entered.length!==items.length)return detail+" · 一部入力（"+entered.length+"/6項目）";
  const diff=Number(record.deductions||0)-sum;
  return detail+" · 内訳合計 "+yen(sum)+" · 合計との差 "+(diff===0?"なし":(diff>0?"+":"−")+yen(Math.abs(diff)));
}

function payrollConsistencyWarnings(record) {
  const warnings=[];
  if(Number(record.net)!==Number(record.gross)-Number(record.deductions))warnings.push("手取り計算");
  const earnings=getPayrollEarnings(record);
  if(earnings.every(item=>item.value!==null)&&earnings.reduce((sum,item)=>sum+item.value,0)!==Number(record.gross))warnings.push("支給内訳");
  const deductions=getPayrollBreakdown(record);
  if(deductions.every(item=>item.value!==null)&&deductions.reduce((sum,item)=>sum+item.value,0)!==Number(record.deductions))warnings.push("控除内訳");
  return warnings;
}

function resetPayrollForm() {
  editingPayrollId = null;
  const form = document.querySelector("#payrollForm");
  if (!form) return;
  form.reset();
  document.querySelector("#payrollRecordId").value = "";
  document.querySelector("#payrollPayday").value = localDateString();
  document.querySelector("#payrollPeriodStart").value = "";
  document.querySelector("#payrollPeriodEnd").value = "";
  document.querySelector("#payrollAttachment").value = "";
  document.querySelector("#payrollAttachmentStatus").textContent = "ファイルは添付されていません。";
  PAYROLL_EARNING_FIELDS.forEach(field=>{const input=document.querySelector("#payroll"+field.key[0].toUpperCase()+field.key.slice(1));if(input)input.value="";});
  PAYROLL_DEDUCTION_FIELDS.forEach(field=>{const input=document.querySelector("#payroll"+field.key[0].toUpperCase()+field.key.slice(1));if(input)input.value="";});
  document.querySelector("#payrollFormTitle").textContent = "給与明細を登録";
  document.querySelector("#savePayrollRecord").textContent = "給与明細を保存";
  document.querySelector("#cancelPayrollEdit").hidden = true;
  updatePayrollPreview();
}

function updatePayrollPreview() {
  const gross = Number(document.querySelector("#payrollGross")?.value) || 0;
  const deductions = Number(document.querySelector("#payrollDeductions")?.value) || 0;
  const net = Number(document.querySelector("#payrollNet")?.value) || 0;
  const expected = Number(document.querySelector("#payrollExpected")?.value) || 0;
  const preview = document.querySelector("#payrollDifference");
  if (preview) preview.textContent = expected > 0 ? (net - expected >= 0 ? "+" : "−") + yen(Math.abs(net - expected)) : "予定額を入力すると差額を表示";
  const calculated = document.querySelector("#payrollCalculatedNet");
  if (calculated) calculated.textContent = yen(Math.max(0, gross - deductions));
  const hint = document.querySelector("#payrollValidation");
  if (hint) {
    if (!(gross > 0 && deductions <= gross && net > 0 && net <= gross)) {
      hint.textContent = "総支給額・控除額・差引支給額を確認してください。";
    } else if (net !== gross - deductions) {
      hint.textContent = "差額あり：差引支給額は総支給額 − 控除額と一致していません。";
    } else {
      hint.textContent = "計算一致：総支給額 − 控除額 = 差引支給額";
    }
  }
}

function renderPayrollAnalytics() {
  const select=document.querySelector("#payrollAnalysisYear"),host=document.querySelector("#payrollAnalysis");
  if(!select||!host)return;
  const currentYear=new Date().getFullYear(),years=new Set(Array.from({length:6},(_,i)=>String(currentYear-4+i)));
  payrollRecordsCache.forEach(record=>{if(/^\d{4}-\d{2}-\d{2}$/.test(record.payday||""))years.add(record.payday.slice(0,4));});
  const selected=select.value||String(currentYear);select.replaceChildren();
  [...years].sort().forEach(year=>{const option=document.createElement("option");option.value=year;option.textContent=year+"年";select.append(option);});
  select.value=years.has(selected)?selected:String(currentYear);
  const year=select.value,annual=payrollRecordsCache.filter(record=>String(record.payday||"").startsWith(year));
  const gross=annual.reduce((s,r)=>s+(Number(r.gross)||0),0),deductions=annual.reduce((s,r)=>s+(Number(r.deductions)||0),0),net=annual.reduce((s,r)=>s+(Number(r.net)||0),0);
  document.querySelector("#payrollYearGross").textContent=yen(gross);document.querySelector("#payrollYearNet").textContent=yen(net);
  host.replaceChildren();
  const summary=document.createElement("div");summary.className="payroll-analysis-summary";
  [["総支給額",gross],["控除額",deductions],["手取り",net]].forEach(([label,value])=>{const card=document.createElement("div");card.className="payroll-analysis-metric";const caption=document.createElement("span");caption.textContent=label;const amount=document.createElement("strong");amount.textContent=yen(value);card.append(caption,amount);summary.append(card);});
  host.append(summary);
  const heading=document.createElement("h3");heading.className="payroll-analysis-heading";heading.textContent="月別の支給額";host.append(heading);
  const monthList=document.createElement("div");monthList.className="payroll-month-list";
  for(let month=1;month<=12;month++){const key=year+"-"+String(month).padStart(2,"0"),records=annual.filter(r=>String(r.payday||"").startsWith(key));const g=records.reduce((s,r)=>s+(Number(r.gross)||0),0),d=records.reduce((s,r)=>s+(Number(r.deductions)||0),0),n=records.reduce((s,r)=>s+(Number(r.net)||0),0);const row=document.createElement("article");row.className="payroll-month-row";const label=document.createElement("strong");label.textContent=month+"月";const detail=document.createElement("span");detail.textContent=records.length?"総支給 "+yen(g)+" · 控除 "+yen(d)+" · 手取り "+yen(n):"明細なし";row.append(label,detail);monthList.append(row);}
  host.append(monthList);
  const trendTitle=document.createElement("h3");trendTitle.className="payroll-analysis-heading";trendTitle.textContent="月別推移グラフ";host.append(trendTitle);
  const trend=document.createElement("div");trend.className="payroll-trend-chart";
  const monthly=Array.from({length:12},(_,index)=>{
    const key=year+"-"+String(index+1).padStart(2,"0"),records=annual.filter(r=>String(r.payday||"").startsWith(key));
    return {month:index+1,gross:records.reduce((s,r)=>s+(Number(r.gross)||0),0),deductions:records.reduce((s,r)=>s+(Number(r.deductions)||0),0),net:records.reduce((s,r)=>s+(Number(r.net)||0),0)};
  });
  const maxGross=Math.max(1,...monthly.map(item=>item.gross));
  monthly.forEach(item=>{
    const group=document.createElement("div");group.className="payroll-trend-month";
    const label=document.createElement("strong");label.textContent=item.month+"月";group.append(label);
    [["総支給",item.gross,"gross"],["控除",item.deductions,"deductions"],["手取り",item.net,"net"]].forEach(([name,value,type])=>{
      const line=document.createElement("div");line.className="payroll-trend-line";
      const caption=document.createElement("span");caption.textContent=name;
      const track=document.createElement("div");track.className="payroll-trend-track";
      const bar=document.createElement("i");bar.className="payroll-trend-bar "+type;bar.style.width=(value/maxGross*100)+"%";track.append(bar);
      const amount=document.createElement("b");amount.textContent=yen(value);line.append(caption,track,amount);group.append(line);
    });
    trend.append(group);
  });
  host.append(trend);
  const compositionTitle=document.createElement("h3");compositionTitle.className="payroll-analysis-heading";compositionTitle.textContent="支給項目の構成比";host.append(compositionTitle);
  const composition=document.createElement("div");composition.className="payroll-composition";
  const earningTotals=PAYROLL_EARNING_FIELDS.map(field=>{
    const entries=annual.filter(record=>record[field.key]!==null&&record[field.key]!==undefined&&record[field.key]!=="");
    return {...field,total:entries.reduce((sum,record)=>sum+(Number(record[field.key])||0),0),count:entries.length};
  });
  const compositionTotal=earningTotals.reduce((sum,item)=>sum+item.total,0);
  const compositionCoverage=annual.filter(record=>getPayrollEarnings(record).some(item=>item.value!==null)).length;
  const coverage=document.createElement("p");coverage.className="payroll-deduction-note";coverage.textContent="内訳が1項目以上入力された明細："+compositionCoverage+" / "+annual.length+"件。入力済み項目の合計を母数にした参考比率です。";composition.append(coverage);
  earningTotals.forEach(item=>{
    const row=document.createElement("div");row.className="payroll-composition-row";
    const label=document.createElement("span");label.textContent=item.label;
    const track=document.createElement("div");track.className="payroll-trend-track";
    const bar=document.createElement("i");bar.className="payroll-trend-bar composition";bar.style.width=(compositionTotal?item.total/compositionTotal*100:0)+"%";track.append(bar);
    const value=document.createElement("b");value.textContent=compositionTotal?yen(item.total)+" · "+(item.total/compositionTotal*100).toFixed(1)+"%":"未登録";
    row.append(label,track,value);composition.append(row);
  });
  host.append(composition);
  const reconcileTitle=document.createElement("h3");reconcileTitle.className="payroll-analysis-heading";reconcileTitle.textContent="勤務記録との照合";host.append(reconcileTitle);
  const reconciliation=document.createElement("div");reconciliation.className="payroll-reconciliation-list";
  annual.forEach(record=>{
    const row=document.createElement("article");row.className="payroll-reconciliation-row";
    const periodValid=record.periodStart&&record.periodEnd&&record.periodStart<=record.periodEnd;
    const matched=periodValid?workRecordsCache.filter(work=>work.date>=record.periodStart&&work.date<=record.periodEnd&&
      (workplacesCache.find(place=>place.id===work.workplaceId)?.name||"")===record.workplace):[];
    const minutes=matched.reduce((sum,work)=>sum+(Number(work.actualMinutes)||0),0);
    const estimate=matched.reduce((sum,work)=>sum+(Number(work.estimatedPay)||0),0);
    const title=document.createElement("strong");title.textContent=record.workplace+" · "+record.payday;
    const detail=document.createElement("span");
    if(!periodValid){detail.textContent="対象勤務期間が未登録です。明細を編集して期間を設定してください。";}
    else {const diff=Number(record.gross)-estimate;const rate=estimate>0?(diff/estimate*100):null;detail.textContent="勤務 "+(minutes/60).toFixed(1)+"時間 · 勤務記録の給与見込み "+yen(estimate)+" · 明細との差 "+(diff>=0?"+":"−")+yen(Math.abs(diff))+(rate===null?"":" ("+(rate>=0?"+":"")+rate.toFixed(1)+"%)");}
    row.append(title,detail);reconciliation.append(row);
  });
  if(!annual.length){const empty=document.createElement("p");empty.className="muted";empty.textContent="対象年の給与明細がありません。";reconciliation.append(empty);}
  host.append(reconciliation);
  const earningTitle=document.createElement("h3");earningTitle.className="payroll-analysis-heading";earningTitle.textContent="支給項目別の年間集計";host.append(earningTitle);
  const earningList=document.createElement("div");earningList.className="payroll-deduction-list";
  const earningComplete=annual.filter(record=>getPayrollEarnings(record).every(item=>item.value!==null)).length;
  const earningNote=document.createElement("p");earningNote.className="payroll-deduction-note";
  earningNote.textContent="内訳を7項目すべて登録済み："+earningComplete+" / "+annual.length+"件。未入力の項目は集計に含めません。";earningList.append(earningNote);
  PAYROLL_EARNING_FIELDS.forEach(field=>{
    const entries=annual.filter(record=>record[field.key]!==null&&record[field.key]!==undefined&&record[field.key]!=="");
    const total=entries.reduce((sum,record)=>sum+(Number(record[field.key])||0),0);
    const row=document.createElement("div");row.className="payroll-deduction-row";
    const label=document.createElement("strong");label.textContent=field.label;
    const amount=document.createElement("span");amount.textContent=entries.length?yen(total)+" · "+entries.length+"件入力":"内訳未登録";
    row.append(label,amount);earningList.append(row);
  });
  const earningNoteEnd=document.createElement("p");earningNoteEnd.className="payroll-deduction-note";
  earningNoteEnd.textContent="内訳合計と総支給額が一致しない場合は、入力漏れや明細上の別項目がないか確認してください。自動補正は行いません。";
  earningList.append(earningNoteEnd);host.append(earningList);
  const deductionTitle=document.createElement("h3");deductionTitle.className="payroll-analysis-heading";deductionTitle.textContent="控除項目別の年間集計";host.append(deductionTitle);
  const deductionList=document.createElement("div");deductionList.className="payroll-deduction-list";
  const completeCount=annual.filter(record=>getPayrollBreakdown(record).every(item=>item.value!==null)).length;
  const completeNote=document.createElement("p");completeNote.className="payroll-deduction-note";
  completeNote.textContent="内訳を6項目すべて登録済み："+completeCount+" / "+annual.length+"件。未入力の項目は集計に含めません。";deductionList.append(completeNote);
  PAYROLL_DEDUCTION_FIELDS.forEach(field=>{
    const entries=annual.filter(record=>record[field.key]!==null&&record[field.key]!==undefined&&record[field.key]!=="");
    const total=entries.reduce((sum,record)=>sum+(Number(record[field.key])||0),0);
    const row=document.createElement("div");row.className="payroll-deduction-row";
    const label=document.createElement("strong");label.textContent=field.label;
    const amount=document.createElement("span");amount.textContent=entries.length?yen(total)+" · "+entries.length+"件入力":"内訳未登録";
    row.append(label,amount);deductionList.append(row);
  });
  const reconciliationNote=document.createElement("p");reconciliationNote.className="payroll-deduction-note";
  reconciliationNote.textContent="内訳合計と控除額合計が一致しない場合は、入力漏れや明細上の別項目がないか確認してください。アプリ側で金額を補正することはありません。";
  deductionList.append(reconciliationNote);host.append(deductionList);
  const workplaceTitle=document.createElement("h3");workplaceTitle.className="payroll-analysis-heading";workplaceTitle.textContent="勤務先別の年間集計";host.append(workplaceTitle);
  const workplaceList=document.createElement("div");workplaceList.className="payroll-workplace-list";const totals=new Map();
  annual.forEach(r=>{const name=String(r.workplace||"勤務先未入力"),v=totals.get(name)||{gross:0,net:0,count:0};v.gross+=Number(r.gross)||0;v.net+=Number(r.net)||0;v.count++;totals.set(name,v);});
  if(!totals.size){const empty=document.createElement("p");empty.className="muted";empty.textContent="この年の給与明細はまだありません。";workplaceList.append(empty);}
  [...totals.entries()].sort((a,b)=>b[1].gross-a[1].gross).forEach(([name,v])=>{const row=document.createElement("div");row.className="payroll-workplace-row";const title=document.createElement("strong");title.textContent=name;const detail=document.createElement("span");detail.textContent=v.count+"件 · 総支給 "+yen(v.gross)+" · 手取り "+yen(v.net);row.append(title,detail);workplaceList.append(row);});
  host.append(workplaceList);
  renderPayrollAnnualReport(year,annual);
}
function renderPayrollAnnualReport(year,records) {
  const report=document.querySelector("#payrollAnnualReport");if(!report)return;
  report.replaceChildren();
  const heading=document.createElement("h2");heading.textContent="給与年間レポート · "+year+"年";report.append(heading);
  const intro=document.createElement("p");intro.className="payroll-report-note";intro.textContent="支給日が対象暦年に該当する登録済み給与明細を集計しています。";report.append(intro);
  const total=(key)=>records.reduce((sum,item)=>sum+(Number(item[key])||0),0);
  const metrics=document.createElement("div");metrics.className="payroll-report-metrics";
  [["明細件数",records.length+"件"],["総支給額",yen(total("gross"))],["控除額",yen(total("deductions"))],["手取り",yen(total("net"))]].forEach(([label,value])=>{const card=document.createElement("div");card.className="payroll-report-metric";const name=document.createElement("span");name.textContent=label;const amount=document.createElement("strong");amount.textContent=value;card.append(name,amount);metrics.append(card);});
  report.append(metrics);
  const addTable=(title,headers,rows)=>{
    const section=document.createElement("section");section.className="payroll-report-section";
    const h=document.createElement("h3");h.textContent=title;section.append(h);
    const table=document.createElement("table");const thead=document.createElement("thead"),headRow=document.createElement("tr");
    headers.forEach(value=>{const th=document.createElement("th");th.textContent=value;headRow.append(th);});thead.append(headRow);table.append(thead);
    const tbody=document.createElement("tbody");
    if(!rows.length){const tr=document.createElement("tr"),td=document.createElement("td");td.colSpan=headers.length;td.textContent="データなし";tr.append(td);tbody.append(tr);}
    rows.forEach(values=>{const tr=document.createElement("tr");values.forEach(value=>{const td=document.createElement("td");td.textContent=String(value);tr.append(td);});tbody.append(tr);});
    table.append(tbody);section.append(table);report.append(section);
  };
  const monthly=Array.from({length:12},(_,index)=>{const month=index+1,items=records.filter(r=>String(r.payday||"").startsWith(year+"-"+String(month).padStart(2,"0")));return [month+"月",items.length+"件",yen(items.reduce((s,r)=>s+(Number(r.gross)||0),0)),yen(items.reduce((s,r)=>s+(Number(r.deductions)||0),0)),yen(items.reduce((s,r)=>s+(Number(r.net)||0),0))];});
  addTable("月別の給与",["月","明細","総支給","控除","手取り"],monthly);
  const workplaceMap=new Map();records.forEach(r=>{const name=String(r.workplace||"勤務先未入力"),v=workplaceMap.get(name)||{gross:0,net:0,count:0};v.gross+=Number(r.gross)||0;v.net+=Number(r.net)||0;v.count++;workplaceMap.set(name,v);});
  addTable("勤務先別の集計",["勤務先","明細","総支給","手取り"],[...workplaceMap].sort((a,b)=>b[1].gross-a[1].gross).map(([name,v])=>[name,v.count+"件",yen(v.gross),yen(v.net)]));
  addTable("控除項目の年間内訳",["項目","合計","入力済み明細"],PAYROLL_DEDUCTION_FIELDS.map(field=>{const entries=records.filter(r=>r[field.key]!==null&&r[field.key]!==undefined&&r[field.key]!=="");return [field.label,entries.length?yen(entries.reduce((s,r)=>s+(Number(r[field.key])||0),0)):"未登録",entries.length+" / "+records.length+"件"]; }));
  const note=document.createElement("p");note.className="payroll-report-note";note.textContent="このレポートは登録された給与明細の集計です。未入力の内訳は推測・補完していません。税額や扶養・社会保険資格を判定する公的書類ではありません。作成日："+new Date().toLocaleDateString("ja-JP");report.append(note);
}
function payrollFiscalYear(payday) {
  if(!/^\d{4}-\d{2}-\d{2}$/.test(payday||""))return null;
  const year=Number(payday.slice(0,4)),month=Number(payday.slice(5,7));
  return month>=4?year:year-1;
}
function renderPayrollArchive() {
  const yearSelect=document.querySelector("#payrollArchiveYear"),monthSelect=document.querySelector("#payrollArchiveMonth"),attachmentSelect=document.querySelector("#payrollArchiveAttachment"),list=document.querySelector("#payrollArchiveList"),summary=document.querySelector("#payrollArchiveSummary");
  if(!yearSelect||!monthSelect||!attachmentSelect||!list||!summary)return;
  const now=new Date(),currentFiscalYear=now.getMonth()>=3?now.getFullYear():now.getFullYear()-1;
  const years=new Set(Array.from({length:6},(_,i)=>currentFiscalYear-4+i));
  payrollRecordsCache.forEach(record=>{const value=payrollFiscalYear(record.payday);if(value!==null)years.add(value);});
  const selected=Number(yearSelect.value)||currentFiscalYear;yearSelect.replaceChildren();
  [...years].sort((a,b)=>b-a).forEach(value=>{const option=document.createElement("option");option.value=String(value);option.textContent=value+"年度（"+value+"年4月〜"+(value+1)+"年3月）";yearSelect.append(option);});
  yearSelect.value=years.has(selected)?String(selected):String(currentFiscalYear);
  const year=Number(yearSelect.value),month=monthSelect.value||"all",attachment=attachmentSelect.value||"all";
  const annual=payrollRecordsCache.filter(record=>payrollFiscalYear(record.payday)===year);
  const filtered=annual.filter(record=>(month==="all"||record.payday.slice(5,7)===month)&&(attachment==="all"||(attachment==="attached"?isSafePayrollAttachment(record.attachment):!record.attachment)));
  const gross=filtered.reduce((sum,record)=>sum+(Number(record.gross)||0),0),deductions=filtered.reduce((sum,record)=>sum+(Number(record.deductions)||0),0),net=filtered.reduce((sum,record)=>sum+(Number(record.net)||0),0);
  summary.replaceChildren();
  [["明細",filtered.length+"件"],["総支給",yen(gross)],["控除",yen(deductions)],["手取り",yen(net)]].forEach(([label,value])=>{const card=document.createElement("div");card.className="payroll-archive-metric";const caption=document.createElement("span");caption.textContent=label;const amount=document.createElement("strong");amount.textContent=value;card.append(caption,amount);summary.append(card);});
  list.replaceChildren();
  if(!filtered.length){const empty=document.createElement("p");empty.className="muted";empty.textContent="条件に一致する給与明細はありません。";list.append(empty);}
  [...filtered].sort((a,b)=>b.payday.localeCompare(a.payday)).forEach(record=>{
    const row=document.createElement("article");row.className="payroll-archive-row";
    const info=document.createElement("div");info.className="payroll-archive-info";
    const title=document.createElement("strong");title.textContent=record.payday+" · "+(record.workplace||"勤務先未入力");
    const detail=document.createElement("span");detail.textContent="総支給 "+yen(record.gross)+" · 手取り "+yen(record.net);
    const file=document.createElement("small");file.textContent=isSafePayrollAttachment(record.attachment)?"添付あり："+record.attachment.name:"添付なし";
    info.append(title,detail,file);
    const actions=document.createElement("div");actions.className="payroll-archive-row-actions";
    const edit=document.createElement("button");edit.type="button";edit.className="small-action";edit.textContent="編集";edit.addEventListener("click",()=>editPayrollRecord(record.id));actions.append(edit);
    if(isSafePayrollAttachment(record.attachment)){const open=document.createElement("a");open.className="small-action";open.textContent="明細を開く";open.href=record.attachment.dataUrl;open.target="_blank";open.rel="noopener noreferrer";actions.append(open);}
    row.append(info,actions);list.append(row);
  });
}
function exportPayrollFiscalArchive() {
  const year=Number(document.querySelector("#payrollArchiveYear")?.value);
  if(!Number.isInteger(year)||year<1900||year>9999){showToast("対象年度を確認してください");return;}
  const records=payrollRecordsCache.filter(record=>payrollFiscalYear(record.payday)===year);
  if(!records.length){showToast("この年度に保存された給与明細はありません");return;}
  const payload={app:"folio.Arbeit",schemaVersion:1,archiveType:"payroll-fiscal-year",fiscalYearStart:year,exportedAt:new Date().toISOString(),records};
  downloadBackup(payload,"payroll-fy"+year);
  showToast(year+"年度の給与明細をバックアップしました");
}
function csvCell(value) {
  let text=String(value??"");
  if(/^[\s]*[=+@]/.test(text)||/^[\s]*-/.test(text))text="'"+text;
  return '"'+text.replace(/"/g,'""')+'"';
}
function downloadPayrollCsv() {
  const year=Number(document.querySelector("#payrollArchiveYear")?.value);
  const month=document.querySelector("#payrollArchiveMonth")?.value||"all";
  const attachment=document.querySelector("#payrollArchiveAttachment")?.value||"all";
  if(!Number.isInteger(year)||year<1900||year>9999){showToast("対象年度を確認してください");return;}
  const records=payrollRecordsCache.filter(record=>payrollFiscalYear(record.payday)===year&&
    (month==="all"||record.payday.slice(5,7)===month)&&
    (attachment==="all"||(attachment==="attached"?isSafePayrollAttachment(record.attachment):!record.attachment)))
    .sort((a,b)=>a.payday.localeCompare(b.payday));
  if(!records.length){showToast("出力する給与明細がありません");return;}
  const headers=["支給日","対象勤務期間開始","対象勤務期間終了","勤務先","総支給額","控除額合計","差引支給額","予定受取額","予定との差額",...PAYROLL_EARNING_FIELDS.map(field=>field.label),...PAYROLL_DEDUCTION_FIELDS.map(field=>field.label),"添付ファイル名","メモ"];
  const rows=records.map(record=>[
    record.payday,record.periodStart||"",record.periodEnd||"",record.workplace||"",record.gross??"",record.deductions??"",record.net??"",record.expected??"",
    Number(record.net||0)-Number(record.expected||0),
    ...PAYROLL_EARNING_FIELDS.map(field=>record[field.key]??""),
    ...PAYROLL_DEDUCTION_FIELDS.map(field=>record[field.key]??""),
    isSafePayrollAttachment(record.attachment)?record.attachment.name:"",record.note||""
  ]);
  const csv="\uFEFF"+[headers,...rows].map(row=>row.map(csvCell).join(",")).join("\r\n");
  const blob=new Blob([csv],{type:"text/csv;charset=utf-8"});
  const url=URL.createObjectURL(blob),link=document.createElement("a");
  link.href=url;link.download="folio-arbeit-payroll-"+year+"-"+(month==="all"?"all":month)+".csv";
  document.body.append(link);link.click();link.remove();window.setTimeout(()=>URL.revokeObjectURL(url),1000);
  showToast(records.length+"件の給与明細をCSV出力しました");
}

function renderPayrollCompare() {
  const host=document.querySelector("#payrollCompareResult");if(!host)return;
  host.replaceChildren();
  const selected=payrollRecordsCache.filter(record=>selectedPayrollCompareIds.has(record.id));
  if(selected.length!==2){const hint=document.createElement("p");hint.className="form-hint";hint.textContent="履歴から比較したい明細を2件選んでください。選択中："+selected.length+" / 2件";host.append(hint);return;}
  const [a,b]=[...selected].sort((x,y)=>String(x.payday).localeCompare(String(y.payday)));
  const heading=document.createElement("strong");heading.textContent="比較："+a.payday+" → "+b.payday;host.append(heading);
  const mismatch=[];
  if(a.workplace!==b.workplace)mismatch.push("勤務先が異なります");
  if((a.periodStart||"")!==(b.periodStart||"")||(a.periodEnd||"")!==(b.periodEnd||""))mismatch.push("対象勤務期間が異なります");
  if(mismatch.length){const note=document.createElement("p");note.className="payroll-compare-warning";note.textContent="比較条件に違いがあります："+mismatch.join("・")+"。金額差は参考として確認してください。";host.append(note);}
  const fields=[["総支給額","gross"],["控除額","deductions"],["手取り","net"]];
  [...PAYROLL_EARNING_FIELDS,...PAYROLL_DEDUCTION_FIELDS].forEach(field=>fields.push([field.label,field.key]));
  const table=document.createElement("div");table.className="payroll-compare-table";
  fields.forEach(([label,key])=>{
    const av=a[key],bv=b[key],known=av!==null&&av!==undefined&&av!==""&&bv!==null&&bv!==undefined&&bv!=="";
    const row=document.createElement("div");row.className="payroll-compare-row";
    const name=document.createElement("span");name.textContent=label;
    const left=document.createElement("b");left.textContent=av===null||av===undefined||av===""?"未入力":yen(av);
    const right=document.createElement("b");right.textContent=bv===null||bv===undefined||bv===""?"未入力":yen(bv);
    const diff=document.createElement("small");diff.textContent=known?((Number(bv)-Number(av)>=0?"+":"−")+yen(Math.abs(Number(bv)-Number(av)))):"比較不可（未入力）";
    row.append(name,left,right,diff);table.append(row);
  });
  host.append(table);
  const note=document.createElement("p");note.className="payroll-compare-note";note.textContent="差額は登録された明細同士の比較です。勤務時間・締日・手当・控除条件の違いを確認し、差額だけで誤りと判断しないでください。";host.append(note);
}

function renderPayrollRecords() {
  const list=document.querySelector("#payrollRecordList");if(!list)return;list.replaceChildren();
  const sorted=[...payrollRecordsCache].sort((a,b)=>b.payday.localeCompare(a.payday)||b.createdAt.localeCompare(a.createdAt));
  if(!sorted.length){const empty=document.createElement("p");empty.className="muted";empty.textContent="給与明細はまだ登録されていません。";list.append(empty);}
  sorted.forEach(record=>{
    const row=document.createElement("article");row.className="money-record-item payroll-record-item";
    const main=document.createElement("div");main.className="money-record-main";
    const compareLabel=document.createElement("label");compareLabel.className="payroll-compare-select";
    const compareBox=document.createElement("input");compareBox.type="checkbox";compareBox.checked=selectedPayrollCompareIds.has(record.id);compareBox.setAttribute("aria-label",record.payday+"の明細を比較対象にする");
    compareBox.addEventListener("change",()=>{if(compareBox.checked){if(selectedPayrollCompareIds.size>=2){compareBox.checked=false;showToast("比較できる明細は2件までです");return;}selectedPayrollCompareIds.add(record.id);}else selectedPayrollCompareIds.delete(record.id);renderPayrollCompare();});
    const compareText=document.createElement("span");compareText.textContent="比較する";
    compareLabel.append(compareBox,compareText);
    const title=document.createElement("strong");title.textContent=record.workplace||"勤務先未入力";
    const meta=document.createElement("span");meta.textContent=record.payday+" · 総支給 "+yen(record.gross)+" · 控除 "+yen(record.deductions);
    const detail=document.createElement("small");detail.textContent="差引支給 "+yen(record.net)+(record.expected>0?" · 予定との差 "+(record.net-record.expected>=0?"+":"−")+yen(Math.abs(record.net-record.expected)):"");
    const earning=document.createElement("small");earning.className="payroll-record-breakdown";earning.textContent=payrollEarningsSummary(record);
    const breakdown=document.createElement("small");breakdown.className="payroll-record-breakdown";breakdown.textContent=payrollBreakdownSummary(record);
    main.append(compareLabel,title,meta,detail,earning,breakdown);
    const warnings=payrollConsistencyWarnings(record);
    if(warnings.length){const warning=document.createElement("small");warning.className="payroll-record-breakdown";warning.textContent="要確認："+warnings.join("・")+"が一致していません";main.append(warning);}
    if(record.attachment&&isSafePayrollAttachment(record.attachment)){
      const attachmentRow=document.createElement("div");attachmentRow.className="payroll-attachment-actions";
      const open=document.createElement("a");open.className="small-action";open.textContent="明細を開く";open.href=record.attachment.dataUrl;open.target="_blank";open.rel="noopener noreferrer";open.setAttribute("aria-label",record.attachment.name+"を新しいタブで開く");
      const filename=document.createElement("small");filename.textContent=record.attachment.name+" · "+(record.attachment.size/1024).toFixed(0)+"KB";
      const remove=document.createElement("button");remove.type="button";remove.className="small-action danger-action";remove.textContent="ファイル削除";remove.addEventListener("click",()=>removePayrollAttachment(record.id));
      attachmentRow.append(open,filename,remove);main.append(attachmentRow);
    }else{const noFile=document.createElement("small");noFile.className="payroll-record-breakdown";noFile.textContent=record.attachment?"添付データを確認できません。":"添付ファイルなし";main.append(noFile);
      if(record.attachment){const remove=document.createElement("button");remove.type="button";remove.className="small-action danger-action";remove.textContent="不正な添付データを削除";remove.addEventListener("click",()=>removePayrollAttachment(record.id));main.append(remove);}
    }
    const actions=document.createElement("div");actions.className="money-record-actions";
    const amount=document.createElement("b");amount.className="money-positive";amount.textContent=yen(record.net);
    const edit=document.createElement("button");edit.type="button";edit.className="small-action";edit.textContent="編集";edit.addEventListener("click",()=>editPayrollRecord(record.id));
    const del=document.createElement("button");del.type="button";del.className="small-action danger-action";del.textContent="削除";del.addEventListener("click",()=>deletePayrollRecord(record.id));
    actions.append(amount,edit,del);row.append(main,actions);list.append(row);
  });
  renderPayrollAnalytics();
  renderPayrollArchive();
  renderPayrollCompare();
}

function editPayrollRecord(id) {
  const record = payrollRecordsCache.find(item => item.id === id);
  if (!record) return;
  editingPayrollId = id;
  document.querySelector("#payrollRecordId").value = id;
  document.querySelector("#payrollPayday").value = record.payday;
  document.querySelector("#payrollPeriodStart").value = record.periodStart || "";
  document.querySelector("#payrollPeriodEnd").value = record.periodEnd || "";
  document.querySelector("#payrollWorkplace").value = record.workplace || "";
  document.querySelector("#payrollGross").value = record.gross;
  PAYROLL_EARNING_FIELDS.forEach(field=>{const input=document.querySelector("#payroll"+field.key[0].toUpperCase()+field.key.slice(1));if(input)input.value=record[field.key]??"";});
  document.querySelector("#payrollDeductions").value = record.deductions;
  PAYROLL_DEDUCTION_FIELDS.forEach(field=>{const input=document.querySelector("#payroll"+field.key[0].toUpperCase()+field.key.slice(1));if(input)input.value=record[field.key]??"";});
  document.querySelector("#payrollNet").value = record.net;
  document.querySelector("#payrollExpected").value = record.expected || "";
  document.querySelector("#payrollNote").value = record.note || "";
  document.querySelector("#payrollAttachment").value = "";
  document.querySelector("#payrollAttachmentStatus").textContent = payrollAttachmentLabel(record.attachment);
  document.querySelector("#payrollFormTitle").textContent = "給与明細を編集";
  document.querySelector("#savePayrollRecord").textContent = "変更を保存";
  document.querySelector("#cancelPayrollEdit").hidden = false;
  updatePayrollPreview();
  document.querySelector("#payrollForm").scrollIntoView({behavior:"smooth",block:"start"});
}

async function deletePayrollRecord(id) {
  if (!confirm("この給与明細を削除しますか？")) return;
  const next = payrollRecordsCache.filter(record => record.id !== id);
  try {
    await setValue(PAYROLL_KEY, next); payrollRecordsCache = next;
    renderPayrollRecords(); showToast("給与明細を削除しました");
  } catch (error) { showToast("削除できませんでした"); }
}

async function initializePayroll() {
  payrollRecordsCache = await getValue(PAYROLL_KEY).catch(() => []) || [];
  if (!Array.isArray(payrollRecordsCache)) payrollRecordsCache = [];
  renderPayrollRecords(); resetPayrollForm();
  document.querySelector("#payrollAnalysisYear")?.addEventListener("change", renderPayrollAnalytics);
  document.querySelector("#printPayrollReport")?.addEventListener("click",()=>{renderPayrollAnalytics();window.print();});
  ["#payrollArchiveYear","#payrollArchiveMonth","#payrollArchiveAttachment"].forEach(selector=>document.querySelector(selector)?.addEventListener("change",renderPayrollArchive));
  document.querySelector("#exportPayrollArchive")?.addEventListener("click",exportPayrollFiscalArchive);
  document.querySelector("#exportPayrollCsv")?.addEventListener("click",downloadPayrollCsv);
  document.querySelector("#payrollAttachment").addEventListener("change",event=>{
    const file=event.target.files?.[0],status=document.querySelector("#payrollAttachmentStatus");
    if(!file){status.textContent=payrollAttachmentLabel(getPayrollAttachment(editingPayrollId));return;}
    if(!PAYROLL_ATTACHMENT_TYPES.has(file.type)||file.size>PAYROLL_ATTACHMENT_MAX_BYTES){
      event.target.value="";status.textContent="対応形式はPDF・JPEG・PNG・WebP、サイズは1.5MBまでです。";showToast("ファイル形式またはサイズを確認してください。");return;
    }
    status.textContent="選択中："+file.name+" · "+(file.size/1024).toFixed(0)+"KB（保存時に添付）";
  });
  ["#payrollGross","#payrollDeductions","#payrollNet","#payrollExpected"].forEach(selector =>
    document.querySelector(selector).addEventListener("input", updatePayrollPreview));
  document.querySelector("#cancelPayrollEdit").addEventListener("click", resetPayrollForm);
  document.querySelector("#payrollForm").addEventListener("submit", async event => {
    event.preventDefault();
    const payday = document.querySelector("#payrollPayday").value;
    const periodStart = document.querySelector("#payrollPeriodStart").value;
    const periodEnd = document.querySelector("#payrollPeriodEnd").value;
    const workplace = document.querySelector("#payrollWorkplace").value.trim().slice(0,40);
    const gross = Number(document.querySelector("#payrollGross").value);
    const deductions = Number(document.querySelector("#payrollDeductions").value);
    const net = Number(document.querySelector("#payrollNet").value);
    const expectedRaw = document.querySelector("#payrollExpected").value;
    const expected = expectedRaw === "" ? 0 : Number(expectedRaw);
    const note = document.querySelector("#payrollNote").value.trim().slice(0,80);
    const earningValues={};
    let breakdownValid=true;
    PAYROLL_EARNING_FIELDS.forEach(field=>{
      const input=document.querySelector("#payroll"+field.key[0].toUpperCase()+field.key.slice(1));
      const raw=input?.value??"";
      const value=raw===""?null:Number(raw);
      if(value!==null&&(!Number.isSafeInteger(value)||value<0||value>100000000))breakdownValid=false;
      earningValues[field.key]=value;
    });
    const breakdownValues={};
    PAYROLL_DEDUCTION_FIELDS.forEach(field=>{
      const input=document.querySelector("#payroll"+field.key[0].toUpperCase()+field.key.slice(1));
      const raw=input?.value??"";
      const value=raw===""?null:Number(raw);
      if(value!==null&&(!Number.isSafeInteger(value)||value<0||value>100000000))breakdownValid=false;
      breakdownValues[field.key]=value;
    });
    const earningsComplete=PAYROLL_EARNING_FIELDS.every(field=>earningValues[field.key]!==null);
    const deductionsComplete=PAYROLL_DEDUCTION_FIELDS.every(field=>breakdownValues[field.key]!==null);
    const earningsTotal=PAYROLL_EARNING_FIELDS.reduce((sum,field)=>sum+(earningValues[field.key]??0),0);
    const deductionsTotal=PAYROLL_DEDUCTION_FIELDS.reduce((sum,field)=>sum+(breakdownValues[field.key]??0),0);
    if (!payday || !workplace || ((periodStart || periodEnd) && (!periodStart || !periodEnd || periodStart > periodEnd)) || !Number.isSafeInteger(gross) || gross < 1 || gross > 100000000 ||
        !Number.isSafeInteger(deductions) || deductions < 0 || deductions > gross ||
        !Number.isSafeInteger(net) || net < 1 || net > gross ||
        !Number.isSafeInteger(expected) || expected < 0 || expected > 100000000 || !breakdownValid) {
      showToast("給与明細の金額・日付・勤務先を確認してください"); return;
    }
    if(net!==gross-deductions){
      showToast("差引支給額が「総支給額 − 控除額」と一致しません。金額を確認してください");return;
    }
    if(earningsComplete&&earningsTotal!==gross){
      showToast("支給項目の合計が総支給額と一致しません");return;
    }
    if(deductionsComplete&&deductionsTotal!==deductions){
      showToast("控除項目の合計が控除額合計と一致しません");return;
    }
    const old = payrollRecordsCache.find(record => record.id === editingPayrollId);
    const attachmentFile=document.querySelector("#payrollAttachment").files?.[0];
    if(attachmentFile&&(!PAYROLL_ATTACHMENT_TYPES.has(attachmentFile.type)||attachmentFile.size>PAYROLL_ATTACHMENT_MAX_BYTES)){
      showToast("PDF・JPEG・PNG・WebPの1.5MB以下のファイルを選択してください");return;
    }
    let attachment=old?.attachment||null;
    try{if(attachmentFile)attachment={name:attachmentFile.name.slice(0,120),type:attachmentFile.type,size:attachmentFile.size,dataUrl:await readPayrollAttachment(attachmentFile)};}
    catch(error){showToast(error.message||"ファイルを読み込めませんでした");return;}
    const record = {id: editingPayrollId || makeId(), payday, workplace, periodStart, periodEnd, gross, deductions, net, expected, note, attachment, ...earningValues, ...breakdownValues,
      createdAt: old?.createdAt || new Date().toISOString(), updatedAt: new Date().toISOString()};
    const next = editingPayrollId ? payrollRecordsCache.map(item => item.id === editingPayrollId ? record : item) : [...payrollRecordsCache, record];
    try {
      await setValue(PAYROLL_KEY, next); payrollRecordsCache = next;
      resetPayrollForm(); renderPayrollRecords(); showToast("給与明細を保存しました");
    } catch (error) { showToast("給与明細を保存できませんでした"); }
  });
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
    if (file.size > 50 * 1024 * 1024) throw new Error("バックアップは50MB以下のファイルを選んでください。");
    const payload = JSON.parse(await file.text());
    if (payload?.app !== "folio.Arbeit" || payload?.schemaVersion !== 1 || payload?.archiveType) {
      throw new Error("全データのバックアップファイルを選んでください。年度別アーカイブは全体復元には使用できません。");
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

const TAX_PROFILE_KEY = "tax-profile";
const taxProfileFields = {
  age: "#taxProfileAge",
  student: "#taxProfileStudent",
  incomeType: "#taxProfileIncome",
  weeklyHours: "#taxProfileWeeklyHours",
  employerSize: "#taxProfileEmployerSize"
};
async function initializeTaxProfile() {
  const saved = await getValue(TAX_PROFILE_KEY).catch(() => null) || {};
  Object.entries(taxProfileFields).forEach(([key, selector]) => {
    const field = document.querySelector(selector);
    if (field) field.value = saved[key] ?? "";
  });
  const status = document.querySelector("#taxProfileStatus");
  if (status) status.textContent = saved.updatedAt ? "最終保存：" + new Date(saved.updatedAt).toLocaleString("ja-JP") : "まだ保存されていません。";
}
function getSimulationIncomeSnapshot() {
  const forecast = getSimulationYearForecast();
  const first = forecast[0];
  const last = forecast[forecast.length - 1];
  const workplaces = new Map();
  forecast.forEach((month) => month.plan.forEach((item) => {
    const current = workplaces.get(item.rowId) || { name: item.name, income: 0, hours: 0 };
    current.income += item.income;
    current.hours += item.hours;
    workplaces.set(item.rowId, current);
  }));
  return {
    periodStart: first?.monthKey || "",
    periodEnd: last?.monthKey || "",
    grossIncome: forecast.reduce((sum, month) => sum + month.income, 0),
    totalHours: forecast.reduce((sum, month) => sum + month.hours, 0),
    workplaces: [...workplaces.values()]
  };
}

function getCalendarYearIncome(year) {
  const prefix = String(year) + "-";
  const records = moneyRecordsCache.filter(record => String(record.date || "").startsWith(prefix));
  const salary = records.filter(record => record.type === "income" && record.category === "給与")
    .reduce((sum, record) => sum + Math.max(0, Number(record.amount) || 0), 0);
  const otherIncome = records.filter(record => record.type === "income" && record.category !== "給与")
    .reduce((sum, record) => sum + Math.max(0, Number(record.amount) || 0), 0);
  const workLogEstimate = workRecordsCache.filter(record => String(record.date || "").startsWith(prefix))
    .reduce((sum, record) => sum + Math.max(0, Number(record.estimatedPay) || 0), 0);
  const forecastMonths = getSimulationYearForecast().filter(month => month.monthKey.startsWith(prefix));
  return {
    year, salary, otherIncome, recordedIncome: salary + otherIncome, workLogEstimate,
    plannedIncome: forecastMonths.reduce((sum, month) => sum + month.income, 0),
    plannedHours: forecastMonths.reduce((sum, month) => sum + month.hours, 0),
    coveredMonths: forecastMonths.length,
    months: forecastMonths.map(month => month.monthKey)
  };
}

function renderCalendarYearIncome() {
  const select = document.querySelector("#calendarIncomeYear");
  const host = document.querySelector("#calendarIncomeSummary");
  if (!select || !host) return;
  const currentYear = new Date().getFullYear();
  if (!select.options.length) {
    for (let year = currentYear - 4; year <= currentYear + 1; year++) {
      const option = document.createElement("option");
      option.value = String(year);
      option.textContent = year + "年";
      select.append(option);
    }
    select.value = String(currentYear);
    select.addEventListener("change", renderCalendarYearIncome);
  }
  const year = Number(select.value) || currentYear;
  const current = getCalendarYearIncome(year);
  const previous = getCalendarYearIncome(year - 1);
  host.replaceChildren();
  const metrics = [
    ["給与として記録した収入", current.salary],
    ["その他の収入記録", current.otherIncome],
    ["収入記録の合計", current.recordedIncome],
    ["勤務記録からの給与見込み", current.workLogEstimate],
    ["シミュレーション予定収入", current.plannedIncome]
  ];
  metrics.forEach(([label, amount], index) => {
    const card = document.createElement("article");
    card.className = "calendar-income-metric" + (index === 2 ? " is-total" : "");
    const name = document.createElement("span"); name.textContent = label;
    const value = document.createElement("strong"); value.textContent = yen(amount);
    card.append(name, value); host.append(card);
  });
  const coverage = document.createElement("p");
  coverage.className = "calendar-income-note";
  coverage.textContent = current.coveredMonths
    ? `予定収入はシミュレーションの12か月プランのうち、${current.coveredMonths}か月分（${current.months[0]} 〜 ${current.months[current.months.length - 1]}）を集計。`
    : "選択した年に該当するシミュレーション月がありません。SIMULATIONの対象月を調整してください。";
  host.append(coverage);
  const note = document.createElement("p");
  note.className = "calendar-income-note";
  note.textContent = "収入記録はMONEYで「収入・給与」として登録した金額です。勤務記録の給与見込みとシミュレーション予定収入は別枠で表示し、二重計上しません。税務上の給与収入・所得と一致するとは限らないため、源泉徴収票などで確認してください。";
  host.append(note);
  const comparison = document.createElement("div");
  comparison.className = "calendar-income-previous";
  const label = document.createElement("span"); label.textContent = (year - 1) + "年の収入記録合計";
  const amount = document.createElement("strong"); amount.textContent = yen(previous.recordedIncome);
  comparison.append(label, amount); host.append(comparison);
}

function renderTaxSystemChecks(snapshot = getSimulationIncomeSnapshot()) {
  const host = document.querySelector("#taxSystemChecks");
  if (!host) return;
  getValue(TAX_PROFILE_KEY).then((profile) => {
    const results = evaluateTaxSystems(profile || {}, snapshot);
    host.replaceChildren();
    const meta = document.createElement("p");
    meta.className = "tax-check-meta";
    meta.textContent = `ルールセット ${RULES_VERSION} · 2026年12月26日確認`;
    host.append(meta);
    const incomeCard = document.createElement("section");
    incomeCard.className = "tax-income-context";
    const incomeLabel = document.createElement("span");
    incomeLabel.className = "tax-income-label";
    incomeLabel.textContent = "SIMULATIONの12か月収入見込み";
    const incomeTotal = document.createElement("strong");
    incomeTotal.textContent = yen(snapshot.grossIncome);
    const incomePeriod = document.createElement("p");
    incomePeriod.textContent = snapshot.periodStart && snapshot.periodEnd
      ? `${snapshot.periodStart.replace("-", "年 ")}月 〜 ${snapshot.periodEnd.replace("-", "年 ")}月 · ${snapshot.totalHours.toFixed(1)}時間`
      : "勤務先・勤務時間を入力すると表示されます。";
    incomeCard.append(incomeLabel, incomeTotal, incomePeriod);
    const periodNote = document.createElement("p");
    periodNote.className = "tax-income-note";
    periodNote.textContent = "これは選択月からの連続12か月の総支給額見込みです。暦年の税務上の収入・所得とは期間や計算方法が異なる場合があり、税額や扶養資格の判定にはそのまま使いません。";
    incomeCard.append(periodNote);
    if (snapshot.workplaces.length) {
      const breakdown = document.createElement("ul");
      snapshot.workplaces.forEach((workplace) => {
        const item = document.createElement("li");
        item.textContent = `${workplace.name}: ${yen(workplace.income)}（${workplace.hours.toFixed(1)}時間）`;
        breakdown.append(item);
      });
      incomeCard.append(breakdown);
    }
    host.append(incomeCard);
    results.forEach((result) => {
      const card = document.createElement("article");
      card.className = "tax-check-item";
      const head = document.createElement("div");
      head.className = "tax-check-head";
      const title = document.createElement("h3");
      title.textContent = result.title;
      const status = document.createElement("span");
      status.className = "tax-check-status";
      status.textContent = "追加確認が必要";
      head.append(title, status);
      const summary = document.createElement("p");
      summary.textContent = result.summary;
      const incomeNote = document.createElement("p");
      incomeNote.className = "tax-check-income-note";
      incomeNote.textContent = result.incomeNote;
      card.append(head, summary, incomeNote);
      if (result.clues.length) {
        const clues = document.createElement("ul");
        result.clues.forEach((clue) => { const li=document.createElement("li"); li.textContent=clue; clues.append(li); });
        card.append(clues);
      }
      const missingTitle = document.createElement("strong");
      missingTitle.className = "tax-check-subtitle";
      missingTitle.textContent = "追加で確認すること";
      const missing = document.createElement("ul");
      result.missing.forEach((item) => { const li=document.createElement("li"); li.textContent=item; missing.append(li); });
      card.append(missingTitle, missing);
      const sourceRow = document.createElement("div");
      sourceRow.className = "tax-check-sources";
      result.sources.forEach((source) => {
        const link = document.createElement("a");
        link.href = source.url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = source.label;
        sourceRow.append(link);
      });
      card.append(sourceRow);
      host.append(card);
    });
  }).catch(() => {
    host.textContent = "制度情報を読み込めませんでした。再読み込みしてください。";
  });
}

document.querySelector("#saveTaxProfile").addEventListener("click", async () => {
  const rawHours = document.querySelector("#taxProfileWeeklyHours").value.trim();
  const weeklyHours = rawHours === "" ? null : Number(rawHours);
  if (weeklyHours !== null && (!Number.isFinite(weeklyHours) || weeklyHours < 0 || weeklyHours > 168)) {
    showToast("週の所定労働時間は0〜168時間で入力してください。");
    return;
  }
  const profile = {
    age: document.querySelector("#taxProfileAge").value,
    student: document.querySelector("#taxProfileStudent").value,
    incomeType: document.querySelector("#taxProfileIncome").value,
    weeklyHours,
    employerSize: document.querySelector("#taxProfileEmployerSize").value,
    updatedAt: new Date().toISOString()
  };
  try {
    await setValue(TAX_PROFILE_KEY, profile);
    document.querySelector("#taxProfileStatus").textContent = "最終保存：" + new Date(profile.updatedAt).toLocaleString("ja-JP");
    renderTaxSystemChecks();
    showToast("制度プロフィールを保存しました");
  } catch (error) {
    showToast("制度プロフィールを保存できませんでした");
  }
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
  if (installPrompt) {
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    installButton.hidden = false;
    return;
  }
  const isIOS=/iphone|ipad|ipod/i.test(navigator.userAgent);
  const message=isIOS
    ?"Safariでこの画面を開き、共有ボタン →「ホーム画面に追加」を選んでください。追加するとアプリのように起動できます。"
    :"ブラウザのメニューから「アプリをインストール」または「ホーム画面に追加」を選んでください。";
  alert(message);
});

if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}


const onboardingSteps = [
  { label: "WELCOME", title: "自分のペースで、<br>はじめよう。", description: "仕事・勤務時間・給与・お金をまとめて管理できます。データはこの端末内に保存されます。機種変更やブラウザ変更の前に、MY PAGEの「データ管理」からバックアップしてください。すべて任意で、あとから変更できます。", fields: [] },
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
    await Promise.all([refreshDashboard(), initializeTheme(), initializeOnboarding(), initializeBasicSettings(), initializeTaxProfile(), initializeWork(), initializeMoney(), initializePayroll()]);
    renderTaxSystemChecks();
    updateMoneySummary();
    await initializeSimulation();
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
