/* Cloudflare 오류 분류 (HSJ 2026-12-04): 하루 무료 사용량을 다 쓴 응답만 quota, 잠깐 붐빈 응답은 rate_limit.
   12/4 11:31·11:55 실패 2건은 'exceeded' 낱말 때문에 사용량이 남았는데도 quota("내일 다시")로 멈췄어요. */
import { describe, it, expect, vi } from "vitest";
import { classifyCloudflareError, generateImage, CloudflareImageError } from "../server/llm/cloudflare.js";

const errs = (code, message) => JSON.stringify([{ code, message }]);

describe("Cloudflare 오류 분류", () => {
  it("하루 무료 사용량을 다 쓴 응답(4006)은 quota", () => {
    expect(classifyCloudflareError(429, errs(4006, "you have used up your daily free allocation of 10,000 neurons, please upgrade to Cloudflare's Workers Paid plan if you would like to continue usage."))).toBe("quota");
  });
  it("'Capacity temporarily exceeded'(3040)는 quota 가 아니라 rate_limit", () => {
    expect(classifyCloudflareError(429, errs(3040, "Capacity temporarily exceeded, please try again."))).toBe("rate_limit");
    expect(classifyCloudflareError(500, errs(3040, "Capacity temporarily exceeded, please try again."))).toBe("rate_limit");
  });
  it("'exceeded'·'neuron' 낱말만으로는 quota 가 아니에요", () => {
    expect(classifyCloudflareError(400, errs(5006, "Input size exceeded the maximum allowed"))).toBe("bad_request");
    expect(classifyCloudflareError(500, errs(3043, "Internal error while estimating neurons"))).toBe("upstream");
  });
  it("그 밖의 429 는 rate_limit, 인증 오류는 auth", () => {
    expect(classifyCloudflareError(429, errs(0, "Too many requests"))).toBe("rate_limit");
    expect(classifyCloudflareError(401, errs(10000, "Authentication error"))).toBe("auth");
  });

  it("generateImage 도 같은 분류로 오류를 던져요", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const fetchImpl = async () => ({ ok: false, status: 429, text: async () => JSON.stringify({ success: false, errors: [{ code: 3040, message: "Capacity temporarily exceeded, please try again." }] }) });
    const err = await generateImage({ prompt: "x", width: 512, height: 512 }, { accountId: "a".repeat(32), apiToken: "t", fetchImpl }).catch(e => e);
    expect(err).toBeInstanceOf(CloudflareImageError);
    expect(err.code).toBe("rate_limit");
    expect(err.message).not.toContain("무료 사용량");
  });
});
