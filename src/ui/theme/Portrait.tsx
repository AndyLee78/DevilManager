import { portraitUrl } from "./portraitUrl";

/** 초상(3:4). sm·md는 고정 크기, lg는 부모 너비를 채운다(거점 가신). 초상이 없으면 빈 틀을 그려 줄 맞춤을 지킨다. */
export function Portrait({
  id,
  size = "sm",
}: {
  id: string | undefined;
  size?: "sm" | "md" | "lg";
}) {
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
