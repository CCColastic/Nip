import { marked } from "marked";
import DOMPurify from "dompurify";

export function preview(text: string) {
  return DOMPurify.sanitize(
    marked.parse(text, { async: false }),
    {
      FORBID_TAGS: [
        "img",
        "video",
        "audio",
        "iframe",
        "style",
        "input",
        "form",
      ],
      FORBID_ATTR: ["href", "style"],
    },
  );
}
