import { nameText, t } from "@content/text";
import { goalText } from "./format";
import { goalJump } from "./goalJump";
import {
  currentGoal,
  guideSpeaker,
  guideSpeakerGeneral,
  guideState,
  guideTextKey,
  nextGuide,
  type GuideId,
  type GuideView,
} from "@game/guide";
import type { GameState } from "@game/types";
import { Portrait } from "@ui/theme/Portrait";
import {
  campaignContent,
  guidePlace,
  useCampaignStore,
  type CampaignScreen,
} from "./campaignStore";
import { GUIDE_WORDS } from "./wordBook";
import { WordText } from "./Words";

/** 진행 안내(캠페인 도입 4절): 지금 목표 한 줄과, 화면 아래 가신의 한두 줄. */

function viewOf(screen: CampaignScreen): GuideView {
  // 거점(6단계 K1)은 본부의 입구다. 본부 첫 화면의 안내가 거점에서 뜬다.
  if (screen === "keep") return "hq";
  if (
    screen === "hq" ||
    screen === "deploy" ||
    screen === "expedition" ||
    screen === "barracks" ||
    screen === "family" ||
    screen === "council"
  ) {
    return screen;
  }
  return "other";
}

/** 안내 문자열의 인자. 수치는 데이터에서 읽는다. */
function guideParams(id: GuideId): Record<string, number> {
  if (id === "vassalFirst") return { th: campaignContent().campaign.unrest.rebelThreshold };
  if (id === "debtFirst") return { n: -campaignContent().campaign.economy.bankruptCohPerSeason };
  if (id === "familyFirst") return { min: campaignContent().campaign.marriage.minAffinity };
  return {};
}

/** 지금 목표. 누르면 그 일을 시작하는 화면으로 간다(T151). */
export function GoalButton({
  game,
  goal,
}: {
  game: GameState;
  goal: ReturnType<typeof currentGoal>;
}) {
  const follow = useCampaignStore((s) => s.follow);
  const jump = goalJump(game, goal, campaignContent());
  const text = (
    <>
      <span className="pill">{t("ui.guide.goal")}</span> {goalText(goal)}
    </>
  );
  if (jump === undefined) return text;
  return (
    <button
      type="button"
      className="goal-button"
      onClick={() => {
        follow(jump);
      }}
    >
      {text} <span className="gold">{t("ui.guide.go")}</span>
    </button>
  );
}

export function GoalLine({ game }: { game: GameState }) {
  if (guideState(game).off) return null;
  const goal = currentGoal(game, campaignContent());
  return (
    <div className="camp-goal small">
      <GoalButton game={game} goal={goal} />
    </div>
  );
}

export function Advisor({ game }: { game: GameState }) {
  const screen = useCampaignStore((s) => s.screen);
  const rankUp = useCampaignStore((s) => s.rankUp);
  const notice = useCampaignStore((s) => s.coalitionNotice !== null || s.heroesNotice !== null);
  const resting = useCampaignStore((s) => s.guideRest === guidePlace(s.screen, game));
  const seeGuide = useCampaignStore((s) => s.seeGuide);
  const setGuideOff = useCampaignStore((s) => s.setGuideOff);
  // 등급 의식이나 연합군, 용사의 창이 떠 있는 동안에는 기다린다.
  if (rankUp !== null || notice) return null;
  const id = nextGuide(game, viewOf(screen), campaignContent(), resting);
  if (id === undefined) return null;
  const speaker = guideSpeaker(id);
  const general = guideSpeakerGeneral(game, speaker);
  return (
    <aside className="advisor" role="status" aria-live="polite">
      <Portrait id={general?.portraitId} size="sm" />
      <div className="advisor-body">
        <div className="tiny dim">
          {nameText(general?.name) ?? t("ui.guide.speaker")} ·{" "}
          {t(speaker === "front" ? "ui.guide.frontRole" : "ui.guide.backRole")}
          {/* 「알겠다」 바로 옆에 두면 잘못 누른다(T157). */}
          <button
            type="button"
            className="link-button tiny advisor-off"
            onClick={() => {
              setGuideOff(true);
            }}
          >
            {t("ui.guide.off")}
          </button>
        </div>
        <div className="small">
          <WordText text={t(guideTextKey(game, id), guideParams(id))} words={GUIDE_WORDS} />
        </div>
      </div>
      <div className="advisor-actions">
        <button
          type="button"
          onClick={() => {
            seeGuide(id);
          }}
        >
          {t("ui.guide.ok")}
        </button>
      </div>
    </aside>
  );
}

/** 본부 군주 창 아래: 안내 끄기·켜기와 다시 보기. */
export function GuideToggles({ game }: { game: GameState }) {
  const setGuideOff = useCampaignStore((s) => s.setGuideOff);
  const replayGuide = useCampaignStore((s) => s.replayGuide);
  const off = guideState(game).off;
  return (
    <div className="guide-toggles tiny">
      <button
        type="button"
        className="link-button"
        onClick={() => {
          setGuideOff(!off);
        }}
      >
        {t(off ? "ui.guide.on" : "ui.guide.off")}
      </button>
      <button type="button" className="link-button" onClick={replayGuide}>
        {t("ui.guide.replay")}
      </button>
    </div>
  );
}
