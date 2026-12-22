import { useLayoutEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";

export function AnswerText({ text }: { text: string }) {
  const paragraph = useRef<HTMLParagraphElement>(null);
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  useLayoutEffect(() => {
    const el = paragraph.current;
    if (!el || open) return;
    const measure = () => setLong(el.scrollHeight > el.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text, open]);
  return (
    <div className="min-w-0">
      <p
        ref={paragraph}
        className={`m-0 whitespace-pre-wrap [overflow-wrap:anywhere] ${open ? "" : "line-clamp-3"}`}
      >
        {text
          .split(/\*\*([^*\n]+)\*\*/g)
          .map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part))}
      </p>
      {long && (
        <Button
          variant="link"
          className="text-xs"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {t(open ? "summary.less" : "summary.full")}
        </Button>
      )}
    </div>
  );
}
