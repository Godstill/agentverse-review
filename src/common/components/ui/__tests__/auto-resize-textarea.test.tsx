import { render, screen } from "@testing-library/react";
import { createRef } from "react";
import { AutoResizeTextarea } from "../auto-resize-textarea";

test("continues measuring the textarea after its forwarded ref changes", () => {
  const firstRef = createRef<HTMLTextAreaElement>();
  const secondRef = createRef<HTMLTextAreaElement>();
  const style = { lineHeight: "20px", paddingTop: 0, paddingBottom: 0 };
  const { rerender } = render(<AutoResizeTextarea ref={firstRef} value="Short text" style={style} readOnly />);
  const textarea = screen.getByRole("textbox");
  expect(firstRef.current).toBe(textarea);

  Object.defineProperty(textarea, "scrollHeight", { configurable: true, value: 60 });
  rerender(<AutoResizeTextarea ref={secondRef} value="Multiple lines" style={style} readOnly />);

  expect(firstRef.current).toBeNull();
  expect(secondRef.current).toBe(textarea);
  expect(textarea.style.height).toBe("60px");
});
