// presets.js — built-in puzzles. Each is a tiny language described by examples;
// the synthesizer must rediscover a regex from just the +/- strings.
export const PRESETS = [
  {
    name: 'Ends with “b”',
    blurb: '문자열이 b로 끝나는가? (알파벳 a,b)',
    pos: ['b', 'ab', 'bb', 'aab', 'abb', 'bab'],
    neg: ['a', 'ba', 'aba', 'bba', 'aa', ''],
  },
  {
    name: 'Contains “ab”',
    blurb: 'ab를 부분문자열로 포함하는가?',
    pos: ['ab', 'aab', 'abb', 'bab', 'aaba', 'babab'],
    neg: ['a', 'b', 'ba', 'aa', 'bba', 'aaa'],
  },
  {
    name: 'Starts with “a”',
    blurb: 'a로 시작하는가?',
    pos: ['a', 'ab', 'aa', 'aba', 'abb'],
    neg: ['b', 'ba', 'bb', 'bab', ''],
  },
  {
    name: 'Only a’s (≥1)',
    blurb: 'a만으로 이루어졌는가? (빈 문자열 제외)',
    pos: ['a', 'aa', 'aaa', 'aaaa'],
    neg: ['', 'b', 'ab', 'ba', 'aba'],
  },
  {
    name: 'Two-digit-ish',
    blurb: '0과 1로 된 정확히 두 글자',
    pos: ['00', '01', '10', '11'],
    neg: ['0', '1', '000', '101', ''],
  },
];
