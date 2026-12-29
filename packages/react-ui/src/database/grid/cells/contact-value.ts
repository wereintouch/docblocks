type ContactKind = "url" | "email" | "phone";

const WEB_URL = /^https?:\/\//i;
const SIMPLE_EMAIL = /^[A-Z0-9.!$'*+=^_`{|}~-]+@[A-Z0-9.-]+$/i;
const PHONE_NUMBER = /^\+?\d+$/;

function contactHref(kind: ContactKind, value: string): string | undefined {
  const text = value.trim();
  switch (kind) {
    case "url":
      if (!WEB_URL.test(text)) return;
      try {
        const url = new URL(text);
        return url.protocol === "http:" || url.protocol === "https:" ? url.href : undefined;
      } catch {
        return undefined;
      }
    case "email":
      return SIMPLE_EMAIL.test(text) ? `mailto:${text}` : undefined;
    case "phone": {
      const number = text.replace(/[ ().-]/g, "");
      return PHONE_NUMBER.test(number) ? `tel:${number}` : undefined;
    }
  }
}

function contactKind(type: string): ContactKind | undefined {
  return type === "url" || type === "email" || type === "phone" ? type : undefined;
}

export { contactHref, contactKind };
export type { ContactKind };
