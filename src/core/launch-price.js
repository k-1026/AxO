/* 출시가 산정 (검토안 · MEJ 2026-12-04, 아직 사이트에 연결하지 않았어요)
   지금 사이트 정가(src/config/rules.js ITEM)는 올리브영 판매순 '중저가 ml당 정가' 범위 안의 고정 예시값이라
   원료가 달라도 같은 값이고, 원가는 '정가 × 25%'로 거꾸로 계산해서 정가를 설명하지 못해요.
   이 검토안은 정가를 네 가지 근거로 다시 계산해요.
     ① 원가선 : 우리 개당 원가 + 유통 수수료 + 부가세 + 할인 판매를 빼고도 목표 공헌이익이 남는 가장 낮은 정가
     ② 경쟁선 : 같은 원료를 내세운 같은 유형 경쟁 제품의 ml당 정가 중앙값 × 우리 용량 (없으면 중저가 범위 가운데값 × 용량)
     ③ 가치 판단 : 경쟁이 많으면 경쟁선보다 낮게, 빈자리·경북 산지면 경쟁선 가까이
     ④ 중저가 범위 : 지금과 같은 PRICE_RANGE (rules.js). 검증 에이전트도 이 범위로 가격을 검사해서, 벗어나면 기획안이 통과하지 못해요
   정가 = 중저가 범위 안으로 자른 max(원가선, 가치가) → 500원 단위. 원가선이 범위 위쪽보다 높으면 '중저가로는 목표 마진 불가'로 알려요.
   ⚠️ 원가는 실제 견적이 아니라 팀 가정값(HSJ K5 6장)이에요. 견적을 받으면 COST 만 바꾸면 돼요. */
import { COMPETITORS } from "../config/competitors.js";
import { MARKET } from "../config/market-ingredient.js";
import { PRICE_RANGE } from "../config/rules.js";
import { PRICE } from "../config/market-evidence.js";

/* 모든 가정값 한곳에 · src = 근거 */
export const PRICING = {
  /* ① 원가 (팀 가정, 실제 견적 아님) — research/HSJ_가격기준_K5.md 6장: 토너 300ml 내용물 1,500원·용기 800원, 크림 50ml 내용물 1,800원·용기 1,000원 */
  COST: {
    toner: { perMl: 5, pack: 800 },   // 1,500원 ÷ 300ml
    mist: { perMl: 5, pack: 800 },    // 토너와 같은 물 제형으로 가정
    serum: { perMl: 36, pack: 1000 }, // 크림 값으로 가정 (세럼 견적 자료 없음)
    cream: { perMl: 36, pack: 1000 }  // 1,800원 ÷ 50ml
  },
  ONE_TIME: { dev: 2000000, sample: 300000, firstOrder: 1000, src: "HSJ K5 6장 가정값 (개발비·샘플비 제품당 1회, 첫 주문 1,000개)" },
  /* ② 판매 조건 */
  FEE: { rate: 0.27, src: "공정위 2025 대형유통업체 판매수수료율 실태조사(2024년 거래): 올리브영 전문판매점(오프라인) 실질수수료율 27.0% · 온라인 23.52%" },
  VAT: 0.1,
  DISCOUNT: { share: 0.5, rate: { toner: 0.32, lotion: 0.32, mist: 0.34, serum: 0.34, cream: 0.29 },
    src: "할인율: K5 올리브영 비교 제품 평균 · 할인 판매 비중 50%: 팀 시장 모델 '가정' 시트 기준값" },
  /* ③ 목표 마진 (팀이 정할 값) */
  MARGIN: { contribution: 0.3, src: "팀 설정: 회사가 받는 돈(부가세·수수료 뺀 뒤)의 30% 이상이 개당 공헌이익으로 남게" },
  /* ④ 중저가 범위 (ml당): PRICE_RANGE = 올리브영 유형별 판매순 상위 10개 중 중앙값 이하 (K5 1장) */
  RANGE: PRICE_RANGE,
  /* 가치 판단: 경쟁선에 곱하는 값 (팀이 정할 값) */
  VALUE: {
    crowded: 0.9,  // 시장 제품 수 점수 1~2 (1,000개 이상): 새 브랜드라 경쟁보다 10% 낮게
    normal: 0.95,  // 3점 (300~999개)
    gap: 1.0,      // 4~5점 (300개 미만): 빈자리라 경쟁가와 같게
    origin: 0.05   // 경북 산지 비율 30% 이상(산지 점수 4~5)이면 +5%p (산지 이야기)
  }
};

const KIND = { toner: ["토너", "스킨"], serum: ["세럼", "에센스", "앰플"], cream: ["크림", "젤 크림", "리치 크림"], mist: ["미스트"], lotion: ["로션", "에멀전"] };
const median = xs => { const s = [...xs].sort((a, b) => a - b), n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : null; };
const up500 = n => Math.ceil(n / 500) * 500;
const gbPct = gb => { const m = gb && String(gb[1]).match(/경북 ([\d.]+)%/); return m ? +m[1] : null; };

/** 개당 원가 (첫 주문 기준). 원가 가정이 없는 유형이면 null */
export function unitCost(type, ml, P = PRICING) {
  const c = P.COST[type];
  if (!c || !(ml > 0)) return null;
  const once = (P.ONE_TIME.dev + P.ONE_TIME.sample) / P.ONE_TIME.firstOrder;
  return { content: c.perMl * ml, pack: c.pack, once, total: c.perMl * ml + c.pack + once };
}

/** 정가 P 한 개를 팔면 회사에 남는 돈 */
export function unitEconomics(price, type, cost, P = PRICING) {
  const avg = price * (1 - P.DISCOUNT.share * (P.DISCOUNT.rate[type] ?? 0.3)); // 할인 섞인 평균 판매가
  const net = avg / (1 + P.VAT) * (1 - P.FEE.rate);                            // 부가세·수수료 뺀 회사 몫
  const profit = net - cost;
  return { avg, net, profit, marginOfNet: net ? profit / net : 0, marginOfPrice: price ? profit / price : 0 };
}

/** 원가선: 목표 공헌이익률을 지키는 가장 낮은 정가 */
export function floorPrice(type, cost, P = PRICING) {
  const keep = (1 - P.DISCOUNT.share * (P.DISCOUNT.rate[type] ?? 0.3)) / (1 + P.VAT) * (1 - P.FEE.rate) * (1 - P.MARGIN.contribution);
  return cost / keep;
}

/** 같은 원료·같은 유형 경쟁 제품 ml당 정가 중앙값 (없으면 null) */
export function rivalPerMl(herb, type) {
  const names = KIND[type] || [];
  const list = (COMPETITORS[herb] || []).filter(c => c.perMl > 0 && names.some(n => String(c.type || "").includes(n)));
  if (list.length) return { perMl: median(list.map(c => c.perMl)), n: list.length, names: list.map(c => `${c.brand} ${c.name}`), src: "경쟁 제품 표 (competitors.js)" };
  /* 경쟁 제품 표에 없으면 점수용 가격표(market-evidence.js PRICE)를 써요. 그 표의 '우리 ml당'이 75원이면 토너, 380원이면 세럼·크림과 비교한 값이에요 */
  const p = PRICE[herb];
  const sameType = p && ((p[1] === 75 && type === "toner") || (p[1] === 380 && (type === "serum" || type === "cream")));
  return sameType ? { perMl: p[0], n: 1, names: [p[2]], src: "점수용 가격표 (market-evidence.js PRICE)" } : null;
}

/**
 * 출시가 검토안
 * @param {{type:string, name:string, ml:number, price?:number}} product 지금 사이트 제품 (price = 지금 정가)
 * @param {{herb:string, gb?:any[]}} line 원료와 산지 근거
 */
export function launchPrice(product, line, P = PRICING) {
  const { type, ml } = product, herb = line.herb;
  const cost = unitCost(type, ml, P);
  const range = P.RANGE[type];
  if (!cost || !range) return { ok: false, why: [`${product.name}: 원가 가정이 없어 지금 정가(${product.price?.toLocaleString("ko-KR") ?? "-"}원)를 유지해요 · 팀 가정 필요`] };
  const floor = floorPrice(type, cost.total, P);
  const rival = rivalPerMl(herb, type);
  const [lo, hi] = [range[0] * ml, range[1] * ml];
  const anchor = rival ? rival.perMl * ml : (lo + hi) / 2;
  const ms = MARKET[herb]?.score ?? null;
  let factor = ms == null ? P.VALUE.normal : ms <= 2 ? P.VALUE.crowded : ms === 3 ? P.VALUE.normal : P.VALUE.gap;
  const gp = gbPct(line.gb);
  const originBonus = gp != null && gp >= 30 ? P.VALUE.origin : 0;
  factor += originBonus;
  const value = anchor * factor;
  const ceiling = hi;
  const raw = Math.min(Math.max(floor, value, lo), hi);
  let price = up500(raw);
  if (price > hi) price = Math.floor(hi / 500) * 500;                 // 500원 올림이 범위를 넘으면 내림
  if (price < floor && floor <= hi) price = up500(floor);            // 그래도 원가선은 지켜요
  const eco = unitEconomics(price, type, cost.total, P);
  const flags = [];
  if (floor > ceiling) flags.push("중저가 범위 안에서는 목표 마진이 안 남아요 → 용량·구성 조정 필요");
  if (rival && price > rival.perMl * ml) flags.push("경쟁 제품보다 ml당 비싸요");
  const won = n => `${Math.round(n).toLocaleString("ko-KR")}원`;
  return {
    ok: true, type, ml, herb, price, perMl: Math.round(price / ml), before: product.price ?? null,
    cost, floor, anchor, value, ceiling, factor, rival, marketScore: ms, originBonus, eco, flags,
    why: [
      `원가선 ${won(floor)}: 개당 원가 ${won(cost.total)}(내용물 ${won(cost.content)} + 용기·포장 ${won(cost.pack)} + 개발·샘플비 ${won(cost.once)}) · 수수료 ${P.FEE.rate * 100}% · 할인 · 부가세를 빼고 공헌이익 ${P.MARGIN.contribution * 100}% 남는 값`,
      rival ? `경쟁선 ${won(anchor)}: 같은 원료 ${type} ${rival.n}개 ml당 중앙값 ${won(rival.perMl)} × ${ml}ml` : `경쟁선 ${won(anchor)}: 같은 원료 경쟁 제품이 없어 중저가 범위 가운데값 ${(range[0] + range[1]) / 2}원/ml × ${ml}ml`,
      `가치 판단 ×${factor.toFixed(2)}: ${ms == null ? "시장 제품 수 미확인" : `시장 제품 수 ${ms}점`}${originBonus ? " · 경북 산지 +5%p" : ""} → ${won(value)}`,
      `중저가 범위 ${won(lo)}~${won(hi)}`,
      `→ 정가 ${won(price)} (ml당 ${won(price / ml)}) · 개당 공헌이익 ${won(eco.profit)} (정가의 ${(eco.marginOfPrice * 100).toFixed(0)}%)`
    ]
  };
}
