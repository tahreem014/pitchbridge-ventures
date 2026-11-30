import { useEffect } from "react";

// The browser tab title and the search-result description of a public page, put back when the page closes.
// Does nothing while title is null (the page is still loading or was not found).
export const usePageMeta = (title: string | null, description: string) => {
  useEffect(() => {
    if (!title) return;
    const previousTitle = document.title;
    document.title = `${title} – PitchBridge Ventures`;
    const content = description.replace(/\s+/g, " ").slice(0, 160);
    let meta = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    const created = !meta;
    const previousDescription = meta?.getAttribute("content") ?? null;
    if (!meta) { meta = document.createElement("meta"); meta.name = "description"; document.head.appendChild(meta); }
    meta.setAttribute("content", content);
    return () => {
      document.title = previousTitle;
      if (created) meta?.remove(); else if (previousDescription !== null) meta?.setAttribute("content", previousDescription);
    };
  }, [title, description]);
};
