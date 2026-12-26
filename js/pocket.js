const STORAGE_KEY="folio-pocket-records-v1";
const $=selector=>document.querySelector(selector);
const yen=value=>Math.round(Number(value)||0).toLocaleString("ja-JP");
const today=()=>{const d=new Date();return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");};
const isValidDate=value=>{
  if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;
  const [year,month,day]=value.split("-").map(Number);
  if(year<1900||month<1||month>12||day<1||day>31)return false;
  const date=new Date(year,month-1,day);
  return date.getFullYear()===year&&date.getMonth()===month-1&&date.getDate()===day;
};
let records=[];
let installPrompt=null;
const POCKET_BACKUP_APP="folio.PocketMoney";
const POCKET_BACKUP_VERSION=1;
function load(){try{const value=JSON.parse(localStorage.getItem(STORAGE_KEY)||"[]");records=Array.isArray(value)?value.filter(r=>r&&typeof r.id==="string"&&["in","out"].includes(r.type)&&Number.isSafeInteger(r.amount)&&r.amount>0&&r.amount<=1000000&&isValidDate(r.date)&&typeof r.category==="string"&&r.category.length<=20&&(r.memo===undefined||typeof r.memo==="string"&&r.memo.length<=80)):[];}catch{records=[];}}
function save(){localStorage.setItem(STORAGE_KEY,JSON.stringify(records));}
function balance(){const cutoff=today();return records.filter(r=>r.date<=cutoff).reduce((sum,r)=>sum+(r.type==="in"?r.amount:-r.amount),0);}
function downloadPocketBackup(data,suffix="backup"){
  const blob=new Blob([JSON.stringify(data,null,2)],{type:"application/json"});
  const url=URL.createObjectURL(blob),link=document.createElement("a");
  link.href=url;link.download="folio-pocket-"+suffix+"-"+today()+".json";
  document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function validatePocketBackup(payload){
  if(payload?.app!==POCKET_BACKUP_APP||payload?.schemaVersion!==POCKET_BACKUP_VERSION||!Array.isArray(payload.records)||payload.records.length>10000)throw new Error("おこづかいノートのバックアップファイルを選んでね。");
  const ids=new Set();
  for(const record of payload.records){
    if(!record||typeof record.id!=="string"||!record.id||ids.has(record.id)||!["in","out"].includes(record.type)||!Number.isSafeInteger(record.amount)||record.amount<1||record.amount>1000000||!isValidDate(record.date)||typeof record.category!=="string"||record.category.length>20||(record.memo!==undefined&&(typeof record.memo!=="string"||record.memo.length>80)))throw new Error("バックアップの内容を確認できなかったよ。元のファイルを確認してね。");
    ids.add(record.id);
  }
  if(payload.wishes!==undefined&&(!Array.isArray(payload.wishes)||payload.wishes.length>50||payload.wishes.some(w=>!w||typeof w.id!=="string"||typeof w.name!=="string"||!w.name.trim()||w.name.length>40||!Number.isSafeInteger(w.amount)||w.amount<1||w.amount>1000000||typeof w.done!=="boolean")))throw new Error("ほしいものリストの内容を確認できなかったよ。");
  if(payload.plans!==undefined&&(!Array.isArray(payload.plans)||payload.plans.length>200||payload.plans.some(p=>!p||typeof p.id!=="string"||typeof p.title!=="string"||!p.title.trim()||p.title.length>40||!["in","out"].includes(p.type)||!Number.isSafeInteger(p.amount)||p.amount<1||p.amount>1000000||!isValidDate(p.date)||(p.memo!==undefined&&(typeof p.memo!=="string"||p.memo.length>80))||(p.recordId!==undefined&&(typeof p.recordId!=="string"||p.recordId.length>80))||typeof p.done!=="boolean")))throw new Error("予定カレンダーの内容を確認できなかったよ。");
  const budgets=payload.budgets===undefined?{}:payload.budgets;
  if(!budgets||typeof budgets!=="object"||Array.isArray(budgets)||Object.entries(budgets).length>240||Object.entries(budgets).some(([month,amount])=>!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)||!Number.isSafeInteger(amount)||amount<1||amount>10000000))throw new Error("月ごとの予算データを確認できなかったよ。");
  return {records:payload.records,wishes:payload.wishes||[],plans:payload.plans||[],budgets};
}
const WISH_KEY="folio-pocket-wishes-v1";
const PLAN_KEY="folio-pocket-plans-v1";
const BUDGET_KEY="folio-pocket-monthly-budgets-v1";
let monthlyBudgets={};
let plans=[];
let wishes=[];
function loadWishes(){try{const value=JSON.parse(localStorage.getItem(WISH_KEY)||"[]");wishes=Array.isArray(value)?value.filter(w=>w&&typeof w.id==="string"&&typeof w.name==="string"&&w.name.length<=40&&Number.isSafeInteger(w.amount)&&w.amount>0&&w.amount<=1000000&&typeof w.done==="boolean").slice(0,50):[];}catch{wishes=[];}}
function saveWishes(){localStorage.setItem(WISH_KEY,JSON.stringify(wishes));}
function loadPlans(){
  try{
    const value=JSON.parse(localStorage.getItem(PLAN_KEY)||"[]");
    plans=Array.isArray(value)?value.filter(p=>p&&typeof p.id==="string"&&typeof p.title==="string"&&p.title.trim()&&p.title.length<=40&&["in","out"].includes(p.type)&&Number.isSafeInteger(p.amount)&&p.amount>0&&p.amount<=1000000&&isValidDate(p.date)&&(p.memo===undefined||typeof p.memo==="string"&&p.memo.length<=80)&&(p.recordId===undefined||typeof p.recordId==="string"&&p.recordId.length<=80)&&typeof p.done==="boolean").slice(0,200):[];
  }catch{plans=[];}
}
function savePlans(){localStorage.setItem(PLAN_KEY,JSON.stringify(plans));}
function loadBudgets(){try{const value=JSON.parse(localStorage.getItem(BUDGET_KEY)||"{}");monthlyBudgets=value&&typeof value==="object"&&!Array.isArray(value)?Object.fromEntries(Object.entries(value).filter(([month,amount])=>/^\d{4}-(0[1-9]|1[0-2])$/.test(month)&&Number.isSafeInteger(amount)&&amount>0&&amount<=10000000).slice(0,240)):{};}catch{monthlyBudgets={};}}
function saveBudgets(){localStorage.setItem(BUDGET_KEY,JSON.stringify(monthlyBudgets));}
function renderMonthlyBudget(){
  const host=$("#pocketBudgetView"),input=$("#pocketBudgetAmount");if(!host||!input)return;
  const budget=monthlyBudgets[selectedMonth]||0;
  const spent=records.filter(r=>r.type==="out"&&r.date.slice(0,7)===selectedMonth).reduce((sum,r)=>sum+r.amount,0);
  host.replaceChildren();input.value=budget?String(budget):"";
  if(!budget){const p=document.createElement("p");p.textContent="まだ予算がないよ。今月いくらまで使うか決めてみよう！";host.append(p);return;}
  const remaining=budget-spent,ratio=spent/budget*100,progress=Math.min(100,ratio);
  const numbers=document.createElement("div");numbers.className="pocket-budget-numbers";
  const used=document.createElement("strong");used.textContent="使った金額 ¥"+yen(spent);
  const left=document.createElement("span");left.textContent=remaining>=0?"残り ¥"+yen(remaining):"予算オーバー ¥"+yen(-remaining);
  numbers.append(used,left);
  const track=document.createElement("div");track.className="pocket-budget-track"+(ratio>=100?" is-over":ratio>=80?" is-warning":"");track.setAttribute("role","progressbar");track.setAttribute("aria-label","月間予算の使用率");track.setAttribute("aria-valuemin","0");track.setAttribute("aria-valuemax","100");track.setAttribute("aria-valuenow",String(Math.round(progress)));
  const bar=document.createElement("span");bar.style.width=progress+"%";track.append(bar);
  const detail=document.createElement("div");detail.className="pocket-budget-detail";detail.textContent="予算 ¥"+yen(budget)+" · "+Math.round(ratio)+"% 使用";
  const message=document.createElement("p");message.className="pocket-budget-message"+(ratio>=100?" is-over":ratio>=80?" is-warning":"");
  message.textContent=ratio>=100?"⚠️ 予算を超えているよ。これからの支出をいったん見直してみよう。":ratio>=80?"🔔 予算の80％を使ったよ。残りの金額を確認しよう！":"🌱 いいペース！この調子で残りの予算を確認しながら使おう。";
  const clear=document.createElement("button");clear.type="button";clear.className="pocket-budget-clear";clear.textContent="この月の予算を解除";clear.addEventListener("click",()=>{if(!confirm("この月の予算設定を解除する？支出記録はそのまま残るよ。"))return;delete monthlyBudgets[selectedMonth];saveBudgets();renderMonthlyBudget();toast("予算を解除したよ");});
  host.append(numbers,track,detail,message,clear);
}
function renderPlans(){
  const host=$("#pocketPlanList"),todayHost=$("#pocketPlanToday");
  if(!host||!todayHost)return;
  host.replaceChildren();todayHost.replaceChildren();renderPlanComparison();
  const active=plans.filter(p=>!p.done).sort((a,b)=>a.date.localeCompare(b.date));
  const due=active.filter(p=>p.date===today());
  if(due.length){
    const title=document.createElement("strong");title.className="pocket-plan-today-title";title.textContent="☀️ 今日の予定";
    todayHost.append(title);
    due.forEach(p=>{const line=document.createElement("p");line.textContent=(p.type==="in"?"もらう予定：":"使う予定：")+p.title+" · ¥"+yen(p.amount);todayHost.append(line);});
  }else{
    const note=document.createElement("p");note.className="pocket-plan-no-today";note.textContent="今日の予定はありません。";todayHost.append(note);
  }
  $("#pocketPlanCount").textContent=active.length+"件";
  if(!plans.length){const empty=document.createElement("p");empty.className="pocket-empty";empty.textContent="予定はまだないよ。最初の予定を登録してみよう！";host.append(empty);return;}
  const sorted=[...plans].sort((a,b)=>(a.done?1:0)-(b.done?1:0)||a.date.localeCompare(b.date));
  sorted.forEach(plan=>{
    const card=document.createElement("article");card.className="pocket-plan-item"+(plan.done?" is-done":"");
    const date=document.createElement("time");date.className="pocket-plan-date";date.dateTime=plan.date;date.textContent=plan.date.replace(/^(\d{4})-(\d{2})-(\d{2})$/,"$2/$3");
    const body=document.createElement("div");body.className="pocket-plan-body";
    const name=document.createElement("strong");name.textContent=plan.title;
    const meta=document.createElement("small");meta.textContent=(plan.type==="in"?"収入予定":"支出予定")+" · ¥"+yen(plan.amount)+(plan.memo?" · "+plan.memo:"");
    body.append(name,meta);
    const actions=document.createElement("div");actions.className="pocket-plan-actions";
    if(!plan.done){
      const done=document.createElement("button");done.type="button";done.textContent="実績にする";
      done.addEventListener("click",()=>{
        if(!confirm("この予定を実際の記録に追加する？予定日ではなく、今日の日付で記録するよ。"))return;
        const recordId=add(plan.type,plan.amount,today(),plan.title,plan.memo||"");
        if(!recordId)return;
        plans=plans.map(p=>p.id===plan.id?{...p,done:true,recordId}:p);savePlans();renderPlans();toast("予定を実績にしたよ！");
      });
      actions.append(done);
    }else{const label=document.createElement("span");label.textContent="記録済み";actions.append(label);}
    const remove=document.createElement("button");remove.type="button";remove.textContent="削除";
    remove.addEventListener("click",()=>{if(!confirm("この予定を削除する？"))return;plans=plans.filter(p=>p.id!==plan.id);savePlans();renderPlans();toast("予定を削除したよ");});
    actions.append(remove);card.append(date,body,actions);host.append(card);
  });
}
function renderPlanComparison(){
  const host=$("#pocketPlanAnalysisList");if(!host)return;
  const monthPlans=plans.filter(p=>p.date.slice(0,7)===selectedMonth);
  const summarize=type=>{
    const group=monthPlans.filter(p=>p.type===type);
    const planned=group.reduce((sum,p)=>sum+p.amount,0);
    const actual=group.reduce((sum,p)=>{
      const linked=records.find(r=>r.id===p.recordId);
      return sum+(p.done&&linked&&linked.type===type?linked.amount:0);
    },0);
    return {planned,actual};
  };
  const income=summarize("in"),expense=summarize("out");
  $("#pocketPlanIncomeSummary").textContent="予定 ¥"+yen(income.planned);
  $("#pocketPlanIncomeVariance").textContent="実績 ¥"+yen(income.actual)+"（差 "+(income.actual-income.planned>=0?"+":"−")+"¥"+yen(Math.abs(income.actual-income.planned))+"）";
  $("#pocketPlanExpenseSummary").textContent="予定 ¥"+yen(expense.planned);
  $("#pocketPlanExpenseVariance").textContent="実績 ¥"+yen(expense.actual)+"（差 "+(expense.actual-expense.planned>=0?"+":"−")+"¥"+yen(Math.abs(expense.actual-expense.planned))+"）";
  host.replaceChildren();
  if(!monthPlans.length){const empty=document.createElement("p");empty.className="pocket-empty";empty.textContent="この月の予定はまだないよ。";host.append(empty);return;}
  [...monthPlans].sort((a,b)=>a.date.localeCompare(b.date)).forEach(plan=>{
    const linked=plan.recordId?records.find(r=>r.id===plan.recordId):null;
    const card=document.createElement("article");card.className="pocket-plan-analysis-item";
    const title=document.createElement("strong");title.textContent=plan.title;
    const kind=document.createElement("small");kind.textContent=plan.type==="in"?"収入":"支出";
    const planned=document.createElement("span");planned.textContent="予定 ¥"+yen(plan.amount);
    const actual=document.createElement("span");actual.textContent=linked?"実績 ¥"+yen(linked.amount):"実績 未登録";
    const variance=document.createElement("b");
    if(linked){
      const diff=linked.amount-plan.amount;
      variance.textContent="差額 "+(diff>0?"+":"") +"¥"+yen(diff);
      variance.className=diff===0?"is-even":(diff>0?"is-over":"is-under");
    }else{
      variance.textContent=plan.done?"記録が見つかりません":"未実施";
      variance.className="is-pending";
    }
    const top=document.createElement("div");top.className="pocket-plan-analysis-top";top.append(title,kind);
    const values=document.createElement("div");values.className="pocket-plan-analysis-values";values.append(planned,actual,variance);
    card.append(top,values);host.append(card);
  });
}
function notifyDuePlans(){
  const due=plans.filter(p=>!p.done&&p.date===today());
  if(!due.length)return;
  const status=$("#pocketPlanNotificationStatus");
  if(!("Notification" in window)||Notification.permission!=="granted"){
    status.textContent="今日の予定が"+due.length+"件あるよ。通知を使う場合は「通知を設定」を押してね。";
    return;
  }
  const already=localStorage.getItem("folio-pocket-plan-notified-"+today());
  if(already==="1")return;
  const message=due.slice(0,3).map(p=>p.title+" ¥"+yen(p.amount)).join(" / ")+(due.length>3?" ほか"+(due.length-3)+"件":"");
  if("serviceWorker" in navigator){
    navigator.serviceWorker.ready.then(reg=>reg.showNotification("おこづかいノート｜今日の予定",{body:message,icon:"./assets/icon.svg",tag:"folio-pocket-plan-"+today()})).catch(()=>{});
  }else{
    try{new Notification("おこづかいノート｜今日の予定",{body:message});}catch{}
  }
  localStorage.setItem("folio-pocket-plan-notified-"+today(),"1");
  status.textContent="今日の予定をお知らせしたよ。";
}
function initializePlans(){
  const dateInput=$("#pocketPlanDate");dateInput.min=today();dateInput.value=today();
  $("#pocketPlanForm").addEventListener("submit",event=>{
    event.preventDefault();
    const title=$("#pocketPlanTitle").value.trim(),type=$("#pocketPlanType").value,amount=Number($("#pocketPlanAmount").value),date=$("#pocketPlanDate").value,memo=$("#pocketPlanMemo").value.trim();
    if(!title||title.length>40||!["in","out"].includes(type)||!Number.isSafeInteger(amount)||amount<1||amount>1000000||!isValidDate(date)||date<today()||memo.length>80){toast("予定の名前・金額・日付を確認してね");return;}
    if(plans.length>=200){toast("予定は200件まで登録できるよ");return;}
    plans.unshift({id:"pl"+Date.now().toString(36)+Math.random().toString(36).slice(2,6),title,type,amount,date,memo,done:false});
    try{savePlans();event.target.reset();dateInput.min=today();dateInput.value=today();renderPlans();toast("予定を登録したよ！");}
    catch{plans.shift();toast("保存できなかったよ");}
  });
  $("#pocketPlanNotificationButton").addEventListener("click",async()=>{
    if(!("Notification" in window)){toast("このブラウザは通知に対応していないよ");return;}
    try{
      const permission=await Notification.requestPermission();
      $("#pocketPlanNotificationStatus").textContent=permission==="granted"?"通知を許可しました。アプリを開いたときに今日の予定をお知らせするよ。": "通知は許可されていません。アプリ内の今日の予定は確認できるよ。";
      if(permission==="granted")notifyDuePlans();
    }catch{$("#pocketPlanNotificationStatus").textContent="通知の設定を完了できなかったよ。";}
  });
  renderPlans();notifyDuePlans();
}
function renderWishes(){
  const host=$("#pocketWishList");if(!host)return;host.replaceChildren();
  if(!wishes.length){const empty=document.createElement("p");empty.className="pocket-empty";empty.textContent="ほしいものを登録してみよう！";host.append(empty);return;}
  wishes.forEach(wish=>{
    const card=document.createElement("article");card.className="pocket-wish-item"+(wish.done?" is-done":"");
    const top=document.createElement("div");top.className="pocket-wish-top";
    const name=document.createElement("strong");name.textContent=wish.name;
    const price=document.createElement("b");price.textContent="¥"+yen(wish.amount);
    top.append(name,price);
    const progress=Math.min(100,Math.max(0,balance())/wish.amount*100);
    const track=document.createElement("div");track.className="pocket-wish-track";track.setAttribute("role","progressbar");track.setAttribute("aria-label",wish.name+"の目標達成度");track.setAttribute("aria-valuemin","0");track.setAttribute("aria-valuemax","100");track.setAttribute("aria-valuenow",String(Math.round(progress)));
    const bar=document.createElement("span");bar.style.width=progress+"%";track.append(bar);
    const note=document.createElement("small");note.textContent=wish.done?"達成済み！":progress>=100?"目標金額に到達！": "あと ¥"+yen(Math.max(0,wish.amount-Math.max(0,balance())))+" で目標金額に到達";
    const actions=document.createElement("div");actions.className="pocket-wish-actions";
    const toggle=document.createElement("button");toggle.type="button";toggle.textContent=wish.done?"達成を取り消す":"達成した！";toggle.addEventListener("click",()=>{wishes=wishes.map(w=>w.id===wish.id?{...w,done:!w.done}:w);saveWishes();renderWishes();});
    const remove=document.createElement("button");remove.type="button";remove.textContent="削除";remove.addEventListener("click",()=>{if(!confirm("このほしいものを削除する？"))return;wishes=wishes.filter(w=>w.id!==wish.id);saveWishes();renderWishes();});
    actions.append(toggle,remove);card.append(top,track,note,actions);host.append(card);
  });
}
function initializeWishList(){
  $("#pocketWishForm").addEventListener("submit",event=>{
    event.preventDefault();const name=$("#pocketWishName").value.trim(),amount=Number($("#pocketWishAmount").value);
    if(!name||name.length>40||!Number.isSafeInteger(amount)||amount<1||amount>1000000){toast("名前と金額を確認してね");return;}
    if(wishes.length>=50){toast("リストは50件まで登録できるよ");return;}
    wishes.unshift({id:"w"+Date.now().toString(36)+Math.random().toString(36).slice(2,6),name,amount,done:false});
    try{saveWishes();event.target.reset();renderWishes();toast("ほしいものを追加したよ！");}catch{wishes.shift();toast("保存できなかったよ");}
  });
}
const GOAL_KEY="folio-pocket-goal-v1";
let selectedMonth=today().slice(0,7);
let savingsGoal=0;
function loadGoal(){const value=Number(localStorage.getItem(GOAL_KEY)||0);savingsGoal=Number.isSafeInteger(value)&&value>0&&value<=10000000?value:0;}
function renderGoal(){
  const host=$("#pocketGoalView"),input=$("#pocketGoalAmount");host.replaceChildren();
  if(!savingsGoal){const p=document.createElement("p");p.textContent="目標を決めて、少しずつためてみよう！";host.append(p);input.value="";return;}
  input.value=String(savingsGoal);
  const current=Math.max(0,balance()),progress=Math.min(100,current/savingsGoal*100),remaining=Math.max(0,savingsGoal-current);
  const top=document.createElement("div");top.className="pocket-goal-numbers";
  const saved=document.createElement("strong");saved.textContent="¥"+yen(current);
  const target=document.createElement("span");target.textContent="目標 ¥"+yen(savingsGoal);
  top.append(saved,target);
  const track=document.createElement("div");track.className="pocket-goal-track";track.setAttribute("role","progressbar");track.setAttribute("aria-label","貯金目標の進み具合");track.setAttribute("aria-valuemin","0");track.setAttribute("aria-valuemax","100");track.setAttribute("aria-valuenow",String(Math.round(progress)));
  const bar=document.createElement("span");bar.style.width=progress+"%";track.append(bar);
  const note=document.createElement("p");note.textContent=remaining===0?"目標達成！おめでとう！ 🎉":"あと ¥"+yen(remaining)+" で目標達成！";
  const clear=document.createElement("button");clear.type="button";clear.className="pocket-goal-clear";clear.textContent="目標をリセット";
  clear.addEventListener("click",()=>{if(!confirm("貯金目標をリセットする？記録したお金はそのまま残るよ。"))return;savingsGoal=0;localStorage.removeItem(GOAL_KEY);renderGoal();toast("目標をリセットしたよ");});
  host.append(top,track,note,clear);
}
function changeMonth(offset){const [year,month]=selectedMonth.split("-").map(Number);const date=new Date(year,month-1+offset,1);selectedMonth=date.getFullYear()+"-"+String(date.getMonth()+1).padStart(2,"0");renderMonth();}
function renderHistoryCharts(){
  const [year,month]=selectedMonth.split("-").map(Number);
  const months=[];
  for(let offset=5;offset>=0;offset--){const d=new Date(year,month-1-offset,1);months.push({key:d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0"),label:(d.getMonth()+1)+"月"});}
  const flow=months.map(m=>{const items=records.filter(r=>r.date.slice(0,7)===m.key);return {...m,received:items.filter(r=>r.type==="in").reduce((sum,r)=>sum+r.amount,0),spent:items.filter(r=>r.type==="out").reduce((sum,r)=>sum+r.amount,0)};});
  const maxFlow=Math.max(1,...flow.flatMap(m=>[m.received,m.spent]));
  const flowHost=$("#pocketFlowChart");flowHost.replaceChildren();
  flow.forEach(m=>{
    const group=document.createElement("div");group.className="pocket-flow-month";
    const bars=document.createElement("div");bars.className="pocket-flow-bars";
    for(const [kind,value] of [["received",m.received],["spent",m.spent]]){
      const bar=document.createElement("div");bar.className="pocket-flow-bar "+kind;bar.style.height=Math.max(value?4:0,value/maxFlow*100)+"%";bar.title=m.label+" "+(kind==="received"?"もらった":"つかった")+" ¥"+yen(value);bar.setAttribute("aria-label",bar.title);bars.append(bar);
    }
    const label=document.createElement("small");label.textContent=m.label;group.append(bars,label);flowHost.append(group);
  });
  const balanceValues=months.map(m=>{const end=m.key+"-31";return {...m,value:records.filter(r=>r.date<=end).reduce((sum,r)=>sum+(r.type==="in"?r.amount:-r.amount),0)};});
  const maxBalance=Math.max(1,...balanceValues.map(m=>Math.abs(m.value)));
  const balanceHost=$("#pocketBalanceChart");balanceHost.replaceChildren();
  balanceValues.forEach(m=>{
    const group=document.createElement("div");group.className="pocket-balance-month";
    const amount=document.createElement("small");amount.textContent=(m.value<0?"−":"")+"¥"+yen(Math.abs(m.value));amount.title=m.label+"月末残高";
    const track=document.createElement("div");track.className="pocket-balance-track";
    const bar=document.createElement("span");bar.className=m.value<0?"negative":"positive";bar.style.height=(m.value===0?2:Math.max(4,Math.abs(m.value)/maxBalance*100))+"%";bar.setAttribute("aria-hidden","true");track.append(bar);
    const label=document.createElement("small");label.textContent=m.label;group.append(amount,track,label);balanceHost.append(group);
  });
}
function renderMonth(){
  const [year,month]=selectedMonth.split("-").map(Number);
  $("#pocketMonthLabel").textContent=year+"年"+month+"月";
  const items=records.filter(r=>r.date.slice(0,7)===selectedMonth);
  const received=items.filter(r=>r.type==="in").reduce((s,r)=>s+r.amount,0);
  const spent=items.filter(r=>r.type==="out").reduce((s,r)=>s+r.amount,0);
  $("#pocketMonthIn").textContent="¥"+yen(received);$("#pocketMonthOut").textContent="¥"+yen(spent);
  const net=$("#pocketMonthNet");net.textContent=(received-spent<0?"−":"+")+"¥"+yen(Math.abs(received-spent));net.className=received-spent<0?"is-negative":"is-positive";
  $("#pocketMonthCount").textContent="記録 "+items.length+"件";
  renderCategorySummary(items);renderPlanComparison();renderMonthlyBudget();
  const host=$("#pocketCalendar");host.replaceChildren();
  ["日","月","火","水","木","金","土"].forEach(day=>{const el=document.createElement("span");el.className="pocket-calendar-weekday";el.textContent=day;host.append(el);});
  const first=new Date(year,month-1,1).getDay(),last=new Date(year,month,0).getDate();
  for(let i=0;i<first;i++){const blank=document.createElement("span");blank.className="pocket-calendar-blank";host.append(blank);}
  for(let day=1;day<=last;day++){
    const date=selectedMonth+"-"+String(day).padStart(2,"0"),dayItems=items.filter(r=>r.date===date),dayPlans=plans.filter(p=>p.date===date);
    const cell=document.createElement("div");cell.className="pocket-calendar-day"+(date===today()?" is-today":"")+(dayItems.length?" has-record":"")+(dayPlans.length?" has-plan":"");
    const number=document.createElement("span");number.textContent=String(day);cell.append(number);
    if(dayItems.length||dayPlans.length){const dots=document.createElement("span");dots.className="pocket-calendar-dots";
      if(dayItems.some(r=>r.type==="in")){const dot=document.createElement("i");dot.className="in";dots.append(dot);}
      if(dayItems.some(r=>r.type==="out")){const dot=document.createElement("i");dot.className="out";dots.append(dot);}
      if(dayPlans.length){const dot=document.createElement("i");dot.className="plan";dots.append(dot);}
      cell.append(dots);
      const recordDetail=dayItems.map(r=>(r.type==="in"?"もらった ":"つかった ")+"¥"+yen(r.amount)+"（"+r.category+"）");
      const planDetail=dayPlans.map(p=>(p.type==="in"?"収入予定 ":"支出予定 ")+p.title+" ¥"+yen(p.amount));
      const detail=[...recordDetail,...planDetail].join(" / ");
      cell.title=date+"："+detail;cell.setAttribute("aria-label",date+" "+detail);
    }else{cell.setAttribute("aria-label",date);}
    host.append(cell);
  }
}
function initializePocketInsights(){
  loadGoal();loadBudgets();
  $("#pocketBudgetForm").addEventListener("submit",event=>{event.preventDefault();const amount=Number($("#pocketBudgetAmount").value);if(!Number.isSafeInteger(amount)||amount<1||amount>10000000){toast("1円〜1,000万円の範囲で入力してね");return;}monthlyBudgets[selectedMonth]=amount;try{saveBudgets();renderMonthlyBudget();toast("この月の予算を設定したよ！");}catch{toast("保存できなかったよ。もう一度試してね");}});
  $("#pocketGoalForm").addEventListener("submit",event=>{event.preventDefault();const amount=Number($("#pocketGoalAmount").value);if(!Number.isSafeInteger(amount)||amount<1||amount>10000000){toast("1円〜1,000万円の範囲で入力してね");return;}savingsGoal=amount;localStorage.setItem(GOAL_KEY,String(amount));renderGoal();toast("貯金目標を設定したよ！");});
  $("#pocketMonthPrev").addEventListener("click",()=>changeMonth(-1));
  $("#pocketMonthNext").addEventListener("click",()=>changeMonth(1));
  renderGoal();renderMonth();
}
function initializePocketDataTools(){
  $("#pocketExport").addEventListener("click",()=>{try{downloadPocketBackup({app:POCKET_BACKUP_APP,schemaVersion:POCKET_BACKUP_VERSION,exportedAt:new Date().toISOString(),records,wishes,plans,budgets:monthlyBudgets});toast("バックアップを保存したよ！");}catch{toast("保存できなかったよ。もう一度試してね");}});
  const input=$("#pocketImportFile");
  $("#pocketImport").addEventListener("click",()=>input.click());
  input.addEventListener("change",async()=>{
    const file=input.files?.[0];if(!file)return;
    try{
      if(file.size>10*1024*1024)throw new Error("ファイルは10MB以下にしてね。");
      const payload=JSON.parse(await file.text());
      const restored=validatePocketBackup(payload);
      if(!confirm("今の記録を先にバックアップしてから、このファイルの内容に置き換えるよ。いいかな？"))return;
      downloadPocketBackup({app:POCKET_BACKUP_APP,schemaVersion:POCKET_BACKUP_VERSION,exportedAt:new Date().toISOString(),records,wishes,plans,budgets:monthlyBudgets},"before-restore");
      records=restored.records;wishes=restored.wishes;plans=restored.plans;monthlyBudgets=restored.budgets;save();saveWishes();savePlans();saveBudgets();render();renderPlans();toast("記録・ほしいもの・予定を復元したよ！");
    }catch(error){toast(error.message||"読み込めなかったよ");}
    finally{input.value="";}
  });
}
function initializePocketGuide(){
  const guide=$("#pocketGuide");
  if(localStorage.getItem("folio-pocket-guide-seen")==="1")guide.hidden=true;
  $("#pocketGuideDismiss").addEventListener("click",()=>{localStorage.setItem("folio-pocket-guide-seen","1");guide.hidden=true;});
}
function toast(message){const node=$("#pocketToast");node.textContent=message;node.classList.add("show");setTimeout(()=>node.classList.remove("show"),2200);}
function getFilteredRecords(){
  const query=$("#pocketSearch").value.trim().toLocaleLowerCase("ja");
  const type=$("#pocketTypeFilter").value,category=$("#pocketCategoryFilter").value;
  const from=$("#pocketDateFrom").value,to=$("#pocketDateTo").value;
  if(from&&to&&from>to)return {items:[],invalid:true};
  const items=records.filter(record=>{
    const searchable=[record.category,record.memo,record.date].filter(Boolean).join(" ").toLocaleLowerCase("ja");
    return (!query||searchable.includes(query))&&(type==="all"||record.type===type)&&(category==="all"||record.category===category)&&(!from||record.date>=from)&&(!to||record.date<=to);
  }).sort((a,b)=>b.date.localeCompare(a.date)||(b.createdAt||0)-(a.createdAt||0));
  return {items,invalid:false};
}
function renderRecordFilters(){
  const select=$("#pocketCategoryFilter"),current=select.value;
  const categories=[...new Set(records.map(record=>record.category).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"ja"));
  select.replaceChildren();
  const all=document.createElement("option");all.value="all";all.textContent="すべて";select.append(all);
  categories.forEach(category=>{const option=document.createElement("option");option.value=category;option.textContent=category;select.append(option);});
  select.value=categories.includes(current)?current:"all";
}
function renderCategorySummary(items){
  const host=$("#pocketCategorySummary");host.replaceChildren();
  const totals=new Map();
  items.filter(record=>record.type==="out").forEach(record=>totals.set(record.category,(totals.get(record.category)||0)+record.amount));
  const entries=[...totals.entries()].sort((a,b)=>b[1]-a[1]);
  if(!entries.length){const p=document.createElement("p");p.textContent="まだ支出の記録がないよ。";host.append(p);return;}
  const total=entries.reduce((sum,item)=>sum+item[1],0);
  entries.forEach(([category,amount])=>{
    const row=document.createElement("div");row.className="pocket-category-row";
    const top=document.createElement("div");top.className="pocket-category-top";
    const name=document.createElement("span");name.textContent=category;
    const value=document.createElement("strong");value.textContent="¥"+yen(amount);
    top.append(name,value);
    const track=document.createElement("div");track.className="pocket-category-track";
    const bar=document.createElement("span");bar.style.width=(amount/total*100)+"%";track.append(bar);
    row.append(top,track);host.append(row);
  });
}
function render(){
  $("#pocketBalance").textContent=yen(balance());
  renderGoal();renderWishes();renderMonth();renderHistoryCharts();renderPlans();
  renderRecordFilters();
  const host=$("#pocketHistory");host.replaceChildren();
  const {items,invalid}=getFilteredRecords();
  $("#pocketFilterCount").textContent=items.length+"件表示 / 全"+records.length+"件";
  const message=$("#pocketFilterMessage");message.textContent=invalid?"開始日は終了日以前の日付にしてね。":"";
  if(!records.length){const empty=document.createElement("p");empty.className="pocket-empty";empty.textContent="まだ記録がないよ。最初のおこづかいを登録してみよう！";host.append(empty);return;}
  if(!items.length){const empty=document.createElement("p");empty.className="pocket-empty";empty.textContent=invalid?"日付の範囲を確認してね。":"条件に合う記録がないよ。検索条件を変えてみてね。";host.append(empty);return;}
  items.forEach(record=>{
    const wrap=document.createElement("div");wrap.className="pocket-record-wrap";
    const row=document.createElement("article");row.className="pocket-history-row "+(record.type==="in"?"is-in":"is-out");
    const icon=document.createElement("span");icon.className="pocket-history-icon";icon.textContent=record.type==="in"?"🎁":"🛍️";
    const info=document.createElement("div");info.className="pocket-history-info";
    const title=document.createElement("strong");title.textContent=record.category;
    const date=document.createElement("small");date.textContent=record.date+(record.memo?" · "+record.memo:"");
    info.append(title,date);
    const amount=document.createElement("b");amount.textContent=(record.type==="in"?"+":"−")+"¥"+yen(record.amount);
    const edit=document.createElement("button");edit.type="button";edit.className="pocket-edit";edit.textContent="編集";edit.setAttribute("aria-label",record.category+"の記録を編集");
    const del=document.createElement("button");del.type="button";del.className="pocket-delete";del.textContent="×";del.setAttribute("aria-label","この記録を削除");
    const editor=document.createElement("form");editor.className="pocket-record-editor";editor.hidden=true;
    const heading=document.createElement("strong");heading.className="pocket-editor-title";heading.textContent="記録を編集";
    const fields=document.createElement("div");fields.className="pocket-editor-fields";
    const typeLabel=document.createElement("label");typeLabel.textContent="種類";
    const typeInput=document.createElement("select");typeInput.name="type";
    [["in","もらった"],["out","つかった"]].forEach(([value,label])=>{const option=document.createElement("option");option.value=value;option.textContent=label;typeInput.append(option);});
    typeInput.value=record.type;typeLabel.append(typeInput);
    const amountLabel=document.createElement("label");amountLabel.textContent="金額（円）";
    const amountInput=document.createElement("input");amountInput.name="amount";amountInput.type="number";amountInput.min="1";amountInput.max="1000000";amountInput.step="1";amountInput.inputMode="numeric";amountInput.required=true;amountInput.value=String(record.amount);amountLabel.append(amountInput);
    const dateLabel=document.createElement("label");dateLabel.textContent="日付";
    const dateInput=document.createElement("input");dateInput.name="date";dateInput.type="date";dateInput.required=true;dateInput.value=record.date;dateLabel.append(dateInput);
    const categoryLabel=document.createElement("label");categoryLabel.textContent="カテゴリ";
    const categoryInput=document.createElement("input");categoryInput.name="category";categoryInput.type="text";categoryInput.maxLength=20;categoryInput.required=true;categoryInput.value=record.category;categoryLabel.append(categoryInput);
    const memoLabel=document.createElement("label");memoLabel.className="pocket-editor-memo";memoLabel.textContent="ひとことメモ（任意）";
    const memoInput=document.createElement("input");memoInput.name="memo";memoInput.type="text";memoInput.maxLength=80;memoInput.value=record.memo||"";memoLabel.append(memoInput);
    fields.append(typeLabel,amountLabel,dateLabel,categoryLabel,memoLabel);
    const actions=document.createElement("div");actions.className="pocket-editor-actions";
    const cancel=document.createElement("button");cancel.type="button";cancel.className="pocket-editor-cancel";cancel.textContent="キャンセル";
    const saveButton=document.createElement("button");saveButton.type="submit";saveButton.className="pocket-editor-save";saveButton.textContent="変更を保存";
    actions.append(cancel,saveButton);editor.append(heading,fields,actions);
    edit.addEventListener("click",()=>{editor.hidden=!editor.hidden;edit.textContent=editor.hidden?"編集":"閉じる";if(!editor.hidden)amountInput.focus();});
    cancel.addEventListener("click",()=>{editor.hidden=true;edit.textContent="編集";});
    editor.addEventListener("submit",event=>{
      event.preventDefault();
      const amount=Number(amountInput.value),dateValue=dateInput.value,categoryValue=categoryInput.value.trim(),memoValue=memoInput.value.trim();
      if(!Number.isSafeInteger(amount)||amount<1||amount>1000000||!isValidDate(dateValue)||!categoryValue||categoryValue.length>20||memoValue.length>80){toast("入力内容を確認してね");return;}
      const todayKey=today();
      const balanceWithoutRecord=records.filter(item=>item.id!==record.id&&item.date<=todayKey).reduce((sum,item)=>sum+(item.type==="in"?item.amount:-item.amount),0);
      if(typeInput.value==="out"&&amount>balanceWithoutRecord){toast("のこっている金額より大きいよ。金額を確認してね");return;}
      const previousRecords=records;
      records=records.map(item=>item.id===record.id?{...item,type:typeInput.value,amount,date:dateValue,category:categoryValue,memo:memoValue}:item);
      try{save();render();toast("記録を更新したよ！");}catch{records=previousRecords;toast("保存できなかったよ。もう一度試してね");}
    });
    del.addEventListener("click",()=>{if(!confirm("この記録を削除する？"))return;records=records.filter(r=>r.id!==record.id);save();render();toast("この記録を削除したよ");});
    row.append(icon,info,amount,edit,del);wrap.append(row,editor);host.append(wrap);
  });
}
function initializeRecordFilters(){
  ["#pocketSearch","#pocketTypeFilter","#pocketCategoryFilter","#pocketDateFrom","#pocketDateTo"].forEach(selector=>$(selector).addEventListener("input",render));
  $("#pocketFilterReset").addEventListener("click",()=>{$("#pocketSearch").value="";$("#pocketTypeFilter").value="all";$("#pocketCategoryFilter").value="all";$("#pocketDateFrom").value="";$("#pocketDateTo").value="";render();});
}
document.querySelectorAll("[data-copy]").forEach(button=>button.addEventListener("click",async()=>{
  const value=button.dataset.copy||"";
  try{await navigator.clipboard.writeText(value);toast("URLの土台をコピーしたよ！");}
  catch{const field=document.createElement("textarea");field.value=value;document.body.append(field);field.select();try{document.execCommand("copy");toast("URLの土台をコピーしたよ！");}catch{toast("コピーできなかったよ。長押しでコピーしてね。");}field.remove();}
}));
function applyShortcutEntry(){
  const params=new URLSearchParams(location.search);
  if(params.get("quick")!=="1")return;
  const type=params.get("type"),amount=Number(params.get("amount"));
  const date=params.get("date")||today(),category=(params.get("category")||"").trim().slice(0,20),memo=(params.get("memo")||"").trim().slice(0,80);
  const validDate=isValidDate(date);
  // Remove the one-time command before saving, so refreshing cannot register it twice.
  history.replaceState(null,"",location.pathname+location.hash);
  const notice=$("#pocketShortcutNotice");
  if(!["in","out"].includes(type)||!Number.isSafeInteger(amount)||amount<1||amount>1000000||!validDate||!category){
    notice.hidden=false;notice.textContent="ショートカットの内容を確認できなかったよ。記録は追加していません。";return;
  }
  try{
    const saved=add(type,amount,date,category,memo);
    notice.hidden=false;
    if(!saved){notice.textContent="記録できなかったよ。残高や入力内容を確認してね。";return;}
    notice.textContent=(type==="in"?"受取":"支出")+" ¥"+yen(amount)+" を自動で記録したよ！";
    toast("ショートカットから自動登録したよ！");
  }catch{
    notice.hidden=false;notice.textContent="保存できなかったよ。アプリを開いて記録を確認してね。";
  }
}
function add(type,amount,date,category,memo=""){
  if(!["in","out"].includes(type)||!Number.isSafeInteger(amount)||amount<1||amount>1000000||!isValidDate(date)||!String(category||"").trim()||String(category).length>20||String(memo).length>80){toast("種類・金額・日付・カテゴリを確認してね");return false;}
  if(type==="out"&&amount>balance()){toast("のこっている金額より大きいよ。金額を確認してね");return false;}
  const id="p"+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
  records.push({id,type,amount,date,category:String(category).slice(0,20),memo:String(memo).trim().slice(0,80),createdAt:Date.now()});
  save();render();return id;
}
$("#pocketDate").value=today();$("#pocketSpendDate").value=today();
$("#pocketForm").addEventListener("submit",event=>{event.preventDefault();const ok=add("in",Number($("#pocketAmount").value),$("#pocketDate").value,$("#pocketCategory").value,$("#pocketMemo").value);if(ok){event.target.reset();$("#pocketDate").value=today();$("#pocketMemo").value="";toast("おこづかいを記録したよ！");}});
$("#pocketSpendForm").addEventListener("submit",event=>{event.preventDefault();const ok=add("out",Number($("#pocketSpendAmount").value),$("#pocketSpendDate").value,$("#pocketSpendCategory").value,$("#pocketSpendMemo").value);if(ok){event.target.reset();$("#pocketSpendDate").value=today();$("#pocketSpendMemo").value="";toast("お買いものを記録したよ！");}});
window.addEventListener("beforeinstallprompt",event=>{event.preventDefault();installPrompt=event;});
$("#pocketInstall").addEventListener("click",async()=>{
  if(installPrompt){installPrompt.prompt();await installPrompt.userChoice;installPrompt=null;return;}
  const ios=/iphone|ipad|ipod/i.test(navigator.userAgent);
  alert(ios?"Safariの共有ボタン →「ホーム画面に追加」を選んでね。":"ブラウザのメニューから「アプリをインストール」または「ホーム画面に追加」を選んでね。");
});
if("serviceWorker" in navigator&&location.protocol.startsWith("http"))window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(()=>{}));
initializePocketDataTools();initializePocketGuide();initializePocketInsights();initializeRecordFilters();initializeWishList();load();loadWishes();loadPlans();render();initializePlans();applyShortcutEntry();