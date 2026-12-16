import { expect, test } from "bun:test";
import { detectLab, parseCommitAuthorLab, verifyCrossLabSign } from "../../scripts/release-on-merge";
import reviews from "../fixtures/review-labs.json";

test("review and author aliases resolve to one lab without accepting mixed signatures", () => {
  for (const [lab, models] of Object.entries({
    google: ["Gemini Neon 4", "Gemini Hydrogen 4"],
    openai: ["GPT Sol 6.2", "GPT Astra 6.3", "Codex", "Sol 6.2", "Astra 6.3"],
    deepseek: ["DeepSeek V4.1 Flash", "DeepSeek Flash 4.0", "DeepSeek Flash V4.1"],
    zhipu: ["GLM 5.3", "glm-5", "Zhipu GLM", "ZhipuAI"],
    anthropic: ["Claude Opus 5.5"],
    xai: ["Grok", "xAI"],
    mistral: ["Mistral"],
  })) {
    for (const model of models) {
      expect(detectLab(model)).toBe(lab);
      expect(parseCommitAuthorLab(`Example\n\nAgent: ${model} · high · reviewer`)?.lab).toBe(lab);
    }
  }
  for (const model of ["GLM Gemini", "GPT Zhipu", "Claude Sol", "Astra Mistral", "GLMagic", "unknown GLM"]) {
    expect(detectLab(model)).toBeNull();
  }
});

// The approvals include quoted author trailers and trailing newlines. Two
// descriptions of a maintainer commit omit a role to meet the public naming rule.
for (const { number, head, trailer, comments } of reviews) {
  test(`#${number} has three independent approvals on its synchronized head`, () => {
    const author = parseCommitAuthorLab(trailer);
    if (!author) throw new Error("Missing author lab");
    const labs = new Set<string>();
    for (const comment of comments) {
      const result = verifyCrossLabSign([comment], head, author.lab, ["floor"]);
      if (result.ok) labs.add(result.reviewerLab);
    }
    expect(labs.size).toBe(3);
    expect(labs.has(author.lab)).toBe(false);
    const glm = comments.find(c => c.body.includes("**Agent:** GLM"))!;
    expect(verifyCrossLabSign([glm], head, "zhipu", ["floor"]).ok).toBe(false);
  });
}
