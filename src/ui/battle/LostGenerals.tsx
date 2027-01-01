import { t } from "@content/text";

/** 전사한 우리 장군(T183). 승패 바로 아래에 둔다. 없으면 그리지 않는다. */
export function LostGenerals({
  lost,
}: {
  lost: readonly { id: string; name: string; unit: string }[];
}) {
  if (lost.length === 0) return null;
  return (
    <div className="result-lost">
      {lost.map((g) => (
        <p key={g.id} className="red">
          {t("ui.result.lost", { name: g.name, unit: g.unit })}
        </p>
      ))}
    </div>
  );
}
