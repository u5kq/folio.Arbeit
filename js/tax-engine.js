// folio.Arbeit tax and social-insurance rule registry.
// This first engine version organizes requirements; it deliberately does not
// make individual eligibility or tax-liability determinations from incomplete data.

export const RULES_VERSION = "2026.12.26";

const RULES = [
  {
    id: "income-tax",
    title: "自分にかかる所得税",
    effective: "2026-12-01",
    sourceDate: "2026年分（2026年12月施行の改正を反映）",
    required: ["その年の給与収入の合計", "給与以外の所得と必要経費", "適用される所得控除"],
    sources: [
      { label: "国税庁：2026年度税制改正", url: "https://www.nta.go.jp/users/gensen/2026kiso/index.htm" },
      { label: "国税庁：給与所得控除", url: "https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/1410.htm" }
    ]
  },
  {
    id: "resident-tax",
    title: "住民税",
    effective: "2027年度課税（2026年中の所得が対象）",
    sourceDate: "自治体・前年所得・扶養状況により確認",
    required: ["前年1年間の所得", "住所地の自治体", "扶養状況・各種控除"],
    sources: [
      { label: "川崎市：個人の市民税", url: "https://www.city.kawasaki.jp/230/page/0000017126.html" },
      { label: "川崎市：パート収入に対する住民税", url: "https://www.city.kawasaki.jp/templates/faq/230/0000056678.html" }
    ]
  },
  {
    id: "tax-dependent",
    title: "家族の税法上の扶養",
    effective: "2026年分",
    sourceDate: "2026年12月施行の所得要件改正を含む",
    required: ["本人の年間合計所得", "年齢・続柄", "生計を一にしているか", "扶養する家族側の所得など"],
    sources: [
      { label: "国税庁：扶養控除", url: "https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/1180.htm" },
      { label: "国税庁：特定親族特別控除", url: "https://www.nta.go.jp/taxes/shiraberu/taxanswer/shotoku/1177.htm" }
    ]
  },
  {
    id: "health-dependent",
    title: "健康保険の被扶養者",
    effective: "2026-04-01",
    sourceDate: "2026年4月以降の労働契約ベースの年間収入の取扱い",
    required: ["労働契約から見込む年間収入", "給与以外の収入", "扶養する人の収入", "同一世帯か・生計維持関係", "加入先の保険者の認定"],
    sources: [
      { label: "日本年金機構：被扶養者認定の取扱い（2026年）", url: "https://www.nenkin.go.jp/oshirase/taisetu/jigyosho/2026/202605/0501.html" },
      { label: "日本年金機構：被扶養者の手続き", url: "https://www.nenkin.go.jp/service/kounen/tekiyo/hihokensha1/20141202.html" }
    ]
  },
  {
    id: "workplace-insurance",
    title: "勤務先での社会保険加入",
    effective: "2026-10-01",
    sourceDate: "短時間労働者の月額8.8万円の賃金要件は2026年10月に撤廃",
    required: ["週の所定労働時間", "学生区分と例外", "勤務先の適用事業所・対象従業員数", "雇用見込み", "通常の労働者の4分の3基準"],
    sources: [
      { label: "厚生労働省：社会保険加入の要件", url: "https://www.mhlw.go.jp/tekiyoukakudai/jugyouin/taisho/" },
      { label: "日本年金機構：短時間労働者の要件", url: "https://www.nenkin.go.jp/service/kounen/tekiyo/jigyosho/tanjikan.html" }
    ]
  }
];

const isKnown = (value) => value !== undefined && value !== null && value !== "" && value !== "unknown";

function evaluateWorkplace(profile) {
  const clues = [];
  if (isKnown(profile.weeklyHours)) {
    clues.push(profile.weeklyHours >= 20
      ? "週20時間以上。短時間労働者の要件の一つに該当する可能性があります。"
      : "週20時間未満。短時間労働者の要件には通常届きませんが、通常労働者の4分の3基準など別ルートの確認が必要です。");
  }
  if (isKnown(profile.student)) {
    clues.push(profile.student === "not-student"
      ? "学生ではない区分です。"
      : "学生区分です。原則の学生除外がありますが、休学・定時制・通信制など例外確認が必要です。");
  }
  if (isKnown(profile.employerSize)) {
    clues.push(profile.employerSize === "under50"
      ? "入力上は50人以下です。対象従業員数の数え方や任意適用の有無は未確認です。"
      : "入力上は51人以上です。制度上の対象従業員数と適用事業所かどうかは別途確認が必要です。");
  }
  return {
    status: "additional",
    summary: "加入条件の一部は確認できますが、雇用見込み・4分の3基準・勤務先の適用状況が未確認のため、結論は出せません。",
    clues,
    missing: [
      "2か月を超える雇用見込み",
      "通常の労働者と比べた週の労働時間・勤務日数",
      "制度上の対象従業員数と適用事業所かどうか",
      "学生区分の例外に当てはまるか"
    ]
  };
}

export function evaluateTaxSystems(profile = {}, incomeSnapshot = null) {
  return RULES.map((rule) => {
    const extra = rule.id === "workplace-insurance" ? evaluateWorkplace(profile) : {
      status: "additional",
      summary: "判定に必要な収入・控除・世帯などの情報がまだそろっていません。プロフィールだけでは結論を出しません。",
      clues: [],
      missing: rule.required
    };
    const incomeNote = incomeSnapshot
      ? `SIMULATIONの連続12か月総支給額見込み：${Math.round(incomeSnapshot.grossIncome || 0).toLocaleString("ja-JP")}円。暦年の税務上の収入・所得とは異なる場合があるため、判定値には使用しません。`
      : "SIMULATIONの収入見込みは未取得です。";
    return { ...rule, ...extra, incomeNote };
  });
}
