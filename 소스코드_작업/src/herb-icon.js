/* 후보 카드의 약재 아이콘 (MEJ 2026-12-03): 약재가 소복이 쌓여 둥둥 떠 있는 그림 (접시·구슬 없음, 아래 그림자만).
   약재마다 실제 색과 모양(slice 둥근 편 · strip 길쭉한 뿌리/껍질 · grain 알갱이 · date 열매 · leaf 잎 · flower 꽃)으로 그려요.
   이름으로 늘 같은 모양이 나와요. 목록에 없는 약재는 이름으로 정한 색의 둥근 편으로 그려요. */
const HERB_LOOK = {
  감초: ["slice", "#8A5A2B", "#E8C77A", "#F2DA9A"], 강활: ["slice", "#5A3E2A", "#B08A5E", "#D2B486"], 구기자: ["date", "#A8241C", "#D2402C", "#E66A4A"],
  금은화: ["flower", "#EADBA0", "#FFF6D6", "#E2B94E"], 길경: ["slice", "#CDB894", "#F1E7D2", "#FBF6EA", "#C9B38A"], 당귀: ["slice", "#6E4B32", "#C9A57A", "#E3CBA2"],
  대추: ["date", "#6E1A14", "#962A1E", "#B8432F"], 독활: ["slice", "#6A4E3A", "#BFA07C", "#DCC4A0"], 맥문동: ["date", "#B0904E", "#D9C08A", "#EAD7A8"],
  목향: ["slice", "#5E4632", "#A88A68", "#C9AE8A"], 박하: ["leaf", "#3F7F4A", "#5FA060", "#8CC58A"], 반하: ["grain", "#CDBB92", "#EFE6D2", "#FBF7EC", "#C8B486"],
  방풍: ["slice", "#7A5A3E", "#D8BE92", "#EBD9B5"], 백출: ["slice", "#8A6A44", "#D9BE8C", "#EAD5AA"], 복령: ["slice", "#C9BBA2", "#F4EFE6", "#FFFFFF", "#C2B193"],
  산수유: ["date", "#7E161C", "#AC2428", "#CC4A44"], 생강: ["slice", "#B88A3E", "#E9C97E", "#F4DDA4"], 숙지황: ["slice", "#120B08", "#2A1A14", "#4A3228"],
  시호: ["strip", "#6E5638", "#9C8058", "#C2A67E"], 연교: ["date", "#5E3A20", "#8A5A32", "#B0804C"], 오미자: ["grain", "#5A1420", "#8A1F2E", "#B0384A"],
  우슬: ["strip", "#7A6248", "#B09878", "#CDB896"], 육계: ["strip", "#5E2C14", "#8E4622", "#B0643A"], 인삼: ["strip", "#B8955E", "#E6CFA0", "#F3E4C2"],
  작약: ["slice", "#C9A88A", "#EDDCC8", "#F8EEE2", "#D2A88E"], 진피: ["strip", "#B4581E", "#D97A32", "#EBA15A"], 천궁: ["slice", "#6A4A30", "#C8A270", "#E2C79A"],
  치자: ["date", "#A23A18", "#CC5A24", "#E2803E"], 형개: ["leaf", "#5E7A4A", "#7E9A64", "#A6BC8A"], 황금: ["slice", "#8A6A20", "#D9B23C", "#EACB6A"],
  황기: ["slice", "#8A6A3E", "#E6CE92", "#F3E2B6"], 황련: ["strip", "#7A5A14", "#B08A28", "#D6B04A"], 황백: ["strip", "#9A7A14", "#D8B42A", "#ECCE58"],
  갈근: ["slice", "#C9A46E", "#E2C99A", "#F2E3C2"], 감국: ["flower", "#E8A317", "#F4C430", "#FFE27A"], 고삼: ["slice", "#B08A4C", "#D2B26E", "#EAD39A"],
  구절초: ["flower", "#F4D7E4", "#FFFFFF", "#F2C94C", "#E7A9C4"], 녹두: ["grain", "#3F7F35", "#5E9E4A", "#8DBE6E"], 단삼: ["strip", "#7E2E20", "#A0412D", "#C9674E"],
  두충: ["slice", "#3E2F24", "#5B4636", "#8A7360"], 목단피: ["strip", "#8E5F55", "#B9877A", "#DDB4A6"], 백수오: ["slice", "#C7AE84", "#DCC9A6", "#F3E9D4", "#C9A877"],
  백지: ["slice", "#C9B796", "#E1D4BA", "#F5EFE2", "#C8AF85"], 병풀: ["leaf", "#3F7F35", "#5E9E4A", "#86BF63"], 복분자: ["grain", "#3A0F22", "#5A1A36", "#8A3358"],
  사삼: ["strip", "#BFA676", "#D6C29A", "#EDE0C2"], 산약: ["slice", "#D3C4A4", "#E8DEC9", "#FAF6EC", "#C9B48C"], 삼백초: ["leaf", "#5A8A42", "#7DAA5A", "#F2F4EC"],
  상백피: ["strip", "#BFA571", "#D8C497", "#EFE3C4"], 상엽: ["leaf", "#4F7D38", "#6E9B4B", "#93B96C"], 쑥: ["leaf", "#6C8A63", "#8AA680", "#B9CCAE"],
  어성초: ["leaf", "#356E33", "#4E8C4A", "#78AD62"], 오가피: ["strip", "#6A5747", "#8A7562", "#AD977F"], 의이인: ["grain", "#CDBB98", "#E3D7BE", "#F7F1E4", "#C8B184"],
  자근: ["strip", "#41193F", "#5E2B5A", "#8A4A84"], 자소엽: ["leaf", "#5A2A52", "#7A3E6E", "#A0629A"], 지황: ["slice", "#241712", "#3A2A22", "#5E4334"],
  천마: ["slice", "#BF9A58", "#D9B878", "#EBD6A6"], 하수오: ["slice", "#6E3525", "#8E4A34", "#B56E52"], 하엽: ["leaf", "#5E8A4E", "#7FA66A", "#A6C68C"],
  현삼: ["slice", "#1C1513", "#2E2422", "#55443E"], 홍삼: ["strip", "#8E3B1E", "#B5532E", "#D9813F"],
};

export function herbLook(name) {
  const v = HERB_LOOK[name];
  if (v) return { shape: v[0], c: v.slice(1) };
  let h = 0; for (const ch of name) h = (h * 31 + ch.codePointAt(0)) % 360;
  return { shape: "slice", c: [`hsl(${h} 38% 32%)`, `hsl(${h} 42% 46%)`, `hsl(${h} 50% 66%)`] };
}

/** 약재 더미 SVG (viewBox 240×200) */
export function herbIconSvg(name) {
  let h = 2166136261; for (const c of name) h = Math.imul(h ^ c.codePointAt(0), 16777619);
  const rnd = () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296;
  const { shape, c } = herbLook(name), f = n => n.toFixed(1);
  const id = "hi" + (h >>> 0).toString(36);
  /* 비스듬히 본 약재 더미: 가운데가 소복이 올라와요 */
  const N = { grain: 150, slice: 46, strip: 34, leaf: 28, flower: 22, date: 26 }[shape];
  const RX = 82, RY = 22, CX = 120, CY = 134, MOUND = { grain: 22, slice: 24, strip: 20, leaf: 18, flower: 18, date: 24 }[shape];
  const parts = [];
  for (let i = 0; i < N; i++) {
    const r = Math.sqrt((i + rnd()) / N), t = i * 2.39996 + rnd() * .6;
    const lift = (1 - r * r) * MOUND * (.75 + rnd() * .5);
    const rot = shape === "strip" ? -12 + (rnd() - .5) * 50 : rnd() * 360;
    parts.push({ x: CX + Math.cos(t) * r * RX, y: CY + Math.sin(t) * r * RY - lift, z: Math.sin(t) * r, r: Math.round(rot), k: Math.floor(rnd() * 3), s: .78 + rnd() * .26 });
  }
  parts.sort((a, b) => a.z - b.z || a.y - b.y);
  const piece = p => {
    const fill = c[p.k], at = `transform="translate(${f(p.x)} ${f(p.y)}) scale(${f(p.s)} ${f(p.s * .78)}) rotate(${p.r})"`;
    if (shape === "grain") return `<g ${at}><ellipse rx="6" ry="5" fill="${fill}"/><ellipse cx="-1.8" cy="-1.6" rx="1.8" ry="1.2" fill="#fff" opacity=".45"/></g>`;
    if (shape === "strip") return `<g ${at}><rect x="-26" y="-5.5" width="52" height="11" rx="5" fill="${c[0]}"/><rect x="-25" y="-4" width="50" height="7" rx="3.5" fill="${p.k ? c[1] : c[2]}"/><path d="M-22 -1 L18 -1" stroke="#fff" stroke-opacity=".25" stroke-width="1.2"/></g>`;
    if (shape === "date") return `<g ${at}><ellipse rx="13" ry="9" fill="${c[0]}"/><ellipse rx="11.6" ry="7.6" fill="${c[1]}"/><path d="M-8 -2 Q-2 1 4 -2 M-6 3 Q0 5 7 2" stroke="${c[0]}" stroke-opacity=".55" stroke-width="1" fill="none"/><ellipse cx="-4" cy="-3.5" rx="4" ry="1.6" fill="#fff" opacity=".4"/></g>`;
    if (shape === "leaf") return `<g ${at}><path d="M-22 0 Q0 -13 22 0 Q0 13 -22 0Z" fill="${fill}"/><path d="M-20 0 L20 0" stroke="#fff" stroke-opacity=".35" stroke-width="1.1"/></g>`;
    if (shape === "flower") return `<g ${at}>${Array.from({ length: 14 }, (_, j) => `<ellipse rx="9" ry="2.8" cx="8" transform="rotate(${j * 360 / 14})" fill="${j % 2 ? c[0] : c[1]}" stroke="rgba(90,60,40,.14)" stroke-width=".5"/>`).join("")}<circle r="4.5" fill="${c[2]}"/></g>`;
    return `<g ${at}><circle r="12" fill="${c[0]}"/><circle r="10.4" fill="${p.k === 0 ? c[1] : c[2]}"/><circle r="6.5" fill="none" stroke="${c[0]}" stroke-opacity=".35" stroke-width="1"/><circle r="2.4" fill="${c[1]}" opacity=".7"/></g>`;
  };
  return `<svg class="herb-icon" viewBox="0 0 240 200" aria-hidden="true" focusable="false">
    <defs>
      <filter id="${id}s" x="-20%" y="-40%" width="140%" height="180%"><feDropShadow dx="0" dy="1.4" stdDeviation="1.2" flood-color="#3a2418" flood-opacity=".3"/></filter>
    </defs>
    <g class="herb-icon__pile" filter="url(#${id}s)">${parts.map(piece).join("")}</g>
  </svg>`;
}
