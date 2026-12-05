"""전투 엔진 이식용 기준 데이터(fixture)를 만든다.

TypeScript 전투 엔진이 이 시뮬레이터와 같은 규칙을 구현했는지 검사하는 데 쓴다.
    python sim/export_fixtures.py            # sim/fixtures/battle_fixtures.json 생성
    python sim/export_fixtures.py --n 300    # 시나리오당 전투 수 (진영당)

- unitBuild, damage, cover, duelDamage: 무작위가 없는 계산. TS 구현은 소수 4자리까지 같아야 한다.
- winRates: 통계 기준. TS 구현의 승률이 expected ± tolerance 안에 들어야 한다.
  난수 생성기가 달라 전투 하나하나는 같지 않으므로, 진영을 바꿔 두 번 재고 평균한 승률로 비교한다.
"""
from __future__ import annotations

import argparse
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import battle_sim as b  # noqa: E402

STAT_ID = {"체력": "hp", "방어": "def", "위협": "thr", "공격": "atk", "치명": "crit",
           "정신": "mind", "속도": "spd", "지원": "sup"}
TROOP_ID = {"방패대": "shield", "사제대": "priest", "궁대": "archer", "경기병": "cavalry"}
TACTIC_ID = {"방벽": "bulwark", "쐐기": "wedge", "날개": "wings"}


def r4(x):
    return round(x, 4)


def tactic_json(cells):
    out = []
    for c in cells.split():
        cell, _, troop = c.partition(":")
        out.append({"cell": cell, "troop": TROOP_ID[troop or b.ROW_TROOP[cell[0]]]})
    return out


def unit_json(u):
    return {
        "eff": {STAT_ID[k]: r4(v) for k, v in u.eff.items()},
        "duelEff": {STAT_ID[k]: r4(v) for k, v in u.duel_eff.items()},
        "maxHp": r4(u.max_hp),
        "morale": r4(u.morale),
        "leadBonus": r4(u.lead_bonus),
    }


def unit_cases():
    cases = []
    tac = b.TACTICS
    specs = [
        ("방패대 전열 자연", tac["방벽"], 70, 50, {}, "F3"),
        ("사제대 중열 자연", tac["방벽"], 70, 50, {}, "M4"),
        ("궁대 후열 자연, 연대 100", tac["쐐기"], 70, 100, {}, "B4"),
        ("능력 100 연대 15 신병", tac["쐐기"], 100, 15, {}, "F4"),
        ("경기병 측면 자연", tac["날개"], 70, 50, {}, "F1"),
        ("경기병 중앙 어색(F4 자리에 경기병을 강제 배치)", "F4:경기병 F1 M3 B3", 70, 50, {}, "F4"),
        ("방패대를 후열에 (부자연)", "B4:방패대 F1 M3 B3", 70, 50, {}, "B4"),
        ("장군 85 배속, 통솔 보정", tac["방벽"], 70, 60, {"F3": 85}, "F3"),
        ("장군 이웃 레인의 통솔 보정", tac["방벽"], 70, 60, {"F3": 85}, "M2"),
        ("후열 성향 장군을 사제대에 (적성 상승 없음, 결투 능력 변화)", tac["방벽"], 70, 50, {"M3": b.General(90, "B")}, "M3"),
        ("전열 성향 장군을 사제대에 (중열 어색 → 상승 없음)", tac["방벽"], 70, 50, {"M3": b.General(90, "F")}, "M3"),
    ]
    for desc, cells, ab, coh, gens, pick in specs:
        units = b.army(cells, ab, coh, generals=gens)
        u = [x for x in units if x.cell == pick][0]
        cases.append({
            "description": desc,
            "input": {
                "army": tactic_json(cells), "ability": ab, "cohesion": coh,
                "generals": {c: ({"ability": g.ability, "naturalRow": g.row or None}
                                 if isinstance(g, b.General) else {"ability": g, "naturalRow": None})
                             for c, g in gens.items()},
                "pickCell": pick,
            },
            "expected": unit_json(u),
        })
    # 배속 직후 (연대 -12, 통솔 없음)
    units = b.army(tac["방벽"], 70, 70, generals={"F3": 90}, attach_penalty=True)
    u = [x for x in units if x.cell == "F3"][0]
    cases.append({
        "description": "배속 직후: 연대 -12, 통솔 보정 없음",
        "input": {"army": tactic_json(tac["방벽"]), "ability": 70, "cohesion": 70,
                  "generals": {"F3": {"ability": 90, "naturalRow": None}}, "attachPenalty": True,
                  "pickCell": "F3"},
        "expected": unit_json(u),
    })
    return cases


def damage_cases():
    out = []
    for A, D, dm in ((70, 70, 1.0), (94.5, 67, 1.0), (60, 40, 0.5), (100, 50, 1.0)):
        d = b.DMG_K * A * A / (A + D * dm)
        out.append({"A": A, "D": D, "defMult": dm, "expected": r4(d)})
    return out


def duel_damage_cases():
    return [{"A": A, "D": D, "expected": r4(b.DUEL_K * (A / D) ** b.DUEL_EXP)}
            for A, D in ((70, 70), (94.5, 67), (101.2, 63.25), (50, 100))]


def cover_cases():
    out = []
    for nb in ([], [100, 100], [50], [20, 80, 60], [100, 100, 100, 100]):
        out.append({"neighborCohesions": nb,
                    "expected": r4(min(0.5, sum(nb) / len(nb) / 250) if nb else 0.0)})
    return out


def winrate_cases(n):
    T = b.TACTICS
    cases = []

    def add(cid, desc, a, bb, cond=0.0):
        saved = b.COND_SD
        b.COND_SD = cond
        try:
            w = b.both_sides(lambda: b.army(T[a["tactic"]], a["ability"], a["cohesion"],
                                            generals={c: a.get("generalAbility", 0) for c in
                                                      b.gen_cells(T[a["tactic"]], a.get("generals", 0))},
                                            attach_penalty=a.get("attachPenalty", False)),
                             lambda: b.army(T[bb["tactic"]], bb["ability"], bb["cohesion"],
                                            generals={c: bb.get("generalAbility", 0) for c in
                                                      b.gen_cells(T[bb["tactic"]], bb.get("generals", 0))}),
                             n)
        finally:
            b.COND_SD = saved
        conv = lambda s: {**s, "tactic": TACTIC_ID[s["tactic"]]}  # noqa: E731
        cases.append({"id": cid, "description": desc, "a": conv(a), "b": conv(bb),
                      "condSd": cond, "battlesPerSide": n, "expected": round(w, 3),
                      "tolerance": 0.05})
        print(f"  {cid:<28} {w:5.1%}", flush=True)

    for ta in T:
        for tb in T:
            add(f"p1_{TACTIC_ID[ta]}_{TACTIC_ID[tb]}", "원칙 1: 능력 70 연대 100 vs 능력 100 연대 15",
                {"tactic": ta, "ability": 70, "cohesion": 100}, {"tactic": tb, "ability": 100, "cohesion": 15})
    for ta in T:
        add(f"p2_{TACTIC_ID[ta]}", "원칙 2: 능력 100 연대 80 vs 능력 70 연대 100",
            {"tactic": ta, "ability": 100, "cohesion": 80}, {"tactic": ta, "ability": 70, "cohesion": 100})
    for coh in (50, 60):
        add(f"crossover_recruit{coh}", f"역전 구간: 능력 70 연대 100 vs 능력 100 연대 {coh} (방벽 거울전)",
            {"tactic": "방벽", "ability": 70, "cohesion": 100}, {"tactic": "방벽", "ability": 100, "cohesion": coh})
    for ta in T:
        for tb in T:
            add(f"matrix_{TACTIC_ID[ta]}_{TACTIC_ID[tb]}", "전술 상성: 능력 70 연대 50",
                {"tactic": ta, "ability": 70, "cohesion": 50}, {"tactic": tb, "ability": 70, "cohesion": 50})
    for k in (2, 5):
        add(f"generals_{k}x85", f"장군 {k}명(능력 85) vs 장군 없음, 능력 70 연대 60, 방벽 거울전, 컨디션 0.12",
            {"tactic": "방벽", "ability": 70, "cohesion": 60, "generals": k, "generalAbility": 85},
            {"tactic": "방벽", "ability": 70, "cohesion": 60}, cond=0.12)
    add("gap_3x90_attached", "공백 시즌: 장군 3명(능력 90) 배속 직후 vs 장군 없음, 연대 70, 컨디션 0.12",
        {"tactic": "방벽", "ability": 70, "cohesion": 70, "generals": 3, "generalAbility": 90, "attachPenalty": True},
        {"tactic": "방벽", "ability": 70, "cohesion": 70}, cond=0.12)
    add("gap_3x90_adapted", "공백 시즌: 장군 3명(능력 90) 적응 후 vs 장군 없음, 연대 70, 컨디션 0.12",
        {"tactic": "방벽", "ability": 70, "cohesion": 70, "generals": 3, "generalAbility": 90},
        {"tactic": "방벽", "ability": 70, "cohesion": 70}, cond=0.12)
    return cases


def constants():
    names = ["HP_PER_VIT", "DMG_K", "CRIT_DIV", "CRIT_MULT", "BYPASS_EFF", "MOBILE_BYPASS_EFF",
             "HARASS_EFF", "BACK_MELEE_DEF", "HEAL_K", "INIT_BONUS", "DUEL_LOSS_HP", "DUEL_DRAW_HP",
             "DUEL_K", "DUEL_EXP", "DUEL_DRAW_GAP", "DUEL_ROUT", "MORALE_K", "MAX_ROUNDS", "GEN_UNIT_W",
             "GEN_W", "LEAD_K", "GEN_FALL_MORALE", "GEN_DEATH", "ATTACH_COH", "HIT_SPREAD"]
    return {k: getattr(b, k) for k in names}


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=300)
    args = ap.parse_args()
    out = {
        "generatedBy": "sim/export_fixtures.py",
        "note": "기준 구현은 sim/battle_sim.py. 키 이름은 docs/데이터-명세.md를 따른다.",
        "constants": constants(),
        "tactics": {TACTIC_ID[k]: tactic_json(v) for k, v in b.TACTICS.items()},
        "unitBuild": unit_cases(),
        "damage": damage_cases(),
        "duelDamage": duel_damage_cases(),
        "cover": cover_cases(),
    }
    print("승률 기준 계산 중...", flush=True)
    out["winRates"] = winrate_cases(args.n)
    path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures", "battle_fixtures.json")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=2)
    print("저장:", path)
