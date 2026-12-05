# 작업 지시서: 초상 작업 인계 (Cursor → GPT)

> 대상: GPT(Codex처럼 저장소를 읽고 쓰며 이미지를 만들 수 있는 에이전트). 그림 작업만 한다. `src/`와 `sim/`은 건드리지 않는다(코드는 Claude가 맡는다).
> 먼저 읽을 것: [AGENTS.md](../AGENTS.md), [초상 제작 지침](style/초상-지침.md) 3·4·5·6·7·8절, [A3 작업 지시서](작업지시서-초상-A3-전체.md)의 「공통 규칙」과 「A3 검토 결과」 전체.
> 작업 폴더: `D:\Dev\DevilManager`(지금 `art-a3e-generals` 브랜치). 2026-12-06 작성.

---

## 1. 지금 상태

Cursor가 A3 426장을 그렸고, Claude의 검토(A3 지시서 끝 「A3 검토 결과」)에 따라 다시 그리는 중에 사용량이 끝났다.

| 묶음 | PR | 상태 | GPT가 할 일 |
| --- | --- | --- | --- |
| A3-a~d | #29, #32, #33, #35 | main에 병합됨 | 없음 |
| A3-e 사람 장군 | #36 | **다시 그리기 50장 완료, 커밋 전.** `general.0091`~`0140`과 축 표·축소판·기록이 스테이징되어 있다 | 2절 E |
| A3-f 왕자 | #38 | 다시 그리기 전. 계획만 있다: `docs/style/portrait-ref/a3f-redo-manifest.json`(추적 안 됨) | 2절 F |
| A3-g 용사 | #39 | 다시 그리기 전. 계획만 있다: `docs/style/portrait-ref/a3g-redo-manifest.json`(추적 안 됨) | 2절 G |

---

## 2. 할 일 (이 순서대로)

### 0. 화풍 시험 (그림을 그리기 전에 반드시)

지금까지의 494장은 모두 Cursor 내장 생성(Google Nano Banana Pro)으로 그렸다. 생성 도구가 바뀌면 화풍이 달라질 수 있다. 지침 11.3절은 **한 문화 안에서 화풍을 섞지 않는다**고 정했다. 그래서 F와 G를 그리기 전에 아래를 먼저 한다.

1. 지침 2절의 다섯 항목(상업적 이용, 수위, 화풍 고정 수단, 해상도와 비율, 표기 의무)을 지금 쓰는 이미지 도구로 확인하고 `docs/style/초상-기록.md`에 새 절 「도구 교체: GPT」로 적는다. 도구 이름과 버전은 정확히 적는다.
2. 시험으로 3장만 뽑는다. 모두 3절의 지시문 틀과 참조 이미지를 쓴다.
   - 왕자 `0011`(기사, `ref-5-general-m.png` 참조)
   - 용사 `0014`(파티 C 마도사, `ref-4-general-f.png` 참조)
   - 왕자 `0103`(산악, `ref-5-general-m.png` 참조)
3. 시험 3장을 각각 **같은 문화(파티) 줄의 기존 그림 5장**과 함께 한 장짜리 축소판 시트로 만든다(4절 스크립트). `out/style-test-*.png`로 저장한다.
4. 선 굵기, 셀 채색 단계, 조명 방향, 바탕 색, 얼굴 그리는 방식이 기존 그림과 섞여도 티가 나지 않는지 본다.
   - **티가 나면 여기서 멈춘다.** F와 G를 그리지 않는다. 시트를 사람에게 보여 주고 「도구 교체로 화풍이 달라짐」이라고 보고한다. 지시문을 바꿔 맞춰 보는 것은 세 번까지만 한다.
   - 티가 나지 않으면 시트를 `docs/style/portrait-ref/screenshots/gpt-style-test.png`로 남기고 계속한다.

### E. A3-e 마무리 (`art-a3e-generals`)

그림은 이미 다 그려져 있다. 커밋하고 올리기만 한다.

1. `git status`로 스테이징된 것을 확인한다. `general.0091`~`0140`의 webp·json 100개, `a3e-redo-manifest.json`, 축소판 5장, `초상-기록.md`가 있어야 한다. **F·G의 manifest 두 파일은 이 커밋에 넣지 않는다.**
2. 축소판 5장(`a3e-redo-sheet-*.png`)을 열어 같은 사람으로 보이는 쌍이 없는지 본다. 있으면 그 번호를 적어 둔다(다시 그리지는 말고 PR에 적는다. 다시 그리면 화풍이 섞인다).
3. `pnpm exec prettier --write art docs/style` 후 `pnpm lint`를 통과시키고 커밋한다.
   - 커밋 메시지: `A3-e: 검토 반영으로 사람 장군 50장을 다시 그린다.`
4. `git merge origin/main`으로 main(A3-a~d가 병합된 상태)을 올린다. 충돌이 나면 멈추고 보고한다.
5. `git push origin art-a3e-generals`. PR #36 설명에 「A3 검토 결과 반영」 체크리스트와 축소판을 붙인다.

### F. A3-f 왕자 (`art-a3f-prince`)

1. `git switch art-a3f-prince` 후 `git merge art-a3e-generals`.
2. `a3f-redo-manifest.json`의 `redraw` 13장을 다시 그린다: 기사 `0011`, `0012`, 산악 `0103`~`0106`, `0108`~`0110`, `0112`, `0115`, `0116`, `0118`.
   - 산악은 회색·무쇠·짙은 녹색, 두꺼운 양모 망토, 쇠띠 두른 가죽, 곰 털 망토, **조각한 뼈 장식**이다. 기마의 갈색 가죽·청동·붉은 끈이 보이면 다시 뽑는다.
   - 얼굴 축은 manifest대로 쓰되, 이 묶음의 다른 107장과 겹치지 않는지 먼저 확인한다(`axes.face` 문자열 비교).
3. 표정 태그를 고친다. 120장 모두 `loyal`, `ambitious`, `defiant`, `tired`, `cold` 중 하나이고 **각 24장**이어야 한다.
   - 다시 그리지 않는 107장은 `retag_policy`대로 태그만 고친다(`regal`→`loyal` 또는 `ambitious`, `wary`→`cold`, `smile`·`proud`→`ambitious`).
   - **태그는 그림의 표정과 맞아야 한다.** 그림을 보고 고른다. 24장씩 맞추려고 맞지 않는 태그를 붙이지 않는다. 태그만으로 24장이 안 맞는 표정은 다시 그리는 13장의 표정으로 채운다. 그래도 모자라면 모자란 수를 PR에 적는다.
4. 문화마다 축소판 시트를 만들어 같은 사람으로 보이는 쌍이 없는지 본다. 있으면 다시 그린다.
5. 기록, prettier, lint, 커밋(`A3-f: 검토 반영으로 왕자 13장을 다시 그리고 표정 태그를 고친다.`), 푸시. PR #38에 체크리스트, 표정별 수, 축소판을 붙인다.

### G. A3-g 용사 (`art-a3g-heroes`)

1. `git switch art-a3g-heroes` 후 `git merge art-a3f-prince`.
2. `a3g-redo-manifest.json`대로 파티 C `hero.0013`~`0018`을 새 얼굴로 다시 그린다.
   - 파티 A(`0001`~`0006`), B(`0007`~`0012`)의 12명과 모두 다른 사람이어야 한다.
   - 직업(기사·마도사·궁수·사제·검사·순찰자), 남 3·여 3, 백금과 녹색 파티 장식, **밝은 청백 바탕(#d8e4f0)**은 지금대로 둔다.
3. 18장을 한 시트로 만들어 확인한다.
4. 기록, prettier, lint, 커밋(`A3-g: 검토 반영으로 용사 파티 C 6장을 다시 그린다.`), 푸시. PR #39에 시트를 붙인다.

### H. (선택) 남은 작은 문제

사람이 하라고 할 때만 한다. 이미 main에 병합된 그림이므로 main에서 `art-a3-touchup` 브랜치를 따서 새 PR로 낸다.

- 공주 `0017`, `0099`, `0101`, `0102`: 남색 견장 재킷이 남아 있다. 각자 문화 복식(기사 / 상업)으로 다시 그린다.
- 악마 군주 바람갈기 여자 `0030`, `0033`, `0035`: 녹색 머리와 털 깃이라 서로 닮았다. 둘을 머리색과 얼굴형이 다르게 다시 그린다.

---

## 3. 그림 한 장을 만드는 법

### 지시문 틀

기존 JSON의 `source.prompt`가 실제로 쓴 지시문이다. 같은 묶음의 기존 JSON 하나를 열어 그대로 본뜬다. 순서는 아래와 같다.

```text
[지침 4절 공통 앞부분]
match only the art style of the reference (line weight, cel shading, lighting); the character must be a completely different person with a different face,
no soft airbrush gradients, no photorealism, no text, no watermark, no signature, no frame,
clearly adult face and body proportions not youthful not teen,
opaque clothing not sheer, no nudity, no nipples,
[범주 문장(지침 5절)], FACE FIRST UNIQUE GEOMETRY: {face}, {skin} skin, {hair} hair, {eyes} eyes, {body} build,
[문화 복식 문장(지침 6절)], {ornament}, {expression} expression
```

- 참조 이미지는 `docs/style/portrait-ref/ref-*.png`에서 A3 지시서 공통 규칙 2번 표대로 **한 장** 붙인다.
- 용사는 바탕 줄을 `cool pale blue-white background (#d8e4f0) lighter than kingdom portraits, flat no pattern`으로 바꾼다.
- 특정 작품, 회사, 작가 이름을 넣지 않는다. 필터를 피하려고 지시문을 비틀지 않는다.

### 크기와 형식

- 세로 그림으로 뽑는다. 3:4가 안 되면 가장 가까운 세로 비율(예: 1024×1536)로 뽑는다.
- 기존 그림과 같게 **864×1152, WebP 품질 95**로 맞춘다. 아래 명령은 3:4로 자르고(위쪽을 더 남긴다) 줄여 저장한다. 생성 원본은 `out/`(커밋하지 않음)에 둔다.

```bash
python -I -c "import sys; from PIL import Image; im=Image.open(sys.argv[1]).convert('RGB'); w,h=im.size; tw,th=(w,w*4//3) if h*3>=w*4 else (h*3//4,h); x=(w-tw)//2; y=(h-th)//4; im.crop((x,y,x+tw,y+th)).resize((864,1152),Image.LANCZOS).save(sys.argv[2],'WEBP',quality=95,method=6)" out/x.png art/portraits/prince/portrait.prince.0011.webp
```

### 태그 JSON

- 같은 이름의 JSON을 기존 형식 그대로 고친다(`axes`, `rating`, `source` 포함). 값의 목록은 지침 7절 표를 따른다.
- `rating`: 지침 8절 검수를 한 장씩 하고 `checkedBy: "gpt"`, 날짜, `pass`, `adult`, `under19Fail`, `notes`(다시 그린 이유)를 적는다.
- `source`: `tool`과 `version`에 실제 도구를 적는다(Cursor 값을 그대로 두지 않는다). `prompt`, `referenceImage`, `date`, `pixels: [864, 1152]`, `format: "webp q95"`.

---

## 4. 축소판 시트 스크립트

문화(파티)마다 한 장으로 늘어놓아 같은 얼굴을 찾는 데 쓴다. 스크립트는 `out/`에 두고 커밋하지 않는다.

```python
# out/sheet.py   사용: python -I out/sheet.py out/sheet-mountain.png art/portraits/prince/portrait.prince.0103.webp ...
import sys
from PIL import Image, ImageDraw
out, files = sys.argv[1], sys.argv[2:]
W, H, COLS = 216, 288, 9
rows = (len(files) + COLS - 1) // COLS
sheet = Image.new("RGB", (W * COLS, (H + 18) * rows), (20, 18, 30))
d = ImageDraw.Draw(sheet)
for i, f in enumerate(files):
    x, y = (i % COLS) * W, (i // COLS) * (H + 18)
    sheet.paste(Image.open(f).convert("RGB").resize((W, H)), (x, y))
    d.text((x + 4, y + H + 3), f.split(".")[-2], fill=(230, 210, 150))
sheet.save(out)
```

---

## 5. 지킬 것

- **얼굴 축 문자열은 한 묶음 안에서 한 번만 쓴다.** 같은 문화 안에서는 머리색·머리 모양 조합도 겹치지 않게 한다.
- 여자는 날씬하거나 탄탄한 체형만 그린다. 털 장식은 기마와 산악만 쓴다.
- 번호는 영구하다. 다른 번호로 옮기거나 비우지 않는다.
- main에 직접 커밋하지 않는다. PR을 병합하지 않는다. 병합은 Claude가 검토한 뒤 사람이 승인한다.
- 커밋 전에 `pnpm exec prettier --write art docs/style`와 `pnpm lint`를 돌린다.
- 다시 그린 번호와 이유를 묶음마다 `docs/style/초상-기록.md`에 적는다.

## 6. 멈출 때

아래 중 하나면 그때까지 한 것을 커밋하고 푸시한 뒤 멈추고, 어디까지 했는지 PR과 보고에 적는다.

- 0단계 화풍 시험에서 기존 그림과 티가 난다.
- 생성 사용량이 끝났거나 필터에 막힌다.
- 같은 문화의 다른 그림과 같은 사람으로 계속 나온다(같은 장을 세 번 다시 뽑아도).
- 병합 충돌이 난다.

## 7. 끝나면 보고할 것

- 묶음별로 다시 그린 번호, 커밋 해시, PR 번호
- 왕자 표정별 수(24장씩 맞았는지)
- 화풍 시험 결과와 시트 경로
- 다시 그리지 못했거나 의심스러운 번호
