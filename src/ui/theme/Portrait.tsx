import { portraitUrl } from "./portraitUrl";

/** 작은 초상(3:4). 초상이 없으면 빈 틀을 그려 줄 맞춤을 지킨다. */
export function Portrait({ id, size = "sm" }: { id: string | undefined; size?: "sm" | "md" }) {
  if (id === undefined) return <span className={`portrait portrait-${size} portrait-empty`} />;
  return (
    <img
      className={`portrait portrait-${size}`}
      src={portraitUrl(id)}
      alt=""
      loading="lazy"
      draggable={false}
    />
  );
}
