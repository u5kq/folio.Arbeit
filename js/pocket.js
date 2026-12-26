const STORAGE_KEY="folio-pocket-records-v1";
const $=selector=>document.querySelector(selector);
const yen=value=>Math.round(Number(value)||0).toLocaleString("ja-JP");
const today=()=>{const d=new Date();return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0");};
let records=[];
let installPrompt=null;
function load(){try{const value=JSON.parse(localStorage.getItem(STORAGE_KEY)||"[]");records=Array.isArray(value)?value.filter(r=>r&&typeof r.id==="string"&&["in","out"].includes(r.type)&&Number.isSafeInteger(r.amount)&&r.amount>0&&/^\d{4}-\d{2}-\d{2}$/.test(r.date)):[];}catch{records=[];}}
function save(){localStorage.setItem(STORAGE_KEY,JSON.stringify(records));}
function balance(){return records.reduce((sum,r)=>sum+(r.type==="in"?r.amount:-r.amount),0);}
function toast(message){const node=$("#pocketToast");node.textContent=message;node.classList.add("show");setTimeout(()=>node.classList.remove("show"),2200);}
function render(){
  $("#pocketBalance").textContent=yen(balance());
  const host=$("#pocketHistory");host.replaceChildren();
  if(!records.length){const empty=document.createElement("p");empty.className="pocket-empty";empty.textContent="まだ記録がないよ。最初のおこづかいを登録してみよう！";host.append(empty);return;}
  [...records].sort((a,b)=>b.date.localeCompare(a.date)||b.createdAt-a.createdAt).forEach(record=>{
    const row=document.createElement("article");row.className="pocket-history-row "+(record.type==="in"?"is-in":"is-out");
    const icon=document.createElement("span");icon.className="pocket-history-icon";icon.textContent=record.type==="in"?"🎁":"🛍️";
    const info=document.createElement("div");info.className="pocket-history-info";
    const title=document.createElement("strong");title.textContent=record.category;
    const date=document.createElement("small");date.textContent=record.date;
    info.append(title,date);
    const amount=document.createElement("b");amount.textContent=(record.type==="in"?"+":"−")+"¥"+yen(record.amount);
    const del=document.createElement("button");del.type="button";del.className="pocket-delete";del.textContent="×";del.setAttribute("aria-label","この記録を削除");
    del.addEventListener("click",()=>{if(!confirm("この記録を削除する？"))return;records=records.filter(r=>r.id!==record.id);save();render();toast("記録を削除したよ");});
    row.append(icon,info,amount,del);host.append(row);
  });
}
function add(type,amount,date,category){
  if(!Number.isSafeInteger(amount)||amount<1||amount>1000000||!date){toast("金額と日付を確認してね");return false;}
  if(type==="out"&&amount>balance()){toast("のこっている金額より大きいよ。金額を確認してね");return false;}
  records.push({id:"p"+Date.now().toString(36)+Math.random().toString(36).slice(2,7),type,amount,date,category:String(category).slice(0,20),createdAt:Date.now()});
  save();render();return true;
}
$("#pocketDate").value=today();$("#pocketSpendDate").value=today();
$("#pocketForm").addEventListener("submit",event=>{event.preventDefault();const ok=add("in",Number($("#pocketAmount").value),$("#pocketDate").value,$("#pocketCategory").value);if(ok){event.target.reset();$("#pocketDate").value=today();toast("おこづかいを記録したよ！");}});
$("#pocketSpendForm").addEventListener("submit",event=>{event.preventDefault();const ok=add("out",Number($("#pocketSpendAmount").value),$("#pocketSpendDate").value,$("#pocketSpendCategory").value);if(ok){event.target.reset();$("#pocketSpendDate").value=today();toast("お買いものを記録したよ！");}});
window.addEventListener("beforeinstallprompt",event=>{event.preventDefault();installPrompt=event;});
$("#pocketInstall").addEventListener("click",async()=>{
  if(installPrompt){installPrompt.prompt();await installPrompt.userChoice;installPrompt=null;return;}
  const ios=/iphone|ipad|ipod/i.test(navigator.userAgent);
  alert(ios?"Safariの共有ボタン →「ホーム画面に追加」を選んでね。":"ブラウザのメニューから「アプリをインストール」または「ホーム画面に追加」を選んでね。");
});
if("serviceWorker" in navigator&&location.protocol.startsWith("http"))window.addEventListener("load",()=>navigator.serviceWorker.register("./sw.js").catch(()=>{}));
load();render();