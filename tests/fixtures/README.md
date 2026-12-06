파이썬 시뮬레이터 fixture와 엔진 결과를 비교하는 테스트를 둔다.

`saves/v1-*.json`은 2단계 코드로 만든 세이브(saveVersion 1)다. `v1-*.next.json`은 같은 코드로 그 세이브를 이어 한 결과다. 3단계 T27의 마이그레이션 테스트(`tests/game/save-migration.test.ts`)가 읽기만 한다. 다시 만들지 않는다.
