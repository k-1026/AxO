import { describe, it, expect, vi, afterEach } from "vitest";
import { generateJson, LlmError } from "../server/llm/gemini.js";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const jsonRes = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });
const geminiText = text => jsonRes({ candidates: [{ content: { parts: [{ text }] } }] });

describe("generateJson", () => {
  it("응답 텍스트를 JSON 객체로 풀어 줘요", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(geminiText('{"a":1}'));
    const schema = { type: "OBJECT", properties: { a: { type: "INTEGER" } } };
    expect(await generateJson("프롬프트", schema, { apiKey: "k", model: "m" })).toEqual({ a: 1 });
    const [url, init] = globalThis.fetch.mock.calls[0];
    expect(url).toContain("/m:generateContent");
    const body = JSON.parse(init.body);
    expect(body.generationConfig).toEqual({
      responseMimeType: "application/json", responseSchema: schema, temperature: 0.4, thinkingConfig: { thinkingLevel: "low" },
    });
    expect(body.contents[0].parts[0].text).toBe("프롬프트");
  });

  it("JSON이 아닌 텍스트는 LlmError(502)", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(geminiText("json 아님"));
    await expect(generateJson("p", {}, { apiKey: "k" })).rejects.toMatchObject({ name: "LlmError", status: 502 });
  });

  it("키가 없으면 LlmError", async () => {
    vi.stubEnv("GEMINI_API_KEY", "");
    globalThis.fetch = vi.fn();
    await expect(generateJson("p", {})).rejects.toBeInstanceOf(LlmError);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it("키와 모델을 환경변수에서 읽어요", async () => {
    vi.stubEnv("GEMINI_API_KEY", "env-key");
    vi.stubEnv("GEMINI_MODEL", "env-model");
    globalThis.fetch = vi.fn().mockResolvedValue(geminiText("{}"));
    await generateJson("p", {});
    const [url, init] = globalThis.fetch.mock.calls[0];
    expect(url).toContain("/env-model:generateContent");
    expect(init.headers["x-goog-api-key"]).toBe("env-key");
  });

  it("연결이 실패하면 LlmError(502)", async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new TypeError("fetch failed"));
    await expect(generateJson("p", {}, { apiKey: "k" })).rejects.toMatchObject({ name: "LlmError", status: 502 });
  });

  it("503이면 다시 시도해요", async () => {
    vi.useFakeTimers();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    globalThis.fetch = vi.fn()
      .mockResolvedValueOnce(jsonRes({ error: { message: "busy" } }, 503))
      .mockResolvedValueOnce(geminiText('{"ok":true}'));
    const p = generateJson("p", {}, { apiKey: "k", model: "m" });
    await vi.advanceTimersByTimeAsync(1000);
    expect(await p).toEqual({ ok: true });
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
});

