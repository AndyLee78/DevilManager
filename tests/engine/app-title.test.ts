import { describe, expect, it } from "vitest";
import strings from "@content/data/strings.ko.json";

describe("app title", () => {
  it("화면 제목은 한국어 문자열 리소스에서 온다", () => {
    expect(strings["app.title"]).toBe("데빌 매니저");
  });
});
