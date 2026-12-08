/* 마이 기획실 PDF 저장: 기본 파일 이름 */
import { describe, it, expect } from "vitest";
import { pdfFileName } from "../src/plan/pdf.js";

describe("pdfFileName", () => {
  const date = new Date(2026, 10, 30);
  it("계절·원료·목적, 기획안 이름, 버전, 날짜로 만들어요", () => {
    expect(pdfFileName({ season: "가을", herb: "당귀", purpose: "영양", conceptName: "당귀 온기 리치 라인", versionNo: 2, date }))
      .toBe("HerbHub 기획안_가을·당귀·영양_당귀 온기 리치 라인_v2_20261130");
  });
  it("파일 이름에 못 쓰는 글자는 빼고, 빈 칸은 건너뛰어요", () => {
    expect(pdfFileName({ season: "봄", herb: "감초", purpose: "진정", conceptName: 'A/B: "새" 라인?', date }))
      .toBe("HerbHub 기획안_봄·감초·진정_A B  새 라인_20261130".replace("  ", " "));
  });
  it("너무 길면 120자로 잘라요", () => {
    expect(pdfFileName({ conceptName: "가".repeat(300), date }).length).toBe(120);
  });
});

import { buildPlanHtmlDoc } from "../src/plan/html.js";
describe("buildPlanHtmlDoc (HTML 저장)", () => {
  it("스타일과 기획안 내용을 파일 하나에 담고, 제목은 안전하게 적어요", () => {
    const doc = buildPlanHtmlDoc({ title: '봄 <기획안> & "v1"', css: ".a{color:red}", body: "<h2>오가피 라인</h2>" });
    expect(doc.startsWith("<!doctype html>")).toBe(true);
    expect(doc).toContain('<meta charset="utf-8">');
    expect(doc).toContain("<title>봄 &lt;기획안&gt; &amp; &quot;v1&quot;</title>");
    expect(doc).toContain(".a{color:red}");
    expect(doc).toContain("<h2>오가피 라인</h2>");
  });
});
