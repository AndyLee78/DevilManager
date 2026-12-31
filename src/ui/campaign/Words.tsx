import { useEffect, type ReactNode } from "react";
import { t } from "@content/text";
import { splitWords, useWordStore, wordName, wordText, type WordId } from "./wordBook";

/**
 * 처음 보는 말의 풀이(T159). 점선 밑줄이 있는 말을 누르면 화면 아래(아래쪽 말이면 위)에 한 줄이 뜬다.
 * 뜻은 문자열(`word.*`)에, 그 안의 수는 데이터에 있다.
 */

/** 누르면 풀이가 뜨는 말. 단추 안에는 넣지 않는다. */
export function Word({ id, children }: { id: WordId; children: ReactNode }) {
  const open = useWordStore((s) => s.open === id);
  const show = useWordStore((s) => s.show);
  return (
    <button
      type="button"
      className="word"
      aria-expanded={open}
      title={t("ui.word.show")}
      onClick={(e) => {
        const { top } = e.currentTarget.getBoundingClientRect();
        show(open ? null : id, top > window.innerHeight / 2);
      }}
    >
      {children}
    </button>
  );
}

/** 문장 안의 말에 풀이를 붙인다. */
export function WordText({ text, words }: { text: string; words: readonly WordId[] }) {
  return (
    <>
      {splitWords(text, words).map((p, i) =>
        p.word === undefined ? (
          p.text
        ) : (
          <Word key={i} id={p.word}>
            {p.text}
          </Word>
        ),
      )}
    </>
  );
}

/** 풀이 한 줄. 아무 데나 누르거나 Esc로 닫는다. */
export function WordNote() {
  const id = useWordStore((s) => s.open);
  const atTop = useWordStore((s) => s.atTop);
  const show = useWordStore((s) => s.show);
  useEffect(() => {
    if (id === null) return;
    const onClick = (e: MouseEvent) => {
      if (e.target instanceof Element && e.target.closest(".word") !== null) return;
      show(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      // 거점으로 돌아가는 Esc보다 먼저 받아 풀이만 닫는다.
      e.preventDefault();
      e.stopPropagation();
      show(null);
    };
    window.addEventListener("click", onClick, true);
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("click", onClick, true);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [id, show]);
  // 화면을 떠나면(전투, 타이틀) 남지 않는다.
  useEffect(
    () => () => {
      show(null);
    },
    [show],
  );
  if (id === null) return null;
  return (
    <div className={atTop ? "word-note at-top" : "word-note"} role="status">
      <b className="gold">{wordName(id)}</b> {wordText(id)}
    </div>
  );
}
