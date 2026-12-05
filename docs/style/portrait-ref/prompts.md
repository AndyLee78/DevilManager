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
