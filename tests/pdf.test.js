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
