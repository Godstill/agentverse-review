import { act, fireEvent, render, screen } from "@testing-library/react";
import { WorldClassChatHtmlPreview } from "../world-class-chat-html-preview";

jest.mock("react-syntax-highlighter", () => ({ Prism: () => null }));
jest.mock("react-syntax-highlighter/dist/esm/styles/prism", () => ({ oneDark: {} }));

test("registers the current iframe with the latest callback when the preview changes", async () => {
  const firstReady = jest.fn();
  const latestReady = jest.fn();
  const props = { html: "<p>预览示例</p>", onClose: jest.fn() };
  const { rerender } = render(<WorldClassChatHtmlPreview {...props} iframeId="first" onIframeReady={firstReady} />);
  const initial = screen.getByTitle("HTML 预览");
  expect(firstReady).toHaveBeenCalledTimes(1);
  expect(firstReady).toHaveBeenCalledWith(initial);

  rerender(<WorldClassChatHtmlPreview {...props} iframeId="first" onIframeReady={latestReady} />);
  fireEvent.load(initial);
  expect(latestReady).not.toHaveBeenCalled();

  rerender(<WorldClassChatHtmlPreview {...props} iframeId="second" onIframeReady={latestReady} />);
  expect(latestReady).toHaveBeenCalledTimes(1);
  expect(latestReady).toHaveBeenLastCalledWith(screen.getByTitle("HTML 预览"));

  fireEvent.click(screen.getByRole("button", { name: "源码" }));
  expect(screen.queryByTitle("HTML 预览")).toBeNull();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "预览" })); });
  const remounted = screen.getByTitle("HTML 预览");
  expect(remounted).not.toBe(initial);
  expect(latestReady).toHaveBeenCalledTimes(2);
  expect(latestReady).toHaveBeenLastCalledWith(remounted);
});
