"""데빌 매니저 전투 공식 초안 시뮬레이터 (기획서 13장, 13.7절).

기획서 28장 수치 원칙 1~3을 검증한다.
    python sim/battle_sim.py            # 전체 검증
    python sim/battle_sim.py --n 2000   # 반복 수 지정
"""
from __future__ import annotations

import argparse
import random
from dataclasses import dataclass, field

# ---------------------------------------------------------------- 상수 (13.7절)
ROWS = ("F", "M", "B")
LANES = range(1, 8)
APT = {"자연": 1.10, "능숙": 1.00, "어색": 0.80, "부자연": 0.60}

HP_PER_VIT = 6           # 최대 체력 = 유효 체력 × 6
DMG_K = 1.5              # 피해 = K × A × A / (A + D)
CRIT_DIV = 250           # 치명 확률 = 유효 치명 / 250, 배율 1.5
CRIT_MULT = 1.5
BYPASS_EFF = 0.5         # 인접 레인 우회 사격 효율
MOBILE_BYPASS_EFF = 0.8  # 하이브리드 후열(B1 B2 B6 B7)의 우회 효율
HYBRID_LANES = (1, 2, 6, 7)
HARASS_EFF = 0.7         # 아군 전열 없이 적 전열 사격
BACK_MELEE_DEF = 0.5     # 후열의 근접 방어 배율
HEAL_K = 1.5             # 치유량 = 유효 지원 × 1.5
INIT_BONUS = 0.15        # 주도권 레인 피해 +15%
DUEL_LOSS_HP = 0.20
DUEL_DRAW_HP = 0.10
DUEL_K = 20.0            # 결투 1교환 피해(%) = 20 × (A/D)^1.5
DUEL_EXP = 1.5
DUEL_DRAW_GAP = 10.0     # 남은 체력 차 10%p 미만이면 무승부
DUEL_ROUT = 70.0         # 승자 잔존 70% 이상이면 압승
MORALE_K = 120.0         # 사기 하락 = 받은 피해/최대 체력 × 120 × (1 - 정신/300)
MAX_ROUNDS = 8

# 장군 배속 (7.1절)
GEN_UNIT_W = 0.7         # 부대 기본 능력 = 부대 × 0.7 + 장군 × 0.3
GEN_W = 0.3
LEAD_K = 0.0003          # 통솔 보정: 같은·인접 레인 부대의 연대 계수 + 통솔 × 0.0003 (가장 큰 값 하나)
GEN_FALL_MORALE = 20     # 장군 부대 이탈 시 인접 레인 사기 하락
GEN_DEATH = 0.20         # 장군 부대가 쓰러지면 장군 사망 확률
ATTACH_COH = -12         # 신규 배속 연대 하락 (7장 표)

COND_SD = 0.0            # 전투 컨디션: 부대마다 전투 1회 동안 능력 × N(1, COND_SD), 0.7~1.3으로 자름
HIT_SPREAD = 0.1         # 한 번 타격의 무작위 폭: 무작위(1 - 폭 ~ 1 + 폭)
APT_STEPS = ("부자연", "어색", "능숙", "자연")

# 병종: 자연 열, 주 능력은 기본값, 나머지는 0.6배
TROOPS = {
    "방패대": ("F", ("체력", "방어", "위협")),
    "사제대": ("M", ("정신", "속도", "지원")),
    "궁대": ("B", ("공격", "치명", "속도")),
    # 경기병: 열이 아니라 레인 적성. 측면(1 2 6 7) 자연, 중앙 어색, 중열에는 서지 않는다(부자연)
    "경기병": ("측면", ("위협", "속도", "공격")),
}
ROW_TROOP = {"F": "방패대", "M": "사제대", "B": "궁대"}
STATS = ("체력", "방어", "위협", "공격", "치명", "정신", "속도", "지원")

# 결투 능력: (공격 능력, 방어 능력) - 열을 따른다 (13.2)
DUEL_STATS = {"F": ("위협", "방어"), "M": ("정신", "지원"), "B": ("공격", "속도")}

TACTICS = {
    "방벽": "F2 F3 F5 F6 M2 M3 M4 M5 M6 B3 B5",
    "쐐기": "F2 F4 F6 M3 M4 M5 B1 B3 B4 B5 B7",
    "날개": "F1:경기병 F2:경기병 F4 F6:경기병 F7:경기병 M3 M4 M5 B2 B4 B6",
}


@dataclass
class Unit:
    cell: str
    troop: str
    ability: float
    cohesion: float
    rank_bonus: float = 0.0
    eff: dict = field(default_factory=dict)
    hp: float = 0.0
    max_hp: float = 0.0
    morale: float = 0.0
    alive: bool = True
    initiative: bool = False
    stunned: bool = False
    general: "General | None" = None
    lead_bonus: float = 0.0
    duel_eff: dict = field(default_factory=dict)

    @property
    def row(self):
        return self.cell[0]

    @property
    def lane(self):
        return int(self.cell[1])

    def build(self):
        nat_row, mains = TROOPS[self.troop]
        step = apt_step(nat_row, self.row, self.lane)
        coh = 0.55 + self.cohesion / 125 + self.lead_bonus
        g = self.general
        if g:
            g_step = apt_step(g.row, self.row, self.lane)
            if g_step > step:   # 장군 적성이 높으면 한 단계. 병종이 부자연인 칸은 어색까지
                step = min(step + 1, 1) if step == 0 else min(step + 1, 3)
        apt = APT[APT_STEPS[step]]
        for s in STATS:
            base = self.ability if s in mains else self.ability * 0.6
            if g:
                base = base * GEN_UNIT_W + g.stat(s) * GEN_W
            self.eff[s] = base * apt * coh
        # 결투는 장군이 직접 한다: 장군 능력 × 장군의 그 칸 적성 × 부대 연대 계수
        if g:
            g_apt = APT[APT_STEPS[apt_step(g.row, self.row, self.lane)]]
            self.duel_eff = {s: g.stat(s) * g_apt * coh for s in STATS}
        else:
            self.duel_eff = self.eff
        self.max_hp = self.hp = self.eff["체력"] * HP_PER_VIT
        self.morale = 70 + self.cohesion * 0.3 + self.rank_bonus
        return self


def apt_step(nat_row, row, lane):
    """적성 단계 0~3 (부자연, 어색, 능숙, 자연)."""
    if nat_row == "측면":
        if row == "M":
            return 0
        return 3 if lane in HYBRID_LANES else 1
    return (3, 1, 0)[abs(ROWS.index(row) - ROWS.index(nat_row))]


@dataclass
class General:
    ability: float
    row: str = ""          # 자연 적성 열. 비우면 배속 부대의 병종 열
    lead: float | None = None   # 통솔. 비우면 능력과 같다
    mains: tuple = ()
    adapting: bool = False

    def stat(self, s):
        return self.ability if s in self.mains else self.ability * 0.6


def army(cells, ability, cohesion, rank_bonus=0.0, troops=None, generals=None, attach_penalty=False):
    """generals: {"F3": 90} 또는 {"F3": General(90, "B")}. attach_penalty면 그 부대 연대 -12."""
    generals = generals or {}
    out = []
    for i, c in enumerate(cells.split() if isinstance(cells, str) else cells):
        a = ability[i] if isinstance(ability, list) else ability
        h = cohesion[i] if isinstance(cohesion, list) else cohesion
        cell, _, troop = c.partition(":")   # "F1:경기병"처럼 병종 지정, 없으면 열 기본 병종
        t = troops[i] if troops else (troop or ROW_TROOP[cell[0]])
        u = Unit(cell, t, a, h, rank_bonus)
        g = generals.get(cell)
        if g is not None:
            g = g if isinstance(g, General) else General(g)
            nat = TROOPS[t][0]
            row = g.row or (nat if nat != "측면" else cell[0])
            g = General(g.ability, row, g.lead if g.lead is not None else g.ability,
                        TROOPS[ROW_TROOP[row]][1] if row in ROWS else TROOPS[t][1])
            u.general = g
            if attach_penalty:
                # 배속 직후: 연대 -12, 그리고 적응이 끝날 때까지 통솔 보정이 없다
                u.cohesion = max(0, u.cohesion + ATTACH_COH)
                u.general.adapting = True
        out.append(u)
    # 통솔: 같은 레인과 인접 레인 부대에, 가장 큰 보정 하나
    for u in out:
        leads = [x.general.lead for x in out
                 if x.general and not x.general.adapting and abs(x.lane - u.lane) <= 1]
        u.lead_bonus = max(leads) * LEAD_K if leads else 0.0
    return [u.build() for u in out]


# ---------------------------------------------------------------- 결투 (13.2)
def duel(a: Unit, b: Unit, rng):
    atk_s, def_s = DUEL_STATS[a.row]
    ha = hb = 100.0
    for _ in range(3):
        da = DUEL_K * (a.duel_eff[atk_s] / b.duel_eff[def_s]) ** DUEL_EXP * rng.uniform(0.9, 1.1)
        db = DUEL_K * (b.duel_eff[atk_s] / a.duel_eff[def_s]) ** DUEL_EXP * rng.uniform(0.9, 1.1)
        hb -= da
        ha -= db
        if ha <= 0 or hb <= 0:
            break
    ha, hb = max(ha, 0), max(hb, 0)
    if abs(ha - hb) < DUEL_DRAW_GAP:
        for u in (a, b):
            u.hp -= u.max_hp * DUEL_DRAW_HP
        return 0
    win, lose, hw = (a, b, ha) if ha > hb else (b, a, hb)
    win.initiative = True
    lose.hp -= lose.max_hp * DUEL_LOSS_HP
    if hw >= DUEL_ROUT:
        lose.stunned = True
    return 1 if win is a else -1


# ---------------------------------------------------------------- 본전투 (13.3)
def at(side, lane, row):
    for u in side:
        if u.alive and u.lane == lane and u.row == row:
            return u
    return None


def cover(side, target):
    """연대 커버 경감율: 대상의 인접 레인 아군 연대 평균 / 250, 상한 0.5 (7장)."""
    nb = [u.cohesion for u in side if u.alive and u is not target and abs(u.lane - target.lane) == 1]
    if not nb:
        return 0.0
    return min(0.5, sum(nb) / len(nb) / 250)


def dmg(att, att_stat, target, def_mult=1.0, rng=None):
    A = att.eff[att_stat]
    D = target.eff["방어"] * def_mult
    d = DMG_K * A * A / (A + D)
    if rng and att_stat == "공격" and rng.random() < att.eff["치명"] / CRIT_DIV:
        d *= CRIT_MULT
    return d * (rng.uniform(1 - HIT_SPREAD, 1 + HIT_SPREAD) if rng else 1.0)


def shoot(u, own, enemy, hits, rng, eff_mult=1.0):
    for row in ROWS:
        t = at(enemy, u.lane, row)
        if t:
            mult = eff_mult
            if not at(own, u.lane, "F") and at(enemy, u.lane, "F"):
                mult *= HARASS_EFF
            if u.initiative:
                mult *= 1 + INIT_BONUS
            hits.append((t, dmg(u, "공격", t, rng=rng) * mult, False))
            return
    for dl in (-1, 1):  # 우회
        for row in ROWS:
            t = at(enemy, u.lane + dl, row)
            if t:
                bp = MOBILE_BYPASS_EFF if u.lane in HYBRID_LANES else BYPASS_EFF
                hits.append((t, dmg(u, "공격", t, rng=rng) * eff_mult * bp, True))
                return


def apply(hits, sides, taken):
    for t, d, bypass in hits:
        if bypass:
            d *= 1 - cover(sides[id(t)], t)
        t.hp -= d
        taken[id(t)] = taken.get(id(t), 0) + d


def battle(A, B, rng, verbose=False):
    if COND_SD:
        for u in A + B:
            c = min(1.3, max(0.7, rng.gauss(1, COND_SD)))
            u.eff = {k: v * c for k, v in u.eff.items()}
            u.duel_eff = {k: v * c for k, v in u.duel_eff.items()}
    sides = {}
    for u in A:
        sides[id(u)] = A
    for u in B:
        sides[id(u)] = B
    # 겹침 결투
    duels = 0
    for a in A:
        for b in B:
            if a.cell == b.cell:
                duels += duel(a, b, rng)
    for rnd in range(1, MAX_ROUNDS + 1):
        taken = {}
        # 1. 주도권 사격
        hits = []
        for own, en in ((A, B), (B, A)):
            for u in own:
                if u.alive and u.row == "B" and not u.stunned and at(own, u.lane, "B") and any(
                        x.initiative and x.alive and x.lane == u.lane for x in own):
                    shoot(u, own, en, hits, rng)
        apply(hits, sides, taken)
        # 2. 후열 사격
        hits = []
        for own, en in ((A, B), (B, A)):
            for u in own:
                if u.alive and u.hp > 0 and u.row == "B" and not u.stunned:
                    shoot(u, own, en, hits, rng)
        apply(hits, sides, taken)
        # 3. 전열 충돌
        hits = []
        for own, en in ((A, B), (B, A)):
            for u in own:
                if not (u.alive and u.hp > 0 and u.row == "F" and not u.stunned):
                    continue
                mult = 1 + INIT_BONUS if u.initiative else 1.0
                lanes = [u.lane]
                if u.lane in HYBRID_LANES and not any(at(en, u.lane, r) for r in ROWS):
                    # 돌격 탱커: 자기 레인이 비면 중앙 쪽 인접 레인의 중열, 후열을 찌른다
                    lanes = [u.lane + (1 if u.lane < 4 else -1)]
                for lane in lanes:
                    rows = (("F", 1.0), ("M", 1.0), ("B", BACK_MELEE_DEF)) if lane == u.lane else (("M", 1.0), ("B", BACK_MELEE_DEF))
                    for row, dm in rows:
                        t = at(en, lane, row)
                        if t:
                            hits.append((t, dmg(u, "위협", t, dm, rng) * mult, False))
                            break
        apply(hits, sides, taken)
        # 4. 중열 행동
        hits, heals = [], []
        for own, en in ((A, B), (B, A)):
            for u in own:
                if not (u.alive and u.hp > 0 and u.row == "M" and not u.stunned):
                    continue
                front = at(own, u.lane, "F")
                pure = 3 <= u.lane <= 5
                if pure or (front and front.hp < front.max_hp * 0.5):
                    # Q-001 B: 체력 0 이하인 부대는 치유 대상이 아니다 (13.3)
                    if front and 0 < front.hp < front.max_hp:
                        tgt = front
                    else:
                        cand = [x for x in own if x.alive and x.hp > 0 and abs(x.lane - u.lane) == 1]
                        tgt = min(cand, key=lambda x: x.hp / x.max_hp, default=None)
                    if tgt:
                        heals.append((tgt, u.eff["지원"] * HEAL_K))
                else:
                    for row in ROWS:
                        t = at(en, u.lane, row)
                        if t:
                            hits.append((t, dmg(u, "정신", t, rng=rng) * 0.5, False))
                            break
        apply(hits, sides, taken)
        for t, h in heals:
            if t.hp > 0:   # 같은 단계의 중열 공격으로 0 이하가 되었으면 치유하지 않는다
                t.hp = min(t.max_hp, t.hp + h)
        # 6. 사기
        for own in (A, B):
            out_lanes, gen_lanes = [], []
            for u in own:
                if not u.alive:
                    continue
                loss = taken.get(id(u), 0) / u.max_hp * MORALE_K * max(0.2, 1 - u.eff["정신"] / 300)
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
                        u.morale -= GEN_FALL_MORALE
            for u in own:
                if u.alive and u.morale <= 0:
                    u.alive = False
            for u in own:
                u.stunned = False
        a_alive = [u for u in A if u.alive]
        b_alive = [u for u in B if u.alive]
        if verbose:
            print(f"  R{rnd}: A {len(a_alive)}  B {len(b_alive)}")
        if len(a_alive) <= 4 or len(b_alive) <= 4:
            if len(a_alive) == len(b_alive):
                break
            return (1 if len(a_alive) > len(b_alive) else -1), rnd, duels
    a_l = sum(1 for l in LANES if at(A, l, "F"))
    b_l = sum(1 for l in LANES if at(B, l, "F"))
    if a_l != b_l:
        return (1 if a_l > b_l else -1), MAX_ROUNDS, duels
    a_hp = sum(max(u.hp, 0) for u in A if u.alive)
    b_hp = sum(max(u.hp, 0) for u in B if u.alive)
    return (1 if a_hp >= b_hp else -1), MAX_ROUNDS, duels


def winrate(make_a, make_b, n, seed=1):
    rng = random.Random(seed)
    w = rounds = 0
    for _ in range(n):
        r, rd, _ = battle(make_a(), make_b(), rng)
        w += r > 0
        rounds += rd
    return w / n, rounds / n


# ---------------------------------------------------------------- 검증
def check_1_2(n):
    print("[원칙 1, 2] 같은 병종 구성, 전술 3×3 조합, 각 조합", n, "전")
    print(f"{'A 전술':<6}{'B 전술':<6}{'70/100 vs 100/15':>18}{'100/80 vs 70/100':>18}{'평균 라운드':>10}")
    tot1 = tot2 = 0
    worst1 = worst2 = 1.0
    for ta, ca in TACTICS.items():
        for tb, cb in TACTICS.items():
            w1, r1 = winrate(lambda: army(ca, 70, 100), lambda: army(cb, 100, 15), n)
            w2, _ = winrate(lambda: army(ca, 100, 80), lambda: army(cb, 70, 100), n)
            tot1 += w1
            tot2 += w2
            worst1, worst2 = min(worst1, w1), min(worst2, w2)
            print(f"{ta:<6}{tb:<6}{w1:>18.0%}{w2:>18.0%}{r1:>10.1f}")
    print(f"평균 승률  원칙1 {tot1 / 9:.0%} (최저 {worst1:.0%})   원칙2 {tot2 / 9:.0%} (최저 {worst2:.0%})")
    return tot1 / 9, worst1, tot2 / 9, worst2


def variants():
    """플레이어가 고를 수 있는 배치 후보: 기본 전술과, 한 열을 한 레인 민 변형."""
    out = {}
    for name, cells in TACTICS.items():
        cs = cells.split()
        out[name] = cs
        for row in ROWS:
            for d in (-1, 1):
                moved = [c if c[0] != row else f"{row}{int(c[1]) + d}{c[2:]}" for c in cs]
                if all(1 <= int(c[1]) <= 7 for c in moved) and len({c[:2] for c in moved}) == 11:
                    out[f"{name}/{row}{'+' if d > 0 else '-'}"] = moved
    return out


def enemy_sample(rng):
    name = rng.choice(list(TACTICS))
    cells = TACTICS[name].split()
    # 같은 열 안에서 1~2칸을 빈 칸으로 옮긴다: 리포트 없이는 정확한 칸을 모른다
    for _ in range(rng.randint(1, 2)):
        i = rng.randrange(11)
        row = cells[i][0]
        used = {c[:2] for c in cells}
        free = [f"{row}{l}" for l in LANES if f"{row}{l}" not in used]
        if free:
            cells[i] = rng.choice(free) + cells[i][2:]
    abil = [rng.uniform(55, 85) for _ in cells]
    coh = [rng.uniform(20, 80) for _ in cells]
    return cells, abil, coh


def check_3(n_enemy, n_eval):
    print(f"\n[원칙 3] 정보 등급 3 유무. 적 {n_enemy}개 표본 (능력 55~85, 연대 20~80 무작위)")
    print("  아군: 능력 70, 연대 50 고정. 후보 배치", len(variants()), "개")
    rng = random.Random(7)
    cands = variants()
    enemies = [enemy_sample(rng) for _ in range(n_enemy)]
    me = lambda cells: army(cells, 70, 50)

    def wr(cells, e, n, seed):
        return winrate(lambda: me(cells), lambda: army(*e), n, seed)[0]

    # 블라인드: 사전 분포 전체에 평균적으로 가장 좋은 후보 하나 (별도 표본으로 선정)
    prior = [enemy_sample(random.Random(1000 + i)) for i in range(40)]
    blind_score = {k: sum(wr(c, e, 4, 11) for e in prior) for k, c in cands.items()}
    blind_key = max(blind_score, key=blind_score.get)
    # 무작정 겹침: 적이 가장 흔히 쓰는 기본 전술을 그대로 덮어 모든 칸을 겹친다
    res = {"고정 방벽": [], f"블라인드 최선({blind_key})": [], "무작정 겹침": [], "정보 3 최선": []}
    for i, e in enumerate(enemies):
        res["고정 방벽"].append(wr(cands["방벽"], e, n_eval, 3))
        res[f"블라인드 최선({blind_key})"].append(wr(cands[blind_key], e, n_eval, 3))
        guess = random.Random(i).choice(list(TACTICS))
        res["무작정 겹침"].append(wr(cands[guess], e, n_eval, 3))
        # 정보 3: 적 배치와 연대 구간(±10)은 보이고, 정확한 능력은 모른다(70 가정)
        est = (e[0], 70, [round(c / 20) * 20 for c in e[2]])
        best = max(cands, key=lambda k: wr(cands[k], est, 10, 5))
        res["정보 3 최선"].append(wr(cands[best], e, n_eval, 3))
    for k, v in res.items():
        mean = sum(v) / len(v)
        print(f"  {k:<24} 평균 승률 {mean:5.0%}")
    # 승부가 갈리는 상대만: 고정 배치 승률 10~90%
    base = res["고정 방벽"]
    idx = [i for i, x in enumerate(base) if 0.1 <= x <= 0.9]
    print(f"\n  접전 상대 {len(idx)}개에서 고정 방벽 대비 승률 변화 (+5%p 이상 오름 / -5%p 이상 내림 / 평균)")
    for k, v in res.items():
        if k == "고정 방벽" or not idx:
            continue
        d = [v[i] - base[i] for i in idx]
        up = sum(x >= 0.05 for x in d) / len(d)
        dn = sum(x <= -0.05 for x in d) / len(d)
        print(f"  {k:<24} 오름 {up:4.0%}  내림 {dn:4.0%}  평균 {sum(d) / len(d):+5.0%}")
    return res


SLOTS = (("잔불", 2), ("흉마귀", 3), ("악마", 5), ("상급 악마", 7), ("대악마", 9), ("마왕", 11))


def gen_cells(cells, k):
    """장군을 붙일 칸 k개: 전열 중앙부터, 그다음 중열, 후열."""
    cs = [c.partition(":")[0] for c in cells.split()]
    return sorted(cs, key=lambda c: (ROWS.index(c[0]), abs(int(c[1]) - 4)))[:k]


def both_sides(make_a, make_b, n):
    x = winrate(make_a, make_b, n, 1)[0]
    y = 1 - winrate(make_b, make_a, n, 2)[0]
    return (x + y) / 2


def check_generals(n, cond_sd=0.12):
    """장군 효과는 작은 우위라, 기본 시뮬레이터(컨디션 변동 없음)에서는 전부 100%로 굳는다.
    그래서 이 검증만 전투 컨디션 변동(COND_SD)을 켜고 잰다."""
    global COND_SD
    saved, COND_SD = COND_SD, cond_sd
    try:
        _check_generals(n)
    finally:
        COND_SD = saved


def _check_generals(n):
    print(f"\n[장군 배속] 같은 전술끼리, 진영을 바꿔 평균. 세 전술 평균. 전투 컨디션 변동 {COND_SD}")
    T = TACTICS

    def avg(fa, fb):
        return sum(both_sides(lambda: fa(c), lambda: fb(c), n) for c in T.values()) / len(T)

    print("  1) 등급별 장군 수: 능력 70 연대 60 군대에 능력 85 장군 k명, 적응 완료(배속 하락 없음) vs 장군 없음")
    for rank, k in SLOTS:
        w = avg(lambda c: army(c, 70, 60, generals={x: 85 for x in gen_cells(c, k)}), lambda c: army(c, 70, 60))
        print(f"     {rank:<6} 장군 {k:>2}명  승률 {w:4.0%}")
    print("  2) 같은 장군 수(5)끼리, 장군 능력 차: 아군 장군 능력 X vs 적 장군 능력 70")
    for ga in (70, 85, 100):
        w = avg(lambda c: army(c, 70, 60, generals={x: ga for x in gen_cells(c, 5)}),
                lambda c: army(c, 70, 60, generals={x: 70 for x in gen_cells(c, 5)}))
        print(f"     장군 능력 {ga:>3}  승률 {w:4.0%}")
    print("  3) 공백 시즌: 연대 70 고참 군대에 능력 90 자식 장군 k명을 새로 넣은 직후(연대 -12) vs 넣기 전")
    for k in (1, 3, 5):
        w0 = avg(lambda c: army(c, 70, 70, generals={x: 90 for x in gen_cells(c, k)}, attach_penalty=True),
                 lambda c: army(c, 70, 70))
        w1 = avg(lambda c: army(c, 70, 70, generals={x: 90 for x in gen_cells(c, k)}),
                 lambda c: army(c, 70, 70))
        print(f"     장군 {k}명  배속 직후 {w0:4.0%}   12주 적응 후 {w1:4.0%}")
    print("  4) 원칙 1 + 장군: 고참(능력 70 연대 100) vs 신병(능력 100 연대 15), 양쪽 모두 같은 장군 5명")
    for ga in (70, 100):
        w = avg(lambda c: army(c, 70, 100, generals={x: ga for x in gen_cells(c, 5)}),
                lambda c: army(c, 100, 15, generals={x: ga for x in gen_cells(c, 5)}))
        print(f"     장군 능력 {ga:>3}  고참 승률 {w:4.0%}")
    print("  5) 장군이 연대를 대신하는가: 고참(능력 70 연대 100, 장군 없음) vs 신병(능력 70 연대 15) + 능력 100 장군 k명")
    for k in (3, 5, 11):
        w = avg(lambda c: army(c, 70, 100),
                lambda c: army(c, 70, 15, generals={x: 100 for x in gen_cells(c, k)}))
        print(f"     신병 장군 {k:>2}명  고참 승률 {w:4.0%}")


def check_matrix(n):
    """같은 능력·연대에서 기본 전술 상성. 진영을 바꿔 두 번 재고 평균한다."""
    print("\n[전술 상성] 행이 아군. 능력/연대 조건별")
    for ab, co in ((70, 50), (55, 20), (85, 85)):
        print(f"  능력 {ab}, 연대 {co}")
        for a in TACTICS:
            row = []
            for b in TACTICS:
                x = winrate(lambda: army(TACTICS[a], ab, co), lambda: army(TACTICS[b], ab, co), n, 1)[0]
                y = 1 - winrate(lambda: army(TACTICS[b], ab, co), lambda: army(TACTICS[a], ab, co), n, 2)[0]
                row.append(f"{b} {(x + y) / 2:4.0%}")
            print(f"    {a}:  " + "   ".join(row))


if __name__ == "__main__":
    ap = argparse.ArgumentParser()
    ap.add_argument("--n", type=int, default=400)
    ap.add_argument("--enemies", type=int, default=60)
    args = ap.parse_args()
    check_1_2(args.n)
    check_matrix(max(40, args.n // 3))
    check_generals(max(40, args.n // 3))
    check_3(args.enemies, max(20, args.n // 10))
