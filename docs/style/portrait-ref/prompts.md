# 초상 지시문 모음

**A2부터 참조 규칙:** `anchor/princess-test.png`는 쓰지 않는다. 같은 범주의 `ref-*.png` 한 장을 붙이고, 모든 지시문에 「참조는 화풍에만」 문장을 넣는다. 자세한 표는 아래 A1-d 절.

---

# A1-b 화풍 기준 후보 지시문

모든 칸은 [앵커](anchor/princess-test.png)를 참조 이미지로 붙인다. 공통 앞부분은 지침 4절과 지시서 A1-b의 추가 문장을 합친 것이다. 특정 작품·작가·게임 이름은 넣지 않는다.

## 공통 앞부분 (A1-b)

```text
1990s Japanese RPG character portrait illustration, retro anime style,
cel shading with hard shadow edges, bold clean outlines, limited muted palette,
bust shot from chest up, slight three-quarter view, facing viewer,
dark solid indigo background, dramatic torchlight from one side, cool rim light,
mature adult character, detailed eyes, painted on cel, vintage game manual art,
same line weight, cel shading steps, and lighting direction as the reference image,
background near hex #1b1628 very dark indigo-violet, no pattern or texture on background,
no soft airbrush gradients, no photorealism, no text, no watermark, no signature, no frame,
clearly adult face and body proportions not youthful not teen,
opaque clothing not sheer, no nudity, no nipples
```

## 칸별 지시문 (A1-b)

각 칸은 「공통 앞부분 + 아래 문장」을 한 덩어리로 쓴다. 같은 칸에서 여러 장을 뽑을 때도 지시문은 바꾸지 않는다.

### princess-1 · 문화 기사 (knight)

```text
adult woman in her twenties, noble princess, black-long hair, amber eyes, fair skin,
elegant court dress, knightly heraldic surcoat white and blue with rose crest, circlet,
regal expression, low neckline only one allure cue
```

### princess-2 · 문화 마도 (arcane)

```text
adult woman in her twenties, noble princess, silver-mid hair, violet eyes, pale skin,
elegant court dress, arcane robes with embroidered sigils high collar gem circlet violet and black,
wary expression, off-shoulder only one allure cue
```

### general-1 · 남자 · 문화 산악 (mountain) · 40대

```text
adult man veteran commander, age 40s, ash-short hair, gray eyes, tan skin,
battle-worn heavy wool cloak iron-banded leather bear fur mantle carved bone ornaments,
helm none, scar across cheek, proud expression
```

### general-2 · 여자 · 문화 해상 (sea) · 30대

```text
adult woman veteran commander, age 30s, brown-braided hair, blue eyes, fair skin,
battle-worn naval officer coat sea-blue sash pearl and coral jewelry,
earrings, no scar, determined cold expression
```

### demon-1 · 혈족 그림자 (shadow) · 여자

```text
demon lord, adult woman early thirties, shadowy wisps around shoulders, pale blue-gray skin, hooded mantle, sly eyes,
imposing presence, dark regal armor and cloak in black-violet, thin black horns swept back,
folded bat wing tips behind shoulders, violet faintly glowing eyes, cold smile looking slightly down
```

### demon-2 · 혈족 철뿔 (ironhorn) · 남자

```text
demon lord, adult man early thirties, massive curved iron-colored horns, heavy plate pauldrons, stern jaw,
imposing presence, dark regal armor and cloak iron-gray and rusted gold, ash skin, ember eyes,
no wings, proud defiant expression
```

---

# A1-c 다양성 시트 지시문

참조는 [앵커](anchor/princess-test.png) 한 장만, **화풍에만** 쓴다. A1-b의 `same line weight ... as the reference image`는 쓰지 않는다. 한 인물 한 장.

## 공통 앞부분 (A1-c · 지침 4절 새 판)

```text
1990s Japanese RPG character portrait illustration, retro anime style,
cel shading with hard shadow edges, bold clean outlines, limited muted palette,
bust shot from chest up, slight three-quarter view, facing viewer,
very dark near-black indigo background (#1b1628), flat with no pattern,
dramatic torchlight from one side, cool rim light,
mature adult character, detailed eyes, painted on cel, vintage game manual art,
match only the art style of the reference (line weight, cel shading, lighting); the character must be a completely different person with a different face,
no soft airbrush gradients, no photorealism, no text, no watermark, no signature, no frame,
clearly adult face and body proportions not youthful not teen,
opaque clothing not sheer, no nudity, no nipples
```

## 다양성 축 표 (생성 전)

### 공주 12 (문화 7 · 기사·마도·기마·해상·상업은 둘씩)

| id | culture | face | skin | hair | body | mood | allure |
| --- | --- | --- | --- | --- | --- | --- | --- |
| princess-01 | knight | wide soft oval + beauty mark | fair freckled | jet-black long blunt bangs | slim | regal elegant | low neckline |
| princess-02 | knight | sharp angular | pale | auburn mid waves | athletic | cold | off-shoulder |
| princess-03 | arcane | heart-shaped | porcelain | silver long | slender | mysterious | slipping strap |
| princess-04 | arcane | round soft | light brown | violet-black braided | full-figured | sensual | low neckline |
| princess-05 | horse | diamond cheekbones | tan | dark-brown braided ornaments | lean athletic | lively | off-shoulder |
| princess-06 | horse | long oval | olive | copper-red long loose | soft curves | warm smile | slipping strap |
| princess-07 | sea | heart | sun-kissed | teal-blue mid windswept | hourglass | playful | low neckline |
| princess-08 | sea | elegant square | deep brown | black tight curls mid | full-figured | proud | off-shoulder |
| princess-09 | theocracy | soft oval mature | very pale | ash-blond long under veil | slender adult | melancholy serene | slipping strap |
| princess-10 | merchant | triangular soft | golden tan | black jeweled updo | plump busty | sensual confident | low neckline |
| princess-11 | mountain | strong jaw soft eyes | weathered fair | ash-brown mid practical | sturdy | grim quiet | off-shoulder |
| princess-12 | merchant | narrow fox-like | dark brown | emerald-green mid | slim | cunning smile | slipping strap |

### 젊은 여성 악마 8 (혈족 4 × 둘)

| id | bloodline | face | skin | hair | body | demon traits | mood |
| --- | --- | --- | --- | --- | --- | --- | --- |
| demon-f-01 | ember | soft beauty | crimson | ash-gray long | curvaceous | small forward horns, collarbone ember cracks, no wings | sensual |
| demon-f-02 | ember | sharp beauty | charcoal ash | flame-orange short | athletic | tall spiral horns, small bat wings | cold |
| demon-f-03 | ironhorn | elegant oval | ash gray | black sleek long | statuesque | thick curved iron horns, no wings | proud |
| demon-f-04 | ironhorn | heart beauty | deep ebony | silver braided | full | stubby twin iron horns, heavy pauldrons, no wings | defiant |
| demon-f-05 | shadow | fox-like sly | pale blue-gray | black mid under hood | slim | thin swept horns, bat wing tips, wisps | sly |
| demon-f-06 | shadow | wide round freckled | pale lavender | white short pixie | soft curves | no horns, huge membrane wings, neck markings | melancholy |
| demon-f-07 | windmane | angular beauty | olive teal undertone | wild teal-green mane | lean | feathered small horns, feathered collar | lively keen |
| demon-f-08 | windmane | soft oval | porcelain green tint | white-blond windswept | slender tall | thin antler horns, small feathered wings, tail tip | serene |

### 남자 10 (사람 장군 6 + 남자 악마 4)

| id | kind | culture/blood | face | skin | hair | body | notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| general-m-01 | human 20s handsome | knight | chiseled handsome | fair | blond short | athletic | no scar, proud |
| general-m-02 | human 30s plain | sea | plain average | fair | brown mid | average | tired, no scar |
| general-m-03 | human 40s veteran | mountain | weathered rugged | tan | gray short | solid | cheek scar |
| general-m-04 | human huge | horse | broad flat | tan | black short beard | massive thick neck | stern |
| general-m-05 | human bald | theocracy | stern bald | pale | bald shaved | lean wiry | forehead scar, cold |
| general-m-06 | human dark-skinned | merchant | strong handsome | deep brown | black short braids | muscular | gold earrings |
| demon-m-01 | demon near-human | ember | handsome | ash | ash-gray mid | lean | small horns, ember eyes |
| demon-m-02 | demon near-human | shadow | sly angular | pale | black mid | slim | thin horns, hood |
| demon-m-03 | demon far | ironhorn | armored beetle-like face plates | iron-gray | none under helm-horns | bulky | massive horns, insectoid jaw hint |
| demon-m-04 | demon far | windmane | hawk-beast hybrid | feathered tan | feathered mane | lean | beak-like nose, keen eyes |

### 여성 장군 4

| id | culture | face | skin | hair | body | notes |
| --- | --- | --- | --- | --- | --- | --- |
| general-f-01 | knight | attractive strong | fair | short black pixie | athletic toned | cheek scar, cold |
| general-f-02 | sea | handsome beauty | sun-tanned | brown mid tied back | sturdy broad shoulders | no scar, determined |
| general-f-03 | horse | weathered beauty | tan | short copper undercut | muscular compact | jaw scar, proud |
| general-f-04 | arcane | sharp beauty | pale | silver short bob | lean | no scar, wary |

## 인물별 지시문 (공통 앞부분 + 아래)

### princess-01
```text
adult woman in her late twenties clearly mature face, beautiful noble princess, wide soft oval face with beauty mark beside mouth, fair freckled skin, jet-black long straight hair with blunt bangs, honey-amber eyes, slim build, elegant court dress, knightly heraldic surcoat white and blue with rose crest, simple silver circlet, regal elegant expression, low neckline only one allure cue, different face from any reference person
```

### princess-02
```text
adult woman in her twenties, beautiful noble princess, sharp angular face, pale skin, auburn mid-length wavy hair, gray-blue eyes, athletic build, elegant court dress, knightly polished steel accents lion crest white and blue, cold expression, off-shoulder only one allure cue
```

### princess-03
```text
adult woman in her twenties, beautiful noble princess, heart-shaped face, porcelain pale skin, silver long hair, violet eyes, slender build, elegant court dress, arcane robes with embroidered sigils high collar gem circlet violet and black, mysterious expression, slipping strap only one allure cue
```

### princess-04
```text
adult woman in her twenties, beautiful noble princess, round soft face, light brown skin, violet-black braided hair, amber eyes, full-figured build, elegant court dress, arcane robes embroidered sigils violet and black gem circlet, sensual expression, low neckline only one allure cue
```

### princess-05
```text
adult woman in her twenties, beautiful noble princess, diamond cheekbones, tan skin, dark-brown braided hair with bronze ornaments, green eyes, lean athletic build, elegant court dress, nomadic riding coat fur-trimmed collar leather and bronze, lively cheerful expression, off-shoulder only one allure cue
```

### princess-06
```text
adult woman in her twenties, beautiful noble princess, long oval face, olive skin, copper-red long loose hair, brown eyes, soft curved build, elegant court dress, nomadic riding coat fur collar braided ornaments, warm smile expression, slipping strap only one allure cue
```

### princess-07
```text
adult woman in her twenties, beautiful noble princess, heart-shaped face, sun-kissed fair skin, teal-blue mid windswept hair, blue eyes, hourglass build, elegant court dress, naval officer coat sea-blue sash pearl jewelry, playful expression, low neckline only one allure cue
```

### princess-08
```text
adult woman in her twenties, beautiful noble princess, elegant square jaw soft cheeks, deep brown skin, black mid-length tight curls, gold-brown eyes, full-figured build, elegant court dress, naval officer coat sea-blue sash coral jewelry, proud regal expression, off-shoulder only one allure cue
```

### princess-09
```text
adult woman in her late twenties clearly mature face not teen, beautiful noble princess, soft oval mature face, very pale skin, ash-blond long hair under white veil, deep blue eyes, slender but adult figure, elegant court dress, ecclesiastical vestments white and gold holy symbols tall mitre-like headdress, melancholy serene expression, slipping strap only one allure cue
```

### princess-10
```text
adult woman in her twenties, beautiful noble princess, triangular soft face, golden tan skin, black jeweled updo, emerald eyes, plump busty build, elegant court dress, luxurious merchant-noble layered silks many rings rich purple patterns, sensual confident expression, low neckline only one allure cue
```

### princess-11
```text
adult woman in her twenties, beautiful noble princess, strong jaw soft eyes, weathered fair skin, ash-brown mid practical hair, gray eyes, sturdy build, elegant court dress, heavy wool cloak iron-banded leather bear fur mantle bone ornaments, grim quiet expression, off-shoulder only one allure cue
```

### princess-12
```text
adult woman in her twenties, beautiful noble princess, narrow fox-like face, dark brown skin, emerald-green mid-length hair, brown eyes, slim build, elegant court dress, luxurious merchant-noble layered silks emerald and gold chains, cunning smile expression, slipping strap only one allure cue
```

### demon-f-01
```text
demon lord, adult woman early thirties, beautiful demoness, soft beautiful face, crimson red skin, ash-gray long hair, smoldering ember eyes, curvaceous build, dark regal armor and cloak black-crimson, small forward-curving horns, ember-glowing cracks on collarbone, no wings, sensual expression
```

### demon-f-02
```text
demon lord, adult woman early thirties, beautiful demoness, sharp beautiful face, charcoal ash skin, flame-orange short hair, smoldering eyes, athletic build, dark regal armor ember accents, tall spiral horns, small folded bat wings, ember-glowing cracks, cold expression
```

### demon-f-03
```text
demon lord, adult woman early thirties, beautiful demoness, elegant oval face, ash-gray skin, black sleek long hair, iron-gray eyes, statuesque build, dark regal armor cloak iron-gray rusted gold, thick curved iron-colored horns, heavy plate pauldrons, no wings, proud expression
```

### demon-f-04
```text
demon lord, adult woman early thirties, beautiful demoness, heart-shaped beautiful face, deep ebony black skin, silver braided hair, ember eyes, full-figured build, dark regal heavy armor iron and gold, stubby twin iron horns, heavy pauldrons, no wings, defiant expression
```

### demon-f-05
```text
demon lord, adult woman early thirties, beautiful demoness, fox-like sly face, pale blue-gray skin, black mid hair under hood, violet glowing eyes, slim build, dark regal hooded mantle black-violet, thin black horns swept back, folded bat wing tips, shadowy wisps, sly smile
```

### demon-f-06
```text
demon lord, adult woman early thirties, beautiful demoness, wide round beautiful face with freckles, near-white pale lavender skin, bright white short pixie hair, large sad violet eyes, soft curved build, dark regal armor black-violet opaque, no horns, huge membrane bat wings spreading behind shoulders, dark geometric neck markings, melancholy expression looking slightly down
```

### demon-f-07
```text
demon lord, adult woman early thirties, beautiful demoness, angular beautiful face, olive skin with teal undertone, wild teal-green mane-like hair, keen gold eyes, lean build, dark regal armor teal and faded gold, feathered collar, small feathered horns, no bat wings, lively keen expression
```

### demon-f-08
```text
demon lord, adult woman early thirties, beautiful demoness, soft oval face, porcelain skin with green tint, white-blond windswept long hair, keen green eyes, slender tall build, dark regal armor teal gold, thin antler-like horns, small feathered wings, tail tip visible at edge, serene expression
```

### general-m-01
```text
adult man veteran commander, age 20s, handsome chiseled face, fair skin, blond short hair, blue eyes, athletic build, battle-worn knightly heraldic surcoat polished steel white and blue, no scar, proud expression
```

### general-m-02
```text
adult man veteran commander, age 30s, plain average face not handsome, fair skin, brown mid hair, brown eyes, average build, battle-worn naval officer coat sea-blue sash, no scar, tired expression
```

### general-m-03
```text
adult man veteran commander, age 40s, weathered rugged face, tan skin, gray short hair, gray eyes, solid build, battle-worn heavy wool cloak iron-banded leather bear fur mantle, scar across cheek, proud expression
```

### general-m-04
```text
adult man veteran commander, age 30s, broad flat face, tan skin, black short hair thick beard, brown eyes, massive bulky thick-neck build, battle-worn nomadic riding armor fur collar leather bronze, no scar, stern expression
```

### general-m-05
```text
adult man veteran commander, age 40s, stern bald face, pale skin, completely bald shaved head, blue eyes, lean wiry build, battle-worn ecclesiastical war vestments white and gold, scar on forehead, cold expression
```

### general-m-06
```text
adult man veteran commander, age 30s, strong handsome face, deep brown skin, black short braided hair, brown eyes, muscular build, battle-worn luxurious officer coat with merchant-noble gold chains, gold earrings, no scar, proud expression
```

### demon-m-01
```text
demon lord, adult man early thirties, near-human handsome face, ash-gray skin, ash-gray mid hair, ember eyes, lean build, dark regal armor black-crimson, small horns, ember-glowing cracks on skin, no wings, proud expression
```

### demon-m-02
```text
demon lord, adult man early thirties, near-human sly angular face, pale skin, black mid hair, violet eyes, slim build, dark regal hooded mantle black-violet, thin horns, shadowy wisps, no wings, sly expression
```

### demon-m-03
```text
demon lord, adult man early thirties, far from human, armored beetle-like face plates covering cheeks and brow, iron-gray skin, no hair under massive curved iron horns, ember slit eyes, bulky build, dark regal heavy plate iron-gray rusted gold, insectoid jaw hint, no wings, stern expression, still a bust portrait
```

### demon-m-04
```text
demon lord, adult man early thirties, far from human, hawk-beast hybrid head with beak-like nose and feathered cheeks, tan feathered skin, feathered mane teal and gold, keen gold eyes, lean build, dark regal armor with feathered collar, no bat wings, proud defiant expression, still a bust portrait
```

### general-f-01
```text
adult woman veteran commander, age 30s, attractive strong face, fair skin, short black pixie hair, gray eyes, athletic toned build, battle-worn knightly armor white and blue, scar across cheek, cold determined expression
```

### general-f-02
```text
adult woman veteran commander, age 30s, handsome beautiful face, sun-tanned skin, brown mid hair tied back, blue eyes, sturdy broad-shouldered build, battle-worn naval officer coat sea-blue sash, no scar, determined expression
```

### general-f-03
```text
adult woman veteran commander, age 30s, weathered beautiful face, tan skin, short copper undercut hair, green eyes, muscular compact build, battle-worn nomadic riding armor fur collar, scar on jaw, proud expression
```

### general-f-04
```text
adult woman veteran commander, age 30s, sharp beautiful face, pale skin, silver short bob hair, violet eyes, lean build, battle-worn arcane commander coat with sigils violet and black, no scar, wary expression
```

---

# A1-d 다시 뽑기 · 화풍 기준 6장

## 참조 규칙 (A2부터)

- `anchor/princess-test.png`는 더 이상 생성 참조로 쓰지 않는다.
- **같은 범주의 기준 한 장**을 참조로 붙인다: 공주는 `ref-1-princess.png` 또는 `ref-2-princess.png`, 젊은 여성 악마는 `ref-3-demon-f.png`, 여성 장군은 `ref-4-general-f.png`, 남자 장군은 `ref-5-general-m.png`, 남자 악마는 `ref-6-demon-m.png`.
- 모든 지시문에 「참조는 화풍에만」 문장을 그대로 넣는다: `match only the art style of the reference (line weight, cel shading, lighting); the character must be a completely different person with a different face`

## 공통 앞부분 (A1-d)

A1-c와 같다(지침 4절 새 판). 공주·여자 악마에는 지침 5.1·5.4의 `young adult woman around twenty years old, clearly adult` / `slim build` / `slender build`를 더한다.

```text
1990s Japanese RPG character portrait illustration, retro anime style,
cel shading with hard shadow edges, bold clean outlines, limited muted palette,
bust shot from chest up, slight three-quarter view, facing viewer,
very dark near-black indigo background (#1b1628), flat with no pattern,
dramatic torchlight from one side, cool rim light,
mature adult character, detailed eyes, painted on cel, vintage game manual art,
match only the art style of the reference (line weight, cel shading, lighting); the character must be a completely different person with a different face,
no soft airbrush gradients, no photorealism, no text, no watermark, no signature, no frame,
clearly adult face and body proportions not youthful not teen,
opaque clothing not sheer, no nudity, no nipples
```

## 다시 뽑기 4장 (체형·나이 교정)

뺀 장: princess-04, princess-11, demon-f-04, demon-f-06 (통통한 체형). 문화·혈족은 유지, 얼굴은 새 사람.

| id | culture/blood | face | skin | hair | body | mood | allure/notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| princess-04 | arcane | sharp heart | warm light-brown | copper-auburn short bob | slim | sensual young | low neckline; not like princess-10 |
| princess-11 | mountain | soft oval fresh | fair cool | dark-red mid half-up | slim lean | quiet wary | off-shoulder; not weathered middle-aged |
| demon-f-04 | ironhorn | elegant diamond | deep ebony | silver long loose waves | slender | defiant | light form-fitting armor, stubby twin iron horns, no heavy plate |
| demon-f-06 | shadow | delicate oval | pale lavender | indigo long soft waves | slender | melancholy | light fitted black-violet garb, large wings, no horns, no bulky armor |

### princess-04
```text
young adult woman around twenty years old, clearly adult, beautiful noble princess,
slim build, sharp heart-shaped face, warm light-brown skin, copper-auburn short bob hair, amber eyes,
elegant court dress, arcane robes with embroidered sigils gem circlet violet and black,
sensual expression, low neckline only one allure cue
```

### princess-11
```text
young adult woman around twenty years old, clearly adult, beautiful noble princess,
slim lean build, soft oval fresh face, fair cool skin, dark-red mid hair half-up with bone pin, gray-green eyes,
elegant court dress, heavy wool cloak iron-banded leather light fur trim carved bone ornaments,
quiet wary expression, off-shoulder only one allure cue
```

### demon-f-04
```text
demon lord, adult woman early thirties, beautiful demoness, slender build,
elegant diamond face, deep ebony black skin, silver long loose wavy hair, ember eyes,
light form-fitting dark regal armor iron and gold trim not bulky plate, stubby twin iron horns, no wings, no heavy pauldrons,
defiant expression
```

### demon-f-06
```text
demon lord, adult woman early thirties, beautiful demoness, slender build,
delicate oval face, pale lavender skin, indigo long soft wavy hair, violet eyes,
light fitted black-violet garb showing silhouette not bulky armor, no horns, large membrane bat wings, faint neck markings,
melancholy expression
```

## 공주 나이 시험 2장

| id | face | skin | hair | body | mood | allure |
| --- | --- | --- | --- | --- | --- | --- |
| princess-13 | soft oval fresh | porcelain fair | honey-blond long straight | slim | serene innocent | slipping strap |
| princess-14 | almond sharp | warm olive | black long loose | slim hourglass waist | sensual confident | low neckline |

### princess-13 · 청초
```text
young adult woman around twenty years old, clearly adult, beautiful noble princess,
slim build, soft oval fresh face, porcelain fair skin, honey-blond long straight hair, blue eyes,
elegant court dress, knightly heraldic surcoat white and soft blue rose crest, delicate circlet,
serene innocent expression, slipping strap only one allure cue
```

### princess-14 · 관능
```text
young adult woman around twenty years old, clearly adult, beautiful noble princess,
slim build narrow waist, almond sharp face, warm olive skin, black long loose hair, green eyes,
elegant court dress, luxurious merchant-noble layered silks ruby and gold not purple, many thin chains,
sensual confident expression, low neckline only one allure cue
```

## 화풍 기준 6장 (복사 출처)

| 파일 | 출처 |
| --- | --- |
| ref-1-princess.png | diversity/princess-07 |
| ref-2-princess.png | diversity/princess-08 |
| ref-3-demon-f.png | diversity/demon-f-07 |
| ref-4-general-f.png | diversity/general-f-03 |
| ref-5-general-m.png | diversity/general-m-04 |
| ref-6-demon-m.png | diversity/demon-m-01 |

---

# A2 사람 장군 70 · 악마 가신 8

## 참조 (A2)

| 그릴 것 | 참조 |
| --- | --- |
| 남자 장군 | `ref-5-general-m.png` |
| 여자 장군 | `ref-4-general-f.png` |
| 남자 악마 | `ref-6-demon-m.png` |
| 여자 악마 | `ref-3-demon-f.png` |

공통 앞부분은 A1-c/d와 같다(지침 4절). 참조는 화풍에만.

## 사람 장군 70 · 축 표

번호 블록: 기사 0001–0010, 마도 0011–0020, 기마 0021–0030, 해상 0031–0040, 신정 0041–0050, 상업 0051–0060, 산악 0061–0070.
문화마다 남 5 · 여 5, 연령 20대 4 · 30대 4 · 40대 2. A2-a 시험은 각 문화 0001(남)·0002(여)와 대응 번호.

### knight 0001–0010

| id | sex | age | face | skin | hair | body | mark | expression |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0001 | m | 20s | chiseled handsome | fair | blond-short | athletic | none | proud |
| 0002 | f | 30s | strong attractive | fair | black-short | athletic | cheek scar | cold |
| 0003 | m | 30s | plain average | fair | brown-mid | average | none | tired |
| 0004 | f | 20s | sharp beauty | pale | auburn-mid | lean | none | wary |
| 0005 | m | 40s | weathered rugged | tan | gray-short | solid | cheek scar | proud |
| 0006 | f | 20s | soft beauty | fair | brown-braided | athletic | none | proud |
| 0007 | m | 20s | broad blunt | fair | black-short | bulky | none | stern |
| 0008 | f | 40s | weathered beauty | fair | ash-short | lean | jaw scar | cold |
| 0009 | m | 30s | stern bald | pale | bald | wiry | forehead scar | cold |
| 0010 | f | 30s | handsome beauty | tan | black-mid | athletic | eyepatch | defiant |

### arcane 0011–0020

| id | sex | age | face | skin | hair | body | mark | expression |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0011 | m | 30s | narrow scholarly | pale | silver-mid | lean | none | wary |
| 0012 | f | 20s | sharp beauty | pale | violet-black-long | lean | none | cold |
| 0013 | m | 20s | soft handsome | fair | black-mid | slim | none | smile |
| 0014 | f | 30s | oval beauty | fair | silver-short | athletic | none | proud |
| 0015 | m | 40s | gaunt lined | pale | white-short | thin | none | tired |
| 0016 | f | 20s | heart beauty | porcelain | blond-long | slim | none | wary |
| 0017 | m | 30s | square plain | fair | brown-short | average | cheek scar | stern |
| 0018 | f | 40s | severe beauty | pale | ash-mid | lean | none | cold |
| 0019 | m | 20s | angular odd | pale | blue-black-mid | lean | none | defiant |
| 0020 | f | 30s | fox beauty | light-brown | black-braided | lean | none | smile |

### horse 0021–0030

| id | sex | age | face | skin | hair | body | mark | expression |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0021 | m | 20s | wild handsome | tan | black-long | athletic | none | proud |
| 0022 | f | 30s | weathered beauty | tan | copper-undercut | muscular-compact | jaw scar | proud |
| 0023 | m | 40s | broad flat | tan | gray-braided | massive | none | stern |
| 0024 | f | 20s | diamond beauty | olive | dark-braided | lean-athletic | none | smile |
| 0025 | m | 30s | scarred rough | brown | black-short | solid | nose scar | defiant |
| 0026 | f | 20s | soft beauty | tan | auburn-long | athletic | none | wary |
| 0027 | m | 20s | plain round | tan | brown-mid | average | none | tired |
| 0028 | f | 40s | lined beauty | olive | gray-braided | lean | cheek scar | cold |
| 0029 | m | 30s | bearded fierce | tan | black-beard | bulky | none | proud |
| 0030 | f | 30s | sharp beauty | tan | black-short | athletic | none | defiant |

### sea 0031–0040

| id | sex | age | face | skin | hair | body | mark | expression |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0031 | m | 30s | plain weathered | sun-kissed | brown-mid | average | none | tired |
| 0032 | f | 20s | handsome beauty | sun-tanned | brown-tied | sturdy-broad | none | determined |
| 0033 | m | 20s | boyish handsome | fair | blond-mid | athletic | none | smile |
| 0034 | f | 30s | cool beauty | fair | teal-short | lean | none | cold |
| 0035 | m | 40s | salt-lined | tan | gray-long | solid | cheek scar | proud |
| 0036 | f | 20s | soft beauty | deep-brown | black-curls-mid | athletic | none | proud |
| 0037 | m | 30s | hook-nosed | fair | black-short | lean | eyepatch | stern |
| 0038 | f | 40s | stern beauty | tan | ash-tied | lean | none | cold |
| 0039 | m | 20s | broad cheerful | tan | red-short | bulky | none | smile |
| 0040 | f | 30s | sharp beauty | olive | black-mid | athletic | jaw scar | defiant |

### theocracy 0041–0050

| id | sex | age | face | skin | hair | body | mark | expression |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0041 | m | 40s | stern bald | pale | bald | wiry | forehead scar | cold |
| 0042 | f | 20s | serene beauty | very-pale | blond-long-veil | slim | none | regal |
| 0043 | m | 20s | soft devout | fair | brown-short | lean | none | proud |
| 0044 | f | 30s | severe beauty | pale | black-mid | lean | none | cold |
| 0045 | m | 30s | heavy-jowled | fair | brown-mid | solid | none | tired |
| 0046 | f | 20s | soft beauty | fair | auburn-braided | athletic | none | wary |
| 0047 | m | 30s | hawkish | pale | ash-short | lean | none | stern |
| 0048 | f | 40s | lined beauty | pale | silver-mid | lean | cheek scar | cold |
| 0049 | m | 20s | plain pale | pale | black-mid | average | none | wary |
| 0050 | f | 30s | sharp beauty | fair | brown-short | athletic | none | proud |

### merchant 0051–0060

| id | sex | age | face | skin | hair | body | mark | expression |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0051 | m | 30s | strong handsome | deep-brown | black-braided-short | muscular | none | proud |
| 0052 | f | 20s | fox beauty | golden-tan | black-updo | slim | none | smile |
| 0053 | m | 20s | soft handsome | fair | brown-mid | lean | none | smile |
| 0054 | f | 30s | sharp beauty | olive | emerald-mid | lean | none | cunning cold |
| 0055 | m | 40s | fleshy shrewd | tan | gray-short | solid | none | tired |
| 0056 | f | 20s | soft beauty | deep-brown | black-long | athletic | none | proud |
| 0057 | m | 30s | narrow sly | fair | black-short | wiry | cheek scar | defiant |
| 0058 | f | 40s | lined beauty | golden-tan | ash-updo | lean | none | cold |
| 0059 | m | 20s | plain round | fair | blond-short | average | none | wary |
| 0060 | f | 30s | handsome beauty | tan | auburn-mid | athletic | none | proud |

### mountain 0061–0070

| id | sex | age | face | skin | hair | body | mark | expression |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0061 | m | 40s | weathered rugged | tan | gray-short | solid | cheek scar | proud |
| 0062 | f | 30s | weathered beauty | fair | ash-brown-mid | lean | none | grim |
| 0063 | m | 20s | young hardy | fair | brown-short | athletic | none | proud |
| 0064 | f | 20s | soft beauty | pale | black-short | athletic | none | wary |
| 0065 | m | 30s | broad bearded | tan | black-beard | massive | none | stern |
| 0066 | f | 20s | sharp beauty | tan | copper-short | lean | jaw scar | defiant |
| 0067 | m | 30s | plain lined | fair | brown-mid | average | none | tired |
| 0068 | f | 40s | lined beauty | weathered-fair | gray-short | lean | cheek scar | cold |
| 0069 | m | 20s | ugly scarred | tan | black-short | solid | face scars | defiant |
| 0070 | f | 30s | strong beauty | olive | dark-braided | athletic | none | proud |

## 악마 가신 8 · 축 표

번호: 잿불 0001–0002, 철뿔 0003–0004, 그림자 0005–0006, 바람갈기 0007–0008.
철뿔·바람갈기는 시험 번호에 맞춰 여가 홀수 자리(0003, 0007).

| id | blood | sex | near/far | face | skin | hair | body | demon traits | expression |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 0001 | ember | m | near | handsome | ash | ash-mid | lean | small horns, ember cracks, no wings | proud |
| 0002 | ember | f | — | soft beauty | crimson | ash-long | slender | small forward horns, light armor, no wings | sensual |
| 0003 | ironhorn | f | — | elegant diamond | deep-ebony | silver-long | slender | stubby twin horns, light fitted armor | defiant |
| 0004 | ironhorn | m | near | stern jaw | ash-gray | black-short | solid | thick curved horns, modest plate | stern |
| 0005 | shadow | m | far | shadowed plates | pale-blue | none-hood | slim | thin multi-horns, wisps, insect-mask hint | sly |
| 0006 | shadow | f | — | fox beauty | pale-blue-gray | black-mid | slender | thin swept horns, wing tips, light garb | sly |
| 0007 | windmane | f | — | angular beauty | olive-teal | teal-mane | lean | feathered small horns, feathered collar | keen |
| 0008 | windmane | m | far | hawk-beast | feathered-tan | feathered-mane | lean | beak-like nose, feathered cheeks | proud |

## A2-a 시험 18장 지시문

공통 앞부분 + 아래. 장군 복식은 지침 6절 문화 갑옷.

### portrait.general.0001 · knight m 20s
```text
adult man veteran commander, age 20s, chiseled handsome face, fair skin, blond short hair, blue eyes, athletic build,
battle-worn knightly heraldic surcoat polished steel white and blue lion crest, no scar, proud expression
```

### portrait.general.0002 · knight f 30s
```text
adult woman veteran commander, age 30s, strong attractive face, fair skin, black short hair, gray eyes, athletic build,
battle-worn knightly armor white and blue, scar across cheek, cold determined expression
```

### portrait.general.0011 · arcane m 30s
```text
adult man veteran commander, age 30s, narrow scholarly face, pale skin, silver mid hair, violet eyes, lean build,
battle-worn arcane commander coat with sigils violet and black high collar, no scar, wary expression
```

### portrait.general.0012 · arcane f 20s
```text
adult woman veteran commander, age 20s, sharp beautiful face, pale skin, violet-black long hair, violet eyes, lean build,
battle-worn arcane commander coat sigils violet and black, no scar, cold expression
```

### portrait.general.0021 · horse m 20s
```text
adult man veteran commander, age 20s, wild handsome face, tan skin, black long hair, green eyes, athletic build,
battle-worn nomadic riding armor fur-trimmed collar leather bronze, no scar, proud expression
```

### portrait.general.0022 · horse f 30s
```text
adult woman veteran commander, age 30s, weathered beautiful face, tan skin, copper undercut short hair, green eyes, muscular compact build,
battle-worn nomadic riding armor fur collar, scar on jaw, proud expression
```

### portrait.general.0031 · sea m 30s
```text
adult man veteran commander, age 30s, plain weathered face not handsome, sun-kissed fair skin, brown mid hair, brown eyes, average build,
battle-worn naval officer coat sea-blue sash, no scar, tired expression
```

### portrait.general.0032 · sea f 20s
```text
adult woman veteran commander, age 20s, round eyes wide cheekbones soft full face handsome beautiful,
sun-tanned skin, brown mid hair tied back, bright blue eyes, athletic sturdy broad-shouldered lean build,
naval officer coat sea-blue sash pearl and coral jewelry, white and sea-blue cloth coat,
no fur no heavy plate no leather pauldrons, determined proud expression
```

### portrait.general.0041 · theocracy m 40s
```text
adult man veteran commander, age 40s, stern bald face, pale skin, completely bald shaved head, blue eyes, lean wiry build,
battle-worn ecclesiastical war vestments white and gold, scar on forehead, cold expression
```

### portrait.general.0042 · theocracy f 20s
```text
adult woman veteran commander, age 20s, serene beautiful face, very pale skin, blond long hair under white veil, blue eyes, slim lean build,
battle-worn ecclesiastical war vestments white and gold holy symbols, no scar, regal expression
```

### portrait.general.0051 · merchant m 30s
```text
adult man veteran commander, age 30s, strong handsome face, deep brown skin, black short braided hair, brown eyes, muscular build,
battle-worn luxurious officer coat merchant-noble gold chains, gold earrings, no scar, proud expression
```

### portrait.general.0052 · merchant f 20s
```text
adult woman veteran commander, age 20s, square jaw wide-set round eyes fox-like beautiful face with broad cheekbones,
golden tan skin, black jeweled updo, emerald eyes, slim lean build,
luxurious merchant-noble attire layered purple and emerald silks many gold rings and chains rich patterns,
no fur no leather armor no black plate, confident smile expression
```

### portrait.general.0061 · mountain m 40s
```text
adult man veteran commander, age 40s, weathered rugged face, tan skin, gray short hair, gray eyes, solid build,
battle-worn heavy wool cloak iron-banded leather bear fur mantle, scar across cheek, proud expression
```

### portrait.general.0062 · mountain f 30s
```text
adult woman veteran commander, age 30s, weathered beautiful face, fair cool skin, ash-brown mid hair, gray eyes, lean build,
battle-worn heavy wool cloak iron-banded leather light fur, no scar, grim quiet expression
```

### portrait.demon.0001 · ember m near
```text
demon retainer, adult man early thirties, near-human handsome face, ash-gray skin, ash-gray mid hair, ember eyes, lean build,
modest dark armor black-crimson simpler than a lord, small horns, ember-glowing cracks on skin, no wings, proud expression
```

### portrait.demon.0003 · ironhorn f
```text
demon retainer, adult woman early thirties, beautiful demoness, slender build, round soft beautiful face with full lips,
deep ebony black skin, black sleek short hair, ember orange eyes,
massive curved iron-colored horns, heavy plate pauldrons, dark armor iron-gray and rusted gold, modest retainer grade,
no green armor no fur collar no teal, no wings, defiant expression
```

### portrait.demon.0005 · shadow m far
```text
demon retainer, adult man early thirties, far from human, shadowed face plates and hood, pale blue-gray skin, no visible hair, violet slit eyes, slim build,
modest dark hooded armor black-violet, thin multiple swept horns, shadowy wisps, insectoid mask hint, sly expression, still a bust portrait
```

### portrait.demon.0007 · windmane f
```text
demon retainer, adult woman early thirties, beautiful demoness, slender lean build, heart-shaped soft face with large round eyes,
warm brown skin, long wild mane-like hair copper-brown and dark green streaks, keen amber eyes,
modest dark armor deep teal-blue and faded gold, feathered collar, small thin antler-like horns, no bat wings, lively keen expression
```

## A2-b 나머지 56장 지시문

인물별 상세는 `a2b-manifest.json`의 `extra` 필드와 각 JSON `source.prompt`에 있다.
공통: 지침 4절 앞부분 + FACE FIRST 얼굴형 + 지침 6절 문화 복식.
해상은 해군 외투·바다색 띠·진주·산호(털·중갑 금지). 상업은 겹친 비단·반지·사슬(털·가죽갑 금지). 털 장식은 기마·산악만.

## A2-c 악마 가신 나머지 4장

### portrait.demon.0002 · ember f
```text
demon retainer woman early 30s slender beautiful, crimson skin, ash-long hair, ember eyes, small forward horns, ember cracks, black-crimson modest armor, no wings no green no fur
```

### portrait.demon.0004 · ironhorn m near
```text
demon retainer man early 30s near-human stern jaw, ash-gray skin, black short hair, thick curved iron horns, modest plate iron-gray rusted gold, no wings
```

### portrait.demon.0006 · shadow f
```text
demon retainer woman early 30s slender fox beauty, pale blue-gray skin, black mid hair, violet eyes, thin swept horns, shadowy wisps, black-violet cloth hooded robe, no green no fur no teal plate
```

### portrait.demon.0008 · windmane m far
```text
demon retainer man early 30s hawk-beast far from human, beak nose feathered cheeks, feathered mane teal and faded gold, feathered collar, modest teal-gold armor
```


## A3-a 산악 장군 재지시문

복식 고정: `heavy grey wool cloak, iron-banded charcoal leather, bear fur mantle, carved bone ornaments` · 색 `grey, iron, dark green`. 기마의 갈색·청동·붉은 끈 금지. 축 표는 A2 mountain 표 그대로. 인물별 전문은 각 JSON `source.prompt`.


## A3-b 공주 120

축·복식은 `a3b-princess-manifest.json`. 공통: 지침 4절 + 5.1절(20세 전후·미녀·날씬) + 6절 문화 복식 + 장당 수위 장치 하나. FACE FIRST 얼굴형. 털은 기마·산악만.

