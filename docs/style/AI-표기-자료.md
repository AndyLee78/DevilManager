# AI 생성 표기 자료

출시 때 스팀과 구글 플레이의 설문에 적을 내용을 모은다. 근거 기록은 [초상-기록.md](초상-기록.md)와 [소리-기록.md](소리-기록.md)다.
확인일은 2026-12-21이다(초상의 수는 2026-12-29). 약관은 자주 바뀌므로 제출 직전에 다시 연다.

## 게임에 들어 있는 것

| 종류 | 만든 방법 | 게임에 있는 수 |
| --- | --- | --- |
| 초상: 장군 | Cursor GenerateImage(Google Nano Banana Pro) | 174 |
| 초상: 장군 | Gemini 웹(Nano Banana Pro) | 26 |
| 초상: 공주 | Cursor GenerateImage(Google Nano Banana Pro) | 120 |
| 초상: 왕자 | Cursor GenerateImage(Google Nano Banana Pro) | 118 |
| 초상: 악마(가신과 군주) | Cursor GenerateImage(Google Nano Banana Pro) | 36 |
| 초상: 용사(파티 A, B) | Cursor GenerateImage(Google Nano Banana Pro) | 12 |
| 효과음 | 코드로 합성. 외부 음원과 생성 AI를 쓰지 않았다 | 33 |
| 전투 부대, 배경, 지도, 거점, 타이틀 그림 | 코드로 그린 픽셀. 이미지 생성 AI를 쓰지 않았다. 코드는 AI 코딩 도구로 썼다 | 전부 |
| 음악 | 아직 없다. 권리를 확인한 뒤에 넣는다(T88) | 0 |

- 초상 486장 모두에 도구, 날짜, 지시문, 참조 이미지가 `art/portraits/`의 JSON으로 남아 있다.
- 검수 기록(`rating`)은 486장 모두 통과다. 확인한 쪽은 모두 AI 도구로 적혀 있다(`agent` 460, `claude` 26). 사람이 장마다 확인했다는 기록은 없다.
- 왕자는 120장 가운데 118장을 넣었다(T144). Gemini 웹으로 만든 2장(`0011`, `0012`)은 이용 조건을 확인할 때까지 뺀다. `tools/portraits.ts`가 거르고 테스트가 지킨다.
- 용사 파티 C 6장(Gemini 웹)은 게임에 넣지 않는다(T118).

## 스팀

[콘텐츠 설문](https://partner.steamgames.com/doc/gettingstarted/contentsurvey)은 플레이어가 보고 듣는 AI 생성물(그림, 소리, 글, 번역)을 묻는다. 개발 효율을 높이는 도구는 초점이 아니라고 적혀 있다.

- 사전 생성(Pre-Generated): 해당한다. 초상이 여기에 든다.
- 실시간 생성(Live-Generated): 해당하지 않는다. 게임은 실행 중에 AI로 아무것도 만들지 않는다.

적을 문구 초안:

> 인물 초상은 이미지 생성 AI(Google Nano Banana Pro. Cursor와 Gemini에서 사용)로 개발 중에 미리 만들고 검수를 거쳐 넣었습니다. 게임 실행 중에는 AI로 콘텐츠를 만들지 않습니다.

> Character portraits were pre-generated during development with an image-generation AI (Google Nano Banana Pro, used through Cursor and Gemini) and reviewed before inclusion. The game does not generate any content with AI at runtime.

제출 전에 정할 것: 게임의 글과 영어 번역에 AI 도구를 쓴 부분을 함께 적을지. 설문은 글과 번역도 묻는다.

## 구글 플레이

[AI 생성 콘텐츠 정책](https://support.google.com/googleplay/android-developer/answer/14094294)은 앱 안에서 AI로 콘텐츠를 만드는 앱을 다룬다. AI 생성물을 담기만 하고 만들지는 못하는 앱은 대상이 아니라고 적혀 있다. 이 게임은 뒤쪽에 든다고 본다. 미리 만든 그림을 넣은 게임을 콕 집어 적은 문장은 없어, 해석이 들어간 판단이다.

## 출시 전에 확인할 것

- [ ] 초상 도구의 상업 이용 조건. Cursor 쪽은 2026-12-05에 확인했다(초상 기록 A1-b). Gemini 웹으로 만든 장군 26장(게임에서 뺀 왕자 2장과 쓰지 않는 용사 6장도 같다)은 아직 확인하지 않았다.
- [ ] Gemini 그림은 눈에 보이는 표시를 지우고 넣었다. [구글의 금지 용도 정책](https://policies.google.com/terms/generative-ai/use-policy)(2024-12-17판)에는 표시를 지우는 일에 관한 문장이 없지만, 사람이 만든 것처럼 속이는 일은 금지한다. 위 문구대로 밝히면 된다. 이 정책은 2027-01-05에 바뀐다고 예고돼 있어 그 뒤에 다시 읽는다.
- [ ] 음악의 도구, 요금 등급, 권리(T88).
- [ ] 사람이 초상 486장을 훑어보고 수위를 확정한다.
