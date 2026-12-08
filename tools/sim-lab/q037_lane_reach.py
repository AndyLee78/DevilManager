"""Q-037 B안: 레인 도달 규칙을 기준 시뮬레이터에서 잰다.

sim/battle_sim.py를 고치지 않고 불러 쓴다(AGENTS 규칙 2). battle()을 이 파일에 그대로 옮기고,
표적을 고르는 세 곳에만 갈래를 둔다. 규칙 "none"은 원본과 같은 결과를 내는지 먼저 확인한다.

    python -I -X utf8 tools/sim-lab/q037_lane_reach.py [--n 200]

규칙(자기 레인에 적이 하나도 없을 때만 바뀐다. 거리가 같으면 중앙 쪽 레인):
    none        지금 규칙
    front       전열: 적이 있는 가장 가까운 레인으로 가서 그 레인의 전열→중열→후열을 친다(효율 1.0).
                하이브리드 레인의 돌격(중앙 쪽 옆 레인의 중·후열)이 칠 것이 있으면 그것이 먼저다.
    front-half  front와 같고 효율 0.5
    all         front에 더해 후열 사격(옆 레인에도 없으면 가장 가까운 레인, 우회 효율)과
                하이브리드 중열 공격(가장 가까운 레인, 효율 0.5 그대로)도 닿는다
"""
from __future__ import annotations

import argparse
import os
import random
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "sim"))
import battle_sim as S  # noqa: E402

RULES = ("none", "front", "front-half", "all")
LETTER = {"S": "방패대", "P": "사제대", "A": "궁대", "C": "경기병"}


def cells(code: str) -> str:
    """"F1C F3S …"를 시뮬레이터의 칸 표기로."""
    return " ".join(f"{c[:2]}:{LETTER[c[2]]}" for c in code.split())


FORMS = {
    "방벽": S.TACTICS["방벽"],
    "쐐기": S.TACTICS["쐐기"],
    "날개": S.TACTICS["날개"],
    "사선좌": "F1:경기병 F2:경기병 F3 F4 M2 M3 M4 B1 B2 B3 B4",
    "사선우": "F7:경기병 F6:경기병 F5 F4 M6 M5 M4 B7 B6 B5 B4",
    "사선(방패)": "F1 F2 F3 F4 M2 M3 M4 B1 B2 B3 B4",  # 경기병 없는 실제 군대의 사선
    "종심": "F2 F3 F4 F5 F6 M3 M4 M5 B3 B4 B5",
    "산개": "F1 F3 F5 F7 M2 M4 M6 B1 B3 B5 B7",
}
# 진단 3(tools/tactic-search.ts)이 판마다 찾은 최강. 지금 규칙에서 앞선 최강을 모두 이겼다.
SEARCH = {
    "탐색자유1": "F1C F3S F5S F6S F7S M6P B3A B4A B5A B6A B7S",
    "탐색자유2": "F1S F2S F6S F7S M5A M7P B1C B4A B5C B6A B7A",
    "탐색자유3": "F1S F2S F3A F4S F6S F7S M1S M2P M4A B2C B7C",
    "탐색자유4": "F1S F2S F3S F4S F5S F6A M1S M4S B1A B3A B4A",
    "탐색자유5": "F1S F2S F4S F6S F7S M1P M2P M3P B1A B2C B7C",
    "탐색구성1": "F1S F2S F4P F6S F7S M4P M6A B2A B4P B6P B7A",
    "탐색구성2": "F1S F2P F6S F7S M1P M4P M6P M7S B1A B4A B6A",
    "탐색구성3": "F1S F2S F3S F4P F7S M2P M4P M7P B2A B3A B7A",
    "탐색구성4": "F1S F2S F3S F4S M1P M2P M3P M6P B1A B3A B4A",
    "탐색구성5": "F1S F2S F4S F7S M1P M2P M4P M7P B1A B2A B4A",
}
FORMS.update({k: cells(v) for k, v in SEARCH.items()})
BASE3 = ("방벽", "쐐기", "날개")


def nearest_enemy_lane(en, lane):
    """적이 있는 가장 가까운 레인. 같으면 중앙(4) 쪽. 없으면 None."""
    lanes = {u.lane for u in en if u.alive}
    if not lanes:
        return None
    return min(lanes, key=lambda l: (abs(l - lane), abs(l - 4)))


def first_in(en, lane, rows):
    for row, dm in rows:
        t = S.at(en, lane, row)
        if t:
            return t, dm
    return None


def shoot(u, own, enemy, hits, rng, rule, eff_mult=1.0):
    n = len(hits)
    S.shoot(u, own, enemy, hits, rng, eff_mult)
    if rule != "all" or len(hits) > n:
        return
    lane = nearest_enemy_lane(enemy, u.lane)
    if lane is None:
        return
    for row in S.ROWS:
        t = S.at(enemy, lane, row)
        if t:
            bp = S.MOBILE_BYPASS_EFF if u.lane in S.HYBRID_LANES else S.BYPASS_EFF
            hits.append((t, S.dmg(u, "공격", t, rng=rng) * eff_mult * bp, True))
            return


def battle(A, B, rng, rule):
    """sim/battle_sim.py battle()의 사본. 표적 고르기만 rule에 따라 다르다."""
    if S.COND_SD:
        for u in A + B:
            c = min(1.3, max(0.7, rng.gauss(1, S.COND_SD)))
            u.eff = {k: v * c for k, v in u.eff.items()}
            u.duel_eff = {k: v * c for k, v in u.duel_eff.items()}
    sides = {}
    for u in A:
        sides[id(u)] = A
    for u in B:
        sides[id(u)] = B
    duels = 0
    for a in A:
        for b in B:
            if a.cell == b.cell:
                duels += S.duel(a, b, rng)
    for rnd in range(1, S.MAX_ROUNDS + 1):
        taken = {}
        hits = []
        for own, en in ((A, B), (B, A)):
            for u in own:
                if u.alive and u.row == "B" and not u.stunned and S.at(own, u.lane, "B") and any(
                        x.initiative and x.alive and x.lane == u.lane for x in own):
                    shoot(u, own, en, hits, rng, rule)
        S.apply(hits, sides, taken)
        hits = []
        for own, en in ((A, B), (B, A)):
            for u in own:
                if u.alive and u.hp > 0 and u.row == "B" and not u.stunned:
                    shoot(u, own, en, hits, rng, rule)
        S.apply(hits, sides, taken)
        # 3. 전열 충돌
        hits = []
        for own, en in ((A, B), (B, A)):
            for u in own:
                if not (u.alive and u.hp > 0 and u.row == "F" and not u.stunned):
                    continue
                mult = 1 + S.INIT_BONUS if u.initiative else 1.0
                own_lane_empty = not any(S.at(en, u.lane, r) for r in S.ROWS)
                full = (("F", 1.0), ("M", 1.0), ("B", S.BACK_MELEE_DEF))
                if not own_lane_empty:
                    hit = first_in(en, u.lane, full)
                else:
                    hit = None
                    if u.lane in S.HYBRID_LANES:
                        charge = u.lane + (1 if u.lane < 4 else -1)
                        hit = first_in(en, charge, (("M", 1.0), ("B", S.BACK_MELEE_DEF)))
                    if hit is None and rule != "none":
                        lane = nearest_enemy_lane(en, u.lane)
                        if lane is not None:
                            hit = first_in(en, lane, full)
                            if hit and rule == "front-half":
                                mult *= 0.5
                if hit:
                    t, dm = hit
                    hits.append((t, S.dmg(u, "위협", t, dm, rng) * mult, False))
        S.apply(hits, sides, taken)
        # 4. 중열 행동
        hits, heals = [], []
        for own, en in ((A, B), (B, A)):
            for u in own:
                if not (u.alive and u.hp > 0 and u.row == "M" and not u.stunned):
                    continue
                front = S.at(own, u.lane, "F")
                pure = 3 <= u.lane <= 5
                if pure or (front and front.hp < front.max_hp * 0.5):
                    if front and 0 < front.hp < front.max_hp:
                        tgt = front
                    else:
                        cand = [x for x in own if x.alive and x.hp > 0 and abs(x.lane - u.lane) == 1]
                        tgt = min(cand, key=lambda x: x.hp / x.max_hp, default=None)
                    if tgt:
                        heals.append((tgt, u.eff["지원"] * S.HEAL_K))
                else:
                    lane = u.lane
                    if rule == "all" and not any(S.at(en, lane, r) for r in S.ROWS):
                        lane = nearest_enemy_lane(en, lane) or lane
                    for row in S.ROWS:
                        t = S.at(en, lane, row)
                        if t:
                            hits.append((t, S.dmg(u, "정신", t, rng=rng) * 0.5, False))
                            break
        S.apply(hits, sides, taken)
        for t, h in heals:
            if t.hp > 0:
                t.hp = min(t.max_hp, t.hp + h)
        for own in (A, B):
            out_lanes, gen_lanes = [], []
            for u in own:
                if not u.alive:
                    continue
                loss = taken.get(id(u), 0) / u.max_hp * S.MORALE_K * max(0.2, 1 - u.eff["정신"] / 300)
                if u.cohesion >= 80:
                    loss *= 0.8
                u.morale -= loss
                if u.hp <= 0 or u.morale <= 0:
                    u.alive = False
                    out_lanes.append(u.lane)
                    if u.general:
                        gen_lanes.append(u.lane)
            for lane in out_lanes:
                for u in own:
                    if u.alive and u.lane == lane:
                        u.morale -= 15
            for lane in gen_lanes:
                for u in own:
                    if u.alive and abs(u.lane - lane) == 1:
                        u.morale -= S.GEN_FALL_MORALE
            for u in own:
                if u.alive and u.morale <= 0:
                    u.alive = False
            for u in own:
                u.stunned = False
        a_alive = [u for u in A if u.alive]
        b_alive = [u for u in B if u.alive]
        if len(a_alive) <= 4 or len(b_alive) <= 4:
            if len(a_alive) == len(b_alive):
                break
            return (1 if len(a_alive) > len(b_alive) else -1), rnd, duels
    a_l = sum(1 for l in S.LANES if S.at(A, l, "F"))
    b_l = sum(1 for l in S.LANES if S.at(B, l, "F"))
    if a_l != b_l:
        return (1 if a_l > b_l else -1), S.MAX_ROUNDS, duels
    a_hp = sum(max(u.hp, 0) for u in A if u.alive)
    b_hp = sum(max(u.hp, 0) for u in B if u.alive)
    return (1 if a_hp >= b_hp else -1), S.MAX_ROUNDS, duels


def winrate(a, b, n, rule, ab=70, co=50):
    """a 승률. 진영을 바꿔 두 번 재고 평균(sim check_matrix와 같은 방식)."""
    def run(x, y, seed):
        rng = random.Random(seed)
        return sum(battle(S.army(FORMS[x], ab, co), S.army(FORMS[y], ab, co), rng, rule)[0] > 0
                   for _ in range(n)) / n
    return (run(a, b, 1) + 1 - run(b, a, 2)) / 2


def same_as_original(n):
    """규칙 none이 원본 battle()과 판마다 같은 결과를 내는지."""
    for a in FORMS:
        for b in ("방벽", "사선좌", "탐색구성4"):
            r1, r2 = random.Random(7), random.Random(7)
            for _ in range(n):
                x = S.battle(S.army(FORMS[a], 70, 50), S.army(FORMS[b], 70, 50), r1)
                y = battle(S.army(FORMS[a], 70, 50), S.army(FORMS[b], 70, 50), r2, "none")
                if x != y:
                    raise SystemExit(f"원본과 다르다: {a} 대 {b}: {x} != {y}")


def pct(v):
    return f"{round(v * 100):>4}%"


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=200)
    ap.add_argument("--rules", default=",".join(RULES))
    ap.add_argument("--cohesion", type=int, default=50)
    args = ap.parse_args()
    same_as_original(20)
    print(f"Q-037 B안 레인 도달 규칙, 기준 시뮬레이터 사본. 능력 70·연대 {args.cohesion}, 대진마다 {args.n}전×2(진영 교대)")
    print("규칙 none은 원본 battle()과 판마다 같은 결과임을 확인했다.")
    cols = list(BASE3) + ["사선좌", "사선우", "종심"]
    for rule in args.rules.split(","):
        print(f"\n━ 규칙 {rule}")
        print(f"{'':12}" + "".join(f"{c:>7}" for c in cols) + "   기본 셋 평균   전체 열 평균")
        for a in FORMS:
            row = [winrate(a, b, args.n, rule, co=args.cohesion) if a != b else None for b in cols]
            vals = [v for v in row if v is not None]
            base = [row[i] for i in range(3) if row[i] is not None]
            print(f"{a:<10}" + "".join("      —" if v is None else f"{pct(v):>7}" for v in row)
                  + f"        {pct(sum(base) / len(base))}        {pct(sum(vals) / len(vals))}",
                  flush=True)
