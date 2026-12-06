import { Textarea } from "@/common/components/ui/textarea";
import { cn } from "@/common/lib/utils";
import { forwardRef, useCallback, useEffect, useRef, type ChangeEvent, type TextareaHTMLAttributes } from "react";

export interface AutoResizeTextareaProps
  extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  maxRows?: number;
  minRows?: number;
}

export const AutoResizeTextarea = forwardRef<
  HTMLTextAreaElement,
  AutoResizeTextareaProps
>(({ className, maxRows = 8, minRows = 1, onChange, ...props }, ref) => {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const lineHeightRef = useRef<number>(0);

  const setTextareaRef = useCallback((node: HTMLTextAreaElement | null) => {
    textareaRef.current = node;
    if (typeof ref === "function") {
      ref(node);
    } else if (ref) {
      ref.current = node;
    }
  }, [ref]);

  // 计算行高
  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    const computedStyle = window.getComputedStyle(textarea);
    const lineHeight = parseInt(computedStyle.lineHeight);
    lineHeightRef.current = isNaN(lineHeight) ? 20 : lineHeight;
  }, []);

  // 调整高度的函数
  const adjustHeight = useCallback(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;

    // 重置高度以获取正确的 scrollHeight
    textarea.style.height = "auto";

    // 计算最小和最大高度
    const paddingTop = parseInt(window.getComputedStyle(textarea).paddingTop);
    const paddingBottom = parseInt(window.getComputedStyle(textarea).paddingBottom);
    const minHeight = lineHeightRef.current * minRows + paddingTop + paddingBottom;
    const maxHeight = lineHeightRef.current * maxRows + paddingTop + paddingBottom;

    // 设置新高度
    const newHeight = Math.min(Math.max(textarea.scrollHeight, minHeight), maxHeight);
    textarea.style.height = `${newHeight}px`;
    
    // 如果内容超出最大高度，显示滚动条
    textarea.style.overflowY = textarea.scrollHeight > maxHeight ? "auto" : "hidden";
  }, [minRows, maxRows]);

  // 处理内容变化
  const handleChange = (e: ChangeEvent<HTMLTextAreaElement>) => {
    onChange?.(e);
    adjustHeight();
  };

  // 初始化时调整高度
  useEffect(() => {
    adjustHeight();
  }, [props.value, props.defaultValue, adjustHeight]);

  return (
    <Textarea
      {...props}
      ref={setTextareaRef}
      onChange={handleChange}
      className={cn(
        "overflow-y-hidden resize-none transition-height duration-100",
        className
      )}
    />
  );
});

AutoResizeTextarea.displayName = "AutoResizeTextarea";
