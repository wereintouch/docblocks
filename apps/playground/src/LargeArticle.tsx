import { Button, Editor, EditorProvider } from "docblocks-react-ui";

import { useEffect, useRef, useState } from "react";

import { loadDoc } from "docblocks-core";

import { ARTICLE_SIZE, articleSnapshot } from "./article-seed";
import "./large-article.css";

const SCROLL_MS = 3000;
const SCROLL_PX_PER_MS = 4;

function openArticle(bytes: Uint8Array) {
  const start = performance.now();
  const doc = loadDoc(bytes);
  return { doc, start, decode: Math.round(performance.now() - start) };
}

function LargeArticle({ edit }: { edit: boolean }) {
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  const snapshot = useRef<Uint8Array | null>(null);
  const [article, setArticle] = useState<ReturnType<typeof openArticle> | null>(null);
  const [ready, setReady] = useState<number | null>(null);
  const [scroll, setScroll] = useState("");
  const frame = useRef(0);
  const running = scroll === "Scrolling…";

  function reload() {
    if (!container) return;
    container.scrollTop = 0;
    setScroll("");
    setReady(null);
    snapshot.current ??= articleSnapshot();
    setArticle(openArticle(snapshot.current));
  }

  useEffect(() => {
    if (!container) return;
    // Schedule after mount so Strict Mode's effect replay cancels the first run.
    const timer = window.setTimeout(reload, 0);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame.current);
    };
  }, [container]);

  useEffect(() => {
    if (!article) return;
    // The second callback follows a paint opportunity for the committed editor.
    let id = requestAnimationFrame(() => {
      id = requestAnimationFrame(() => setReady(Math.round(performance.now() - article.start)));
    });
    return () => cancelAnimationFrame(id);
  }, [article]);

  function measureScroll() {
    if (!container) return;
    setScroll("Scrolling…");
    container.scrollTop = 0;
    const samples: number[] = [];
    frame.current = requestAnimationFrame((start) => {
      let previous = start;
      function step(now: number) {
        if (!container) return;
        samples.push(now - previous);
        previous = now;
        const elapsed = now - start;
        container.scrollTop = elapsed * SCROLL_PX_PER_MS;
        if (elapsed < SCROLL_MS) {
          frame.current = requestAnimationFrame(step);
          return;
        }
        samples.sort((a, b) => a - b);
        const fps = (1000 * samples.length) / elapsed;
        const p95 = samples[Math.ceil(samples.length * 0.95) - 1]!;
        setScroll(`${fps.toFixed(1)} fps · p95 ${p95.toFixed(1)} ms · max ${samples.at(-1)!.toFixed(1)} ms`);
      }
      frame.current = requestAnimationFrame(step);
    });
  }

  const mode = edit ? "edit" : "view";
  const size = ((snapshot.current?.byteLength ?? 0) / 1024 ** 2).toFixed(2);
  const summary = ready === null ? "Loading…" : `Ready: ${ready} ms (decode: ${article?.decode} ms) · ${size} MiB`;
  return (
    <main className="article-benchmark">
      <div className="article-controls">
        <strong>{ARTICLE_SIZE} blocks</strong>
        <Button size="sm" variant="outline" asChild>
          <a href={edit ? "/large-article" : "/large-article?mode=edit"}>{edit ? "View mode" : "Edit mode"}</a>
        </Button>
        <Button size="sm" variant="outline" onClick={reload} disabled={running || ready === null}>
          Reload snapshot
        </Button>
        <Button size="sm" onClick={measureScroll} disabled={running || ready === null}>
          Run scroll
        </Button>
        <output>
          {summary} {scroll}
        </output>
      </div>
      <div className="article-viewport" ref={setContainer}>
        {article && (
          <EditorProvider key={article.start} doc={article.doc} mode={mode} scrollContainer={container}>
            <Editor />
          </EditorProvider>
        )}
      </div>
    </main>
  );
}

export { LargeArticle };
