import { readReviewAcceptanceCases } from "../review-acceptance-cases";

const requirements = [
  { id: "R1", title: "预约", rule: "学生可预约座位", acceptance: "预约成功后显示座位" },
  { id: "R2", title: "列表", rule: "管理员查看预约列表", acceptance: "列表显示预约记录" },
];
const booking = { requirementId: "R1", scenario: "成功预约座位", steps: ["打开预约页面", "提交座位预约"], expected: "显示座位" };
const listing = { requirementId: "R2", scenario: "查看已有记录", steps: ["管理员打开预约列表"], expected: "显示预约记录" };

test("normalizes case text and preserves requirement order", () => {
  const padded = { requirementId: " R1 ", scenario: " 成功预约座位  ", steps: ["打开预约页面 ", " 提交座位预约"], expected: " 显示座位 " };

  expect(readReviewAcceptanceCases([listing, padded], requirements)).toEqual([booking, listing]);
});

test.each([
  ["missing", [booking]],
  ["duplicate", [booking, booking]],
  ["unknown", [booking, { ...listing, requirementId: "R3" }]],
])("rejects %s requirement coverage", (_label, value) => {
  expect(() => readReviewAcceptanceCases(value, requirements)).toThrow("一一对应");
});

test.each([
  ["missing cases list", undefined, "必须是列表"],
  ["invalid case", [null, listing], "条目格式有误"],
  ["blank scenario", [{ ...booking, scenario: " " }, listing], "场景"],
  ["empty steps", [{ ...booking, steps: [] }, listing], "至少一个操作步骤"],
  ["invalid step", [{ ...booking, steps: [7] }, listing], "操作步骤"],
  ["blank expected result", [{ ...booking, expected: " " }, listing], "预期结果"],
])("rejects %s", (_label, value, error) => {
  expect(() => readReviewAcceptanceCases(value, requirements)).toThrow(error);
});
