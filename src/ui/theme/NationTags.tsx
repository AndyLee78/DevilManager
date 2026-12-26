/** 나라 이름과 소속색 네모. 연합군(T115)의 창, 배치, 전투가 함께 쓴다. */
export function NationTags({
  nations,
}: {
  nations: readonly { id: string; name: string; coat: readonly [string, string] }[];
}) {
  return (
    <span className="nation-tags">
      {nations.map((n) => (
        <span key={n.id} className="nation-tag">
          <NationSwatch coat={n.coat} />
          {n.name}
        </span>
      ))}
    </span>
  );
}

export function NationSwatch({ coat }: { coat: readonly [string, string] }) {
  return (
    <span
      className="swatch nation-swatch"
      style={{ background: coat[0], borderColor: coat[1] }}
      aria-hidden="true"
    />
  );
}
