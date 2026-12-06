import "@testing-library/jest-dom";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { ReviewAcceptanceBriefPreview } from "../review-acceptance-brief-preview";

const originalClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
const writeText = jest.fn<Promise<void>, [string]>();
const tasks = [
  { id: "A", title: "登录验收", section: "## 登录验收\n\n保留 **格式** 与换行。\n" },
  { id: "B", title: "检索验收", section: "## 检索验收\n\n检索按期交付。\n" },
];

beforeEach(() => {
  writeText.mockReset().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
});

afterEach(() => {
  if (originalClipboard) {
    Object.defineProperty(navigator, "clipboard", originalClipboard);
  } else {
    Reflect.deleteProperty(navigator, "clipboard");
  }
});

function renderPreview() {
  const onDownload = jest.fn();
  render(<ReviewAcceptanceBriefPreview disabled={false} getBrief={() => ({
    tasks,
    buildMarkdown(selectedIds) {
      const sections = tasks.filter(({ id }) => selectedIds.has(id)).map(({ section }) => section);
      return sections.length ? ["# 验收交付简报", ...sections].join("\n\n") : null;
    },
  })} onDownload={onDownload} />);
  fireEvent.click(screen.getByRole("button", { name: "预览筛选交付简报" }));
  return {
    preview: within(screen.getByRole("dialog", { name: "交付简报预览" })),
    onDownload,
  };
}

test("copies exactly the displayed selection and clears success when the selection changes", async () => {
  const { preview, onDownload } = renderPreview();
  fireEvent.click(preview.getByRole("checkbox", { name: "检索验收" }));
  const source = preview.getByRole("region", { name: "交付简报 Markdown" }).textContent;
  expect(source).toBe("# 验收交付简报\n\n" + tasks[0].section);

  const copy = preview.getByRole("button", { name: "复制 Markdown" });
  fireEvent.click(copy);
  expect(writeText).toHaveBeenCalledTimes(1);
  expect(writeText).toHaveBeenCalledWith(source);
  expect(await preview.findByText("已复制 Markdown。")).toBeVisible();
  expect(onDownload).not.toHaveBeenCalled();

  fireEvent.click(preview.getByRole("checkbox", { name: "登录验收" }));
  expect(preview.queryByText("已复制 Markdown。")).not.toBeInTheDocument();
  expect(copy).toBeDisabled();
  fireEvent.click(copy);
  expect(writeText).toHaveBeenCalledTimes(1);
});

test.each(["permission denied", "API unavailable"])("preserves manual copy and download when the clipboard is %s", async (problem) => {
  if (problem === "permission denied") {
    writeText.mockRejectedValueOnce(new DOMException("Permission denied", "NotAllowedError"));
  } else {
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
  }
  const { preview, onDownload } = renderPreview();
  const original = preview.getByRole("region", { name: "交付简报 Markdown" }).textContent;

  fireEvent.click(preview.getByRole("button", { name: "复制 Markdown" }));
  expect(await preview.findByText("复制失败，请手动选取预览原文。")).toBeVisible();
  expect(preview.getByRole("region", { name: "交付简报 Markdown" }).textContent).toBe(original);
  fireEvent.click(preview.getByRole("button", { name: "下载 Markdown" }));
  expect(onDownload).toHaveBeenCalledWith(original);

  fireEvent.click(preview.getByRole("button", { name: "关闭预览" }));
  fireEvent.click(screen.getByRole("button", { name: "预览筛选交付简报" }));
  expect(screen.queryByText("复制失败，请手动选取预览原文。")).not.toBeInTheDocument();
});

test("does not confirm a pending copy for a preview that has since changed", async () => {
  let finishCopy!: () => void;
  const pendingCopy = new Promise<void>((resolve) => { finishCopy = resolve; });
  writeText.mockReturnValueOnce(pendingCopy);
  const { preview } = renderPreview();
  const original = preview.getByRole("region", { name: "交付简报 Markdown" }).textContent;
  const copy = preview.getByRole("button", { name: "复制 Markdown" });

  fireEvent.click(copy);
  expect(copy).toBeDisabled();
  fireEvent.click(preview.getByRole("checkbox", { name: "检索验收" }));
  expect(copy).toBeDisabled();
  expect(preview.getByRole("region", { name: "交付简报 Markdown" }).textContent).not.toBe(original);
  await act(async () => {
    finishCopy();
    await pendingCopy;
  });

  expect(writeText).toHaveBeenCalledTimes(1);
  expect(writeText).toHaveBeenCalledWith(original);
  expect(preview.queryByText("已复制 Markdown。")).not.toBeInTheDocument();
  expect(preview.getByRole("button", { name: "复制 Markdown" })).toBeEnabled();
});
