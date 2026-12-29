파이썬 시뮬레이터 fixture와 엔진 결과를 비교하는 테스트를 둔다.

`saves/v1-*.json`은 2단계 코드로 만든 세이브(saveVersion 1)다. `v1-*.next.json`은 같은 코드로 그 세이브를 이어 한 결과다. 3단계 T27의 마이그레이션 테스트(`tests/game/save-migration.test.ts`)가 읽기만 한다. 다시 만들지 않는다.

`saves/v2-demon.json`은 3단계 코드(main ac78432)로 seed 3을 「속국 위주」 방침으로 24계절 돌린 세이브(saveVersion 2)다. `v2-demon.next.json`은 같은 코드로 2계절 더 돌린 결과의 일부다. 4단계 T37의 마이그레이션 테스트(`tests/game/save-migration-v3.test.ts`)가 읽기만 한다. 다시 만들지 않는다.

`saves/v25-princes.json`은 T133 코드로 `finale-lab`이 남긴 13년 차 세이브(saveVersion 25)다. 성년 왕자가 일곱이다. T143의 테스트(`tests/game/save-migration-v26.test.ts`, `tests/game/princes.test.ts`)가 읽기만 한다. 다시 만들지 않는다.
